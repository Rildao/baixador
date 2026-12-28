// Monta dist/Baixador: pasta pronta para zipar e mandar (não precisa instalar nada).
//   dist/Baixador/Baixador.exe          ← o amigo dá dois cliques aqui
//   dist/Baixador/resources/app/        ← o código do app
//   dist/Baixador/resources/bin/        ← yt-dlp, gallery-dl, ffmpeg, ffprobe
// Uso: node scripts/pack.js   (depois: dist/Baixador.zip)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { find } = require('../src/engine/binaries');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'Baixador');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist');
const KEEP_LOCALES = new Set(['pt-BR.pak', 'pt-PT.pak', 'en-US.pak']);

fs.rmSync(OUT, { recursive: true, force: true });
fs.rmSync(path.join(DIST, 'Baixador.zip'), { force: true });

// 1. Electron (o "navegador" que roda a tela), renomeado para Baixador.exe
fs.cpSync(ELECTRON, OUT, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(ELECTRON, src);
    if (rel.startsWith('locales' + path.sep)) return KEEP_LOCALES.has(path.basename(src));
    return rel !== path.join('resources', 'default_app.asar');
  },
});
fs.renameSync(path.join(OUT, 'electron.exe'), path.join(OUT, 'Baixador.exe'));

// 2. O código do app
const APP = path.join(OUT, 'resources', 'app');
fs.cpSync(path.join(ROOT, 'src'), path.join(APP, 'src'), { recursive: true, filter: (s) => !s.endsWith('selftest.js') });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({
  name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description, main: pkg.main,
}, null, 2));

// 3. As ferramentas (o arquivo de verdade, não o atalho do winget)
const BIN = path.join(OUT, 'resources', 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const tool of ['yt-dlp', 'gallery-dl', 'ffmpeg', 'ffprobe']) {
  const p = find(tool);
  if (!p) throw new Error(`Não achei ${tool} neste PC.`);
  fs.copyFileSync(fs.realpathSync(p), path.join(BIN, `${tool}.exe`));
}

// 4. Licenças e a versão exata de cada programa que vai junto
for (const f of ['LICENSE', 'LICENCAS-DE-TERCEIROS.md']) {
  fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f === 'LICENSE' ? 'LICENSE-BAIXADOR.txt' : f));
}
const firstLine = (tool, arg) => execFileSync(path.join(BIN, `${tool}.exe`), [arg], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
fs.writeFileSync(path.join(OUT, 'VERSOES.txt'), [
  `Baixador ${pkg.version}`,
  `Electron ${fs.readFileSync(path.join(ELECTRON, 'version'), 'utf8').trim()}`,
  `yt-dlp ${firstLine('yt-dlp', '--version')}`,
  `gallery-dl ${firstLine('gallery-dl', '--version')}`,
  firstLine('ffmpeg', '-version'),
  firstLine('ffprobe', '-version'),
  '',
].join('\r\n'));

// 5. Leia-me para quem recebe
fs.writeFileSync(path.join(OUT, 'LEIA-ME.txt'), [
  'BAIXADOR',
  '',
  'Como usar: dê dois cliques em Baixador.exe. Não precisa instalar nada.',
  'Dica: clique com o botão direito em Baixador.exe > Enviar para > Área de trabalho (criar atalho).',
  '',
  'Se o Windows mostrar "O Windows protegeu o computador": clique em "Mais informações" e',
  'depois em "Executar assim mesmo". Isso aparece porque o app não é de uma loja/empresa.',
  '',
  'Não separe os arquivos desta pasta: o Baixador.exe precisa de tudo que está aqui.',
  '',
  'Instagram, TikTok, Reddit etc. que pedem login: botão "Contas" no app. O login fica',
  'só no seu computador.',
  '',
  'Código-fonte: https://github.com/Rildao/baixador',
  'Licenças: LICENSE-BAIXADOR.txt e LICENCAS-DE-TERCEIROS.md',
  '',
].join('\r\n'));

const size = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true })
  .filter((d) => d.isFile()).reduce((n, d) => n + fs.statSync(path.join(d.parentPath, d.name)).size, 0);
console.log(`Pasta pronta: ${OUT} (${(size(OUT) / 1e6).toFixed(0)} MB)`);

// 6. Zip (tar do Windows: o tar do Git não cria .zip)
if (!process.argv.includes('--no-zip')) {
  const zip = path.join(DIST, 'Baixador.zip');
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', DIST, 'Baixador'], { stdio: 'inherit' });
  console.log(`Zip pronto: ${zip} (${(fs.statSync(zip).size / 1e6).toFixed(0)} MB)`);
}
