import { BOARDS } from './boards.mjs';

/**
 * The board our models suggest for a library item the admin has not filed yet. Two voices:
 *   seen     how much SigLIP sees each board's scene in it (0..1), at half weight.
 *   learned  the boards of the filed items it looks most like (their embeddings): the admin's own taste. It counts more as the admin
 *            files more, and leads once they have filed `fullyLearned` items.
 * The reader only describes what is in it (its subject and camera angle); it no longer names boards, since board words in its question
 * made it see them. A suggestion is sure when the filed look-alikes give its board `sureShare` or more of their likeness (or, before
 * there are enough of them, SigLIP sees that board most). The admin always decides: a suggestion is only filed when they file it.
 */
// Measured on the admin's 1,601 filed items, each hidden in turn: 1,470 suggested right; of the 1,307 sure ones 1,252 right (96%).
export const SUGGEST = { nearest: 5, sharpness: 0.05, fullyLearned: 40, learnedWeight: 2.5, seenWeight: 0.5, second: 0.75, sureShare: 0.8 };

const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/**
 * Each item's `NEAREST` most alike items, by id, most first. A listing hands an item's suggestions only these: an embedding never
 * changes, so they are worked out once per item while the function stays warm (comparing every item with every other at each listing
 * took most of a minute), and the five nearest filed, or three nearest answered, are all but always among them.
 */
export const NEAREST = 48;
const nearest = new Map();

/** `items` (`{ id, embedding }`) each with the ids of its `NEAREST` most alike others; items new since the last call are compared once. */
export function neighbours(items) {
  const known = new Map(items.filter(item => item.embedding?.length).map(item => [item.id, item.embedding]));
  for (const id of nearest.keys()) if (!known.has(id)) nearest.delete(id);
  const ids = [...known.keys()];
  const fresh = ids.flatMap((id, at) => (nearest.has(id) ? [] : [at]));
  if (fresh.length) {
    const size = known.get(ids[fresh[0]]).length;
    const flat = new Float32Array(ids.length * size);
    const lists = ids.map(id => nearest.get(id) ?? []);
    const floor = lists.map(list => (list.length === NEAREST ? list[NEAREST - 1].like : -Infinity));
    ids.forEach((id, at) => { const embedding = known.get(id); if (embedding.length === size) flat.set(embedding, at * size); else floor[at] = Infinity; });
    const add = (at, id, like) => {
      const list = lists[at];
      let place = list.length;
      while (place > 0 && list[place - 1].like < like) place--;
      list.splice(place, 0, { id, like });
      if (list.length > NEAREST) list.pop();
      if (list.length === NEAREST) floor[at] = list[NEAREST - 1].like;
    };
    const isFresh = new Uint8Array(ids.length);
    for (const at of fresh) isFresh[at] = 1;
    for (const at of fresh) {
      if (floor[at] === Infinity) continue;
      const from = at * size;
      for (let other = 0; other < ids.length; other++) {
        if (other === at || (isFresh[other] && other < at) || floor[other] === Infinity) continue;
        const to = other * size;
        let like = 0;
        for (let k = 0; k < size; k++) like += flat[from + k] * flat[to + k];
        if (like > floor[at]) add(at, ids[other], like);
        if (like > floor[other]) add(other, ids[at], like);
      }
    }
    ids.forEach((id, at) => nearest.set(id, lists[at]));
  }
  return new Map(ids.map(id => [id, nearest.get(id).filter(entry => known.has(entry.id)).map(entry => entry.id)]));
}

/** The `count` entries most alike, most first, ties in their order: what sorting them all and keeping the first `count` gives. */
function mostAlike(entries, count) {
  const best = [];
  for (const entry of entries) {
    if (best.length === count && entry.like <= best[count - 1].like) continue;
    let at = best.length;
    while (at > 0 && best[at - 1].like < entry.like) at--;
    best.splice(at, 0, entry);
    if (best.length > count) best.pop();
  }
  return best;
}

/**
 * How alike `item` is to each of `others`, worked out once: an item's suggestion asks it of the same look-alikes several times, and
 * the whole library listing asks it of every item against every other.
 */
function likenessTo(item, others) {
  const known = new Map(others.map(other => [other.id, dot(item.embedding, other.embedding)]));
  return other => known.get(other.id) ?? dot(item.embedding, other.embedding);
}

/** Of the `nearest` filed items most like this one, each board's share of their likeness (the closest count most). */
export function learnedShares(embedding, filed, like = other => dot(embedding, other.embedding)) {
  const near = mostAlike(filed.map(other => ({ boards: other.boards, like: like(other) })), SUGGEST.nearest);
  if (!near.length) return {};
  const weights = near.map(entry => Math.exp((entry.like - near[0].like) / SUGGEST.sharpness));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const shares = {};
  near.forEach((entry, at) => { for (const board of entry.boards) shares[board] = (shares[board] ?? 0) + weights[at] / total; });
  return shares;
}

