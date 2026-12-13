const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    sendTerminalCommand: (data) => ipcRenderer.send('execute-custom-command', data),
    enableClickThrough: () => ipcRenderer.send('enable-click-through'),
    disableClickThrough: () => ipcRenderer.send('disable-click-through'),
    onCloseTerminal: () => ipcRenderer.send('close-terminal'),
    onCreateNote: (data) => ipcRenderer.invoke('create-new-note', data),
    onDeleteNote: (id) => ipcRenderer.invoke('close-and-delete-note', id),
    onUpdateContent: (data) => ipcRenderer.invoke('update-note-content', data),
    onLoadContent: (callback) => {
        ipcRenderer.removeAllListeners('load-note-content');
        ipcRenderer.on('load-note-content', (event, data) => callback(data));
    },
    onLoadColour: (callback) => {
        ipcRenderer.removeAllListeners('load-colour-choice');
        ipcRenderer.on('load-colour-choice', (event, data) => callback(data));
    },
    onRequestColour: (callback) => {
        ipcRenderer.on('request-frontend-data', async (_event, requestPayload) => {
        const responseData = await callback(requestPayload);
        ipcRenderer.send('frontend-data-response', responseData);
        });
    }
});