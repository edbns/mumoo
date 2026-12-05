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
const presets = await server.ssrLoadModule('/src/edit-presets.ts');
const grades = await server.ssrLoadModule('/src/genre-grades.ts');
const techniques = await server.ssrLoadModule('/src/camera-techniques.ts');
const nightFx = await server.ssrLoadModule('/src/night-fx.ts');
const types = await server.ssrLoadModule('/src/type-styles.ts');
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

test('without looping: a clip shorter than its cut ends it, and the next clip takes over; every moment of the card is still played', () => {
  const assets = [{ kind: 'clip', shots: [[0, 600]] }, { kind: 'clip', shots: [[0, 900], [900, 4000]] }, { kind: 'clip', shots: [[0, 700]] }];
  const rhythm = { on: 'beats', every: 4, minMs: 2000, maxMs: 3000 };
  const music = { beatsMs: Array.from({ length: 30 }, (_, i) => i * 500), energy: [] };
  const looped = director.planReel(assets, music, 3, 12000, rhythm);
  assert.ok(looped.some(segment => segment.pieceEndMs > segment.startMs && segment.endMs - segment.atMs > segment.pieceEndMs - segment.fromMs), 'the old edit loops a short piece');
  const once = director.planReel(assets, music, 3, 12000, rhythm, [], undefined, false, true);
  for (const segment of once) {
    if (segment.pieceEndMs > segment.startMs) assert.ok(segment.endMs - segment.atMs <= segment.pieceEndMs - segment.fromMs + 1, JSON.stringify(segment));
  }
  assert.equal(once[0].atMs, 0);
  assert.equal(once.at(-1).endMs, 12000);
  once.slice(1).forEach((segment, index) => assert.equal(segment.atMs, once[index].endMs, 'no gap and no overlap'));
  once.slice(1).forEach((segment, index) => { if (segment.atMs !== looped.find(cut => cut.atMs === segment.atMs)?.atMs) assert.notEqual(segment.asset, once[index].asset, 'a new cut is a new clip'); });
});

