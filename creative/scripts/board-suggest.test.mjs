import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BOARDS } from '../netlify/lib/boards.mjs';
import { ALSO, NEAREST, SUGGEST, alsoFits, learnedShares, neighbours, suggestBoards } from '../netlify/lib/board-suggest.mjs';
import { described } from '../netlify/lib/library.mjs';

/** A unit-length likeness pointing mostly along `axis` (with a little of `lean`), in 8 numbers. */
const like = (axis, lean = axis, mix = 0) => {
  const vector = Array(8).fill(0);
  vector[axis] += 1 - mix;
  vector[lean] += mix;
  const length = Math.hypot(...vector);
  return vector.map(value => value / length);
};
/** `count` filed items on `boards`, all looking alike along `axis`. */
const filedOn = (boards, axis, count, from = 0) => Array.from({ length: count }, (_, at) => ({ id: `f${from + at}`, embedding: like(axis, (axis + 1) % 8, 0.05 * (at % 3)), boards }));
const many = [...filedOn(['sunset-coast'], 0, 25), ...filedOn(['rave-warehouse'], 1, 25, 100)];

test('the worker is asked about exactly the boards the site has', () => {
  const worker = readFileSync(new URL('../../audio-intelligence/modal_prepare_media_staging.py', import.meta.url), 'utf8');
  const block = worker.match(/^BOARD_SCENES = \{([\s\S]*?)^\}/m)[1];
  assert.deepEqual([...block.matchAll(/^ {4}"([a-z-]+)": \(/gm)].map(match => match[1]), BOARDS);
});

test('the filed items most like it vote, the closest the most', () => {
  const shares = learnedShares(like(0), many);
  assert.ok(shares['sunset-coast'] > 0.99, 'all its nearest are on Sunset & Coast');
  const between = learnedShares(like(0, 1, 0.45), many);
  assert.ok(between['sunset-coast'] > (between['rave-warehouse'] ?? 0), 'leaning toward the beach, the beach leads');
  const festival = learnedShares(like(1, 0, 0.3), many);
  assert.ok(festival['rave-warehouse'] > (festival['sunset-coast'] ?? 0), 'leaning toward the festival, the festival leads');
  assert.equal(learnedShares(like(0), []).constructor, Object);
});

test('SigLIP and the admin\'s own filing agree: a sure suggestion', () => {
  const item = { id: 'n', embedding: like(0), board_odds: { 'sunset-coast': 0.8 } };
  assert.deepEqual(suggestBoards(item, many), { boards: ['sunset-coast'], sure: true });
});

test('the admin\'s taste leads once they have filed enough; split look-alikes are not sure', () => {
  const item = { id: 'n', embedding: like(1), board_odds: { 'street-concrete': 0.9 } };
  assert.deepEqual(suggestBoards(item, many), { boards: ['rave-warehouse'], sure: true }, 'twenty-five filed festival clips outweigh SigLIP');
  const split = [...many, ...Array.from({ length: 6 }, (_, at) => ({ id: `s${at}`, embedding: like(7), boards: [at % 2 ? 'live-raw' : 'pop-studio'] }))];
  assert.equal(suggestBoards({ id: 'n', embedding: like(7), board_odds: {} }, split).sure, false, 'its look-alikes split between two boards');
});

test('before there is enough filing, SigLIP decides, and is sure when it sees that board most', () => {
  const item = { id: 'n', embedding: like(5), board_odds: { 'horizon-soul': 0.6, 'sunset-coast': 0.2 } };
  assert.deepEqual(suggestBoards(item, filedOn(['rave-warehouse'], 1, 3)), { boards: ['horizon-soul'], sure: true });
  assert.equal(suggestBoards(item, filedOn(['sunset-coast'], 5, 10)).sure, false, 'ten look-alikes on another board outweigh it');
});

test('a second board only when the filing holds it nearly as strongly; nothing to go on is no suggestion', () => {
  const two = [...many, ...Array.from({ length: 4 }, (_, at) => ({ id: `t${at}`, embedding: like(6), boards: [at % 2 ? 'night-neon' : 'horizon-soul'] }))];
  assert.deepEqual(suggestBoards({ id: 'n', embedding: like(6), board_odds: {} }, two).boards.sort(), ['horizon-soul', 'night-neon']);
  assert.deepEqual(suggestBoards({ id: 'n', embedding: like(6), board_odds: { 'horizon-soul': 0.6, 'night-neon': 0.5 } }, []).boards, ['horizon-soul'],
    'SigLIP alone does not add a second board');
  assert.equal(suggestBoards({ id: 'n', embedding: null, board_odds: null }, many), null);
  assert.equal(suggestBoards({ id: 'f0', ...many[0], board_odds: {} }, many).boards[0], 'sunset-coast', 'an item is not its own neighbour, its look-alikes still vote');
  assert.ok(SUGGEST.fullyLearned > 0);
});

test('a filed item also fits the boards SigLIP sees and its look-alikes hold, best seen first, never its own or one turned down', () => {
  const answered = [
    ...filedOn(['rave-warehouse', 'live-raw'], 1, 3).map(item => ({ ...item, notBoards: [] })),
    ...filedOn(['rave-warehouse', 'street-concrete'], 1, 2, 10).map(item => ({ ...item, notBoards: [] })),
  ];
  const item = {
    id: 'n', embedding: like(1), boards: ['rave-warehouse'], not_boards: ['pop-studio'],
    board_odds: { 'rave-warehouse': 1, 'street-concrete': 0.6, 'live-raw': 0.9, 'night-neon': 0.9, 'pop-studio': 0.8, 'sunset-coast': ALSO.seen - 0.01 },
  };
  assert.deepEqual(alsoFits(item, answered), ['live-raw', 'street-concrete'], 'not Night Drive (no look-alike on it), Pop & Studio (turned down) or Sunset & Coast (barely seen)');
  assert.deepEqual(alsoFits(item, []), []);
});

test('each item\'s nearest are worked out once, the same as comparing it with every other, and a new item joins its look-alikes\' lists', () => {
  const random = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const next = random(7);
  const unit = () => { const vector = Array.from({ length: 8 }, () => next() - 0.5); const length = Math.hypot(...vector); return vector.map(value => value / length); };
  const items = Array.from({ length: NEAREST + 30 }, (_, at) => ({ id: `n${String(at).padStart(3, '0')}`, embedding: unit() }));
  const dot = (a, b) => a.reduce((sum, value, at) => sum + value * b[at], 0);
  const brute = (item, all) => all.filter(other => other.id !== item.id).sort((a, b) => dot(item.embedding, b.embedding) - dot(item.embedding, a.embedding)).slice(0, NEAREST).map(other => other.id);
  const near = neighbours(items);
  for (const item of items) assert.deepEqual(near.get(item.id), brute(item, items), item.id);
  const twin = { id: 'twin', embedding: items[3].embedding.map((value, at) => value + (at === 0 ? 0.001 : 0)) };
  const grown = neighbours([...items, twin]);
  assert.equal(grown.get(items[3].id)[0], 'twin');
  assert.deepEqual(grown.get('twin'), brute(twin, [...items, twin]));
  assert.ok(!neighbours(items.slice(1)).get(items[3].id).includes(items[0].id), 'a removed item leaves the lists');
});

test('a board the admin keeps putting look-alikes on is offered even when SigLIP does not see its description', () => {
  const item = { id: 's', embedding: like(5), boards: ['night-neon'], board_odds: { 'night-neon': 0.8 } };
  const sad = filedOn(['night-neon', 'sad-melancholy'], 5, 4, 300).map(other => ({ ...other, notBoards: [] }));
  assert.deepEqual(alsoFits(item, sad), ['sad-melancholy'], 'Sad, from the admin\'s filing alone');
  const few = [...sad.slice(0, 1), ...filedOn(['night-neon'], 5, 4, 400).map(other => ({ ...other, notBoards: [] }))];
  assert.ok(learnedShares(item.embedding, few)['sad-melancholy'] < ALSO.learned);
  assert.deepEqual(alsoFits(item, few), [], 'one look-alike of five on Sad is not enough on its own');
});

test('turning a board down for an item stops it being offered for close look-alikes, not for different ones', () => {
  const item = { id: 'n', embedding: like(1), boards: ['rave-warehouse'], board_odds: { 'street-concrete': 0.9 } };
  const on = { id: 'o', embedding: like(1, 3, 0.2), boards: ['street-concrete'], notBoards: [] };
  const twin = { id: 't', embedding: like(1, 2, 0.05), boards: ['rave-warehouse'], notBoards: ['street-concrete'] };
  const far = { id: 'f', embedding: like(4), boards: ['rave-warehouse'], notBoards: ['street-concrete'] };
  assert.deepEqual(alsoFits(item, [on, twin]), []);
  assert.deepEqual(alsoFits(item, [on, far]), ['street-concrete']);
  assert.deepEqual(alsoFits(item, [on, twin, { id: 'y1', embedding: like(1), boards: ['street-concrete'], notBoards: [] }]), ['street-concrete'], 'a closer look-alike put on the board outweighs it');
});

test('only what we asked the worker for is kept', () => {
  const kept = described({
    looks: { cars: 1 }, seen: ['car', 'Not A Tag!'], boards: { 'night-neon': 0.7, nightclub: 1, 'rave-warehouse': 3 },
    embedding: like(2).concat(Array(120).fill(0)),
    reading: { description: `  ${'a'.repeat(300)}`, subject: 'vehicles', angle: 'aerial', sure: 'yes', agrees: false, boards: ['night-neon'] },
  });
  assert.deepEqual(kept.reading, { description: 'a'.repeat(200), subject: 'vehicles', angle: 'aerial', sure: false, agrees: false }, 'no boards from the reader');
  assert.deepEqual(described({ reading: { description: 'A car.', subject: 'motorbikes', angle: 'drone', sure: true } }).reading,
    { description: 'A car.', subject: null, angle: null, sure: false, agrees: null });
  assert.deepEqual(kept.seen, ['car']);
  assert.deepEqual(kept.boardOdds, { 'night-neon': 0.7, 'rave-warehouse': 1 });
  assert.equal(kept.embedding.length, 128);
  assert.equal(described({ embedding: [1, 2], reading: { subject: 'nightclub' } }).embedding, null);
  assert.equal(described({ reading: { subject: 'nightclub' } }).reading, null);
});

test('the site, the server and the worker name the same subjects and angles', async () => {
  const { SUBJECTS, ANGLES } = await import('../netlify/lib/subjects.mjs');
  const site = readFileSync(new URL('../src/subjects.ts', import.meta.url), 'utf8');
  const listed = (name) => [...site.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\]`))[1].matchAll(/'([a-z_-]+)'/g)].map(match => match[1]);
  assert.deepEqual(listed('SUBJECTS'), SUBJECTS);
  assert.deepEqual(listed('ANGLES'), ANGLES);
  const worker = readFileSync(new URL('../../audio-intelligence/modal_prepare_media_staging.py', import.meta.url), 'utf8');
  const block = worker.match(/^SUBJECT_SCENES = \{([\s\S]*?)^\}/m)[1];
  assert.deepEqual([...block.matchAll(/^ {4}"([a-z_]+)": \[/gm)].map(match => match[1]), SUBJECTS);
  assert.deepEqual(JSON.parse(worker.match(/^ANGLES = (\[.*\])$/m)[1]), ANGLES);
});
