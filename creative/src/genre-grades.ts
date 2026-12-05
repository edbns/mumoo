/**
 * Genre grades: the colour a rock, metal or punk song's edits are graded in (the owner's palette and grade table of 4 Dec 2026), laid
 * over the edit preset in place of its own colour. The preset keeps its cut, camera, grain and tape; the board's techniques still go on
 * top. Only Live & Raw has them for now. A pure function, so the shelf and every cloud chunk agree.
 *   steel   nu-metal and modern rock: a bleach bypass (colour drained, contrast up) with cold steel-blue shadows and amber highlights
 *   blood   metal: crushed blacks, blood-red shadows, stark white and silver highlights
 *   silver  metal: the same, almost black and white, for the stark white strobes
 *   film    alternative rock: 16mm warmth, sickly yellow-green shadows, sepia and burnt-orange highlights, a coarse grain
 *   xerox   punk: a photocopied flyer, hard black and white
 *   acid    punk: blown-out red and acid green under camcorder blue
 */
import type { PresetLook } from './preset-motion';

export const GENRE_GRADE_IDS = ['steel', 'blood', 'silver', 'film', 'xerox', 'acid'] as const;
export type GenreGradeId = (typeof GENRE_GRADE_IDS)[number];
export const isGenreGradeId = (value: unknown): value is GenreGradeId => GENRE_GRADE_IDS.includes(value as GenreGradeId);

/** The colour each grade sets (the look's texture, grain and tape stay the preset's, with grain at least as given). */
export const GENRE_GRADES: Readonly<Record<GenreGradeId, Pick<PresetLook, 'exposure' | 'contrast' | 'saturation' | 'lift' | 'crush' | 'shadow' | 'highlight' | 'mono'> & { grain: number; vignette: number }>> = {
  steel: { exposure: 1, contrast: 1.3, saturation: 0.6, lift: 0, crush: 0.05, shadow: [-0.045, 0.01, 0.065], highlight: [0.075, 0.04, -0.04], mono: 0, grain: 0.04, vignette: 0.45 },
  blood: { exposure: 0.97, contrast: 1.38, saturation: 0.72, lift: 0, crush: 0.1, shadow: [0.07, -0.02, -0.02], highlight: [0.03, 0.03, 0.035], mono: 0, grain: 0.05, vignette: 0.55 },
  silver: { exposure: 1, contrast: 1.42, saturation: 0.15, lift: 0, crush: 0.09, shadow: [0.03, -0.01, -0.005], highlight: [0.02, 0.025, 0.035], mono: 0.6, grain: 0.06, vignette: 0.55 },
  film: { exposure: 1.02, contrast: 1.06, saturation: 0.8, lift: 0.05, crush: 0, shadow: [-0.005, 0.03, -0.015], highlight: [0.075, 0.04, -0.05], mono: 0, grain: 0.08, vignette: 0.38 },
  xerox: { exposure: 1.04, contrast: 1.5, saturation: 0, lift: 0, crush: 0.08, shadow: [0, 0, 0], highlight: [0, 0, 0], mono: 1, grain: 0.09, vignette: 0.3 },
  acid: { exposure: 1.03, contrast: 1.28, saturation: 1.38, lift: 0, crush: 0.06, shadow: [-0.02, 0.01, 0.07], highlight: [0.07, 0.04, -0.02], mono: 0, grain: 0.05, vignette: 0.4 },
};

/** What the brain knows of the song that its grade cares about. */
export type GradeWanted = { genre: string; subGenre?: string; style?: string };

const NU = /nu[ -]?metal|rap[ -]?(rock|metal)|trap metal|alternative metal|post-grunge|hard rock|modern rock/i;
const METAL = /metal|thrash|doom|death|black|sludge|grindcore|djent/i;
const PUNK = /punk|hardcore|emo|ska|riot grrrl/i;

/** The grades a song of `board` may be dealt, from its style first, then where it sits; none off the boards that have grades. */
export function gradesFor(board: string | null, wanted: GradeWanted): readonly GenreGradeId[] {
  if (board !== 'live-raw') return [];
  const style = wanted.style ?? '';
  const where = `${wanted.subGenre ?? ''} ${wanted.genre}`;
  if (NU.test(style)) return ['steel'];
  if (METAL.test(style)) return ['blood', 'silver'];
  if (PUNK.test(style)) return ['xerox', 'acid'];
  if (style) return ['film'];
  if (/Hard Rock/i.test(where)) return ['steel'];
  if (METAL.test(where)) return ['blood', 'silver'];
  if (PUNK.test(where)) return ['xerox', 'acid'];
  return ['film'];
}

/** The preset's look in the grade's colour. */
export function withGenreGrade(look: PresetLook, grade: GenreGradeId | undefined): PresetLook {
  if (!grade) return look;
  const { grain, vignette, ...colour } = GENRE_GRADES[grade];
  return { ...look, ...colour, grain: Math.max(look.grain, grain), vignette: Math.max(look.vignette, vignette) };
}
