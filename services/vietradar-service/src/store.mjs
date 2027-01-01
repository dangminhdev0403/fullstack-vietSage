import { parseExport, prepareExport } from './excel.mjs';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { renderDigest, renderReleaseNotice, renderReply, parseCommand } from './sales.mjs';
import { migrateSales } from './sales-migration.mjs';
import { migratePeriods } from './period-migration.mjs';
import { migrateBusinessStatus } from './status-migration.mjs';

export function database(env) {
  const connectionString = env.RADAR_DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== '/vietsage_radar')
    throw new Error('Expected dedicated Radar database');
  const target = new URL(connectionString);
  if (env.RADAR_LOCAL_DOCKER === 'true') {
    if (target.hostname !== '127.0.0.1' || target.port !== '5433')
      throw new Error('Unexpected local database');
    target.hostname = 'vietsage-postgres';
    target.port = '5432';
  }
  const pool = new pg.Pool({
    connectionString: target.href,
    application_name: 'vietradar',
    max: 8,
    connectionTimeoutMillis: 5000,
    statement_timeout: 60000,
    idle_in_transaction_session_timeout: 60000,
  });
  pool.on('error', () => console.error('RADAR_POOL_ERROR'));
  return pool;
}

export async function transaction(pool, work) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const value = await work(c);
    await c.query('COMMIT');
    return value;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export async function verifyDatabase(db) {
  const {
    rows: [info],
  } = await db.query('SELECT current_database() AS db,current_user AS role');
  if (info.db !== 'vietsage_radar' || info.role !== 'vietradar_app')
    throw new Error('Unsafe database target');
}
export async function migrate(pool) {
  const sql = await readFile(new URL('../migrations/001-radar.sql', import.meta.url), 'utf8');
  const hash = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
  await transaction(pool, async (c) => {
    await verifyDatabase(c);
    await c.query("SELECT pg_advisory_xact_lock(hashtext('radar:migrations'))");
    await c.query(
      'CREATE TABLE IF NOT EXISTS radar_migrations(version integer PRIMARY KEY, checksum text NOT NULL)',
    );
    const {
      rows: [old],
    } = await c.query('SELECT checksum FROM radar_migrations WHERE version=1');
    if (old && old.checksum !== hash) throw new Error('Migration checksum mismatch');
    if (!old) {
      await c.query(sql);
      await c.query('INSERT INTO radar_migrations VALUES(1,$1)', [hash]);
    }
  });
  await migrateSales(pool);
  await migratePeriods(pool);
  await migrateBusinessStatus(pool);
}

