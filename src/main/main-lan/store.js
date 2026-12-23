import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { profileName } from "./config.js";
import { deletedNotes, notesStore, pruneDeletedNotes, replaceStateMaps } from "./state.js";

let cachedColours = null;

function emptyData() {
  return { notes: {}, deletedNotes: {}, colours: [] };
}

function getProjectRoot() {
  const appPath = path.resolve(app.getAppPath());
  const outMain = path.join("out", "main");
  return appPath.endsWith(outMain)
    ? path.resolve(appPath, "..", "..")
    : appPath;
}

function getDataPath() {
  const baseDir = app.isPackaged ? app.getPath("userData") : getProjectRoot();
  const dataDir = profileName
    ? path.join(baseDir, "data", `profile-${profileName}`)
    : path.join(baseDir, "data");

  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, "data.json");
}

function readDataFile() {
  const filePath = getDataPath();
  if (!fs.existsSync(filePath)) return { data: emptyData(), readable: true };

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("data.json root is not an object");
    }
    return {
      data: {
        ...parsed,
        notes: parsed.notes ?? {},
        deletedNotes: parsed.deletedNotes ?? {},
        colours: Array.isArray(parsed.colours) ? parsed.colours : [],
      },
      readable: true,
    };
  } catch (err) {
    console.error("Failed to read or parse data.json:", err);
    return { data: emptyData(), readable: false };
  }
}

function writeDataFile(data) {
  const filePath = getDataPath();
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify(data, null, 2);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, payload, 'utf8');

  const maxRetries = 5;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      fs.renameSync(tempPath, filePath);
      return; // Success
    } catch (err) {
      if ((err.code === 'EPERM' || err.code === 'EBUSY') && attempt < maxRetries) {
        const end = Date.now() + 20 * attempt;
        while (Date.now() < end) {}
        continue;
      }

      // Overwrite directly if rename still fails
      try {
        fs.writeFileSync(filePath, payload, 'utf8');
      } finally {
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
      }
      return;
    }
  }
}

export function pullColours() {
  if (cachedColours === null) {
    const { data } = readDataFile();
    cachedColours = Array.isArray(data.colours) ? data.colours : [];
  }
  return [...cachedColours];
}

export function pushColours(colour) {
  if (!colour) return;
  const { data, readable } = readDataFile();
  if (!readable) return;

  const colours = Array.isArray(data.colours) ? data.colours : [];
  cachedColours = [colour, ...colours.filter((c) => c !== colour)].slice(0, 4);
  writeDataFile({
    ...data,
    colours: cachedColours,
  });
}

export function clearColours() {
  cachedColours = [];
  if (!fs.existsSync(getDataPath())) return;

  const { data, readable } = readDataFile();
  if (!readable) return;

  writeDataFile({
    ...data,
    colours: [],
  });
}

let syncTimeout = null;

export function syncData() {
  clearTimeout(syncTimeout);
  syncTimeout = setTimeout(() => {
    pruneDeletedNotes();
    const { data, readable } = readDataFile();
    if (!readable) return;
    writeDataFile({
      ...data,
      notes: Object.fromEntries(notesStore),
      deletedNotes: Object.fromEntries(deletedNotes),
    });
  }, 250);
}

export function loadPersistedNotes() {
  const { data } = readDataFile();
  cachedColours = Array.isArray(data.colours) ? data.colours : [];
  replaceStateMaps(data.notes || {}, data.deletedNotes || {});

  const validRows = [];
  notesStore.forEach((row) => {
    if (!row.id || row.x_pos === undefined || row.y_pos === undefined) return;
    validRows.push(row);
  });
  return validRows;
}
