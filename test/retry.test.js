const test = require('node:test');
const assert = require('node:assert/strict');
const { withRetry } = require('../src/engine/retry');

test('tenta de novo quando o site recusa (403) e para quando dá certo', async () => {
  let n = 0;
  const r = await withRetry(async () => {
    n++;
    if (n < 3) throw new Error('ERROR: [TikTok] 1: HTTP Error 403: Forbidden');
    return 'ok';
  }, { delayMs: 1 });
  assert.equal(r, 'ok');
  assert.equal(n, 3);
});

test('desiste depois do limite e devolve o erro amigável', async () => {
  let n = 0;
  await assert.rejects(
    withRetry(async () => { n++; throw new Error('HTTP Error 403: Forbidden'); }, { tries: 2, delayMs: 1 }),
    (e) => e.code === 'BLOCKED',
  );
  assert.equal(n, 2);
});

test('não insiste em erro que não adianta repetir', async () => {
  let n = 0;
  await assert.rejects(
    withRetry(async () => { n++; throw new Error('ERROR: Video unavailable'); }, { delayMs: 1 }),
    (e) => e.code === 'UNAVAILABLE',
  );
  assert.equal(n, 1);
});

test('cancelar durante a espera', async () => {
  const ac = new AbortController();
  const p = withRetry(async () => { throw new Error('HTTP Error 403'); }, { delayMs: 5000, signal: ac.signal });
  setTimeout(() => ac.abort(), 20);
  await assert.rejects(p, (e) => e.code === 'CANCELLED');
});
