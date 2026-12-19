import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { profileName } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA = { notes: {}, deletedNotes: {}, colours: [] };

function getDataPath() {
  return profileName
    ? path.join(app.getPath("userData"), "data", "data.json")
    : path.join(__dirname, "../../data/data.json");
}

function readDataFile() {
  const filePath = getDataPath();
  if (!fs.existsSync(filePath)) return { ...DEFAULT_DATA };

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return { ...DEFAULT_DATA, ...parsed };
  } catch (err) {
    console.error("Failed to read or parse data.json:", err);
    return { ...DEFAULT_DATA };
  }
}

function writeDataFile(data) {
  const filePath = getDataPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

let cachedColours = null;

export function pullColours() {
  if (cachedColours === null) {
    const fullData = readDataFile();
    cachedColours = Array.isArray(fullData.colours) ? fullData.colours : [];
  }
  return cachedColours;
}

export function pushColours(colour) {
  const fullData = readDataFile();
  const colours = Array.isArray(fullData.colours) ? fullData.colours : [];

  fullData.colours = [colour, ...colours.filter((c) => c !== colour)].slice(0, 4);
  writeDataFile(fullData);
}

export function clearColours() {
  if (!fs.existsSync(getDataPath())) return;

  const fullData = readDataFile();
  fullData.colours = [];
  writeDataFile(fullData);
}
