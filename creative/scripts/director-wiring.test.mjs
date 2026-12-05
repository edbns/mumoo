import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { REEL_MAX, reelFrom, reelIds } from '../netlify/lib/reel.mjs';

/** The Director's reel: which cards are edited, from what, and what the cloud accepts. */

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const pack = await server.ssrLoadModule('/src/creatives-pack.ts');
const reel = await server.ssrLoadModule('/src/pack-reel.ts');
const director = await server.ssrLoadModule('/src/pack-director.ts');
await server.close();

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const photo = n => ({ id: uuid(n), kind: 'photo', attitudes: ['love'], tags: [], genre: null, subGenre: null, url: `https://x/${n}`, cutoutUrl: `https://x/${n}.cut` });
const clip = (n, kind = 'video') => ({ id: uuid(n), kind, attitudes: ['love'], tags: [], genre: null, subGenre: null, url: `https://x/${n}`, motionUrl: `https://x/${n}.mp4`, shots: [[0, 3000], [3000, 6000]] });

function profile(sha = 'b'.repeat(64)) {
  const frames = Array.from({ length: 20 }, (_, i) => ({ timeMs: i * 100, rms: 0.2, onsetStrength: 1, centroidHz: 2200, bandwidthHz: 1600, rolloffHz: 3000 }));
  return {
    version: 1,
    clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 },
    creator: { primaryGenre: { value: 'Pop', source: 'creator' } },
    musicAnalysis: {
      status: 'ready',
      clip: { sourceSha256: sha, offsetMs: 0, durationMs: 15000 },
      result: { rhythm: { tempo: { status: 'estimated', bpm: 125, gridBpm: 125, alternativesBpm: [] }, beatsMs: [1000, 2000] }, features: { transientsMs: [500, 1500], frames } },
    },
    approvedLyrics: { cues: [{ text: 'hello', startMs: 0, endMs: 380 }], source: 'creator_reviewed' },
    lyricMeaning: { status: 'ready', meaning: { attitude: 'love', sadness: 1, intensity: 3 } },
  };
}

const LIBRARY = [photo(1), photo(2), photo(3), clip(4), photo(5), clip(6, 'gif'), photo(7), photo(8)];
const REEL_ROWS = ['photography', 'triptych', 'fisheye', 'collage', 'frame', 'bento', 'grain', 'double', 'sideways', 'typewriter', 'broken', 'thermal', 'halftone', 'stutter', 'ascii', 'riso', 'window', 'silhouette'];

test('Directed, the looks, treatments, Riso and Window are edited reels of two or more library pictures', () => {
  for (const row of REEL_ROWS) {
    const slots = pack.recommendRow(row, profile(), 0, [], LIBRARY, false);
    assert.ok(slots.length > 0, row);
    for (const slot of slots) {
      assert.ok(slot.reelIds && slot.reelIds.length >= 2 && slot.reelIds.length <= REEL_MAX, `${row}: ${slot.reelIds}`);
      assert.equal(new Set(slot.reelIds).size, slot.reelIds.length, 'no picture twice in a reel');
      assert.ok(slot.reelIds.every(id => LIBRARY.some(item => item.id === id)));
      assert.equal(slot.libraryId, undefined);
      assert.equal(slot.plateId, undefined);
      assert.equal(slot.effectId, undefined);
    }
  }
});

test('several of the person\'s own pictures are dealt like the library, and nothing of ours comes in', () => {
  // As the page deals them: no feeling, no genre, no tags of their own.
  const own = [photo(11), photo(12), clip(13)].map(item => ({ ...item, attitudes: ['neutral'] }));
  const ids = new Set(own.map(item => item.id));
  for (const row of REEL_ROWS) {
    const slots = pack.recommendRow(row, profile(), 0, [], own, false);
    assert.ok(slots.length > 0, row);
    for (const slot of slots) {
      const drawn = slot.reelIds ?? (slot.libraryId ? [slot.libraryId] : []);
      assert.ok(drawn.length > 0 && drawn.every(id => ids.has(id)), `${row}: ${JSON.stringify(slot)}`);
      assert.equal(slot.plateId, undefined, `${row} draws none of our photos`);
      assert.equal(slot.effectId, undefined, `${row} draws none of our baked effects`);
    }
  }
});

test('each card of a row opens on a different picture, and the cards are told apart', () => {
  for (const row of ['photography', 'thermal', 'riso']) {
    const slots = pack.recommendRow(row, profile(), 0, [], LIBRARY, false);
    assert.equal(new Set(slots.map(slot => slot.id)).size, slots.length, row);
    assert.equal(new Set(slots.map(slot => slot.reelIds[0])).size, slots.length, `${row} opens a different way on each card`);
  }
});

