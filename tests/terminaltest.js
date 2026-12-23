const { app, BrowserWindow, ipcMain, screen } = require("electron");
const path = require("path");
const os = require("os");

let mainWindow;

function createWindow() {
  const { x, y, height } = screen.getPrimaryDisplay().workArea;
  const windowWidth = 200;
  const windowHeight = 300;

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    x,
    y: y + height - windowHeight,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../out/preload/terminalPreload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.loadFile(
    path.join(__dirname, "../out/renderer/terminal/index.html")
  );

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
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

app.whenReady().then(() => {
  createWindow();

  ipcMain.on("execute-custom-command", async (event, command) => {
    console.log(`Command received: ${JSON.stringify(command)}`);

    const baseCommand = command.command; // create, grab, hide
    if (baseCommand.length === 0) return;
    try {
      switch (baseCommand) {
        case "help":
          console.log("add help command here");
          break;

        case "create": {
          const randomX = Math.floor(Math.random() * 500) + 100;
          const randomY = Math.floor(Math.random() * 500) + 100;

          // Check flags or fall back to defaults
          const type = parseInt(command.type, 10);
          const noteText = command.text;
          const colour = command.colour;
          const { data, error } = await supabase
            .from("notes")
            .insert([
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

        case "grab":
          // Pulls all rows from notes
          callSupabase();
          event.reply("execute-custom-command-success", "Fetched latest notes.");
          break;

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

        default:
          console.log(`Unknown command: ${baseCommand}`);
          event.reply("execute-custom-command-error", `Unknown command: ${baseCommand}`);
          break;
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

ipcMain.on("lan-pairing:is-lan", (event) => {
  event.returnValue = true;
});
