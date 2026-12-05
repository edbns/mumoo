import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
const pack = await server.ssrLoadModule('/src/creatives-pack.ts');
const boards = await server.ssrLoadModule('/src/boards.ts');
await server.close();

const ids = rows => rows.map(row => row.id);
const song = (genre, subGenre, style) => ({
  version: 1,
  clip: { sourceSha256: 'b'.repeat(64), offsetMs: 0, durationMs: 15000 },
  musicAnalysis: { status: 'idle' },
  creator: { primaryGenre: { value: genre, source: 'creator' }, subGenre: { value: subGenre, source: 'creator' }, ...(style ? { style: { name: style } } : {}) },
});

test('every board that deals a song has its list, naming only templates of the shelf', () => {
  const dealt = boards.BOARDS.filter(board => !board.apart).map(board => board.id).sort();
  assert.deepEqual(Object.keys(pack.BOARD_LEAVES_OUT).sort(), dealt);
  for (const [board, rows] of Object.entries(pack.BOARD_LEAVES_OUT)) {
    for (const row of rows) assert.ok(pack.SHELF_ROWS.some(def => def.id === row), `${board}: ${row}`);
  }
});

test('a song gets the templates of its sound\'s board, and never the ones it leaves out', () => {
  const amapiano = pack.shelfBoard(song('African Music', 'Amapiano', 'Amapiano'));
  assert.equal(amapiano, 'sunset-coast');
  const sunset = ids(pack.rowsFor(false, null, amapiano));
  for (const row of ['broken', 'ascii', 'halftone', 'thermal', 'screenshot']) assert.ok(!sunset.includes(row), row);
  for (const row of ['typewriter', 'double', 'stutter', 'silhouette']) assert.ok(sunset.includes(row), row);
  assert.equal(pack.shelfBoard(song('Electronic & Dance', 'Techno', 'techno')), 'rave-warehouse');
  assert.ok(ids(pack.rowsFor(false, null, 'rave-warehouse')).includes('broken'));
  assert.equal(pack.shelfBoard(song('Pop', 'General Pop', 'K-pop')), 'pop-studio');
  assert.ok(!ids(pack.rowsFor(false, null, 'pop-studio')).includes('stutter'));
  // A song no board fits, and a board with no list, keep every template.
  assert.deepEqual(ids(pack.rowsFor(false, null, null)), ids(pack.SHELF_ROWS.filter(def => !def.boards)), 'but one board\'s own');
});

test('every board keeps at least a full page of templates, with or without words and with a picture of their own', () => {
  for (const board of Object.keys(pack.BOARD_LEAVES_OUT)) {
    for (const noLyrics of [false, true]) for (const own of [null, 'photo', 'motion']) {
      assert.ok(pack.rowsFor(noLyrics, own, board).length >= 8, `${board} ${noLyrics} ${own}`);
    }
  }
});
