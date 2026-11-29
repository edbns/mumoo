import { tagShows, type SongTheme } from './song-themes';

/**
 * When the word fits: a sung line that names something a clip shows ("benz", "cash", "the club") gets that clip under it, from anywhere in
 * the song's crate (both boards of a shared one). Everywhere else the crate's mix plays freely. The owner's call of 29 Nov 2026, with two
 * guardrails: at most `PINS_PER_15S` matched clips in 15 seconds, never two in a row (`planReel` keeps them off neighbouring cuts), and never
 * the same clip twice in one reel.
 *
 * The words a line is matched by, in the languages our songs are sung in most (English, Portuguese, Spanish), slang included. Only things a
 * picture can show; a feeling is never matched (the board is the look).
 */
const LYRIC_WORDS: Readonly<Partial<Record<SongTheme, RegExp>>> = {
  cars: /\b(cars?|supercars?|sports ?cars?|benz|benzo|merc(edes)?|bmw|beamer|bimmer|lambo(rghini)?|ferrari|porsche|bentley|rolls|royce|maybach|bugatti|mclaren|audi|whips?|coupe|drifts?|drifting|carro|carr[aã]o|nave|naves|moto|motos|motorbikes?|motorcycles?|bikes?)\b/i,
  money: /\b(money|cash|racks?|bands|stacks?|guap|bread|dollars?|bucks|benjamins|rich|riches|bling|diamonds?|ice|gold|rolex|patek|chains?|dinheiro|grana|dindin|plata|dinero|lana|feria|billetes?|ouro|oro|joias?|joyas?)\b/i,
  party: /\b(party|parties|club|clubs|rave|festa|baile|fiesta|perreo|discoteca|boate|champagne|champanhe)\b/i,
  dancing: /\b(dance|dancing|danc[aeo]s?|twerk(ing)?|bail[ae]r?|dan[cç]ar|rebola|rebolar|sarrada|quica|perrear)\b/i,
  nightlife: /\b(tonight|midnight|neon|noite|noche|madrugada)\b/i,
  summer: /\b(beach|ocean|sea|waves?|sunset|summer|praia|playa|mar|ver[aã]o|verano|sol)\b/i,
  city: /\b(city|skyline|downtown|rooftop|cidade|ciudad)\b/i,
  street: /\b(streets?|hood|block|trap house|favela|quebrada|rua|calle|barrio)\b/i,
  romance: /\b(kiss(es|ing)?|beijo|beso|amor|my love|babe)\b/i,
  fame: /\b(stage|spotlight|fans|camera|paparazzi|famous|fama|palco)\b/i,
  faith: /\b(church|pray(ing)?|god|jesus|lord|igreja|iglesia|deus|dios)\b/i,
  nature: /\b(mountains?|forest|river|snow|montanha|monta[nñ]a|floresta|bosque)\b/i,
};

/** What a sung line names that a picture can show, each once. */
export function lineThings(text: string): SongTheme[] {
  return (Object.entries(LYRIC_WORDS) as [SongTheme, RegExp][]).filter(([, words]) => words.test(text)).map(([theme]) => theme);
}

/** The most matched clips in 15 seconds of the song; a shorter song takes fewer, never none. */
export const PINS_PER_15S = 2;
/** A matched clip's line starts at least this long after the last one's. */
export const PIN_GAP_MS = 3000;
/** The vision model sees the thing at least this clearly when no tag says it. */
const CLEARLY_SEEN = 0.6;

export type LyricLine = { text: string; startMs: number; endMs: number };
export type MatchPicture = { id: string; tags: readonly string[]; looks?: Readonly<Record<string, number>>; motion?: number };
/** A clip pinned under a sung line: from the line's start (`atMs`) to its end. */
export type LyricPin = { atMs: number; endMs: number; id: string };

/** Whether a picture shows `theme`: a tag the admin typed says it (in the theme's words or a line's: "mercedes", "lambo"), or the vision model sees it clearly. */
export const pictureShows = (picture: MatchPicture, theme: SongTheme) =>
  picture.tags.some(tag => tagShows(tag, theme) || Boolean(LYRIC_WORDS[theme]?.test(tag))) || (picture.looks?.[theme] ?? 0) >= CLEARLY_SEEN;

/**
 * Of the clips that fit a line, the ones that move the most: those at least as lively as the middle one of them (measured clips only;
 * a clip not measured yet stands with them). A matched clip is a beat the eye catches, so a still-looking clip under a line is wasted.
 */
export function moving<T extends MatchPicture>(fitting: readonly T[]): T[] {
  const measured = fitting.map(clip => clip.motion).filter((motion): motion is number => typeof motion === 'number').sort((a, b) => a - b);
  if (measured.length < 2) return [...fitting];
  const middle = measured[Math.floor(measured.length / 2)];
  return fitting.filter(clip => typeof clip.motion !== 'number' || clip.motion >= middle);
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The clips to pin under this card's lines: for each line (in the song's order) that names something, a clip of `clips` that shows it, drawn
 * by `draw` so each card of a row and each Refresh takes another where the crate has more; within the guardrails above. `clips` is the whole
 * crate's footage that can be cut (clips, not stills), so a line about a Benz finds the Benz on Luxury & Flex even when the reel around it is
 * Street & Concrete's.
 */
export function lyricPins(lines: readonly LyricLine[], clips: readonly MatchPicture[], durationMs: number, draw: string): LyricPin[] {
  const most = Math.max(1, Math.round((PINS_PER_15S * durationMs) / 15_000));
  const pins: LyricPin[] = [];
  const used = new Set<string>();
  for (const line of [...lines].sort((a, b) => a.startMs - b.startMs)) {
    if (pins.length >= most) break;
    if (line.startMs < 0 || line.startMs >= durationMs) continue;
    const last = pins.at(-1);
    if (last && line.startMs - last.atMs < PIN_GAP_MS) continue;
    const things = lineThings(line.text);
    if (!things.length) continue;
    const fitting = moving(clips.filter(clip => !used.has(clip.id) && things.some(theme => pictureShows(clip, theme))));
    if (!fitting.length) continue;
    const picked = [...fitting].sort((a, b) => hash(`${draw}:${line.startMs}:${a.id}`) - hash(`${draw}:${line.startMs}:${b.id}`))[0];
    used.add(picked.id);
    pins.push({ atMs: Math.round(line.startMs), endMs: Math.round(Math.min(line.endMs, durationMs)), id: picked.id });
  }
  return pins;
}