export async function latest(c) {
  return (await c.query('SELECT * FROM releases ORDER BY imported_at DESC LIMIT 1')).rows[0];
}
const markets = new Set(['Hà Nội', 'Sa Pa', 'Phú Quốc', 'Đà Nẵng', 'Hội An', 'TP.HCM']);
function normalize(r, pilot, i) {
  if (!markets.has(r.market) || typeof r.overture_id !== 'string' || !r.overture_id.trim())
    throw new Error('Invalid hotel identity');
  for (const key of [
    'phone',
    'website',
    'address',
    'hotel_name',
    'category',
    'entity_keyword',
    'room_count_source_url',
    'sales_decision',
    'sales_reason',
    'related_ids',
    'geo_status',
    'business_status',
  ])
    if (r[key] != null && typeof r[key] !== 'string') throw new Error('Invalid text column');
  if (
    !pilot &&
    r.room_count != null &&
    !/^https:\/\/www\.openstreetmap\.org\/(way|node|relation)\/\d+$/.test(r.room_count_source_url)
  )
    throw new Error('Missing room evidence');
  const search_key = [r.hotel_name, r.address, r.phone, r.entity_keyword]
    .join(' ')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('đ', 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return { ...r, search_key, ordinal: i + 1 };
}
const fresh = "to_char(c.first_seen,'YYYY-MM')=left(c.release,7)";
const inScope = "c.geo_status IS DISTINCT FROM 'OUT'";
const qualified = fresh + " AND c.sales_decision='KEEP' AND " + inScope;
const contactableHotel =
  "c.category='hotel' AND " +
  inScope +
  " AND (nullif(btrim(c.phone),'') IS NOT NULL OR nullif(btrim(c.website),'') IS NOT NULL OR nullif(btrim(c.address),'') IS NOT NULL)";

export async function stats(c, release) {
  return (
    await c.query(
      'SELECT market,count(*)::int total,count(phone)::int phones,count(website)::int websites,' +
        'count(room_count)::int rooms,count(first_seen)::int verified,' +
        'count(*) FILTER(WHERE ' + fresh + ')::int fresh,' +
        'count(*) FILTER(WHERE ' + qualified + ')::int qualified,' +
        'count(*) FILTER(WHERE ' + contactableHotel + ')::int contactable ' +
        'FROM catalog c WHERE release=$1 GROUP BY market ORDER BY market',
      [release],
    )
  ).rows;
}

export async function publish(pool, { release, jobId, rows,source='legacy',gersReady=false }, channels = [], pilot = false) {
  if (
    !/^\d{4}-\d\d-\d\d\.\d+$/.test(release) ||
    !jobId ||
    !Array.isArray(rows) ||
    new Set(rows.map((r) => r.market)).size !== 6 ||
    (pilot && rows.length !== 60)
  )
    throw new Error('Incomplete release');
  const data = rows.map((r, i) => normalize(r, pilot, i));
  return transaction(pool, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('radar:catalog'))");
    const prev = await latest(c);
    if (
      prev &&
      ((!prev.pilot && pilot) || release.localeCompare(prev.release, 'en', { numeric: true }) < 0)
    )
      throw new Error('Stale release');
    if (prev?.release === release && prev.pilot === pilot) return false;
    if (prev && pilot) throw new Error('Pilot only allowed on empty catalog');
    if (prev?.pilot && prev.release === release) {
      await c.query('DELETE FROM catalog WHERE release=$1', [release]);
      await c.query('DELETE FROM releases WHERE release=$1', [release]);
    }
    await c.query(
      'INSERT INTO releases(release,job_id,pilot,row_count,imported_at,source,gers_ready) VALUES($1,$2,$3,$4,clock_timestamp(),$5,$6)',
      [release, jobId, pilot, data.length,source,gersReady],
    );
    const payload = JSON.stringify(data);
    await c.query(
      'INSERT INTO hotels(overture_id) SELECT s.overture_id FROM jsonb_to_recordset($1) AS s(overture_id text,ordinal int) ' +
        'LEFT JOIN hotels h USING(overture_id) WHERE h.code IS NULL ORDER BY s.ordinal ON CONFLICT DO NOTHING',
      [payload],
    );
    if (pilot) {
      const {
        rows: [match],
      } = await c.query(
        'SELECT count(*)::int n FROM hotels h JOIN jsonb_to_recordset($1) AS s(overture_id text,radar_id text) ON h.overture_id=s.overture_id AND h.radar_id=s.radar_id',
        [payload],
      );
      if (match.n !== 60) throw new Error('Pilot VR code mismatch');
    }
    await c.query(
      'INSERT INTO catalog(release,overture_id,market,hotel_name,category,address,phone,website,latitude,longitude,' +
        'entity_keyword,matching_records,room_count,room_count_source_url,first_seen,search_key,' +
        'sales_decision,sales_reason,related_ids,geo_status,business_status) ' +
        "SELECT $1,overture_id,market,nullif(hotel_name,''),nullif(category,''),nullif(address,''),nullif(phone,'')," +
        "nullif(website,''),latitude,longitude,entity_keyword,matching_records,room_count,room_count_source_url,first_seen,search_key," +
        'sales_decision,sales_reason,related_ids,geo_status,business_status ' +
        'FROM jsonb_populate_recordset(NULL::catalog,$2)',
      [release, payload],
    );
    if (prev && !prev.pilot) {
      // Only added IDs are looked up again in GERS.
      await c.query(
        'UPDATE catalog cur SET first_seen=prior.first_seen FROM catalog prior ' +
          'WHERE cur.release=$1 AND prior.release=$2 AND cur.overture_id=prior.overture_id ' +
          'AND cur.first_seen IS NULL AND prior.first_seen IS NOT NULL',
        [release, prev.release],
      );
    }
    if (!pilot && channels.length) {
      const report = await stats(c, release);
      for (const channel of channels)
        await c.query('INSERT INTO deliveries(channel,event_id,body) VALUES($1,$2,$3)', [
          channel,
          'digest:' + release,
          renderReleaseNotice({ release, stats: report }, channel.split(':')[0]),
        ]);
    }
    return true;
  });
}

const fields =
  'c.market,c.hotel_name,c.category,c.address,c.phone,c.website,c.latitude,c.longitude,c.entity_keyword,' +
  "c.overture_id,c.matching_records,c.room_count,c.room_count_source_url,to_char(c.first_seen,'YYYY-MM-DD') AS first_seen," +
  'c.sales_decision,c.sales_reason,c.related_ids,c.geo_status,c.business_status,h.radar_id,h.status,h.assignee';
