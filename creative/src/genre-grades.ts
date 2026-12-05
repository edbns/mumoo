/**
 * Genre grades: the colour a rock, metal or punk song's edits are graded in (the owner's palette and grade table of 4 Dec 2026), laid
 * over the edit preset in place of its own colour. The preset keeps its cut, camera, grain and tape; the board's techniques still go on
 * top. Live & Raw, and Night Drive, Neon & Lo-Fi, have them. A pure function, so the shelf and every cloud chunk agree.
 *   steel   nu-metal and modern rock: a bleach bypass (colour drained, contrast up) with cold steel-blue shadows and amber highlights
 *   blood   metal: crushed blacks, blood-red shadows, stark white and silver highlights
 *   silver  metal: the same, almost black and white, for the stark white strobes
 *   film    alternative rock: 16mm warmth, sickly yellow-green shadows, sepia and burnt-orange highlights, a coarse grain
 *   xerox   punk: a photocopied flyer, hard black and white
 *   acid    punk: blown-out red and acid green under camcorder blue
 * Night Drive, Neon & Lo-Fi (the owner's reference edits of 5 Dec 2026, and the looks colourists sell for each sound), four to a look so
 * the cards of a song differ, each with the lens light and texture of its references. Most drain part of the clip's own colour first, so
 * each reads as itself on any footage:
 *   Neon (synthwave, vaporwave, retrowave)
 *     neon       synthwave glow: violet blacks, hot magenta and cyan lights in a soft glow, a star on every light
 *     outrun     the retro sunset: near-black violet shadows running up through magenta to sunset orange
 *     vapor      vaporwave: hazy and pastel, lilac shadows, pink and aqua light, a mist
 *     cyber      the neon district: cold cyan-blue shadows, magenta highlights, wet and contrasty
 *   Night Drive (dark synthwave, melodic trap, R&B)
 *     sodium     street lamps: nearly one amber colour over dark blacks, anamorphic streaks
 *     cinestill  tungsten film shot at night: teal shadows, warm light, the red halation round every lamp
 *     mercury    a car park under mercury-vapour lamps: cold green-cyan, drained of colour
 *     drive      night drive teal: a teal dashboard glow against orange tail lights, streaks
 *   Lo-fi
 *     peach      milky lavender blacks, peach light, a mist, film dust, a worn tape and its PLAY display
 *     teal       cold: lifted teal shadows, orange windows, a mist and a little dust
 *     portra     faded portrait film: creamy warm light, soft olive shadows, grain and dust
 *     dusk       the lavender hour: lilac shadows, rose light, a heavy mist
 *   Retro, on every look of the board (the owner's VIDEO STYLES edits of 5 Dec 2026): the whole picture washed in one colour, soft and
 *   glowing, glitter twinkling on its lights, played back off a tape
 *     retropink    rose pink
 *     retropurple  violet
 *     retroblue    icy blue
 */
import { CLEAN_LOOK, type PresetLook } from './preset-motion';

export const GENRE_GRADE_IDS = ['steel', 'blood', 'silver', 'film', 'xerox', 'acid', 'neon', 'outrun', 'vapor', 'cyber', 'sodium', 'cinestill', 'mercury', 'drive',
  'peach', 'teal', 'portra', 'dusk', 'retropink', 'retropurple', 'retroblue'] as const;
export type GenreGradeId = (typeof GENRE_GRADE_IDS)[number];
export const isGenreGradeId = (value: unknown): value is GenreGradeId => GENRE_GRADE_IDS.includes(value as GenreGradeId);

/** The colour each grade sets (the look's texture, grain and tape stay the preset's, with grain at least as given). The tone is what
 *  carries the grade: it multiplies the picture after its blacks are crushed, so dark stage footage shows it and black stays black. */
type GradeColour = Pick<PresetLook, 'exposure' | 'contrast' | 'saturation' | 'lift' | 'crush' | 'shadow' | 'highlight' | 'mono'>
  & Required<Pick<PresetLook, 'toneShadow' | 'toneHighlight'>> & { grain: number; vignette: number; lens?: GradeLens; osd?: true };
