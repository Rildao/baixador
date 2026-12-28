// Processo principal do app (Electron): liga a interface ao motor.
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { Accounts } = require('./app/accounts');
const { revealInExplorer } = require('./app/reveal');
const engine = require('./engine');

app.setName('Baixador');

// Autoteste da interface: BAIXADOR_SELFTEST=<pasta onde salvar os prints>
const SELFTEST = process.env.BAIXADOR_SELFTEST || null;
if (SELFTEST) app.disableHardwareAcceleration(); // prints confiáveis

let mainWin = null;
let accounts = null;
let queue = null;
let settings = {};
let history = [];

const userFile = (name) => path.join(app.getPath('userData'), name);
const readJson = (file, def) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return def; } };
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 1));
  fs.renameSync(file + '.tmp', file);
}

/** Login das contas conectadas (se houver). */
function auth() {
  const f = userFile('cookies.txt');
  return fs.existsSync(f) ? { cookiesFile: f } : {};
}

// ---------- Histórico ----------
const HISTORY_MAX = 300;
let saveTimer = null;
let saveHistory = function saveHistoryToDisk() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const done = history.filter((h) => !['queued', 'running'].includes(h.state)).slice(0, HISTORY_MAX);
    writeJson(userFile('history.json'), done);
  }, 500);
};
/** Remove dados de login antes de mandar para a tela ou salvar. */
function publicItem(s) {
  const { cookiesFile, cookiesFromBrowser, ...job } = s.job || {};
  return { ...s, job };
}
function upsertHistory(item) {
  const i = history.findIndex((h) => h.id === item.id);
  if (i >= 0) history[i] = item; else history.unshift(item);
  if (!['queued', 'running'].includes(item.state)) saveHistory();
}

