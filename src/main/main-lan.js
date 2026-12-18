import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';

// UDP Multicast Configuration
const UDP_PORT = 41234;
const MULTICAST_ADDR = "239.255.255.250"; // Local network multicast address SSDP
const INSTANCE_ID = crypto.randomUUID(); // Prevent processing our own broadcasts

const udpSocket = dgram.createSocket({ type: "udp4", reuseAddr: true });

let mainWindow;
let activeWindows = new Map();
const moveTimeouts = new Map();
const activeDrags = new Set();
const programmaticMoves = new Set();
const lastBroadcastTimes = new Map(); // Tracks throttle timing per note
const DRAG_THROTTLE_MS = 40; // ~25 FPS smooth live updates
let notesStore = new Map(); // In-memory store replacing the Supabase table
let deletedNotes = new Map(); // Stores id -> timestamp of deletion


const profileArg = process.argv.find((arg) => arg.startsWith("--profile="));
const profileName = profileArg ? profileArg.slice("--profile=".length).trim() : null;

if (profileName) {
  app.setPath("userData", path.join(app.getPath("temp"), `sticky-notes-${profileName}`));
}

const TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function pruneDeletedNotes() {
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  for (const [id, deletedAt] of deletedNotes.entries()) {
    if (deletedAt < cutoff) {
      deletedNotes.delete(id);
    }
  }
}

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

// Helper to broadcast JSON messages over UDP
function broadcastUDP(action, payload) {
  const message = Buffer.from(
    JSON.stringify({
      sender: INSTANCE_ID,
      action,
      payload,
    })
  );

  const localIPs = getLocalIPs();
  localIPs.forEach((ip) => {
    udpSocket.setMulticastInterface(ip);
    udpSocket.send(message, 0, message.length, UDP_PORT, MULTICAST_ADDR, (err) => {
      if (err) console.error(`UDP Broadcast Error on ${ip}:`, err);
    });
  });
}


