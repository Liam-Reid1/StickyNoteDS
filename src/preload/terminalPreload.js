const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  sendTerminalCommand: (data) => {
    if (!data || typeof data !== 'object') return;
    ipcRenderer.send('execute-custom-command', {
      command: String(data.command ?? '').slice(0, 16),
      type: Number(data.type ?? 1),
      colour: data.colour ? String(data.colour).slice(0, 11) : null,
      text: data.text !== null && data.text !== undefined ? String(data.text).slice(0, 1000) : null
    });
  },
  enableClickThrough: () => ipcRenderer.send('enable-click-through'),
  disableClickThrough: () => ipcRenderer.send('disable-click-through'),
  onCloseTerminal: () => ipcRenderer.send('close-terminal'),
  onCommandSuccess: (callback) => {
    const sub = (_event, msg) => callback(String(msg));
    ipcRenderer.on('execute-custom-command-success', sub);
    return () => ipcRenderer.removeListener('execute-custom-command-success', sub);
  },
  onCommandError: (callback) => {
    const sub = (_event, err) => callback(String(err));
    ipcRenderer.on('execute-custom-command-error', sub);
    return () => ipcRenderer.removeListener('execute-custom-command-error', sub);
  }
});

contextBridge.exposeInMainWorld('lanPairing', {
  isLan: ipcRenderer.sendSync('lan-pairing:is-lan'),
  onPrompt: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, data) => handler(data);
    ipcRenderer.on('lan-pairing:prompt', listener);
    return () => ipcRenderer.removeListener('lan-pairing:prompt', listener);
  },
  submit: (code) => ipcRenderer.invoke('lan-pairing:submit', String(code ?? '').slice(0, 16))
});
