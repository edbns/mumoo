import { LIBRARY_LINK_SECONDS } from './public-cache.mjs';
import { randomUUID } from 'node:crypto';
import { db } from './person.mjs';
import { askPrepare, startPrepare } from './prepare.mjs';
import { APART_BOARDS, BOARDS } from './boards.mjs';
import { NEAREST, alsoFits, suggestBoards } from './board-suggest.mjs';
import { ANGLES, SUBJECTS } from './subjects.mjs';
import { jpegColours } from './colours.mjs';
import { deleteObject, getObject, objectSize, signedDownload, signedUpload } from './storage.mjs';

/**
 * The approved library. Files sit in the private bucket under library/, and the admin sees them through short-lived links.
 * Everything the admin types is checked here, not in the page. An item's tags say what is in it (car, girls, club); the
 * mood belongs to the song, so an item needs none (older items may still carry `attitudes`; the brain does not read them).
 */

/** The brain's attitude codes. A test keeps this the same as ATTITUDES in src/lyric-meaning.ts. */
export const ATTITUDES = [
  'happy', 'fun', 'flirty', 'love', 'confident', 'angry', 'sad', 'thoughtful', 'spiritual', 'neutral',
];
export const MAX_ATTITUDES = 4;
export const MAX_TAGS_PER_ITEM = 15;
export const MAX_TAGS_IN_POOL = 200;
/** The size of the tag list. A test can lower it for its own process (`MUMOO_MAX_TAGS_IN_POOL`) to meet the limit without filling the real list. */
const tagLimit = () => Number(process.env.MUMOO_MAX_TAGS_IN_POOL) || MAX_TAGS_IN_POOL;
export const TAG = /^[a-z0-9][a-z0-9 -]{0,22}[a-z0-9]$|^[a-z0-9]$/;
export const STATUSES = ['pending', 'approved', 'hidden'];

/** A photo is always a JPEG (the admin page makes it one) and small enough for our renderer, which takes 3 MB at most. */
const TYPES = {
  'image/jpeg': ['photo', 3_000_000],
  'image/gif': ['gif', 25_000_000],
  'video/mp4': ['video', 150_000_000],
  'video/quicktime': ['video', 150_000_000],
  'video/webm': ['video', 150_000_000],
};
export const ACCEPTED_TYPES = Object.keys(TYPES);

const keyOf = (id) => `library/${id}`;
const motionKey = (id) => `library/${id}.mp4`;
const posterKey = (id) => `library/${id}.poster.jpg`;
const cutoutKey = (id) => `library/${id}.cut.png`;
export const smallKey = (id) => `library/${id}.small.mp4`;
/** The creatives are this size; a picture smaller than it is enlarged, and looks soft. */
export const CREATIVE_WIDTH = 1080;
export const CREATIVE_HEIGHT = 1920;

/** [width, height] of a JPEG, read from its header; null when it cannot be read. */
export function jpegSize(bytes) {
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) { at += 1; continue; }
    const marker = bytes[at + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { at += marker === 0xff ? 1 : 2; continue; }
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    // A start-of-frame marker (not the table markers that share the range) holds the size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = (bytes[at + 5] << 8) | bytes[at + 6];
      const width = (bytes[at + 7] << 8) | bytes[at + 8];
      return width && height ? [width, height] : null;
    }
    at += 2 + length;
  }
  return null;
}

/**
 * Words for the admin when a picture is too small for sharp creatives (it fills the 1080x1920 frame, so it is enlarged by the larger of the two
 * ratios), or null when it is big enough or its size is not known. A small enlargement is not worth a warning.
 */
export function resolutionWarning(width, height) {
  if (!width || !height) return null;
  const enlarged = Math.max(CREATIVE_WIDTH / width, CREATIVE_HEIGHT / height);
  if (enlarged <= 1.05) return null;
  const portrait = height > width;
  return `Low resolution: ${width}×${height}. Videos are ${CREATIVE_WIDTH}×${CREATIVE_HEIGHT}, so this is enlarged ${enlarged.toFixed(1)}× and will look soft. For sharp videos use at least ${CREATIVE_WIDTH}×${CREATIVE_HEIGHT}${portrait ? '' : ', and portrait (vertical) rather than landscape'}.`;
}

const isJpeg = (bytes) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
/** A worker job that started and has not yet written its id down is given this long before another request may start it again. */
const STARTING_MS = 2 * 60 * 1000;
const CUTOUT_TRIES = 3;
const LOOK_TRIES = 3;
const COLOUR_TRIES = 3;
/** A file whose upload never finished is of no use after this long. */
const STALE_MS = 60 * 60 * 1000;

/** Still to be looked at by our models (for its looks, likeness and the reader's subject), so the admin page asks again soon. */
const looking = (row) => row.arrived && !row.problem && (!row.ready || (unread(row) && row.look_tries < LOOK_TRIES));
/** Not yet fully looked at: no looks, no likeness, or no word from the reader (which may have been too busy: it is asked again). */
const unread = (row) => row.looks === null || !(row.embedded ?? row.embedding) || row.reading === null;

/**
 * The cards' links, signed for half an hour and handed out again for ten minutes while the function stays warm (signing every link of
 * every listing took seconds): the admin page keeps a link ten minutes more at most, so none it shows is ever past its time.
 */