const lookAlikes = (item, filed) => (item.embedding?.length
  ? filed.filter(other => other.id !== item.id && other.embedding?.length === item.embedding.length && other.boards.length) : []);

/**
 * `{ boards, sure }` for `item` (`embedding`, `board_odds` as stored), against `filed` (`{ id, embedding, boards }` of the items the admin
 * filed, or the nearest of them, with `filedCount` how many there are): one board, or two when the filing names the second nearly as
 * strongly. Null while there is nothing to go on yet.
 */
export function suggestBoards(item, filed, filedCount) {
  const seen = item.board_odds ?? {};
  if (!item.embedding?.length && !Object.keys(seen).length) return null;
  const others = lookAlikes(item, filed);
  const shares = others.length ? learnedShares(item.embedding, others) : {};
  const learned = Math.min(1, (others.length && (filedCount ?? others.length)) / SUGGEST.fullyLearned) * SUGGEST.learnedWeight;
  const scored = BOARDS
    .map(board => ({ board, score: SUGGEST.seenWeight * (seen[board] ?? 0) + learned * (shares[board] ?? 0) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const [best, next] = scored;
  const second = next && next.score >= SUGGEST.second * best.score && (shares[next.board] ?? 0) >= 0.3;
  const mostSeen = BOARDS.reduce((top, board) => ((seen[board] ?? 0) > (seen[top] ?? 0) ? board : top), BOARDS[0]);
  const sure = learned >= SUGGEST.learnedWeight / 2 ? (shares[best.board] ?? 0) >= SUGGEST.sureShare : mostSeen === best.board;
  return { boards: second ? [best.board, next.board] : [best.board], sure };
}

/**
 * The filed look-alikes must hold `learned` of their likeness on the board (the admin's taste, whatever the board's description says),
 * or SigLIP must see the board's scene at `seen` or more and the look-alikes hold `shared` on it. The admin's answers on look-alikes then
 * decide: of the `nearest` items at least `alike` like it that were put on that board or turned down for it,
 * the turned-down ones' share of their likeness must stay under `refused` (the same sharpness as the suggestions).
 */
// On the admin's 2,994 filed items, each of the 1,297 boards of the 615 on two or more hidden in turn, it offers back 930 (SigLIP's
// scenes alone: 709, none of Sad's 83 or Reserve's 50); 363 of the 2,379 items on one board get an offer.
export const ALSO = { learned: 0.5, seen: 0.4, shared: 0.1, nearest: 3, alike: 0.85, refused: 0.5 };

/**
 * The boards a filed item would also fit, most held by its look-alikes first: held by them (or seen by SigLIP and held a little), and
 * neither on the item nor turned down for it. `answered` is `{ id, embedding, boards, notBoards }` of the items, so look-alikes the admin turned down for a board stop
 * it being offered.
 */
export function alsoFits(item, answered) {
  const seen = item.board_odds ?? {};
  const on = new Set([...(item.boards ?? []), ...(item.not_boards ?? [])]);
  const others = lookAlikes(item, answered);
  if (!others.length) return [];
  const like = likenessTo(item, others);
  const shares = learnedShares(item.embedding, others, like);
  const share = board => shares[board] ?? 0;
  return BOARDS
    .filter(board => !on.has(board) && (share(board) >= ALSO.learned || ((seen[board] ?? 0) >= ALSO.seen && share(board) >= ALSO.shared)))
    .filter(board => refusedShare(item, board, answered, like) < ALSO.refused)
    .sort((a, b) => share(b) - share(a));
}

/** Of the look-alikes the admin put on `board` or turned down for it, the turned-down ones' share of their likeness. */
function refusedShare(item, board, answered, like = other => dot(item.embedding, other.embedding)) {
  if (!item.embedding?.length) return 0;
  const near = mostAlike(answered
    .filter(other => other.id !== item.id && other.embedding?.length === item.embedding.length && (other.boards.includes(board) || other.notBoards.includes(board)))
    .map(other => ({ refused: other.notBoards.includes(board), like: like(other) }))
    .filter(entry => entry.like >= ALSO.alike), ALSO.nearest);
  if (!near.length) return 0;
  const weights = near.map(entry => Math.exp((entry.like - near[0].like) / SUGGEST.sharpness));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return near.reduce((sum, entry, at) => sum + (entry.refused ? weights[at] : 0), 0) / total;
}
