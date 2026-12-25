const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('tetherboundDesktop', {
  platform: 'windows',
  isElectron: true,
});