/** A grade's own light and texture, at least as strong as the preset's (its colours replace the preset's); `osd` lays a tape's PLAY display over it. */
type GradeLens = Partial<Pick<PresetLook, 'halation' | 'halationTint' | 'streak' | 'star' | 'mist' | 'dust' | 'warble' | 'chroma' | 'tracking' | 'scan' | 'soften' | 'grainSize' | 'leakTint' | 'sparkle'>>;
const NONE = [0, 0, 0] as const;
export const GENRE_GRADES: Readonly<Record<GenreGradeId, GradeColour>> = {
  steel: { exposure: 1.12, contrast: 1.38, saturation: 0.5, lift: 0, crush: 0.06, shadow: NONE, highlight: NONE, mono: 0, toneShadow: [0.72, 0.92, 1.3], toneHighlight: [1.22, 1.04, 0.78], grain: 0.05, vignette: 0.5 },
  blood: { exposure: 1.06, contrast: 1.45, saturation: 0.55, lift: 0, crush: 0.12, shadow: NONE, highlight: NONE, mono: 0.35, toneShadow: [1.65, 0.55, 0.5], toneHighlight: [1.06, 1.02, 1.02], grain: 0.06, vignette: 0.6 },
  silver: { exposure: 1.14, contrast: 1.55, saturation: 0, lift: 0, crush: 0.11, shadow: NONE, highlight: NONE, mono: 1, toneShadow: [0.82, 0.9, 1.05], toneHighlight: [1.04, 1.06, 1.12], grain: 0.07, vignette: 0.6 },
  film: { exposure: 1.03, contrast: 1.08, saturation: 0.78, lift: 0.07, crush: 0, shadow: NONE, highlight: NONE, mono: 0, toneShadow: [0.94, 1.16, 0.72], toneHighlight: [1.2, 0.98, 0.7], grain: 0.1, vignette: 0.42 },
  xerox: { exposure: 1.12, contrast: 1.85, saturation: 0, lift: 0, crush: 0.14, shadow: NONE, highlight: NONE, mono: 1, toneShadow: [1, 1, 1], toneHighlight: [1.04, 1.01, 0.92], grain: 0.12, vignette: 0.32 },
  acid: { exposure: 1.06, contrast: 1.32, saturation: 1.55, lift: 0, crush: 0.07, shadow: NONE, highlight: NONE, mono: 0, toneShadow: [0.7, 0.95, 1.45], toneHighlight: [1.12, 1.3, 0.72], grain: 0.06, vignette: 0.42 },
  // A little lift under the tone tints the blacks themselves: violet, navy, lavender or teal, never grey.
  neon: { exposure: 1.08, contrast: 1.3, saturation: 1.45, lift: 0.035, crush: 0.04, shadow: NONE, highlight: NONE, mono: 0.25, toneShadow: [1.1, 0.5, 1.85], toneHighlight: [1.12, 0.95, 1.15], grain: 0.04, vignette: 0.4,
    lens: { halation: 0.55, halationTint: [1, 0.35, 0.85], star: 0.8, mist: 0.25, chroma: 1.5, leakTint: [1, 0.25, 0.8] } },
  outrun: { exposure: 1.07, contrast: 1.28, saturation: 1.4, lift: 0.03, crush: 0.04, shadow: NONE, highlight: NONE, mono: 0.55, toneShadow: [0.75, 0.25, 1.5], toneHighlight: [1.6, 0.8, 0.35], grain: 0.04, vignette: 0.42,
    lens: { halation: 0.6, halationTint: [1, 0.45, 0.4], mist: 0.2, chroma: 1.2, leakTint: [1, 0.4, 0.3] } },
  vapor: { exposure: 1.08, contrast: 0.86, saturation: 0.95, lift: 0.1, crush: 0, shadow: NONE, highlight: NONE, mono: 0.35, toneShadow: [1.05, 0.85, 1.35], toneHighlight: [1.12, 1.0, 1.18], grain: 0.05, vignette: 0.3,
    lens: { halation: 0.45, halationTint: [1, 0.6, 0.95], mist: 0.45, chroma: 2.2, leakTint: [0.6, 0.8, 1] } },
  cyber: { exposure: 1.06, contrast: 1.34, saturation: 1.35, lift: 0.025, crush: 0.05, shadow: NONE, highlight: NONE, mono: 0.5, toneShadow: [0.3, 1.0, 1.55], toneHighlight: [1.45, 0.75, 1.3], grain: 0.04, vignette: 0.45,
    lens: { halation: 0.5, halationTint: [0.4, 0.8, 1], star: 0.5, streak: 0.35, mist: 0.15, chroma: 1.8, leakTint: [0.9, 0.2, 1] } },
  sodium: { exposure: 1.07, contrast: 1.35, saturation: 1.08, lift: 0.02, crush: 0.05, shadow: NONE, highlight: NONE, mono: 0.6, toneShadow: [0.6, 0.52, 0.8], toneHighlight: [1.5, 0.95, 0.45], grain: 0.04, vignette: 0.5,
    lens: { halation: 0.65, halationTint: [1, 0.5, 0.18], streak: 0.7, mist: 0.2, leakTint: [1, 0.5, 0.15] } },
  cinestill: { exposure: 1.06, contrast: 1.12, saturation: 1, lift: 0.03, crush: 0.02, shadow: NONE, highlight: NONE, mono: 0.2, toneShadow: [0.72, 1, 1.18], toneHighlight: [1.2, 1, 0.82], grain: 0.08, vignette: 0.4,
    lens: { halation: 0.9, halationTint: [1, 0.22, 0.1], mist: 0.15, grainSize: 1.8 } },
  mercury: { exposure: 1.05, contrast: 1.22, saturation: 0.72, lift: 0.02, crush: 0.04, shadow: NONE, highlight: NONE, mono: 0.55, toneShadow: [0.5, 0.95, 0.9], toneHighlight: [0.95, 1.15, 1.0], grain: 0.06, vignette: 0.5,
    lens: { halation: 0.4, halationTint: [0.6, 1, 0.85], mist: 0.1 } },
  drive: { exposure: 1.07, contrast: 1.28, saturation: 1.15, lift: 0.02, crush: 0.04, shadow: NONE, highlight: NONE, mono: 0.55, toneShadow: [0.25, 1.05, 1.15], toneHighlight: [1.45, 0.95, 0.55], grain: 0.04, vignette: 0.48,
    lens: { halation: 0.6, halationTint: [1, 0.45, 0.15], streak: 0.5, mist: 0.15 } },
  peach: { exposure: 1.05, contrast: 0.84, saturation: 0.72, lift: 0.12, crush: 0, shadow: NONE, highlight: NONE, mono: 0.3, toneShadow: [1.1, 0.88, 1.1], toneHighlight: [1.25, 0.98, 0.82], grain: 0.11, vignette: 0.45,
    lens: { halation: 0.35, halationTint: [1, 0.6, 0.35], mist: 0.35, dust: 0.8, warble: 0.8, chroma: 2, tracking: 0.35, scan: 0.12, soften: 0.0015, grainSize: 2.2 }, osd: true },
  teal: { exposure: 1.04, contrast: 0.9, saturation: 0.68, lift: 0.1, crush: 0, shadow: NONE, highlight: NONE, mono: 0.5, toneShadow: [0.6, 1.05, 1.15], toneHighlight: [1.15, 1.02, 0.85], grain: 0.1, vignette: 0.45,
    lens: { halation: 0.4, halationTint: [1, 0.62, 0.3], mist: 0.3, dust: 0.5, grainSize: 2 } },
  portra: { exposure: 1.05, contrast: 0.9, saturation: 0.85, lift: 0.09, crush: 0, shadow: NONE, highlight: NONE, mono: 0.4, toneShadow: [1.0, 1.0, 0.8], toneHighlight: [1.2, 1.05, 0.8], grain: 0.09, vignette: 0.4,
    lens: { halation: 0.3, halationTint: [1, 0.7, 0.45], mist: 0.2, dust: 0.4, grainSize: 1.9 } },
  dusk: { exposure: 1.06, contrast: 0.86, saturation: 0.8, lift: 0.1, crush: 0, shadow: NONE, highlight: NONE, mono: 0.5, toneShadow: [0.92, 0.8, 1.32], toneHighlight: [1.25, 0.95, 1.08], grain: 0.08, vignette: 0.42,
    lens: { halation: 0.45, halationTint: [1, 0.66, 0.8], mist: 0.45, dust: 0.3, grainSize: 2 } },
  retropink: { exposure: 1.38, contrast: 0.88, saturation: 1, lift: 0.16, crush: 0, shadow: NONE, highlight: NONE, mono: 0.8, toneShadow: [0.85, 0.4, 0.68], toneHighlight: [1.4, 0.88, 1.12], grain: 0.06, vignette: 0.32,
    lens: { halation: 0.5, halationTint: [1, 0.55, 0.85], mist: 0.35, sparkle: 1, chroma: 1.6, tracking: 0.2, scan: 0.06, soften: 0.0015 }, osd: true },
  retropurple: { exposure: 1.38, contrast: 0.88, saturation: 1, lift: 0.16, crush: 0, shadow: NONE, highlight: NONE, mono: 0.8, toneShadow: [0.6, 0.35, 1.0], toneHighlight: [1.18, 0.9, 1.42], grain: 0.06, vignette: 0.32,
    lens: { halation: 0.5, halationTint: [0.8, 0.55, 1], mist: 0.35, sparkle: 1, chroma: 1.6, tracking: 0.2, scan: 0.06, soften: 0.0015 }, osd: true },
  retroblue: { exposure: 1.38, contrast: 0.88, saturation: 1, lift: 0.16, crush: 0, shadow: NONE, highlight: NONE, mono: 0.8, toneShadow: [0.3, 0.5, 1.1], toneHighlight: [0.88, 1.08, 1.42], grain: 0.06, vignette: 0.32,
    lens: { halation: 0.5, halationTint: [0.55, 0.8, 1], mist: 0.35, sparkle: 1, chroma: 1.6, tracking: 0.2, scan: 0.06, soften: 0.0015 }, osd: true },
};

