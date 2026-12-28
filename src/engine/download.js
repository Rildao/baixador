// Executa um download completo: baixa → (corta) → converte → salva no destino.
// Trabalha com arquivos temporários "~Nome.baixando.*" na mesma pasta e
// sempre limpa esses temporários, mesmo em erro ou cancelamento.
const fs = require('fs');
const path = require('path');
const { run } = require('./run');
const { requireBins } = require('./binaries');
const { FriendlyError, toFriendly } = require('./errors');
const { uniquePath } = require('./names');
const { withRetry } = require('./retry');
const {
  formatInfo, buildYtdlpArgs, parseProgress, buildFfmpegArgs, parseFfmpegTime,
} = require('./formats');

const DOWNLOAD_SHARE = 0.75; // parte da barra que corresponde ao download (o resto é conversão)

function cleanupTemps(dir, prefix) {
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return; }
  for (const f of files) {
    if (f.startsWith(prefix)) {
      try { fs.rmSync(path.join(dir, f), { force: true, recursive: true }); } catch {}
    }
  }
}

const KNOWN_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.wav', '.mp3', '.m4a', '.jpg', '.jpeg', '.png', '.webp']);

/** Garante a extensão certa sem cortar títulos com ponto ("v1.2 final"). */
function withExt(output, ext) {
  const p = path.parse(output);
  const name = KNOWN_EXTS.has(p.ext.toLowerCase()) ? p.name : p.base;
  return path.join(p.dir, `${name}.${ext}`);
}

