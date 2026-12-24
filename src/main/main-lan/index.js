import "./config.js";
import { app, BrowserWindow, ipcMain } from "electron";
import { startWithPairing } from "./pairing.js";
import { registerCommandIpc } from "./ipc/commandIpc.js";
import { registerNoteIpc } from "./ipc/noteIpc.js";
import { registerTerminalIpc } from "./ipc/terminalIpc.js";
import { normalizePairingCode, savePassphrase } from "./pairing.js";
import { loadPersistedNotes } from "./store.js";
import { broadcastUDP, closeUDP, initUDP } from "./udp.js";
import { createNoteManager } from "./windows/noteWindow.js";
import {
  createTerminalWindow,
  getTerminalWindow,
} from "./windows/terminalWindow.js";

let pendingPromptResolve = null;

function registerPairingHandler({ configDir, noteManager }) {
  ipcMain.removeHandler("lan-pairing:submit");
  ipcMain.handle("lan-pairing:submit", async (_event, candidate) => {
    let normalized;
    try {
      normalized = normalizePairingCode(candidate);
    } catch (err) {
      return { ok: false, error: err.message };
    }

    if (pendingPromptResolve) {
      const resolve = pendingPromptResolve;
      pendingPromptResolve = null;
      resolve(normalized);
      return { ok: true, normalized };
    }

    savePassphrase(configDir, normalized);
    await initUDP({ noteManager, passphrase: normalized });
    return { ok: true, normalized };
  });
}

function promptTerminalWindow(terminalWindow) {
  return ({ suggestedCode }) =>
    new Promise((resolve, reject) => {
      if (!terminalWindow || terminalWindow.isDestroyed()) {
        reject(new Error("Terminal window is unavailable for pairing"));
        return;
      }

      const handleClosed = () => {
        pendingPromptResolve = null;
        reject(new Error("Terminal window closed before pairing completed"));
      };

      terminalWindow.removeListener("closed", handleClosed);
      terminalWindow.once("closed", handleClosed);
      pendingPromptResolve = (normalized) => {
        terminalWindow.removeListener("closed", handleClosed);
        resolve(normalized);
      };

      const sendPrompt = () => {
        if (!terminalWindow.isDestroyed()) {
          terminalWindow.webContents.send("lan-pairing:prompt", {
            suggestedCode,
          });
        }
      };

      if (terminalWindow.webContents.isLoading()) {
        terminalWindow.webContents.once("did-finish-load", sendPrompt);
      } else {
        sendPrompt();
      }
    });
}

const noteManager = createNoteManager({
  broadcast: broadcastUDP,
});

app.whenReady().then(async () => {
  const persistedRows = loadPersistedNotes();
  for (const row of persistedRows) {
    noteManager.createNote(
      row.id,
      row.content,
      row.x_pos,
      row.y_pos,
      row.colour,
      row.type,
      row.canvas_json,
      { recordColour: false },
    );
  }

  const terminalWin = createTerminalWindow();
  terminalWin.on("closed", () => noteManager.closeAll());
  const terminalWindow = getTerminalWindow();
  const configDir = app.getPath("userData");
  const promptUserForPairing = promptTerminalWindow(terminalWindow);

  registerPairingHandler({ configDir, noteManager });
  registerTerminalIpc({ getTerminalWindow });
  registerNoteIpc({ getTerminalWindow, noteManager, broadcast: broadcastUDP });
  registerCommandIpc({
    getTerminalWindow,
    noteManager,
    broadcast: broadcastUDP,
    configDir,
    promptUserForPairing,
  });

  try {
    await startWithPairing({
      configDir,
      noteManager,
      promptUserForPairing,
    });
  } catch (err) {
    console.warn("LAN sync did not start:", err.message);
  }
});

app.on("before-quit", () => {
  noteManager.flushPendingMoves();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    closeUDP();
    app.quit();
  }
});

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

ipcMain.on("lan-pairing:is-lan", (event) => {
  event.returnValue = true;
});

ipcMain.on('note-ready', (event) => {
  // Automatically finds the exact note window that sent the message
  const win = BrowserWindow.fromWebContents(event.sender);
  
  if (win && !win.isDestroyed() && !win.isVisible()) {
    win.show();
  }
});
