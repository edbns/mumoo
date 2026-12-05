/**
 * The Director. It edits a 15-second reel out of pictures, video clips and GIFs, the way an editor cuts to a song:
 * where the music is hard the cuts come fast and on the beat, where it is soft they breathe and land on the bar;
 * it opens on a moving clip, never shows the same picture twice in a row, leans on video over stills (stills sell
 * less), and plays every clip from the start of one of its shots instead of from a random moment. It mixes by what each picture shows
 * (`subjects.ts`): never one subject twice running, never one camera angle three times running, opening wide or from above when it can.
 *
 * Like every plan in the pack it is a pure function of (assets, music, seed): the shelf preview in the browser and
 * the cloud render make exactly the same edit.
 */
import { SLOW_DRIVE, type PresetRhythm } from './edit-presets';

export type Shot = readonly [startMs: number, endMs: number];

/** What a picture shows and how it was shot (`subjects.ts`), when the library knows. */
export type ReelMix = { subject?: string; angle?: string };
/** What the director is given: a still, or a clip with the shots found when it was prepared. */
export type ReelAsset = ({ kind: 'photo' } | { kind: 'clip'; shots: readonly Shot[] }) & ReelMix;

export type Segment = {
  /** When in the song this piece starts, and where it ends. */
  atMs: number;
  endMs: number;
  /** Which asset (its place in the list the director was given). */
  asset: number;
  /** Clips: the piece of the clip it plays, and where inside it the playing starts. Photos: all zero. */
  startMs: number;
  pieceEndMs: number;
  fromMs: number;
  /** Photos: the slow push (or pull) over the piece, as a scale from the start to the end. Clips: no move. */
  zoom: readonly [from: number, to: number];
  /** Clips of a velocity edit: the clip snaps in fast on the cut, then plays at speed (`rampedMs`). */
  ramp?: boolean;
  /** Clips of a slow-down edit: the clip plays at speed, then slows towards the cut (`slowedMs`). */
  slow?: boolean;
};

export type DirectorMusic = {
  beatsMs: readonly number[];
  downbeatsMs?: readonly number[];
  energy: readonly { timeMs: number; rms: number }[];
  /** Moments a cut should land on: where the song changes section and where a sung line starts (`songAccents`). */
  accentsMs?: readonly number[];
  /** How the song wants to be cut, from its vibe (`music-intent.ts`): restrained songs hold each picture longer. */
  pace?: Pace;
  /** Where the drums hit (`music-hits.ts`): an edit preset cuts on these. */
  snaresMs?: readonly number[];
  hatsMs?: readonly number[];
  dropsMs?: readonly number[];
  /** How driving the song really is, 0..1, from its tempo and how busy its drums are (`MusicIntentV1.drive`), not from its genre. */
  drive?: number;
};

/** At or above this drive a song may be cut its preset's fast way; below `SLOW_DRIVE` its cuts hold longest. */
const STEADY_DRIVE = 0.55;
/** How much longer a preset's cuts hold on a slow song, and on one between slow and steady. */
const SLOW_STRETCH = 1.8;
const EASY_STRETCH = 1.3;
/**
 * From this drive up the music speeds the cutting whatever the genre's preset (the owner's call of 29 Nov 2026: a house track that is
 * really tech and Afro house at 0.89 was cut every two to four beats like a warm groove): its holds shorten, down to half at `DRIVEN`.
 */
export const DRIVING = 0.6;
const DRIVEN = 0.9;
const DRIVEN_STRETCH = 0.5;
/** The hard parts of a song driving at least this hard cut on every beat (`DRIVING_FAST`), under a preset that has no fast way of its own. */
const HARD_DRIVE = 0.75;
const DRIVING_FAST: PresetRhythm = { on: 'beats', every: 1, minMs: 450, maxMs: 800 };

/** How a song's drive bends a preset's cutting: how much longer (or, driving, shorter) its cuts hold, how hard its loudest parts count, and whether it may cut fast. */
export function driveBend(drive: number | undefined) {
  if (drive === undefined || !Number.isFinite(drive)) return { stretch: 1, hardness: 1, fast: true, ramp: true };
  const driving = Math.min(1, Math.max(0, (drive - DRIVING) / (DRIVEN - DRIVING)));
  return {
    stretch: drive < SLOW_DRIVE ? SLOW_STRETCH : drive < STEADY_DRIVE ? EASY_STRETCH : 1 - (1 - DRIVEN_STRETCH) * driving,
    // A soft song's loudest bar is loud only next to the rest of it: it never counts as hard.
    hardness: Math.min(1, 0.35 + (0.65 * drive) / STEADY_DRIVE),
    fast: drive >= STEADY_DRIVE,
    ramp: drive >= SLOW_DRIVE,
  };
}

