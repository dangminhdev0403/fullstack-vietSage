import { createHash } from 'node:crypto';
import { transaction,verifyDatabase } from './store.mjs';
const sql="ALTER TABLE releases ADD COLUMN source text NOT NULL DEFAULT 'legacy', ADD COLUMN gers_ready boolean NOT NULL DEFAULT false";
export async function migratePeriods(pool) {
  const hash=createHash('sha256').update(sql).digest('hex');
  await transaction(pool,async c=>{
    await verifyDatabase(c);
    await c.query("SELECT pg_advisory_xact_lock(hashtext('radar:migrations'))");
    const {rows:[old]}=await c.query('SELECT checksum FROM radar_migrations WHERE version=3');
    if(old&&old.checksum!==hash)throw Error('Period migration checksum mismatch');
    if(old)return;
    await c.query(sql);
    await c.query('INSERT INTO radar_migrations VALUES(3,$1)',[hash]);
  });
}
