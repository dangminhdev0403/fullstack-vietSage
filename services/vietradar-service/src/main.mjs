import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { database, migrate, verifyDatabase, publish } from './store.mjs';
import { parsePilot } from './columns.mjs';
import { createChannels } from './channels.mjs';
import { startWorkers, synchronize, handleEvent } from './worker.mjs';
import { api } from './http.mjs';

async function main(env, mode = 'serve') {
  const pool = database(env);
  try {
    await verifyDatabase(pool);
    if (mode === 'migrate') return await migrate(pool);
    if (mode === 'pilot') {
      if (!process.argv[3]) throw new Error('Missing pilot CSV');
      const rows = parsePilot(await readFile(process.argv[3], 'utf8'));
      const created = await publish(
        pool,
        { release: '2026-11-18.0', jobId: 'job_NgXmdMYsqbQ4JfZv4hdDqLMnIIsP', rows },
        [],
        true,
      );
      console.log('Validated pilot', rows.length, created ? 'loaded' : 'already present');
      return;
    }
    if (mode === 'dry-run') return console.log(await synchronize(pool, [], env, true));
    if (mode === 'sync' && env.VIETRADAR_SYNC_ENABLED !== 'true') throw new Error('Sync disabled');
    const channels = createChannels(env);
    if (
      channels.length &&
      (env.RADAR_CUTOVER !== 'confirmed' || !(env.RADAR_ACTOR_SECRET?.length >= 32))
    )
      throw new Error('Provider handover required');
    if (
      channels.length &&
      (await pool.query('SELECT pilot FROM releases ORDER BY imported_at DESC LIMIT 1')).rows[0]?.pilot !== false
    )
      throw new Error('Publish a verified full release before enabling channels');
    if (mode === 'sync') return console.log(await synchronize(pool, channels, env));
    if (mode !== 'serve') throw new Error('Unknown mode');
    const lease = await pool.connect();
    const stop = new AbortController();
    let server;
    try {
      lease.on('error', () => {
        process.exitCode = 1;
        stop.abort();
      });
      if (
        !(await lease.query("SELECT pg_try_advisory_lock(hashtext('radar:runtime')) AS ok")).rows[0].ok
      )
        throw new Error('Duplicate instance');
      const telegram = channels.find((ch) => ch.receive);
      server = api(pool, env.RADAR_API_TOKEN, telegram && {
        secret: env.RADAR_BRIDGE_SECRET,
        async receive(update) {
          const event = await telegram.receive(update);
          return event ? handleEvent(pool, telegram, env.RADAR_ACTOR_SECRET, event) : false;
        },
      });
      server.listen(Number(env.RADAR_PORT || 8097), env.RADAR_BIND || '127.0.0.1');
      await once(server, 'listening');
      console.log(
        'RADAR_READY',
        server.address().port,
        'channels',
        channels.map((ch) => ch.name),
      );
      process.once('SIGTERM', () => stop.abort());
      process.once('SIGINT', () => stop.abort());
      const tasks = startWorkers(pool, channels, env, stop.signal);
      if (!stop.signal.aborted) await once(stop.signal, 'abort');
      server.close();
      await Promise.all(tasks);
    } finally {
      if (server?.listening) server.close();
      lease.release(true);
    }
  } finally {
    await pool.end();
  }
}
main(process.env, process.argv[2]).catch((e) => {
  console.error('RADAR_FAILED', e.code?.match?.(/^[A-Z0-9_]+$/)?.[0] || e.name);
  process.exitCode = 1;
});