export type Pace = 'kinetic' | 'balanced' | 'restrained';
const PACE: Record<Pace, number> = { kinetic: 1, balanced: 1.5, restrained: 2 };

const MIN_PIECE_MS = 800;
const MAX_PIECE_MS = 3200;
/** No cut is shorter than this, however fast the song. */
const MIN_CUT_MS = 450;
/** Nor longer, however soft: a slow song still shows its pictures, a few seconds each at most, so a reel is always a mix. */
const MAX_CUT_MS = 2600;
/** How many beats a cut holds at the loud, middle and soft parts of the song: every beat, every other, every bar. */
const HOLD = { high: 1, mid: 2, low: 4 } as const;
/** Each card of a row is edited with a different temper, which scales how many beats a cut holds: brisk, calm, in between. */
const TEMPER = [1, 0.5, 2, 1] as const;
/**
 * Stills only bring a moment of stillness to a reel of clips: at most this many, one in each equal stretch of the song (four: one a
 * quarter, three: one a third), never the opening cut. More and the reel turns into a photo slideshow.
 */
export const REEL_STILLS = 4;
const HIGH = 0.66;
const LOW = 0.33;
/** Many videos open on black or fade in. A clip prepared before we measured that is never played from its very first frame. */
export const OPENING_SKIP_MS = 300;
/** A cut moves to a beat this close to an accent. */
const ACCENT_SNAP_MS = 220;
/** A section change: the song's energy rises or falls by this much from one stretch to the next. */
const SECTION_CHANGE = 0.25;
const SECTION_BAR_MS = 600;
/** A sung word after a pause this long starts a line. */
const LINE_GAP_MS = 450;

export function random(seed: number) {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x6d2b79f5) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
  };
}

/** Long shots are split so there is always enough to choose from, even for a GIF that is one shot. */
export function pieces(shots: readonly Shot[]): Shot[] {
  let pool: Shot[] = shots
    .map(([start, end]): Shot => (start === 0 && end >= OPENING_SKIP_MS * 2 ? [OPENING_SKIP_MS, end] : [start, end]))
    .filter(([start, end]) => end - start >= 200);
  const split = (shot: Shot): Shot[] => {
    const length = shot[1] - shot[0];
    if (length <= MAX_PIECE_MS) return [shot];
    const parts = Math.ceil(length / MAX_PIECE_MS);
    return Array.from({ length: parts }, (_, i): Shot => [Math.round(shot[0] + (length * i) / parts), Math.round(shot[0] + (length * (i + 1)) / parts)]);
  };
  pool = pool.flatMap(split);
  // Fewer than four pieces: halve the longest until there are four, or they are too short to halve.
  while (pool.length > 0 && pool.length < 4) {
    const longest = pool.reduce((best, shot, i) => (shot[1] - shot[0] > pool[best][1] - pool[best][0] ? i : best), 0);
    const [start, end] = pool[longest];
    if (end - start < MIN_PIECE_MS * 2) break;
    const middle = Math.round((start + end) / 2);
    pool.splice(longest, 1, [start, middle], [middle, end]);
  }
  return pool;
}

function shuffled<T>(items: readonly T[], next: () => number): T[] {
  return items.map(item => ({ item, key: next() })).sort((a, b) => a.key - b.key).map(entry => entry.item);
}

/** How hard the music is at any moment of the 15 seconds, from 0 (its softest) to 1 (its hardest). Flat or unknown music is 0.5 throughout. */
function loudness(energy: DirectorMusic['energy']) {
  const values = energy.map(frame => frame.rms).filter(Number.isFinite).sort((a, b) => a - b);
  const low = values[Math.floor(values.length * 0.1)] ?? 0;
  const high = values[Math.floor(values.length * 0.9)] ?? 0;
  if (!values.length || high - low < 1e-6) return () => 0.5;
  return (fromMs: number, toMs: number) => {
    let sum = 0;
    let count = 0;
    for (const frame of energy) if (frame.timeMs >= fromMs && frame.timeMs < toMs) { sum += frame.rms; count += 1; }
    return count ? Math.min(1, Math.max(0, (sum / count - low) / (high - low))) : 0.5;
  };
}

const band = (level: number) => (level >= HIGH ? 'high' : level >= LOW ? 'mid' : 'low');

