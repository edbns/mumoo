/**
 * Camera techniques: one more move laid over an edit preset (`preset-motion.ts`), never in place of it: a punch in on the kick, a whip
 * between pictures, flash frames, a halation glow, tape, light trails and a digital glitch (the last two from the owner's reference
 * edits of 3 Dec 2026). The song's mood board says which a card may take (`BOARD_TECHNIQUES`, the
 * owner's pick of 1 Dec 2026 from what editors use for each sound) and how hard (a calm board takes them gently). A card takes one or
 * none; one its preset already does is never added again. A pure function of the moment, so the shelf and every cloud chunk agree.
 */
import { presetRhythm, TRANSITION, type PresetId } from './edit-presets';
import { chance, ease, FLASH_MS, last, lookOf, PULSE_GAP_MS, spaced, whipBetween, type PresetFrame, type PresetMoment } from './preset-motion';

export const TECHNIQUE_IDS = ['velocity', 'punch', 'pulse', 'whip', 'zoomout', 'flash', 'shake', 'glow', 'film', 'tape', 'trails', 'glitch'] as const;
export type TechniqueId = (typeof TECHNIQUE_IDS)[number];
export const isTechniqueId = (value: unknown): value is TechniqueId => TECHNIQUE_IDS.includes(value as TechniqueId);

/** A card's technique, and how hard it plays (0..1, its board's). */
export type CardTechnique = { id: TechniqueId; strength: number };
export const isCardTechnique = (value: unknown): value is CardTechnique => {
  const technique = value as CardTechnique | null;
  return technique !== null && typeof technique === 'object' && isTechniqueId(technique.id) && Number.isFinite(technique.strength) && technique.strength > 0 && technique.strength <= 1;
};

/** Each mood board's techniques (board ids of `boards.ts`). A board not here takes none. */
export const BOARD_TECHNIQUES: Readonly<Record<string, { techniques: readonly TechniqueId[]; strength: number }>> = {
  'rave-warehouse': { techniques: ['flash', 'punch', 'shake', 'tape', 'pulse', 'velocity', 'trails', 'glitch'], strength: 1 },
  'sunset-coast': { techniques: ['glow', 'film', 'zoomout', 'velocity', 'punch'], strength: 0.6 },
  'street-concrete': { techniques: ['velocity', 'punch', 'whip', 'shake', 'flash', 'pulse', 'trails', 'glitch'], strength: 1 },
  'block-party': { techniques: ['punch', 'whip', 'velocity', 'flash', 'shake'], strength: 1 },
  'luxury-flex': { techniques: ['velocity', 'whip', 'glow', 'zoomout', 'trails'], strength: 0.8 },
  'night-neon': { techniques: ['tape', 'film', 'glow', 'trails'], strength: 0.7 },
  'intimate-velvet': { techniques: ['glow', 'film', 'zoomout'], strength: 0.6 },
  'live-raw': { techniques: ['shake', 'flash', 'film', 'punch'], strength: 0.9 },
  'pop-studio': { techniques: ['punch', 'whip', 'flash', 'velocity', 'zoomout', 'glow', 'glitch'], strength: 0.9 },
  'horizon-soul': { techniques: ['glow', 'film', 'zoomout'], strength: 0.5 },
};

/** The preset's take already does it: its own speed ramp, a whip, zoom or dissolve between pictures, punches, flashes, shake, glow, grain or tape. */
export function presetHas(preset: PresetId, take: string, id: TechniqueId): boolean {
  const look = lookOf(preset, take);
  switch (id) {
    case 'velocity': return Boolean(presetRhythm(preset, take).ramp);
    case 'whip':
    case 'zoomout': return TRANSITION[preset](take) !== 'cut';
    case 'punch': return preset === 'strobe' || preset === 'baile' || take === 'magenta' || take === 'punch';
    case 'pulse': return preset === 'strobe' || preset === 'y2k' || preset === 'baile';
    case 'flash': return preset === 'strobe' || take === 'punch' || take === 'magenta' || (preset === 'baile' && take === 'neon');
    case 'shake': return preset === 'mono' || preset === 'vhs' || (preset === 'baile' && take === 'street');
    case 'glow': return look.halation >= 0.4;
    case 'film': return look.grain >= 0.08;
    case 'tape': return look.chroma > 0 || look.scan > 0;
    case 'trails': return preset === 'afterhours';
    case 'glitch': return false;
  }
}

