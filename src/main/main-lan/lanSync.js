import crypto from "node:crypto";
import dgram from "node:dgram";
import net from "node:net";
import os from "node:os";
import { MULTICAST_ADDR, UDP_PORT } from "./config.js";

const MCAST = MULTICAST_ADDR || "239.255.42.99";
const PORT = UDP_PORT || 41234;
const MAX_FRAME = 16 * 1024 * 1024;

export function deriveWorkspaceKeys(passphrase) {
  const encKey = crypto.scryptSync(passphrase, "notes-lan-v1", 32);
  const tagHex = crypto.createHash("sha256").update(encKey).digest("hex").slice(0, 16);
  const aad = Buffer.concat([Buffer.from("notes-sync-v1"), Buffer.from(tagHex, "hex")]);
  return { encKey, tagHex, aad };
}

function cipherFrame(obj, encKey, aad) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv).setAAD(aad);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj)), cipher.final()]);
  const body = Buffer.concat([iv, cipher.getAuthTag(), ct]);
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(body.length, 0);
  return Buffer.concat([len, body]);
}

function decipherFrame(body, encKey, aad) {
  if (body.length < 28) throw new Error("Short frame");
  const decipher = crypto
    .createDecipheriv("aes-256-gcm", encKey, body.subarray(0, 12))
    .setAAD(aad)
    .setAuthTag(body.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(body.subarray(28)), decipher.final()]).toString());
}

export function createLanSync({ instanceId, passphrase, onMessage, getSnapshot }) {
  const { encKey, tagHex, aad } = deriveWorkspaceKeys(passphrase);
  const peers = new Map();
  const udpSockets = [];
  let tcpPort = 0;
  let timer = null;

  const send = (st, action, payload) => {
    if (!st.socket.destroyed) {
      st.socket.write(cipherFrame({ seq: ++st.sendSeq, sender: instanceId, action, payload }, encKey, aad));
    }
  };

  function attach(socket, peerId = null) {
    let buf = Buffer.alloc(0);
    const st = { socket, sendSeq: 0, recvSeq: 0 };
    if (peerId) peers.set(peerId, st);

    socket.setNoDelay(true);
    socket.setKeepAlive(true, 10_000);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (!len || len > MAX_FRAME) return socket.destroy();
        if (buf.length < 4 + len) break;
        const body = buf.subarray(4, 4 + len);
        buf = buf.subarray(4 + len);

        let msg;
        try {
          msg = decipherFrame(body, encKey, aad);
        } catch {
          return socket.destroy();
        }
        if (msg.seq <= st.recvSeq || msg.sender === instanceId) return socket.destroy();
        st.recvSeq = msg.seq;

        if (!peerId) {
          peerId = msg.sender;
          if (peers.has(peerId) && peers.get(peerId).socket !== socket) peers.get(peerId).socket.destroy();
          peers.set(peerId, st);
          send(st, "SYNC_SNAPSHOT", getSnapshot());
        }
        onMessage(msg.action, msg.payload, (a, p) => send(st, a, p));
      }
    });

    const drop = () => peerId && peers.get(peerId) === st && peers.delete(peerId);
    socket.on("close", drop).on("error", drop);
    if (peerId) send(st, "SYNC_SNAPSHOT", getSnapshot());
  }

  const server = net.createServer((s) => attach(s));

  const onBeacon = (raw, rinfo) => {
    try {
      const b = JSON.parse(raw);
      if (b.v === 1 && b.ws === tagHex && b.id !== instanceId && !peers.has(b.id) && instanceId < b.id) {
        attach(net.createConnection({ host: rinfo.address, port: b.tcpPort }), b.id);
      }
    } catch {}
  };

  const ping = () => {
    const msg = Buffer.from(JSON.stringify({ v: 1, ws: tagHex, id: instanceId, tcpPort }));
    udpSockets.forEach((s) => s.send(msg, 0, msg.length, PORT, MCAST));
  };

  return {
    broadcast: (action, payload) => peers.forEach((st) => send(st, action, payload)),
    async start() {
      await new Promise((r) => server.listen(0, "0.0.0.0", r));
      tcpPort = server.address().port;

      const ips = Object.values(os.networkInterfaces())
        .flat()
        .filter((i) => i?.family === "IPv4" && !i.internal)
        .map((i) => i.address);

      for (const ip of ips) {
        const s = dgram.createSocket({ type: "udp4", reuseAddr: true }).on("error", () => {}).on("message", onBeacon);
        await new Promise((r) =>
          s.bind(PORT, () => {
            try {
              s.addMembership(MCAST, ip);
              s.setMulticastInterface(ip);
              s.setMulticastTTL(1);
              s.setMulticastLoopback(true);
            } catch {}
            r();
          }),
        );
        udpSockets.push(s);
      }
      ping();
      timer = setInterval(ping, 5000).unref();
    },
    close() {
      clearInterval(timer);
      peers.forEach((st) => st.socket.destroy());
      peers.clear();
      udpSockets.forEach((s) => { try { s.close(); } catch {} });
      server.close();
    },
  };
}
