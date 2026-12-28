const test = require('node:test');
const assert = require('node:assert/strict');
const { DownloadQueue } = require('../src/engine/queue');
const { FriendlyError } = require('../src/engine/errors');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeDownloader(log) {
  return async (job, { onProgress, signal }) => {
    log.push(['start', job.name]);
    for (let i = 1; i <= 5; i++) {
      if (signal.aborted) throw new FriendlyError('CANCELLED');
      onProgress({ phase: 'downloading', progress: i / 5 });
      await wait(5);
    }
    if (job.fail) throw new Error('ERROR: [youtube] x: Video unavailable');
    log.push(['end', job.name]);
    return { files: [`${job.name}.mp4`] };
  };
}

const settle = (q) => new Promise((resolve) => {
  const check = () => { if (q.list().every((i) => !['queued', 'running'].includes(i.state))) resolve(); };
  q.on('update', check);
  check();
});

test('respeita o limite de downloads simultâneos', async () => {
  const log = [];
  const q = new DownloadQueue({ concurrency: 2, downloader: fakeDownloader(log) });
  let maxRunning = 0;
  q.on('update', () => { maxRunning = Math.max(maxRunning, q.list().filter((i) => i.state === 'running').length); });
  ['a', 'b', 'c', 'd'].forEach((name) => q.add({ name }));
  await settle(q);
  assert.equal(maxRunning, 2);
  assert.ok(q.list().every((i) => i.state === 'done'));
  assert.deepEqual(q.list().map((i) => i.files[0]), ['a.mp4', 'b.mp4', 'c.mp4', 'd.mp4']);
});

test('erro vira mensagem amigável e não trava a fila', async () => {
  const q = new DownloadQueue({ concurrency: 1, downloader: fakeDownloader([]) });
  const bad = q.add({ name: 'bad', fail: true });
  const ok = q.add({ name: 'ok' });
  await settle(q);
  assert.equal(q.get(bad).state, 'error');
  assert.equal(q.get(bad).error.code, 'UNAVAILABLE');
  assert.equal(q.get(ok).state, 'done');
  const again = q.retry(bad);
  assert.ok(again && again !== bad);
});

test('cancelar item na fila e em andamento', async () => {
  const q = new DownloadQueue({ concurrency: 1, downloader: fakeDownloader([]) });
  const running = q.add({ name: 'r' });
  const queued = q.add({ name: 'q' });
  q.cancel(queued);
  await wait(8);
  q.cancel(running);
  await settle(q);
  assert.equal(q.get(queued).state, 'cancelled');
  assert.equal(q.get(running).state, 'cancelled');
});
