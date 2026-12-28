// "Atualizar motores": yt-dlp e gallery-dl se atualizam sozinhos (-U), baixando a
// versão oficial mais nova do GitHub de cada projeto. O ffmpeg não precisa (não lê sites).
const { requireBins } = require('./binaries');
const { run } = require('./run');
const { toFriendly } = require('./errors');

const ENGINES = [['ytdlp', 'yt-dlp'], ['gallerydl', 'gallery-dl']];

async function version(bin) {
  const r = await run(bin, ['--version']);
  return r.stdout.trim().split(/\r?\n/).pop() || null;
}

/**
 * Atualiza um motor por vez.
 * @returns {Promise<Array<{name:string,before:string|null,after:string|null,updated:boolean,error:object|null}>>}
 */
async function updateEngines({ signal } = {}) {
  const bins = requireBins(ENGINES.map(([, name]) => name));
  const results = [];
  for (const [key, name] of ENGINES) {
    const bin = bins[key];
    let before = null;
    let after = null;
    let error = null;
    try {
      before = await version(bin);
      const r = await run(bin, ['-U'], { signal });
      after = await version(bin).catch(() => before);
      if (r.code !== 0 && after === before) error = toFriendly(`${r.stderr}\n${r.stdout}`).toJSON();
    } catch (e) {
      if (e.code === 'CANCELLED') throw e;
      error = toFriendly(e).toJSON();
    }
    results.push({ name, before, after, updated: !!(before && after && after !== before), error });
  }
  return results;
}

module.exports = { updateEngines };
