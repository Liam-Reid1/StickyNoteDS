import { INSTANCE_ID } from "./config.js";
import { createLanSync } from "./lanSync.js";
import { deletedNotes, notesStore } from "./state.js";
import { syncData } from "./store.js";

let syncClient = null;

function buildSnapshot() {
  return {
    notes: Object.fromEntries(notesStore),
    deletedNotes: Object.fromEntries(deletedNotes),
  };
}

function applyRemoteNote(note, noteManager) {
  notesStore.set(note.id, note);
  if (noteManager.hasWindow(note.id)) {
    noteManager.sendContent(note.id, note);
    if (note.x_pos !== undefined && note.y_pos !== undefined) {
      noteManager.moveProgrammatically(note.id, note.x_pos, note.y_pos);
    }
  } else {
    noteManager.createNote(
      note.id,
      note.content,
      note.x_pos,
      note.y_pos,
      note.colour,
      note.type,
      note.canvas_json,
      { recordColour: false },
    );
  }
}

function reconcileSnapshot(payload, noteManager, reply) {
  const remoteNotes = payload?.notes || {};
  const remoteDeleted = payload?.deletedNotes || {};
  let localChanged = false;
  let remoteNeedsUpdate = false;

  const allDeletedIds = new Set([
    ...deletedNotes.keys(),
    ...Object.keys(remoteDeleted),
  ]);
  for (const id of allDeletedIds) {
    const localDeletedAt = deletedNotes.get(id) || 0;
    const remoteDeletedAt = remoteDeleted[id] || 0;
    const latestDeletedAt = Math.max(localDeletedAt, remoteDeletedAt);

    if (remoteDeletedAt > localDeletedAt) {
      deletedNotes.set(id, remoteDeletedAt);
      localChanged = true;
    } else if (localDeletedAt > remoteDeletedAt) {
      remoteNeedsUpdate = true;
    }

    const localNote = notesStore.get(id);
    if (localNote && latestDeletedAt >= (localNote.timestamp || 0)) {
      notesStore.delete(id);
      noteManager.closeById(id);
      localChanged = true;
    }

    const remoteNote = remoteNotes[id];
    if (remoteNote && latestDeletedAt >= (remoteNote.timestamp || 0)) {
      remoteNeedsUpdate = true;
    }
  }

  const allNoteIds = new Set([
    ...notesStore.keys(),
    ...Object.keys(remoteNotes),
  ]);
  for (const id of allNoteIds) {
    const localNote = notesStore.get(id);
    const remoteNote = remoteNotes[id];
    const latestDeletedAt = deletedNotes.get(id) || 0;
    const localTime = localNote?.timestamp || 0;
    const remoteTime = remoteNote?.timestamp || 0;

    if (latestDeletedAt >= localTime && latestDeletedAt >= remoteTime) {
      continue;
    }

    if (remoteNote && (!localNote || remoteTime > localTime)) {
      applyRemoteNote(remoteNote, noteManager);
      localChanged = true;
    } else if (localNote && (!remoteNote || localTime > remoteTime)) {
      remoteNeedsUpdate = true;
    }
  }

  if (localChanged) {
    syncData();
  }
  if (remoteNeedsUpdate) {
    reply("SYNC_SNAPSHOT", buildSnapshot());
  }
}

function handleSyncMessage(action, payload, reply, noteManager) {
  switch (action) {
    case "INSERT": {
      if (!payload?.id) break;
      const incomingTime = payload.timestamp || 0;
      if ((deletedNotes.get(payload.id) || 0) >= incomingTime) {
        break;
      }
      const existing = notesStore.get(payload.id);
      if (existing && (existing.timestamp || 0) > incomingTime) {
        break;
      }
      deletedNotes.delete(payload.id);
      applyRemoteNote(payload, noteManager);
      syncData();
      break;
    }

    case "DELETE": {
      if (!payload?.id) break;
      const deletedAt = payload.deletedAt || Date.now();
      const existingNote = notesStore.get(payload.id);
      if (existingNote && (existingNote.timestamp || 0) > deletedAt) {
        reply("INSERT", existingNote);
        break;
      }
      if (deletedAt > (deletedNotes.get(payload.id) || 0)) {
        deletedNotes.set(payload.id, deletedAt);
      }
      notesStore.delete(payload.id);
      syncData();
      noteManager.closeById(payload.id);
      break;
    }

    case "CLEAR": {
      const clearedAt = payload?.clearedAt || Date.now();
      for (const [id, note] of notesStore) {
        if ((note.timestamp || 0) <= clearedAt) {
          deletedNotes.set(id, Math.max(deletedNotes.get(id) || 0, clearedAt));
          notesStore.delete(id);
          noteManager.closeById(id);
        }
      }
      syncData();
      break;
    }

    case "WIPE_TOMBSTONES":
      deletedNotes.clear();
      syncData();
      break;

    case "UPDATE": {
      if (!payload?.id) break;
      const existingNote = notesStore.get(payload.id);
      if (!existingNote) {
        reply("SYNC_REQUEST", {});
        break;
      }
      if (
        payload.timestamp &&
        existingNote.timestamp &&
        payload.timestamp < existingNote.timestamp
      ) {
        break;
      }
      const updatedNote = {
        ...existingNote,
        ...payload,
        timestamp: payload.timestamp || Date.now(),
      };
      notesStore.set(payload.id, updatedNote);

      if (
        payload.content !== undefined ||
        payload.colour !== undefined ||
        payload.canvas_json !== undefined ||
        payload.isFinal
      ) {
        syncData();
      }
      if (
        payload.content !== undefined ||
        payload.colour !== undefined ||
        payload.canvas_json !== undefined
      ) {
        noteManager.sendContent(payload.id, updatedNote);
      }
      if (payload.x_pos !== undefined && payload.y_pos !== undefined) {
        noteManager.moveProgrammatically(
          payload.id,
          payload.x_pos,
          payload.y_pos,
        );
      }
      break;
    }

    case "SYNC_REQUEST":
      reply("SYNC_SNAPSHOT", buildSnapshot());
      break;

    case "SYNC_SNAPSHOT":
    case "SYNC_RESPONSE":
      reconcileSnapshot(payload, noteManager, reply);
      break;
  }
}

export function broadcastUDP(action, payload) {
  if (!syncClient) return;
  syncClient.broadcast(action, payload);
}

export async function initUDP({ noteManager, passphrase }) {
  if (!passphrase) {
    throw new Error("A workspace passphrase is required to start LAN sync");
  }
  if (syncClient) {
    syncClient.close();
  }
  syncClient = createLanSync({
    instanceId: INSTANCE_ID,
    passphrase,
    getSnapshot: buildSnapshot,
    onMessage: (action, payload, reply) => {
      handleSyncMessage(action, payload, reply, noteManager);
    },
  });
  await syncClient.start();
}

export function closeUDP() {
  if (!syncClient) return;
  syncClient.close();
  syncClient = null;
}
