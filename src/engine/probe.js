// "Probe": lê as informações do link (título, thumb, duração, qualidades
// ou lista de imagens) sem baixar nada. É o que alimenta a prévia da tela.
const { detect } = require('./detect');
const { run } = require('./run');
const { requireBins } = require('./binaries');
const { FriendlyError, toFriendly, classify } = require('./errors');
const { sanitizeFilename } = require('./names');
const { withRetry } = require('./retry');

/** Login: arquivo cookies.txt (mais confiável) ou ler direto do navegador. */
function cookieArgs(opts = {}) {
  if (opts.cookiesFile) return ['--cookies', opts.cookiesFile];
  if (opts.cookiesFromBrowser) return ['--cookies-from-browser', opts.cookiesFromBrowser];
  return [];
}

function ytdlpCommon(opts = {}) {
  return ['--encoding', 'utf-8', '--color', 'never', '--no-playlist', ...cookieArgs(opts)];
}

function qualityLabel(h) {
  if (h >= 2160) return '4K';
  return `${h}p`;
}

/** Normaliza o JSON do yt-dlp para o formato que a interface usa. */
function normalizeVideo(j, d) {
  const formats = Array.isArray(j.formats) ? j.formats : [];
  // Qualidade = lado menor (vertical 1080x1920 é "1080p"); o filtro do yt-dlp usa a altura.
  const byHeight = new Map();
  for (const f of formats) {
    if (!f.vcodec || f.vcodec === 'none' || !Number.isFinite(f.height)) continue;
    const short = Number.isFinite(f.width) ? Math.min(f.width, f.height) : f.height;
    if (short < 144) continue;
    byHeight.set(f.height, Math.max(byHeight.get(f.height) || 0, short));
  }
  const heights = [...byHeight.keys()].sort((a, b) => b - a);
  const duration = Number.isFinite(j.duration) ? j.duration
    : Math.max(0, ...formats.map((f) => (Number.isFinite(f.duration) ? f.duration : 0))) || null;
  const hasVideo = heights.length > 0 || (j.vcodec && j.vcodec !== 'none');
  const hasAudio = formats.some((f) => f.acodec && f.acodec !== 'none') || (j.acodec && j.acodec !== 'none');
  let title = j.title || j.fulltitle || `${d.name} ${j.id || ''}`.trim();
  // Instagram/Facebook/TikTok costumam dar títulos genéricos ("Video by fulano"):
  // a primeira linha da legenda é mais útil como nome de arquivo.
  const caption = String(j.description || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (caption && /^(video|reel|post) by /i.test(title)) title = caption.slice(0, 100);
  return {
    kind: hasVideo ? 'video' : 'audio',
    platform: d.platform,
    platformName: d.name,
    url: d.url,
    id: j.id,
    title,
    suggestedName: sanitizeFilename(title),
    uploader: j.uploader || j.channel || null,
    thumbnail: j.thumbnail || (Array.isArray(j.thumbnails) && j.thumbnails.at(-1)?.url) || null,
    duration,
    isLive: !!j.is_live,
    qualities: heights.map((h) => ({ height: h, label: qualityLabel(byHeight.get(h)) })),
    hasAudio,
  };
}

/**
 * Normaliza a saída `gallery-dl -J` (lista de mensagens) em lista de itens.
 * Post apagado vem como lista vazia, com o motivo só no `stderr`.
 */
function normalizeGallery(messages, d, stderr = '') {
  if (!Array.isArray(messages)) throw new FriendlyError('NO_MEDIA');
  // Mensagem de erro do gallery-dl: [-1, {error, message}]
  const err = messages.find((m) => Array.isArray(m) && m[0] === -1);
  const urls = messages.filter((m) => Array.isArray(m) && m[0] === 3 && typeof m[1] === 'string');
  if (!urls.length) {
    if (err) throw toFriendly(`${err[1]?.error || ''} ${err[1]?.message || ''}`);
    const reason = toFriendly(String(stderr).split(/\r?\n/).filter((l) => l.includes('[error]')).join('\n'));
    throw reason.code === 'UNKNOWN' ? new FriendlyError('NO_MEDIA', { detail: reason.detail }) : reason;
  }
  const meta = urls[0][2] || {};
  const items = urls.map(([, url, kw = {}], i) => {
    const ext = String(kw.extension || '').toLowerCase();
    return {
      index: i + 1,
      url,
      ext,
      isVideo: url.startsWith('ytdl:') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext),
      isAudio: ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav'].includes(ext),
      width: kw.width || null,
      height: kw.height || null,
    };
  });
  const caption = String(meta.title || meta.description || meta.content || '').split(/\r?\n/)[0].trim();
  const author = meta.username || meta.author?.name || meta.author || meta.user?.name || null;
  const title = caption ? caption.slice(0, 100) : `${author || d.name} ${meta.post_shortcode || meta.shortcode || meta.id || ''}`.trim();
  const images = items.filter((it) => !it.isVideo && !it.isAudio);
  const audio = items.find((it) => it.isAudio) || null;
  return {
    kind: 'images',
    platform: d.platform,
    platformName: d.name,
    url: d.url,
    title,
    suggestedName: sanitizeFilename(title),
    uploader: typeof author === 'string' ? author : null,
    thumbnail: images[0]?.url || null,
    items: items.filter((it) => !it.isAudio),
    audio,
    hasAudio: !!audio,
  };
}