// ---------- Janela ----------
function createWindow() {
  mainWin = new BrowserWindow({
    width: 900,
    height: 940,
    minWidth: 720,
    minHeight: 600,
    title: 'Baixador',
    backgroundColor: '#141414',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  // A janela principal só mostra a tela do app: arrastar um link para cima dela
  // não pode abrir o site aqui dentro, com acesso às funções do preload.
  mainWin.webContents.on('will-navigate', (e) => e.preventDefault());
  mainWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWin.loadFile(path.join(__dirname, 'ui', 'index.html'));
  if (SELFTEST) {
    mainWin.webContents.once('did-finish-load', () => {
      require('./selftest').run(mainWin, SELFTEST)
        .catch((e) => console.log('[selftest] ERRO', e))
        .finally(() => setTimeout(() => app.quit(), 1000));
    });
  }
}

// ---------- Leitura do link ----------
let currentProbe = null;
ipcMain.handle('link:probe', async (_e, url) => {
  currentProbe?.abort(); // link mudou: cancela a leitura anterior
  const ac = new AbortController();
  currentProbe = ac;
  try {
    const info = await engine.probe(url, { ...auth(), signal: ac.signal });
    info.allowed = engine.allowedFormats(info);
    return { ok: true, info };
  } catch (e) {
    return { ok: false, error: engine.toFriendly(e).toJSON() };
  } finally {
    if (currentProbe === ac) currentProbe = null;
  }
});

ipcMain.handle('link:detect', (_e, url) => engine.detect(url));

// Imagens remotas (thumb, carrossel) são baixadas aqui, porque alguns sites
// recusam carregar direto na tela.
const imgCache = new Map();
ipcMain.handle('image:fetch', async (_e, url) => {
  if (!/^https?:\/\//.test(String(url))) return null;
  if (imgCache.has(url)) return imgCache.get(url);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36' } });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || 'image/jpeg';
    const data = `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
    if (imgCache.size > 60) imgCache.delete(imgCache.keys().next().value);
    imgCache.set(url, data);
    return data;
  } catch { return null; }
});

// ---------- Destino ----------
ipcMain.handle('save:choose', async (_e, { name, ext }) => {
  if (SELFTEST) { // autoteste: simula a janela "Salvar como"
    const p = path.join(path.resolve(__dirname, '..', '.test-downloads'), `${name}.${ext}`);
    settings.lastDir = path.dirname(p);
    return p;
  }
  const dir = settings.lastDir && fs.existsSync(settings.lastDir) ? settings.lastDir : app.getPath('downloads');
  const r = await dialog.showSaveDialog(mainWin, {
    title: 'Salvar como',
    defaultPath: path.join(dir, `${name}.${ext}`),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'Todos os arquivos', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePath) return null;
  settings.lastDir = path.dirname(r.filePath);
  writeJson(userFile('settings.json'), settings);
  return r.filePath;
});

/** Alavanca "último destino": monta o caminho sem abrir a janela. */
ipcMain.handle('save:auto', (_e, { name }) => {
  if (!settings.lastDir || !fs.existsSync(settings.lastDir)) return null;
  return path.join(settings.lastDir, name);
});

ipcMain.handle('save:lastDir', () => (settings.lastDir && fs.existsSync(settings.lastDir) ? settings.lastDir : null));

// ---------- Fila ----------
ipcMain.handle('queue:add', (_e, { job, meta }) => {
  try {
    const trim = job.trim ? engine.normalizeTrim(job.trim, meta.duration) : null;
    const id = queue.add({ ...job, trim, ...auth() }, meta);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: engine.toFriendly(e).toJSON() };
  }
});
ipcMain.handle('queue:cancel', (_e, id) => queue.cancel(id));
ipcMain.handle('queue:retry', (_e, id) => {
  if (queue.get(id)) return queue.retry(id);
  const old = history.find((h) => h.id === id); // item de uma sessão anterior
  return old ? queue.add({ ...old.job, ...auth() }, old.meta) : null;
});
ipcMain.handle('history:list', () => history.map(publicItem));
ipcMain.handle('history:remove', (_e, id) => {
  queue.remove(id);
  history = history.filter((h) => h.id !== id);
  saveHistory();
});
ipcMain.handle('history:clear', () => {
  for (const h of history) if (!['queued', 'running'].includes(h.state)) queue.remove(h.id);
  history = history.filter((h) => ['queued', 'running'].includes(h.state));
  saveHistory();
});

// ---------- Arquivos ----------
ipcMain.handle('file:open', (_e, p) => (fs.existsSync(p) ? shell.openPath(p) : 'missing'));
ipcMain.handle('file:show', (_e, p) => (fs.existsSync(p) ? revealInExplorer(p) : 'missing'));

// ---------- Motores ----------
// Não atualiza no meio de um download: o Windows não deixa trocar um .exe em uso.
const queueBusy = () => queue.list().some((it) => ['queued', 'running'].includes(it.state));
let updating = null;
ipcMain.handle('engines:update', async () => {
  if (queueBusy()) return { busy: true };
  updating ??= engine.updateEngines().finally(() => { updating = null; });
  try { return { results: await updating }; } catch (e) { return { error: engine.toFriendly(e).toJSON() }; }
});

// ---------- Contas ----------
ipcMain.handle('accounts:status', () => accounts.status());
ipcMain.handle('accounts:connect', (_e, id) => accounts.connect(id, mainWin));
// Os motores regravam o cookies.txt quando terminam: desconectar no meio de um
// download poderia trazer o login de volta.
ipcMain.handle('accounts:disconnect', async (_e, id) => {
  if (queueBusy()) return { busy: true };
  currentProbe?.abort();
  await accounts.disconnect(id);
  engine.clearInfoCache();
  return { ok: true };
});

app.whenReady().then(() => {
  settings = SELFTEST ? {} : readJson(userFile('settings.json'), {});
  history = SELFTEST ? [] : readJson(userFile('history.json'), []);
  if (SELFTEST) saveHistory = () => {}; // não mexe no histórico real
  accounts = new Accounts({ file: userFile('cookies.txt') });
  queue = new engine.DownloadQueue({ concurrency: 2 });
  queue.on('update', (s) => {
    const item = publicItem(s);
    upsertHistory(item);
    mainWin?.webContents.send('queue:update', item);
  });
  createWindow();
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => engine.clearInfoCache());
