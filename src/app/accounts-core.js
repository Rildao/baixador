// Contas conectadas: regras puras (sem Electron), fáceis de testar.

const SITES = {
  instagram: { name: 'Instagram', loginUrl: 'https://www.instagram.com/accounts/login/', domain: 'instagram.com', sessionCookie: 'sessionid' },
  tiktok: { name: 'TikTok', loginUrl: 'https://www.tiktok.com/login', domain: 'tiktok.com', sessionCookie: 'sessionid' },
  reddit: { name: 'Reddit', loginUrl: 'https://www.reddit.com/login/', domain: 'reddit.com', sessionCookie: 'reddit_session' },
  facebook: { name: 'Facebook', loginUrl: 'https://www.facebook.com/login/', domain: 'facebook.com', sessionCookie: 'c_user' },
  twitter: { name: 'X/Twitter', loginUrl: 'https://x.com/i/flow/login', domain: 'x.com', sessionCookie: 'auth_token' },
};

function matchesDomain(cookieDomain, domain) {
  const d = String(cookieDomain || '').replace(/^\./, '').toLowerCase();
  return d === domain || d.endsWith('.' + domain);
}

/** Converte cookies do Electron para o formato cookies.txt (Netscape) que yt-dlp e gallery-dl leem. */
function cookiesToNetscape(cookies) {
  const lines = [
    '# Netscape HTTP Cookie File',
    '# Gerado pelo Baixador. Contém o login das contas conectadas: não compartilhe.',
    '',
  ];
  for (const c of cookies) {
    if (!c.name || /[\t\r\n]/.test(c.name + c.value)) continue;
    const bare = c.domain.replace(/^\./, '');
    const domain = c.hostOnly ? bare : `.${bare}`;
    const exp = c.session || !c.expirationDate ? 0 : Math.floor(c.expirationDate);
    lines.push([
      (c.httpOnly ? '#HttpOnly_' : '') + domain,
      c.hostOnly ? 'FALSE' : 'TRUE',
      c.path || '/',
      c.secure ? 'TRUE' : 'FALSE',
      exp,
      c.name,
      c.value,
    ].join('\t'));
  }
  return lines.join('\n') + '\n';
}

/** Tira "Electron/x" e "Baixador/x" do user agent padrão (alguns sites recusam login com isso). */
function cleanUserAgent(ua) {
  return String(ua).replace(/\s(Electron|baixador)\/\S+/gi, '');
}

module.exports = { SITES, matchesDomain, cookiesToNetscape, cleanUserAgent };