/** What the brain knows of the song that its grade cares about. */
export type GradeWanted = { genre: string; subGenre?: string; style?: string };

const NU = /nu[ -]?metal|rap[ -]?(rock|metal)|trap metal|alternative metal|post-grunge|hard rock|modern rock|arena rock|stoner|heavy rock/i;
const METAL = /metal|thrash|doom|death|black|sludge|grindcore|djent/i;
const PUNK = /punk|hardcore|emo|ska|riot grrrl/i;
const ALT = /alternative|indie|grunge|shoegaze|garage|psych|post-rock|britpop|noise|lo-?fi|art rock|math rock/i;
/** Night Drive, Neon & Lo-Fi: dark synthwave drives at night, the rest of synthwave is neon. */
const NIGHT = /phonk|dark ?synth|darkwave|drill|trap|r&b|rnb|night ?drive|cyberpunk|witch house/i;
const LOFI = /lo-?fi|chillhop|chillwave|jazz ?hop|boom ?bap|bedroom|dream ?pop|indie|study/i;
const NEON = /synth|vaporwave|retrowave|outrun|city pop|future funk|italo/i;

const NEON_LOOK: readonly GenreGradeId[] = ['neon', 'outrun', 'vapor', 'cyber'];
const NIGHT_DRIVE: readonly GenreGradeId[] = ['sodium', 'cinestill', 'mercury', 'drive'];
const LO_FI: readonly GenreGradeId[] = ['peach', 'teal', 'portra', 'dusk'];
const RETRO: readonly GenreGradeId[] = ['retropink', 'retropurple', 'retroblue'];
const NIGHT_NEON_GRADES: ReadonlySet<GenreGradeId> = new Set([...NEON_LOOK, ...NIGHT_DRIVE, ...LO_FI, ...RETRO]);

