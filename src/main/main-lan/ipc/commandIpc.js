import crypto from "node:crypto";
import { ipcMain } from "electron";
import { normalizeColour, normalizeNoteInput } from "../config.js";
import { formatPairingCode, loadSavedPassphrase, repairWorkspace } from "../pairing.js";
import { deletedNotes, notesStore } from "../state.js";
import { clearColours, syncData } from "../store.js";
import { animateWindowScatter, animateWindowToCenter } from "../windows/animations.js";

export function registerCommandIpc({
  getTerminalWindow,
  noteManager,
  broadcast,
  configDir,
  promptUserForPairing,
}) {
  ipcMain.on("execute-custom-command", async (event, command) => {
    const terminalWin = getTerminalWindow();
    if (!terminalWin || event.sender !== terminalWin.webContents) {
      return;
    }

    if (!command || typeof command.command !== "string" || !command.command.trim()) {
      return;
    }

    const baseCommand = command.command.trim().toLowerCase();

    try {
      switch (baseCommand) {
        case "help":
        case "help colour":
        case "help note":
        case "create":
          noteManager.spawnAndBroadcastNote(normalizeNoteInput(command));
          event.reply("execute-custom-command-success", "Note created successfully.");
          return;

        case "show":
          notesStore.forEach((row) => {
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
          });
          broadcast("SYNC_REQUEST", {});
          event.reply("execute-custom-command-success", "Requested latest notes via UDP.");
          return;

        case "hide":
          noteManager.closeAll();
          event.reply("execute-custom-command-success", "Hidden all notes.");
          return;

        case "clear": {
          const clearedAt = Date.now();
          notesStore.forEach((_, id) => {
            deletedNotes.set(id, clearedAt);
          });
          notesStore.clear();
          syncData();

          noteManager.closeAll();
          broadcast("CLEAR", { clearedAt });
          event.reply("execute-custom-command-success", "Destroyed all notes.");
          return;
        }

        case "delete": {
          const now = Date.now();

          if (command.colour) {
            const targetColour = normalizeColour(command.colour);
            let deletedCount = 0;

            for (const [id, note] of Array.from(notesStore.entries())) {
              if (note.colour === targetColour) {
                deletedCount += 1;
                deletedNotes.set(id, now);
                notesStore.delete(id);
                noteManager.closeById(id);
                broadcast("DELETE", { id, deletedAt: now });
              }
            }

            if (deletedCount > 0) {
              syncData();
              event.reply(
                "execute-custom-command-success",
                `Deleted notes matching colour: ${targetColour}`,
              );
            } else {
              event.reply(
                "execute-custom-command-error",
                `No notes found matching colour: ${targetColour}`,
              );
            }
            return;
          }

          const remainingNotes = Array.from(notesStore.entries()).map(([id, note]) => ({
            id,
            ...note,
          }));

          if (remainingNotes.length === 0) {
            event.reply("execute-custom-command-error", "No notes found to delete.");
            return;
          }

          remainingNotes.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          const mostRecent = remainingNotes[0];

          deletedNotes.set(mostRecent.id, now);
          notesStore.delete(mostRecent.id);
          noteManager.closeById(mostRecent.id);
          broadcast("DELETE", { id: mostRecent.id, deletedAt: now });

          syncData();
          event.reply("execute-custom-command-success", "Deleted the most recent note.");
          return;
        }

        case "wipe":
          deletedNotes.clear();
          syncData();
          clearColours();
          broadcast("WIPE_TOMBSTONES", {});
          event.reply("execute-custom-command-success", "Wiped note history.");
          return;

        case "center":
          noteManager.forEach((win) => animateWindowToCenter(win));
          event.reply("execute-custom-command-success", "Centered all notes.");
          return;

        case "scatter":
          noteManager.forEach((win) => animateWindowScatter(win));
          event.reply("execute-custom-command-success", "Scattered all notes.");
          return;

        case "recolour": {
          if (!command.colour) {
            event.reply("execute-custom-command-error", "No colour provided.");
            return;
          }

          const colour = normalizeColour(command.colour);
          const now = Date.now();

          notesStore.forEach((note, id) => {
            const updateData = { id, colour, timestamp: now };
            const updatedNote = { ...note, ...updateData };
            notesStore.set(id, updatedNote);
            noteManager.sendContent(id, updatedNote);
            broadcast("UPDATE", updateData);
          });

          syncData();
          event.reply("execute-custom-command-success", `Recoloured all notes to ${colour}.`);
          return;
        }

        case "pair": {
          const saved = loadSavedPassphrase(configDir);
          if (!saved) {
            event.reply("execute-custom-command-error", "Workspace is not paired yet.");
            return;
          }
          const displayCode = formatPairingCode(saved);
          noteManager.spawnAndBroadcastNote(
            normalizeNoteInput({
              ...command,
              type: 1,
              colour: command.colour || "cyan",
              text: `LAN Workspace PIN:\n${displayCode}`,
            }),
          );
          event.reply("execute-custom-command-success", "Broadcasted LAN workspace PIN.");
          return;
        }

        case "pair reset": {
          await repairWorkspace({
            configDir,
            noteManager,
            promptUserForPairing,
          });
          if (!event.sender.isDestroyed()) {
            event.reply("execute-custom-command-success", "Workspace re-paired.");
          }
          return;
        }

        default:
          event.reply("execute-custom-command-error", `Unknown command: ${baseCommand}`);
      }
    } catch (error) {
      if (error.message === "Terminal window closed before pairing completed") {
        return;
      }
      console.error("An error occurred inside the ipcMain handler:", error);
      if (!event.sender.isDestroyed()) {
        event.reply("execute-custom-command-error", error.message);
      }
    }
  });
}
