/**
 * Camera techniques (the owner's pick of 1 Dec 2026): each mood board lets a card take one of its own techniques over the edit
 * preset, or none, never one the preset already does; the technique moves the picture the same way in the preview and the cloud.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const tech = await server.ssrLoadModule('/src/camera-techniques.ts');
const presets = await server.ssrLoadModule('/src/edit-presets.ts');
const motion = await server.ssrLoadModule('/src/preset-motion.ts');
const boards = await server.ssrLoadModule('/src/boards.ts');
await server.close();

const BEATS = Array.from({ length: 29 }, (_, i) => 250 + i * 500);
const BARS = BEATS.filter((_, i) => i % 4 === 0);
const MUSIC = { snaresMs: BEATS.filter((_, i) => i % 2 === 1), dropsMs: [BARS[3]], kicksMs: BEATS.filter((_, i) => i % 2 === 0), heavyMs: BARS, downbeatsMs: BARS };
const CUTS = [2000, 4000, 6000];
const moment = (ms, energy = 0.9) => ({ ms, cutsMs: CUTS, durationMs: 15000, music: MUSIC, energy, seed: 3 });
const frame = (ms, technique, preset = 'kodak', take = 'portra-drift') =>
  tech.withTechnique(motion.presetFrame(preset, take, moment(ms)), technique && { id: technique, strength: 1 }, moment(ms));

test('every board that deals a song has techniques, each a known one', () => {
  const dealt = boards.BOARDS.filter(board => !board.apart).map(board => board.id).sort();
  assert.deepEqual(Object.keys(tech.BOARD_TECHNIQUES).sort(), dealt);
  for (const [board, plan] of Object.entries(tech.BOARD_TECHNIQUES)) {
    assert.ok(plan.techniques.length >= 3, board);
    for (const id of plan.techniques) assert.ok(tech.isTechniqueId(id), `${board}: ${id}`);
    assert.ok(plan.strength > 0 && plan.strength <= 1, board);
  }
});

test('calm boards never shake, flash or tear the picture', () => {
  for (const board of ['sunset-coast', 'intimate-velvet', 'horizon-soul', 'night-neon']) {
    for (const id of ['shake', 'flash', 'pulse']) assert.ok(!tech.BOARD_TECHNIQUES[board].techniques.includes(id), `${board}: ${id}`);
  }
  for (const board of ['sunset-coast', 'intimate-velvet', 'horizon-soul', 'luxury-flex']) assert.ok(!tech.BOARD_TECHNIQUES[board].techniques.includes('tape'), board);
});

test('Live & Raw glitches and trails too (the owner\'s call of 4 Dec 2026): a rock video in its own colours alone falls flat', () => {
  for (const id of ['glitch', 'trails']) assert.ok(tech.BOARD_TECHNIQUES['live-raw'].techniques.includes(id), id);
});

test('a card takes one of its board\'s techniques or none, never one its preset already does', () => {
  for (const preset of presets.PRESETS) {
    for (const take of preset.takes) {
      for (const board of Object.keys(tech.BOARD_TECHNIQUES)) {
        const seen = new Set();
        for (let n = 0; n < 12; n += 1) {
          const card = tech.techniqueFor(board, preset.id, take, size => (n * 7 + 3) % size);
          seen.add(card?.id ?? 'none');
          if (!card) continue;
          assert.ok(tech.BOARD_TECHNIQUES[board].techniques.includes(card.id), `${board} ${preset.id}/${take}: ${card.id}`);
          assert.ok(!tech.presetHas(preset.id, take, card.id), `${preset.id}/${take} already does ${card.id}`);
          assert.equal(card.strength, tech.BOARD_TECHNIQUES[board].strength);
        }
      }
    }
  }
  assert.equal(tech.techniqueFor(null, 'kodak', 'portra-drift', () => 0), undefined, 'a song with no board takes none');
  assert.equal(tech.techniqueFor('pop-studio', 'kodak', 'portra-drift', size => size - 1), undefined, 'the edit as it is stays on offer');
});

test('presets that already do a technique are recognised', () => {
  assert.ok(tech.presetHas('strobe', 'neon-white', 'velocity'));
  assert.ok(tech.presetHas('strobe', 'neon-white', 'flash'));
  assert.ok(tech.presetHas('y2k', 'whip', 'whip'));
  assert.ok(tech.presetHas('dreamy', 'pastel', 'zoomout'), 'a dissolve is a transition of its own');
  assert.ok(tech.presetHas('vhs', 'rec', 'tape'));
  assert.ok(tech.presetHas('golden', 'bloom', 'glow'));
  assert.ok(tech.presetHas('mono', 'ghost', 'film'));
  assert.ok(!tech.presetHas('kodak', 'portra-drift', 'punch'));
});

test('a card whose look colours the picture takes only the speed ramp', () => {
  for (let n = 0; n < 6; n += 1) {
    const card = tech.techniqueFor('rave-warehouse', 'kodak', 'portra-drift', size => n % size, true);
    assert.ok(!card || card.id === 'velocity', card?.id);
  }
});

test('each technique moves the picture on its moment, and leaves the rest of the preset alone', () => {
  const kick = MUSIC.kicksMs[3] + 20;
  assert.ok(frame(kick, 'punch').zoom > frame(kick, null).zoom + 0.03, 'punch on the kick');
  assert.ok(frame(BARS[1] + 20, 'pulse').pulse > 0.5, 'lens pulse on the heavy hit');
  assert.notEqual(frame(CUTS[1] - 40, 'whip').whipBlur, 0, 'whip into the cut');
  assert.ok(frame(CUTS[1] + 20, 'zoomout').zoom > 1.2, 'zoom out of the cut');
  assert.ok(frame(MUSIC.snaresMs[5] + 10, 'flash').flash > 0.5, 'flash on the snare');
  assert.equal(tech.withTechnique(motion.presetFrame('kodak', 'portra-drift', moment(MUSIC.snaresMs[5] + 10, 0.1)), { id: 'flash', strength: 1 }, moment(MUSIC.snaresMs[5] + 10, 0.1)).flash, 0, 'no snare flash while the music is soft');
  assert.notEqual(frame(BARS[2] + 60, 'shake').shiftX, frame(BARS[2] + 60, null).shiftX, 'shake on the heavy hit');
  assert.ok(frame(3000, 'glow').look.halation >= 0.7, 'glow');
  assert.ok(frame(3000, 'film').look.grain >= 0.09, 'grain');
  assert.ok(frame(BARS[2] + 450, 'film').leak > 0.5, 'a leak every other bar');
  const tape = frame(BARS[1] + 10, 'tape');
  assert.ok(tape.look.scan > 0 && tape.look.chroma > 0 && tape.tear === 1, 'tape');
  const kinds = new Set(MUSIC.heavyMs.map(at => frame(at + 20, 'glitch').glitch).filter(Boolean));
  assert.ok(kinds.size >= 2, `glitches of more than one kind on the heavy hits: ${[...kinds]}`);
  const scan = [frame(BARS[1] + 100, 'glitch'), frame(BARS[1] + 400, 'glitch')].filter(f => f.glitch === tech.GLITCH.scan);
  if (scan.length === 2) assert.ok(scan[1].glitchAt > scan[0].glitchAt, 'the scanner line sweeps down');
  const soft = tech.withTechnique(motion.presetFrame('kodak', 'portra-drift', moment(BARS[1] + 20, 0.1)), { id: 'glitch', strength: 1 }, moment(BARS[1] + 20, 0.1));
  assert.equal(soft.glitch, 0, 'no glitch while the music is soft');
  assert.equal(frame(3000, null).glitch, 0);
  assert.ok(frame(kick, 'trails').trails > frame(kick + 400, 'trails').trails + 0.05, 'the trails fly out on the kick');
  assert.ok(frame(kick + 400, 'trails').trails > 0, 'and always burn a little');
  const plain = frame(3000, null);
  assert.equal(plain.trails, 0);
  assert.deepEqual(frame(3000, 'velocity'), plain, 'the speed ramp is in the cut, not the frame');
  assert.equal(frame(3000, 'glow').look.contrast, plain.look.contrast, 'the preset keeps its colour');
});

test('a calm board plays its technique gently', () => {
  const kick = MUSIC.kicksMs[3] + 20;
  const base = motion.presetFrame('kodak', 'portra-drift', moment(kick)).zoom;
  const hard = tech.withTechnique(motion.presetFrame('kodak', 'portra-drift', moment(kick)), { id: 'punch', strength: 1 }, moment(kick)).zoom - base;
  const soft = tech.withTechnique(motion.presetFrame('kodak', 'portra-drift', moment(kick)), { id: 'punch', strength: 0.6 }, moment(kick)).zoom - base;
  assert.ok(Math.abs(soft - hard * 0.6) < 1e-9);
});

test('the same moment draws the same frame (the preview and every cloud chunk agree)', () => {
  for (const id of tech.TECHNIQUE_IDS) assert.deepEqual(frame(5123, id), frame(5123, id), id);
});

test('a flash never strobes faster than three a second', () => {
  const fast = Array.from({ length: 60 }, (_, i) => i * 100);
  const music = { ...MUSIC, snaresMs: fast };
  let starts = 0;
  let was = false;
  for (let ms = 0; ms < 3000; ms += 10) {
    const at = { ...moment(ms), music };
    const on = tech.withTechnique(motion.presetFrame('kodak', 'portra-drift', at), { id: 'flash', strength: 1 }, at).flash > 0;
    if (on && !was) starts += 1;
    was = on;
  }
  assert.ok(starts <= 10, `${starts} flashes in 3 s`);
});

test('a glitch never starts faster than three a second, however fast the drums', () => {
  const fast = Array.from({ length: 60 }, (_, i) => i * 100);
  const music = { ...MUSIC, kicksMs: fast, snaresMs: fast, downbeatsMs: [] };
  let starts = 0;
  let was = 0;
  for (let ms = 0; ms < 3000; ms += 10) {
    const at = { ...moment(ms), music };
    const now = tech.withTechnique(motion.presetFrame('kodak', 'portra-drift', at), { id: 'glitch', strength: 1 }, at).glitch;
    if (now && now !== was && now !== tech.GLITCH.split) starts += 1;
    was = now;
  }
  assert.ok(starts <= 10, `${starts} glitches in 3 s`);
});

test('while the music is up the glitch\'s pieces change many times a beat, thickest on it, and no layout comes twice running', () => {
  const beats = [...MUSIC.kicksMs, ...MUSIC.snaresMs].sort((a, b) => a - b).slice(1, 24);
  for (const at of beats) {
    const on = frame(at + 20, 'glitch');
    const later = frame(at + 400, 'glitch');
    assert.ok(on.glitchK > 0 && on.glitchDense > later.glitchDense && later.glitchDense > 0, `beat at ${at}`);
  }
  const ticks = new Set(Array.from({ length: 100 }, (_, i) => frame(3000 + i * 10, 'glitch').glitchTick));
  assert.ok(ticks.size >= 10, `${ticks.size} changes in a second`);
  const layouts = beats.map(at => frame(at + 20, 'glitch').glitch);
  const scan = tech.GLITCH.scan;
  layouts.forEach((kind, i) => { if (i && kind && kind !== scan && layouts[i - 1] !== scan) assert.notEqual(kind, layouts[i - 1], `beat ${i}`); });
  assert.ok(new Set(layouts.filter(Boolean)).size >= 4, `several layouts: ${[...new Set(layouts)]}`);
  const flash = beats.find(at => [tech.GLITCH.negative, tech.GLITCH.thermal].includes(frame(at + 20, 'glitch').glitch));
  if (flash) assert.equal(frame(flash + 200, 'glitch').glitch, 0, 'a whole-frame flash holds only three frames');
});

const worker = fileURLToPath(new URL('../../audio-intelligence/modal_creatives_encode_staging.py', import.meta.url));

test('the worker\'s TECHNIQUES stay in step with camera-techniques.ts', () => {
  const block = readFileSync(worker, 'utf8').match(/TECHNIQUES = \{([^}]*)\}/);
  assert.ok(block, 'TECHNIQUES missing from the worker');
  assert.deepEqual(block[1].match(/"[a-z]+"/g).map(word => word.slice(1, -1)).sort(), [...tech.TECHNIQUE_IDS].sort());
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
  [card({}), true],
  ...tech.TECHNIQUE_IDS.map(id => [card({ technique: { id, strength: 0.6 } }), true]),
  [card({ technique: { id: 'punch', strength: 1 } }), true],
  [card({ technique: { id: 'kaleido', strength: 1 } }), false],
  [card({ technique: { id: 'punch', strength: 0 } }), false],
  [card({ technique: { id: 'punch', strength: 2 } }), false],
  [card({ technique: { id: 'punch', strength: true } }), false],
  [card({ technique: { id: 'punch' } }), false],
  [card({ technique: { id: 'punch', strength: 1, extra: 1 } }), false],
  [card({ technique: 'punch' }), false],
  [card({ technique: { id: 'punch', strength: 1 }, preset: undefined, presetTake: undefined }), false],
];
const python = spawnSync('python3', ['-c', 'import modal'], { encoding: 'utf8' });

test('the worker accepts a known technique over a preset, and refuses the rest', { skip: python.status !== 0 && 'Python with Modal is not installed' }, () => {
  const run = spawnSync('python3', ['-c', PROGRAM], { cwd: fileURLToPath(new URL('../../audio-intelligence/', import.meta.url)), input: JSON.stringify(cases.map(([opts]) => opts)), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), cases.map(([, accepted]) => accepted));
});