async function probeVideo(d, opts) {
  const { ytdlp } = requireBins(['yt-dlp']);
  const r = await run(ytdlp, [...ytdlpCommon(opts), '-J', '--flat-playlist', d.url], { signal: opts.signal });
  if (r.code !== 0) return { error: r.stderr };
  let j;
  try { j = JSON.parse(r.stdout); } catch { return { error: 'Invalid JSON from yt-dlp' }; }
  if (j._type === 'playlist') {
    return {
      result: {
        kind: 'playlist',
        platform: d.platform,
        platformName: d.name,
        url: d.url,
        title: j.title || 'Playlist',
        suggestedName: sanitizeFilename(j.title || 'Playlist'),
        count: Array.isArray(j.entries) ? j.entries.length : null,
        entries: (j.entries || []).map((e) => ({ id: e.id, title: e.title, url: e.url, duration: e.duration ?? null })),
      },
    };
  }
  const result = normalizeVideo(j, d);
  if (result.duration == null) result.duration = await durationFromStream(j, opts.signal);
  result.infoFile = saveInfo(r.stdout, j.id);
  return { result };
}

/**
 * Apaga as leituras guardadas. Elas podem conter cookies do site, então não
 * ficam no PC depois de fechar o app ou desconectar uma conta.
 */
function clearInfoCache() {
  const path = require('path');
  try { require('fs').rmSync(path.join(require('os').tmpdir(), 'baixador-info'), { recursive: true, force: true }); } catch {}
}

/**
 * Guarda o JSON da leitura para o download reaproveitar (--load-info-json):
 * evita visitar a página de novo, que é quando sites como o TikTok recusam.
 */
function saveInfo(raw, id) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  try {
    const dir = path.join(os.tmpdir(), 'baixador-info');
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    for (const f of fs.readdirSync(dir)) { // limpa leituras com mais de 1 dia
      const p = path.join(dir, f);
      try { if (now - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { force: true }); } catch {}
    }
    const file = path.join(dir, `${String(id || 'info').replace(/[^\w-]/g, '_')}-${now}.json`);
    fs.writeFileSync(file, raw);
    return file;
  } catch { return null; }
}

