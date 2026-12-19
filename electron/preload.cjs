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
});
