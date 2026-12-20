import { app, ipcMain } from "electron";

export function registerTerminalIpc({ getTerminalWindow }) {
  ipcMain.on("disable-click-through", (event) => {
    const terminalWin = getTerminalWindow();
    if (terminalWin && event.sender === terminalWin.webContents) {
      terminalWin.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on("enable-click-through", (event) => {
    const terminalWin = getTerminalWindow();
    if (terminalWin && event.sender === terminalWin.webContents) {
      terminalWin.setIgnoreMouseEvents(true, { forward: true });
    }
  });

  ipcMain.on("close-terminal", (event) => {
    const terminalWin = getTerminalWindow();
    if (terminalWin && event.sender === terminalWin.webContents) {
      if (process.platform !== "darwin") app.quit();
    }
  });
}
