// Fila de downloads: roda N ao mesmo tempo e avisa a interface a cada mudança.
// Eventos: 'update' (snapshot de um item).
const { EventEmitter } = require('events');
const { download: realDownload } = require('./download');
const { toFriendly } = require('./errors');

let seq = 0;

class DownloadQueue extends EventEmitter {
  constructor({ concurrency = 2, downloader = realDownload } = {}) {
    super();
    this.concurrency = concurrency;
    this.downloader = downloader;
    this.items = new Map();
    this.active = 0;
  }

  /** Adiciona e devolve o id. */
  add(job, meta = {}) {
    // Id único entre execuções do app (o histórico é salvo em disco).
    const id = `${Date.now().toString(36)}-${++seq}`;
    const item = {
      id, job, meta,
      state: 'queued', phase: null, progress: 0, speed: null, eta: null,
      files: [], error: null, createdAt: Date.now(), finishedAt: null,
      controller: new AbortController(),
    };
    this.items.set(id, item);
    this._emit(item);
    this._pump();
    return id;
  }

  cancel(id) {
    const it = this.items.get(id);
    if (!it) return;
    if (it.state === 'queued') {
      it.state = 'cancelled';
      it.finishedAt = Date.now();
      this._emit(it);
    } else if (it.state === 'running') {
      it.controller.abort();
    }
  }

  /** Tenta de novo um item que deu erro ou foi cancelado (gera novo id). */
  retry(id) {
    const it = this.items.get(id);
    if (!it || !['error', 'cancelled'].includes(it.state)) return null;
    return this.add(it.job, it.meta);
  }

  remove(id) {
    const it = this.items.get(id);
    if (!it || it.state === 'running') return false;
    this.items.delete(id);
    return true;
  }

  get(id) { const it = this.items.get(id); return it ? this.snapshot(it) : null; }
  list() { return [...this.items.values()].map((it) => this.snapshot(it)); }

  snapshot(it) {
    const { controller, ...rest } = it;
    return { ...rest, error: it.error ? { ...it.error } : null };
  }

  _emit(it) { this.emit('update', this.snapshot(it)); }

  _pump() {
    while (this.active < this.concurrency) {
      const next = [...this.items.values()].find((x) => x.state === 'queued');
      if (!next) return;
      this._start(next);
    }
  }

  async _start(it) {
    this.active++;
    it.state = 'running';
    this._emit(it);
    try {
      const res = await this.downloader(it.job, {
        signal: it.controller.signal,
        onProgress: (p) => {
          if (p.phase) it.phase = p.phase;
          if (p.progress !== undefined) it.progress = p.progress;
          it.speed = p.speed ?? null;
          it.eta = p.eta ?? null;
          this._emit(it);
        },
      });
      it.state = 'done';
      it.progress = 1;
      it.files = res?.files || [];
    } catch (e) {
      const fe = toFriendly(e);
      if (fe.code === 'CANCELLED' || it.controller.signal.aborted) {
        it.state = 'cancelled';
      } else {
        it.state = 'error';
        it.error = fe.toJSON();
      }
    } finally {
      it.finishedAt = Date.now();
      this.active--;
      this._emit(it);
      this._pump();
    }
  }
}

module.exports = { DownloadQueue };
