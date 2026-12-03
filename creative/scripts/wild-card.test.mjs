import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const pack = await server.ssrLoadModule('/src/creatives-pack.ts');
await server.close();

function song(genre, subGenre, style, sha = 'd'.repeat(64)) {
  const frames = Array.from({ length: 20 }, (_, i) => ({ timeMs: i * 100, rms: 0.2, onsetStrength: 1, centroidHz: 2200, bandwidthHz: 1600, rolloffHz: 3000 }));
  return {
    version: 1,
    clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 },
    creator: { primaryGenre: { value: genre, source: 'creator' }, subGenre: { value: subGenre, source: 'creator' }, style: { value: style, name: style, source: 'creator' } },
    musicAnalysis: {
      status: 'ready', clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 },
      result: { rhythm: { tempo: { status: 'estimated', bpm: 140, gridBpm: 140, alternativesBpm: [] }, beatsMs: [1000, 2000] }, features: { transientsMs: [500, 1500], frames } },
    },
    approvedLyrics: { cues: [{ text: 'hello', startMs: 0, endMs: 380 }], source: 'creator_reviewed' },
    lyricMeaning: { status: 'ready', meaning: { attitude: 'fun', sadness: 0, intensity: 4, themes: ['party'] } },
  };
}
const filed = (prefix, board, count) => Array.from({ length: count }, (_, i) => ({
  id: `${prefix}${i}`, kind: 'video', attitudes: [], tags: [], genre: null, subGenre: null, boards: [board], url: `https://x/${prefix}${i}`,
  motionUrl: `https://x/${prefix}${i}.mp4`, shots: [[0, 4000]],
}));
const techno = song('Electronic & Dance', 'Techno', 'techno');
const PAGES = 60;

test('a Wild Card is on the first page, then turns up now and then, on Rave and Block Party songs only, in one place of the page', () => {
  assert.equal(pack.shelfBoard(techno), 'rave-warehouse');
  const places = Array.from({ length: PAGES }, (_, page) => pack.wildCardPlace(techno, page, 8, { seed: 'visit' }));
  const shown = places.filter(place => place !== null);
  assert.ok(shown.length > PAGES / 6 && shown.length < PAGES / 2, `${shown.length} of ${PAGES} pages`);
  assert.ok(shown.every(place => place >= 0 && place < 8));
  assert.ok(new Set(shown).size > 3, 'not always in the same place');
  for (const seed of ['a', 'b', 'c', 'd', 'e']) assert.notEqual(pack.wildCardPlace(techno, 0, 8, { seed }), null, 'always on the first page');
  assert.notDeepEqual(places, Array.from({ length: PAGES }, (_, page) => pack.wildCardPlace(techno, page, 8, { seed: 'another' })), 'each visit its own');
  const pop = song('Pop', 'General Pop', 'K-pop');
  assert.equal(pack.shelfBoard(pop), 'pop-studio');
  assert.ok(Array.from({ length: PAGES }, (_, page) => pack.wildCardPlace(pop, page, 8, { seed: 'visit' })).every(place => place === null), 'never on another board');
  assert.ok(!pack.SHELF_ROWS.some(def => def.id === 'wildcard'), 'never one of the shelf\'s templates');
});

test('each Wild Card brings a meme the person has not seen, and only once they have seen them all one comes back', () => {
  const memes = filed('meme', 'funny-memes', 5);
  const picks = Array.from({ length: 5 }, (_, turn) => pack.pickMeme(memes, 'song:visit', turn).id);
  assert.equal(new Set(picks).size, 5);
  const seen = new Map([['meme0', 0.2], ['meme1', 0.4], ['meme2', 0.6]]);
  assert.deepEqual(new Set([0, 1].map(turn => pack.pickMeme(memes, 'song:visit', turn, seen).id)), new Set(['meme3', 'meme4']));
  assert.equal(pack.pickMeme(memes, 'song:visit', 2, seen).id, 'meme0', 'then the one seen longest ago');
  assert.equal(pack.pickMeme([{ ...memes[0], shots: undefined }], 'song:visit', 0), null, 'a clip with no shots is no opener');
});

test('a Wild Card is the meme, then an edit of the song\'s footage of its own, cut in a preset\'s rhythm with nothing else of it', () => {
  const library = filed('r', 'rave-warehouse', 40);
  const [meme] = filed('meme', 'funny-memes', 1);
  const card = pack.wildCard(techno, 3, library, meme, {}, { seed: 'visit' });
  assert.equal(card.row, 'wildcard');
  assert.equal(card.wild, true);
  assert.equal(card.reelIds[0], 'meme0');
  assert.ok(card.reelIds.length >= 3 && card.reelIds.length <= pack.REEL_MOST);
  assert.ok(card.reelIds.slice(1).every(id => id.startsWith('r')), 'the rest from the song\'s board');
  assert.ok(card.preset && card.presetTake, 'cut and moved in the preset');
  assert.equal(card.look, undefined);
  assert.equal(card.technique, undefined, 'no trails, glitch or any technique: only the cuts');
  assert.equal(card.grade, undefined);
  assert.ok(card.id.length <= 120, card.id);
  const next = pack.wildCard(techno, 6, library, meme, {}, { seed: 'visit' });
  assert.notDeepEqual(next.reelIds.slice(1), card.reelIds.slice(1), 'another surprise each time');
  assert.notEqual(next.id, card.id);
  const directed = pack.recommendRow('photography', techno, 3, [], library, false, {}, { seed: 'visit' })[0];
  assert.notDeepEqual(directed.reelIds, card.reelIds.slice(1), 'not the Directed card\'s own edit');
  assert.equal(pack.wildCard(techno, 3, [], meme, {}, { seed: 'visit' }), null, 'no footage, no Wild Card');
});
