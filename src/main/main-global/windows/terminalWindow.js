import { app, BrowserWindow, screen } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let mainWindow = null;

export function getTerminalWindow() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

export function createTerminalWindow() {
  const { height } = screen.getPrimaryDisplay().workAreaSize;
  const windowWidth = 200;
  const windowHeight = 300;

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    x: 0,
    y: height - windowHeight,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    show: false,
    icon: path.join(__dirname, '../../resources/sticky_note_global.ico'),
    webPreferences: {
      preload: path.join(__dirname, "../preload/terminalPreload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/terminal/index.html`);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/terminal/index.html"));
  }

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}
