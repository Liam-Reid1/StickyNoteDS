import { BrowserWindow, ipcMain } from "electron";
import {
  MAX_CANVAS_JSON_LENGTH,
  MAX_NOTE_TEXT_LENGTH,
  normalizeColour,
  normalizeNoteInput,
} from "../config.js";
import { deleteNoteById, insertNote, updateNoteRecord, uploadNoteImage } from "../supabase.js";

export function registerNoteIpc({ getTerminalWindow, noteManager }) {
  ipcMain.handle("create-new-note", async (event, data) => {
    try {
      const senderWin = BrowserWindow.fromWebContents(event.sender);
      if (!senderWin || senderWin === getTerminalWindow()) {
        throw new Error("Unauthorized sender");
      }
      if (!data || typeof data !== "object") {
        throw new Error("Invalid payload");
      }

      await insertNote(normalizeNoteInput(data));
      return { success: true };
    } catch (err) {
      console.error("Failed to create note:", err.message);
      return { success: false, error: "Could not create note." };
    }
  });

  ipcMain.handle("close-and-delete-note", async (event, id) => {
    try {
      if (!noteManager.verifySender(event, id)) {
        throw new Error("Unauthorized window sender");
      }
      await deleteNoteById(id);
      return { success: true };
    } catch (err) {
      console.error("Failed to delete note:", err.message);
      return { success: false, error: "Could not delete note." };
    }
  });

  ipcMain.handle("update-note-content", async (event, data) => {
    try {
      if (!data || typeof data !== "object" || !noteManager.verifySender(event, data.id)) {
        throw new Error("Unauthorized note access");
      }

      const updateData = { colour: normalizeColour(data.colour) };

      switch (Number(data.type)) {
        case 1:
          updateData.content = typeof data.content === "string"
            ? data.content.slice(0, MAX_NOTE_TEXT_LENGTH)
            : "";
          break;

        case 2: {
          const serialized = JSON.stringify(data.canvas_json ?? {});
          if (serialized.length > MAX_CANVAS_JSON_LENGTH) {
            throw new Error("Canvas payload too large");
          }
          updateData.canvas_json = data.canvas_json;
          break;
        }

        case 3: {
          if (data.content === null || data.content === '') {
            updateData.content = null;
            break;
          }
          if (typeof data.content !== "string") {
            throw new Error("Invalid image data");
          }
          if (data.content) {
            updateData.content = await uploadNoteImage(data.id, data.content);
          }
          else {
            updateData.content = null;
          }
            updateData.type = 3;
          break;
        }

        default:
          throw new Error(`Invalid data type: ${data.type}`);
      }

      await updateNoteRecord(data.id, updateData);
      return { success: true };
    } catch (err) {
      console.error("Failed to update note:", err);
      return { success: false, error: "Could not update note." };
    }
  });
}
