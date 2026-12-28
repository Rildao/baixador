// Ponte segura entre a interface e o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (arg) => ipcRenderer.invoke(ch, arg);

contextBridge.exposeInMainWorld('baixador', {
  link: { probe: call('link:probe'), detect: call('link:detect') },
  image: { fetch: call('image:fetch') },
  save: { choose: call('save:choose'), auto: call('save:auto'), lastDir: call('save:lastDir') },
  queue: {
    add: call('queue:add'),
    cancel: call('queue:cancel'),
    retry: call('queue:retry'),
    onUpdate: (cb) => ipcRenderer.on('queue:update', (_e, item) => cb(item)),
  },
  history: { list: call('history:list'), remove: call('history:remove'), clear: call('history:clear') },
  file: { open: call('file:open'), show: call('file:show') },
  engines: { update: call('engines:update') },
  accounts: { status: call('accounts:status'), connect: call('accounts:connect'), disconnect: call('accounts:disconnect') },
});
