// Tela provisória: todo o fluxo numa tela só, de cima para baixo.
const api = window.baixador;
const $ = (id) => document.getElementById(id);

const FORMATS = [
  ['mp4', 'MP4', 'mp4'], ['mov', 'MOV (ProRes)', 'mov'], ['webm', 'WEBM', 'webm'],
  ['wav', 'WAV', 'wav'], ['mp3', 'MP3', 'mp3'], ['m4a', 'M4A', 'm4a'],
  ['thumb', 'Thumbnail', 'jpg'], ['jpg', 'JPG', 'jpg'], ['png', 'PNG', 'png'],
];
const VIDEO_F = new Set(['mp4', 'mov', 'webm']);
const BITRATES = [320, 256, 192, 128];

const state = {
  info: null, linkText: '', format: null, quality: null,
  trim: { a: 0, b: 0 }, picked: new Set(), probeSeq: 0,
};

// ---------- utilidades ----------
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
}
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}
// Digitação só com números, estilo timecode: os 2 últimos dígitos são segundos,
// os 2 anteriores minutos e o resto horas. "5" = 0:05, "130" = 1:30, "10203" = 1:02:03.
function digitsToTime(text) {
  const d = String(text).replace(/\D/g, '').replace(/^0+/, '').slice(-6);
  if (!d) return { text: '0:00', sec: 0 };
  const s = d.slice(-2).padStart(2, '0');
  const m = d.slice(-4, -2);
  const h = d.slice(0, -4);
  const text2 = h ? `${h}:${m.padStart(2, '0')}:${s}` : `${Number(m || 0)}:${s}`;
  return { text: text2, sec: Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(s) };
}
// Aceita o que vier (números puros ou com ":"); passar de 59 vira o próximo minuto (0:90 = 1:30).
function parseTime(text) {
  return /\d/.test(String(text)) ? digitsToTime(text).sec : null;
}
function setMsg(text, info = false) {
  $('dlMsg').textContent = text || '';
  $('dlMsg').className = 'msg' + (info ? ' info' : '');
}
async function loadImg(img, url) {
  if (!url) return;
  const data = await api.image.fetch(url);
  if (data) img.src = data;
}
function errorBox(err) {
  return el('div', { class: 'err' },
    el('b', {}, err.title || 'Erro'), ' ', err.hint || '',
    err.detail ? el('details', {}, el('summary', {}, 'Detalhe técnico'), el('code', {}, err.detail)) : null);
}

// ---------- 1. link ----------
let debounce = null;
$('url').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(onLink, 400); });
$('url').addEventListener('paste', () => { clearTimeout(debounce); debounce = setTimeout(onLink, 30); });

async function onLink() {
  const text = $('url').value.trim();
  if (text === state.linkText) return;
  state.linkText = text;
  clearSelection();
  setMsg('');
  if (!text) return renderPreview({ type: 'empty' });
  const d = await api.link.detect(text);
  if (!d) {
    const looksUrl = /^\s*(https?:\/\/)?[^\s/]+\.[^\s/]+/i.test(text);
    return renderPreview({ type: 'error', error: looksUrl
      ? { title: 'Site não suportado', hint: 'Por enquanto: YouTube, Twitch, Kick, Facebook, Instagram, X/Twitter, Reddit e TikTok.' }
      : { title: 'Link inválido', hint: 'Confira se você copiou o link inteiro.' } });
  }
  const seq = ++state.probeSeq;
  renderPreview({ type: 'loading', name: d.name });
  const r = await api.link.probe(text);
  if (seq !== state.probeSeq) return; // o link mudou enquanto lia
  if (!r.ok) {
    if (r.error.code !== 'CANCELLED') renderPreview({ type: 'error', error: r.error });
    return;
  }
  state.info = r.info;
  state.trim = { a: 0, b: r.info.duration || 0 };
  $('full').checked = true;
  renderPreview({ type: 'info' });
  renderControls();
}

function clearSelection() {
  state.info = null;
  state.format = null;
  state.quality = null;
  state.picked = new Set();
  renderControls();
}

