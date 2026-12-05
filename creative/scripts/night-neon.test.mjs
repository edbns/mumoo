/**
 * Night Drive, Neon & Lo-Fi (the owner's of 5 Dec 2026): about one template in five plays one library clip alone, looped when shorter
 * than the card; the rest edit four to six pictures with the cuts they always had. No ASCII, Broken Screen, Halftone, Stutter, Silhouette
 * or Typewriter, and no Riso for synthwave. Every lo-fi but boom bap, melodic trap and synthwave belong to it alone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { reelIds } from '../netlify/lib/reel.mjs';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const director = await server.ssrLoadModule('/src/pack-director.ts');
const pack = await server.ssrLoadModule('/src/creatives-pack.ts');
const boards = await server.ssrLoadModule('/src/boards.ts');
await server.close();

test('one take: the first clip plays the whole card with no cut, from its first shot, and loops when shorter', () => {
  const assets = [{ kind: 'photo' }, { kind: 'clip', shots: [[0, 2000], [2000, 5000]] }];
  const segments = director.planReel(assets, null, 7, 15000, undefined, [], undefined, true);
  assert.equal(segments.length, 1);
  const [take] = segments;
  assert.deepEqual([take.atMs, take.endMs, take.asset], [0, 15000, 1]);
  assert.equal(take.startMs, director.OPENING_SKIP_MS, 'a clip is never played from its very first frame');
  assert.equal(take.pieceEndMs, 5000);
  assert.equal(director.clipMsAt(take, 1000), director.OPENING_SKIP_MS + 1000);
  assert.equal(director.clipMsAt(take, 4700), director.OPENING_SKIP_MS, 'round again at the end of the clip');
  assert.ok(director.planReel(assets, null, 7, 15000).length > 1, 'without it the reel is cut as before');
});

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const clip = n => ({ id: uuid(n), kind: 'video', attitudes: [], tags: [], genre: null, subGenre: null, url: `https://x/${n}`, motionUrl: `https://x/${n}.mp4`, shots: [[0, 3000], [3000, 6000]], boards: ['night-neon'] });
const LIBRARY = Array.from({ length: 24 }, (_, i) => clip(i + 1));

function profile(sha) {
  const frames = Array.from({ length: 20 }, (_, i) => ({ timeMs: i * 100, rms: 0.2, onsetStrength: 1, centroidHz: 2200, bandwidthHz: 1600, rolloffHz: 3000 }));
  return {
    version: 1,
    clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 },
    creator: { primaryGenre: { value: 'Electronic', source: 'creator' }, subGenre: { value: 'Synthwave / Vaporwave', source: 'creator' }, style: { value: 'synthwave', name: 'synthwave', source: 'creator' } },
    musicAnalysis: { status: 'ready', clip: {}, result: { rhythm: { tempo: { status: 'estimated', bpm: 110, gridBpm: 110, alternativesBpm: [] }, beatsMs: [1000, 2000] }, features: { transientsMs: [], frames } } },
    approvedLyrics: { cues: [{ text: 'hello', startMs: 0, endMs: 380 }], source: 'creator_reviewed' },
    lyricMeaning: { status: 'ready', meaning: { attitude: 'chill', sadness: 0, intensity: 2 } },
  };
}

test('a Night Drive, Neon & Lo-Fi shelf: reels of four to six, about one template in five a single clip, never a split screen', () => {
  const rows = pack.rowsFor(false, null, 'night-neon').map(def => def.id);
  for (const gone of ['ascii', 'broken', 'halftone', 'stutter', 'silhouette', 'typewriter']) assert.ok(!rows.includes(gone), gone);
  assert.ok(rows.includes('fisheye') && rows.includes('riso'), 'Fisheye is back; lo-fi keeps Riso');
  for (const style of ['synthwave', 'vaporwave', 'chillsynth', 'outrun', 'Synthwave / Vaporwave']) {
    assert.ok(!pack.rowsFor(false, null, 'night-neon', style).some(def => def.id === 'riso'), `${style} takes no Riso`);
  }
  assert.ok(pack.rowsFor(false, null, 'street-concrete', 'synthwave').some(def => def.id === 'riso'), 'only on its own board');
  let takes = 0;
  let edits = 0;
  for (let song = 0; song < 6; song++) {
    for (const row of ['photography', 'triptych', 'grain', 'frame', 'fisheye', 'thermal', 'riso', 'window']) {
      for (const slot of pack.recommendRow(row, profile(String(song).repeat(64)), 0, [], LIBRARY)) {
        if (!slot.reelIds) continue;
        assert.equal(slot.board, 'night-neon');
        if (slot.oneTake) {
          takes += 1;
          assert.equal(slot.reelIds.length, 1, slot.reason);
          assert.equal(slot.reelPins, undefined);
          assert.notEqual(row, 'triptych', 'a split screen needs pictures for its tiles');
        } else {
          edits += 1;
          assert.ok(slot.reelIds.length >= 4 && slot.reelIds.length <= 6, `${row}: ${slot.reelIds.length}`);
        }
      }
    }
  }
  assert.ok(takes > 0 && takes < edits / 2, `${takes} one takes, ${edits} edits`);
});

test('about half the graded cards of Night Drive, Neon & Lo-Fi get the pixel filter, in its sizes; the retro washes turn up on every look', () => {
  let graded = 0;
  let pixelled = 0;
  const retro = new Set();
  for (let song = 0; song < 8; song++) {
    for (const row of ['photography', 'grain', 'frame', 'fisheye', 'riso', 'triptych']) {
      for (const slot of pack.recommendRow(row, profile(String(song).repeat(64)), 0, [], LIBRARY)) {
        if (slot.pixel !== undefined) assert.ok(slot.genreGrade && [10, 14, 20].includes(slot.pixel), slot.reason);
        if (!slot.genreGrade) continue;
        graded += 1;
        if (slot.pixel) pixelled += 1;
        if (slot.genreGrade.startsWith('retro')) retro.add(slot.genreGrade);
      }
    }
  }
  assert.ok(pixelled > graded * 0.3 && pixelled < graded * 0.7, `${pixelled} of ${graded}`);
  assert.deepEqual([...retro].sort(), ['retroblue', 'retropink', 'retropurple']);
});

test('every lo-fi but boom bap, melodic trap and synthwave go to Night Drive, Neon & Lo-Fi alone; trap, drill and boom bap stay on the street', () => {
  const song = (style, subGenre, genre = 'Hip-Hop & Rap') => ({ genre, subGenre: subGenre ?? '', ...(style ? { style } : {}) });
  const items = boards.BOARDS.flatMap(board => Array.from({ length: 8 }, (_, i) => ({ id: `${board.id}-${i}`, boards: [board.id] })));
  const own = [
    song('lofi hip-hop', 'Boom Bap / Lo-Fi'), song('late night lo-fi', 'Boom Bap / Lo-Fi'), song('lo-fi music', 'General Electronic', 'Electronic'),
    song('lo-fi house', 'House', 'Electronic'), song('chillhop', 'Boom Bap / Lo-Fi'), song('chillwave', 'Indie Pop', 'Pop'), song('vaportrap', 'Trap'),
    song('melodic trap', 'Trap'), song('synthwave', 'General Electronic', 'Electronic'), song('darksynth', 'General Electronic', 'Electronic'),
    song('outrun', undefined, 'Electronic'), song(undefined, 'Synthwave / Vaporwave', 'Electronic'),
  ];
  for (const wanted of own) {
    assert.equal(boards.soundBoard(wanted, 'song')?.id, 'night-neon', wanted.style ?? wanted.subGenre);
    assert.deepEqual(boards.songCrate(wanted, items, 'song').map(board => board.id), ['night-neon'], `${wanted.style ?? wanted.subGenre}: no mixing`);
  }
  for (const wanted of [song('trap music', 'Trap'), song('UK drill', 'Trap'), song('drill', 'Trap'), song('boom bap', 'Boom Bap / Lo-Fi'), song(undefined, 'Boom Bap / Lo-Fi'), song(undefined, 'Trap')]) {
    assert.notEqual(boards.soundBoard(wanted, 'song')?.id, 'night-neon', wanted.style ?? wanted.subGenre);
    const crate = boards.songCrate(wanted, items, 'song').map(board => board.id);
    assert.ok(crate.includes('street-concrete'), `${wanted.style ?? wanted.subGenre}: ${crate}`);
    assert.ok(!crate.includes('night-neon'), `${wanted.style ?? wanted.subGenre}: never with Night Drive, Neon & Lo-Fi`);
  }
});

test('a one-take card is sent with its one clip; any other reel still needs two', () => {
  const reel = [{ id: uuid(1), kind: 'clip' }];
  assert.deepEqual(reelIds({ style: 'treatment', reel, oneTake: true }), { ids: [uuid(1)] });
  assert.ok(reelIds({ style: 'treatment', reel }).refused);
  assert.ok(reelIds({ style: 'treatment', reel: [...reel, { id: uuid(2) }], oneTake: true }).refused);
  assert.ok(reelIds({ style: 'treatment', reel, oneTake: true, reelPins: [] }).refused);
});

const PROGRAM = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("encode", "modal_creatives_encode_staging.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
answers = []
for case in json.load(sys.stdin):
    try:
        module.parse_meta(json.dumps({"opts": case}))
        answers.append(True)
    except ValueError:
        answers.append(False)
print(json.dumps(answers))
`;
const R2 = 'https://abc123.r2.cloudflarestorage.com/bucket/library/x?X-Amz-Signature=1';
const one = { kind: 'clip', url: R2, shots: [[0, 4000]] };
const card = change => ({ style: 'treatment', treatment: 'grain', treatmentVariant: 'fine', font: 'Anton', fontSecondary: 'Anton', layout: { rotate: 0, scaleBias: 1, cut: 0, seed: 3 }, cues: [], fallbackText: '', typeStyle: 'karaoke',
  preset: 'kodak', presetTake: 'portra-drift', ...change });
const cases = [
  [card({ reel: [one], oneTake: true }), true],
  [card({ reel: [one], oneTake: true, genreGrade: 'peach' }), true],
  [card({ reel: [one, one], genreGrade: 'neon' }), true],
  [card({ reel: [one, one], genreGrade: 'retropink', pixel: 14 }), true],
  [card({ reel: [one, one], pixel: 14 }), false],
  [card({ reel: [one, one], genreGrade: 'retroblue', pixel: 12 }), false],
  [card({ reel: [one, one], genreGrade: 'retroblue', pixel: true }), false],
  [card({ reel: [one] }), false],
  [card({ reel: [one, one], oneTake: true }), false],
  [card({ reel: [{ kind: 'photo', url: R2 }], oneTake: true }), false],
  [card({ reel: [one], oneTake: false }), false],
  [card({ reel: [one], oneTake: true, reelPins: [{ atMs: 0, endMs: 100, asset: 0 }] }), false],
];
const python = spawnSync('python3', ['-c', 'import modal'], { encoding: 'utf8' });

test('the worker takes one clip alone only as one take, and the new grades', { skip: python.status !== 0 && 'Python with Modal is not installed' }, () => {
  const run = spawnSync('python3', ['-c', PROGRAM], { cwd: fileURLToPath(new URL('../../audio-intelligence/', import.meta.url)), input: JSON.stringify(cases.map(([opts]) => opts)), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), cases.map(([, accepted]) => accepted));
});
