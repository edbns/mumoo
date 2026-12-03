import { allowanceOf, creditUsageOf } from '../lib/credits.mjs';
import { personFrom } from '../lib/person.mjs';

const reply = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

/** GET /api/credit-usage — the person's credits now, and what they spent and got back, newest first, as Transactions → Credit usage lists them. */
export default async function handler(request) {
  if (request.method !== 'GET') return reply(405, { error: 'Use GET.' });
  if (!process.env.DATABASE_URL || !process.env.NEON_AUTH_JWKS_URL || !process.env.NEON_AUTH_BASE_URL) return reply(503, { error: 'Accounts are unavailable.' });
  const person = await personFrom(request);
  if (!person) return reply(401, { error: 'Sign in to continue.' });
  const [allowance, entries] = await Promise.all([allowanceOf(person.id), creditUsageOf(person.id)]);
  return reply(200, { ...allowance, entries });
}

export const config = { path: '/api/credit-usage', rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ['ip'] } };
