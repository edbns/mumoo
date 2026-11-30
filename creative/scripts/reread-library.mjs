/**
 * Looks at every ready library item again with the prepare worker's current models (its looks, tags, board odds, likeness and the
 * reader's sentence, subject and camera angle), and writes what they say as a new upload's would be (`saveDescribed`: a subject or angle
 * the admin set is kept).
 *   node --env-file=.env.local scripts/reread-library.mjs             how many items would be read, nothing read
 *   node --env-file=.env.local scripts/reread-library.mjs --make [N]  reads them (at most N, newest first), then writes them
 * Needs the Modal command line (python3 -m modal) signed in to the staging workspace.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveDescribed } from '../netlify/lib/library.mjs';
import { db } from '../netlify/lib/person.mjs';
import { signedDownload } from '../netlify/lib/storage.mjs';

/** Long enough for the whole run (the reader takes a few seconds an item): the worker reads through these links. */
const LINK_SECONDS = 4 * 60 * 60;
const make = process.argv.includes('--make');
const most = Number(process.argv[process.argv.indexOf('--make') + 1]) || Infinity;

const sql = db();
const rows = await sql`select id, kind from library_items where arrived and ready and problem is null order by created_at desc`;
console.log(`${rows.length} items can be read`);
if (!make || rows.length === 0) process.exit(0);

const chosen = rows.slice(0, most);
const jobs = await Promise.all(chosen.map(async ({ id, kind }) => ({ id, source: await signedDownload(kind === 'photo' ? `library/${id}` : `library/${id}.mp4`, null, LINK_SECONDS) })));
const dir = mkdtempSync(join(tmpdir(), 'mumoo-reread-'));
try {
  writeFileSync(join(dir, 'jobs.json'), JSON.stringify(jobs));
  const worker = fileURLToPath(new URL('../../audio-intelligence/modal_prepare_media_staging.py', import.meta.url));
  const run = spawnSync('python3', ['-m', 'modal', 'run', '-e', 'mumoo-staging', `${worker}::describes`, '--jobs', join(dir, 'jobs.json'), '--results', join(dir, 'results.json')], { stdio: 'inherit' });
  if (run.status !== 0) throw new Error('The worker run failed.');
  const results = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
  const read = Object.entries(results).filter(([, said]) => said && typeof said === 'object');
  for (const [id, said] of read) await saveDescribed(id, said);
  console.log(`${read.length} of ${chosen.length} written`);
  for (const [id, said] of Object.entries(results)) if (!said || typeof said !== 'object') console.log(`  ${id}: ${said ?? 'nothing said'}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
