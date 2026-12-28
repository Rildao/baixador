const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { detect } = require('../src/engine/detect');
const { toFriendly, classify, FriendlyError } = require('../src/engine/errors');
const { sanitizeFilename } = require('../src/engine/names');
const { withExt } = require('../src/engine/download');
const { normalizeGallery, normalizeVideo } = require('../src/engine/probe');

test('detect reconhece as plataformas', () => {
  const cases = {
    'https://www.youtube.com/watch?v=abc': ['youtube', 'video'],
    'youtu.be/abc': ['youtube', 'video'],
    'https://m.youtube.com/shorts/abc': ['youtube', 'video'],
    'https://www.twitch.tv/videos/123': ['twitch', 'video'],
    'https://kick.com/canal/videos/1': ['kick', 'video'],
    'https://fb.watch/xyz': ['facebook', 'unknown'],
    'https://www.instagram.com/p/ABC/': ['instagram', 'unknown'],
    'https://www.instagram.com/reel/ABC/': ['instagram', 'video'],
    'https://x.com/user/status/1': ['twitter', 'unknown'],
    'https://old.reddit.com/r/a/comments/b': ['reddit', 'unknown'],
    'https://www.tiktok.com/@u/video/1': ['tiktok', 'video'],
    'https://www.tiktok.com/@u/photo/1': ['tiktok', 'images'],
    'https://vt.tiktok.com/ZSexemplo/': ['tiktok', 'unknown'],
  };
  for (const [url, [platform, hint]] of Object.entries(cases)) {
    const d = detect(url);
    assert.ok(d, url);
    assert.equal(d.platform, platform, url);
    assert.equal(d.hint, hint, url);
  }
});

test('detect rejeita o que não é suportado', () => {
  for (const bad of ['', '   ', 'oi tudo bem', 'https://vimeo.com/1', 'ftp://youtube.com/x', 'https://notyoutube.com/x', null]) {
    assert.equal(detect(bad), null, String(bad));
  }
});

test('erros viram mensagens amigáveis', () => {
  assert.equal(classify('ERROR: [youtube] x: Private video. Sign in'), 'PRIVATE');
  assert.equal(classify('ERROR: [Instagram] x: There is no video in this post'), 'NO_VIDEO');
  assert.equal(classify('ERROR: Unsupported URL: https://a.b'), 'UNSUPPORTED_URL');
  assert.equal(classify('HTTP Error 429: Too Many Requests'), 'RATE_LIMITED');
  assert.equal(classify('ERROR: [youtube] x: Sign in to confirm you’re not a bot'), 'LOGIN_REQUIRED');
  assert.equal(classify('ERROR: [youtube] x: Video unavailable'), 'UNAVAILABLE');
  assert.equal(classify('ERROR: [youtube] xxxxxxxxxxx: This video is unavailable'), 'UNAVAILABLE');
  assert.equal(classify('[Errno 28] No space left on device'), 'DISK_FULL');
  assert.equal(classify('algo muito estranho'), 'UNKNOWN');
  assert.equal(classify('AbortExtraction HTTP redirect to login page (https://www.instagram.com/accounts/login/)'), 'LOGIN_REQUIRED');
  assert.equal(classify('ERROR: [Reddit] x: Account authentication is required. Use --cookies-from-browser'), 'LOGIN_REQUIRED');
  assert.equal(classify('ERROR: [TikTok] 1: Unable to download webpage: HTTP Error 403: Forbidden'), 'BLOCKED');
  assert.equal(classify('AbortExtraction "You\'ve been blocked by network security."'), 'BLOCKED');
  assert.equal(classify('ERROR: Could not copy Chrome cookie database. See https://github.com/yt-dlp/yt-dlp/issues/7271'), 'COOKIES_UNREADABLE');
  assert.equal(classify('ERROR: Failed to decrypt with DPAPI. See https://github.com/yt-dlp/yt-dlp/issues/10927'), 'COOKIES_UNREADABLE');
  const e = toFriendly('WARNING: blah\nERROR: [youtube] x: Video unavailable');
  assert.ok(e instanceof FriendlyError);
  assert.equal(e.detail, 'ERROR: [youtube] x: Video unavailable');
  assert.ok(e.hint.length > 0);
  assert.equal(toFriendly({ code: 'CANCELLED' }).code, 'CANCELLED');
});

test('sanitizeFilename mantém o título e remove só o proibido', () => {
  assert.equal(sanitizeFilename('Me at the zoo'), 'Me at the zoo');
  assert.equal(sanitizeFilename('A/B: "teste"?*'), "A-B - 'teste'");
  assert.equal(sanitizeFilename('final...  '), 'final');
  assert.equal(sanitizeFilename('CON'), 'download');
  assert.equal(sanitizeFilename(''), 'download');
  assert.equal(sanitizeFilename('x'.repeat(300)).length, 180);
});