const LINK_SECONDS = 30 * 60;
const LINK_REUSE_MS = 10 * 60 * 1000;
const links = new Map();
async function linkTo(key) {
  const kept = links.get(key);
  if (kept && Date.now() - kept.at < LINK_REUSE_MS) return kept.url;
  const url = await signedDownload(key, null, LINK_SECONDS);
  links.set(key, { url, at: Date.now() });
  return url;
}

const asItem = async (row, suggestion = null, also = []) => ({
  id: row.id,
  kind: row.kind,
  contentType: row.content_type,
  bytes: row.bytes,
  status: row.status,
  attitudes: row.attitudes,
  tags: row.tags,
  genre: row.genre,
  subGenre: row.sub_genre,
  boards: row.boards ?? [],
  /** Boards the admin said it does not fit: never offered again, and look-alikes are offered less. */
  notBoards: row.not_boards ?? [],
  note: row.source_note,
  clearedBy: row.cleared_by,
  clearedAt: row.cleared_at,
  createdAt: row.created_at,
  /** Ready: the templates can draw it. A video or GIF is first prepared by our worker; `problem` says why one cannot be used. */
  ready: row.ready,
  problem: row.problem,
  width: row.width,
  height: row.height,
  /** Words when the picture is too small for sharp creatives; the item can still be approved. */
  warning: resolutionWarning(row.width, row.height),
  /** Tags our vision model suggests (the admin decides); those the item already has are left out. */
  seen: (row.seen ?? []).filter(tag => !row.tags.includes(tag)),
  looking: looking(row),
  /** The reader's sentence about it, and the board our models suggest while it is on none (`board-suggest.mjs`). */
  seenAs: row.reading?.description || null,
  /** What it mainly shows and how it was shot (`subjects.mjs`): read by the reader, or set by the admin (`subjectSet`). `subjectDoubted`
   * when SigLIP does not see the subject the reader named, so the admin checks it. */
  subject: row.subject ?? null,
  angle: row.angle ?? null,
  subjectSet: row.subject_set === true,
  subjectDoubted: row.subject_set !== true && row.subject_agrees === false,
  suggestion,
  /** Once it is on a board, the other boards our models say it would also fit (`alsoFits`): one picture can serve several. */
  also,
  /** Its main colours (`measureColours`), largest first, once measured. */
  colours: row.colours?.palette ?? null,
  /** The file as uploaded, for checking it whole (a MOV may not play in every browser). */
  url: await linkTo(keyOf(row.id)),
  /** Once a video or GIF is prepared: its still and its light, muted copy, what the cards load instead of the upload. */
  poster: row.kind !== 'photo' && row.ready ? await linkTo(posterKey(row.id)) : null,
  preview: row.kind !== 'photo' && row.ready ? await linkTo(row.small ? smallKey(row.id) : motionKey(row.id)) : null,
});

/**
 * Gets one arrived item ready for the templates. A photo is checked to be a JPEG. A video or GIF is handed to our
 * worker, which makes a small clip with a poster; this is asked again on each look until it answers.
 * Never throws: a worker that is down only leaves the item not ready yet.
 */
async function prepareItem(row) {
  const sql = db();
  try {
    if (row.kind === 'photo') {
      if (!row.ready) {
        const bytes = await getObject(keyOf(row.id));
        if (isJpeg(bytes)) {
          const [width, height] = jpegSize(bytes) ?? [null, null];
          await sql`update library_items set ready = true, problem = null, width = ${width}, height = ${height} where id = ${row.id}`;
        }
        else await sql`update library_items set problem = 'This photo is not a JPEG. Delete it and send it again.' where id = ${row.id}`;
        return;
      }
      // The cut-out comes first; a job still out before the first look is the cut-out's.
      if (!row.cutout && row.look_tries === 0 && (row.cutout_tries < CUTOUT_TRIES || row.prepare_job)) await cutOut(row);
      else await lookAt(row);
      return;
    }
    if (row.ready) {
      await lookAt(row);
      return;
    }
    if (row.prepare_job && row.prepare_job !== 'starting') {
      const answer = await askPrepare(row.prepare_job);
      if (answer.failed) await sql`update library_items set problem = ${answer.failed}, prepare_job = null where id = ${row.id}`;
      else if (answer.done) {
        const shots = Array.isArray(answer.done.shots) ? JSON.stringify(answer.done.shots) : null;
        const width = Number.isInteger(answer.done.width) ? answer.done.width : null;
        const height = Number.isInteger(answer.done.height) ? answer.done.height : null;
        const small = Number(answer.done.bytes?.small) > 0;
        const motion = Number.isFinite(answer.done.motion) ? answer.done.motion : null;
        await sql`update library_items set ready = true, problem = null, prepare_job = null, shots = ${shots}::jsonb, width = ${width}, height = ${height}, small = ${small}, motion = ${motion} where id = ${row.id}`;
      }
      return;
    }
    const [claimed] = await sql`
      update library_items set prepare_job = 'starting', prepare_at = now()
      where id = ${row.id} and not ready and (prepare_job is null or (prepare_job = 'starting' and prepare_at < now() - ${`${STARTING_MS} milliseconds`}::interval))
      returning id`;
    if (!claimed) return;
    try {
      const job = await startPrepare(await signedDownload(keyOf(row.id), null, 1800), {
        motion: await signedUpload(motionKey(row.id)),
        poster: await signedUpload(posterKey(row.id)),
        small: await signedUpload(smallKey(row.id)),
      });
      await sql`update library_items set prepare_job = ${job} where id = ${row.id}`;
    } catch (cause) {
      await sql`update library_items set prepare_job = null where id = ${row.id}`;
      throw cause;
    }
  } catch (cause) {
    console.error('library prepare:', cause);
  }
}

