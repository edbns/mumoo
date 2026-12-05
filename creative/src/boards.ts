import { familyOf, styleKey } from './genres';

/**
 * Mood boards: the library sorted into crates, one per sound, each holding the mix of pictures the admin finds that sound wears
 * today (Block Party is cars, drifting and swag as much as the party). The admin files media into boards; the brain chooses the
 * board for a song by its sound alone, never by what the words are about or feel (the owner's call of 29 Nov 2026), and the creator
 * never sees them. A board says once what it fits, instead of every picture being tagged:
 *   styles      styles of the directory by their own name (`styles.json`): the surest fit ("Amapiano" and "house music"
 *               share a sub-genre but not a board).
 *   subGenres   and `genres`: where the song sits when its style says nothing of the board.
 *   primary     the admin's genre map, in their words (shown on the board in the admin): genres the board serves. A song whose style,
 *               sub-genre or genre names one of them fits it too.
 * `hunt` is what to look for when filling the board: what the admin really files on it (read from the library on 29 Nov 2026), in the reader's words
 *   too (`BOARD_SCENES` in modal_prepare_media_staging.py).
 * `owns`: styles the board takes alone, whatever else they fit (every phonk is Block Party: the board is the scene people mix today, cars,
 *   drifting and swag with the party; Afrobeats, Amapiano, Afro house and deep house are Sunset & Coast).
 * `apart`: a board kept out of the creatives (Memes & Funny, to be used its own way): the admin files into it and our models learn
 *   it, but no song is ever dealt from it, and its pictures are never used on a song's creatives.
 */
export type Board = {
  id: string;
  name: string;
  styles: readonly string[];
  subGenres: readonly string[];
  genres: readonly string[];
  primary: readonly string[];
  hunt: string;
  /** Styles this board takes alone: a song whose style (else, with none picked, its sub-genre) it matches is dealt from no other board while this one is filled. */
  owns?: RegExp;
  apart?: true;
};