// Initialize UDP Listener
function initUDP() {
  udpSocket.on("error", (err) => {
    console.error(`UDP socket error:\n${err.stack}`);
    udpSocket.close();
  });

  udpSocket.on("message", (msg) => {
    try {
      const data = JSON.parse(msg.toString());
      // Ignore messages sent by this exact app instance
      if (data.sender === INSTANCE_ID) return;

      const { action, payload } = data;

      switch (action) {
        case "INSERT":
          // Ignore if we already know this note was deleted more recently
          if ((deletedNotes.get(payload.id) || 0) >= (payload.timestamp || 0)) {
            break;
          }
          deletedNotes.delete(payload.id);
          notesStore.set(payload.id, payload);
          syncData();
          if (!activeWindows.has(payload.id)) {
            createNote(
              payload.id,
              payload.content,
              payload.x_pos,
              payload.y_pos,
              payload.colour,
              payload.type,
              payload.canvas_json
            );
          }
          break;

        case "DELETE":
          notesStore.delete(payload.id);
          deletedNotes.set(payload.id, payload.deletedAt || Date.now());
          syncData();
          const winToDelete = activeWindows.get(payload.id);
          if (winToDelete && !winToDelete.isDestroyed()) winToDelete.close();
          break;
        
        case "CLEAR": {
          const clearedAt = payload.clearedAt || Date.now();
          
          // Record a deletion tombstone for every note being cleared so offline peers delete them too
          notesStore.forEach((_, id) => {
            deletedNotes.set(id, clearedAt);
          });
          notesStore.clear();
          syncData();
          const allWindows = BrowserWindow.getAllWindows();
          allWindows.forEach((win) => {
            if (win && !win.isDestroyed() && win !== mainWindow) {
              win.close();
            }
          });
          break;
        }

        case "WIPE_TOMBSTONES":
          deletedNotes.clear();
          syncData();
          break;

        case "UPDATE":
          // Prevent partial drag packets from creating a broken "ghost note" if the note was already deleted
          if (!notesStore.has(payload.id)) {
            break;
          }

          const existingNote = notesStore.get(payload.id);
          if (payload.timestamp && existingNote.timestamp && payload.timestamp < existingNote.timestamp) {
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

          const winToUpdate = activeWindows.get(payload.id);
          if (winToUpdate && !winToUpdate.isDestroyed()) {
            if (
              payload.content !== undefined ||
              payload.colour !== undefined ||
              payload.canvas_json !== undefined
            ) {
              winToUpdate.webContents.send("load-note-content", updatedNote);
            }
            if (
              payload.x_pos !== undefined &&
              payload.y_pos !== undefined &&
              !activeDrags.has(payload.id)
            ) {
              programmaticMoves.add(payload.id);
              winToUpdate.setBounds({
                x: Math.round(payload.x_pos),
                y: Math.round(payload.y_pos),
                width: 250,
                height: 250,
              });
            }
          }
          break;

        case "SYNC_REQUEST":
          broadcastUDP("SYNC_RESPONSE", {
            notes: Object.fromEntries(notesStore),
            deletedNotes: Object.fromEntries(deletedNotes),
          });
          break;

        case "SYNC_RESPONSE": {
          const remoteNotes = payload.notes || {};
          const remoteDeleted = payload.deletedNotes || {};
          let localChanged = false;
          let remoteNeedsUpdate = false;

          // 1. Reconcile Deletions (Both Directions)
          const allDeletedIds = new Set([
            ...deletedNotes.keys(),
            ...Object.keys(remoteDeleted),
          ]);

          allDeletedIds.forEach((id) => {
            const localDeletedAt = deletedNotes.get(id) || 0;
            const remoteDeletedAt = remoteDeleted[id] || 0;
            const latestDeletedAt = Math.max(localDeletedAt, remoteDeletedAt);

            if (remoteDeletedAt > localDeletedAt) {
              deletedNotes.set(id, remoteDeletedAt);
              localChanged = true;
            } else if (localDeletedAt > remoteDeletedAt) {
              remoteNeedsUpdate = true;
            }

            // Remove local note if a deletion is newer than our local note's timestamp
            const localNote = notesStore.get(id);
            if (localNote && latestDeletedAt >= (localNote.timestamp || 0)) {
              notesStore.delete(id);
              const win = activeWindows.get(id);
              if (win && !win.isDestroyed()) win.close();
              localChanged = true;
            }

            // Check if remote peer still has a note that should be deleted
            const remoteNote = remoteNotes[id];
            if (remoteNote && latestDeletedAt >= (remoteNote.timestamp || 0)) {
              remoteNeedsUpdate = true;
            }
          });

          // 2. Reconcile Active Notes (Both Directions)
          const allNoteIds = new Set([
            ...notesStore.keys(),
            ...Object.keys(remoteNotes),
          ]);

          allNoteIds.forEach((id) => {
            const localNote = notesStore.get(id);
            const remoteNote = remoteNotes[id];
            const latestDeletedAt = deletedNotes.get(id) || 0;

            const localTime = localNote?.timestamp || 0;
            const remoteTime = remoteNote?.timestamp || 0;

            // Skip if this note was deleted more recently than both versions
            if (latestDeletedAt >= localTime && latestDeletedAt >= remoteTime) {
              return;
            }

            if (remoteNote && (!localNote || remoteTime > localTime)) {
              // Remote has a newer version -> update our local store & UI
              notesStore.set(id, remoteNote);
              localChanged = true;

              const win = activeWindows.get(id);
              if (win && !win.isDestroyed()) {
                win.webContents.send("load-note-content", remoteNote);
                if (remoteNote.x_pos !== undefined && remoteNote.y_pos !== undefined) {
                  programmaticMoves.add(id);
                  win.setBounds({
                    x: Math.round(remoteNote.x_pos),
                    y: Math.round(remoteNote.y_pos),
                    width: 250,
                    height: 250,
                  });
                }
              } else {
                createNote(
                  remoteNote.id,
                  remoteNote.content,
                  remoteNote.x_pos,
                  remoteNote.y_pos,
                  remoteNote.colour,
                  remoteNote.type,
                  remoteNote.canvas_json
                );
              }
            } else if (localNote && (!remoteNote || localTime > remoteTime)) {
              // We have a newer version (or a note remote doesn't have) -> push back!
              remoteNeedsUpdate = true;
            }
          });

          if (localChanged) {
            syncData();
          }

          // If we held newer edits/deletions from while the other peer was offline, push them back
          if (remoteNeedsUpdate) {
            broadcastUDP("SYNC_RESPONSE", {
              notes: Object.fromEntries(notesStore),
              deletedNotes: Object.fromEntries(deletedNotes),
            });
          }
          break;
        }
      }
    } catch (err) {
      console.error("Failed to parse incoming UDP message:", err);
    }
  });

  udpSocket.bind(UDP_PORT, () => {
    const localIPs = getLocalIPs();
    
    localIPs.forEach((ip) => {
      try {
        udpSocket.addMembership(MULTICAST_ADDR, ip);
        console.log(`Joined multicast ${MULTICAST_ADDR} on interface ${ip}`);
      } catch (err) {
        console.warn(`Could not join multicast on ${ip}:`, err.message);
      }
    });

    // Set Time-To-Live so packets can traverse local network switches
    udpSocket.setMulticastTTL(128);
    udpSocket.setMulticastLoopback(true);

    broadcastUDP("SYNC_REQUEST", {});
  });
}

function emptyData() {
  return { notes: {}, deletedNotes: {}, colours: [] };
}

function getProjectRoot() {
  const appPath = path.resolve(app.getAppPath());
  const outMain = path.join("out", "main");
  return appPath.endsWith(outMain)
    ? path.resolve(appPath, "..", "..")
    : appPath;
}

function getDataPath() {
  const baseDir = app.isPackaged ? app.getPath("userData") : getProjectRoot();
  const dataDir = profileName
    ? path.join(baseDir, "data", `profile-${profileName}`)
    : path.join(baseDir, "data");

  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, "data.json");
}