/**
 * A ready photo also gets its subject cut out (Riso draws from it). The photo is usable before that, in Our photography; a photo
 * the worker cannot cut is tried three times and then left alone. Never throws.
 */
async function cutOut(row) {
  const sql = db();
  try {
    if (row.prepare_job && row.prepare_job !== 'starting') {
      const answer = await askPrepare(row.prepare_job);
      if (answer.failed) await sql`update library_items set prepare_job = null where id = ${row.id}`;
      else if (answer.done) await sql`update library_items set cutout = true, prepare_job = null where id = ${row.id}`;
      return;
    }
    const [claimed] = await sql`
      update library_items set prepare_job = 'starting', prepare_at = now(), cutout_tries = cutout_tries + 1
      where id = ${row.id} and not cutout and cutout_tries < ${CUTOUT_TRIES}
        and (prepare_job is null or (prepare_job = 'starting' and prepare_at < now() - ${`${STARTING_MS} milliseconds`}::interval))
      returning id`;
    if (!claimed) return;
    try {
      const job = await startPrepare(await signedDownload(keyOf(row.id), null, 1800), { cutout: await signedUpload(cutoutKey(row.id)) }, 'photo');
      await sql`update library_items set prepare_job = ${job} where id = ${row.id}`;
    } catch (cause) {
      await sql`update library_items set prepare_job = null where id = ${row.id}`;
      throw cause;
    }
  } catch (cause) {
    console.error('library cut-out:', cause);
  }
}

/** What the worker said of an item, kept only as far as it is what we asked for. */
export function described(done) {
  const looks = done.looks && typeof done.looks === 'object' ? done.looks : {};
  const seen = Array.isArray(done.seen) ? done.seen.filter(tag => typeof tag === 'string' && TAG.test(tag)) : [];
  const odds = done.boards && typeof done.boards === 'object' ? done.boards : {};
  const boardOdds = Object.fromEntries(BOARDS.flatMap(board => (Number.isFinite(odds[board]) ? [[board, Math.min(1, Math.max(0, odds[board]))]] : [])));
  const embedding = Array.isArray(done.embedding) && done.embedding.length >= 64 && done.embedding.length <= 4096 && done.embedding.every(Number.isFinite) ? done.embedding : null;
  const said = done.reading && typeof done.reading === 'object' ? done.reading : null;
  const subject = SUBJECTS.includes(said?.subject) ? said.subject : null;
  const reading = said && {
    description: typeof said.description === 'string' ? said.description.trim().slice(0, 200) : '',
    subject,
    angle: ANGLES.includes(said.angle) ? said.angle : null,
    sure: said.sure === true && subject !== null,
    agrees: typeof said.agrees === 'boolean' ? said.agrees : null,
  };
  return { looks, seen, boardOdds, embedding, reading: reading && (reading.description || reading.subject) ? reading : null };
}

/** Writes what the worker said of an item; a subject or angle the admin set is kept. */
export async function saveDescribed(id, done) {
  const { looks, seen, boardOdds, embedding, reading } = described(done);
  await db()`
    update library_items set looks = ${JSON.stringify(looks)}::jsonb, seen = ${seen}, board_odds = ${JSON.stringify(boardOdds)}::jsonb,
      embedding = ${embedding}, likeness = ${embedding}::real[]::vector, reading = ${reading && JSON.stringify(reading)}::jsonb, prepare_job = null,
      subject = case when subject_set then subject else ${reading?.subject ?? null} end,
      angle = case when subject_set then angle else ${reading?.angle ?? null} end,
      subject_agrees = ${reading?.agrees ?? null}
    where id = ${id}`;
  if (embedding) await placeNear(id);
}

/**
 * Works out the `NEAREST` look-alikes of each of `ids` in the database (pgvector; embeddings are unit length, so the inner product is
 * their likeness). Never throws: an item left without them is filled by the next listing.
 */
async function findNear(ids) {
  if (!ids.length) return;
  try {
    await db()`
      update library_items i set near = n.ids, near_like = n.likes, near_at = now()
      from (
        select x.id, array_agg(o.id order by o.rank) as ids, array_agg(o.like order by o.rank) as likes
        from library_items x
        cross join lateral (
          select o.id, o.likeness <#> x.likeness as rank, -(o.likeness <#> x.likeness) as like
          from library_items o
          where o.id <> x.id and o.arrived and o.likeness is not null and vector_dims(o.likeness) = vector_dims(x.likeness)
          order by rank limit ${NEAREST}
        ) o
        where x.id = any (${ids}::uuid[]) and x.likeness is not null
        group by x.id
      ) n
      where i.id = n.id`;
  } catch (cause) {
    console.error('library look-alikes:', cause);
  }
}