export async function find(c, cmd, actor) {
  const head = await latest(c);
  if (!head) return {};
  const result = { release: head.release + (head.pilot ? ' · Mẫu 60 hồ sơ' : ''), page: cmd.page || 1 };
  const params = [head.release],
    filters = ['c.release=$1'];
  const add = (expr, val) => {
    params.push(val);
    filters.push(expr + '$' + params.length);
  };
  if (cmd.type === 'stats') return { ...result, stats: await stats(c, head.release) };
  if (['called', 'claim', 'mine'].includes(cmd.type) && !actor) throw new Error('Missing actor');
  if (cmd.type === 'called' || cmd.type === 'claim') {
    const record = (
      await c.query(
        'SELECT h.* FROM hotels h JOIN catalog c USING(overture_id) ' +
          'WHERE h.radar_id=$1 AND c.release=$2 FOR UPDATE OF h',
        [cmd.id, head.release],
      )
    ).rows[0];
    if (!record) return result;
    if (record.assignee && record.assignee !== actor)
      return { error: 'Hồ sơ đã có người khác phụ trách.' };
    if (cmd.type === 'called' && !record.assignee)
      return { error: 'Bạn cần nhận hồ sơ trước khi ghi đã gọi.' };
    const status = cmd.type === 'called' ? 'CALLED' : 'CLAIMED';
    if (!record.assignee || (record.status !== status && status === 'CALLED')) {
      await c.query('UPDATE hotels SET assignee=$1,status=$2 WHERE overture_id=$3', [
        actor,
        status,
        record.overture_id,
      ]);
      await c.query('INSERT INTO activity(overture_id,actor,action) VALUES($1,$2,$3)', [
        record.overture_id,
        actor,
        status,
      ]);
    }
  }
  if (cmd.id) add('h.radar_id=', cmd.id);
  if (cmd.type === 'list') filters.push(inScope);
  if (cmd.type === 'mine') add('h.assignee=', actor);
  if (cmd.market) add('c.market=', cmd.market);
  if (cmd.minRooms != null) add('c.room_count>=', cmd.minRooms);
  if (cmd.maxRooms != null) add('c.room_count<=', cmd.maxRooms);
  if (cmd.search) add('c.search_key LIKE ', '%' + cmd.search + '%');
  for (const [key, col] of [
    ['hasRooms', 'room_count'],
    ['hasWebsite', 'website'],
    ['hasPhone', 'phone'],
  ])
    if (cmd[key] != null) filters.push('c.' + col + (cmd[key] ? ' IS NOT NULL' : ' IS NULL'));
  if (cmd.type === 'new') {
    const verified = await c.query(
      'SELECT 1 FROM catalog c JOIN hotels h USING(overture_id) WHERE ' +
        filters.join(' AND ') +
        ' AND first_seen IS NOT NULL LIMIT 1',
      params,
    );
    if (!verified.rowCount) return { error: 'Chưa có ngày ghi nhận GERS cho phạm vi này.' };
    filters.push(qualified);
  }
  const from = ' FROM catalog c JOIN hotels h USING(overture_id) WHERE ' + filters.join(' AND ');
  const total = (await c.query('SELECT count(*)::int AS n' + from, params)).rows[0].n;
  const rows = (
    await c.query(
      'SELECT ' + fields + from + ' ORDER BY h.code LIMIT 5 OFFSET $' + (params.length + 1),
      [...params, 5 * (result.page - 1)],
    )
  ).rows;
  return { ...result, rows, total };
}

export async function exportPage(c, release, after, onlyQualified = false) {
  return (
    await c.query(
      'SELECT h.code,' +
        fields +
        ' FROM catalog c JOIN hotels h USING(overture_id) ' +
        'WHERE c.release=$1 AND h.code>$2 ' + (onlyQualified ? 'AND ' + qualified : '') +
        ' ORDER BY h.code LIMIT 500',
      [release, after],
    )
  ).rows;
}

export async function syncLeadsPage(c, after = 0, limit = 1000) {
  const head = await latest(c);
  if (!head || head.pilot) return { release: null, rows: [], nextAfter: null };
  const cap = Math.min(Math.max(1, Number(limit) || 1000), 2000);
  const { rows } = await c.query(
    'SELECT h.code::int AS code,h.radar_id,c.overture_id,c.market,c.hotel_name,c.address,c.phone,c.website,' +
      'c.room_count,c.room_count_source_url,c.business_status,' +
      "coalesce(to_char(c.first_seen,'YYYY-MM-DD'),left(c.release,10)) AS first_seen " +
      'FROM catalog c JOIN hotels h USING(overture_id) ' +
      'WHERE c.release=$1 AND h.code>$2 AND ' +
      contactableHotel +
      ' ORDER BY h.code LIMIT $3',
    [head.release, Math.max(0, Number(after) || 0), cap],
  );
  return {
    release: head.release,
    jobId: head.job_id,
    source: head.source ?? 'bigquery',
    gersReady: Boolean(head.gers_ready),
    rows,
    nextAfter: rows.length === cap ? rows.at(-1).code : null,
  };
}

export async function accept(pool, channel, event, actor) {
  const request = parseExport(event.text);
  const cmd = request || parseCommand(event.text);
  if (!cmd) return false;
  return transaction(pool, async (c) => {
    const key = [channel, 'msg:' + event.id];
    const insert = await c.query(
      "INSERT INTO deliveries(channel,event_id,body) VALUES($1,$2,'') ON CONFLICT DO NOTHING",
      key,
    );
    if (!insert.rowCount) return false;
    const provider = channel.split(':')[0];
    const body = request ? await prepareExport(c, request, provider)
      : renderReply(cmd, await find(c, cmd, actor), { provider, input: event.text, actor });
    await c.query('UPDATE deliveries SET body=$3 WHERE channel=$1 AND event_id=$2', [...key, body]);
    return true;
  });
}
