/**
 * The library pictures this browser was shown on cards lately, newest last, so the next creatives start with ones the person has
 * not seen. Ids only, kept in the browser; nothing about them leaves it.
 */
const KEY = 'mumoo-seen-library';
/** More than the whole library: a person goes round every picture before seeing one again (ids only, about 40 bytes each). */
const KEEP = 3000;

function read(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** How recently each picture was shown: 1 for the newest, towards 0 for the oldest still remembered. */
export function seenLibrary(): Map<string, number> {
  const list = read();
  return new Map(list.map((id, at) => [id, (at + 1) / list.length]));
}

/**
 * The pictures of one deal are remembered in a random order: in shelf order, those of the first templates would always count as seen
 * longest ago, come first next time and land on the first templates again.
 */
export function rememberSeen(ids: readonly string[]) {
  if (!ids.length) return;
  const fresh = new Set(shuffled([...new Set(ids)]));
  const list = [...read().filter(id => !fresh.has(id)), ...fresh].slice(-KEEP);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: the next deal simply knows less */ }
}

const MEMES_KEY = 'mumoo-seen-memes';
/** Every meme a Wild Card can open on, and more: a person goes round them all before one comes back. */
const MEMES_KEEP = 600;

/** The memes Wild Cards opened on in this browser, as `seenLibrary` tells pictures. */
export function seenMemes(): Map<string, number> {
  let list: string[] = [];
  try {
    const stored = JSON.parse(localStorage.getItem(MEMES_KEY) ?? '[]');
    list = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch { /* nothing remembered */ }
  return new Map(list.map((id, at) => [id, (at + 1) / list.length]));
}

export function rememberMeme(id: string) {
  const list = [...[...seenMemes().keys()].filter(other => other !== id), id].slice(-MEMES_KEEP);
  try { localStorage.setItem(MEMES_KEY, JSON.stringify(list)); } catch { /* private mode: the next Wild Card simply knows less */ }
}

function shuffled<T>(list: T[]): T[] {
  const draws = new Uint32Array(list.length);
  crypto.getRandomValues(draws);
  for (let at = list.length - 1; at > 0; at--) {
    const other = draws[at] % (at + 1);
    [list[at], list[other]] = [list[other], list[at]];
  }
  return list;
}

/** A seed of its own for each time a person makes creatives: the same song never deals the same reels twice, or to two people. */
export function dealSeed(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
