const { app, BrowserWindow, ipcMain, screen } = require("electron");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const fs = require("node:fs");
const CLIENT_ID = crypto.randomUUID(); // unique per running Electron instance

// posting env is bad
require("dotenv").config({
  path: app.isPackaged
    ? path.join(process.resourcesPath, ".env")
    : path.resolve(process.cwd(), ".env"),
});

const profileArg = process.argv.find((arg) => arg.startsWith("--profile="));
if (profileArg) {
  const profileName = profileArg.split("=")[1];
  app.setPath("userData", path.join(app.getPath("temp"), `sticky-notes-${profileName}`));
}

const DEFAULT_DATA = { notes: {}, deletedNotes: {}, colours: [] };

function getDataPath() {
  return profileArg
    ? path.join(app.getPath('userData'), 'data.json')
    : path.join(__dirname, 'data.json');
}

function readDataFile() {
  const filePath = getDataPath();
  if (!fs.existsSync(filePath)) return { ...DEFAULT_DATA };

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { ...DEFAULT_DATA, ...parsed };
  } catch (err) {
    console.error('Failed to read or parse data.json:', err);
    return { ...DEFAULT_DATA };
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

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

let mainWindow;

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
    resizable: false, // Keep false so the user can't manually drag resize it
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "terminalPreload.js"), // preload script for security
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadFile("index.html"); // Load your main file directly

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  });
}

ipcMain.on("disable-click-through", () => {
  mainWindow.setIgnoreMouseEvents(false);
});

ipcMain.on("enable-click-through", () => {
  mainWindow.setIgnoreMouseEvents(true, { forward: true });
});