// ---------- prévia ----------
function renderPreview(p) {
  const box = $('preview');
  box.innerHTML = '';
  if (p.type === 'empty') return box.append(el('p', { class: 'muted small' }, 'A prévia aparece aqui depois de colar o link.'));
  if (p.type === 'loading') return box.append(el('p', { class: 'muted loading' }, `Lendo link do ${p.name}`));
  if (p.type === 'error') return box.append(errorBox(p.error));

  const i = state.info;
  if (i.kind === 'playlist') {
    return box.append(el('p', {}, el('b', {}, i.title), el('br'),
      el('span', { class: 'muted small' }, `Playlist com ${i.count ?? '?'} vídeos. Download de playlist ainda não está nesta versão: cole o link de um vídeo.`)));
  }
  if (i.kind === 'images') return renderGallery(box, i);

  const img = el('img', { class: 'thumb', alt: '' });
  loadImg(img, i.thumbnail);
  const details = [i.platformName, i.uploader, i.duration ? fmtTime(i.duration) : (i.isLive ? 'ao vivo' : null)].filter(Boolean).join(' · ');
  box.append(el('div', { class: 'video' }, img, el('div', {}, el('div', { class: 'title' }, i.title), el('div', { class: 'muted small' }, details))));
}

function renderGallery(box, i) {
  const selectable = i.items.filter((it) => !it.isVideo);
  const count = el('span', { class: 'muted small' });
  const all = el('input', { type: 'checkbox' });
  const tiles = [];
  const sync = () => {
    tiles.forEach(([t, it]) => t.classList.toggle('on', state.picked.has(it.index)));
    count.textContent = `${state.picked.size} de ${selectable.length} selecionadas`;
    all.checked = selectable.length > 0 && state.picked.size === selectable.length;
  };
  all.addEventListener('change', () => {
    state.picked = new Set(all.checked ? selectable.map((it) => it.index) : []);
    sync();
    setMsg('');
  });
  const grid = el('div', { class: 'grid' });
  for (const it of i.items) {
    const img = el('img', { alt: '' });
    const t = el('button', { class: 'tile' + (it.isVideo ? ' video' : ''), title: it.isVideo ? 'Vídeo dentro do carrossel (ainda não suportado)' : `Imagem ${it.index}` },
      img, el('span', { class: 'n' }, it.isVideo ? 'vídeo' : String(it.index)));
    if (!it.isVideo) {
      loadImg(img, it.url);
      t.addEventListener('click', () => {
        if (state.picked.has(it.index)) state.picked.delete(it.index); else state.picked.add(it.index);
        sync();
        setMsg('');
      });
    }
    tiles.push([t, it]);
    grid.append(t);
  }
  box.append(
    el('div', { class: 'row between' },
      el('div', {}, el('div', { class: 'title' }, i.title), el('div', {}, el('span', { class: 'muted small' }, `${i.platformName}${i.uploader ? ' · ' + i.uploader : ''}${i.hasAudio ? ' · com música' : ''} · `), count)),
      el('label', { class: 'check' }, all, 'Selecionar tudo')),
    grid);
  sync();
}