test('Night Drive, Neon & Lo-Fi: eight templates for synthwave with Plain on every page, never Club Pulse, Film or a light leak; fewer loops', () => {
  const ids = (board, style) => pack.rowsFor(false, null, board, style).map(def => def.id);
  assert.equal(ids('night-neon', 'synthwave').length, 8, ids('night-neon', 'synthwave').join(','));
  for (const style of ['synthwave', 'vaporwave', 'chillsynth', 'outrun', 'darksynth', 'Synthwave / Vaporwave', 'chillwave', 'lofi hip-hop', 'lo-fi house', 'vaportrap', 'melodic trap']) {
    for (const noLyrics of [false, true]) for (const own of [null, 'photo', 'motion']) assert.ok(pack.rowsFor(noLyrics, own, 'night-neon', style).length >= 8, `${style} ${noLyrics} ${own}: a full page`);
  }
  assert.ok(ids('night-neon', 'lofi hip-hop').length >= 8);
  assert.ok(ids('night-neon', 'synthwave').includes('plain'));
  assert.ok(pack.SHELF_ROWS.find(def => def.id === 'plain').everyPage);
  for (const board of [null, ...boards.BOARD_IDS.filter(id => id !== 'night-neon')]) assert.ok(!ids(board, '').includes('plain'), `${board}: Plain is Night Drive's`);
  const plain = pack.recommendRow('plain', profile('a'.repeat(64)), 0, [], LIBRARY);
  assert.ok(plain.length > 0);
  for (const slot of plain) {
    assert.equal(slot.row, 'plain');
    assert.ok(slot.colourOnly && slot.genreGrade && slot.preset, slot.reason);
    assert.equal(slot.technique, undefined);
    assert.equal(slot.pixel, undefined);
    assert.equal(slot.grade, undefined, 'no mood grade over it either');
    assert.equal(slot.oneTake, undefined);
    assert.ok(slot.reelIds.length >= 4 && slot.noLoop, 'an edit, each clip played once');
  }
  const song = { genre: 'Hip-Hop & Rap', subGenre: 'Trap', style: 'melodic trap' };
  assert.ok(presets.presetsFor(song, 0.9).includes('strobe'), 'Club Pulse would fit it');
  for (let generation = 0; generation < 8; generation++) assert.notEqual(presets.presetAt(song, generation, 0.9, pack.BOARD_LEAVES_OUT_PRESETS['night-neon']), 'strobe');
  assert.ok(!techniques.BOARD_TECHNIQUES['night-neon'].techniques.includes('film'), 'no Film and its sweeping leak');
  for (const id of ['neon', 'sodium', 'peach', 'retropink']) assert.equal(grades.gradeLeaks(id), false, id);
  assert.equal(grades.gradeLeaks('steel'), true, 'other boards keep their leaks');
  const look = grades.gradeColourOnly('retropink');
  assert.ok(!look.sparkle && !look.mist && !look.grain && !look.halation && !look.chroma && !look.vignette, 'the colour alone');
  assert.equal(look.toneHighlight, grades.GENRE_GRADES.retropink.toneHighlight);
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
  [card({ reel: [one, one], genreGrade: 'neon', noLoop: true }), true],
  [card({ reel: [one], oneTake: true, noLoop: true }), false],
  [card({ reel: [one, one], noLoop: false }), false],
  [card({ reel: [one, one], genreGrade: 'neon', colourOnly: true }), true],
  [card({ reel: [one, one], colourOnly: true }), false],
  [card({ reel: [one, one], genreGrade: 'neon', colourOnly: true, pixel: 14 }), false],
  [card({ reel: [one, one], genreGrade: 'neon', nightFx: { glass: 'rain', fps: 12, blurDissolve: true, slowRamp: true } }), true],
  [card({ reel: [one, one], nightFx: { slowRamp: true } }), true],
  [card({ reel: [one, one], nightFx: {} }), false],
  [card({ reel: [one, one], nightFx: { glass: 'snow' } }), false],
  [card({ reel: [one, one], nightFx: { fps: 24 } }), false],
  [card({ reel: [one, one], nightFx: { fps: true } }), false],
  [card({ reel: [one, one], nightFx: { slowRamp: false } }), false],
  [card({ reel: [one, one], nightFx: { glass: 'prism', speed: 2 } }), false],
  [card({ reel: [one, one], genreGrade: 'neon', colourOnly: true, nightFx: { glass: 'bokeh' } }), false],
  [card({ reel: [one, one], preset: undefined, presetTake: undefined, nightFx: { glass: 'bokeh' } }), false],
  [card({ reel: [one, one], typeStyle: 'neon' }), true],
  [card({ reel: [one, one], typeStyle: 'retro' }), true],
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

test('Night Drive, Neon & Lo-Fi: neon, VHS-subtitle and blur-in lyrics; rain, bokeh and prism glass, low frame rates, blur dissolves, whips and slow-downs', () => {
  assert.ok(!types.DEALT_STYLES.includes('neon') && !types.DEALT_STYLES.includes('retro'), 'only this board deals them');
  assert.deepEqual(pack.BOARD_TYPE_STYLES['night-neon'], ['neon', 'retro', 'blur']);
  assert.ok(techniques.BOARD_TECHNIQUES['night-neon'].techniques.includes('whip'));
  const styles = new Set();
  const fx = { glass: new Set(), fps: new Set(), blurDissolve: 0, slowRamp: 0, cards: 0 };
  for (let song = 0; song < 6; song++) {
    for (const row of ['photography', 'triptych', 'grain', 'frame', 'fisheye', 'bento', 'double', 'plain']) {
      for (const slot of pack.recommendRow(row, profile(String(song).repeat(64)), 0, [], LIBRARY)) {
        if (row === 'plain') {
          assert.equal(slot.nightFx, undefined, 'Plain is the colour alone');
          assert.ok(!['neon', 'retro'].includes(slot.typeStyle), 'Plain keeps the lane\'s type');
          continue;
        }
        if (slot.typeStyle) {
          assert.ok(['neon', 'retro', 'blur'].includes(slot.typeStyle), `${row}: ${slot.typeStyle}`);
          styles.add(slot.typeStyle);
        }
        fx.cards += 1;
        if (!slot.nightFx) continue;
        assert.ok(nightFx.isNightFx(slot.nightFx), JSON.stringify(slot.nightFx));
        if (slot.nightFx.glass) fx.glass.add(slot.nightFx.glass);
        if (slot.nightFx.fps) fx.fps.add(slot.nightFx.fps);
        if (slot.nightFx.glass || slot.nightFx.fps) assert.ok(slot.genreGrade, 'glass and frame rate go over a graded picture');
        if (slot.nightFx.blurDissolve) {
          fx.blurDissolve += 1;
          assert.notEqual(slot.technique?.id, 'whip', 'a whip card has no dissolve');
        }
        if (slot.nightFx.slowRamp) fx.slowRamp += 1;
      }
    }
  }
  assert.deepEqual([...styles].sort(), ['blur', 'neon', 'retro']);
  assert.deepEqual([...fx.glass].sort(), ['bokeh', 'prism', 'rain']);
  assert.ok(fx.fps.size >= 2, [...fx.fps].join(','));
  assert.ok(fx.blurDissolve > fx.cards / 8 && fx.blurDissolve < fx.cards / 1.5, `${fx.blurDissolve} of ${fx.cards}`);
  assert.ok(fx.slowRamp > fx.cards / 8 && fx.slowRamp < fx.cards / 1.5, `${fx.slowRamp} of ${fx.cards}`);
  const other = { ...profile('b'.repeat(64)), creator: { primaryGenre: { value: 'Hip-Hop & Rap', source: 'creator' }, subGenre: { value: 'Trap', source: 'creator' }, style: { value: 'trap music', name: 'trap music', source: 'creator' } } };
  for (const slot of pack.recommendRow('photography', other, 0, [], LIBRARY)) {
    assert.equal(slot.nightFx, undefined, 'another board has none');
    assert.ok(!['neon', 'retro'].includes(slot.typeStyle));
  }
});

test('a slow-down cut plays at speed, then slows to under half speed at its cut; a blur dissolve is slower than a plain one', () => {
  const rhythm = { on: 'beats', minMs: 1000, maxMs: 2000, slow: true };
  const beats = Array.from({ length: 30 }, (_, i) => i * 500);
  const music = { beatsMs: beats, energy: [{ timeMs: 0, rms: 0.2 }] };
  const assets = [{ kind: 'clip', shots: [[0, 20000]] }, { kind: 'clip', shots: [[0, 20000]] }];
  const segments = director.planReel(assets, music, 3, 15000, rhythm);
  const slowed = segments.filter(segment => segment.slow);
  assert.ok(slowed.length >= 2, 'long cuts slow down');
  for (const segment of slowed) {
    const length = segment.endMs - segment.atMs;
    assert.equal(director.clipRateAt(segment, segment.atMs + length * 0.25), 1, 'at speed first');
    assert.ok(Math.abs(director.clipRateAt(segment, segment.endMs - 1) - 0.4) < 0.01, 'slowest at the cut');
    const at = t => director.clipMsAt(segment, segment.atMs + t) - director.clipMsAt(segment, segment.atMs);
    assert.ok(Math.abs(at(length) - length * 0.85) < 2, `${at(length)} of ${length}`);
    for (let t = 10; t < length; t += 10) assert.ok(at(t) > at(t - 10), 'never goes back');
  }
  assert.ok(!director.planReel(assets, music, 3, 15000, { ...rhythm, slow: false }).some(segment => segment.slow));
  assert.ok(nightFx.BLUR_DISSOLVE_MS > presets.DISSOLVE_MS);
});