test('a reel is never made of stills alone when the library has a clip', () => {
  const stillsFirst = [photo(1), photo(2), photo(3), photo(5), photo(7), photo(8), clip(4)];
  for (const row of ['photography', 'thermal', 'riso', 'window']) {
    const [slot] = pack.recommendRow(row, profile(), 0, [], stillsFirst, false);
    assert.ok(slot.reelIds.includes(uuid(4)), row);
  }
});

test('a reel is clips with four stills at most, and with footage enough no template shares a picture and each Refresh brings new ones', () => {
  const big = [...Array.from({ length: 200 }, (_, i) => photo(1000 + i)), ...Array.from({ length: 320 }, (_, i) => clip(2000 + i))];
  const clips = new Set(big.filter(item => item.kind !== 'photo').map(item => item.id));
  const shelf = pack.SHELF_ROWS.filter(def => !def.boards).map(def => def.id).filter(row => !['pulise', 'dust'].includes(row));
  let before = new Set();
  for (const generation of [0, 1]) {
    const leads = shelf.map(row => pack.recommendRow(row, profile(), generation, [], big, false)[0]);
    const ids = leads.flatMap(slot => slot.reelIds);
    for (const slot of leads) {
      assert.equal(slot.reelIds.length, pack.REEL_MOST, `Refresh ${generation}: a full reel`);
      assert.equal(slot.reelIds.filter(id => !clips.has(id)).length, director.REEL_STILLS, 'four stills, the rest clips');
    }
    assert.equal(new Set(ids).size, ids.length, `Refresh ${generation}: a picture on two templates`);
    assert.ok(ids.every(id => !before.has(id)), `Refresh ${generation} repeats a picture of the Refresh before`);
    assert.equal(new Set(leads.map(slot => slot.cutSeed)).size, leads.length, 'and each is cut its own way');
    before = new Set(ids);
  }
});

test('a small board is dealt round every template: each reel takes as many different clips as it can, each opening on its own', () => {
  const board = [...Array.from({ length: 3 }, (_, i) => photo(20 + i)), ...Array.from({ length: 40 }, (_, i) => clip(100 + i))];
  const leads = REEL_ROWS.map(row => pack.recommendRow(row, profile(), 0, [], board, false)[0].reelIds);
  for (const reel of leads) {
    assert.equal(reel.length, pack.REEL_MOST, 'nine clips and the three stills');
    assert.equal(new Set(reel).size, reel.length, 'no picture twice in a reel');
  }
  assert.equal(new Set(leads.map(reel => reel[0])).size, leads.length, 'every template opens on its own clip');
  const uses = new Map();
  for (const id of leads.flat()) uses.set(id, (uses.get(id) ?? 0) + 1);
  const clipUses = board.filter(item => item.kind !== 'photo').map(item => uses.get(item.id) ?? 0);
  assert.ok(Math.min(...clipUses) >= 1 && Math.max(...clipUses) - Math.min(...clipUses) <= 2, `the whole board is dealt, evenly: ${clipUses}`);
  const stillsOnly = [...LIBRARY.filter(item => item.kind === 'photo'), ...Array.from({ length: 22 }, (_, i) => photo(20 + i))];
  for (const row of ['photography', 'riso']) {
    const reel = pack.recommendRow(row, profile(), 0, [], stillsOnly, false)[0].reelIds;
    assert.ok(reel.length >= 2 && reel.length <= 8, `${row}: no clip at all, a short reel of stills`);
  }
});

test('with fewer than two pictures, or the person’s own, a card is not a reel', () => {
  const one = pack.recommendRow('photography', profile(), 0, [], [photo(1)], false);
  assert.ok(one.every(slot => !slot.reelIds && slot.libraryId === uuid(1)));
  for (const row of ['photography', 'thermal', 'window']) {
    assert.ok(pack.recommendRow(row, profile(), 0, [], LIBRARY, true).every(slot => !slot.reelIds), `${row}: their own picture is drawn instead`);
  }
});

test('Dust and Pulise are not reels', () => {
  for (const row of ['dust', 'pulise']) {
    assert.ok(pack.recommendRow(row, profile(), 0, [], LIBRARY, false).every(slot => !slot.reelIds), row);
  }
});

test('Refresh deals the director other pictures, and the same song gets the same reels', () => {
  // A library bigger than the pool of eight: otherwise every deal would hold the same eight pictures.
  const big = [...LIBRARY, ...Array.from({ length: 16 }, (_, i) => photo(20 + i)), clip(40), clip(41)];
  const reels = generation => pack.recommendRow('photography', profile(), generation, [], big, false).map(slot => slot.reelIds.join());
  assert.deepEqual(reels(0), reels(0));
  assert.notDeepEqual(reels(0), reels(1));
});