// ---------- 2. trecho ----------
function trimVisible() {
  const i = state.info;
  return !!i && (i.kind === 'video' || i.kind === 'audio') && i.duration > 0 && !i.isLive;
}
function renderTrim() {
  $('trimSec').hidden = !trimVisible();
  if (!trimVisible()) return;
  const locked = $('full').checked || state.format === 'thumb';
  $('bar').classList.toggle('locked', locked);
  $('t1').disabled = locked;
  $('t2').disabled = locked;
  drawTrim();
}
function drawTrim() {
  if ($('trimSec').hidden) return;
  const d = state.info.duration;
  const w = $('bar').clientWidth;
  const x1 = (state.trim.a / d) * w;
  const x2 = (state.trim.b / d) * w;
  $('h1').style.left = `${x1}px`;
  $('h2').style.left = `${x2}px`;
  $('t1').style.left = `${x1}px`;
  $('t2').style.left = `${x2}px`;
  $('sel').style.left = `${x1}px`;
  $('sel').style.width = `${x2 - x1}px`;
  if (document.activeElement !== $('t1')) $('t1').value = fmtTime(state.trim.a);
  if (document.activeElement !== $('t2')) $('t2').value = fmtTime(state.trim.b);
}
$('full').addEventListener('change', () => {
  if ($('full').checked && state.info) state.trim = { a: 0, b: state.info.duration };
  renderTrim();
});
function dragHandle(h, isStart) {
  h.addEventListener('pointerdown', (e) => {
    if ($('bar').classList.contains('locked')) return;
    h.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const r = $('bar').getBoundingClientRect();
      const d = state.info.duration;
      const v = Math.round(Math.max(0, Math.min(d, ((ev.clientX - r.left) / r.width) * d)));
      if (isStart) state.trim.a = Math.min(v, state.trim.b - 1);
      else state.trim.b = Math.max(v, state.trim.a + 1);
      drawTrim();
    };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', () => h.removeEventListener('pointermove', move), { once: true });
  });
}
dragHandle($('h1'), true);
dragHandle($('h2'), false);
function timeInput(input, isStart) {
  const apply = () => {
    const d = state.info.duration;
    const v = parseTime(input.value);
    if (v != null) {
      if (isStart) state.trim.a = Math.max(0, Math.min(v, state.trim.b - 1));
      else state.trim.b = Math.min(d, Math.max(v, state.trim.a + 1));
    }
    input.blur();
    drawTrim();
  };
  input.addEventListener('change', apply);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); if (e.key === 'Escape') { input.blur(); drawTrim(); } });
  input.addEventListener('focus', () => input.select());
  // Vai montando o tempo enquanto digita: só números, os ":" aparecem sozinhos.
  input.addEventListener('input', () => {
    input.value = digitsToTime(input.value).text;
    input.setSelectionRange(input.value.length, input.value.length);
  });
}
timeInput($('t1'), true);
timeInput($('t2'), false);
window.addEventListener('resize', drawTrim);

// ---------- 3. formato e qualidade ----------
function qualityOptions() {
  const f = state.format; const i = state.info;
  if (!f || !i) return null;
  if (VIDEO_F.has(f)) return (i.qualities || []).map((q) => ({ value: q.height, label: q.label }));
  if (f === 'mp3' || f === 'm4a') return BITRATES.map((k) => ({ value: k, label: `${k} kbps` }));
  return [];
}
function defaultQuality() {
  const o = qualityOptions();
  if (!o || !o.length) return null;
  if (VIDEO_F.has(state.format)) return (o.find((x) => x.label === '1080p') || o[0]).value;
  return o[0].value;
}
function renderFormats() {
  const box = $('formats');
  box.innerHTML = '';
  const allowed = new Set(state.info?.allowed || []);
  for (const [id, label] of FORMATS) {
    const b = el('button', { class: 'chip' + (state.format === id ? ' on' : '') }, label);
    b.disabled = !allowed.has(id);
    b.addEventListener('click', () => {
      state.format = id;
      state.quality = defaultQuality();
      setMsg('');
      renderFormats();
      renderQualities();
      renderNoAudio();
      renderTrim();
    });
    box.append(b);
  }
}
function renderQualities() {
  const box = $('qualities');
  box.innerHTML = '';
  const opts = qualityOptions();
  if (!opts) return box.append(el('span', { class: 'muted small' }, 'Escolha um formato.'));
  if (!opts.length) {
    const text = {
      wav: 'WAV é sem compressão: não tem qualidade para escolher.',
      thumb: 'Maior resolução disponível.',
      jpg: 'Tamanho original.', png: 'Tamanho original.',
    }[state.format] || 'Melhor qualidade disponível.';
    return box.append(el('span', { class: 'muted small' }, text));
  }
  for (const o of opts) {
    const b = el('button', { class: 'chip' + (state.quality === o.value ? ' on' : '') }, o.label);
    b.addEventListener('click', () => { state.quality = o.value; renderQualities(); });
    box.append(b);
  }
}
// Chave "Sem áudio": só para formatos de vídeo de links que têm som.
// Começa sempre desligada quando o app abre (não é salva).
function renderNoAudio() {
  $('noAudioRow').hidden = !(VIDEO_F.has(state.format) && state.info?.hasAudio !== false);
}
function noAudioOn() { return !$('noAudioRow').hidden && $('noAudio').checked; }
function renderControls() {
  renderFormats();
  renderQualities();
  renderNoAudio();
  renderTrim();
}