test('withExt não corta título com ponto', () => {
  assert.equal(withExt('D:\\a\\v1.2 final', 'mp4'), path.join('D:\\a', 'v1.2 final.mp4'));
  assert.equal(withExt('D:\\a\\clip.mp4', 'mp4'), path.join('D:\\a', 'clip.mp4'));
  assert.equal(withExt('D:\\a\\clip.mp4', 'wav'), path.join('D:\\a', 'clip.wav'));
});

test('normalizeVideo lista qualidades sem repetir, da maior para a menor', () => {
  const r = normalizeVideo({
    id: 'x', title: 'T', duration: 60,
    formats: [
      { vcodec: 'avc1', height: 1080 }, { vcodec: 'vp9', height: 1080 },
      { vcodec: 'vp9', height: 2160 }, { vcodec: 'none', acodec: 'opus' }, { vcodec: 'avc1', height: 90 },
    ],
  }, { platform: 'youtube', name: 'YouTube', url: 'u' });
  assert.deepEqual(r.qualities.map((q) => q.label), ['4K', '1080p']);
  assert.equal(r.hasAudio, true);
  assert.equal(r.kind, 'video');
});

test('normalizeVideo: vídeo vertical usa o lado menor e acha a duração nos formatos', () => {
  const r = normalizeVideo({
    title: 'Reel',
    formats: [
      { vcodec: 'avc1', width: 1080, height: 1920, duration: 42.5 },
      { vcodec: 'avc1', width: 720, height: 1280, duration: 42.5 },
    ],
  }, { platform: 'instagram', name: 'Instagram', url: 'u' });
  assert.deepEqual(r.qualities, [{ height: 1920, label: '1080p' }, { height: 1280, label: '720p' }]);
  assert.equal(r.duration, 42.5);
});

test('normalizeVideo troca "Video by fulano" pela legenda', () => {
  const d = { platform: 'instagram', name: 'Instagram', url: 'u' };
  const r = normalizeVideo({ title: 'Video by fulano', description: '\nPrimeira linha da legenda\nSegunda linha' }, d);
  assert.equal(r.title, 'Primeira linha da legenda');
  assert.equal(normalizeVideo({ title: 'Video by x' }, d).title, 'Video by x');
  assert.equal(normalizeVideo({ title: 'Título normal', description: 'legenda' }, d).title, 'Título normal');
});

test('post apagado diz que está indisponível, e não "site não suportado"', () => {
  const d = { platform: 'tiktok', name: 'TikTok', url: 'u' };
  const stderr = '[tiktok][info] Solving JavaScript challenge\n[tiktok][error] https://www.tiktok.com/@x/video/1: Requested post not available\n';
  assert.throws(() => normalizeGallery([], d, stderr), (e) => e.code === 'UNAVAILABLE');
  // Só linhas de erro contam: um aviso não pode virar o motivo.
  assert.throws(() => normalizeGallery([], d, '[tiktok][warning] login required for some posts\n'), (e) => e.code === 'NO_MEDIA');
  assert.throws(() => normalizeGallery([], d), (e) => e.code === 'NO_MEDIA');
});

test('normalizeGallery monta itens do carrossel', () => {
  const msgs = [
    [2, { username: 'cliente', description: 'Legenda do post\nsegunda linha' }],
    [3, 'https://cdn/1.jpg', { extension: 'jpg', width: 1080, height: 1350, username: 'cliente', description: 'Legenda do post\nsegunda linha' }],
    [3, 'https://cdn/2.mp4', { extension: 'mp4' }],
    [3, 'https://cdn/3.webp', { extension: 'webp' }],
  ];
  const r = normalizeGallery(msgs, { platform: 'instagram', name: 'Instagram', url: 'u' });
  assert.equal(r.kind, 'images');
  assert.equal(r.title, 'Legenda do post');
  assert.equal(r.items.length, 3);
  assert.equal(r.items[1].isVideo, true);
  assert.equal(r.thumbnail, 'https://cdn/1.jpg');
  assert.equal(r.hasAudio, false);

  const tiktok = normalizeGallery([
    [3, 'https://cdn/a.jpeg', { extension: 'jpeg', description: 'Foto' }],
    [3, 'https://cdn/b.jpeg', { extension: 'jpeg' }],
    [3, 'https://cdn/musica.mp3', { extension: 'mp3' }],
  ], { platform: 'tiktok', name: 'TikTok', url: 'u' });
  assert.equal(tiktok.items.length, 2, 'a música não entra como foto');
  assert.equal(tiktok.audio.url, 'https://cdn/musica.mp3');
  assert.equal(tiktok.hasAudio, true);
  assert.throws(() => normalizeGallery([[-1, { error: 'AuthorizationError', message: 'login' }]], { name: 'I' }), (e) => e.code === 'LOGIN_REQUIRED');
});

test('yt-dlp desatualizado não aparece como "indisponível"', () => {
  const stderr = 'WARNING: [youtube] x: n challenge solving failed: Some formats may be missing.\nERROR: [youtube] x: This video is not available';
  assert.equal(classify(stderr), 'ENGINE_OUTDATED');
  assert.equal(classify('ERROR: [youtube] x: This video is not available'), 'UNAVAILABLE');
});