/** Where the cuts fall: on beats, holding fewer beats where the music is loud, ending on the bar where it is soft. */
function cutTimes(music: DirectorMusic | null, seed: number, durationMs: number) {
  const bend = driveBend(music?.drive);
  const temper = TEMPER[Math.abs(seed) % TEMPER.length] * PACE[music?.pace ?? 'kinetic'] * bend.stretch;
  const measured = loudness(music?.energy ?? []);
  const level = (from: number, to: number) => measured(from, to) * bend.hardness;
  let beats = (music?.beatsMs ?? []).filter(ms => ms > 0 && ms < durationMs);
  if (!beats.length) beats = Array.from({ length: Math.floor(durationMs / 1000) - 1 }, (_, i) => (i + 1) * 1000);
  const bars = music?.downbeatsMs ?? [];
  const onBar = (ms: number) => bars.some(bar => Math.abs(bar - ms) < 40);
  const accents = music?.accentsMs ?? [];
  const nearAccent = (ms: number) => accents.some(accent => Math.abs(accent - ms) <= ACCENT_SNAP_MS);

  const times = [0];
  const levels: number[] = [];
  let position = 0;
  for (;;) {
    const at = times[times.length - 1];
    while (position < beats.length && beats[position] <= at) position += 1;
    if (position >= beats.length) break;
    // How hard the next stretch of music is decides how long this cut holds.
    const here = level(at, at + 1500);
    const hold = Math.max(1, Math.round(HOLD[band(here)] * temper));
    let end = position + hold - 1;
    // Soft and middle parts land on the bar, if one falls inside the hold.
    if (hold > 1) {
      const bar = beats.slice(position, end + 1).findIndex(onBar);
      if (bar >= 0) end = position + bar;
    }
    while (end > position && beats[end] - at > MAX_CUT_MS) end -= 1;
    while (end < beats.length && beats[end] - at < MIN_CUT_MS) end += 1;
    // A new section or a new sung line inside the hold takes the cut, a little early, onto its own beat.
    for (let j = position; j < end; j += 1) {
      if (beats[j] - at >= MIN_CUT_MS && nearAccent(beats[j])) { end = j; break; }
    }
    if (end >= beats.length || beats[end] > durationMs - MIN_CUT_MS) break;
    levels.push(here);
    times.push(beats[end]);
    position = end + 1;
  }
  levels.push(level(times[times.length - 1], durationMs));
  return { times, levels };
}

/** With no beats heard, a steady 120 bpm stands in for them. */
const STAND_IN_BEAT_MS = 500;
/** The last piece is never shorter than this share of the window: a cut that would leave less is not made. */
const LAST_SHARE = 0.5;
/** A preset's seconds bend this far (a share of each end) to keep a cut on what it cuts on: the snare a little early is still the snare. */
const LOOSE_LOW = 0.75;
const LOOSE_HIGH = 1.25;

/**
 * Where the cuts fall under an edit preset (`edit-presets.ts`). A cut holds the preset's count of what it cuts on (two to four beats,
 * one snare, one bar: fewer where the music is hard), as long as that lands near its window in seconds; else it lands on what it cuts
 * on nearest the moment the music asks for, else on a beat, inside the window. A drop always takes the cut nearest it. The hard parts
 * (after the drop, or loud) use the preset's fast way of cutting.
 */
