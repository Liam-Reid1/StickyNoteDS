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
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tempPath, filePath);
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

export function syncData() {
  pruneDeletedNotes();
  const { data, readable } = readDataFile();
  if (!readable) return;

  writeDataFile({
    ...data,
    notes: Object.fromEntries(notesStore),
    deletedNotes: Object.fromEntries(deletedNotes),
  });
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
