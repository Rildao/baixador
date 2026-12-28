// Lê vários links e mostra um resumo de cada um (teste manual).
// Uso: node scripts/probe-many.js <link1> <link2> ...
const fs = require('fs');
const path = require('path');
const { probe, detect } = require('../src/engine');

// Usa as contas conectadas no app, se houver.
const cookiesFile = process.env.BAIXADOR_COOKIES ?? path.join(process.env.APPDATA || '', 'Baixador', 'cookies.txt');
const auth = cookiesFile && fs.existsSync(cookiesFile) ? { cookiesFile } : {};

async function one(url) {
  const d = detect(url);
  const t0 = Date.now();
  try {
    const r = await probe(url, auth);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const extra = r.kind === 'images'
      ? `${r.items.length} itens (${r.items.map((i) => i.ext + (i.isVideo ? '*' : '')).join(',')})`
      : r.kind === 'playlist'
        ? `${r.count} vídeos`
        : `dur=${r.duration}s qualidades=[${(r.qualities || []).map((q) => q.label).join(',')}] audio=${r.hasAudio}`;
    console.log(`OK   ${d?.name} [${r.kind}] ${secs}s  "${r.title}"  ${extra}  thumb=${r.thumbnail ? 'sim' : 'NÃO'}  login=${r.useAuth ? 'sim' : 'não'}`);
  } catch (e) {
    const j = e.toJSON ? e.toJSON() : { code: 'CRASH', detail: e.stack };
    console.log(`FAIL ${d?.name || '?'} ${url}\n     ${j.code}: ${j.detail}`);
  }
}

(async () => { for (const u of process.argv.slice(2)) await one(u); })();
