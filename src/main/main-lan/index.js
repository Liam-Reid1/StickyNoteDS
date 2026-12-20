import "./config.js";
import { app } from "electron";
import { registerCommandIpc } from "./ipc/commandIpc.js";
import { registerNoteIpc } from "./ipc/noteIpc.js";
import { registerTerminalIpc } from "./ipc/terminalIpc.js";
import { loadPersistedNotes } from "./store.js";
import { broadcastUDP, closeUDP, initUDP } from "./udp.js";
import { createNoteManager } from "./windows/noteWindow.js";
import { createTerminalWindow, getTerminalWindow } from "./windows/terminalWindow.js";

const noteManager = createNoteManager({
  broadcast: broadcastUDP,
});

app.whenReady().then(() => {
  registerTerminalIpc({ getTerminalWindow });
  registerNoteIpc({ getTerminalWindow, noteManager, broadcast: broadcastUDP });
  registerCommandIpc({ getTerminalWindow, noteManager, broadcast: broadcastUDP });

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

  createTerminalWindow();
  initUDP({ noteManager });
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
