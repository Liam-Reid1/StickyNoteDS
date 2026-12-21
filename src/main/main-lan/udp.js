import crypto from "node:crypto";
import dgram from "node:dgram";
import os from "node:os";
import { INSTANCE_ID, MAX_IMAGE_LENGTH, MULTICAST_ADDR, UDP_PORT } from "./config.js";
import { deletedNotes, notesStore } from "./state.js";
import { syncData } from "./store.js";

const udpSocket = dgram.createSocket({ type: "udp4", reuseAddr: true });

const MAX_DGRAM_BYTES = 60000; // 65,507-byte IPv4 UDP limit
const CHUNK_CHARS = 48000;
const CHUNK_TTL_MS = 15000;
const MAX_CHUNKS = Math.ceil((MAX_IMAGE_LENGTH * 2) / CHUNK_CHARS);

const incomingChunks = new Map();

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] ?? []) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

function sendRawDatagram(buffer) {
  getLocalIPs().forEach((ip) => {
    try {
      udpSocket.setMulticastInterface(ip);
      udpSocket.send(buffer, 0, buffer.length, UDP_PORT, MULTICAST_ADDR, (err) => {
        if (err) console.error(`UDP Broadcast Error on ${ip}:`, err);
      });
    } catch (err) {
      console.error(`UDP Interface Error on ${ip}:`, err.message);
    }
  });
}

export function broadcastUDP(action, payload) {
  const envelope = JSON.stringify({
    sender: INSTANCE_ID,
    action,
    payload,
  });
  const message = Buffer.from(envelope, "utf8");

  if (message.length <= MAX_DGRAM_BYTES) {
    sendRawDatagram(message);
    return;
  }

  const encoded = message.toString("base64");
  const total = Math.ceil(encoded.length / CHUNK_CHARS);
  const transferId = crypto.randomUUID();

  for (let index = 0; index < total; index += 1) {
    const chunk = encoded.slice(index * CHUNK_CHARS, (index + 1) * CHUNK_CHARS);
    const frame = Buffer.from(
      JSON.stringify({
        sender: INSTANCE_ID,
        action: "__CHUNK__",
        payload: { transferId, index, total, chunk },
      }),
      "utf8",
    );
    sendRawDatagram(frame);
  }
}

function pruneExpiredChunks() {
  const cutoff = Date.now() - CHUNK_TTL_MS;
  for (const [transferId, entry] of incomingChunks) {
    if (entry.createdAt < cutoff) {
      incomingChunks.delete(transferId);
    }
  }
}

function collectChunk(payload) {
  pruneExpiredChunks();
  const { transferId, index, total, chunk } = payload || {};
  if (
    typeof transferId !== "string" ||
    !Number.isInteger(index) ||
    !Number.isInteger(total) ||
    total <= 0 ||
    total > MAX_CHUNKS ||
    index < 0 ||
    index >= total ||
    typeof chunk !== "string"
  ) {
    return null;
  }

  let entry = incomingChunks.get(transferId);
  if (!entry) {
    entry = {
      total,
      received: 0,
      parts: new Array(total),
      createdAt: Date.now(),
    };
    incomingChunks.set(transferId, entry);
  }

  if (entry.parts[index] === undefined) {
    entry.parts[index] = chunk;
    entry.received += 1;
  }

  if (entry.received < entry.total) {
    return null;
  }

  incomingChunks.delete(transferId);
  const raw = Buffer.from(entry.parts.join(""), "base64").toString("utf8");
  return JSON.parse(raw);
}

function reconcileSyncPayload(payload, noteManager) {
  const remoteNotes = payload.notes || {};
  const remoteDeleted = payload.deletedNotes || {};
  let localChanged = false;
  let remoteNeedsUpdate = false;

  const allDeletedIds = new Set([...deletedNotes.keys(), ...Object.keys(remoteDeleted)]);

  allDeletedIds.forEach((id) => {
    const localDeletedAt = deletedNotes.get(id) || 0;
    const remoteDeletedAt = remoteDeleted[id] || 0;
    const latestDeletedAt = Math.max(localDeletedAt, remoteDeletedAt);

    if (remoteDeletedAt > localDeletedAt) {
      deletedNotes.set(id, remoteDeletedAt);
      localChanged = true;
    } else if (localDeletedAt > remoteDeletedAt) {
      remoteNeedsUpdate = true;
    }

    const localNote = notesStore.get(id);
    if (localNote && latestDeletedAt >= (localNote.timestamp || 0)) {
      notesStore.delete(id);
      noteManager.closeById(id);
      localChanged = true;
    }

    const remoteNote = remoteNotes[id];
    if (remoteNote && latestDeletedAt >= (remoteNote.timestamp || 0)) {
      remoteNeedsUpdate = true;
    }
  });

  const allNoteIds = new Set([...notesStore.keys(), ...Object.keys(remoteNotes)]);

  allNoteIds.forEach((id) => {
    const localNote = notesStore.get(id);
    const remoteNote = remoteNotes[id];
    const latestDeletedAt = deletedNotes.get(id) || 0;

    const localTime = localNote?.timestamp || 0;
    const remoteTime = remoteNote?.timestamp || 0;

    if (latestDeletedAt >= localTime && latestDeletedAt >= remoteTime) {
      return;
    }

    if (remoteNote && (!localNote || remoteTime > localTime)) {
      notesStore.set(id, remoteNote);
      localChanged = true;

      if (noteManager.hasWindow(id)) {
        noteManager.sendContent(id, remoteNote);
        noteManager.moveProgrammatically(id, remoteNote.x_pos, remoteNote.y_pos);
      } else {
        noteManager.createNote(
          remoteNote.id,
          remoteNote.content,
          remoteNote.x_pos,
          remoteNote.y_pos,
          remoteNote.colour,
          remoteNote.type,
          remoteNote.canvas_json,
          { recordColour: false },
        );
      }
    } else if (localNote && (!remoteNote || localTime > remoteTime)) {
      remoteNeedsUpdate = true;
    }
  });

  if (localChanged) {
    syncData();
  }

  if (remoteNeedsUpdate) {
    broadcastUDP("SYNC_RESPONSE", {
      notes: Object.fromEntries(notesStore),
      deletedNotes: Object.fromEntries(deletedNotes),
    });
  }
}

