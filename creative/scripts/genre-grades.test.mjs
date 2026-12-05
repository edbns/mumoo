/**
 * Genre grades (the owner's palette and grade table of 4 Dec 2026): Live & Raw's edits are graded by the song's style, steel and
 * amber for nu-metal, blood and silver for metal, 16mm film for alternative rock, photocopy or acid for punk, in place of the preset's
 * colour; the preview and the cloud draw the same, and the worker takes only a known grade over a preset.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const grades = await server.ssrLoadModule('/src/genre-grades.ts');
const motion = await server.ssrLoadModule('/src/preset-motion.ts');
const pack = await server.ssrLoadModule('/src/creatives-pack.ts');
await server.close();

test('a rock, metal or punk song gets the grades of its style, then of where it sits; other boards get none', () => {
  const live = (style, subGenre = 'General Rock', genre = 'Rock') => grades.gradesFor('live-raw', { genre, subGenre, style });
  assert.deepEqual(live('nu metal'), ['steel']);
  assert.deepEqual(live('rap rock'), ['steel']);
  assert.deepEqual(live('hard rock'), ['steel']);
  assert.deepEqual(live('metalcore', 'General Metal', 'Metal'), ['blood', 'silver']);
  assert.deepEqual(live('heavy metal music', 'Heavy Metal / Hard Rock', 'Metal'), ['blood', 'silver']);
  assert.deepEqual(live('alternative rock', 'Alternative / Indie Rock'), ['film']);
  assert.deepEqual(live('grunge', 'Alternative / Indie Rock'), ['film']);
  assert.deepEqual(live('pop-punk', 'Pop-Punk', 'Punk'), ['xerox', 'acid']);
  assert.deepEqual(live('emo', 'General Punk', 'Punk'), ['xerox', 'acid']);
  assert.deepEqual(live(undefined, 'Extreme Metal (Thrasher, Death)', 'Metal'), ['blood', 'silver']);
  assert.deepEqual(live(undefined, 'Hardcore Punk', 'Punk'), ['xerox', 'acid']);
  assert.deepEqual(live(undefined, 'Heavy Metal / Hard Rock', 'Metal'), ['steel']);
  assert.deepEqual(live(undefined, 'Psychedelic Rock'), ['film']);
  assert.deepEqual(live(undefined, 'Alternative / Indie Rock'), ['film']);
  assert.deepEqual(live(undefined), ['steel'], 'General Rock is modern rock');
  assert.deepEqual(live('arena rock'), ['steel']);
  assert.deepEqual(live('classic rock'), ['steel'], 'a rock style that names no palette goes where it sits');
  assert.deepEqual(live('classic rock', 'Alternative / Indie Rock'), ['film']);
  for (const board of ['rave-warehouse', 'street-concrete', 'horizon-soul', 'sad-melancholy', null]) assert.deepEqual(grades.gradesFor(board, { genre: 'Rock', style: 'nu metal' }), [], String(board));
});

test('a Night Drive, Neon & Lo-Fi song gets neon, the night drive or lo-fi from its style, then from where it sits', () => {
  const night = (style, subGenre, genre = 'Electronic') => grades.gradesFor('night-neon', { genre, subGenre, style });
  const RETRO = ['retropink', 'retropurple', 'retroblue'];
  const NEON = ['neon', 'outrun', 'vapor', 'cyber', ...RETRO];
  const DRIVE = ['sodium', 'cinestill', 'mercury', 'drive', ...RETRO];
  const LOFI = ['peach', 'teal', 'portra', 'dusk', ...RETRO];
  assert.deepEqual(night('synthwave'), NEON);
  assert.deepEqual(night('vaporwave'), NEON);
  assert.deepEqual(night('retrowave'), NEON);
  assert.deepEqual(night('chillsynth'), NEON);
  assert.deepEqual(night('dark synthwave'), DRIVE, 'dark synthwave drives at night');
  assert.deepEqual(night('darksynth'), DRIVE);
  assert.deepEqual(night('melodic trap', 'Trap', 'Hip-Hop & Rap'), DRIVE);
  assert.deepEqual(night('phonk'), DRIVE);
  assert.deepEqual(night('UK drill', 'Trap', 'Hip-Hop & Rap'), DRIVE);
  assert.deepEqual(night('trap music', 'Trap', 'Hip-Hop & Rap'), DRIVE);
  assert.deepEqual(night('alternative R&B', undefined, 'R&B'), DRIVE);
  assert.deepEqual(night('lofi hip-hop', 'Boom Bap / Lo-Fi', 'Hip-Hop & Rap'), LOFI);
  assert.deepEqual(night('late night lo-fi'), LOFI, 'late-night lo-fi is lo-fi, not the drive');
  assert.deepEqual(night('chillhop'), LOFI);
  assert.deepEqual(night('chillwave'), LOFI);
  assert.deepEqual(night(undefined, 'Synthwave / Vaporwave'), NEON);
  assert.deepEqual(night(undefined, 'Boom Bap / Lo-Fi', 'Hip-Hop & Rap'), LOFI);
  assert.deepEqual(night(undefined, 'Indie Pop', 'Pop'), LOFI);
  assert.deepEqual(night(undefined, 'General Electronic'), NEON);
  assert.deepEqual(night(undefined, 'Trap', 'Hip-Hop & Rap'), DRIVE);
  assert.deepEqual(night(undefined, undefined, 'Pop'), DRIVE, 'the board is the night drive first');
});

test('Night Drive, Neon & Lo-Fi\'s grades look like their references', () => {
  const G = grades.GENRE_GRADES;
  assert.ok(G.neon.toneShadow[2] > G.neon.toneShadow[1] * 2 && G.neon.toneShadow[0] > G.neon.toneShadow[1] * 2, 'neon\'s blacks are violet');
  assert.ok(G.neon.saturation > 1.3 && G.neon.lens.star > 0, 'neon is saturated, with a star on its lights');
  assert.ok(G.sodium.mono >= 0.5 && Math.max(...G.sodium.toneShadow) < 0.85 && G.sodium.toneHighlight[0] > G.sodium.toneHighlight[2] * 3, 'sodium: nearly one amber colour over dark blacks');
  assert.ok(G.sodium.lens.streak > 0 && G.sodium.crush > 0, 'the night drive\'s blacks are crushed, its lights streak');
  for (const id of ['peach', 'teal']) assert.ok(G[id].lift >= 0.1 && G[id].contrast < 1 && G[id].lens.mist > 0 && G[id].lens.dust > 0, `${id} is milky and soft, with dust`);
  assert.ok(G.peach.osd && G.peach.lens.warble > 0, 'warm lo-fi is a worn tape, played back');
  assert.ok(G.teal.toneShadow[2] > G.teal.toneShadow[0] && G.teal.toneHighlight[0] > G.teal.toneHighlight[2], 'cold lo-fi: teal shadows, orange windows');
  for (const id of ['neon', 'outrun', 'vapor', 'cyber', 'sodium', 'cinestill', 'mercury', 'drive', 'peach', 'teal', 'portra', 'dusk']) {
    const black = G[id].lift * Math.min(...G[id].toneShadow);
    assert.ok(black > 0 && black < 0.15, `${id}'s blacks are tinted, never grey and never milky white (${black})`);
  }
  assert.ok(G.cinestill.lens.halation >= 0.8 && G.cinestill.lens.halationTint[0] > 4 * G.cinestill.lens.halationTint[1], 'CineStill\'s red halation');
  assert.ok(G.mercury.saturation < 0.8 && G.mercury.toneHighlight[1] > G.mercury.toneHighlight[0], 'mercury vapour is cold, green and drained');
  assert.ok(G.outrun.toneHighlight[0] > G.outrun.toneHighlight[2] * 2 && G.outrun.toneShadow[2] > G.outrun.toneShadow[1] * 3, 'outrun: violet night, sunset light');
  assert.ok(G.vapor.contrast < 1 && G.vapor.lens.mist >= 0.4, 'vaporwave is hazy and soft');
  for (const id of ['retropink', 'retropurple', 'retroblue']) {
    assert.ok(G[id].mono >= 0.75 && G[id].lens.sparkle > 0 && G[id].lens.mist > 0 && G[id].osd, `${id}: one colour over the whole picture, glowing, with glitter, off a tape`);
  }
  assert.ok(G.retropink.toneHighlight[0] > G.retropink.toneHighlight[1] && G.retropurple.toneHighlight[2] > G.retropurple.toneHighlight[0] && G.retroblue.toneShadow[2] > 3 * G.retroblue.toneShadow[0], 'pink, purple and blue');
  const looks = ['neon', 'outrun', 'vapor', 'cyber', 'sodium', 'cinestill', 'mercury', 'drive', 'peach', 'teal', 'portra', 'dusk', 'retropink', 'retropurple', 'retroblue'].map(id => JSON.stringify([G[id].toneShadow, G[id].toneHighlight]));
  assert.equal(new Set(looks).size, looks.length, 'no two looks share their colour');
  for (const id of ['outrun', 'cyber', 'sodium', 'mercury', 'drive', 'teal', 'dusk']) assert.ok(G[id].mono >= 0.4, `${id} drains the clip's own colour, so its own shows whatever was filmed`);
  assert.equal(grades.gradeShowsPlay('peach'), true);
  assert.equal(grades.gradeShowsPlay('sodium'), false);
  assert.equal(grades.gradeShowsPlay(undefined), false);
});

test('a grade sets the colour and keeps the preset\'s texture: its tape, its gate, and at least its grain', () => {
  const vhs = motion.lookOf('vhs', 'rec');
  for (const id of grades.GENRE_GRADE_IDS) {
    const graded = grades.withGenreGrade(vhs, id);
    const { grain, vignette, lens = {}, ...colour } = grades.GENRE_GRADES[id];
    delete colour.osd;
    for (const [key, value] of Object.entries(colour)) assert.deepEqual(graded[key], value, `${id}: ${key}`);
    assert.equal(graded.lens, undefined, id);
    assert.equal(graded.osd, undefined, id);
    assert.equal(graded.chroma, Math.max(vhs.chroma, lens.chroma ?? 0), id);
    assert.equal(graded.tracking, Math.max(vhs.tracking, lens.tracking ?? 0), id);
    for (const [key, value] of Object.entries(lens)) if (typeof value === 'number') assert.ok(graded[key] >= value, `${id}: ${key}`);
    assert.ok(graded.grain >= grain && graded.grain >= vhs.grain, id);
    assert.ok(graded.vignette >= vignette, id);
  }
  assert.equal(grades.withGenreGrade(vhs, undefined), vhs);
  const G = grades.GENRE_GRADES;
  assert.ok(G.steel.saturation < 0.7 && G.steel.contrast > 1.2, 'steel is a bleach bypass');
  assert.ok(G.steel.toneShadow[2] > G.steel.toneShadow[0] && G.steel.toneHighlight[0] > G.steel.toneHighlight[2], 'cold shadows, amber highlights');
  assert.ok(G.film.toneShadow[1] > G.film.toneShadow[0] && G.film.toneShadow[1] > G.film.toneShadow[2], 'alternative rock\'s shadows lean green');
  assert.ok(G.blood.toneShadow[0] > 1.4 * G.blood.toneShadow[1] && G.blood.crush > 0.1, 'metal\'s blacks are crushed, its shadows red');
  assert.ok(G.acid.toneShadow[2] > 1.3 && G.acid.toneHighlight[1] > 1.2, 'punk\'s acid: camcorder-blue shadows, acid-green light');
  assert.equal(grades.GENRE_GRADES.xerox.mono, 1, 'punk\'s photocopy is black and white');
});

test('a grade shows on dark stage footage: its tone comes after the crush, so a dim grey turns its colour and black stays black', () => {
  const shader = readFileSync(fileURLToPath(new URL('../src/pack-preset.ts', import.meta.url)), 'utf8');
  assert.ok(shader.indexOf('uTsR, uTsG, uTsB') > shader.indexOf('max(c - uCrush'), 'the tone is after the crush');
  const toned = (id, grey) => {
    const g = grades.GENRE_GRADES[id];
    return [0, 1, 2].map(i => grey * (g.toneShadow[i] + (g.toneHighlight[i] - g.toneShadow[i]) * grey));
  };
  const [r, gr, b] = toned('blood', 0.2);
  assert.ok(r > 2 * gr && r > 2 * b, `blood turns a dim grey red (${r}, ${gr}, ${b})`);
  const steel = toned('steel', 0.2);
  assert.ok(steel[2] > 1.4 * steel[0], 'steel turns a dim grey blue');
  for (const id of grades.GENRE_GRADE_IDS) assert.deepEqual(toned(id, 0), [0, 0, 0], `${id} keeps black`);
  assert.equal(motion.lookOf('vhs', 'rec').toneShadow, undefined, 'the presets themselves have no tone');
});

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const clip = n => ({ id: uuid(n), kind: 'video', attitudes: [], tags: [], genre: null, subGenre: null, url: `https://x/${n}`, motionUrl: `https://x/${n}.mp4`, shots: [[0, 3000], [3000, 6000]] });
const LIBRARY = Array.from({ length: 10 }, (_, i) => ({ ...clip(i + 1), boards: ['live-raw'] }));

function profile(genre, subGenre, style) {
  const frames = Array.from({ length: 20 }, (_, i) => ({ timeMs: i * 100, rms: 0.2, onsetStrength: 1, centroidHz: 2200, bandwidthHz: 1600, rolloffHz: 3000 }));
  return {
    version: 1,
    clip: { sourceSha256: 'd'.repeat(64), offsetMs: 0, durationMs: 15000 },
    creator: { primaryGenre: { value: genre, source: 'creator' }, subGenre: { value: subGenre, source: 'creator' }, ...(style ? { style: { value: style, name: style, source: 'creator' } } : {}) },
    musicAnalysis: { status: 'ready', clip: {}, result: { rhythm: { tempo: { status: 'estimated', bpm: 140, gridBpm: 140, alternativesBpm: [] }, beatsMs: [1000, 2000] }, features: { transientsMs: Array.from({ length: 10 }, (_, i) => 50 + i * 190), frames } } },
    approvedLyrics: { cues: [{ text: 'hello', startMs: 0, endMs: 380 }], source: 'creator_reviewed' },
    lyricMeaning: { status: 'ready', meaning: { attitude: 'angry', sadness: 0, intensity: 4 } },
  };
}

test('Live & Raw\'s preset cards are graded by the song; its live looks and Riso, and every other board, are not', () => {
  const nu = profile('Metal', 'General Metal', 'nu metal');
  const graded = pack.recommendRow('photography', nu, 0, [], LIBRARY);
  assert.ok(graded.length && graded.every(slot => slot.preset && slot.genreGrade === 'steel'), graded.map(slot => slot.reason).join('\n'));
  const punk = pack.recommendRow('photography', profile('Punk', 'Pop-Punk', 'pop-punk'), 0, [], LIBRARY);
  assert.ok(punk.every(slot => ['xerox', 'acid'].includes(slot.genreGrade)));
  for (const row of ['thermal', 'riso']) {
    for (const slot of pack.recommendRow(row, nu, 0, [{ id: 'p1', cutout: true }], LIBRARY)) assert.equal(slot.genreGrade, undefined, `${row} colours the picture itself`);
  }
  const trap = profile('Hip-Hop & Rap', 'Trap', 'trap music');
  assert.ok(pack.recommendRow('photography', trap, 0, [], LIBRARY).every(slot => slot.genreGrade === undefined), 'trap is not graded');
});

const worker = fileURLToPath(new URL('../../audio-intelligence/modal_creatives_encode_staging.py', import.meta.url));

test('the worker\'s GENRE_GRADES stay in step with genre-grades.ts', () => {
  const block = readFileSync(worker, 'utf8').match(/GENRE_GRADES = \{([^}]*)\}/);
  assert.ok(block, 'GENRE_GRADES missing from the worker');
  assert.deepEqual(block[1].match(/"[a-z]+"/g).map(word => word.slice(1, -1)).sort(), [...grades.GENRE_GRADE_IDS].sort());
  const sizes = readFileSync(worker, 'utf8').match(/PIXEL_SIZES = \{([^}]*)\}/);
  assert.deepEqual(sizes[1].split(',').map(Number), [...grades.PIXEL_SIZES], 'the worker takes the pixel filter\'s sizes');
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
const card = change => ({ style: 'treatment', treatment: 'bento', treatmentVariant: 'mosaic', font: 'Anton', fontSecondary: 'Anton', layout: { rotate: 0, scaleBias: 1, cut: 0, seed: 3 }, cues: [], fallbackText: '', typeStyle: 'karaoke',
  reel: [{ kind: 'photo', url: R2 }, { kind: 'photo', url: R2 }], preset: 'kodak', presetTake: 'portra-drift', ...change });
const cases = [
  ...grades.GENRE_GRADE_IDS.map(id => [card({ genreGrade: id }), true]),
  [card({ genreGrade: 'steel', technique: { id: 'glitch', strength: 0.9 } }), true],
  [card({ genreGrade: 'sepia' }), false],
  [card({ genreGrade: 'steel', preset: undefined, presetTake: undefined }), false],
  [card({ genreGrade: 'steel', plainLook: true }), false],
];
const python = spawnSync('python3', ['-c', 'import modal'], { encoding: 'utf8' });

test('the worker takes a known grade over a preset, and refuses the rest', { skip: python.status !== 0 && 'Python with Modal is not installed' }, () => {
  const run = spawnSync('python3', ['-c', PROGRAM], { cwd: fileURLToPath(new URL('../../audio-intelligence/', import.meta.url)), input: JSON.stringify(cases.map(([opts]) => opts)), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), cases.map(([, accepted]) => accepted));
});
