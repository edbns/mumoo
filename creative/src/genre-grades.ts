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

/** The colour each grade sets (the look's texture, grain and tape stay the preset's, with grain at least as given). The tone is what
 *  carries the grade: it multiplies the picture after its blacks are crushed, so dark stage footage shows it and black stays black. */
type GradeColour = Pick<PresetLook, 'exposure' | 'contrast' | 'saturation' | 'lift' | 'crush' | 'shadow' | 'highlight' | 'mono'>
  & Required<Pick<PresetLook, 'toneShadow' | 'toneHighlight'>> & { grain: number; vignette: number };
const NONE = [0, 0, 0] as const;
export const GENRE_GRADES: Readonly<Record<GenreGradeId, GradeColour>> = {
  steel: { exposure: 1.12, contrast: 1.38, saturation: 0.5, lift: 0, crush: 0.06, shadow: NONE, highlight: NONE, mono: 0, toneShadow: [0.72, 0.92, 1.3], toneHighlight: [1.22, 1.04, 0.78], grain: 0.05, vignette: 0.5 },
  blood: { exposure: 1.06, contrast: 1.45, saturation: 0.55, lift: 0, crush: 0.12, shadow: NONE, highlight: NONE, mono: 0.35, toneShadow: [1.65, 0.55, 0.5], toneHighlight: [1.06, 1.02, 1.02], grain: 0.06, vignette: 0.6 },
  silver: { exposure: 1.14, contrast: 1.55, saturation: 0, lift: 0, crush: 0.11, shadow: NONE, highlight: NONE, mono: 1, toneShadow: [0.82, 0.9, 1.05], toneHighlight: [1.04, 1.06, 1.12], grain: 0.07, vignette: 0.6 },
  film: { exposure: 1.03, contrast: 1.08, saturation: 0.78, lift: 0.07, crush: 0, shadow: NONE, highlight: NONE, mono: 0, toneShadow: [0.94, 1.16, 0.72], toneHighlight: [1.2, 0.98, 0.7], grain: 0.1, vignette: 0.42 },
  xerox: { exposure: 1.12, contrast: 1.85, saturation: 0, lift: 0, crush: 0.14, shadow: NONE, highlight: NONE, mono: 1, toneShadow: [1, 1, 1], toneHighlight: [1.04, 1.01, 0.92], grain: 0.12, vignette: 0.32 },
  acid: { exposure: 1.06, contrast: 1.32, saturation: 1.55, lift: 0, crush: 0.07, shadow: NONE, highlight: NONE, mono: 0, toneShadow: [0.7, 0.95, 1.45], toneHighlight: [1.12, 1.3, 0.72], grain: 0.06, vignette: 0.42 },
};

/** What the brain knows of the song that its grade cares about. */
export type GradeWanted = { genre: string; subGenre?: string; style?: string };

const NU = /nu[ -]?metal|rap[ -]?(rock|metal)|trap metal|alternative metal|post-grunge|hard rock|modern rock|arena rock|stoner|heavy rock/i;
const METAL = /metal|thrash|doom|death|black|sludge|grindcore|djent/i;
const PUNK = /punk|hardcore|emo|ska|riot grrrl/i;
const ALT = /alternative|indie|grunge|shoegaze|garage|psych|post-rock|britpop|noise|lo-?fi|art rock|math rock/i;

/** The grades a song of `board` may be dealt: from its style when that says which, else where it sits (Rock's General Rock is modern
 *  rock, its Alternative / Indie and Psychedelic rock are film); none off the boards that have grades. */
export function gradesFor(board: string | null, wanted: GradeWanted): readonly GenreGradeId[] {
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

/** The preset's look in the grade's colour. */
export function withGenreGrade(look: PresetLook, grade: GenreGradeId | undefined): PresetLook {
  if (!grade) return look;
  const { grain, vignette, ...colour } = GENRE_GRADES[grade];
  return { ...look, ...colour, grain: Math.max(look.grain, grain), vignette: Math.max(look.vignette, vignette) };
}
