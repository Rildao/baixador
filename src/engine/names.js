// Nomes de arquivo: título original, só removendo o que o Windows não aceita.
const fs = require('fs');
const path = require('path');

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

function sanitizeFilename(title, fallback = 'download') {
  let s = String(title ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, (c) => ({ ':': ' -', '"': "'", '/': '-', '\\': '-', '|': '-', '?': '', '*': '', '<': '(', '>': ')' }[c]))
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (s.length > 180) s = s.slice(0, 180).trim();
  if (!s || RESERVED.test(s)) s = fallback;
  return s;
}

/** Se o arquivo já existe, devolve "Nome (2).ext", "Nome (3).ext"... */
function uniquePath(p) {
  if (!fs.existsSync(p)) return p;
  const { dir, name, ext } = path.parse(p);
  for (let i = 2; ; i++) {
    const c = path.join(dir, `${name} (${i})${ext}`);
    if (!fs.existsSync(c)) return c;
  }
}

module.exports = { sanitizeFilename, uniquePath };
