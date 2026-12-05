/**
 * A Director's reel is edited in the cloud from several library pictures. The browser names them (library ids, in the order the card
 * opens on them) and nothing else: the links, the kinds and the shots of the clips are read here, from the library, so no picture,
 * link or shot list ever comes from the page.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const REEL_MIN = 2;
export const REEL_MAX = 12;

/** Our photography (with a live look), a video treatment and Riso (whole-frame) draw a reel; it replaces every other picture of the card. */
export function reelIds(opts) {
  const reel = opts?.reel;
  if (opts?.oneTake !== undefined && (opts.oneTake !== true || !Array.isArray(reel) || reel.length !== 1 || opts.reelPins !== undefined || opts.reelOpener !== undefined)) return { refused: 'Invalid video settings.' };
  if (!Array.isArray(reel) || reel.length < (opts.oneTake ? 1 : REEL_MIN) || reel.length > REEL_MAX) return { refused: 'A reel needs between two and twelve pictures.' };
  if (!['filter', 'riso', 'treatment', 'window'].includes(opts.style)) return { refused: 'A reel is kept for a different style.' };
  if (['plateId', 'effectId', 'photoUrl', 'cutoutUrl', 'motionUrl'].some((key) => opts[key] !== undefined)) return { refused: 'A reel is the card’s only picture.' };
  const ids = reel.map((entry) => entry?.id);
  if (!ids.every((id) => typeof id === 'string' && UUID.test(id)) || new Set(ids).size !== ids.length) return { refused: 'Invalid picture.' };
  if (opts.reelPins !== undefined && !pinsFit(opts.reelPins, reel.length)) return { refused: 'Invalid video settings.' };
  if (opts.reelOpener !== undefined && !(Number.isInteger(opts.reelOpener) && opts.reelOpener >= 0 && opts.reelOpener < reel.length)) return { refused: 'Invalid video settings.' };
  return { ids };
}

/** The most clips a reel holds under its lines (two in 15 seconds, for the longest song a card is cut to). */
const PINS_MOST = 6;
const pinsFit = (pins, length) => Array.isArray(pins) && pins.length <= PINS_MOST && pins.every((pin) =>
  Number.isFinite(pin?.atMs) && Number.isFinite(pin?.endMs) && pin.atMs >= 0 && pin.endMs >= pin.atMs && pin.endMs <= 120_000
  && Number.isInteger(pin.asset) && pin.asset >= 0 && pin.asset < length);

/** The reel as the worker takes it: `[{ kind, url, shots?, subject?, angle? }]`, from what the library returned for each id. */
export function reelFrom(found) {
  return found.map(({ kind, url, shots, subject, angle }) => ({ kind, url, ...(shots ? { shots } : {}), ...(subject ? { subject } : {}), ...(angle ? { angle } : {}) }));
}
