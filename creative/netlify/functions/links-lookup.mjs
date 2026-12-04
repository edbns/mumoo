import { PICK, lookupSongKept, parseSource, spotifyState } from '../lib/song-lookup.mjs';
import { lookupArtist, parseArtistSource } from '../lib/artist-lookup.mjs';

const reply = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

/**
 * POST /api/links/lookup with {url, pick?} — the song behind a pasted Spotify, Apple Music or YouTube link and its link on every
 * service (`song-lookup.mjs`), or the artist behind a Spotify, Apple Music or Deezer artist link and their page on each (`artist-lookup.mjs`). Open to anyone, so a smart link can be drafted before signing in; only known song links are
 * looked up, and each person is limited. `pick` is the candidate the artist chose when the first answer was not sure (its ISRC, or "deezer:<track id>").
 */
export default async function handler(request) {
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' });
  if (!process.env.DATABASE_URL) return reply(503, { error: 'Smart links are unavailable.' });
  const body = await request.json().catch(() => null);
  const url = typeof body?.url === 'string' ? body.url.slice(0, 500) : '';
  if (parseArtistSource(url)) {
    try {
      const artist = await lookupArtist(url);
      return artist ? reply(200, { song: artist }) : reply(404, { error: 'Couldn’t find that artist. Check the link and try again.' });
    } catch (cause) {
      console.error('links artist lookup:', cause);
      return reply(502, { error: 'Looking up the artist failed. Try again in a moment.' });
    }
  }
  if (!parseSource(url)) return reply(400, { error: 'Paste a song or artist link from Spotify, Apple Music, YouTube or Deezer, or type a name.' });
  try {
    const pick = typeof body?.pick === 'string' && PICK.test(body.pick) ? body.pick : null;
    const song = await lookupSongKept(url, fetch, pick);
    const answer = song ? reply(200, { song }) : reply(404, { error: 'Couldn’t find that song. Check the link and try again.' });
    if (song?.source.startsWith('spotify:')) answer.headers.set('X-Spotify-Api', spotifyState);
    return answer;
  } catch (cause) {
    console.error('links lookup:', cause);
    return reply(502, { error: 'Looking up the song failed. Try again in a moment.' });
  }
}

export const config = { path: '/api/links/lookup', rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ['ip'] } };