function nightNeonGrades(wanted: GradeWanted): readonly GenreGradeId[] {
  const style = wanted.style ?? '';
  const where = `${wanted.subGenre ?? ''} ${wanted.genre}`;
  for (const said of [style, where]) {
    if (NIGHT.test(said)) return [...NIGHT_DRIVE, ...RETRO];
    if (LOFI.test(said)) return [...LO_FI, ...RETRO];
    if (NEON.test(said) || /Electronic/i.test(said)) return [...NEON_LOOK, ...RETRO];
  }
  return [...NIGHT_DRIVE, ...RETRO];
}

/** The grades a song of `board` may be dealt: from its style when that says which, else where it sits (Rock's General Rock is modern
 *  rock, its Alternative / Indie and Psychedelic rock are film); none off the boards that have grades. */
export function gradesFor(board: string | null, wanted: GradeWanted): readonly GenreGradeId[] {
  if (board === 'night-neon') return nightNeonGrades(wanted);
  if (board !== 'live-raw') return [];
  const style = wanted.style ?? '';
  if (NU.test(style)) return ['steel'];
  if (METAL.test(style)) return ['blood', 'silver'];
  if (PUNK.test(style)) return ['xerox', 'acid'];
  if (ALT.test(style)) return ['film'];
  const where = `${wanted.subGenre ?? ''} ${wanted.genre}`;
  if (/Hard Rock/i.test(where)) return ['steel'];
  if (METAL.test(where)) return ['blood', 'silver'];
  if (PUNK.test(where)) return ['xerox', 'acid'];
  if (/Alternative|Indie|Psychedelic/i.test(where)) return ['film'];
  if (/Rock/i.test(where)) return ['steel'];
  return ['film'];
}

