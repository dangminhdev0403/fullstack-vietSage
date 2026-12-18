// One-shot sender. No getUpdates, webhook changes, schedules or inbox access.
import { createChannels } from '../src/channels.mjs';
import { database, latest, stats, verifyDatabase, transaction } from '../src/store.mjs';
import { renderDigest } from '../src/sales.mjs';

const [provider, mode] = process.argv.slice(2);
if (!['telegram', 'zalo'].includes(provider) || !['preview', 'send'].includes(mode))
  throw Error('Expected telegram|zalo and preview|send');
const env = process.env;
const prefix = 'VIETRADAR_' + provider.toUpperCase();
const [channel] = createChannels({
  [prefix + '_ENABLED']: 'true',
  [prefix + '_TOKEN']: provider === 'telegram' && env.VIETRADAR_USE_BRIDGE_SENDER === 'true'
    ? env.TELEGRAM_BOT_TOKEN : env[prefix + '_TOKEN'],
  [prefix + '_GROUP_ID']: env[prefix + '_GROUP_ID'],
});
const pool = database(env);
try {
  await verifyDatabase(pool);
  const { body, key } = await transaction(pool, async c => {
    const head = await latest(c);
    if (!head || head.pilot) throw Error('Verified release required');
    const report = await stats(c, head.release);
    if (report.length !== 6 || !report.some(s => s.qualified > 0)) throw Error('No qualified snapshot');
    const body = renderDigest({ release: head.release, stats: report }, provider);
    const key = [channel.destination, 'digest:' + head.release];
    if (mode === 'send') {
      const result = await c.query(
        "INSERT INTO deliveries(channel,event_id,body,state) VALUES($1,$2,$3,'REVIEW') ON CONFLICT DO NOTHING",
        [...key,body]);
      if (!result.rowCount) throw Error('Delivery already recorded. Check status before retrying.');
    }
    return { body, key };
  });
  if (mode === 'preview') console.log(provider, body);
  else {
    const message = await channel.send(body);
    await pool.query("UPDATE deliveries SET state='SENT',body='',provider_id=$3,sent_at=now() WHERE channel=$1 AND event_id=$2",[...key,message]);
    console.log(provider, 'confirmed');
  }
} finally { await pool.end(); }
