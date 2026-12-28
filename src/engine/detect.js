// Detecta de qual plataforma é o link, sem acessar a internet.
// O "hint" é só um palpite rápido; quem decide de verdade se é vídeo ou imagem é o probe.

const PLATFORMS = [
  { id: 'youtube', name: 'YouTube', hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  { id: 'twitch', name: 'Twitch', hosts: ['twitch.tv'] },
  { id: 'kick', name: 'Kick', hosts: ['kick.com'] },
  { id: 'facebook', name: 'Facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'] },
  { id: 'instagram', name: 'Instagram', hosts: ['instagram.com', 'instagr.am'] },
  { id: 'twitter', name: 'X/Twitter', hosts: ['x.com', 'twitter.com'] },
  { id: 'reddit', name: 'Reddit', hosts: ['reddit.com', 'redd.it'] },
  { id: 'tiktok', name: 'TikTok', hosts: ['tiktok.com'] },
];

/** Plataformas onde um post pode ser só imagem (usa gallery-dl). */
const IMAGE_CAPABLE = new Set(['instagram', 'twitter', 'reddit', 'tiktok']);

function hintFor(id, u) {
  const p = u.pathname.toLowerCase();
  switch (id) {
    case 'youtube': case 'twitch': case 'kick': return 'video';
    case 'tiktok':
      if (/\/photo\//.test(p)) return 'images';
      if (/\/video\//.test(p)) return 'video';
      return 'unknown'; // link curto (vt.tiktok.com/...): só o probe sabe
    case 'instagram': return /\/(reels?|tv)\//.test(p) ? 'video' : 'unknown';
    default: return 'unknown';
  }
}

/**
 * @param {string} input texto colado pelo usuário
 * @returns {{platform:string,name:string,url:string,hint:'video'|'images'|'unknown',imageCapable:boolean}|null}
 */
function detect(input) {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (!text) return null;
  if (!/^[a-z]+:\/\//i.test(text)) text = 'https://' + text;
  let u;
  try { u = new URL(text); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const p = PLATFORMS.find((pl) => pl.hosts.some((h) => host === h || host.endsWith('.' + h)));
  if (!p) return null;
  return {
    platform: p.id,
    name: p.name,
    url: u.href,
    hint: hintFor(p.id, u),
    imageCapable: IMAGE_CAPABLE.has(p.id),
  };
}

module.exports = { detect, PLATFORMS };