/** The preset's look in the grade's colour, light and texture. */
export function withGenreGrade(look: PresetLook, grade: GenreGradeId | undefined): PresetLook {
  if (!grade) return look;
  const { grain, vignette, lens = {}, ...rest } = GENRE_GRADES[grade];
  const colour = { ...rest };
  delete colour.osd;
  const graded: PresetLook = { ...look, ...colour, grain: Math.max(look.grain, grain), vignette: Math.max(look.vignette, vignette) };
  for (const [key, value] of Object.entries(lens) as [keyof GradeLens, GradeLens[keyof GradeLens]][]) {
    if (typeof value === 'number') (graded as Record<string, unknown>)[key] = Math.max(Number(look[key] ?? 0), value);
    else (graded as Record<string, unknown>)[key] = value;
  }
  return graded;
}

/** The pixel filter's block sizes (pixels of the 1080), finest first. */
export const PIXEL_SIZES = [10, 14, 20] as const;
export type PixelSize = (typeof PIXEL_SIZES)[number];
export const isPixelSize = (value: unknown): value is PixelSize => PIXEL_SIZES.includes(value as PixelSize);
/** The boards whose graded cards also get the pixel filter, about one in `every` (Night Drive, Neon & Lo-Fi: the owner's of 5 Dec 2026). */
export const BOARD_PIXEL: Readonly<Record<string, { every: number }>> = { 'night-neon': { every: 2 } };

/** The picture as filmed in the grade's colour alone: none of its lens light, texture or tape, and none of the preset's. */
export function gradeColourOnly(grade: GenreGradeId): PresetLook {
  const colour: Partial<GradeColour> = { ...GENRE_GRADES[grade] };
  delete colour.grain;
  delete colour.vignette;
  delete colour.lens;
  delete colour.osd;
  return { ...CLEAN_LOOK, ...colour };
}

/** Whether a grade's cards may burn a light leak across the picture: never Night Drive, Neon & Lo-Fi's (the owner's call of 5 Dec 2026). */
export const gradeLeaks = (grade: GenreGradeId | undefined) => !grade || !NIGHT_NEON_GRADES.has(grade);

/** Whether the grade lays a tape's PLAY display over the picture. */
export const gradeShowsPlay = (grade: GenreGradeId | undefined) => Boolean(grade && GENRE_GRADES[grade].osd);
