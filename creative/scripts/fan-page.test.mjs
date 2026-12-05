import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { coverAt, fanPage, missingPage, POLICY } from '../netlify/lib/fan-page.mjs';
import { db } from '../netlify/lib/person.mjs';
import { publishLink } from '../netlify/lib/smart-links.mjs';
import handler from '../netlify/functions/fan-page.mjs';

/** Smart links, step three: the page fans open. */

const LINK = {
  source: 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp',
  title: 'Mr. Brightside <script>alert(1)</script>',
  artist: 'The "Killers" & Co',
  cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music/x/1000x1000bb.jpg',
  preview: 'https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a',
  isrc: 'GBFFP0300052',
  services: [
    { service: 'spotify', url: 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp', hidden: false },
    { service: 'apple', url: 'https://music.apple.com/us/album/x/1?i=2&uo=4', hidden: false },
    { service: 'tidal', url: 'https://tidal.com/search?q=x', hidden: true },
  ],
};

test('the page shows the song and only the buttons the artist kept, in their order, safely', () => {
  const html = fanPage(LINK, 'https://mumoo.app/l/mr-brightside', 'https://mumoo.app');
  assert.ok(!html.includes('<script>alert'), 'words are text, never markup');
  assert.ok(html.includes('Mr. Brightside &lt;script&gt;'));
  assert.ok(html.includes('The &quot;Killers&quot; &amp; Co'));
  assert.ok(html.indexOf('>Spotify<') < html.indexOf('>Apple Music<'));
  assert.ok(!html.includes('TIDAL') && !html.includes('tidal.com'), 'a hidden button is not on the page');
  assert.ok(html.includes('href="https://music.apple.com/us/album/x/1?i=2&amp;uo=4"'));
  assert.ok(!/target=/.test(html), 'links open in the same window, so the phone hands them to the app');
  assert.ok(html.includes('<link rel="canonical" href="https://mumoo.app/l/mr-brightside">'));
  assert.ok(html.includes('og:image'), 'a shared link shows the cover');
  assert.ok(html.includes('Listen to Mr. Brightside'), 'and says where to listen');
  assert.ok(html.includes('href="https://mumoo.app/smart-links"'), 'the credit leads artists to make their own');
  assert.ok(html.includes('src="https://mumoo.app/logos/spotify.svg"'), 'each button has its service\'s logo');
  assert.ok(Buffer.byteLength(html) < 15_000, `the page is small (${Buffer.byteLength(html)} bytes)`);
});

test('the cover on the page is sized for a phone, the shared preview keeps the full one', () => {
  const html = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app');
  assert.ok(html.includes('<meta property="og:image" content="https://is1-ssl.mzstatic.com/image/thumb/Music/x/1000x1000bb.jpg">'));
  assert.ok(html.includes('src="https://is1-ssl.mzstatic.com/image/thumb/Music/x/500x500bb.webp" srcset="https://is1-ssl.mzstatic.com/image/thumb/Music/x/500x500bb.webp 500w, https://is1-ssl.mzstatic.com/image/thumb/Music/x/1000x1000bb.webp 1000w"'));
  assert.ok(html.includes("url('https://is1-ssl.mzstatic.com/image/thumb/Music/x/120x120bb.webp')"), 'the blurred backdrop needs only a thumbnail');
  assert.equal(coverAt('https://cdn-images.dzcdn.net/images/cover/ab/1000x1000-000000-80-0-0.jpg', 500), 'https://cdn-images.dzcdn.net/images/cover/ab/500x500-000000-80-0-0.webp');
  assert.equal(coverAt('https://i.scdn.co/image/ab67616d0000b273ff', 120), 'https://i.scdn.co/image/ab67616d00001e02ff');
  assert.equal(coverAt('https://i.ytimg.com/vi/x/hqdefault.jpg', 500), 'https://i.ytimg.com/vi/x/hqdefault.jpg');
  const youtube = fanPage({ ...LINK, cover: 'https://i.ytimg.com/vi/x/hqdefault.jpg' }, 'https://mumoo.app/l/x', 'https://mumoo.app');
  assert.ok(youtube.includes('<img src="https://i.ytimg.com/vi/x/hqdefault.jpg" alt=') && !youtube.includes('srcset'));
});

test('the editor\'s phone shows the same page, its links opening in a new tab', () => {
  const html = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app', { inPhone: true });
  assert.ok(html.includes('<base target="_blank">'));
  const published = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app');
  const plain = published.replace(/ data-(?:ios|android)="[^"]*"/g, '').replace(/<script>\(function\(\)\{var u=navigator\.userAgent[\s\S]*?<\/script>/, '');
  assert.equal(html.replace('<base target="_blank">', '').replace('main{padding-top:64px}', ''), plain, 'the same page, without the apps\' links');
});

test('a published page sends its visits and presses home with its own small script, never the editor\'s phone, and loads no pixel', () => {
  const tracked = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app', { countAs: 'x' });
  assert.ok(tracked.includes('<body data-l="x">'));
  assert.ok(tracked.includes('data-s="spotify"') && tracked.includes('/api/smart-links/track'));
  assert.ok(!/<script[^>]*\ssrc=|facebook\.com|tiktok\.com|googletagmanager|gtag/i.test(tracked), 'no third-party script');
  for (const untracked of [fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app'), fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app', { countAs: 'x', inPhone: true })]) {
    assert.ok(!untracked.includes('/api/smart-links/track') && !untracked.includes('data-l='));
  }
  for (const script of [...tracked.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1])) {
    assert.ok(POLICY.includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`), 'each script is allowed by its hash');
  }
  assert.ok(POLICY.includes("connect-src 'self'"));
});

test('the scripts are the preview player and the apps\' opener, and the page policy allows exactly them', () => {
  const html = fanPage(LINK, 'https://mumoo.app/l/x', 'https://mumoo.app');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  assert.equal(scripts.length, 2);
  for (const script of scripts) assert.ok(POLICY.includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`));
  assert.equal([...POLICY.matchAll(/'sha256-/g)].length, 3);
  assert.ok(POLICY.includes("frame-ancestors 'none'"));
  const quiet = fanPage({ ...LINK, preview: null, cover: null, services: [{ service: 'spotify', url: 'https://spotify.link/abc', hidden: false }] }, 'https://mumoo.app/l/x', 'https://mumoo.app');
  assert.ok(!quiet.includes('<script') && !quiet.includes('<audio') && !quiet.includes('og:image'), 'no preview, no player; no cover, no image');
  assert.ok(missingPage('https://mumoo.app').includes('noindex'));
  const deezer = fanPage({ ...LINK, preview: 'deezer:908604612' }, 'https://mumoo.app/l/x', 'https://mumoo.app');
  assert.ok(deezer.includes('<button id="p"') && deezer.includes('<audio id="a" preload="none" src="https://mumoo.app/api/links/preview?deezer=908604612">'),
    'a song Apple lacks still has its play button, its preview fetched fresh');
});

test('/l/<slug> serves the published page, cached until it changes, and "not here" for anything else', { skip: !process.env.DATABASE_URL, timeout: 30000 }, async () => {
  const sql = db();
  const owner = randomUUID();
  const slug = `test-${randomUUID().slice(0, 8)}`;
  try {
    await sql`insert into app_users (id, email) values (${owner}, ${`${owner}@example.test`})`;
    await publishLink(owner, slug, LINK);
    const response = await handler(new Request(`https://mumoo.app/l/${slug}`), { params: { slug } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Netlify-Cache-Tag'), `link-${slug}`);
    assert.match(response.headers.get('Netlify-CDN-Cache-Control'), /durable/);
    assert.equal(response.headers.get('Netlify-Vary'), 'query=mumoo-none', 'an ad\'s click ID does not make a copy of its own');
    assert.match(await response.text(), /Mr\. Brightside/);

    for (const other of [`gone-${randomUUID().slice(0, 8)}`, 'admin', 'Bad Name']) {
      assert.equal((await handler(new Request(`https://mumoo.app/l/${other}`), { params: { slug: other } })).status, 404, other);
    }
    assert.equal((await handler(new Request(`https://mumoo.app/l/${slug}`, { method: 'POST' }), { params: { slug } })).status, 405);
  } finally {
    await sql`delete from app_users where id = ${owner}`;
  }
});