/** A newly read item: its own look-alikes, and it joins the look-alikes of every item it is closer to than their last one. */
async function placeNear(id) {
  try {
    const sql = db();
    await findNear([id]);
    const closer = await sql`
      select o.id, o.near, o.near_like, -(o.likeness <#> m.likeness) as like from library_items o, library_items m
      where m.id = ${id} and o.id <> m.id and o.near is not null and o.likeness is not null and vector_dims(o.likeness) = vector_dims(m.likeness)
        and not (${id}::uuid = any (o.near)) and (cardinality(o.near) < ${NEAREST} or -(o.likeness <#> m.likeness) > o.near_like[${NEAREST}])`;
    if (!closer.length) return;
    const lists = closer.map(row => {
      const entries = row.near.map((other, at) => ({ id: other, like: row.near_like[at] }));
      const at = entries.findIndex(entry => entry.like < row.like);
      entries.splice(at < 0 ? entries.length : at, 0, { id, like: row.like });
      const kept = entries.slice(0, NEAREST);
      return { id: row.id, near: kept.map(entry => entry.id), likes: kept.map(entry => entry.like) };
    });
    await sql`
      update library_items i set near_at = now(),
        near = array(select value::uuid from jsonb_array_elements_text(v.near) with ordinality as e(value, at) order by at),
        near_like = array(select value::real from jsonb_array_elements_text(v.likes) with ordinality as e(value, at) order by at)
      from jsonb_to_recordset(${JSON.stringify(lists)}::jsonb) as v(id uuid, near jsonb, likes jsonb)
      where i.id = v.id`;
  } catch (cause) {
    console.error('library look-alikes:', cause);
  }
}

/** Items read before their look-alikes were kept (or whose working-out failed), a batch at a time. */
export async function fillMissingNear(limit = 20) {
  const rows = await db()`select id from library_items where arrived and likeness is not null and near is null order by created_at desc limit ${limit}`;
  await findNear(rows.map(row => row.id));
  return rows.length;
}

/**
 * A ready item (a photo after its cut-out) is looked at once by our models: how strongly it shows each look the brain asks for, tags to
 * suggest, its likeness and how much it looks like each board, the reader's sentence, subject and camera angle. A clip is looked at in its prepared copy.
 * An item they cannot read is tried three times and then left as it is. Never throws.
 */
async function lookAt(row) {
  const sql = db();
  try {
    if (row.prepare_job && row.prepare_job !== 'starting') {
      const answer = await askPrepare(row.prepare_job);
      if (answer.failed) await sql`update library_items set prepare_job = null where id = ${row.id}`;
      else if (answer.done) await saveDescribed(row.id, answer.done);
      return;
    }
    const [claimed] = await sql`
      update library_items set prepare_job = 'starting', prepare_at = now(), look_tries = look_tries + 1
      where id = ${row.id} and ready and (looks is null or embedding is null or reading is null) and look_tries < ${LOOK_TRIES}
        and (prepare_job is null or (prepare_job = 'starting' and prepare_at < now() - ${`${STARTING_MS} milliseconds`}::interval))
      returning id`;
    if (!claimed) return;
    try {
      const job = await startPrepare(await signedDownload(row.kind === 'photo' ? keyOf(row.id) : motionKey(row.id), null, 1800), {}, 'describe');
      await sql`update library_items set prepare_job = ${job} where id = ${row.id}`;
    } catch (cause) {
      // The worker never had it: that try does not count against the item.
      await sql`update library_items set prepare_job = null, look_tries = look_tries - 1 where id = ${row.id}`;
      throw cause;
    }
  } catch (cause) {
    console.error('library look:', cause);
  }
}

/**
 * Measures a ready item's colours (a photo, or a clip's poster), read like a song's cover, so the brain can match pictures to a genre's
 * colours. A picture that cannot be read is tried three times. Never throws.
 */
async function measureColours(row) {
  const sql = db();
  try {
    const [claimed] = await sql`
      update library_items set colour_tries = colour_tries + 1
      where id = ${row.id} and ready and colours is null and colour_tries < ${COLOUR_TRIES} returning id`;
    if (!claimed) return;
    const read = jpegColours(await getObject(row.kind === 'photo' ? keyOf(row.id) : posterKey(row.id)));
    if (read) await sql`update library_items set colours = ${JSON.stringify(read)}::jsonb where id = ${row.id}`;
  } catch (cause) {
    console.error('library colours:', cause);
  }
}

/** Measures the colours of up to `limit` ready items that have none yet (newest first). Returns how many it tried. */
export async function measureMissingColours(limit = 20) {
  const rows = await db()`select id, kind from library_items where arrived and ready and colours is null and colour_tries < ${COLOUR_TRIES} order by created_at desc limit ${limit}`;
  for (const row of rows) await measureColours(row);
  return rows.length;
}

/** Looks at every arrived item that is not ready, still needs its cut-out or has not been looked at, and has no stated problem, so the library moves on whenever anyone looks at it. */
async function prepareWaiting() {
  const rows = await db()`select * from library_items where arrived and problem is null and (not ready or (kind = 'photo' and not cutout and cutout_tries < ${CUTOUT_TRIES}) or ((looks is null or embedding is null or reading is null) and look_tries < ${LOOK_TRIES})) order by ready, cardinality(boards) > 0, created_at desc limit 20`;
  await Promise.all(rows.map(prepareItem));
  await measureMissingColours(10);
}