function presetCutTimes(music: DirectorMusic | null, rhythm: PresetRhythm, seed: number, durationMs: number) {
  const next = random(seed ^ 0x5bd1e995);
  const bend = driveBend(music?.drive);
  const measured = loudness(music?.energy ?? []);
  const level = (from: number, to: number) => measured(from, to) * bend.hardness;
  const inside = (list: readonly number[] | undefined) => (list ?? []).filter(ms => ms > 0 && ms < durationMs);
  let beats = inside(music?.beatsMs);
  if (!beats.length) beats = Array.from({ length: Math.floor(durationMs / STAND_IN_BEAT_MS) - 1 }, (_, i) => (i + 1) * STAND_IN_BEAT_MS);
  const heardBars = inside(music?.downbeatsMs);
  const heardSnares = inside(music?.snaresMs);
  const snares = heardSnares.length ? heardSnares : beats.filter((_, i) => i % 2 === 1);
  const candidates: Record<PresetRhythm['on'], number[]> = {
    beats,
    snares,
    hits: [...new Set([...inside(music?.hatsMs), ...snares])].sort((a, b) => a - b),
    bars: heardBars.length ? heardBars : beats.filter((_, i) => i % 4 === 0),
  };
  const drops = inside(music?.dropsMs);

  const times = [0];
  const levels: number[] = [];
  for (;;) {
    const at = times[times.length - 1];
    const here = level(at, at + 1500);
    const afterDrop = drops.some(drop => at >= drop - 50);
    const fastWay = rhythm.fast ?? (music?.drive !== undefined && music.drive >= HARD_DRIVE ? DRIVING_FAST : undefined);
    const fast = fastWay && bend.fast && (rhythm.fastAfterDrop ? (drops.length ? afterDrop : here >= HIGH) : here >= HIGH || (afterDrop && here >= LOW));
    const chosen = fast ? fastWay! : rhythm;
    // A slow song holds longer, up to the longest cut, but never shorter than the take itself holds (an acoustic take's long holds).
    const stretched = (ms: number, cap: number) => (bend.stretch > 1 ? Math.max(ms, Math.min(cap, ms * bend.stretch)) : Math.max(MIN_CUT_MS, ms * bend.stretch));
    // A fast way is already as quick as its cuts go: a driving song shortens only the steady holds.
    const way = bend.stretch === 1 || (fast && bend.stretch < 1) ? chosen : {
      ...chosen,
      minMs: stretched(chosen.minMs, MAX_CUT_MS),
      maxMs: stretched(chosen.maxMs, MAX_CUT_MS * 1.25),
      ...(chosen.every === undefined ? {} : { every: typeof chosen.every === 'number' ? Math.max(1, Math.round(chosen.every * bend.stretch)) : [Math.max(1, Math.round(chosen.every[0] * bend.stretch)), Math.max(1, Math.round(chosen.every[1] * bend.stretch))] as const }),
    };
    const low = at + way.minMs;
    const high = at + way.maxMs;
    const share = Math.min(1, Math.max(0, 0.85 * (1 - here) + 0.3 * (next() - 0.5)));
    const target = low + (high - low) * share;
    const nearest = (list: readonly number[], from: number, to: number) => list.filter(ms => ms >= from && ms <= to).sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
    const list = candidates[way.on];
    const looseLow = at + way.minMs * LOOSE_LOW;
    const looseHigh = at + way.maxMs * LOOSE_HIGH;
    let counted: number | undefined;
    if (way.every !== undefined) {
      const hold = typeof way.every === 'number' ? way.every : Math.round(way.every[1] - (way.every[1] - way.every[0]) * here);
      const first = list.findIndex(ms => ms > at + MIN_CUT_MS / 2);
      const pick = first >= 0 ? list[first + hold - 1] : undefined;
      if (pick !== undefined && pick >= looseLow && pick <= looseHigh) counted = pick;
    }
    const heard = counted ?? nearest(list, low, high) ?? nearest(list, looseLow, looseHigh) ?? nearest(beats, low, high);
    // Nothing left to cut on (the beats have stopped) and the end is within reach: the shot holds to it.
    if (heard === undefined && durationMs <= looseHigh) break;
    let cut = heard ?? target;
    // The drop takes the cut: one inside the hold, or one just after it (so the piece before is not a flash).
    const drop = drops.find(ms => ms >= at + MIN_CUT_MS && ms < cut + MIN_CUT_MS && ms <= looseHigh);
    if (drop !== undefined) cut = drop;
    cut = Math.round(cut);
    if (cut > durationMs - way.minMs * LAST_SHARE) break;
    levels.push(here);
    times.push(cut);
  }
  levels.push(level(times[times.length - 1], durationMs));
  return { times, levels };
}

/**
 * Where the song asks for a cut besides its beats: each stretch whose energy jumps or drops from the one before (a drop,
 * a break, a chorus coming in) and each sung line's first word. Sorted, each once, inside the clip.
 */
export function songAccents(
  segments: readonly { startMs: number; energyChange: number | null }[],
  words: readonly { startMs: number; endMs: number }[],
  downbeatsMs: readonly number[],
  durationMs: number,
): number[] {
  // The analysis marks sections on whole seconds; the bar that starts nearest is where the change is really heard.
  const onBar = (ms: number) => {
    const bar = downbeatsMs.reduce((best, d) => (Math.abs(d - ms) < Math.abs(best - ms) ? d : best), Number.POSITIVE_INFINITY);
    return Math.abs(bar - ms) <= SECTION_BAR_MS ? bar : ms;
  };
  const sections = segments.filter(segment => segment.energyChange !== null && Math.abs(segment.energyChange) >= SECTION_CHANGE).map(segment => onBar(segment.startMs));
  const lines = words.filter((word, i) => i === 0 || word.startMs - words[i - 1].endMs >= LINE_GAP_MS).map(word => word.startMs);
  return [...new Set([...sections, ...lines].map(Math.round))].filter(ms => ms > 0 && ms < durationMs).sort((a, b) => a - b);
}

/** A clip held for a sung line that names what it shows (`lyric-match.ts`): asset `asset` plays the cut on the line, from `atMs` to `endMs`. */
export type ReelPin = { atMs: number; endMs: number; asset: number };
/** A cut that starts this little before its line is still the line's. */
const PIN_EARLY_MS = 250;

/**
 * The cuts the pins take: for each, the first cut that starts on its line (a line's first word is a cut the Director looks for), else the
 * cut playing when the line starts. Never two neighbouring cuts, never the last (it loops back into the opening), only clips that play.
 */
