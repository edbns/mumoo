/**
 * The retro night effects of a board's graded cards (the owner's list for Night Drive, Neon & Lo-Fi, 5 Dec 2026): glass in front of the
 * lens (rain and bokeh, or prism edges), the footage stepped down to a low frame rate, blur dissolves between pictures and cuts that
 * slow down as they end. Each card is dealt its own few, so a page never shows them all at once. A pure function of the card's seed.
 */
import type { PresetLook } from './preset-motion';

export const GLASS_IDS = ['rain', 'bokeh', 'prism'] as const;
export type GlassId = (typeof GLASS_IDS)[number];
/** The low frame rates the footage may step at. */
export const STEP_FPS = [12, 15, 18] as const;
export type StepFps = (typeof STEP_FPS)[number];

/** A blur dissolve is slower than a preset's own, so the blur can swell and clear. */
export const BLUR_DISSOLVE_MS = 520;
/** How soft the pictures go at the middle of a blur dissolve (pixels of the 1080). */
export const DISSOLVE_BLUR_PX = 14;

export type NightFx = { glass?: GlassId; fps?: StepFps; blurDissolve?: true; slowRamp?: true };

const NIGHT_FX_KEYS = ['glass', 'fps', 'blurDissolve', 'slowRamp'] as const;
export const isNightFx = (value: unknown): value is NightFx => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fx = value as Record<string, unknown>;
  const keys = Object.keys(fx);
  return keys.length > 0 && keys.every(key => (NIGHT_FX_KEYS as readonly string[]).includes(key))
    && (fx.glass === undefined || GLASS_IDS.includes(fx.glass as GlassId))
    && (fx.fps === undefined || STEP_FPS.includes(fx.fps as StepFps))
    && (fx.blurDissolve === undefined || fx.blurDissolve === true)
    && (fx.slowRamp === undefined || fx.slowRamp === true);
};

/** The boards that deal them, and about one card in how many takes each. */
export const BOARD_NIGHT_FX: Readonly<Record<string, { glassEvery: number; fpsEvery: number; dissolveEvery: number; slowEvery: number }>> = {
  'night-neon': { glassEvery: 2, fpsEvery: 3, dissolveEvery: 3, slowEvery: 3 },
};

/**
 * One card's effects, or none. `pick(key, n)` is the card's own repeatable choice in 0..n-1. `graded`: the card's picture goes through a
 * genre grade, which the glass and the frame rate are laid over; a card that takes only the preset's cut (a live look, Riso) gets the
 * dissolve and the ramp alone. `whips`: the card's technique already turns each cut into a whip, so it has no dissolve.
 */
export function nightFxFor(board: string | null, pick: (key: string, n: number) => number, graded: boolean, whips: boolean): NightFx | undefined {
  const plan = board ? BOARD_NIGHT_FX[board] : undefined;
  if (!plan) return undefined;
  const fx: NightFx = {};
  if (graded && pick('glass', plan.glassEvery) === 0) fx.glass = GLASS_IDS[pick('glass-kind', GLASS_IDS.length)];
  if (graded && pick('fps', plan.fpsEvery) === 0) fx.fps = STEP_FPS[pick('fps-rate', STEP_FPS.length)];
  if (!whips && pick('dissolve', plan.dissolveEvery) === 0) fx.blurDissolve = true;
  if (pick('slow', plan.slowEvery) === 0) fx.slowRamp = true;
  return Object.keys(fx).length ? fx : undefined;
}

/** The glass's strength in the preset's look. */
export const glassLook = (glass: GlassId | undefined): Partial<PresetLook> => (glass ? { [glass]: 1 } : {});

export const describeNightFx = (fx: NightFx) => [fx.glass, fx.fps ? `${fx.fps} fps` : '', fx.blurDissolve ? 'blur dissolve' : '', fx.slowRamp ? 'slow ramp' : ''].filter(Boolean).join(' · ');