// ---------- baixar ----------
$('dl').addEventListener('click', async () => {
  setMsg('');
  const i = state.info;
  if (!i) return setMsg(state.linkText ? 'Espere a leitura do link terminar.' : 'Cole um link primeiro.');
  if (i.kind === 'playlist') return setMsg('Playlist ainda não está nesta versão. Cole o link de um vídeo.');
  if (!state.format) return setMsg('Escolha um formato.');
  const isImg = state.format === 'jpg' || state.format === 'png';
  const items = isImg ? i.items.filter((it) => state.picked.has(it.index)) : undefined;
  if (isImg && !items.length) return setMsg('Escolha pelo menos uma imagem.');

  const [, formatLabel, ext] = FORMATS.find((f) => f[0] === state.format);
  let output = null;
  let overwrite = false;
  if ($('useLast').checked) output = await api.save.auto({ name: i.suggestedName });
  if (!output) {
    output = await api.save.choose({ name: i.suggestedName, ext });
    if (!output) return; // cancelou a janela
    overwrite = true; // o Windows já perguntou se pode substituir
  }

  let trim = null;
  if (trimVisible() && !$('full').checked && state.format !== 'thumb') {
    if (state.trim.a > 0 || state.trim.b < i.duration) trim = { start: state.trim.a, end: state.trim.b };
  }
  const q = (qualityOptions() || []).find((o) => o.value === state.quality);
  const job = {
    url: i.url, format: state.format, quality: state.quality ?? undefined, trim, output, overwrite,
    thumbnail: i.thumbnail, items, audio: i.audio, useAuth: i.useAuth, infoFile: i.infoFile,
    noAudio: noAudioOn() || undefined,
  };
  const meta = {
    title: i.title, platform: i.platformName, formatLabel, qualityLabel: [q?.label, noAudioOn() ? 'sem áudio' : null].filter(Boolean).join(' '),
    trimText: trim ? `${fmtTime(trim.start)}–${fmtTime(trim.end)}` : (isImg ? `${items.length} ${items.length > 1 ? 'imagens' : 'imagem'}` : ''),
    link: state.linkText, duration: i.duration,
  };
  const r = await api.queue.add({ job, meta });
  if (!r.ok) setMsg(`${r.error.title}. ${r.error.hint || ''}`);
});

// ---------- histórico ----------
const nodes = new Map();
const STATE_TEXT = { queued: 'Na fila', done: 'Concluído', error: 'Erro', cancelled: 'Cancelado' };

function stateText(it) {
  if (it.state !== 'running') return STATE_TEXT[it.state] || it.state;
  if (it.phase === 'retrying') return 'Tentando de novo…';
  const pct = it.progress == null ? '' : ` ${Math.round(it.progress * 100)}%`;
  if (it.phase === 'converting') return `Convertendo…${pct}`;
  const extra = [it.speed ? `${(it.speed / 1e6).toFixed(1)} MB/s` : null, it.eta ? `faltam ${fmtTime(it.eta)}` : null].filter(Boolean).join(' · ');
  return `Baixando${pct}${extra ? ' · ' + extra : ''}`;
}

function renderItem(it) {
  let n = nodes.get(it.id);
  if (!n) {
    n = el('div', { class: 'item' });
    nodes.set(it.id, n);
    $('history').prepend(n);
  }
  const m = it.meta || {};
  const metaText = [m.platform, [m.formatLabel, m.qualityLabel].filter(Boolean).join(' '), m.trimText].filter(Boolean).join(' · ');
  const active = it.state === 'queued' || it.state === 'running';
  const btns = el('div', { class: 'btns' });
  const file = it.files?.[0];
  if (active) btns.append(el('button', { class: 'small', onclick: () => api.queue.cancel(it.id) }, 'Cancelar'));
  if (it.state === 'done' && file) {
    btns.append(
      el('button', { class: 'small', onclick: async () => { if (await api.file.open(file) === 'missing') alert('O arquivo foi movido ou apagado.'); } }, it.files.length > 1 ? 'Abrir a primeira' : 'Abrir'),
      el('button', { class: 'small', onclick: async () => { if (await api.file.show(file) === 'missing') alert('O arquivo foi movido ou apagado.'); } }, 'Mostrar na pasta'));
  }
  if (it.state === 'error' || it.state === 'cancelled') btns.append(el('button', { class: 'small', onclick: () => api.queue.retry(it.id) }, 'Tentar de novo'));
  if (!active) btns.append(el('button', { class: 'small ghost', onclick: async () => { await api.history.remove(it.id); n.remove(); nodes.delete(it.id); emptyCheck(); } }, 'Remover'));

  n.replaceChildren(...[
    el('div', { class: 'top' },
      el('div', { class: 'name', title: m.title || '' }, m.title || '(sem título)'),
      el('div', { class: 'state ' + it.state }, stateText(it))),
    el('div', { class: 'meta' }, metaText + (it.state === 'done' && file ? ` · ${it.files.length > 1 ? it.files.length + ' arquivos em ' : ''}${file.replace(/[\\/][^\\/]*$/, '')}` : '')),
    active ? el('div', { class: 'progress' + (it.progress == null || it.phase === 'retrying' ? ' indet' : '') }, el('div', { style: `width:${Math.round((it.progress || 0) * 100)}%` })) : null,
    it.state === 'error' && it.error ? errorBox(it.error) : null,
    btns].filter(Boolean));
  emptyCheck();
}