ipcMain.on("close-terminal", () => {
  if (process.platform !== "darwin") app.quit();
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

let activeWindows = new Map();

const moveTimeouts = new Map();
const activeDrags = new Set();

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
    webPreferences: {
      preload: path.join(__dirname, "notePreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile("note.html");
  activeWindows.set(id, win);
  win.setAlwaysOnTop(true, "screen-saver");

  pushColours(colour);
  win.webContents.on("did-finish-load", () => {
    win.webContents.send("load-note-content", {
      id,
      content,
      colour,
      type,
      canvas_json,
    });
    const colours = pullColours();
    win.webContents.send("load-colour-choice", colours);
  });

  win.on("move", () => {
    activeDrags.add(id);

    if (moveTimeouts.has(id)) {
      clearTimeout(moveTimeouts.get(id));
    }

    const timeout = setTimeout(async () => {
      if (win.isDestroyed()) return;
      const [finalX, finalY] = win.getPosition();
      await moveSupabase(id, finalX, finalY);
      activeDrags.delete(id);
      moveTimeouts.delete(id);
    }, 300);

    moveTimeouts.set(id, timeout);
  });

  win.on("closed", () => {
    activeWindows.delete(id);
    activeDrags.delete(id);
    if (moveTimeouts.has(id)) {
      clearTimeout(moveTimeouts.get(id));
      moveTimeouts.delete(id);
    }
  });
}

function initSupabaseRealtime() {
  supabase
    .channel("schema-db-changes")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notes" }, (payload) => {
      const { id, content, x_pos, y_pos, colour, type, canvas_json } = payload.new;
      createNote(id, content, x_pos, y_pos, colour, type, canvas_json);
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "notes" }, (payload) => {
      const targetWin = activeWindows.get(payload.old.id);
      if (targetWin) targetWin.close();
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notes" }, (payload) => {
      const { id, content, x_pos, y_pos, colour, type, canvas_json, updated_by } = payload.new;

      // Ignore echoes from this own Electron instance
      if (updated_by === CLIENT_ID) return;

      const targetWin = activeWindows.get(id);
      if (!targetWin) return;

      targetWin.webContents.send("load-note-content", {
        id,
        content,
        colour,
        type,
        canvas_json,
      });

      // Only move if the local user isn't actively dragging this exact note right now
      if (!activeDrags.has(id)) {
        targetWin.setBounds({ x: x_pos, y: y_pos, width: 250, height: 250 });
      }
    })
    .subscribe();
}

async function moveSupabase(id, x_pos, y_pos) {
  try {
    const { data: result, error } = await supabase
      .from("notes")
      .update({ x_pos, y_pos, updated_by: CLIENT_ID })
      .eq("id", id);

    if (error) throw error;
    return { success: true, result };
  } catch (err) {
    console.error("Failed to update note:", err);
    return { success: false, error: err.message };
  }
}

async function callSupabase() {
  const { data: rows, error } = await supabase.from("notes").select("*");
  if (error) console.error(formatSupabaseError(error).message);
  if (rows) {
    for (const row of rows) {
      createNote(row.id, row.content, row.x_pos, row.y_pos, row.colour, row.type, row.canvas_json); // spawn each note on local
    }
  }
}

function formatSupabaseError(error) {
  if (!error) return null;
  if (typeof error.message === "string" && error.message.includes("<!DOCTYPE html>")) {
    return new Error("Database is waking up or unreachable (Cloudflare 526/5xx). Try again in a moment.");
  }
  return error;
}

// Bridge note user interface request to write back to Supabase
ipcMain.handle("create-new-note", async (_, data) => {
  try {
    const randomX = Math.floor(Math.random() * 500) + 100;
    const randomY = Math.floor(Math.random() * 500) + 100;
    const { error } = await supabase.from("notes").insert([
      {
        content: data.content,
        x_pos: randomX,
        y_pos: randomY,
        colour: data.colour,
        type: data.type,
        canvas_json: null,
      },
    ]);

    if (error) throw formatSupabaseError(error);
    return { success: true };
  } catch (err) {
    console.error("Failed to create note:", err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle("close-and-delete-note", async (_, id) => {
  try {
    const { error } = await supabase.from("notes").delete().eq("id", id);
    if (error) throw formatSupabaseError(error);
    return { success: true };
  } catch (err) {
    console.error("Failed to delete note:", err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle("update-note-content", async (event, data) => {
  try {
    const updateData = { colour: data.colour, updated_by: CLIENT_ID };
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
    const { data: result, error } = await supabase
      .from("notes")
      .update(updateData)
      .eq("id", data.id);

    if (error) throw error;
    return { success: true, result };
  } catch (err) {
    console.error("Failed to update note:", err);
    return { success: false, error: err.message };
  }
});

app.whenReady().then(() => {
  initSupabaseRealtime();
  createWindow();
  callSupabase();

  ipcMain.on("execute-custom-command", async (event, command) => {
    console.log(`Command received: ${JSON.stringify(command)}`);

    if (!command || typeof command.command !== "string" || !command.command.trim()) return;
    const baseCommand = command.command.trim().toLowerCase();
    try {
      switch (baseCommand) {
        case "help":
        case "help colour":
        case "create": {
          const randomX = Math.floor(Math.random() * 500) + 100;
          const randomY = Math.floor(Math.random() * 500) + 100;

          // Check flags or fall back to defaults
          const type = parseInt(command.type, 10);
          const noteText = command.text;
          const colour = command.colour || "yellow";
          const { data, error } = await supabase.from("notes").insert([
            {
              content: noteText,
              x_pos: randomX,
              y_pos: randomY,
              colour: colour,
              type: type,
              canvas_json: null,
            },
          ]);

          if (error) throw error;

          console.log("Note created successfully:", data);
          event.reply("execute-custom-command-success", "Note created successfully.");
          break;
        }

        case "show": {
          // Pulls all rows from notes
          callSupabase();
          event.reply("execute-custom-command-success", "Fetched latest notes.");
          break;
        }

        case "hide": {
          const allWindows = BrowserWindow.getAllWindows();
          allWindows.forEach((win) => {
            // Safely close note windows
            if (typeof mainWindow !== "undefined" && win !== mainWindow) {
              win.close();
            }
          });
          event.reply("execute-custom-command-success", "Hidden non-main windows.");
          break;
        }
        case "clear": {
          const allWindows = BrowserWindow.getAllWindows();
          allWindows.forEach((win) => {
            // Safely close note windows
            if (typeof mainWindow !== "undefined" && win !== mainWindow) {
              win.close();
            }
          });
          const { error } = await supabase.from("notes").delete().not("id", "is", null);
          if (error) throw error;
          event.reply("execute-custom-command-success", "Destroyed all notes.");
          break;
        }
        case 'delete': {
          if (command.colour) {
            // Delete all notes matching the colour directly in Supabase and return their IDs
            const { data: deletedNotes, error } = await supabase
              .from("notes")
              .delete()
              .eq("colour", command.colour)
              .select("id");

            if (error) throw error;

            if (deletedNotes && deletedNotes.length > 0) {
              // Close the corresponding windows if you track them in activeWindows
              deletedNotes.forEach(({ id }) => {
                const win = activeWindows?.get(id);
                if (win && !win.isDestroyed()) {
                  win.close();
                }
              });

              event.reply('execute-custom-command-success', `Deleted notes matching colour: ${command.colour}`);
              break;
            }
          }

          // Fallback: Fetch the most recently created note from Supabase
          const { data: recentNotes, error: fetchError } = await supabase
            .from("notes")
            .select("id")
            .order("created_at", { ascending: false })
            .limit(1);

          if (fetchError) throw fetchError;

          if (recentNotes && recentNotes.length > 0) {
            const mostRecentId = recentNotes[0].id;

            const { error: deleteError } = await supabase
              .from("notes")
              .delete()
              .eq("id", mostRecentId);

            if (deleteError) throw deleteError;

            const win = activeWindows?.get(mostRecentId);
            if (win && !win.isDestroyed()) {
              win.close();
            }

            event.reply('execute-custom-command-success', 'Deleted the most recent note.');
          } else {
            event.reply('execute-custom-command-error', 'No notes found to delete.');
          }
          break;
        }
        
        case "wipe": {
          clearColours();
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
          event.reply("execute-custom-command-success", "Hidden non-main windows.");
          break;
        }

        case "recolour": {
          if (command.colour) {
            const { data: updatedNotes, error } = await supabase
              .from("notes")
              .update({ colour: command.colour, updated_by: CLIENT_ID })
              .not("id", "is", null) 
              .select();

            if (error) throw error;

            if (updatedNotes && updatedNotes.length > 0) {
              updatedNotes.forEach((updatedNote) => {
                const win = activeWindows?.get(updatedNote.id);
                if (win && !win.isDestroyed()) {
                  win.webContents.send("load-note-content", updatedNote);
                }
              });
            }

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

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