/** A safety cap on one listing, far above the library: a smaller one silently hid the oldest items (and their boards) once the library outgrew it. */
const LIBRARY_MAX = 10_000;

/** Each item's look-alikes as last read (`near_at` says when they last changed), kept while the function stays warm: a listing reads
 *  only those that changed. */
const nearKept = new Map();

/**
 * The board suggestions of the last listing and what they were worked out from, kept while the function stays warm: they compare every
 * item with every other (seconds), and the same filings and readings always give the same ones.
 */
let hinted = { from: '', hints: new Map() };
const hintsFrom = (rows) => rows.map(row => `${row.id}:${row.status}:${row.boards}:${row.not_boards}:${row.embedded}:${row.near_at?.valueOf()}:${JSON.stringify(row.board_odds)}`).join('|');

/** Every item that has arrived (newest first) and the tag pool with how many items use each tag. */
export async function listLibrary() {
  const sql = db();
  const stale = await sql`delete from library_items where arrived = false and created_at < now() - ${`${STALE_MS} milliseconds`}::interval returning id`;
  await Promise.all(stale.map(row => deleteObject(keyOf(row.id)).catch(() => undefined)));
  await prepareWaiting();
  await fillMissingNear();
  const rows = await sql`
    select id, kind, content_type, bytes, status, attitudes, tags, genre, sub_genre, source_note, cleared_by, cleared_at, arrived, created_at, ready,
      prepare_job, shots, problem, prepare_at, cutout, cutout_tries, width, height, looks, seen, look_tries, boards, board_odds, reading, not_boards,
      colours, colour_tries, small, subject, angle, subject_agrees, subject_set, embedding is not null as embedded, near_at
    from library_items where arrived order by created_at desc limit ${LIBRARY_MAX}`;
  const changed = rows.filter(row => row.near_at && nearKept.get(row.id)?.at !== row.near_at.valueOf()).map(row => row.id);
  if (changed.length) {
    for (const row of await sql`select id, near, near_like, near_at from library_items where id = any (${changed}::uuid[])`) {
      nearKept.set(row.id, { at: row.near_at?.valueOf(), near: row.near ?? [], likes: row.near_like ?? [] });
    }
  }
  const from = hintsFrom(rows);
  if (hinted.from !== from) {
    const filed = rows.filter(row => row.boards?.length && row.embedded);
    const filedById = new Map(filed.map(row => [row.id, { id: row.id, boards: row.boards }]));
    const answeredById = new Map(rows.filter(row => row.embedded && (row.boards?.length || row.not_boards?.length))
      .map(row => [row.id, { id: row.id, boards: row.boards ?? [], notBoards: row.not_boards ?? [] }]));
    const nearOf = (row, byId) => {
      const kept = nearKept.get(row.id);
      return kept ? kept.near.flatMap((id, at) => (byId.has(id) ? [{ ...byId.get(id), like: kept.likes[at] }] : [])) : [];
    };
    hinted = { from, hints: new Map(rows.map(row => [row.id, {
      suggestion: row.boards?.length || row.status === 'hidden' ? null : suggestBoards(row, nearOf(row, filedById), filed.length),
      also: row.boards?.length && row.status !== 'hidden' ? alsoFits(row, nearOf(row, answeredById)) : [],
    }])) };
  }
  const hint = (row) => hinted.hints.get(row.id);
  return { items: await Promise.all(rows.map(row => asItem(row, hint(row).suggestion, hint(row).also))), tags: await listTagPool() };
}

/** The tag list, each with how many items use it. */
export async function listTagPool() {
  const rows = await db()`
    select t.name, (select count(*)::int from library_items i where t.name = any (i.tags)) as items
    from library_tags t order by t.name`;
  return rows.map(row => ({ name: row.name, items: row.items }));
}

/**
 * Makes room for a file: the row and the link to send it to. Refused with a reason in words when it is not allowed. A file the
 * library already has (the same type and the very same number of bytes) is not taken again: `{ duplicate: id }` of the one it has,
 * so a batch sent again after it was cut off adds only the files that did not arrive.
 */
export async function reserveItem(admin, { type, bytes, rights, note }) {
  const accepted = TYPES[type];
  if (!accepted) return { refused: 'Use a photo (it is sent as a JPEG), a GIF, or an MP4, MOV or WebM video.' };
  if (!Number.isInteger(bytes) || bytes < 1) return { refused: 'Say how big the file is.' };
  if (bytes > accepted[1]) return { refused: `That file is too large (the limit is ${Math.round(accepted[1] / 1_000_000)} MB).` };
  if (rights !== true) return { refused: 'Confirm that you cleared the rights to this file.' };
  const [have] = await db()`select id from library_items where arrived and content_type = ${type} and bytes = ${bytes} limit 1`;
  if (have) return { duplicate: have.id };
  const id = randomUUID();
  await db()`
    insert into library_items (id, kind, content_type, bytes, source_note, cleared_by)
    values (${id}, ${accepted[0]}, ${type}, ${bytes}, ${cleanNote(note)}, ${admin.email})`;
  return { id, putUrl: await signedUpload(keyOf(id)) };
}

