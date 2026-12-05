import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookupArtist, parseArtistSource, searchArtists } from '../netlify/lib/artist-lookup.mjs';
import { cleanLink } from '../netlify/lib/smart-links.mjs';
import { fanPage } from '../netlify/lib/fan-page.mjs';

/** Artist profile smart links: a pasted (or found) artist becomes their page on every service, and a fan page to follow them. */

const DEEZER_PHOTO = 'https://cdn-images.dzcdn.net/images/artist/abc/1000x1000-000000-80-0-0.jpg';

/** The services as they answer for Charlotte de Witte (and a second, smaller artist of the same name on Deezer). */
function services(seen = []) {
  return async (url) => {
    seen.push(url);
    const answer = (body) => ({ ok: true, json: async () => body });
    if (url.startsWith('https://api.deezer.com/artist/5384533')) return answer({ id: 5384533, name: 'Charlotte de Witte', link: 'https://www.deezer.com/artist/5384533', picture_xl: DEEZER_PHOTO, nb_fan: 400000 });
    if (url.startsWith('https://api.deezer.com/search/artist')) return answer({ data: [
      { id: 1, name: 'Charlotte De Witte', picture_xl: 'https://cdn-images.dzcdn.net/images/artist/small/1000x1000-000000-80-0-0.jpg', nb_fan: 12 },
      { id: 5384533, name: 'Charlotte de Witte', picture_xl: DEEZER_PHOTO, nb_fan: 400000 },
      { id: 2, name: 'Charlotte', picture_xl: null, nb_fan: 999999 },
    ] });
    if (url.startsWith('https://itunes.apple.com/search')) return answer({ results: [{ wrapperType: 'artist', artistName: 'Charlotte de Witte', artistLinkUrl: 'https://music.apple.com/us/artist/charlotte-de-witte/768227318?uo=4', artistId: 768227318 }] });
    if (url.startsWith('https://itunes.apple.com/lookup')) return answer({ results: [{ wrapperType: 'artist', artistName: 'Charlotte de Witte', artistLinkUrl: 'https://music.apple.com/us/artist/charlotte-de-witte/768227318?uo=4', artistId: 768227318 }] });
    if (url.startsWith('https://open.spotify.com/oembed')) return answer({ title: 'Charlotte de Witte', thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/image/ab67' });
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('artist links from Spotify, Apple Music and Deezer are read, and song or other links are not', () => {
  assert.deepEqual(parseArtistSource('https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso?si=x'), { platform: 'spotify', id: '1lJhME1ZpzsEa5M0wW6Mso' });
  assert.deepEqual(parseArtistSource('https://open.spotify.com/intl-de/artist/1lJhME1ZpzsEa5M0wW6Mso'), { platform: 'spotify', id: '1lJhME1ZpzsEa5M0wW6Mso' });
  assert.deepEqual(parseArtistSource('spotify:artist:1lJhME1ZpzsEa5M0wW6Mso'), { platform: 'spotify', id: '1lJhME1ZpzsEa5M0wW6Mso' });
  assert.deepEqual(parseArtistSource('https://music.apple.com/gb/artist/charlotte-de-witte/768227318'), { platform: 'apple', id: '768227318', country: 'gb' });
  assert.deepEqual(parseArtistSource('https://www.deezer.com/en/artist/5384533'), { platform: 'deezer', id: '5384533' });
  for (const other of ['', 'Charlotte de Witte', 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b', 'https://music.apple.com/us/song/x/1499378615',
    'https://open.spotify.com.evil.example/artist/1lJhME1ZpzsEa5M0wW6Mso', 'javascript:alert(1)', 'https://www.deezer.com/track/3135556']) {
    assert.equal(parseArtistSource(other), null, `${other} is not an artist link`);
  }
});

test('a pasted artist gets their own page where the name is theirs, the most followed of that name, and a search elsewhere', async () => {
  const artist = await lookupArtist('https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', services());
  assert.equal(artist.kind, 'artist');
  assert.equal(artist.title, 'Charlotte de Witte');
  assert.equal(artist.artist, 'Charlotte de Witte');
  assert.equal(artist.preview, null);
  assert.equal(artist.cover, 'https://image-cdn-ak.spotifycdn.com/image/ab67');
  assert.deepEqual(artist.links.spotify, { url: 'https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', exact: true });
  assert.deepEqual(artist.links.apple, { url: 'https://music.apple.com/us/artist/charlotte-de-witte/768227318', exact: true });
  assert.deepEqual(artist.links.deezer, { url: 'https://www.deezer.com/artist/5384533', exact: true });
  assert.equal(artist.links.youtube.exact, false);
  assert.match(artist.links.soundcloud.url, /^https:\/\/soundcloud\.com\/search\/people\?q=Charlotte/);

  const fromDeezer = await lookupArtist('https://www.deezer.com/artist/5384533', services());
  assert.equal(fromDeezer.cover, DEEZER_PHOTO);
  assert.equal(fromDeezer.links.spotify.exact, false, 'without Spotify keys its button is a search');
  assert.equal(await lookupArtist('https://www.deezer.com/artist/404', services()).catch(() => null), null);
});

test('a typed name lists artists of about that name, most followed first, a small one of the same name too, and none for too short a name', async () => {
  const found = await searchArtists('charlotte de witte', services());
  assert.deepEqual(found.map(artist => artist.url), ['https://www.deezer.com/artist/5384533', 'https://www.deezer.com/artist/1']);
  assert.equal(found[0].kind, 'artist');
  const seen = [];
  assert.deepEqual(await searchArtists('c', services(seen)), []);
  assert.equal(seen.length, 0);
});

test('an artist profile is kept with its kind and the artist as its title, never a song\'s preview or code', () => {
  const services = [{ service: 'spotify', url: 'https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', hidden: false },
    { service: 'youtube', url: 'https://www.youtube.com/@charlottedewitte', hidden: false }];
  const { link } = cleanLink({ kind: 'artist', source: 'https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', title: 'whatever', artist: 'Charlotte de Witte',
    cover: DEEZER_PHOTO, preview: 'https://audio-ssl.itunes.apple.com/x.m4a', isrc: 'GBFFP0300052', services });
  assert.equal(link.kind, 'artist');
  assert.equal(link.title, 'Charlotte de Witte');
  assert.equal(link.preview, null);
  assert.equal(link.isrc, null);
  assert.equal(link.services[1].url, 'https://www.youtube.com/@charlottedewitte');
  assert.ok(cleanLink({ kind: 'artist', source: 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b', artist: 'x', services }).error, 'a profile needs an artist link');
  assert.ok(cleanLink({ source: 'https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', title: 'x', artist: 'x', services }).error, 'a song needs a song link');
  assert.equal(cleanLink({ source: 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b', title: 'x', artist: 'y', services }).link.kind, undefined);
});

test('the fan page of a profile shows the artist in a circle with Follow buttons, Subscribe on YouTube', () => {
  const html = fanPage({ kind: 'artist', source: 'https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', title: 'Charlotte <de> Witte', artist: 'Charlotte <de> Witte',
    cover: DEEZER_PHOTO, preview: null, isrc: null, services: [
      { service: 'spotify', url: 'https://open.spotify.com/artist/1lJhME1ZpzsEa5M0wW6Mso', hidden: false },
      { service: 'youtube', url: 'https://www.youtube.com/@charlottedewitte', hidden: false },
    ] }, 'https://mumoo.example/l/cdw', 'https://mumoo.example');
  assert.match(html, /<h1>Charlotte &lt;de&gt; Witte<\/h1><p class="by">Artist<\/p>/);
  assert.match(html, /class="art face"/);
  assert.match(html, /<span>Spotify<\/span><em>Follow<\/em>/);
  assert.match(html, /<span>YouTube<\/span><em>Subscribe<\/em>/);
  assert.match(html, /og:type" content="profile"/);
  assert.match(html, /Follow Charlotte &lt;de&gt; Witte on Spotify and YouTube\./);
  assert.doesNotMatch(html, /\bListen\b|Play preview|<audio/);
});
