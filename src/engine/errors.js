// Traduz os erros técnicos dos motores em mensagens claras, em português,
// sempre dizendo o que aconteceu e o que fazer.

const MESSAGES = {
  INVALID_URL: ['Link inválido', 'Confira se você copiou o link inteiro, começando com https://.'],
  UNSUPPORTED_URL: ['Site não suportado', 'Por enquanto: YouTube, Twitch, Kick, Facebook, Instagram, X/Twitter, Reddit e TikTok.'],
  NO_VIDEO: ['Esse link não tem vídeo', 'Parece ser um post de imagem. Escolha JPG ou PNG.'],
  NO_MEDIA: ['Nada para baixar nesse link', 'O post pode ter sido apagado ou ser só texto.'],
  PRIVATE: ['Conteúdo privado', 'Só dá para baixar se a sua conta tiver acesso. Ative "usar login do navegador" nas opções.'],
  LOGIN_REQUIRED: ['O site pediu login', 'Ative "usar login do navegador" nas opções, com a conta logada no navegador escolhido.'],
  COOKIES_UNREADABLE: ['Não deu para ler o login do navegador', 'Use um arquivo cookies.txt nas opções (Chrome e Edge não deixam ler o login direto). No Firefox, feche o navegador e tente de novo.'],
  BLOCKED: ['O site bloqueou o acesso', 'Ative "usar login do navegador" nas opções. Se continuar, os motores podem precisar de atualização.'],
  AGE_RESTRICTED: ['Conteúdo com restrição de idade', 'Ative "usar login do navegador" com uma conta maior de idade.'],
  ENGINE_OUTDATED: ['Motor de download desatualizado', 'O site mudou e o motor do app ficou para trás. Clique em "Atualizar motores" (no topo) e tente de novo.'],
  UNAVAILABLE: ['Conteúdo indisponível', 'Foi removido, bloqueado no seu país ou o link está errado.'],
  LIVE_NOT_STARTED: ['A live ainda não começou', 'Tente de novo quando a transmissão estiver no ar ou depois que virar VOD.'],
  FORMAT_UNAVAILABLE: ['Qualidade não disponível', 'Escolha uma qualidade menor.'],
  RATE_LIMITED: ['O site bloqueou temporariamente', 'Muitos downloads seguidos. Espere alguns minutos e tente de novo.'],
  NETWORK: ['Falha de conexão', 'Confira sua internet e clique em baixar de novo.'],
  DISK_FULL: ['Disco cheio', 'Libere espaço ou escolha outra pasta de destino.'],
  PERMISSION: ['Sem permissão na pasta', 'Escolha outra pasta de destino ou feche o arquivo se ele estiver aberto em outro programa.'],
  CONVERT_FAILED: ['Falha ao converter o arquivo', 'Tente outro formato. Se continuar, me mande o detalhe do erro.'],
  MISSING_TOOL: ['Componente do app faltando', 'Reinstale o app. Faltou:'],
  CANCELLED: ['Cancelado', ''],
  UNKNOWN: ['Erro inesperado', 'Tente de novo. Se continuar, me mande o detalhe do erro.'],
};

// Ordem importa: o primeiro padrão que bater vence.
const PATTERNS = [
  ['COOKIES_UNREADABLE', /Could not copy \w+ cookie database|Failed to decrypt with DPAPI|cookies? (database|file).*(locked|not found)|could not find \w+ cookies database|Unable to (load|read) cookies|App-Bound/i],
  ['UNSUPPORTED_URL', /Unsupported URL|No suitable extractor|unsupported URL/i],
  ['NO_VIDEO', /There is no video in this post|No video formats found|This post does not contain (a )?video/i],
  ['LIVE_NOT_STARTED', /live event will begin|Premieres in|This live event|is not currently live|waiting for scheduled stream/i],
  ['PRIVATE', /private video|This video is private|account is private|Private post/i],
  ['AGE_RESTRICTED', /confirm your age|age[- ]restricted|inappropriate for some users/i],
  ['LOGIN_REQUIRED', /login required|requires? (authentication|login)|authentication is required|Sign in to confirm|use --cookies|logged[- ]in|AuthorizationError|AuthRequired|redirect to login|accounts\/login/i],
  ['BLOCKED', /HTTP Error 403|403: Forbidden|blocked by network security/i],
  ['RATE_LIMITED', /HTTP Error 429|Too Many Requests|rate[- ]limit/i],
  // Vem antes de UNAVAILABLE: com o yt-dlp velho, o YouTube parece "indisponível" sem estar.
  ['ENGINE_OUTDATED', /challenge solving failed|Confirm you are on the latest version using\s+yt-dlp -U/i],
  ['UNAVAILABLE', /Video unavailable|(video|content|post) (is )?(unavailable|not available)|has been removed|no longer available|not available in your country|HTTP Error 404|NotFoundError|does not exist/i],
  ['FORMAT_UNAVAILABLE', /Requested format is not available/i],
  ['DISK_FULL', /No space left|Errno 28|ENOSPC/i],
  ['PERMISSION', /Permission denied|Errno 13|EACCES|EPERM|being used by another process/i],
  ['NETWORK', /getaddrinfo|timed out|Connection (reset|refused|aborted)|Network is unreachable|Temporary failure in name resolution|Unable to download webpage|ECONNRESET|ETIMEDOUT|ENOTFOUND/i],
];

class FriendlyError extends Error {
  constructor(code, { detail = '', cause } = {}) {
    const [title, hint] = MESSAGES[code] || MESSAGES.UNKNOWN;
    super(title);
    this.code = MESSAGES[code] ? code : 'UNKNOWN';
    this.title = title;
    this.hint = code === 'MISSING_TOOL' && detail ? `${hint} ${detail}.` : hint;
    this.detail = detail;
    if (cause) this.cause = cause;
  }
  toJSON() {
    return { code: this.code, title: this.title, hint: this.hint, detail: this.detail };
  }
}

/** Pega a linha mais relevante do stderr (a última "ERROR:", se houver). */
function lastErrorLine(stderr = '') {
  const lines = String(stderr).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const errs = lines.filter((l) => /^(ERROR|\[error\])/i.test(l) || /error/i.test(l));
  return (errs.at(-1) || lines.at(-1) || '').slice(0, 500);
}

function classify(text = '') {
  for (const [code, re] of PATTERNS) if (re.test(text)) return code;
  return 'UNKNOWN';
}

/** Converte qualquer coisa (stderr, Error) em FriendlyError. */
function toFriendly(input) {
  if (input instanceof FriendlyError) return input;
  if (input && input.code === 'CANCELLED') return new FriendlyError('CANCELLED');
  const text = input instanceof Error ? `${input.code || ''} ${input.message}` : String(input || '');
  return new FriendlyError(classify(text), { detail: lastErrorLine(text) });
}

module.exports = { FriendlyError, toFriendly, classify, MESSAGES };