test('the cloud’s links carry no id, so each picture is still told apart (by its link, not its signature)', () => {
  const link = (name, signature) => `https://acc.r2.cloudflarestorage.com/bucket/library/${name}?X-Amz-Signature=${signature}`;
  const keys = [reel.reelKey({ kind: 'photo', url: link('a', 1) }), reel.reelKey({ kind: 'clip', url: link('b', 1) }), reel.reelKey({ kind: 'photo', url: link('c', 1) })];
  assert.equal(new Set(keys).size, 3, 'three links, three pictures: never one picture shown for all of them');
  assert.equal(reel.reelKey({ kind: 'photo', url: link('a', 1) }), reel.reelKey({ kind: 'photo', url: link('a', 2) }), 'a renewed link is the same picture');
});

/* ---------- the server ---------- */

test('the server takes a reel of two to eight library ids for Our photography, treatments and Riso only', () => {
  const ids = [uuid(1), uuid(2), uuid(3)];
  const reel = ids.map(id => ({ id, kind: 'photo' }));
  assert.deepEqual(reelIds({ style: 'filter', reel }), { ids });
  assert.deepEqual(reelIds({ style: 'treatment', reel }), { ids });
  assert.deepEqual(reelIds({ style: 'riso', reel }), { ids });
  assert.ok(reelIds({ style: 'dust', reel }).refused);
  assert.ok(reelIds({ style: 'filter', reel: reel.slice(0, 1) }).refused);
  assert.ok(reelIds({ style: 'filter', reel: Array.from({ length: REEL_MAX + 1 }, (_, i) => ({ id: uuid(i + 1) })) }).refused);
  assert.ok(reelIds({ style: 'filter', reel: [...reel, reel[0]] }).refused, 'no picture twice');
  assert.ok(reelIds({ style: 'filter', reel: [{ id: 'not-an-id' }, { id: uuid(1) }] }).refused);
  assert.ok(reelIds({ style: 'filter', reel, plateId: 'x' }).refused, 'a reel is the only picture');
  assert.ok(reelIds({ style: 'filter', reel, motionUrl: 'https://evil/x.mp4' }).refused);
});

test('what goes to the worker is what the library said, never what the page said', () => {
  const sent = reelFrom([{ kind: 'photo', url: 'https://a/1' }, { kind: 'clip', url: 'https://a/2', shots: [[0, 100]] }]);
  assert.deepEqual(sent, [{ kind: 'photo', url: 'https://a/1' }, { kind: 'clip', url: 'https://a/2', shots: [[0, 100]] }]);
});

/* ---------- the worker ---------- */

const worker = fileURLToPath(new URL('../../audio-intelligence/modal_creatives_encode_staging.py', import.meta.url));
const PROGRAM = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("worker", ${JSON.stringify(worker)})
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
answers = []
for case in json.load(sys.stdin):
    try:
        module.parse_meta(json.dumps({"opts": case["opts"]}))
        module.check_media(case["opts"], {name: b"x" for name in case["media"]})
        answers.append({"accepted": True})
    except ValueError as error:
        answers.append({"accepted": False, "error": str(error)})