export function initUDP({ noteManager }) {
  udpSocket.on("error", (err) => {
    console.error(`UDP socket error:\n${err.stack}`);
    udpSocket.close();
  });

  udpSocket.on("message", (msg) => {
    try {
      let data = JSON.parse(msg.toString("utf8"));
      if (data.sender === INSTANCE_ID) return;

      if (data.action === "__CHUNK__") {
        data = collectChunk(data.payload);
        if (!data || data.sender === INSTANCE_ID) return;
      }

      const { action, payload } = data;


      switch (action) {
        case "INSERT":
          if ((deletedNotes.get(payload.id) || 0) >= (payload.timestamp || 0)) {
            break;
          }
          deletedNotes.delete(payload.id);
          notesStore.set(payload.id, payload);
          syncData();
          noteManager.createNote(
            payload.id,
            payload.content,
            payload.x_pos,
            payload.y_pos,
            payload.colour,
            payload.type,
            payload.canvas_json,
          );
          break;

        case "DELETE":
          notesStore.delete(payload.id);
          deletedNotes.set(payload.id, payload.deletedAt || Date.now());
          syncData();
          noteManager.closeById(payload.id);
          break;

        case "CLEAR": {
          const clearedAt = payload.clearedAt || Date.now();
          notesStore.forEach((_, id) => {
            deletedNotes.set(id, clearedAt);
          });
          notesStore.clear();
          syncData();
          noteManager.closeAll();
          break;
        }

        case "WIPE_TOMBSTONES":
          deletedNotes.clear();
          syncData();
          break;

        case "UPDATE": {
          if (!notesStore.has(payload.id)) break;

          const existingNote = notesStore.get(payload.id);
          if (payload.timestamp && existingNote.timestamp && payload.timestamp < existingNote.timestamp) {
            break;
          }

          const updatedNote = {
            ...existingNote,
            ...payload,
            timestamp: payload.timestamp || Date.now(),
          };
          notesStore.set(payload.id, updatedNote);

          if (
            payload.content !== undefined ||
            payload.colour !== undefined ||
            payload.canvas_json !== undefined ||
            payload.isFinal
          ) {
            syncData();
          }

          if (
            payload.content !== undefined ||
            payload.colour !== undefined ||
            payload.canvas_json !== undefined
          ) {
            noteManager.sendContent(payload.id, updatedNote);
          }
          if (payload.x_pos !== undefined && payload.y_pos !== undefined) {
            noteManager.moveProgrammatically(payload.id, payload.x_pos, payload.y_pos);
          }
          break;
        }

        case "SYNC_REQUEST":
          broadcastUDP("SYNC_RESPONSE", {
            notes: Object.fromEntries(notesStore),
            deletedNotes: Object.fromEntries(deletedNotes),
          });
          break;

        case "SYNC_RESPONSE":
          reconcileSyncPayload(payload, noteManager);
          break;
      }
    } catch (err) {
      console.error("Failed to parse incoming UDP message:", err);
    }
  });

  udpSocket.bind(UDP_PORT, () => {
    getLocalIPs().forEach((ip) => {
      try {
        udpSocket.addMembership(MULTICAST_ADDR, ip);
        console.log(`Joined multicast ${MULTICAST_ADDR} on interface ${ip}`);
      } catch (err) {
        console.warn(`Could not join multicast on ${ip}:`, err.message);
      }
    });

    udpSocket.setMulticastTTL(128);
    udpSocket.setMulticastLoopback(true);
    broadcastUDP("SYNC_REQUEST", {});
  });
}

export function closeUDP() {
  try {
    udpSocket.close();
  } catch {
    // Already closed
  }
}
