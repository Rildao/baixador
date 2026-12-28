// Regras de formato: o que cada botão de formato significa tecnicamente.
// Tudo aqui é função pura (sem rodar nada), por isso é fácil de testar.

const FORMATS = {
  mp4: { kind: 'video', ext: 'mp4', label: 'MP4' },
  mov: { kind: 'video', ext: 'mov', label: 'MOV (ProRes)' },
  webm: { kind: 'video', ext: 'webm', label: 'WEBM' },
  wav: { kind: 'audio', ext: 'wav', label: 'WAV' },
  mp3: { kind: 'audio', ext: 'mp3', label: 'MP3' },
  m4a: { kind: 'audio', ext: 'm4a', label: 'M4A' },
  thumb: { kind: 'thumb', ext: 'jpg', label: 'Thumbnail' },
  jpg: { kind: 'image', ext: 'jpg', label: 'JPG' },
  png: { kind: 'image', ext: 'png', label: 'PNG' },
};

const AUDIO_BITRATES = [320, 256, 192, 128];

/**
 * Quais formatos ficam liberados. Aceita o tipo ('video') ou o resultado
 * inteiro do probe, que permite ajustar (ex.: sem thumbnail, post com música).
 */
function allowedFormats(kindOrInfo) {
  const info = typeof kindOrInfo === 'object' && kindOrInfo ? kindOrInfo : { kind: kindOrInfo };
  switch (info.kind) {
    case 'video': {
      const list = ['mp4', 'mov', 'webm'];
      if (info.hasAudio !== false) list.push('wav', 'mp3', 'm4a');
      if (info.thumbnail !== null) list.push('thumb');
      return list;
    }
    case 'audio': return ['wav', 'mp3', 'm4a'];
    case 'images': return info.hasAudio ? ['jpg', 'png', 'wav', 'mp3', 'm4a'] : ['jpg', 'png'];
    case 'playlist': return ['mp4', 'mov', 'webm', 'wav', 'mp3', 'm4a'];
    default: return [];
  }
}

function formatInfo(format) {
  const f = FORMATS[format];
  if (!f) throw new Error(`Formato desconhecido: ${format}`);
  return f;
}

/**
 * Seletor de formato do yt-dlp (o quê baixar: vídeo+áudio, só áudio ou só vídeo).
 * Sem áudio: pega a faixa de vídeo pura; se o site só tiver vídeo+áudio juntos,
 * baixa assim mesmo e o ffmpeg tira o áudio na conversão.
 */
function ytdlpSelector(format, noAudio = false) {
  if (formatInfo(format).kind === 'audio') return 'ba/b';
  return noAudio ? 'bv/b' : 'bv*+ba/b';
}

/**
 * Ordem de preferência (-S do yt-dlp). A RESOLUÇÃO vem primeiro: a maior até a
 * escolhida. O codec só desempata entre opções da mesma resolução — assim o MP4
 * aproveita H.264 quando existe (sem reconverter), mas nunca troca 4K por 1080p
 * só porque o H.264 do YouTube para em 1080p.
 */
function ytdlpSort(format, height) {
  const { kind } = formatInfo(format);
  if (kind === 'audio') return null;
  const res = height ? `res:${height}` : 'res';
  if (format === 'mp4') return `${res},vcodec:h264,acodec:aac`;
  if (format === 'webm') return `${res},vcodec:vp9,acodec:opus`;
  return res;
}

function fmtTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = (s % 60).toFixed(3).padStart(6, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${r}`;
}

/** Aceita "1:02:03", "2:10", "130", "130.5" → segundos. null se inválido. */
function parseTime(text) {
  if (typeof text === 'number') return Number.isFinite(text) && text >= 0 ? text : null;
  const t = String(text ?? '').trim();
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  const parts = t.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Valida o trecho. Retorna null para "vídeo inteiro". */
function normalizeTrim(trim, duration) {
  if (!trim) return null;
  const start = parseTime(trim.start ?? 0);
  const end = parseTime(trim.end);
  if (start == null || end == null || end <= start) throw new Error('Trecho inválido: o fim precisa ser depois do início.');
  if (duration && start <= 0 && end >= duration) return null;
  return { start, end: duration ? Math.min(end, duration) : end };
}

/**
 * Argumentos do yt-dlp para baixar o arquivo bruto (antes da conversão final).
 * @param {{url:string,format:string,quality?:number,trim?:{start:number,end:number}|null,cookiesFromBrowser?:string}} job
 */
function buildYtdlpArgs(job, { tempBase, ffmpegDir }) {
  const { kind } = formatInfo(job.format);
  const a = [
    '--encoding', 'utf-8', '--color', 'never', '--no-playlist',
    '--newline', '--progress', '--no-simulate',
    '--progress-template', 'download:PRG|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s',
    '--print', 'after_move:FILE|%(filepath)s',
    '-f', ytdlpSelector(job.format, job.noAudio),
    ...(ytdlpSort(job.format, job.quality) ? ['-S', ytdlpSort(job.format, job.quality)] : []),
    '-o', `${tempBase.replace(/%/g, '%%')}.%(ext)s`,
    '--no-mtime',
  ];
  if (kind === 'video') a.push('--merge-output-format', 'mkv');
  if (ffmpegDir) a.push('--ffmpeg-location', ffmpegDir);
  if (job.trim) {
    a.push('--download-sections', `*${job.trim.start}-${job.trim.end}`, '--force-keyframes-at-cuts');
  }
  if (job.cookiesFile) a.push('--cookies', job.cookiesFile);
  else if (job.cookiesFromBrowser) a.push('--cookies-from-browser', job.cookiesFromBrowser);
  // Reaproveita a leitura do link (não visita a página de novo).
  if (job.infoFile) a.push('--load-info-json', job.infoFile);
  else a.push(job.url);
  return a;
}

/** Interpreta a linha de progresso do template acima. */
function parseProgress(line) {
  if (!line.startsWith('PRG|')) return null;
  const [, status, dl, total, est, speed, eta] = line.split('|');
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
  const d = num(dl);
  const t = num(total) ?? num(est);
  return {
    status,
    downloaded: d,
    total: t,
    fraction: d != null && t ? Math.min(1, d / t) : null,
    speed: num(speed),
    eta: num(eta),
  };
}

/**
 * Argumentos do ffmpeg para a conversão final.
 * @param {{v?:string,a?:string}} codecs codecs do arquivo baixado (via ffprobe)
 */
function buildFfmpegArgs(job, input, output, codecs = {}) {
  const base = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', '-i', input];
  const v = codecs.v;
  const a = codecs.a;
  const kbps = AUDIO_BITRATES.includes(job.quality) ? job.quality : null;
  // Vídeo sem áudio: o arquivo sai sem nenhuma faixa de som (não entra áudio na timeline).
  const audio = (codecArgs) => (job.noAudio ? ['-an'] : ['-map', '0:a:0?', ...codecArgs]);
  switch (job.format) {
    case 'mp4':
      return [...base, '-map', '0:v:0',
        ...(v === 'h264' ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p']),
        ...audio(a === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '320k']),
        '-movflags', '+faststart', output];
    case 'mov':
      return [...base, '-map', '0:v:0',
        '-c:v', 'prores_ks', '-profile:v', '2', '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le',
        ...audio(['-c:a', 'pcm_s16le', '-ar', '48000']), output];
    case 'webm':
      return [...base, '-map', '0:v:0',
        ...(v === 'vp9' || v === 'av1' || v === 'vp8' ? ['-c:v', 'copy'] : ['-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-row-mt', '1']),
        ...audio(a === 'opus' || a === 'vorbis' ? ['-c:a', 'copy'] : ['-c:a', 'libopus', '-b:a', '192k']),
        output];
    case 'wav':
      return [...base, '-vn', '-map', '0:a:0', '-c:a', 'pcm_s16le', '-ar', '48000', output];
    case 'mp3':
      return [...base, '-vn', '-map', '0:a:0', '-c:a', 'libmp3lame', '-b:a', `${kbps || 320}k`, output];
    case 'm4a':
      return [...base, '-vn', '-map', '0:a:0', '-c:a', 'aac', '-b:a', `${kbps || 256}k`, '-movflags', '+faststart', output];
    default:
      throw new Error(`Formato sem conversão: ${job.format}`);
  }
}

/** ffmpeg -progress: "out_time_us=12345" → segundos. */
function parseFfmpegTime(line) {
  const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
  return m ? Number(m[1]) / 1e6 : null;
}

module.exports = {
  FORMATS, AUDIO_BITRATES, allowedFormats, formatInfo, ytdlpSelector, ytdlpSort,
  parseTime, fmtTime, normalizeTrim, buildYtdlpArgs, parseProgress,
  buildFfmpegArgs, parseFfmpegTime,
};