export const BOARDS: readonly Board[] = [
  {
    id: 'rave-warehouse', name: 'Rave, Strobes & Warehouse',
    styles: ['techno', 'hard techno', 'industrial techno', 'tech house', 'slap house', 'house music', 'hard dance', 'drum and bass', 'dubstep',
      'bass music (EDM)', 'electronic dance music', 'industrial dance', 'electronic body music', 'dark ambient'],
    subGenres: ['Techno', 'Tech House', 'Slap House', 'House', 'Dubstep / Riddim', 'G-House', 'Industrial'], genres: ['Electronic & Dance (EDM)', 'Experimental & Avant-Garde'],
    primary: ['Tech house', 'techno', 'hard techno', 'slap house', 'drum and bass', 'dubstep', 'dark drill', 'EDM', 'big room', 'minimal', 'industrial', 'dark electronic'],
    hunt: 'DJ at the decks, concert and festival crowds, laser beams, stage lights, pyrotechnics, smoke, dark warehouse rave, silhouettes dancing in red or blue light',
  },
  {
    id: 'sunset-coast', name: 'Sunset & Coast',
    styles: ['Afro house', 'deep house', 'Afrobeats', 'Afrobeat', 'Amapiano', 'tropical house', 'chill-out music', 'Balearic beat', 'lo-fi house', 'reggae', 'roots reggae'],
    subGenres: ['Afro House', 'Deep House', 'Dancehall / Afrobeats', 'Roots Reggae', 'General Reggae'], genres: [],
    primary: ['Afro house', 'deep house', 'afrobeats', 'amapiano', 'tropical house', 'reggae'],
    hunt: 'Beaches, coastline from above, the sea at sunset or under the moon, piers, palm trees, jet ski, horse on the beach, couples at sunset, infinity pool',
    owns: /^(?!dancehall).*(afrobeat|amapiano|afro ?house|deep house)/i,
  },
  {
    id: 'street-concrete', name: 'Street & Concrete',
    styles: ['hip-hop', 'trap music', 'drill', 'UK drill', 'boom bap', 'grime', 'road rap'],
    subGenres: ['Trap', 'Boom Bap / Lo-Fi', 'General Hip-Hop'], genres: ['Hip-Hop & Rap'],
    primary: ['Hip-hop', 'trap', 'drill', 'UK drill', 'boom bap', 'grime'],
    hunt: 'Riders on the open road (highways, coast and mountain roads at sunset, fog, city traffic), sportbikes in full gear, city streets at dusk or night, skylines, subways and trains, basketball hoops, police lights',
  },
  {
    id: 'block-party', name: 'Block Party',
    styles: ['dancehall', 'funk carioca', 'Brazilian funk', 'reggaeton', 'soca music', 'gqom',
      'phonk', 'Brazilian phonk', 'drift phonk', 'phonk house', 'rare phonk', 'doomshop phonk'],
    subGenres: ['Dancehall / Afrobeats', 'Reggaeton'], genres: ['Reggae & Dancehall', 'Latin & Urbano'],
    primary: ['dancehall', 'baile funk', 'reggaeton', 'phonk', 'gqom'],
    hunt: 'DJ at an outdoor party, crowd outside, street and break dance, sports cars, drifting, glamorous outfits, swag; motorbikes as a show: wheelies, stunts, dirt jumps, riders posing in helmets under neon, bikes in dark garages',
    owns: /phonk|gqom/i,
  },
  {
    id: 'luxury-flex', name: 'Luxury & Flex',
    styles: ['trap music', 'Latin trap', 'hip-hop', 'contemporary R&B', 'slap house'],
    subGenres: ['Trap', 'Latin Trap'], genres: [],
    primary: ['Trap', 'Latin trap', 'hip-hop', 'slap house'],
    hunt: 'Supercars and their interiors (G-Class, Ferrari), car garages and showrooms, mansions, yachts, watches, money, glamorous people, in any light',
  },
  {
    id: 'night-neon', name: 'Night Drive, Neon & Lo-Fi',
    styles: ['synthwave', 'outrun', 'darksynth', 'chillsynth', 'vaporwave', 'vaportrap', 'future funk', 'lo-fi music', 'lofi hip-hop', 'late night lo-fi',
      'lo-fi house', 'chillwave', 'contemporary R&B', 'alternative R&B'],
    subGenres: ['Synthwave / Vaporwave', 'Indie Pop', 'Alternative / Indie Rock', 'General Electronic'], genres: [],
    primary: ['Synthwave', 'lo-fi', 'vaporwave', 'indie', 'R&B', 'melodic trap'],
    hunt: 'Neon grid and retro sunset, retro-futuristic cities, arcade, cassette tapes, boombox, vinyl, VHS grain, city at dusk on water, rain on a windscreen',
    // Every lo-fi (but boom bap, which is Street & Concrete's), melodic trap and synthwave (the owner's call of 5 Dec 2026): its pictures fit no other sound.
    owns: /^(?!boom ?bap)(?:.*(?:lo-?fi|chillhop|chillwave|chillsynth|synthwave|vaporwave|vaportrap|retrowave|outrun|darksynth)|melodic trap)/i,
  },
  {
    id: 'intimate-velvet', name: 'Intimate & Velvet',
    styles: ['contemporary R&B', 'alternative R&B', 'bachata', 'salsa', 'soul', 'pop soul'],
    subGenres: ['Traditional Latin (Salsa, Bachata)', 'Smooth Jazz / Soul'], genres: [],
    primary: ['R&B', 'bachata', 'salsa', 'soul'],
    hunt: 'Couples close in soft light, candles in a dark room, dancer silhouettes and shadows, ballet, cosy rooms in purple light',
  },
  {
    id: 'live-raw', name: 'Live & Raw',
    styles: ['rock music', 'alternative rock', 'indie rock', 'hard rock', 'punk rock', 'pop-punk', 'grunge', 'emo', 'metal music', 'heavy metal music',
      'nu metal', 'metalcore', 'trap metal', 'rap rock'],
    subGenres: ['Alternative / Indie Rock', 'Psychedelic Rock', 'General Rock', 'Heavy Metal / Hard Rock', 'Extreme Metal (Thrasher, Death)', 'General Metal', 'Pop-Punk', 'Hardcore Punk', 'General Punk'],
    genres: ['Rock', 'Metal', 'Punk'],
    primary: ['Rock', 'metal', 'punk', 'alternative'],
    hunt: 'Rock band on stage, electric guitar, drummer, mosh pit, stage fire',
  },
  {
    id: 'pop-studio', name: 'Pop & Studio',
    styles: ['pop music', 'hyperpop', 'K-pop', 'dance-pop'],
    subGenres: ['Dance-Pop', 'K-Pop / J-Pop', 'General Pop', 'Indie Pop'], genres: ['Pop'],
    primary: ['Pop', 'K-pop', 'dance-pop', 'hyperpop'],
    hunt: 'Glamorous outfits, dancers against colourful backdrops, microphone in bokeh light, fireworks over a city, confetti, fashion shoot',
  },
  {
    id: 'horizon-soul', name: 'Horizon, Still & Soul',
    styles: ['ambient music', 'chill-out music', 'downtempo', 'melodic house', 'melodic techno', 'progressive house', 'organic house', 'melodic dubstep',
      'soul', 'church music', 'gospel music', 'Christian music', 'jazz', 'country music', 'folk music'],
    subGenres: ['Ambient / Downtempo', 'Neoclassical', 'Dark Academia / Gothic Classical', 'General Classical', 'Gospel', 'Worship / Contemporary Christian',
      'Christian Hip-Hop', 'General Gospel & Christian', 'General Jazz & Blues', 'Smooth Jazz / Soul', 'Americana / Folk', 'Modern Country', 'General Country & Folk'],
    genres: ['Classical & Cinematic', 'Gospel & Christian', 'Jazz, Soul & Blues', 'Country & Folk'],
    primary: ['Ambient', 'chill', 'acoustic', 'worship', 'gospel', 'jazz', 'soul', 'country', 'folk', 'Americana', 'instrumental', 'melodic house', 'melodic techno', 'emotional electronic'],
    hunt: 'Forests, mist, mountains and snow, rivers and canyons, autumn leaves, reefs from above, campfire, snowboarding and adventure, choir, piano',
  },
  {
    // Only the openly melancholic styles (the owner's call of 4 Dec 2026): lo-fi, synthwave, indie, alternative R&B, emo (emo rock) and
    // soft grunge stay on their boards, where the lyrics' sadness already greys and calms the pictures.
    id: 'sad-melancholy', name: 'Sad, Melancholy & Stillness',
    styles: ['emo trap', 'emo rap', 'sadcore', 'depressive darkness', 'doomerwave', 'sad pop', 'utsu rock', 'depressive black metal'],
    subGenres: [], genres: [],
    primary: ['sad trap', 'emo trap', 'emo rap', 'sad rap', 'sadcore', 'slowcore', 'doomerwave', 'sad pop', 'utsu rock', 'depressive rock', 'depressive black metal'],
    hunt: 'Raindrops on windows, overcast skies, empty streets at night, silhouettes in fog, dim bedrooms, lone figures walking, close-ups of hands or faces in low light, grey ocean waves, deserted subway platforms',
    owns: /^(?:(?:sad|emo) (?:trap|rap|hip-?hop)|sadcore|slowcore|depressive (?:darkness|rock|black metal)|doomerwave|sad pop|utsu rock|dsbm)$/i,
  },
  {
    id: 'funny-memes', name: 'Memes & Funny',
    styles: [], subGenres: [], genres: [], primary: [],
    hunt: 'Tricks, stunts and fails (scooters, skateboards, bikes, crashes), people struggling with a job, funny faces and reactions, pranks, silly animals',
    apart: true,
  },
  // Kept apart too, for the admin to fill before what they are for is decided: nothing to look for yet, and the reader suggests neither.
  { id: 'wild-card', name: 'Wild Card', styles: [], subGenres: [], genres: [], primary: [], hunt: '', apart: true },
  { id: 'reserve', name: 'Reserve', styles: [], subGenres: [], genres: [], primary: [], hunt: '', apart: true },
];

