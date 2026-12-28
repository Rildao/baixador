// Teste manual do motor pelo terminal, sem interface.
// Uso:
//   node scripts/try.js probe <link>
//   node scripts/try.js <link> <formato> [qualidade] [inicio-fim] [pasta]
// Ex.: node scripts/try.js https://youtu.be/xyz mp4 1080 0:30-0:45
const path = require('path');
const engine = require('../src/engine');

async function main() {
  const [a, b, quality, range, dir] = process.argv.slice(2);
  if (a === 'probe') {
    console.log(JSON.stringify(await engine.probe(b), null, 2));
    return;
  }
  const [url, format] = [a, b];
  if (!url || !format) {
    console.log('Uso: node scripts/try.js <link> <formato> [qualidade] [inicio-fim] [pasta]');
    process.exit(1);
  }
  // Login: usa o cookies.txt do app (contas conectadas), se existir.
  const cookiesFile = process.env.BAIXADOR_COOKIES
    || path.join(process.env.APPDATA || '', 'Baixador', 'cookies.txt');
  const auth = require('fs').existsSync(cookiesFile) ? { cookiesFile } : {};
  const info = await engine.probe(url, auth);
  console.log(`> ${info.platformName}: ${info.title} (${info.kind})`);
  let trim = null;
  let items = info.items;
  if (info.kind === 'images' && range && range !== '-') {
    // Para carrossel, o 4º argumento é a seleção de imagens: "1,3,5"
    const pick = new Set(range.split(',').map(Number));
    items = info.items.filter((it) => pick.has(it.index));
  } else if (range && range !== '-') {
    const [s, e] = range.split('-');
    trim = engine.normalizeTrim({ start: s, end: e }, info.duration);
  }
  const outDir = dir || path.resolve(__dirname, '..', '.test-downloads');
  const job = {
    url: info.url,
    format,
    // "720" = botão "720p" (lado menor), igual à interface; o motor recebe a altura real.
    quality: quality && quality !== '-'
      ? ((info.qualities || []).find((q) => q.label === `${quality}p` || (quality === '2160' && q.label === '4K'))?.height ?? Number(quality))
      : undefined,
    trim,
    output: path.join(outDir, info.suggestedName),
    thumbnail: info.thumbnail,
    items,
    audio: info.audio,
    ...auth,
    useAuth: info.useAuth,
    infoFile: info.infoFile,
  };
  const t0 = Date.now();
  let lastPrint = 0;
  const res = await engine.download(job, {
    onProgress: (p) => {
      if (Date.now() - lastPrint < 400 && p.phase !== 'done') return;
      lastPrint = Date.now();
      const pct = p.progress == null ? '...' : `${Math.round(p.progress * 100)}%`;
      console.log(`  ${p.phase} ${pct}`);
    },
  });
  console.log(`OK em ${((Date.now() - t0) / 1000).toFixed(1)}s:`);
  res.files.forEach((f) => console.log('  ' + f));
}

main().catch((e) => {
  const j = e.toJSON ? e.toJSON() : { message: e.message, stack: e.stack };
  console.error('ERRO:', JSON.stringify(j, null, 2));
  process.exit(1);
});
