// Localiza os executáveis externos (yt-dlp, gallery-dl, ffmpeg, ffprobe).
// Ordem de busca: pasta bin/ empacotada com o app -> PATH do Windows.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function searchDirs() {
  const dirs = [];
  if (process.env.BAIXADOR_BIN) dirs.push(process.env.BAIXADOR_BIN);
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'bin'));
  dirs.push(path.join(ROOT, 'bin'));
  const sysPath = [
    process.env.PATH,
    // O PATH do processo pode estar desatualizado logo após uma instalação.
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
  ].filter(Boolean).join(path.delimiter);
  dirs.push(...sysPath.split(path.delimiter).filter(Boolean));
  return dirs;
}

const cache = new Map();

function find(name) {
  if (cache.has(name)) return cache.get(name);
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  let found = null;
  for (const d of searchDirs()) {
    const p = path.join(d, file);
    try {
      if (fs.statSync(p).isFile()) { found = p; break; }
    } catch { /* não existe aqui */ }
  }
  cache.set(name, found);
  return found;
}

const TOOLS = ['yt-dlp', 'gallery-dl', 'ffmpeg', 'ffprobe'];

/** Retorna os caminhos; lança erro amigável se algum estiver faltando. */
function requireBins(names = TOOLS) {
  const out = {};
  const missing = [];
  for (const n of names) {
    const p = find(n);
    if (p) out[n.replace('-', '')] = p; else missing.push(n);
  }
  if (missing.length) {
    const { FriendlyError } = require('./errors');
    throw new FriendlyError('MISSING_TOOL', { detail: missing.join(', ') });
  }
  return out;
}

module.exports = { find, requireBins, _cache: cache };
