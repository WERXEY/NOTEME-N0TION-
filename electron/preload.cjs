const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('atelierDesktop', {
  isDesktop: true,
  platform: process.platform,
});
