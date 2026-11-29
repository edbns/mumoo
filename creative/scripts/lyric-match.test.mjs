import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { reelIds } from '../netlify/lib/reel.mjs';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const match = await server.ssrLoadModule('/src/lyric-match.ts');
const director = await server.ssrLoadModule('/src/pack-director.ts');
const pack = await server.ssrLoadModule('/src/creatives-pack.ts');
await server.close();

const clip = (id, tags = [], looks) => ({ id, tags, ...(looks ? { looks } : {}) });
const line = (text, startMs, endMs = startMs + 1500) => ({ text, startMs, endMs });

test('a line names what a picture can show, in English, Portuguese and Spanish slang; a feeling names nothing', () => {
  assert.deepEqual(match.lineThings('pull up in the benz'), ['cars']);
  assert.deepEqual(match.lineThings('racks on racks'), ['money']);
  assert.deepEqual(match.lineThings('muita grana no bolso'), ['money']);
  assert.deepEqual(match.lineThings('vamos pa la fiesta'), ['party']);
  assert.deepEqual(match.lineThings('de moto na favela'), ['cars', 'street']);
  assert.deepEqual(match.lineThings('I feel so alone tonight without you').filter(theme => theme !== 'nightlife'), []);
  assert.deepEqual(match.lineThings('cashmere and benzene'), [], 'whole words only');
});

test('a clip fits a line by a tag that shows it, or the vision model seeing it clearly', () => {
  assert.ok(match.pictureShows(clip('a', ['lamborghini']), 'cars'));
  assert.ok(match.pictureShows(clip('b', [], { money: 0.7 }), 'money'));
  assert.ok(!match.pictureShows(clip('c', [], { money: 0.4 }), 'money'));
});

test('two matched clips at most in 15 seconds, never close together, never the same clip twice', () => {
  const clips = [clip('car1', ['supercar']), clip('car2', ['car']), clip('car3', ['bmw']), clip('cash1', ['cash'])];
  const lines = [line('benz', 0), line('benz again', 1000), line('the benz', 4000), line('racks', 8000), line('benz benz', 12000)];
  const pins = match.lyricPins(lines, clips, 15000, 'card');
  assert.equal(pins.length, 2);
  assert.equal(pins[0].atMs, 0);
  assert.ok(pins[1].atMs - pins[0].atMs >= match.PIN_GAP_MS);
  assert.equal(new Set(pins.map(pin => pin.id)).size, pins.length);
  assert.equal(match.lyricPins(lines, clips, 7000, 'card').length, 1, 'a short song takes one');
  assert.deepEqual(match.lyricPins([line('hello world', 0)], clips, 15000, 'card'), [], 'no word that fits, no pin');
  assert.deepEqual(match.lyricPins(lines, [clip('x', ['beach'])], 15000, 'card'), [], 'nothing in the crate that fits, no pin');
  const draws = new Set(Array.from({ length: 12 }, (_, k) => match.lyricPins([line('benz', 0)], clips, 15000, `card${k}`)[0].id));
  assert.ok(draws.size > 1, 'each card can take another car');
});

const assets = Array.from({ length: 8 }, () => ({ kind: 'clip', shots: [[0, 6000]] }));
const BEATS = Array.from({ length: 29 }, (_, i) => 250 + i * 500);
const BARS = BEATS.filter((_, i) => i % 4 === 0);
const music = {
  beatsMs: BEATS, downbeatsMs: BARS, energy: Array.from({ length: 150 }, (_, i) => ({ timeMs: i * 100, rms: i >= 60 ? 0.9 : 0.15 })),
  snaresMs: BEATS.filter((_, i) => i % 2 === 1), kicksMs: BEATS.filter((_, i) => i % 2 === 0), heavyMs: BARS, accentsMs: [3000, 9000],
};

test('the Director plays a pinned clip on its line only, and turns the rest of the reel without it', () => {
  const free = director.planReel(assets, music, 7, 15000);
  const pins = [{ atMs: 3000, endMs: 4500, asset: 5 }, { atMs: 9000, endMs: 10500, asset: 6 }];
  const held = director.planReel(assets, music, 7, 15000, undefined, pins);
  for (const pin of pins) {
    const at = held.find(segment => segment.asset === pin.asset);
    assert.ok(at && at.atMs >= pin.atMs - 250 && at.atMs < pin.endMs, `clip ${pin.asset} plays on its line`);
    assert.equal(held.filter(segment => segment.asset === pin.asset).length, 1, `clip ${pin.asset} plays once`);
  }
  for (let k = 1; k < held.length; k++) assert.notEqual(held[k].asset, held[k - 1].asset);
  assert.deepEqual(held.map(segment => segment.atMs), free.map(segment => segment.atMs), 'the cuts stay where the music put them');
});

test('pins never sit on neighbouring cuts or the last one, and a pin on a still or a missing asset is ignored', () => {
  const times = director.planReel(assets, music, 7, 15000).map(segment => segment.atMs);
  const next = times.findIndex(time => time > 3000);
  const cuts = director.pinnedCuts(times, assets, [
    { atMs: 3000, endMs: 4500, asset: 1 }, { atMs: times[next], endMs: times[next] + 500, asset: 2 },
    { atMs: times.at(-1), endMs: 15000, asset: 3 }, { atMs: 9000, endMs: 10000, asset: 40 },
  ]);
  assert.deepEqual([...cuts.values()], [1]);
  const mixed = [{ kind: 'photo' }, ...assets];
  assert.equal(director.pinnedCuts(times, mixed, [{ atMs: 3000, endMs: 4500, asset: 0 }]).size, 0);
});

