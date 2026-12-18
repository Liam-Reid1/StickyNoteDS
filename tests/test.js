const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const fs = require("node:fs");

let activeWindows = new Map();

const profileArg = process.argv.find((arg) => arg.startsWith("--profile="));
const profileName = profileArg ? profileArg.slice("--profile=".length).trim() : null;

if (profileName) {
  app.setPath("userData", path.join(app.getPath("temp"), `sticky-notes-${profileName}`));
}

const DEFAULT_DATA = { notes: {}, deletedNotes: {}, colours: [] };

function getDataPath() {
  return profileArg
    ? path.join(app.getPath('userData'), '../../data/data.json')
    : path.join(__dirname, '../../data/data.json');
}

function readDataFile() {
  const filePath = getDataPath();
  if (!fs.existsSync(filePath)) return { ...DEFAULT_DATA };

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { ...DEFAULT_DATA, ...parsed };
  } catch (err) {
    console.error('Failed to read or parse data.json:', err);
    return { ...DEFAULT_DATA };
  }
}

function writeDataFile(data) {
  const filePath = getDataPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function pullColours() {
  const fullData = readDataFile();
  return Array.isArray(fullData.colours) ? fullData.colours : [];
}

function pushColours(colour) {
  const fullData = readDataFile();
  const colours = Array.isArray(fullData.colours) ? fullData.colours : [];

  fullData.colours = [colour, ...colours.filter((c) => c !== colour)].slice(0, 4);
  writeDataFile(fullData);
}

function clearColours() {
  if (!fs.existsSync(getDataPath())) return;

  const fullData = readDataFile();
  fullData.colours = [];
  writeDataFile(fullData);
}

function createNote(id, content, x, y, colour, type, canvas_json) {
  if (activeWindows.has(id)) return; // Prevent duplicate windows for the same record

  const win = new BrowserWindow({
    width: 250,
    height: 250,
    minWidth: 250,
    maxWidth: 250,
    minHeight: 250,
    maxHeight: 250,
    x: x ?? 200,
    y: y ?? 200,
    frame: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../out/preload/notePreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(
    path.join(__dirname, "../out/renderer/note/note.html")
  );
  activeWindows.set(id, win);
  win.setAlwaysOnTop(true, "screen-saver");

  pushColours(colour);
  win.webContents.on("did-finish-load", () => {
    win.webContents.send("load-note-content", {
      id,
      content,
      colour,
      type,
      canvas_json,
    });
    const colours = pullColours();
    win.webContents.send("load-colour-choice", colours);
  });

  win.once("ready-to-show", () => {
    win.show();
  });

  win.on("closed", () => {
    activeWindows.delete(id);
  });
}

app.whenReady().then(() => {
  createNote("main", "testing note", 250, 250, "velvet", 3, null);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
