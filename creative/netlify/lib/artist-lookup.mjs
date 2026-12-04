import { SERVICES } from './services.mjs';


/**
 * An artist's profile behind a pasted Spotify, Apple Music or Deezer artist link (or one the artist found by name), with their own
 * page on every service that has a keyless way to find it (Deezer, Apple Music, and Spotify with its keys), and a search on the rest.
 * The artist can paste their own page (their YouTube channel, their SoundCloud) on any button.
 */

const TIMEOUT_MS = 6000;
const RESULTS = 4;
/** A name to compare: letters and digits of any script, without accents, case or punctuation ("Beyoncé" is "beyonce", "宇多田ヒカル" stays). */
const bare = (name) => String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The service and its id behind a pasted artist link, or null when it is not one we know. */
export function parseArtistSource(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const uri = /^spotify:artist:([A-Za-z0-9]{22})$/.exec(text);
  if (uri) return { platform: 'spotify', id: uri[1] };
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'open.spotify.com') {
    const id = /^\/(?:intl-[a-z-]+\/)?artist\/([A-Za-z0-9]{22})(?:\/|$)/.exec(url.pathname)?.[1];
    return id ? { platform: 'spotify', id } : null;
  }
  if (host === 'music.apple.com' || host === 'itunes.apple.com') {
    const match = /^\/([a-z]{2})\/artist\/(?:[^/]+\/)?(\d{1,15})$/.exec(url.pathname);
    return match ? { platform: 'apple', id: match[2], country: match[1] } : null;
  }
  if (host === 'deezer.com') {
    const id = /^\/(?:[a-z]{2}\/)?artist\/(\d{1,15})$/.exec(url.pathname)?.[1];
    return id ? { platform: 'deezer', id } : null;
  }
  return null;
}

async function getJson(fetcher, url, init) {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  return response.json();
}

const https = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : null);
const appleUrl = (url) => https(url)?.replace(/[?&]uo=\d+/, '') ?? null;

