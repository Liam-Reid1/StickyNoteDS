import { app, BrowserWindow } from "electron";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DRAG_THROTTLE_MS, NOTE_SIZE, MAX_NOTES } from "../config.js";
import { deletedNotes, notesStore } from "../state.js";
import { pullColours, pushColours, syncData } from "../store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createNoteManager({ broadcast }) {
  const activeWindows = new Map();
  const moveTimeouts = new Map();
  const activeDrags = new Set();
  const programmaticMoves = new Set();
  const lastBroadcastTimes = new Map();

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

    win.webContents.once("did-finish-load", () => {
      const latestNote = notesStore.get(id) || {
        id,
        content,
        colour,
        type,
        canvas_json,
      };
      win.webContents.send("load-colour-choice", pullColours());
      win.webContents.send("load-note-content", latestNote);
    });

    const showFallback = setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) {
        win.show();
      }
    }, 1000);

    win.once("show", () => clearTimeout(showFallback));

    win.on("move", () => {
      if (programmaticMoves.has(id)) {
        programmaticMoves.delete(id);
        return;
      }

      activeDrags.add(id);
      const now = Date.now();
      const lastSent = lastBroadcastTimes.get(id) || 0;

      if (now - lastSent >= DRAG_THROTTLE_MS) {
        lastBroadcastTimes.set(id, now);
        const [x_pos, y_pos] = win.getPosition();
        broadcast("UPDATE", {
          id,
          x_pos,
          y_pos,
          timestamp: now,
          isFinal: false,
        });
      }

      if (moveTimeouts.has(id)) {
        clearTimeout(moveTimeouts.get(id));
      }

      const timeout = setTimeout(() => {
        if (win.isDestroyed()) return;
        const [finalX, finalY] = win.getPosition();
        const finalTime = Date.now();

        const existing = notesStore.get(id) || { id };
        notesStore.set(id, { ...existing, x_pos: finalX, y_pos: finalY, timestamp: finalTime });
        syncData();

        broadcast("UPDATE", {
          id,
          x_pos: finalX,
          y_pos: finalY,
          timestamp: finalTime,
          isFinal: true,
        });

        activeDrags.delete(id);
        moveTimeouts.delete(id);
        lastBroadcastTimes.delete(id);
      }, 250);

      moveTimeouts.set(id, timeout);
    });

    win.on("closed", () => {
      activeWindows.delete(id);
      activeDrags.delete(id);
      programmaticMoves.delete(id);
      lastBroadcastTimes.delete(id);
      if (moveTimeouts.has(id)) {
        clearTimeout(moveTimeouts.get(id));
        moveTimeouts.delete(id);
      }
    });

    return win;
  }

  function spawnAndBroadcastNote({ content, colour, type }) {
    if (notesStore.size >= MAX_NOTES) {
      console.warn(`Cannot spawn note: limit of ${MAX_NOTES} reached.`);
      return null; 
    }

    const now = Date.now();
    const newNote = {
      id: crypto.randomUUID(),
      content,
      x_pos: Math.floor(Math.random() * 500) + 100,
      y_pos: Math.floor(Math.random() * 500) + 100,
      colour,
      type,
      canvas_json: null,
      timestamp: now,
    };

    deletedNotes.delete(newNote.id);
    notesStore.set(newNote.id, newNote);
    syncData();

    createNote(
      newNote.id,
      newNote.content,
      newNote.x_pos,
      newNote.y_pos,
      newNote.colour,
      newNote.type,
      newNote.canvas_json,
    );

    broadcast("INSERT", newNote);
    return newNote;
  }

  function flushPendingMoves() {
    if (moveTimeouts.size === 0) return;

    moveTimeouts.forEach((timeout, id) => {
      clearTimeout(timeout);
      const win = activeWindows.get(id);
      if (win && !win.isDestroyed()) {
        const [x_pos, y_pos] = win.getPosition();
        const existing = notesStore.get(id);
        if (existing) {
          notesStore.set(id, { ...existing, x_pos, y_pos, timestamp: Date.now() });
        }
      }
    });
    moveTimeouts.clear();
    syncData();
  }

  function verifySender(event, noteId) {
    const targetWin = activeWindows.get(noteId);
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    return Boolean(targetWin && senderWin && targetWin === senderWin);
  }

  function hasWindow(id) {
    const win = activeWindows.get(id);
    return Boolean(win && !win.isDestroyed());
  }

  function sendContent(id, payload) {
    const win = activeWindows.get(id);
    if (win && !win.isDestroyed()) {
      win.webContents.send("load-note-content", payload);
    }
  }

  function moveProgrammatically(id, x, y) {
    const win = activeWindows.get(id);
    if (!win || win.isDestroyed() || activeDrags.has(id)) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    programmaticMoves.add(id);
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
    spawnAndBroadcastNote,
    flushPendingMoves,
    verifySender,
    hasWindow,
    sendContent,
    moveProgrammatically,
    closeById,
    closeAll,
    forEach,
  };
}
