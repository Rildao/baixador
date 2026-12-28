// Autoteste da interface (só roda com BAIXADOR_SELFTEST=<pasta de prints>).
// Usa a tela como uma pessoa: cola link, clica, baixa — e tira prints.
const fs = require('fs');
const path = require('path');

async function run(win, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    try {
      await new Promise((r) => setTimeout(r, 300)); // deixa a tela terminar de desenhar
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG());
      console.log('[selftest] print:', name);
    } catch (e) {
      console.log('[selftest] print falhou:', name, e.message);
    }
  };
  const waitFor = (cond, ms = 90000) => js(`new Promise((res, rej) => {
    const t0 = Date.now();
    const t = setInterval(() => { try { if (${cond}) { clearInterval(t); res(true); } } catch {}
      if (Date.now() - t0 > ${ms}) { clearInterval(t); rej(new Error('timeout: ' + ${JSON.stringify(cond)})); } }, 250);
  })`);
  const paste = (url) => js(`(() => { const u = document.getElementById('url'); u.value = ${JSON.stringify(url)}; u.dispatchEvent(new Event('paste')); })()`);
  const clickText = (sel, text) => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) throw new Error('botão não achado: ' + ${JSON.stringify(text)}); b.click(); })()`);
  // Digita só números, tecla por tecla, como uma pessoa (os ":" aparecem sozinhos).
  const setTime = (id, digits) => js(`(() => { const i = document.getElementById('${id}'); i.focus(); i.select(); i.value = '';
    for (const k of ${JSON.stringify(digits)}) { i.value += k; i.dispatchEvent(new Event('input')); }
    const shown = i.value; i.dispatchEvent(new Event('change')); return shown; })()`);
  const doneCount = () => js(`document.querySelectorAll('#history .state.done').length`);
  const step = async (name, fn) => {
    try { await fn(); console.log('[selftest] OK', name); } catch (e) { console.log('[selftest] FALHOU', name, e.message); await shot(`erro-${name}`); }
  };

  await js(`window.__t = 1`);
  await shot('01-vazio');

  const only = process.env.BAIXADOR_SELFTEST_ONLY; // 'motores', 'youtube' ou 'print'
  if (!only || only === 'motores') await step('atualizar-motores', async () => {
    await js(`document.getElementById('enginesBtn').click()`);
    await waitFor(`document.getElementById('enginesBtn').textContent === 'Atualizar motores'`, 180000);
    const text = await js(`document.getElementById('enginesMsg').textContent`);
    console.log('[selftest] motores:', text);
    await shot('00-motores');
    if (!/yt-dlp: .*gallery-dl: /.test(text)) throw new Error(text);
  });
  if (only === 'motores') return;

  await step('youtube-trecho', async () => {
    await paste('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await waitFor(`document.querySelector('#preview .video img[src^="data:"]')`);
    await shot('02-youtube-previa');
    await clickText('#formats button', 'MP4');
    await clickText('#qualities button', '720p');
    if (await js(`document.getElementById('noAudioRow').hidden`)) throw new Error('chave Sem áudio deveria aparecer em MP4');
    if (await js(`document.getElementById('noAudio').checked`)) throw new Error('chave Sem áudio deveria começar desligada');
    await js(`document.getElementById('noAudio').click()`);
    await js(`(() => { const f = document.getElementById('full'); f.checked = false; f.dispatchEvent(new Event('change')); })()`);
    await setTime('t2', '430');
    await setTime('t1', '200');
    await shot('tela'); // é o docs/tela.png do README
    if (only === 'print') return;
    const s1 = await setTime('t1', '5');
    const s2 = await setTime('t2', '12');
    if (s1 !== '0:05' || s2 !== '0:12') throw new Error(`tempo digitado virou ${s1} / ${s2}`);
    await shot('03-youtube-trecho');
    const before = await doneCount();
    await js(`document.getElementById('dl').click()`);
    await waitFor(`document.querySelectorAll('#history .item').length > 0`);
    await new Promise((r) => setTimeout(r, 1500));
    await shot('04-youtube-baixando');
    await waitFor(`document.querySelectorAll('#history .state.done').length > ${before}`);
    await waitFor(`document.getElementById('url').value === ''`, 5000);
    await shot('05-youtube-concluido');
  });

  if (only) return;

  // Links de posts não ficam no código: passe os seus por variável de ambiente.
  const carrossel = process.env.BAIXADOR_SELFTEST_INSTAGRAM; // post com 3 imagens ou mais
  if (carrossel) await step('instagram-carrossel', async () => {
    await paste(carrossel);
    await waitFor(`document.querySelectorAll('#preview .tile img[src^="data:"]').length >= 2`);
    await js(`document.getElementById('trimSec').hidden`).then((h) => { if (!h) throw new Error('barra de trecho deveria sumir'); });
    await clickText('#formats button', 'JPG');
    await js(`document.getElementById('dl').click()`);
    const msg = await js(`document.getElementById('dlMsg').textContent`);
    if (!/imagem/.test(msg)) throw new Error('deveria pedir para escolher imagem, veio: ' + msg);
    await js(`(() => { const t = document.querySelectorAll('#preview .tile'); t[0].click(); t[2].click(); })()`);
    await shot('06-carrossel-selecao');
    const before = await doneCount();
    await js(`document.getElementById('dl').click()`);
    await waitFor(`document.querySelectorAll('#history .state.done').length > ${before}`);
    await shot('07-carrossel-concluido');
  });

  const fotos = process.env.BAIXADOR_SELFTEST_TIKTOK; // post de fotos com música
  if (fotos) await step('tiktok-foto-audio', async () => {
    await paste(fotos);
    await waitFor(`document.querySelectorAll('#preview .tile').length > 0`);
    await clickText('#formats button', 'MP3');
    const before = await doneCount();
    await js(`document.getElementById('dl').click()`);
    await waitFor(`document.querySelectorAll('#history .state.done').length > ${before}`);
  });

  await step('erro-link', async () => {
    await paste('https://www.youtube.com/watch?v=xxxxxxxxxxx');
    await waitFor(`document.querySelector('#preview .err')`);
    await shot('08-erro-link');
  });

  await step('site-nao-suportado', async () => {
    await paste('https://vimeo.com/123');
    await waitFor(`document.querySelector('#preview .err')`);
  });

  await shot('09-final');
  console.log('[selftest] FIM');
}

module.exports = { run };
