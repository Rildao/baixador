// Executa um programa externo, entregando a saída linha a linha e
// permitindo cancelar (mata o processo e os filhos dele, ex.: ffmpeg do yt-dlp).
const { spawn, execFile } = require('child_process');

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} }
  }
}

function lineSplitter(cb) {
  let buf = '';
  return {
    push(chunk) {
      buf += chunk;
      let i;
      while ((i = buf.search(/\r\n|\r|\n/)) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(buf[i] === '\r' && buf[i + 1] === '\n' ? i + 2 : i + 1);
        if (line.trim()) cb(line);
      }
    },
    flush() { if (buf.trim()) cb(buf); buf = ''; },
  };
}

/**
 * @returns {Promise<{code:number,stdout:string,stderr:string}>}
 * Rejeita com {code:'CANCELLED'} se o signal for abortado.
 */
function run(bin, args, { onLine, signal, cwd } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
    const cp = spawn(bin, args, {
      cwd,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    let stdout = '';
    let stderr = '';
    const outLines = lineSplitter((l) => onLine?.(l, 'stdout'));
    const errLines = lineSplitter((l) => onLine?.(l, 'stderr'));
    cp.stdout.setEncoding('utf8');
    cp.stderr.setEncoding('utf8');
    cp.stdout.on('data', (d) => { stdout += d; outLines.push(d); });
    cp.stderr.on('data', (d) => { stderr += d; errLines.push(d); });
    const onAbort = () => killTree(cp.pid);
    signal?.addEventListener('abort', onAbort, { once: true });
    cp.on('error', (e) => {
      signal?.removeEventListener('abort', onAbort);
      reject(e);
    });
    cp.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      outLines.flush();
      errLines.flush();
      if (signal?.aborted) return reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED' }));
      resolve({ code, stdout, stderr });
    });
  });
}

module.exports = { run, lineSplitter };
