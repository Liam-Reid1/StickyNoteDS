import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { deletedNotes, notesStore } from "./state.js";
import { syncData } from "./store.js";
import { closeUDP, initUDP } from "./udp.js";

export const generatePairingCode = () =>
  String(crypto.randomInt(1000000)).padStart(6, "0");

export function normalizePairingCode(input) {
  const clean = String(input ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) {
    throw new Error("Enter a 6-digit PIN (000000-999999)");
  }
  return clean;
}

export const formatPairingCode = (code) => normalizePairingCode(code);


export function loadSavedPassphrase(dir) {
  try {
    const rec = JSON.parse(
      fs.readFileSync(path.join(dir, "workspace-pairing.json"), "utf8"),
    );
    return normalizePairingCode(
      rec.encrypted
        ? safeStorage.decryptString(Buffer.from(rec.value, "base64"))
        : rec.value,
    );
  } catch {
    return null;
  }
}

export function savePassphrase(dir, code) {
  const norm = normalizePairingCode(code);
  fs.mkdirSync(dir, { recursive: true });
  const enc = safeStorage.isEncryptionAvailable();
  const data = enc
    ? { encrypted: true, value: safeStorage.encryptString(norm).toString("base64") }
    : { encrypted: false, value: norm };
  fs.writeFileSync(
    path.join(dir, "workspace-pairing.json"),
    JSON.stringify(data),
    { mode: 0o600 },
  );
  return norm;
}

export async function startWithPairing({
  configDir,
  noteManager,
  promptUserForPairing,
}) {
  const passphrase =
    loadSavedPassphrase(configDir) ||
    savePassphrase(
      configDir,
      await promptUserForPairing({ suggestedCode: generatePairingCode() }),
    );
  await initUDP({ noteManager, passphrase });
  return formatPairingCode(passphrase);
}

export async function repairWorkspace(opts) {
  closeUDP();
  fs.rmSync(path.join(opts.configDir, "workspace-pairing.json"), { force: true });
  notesStore.clear();
  deletedNotes.clear();
  syncData();
  opts.noteManager.closeAll();
  return startWithPairing(opts);
}