async function ffprobe(bin, file, signal) {
  const r = await run(bin, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration', '-of', 'json', file], { signal });
  try {
    const j = JSON.parse(r.stdout);
    const s = j.streams || [];
    return {
      v: s.find((x) => x.codec_type === 'video')?.codec_name,
      a: s.find((x) => x.codec_type === 'audio')?.codec_name,
      duration: parseFloat(j.format?.duration) || null,
    };
  } catch { return {}; }
}

async function convert(bins, job, input, output, onProgress, signal) {
  const codecs = await ffprobe(bins.ffprobe, input, signal);
  if (job.format !== 'wav' && job.format !== 'mp3' && job.format !== 'm4a' && !codecs.v) {
    throw new FriendlyError('NO_VIDEO');
  }
  if (['wav', 'mp3', 'm4a'].includes(job.format) && !codecs.a) {
    throw new FriendlyError('NO_MEDIA', { detail: 'Esse conteúdo não tem áudio.' });
  }
  const tmpOut = path.join(path.dirname(output), `~${path.parse(output).name}.baixando.out${path.extname(output)}`);
  const args = buildFfmpegArgs(job, input, tmpOut, codecs);
  let best = 0; // o ffmpeg às vezes informa um tempo menor que o anterior: a barra não volta
  const r = await run(bins.ffmpeg, args, {
    signal,
    onLine: (line) => {
      const t = parseFfmpegTime(line);
      if (t != null && codecs.duration) {
        best = Math.max(best, Math.min(1, t / codecs.duration));
        const f = best;
        onProgress({ phase: 'converting', progress: DOWNLOAD_SHARE + f * (1 - DOWNLOAD_SHARE) });
      }
    },
  });
  if (r.code !== 0) {
    const e = toFriendly(r.stderr);
    throw e.code === 'UNKNOWN' ? new FriendlyError('CONVERT_FAILED', { detail: e.detail }) : e;
  }
  fs.renameSync(tmpOut, output);
}

async function downloadMedia(job, { onProgress, signal }) {
  const bins = requireBins(['yt-dlp', 'ffmpeg', 'ffprobe']);
  const { kind, ext } = formatInfo(job.format);
  const output = job.overwrite ? withExt(job.output, ext) : uniquePath(withExt(job.output, ext));
  const dir = path.dirname(output);
  const prefix = `~${path.parse(output).name}.baixando`;
  fs.mkdirSync(dir, { recursive: true });
  cleanupTemps(dir, prefix);

  const expectedParts = kind === 'video' ? 2 : 1;
  let part = 0;
  let last = 0;
  let tempFile = null;
  onProgress({ phase: 'downloading', progress: 0 });

  try {
    const args = buildYtdlpArgs(job, {
      tempBase: path.join(dir, prefix),
      ffmpegDir: path.dirname(bins.ffmpeg),
    });
    const r = await run(bins.ytdlp, args, {
      signal,
      onLine: (line) => {
        if (line.startsWith('FILE|')) { tempFile = line.slice(5).trim(); return; }
        const p = parseProgress(line);
        if (!p) return;
        if (p.fraction == null) {
          onProgress({ phase: 'downloading', progress: null, speed: p.speed, eta: p.eta });
          return;
        }
        if (p.fraction + 0.3 < last && part < expectedParts - 1) part++; // começou o próximo stream (áudio)
        last = p.fraction;
        const overall = Math.min(1, (part + p.fraction) / expectedParts);
        onProgress({ phase: 'downloading', progress: overall * DOWNLOAD_SHARE, speed: p.speed, eta: p.eta });
      },
    });
    if (r.code !== 0) throw toFriendly(r.stderr);
    if (!tempFile || !fs.existsSync(tempFile)) {
      const f = fs.readdirSync(dir).find((x) => x.startsWith(prefix + '.') && !x.endsWith('.part'));
      if (!f) throw new FriendlyError('UNKNOWN', { detail: 'Arquivo baixado não encontrado.' });
      tempFile = path.join(dir, f);
    }
    onProgress({ phase: 'converting', progress: DOWNLOAD_SHARE });
    await convert(bins, job, tempFile, output, onProgress, signal);
    onProgress({ phase: 'done', progress: 1 });
    return { files: [output] };
  } finally {
    cleanupTemps(dir, prefix);
  }
}

async function fetchToFile(url, file, signal) {
  const res = await fetch(url, {
    signal,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' },
  });
  if (!res.ok) throw toFriendly(`HTTP Error ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function saveImage(bins, srcUrl, srcExt, output, signal) {
  const dir = path.dirname(output);
  const prefix = `~${path.parse(output).name}.baixando`;
  const want = path.extname(output).slice(1).toLowerCase();
  const same = srcExt && (srcExt === want || (want === 'jpg' && srcExt === 'jpeg'));
  const tmp = path.join(dir, `${prefix}.src.${srcExt || 'bin'}`);
  try {
    await fetchToFile(srcUrl, tmp, signal);
    if (same) { fs.renameSync(tmp, output); return; }
    const args = ['-hide_banner', '-nostdin', '-y', '-i', tmp, '-frames:v', '1', ...(want === 'jpg' ? ['-q:v', '2'] : []), output];
    const r = await run(bins.ffmpeg, args, { signal });
    if (r.code !== 0) throw new FriendlyError('CONVERT_FAILED', { detail: toFriendly(r.stderr).detail });
  } finally {
    cleanupTemps(dir, prefix);
  }
}

/** Áudio que vem como arquivo direto (ex.: música de post de foto do TikTok). */
async function downloadDirectAudio(job, { onProgress, signal }) {
  const bins = requireBins(['ffmpeg', 'ffprobe']);
  const { ext } = formatInfo(job.format);
  const output = job.overwrite ? withExt(job.output, ext) : uniquePath(withExt(job.output, ext));
  const dir = path.dirname(output);
  const prefix = `~${path.parse(output).name}.baixando`;
  fs.mkdirSync(dir, { recursive: true });
  try {
    onProgress({ phase: 'downloading', progress: null });
    const src = path.join(dir, `${prefix}.src.${job.audio.ext || 'bin'}`);
    await fetchToFile(job.audio.url, src, signal);
    onProgress({ phase: 'converting', progress: DOWNLOAD_SHARE });
    await convert(bins, job, src, output, onProgress, signal);
    onProgress({ phase: 'done', progress: 1 });
    return { files: [output] };
  } finally {
    cleanupTemps(dir, prefix);
  }
}

async function downloadThumb(job, { onProgress, signal }) {
  const bins = requireBins(['ffmpeg']);
  if (!job.thumbnail) throw new FriendlyError('NO_MEDIA', { detail: 'Esse link não tem thumbnail.' });
  const ext = job.thumbExt === 'png' ? 'png' : 'jpg';
  const output = job.overwrite ? withExt(job.output, ext) : uniquePath(withExt(job.output, ext));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  onProgress({ phase: 'downloading', progress: null });
  const srcExt = (/\.(jpe?g|png|webp)(\?|$)/i.exec(job.thumbnail)?.[1] || 'webp').toLowerCase();
  await saveImage(bins, job.thumbnail, srcExt, output, signal);
  onProgress({ phase: 'done', progress: 1 });
  return { files: [output] };
}

async function downloadImages(job, { onProgress, signal }) {
  const bins = requireBins(['ffmpeg']);
  const items = (job.items || []).filter((it) => !it.isVideo);
  if (!items.length) throw new FriendlyError('NO_MEDIA', { detail: 'Nenhuma imagem selecionada.' });
  const { ext } = formatInfo(job.format);
  const base = withExt(job.output, ext);
  fs.mkdirSync(path.dirname(base), { recursive: true });
  const files = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let out = base;
    if (items.length > 1) {
      const p = path.parse(base);
      out = path.join(p.dir, `${p.name}_${String(it.index).padStart(2, '0')}${p.ext}`);
    }
    if (!job.overwrite) out = uniquePath(out);
    onProgress({ phase: 'downloading', progress: i / items.length });
    await saveImage(bins, it.url, it.ext, out, signal);
    files.push(out);
  }
  onProgress({ phase: 'done', progress: 1 });
  return { files };
}

/**
 * @param {object} job
 *   url, format ('mp4'|'mov'|'webm'|'wav'|'mp3'|'m4a'|'thumb'|'jpg'|'png'),
 *   output (caminho completo escolhido na janela "Salvar como"),
 *   quality (vídeo: o `height` de probe().qualities — em vídeo vertical "720p" tem height 1280;
 *            áudio: kbps), trim {start,end} | null,
 *   items (imagens selecionadas, para carrossel), thumbnail (URL), thumbExt,
 *   audio ({url, ext} — áudio direto de post de foto, vem do probe),
 *   cookiesFile (cookies.txt) ou cookiesFromBrowser ('chrome'|'firefox'|'edge'),
 *   useAuth (vem do probe: false = baixar sem login),
 *   infoFile (vem do probe: reaproveita a leitura do link), overwrite
 * @returns {Promise<{files:string[]}>}
 */
async function download(job, { onProgress = () => {}, signal } = {}) {
  // O probe descobriu que esse link funciona sem login (ex.: TikTok bloqueia com login).
  if (job.useAuth === false) job = { ...job, cookiesFile: undefined, cookiesFromBrowser: undefined };
  try {
    const { kind } = formatInfo(job.format);
    if (kind === 'thumb') return await downloadThumb(job, { onProgress, signal });
    if (kind === 'image') return await downloadImages(job, { onProgress, signal });
    if (kind === 'audio' && job.audio?.url) return await downloadDirectAudio(job, { onProgress, signal });
    const viaUrl = () => withRetry(() => downloadMedia({ ...job, infoFile: undefined }, { onProgress, signal }), {
      signal,
      tries: job.retries ?? 3,
      onRetry: () => onProgress({ phase: 'retrying', progress: 0 }),
    });
    if (!job.infoFile || !fs.existsSync(job.infoFile)) return await viaUrl();
    try {
      return await downloadMedia(job, { onProgress, signal });
    } catch (e) {
      // Leitura velha (links expiram) ou incompleta: busca de novo pelo link.
      const fe = toFriendly(e);
      if (fe.code === 'CANCELLED' || signal?.aborted || ['DISK_FULL', 'PERMISSION'].includes(fe.code)) throw fe;
      onProgress({ phase: 'retrying', progress: 0 });
      return await viaUrl();
    }
  } catch (e) {
    if (signal?.aborted || e?.name === 'AbortError') throw new FriendlyError('CANCELLED');
    throw toFriendly(e);
  }
}

module.exports = { download, withExt };
