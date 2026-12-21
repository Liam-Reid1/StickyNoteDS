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
  if (!fs.existsSync(filePath)) return emptyData();

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return { ...emptyData(), ...parsed };
  } catch (err) {
    console.error("Failed to read or parse data.json:", err);
    return emptyData();
  }
}

function writeDataFile(data) {
  const filePath = getDataPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

export function pullColours() {
  if (cachedColours === null) {
    const fullData = readDataFile();
    cachedColours = Array.isArray(fullData.colours) ? fullData.colours : [];
  }
  return [...cachedColours];
}

export function pushColours(colour) {
  if (!colour) return;
  const fullData = readDataFile();
  const colours = Array.isArray(fullData.colours) ? fullData.colours : [];

  cachedColours = [colour, ...colours.filter((c) => c !== colour)].slice(0, 4);
  fullData.colours = cachedColours;
  writeDataFile(fullData);
}

export function clearColours() {
  cachedColours = [];
  if (!fs.existsSync(getDataPath())) return;

  const fullData = readDataFile();
  fullData.colours = [];
  writeDataFile(fullData);
}

export function syncData() {
  pruneDeletedNotes();
  const fullData = readDataFile();

  fullData.notes = Object.fromEntries(notesStore);
  fullData.deletedNotes = Object.fromEntries(deletedNotes);
  writeDataFile(fullData);
}

export function loadPersistedNotes() {
  const fullData = readDataFile();
  cachedColours = Array.isArray(fullData.colours) ? fullData.colours : [];
  replaceStateMaps(fullData.notes || {}, fullData.deletedNotes || {});

  const validRows = [];
  notesStore.forEach((row) => {
    if (!row.id || row.x_pos === undefined || row.y_pos === undefined) return;
    validRows.push(row);
  });
  return validRows;
}
