const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  enableClickThrough: () => ipcRenderer.send('enable-click-through'),
  disableClickThrough: () => ipcRenderer.send('disable-click-through'),

  notifyReady: () => ipcRenderer.send('note-ready'),

  onCreateNote: (data) => ipcRenderer.invoke('create-new-note', {
    content: data?.content == null ? null : String(data.content),
    colour: String(data?.colour ?? 'yellow'),
    type: Number(data?.type ?? 1),
    canvas_json: data?.canvas_json ?? null,
  }),

  onDeleteNote: (id) => {
    if (typeof id !== 'string' && typeof id !== 'number') return;
    return ipcRenderer.invoke('close-and-delete-note', id);
  },

  onUpdateContent: (data) => ipcRenderer.invoke('update-note-content', {
    id: data?.id,
    content: data?.content == null ? null : String(data.content),
    colour: String(data?.colour ?? 'yellow'),
    type: Number(data?.type ?? 1),
    canvas_json: data?.canvas_json ?? null,
  }),

  onLoadContent: (callback) => {
    const sub = (_event, data) => callback(data);
    ipcRenderer.on('load-note-content', sub);
    return () => ipcRenderer.removeListener('load-note-content', sub);
  },

  onLoadColour: (callback) => {
    const sub = (_event, data) => callback(data);
    ipcRenderer.on('load-colour-choice', sub);
    return () => ipcRenderer.removeListener('load-colour-choice', sub);
  },
});