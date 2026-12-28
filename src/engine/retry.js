// Tenta de novo quando o site recusa de forma intermitente (o TikTok faz muito isso).
const { toFriendly } = require('./errors');

const RETRY_CODES = new Set(['BLOCKED', 'NETWORK']);

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
    }, { once: true });
  });
}

/**
 * @param {() => Promise<any>} fn
 * @param {{tries?:number, delayMs?:number, signal?:AbortSignal, onRetry?:(n:number, err:Error)=>void}} opts
 */
async function withRetry(fn, { tries = 3, delayMs = 2000, signal, onRetry } = {}) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = toFriendly(e);
      if (i === tries || !RETRY_CODES.has(last.code) || signal?.aborted) throw last;
      onRetry?.(i, last);
      await sleep(delayMs * i, signal);
    }
  }
  throw last;
}

module.exports = { withRetry, RETRY_CODES };