export const BOARD_IDS = BOARDS.map(board => board.id);
/** The boards kept out of the creatives (`apart`). */
export const APART_BOARD_IDS = BOARDS.filter(board => board.apart).map(board => board.id);
/** A board is used once it has this many ready pictures: enough for one reel. Until then the library is chosen from as before. */
export const BOARD_MIN = 8;
/** What the brain knows of a song that the boards care about. */
export type BoardWanted = { genre: string; subGenre: string; style?: string };

/** More than a sub-genre and genre together: a style named on a board beats another board that only shares its sub-genre. */
const STYLE = 4;
const SUB_GENRE = 2;
const GENRE = 1;
const PRIMARY = 2;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const KEYED = new Map(BOARDS.map(board => [board.id, new Set(board.styles.map(styleKey))]));

/** Genre names as plain words: accents, case and hyphens ("lo-fi", "hip-hop") do not matter; R&B is one word. */
const words = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/r\s*&\s*b/g, 'rnb').replace(/-/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** A genre of the admin's map without its note ("pop (summer/happy)" is "pop"). */
const named = (genre: string) => words(genre.replace(/\(.*?\)/g, ' '));
/** Whether `genre` (from the admin's map) is named in what the brain knows of the song, as whole words: "trap" in "Latin trap", not "pop" in "K-pop". */
// The song's names keep their brackets: "Electronic & Dance (EDM)" names EDM.
const names = (song: string, genre: string) => ` ${song} `.includes(` ${genre} `);
const MAPPED = new Map(BOARDS.map(board => [board.id, { primary: board.primary.map(named) }]));

/** How well a board fits the song's sound: its style counts most, then where the song sits. */
export function boardFit(board: Board, wanted: BoardWanted): number {
  let fit = 0;
  if (wanted.style && KEYED.get(board.id)?.has(styleKey(wanted.style))) fit += STYLE;
  if (wanted.subGenre && board.subGenres.some(sub => same(sub, wanted.subGenre) || same(sub, familyOf(wanted.subGenre)))) fit += SUB_GENRE;
  if (wanted.genre && board.genres.some(genre => same(genre, wanted.genre))) fit += GENRE;
  const song = [wanted.style ?? '', wanted.subGenre, wanted.genre].map(words).join(' | ');
  const mapped = MAPPED.get(board.id);
  if (mapped?.primary.some(genre => names(song, genre))) fit += PRIMARY;
  return fit;
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The boards that have enough ready pictures to be used, by id: how many each has. A board kept apart is never used. */
export function filledBoards(items: readonly { boards?: readonly string[] }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) for (const id of item.boards ?? []) if (!APART_BOARD_IDS.includes(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return new Map([...counts].filter(([, count]) => count >= BOARD_MIN));
}

/** The filled boards, best fit for the song first (a song the boards know nothing of still gets them, in its own order). */
export function rankBoards(wanted: BoardWanted, filled: ReadonlyMap<string, number>, song: string): Board[] {
  return BOARDS.filter(board => filled.has(board.id))
    .map(board => ({ board, fit: boardFit(board, wanted) }))
    .sort((a, b) => b.fit - a.fit || hash(`${song}:${a.board.id}`) - hash(`${song}:${b.board.id}`))
    .map(entry => entry.board);
}

/** The filled boards that fit the song, best first; a song no board fits gets them all, in its own order. */
export function songBoards(wanted: BoardWanted, items: readonly { boards?: readonly string[] }[], song: string): Board[] {
  const all = rankBoards(wanted, filledBoards(items), song);
  const named = wanted.style || wanted.subGenre;
  const owner = named ? all.find(board => board.owns?.test(named)) : undefined;
  if (owner) return [owner];
  const fitting = all.filter(board => boardFit(board, wanted) > 0);
  return fitting.length ? fitting : all;
}

/**
 * The board of the song's sound, whether or not it has pictures yet (a pop song is Pop & Studio's while that board is still being
 * filled and its pictures come from another): the board that owns its style, else the best fit; null when no board fits it.
 */
export function soundBoard(wanted: BoardWanted, song: string): Board | null {
  const dealt = BOARDS.filter(board => !board.apart);
  const named = wanted.style || wanted.subGenre;
  const owner = named ? dealt.find(board => board.owns?.test(named)) : undefined;
  if (owner) return owner;
  const [best] = rankBoards(wanted, new Map(dealt.map(board => [board.id, 1])), song);
  return best && boardFit(best, wanted) > 0 ? best : null;
}

/**
 * Boards that share a sound's songs half and half, whichever of them fits best: trap and hip-hop wear the flex and the street alike
 * (the owner's call of 29 Nov 2026), so their reels are edited from both crates, interleaved.
 */
const SHARED: readonly { boards: readonly string[]; songs: RegExp }[] = [
  { boards: ['luxury-flex', 'street-concrete'], songs: /trap|hip[- ]?hop|\brap\b/i },
];

/**
 * The crate a song is dealt from, or none while no board is filled: its best filled board, every filled board that fits exactly as
 * well, and the boards `SHARED` with one of them for this song. A board that owns the song (`owns`) shares it with none.
 */
export function songCrate(wanted: BoardWanted, items: readonly { boards?: readonly string[] }[], song: string): Board[] {
  const ranked = songBoards(wanted, items, song);
  if (!ranked.length) return [];
  const top = boardFit(ranked[0], wanted);
  const crate = ranked.filter(board => boardFit(board, wanted) === top);
  const names = [wanted.style, wanted.subGenre, wanted.genre].filter(Boolean).join(' | ');
  for (const share of SHARED) {
    if (!share.songs.test(names) || !crate.some(board => share.boards.includes(board.id))) continue;
    for (const id of share.boards) {
      const board = ranked.find(entry => entry.id === id);
      if (board && !crate.includes(board)) crate.push(board);
    }
  }
  return crate;
}

/**
 * The board one row of single pictures is dealt from, or null while no board is filled: one of the song's crate (`songCrate`), kept
 * through every Refresh, so Refresh deals new pictures from it, never another scene.
 */
export function boardForRow(row: string, wanted: BoardWanted, items: readonly { boards?: readonly string[] }[], song: string): Board | null {
  const crate = songCrate(wanted, items, song);
  return crate.length ? crate[hash(`${song}:${row}`) % crate.length] : null;
}
