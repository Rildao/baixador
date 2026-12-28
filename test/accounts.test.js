const test = require('node:test');
const assert = require('node:assert/strict');
const { matchesDomain, cookiesToNetscape, cleanUserAgent } = require('../src/app/accounts-core');

test('matchesDomain', () => {
  assert.ok(matchesDomain('.instagram.com', 'instagram.com'));
  assert.ok(matchesDomain('www.instagram.com', 'instagram.com'));
  assert.ok(!matchesDomain('notinstagram.com', 'instagram.com'));
  assert.ok(!matchesDomain('instagram.com.evil.com', 'instagram.com'));
});

test('cookiesToNetscape gera o formato que yt-dlp/gallery-dl leem', () => {
  const txt = cookiesToNetscape([
    { domain: '.instagram.com', hostOnly: false, path: '/', secure: true, httpOnly: true, expirationDate: 1893456000.7, name: 'sessionid', value: 'abc' },
    { domain: 'www.reddit.com', hostOnly: true, path: '/', secure: false, session: true, name: 'x', value: '1' },
    { domain: '.tiktok.com', hostOnly: false, name: 'bad', value: 'tem\ttab' },
  ]);
  const lines = txt.trim().split('\n');
  assert.equal(lines[0], '# Netscape HTTP Cookie File');
  assert.equal(lines[3], '#HttpOnly_.instagram.com\tTRUE\t/\tTRUE\t1893456000\tsessionid\tabc');
  assert.equal(lines[4], 'www.reddit.com\tFALSE\t/\tFALSE\t0\tx\t1');
  assert.equal(lines.length, 5, 'cookie com tab é ignorado');
});

test('cleanUserAgent remove Electron e o nome do app', () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) baixador/0.1.0 Chrome/140.0 Electron/45.2.2 Safari/537.36';
  assert.equal(cleanUserAgent(ua), 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36');
});
