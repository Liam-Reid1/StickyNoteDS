import { app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NOTE_SIZE } from "../config.js";
import { pullColours, pushColours } from "../store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createNoteManager({ onMove }) {
  const activeWindows = new Map();
  const moveTimeouts = new Map();
  const activeDrags = new Set();

  function createNote(id, content, x, y, colour, type, canvas_json, { recordColour = true } = {}) {
    if (activeWindows.has(id)) return activeWindows.get(id);

    const win = new BrowserWindow({
      width: NOTE_SIZE,
      height: NOTE_SIZE,
      minWidth: NOTE_SIZE,
      maxWidth: NOTE_SIZE,
      minHeight: NOTE_SIZE,
      maxHeight: NOTE_SIZE,
      x: Number.isFinite(x) ? Math.round(x) : 200,
      y: Number.isFinite(y) ? Math.round(y) : 200,
      frame: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      resizable: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "../preload/notePreload.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
      win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/note/note.html`);
    } else {
      win.loadFile(path.join(__dirname, "../renderer/note/note.html"));
    }

    activeWindows.set(id, win);
    win.setAlwaysOnTop(true, "screen-saver");

    if (recordColour && colour) {
      pushColours(colour);
    }

    win.webContents.on("did-finish-load", () => {
      win.webContents.send("load-colour-choice", pullColours());
      win.webContents.send("load-note-content", {
        id,
        content,
        colour,
        type,
        canvas_json,
      });
    });

    const showFallback = setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) {
        win.show();
      }
    }, 1000);

    win.once("show", () => clearTimeout(showFallback));

    win.on("move", () => {
      activeDrags.add(id);

      if (moveTimeouts.has(id)) {
        clearTimeout(moveTimeouts.get(id));
      }

      const timeout = setTimeout(async () => {
        if (win.isDestroyed()) return;
        const [finalX, finalY] = win.getPosition();
        await onMove(id, finalX, finalY);
        activeDrags.delete(id);
        moveTimeouts.delete(id);
      }, 300);

      moveTimeouts.set(id, timeout);
    });

    win.on("closed", () => {
      activeWindows.delete(id);
      activeDrags.delete(id);
      if (moveTimeouts.has(id)) {
        clearTimeout(moveTimeouts.get(id));
        moveTimeouts.delete(id);
      }
    });

    return win;
  }

  function verifySender(event, noteId) {
    const targetWin = activeWindows.get(noteId);
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    return Boolean(targetWin && senderWin && targetWin === senderWin);
  }

  function sendContent(id, payload) {
    const win = activeWindows.get(id);
    if (win && !win.isDestroyed()) {
      win.webContents.send("load-note-content", payload);
    }
  }

  function moveIfIdle(id, x, y) {
    const win = activeWindows.get(id);
    if (!win || win.isDestroyed() || activeDrags.has(id)) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    win.setBounds({
      x: Math.round(x),
      y: Math.round(y),
      width: NOTE_SIZE,
      height: NOTE_SIZE,
    });
  }

  function closeById(id) {
    const win = activeWindows.get(id);
    if (win && !win.isDestroyed()) {
      win.close();
    }
  }

  function closeAll() {
    for (const win of Array.from(activeWindows.values())) {
      if (!win.isDestroyed()) win.close();
    }
  }

  function forEach(fn) {
    for (const win of activeWindows.values()) {
      if (!win.isDestroyed()) fn(win);
    }
  }

  return {
    createNote,
    verifySender,
    sendContent,
    moveIfIdle,
    closeById,
    closeAll,
    forEach,
  };
}
