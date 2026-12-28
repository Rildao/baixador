// Contas conectadas (parte que usa o Electron).
// O login acontece numa janela do próprio app, numa sessão separada
// ("persist:accounts"). Depois o app salva essa sessão em cookies.txt,
// que é o que o yt-dlp e o gallery-dl usam nos downloads.
const fs = require('fs');
const path = require('path');
const { BrowserWindow, session } = require('electron');
const { SITES, matchesDomain, cookiesToNetscape, cleanUserAgent } = require('./accounts-core');

const PARTITION = 'persist:accounts';

class Accounts {
  constructor({ file }) {
    this.file = file;
    this.ses = session.fromPartition(PARTITION);
    this.ses.setUserAgent(cleanUserAgent(this.ses.getUserAgent()));
    // Página de login não precisa de câmera, microfone, localização nem notificação.
    this.ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    this.ses.setPermissionCheckHandler(() => false);
  }

  async _siteCookies(site) {
    const all = await this.ses.cookies.get({});
    return all.filter((c) => matchesDomain(c.domain, site.domain));
  }

  async isConnected(id) {
    const site = SITES[id];
    const cookies = await this._siteCookies(site);
    return cookies.some((c) => c.name === site.sessionCookie && c.value);
  }

  async status() {
    const out = [];
    for (const [id, site] of Object.entries(SITES)) {
      out.push({ id, name: site.name, connected: await this.isConnected(id) });
    }
    return out;
  }

  async _removeCookies(cookies) {
    for (const c of cookies) {
      const url = `http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path || '/'}`;
      await this.ses.cookies.remove(url, c.name);
    }
    await this.ses.cookies.flushStore();
  }

  /** Quem entra "com o Google" deixaria a conta Google salva no app: só ficam os sites da lista. */
  async _dropOtherSites() {
    const all = await this.ses.cookies.get({});
    await this._removeCookies(all.filter((c) => !Object.values(SITES).some((s) => matchesDomain(c.domain, s.domain))));
  }

  /** Reescreve o cookies.txt só com os sites conectados. */
  async exportFile() {
    const cookies = [];
    for (const [id, site] of Object.entries(SITES)) {
      if (await this.isConnected(id)) cookies.push(...await this._siteCookies(site));
    }
    if (!cookies.length) {
      fs.rmSync(this.file, { force: true });
      return null;
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, cookiesToNetscape(cookies));
    fs.renameSync(tmp, this.file);
    return this.file;
  }

  /** Abre a janela de login; fecha sozinha quando o login acontece. */
  connect(id, parent) {
    const site = SITES[id];
    if (!site) return Promise.reject(new Error(`Site desconhecido: ${id}`));
    return new Promise((resolve) => {
      const win = new BrowserWindow({
        width: 480,
        height: 760,
        parent,
        title: `Conectar ${site.name}`,
        autoHideMenuBar: true,
        webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, spellcheck: false },
      });
      let closeTimer = null;
      const onChange = (_e, cookie, _cause, removed) => {
        if (!removed && cookie.name === site.sessionCookie && cookie.value && matchesDomain(cookie.domain, site.domain)) {
          // Espera um pouco para o site terminar de gravar os outros cookies.
          clearTimeout(closeTimer);
          closeTimer = setTimeout(() => { if (!win.isDestroyed()) win.close(); }, 2500);
        }
      };
      this.ses.cookies.on('changed', onChange);
      win.on('closed', async () => {
        clearTimeout(closeTimer);
        this.ses.cookies.removeListener('changed', onChange);
        await this._dropOtherSites();
        await this.exportFile();
        resolve(await this.isConnected(id));
      });
      win.loadURL(site.loginUrl);
    });
  }

  async disconnect(id) {
    const site = SITES[id];
    await this._removeCookies(await this._siteCookies(site));
    await this._dropOtherSites();
    // Sem nenhuma conta conectada, apaga também o resto que os sites guardaram (cache, armazenamento local).
    if (!await this.exportFile()) await this.ses.clearStorageData();
  }
}

module.exports = { Accounts, PARTITION };