export function pinnedCuts(times: readonly number[], assets: readonly ReelAsset[], pins: readonly ReelPin[]): Map<number, number> {
  const taken = new Map<number, number>();
  const used = new Set<number>();
  for (const pin of [...pins].sort((a, b) => a.atMs - b.atMs)) {
    const asset = assets[pin.asset];
    if (!asset || asset.kind !== 'clip' || !pieces(asset.shots).length || used.has(pin.asset)) continue;
    let k = times.findIndex(time => time >= pin.atMs - PIN_EARLY_MS && time < pin.endMs);
    if (k < 0) k = times.reduce((at, time, index) => (time <= pin.atMs ? index : at), 0);
    if (times.length > 2 && k === times.length - 1) continue;
    if (taken.has(k) || taken.has(k - 1) || taken.has(k + 1)) continue;
    taken.set(k, pin.asset);
    used.add(pin.asset);
  }
  return taken;
}

/** A Wild Card opens on the last this long of its clip (a meme), up to the cut of the edit nearest it, between these. */
export const OPENER_MS = 2000;
const OPENER_FROM_MS = 1500;
const OPENER_TO_MS = 2600;

/**
 * `rhythm`: an edit preset's way of cutting (`edit-presets.ts`), instead of the Director's own. `pins`: clips held for the lines that name
 * what they show (`pinnedCuts`); each plays only there, and the rest of the reel turns without them. `opener`: a clip that opens the
 * reel on its last moments (`withOpener`) and is never shown again in it; the edit goes on from the cut after it, with no loop back.
 * `oneTake`: the reel's first clip plays the whole card through, with no cut, from its first shot to its last and round again.
 * `noLoop`: a clip's piece never plays round again; its cut ends where the piece does and the next clip takes over (`endsWithPieces`).
 */
export function planReel(assets: readonly ReelAsset[], music: DirectorMusic | null, seed: number, durationMs: number, rhythm?: PresetRhythm, pins: readonly ReelPin[] = [],
  opener?: number, oneTake = false, noLoop = false): Segment[] {
  const planned = planCuts(assets, music, seed, durationMs, rhythm, pins, opener, oneTake);
  return noLoop && !oneTake ? endsWithPieces(planned, assets, seed) : planned;
}

function planCuts(assets: readonly ReelAsset[], music: DirectorMusic | null, seed: number, durationMs: number, rhythm: PresetRhythm | undefined, pins: readonly ReelPin[],
  opener: number | undefined, oneTake: boolean): Segment[] {
  const take = oneTake ? assets.findIndex(asset => asset.kind === 'clip' && asset.shots.length > 0) : -1;
  if (take >= 0) {
    const { shots } = assets[take] as Extract<ReelAsset, { kind: 'clip' }>;
    const first = Math.min(...shots.map(shot => shot[0]));
    const end = Math.max(...shots.map(shot => shot[1]));
    const startMs = first === 0 && end >= OPENING_SKIP_MS * 2 ? OPENING_SKIP_MS : first;
    return [{ atMs: 0, endMs: durationMs, asset: take, startMs, pieceEndMs: end, fromMs: startMs, zoom: [1, 1] }];
  }
  const lead = opener === undefined ? undefined : assets[opener];
  if (opener !== undefined && lead?.kind === 'clip' && pieces(lead.shots).length) {
    const rest = assets.map((asset, index): ReelAsset => (index === opener ? { kind: 'clip', shots: [] } : asset));
    return withOpener(cutReel(rest, music, seed, durationMs, rhythm, pins.filter(pin => pin.asset !== opener)), opener, lead.shots, durationMs);
  }
  const segments = cutReel(assets, music, seed, durationMs, rhythm, pins);
  loopBack(segments);
  return segments;
}

/**
 * The cuts with every clip's piece played once: a cut whose piece ends before it does ends there, and the rest of its time goes to the
 * next clip in turn (another than the one before, while the reel has two), on its shortest piece that fills it, else its longest.
 */
function endsWithPieces(planned: readonly Segment[], assets: readonly ReelAsset[], seed: number): Segment[] {
  const clips = assets.flatMap((asset, index) => (asset.kind === 'clip' && pieces(asset.shots).length ? [index] : []));
  let turn = Math.floor(random(seed + 7)() * Math.max(1, clips.length));
  const out: Segment[] = [];
  for (const segment of planned) {
    let now = segment;
    for (;;) {
      const left = now.pieceEndMs - now.fromMs;
      const length = now.endMs - now.atMs;
      const played = playedMs(now, length);
      if (now.pieceEndMs <= now.startMs || left <= 0 || played <= left + 1) {
        out.push(now);
        break;
      }
      const cut = now.atMs + left;
      out.push({ ...now, endMs: cut, ramp: false, slow: false });
      const others = clips.filter(index => index !== now.asset);
      const from = others.length ? others : clips;
      const asset = from[turn % from.length];
      turn += 1;
      const rest = segment.endMs - cut;
      const all = pieces((assets[asset] as Extract<ReelAsset, { kind: 'clip' }>).shots).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
      const [startMs, pieceEndMs] = [...all].reverse().find(piece => piece[1] - piece[0] >= rest) ?? all[0];
      now = { atMs: cut, endMs: segment.endMs, asset, startMs, pieceEndMs, fromMs: startMs, zoom: [1, 1] };
    }
  }
  return out;
}

