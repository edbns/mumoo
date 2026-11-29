/**
 * Measures how much every prepared library clip that has no motion score moves (prepare-media's `motion_from`), on our prepare worker.
 *   node --env-file=.env.local scripts/measure-motion.mjs             how many clips are waiting, nothing measured
 *   node --env-file=.env.local scripts/measure-motion.mjs --make [N]  measures them (at most N), then writes the scores in the database
 * Needs the Modal command line (python3 -m modal) signed in to the staging workspace.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../netlify/lib/person.mjs';
import { signedDownload } from '../netlify/lib/storage.mjs';

/** Long enough for the whole run: the worker reads through these links. */
const LINK_SECONDS = 3 * 60 * 60;
const make = process.argv.includes('--make');
const most = Number(process.argv[process.argv.indexOf('--make') + 1]) || Infinity;

const sql = db();
const rows = await sql`select id from library_items where kind <> 'photo' and ready and motion is null order by created_at desc`;
console.log(`${rows.length} clips have no motion score`);
if (!make || rows.length === 0) process.exit(0);

const chosen = rows.slice(0, most);
const jobs = await Promise.all(chosen.map(async ({ id }) => ({ id, source: await signedDownload(`library/${id}.mp4`, null, LINK_SECONDS) })));
const dir = mkdtempSync(join(tmpdir(), 'mumoo-motion-'));
try {
  writeFileSync(join(dir, 'jobs.json'), JSON.stringify(jobs));
  const worker = fileURLToPath(new URL('../../audio-intelligence/modal_prepare_media_staging.py', import.meta.url));
  const run = spawnSync('python3', ['-m', 'modal', 'run', '-e', 'mumoo-staging', `${worker}::motions`, '--jobs', join(dir, 'jobs.json'), '--results', join(dir, 'results.json')], { stdio: 'inherit' });
  if (run.status !== 0) throw new Error('The worker run failed.');
  const results = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
  const measured = Object.entries(results).filter(([, said]) => typeof said === 'number');
  for (const [id, motion] of measured) await sql`update library_items set motion = ${motion} where id = ${id}`;
  console.log(`${measured.length} of ${chosen.length} written`);
  for (const [id, said] of Object.entries(results)) if (typeof said !== 'number') console.log(`  ${id}: ${said ?? 'nothing measured'}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
