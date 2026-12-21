// In your IPC handler file
import { BrowserWindow, ipcMain } from 'electron';
import {
  MAX_CANVAS_JSON_LENGTH,
  MAX_IMAGE_LENGTH,
  ALLOWED_IMAGE_DATA_URI,
  MAX_NOTE_TEXT_LENGTH,
  normalizeColour,
  normalizeNoteInput,
} from '../config.js';
import { deletedNotes, notesStore } from '../state.js';
import { syncData } from '../store.js';


export function registerNoteIpc({ getTerminalWindow, noteManager, broadcast }) {
  ipcMain.handle('create-new-note', async (event, data) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (!senderWin || senderWin === getTerminalWindow()) {
      throw new Error('Unauthorized sender');
    }
    return noteManager.spawnAndBroadcastNote(normalizeNoteInput(data));
  });

  ipcMain.handle('close-and-delete-note', async (event, id) => {
    if (!noteManager.verifySender(event, id)) {
      throw new Error('Unauthorized window sender');
    }
    const deletedAt = Date.now();
    notesStore.delete(id);
    deletedNotes.set(id, deletedAt);
    syncData();
    noteManager.closeById(id);
    broadcast('DELETE', { id, deletedAt });
  });

  ipcMain.handle('update-note-content', async (event, data) => {
    try {
      if (!data || typeof data !== 'object' || !noteManager.verifySender(event, data.id)) {
        throw new Error('Unauthorized note access');
      }

      const now = Date.now();
      const updateData = {
        id: data.id,
        colour: normalizeColour(data.colour),
        timestamp: now,
      };

      switch (Number(data.type)) {
        case 1:
          updateData.content =
            typeof data.content === 'string'
              ? data.content.slice(0, MAX_NOTE_TEXT_LENGTH)
              : '';
          break;

        case 2: {
          const serialized = JSON.stringify(data.canvas_json ?? {});
          if (serialized.length > MAX_CANVAS_JSON_LENGTH) {
            throw new Error('Canvas payload too large');
          }
          updateData.canvas_json = data.canvas_json;
          break;
        }

        case 3: {
          if (data.content === null || data.content === '') {
            updateData.content = null;
            break;
          }
          if (typeof data.content !== 'string') {
            throw new Error('Invalid image payload');
          }
          if (data.content.length > MAX_IMAGE_LENGTH) {
            throw new Error('Image payload too large');
          }
          if (!ALLOWED_IMAGE_DATA_URI.test(data.content)) {
            throw new Error('Only .jpg, .png, .gif base64 images are allowed');
          }
          updateData.content = data.content;
          break;
        }

        default:
          throw new Error(`Invalid data type: ${data.type}`);
      }

      const existing = notesStore.get(data.id) || {};
      notesStore.set(data.id, { ...existing, ...updateData });
      syncData();
      broadcast('UPDATE', updateData);
      return { success: true };
    } catch (err) {
      console.error('Failed to update note:', err);
      return { success: false, error: err.message };
    }
  });
}