/**
 * The technique of one card, or none: one of its board's that the take does not already do, or (as often as any one of them) the edit
 * as it is. `pick(n)` is the card's own repeatable choice in 0..n-1. A card whose look colours the picture itself (a live look, Riso)
 * keeps only the cut, so it can take only the speed ramp.
 */
export function techniqueFor(board: string | null, preset: PresetId, take: string, pick: (n: number) => number, cutOnly = false): CardTechnique | undefined {
  const plan = board ? BOARD_TECHNIQUES[board] : undefined;
  if (!plan) return undefined;
  const open = plan.techniques.filter(id => !presetHas(preset, take, id) && (!cutOnly || id === 'velocity'));
  const choice = pick(open.length + 1);
  return choice < open.length ? { id: open[choice], strength: plan.strength } : undefined;
}

const PUNCH_MS = 90;
const PULSE_MS = 260;
const WHIP_MS = 160;
const ZOOM_MS = 260;
const SHAKE_MS = 280;
const LEAK_MS = 900;
const TRAILS_MS = 200;
/** A glitch that turns the whole frame over (negative, thermal) holds three frames; a tear a little longer; the rest the whole beat. */
const GLITCH_FLASH_MS = 100;
const GLITCH_TEAR_MS = 160;
const GLITCH_HOLD_MS = 600;
const SCAN_MS = 500;
/** The glitches pack-preset.ts draws, by number. */
export const GLITCH = { negative: 1, thermal: 2, split: 3, scan: 4, tear: 5, grid: 6, inset: 7, halves: 8 } as const;
/** What each beat may be: the held ones (the grid, a picture in the picture, halves in two colours) as often as the flashes. */
const GLITCH_BEATS = [GLITCH.grid, GLITCH.inset, GLITCH.halves, GLITCH.tear, GLITCH.negative, GLITCH.thermal, GLITCH.split, GLITCH.grid, GLITCH.inset, GLITCH.halves];