function readDataFile() {
  const filePath = getDataPath();
  if (!fs.existsSync(filePath)) return emptyData();

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { ...emptyData(), ...parsed };
  } catch (err) {
    console.error('Failed to read or parse data.json:', err);
    return emptyData();
  }
}

function writeDataFile(data) {
  const filePath = getDataPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function pullColours() {
  const fullData = readDataFile();
  return Array.isArray(fullData.colours) ? fullData.colours : [];
}

function pushColours(colour) {
  const fullData = readDataFile();
  const colours = Array.isArray(fullData.colours) ? fullData.colours : [];

  fullData.colours = [colour, ...colours.filter((c) => c !== colour)].slice(0, 4);
  writeDataFile(fullData);
}

function clearColours() {
  if (!fs.existsSync(getDataPath())) return;

  const fullData = readDataFile();
  fullData.colours = [];
  writeDataFile(fullData);
}

function syncData() {
  pruneDeletedNotes();
  const fullData = readDataFile();

  fullData.notes = Object.fromEntries(notesStore);
  fullData.deletedNotes = Object.fromEntries(deletedNotes);
  writeDataFile(fullData);
}

function pullData() {
  const fullData = readDataFile();
  notesStore = new Map(Object.entries(fullData.notes || {}));
  deletedNotes = new Map(Object.entries(fullData.deletedNotes || {}));

  notesStore.forEach((row) => {
    // Safety guard: never spawn a ghost note missing core fields
    if (!row.id || row.x_pos === undefined || row.y_pos === undefined) return;
    createNote(
      row.id,
      row.content,
      row.x_pos,
      row.y_pos,
      row.colour,
      row.type,
      row.canvas_json
    );
  });
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const windowWidth = 200;
  const windowHeight = 300;

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    x: 0,
    y: height - windowHeight,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../preload/terminalPreload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/terminal/index.html`);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/terminal/index.html'));
  }
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  });
}

ipcMain.on("disable-click-through", (event) => {
  if (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) {
    mainWindow.setIgnoreMouseEvents(false);
  }
});

ipcMain.on("enable-click-through", (event) => {
  if (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  }
});

ipcMain.on("close-terminal", (event) => {
  if (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) {
    if (process.platform !== "darwin") app.quit();
  }
});

function animateWindowToCenter(win, duration = Math.floor(Math.random() * 200) + 300) {
  if (!win || win.isDestroyed()) return;

  const startBounds = win.getBounds();
  const display = screen.getDisplayMatching(startBounds);
  const { x: areaX, y: areaY, width: areaW, height: areaH } = display.workArea;

  const targetX = Math.floor(Math.random() * 20) - 10 + Math.round(areaX + (areaW - startBounds.width) / 2);
  const targetY = Math.floor(Math.random() * 20) - 10 + Math.round(areaY + (areaH - startBounds.height) / 2);

  const startTime = performance.now();

  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  const interval = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(interval);
      return;
    }

    const elapsed = performance.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = easeOutCubic(progress);

    const currentX = Math.round(startBounds.x + (targetX - startBounds.x) * eased);
    const currentY = Math.round(startBounds.y + (targetY - startBounds.y) * eased);

    win.setBounds({
      x: currentX,
      y: currentY,
      width: startBounds.width,
      height: startBounds.height,
    });

    if (progress >= 1) {
      clearInterval(interval);
    }
  }, 1000 / 60);
}

function animateWindowScatter(win, duration = Math.floor(Math.random() * 200) + 300) {
  if (!win || win.isDestroyed()) return;

  const startBounds = win.getBounds();
  const display = screen.getDisplayMatching(startBounds);
  const { x: areaX, y: areaY, width: areaW, height: areaH } = display.workArea;

  // Calculate maximum valid coordinates so the window stays fully on screen
  const maxX = Math.max(0, areaW - startBounds.width);
  const maxY = Math.max(0, areaH - startBounds.height);

  // Pick a random target position within the work area
  const targetX = areaX + Math.floor(Math.random() * (maxX + 1));
  const targetY = areaY + Math.floor(Math.random() * (maxY + 1));

  const startTime = performance.now();
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  const interval = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(interval);
      return;
    }

    const elapsed = performance.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = easeOutCubic(progress);

    const currentX = Math.round(startBounds.x + (targetX - startBounds.x) * eased);
    const currentY = Math.round(startBounds.y + (targetY - startBounds.y) * eased);

    win.setBounds({
      x: currentX,
      y: currentY,
      width: startBounds.width,
      height: startBounds.height,
    });

    if (progress >= 1) {
      clearInterval(interval);
    }
  }, 1000 / 60);
}

function createNote(id, content, x, y, colour, type, canvas_json) {
  if (activeWindows.has(id)) return;

  const win = new BrowserWindow({
    width: 250,
    height: 250,
    minWidth: 250,
    maxWidth: 250,
    minHeight: 250,
    maxHeight: 250,
    x: x ?? 200,
    y: y ?? 200,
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
    win.loadFile(path.join(__dirname, '../renderer/note/note.html'));
  }
  activeWindows.set(id, win);
  win.setAlwaysOnTop(true, "screen-saver");

  pushColours(colour);
  win.webContents.on("did-finish-load", () => {
    const latestNote = notesStore.get(id) || {
      id,
      content,
      colour,
      type,
      canvas_json,
    };
    win.webContents.send("load-note-content", latestNote);
    const colours = pullColours();
    win.webContents.send("load-colour-choice", colours);
  });

  win.once("ready-to-show", () => {
    win.show();
  });

  win.on("move", () => {
    // Ignore moves triggered by incoming UDP packets
    if (programmaticMoves.has(id)) {
      programmaticMoves.delete(id);
      return;
    }

    activeDrags.add(id);
    const now = Date.now();
    const lastSent = lastBroadcastTimes.get(id) || 0;

    // Broadcast live position every 40ms while dragging
    if (now - lastSent >= DRAG_THROTTLE_MS) {
      lastBroadcastTimes.set(id, now);
      const [x_pos, y_pos] = win.getPosition();
      broadcastUDP("UPDATE", {
        id,
        x_pos,
        y_pos,
        timestamp: now,
        isFinal: false,
      });
    }

    // Save to disk & guarantee final resting position 250ms after drop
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

      broadcastUDP("UPDATE", {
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
}

// Helper to spawn a note locally AND broadcast it to UDP peers
function spawnAndBroadcastNote(data) {
  const now = Date.now();
  const newNote = {
    id: crypto.randomUUID(),
    content: data.content,
    x_pos: Math.floor(Math.random() * 500) + 100,
    y_pos: Math.floor(Math.random() * 500) + 100,
    colour: data.colour,
    type: data.type,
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
    newNote.canvas_json
  );

  broadcastUDP("INSERT", newNote);
  return newNote;
}

ipcMain.handle("create-new-note", async (_, data) => {
  return spawnAndBroadcastNote(data);
});

ipcMain.handle("close-and-delete-note", async (_, id) => {
  const deletedAt = Date.now();
  notesStore.delete(id);
  deletedNotes.set(id, deletedAt);
  syncData();

  const win = activeWindows.get(id);
  if (win && !win.isDestroyed()) {
    win.close();
  }

  broadcastUDP("DELETE", { id, deletedAt });
});

ipcMain.handle("update-note-content", async (event, data) => {
  try {
    const now = Date.now();
    const updateData = {
      id: data.id,
      colour: data.colour,
      timestamp: now,
    };

    switch (data.type) {
      case 1:
        updateData.content = data.content;
        break;
      case 2:
        updateData.canvas_json = data.canvas_json;
        break;
      default:
        throw new Error(`Invalid data type: ${data.type}`);
    }

    const existing = notesStore.get(data.id) || {};
    notesStore.set(data.id, { ...existing, ...updateData });
    syncData();

    broadcastUDP("UPDATE", updateData);
    return { success: true };
  } catch (err) {
    console.error("Failed to update note:", err);
    return { success: false, error: err.message };
  }
});

app.whenReady().then(() => {
  pullData();
  createWindow();
  initUDP();

  ipcMain.on("execute-custom-command", async (event, command) => {
    console.log(`Command received: ${JSON.stringify(command)}`);
    if (!command || typeof command.command !== "string" || !command.command.trim()) return;
    const baseCommand = command.command.trim().toLowerCase();

    try {
      switch (baseCommand) {
        case "help":
        case "help colour":
        case "create": {
          const note = spawnAndBroadcastNote({
            content: command.text,
            colour: command.colour || "yellow",
            type: parseInt(command.type, 10),
          });
          console.log("Note created successfully:", note);
          event.reply("execute-custom-command-success", "Note created successfully.");
          break;
        }

        case "show": {
          // Re-open any locally stored notes and request missing notes from peers
          notesStore.forEach((row) => {
            createNote(
              row.id,
              row.content,
              row.x_pos,
              row.y_pos,
              row.colour,
              row.type,
              row.canvas_json,
            );
          });
          broadcastUDP("SYNC_REQUEST", {});
          event.reply("execute-custom-command-success", "Requested latest notes via UDP.");
          break;
        }
        case "hide": {
          const allWindows = BrowserWindow.getAllWindows();
          allWindows.forEach((win) => {
            if (typeof mainWindow !== "undefined" && win !== mainWindow) {
              win.close();
            }
          });
          event.reply("execute-custom-command-success", "Hidden all notes.");
          break;
        }
        case "clear": {
          // delete every note
          const clearedAt = Date.now();
          notesStore.forEach((_, id) => {
            deletedNotes.set(id, clearedAt);
          });
          notesStore.clear();
          syncData();

          BrowserWindow.getAllWindows().forEach((win) => {
            if (win && !win.isDestroyed() && win !== mainWindow) {
              win.close();
            }
          });

          broadcastUDP("CLEAR", { clearedAt });
          event.reply("execute-custom-command-success", "Destroyed all notes.");
          break;
        }
        case "delete": {
          const now = Date.now();
          let deleted = false;
          const remainingNotes = [];

          notesStore.forEach((note, id) => {
            if (command.colour && note.colour === command.colour) {
              deleted = true;
              deletedNotes.set(id, now);
              notesStore.delete(id);

              const win = activeWindows.get(id);
              if (win && !win.isDestroyed()) {
                win.close();
              }
              broadcastUDP("DELETE", { id, deletedAt: now });
            } else {
              remainingNotes.push({ id, ...note });
            }
          });

          if (deleted) {
            syncData();
            event.reply(
              "execute-custom-command-success",
              `Deleted notes matching colour: ${command.colour}`
            );
          } else if (remainingNotes.length > 0) {
            // Fallback: delete the most recently updated/created note
            remainingNotes.sort(
              (a, b) =>
                (b.timestamp || 0) -
                (a.timestamp || 0)
            );

            const mostRecent = remainingNotes[0];
            deletedNotes.set(mostRecent.id, now);
            notesStore.delete(mostRecent.id);

            const win = activeWindows.get(mostRecent.id);
            if (win && !win.isDestroyed()) {
              win.close();
            }
            broadcastUDP("DELETE", { id: mostRecent.id, deletedAt: now });

            syncData();
            event.reply(
              "execute-custom-command-success",
              "Deleted the most recent note."
            );
          } else {
            event.reply("execute-custom-command-error", "No notes found to delete.");
          }
          break;
        }

        case "wipe": {
          deletedNotes.clear();
          syncData();
          clearColours();
          broadcastUDP("WIPE_TOMBSTONES", {});
          event.reply("execute-custom-command-success", "Wiped note history.");
          break;
        }

        case "center": {
          const allWindows = BrowserWindow.getAllWindows();
          allWindows.forEach((win) => {
            if (typeof mainWindow !== "undefined" && win !== mainWindow) {
              animateWindowToCenter(win);

            }
          });
          event.reply("execute-custom-command-success", "Centered all notes.");
          break;
        }

        case "scatter": {
          const allWindows = BrowserWindow.getAllWindows();
          allWindows.forEach((win) => {
            if (typeof mainWindow !== "undefined" && win !== mainWindow) {
              animateWindowScatter(win);

            }
          });
          event.reply("execute-custom-command-success", "Scattered all notes.");
          break;
        }

        case "recolour": {
          if (command.colour) {
            const now = Date.now();

            notesStore.forEach((note, id) => {
              const updateData = {
                id,
                colour: command.colour,
                timestamp: now,
              };

              const updatedNote = { ...note, ...updateData };
              notesStore.set(id, updatedNote);

              const win = activeWindows.get(id);
              if (win && !win.isDestroyed()) {
                win.webContents.send("load-note-content", updatedNote);
              }

              broadcastUDP("UPDATE", updateData);
            });

            syncData();
            event.reply("execute-custom-command-success", `Recoloured all notes to ${command.colour}.`);
          } else {
            event.reply("execute-custom-command-error", "No colour provided.");
          }
          
          break;
        }

        default: {
          console.log(`Unknown command: ${baseCommand}`);
          event.reply("execute-custom-command-error", `Unknown command: ${baseCommand}`);
          break;
        }
      }
    } catch (error) {
      console.error("An error occurred inside the ipcMain handler:", error);
      event.reply("execute-custom-command-error", error.message);
    }
  });
});

app.on("before-quit", () => {
  if (moveTimeouts.size > 0) {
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
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    try {
      udpSocket.close();
    } catch (_) {}
    app.quit();
  }
});

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