/** The file has been sent: check it is really there and as big as promised, and add it to the library. */
export async function itemArrived(id) {
  const [row] = await db()`select bytes from library_items where id = ${id} and arrived = false`;
  if (!row) return null;
  const size = await objectSize(keyOf(id));
  if (size !== row.bytes) return null;
  const [arrived] = await db()`update library_items set arrived = true where id = ${id} returning *`;
  await prepareItem(arrived);
  const [item] = await db()`select * from library_items where id = ${id}`;
  return asItem(item);
}

const cleanNote = (value) => (typeof value === 'string' ? value.trim().slice(0, 500) : '');
const cleanName = (value) => (typeof value === 'string' ? value.trim().slice(0, 80) : '');

/** `tags` as a clean list (lowercase, unique, each checked), or a reason in words. */
function readTags(value) {
  if (!Array.isArray(value)) return { refused: 'Tags must be a list.' };
  const tags = [...new Set(value.map(tag => (typeof tag === 'string' ? tag.trim().toLowerCase().replace(/\s+/g, ' ') : '')))];
  if (tags.some(tag => !TAG.test(tag))) return { refused: 'A tag is one to three short words or a few letters, with no symbols.' };
  if (tags.length > MAX_TAGS_PER_ITEM) return { refused: `At most ${MAX_TAGS_PER_ITEM} tags for one item.` };
  return { tags };
}

/**
 * Changes an item: any of status, attitudes, tags, genre, subGenre, boards, notBoards, note, subject, angle (either one set by the admin
 * stays, whatever a later reading says). Returns the item, null when it is not
 * there, or { refused } with a reason in words.
 */
export async function changeItem(id, change) {
  const sql = db();
  const [row] = await sql`select * from library_items where id = ${id} and arrived`;
  if (!row) return null;
  const next = { status: row.status, attitudes: row.attitudes, tags: row.tags, genre: row.genre, subGenre: row.sub_genre, boards: row.boards ?? [], notBoards: row.not_boards ?? [], note: row.source_note,
    subject: row.subject, angle: row.angle, subjectSet: row.subject_set };
  if ('subject' in change) {
    if (!SUBJECTS.includes(change.subject)) return { refused: 'Choose what it shows from the list.' };
    next.subject = change.subject;
    next.subjectSet = true;
  }
  if ('angle' in change) {
    if (!ANGLES.includes(change.angle)) return { refused: 'Choose how it was shot from the list.' };
    next.angle = change.angle;
    next.subjectSet = true;
  }
  for (const field of ['boards', 'notBoards']) {
    if (!(field in change)) continue;
    const list = Array.isArray(change[field]) ? [...new Set(change[field])] : null;
    if (!list || list.some(board => !BOARDS.includes(board))) return { refused: 'Choose boards from the list.' };
    next[field] = list;
  }
  // A board it is put on is no longer one it does not fit.
  next.notBoards = next.notBoards.filter(board => !next.boards.includes(board));
  if ('status' in change) {
    if (!STATUSES.includes(change.status) || change.status === 'pending') return { refused: 'Choose approved or hidden.' };
    next.status = change.status;
  }
  if ('attitudes' in change) {
    const list = Array.isArray(change.attitudes) ? [...new Set(change.attitudes)] : null;
    if (!list || list.some(code => !ATTITUDES.includes(code))) return { refused: 'Choose moods from the list.' };
    if (list.length > MAX_ATTITUDES) return { refused: `At most ${MAX_ATTITUDES} moods for one item. Fewer is better.` };
    next.attitudes = list;
  }
  if ('tags' in change) {
    const read = readTags(change.tags);
    if (read.refused) return read;
    next.tags = read.tags;
  }
  if ('genre' in change || 'subGenre' in change) {
    next.genre = cleanName(change.genre ?? next.genre) || null;
    next.subGenre = next.genre ? (cleanName('subGenre' in change ? change.subGenre : next.subGenre) || null) : null;
  }
  if ('note' in change) next.note = cleanNote(change.note);
  const [{ pool, known }] = await sql`select count(*)::int as pool, (count(*) filter (where name = any (${next.tags})))::int as known from library_tags`;
  const fresh = next.tags.length - known;
  if (fresh > 0 && pool + fresh > tagLimit()) return { refused: `The tag list is full (${tagLimit()}). Remove a tag you do not use, or reuse one.` };
  for (const tag of next.tags) await sql`insert into library_tags (name) values (${tag}) on conflict do nothing`;
  const [item] = await sql`
    update library_items set status = ${next.status}, attitudes = ${next.attitudes}, tags = ${next.tags},
      genre = ${next.genre}, sub_genre = ${next.subGenre}, boards = ${next.boards}, not_boards = ${next.notBoards}, source_note = ${next.note},
      subject = ${next.subject}, angle = ${next.angle}, subject_set = ${next.subjectSet}
    where id = ${id} returning *`;
  return asItem(item);
}

export async function removeItem(id) {
  const [row] = await db()`delete from library_items where id = ${id} returning id`;
  nearKept.delete(id);
  if (!row) return false;
  await findNear((await db()`select id from library_items where ${id}::uuid = any (near)`).map(other => other.id));
  await Promise.all([keyOf(id), motionKey(id), posterKey(id), cutoutKey(id), smallKey(id)].map(key => deleteObject(key).catch(() => undefined)));
  return true;
}

