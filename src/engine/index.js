// Porta de entrada do motor. A interface só conversa com o que está aqui.
const { detect } = require('./detect');
const { probe, clearInfoCache } = require('./probe');
const { download } = require('./download');
const { DownloadQueue } = require('./queue');
const { allowedFormats, FORMATS, AUDIO_BITRATES, parseTime, normalizeTrim } = require('./formats');
const { FriendlyError, toFriendly } = require('./errors');
const { sanitizeFilename } = require('./names');
const { updateEngines } = require('./update');

module.exports = {
  detect, probe, clearInfoCache, download, DownloadQueue,
  allowedFormats, FORMATS, AUDIO_BITRATES, parseTime, normalizeTrim,
  FriendlyError, toFriendly, sanitizeFilename, updateEngines,
};