/** The preset's frame with the card's technique laid over it. The speed ramp is in the cut (`pack-renderer.ts`), not the frame. */
export function withTechnique(frame: PresetFrame, technique: CardTechnique | undefined, moment: PresetMoment): PresetFrame {
  if (!technique || technique.id === 'velocity') return frame;
  const { ms, cutsMs, music, energy, seed } = moment;
  const s = technique.strength;
  const hit = (list: readonly number[] | undefined, within: number) => {
    const found = last(list, ms);
    return found && ms - found.at < within ? { since: ms - found.at, index: found.index } : null;
  };
  const out: PresetFrame = { ...frame, look: { ...frame.look } };
  switch (technique.id) {
    case 'punch': {
      const kick = hit(music?.kicksMs, PUNCH_MS * 3);
      if (kick) out.zoom += 0.075 * s * Math.exp(-kick.since / PUNCH_MS) * (0.45 + 0.55 * energy);
      break;
    }
    case 'pulse': {
      const bass = hit(spaced(music?.heavyMs, PULSE_GAP_MS), PULSE_MS);
      if (bass) out.pulse = Math.max(out.pulse, (1 - bass.since / PULSE_MS) ** 2 * s * (0.5 + 0.5 * energy));
      break;
    }
    case 'whip':
      whipBetween(out, cutsMs, ms, WHIP_MS);
      break;
    case 'zoomout': {
      const behind = last(cutsMs, ms);
      if (behind && ms - behind.at < ZOOM_MS) {
        const k = 1 - ease((ms - behind.at) / ZOOM_MS);
        out.zoom += 0.3 * s * k;
        out.zoomBlur = Math.max(out.zoomBlur, 0.05 * s * k);
      }
      break;
    }
    case 'flash': {
      // Never more than three a second (the photosensitivity limit), and only while the music is up.
      const snare = energy >= 0.4 ? hit(spaced(music?.snaresMs, PULSE_GAP_MS), FLASH_MS) : null;
      if (!out.flash && (snare || hit(music?.dropsMs, FLASH_MS))) out.flash = 0.9 * s;
      break;
    }
    case 'shake': {
      const jolt = hit(music?.heavyMs, SHAKE_MS);
      if (jolt) {
        const k = (1 - jolt.since / SHAKE_MS) * Math.sin(jolt.since / 18) * s;
        out.shiftX += (chance(seed, jolt.index * 3) - 0.5) * 0.028 * k;
        out.shiftY += (chance(seed, jolt.index * 3 + 1) - 0.5) * 0.022 * k;
        out.rotate += (chance(seed, jolt.index * 3 + 2) - 0.5) * 0.02 * k;
      }
      break;
    }
    case 'glow':
      // The take's own glow colour, if it has one; else warm.
      if (!out.look.halation) out.look.halationTint = [1, 0.5, 0.25];
      out.look.halation = Math.max(out.look.halation, 0.7 * s);
      break;
    case 'film': {
      out.look.grain = Math.max(out.look.grain, 0.09 * s);
      out.look.grainSize = Math.max(out.look.grainSize, 1.8);
      // A warm leak burns through every other bar.
      const leak = hit((music?.downbeatsMs ?? []).filter((_, index) => index % 2 === 0), LEAK_MS);
      if (leak) {
        out.leak = Math.max(out.leak, Math.sin(Math.PI * (leak.since / LEAK_MS)) ** 1.5 * s);
        out.leakX = 0.15 + 0.7 * (leak.since / LEAK_MS);
      }
      break;
    }
    case 'glitch': {
      // Colours always apart. While the music is up every beat (the kicks and snares, at most three a second) brings a glitch of its
      // own, never the one before: a grid, a picture in the picture, the frame in two colours, a tear, a negative or thermal flash.
      // After a flash or a tear the colours stay thrown apart till the next beat. Every other bar a scanner line sweeps down.
      out.look.chroma = Math.max(out.look.chroma, 2 * s);
      if (energy < 0.3) break;
      const beats = spaced([...(music?.kicksMs ?? []), ...(music?.snaresMs ?? [])].sort((a, b) => a - b), PULSE_GAP_MS);
      const beat = hit(beats, GLITCH_HOLD_MS);
      const kindAt = (index: number): number => {
        const kind = GLITCH_BEATS[Math.floor(chance(seed, 60 + index) * GLITCH_BEATS.length)];
        return index > 0 && kind === kindAt(index - 1) ? GLITCH_BEATS[(GLITCH_BEATS.indexOf(kind) + 1) % GLITCH_BEATS.length] : kind;
      };
      if (beat) {
        let kind: number = kindAt(beat.index);
        const short = kind === GLITCH.negative || kind === GLITCH.thermal ? GLITCH_FLASH_MS : kind === GLITCH.tear ? GLITCH_TEAR_MS : 0;
        if (short && beat.since >= short) kind = GLITCH.split;
        out.glitch = kind;
        out.glitchK = kind === GLITCH.split && short ? s * Math.max(0.35, 1 - (beat.since - short) / 300) : s;
        out.glitchAt = kind === GLITCH.tear ? chance(seed, 200 + beat.index * 7 + Math.floor(beat.since / FLASH_MS)) : chance(seed, 300 + beat.index);
      }
      const bar = hit((music?.downbeatsMs ?? []).filter((_, index) => index % 2 === 1), SCAN_MS);
      if (bar && (!out.glitch || out.glitch === GLITCH.split)) {
        out.glitch = GLITCH.scan;
        out.glitchK = s;
        out.glitchAt = bar.since / SCAN_MS;
      }
      break;
    }
    case 'trails': {
      // The trails always burn a little, and fly out on each kick, the further the harder the music.
      const kick = hit(music?.kicksMs, TRAILS_MS * 3);
      out.trails = s * (0.05 + (kick ? 0.17 * Math.exp(-kick.since / TRAILS_MS) * (0.5 + 0.5 * energy) : 0));
      break;
    }
    case 'tape':
      out.look.chroma = Math.max(out.look.chroma, 3 * s);
      out.look.tracking = Math.max(out.look.tracking, 0.6 * s);
      out.look.scan = Math.max(out.look.scan, 0.35 * s);
      out.look.soften = Math.max(out.look.soften, 0.0012);
      if (hit(music?.heavyMs, FLASH_MS)) out.tear = 1;
      break;
  }
  return out;
}