/** The edit's cuts with `asset` playing the last moments of its clip from the start up to the cut nearest `OPENER_MS` (or the whole clip, when shorter); what played before that cut goes. */
function withOpener(planned: readonly Segment[], asset: number, shots: readonly Shot[], durationMs: number): Segment[] {
  const near = planned.map(segment => segment.atMs).filter(at => at >= OPENER_FROM_MS && at <= OPENER_TO_MS)
    .sort((a, b) => Math.abs(a - OPENER_MS) - Math.abs(b - OPENER_MS))[0];
  const clipStart = Math.min(...shots.map(shot => shot[0]));
  const clipEnd = Math.max(...shots.map(shot => shot[1]));
  // A meme shorter than its place plays once, whole, and the edit takes over where it ends: repeated, it looks broken.
  const cut = Math.min(durationMs, clipEnd - clipStart, near ?? OPENER_MS);
  const from = Math.max(clipStart, clipEnd - cut);
  const after = planned.filter(segment => segment.endMs > cut).map(segment => segment.atMs >= cut ? segment
    : { ...segment, atMs: cut, fromMs: segment.pieceEndMs > segment.startMs ? segment.fromMs + cut - segment.atMs : segment.fromMs });
  return [{ atMs: 0, endMs: cut, asset, startMs: from, pieceEndMs: clipEnd, fromMs: from, zoom: [1, 1] }, ...after];
}

/** The reel's cuts and what each plays, as `planReel` says, before any loop back. */
function cutReel(assets: readonly ReelAsset[], music: DirectorMusic | null, seed: number, durationMs: number, rhythm?: PresetRhythm, pins: readonly ReelPin[] = []): Segment[] {
  const playable = assets.map((asset, index) => ({ asset, index })).filter(({ asset }) => asset.kind === 'photo' || pieces(asset.shots).length > 0);
  if (!playable.length) return [];
  const next = random(seed);
  const { times } = rhythm ? presetCutTimes(music, rhythm, seed, durationMs) : cutTimes(music, seed, durationMs);

  const pinned = pins.length ? pinnedCuts(times, assets, pins) : new Map<number, number>();
  const held = new Set(pinned.values());
  const allClips = shuffled(playable.filter(({ asset }) => asset.kind === 'clip').map(({ index }) => index), next);
  const turning = allClips.filter(index => !held.has(index));
  const clips = turning.length ? turning : allClips;
  const photos = shuffled(playable.filter(({ asset }) => asset.kind === 'photo').map(({ index }) => index), next);
  const stills = allClips.length ? stillCuts(times, durationMs, Math.min(REEL_STILLS, photos.length)) : null;
  const cursor = { clip: 0, photo: 0 };
  const played = { clip: new Set<number>(), photo: new Set<number>() };
  // Each clip's pieces, shuffled once, and how far through them the edit has played.
  const playlist = new Map<number, { pieces: Shot[]; used: number }>();
  for (const index of allClips) {
    const asset = assets[index];
    if (asset.kind === 'clip') playlist.set(index, { pieces: shuffled(pieces(asset.shots), next), used: 0 });
  }

  const segments: Segment[] = [];
  let previous = -1;
  times.forEach((atMs, k) => {
    const endMs = times[k + 1] ?? durationMs;
    // Clips carry the reel, each in turn before any comes back; a still has its own few cuts (`stillCuts`), or every cut when there is no clip.
    const clip = pinned.has(k) || (stills ? !stills.has(k) : false);
    const pool = clip ? clips : photos;
    const kind = clip ? 'clip' : 'photo';
    let asset: number;
    if (pinned.has(k)) asset = pinned.get(k)!;
    else {
      const round = played[kind];
      if (round.size >= pool.length) round.clear();
      const places = Array.from({ length: pool.length }, (_, step) => (cursor[kind] + step) % pool.length)
        .filter(at => pool[at] !== previous || pool.length === 1);
      const free = places.filter(at => !round.has(pool[at]));
      const at = mixedPick(free.length ? free : places.slice(0, 1), places.filter(place => round.has(pool[place])), pool, assets, segments, k === 0);
      asset = pool[at];
      round.add(asset);
      cursor[kind] = at + 1;
    }
    previous = asset;

    const length = endMs - atMs;
    const picked = playlist.get(asset);
    if (picked) {
      // Prefer a piece long enough to fill the cut without looping, starting from where one of its shots starts.
      const { pieces: all } = picked;
      let choice = picked.used % all.length;
      for (let tried = 0; tried < all.length; tried += 1) {
        const candidate = all[(picked.used + tried) % all.length];
        if (candidate[1] - candidate[0] >= length) { choice = (picked.used + tried) % all.length; break; }
      }
      picked.used = choice + 1;
      const [startMs, pieceEndMs] = all[choice];
      const ramp = rhythm?.ramp && driveBend(music?.drive).ramp;
      segments.push({ atMs, endMs, asset, startMs, pieceEndMs, fromMs: startMs, zoom: [1, 1], ...(ramp ? { ramp: true } : rhythm?.slow && length >= SLOW_MIN_MS ? { slow: true } : {}) });
    } else {
      segments.push({ atMs, endMs, asset, startMs: 0, pieceEndMs: 0, fromMs: 0, zoom: k % 2 === 0 ? [1, 1.12] : [1.12, 1] });
    }
  });
  return segments;
}

