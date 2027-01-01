import { createHash } from 'node:crypto';
import { transaction, verifyDatabase } from './store.mjs';

const sql = "ALTER TABLE catalog ADD COLUMN business_status text";

export async function migrateBusinessStatus(pool) {
  const hash = createHash('sha256').update(sql).digest('hex');
  await transaction(pool, async (c) => {
    await verifyDatabase(c);
    await c.query("SELECT pg_advisory_xact_lock(hashtext('radar:migrations'))");
    const { rows: [old] } = await c.query('SELECT checksum FROM radar_migrations WHERE version=4');
    if (old && old.checksum !== hash) throw Error('Business status migration checksum mismatch');
    if (old) return;
    await c.query(sql);
    await c.query('INSERT INTO radar_migrations VALUES(4,$1)', [hash]);
  });
}