/**
 * What the templates may draw, for anyone: only approved items that are ready, with the little the brain needs to choose
 * (never who cleared them or where they came from). A photo comes with its link; a video or GIF with its poster, its clip, its small copy
 * for the shelf (once made) and its shots.
 * Links work for 15 minutes.
 */
/** The most meme clips a Wild Card is dealt from. */
const MEMES_MAX = 500;

/**
 * The clips of Memes & Funny (`funny-memes`, a board kept apart) a Wild Card opens on: approved, ready clips with their shots, each with
 * links that work for an hour. Never a song's own pictures: only the Wild Card draws them, and only for its first moments.
 */
export async function listMemes() {
  const rows = await db()`select id, kind, shots, small from library_items
    where arrived and ready and status = 'approved' and kind <> 'photo' and shots is not null and 'funny-memes' = any(boards)
    order by created_at desc limit ${MEMES_MAX}`;
  return Promise.all(rows.map(async (row) => ({
    id: row.id,
    kind: row.kind,
    attitudes: [],
    tags: [],
    genre: '',
    subGenre: '',
    boards: ['funny-memes'],
    shots: row.shots,
    url: await signedDownload(posterKey(row.id), null, LIBRARY_LINK_SECONDS),
    motionUrl: await signedDownload(motionKey(row.id), null, LIBRARY_LINK_SECONDS),
    ...(row.small ? { smallUrl: await signedDownload(smallKey(row.id), null, LIBRARY_LINK_SECONDS) } : {}),
  })));
}

export async function listApproved() {
  await prepareWaiting();
  // An item on a board kept apart (Memes & Funny) is never used on a song's creatives, even when it is on another board too.
  const rows = await db()`select id, kind, attitudes, tags, genre, sub_genre, boards, looks, colours, cutout, shots, small, motion, subject, angle from library_items
    where arrived and ready and status = 'approved' and not (boards && ${APART_BOARDS}::text[]) order by created_at desc limit ${LIBRARY_MAX}`;
  const learned = await learnedCounts();
  return Promise.all(rows.map(async (row) => ({
    id: row.id,
    kind: row.kind,
    attitudes: row.attitudes,
    tags: row.tags,
    genre: row.genre,
    subGenre: row.sub_genre,
    ...(row.boards?.length ? { boards: row.boards } : {}),
    ...(row.looks && Object.keys(row.looks).length ? { looks: row.looks } : {}),
    ...(row.colours ? { colours: { palette: row.colours.palette, lightness: row.colours.lightness, saturation: row.colours.saturation, contrast: row.colours.contrast } } : {}),
    ...(learned.has(row.id) ? learned.get(row.id) : {}),
    ...(row.motion !== null && row.motion !== undefined ? { motion: row.motion } : {}),
    ...(row.subject ? { subject: row.subject } : {}),
    ...(row.angle ? { angle: row.angle } : {}),
    url: await signedDownload(row.kind === 'photo' ? keyOf(row.id) : posterKey(row.id), null, LIBRARY_LINK_SECONDS),
    ...(row.kind === 'photo' ? (row.cutout ? { cutoutUrl: await signedDownload(cutoutKey(row.id), null, LIBRARY_LINK_SECONDS) } : {}) : { motionUrl: await signedDownload(motionKey(row.id), null, LIBRARY_LINK_SECONDS), ...(row.small ? { smallUrl: await signedDownload(smallKey(row.id), null, LIBRARY_LINK_SECONDS) } : {}), ...(row.shots ? { shots: row.shots } : {}) }),
  })));
}

/** How far back what people did still counts: tastes move, and the library changes. */
const LEARNED_DAYS = 90;

/**
 * What the brain learns from is downloads: a card that was downloaded counts in full, one only put in the chosen videos and never
 * downloaded a quarter. Plays count for nothing: we make videos to download, not to watch on our page.
 */
const CHOSEN_ONLY = 0.25;
const won = (selects, delivered) => Math.round((delivered + CHOSEN_ONLY * Math.max(0, selects - delivered)) * 100) / 100;
/**
 * Out of how many cards people were shown. Hands are told as "shown" since migration 046; before that only plays were kept, and a
 * play is a card that was shown, so the larger of the two stands in while the older days are still counted.
 */
const offered = (shown, plays) => Math.max(shown, plays);

/**
 * For each library picture, how often a card drawn from it was shown (`shown`) and how much of that was downloaded (`won`, see above).
 * A reel counts for every picture in it. Cards drawn on the person's own picture say nothing about ours. Counts only, never who.
 * Also the same per lane the brain chose for the song (`learnedLanes`), so a picture people download for party songs leads there.
 * `{ learned, learnedLanes }` per id. Learning must never stop the library from loading: without the table, or on any error, nothing is learned.
 */
export async function learnedCounts() {
  try {
    const rows = await db()`
      select id, lane, count(*) filter (where event = 'shown')::int as shown, count(*) filter (where event = 'play')::int as plays,
        count(*) filter (where event = 'select')::int as selects, count(*) filter (where event = 'delivered')::int as delivered
      from (
        select event, lane, unnest(coalesce(reel_ids, array[library_id])) as id from brain_feedback
        where created_at > now() - make_interval(days => ${LEARNED_DAYS}) and event in ('shown', 'play', 'select', 'delivered')
          and (library_id is not null or reel_ids is not null) and own_picture is not true
      ) used
      group by id, lane`;
    const counts = new Map();
    for (const row of rows) {
      const entry = counts.get(row.id) ?? { learned: zero(), learnedLanes: {} };
      tallyInto(entry.learned, row);
      if (row.lane) entry.learnedLanes[row.lane] = learnedOf(row);
      counts.set(row.id, entry);
    }
    for (const entry of counts.values()) entry.learned = learnedOf(entry.learned);
    return counts;
  } catch (cause) {
    console.error('learned counts:', cause);
    return new Map();
  }
}