/**
 * A split screen (Bento) of `count` tiles, each an edit of its own cut on the same beats as `segments` (the first tile). At each cut a tile
 * plays a piece the edit plays at another cut: not the picture another tile shows at that cut or the one before (a dissolve still shows it,
 * and one clip plays in one place at a time), and not the one the tile itself just showed, while the reel has pictures enough.
 */
export function splitReel(segments: readonly Segment[], count: number): Segment[][] {
  const n = segments.length;
  const lanes: Segment[][] = [segments.slice()];
  if (!n) return Array.from({ length: count }, () => []);
  const stride = Math.max(1, Math.floor(n / count));
  for (let lane = 1; lane < count; lane++) {
    const own: Segment[] = [];
    segments.forEach((cut, k) => {
      const now = new Set(lanes.map(other => other[k].asset));
      const before = new Set(k > 0 ? lanes.map(other => other[k - 1].asset) : []);
      const previous = own[k - 1]?.asset;
      const borrowed = Array.from({ length: n }, (_, t) => segments[(k + lane * stride + t) % n]);
      const rules = [
        (piece: Segment) => !now.has(piece.asset) && !before.has(piece.asset) && piece.asset !== previous,
        (piece: Segment) => !now.has(piece.asset) && piece.asset !== previous,
        (piece: Segment) => !now.has(piece.asset),
      ];
      const piece = rules.map(rule => borrowed.find(rule)).find(Boolean) ?? borrowed[0];
      own.push({ ...piece, atMs: cut.atMs, endMs: cut.endMs });
    });
    lanes.push(own);
  }
  return lanes;
}

/** Opening angles: a reel opens on the whole scene when it has one. */
const OPENING_ANGLES = new Set(['aerial', 'wide']);

/**
 * Of the free places in `pool` (in the order they come round), the first that mixes with the cuts before: not the subject just shown,
 * not the angle of the last two, and at the opening a wide or aerial one. Each rule gives way, the opening first, when no place keeps it.
 * Before the angle or the subject gives way, a place already played this round (`again`) may come back: the free ones play on later cuts.
 */
function mixedPick(free: readonly number[], again: readonly number[], pool: readonly number[], assets: readonly ReelAsset[], segments: readonly Segment[], opening: boolean): number {
  const last = segments.at(-1) ? assets[segments.at(-1)!.asset] : undefined;
  const before = segments.at(-2) ? assets[segments.at(-2)!.asset] : undefined;
  const sameSubject = (asset: ReelAsset) => Boolean(asset.subject && last?.subject === asset.subject);
  const thirdAngle = (asset: ReelAsset) => Boolean(asset.angle && last?.angle === asset.angle && before?.angle === asset.angle);
  const opens = (asset: ReelAsset) => !opening || OPENING_ANGLES.has(asset.angle ?? '');
  const rules = [
    (asset: ReelAsset) => opens(asset) && !sameSubject(asset) && !thirdAngle(asset),
    (asset: ReelAsset) => !sameSubject(asset) && !thirdAngle(asset),
    (asset: ReelAsset) => !sameSubject(asset),
  ];
  const tries: [readonly number[], (asset: ReelAsset) => boolean][] = [[free, rules[0]], [free, rules[1]], [again, rules[1]], [free, rules[2]], [again, rules[2]]];
  for (const [places, rule] of tries) {
    const found = places.find(at => rule(assets[pool[at]]));
    if (found !== undefined) return found;
  }
  return free[0];
}

/**
 * A seamless loop: the last cut plays the moments of the opening clip just before the opening starts (the opening moved later into its
 * piece to make room), so a feed that replays the video runs from its last frame straight into its first, with no seam to swipe on.
 * Left as it is where the opening is a still, its piece is too short, or the cut before the last already shows it.
 */
