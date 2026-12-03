import { adminFrom, refuse, reply } from '../lib/admin.mjs';
import { arrived, newHandoff, removeHandoff, validHandoffId } from '../lib/handoff.mjs';
import { storageReady } from '../lib/storage.mjs';
import { siteOf } from '../lib/sites.mjs';

/**
 * Files for the library sent from the admin's phone (see lib/handoff.mjs): the phone sends them to private storage with its signed
 * link (`/api/phone-handoff?step=phone`), and the admin page picks them up and adds them as if they had been dropped there, so they
 * are checked, recorded and filed on a board as every other upload.
 *   POST                 start one → {id, phoneUrl, expiresAt}
 *   GET  ?id=…           202 while waiting, then {files: [{bytes, url}]}
 *   DELETE ?id=…         the page has the files (or gave up): remove them
 */
export default async function adminLibraryPhone(request) {
  const site = siteOf(request);
  if (!site) return refuse(404, 'Not available here.');
  if (request.headers.get('origin') !== site.origin && request.method !== 'GET') return refuse(403, 'Open the admin to send from your phone.');
  const { refusal } = await adminFrom(request);
  if (refusal) return refusal;
  const key = process.env.MUMOO_BRAIN_TESTER_KEY;
  if (!storageReady() || typeof key !== 'string' || key.length < 32) return refuse(503, 'Sending from a phone is unavailable.');
  try {
    if (request.method === 'POST') {
      const { id, expiry, token } = newHandoff(key, 'library');
      return reply(201, { id, phoneUrl: `${site.origin}/phone#${token}`, expiresAt: expiry * 1000 });
    }
    const id = new URL(request.url).searchParams.get('id') ?? '';
    if (!validHandoffId(id)) return refuse(400, 'Invalid id.');
    if (request.method === 'GET') {
      const files = await arrived(id);
      return files ? reply(200, files) : reply(202, { waiting: true });
    }
    if (request.method === 'DELETE') {
      await removeHandoff(id);
      return reply(200, { removed: true });
    }
  } catch (cause) {
    console.error('library phone:', cause);
    return refuse(502, 'Storage didn’t answer. Try again.');
  }
  return refuse(405, 'Use GET, POST or DELETE.');
}

export const config = { path: '/api/admin/library-phone', rateLimit: { windowSize: 60, windowLimit: 120, aggregateBy: ['ip'] } };