let spotifyToken;
async function spotifyBearer(fetcher) {
  const { SPOTIFY_CLIENT_ID: client, SPOTIFY_CLIENT_SECRET: secret } = process.env;
  if (!client || !secret) return null;
  if (!spotifyToken || spotifyToken.until < Date.now()) {
    const body = await getJson(fetcher, 'https://accounts.spotify.com/api/token', {
      method: 'POST', body: 'grant_type=client_credentials',
      headers: { Authorization: `Basic ${Buffer.from(`${client}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    spotifyToken = { value: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 };
  }
  return spotifyToken.value;
}

/** Artists on Spotify by a name, most followed first (only with its keys). */
async function spotifyArtists(fetcher, name, limit) {
  const token = await spotifyBearer(fetcher);
  if (!token) return [];
  const body = await getJson(fetcher, `https://api.spotify.com/v1/search?type=artist&limit=${limit}&q=${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${token}` } });
  return (body.artists?.items ?? []).filter(item => /^[A-Za-z0-9]{22}$/.test(item?.id ?? '')).map(item => ({
    name: item.name, url: `https://open.spotify.com/artist/${item.id}`, cover: https(item.images?.[0]?.url), fans: item.followers?.total ?? 0,
  }));
}

const deezerArtist = (item) => ({ name: item.name, url: `https://www.deezer.com/artist/${item.id}`, cover: https(item.picture_xl), fans: item.nb_fan ?? 0 });

async function deezerArtists(fetcher, name, limit) {
  const body = await getJson(fetcher, `https://api.deezer.com/search/artist?limit=${limit}&q=${encodeURIComponent(name)}`);
  return (body.data ?? []).filter(item => Number.isSafeInteger(item?.id)).map(deezerArtist);
}

async function appleArtists(fetcher, name, limit, country = 'us') {
  const body = await getJson(fetcher, `https://itunes.apple.com/search?entity=musicArtist&limit=${limit}&country=${country}&term=${encodeURIComponent(name)}`);
  return (body.results ?? []).filter(item => item.wrapperType === 'artist' && appleUrl(item.artistLinkUrl)).map(item => ({ name: item.artistName, url: appleUrl(item.artistLinkUrl), cover: null, fans: 0 }));
}

/** The one of `found` with this very name, the most followed of them (two artists of one name are told apart by their fans); null when none has it. */
const sameName = (found, name) => found.filter(item => bare(item.name) === bare(name)).sort((a, b) => b.fans - a.fans)[0] ?? null;
const quiet = (service) => (cause) => { console.error(`${service} artist:`, cause instanceof Error ? cause.message : cause); return []; };

/** What the pasted link itself tells us: the artist's name, their page there, and their picture where the service gives it. */
async function seedOf(fetcher, source) {
  if (source.platform === 'deezer') {
    const item = await getJson(fetcher, `https://api.deezer.com/artist/${source.id}`);
    return item?.id && item.name ? deezerArtist(item) : null;
  }
  if (source.platform === 'apple') {
    const body = await getJson(fetcher, `https://itunes.apple.com/lookup?id=${source.id}&country=${source.country}`);
    const item = body.results?.find(result => result.wrapperType === 'artist' && String(result.artistId) === source.id);
    return item ? { name: item.artistName, url: appleUrl(item.artistLinkUrl) ?? `https://music.apple.com/${source.country}/artist/${source.id}`, cover: null, fans: 0 } : null;
  }
  const url = `https://open.spotify.com/artist/${source.id}`;
  const body = await getJson(fetcher, `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
  return body.title ? { name: body.title, url, cover: https(body.thumbnail_url), fans: 0 } : null;
}

const searchUrl = {
  spotify: q => `https://open.spotify.com/search/${encodeURIComponent(q)}/artists`,
  apple: q => `https://music.apple.com/us/search?term=${encodeURIComponent(q)}`,
  youtube: q => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  youtubeMusic: q => `https://music.youtube.com/search?q=${encodeURIComponent(q)}`,
  deezer: q => `https://www.deezer.com/search/${encodeURIComponent(q)}/artist`,
  tidal: q => `https://tidal.com/search?q=${encodeURIComponent(q)}`,
  soundcloud: q => `https://soundcloud.com/search/people?q=${encodeURIComponent(q)}`,
  amazon: q => `https://music.amazon.com/search/${encodeURIComponent(q)}`,
};

/**
 * The artist behind a pasted artist link, with a button for every service: their own page where it is found by their exact name,
 * a search elsewhere. Null when the link is not an artist link we know or the artist cannot be found. Shaped like a found song
 * (`lookupSong`), with `kind: 'artist'` and the artist's name as its title.
 */
export async function lookupArtist(raw, fetcher = fetch) {
  const source = parseArtistSource(raw);
  if (!source) return null;
  const seed = await seedOf(fetcher, source);
  if (!seed?.name) return null;
  const name = seed.name;
  const [deezer, apple, spotify] = await Promise.all([
    source.platform === 'deezer' ? seed : deezerArtists(fetcher, name, 5).then(found => sameName(found, name), quiet('deezer')),
    source.platform === 'apple' ? seed : appleArtists(fetcher, name, 5, source.country).then(found => sameName(found, name), quiet('apple')),
    source.platform === 'spotify' ? seed : spotifyArtists(fetcher, name, 5).then(found => sameName(found, name), quiet('spotify')),
  ]);
  const exact = { spotify: spotify?.url, apple: apple?.url, deezer: deezer?.url };
  const links = Object.fromEntries(SERVICES.map(service => [service, exact[service]
    ? { url: exact[service], exact: true }
    : { url: searchUrl[service](name), exact: false }]));
  return {
    kind: 'artist',
    source: String(raw).trim(),
    title: name,
    artist: name,
    durationMs: null,
    isrc: null,
    cover: seed.cover ?? spotify?.cover ?? deezer?.cover ?? null,
    preview: null,
    links,
    confident: true,
  };
}

/**
 * Artists for a typed name, for the artist to choose from: each is then looked up by its link. Deezer (with each artist's picture),
 * then Spotify with its keys; one artist found on both is listed once, Spotify's link kept (the most followed of a name on each are
 * taken as the same artist). Only artists whose name holds what was typed; two artists of one name are both listed, most
 * followed first, so a small artist sharing a famous name still finds themselves.
 */
export async function searchArtists(query, fetcher = fetch) {
  const q = String(query ?? '').trim().slice(0, 120);
  const typed = bare(q);
  if (q.length < 2 || !typed) return [];
  const [spotify, deezer] = await Promise.all([
    spotifyArtists(fetcher, q, RESULTS).catch(quiet('spotify')),
    deezerArtists(fetcher, q, RESULTS).catch(quiet('deezer')),
  ]);
  const close = (list) => list.filter(found => bare(found.name).includes(typed)).sort((a, b) => b.fans - a.fans);
  const listed = close(spotify).map(found => ({ ...found, matched: false }));
  for (const found of close(deezer)) {
    const same = listed.find(known => !known.matched && known.url.includes('spotify') && bare(known.name) === bare(found.name));
    if (same) { same.matched = true; same.cover ??= found.cover; } else listed.push({ ...found, matched: true });
  }
  return listed.sort((a, b) => b.fans - a.fans).slice(0, RESULTS)
    .map(found => ({ kind: 'artist', title: found.name, artist: null, cover: found.cover, url: found.url, preview: null }));
}