function loopBack(segments: Segment[]) {
  if (segments.length < 3) return;
  const open = segments[0];
  const end = segments[segments.length - 1];
  const lead = end.endMs - end.atMs;
  const openLength = open.ramp ? (open.endMs - open.atMs) * RAMP_FAST : playedMs(open, open.endMs - open.atMs);
  if (open.pieceEndMs - open.startMs < lead + openLength || segments[segments.length - 2].asset === open.asset) return;
  open.fromMs = open.startMs + lead;
  segments[segments.length - 1] = { atMs: end.atMs, endMs: end.endMs, asset: open.asset, startMs: open.startMs, pieceEndMs: open.pieceEndMs, fromMs: open.startMs, zoom: [1, 1] };
}

/**
 * Which cuts (by index) are stills: one in each of `count` equal stretches of the song, the cut starting nearest its middle, never the
 * first cut or the last (it loops back into the first: `loopBack`) and never next to another still. A short edit with few cuts takes fewer.
 */
export function stillCuts(times: readonly number[], durationMs: number, count: number): Set<number> {
  const taken = new Set<number>();
  const wanted = Math.min(count, Math.floor((times.length - 2) / 2));
  for (let i = 0; i < wanted; i++) {
    const middle = ((i + 0.5) * durationMs) / wanted;
    let best = -1;
    for (let k = 1; k < times.length - 1; k++) {
      if (taken.has(k) || taken.has(k - 1) || taken.has(k + 1)) continue;
      if (best < 0 || Math.abs(times[k] - middle) < Math.abs(times[best] - middle)) best = k;
    }
    if (best > 0) taken.add(best);
  }
  return taken;
}

/** The segment playing at `ms` of the song. */
export function segmentAt(segments: readonly Segment[], ms: number): Segment {
  let found = segments[0];
  for (const segment of segments) if (segment.atMs <= ms) found = segment;
  return found;
}

/**
 * A velocity edit: the clip plays `RAMP_FAST` times as fast for the first `RAMP_IN_MS` of a cut, then at speed. Never slower than real time:
 * a 30 fps clip slowed down has too few frames, and the picture hangs before every cut.
 */
export const RAMP_FAST = 2.2;
const RAMP_IN_MS = 220;

/** How long a velocity-edited cut `lengthMs` long snaps in fast. A short cut keeps the same shape, scaled down. */
const rampHead = (lengthMs: number) => RAMP_IN_MS * Math.min(1, lengthMs * 0.25 / RAMP_IN_MS);

/** How much of its clip a velocity-edited cut `lengthMs` long has played `t` ms in. */
export function rampedMs(t: number, lengthMs: number): number {
  const head = rampHead(lengthMs);
  return t < head ? t * RAMP_FAST : head * RAMP_FAST + (t - head);
}

/** How fast a velocity-edited cut `lengthMs` long plays its clip `t` ms in (1 is real time): the speed `rampedMs` moves at. */
export function rampRate(t: number, lengthMs: number): number {
  return t < rampHead(lengthMs) ? RAMP_FAST : 1;
}

/**
 * A slow-down edit: a cut of at least `SLOW_MIN_MS` plays at speed for its first half, then slows evenly to `SLOW_TO` of real time at the
 * cut. Below real time a clip has fewer frames than the edit shows, which this board's low frame rates and tape looks carry.
 */
const SLOW_MIN_MS = 900;
const SLOW_TO = 0.4;

/** How much of its clip a slow-down cut `lengthMs` long has played `t` ms in. */
export function slowedMs(t: number, lengthMs: number): number {
  const head = lengthMs / 2;
  if (t <= head) return t;
  const u = Math.min(t, lengthMs) - head;
  return head + u - ((1 - SLOW_TO) / 2) * (u * u) / (lengthMs - head) + Math.max(0, t - lengthMs) * SLOW_TO;
}

/** How fast a slow-down cut `lengthMs` long plays its clip `t` ms in. */
export function slowRate(t: number, lengthMs: number): number {
  const head = lengthMs / 2;
  return t <= head ? 1 : 1 - (1 - SLOW_TO) * Math.min(1, (t - head) / (lengthMs - head));
}

/** How much of its clip a segment has played `t` ms into it. */
function playedMs(segment: Segment, t: number): number {
  const length = Math.max(1, segment.endMs - segment.atMs);
  return segment.ramp ? rampedMs(t, length) : segment.slow ? slowedMs(t, length) : t;
}

/** How fast a segment plays its clip at `ms` of the song, so a playing video can be run at that speed instead of being sought. */
export function clipRateAt(segment: Segment, ms: number): number {
  const length = Math.max(1, segment.endMs - segment.atMs);
  return segment.ramp ? rampRate(ms - segment.atMs, length) : segment.slow ? slowRate(ms - segment.atMs, length) : 1;
}

/** Where in its clip a segment plays at `ms` of the song. A piece shorter than its cut loops. */
export function clipMsAt(segment: Segment, ms: number): number {
  const length = Math.max(1, segment.pieceEndMs - segment.startMs);
  const played = playedMs(segment, ms - segment.atMs);
  return segment.startMs + ((segment.fromMs - segment.startMs + played) % length);
}
