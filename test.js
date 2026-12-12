const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const fs = require("node:fs");

let activeWindows = new Map();

const profileArg = process.argv.find((arg) => arg.startsWith("--profile="));
if (profileArg) {
  const profileName = profileArg.split("=")[1];
  app.setPath("userData", path.join(app.getPath("temp"), `sticky-notes-${profileName}`));
}

function getDataPath() {
  if (profileArg) {
    return path.join(app.getPath("userData"), "data.json");
  }
  return path.join(__dirname, "data.json");
}

function pullColours() {
    const filePath = getDataPath();
    if (!fs.existsSync(filePath)) return [];
    try {
        const fullData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return fullData.colour || [];
    } catch (err) {
        console.error('Failed to read colours:', err);
        return [];
    }
}

function createNote(id, content, x, y, colour, type) {
  if (activeWindows.has(id)) return; // Prevent duplicate windows for the same record

  const win = new BrowserWindow({
    width: 250,
    height: 250,
    x: x || 200,
    y: y || 200,
    frame: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile("note.html");
  activeWindows.set(id, win);
  win.setAlwaysOnTop(true, "screen-saver");

  // send content data once webContents finish loading
  win.webContents.on("did-finish-load", () => {
    win.webContents.send("load-note-content", { id, content, colour, type });
    const colours = pullColours();
    win.webContents.send("load-colour-choice", colours);
  });
  win.on("moved", () => {
    const [x_pos, y_pos] = win.getPosition();
  });

  win.on("resize", () => {
    // bug where moving the window slightly increases the window size
    win.setContentSize(250, 250); // set it back to 250x250
  });

  win.on("closed", () => {
    activeWindows.delete(id);
  });
}

app.whenReady().then(() => {
  createNote("main", "testing note", 250, 250, "purple", 2);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