const zero = () => ({ shown: 0, plays: 0, selects: 0, delivered: 0 });
function tallyInto(to, row) {
  to.shown += row.shown; to.plays += row.plays; to.selects += row.selects; to.delivered += row.delivered;
}
/** What the page's nudges read: out of how many cards shown (`shown`), how much was downloaded (`won`). */
export const learnedOf = counts => ({ shown: offered(counts.shown, counts.plays), won: won(counts.selects, counts.delivered) });

/**
 * What the shelf learns from, as for pictures (how often shown, `shown`, and how much of that was downloaded, `won`), over the same days:
 *   cards: for each row of the shelf, each kind of card it deals (the `look` feedback keeps: a treatment's variant, a Window palette,
 *          a Silhouette figure, a Riso ink set, a live look). `{ [row]: { [kind]: counts } }`
 *   rows:  each row (template) as a whole, which orders the shelf. `{ [row]: counts }`
 *   lanes: both again for each lane the brain chose for the song. `{ [lane]: { cards, rows } }`
 * Never stops the library from loading.
 */
export async function learnedShelf() {
  try {
    const rows = await db()`
      select lane, row_id, look, count(*) filter (where event = 'shown')::int as shown, count(*) filter (where event = 'play')::int as plays,
        count(*) filter (where event = 'select')::int as selects, count(*) filter (where event = 'delivered')::int as delivered
      from brain_feedback
      where created_at > now() - make_interval(days => ${LEARNED_DAYS}) and event in ('shown', 'play', 'select', 'delivered') and row_id is not null
      group by lane, row_id, look`;
    const shelf = { cards: {}, rows: {}, lanes: {} };
    const add = (to, row) => tallyInto((to[row.row_id] ??= zero()), row);
    const addCard = (to, row) => tallyInto(((to[row.row_id] ??= {})[row.look] ??= zero()), row);
    for (const row of rows) {
      const lane = row.lane ? (shelf.lanes[row.lane] ??= { cards: {}, rows: {} }) : null;
      add(shelf.rows, row);
      if (lane) add(lane.rows, row);
      if (row.look) { addCard(shelf.cards, row); if (lane) addCard(lane.cards, row); }
    }
    const finish = ({ cards, rows: byRow }) => ({
      cards: Object.fromEntries(Object.entries(cards).map(([row, kinds]) => [row, Object.fromEntries(Object.entries(kinds).map(([kind, counts]) => [kind, learnedOf(counts)]))])),
      rows: Object.fromEntries(Object.entries(byRow).map(([row, counts]) => [row, learnedOf(counts)])),
    });
    return { ...finish(shelf), lanes: Object.fromEntries(Object.entries(shelf.lanes).map(([lane, part]) => [lane, finish(part)])) };
  } catch (cause) {
    console.error('learned shelf:', cause);
    return { cards: {}, rows: {}, lanes: {} };
  }
}

/**
 * The pictures of a Director's reel: for each id, in order, what the cloud renderer needs to draw it, as a link it can fetch (half an hour: a render
 * queues and runs in chunks) and, for a clip, its shots. Null for an id that is not an approved, ready item, so a reel is never drawn with a hole.
 */
export async function libraryReel(ids) {
  const rows = await db()`select id, kind, shots, subject, angle from library_items where id = any(${ids}::uuid[]) and arrived and ready and status = 'approved'`;
  const found = new Map(rows.map((row) => [row.id, row]));
  return Promise.all(ids.map(async (id) => {
    const row = found.get(id);
    if (!row) return null;
    const mix = { ...(row.subject ? { subject: row.subject } : {}), ...(row.angle ? { angle: row.angle } : {}) };
    if (row.kind === 'photo') return { kind: 'photo', url: await signedDownload(keyOf(id), null, 1800), ...mix };
    return { kind: 'clip', url: await signedDownload(motionKey(id), null, 1800), ...(row.shots ? { shots: row.shots } : {}), ...mix };
  }));
}

/** What a render needs of an approved item, read from storage: `{ photo }` (with `cutout` once it has one) or `{ motion }`. Null when it is not approved and ready. */
export async function libraryMedia(id) {
  const [row] = await db()`select kind, cutout from library_items where id = ${id} and arrived and ready and status = 'approved'`;
  if (!row) return null;
  if (row.kind !== 'photo') return { motion: await getObject(motionKey(id)) };
  return { photo: await getObject(keyOf(id)), ...(row.cutout ? { cutout: await getObject(cutoutKey(id)) } : {}) };
}

/** Removes a tag from the list and from every item that has it. */
export async function removeTag(name) {
  const sql = db();
  await sql`update library_items set tags = array_remove(tags, ${name}) where ${name} = any (tags)`;
  const [row] = await sql`delete from library_tags where name = ${name} returning name`;
  return Boolean(row);
}