test('a card holds the clip its line names, from the other board of a shared crate, inside its reel', () => {
  const filed = (prefix, board, count, over = {}) => Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`, kind: 'video', attitudes: [], tags: [], genre: null, subGenre: null, boards: [board], url: `https://x/${prefix}${i}`, motionUrl: `https://x/${prefix}${i}.mp4`, ...over,
  }));
  const frames = Array.from({ length: 20 }, (_, i) => ({ timeMs: i * 100, rms: 0.2, onsetStrength: 1, centroidHz: 2200, bandwidthHz: 1600, rolloffHz: 3000 }));
  const sha = 'd'.repeat(64);
  const song = {
    version: 1,
    clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 },
    creator: { primaryGenre: { value: 'Hip-Hop & Rap', source: 'creator' }, subGenre: { value: 'Trap', source: 'creator' }, style: { value: 'trap music', name: 'trap music', source: 'creator' } },
    musicAnalysis: { status: 'ready', clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 }, result: { rhythm: { tempo: { status: 'estimated', bpm: 140, gridBpm: 140, alternativesBpm: [] }, beatsMs: [1000, 2000] }, features: { transientsMs: [500, 1500], frames } } },
    approvedLyrics: { cues: [line('walking down the block', 0), line('pull up in the benz', 6000)], source: 'creator_reviewed' },
    lyricMeaning: { status: 'ready', meaning: { attitude: 'confident', sadness: 0, intensity: 4, themes: [] } },
  };
  const library = [...filed('S', 'street-concrete', 40), ...filed('L', 'luxury-flex', 40), ...filed('B', 'luxury-flex', 2, { tags: ['mercedes'] })];
  const rows = ['photography', 'triptych', 'fisheye', 'typewriter'];
  for (const row of rows) {
    for (const slot of pack.recommendRow(row, song, 0, [], library, false, {}, { seed: 'x' })) {
      const pin = slot.reelPins?.find(one => one.atMs === 6000);
      assert.ok(pin && pin.id.startsWith('B'), `${row}: the benz line holds a Mercedes`);
      assert.ok(slot.reelIds.includes(pin.id) && slot.reelIds.length <= pack.REEL_MOST);
    }
  }
  const silent = { ...song, approvedLyrics: undefined };
  assert.ok(pack.recommendRow('photography', silent, 0, [], library, false).every(slot => !slot.reelPins), 'no words, no pins');

  // Marked instrumental, but words were heard: matched the same, word by word as the transcription times them.
  const words = ['pull', 'up', 'in', 'the', 'benz'].map((text, i) => ({ text, startMs: 6000 + i * 300, endMs: 6250 + i * 300 }));
  const hidden = { ...silent, noLyrics: true, heardLyrics: { cues: words } };
  for (const slot of pack.recommendRow('photography', hidden, 0, [], library, false, {}, { seed: 'x' })) {
    assert.deepEqual(slot.reelPins?.map(pin => [pin.atMs, pin.id[0]]), [[6000, 'B']], 'the line holds the Mercedes from its first word');
  }
});

test('words timed one by one are matched as the lines they are sung in', () => {
  const words = [['racks', 0], ['on', 300], ['racks', 600], ['pull', 2400], ['up', 2700]].map(([text, startMs]) => ({ text, startMs, endMs: startMs + 250 }));
  assert.deepEqual(pack.sungLines(words), [{ text: 'racks on racks', startMs: 0, endMs: 850 }, { text: 'pull up', startMs: 2400, endMs: 2950 }]);
});

test('a full reel makes room for a pinned clip without losing its opening picture', () => {
  const reelIds = Array.from({ length: 12 }, (_, i) => `r${i}`);
  const slot = pack.withPins({ id: 'x', reelIds }, [{ atMs: 0, endMs: 1000, id: 'benz' }]);
  assert.equal(slot.reelIds.length, 12);
  assert.equal(slot.reelIds[0], 'r0');
  assert.ok(slot.reelIds.includes('benz'));
});

test('the server takes pins only as places in the reel', () => {
  const id = n => `00000000-0000-4000-8000-00000000000${n}`;
  const opts = reelPins => ({ style: 'filter', reel: [{ id: id(1) }, { id: id(2) }], ...(reelPins !== undefined ? { reelPins } : {}) });
  assert.ok(!reelIds(opts([{ atMs: 0, endMs: 1000, asset: 1 }])).refused);
  assert.ok(reelIds(opts([{ atMs: 0, endMs: 1000, asset: 2 }])).refused, 'past the reel');
  assert.ok(reelIds(opts([{ atMs: 0, endMs: 1000, asset: 0.5 }])).refused);
  assert.ok(reelIds(opts('x')).refused);
  assert.ok(reelIds(opts(Array.from({ length: 7 }, () => ({ atMs: 0, endMs: 1, asset: 0 })))).refused, 'too many');
});

test('of the clips a line names, the ones that move the most are picked', () => {
  const cars = [clip('still1', ['car']), clip('still2', ['car']), clip('fast1', ['car']), clip('fast2', ['car'])];
  cars[0].motion = 0.8; cars[1].motion = 1.2; cars[2].motion = 9; cars[3].motion = 14;
  const picked = new Set(Array.from({ length: 24 }, (_, k) => match.lyricPins([line('benz', 0)], cars, 15000, `card${k}`)[0].id));
  assert.deepEqual([...picked].sort(), ['fast1', 'fast2']);
  assert.deepEqual(match.moving([clip('a'), { ...clip('b'), motion: 1 }]).map(one => one.id), ['a', 'b'], 'one measured clip says nothing yet');
});