print(json.dumps(answers))
`;
const R2 = 'https://abc123.r2.cloudflarestorage.com/bucket/library/x?X-Amz-Signature=1';
const filter = { style: 'filter', font: 'Anton', fontSecondary: 'Anton', layout: { rotate: 0, scaleBias: 1, cut: 0, seed: 3 }, cues: [], fallbackText: '', typeStyle: 'karaoke', look: 'thermal' };
const reelOf = (...entries) => entries.map(entry => ({ kind: 'photo', url: R2, ...entry }));
const card = (change, media = []) => ({ opts: { ...filter, ...change }, media });
const wild = { look: undefined, preset: 'kodak', presetTake: 'portra-drift' };
const riso = { style: 'riso', inkSet: 'pink-blue', layout: { rotate: 0, scaleBias: 1, cut: 0, seed: 3 } };

const cases = {
  filterReel: [card({ reel: reelOf({}, { kind: 'clip', shots: [[0, 3000], [3000, 6000]] }) }), true],
  rotatingLook: [card({ look: 'halftone', reel: reelOf({}, {}, {}) }), true],
  risoReel: [card({ ...riso, look: undefined, reel: reelOf({ kind: 'clip' }, { kind: 'clip' }) }), true],
  oneOnly: [card({ reel: reelOf({}) }), false],
  twelve: [card({ reel: reelOf(...Array.from({ length: 12 }, () => ({}))) }), true],
  thirteen: [card({ reel: reelOf(...Array.from({ length: 13 }, () => ({}))) }), false],
  eight: [card({ reel: reelOf({}, {}, {}, {}, {}, {}, {}, {}) }), true],
  notALink: [card({ reel: reelOf({}, { url: 'javascript:alert(1)' }) }), false],
  httpLink: [card({ reel: reelOf({}, { url: R2.replace('https', 'http') }) }), false],
  anotherHost: [card({ reel: reelOf({}, { url: 'https://evil.example.com/a.mp4' }) }), false],
  lookalikeHost: [card({ reel: reelOf({}, { url: 'https://r2.cloudflarestorage.com.evil.com/a' }) }), false],
  credentials: [card({ reel: reelOf({}, { url: 'https://u:p@abc.r2.cloudflarestorage.com/a' }) }), false],
  unknownKind: [card({ reel: reelOf({}, { kind: 'audio' }) }), false],
  extraKey: [card({ reel: reelOf({}, { path: '/etc/passwd' }) }), false],
  shotsOnAPhoto: [card({ reel: reelOf({}, { shots: [[0, 100]] }) }), false],
  badShots: [card({ reel: reelOf({}, { kind: 'clip', shots: [[100, 0]] }) }), false],
  withMedia: [card({ reel: reelOf({}, {}) }, ['photo']), false],
  withPlate: [card({ plateId: 'x', reel: reelOf({}, {}) }), false],
  withEffect: [card({ look: undefined, effectId: 'x', reel: reelOf({}, {}) }), false],
  depthIsGone: [card({ look: 'depthfog', reel: reelOf({}, {}) }), false],
  cutoutsOnAPlainLook: [card({ reel: reelOf({ cutoutUrl: R2 }, {}) }), false],
  onDust: [card({ style: 'dust', look: undefined, reel: reelOf({}, {}) }), false],
  pinned: [card({ reel: reelOf({}, { kind: 'clip' }), reelPins: [{ atMs: 3000, endMs: 4500, asset: 1 }] }), true],
  pinPastTheReel: [card({ reel: reelOf({}, { kind: 'clip' }), reelPins: [{ atMs: 3000, endMs: 4500, asset: 2 }] }), false],
  pinWithALink: [card({ reel: reelOf({}, { kind: 'clip' }), reelPins: [{ atMs: 3000, endMs: 4500, asset: 1, url: R2 }] }), false],
  pinsWithoutAReel: [card({ reelPins: [{ atMs: 3000, endMs: 4500, asset: 0 }] }), false],
  mixedBySubject: [card({ reel: reelOf({ subject: 'city_street', angle: 'aerial' }, { kind: 'clip', subject: 'crowd_party', angle: 'close-up' }) }), true],
  subjectNotAWord: [card({ reel: reelOf({ subject: '<script>' }, {}) }), false],
  angleNotAString: [card({ reel: reelOf({ angle: 3 }, {}) }), false],
  wildCard: [card({ ...wild, reel: reelOf({ kind: 'clip', shots: [[0, 3000]] }, {}), reelOpener: 0, plainLook: true }), true],
  openerOnAPhoto: [card({ ...wild, reel: reelOf({}, { kind: 'clip' }), reelOpener: 0 }), false],
  openerPastTheReel: [card({ ...wild, reel: reelOf({ kind: 'clip' }, {}), reelOpener: 2 }), false],
  openerNotAPlace: [card({ ...wild, reel: reelOf({ kind: 'clip' }, {}), reelOpener: '0' }), false],
  openerWithoutAReel: [card({ ...wild, reelOpener: 0 }), false],
  plainWithoutAPreset: [card({ reel: reelOf({}, {}), plainLook: true }), false],
  plainNotTrue: [card({ ...wild, reel: reelOf({}, {}), plainLook: 1 }), false],
};

const python = spawnSync('python3', ['-c', 'import modal'], { encoding: 'utf8' });

test('the worker takes a reel of fetched library links and refuses every mistake', { skip: python.status !== 0 && 'Python with Modal is not installed' }, () => {
  const run = spawnSync('python3', ['-c', PROGRAM], { cwd: fileURLToPath(new URL('../../audio-intelligence/', import.meta.url)), input: JSON.stringify(Object.values(cases).map(([input]) => input)), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const answers = JSON.parse(run.stdout);
  Object.entries(cases).forEach(([name, [, accepted]], index) => assert.equal(answers[index].accepted, accepted, `${name}: ${JSON.stringify(answers[index])}`));
});

test('the palette and the look’s range are read from the picture on screen, not from the first one of the reel', async () => {
  const { readFileSync } = await import('node:fs');
  const palette = readFileSync(new URL('../src/pack-palette.ts', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../src/pack-reel.ts', import.meta.url), 'utf8');
  assert.ok(/references\.get\(texture\)/.test(palette) && /reference\?\.key/.test(palette), 'the palette is cached per picture of a reel');
  assert.ok(/references\.set\(texture, \{ key: reelKey\(sources\[segment\.asset\]\)/.test(source), 'every frame says which picture it shows');
});
