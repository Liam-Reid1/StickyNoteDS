import { ipcMain } from "electron";
import { normalizeColour, normalizeNoteInput } from "../config.js";
import { clearColours } from "../store.js";
import {
  callSupabase,
  clearAllNotes,
  deleteMostRecentNote,
  deleteNotesByColour,
  insertNote,
  recolourAllNotes,
} from "../supabase.js";
import { animateWindowScatter, animateWindowToCenter } from "../windows/animations.js";

export function registerCommandIpc({ getTerminalWindow, noteManager }) {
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
          event.reply(
            "execute-custom-command-success",
            "Commands: create, show, hide, clear, delete, wipe, center, scatter, recolour",
          );
          return;

        case "create":
          await insertNote(normalizeNoteInput(command));
          event.reply("execute-custom-command-success", "Note created successfully.");
          return;

        case "show":
          await callSupabase({ noteManager });
          event.reply("execute-custom-command-success", "Fetched latest notes.");
          return;

        case "hide":
          noteManager.closeAll();
          event.reply("execute-custom-command-success", "Hidden non-main windows.");
          return;

        case "clear":
          noteManager.closeAll();
          await clearAllNotes();
          event.reply("execute-custom-command-success", "Destroyed all notes.");
          return;

        case "delete": {
          if (command.colour) {
            const colour = normalizeColour(command.colour);
            const deletedIds = await deleteNotesByColour(colour);
            deletedIds.forEach((id) => noteManager.closeById(id));

            if (deletedIds.length > 0) {
              event.reply("execute-custom-command-success", `Deleted notes matching colour: ${colour}`);
            } else {
              event.reply("execute-custom-command-error", `No notes found matching colour: ${colour}`);
            }
            return;
          }

          const mostRecentId = await deleteMostRecentNote();
          if (!mostRecentId) {
            event.reply("execute-custom-command-error", "No notes found to delete.");
            return;
          }

          noteManager.closeById(mostRecentId);
          event.reply("execute-custom-command-success", "Deleted the most recent note.");
          return;
        }

        case "wipe":
          clearColours();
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
          const updatedNotes = await recolourAllNotes(colour);
          updatedNotes.forEach((note) => noteManager.sendContent(note.id, note));
          event.reply("execute-custom-command-success", `Recoloured all notes to ${colour}.`);
          return;
        }

        default:
          event.reply("execute-custom-command-error", `Unknown command: ${baseCommand}`);
      }
    } catch (error) {
      console.error("An error occurred inside the ipcMain handler:", error);
      event.reply("execute-custom-command-error", error.message);
    }
  });
}
