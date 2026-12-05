import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { IN_APP, appLinks } from '../netlify/lib/app-links.mjs';
import { fanPage } from '../netlify/lib/fan-page.mjs';

/** Smart links from inside Instagram, TikTok and the rest: each button also carries the way into its app. */

const SPOTIFY = 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp';

test('each service\'s link becomes its iOS app\'s own address and an Android intent that falls back to the link', () => {
  assert.deepEqual(appLinks('spotify', SPOTIFY), {
    ios: 'spotify:track:3n3Ppam7vgaVa1iaRUc9Lp',
    android: `intent://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp#Intent;scheme=https;package=com.spotify.music;S.browser_fallback_url=${encodeURIComponent(SPOTIFY)};end`,
  });
  assert.equal(appLinks('spotify', 'https://open.spotify.com/intl-de/artist/0C0XlULifJtAgn6ZNCW2eu?si=x').ios, 'spotify:artist:0C0XlULifJtAgn6ZNCW2eu');
  assert.equal(appLinks('apple', 'https://music.apple.com/us/album/x/1?i=2').ios, 'music://music.apple.com/us/album/x/1?i=2');
  assert.equal(appLinks('youtube', 'https://youtu.be/dQw4w9WgXcQ').ios, 'youtube://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(appLinks('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3').ios, 'youtube://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(appLinks('youtube', 'https://www.youtube.com/@artist').ios, 'youtube://www.youtube.com/@artist');
  assert.equal(appLinks('youtubeMusic', 'https://music.youtube.com/watch?v=abc123def').ios, 'youtubemusic://music.youtube.com/watch?v=abc123def');
  assert.equal(appLinks('deezer', 'https://www.deezer.com/en/track/908604612').ios, 'deezer://www.deezer.com/track/908604612');
  assert.equal(appLinks('tidal', 'https://tidal.com/browse/track/12345').ios, 'tidal://track/12345');
  assert.equal(appLinks('soundcloud', 'https://soundcloud.com/artist/song').ios, null, 'SoundCloud\'s iOS app takes no page address');
  assert.ok(appLinks('soundcloud', 'https://soundcloud.com/artist/song').android.includes('package=com.soundcloud.android'));
  assert.ok(appLinks('amazon', 'https://music.amazon.com/albums/B0?trackAsin=B1').android.includes('package=com.amazon.mp3'));
  for (const [service, url] of [['spotify', 'https://spotify.link/abc'], ['deezer', 'https://link.deezer.com/s/abc'], ['spotify', 'http://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp'],
    ['apple', 'https://evil.example/music.apple.com'], ['spotify', 'not a link']]) assert.equal(appLinks(service, url), null, url);
});

test('Instagram, Facebook, TikTok and Snapchat are told apart from the phone\'s own browsers', () => {
  for (const agent of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Instagram 357.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0]',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview/d8a21c6',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.20.0.37',
  ]) assert.ok(IN_APP.test(agent), agent);
  for (const agent of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  ]) assert.ok(!IN_APP.test(agent), agent);
});

const LINK = {
  title: 'Song', artist: 'Artist',
  services: [{ service: 'spotify', url: SPOTIFY, hidden: false }, { service: 'soundcloud', url: 'https://soundcloud.com/a/b', hidden: false }],
};

/** The page's opener run against one browser, and a press on a button: where it went, and whether the plain link was stopped. */
function press(agent, service, { appOpens = false } = {}) {
  const html = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app', { countAs: 'x' });
  const opener = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(script => script.includes('navigator.userAgent'));
  const button = new RegExp(`<a class="s" href="([^"]*)" data-s="${service}"((?: data-[a-z]+="[^"]*")*)>`).exec(html);
  const attributes = Object.fromEntries([...button[2].matchAll(/ (data-[a-z]+)="([^"]*)"/g)].map(match => [match[1], match[2].replace(/&amp;/g, '&')]));
  const listeners = {};
  const timers = [];
  const went = [];
  const document = {
    hidden: false,
    addEventListener: (type, listener) => { (listeners[type] ??= []).push(listener); },
    removeEventListener: (type, listener) => { listeners[type] = listeners[type].filter(other => other !== listener); },
  };
  const location = { set href(to) { went.push(to); if (appOpens && !to.startsWith('https:')) { document.hidden = true; for (const listener of listeners.visibilitychange ?? []) listener(); } } };
  vm.runInNewContext(opener, {
    navigator: { userAgent: agent, maxTouchPoints: 5 }, document, location,
    setTimeout: (run) => { timers.push(run); return timers.length; }, clearTimeout: (id) => { timers[id - 1] = null; },
  });
  const anchor = { href: button[1], getAttribute: (name) => attributes[name] ?? null };
  let stopped = false;
  for (const listener of listeners.click ?? []) listener({ target: { closest: () => anchor }, preventDefault: () => { stopped = true; } });
  for (const run of timers) run?.();
  return { went, stopped };
}

const INSTAGRAM_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101';
const INSTAGRAM_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Instagram 357.0';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

test('inside Instagram on an iPhone a press opens the app, and goes on to the link when the app is not there', () => {
  assert.deepEqual(press(INSTAGRAM_IOS, 'spotify', { appOpens: true }), { went: ['spotify:track:3n3Ppam7vgaVa1iaRUc9Lp'], stopped: true });
  assert.deepEqual(press(INSTAGRAM_IOS, 'spotify'), { went: ['spotify:track:3n3Ppam7vgaVa1iaRUc9Lp', SPOTIFY], stopped: true });
  assert.deepEqual(press(INSTAGRAM_IOS, 'soundcloud'), { went: [], stopped: false }, 'no iOS address: the plain link');
});

test('inside Instagram on Android a press is the app\'s intent; the phone\'s own browser keeps the plain link', () => {
  const android = press(INSTAGRAM_ANDROID, 'spotify');
  assert.equal(android.stopped, true);
  assert.equal(android.went.length, 1);
  assert.ok(android.went[0].startsWith('intent://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp#Intent;scheme=https;package=com.spotify.music;'));
  assert.deepEqual(press(SAFARI, 'spotify'), { went: [], stopped: false });
});

test('the editor\'s phone gets no app links and no opener', () => {
  const html = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app', { inPhone: true });
  assert.ok(!html.includes('data-android') && !html.includes('navigator.userAgent'));
});
