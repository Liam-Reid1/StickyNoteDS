import { TOMBSTONE_TTL_MS } from "./config.js";

export const notesStore = new Map();
export const deletedNotes = new Map();

export function pruneDeletedNotes() {
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  for (const [id, deletedAt] of deletedNotes.entries()) {
    if (deletedAt < cutoff) {
      deletedNotes.delete(id);
    }
  }
}

export function replaceStateMaps(notesObj = {}, deletedObj = {}) {
  notesStore.clear();
  for (const [id, note] of Object.entries(notesObj)) {
    notesStore.set(id, note);
  }

  deletedNotes.clear();
  for (const [id, deletedAt] of Object.entries(deletedObj)) {
    deletedNotes.set(id, deletedAt);
  }
}