function emptyCheck() {
  const empty = $('history').querySelector('.empty');
  const has = nodes.size > 0;
  if (has && empty) empty.remove();
  if (!has && !empty) $('history').append(el('p', { class: 'muted small empty' }, 'Seus downloads aparecem aqui.'));
}

api.queue.onUpdate((it) => {
  renderItem(it);
  // Link só limpa quando o download dá certo (e se ainda for o mesmo link no campo).
  if (it.state === 'done' && it.meta?.link && $('url').value.trim() === it.meta.link) {
    $('url').value = '';
    state.linkText = '';
    clearSelection();
    renderPreview({ type: 'empty' });
  }
});

$('clearHist').addEventListener('click', async () => {
  await api.history.clear();
  for (const [id, n] of nodes) {
    if (!n.querySelector('.progress')) { n.remove(); nodes.delete(id); }
  }
  emptyCheck();
});

// ---------- contas ----------
$('accountsBtn').addEventListener('click', () => {
  $('accounts').hidden = !$('accounts').hidden;
  if (!$('accounts').hidden) renderAccounts();
});
async function renderAccounts() {
  const list = $('accountList');
  const sites = await api.accounts.status();
  list.replaceChildren(...sites.map((s) => {
    const btn = el('button', { class: 'small' }, s.connected ? 'Desconectar' : 'Conectar');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = s.connected ? 'Desconectando…' : 'Faça login na janela…';
      try {
        if (s.connected) {
          const r = await api.accounts.disconnect(s.id);
          if (r?.busy) alert('Espere os downloads da fila terminarem (ou cancele) para desconectar.');
        } else await api.accounts.connect(s.id);
      } finally { renderAccounts(); }
    });
    return el('div', { class: 'acc' },
      el('div', {}, s.name, ' ', el('span', { class: s.connected ? 'on' : 'off' }, s.connected ? '· conectado' : '· não conectado')), btn);
  }));
}

// ---------- motores ----------
$('enginesBtn').addEventListener('click', async () => {
  const btn = $('enginesBtn');
  const msg = $('enginesMsg');
  btn.disabled = true;
  btn.textContent = 'Atualizando…';
  msg.hidden = false;
  msg.className = 'msg info';
  msg.textContent = 'Procurando versões novas do yt-dlp e do gallery-dl…';
  try {
    const r = await api.engines.update();
    if (r.busy) {
      msg.className = 'msg';
      msg.textContent = 'Espere os downloads da fila terminarem e clique de novo (não dá para trocar o motor no meio de um download).';
    } else if (r.error) {
      msg.className = 'msg';
      msg.textContent = `${r.error.title}: ${r.error.hint}`;
    } else {
      const parts = r.results.map((e) => {
        if (e.error) return `${e.name}: não atualizou (${e.error.title}. ${e.error.hint})`;
        if (e.updated) return `${e.name}: atualizado ${e.before} → ${e.after}`;
        return `${e.name}: já está na versão mais nova (${e.after})`;
      });
      msg.className = r.results.some((e) => e.error) ? 'msg' : 'msg info';
      msg.textContent = parts.join(' · ');
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Atualizar motores';
  }
});

// ---------- início ----------
(async () => {
  renderControls();
  const hist = await api.history.list();
  for (const it of [...hist].reverse()) renderItem(it); // mais novo fica em cima
})();
