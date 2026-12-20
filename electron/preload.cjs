const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('atelierDesktop', {
  isDesktop: true,
  platform: process.platform,
  whisper: {
    getStatus: () => ipcRenderer.invoke('whisper:get-status'),
    downloadModel: (modelId) => ipcRenderer.invoke('whisper:download-model', { modelId }),
    cancelDownload: () => ipcRenderer.invoke('whisper:cancel-download'),
    deleteModel: (modelId) => ipcRenderer.invoke('whisper:delete-model', { modelId }),
    pickAudioFile: () => ipcRenderer.invoke('whisper:pick-audio-file'),
    transcribeBuffer: (payload) => ipcRenderer.invoke('whisper:transcribe-buffer', payload),
    transcribePath: (payload) => ipcRenderer.invoke('whisper:transcribe-path', payload),
    cancelTranscription: () => ipcRenderer.invoke('whisper:cancel-transcription'),
    onDownloadProgress: (cb) => {
      const listener = (_event, data) => cb(data);
      ipcRenderer.on('whisper:download-progress', listener);
      return () => ipcRenderer.removeListener('whisper:download-progress', listener);
    },
    onTranscribeProgress: (cb) => {
      const listener = (_event, data) => cb(data);
      ipcRenderer.on('whisper:transcribe-progress', listener);
      return () => ipcRenderer.removeListener('whisper:transcribe-progress', listener);
    },
  },
  webclip: {
    fetchUrl: (url) => ipcRenderer.invoke('webclip:fetch-url', { url }),
  },
  vault: {
    getInfo: () => ipcRenderer.invoke('vault:get-info'),
    chooseFolder: () => ipcRenderer.invoke('vault:choose-folder'),
    clearFolder: () => ipcRenderer.invoke('vault:clear-folder'),
    saveAll: (payload) =>
      Array.isArray(payload)
        ? ipcRenderer.invoke('vault:save-all', { pages: payload })
        : ipcRenderer.invoke('vault:save-all', payload),
    loadAll: () => ipcRenderer.invoke('vault:load-all'),
    exportMarkdownDir: (files) => ipcRenderer.invoke('vault:export-markdown-dir', { files }),
    saveBackup: (payload) => ipcRenderer.invoke('vault:save-backup', payload),
    listBackups: () => ipcRenderer.invoke('vault:list-backups'),
    loadBackup: (fileName) => ipcRenderer.invoke('vault:load-backup', { fileName }),
    saveAttachment: (payload) => ipcRenderer.invoke('vault:save-attachment', payload),
    loadAttachment: (fileName) => ipcRenderer.invoke('vault:load-attachment', { fileName }),
    deleteAttachment: (fileName) => ipcRenderer.invoke('vault:delete-attachment', { fileName }),
  },
  onQuickCapture: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('quick-capture:open', listener);
    return () => ipcRenderer.removeListener('quick-capture:open', listener);
  },
});