/** Alguns sites (Instagram) não informam a duração: lê só o cabeçalho do arquivo. */
async function durationFromStream(j, signal) {
  const { find } = require('./binaries');
  const ffprobe = find('ffprobe');
  const f = (j.formats || []).filter((x) => x.url && /^https?:/.test(x.url) && !/m3u8|dash/.test(x.protocol || ''))
    .sort((a, b) => (b.height || 0) - (a.height || 0))[0] || (j.url ? j : null);
  if (!ffprobe || !f) return null;
  const headers = Object.entries(f.http_headers || {}).map(([k, v]) => `${k}: ${v}\r\n`).join('');
  const args = ['-v', 'error', ...(headers ? ['-headers', headers] : []), '-show_entries', 'format=duration', '-of', 'csv=p=0', f.url];
  try {
    const r = await run(ffprobe, args, { signal });
    const n = parseFloat(r.stdout);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
}

async function probeGallery(d, opts) {
  const { gallerydl } = requireBins(['gallery-dl']);
  const args = ['-J', ...cookieArgs(opts), d.url];
  const r = await run(gallerydl, args, { signal: opts.signal });
  let msgs;
  try { msgs = JSON.parse(r.stdout); } catch { throw toFriendly(r.stderr || 'NO_MEDIA'); }
  return normalizeGallery(msgs, d, r.stderr);
}

// Erros em que vale tentar de novo com/sem login.
const AUTH_RETRY = new Set(['BLOCKED', 'LOGIN_REQUIRED', 'PRIVATE', 'AGE_RESTRICTED', 'COOKIES_UNREADABLE']);
// Sites que costumam bloquear quando o login vai junto: tenta sem login primeiro.
const PREFER_NO_AUTH = new Set(['tiktok']);

/**
 * Lê o link. Se houver login (cookies) e o site bloquear, tenta sem login, e vice-versa.
 * O resultado diz em `useAuth` qual caminho funcionou, para o download usar o mesmo.
 * @param {string} url
 * @param {{cookiesFile?:string, cookiesFromBrowser?:string, signal?:AbortSignal}} opts
 */
async function probe(url, opts = {}) {
  const d = detect(url);
  if (!d) {
    throw new FriendlyError(/^\s*(https?:\/\/)?[^\s/]+\.[^\s/]+/i.test(String(url)) ? 'UNSUPPORTED_URL' : 'INVALID_URL');
  }
  const hasAuth = !!(opts.cookiesFile || opts.cookiesFromBrowser);
  const noAuth = { ...opts, cookiesFile: undefined, cookiesFromBrowser: undefined };
  const attempts = !hasAuth ? [[noAuth, false]]
    : PREFER_NO_AUTH.has(d.platform) ? [[noAuth, false], [opts, true]]
      : [[opts, true], [noAuth, false]];
  // Cada rodada tenta todos os caminhos (com/sem login); se o site recusar
  // de forma intermitente (BLOCKED), espera um pouco e faz outra rodada.
  return withRetry(async () => {
    let firstErr = null;
    for (const [o, useAuth] of attempts) {
      try {
        const r = await probeOnce(d, o);
        r.useAuth = useAuth;
        return r;
      } catch (e) {
        const fe = toFriendly(e);
        if (fe.code === 'CANCELLED' || !AUTH_RETRY.has(fe.code)) throw fe;
        firstErr = firstErr || fe;
      }
    }
    throw firstErr;
  }, { signal: opts.signal, tries: opts.retries ?? 3 });
}

async function probeOnce(d, opts) {
  try {
    if (d.hint === 'images') return await probeGallery(d, opts);
    const v = await probeVideo(d, opts);
    if (v.result) return v.result;
    // yt-dlp falhou: se o site pode ter post de imagem, tenta como galeria.
    const code = classify(v.error);
    // Link que com certeza é vídeo (ex.: tiktok.com/.../video/) nunca cai no caminho de imagem.
    if (d.imageCapable && d.hint !== 'video' && ['NO_VIDEO', 'UNSUPPORTED_URL', 'UNKNOWN', 'NO_MEDIA'].includes(code)) {
      try { return await probeGallery(d, opts); } catch (e) {
        // O erro da galeria é mais útil quando diz o motivo (ex.: login),
        // senão "não tem vídeo" mandaria a pessoa escolher JPG à toa.
        const ge = toFriendly(e);
        if (!['UNKNOWN', 'NO_MEDIA', 'UNSUPPORTED_URL'].includes(ge.code)) throw ge;
        // O site já foi reconhecido: "site não suportado" do yt-dlp aqui só confundiria.
        throw ['UNKNOWN', 'UNSUPPORTED_URL'].includes(code) ? ge : toFriendly(v.error);
      }
    }
    throw toFriendly(v.error);
  } catch (e) {
    throw toFriendly(e);
  }
}

module.exports = { probe, clearInfoCache, normalizeVideo, normalizeGallery, ytdlpCommon, cookieArgs, qualityLabel };
