import "./config.js";
import { app, ipcMain, BrowserWindow } from "electron";
import { registerCommandIpc } from "./ipc/commandIpc.js";
import { registerNoteIpc } from "./ipc/noteIpc.js";
import { registerTerminalIpc } from "./ipc/terminalIpc.js";
import { callSupabase, initSupabaseRealtime, moveSupabase } from "./supabase.js";
import { createNoteManager } from "./windows/noteWindow.js";
import { createTerminalWindow, getTerminalWindow } from "./windows/terminalWindow.js";

const noteManager = createNoteManager({
  onMove: (id, x, y) => moveSupabase(id, x, y),
});

app.whenReady().then(() => {
  registerTerminalIpc({ getTerminalWindow });
  registerNoteIpc({ getTerminalWindow, noteManager });
  registerCommandIpc({ getTerminalWindow, noteManager });

  initSupabaseRealtime({ noteManager });
  const terminalWin = createTerminalWindow();
  terminalWin.on("closed", () => noteManager.closeAll());
  callSupabase({ noteManager });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

ipcMain.on("lan-pairing:is-lan", (event) => {
  event.returnValue = false;
});

ipcMain.on('note-ready', (event) => {
  // Automatically finds the exact note window that sent the message
  const win = BrowserWindow.fromWebContents(event.sender);
  
  if (win && !win.isDestroyed() && !win.isVisible()) {
    win.show();
  }
});
