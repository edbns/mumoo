import { db } from './person.mjs';

/**
 * Credits: one makes one video. A person has the videos their paid orders bought (`credit_orders`) and were given (`credit_bonuses`: referrals), less the videos they made
 * (`credit_spends`); every email address's first video is free and costs none (`free_videos_used` keeps that past a deleted
 * account). A render takes its credit when it starts, and gives it back if it fails: the spend is then marked `refunded_at`
 * and kept, so Transactions can show it, and counts for nothing.
 */

/** A reservation the worker never confirmed (the function stopped part way) is given back after this long. */
const STALE = '10 minutes';

/**
 * Remembers that the person's address had its free video (a code of it, never the address), before the account is deleted or
 * moves to another address: signing up again with it does not give another. The free video counts as used once the account
 * made any video, free or paid, including those made before free videos were counted (a render, but no free spend), here and
 * in `allowanceOf` and `reserveVideo` alike.
 */
export async function rememberFreeVideo(userId) {
  await db()`
    insert into free_videos_used (email_key)
    select free_video_key(email) from app_users
    where id = ${userId} and (exists (select 1 from credit_spends where user_id = ${userId} and refunded_at is null and (render_id is not null or created_at > now() - ${STALE}::interval))
           or exists (select 1 from renders where user_id = ${userId}))
    on conflict do nothing`;
}

/** What the person can still make: their credits, and whether their free first video is still to come. */
export async function allowanceOf(userId) {
  const [row] = await db()`
    select coalesce((select sum(videos) from credit_orders where user_id = ${userId} and status = 'paid'), 0)
         + coalesce((select sum(videos) from credit_bonuses where user_id = ${userId} and revoked_at is null), 0)
         - coalesce((select sum(videos) from credit_spends where user_id = ${userId} and not free and refunded_at is null
             and (render_id is not null or created_at > now() - ${STALE}::interval)), 0) as credits,
         not (exists (select 1 from credit_spends where user_id = ${userId} and refunded_at is null and (render_id is not null or created_at > now() - ${STALE}::interval))
           or exists (select 1 from renders where user_id = ${userId}))
         and not exists (select 1 from free_videos_used where email_key = (select free_video_key(email) from app_users where id = ${userId})) as free_video`;
  return { credits: Math.max(0, Number(row?.credits ?? 0)), freeVideo: Boolean(row?.free_video) };
}

/** Never below zero: a refund after the videos were made would otherwise show a debt. */
export const creditsOf = async userId => (await allowanceOf(userId)).credits;

/**
 * Takes one video's worth for a render about to start: the free first video if it is still to come, else one credit. Null when
 * there is neither. A lock per person keeps two renders started at once from spending the same credit.
 */
export async function reserveVideo(userId) {
  const sql = db();
  const [, , rows] = await sql.transaction([
    sql`select pg_advisory_xact_lock(hashtext(${`credits:${userId}`}))`,
    sql`delete from credit_spends where user_id = ${userId} and render_id is null and created_at < now() - ${STALE}::interval`,
    sql`
      with state as (
        select coalesce((select sum(videos) from credit_orders where user_id = ${userId} and status = 'paid'), 0)
         + coalesce((select sum(videos) from credit_bonuses where user_id = ${userId} and revoked_at is null), 0)
             - coalesce((select sum(videos) from credit_spends where user_id = ${userId} and not free and refunded_at is null), 0) as credits,
             (exists (select 1 from credit_spends where user_id = ${userId} and refunded_at is null and (render_id is not null or created_at > now() - ${STALE}::interval))
           or exists (select 1 from renders where user_id = ${userId}))
               or exists (select 1 from free_videos_used where email_key = (select free_video_key(email) from app_users where id = ${userId})) as free_used
      )
      insert into credit_spends (user_id, videos, free)
      select ${userId}, 1, not free_used from state where not free_used or credits >= 1
      returning id, free`,
  ]);
  return rows[0] ? { id: String(rows[0].id), free: rows[0].free } : null;
}

/** The worker accepted the job: the reservation is now that render's. */
export async function confirmVideo(userId, spendId, renderId) {
  await db()`update credit_spends set render_id = ${renderId} where id = ${spendId} and user_id = ${userId}`;
}

/** The render never started: its credit (or the free video) is given back. Nothing was made, so nothing of it is kept. */
export async function releaseReservation(userId, spendId) {
  await db()`delete from credit_spends where id = ${spendId} and user_id = ${userId} and render_id is null`;
}

/** The render failed or was taken back: its credit (or the free video) is given back, unless the video was made and kept after all. */
export async function releaseVideo(userId, renderId) {
  await db()`
    update credit_spends set refunded_at = now() where render_id = ${renderId} and user_id = ${userId} and refunded_at is null
      and not exists (select 1 from renders where job_id = ${renderId} and user_id = ${userId})`;
}

/**
 * What `userId` spent and was given back, newest first: one entry per order of videos (the ones chosen together), with how many are
 * still being made, were made, failed or were taken back, and the credits it took and gave back. Bonuses from invites are entries
 * too. A free video takes no credit.
 */
export async function creditUsageOf(userId, limit = 100) {
  const sql = db();
  const [orders, bonuses] = await Promise.all([
    sql`
      select coalesce(q.order_id::text, 'spend-' || s.id) as id, min(s.created_at) as at, count(*)::int as videos,
        count(*) filter (where s.free)::int as free,
        count(*) filter (where not s.free)::int as charged,
        count(*) filter (where not s.free and s.refunded_at is not null)::int as returned,
        count(*) filter (where q.status in ('queued', 'starting', 'running') and s.refunded_at is null)::int as making,
        count(*) filter (where s.refunded_at is null and (q.id is null or q.status = 'done'))::int as made,
        count(*) filter (where s.refunded_at is not null and q.status = 'cancelled')::int as cancelled,
        count(*) filter (where s.refunded_at is not null and q.status is distinct from 'cancelled')::int as failed
      from credit_spends s left join render_queue q on q.id = s.render_id
      where s.user_id = ${userId} and s.render_id is not null
      group by 1 order by at desc limit ${limit}`,
    sql`select id, videos, reason, created_at, revoked_at from credit_bonuses where user_id = ${userId} order by created_at desc limit ${limit}`,
  ]);
  const entries = [
    ...orders.map(row => ({
      kind: 'videos', id: row.id, at: new Date(row.at).toISOString(), videos: row.videos, free: row.free, credits: row.charged,
      returned: row.returned, making: row.making, made: row.made, failed: row.failed, cancelled: row.cancelled,
    })),
    ...bonuses.map(row => ({
      kind: 'bonus', id: `bonus-${row.id}`, at: new Date(row.created_at).toISOString(), credits: row.videos,
      reason: row.reason, revoked: row.revoked_at !== null,
    })),
  ];
  return entries.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
