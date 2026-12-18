import { createHash } from 'node:crypto';
import { transaction, verifyDatabase } from './store.mjs';

const sql = `ALTER TABLE catalog
  ADD COLUMN sales_decision text CHECK (sales_decision IN ('KEEP','DUPLICATE','REVIEW')),
  ADD COLUMN sales_reason text,
  ADD COLUMN related_ids text,
  ADD COLUMN geo_status text CHECK (geo_status IN ('LAND','COAST','OUT'))`;

export async function migrateSales(pool) {
  const hash = createHash('sha256').update(sql.replaceAll('\r\n','\n')).digest('hex');
  await transaction(pool, async c => {
    await verifyDatabase(c);
    await c.query("SELECT pg_advisory_xact_lock(hashtext('radar:migrations'))");
    const { rows: [old] } = await c.query('SELECT checksum FROM radar_migrations WHERE version=2');
    if (old && old.checksum !== hash) throw Error('Sales migration checksum mismatch');
    if (old) return;
    await c.query(sql);
    await c.query('INSERT INTO radar_migrations VALUES(2,$1)', [hash]);
  });
}
