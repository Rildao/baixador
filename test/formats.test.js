const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../src/engine/formats');

test('parseTime aceita formatos comuns', () => {
  assert.equal(f.parseTime('2:10'), 130);
  assert.equal(f.parseTime('1:02:03'), 3723);
  assert.equal(f.parseTime('45'), 45);
  assert.equal(f.parseTime('1:30.5'), 90.5);
  assert.equal(f.parseTime(12), 12);
});

test('parseTime rejeita lixo', () => {
  for (const bad of ['', 'abc', '1:75', '-3', '1::2', null]) assert.equal(f.parseTime(bad), null, String(bad));
});

test('normalizeTrim: inteiro vira null, fim antes do início dá erro', () => {
  assert.equal(f.normalizeTrim(null, 100), null);
  assert.equal(f.normalizeTrim({ start: 0, end: 100 }, 100), null);
  assert.deepEqual(f.normalizeTrim({ start: '0:10', end: '0:20' }, 100), { start: 10, end: 20 });
  assert.deepEqual(f.normalizeTrim({ start: 10, end: 999 }, 100), { start: 10, end: 100 });
  assert.throws(() => f.normalizeTrim({ start: 20, end: 10 }, 100));
});

test('formatos liberados por tipo de conteúdo', () => {
  assert.ok(f.allowedFormats('video').includes('thumb'));
  assert.ok(!f.allowedFormats('video').includes('png'));
  assert.deepEqual(f.allowedFormats('images'), ['jpg', 'png']);
  assert.deepEqual(f.allowedFormats('nada'), []);
  assert.ok(!f.allowedFormats({ kind: 'video', thumbnail: null }).includes('thumb'), 'Kick: sem thumbnail');
  assert.ok(f.allowedFormats({ kind: 'video', thumbnail: 'x' }).includes('thumb'));
  assert.deepEqual(f.allowedFormats({ kind: 'images', hasAudio: true }), ['jpg', 'png', 'wav', 'mp3', 'm4a']);
});

test('qualidade escolhida vem antes do codec (4K não vira 1080p por causa do H.264)', () => {
  assert.equal(f.ytdlpSort('mp4', 2160), 'res:2160,vcodec:h264,acodec:aac');
  assert.match(f.ytdlpSort('mp4', 2160), /^res:2160,/, 'resolução tem que ser o primeiro critério');
  assert.equal(f.ytdlpSort('webm', 1440), 'res:1440,vcodec:vp9,acodec:opus');
  assert.equal(f.ytdlpSort('mov', 1080), 'res:1080');
  assert.equal(f.ytdlpSort('mp4'), 'res,vcodec:h264,acodec:aac');
  assert.equal(f.ytdlpSort('wav', 320), null);
  assert.equal(f.ytdlpSelector('mp4'), 'bv*+ba/b');
  assert.equal(f.ytdlpSelector('wav'), 'ba/b');
  const a = f.buildYtdlpArgs({ url: 'u', format: 'mp4', quality: 2160 }, { tempBase: 't' });
  assert.equal(a[a.indexOf('-S') + 1], 'res:2160,vcodec:h264,acodec:aac');
});

test('args do yt-dlp: trecho, cookies, % escapado no nome', () => {
  const a = f.buildYtdlpArgs(
    { url: 'https://youtu.be/x', format: 'mp4', quality: 720, trim: { start: 10, end: 20 }, cookiesFromBrowser: 'firefox' },
    { tempBase: 'D:\\out\\~100% real.baixando', ffmpegDir: 'C:\\ff' },
  );
  assert.equal(a.at(-1), 'https://youtu.be/x');
  assert.equal(a[a.indexOf('--download-sections') + 1], '*10-20');
  assert.ok(a.includes('--force-keyframes-at-cuts'));
  assert.equal(a[a.indexOf('--cookies-from-browser') + 1], 'firefox');
  assert.equal(a[a.indexOf('-o') + 1], 'D:\\out\\~100%% real.baixando.%(ext)s');
  assert.equal(a[a.indexOf('--merge-output-format') + 1], 'mkv');
});

test('com infoFile, reaproveita a leitura em vez do link', () => {
  const a = f.buildYtdlpArgs({ url: 'https://x', format: 'mp4', infoFile: 'C:\\t\\info.json' }, { tempBase: 't' });
  assert.equal(a.at(-1), 'C:\\t\\info.json');
  assert.equal(a.at(-2), '--load-info-json');
  assert.ok(!a.includes('https://x'));
});

