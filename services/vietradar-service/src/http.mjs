import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { once } from 'node:events';
import { find, latest, exportPage, syncLeadsPage, transaction } from './store.mjs';
import { parseCommand, renderReply } from './sales.mjs';
import { toCsv } from './columns.mjs';

const digest = (value) => createHash('sha256').update(value).digest();
export function api(pool, token, bridge) {
  if (!token || token.length < 32) throw new Error('Missing private service token');
  const expected = digest('Bearer ' + token);
  const bridgeToken = bridge && digest('Bearer ' + bridge.secret);
  return createServer(async (req, res) => {
    const reply = (code, obj) => {
      res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(obj));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (bridge && req.method === 'POST' && url.pathname === '/telegram') {
        if (!timingSafeEqual(bridgeToken, digest(req.headers.authorization || '')))
          return reply(401, { error: 'UNAUTHORIZED' });
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 65536) return reply(413, { error: 'TOO_LARGE' });
          chunks.push(chunk);
        }
        let update;
        try {
          update = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          return reply(400, { error: 'INVALID_JSON' });
        }
        return reply(200, { ok: true, accepted: await bridge.receive(update) });
      }
      if (req.method !== 'GET') return reply(405, { error: 'METHOD' });
      if (url.pathname === '/health') {
        await pool.query('SELECT 1 FROM releases LIMIT 1');
        return reply(200, { ok: true });
      }
      if (!timingSafeEqual(expected, digest(req.headers.authorization || '')))
        return reply(401, { error: 'UNAUTHORIZED' });
      if (url.pathname === '/v1/sync-leads') {
        const after = Number(url.searchParams.get('after') || 0);
        const limit = Number(url.searchParams.get('limit') || 1000);
        if (!Number.isInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 2000)
          return reply(400, { error: 'INVALID_CURSOR' });
        return reply(200, await transaction(pool, (c) => syncLeadsPage(c, after, limit)));
      }
      if (url.pathname === '/v1/status') {
        const {
          rows: [info],
        } = await pool.query(
          "SELECT (SELECT count(*) FROM deliveries WHERE state='REVIEW') AS review," +
            "(SELECT count(*) FROM deliveries WHERE state='PENDING') AS pending," +
            "(SELECT coalesce(sum(bytes),0) FROM radar_budget WHERE month=date_trunc('month',now() AT TIME ZONE 'America/Los_Angeles')::date) AS reserved_bytes," +
            '(SELECT state FROM sync_runs ORDER BY day DESC LIMIT 1) AS last_sync',
        );
        return reply(200, { ...info, current: await latest(pool) });
      }
      if (url.pathname === '/v1/sales.csv') {
        return await transaction(pool, async (client) => {
          await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
          const head = await latest(client);
          if (!head) return reply(404, { error: 'NO_RELEASE' });
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Disposition': 'attachment; filename="vietradar-' + head.release + '.csv"',
          });
          let after = 0;
          while (!res.destroyed) {
            const rows = await exportPage(client, head.release, after, url.searchParams.get('scope') === 'qualified');
            const csv = toCsv(rows);
            if (!res.write(after ? csv.slice(csv.indexOf('\n') + 1) : csv)) {
              await once(res, 'drain', { signal: AbortSignal.timeout(10000) });
            }
            if (rows.length < 500) break;
            after = rows.at(-1).code;
          }
          return res.end();
        });
      }
      if (url.pathname !== '/v1/search') return reply(404, { error: 'NOT_FOUND' });
      const command = parseCommand(url.searchParams.get('q') ?? 'thống kê');
      if (!command || ['claim', 'called', 'mine'].includes(command.type))
        return reply(400, { error: 'READ_ONLY' });
      const result = await transaction(pool, (c) => find(c, command));
      return reply(200, { ...result, text: renderReply(command, result, { input: url.searchParams.get('q') }) });
    } catch {
      if (res.headersSent) res.destroy();
      else reply(503, { error: 'RADAR_UNAVAILABLE' });
    }
  });
}
