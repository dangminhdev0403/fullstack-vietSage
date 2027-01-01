import { deliverExport, marker } from './excel.mjs';
import { createHmac } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { fetchRelease } from './bigquery.mjs';
import { fetchVerifiedRelease } from './bigquery-pipeline.mjs';
import { fetchOverture } from './overture.mjs';
import { fetchStaged } from './staged.mjs';
import { qualify } from './qualification.mjs';
import { reserveBudget } from './budget.mjs';
import { attachGers } from './gers.mjs';
import { latest, accept, publish } from './store.mjs';
import { menuMarker } from './menu.mjs';

export async function notifyCoreSync(env, payload) {
  const base = env.VIETRADAR_CORE_SYNC_URL?.trim();
  const token = env.RADAR_API_TOKEN?.trim();
  if (!base || !token) return false;
  try {
    const res = await fetch(base, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function isLeanSyncWindow(now = new Date(), hasPublishedRelease = true) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const time = `${parts.hour}:${parts.minute}`;
  if (time < '06:00') return { eligible: false, date: `${parts.year}-${parts.month}-${parts.day}` };
  const dayNum = Number(parts.day);
  // Overture + CARTO publish monthly around the 3rd-4th Wednesday (days 15-31);
  // in days 1-14 check only Mondays/Thursdays unless no release is published yet.
  const inWindow = !hasPublishedRelease || dayNum >= 15 || parts.weekday === 'Mon' || parts.weekday === 'Thu';
  return { eligible: inWindow, date: `${parts.year}-${parts.month}-${parts.day}` };
}

export async function synchronize(pool, channels, env, dryRun = false, source) {
  const sources = { staged: fetchStaged, overture: fetchOverture, bigquery: fetchVerifiedRelease };
  const feed = env.VIETRADAR_SOURCE ?? 'staged';
  if (!Object.hasOwn(sources, feed)) throw new Error('Unknown Radar source');
  source ??= sources[feed];
  const c = await pool.connect();
  c.on('error', () => console.error('RADAR_SYNC_SESSION_FAILED'));
  try {
    const locked = (await c.query("SELECT pg_try_advisory_lock(hashtext('radar:sync')) AS ok")).rows[0]
      .ok;
    if (!locked) throw new Error('Sync already running');
    const previous = await latest(c);
    const batch = await source({
      env,
      dryRun,
      pool,
      autoMaterialize: env.VIETRADAR_AUTO_BIGQUERY !== 'false',
      lastRelease: previous?.pilot ? null : previous?.release,
      authorize: (summary) => reserveBudget(c, summary, env),
    });
    if (!batch || dryRun) return batch;
    if (source === fetchOverture) qualify(batch.rows, batch.release);
    await publish(
      pool,
      source === fetchRelease ? await attachGers(batch, env) : batch,
      channels.map((ch) => ch.destination ?? ch.name),
    );
    await notifyCoreSync(env, { type: 'release', release: batch.release });
    const { rows, ...summary } = batch;
    return { ...summary, count: rows.length };
  } finally {
    // Closing the dedicated session releases its advisory lock even after provider errors.
    c.release(true);
  }
}

export async function daily(pool, channels, env, now = new Date()) {
  const head = await latest(pool);
  const hasPublished = Boolean(head && !head.pilot);
  const { eligible, date } = isLeanSyncWindow(now, hasPublished);
  if (!eligible) return;
  const started = await pool.query(
    "INSERT INTO sync_runs(day,state) VALUES($1,'RUNNING') ON CONFLICT DO NOTHING",
    [date],
  );
  if (!started.rowCount) return;
  let status = 'BLOCKED';
  try {
    const summary = await synchronize(pool, channels, env);
    status = summary ? 'PUBLISHED' : 'UNCHANGED';
    console.log('RADAR_SYNC', summary);
  } finally {
    await pool.query('UPDATE sync_runs SET state=$2,updated_at=now() WHERE day=$1', [date, status]);
  }
}

export async function sendNext(db, channel) {
  const destination = channel.destination ?? channel.name;
  // REVIEW is committed before the provider call. Never retry an ambiguous delivery automatically.
  // Release digest notifications are delivered immediately upon scan completion.
  const {
    rows: [msg],
  } = await db.query(
    "UPDATE deliveries SET state='REVIEW' WHERE channel=$1 AND event_id=(" +
      "SELECT event_id FROM deliveries WHERE channel=$1 AND state='PENDING' " +
      'ORDER BY created_at,event_id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING event_id,body',
    [destination],
  );
  if (!msg) return false;
  const menu = msg.body.startsWith(menuMarker);
  const body = menu ? msg.body.slice(menuMarker.length) : msg.body;
  const providerId = body.startsWith(marker)
    ? await deliverExport(db, channel, body) : await channel.send(body, { menu });
  await db.query(
    "UPDATE deliveries SET state='SENT',provider_id=$3,sent_at=now(),body='' " +
      'WHERE channel=$1 AND event_id=$2',
    [destination, msg.event_id, providerId],
  );
  return true;
}

export async function pollOnce(pool, channel, secret) {
  const destination = channel.destination ?? channel.name;
  const {
    rows: [cursor],
  } = await pool.query(
    'INSERT INTO cursors(channel,start_ms) VALUES($1,$2) ' +
      'ON CONFLICT(channel) DO UPDATE SET channel=EXCLUDED.channel RETURNING *',
    [destination, Date.now()],
  );
  const { events, offset } = await channel.poll({
    startedAt: Number(cursor.start_ms),
    offset: cursor.next_offset,
  });
  for (const event of events) await handleEvent(pool, channel, secret, event);
  if (offset !== cursor.next_offset)
    await pool.query('UPDATE cursors SET next_offset=$2 WHERE channel=$1', [destination, offset]);
}
export function handleEvent(pool, channel, secret, event) {
  const actor =
    channel.name +
    '-' +
    createHmac('sha256', secret)
      .update(channel.name + ':' + event.sender)
      .digest('hex')
      .slice(0, 20);
  return accept(pool, channel.destination ?? channel.name, event, actor);
}

export async function runLoop(signal, label, task, interval) {
  while (!signal.aborted) {
    let wait = interval;
    try {
      await task();
    } catch (error) {
      console.error('RADAR_TASK_FAILED', label, /^PROVIDER_(\d{3}|NETWORK|TIMEOUT)$/.test(error.code||'')?error.code:'INTERNAL');
      wait = Math.max(interval, 10000);
    }
    try {
      await sleep(wait, null, { signal });
    } catch (e) {
      if (e.name !== 'AbortError') throw e;
    }
  }
}
export function startWorkers(pool, channels, env, signal) {
  const tasks = [];
  if (env.VIETRADAR_SYNC_ENABLED === 'true')
    tasks.push(runLoop(signal, 'sync', () => daily(pool, channels, env), 60000));
  for (const ch of channels) {
    if (!ch.receive)
      tasks.push(
        runLoop(signal, 'poll:' + ch.name, () => pollOnce(pool, ch, env.RADAR_ACTOR_SECRET), 500),
      );
    tasks.push(
      runLoop(
        signal,
        'send:' + ch.name,
        async () => {
          for (let n = 0; n < 5 && !signal.aborted; n++) {
            if (!(await sendNext(pool, ch))) break;
            await sleep(750);
          }
        },
        1500,
      ),
    );
  }
  return tasks;
}