test('cookies.txt tem prioridade sobre ler do navegador', () => {
  const a = f.buildYtdlpArgs({ url: 'u', format: 'mp4', cookiesFile: 'C:\\c.txt', cookiesFromBrowser: 'chrome' }, { tempBase: 't' });
  assert.equal(a[a.indexOf('--cookies') + 1], 'C:\\c.txt');
  assert.ok(!a.includes('--cookies-from-browser'));
});

test('args do yt-dlp: áudio não força merge nem qualidade de vídeo', () => {
  const a = f.buildYtdlpArgs({ url: 'u', format: 'mp3', quality: 320 }, { tempBase: 't' });
  assert.ok(!a.includes('--merge-output-format'));
  assert.equal(a[a.indexOf('-f') + 1], 'ba/b');
});

test('parseProgress', () => {
  const p = f.parseProgress('PRG|downloading|500|1000|NA|2048.5|3');
  assert.equal(p.fraction, 0.5);
  assert.equal(p.speed, 2048.5);
  const est = f.parseProgress('PRG|downloading|250|NA|1000|NA|NA');
  assert.equal(est.fraction, 0.25);
  assert.equal(f.parseProgress('PRG|downloading|NA|NA|NA|NA|NA').fraction, null);
  assert.equal(f.parseProgress('[youtube] blah'), null);
});

test('ffmpeg MP4: copia se já é H.264/AAC, converte se não', () => {
  const copy = f.buildFfmpegArgs({ format: 'mp4' }, 'in.mkv', 'out.mp4', { v: 'h264', a: 'aac' });
  assert.deepEqual(copy.slice(copy.indexOf('-c:v'), copy.indexOf('-c:v') + 2), ['-c:v', 'copy']);
  const enc = f.buildFfmpegArgs({ format: 'mp4' }, 'in.mkv', 'out.mp4', { v: 'vp9', a: 'opus' });
  assert.ok(enc.includes('libx264'));
  assert.ok(enc.includes('aac'));
});

test('ffmpeg: ProRes, WAV 48k, MP3 com bitrate escolhido', () => {
  assert.ok(f.buildFfmpegArgs({ format: 'mov' }, 'i', 'o.mov').includes('prores_ks'));
  const wav = f.buildFfmpegArgs({ format: 'wav' }, 'i', 'o.wav');
  assert.ok(wav.includes('pcm_s16le') && wav.includes('48000'));
  const mp3 = f.buildFfmpegArgs({ format: 'mp3', quality: 192 }, 'i', 'o.mp3');
  assert.equal(mp3[mp3.indexOf('-b:a') + 1], '192k');
  const mp3def = f.buildFfmpegArgs({ format: 'mp3', quality: 1080 }, 'i', 'o.mp3');
  assert.equal(mp3def[mp3def.indexOf('-b:a') + 1], '320k');
});

test('parseFfmpegTime', () => {
  assert.equal(f.parseFfmpegTime('out_time_us=2500000'), 2.5);
  assert.equal(f.parseFfmpegTime('frame=10'), null);
});

test('sem áudio: baixa só a faixa de vídeo e o arquivo sai sem som', () => {
  assert.equal(f.ytdlpSelector('mp4', true), 'bv/b');
  assert.equal(f.ytdlpSelector('wav', true), 'ba/b', 'formato de áudio ignora a chave');
  const a = f.buildYtdlpArgs({ url: 'u', format: 'mp4', quality: 1080, noAudio: true }, { tempBase: 't' });
  assert.equal(a[a.indexOf('-f') + 1], 'bv/b');
  for (const format of ['mp4', 'mov', 'webm']) {
    const args = f.buildFfmpegArgs({ format, noAudio: true }, 'i', 'o', { v: 'h264', a: 'aac' });
    assert.ok(args.includes('-an'), format);
    assert.ok(!args.includes('0:a:0?') && !args.includes('-c:a'), format);
    const withAudio = f.buildFfmpegArgs({ format }, 'i', 'o', { v: 'h264', a: 'aac' });
    assert.ok(withAudio.includes('0:a:0?') && !withAudio.includes('-an'), format);
  }
});
