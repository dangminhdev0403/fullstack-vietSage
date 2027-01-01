// One-time local provisioning, against the existing VietSage container only.
import { spawnSync } from 'node:child_process';
import { randomBytes, pbkdf2Sync, createHash, createHmac } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('../../../secrets/docker/vietradar-server.env', import.meta.url));
function psql(sql) {
  const result = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      'vietsage-postgres',
      'sh',
      '-c',
      'exec psql -qXAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres',
    ],
    { input: sql, encoding: 'utf8' },
  );
  if (result.status !== 0)
    throw new Error('Local PostgreSQL provisioning failed. Check database ownership.');
  return result.stdout.trim();
}
if (
  existsSync(path) ||
  psql(
    "SELECT 1 FROM pg_database WHERE datname='vietsage_radar'; SELECT 1 FROM pg_roles WHERE rolname='vietradar_app'",
  )
)
  throw new Error('Existing database, role or configuration. Refusing to overwrite.');
if (psql("SELECT count(*) FROM pg_database WHERE datname='vietsage_auth'") !== '1')
  throw new Error('Expected VietSage PostgreSQL cluster');
const published = spawnSync('docker', ['port', 'vietsage-postgres', '5432/tcp'], { encoding: 'utf8' });
const ports = new Set(published.stdout?.trim().split(/\r?\n/).map(line => line.match(/:(\d+)$/)?.[1]));
const [port] = ports;
if (published.status !== 0 || ports.size !== 1 || !port || Number(port) < 1 || Number(port) > 65535)
  throw new Error('Expected one published PostgreSQL port');
const secret = () => randomBytes(32).toString('hex');
const password = secret(),
  salt = randomBytes(16);
const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
const hmac = (label) => createHmac('sha256', salted).update(label).digest();
const stored = createHash('sha256').update(hmac('Client Key')).digest('base64');
const verifier =
  'SCRAM-SHA-256$4096:' +
  salt.toString('base64') +
  '$' +
  stored +
  ':' +
  hmac('Server Key').toString('base64');
writeFileSync(
  path,
  [
    'RADAR_DATABASE_URL=postgresql://vietradar_app:' + password + '@127.0.0.1:' + port + '/vietsage_radar',
    'RADAR_API_TOKEN=' + secret(),
    'RADAR_ACTOR_SECRET=' + secret(),
    'VIETRADAR_SYNC_ENABLED=false',
    'VIETRADAR_ZALO_ENABLED=false',
    'VIETRADAR_TELEGRAM_ENABLED=false',
    '',
  ].join('\n'),
  { flag: 'wx', mode: 0o600 },
);
psql(
  "CREATE ROLE vietradar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '" +
    verifier +
    "';\n" +
    'CREATE DATABASE vietsage_radar OWNER vietradar_app;\n' +
    'REVOKE ALL ON DATABASE vietsage_radar FROM PUBLIC;\n' +
    'GRANT CONNECT ON DATABASE vietsage_radar TO vietradar_app;',
);
console.log('Provisioned vietsage_radar on vietsage-postgres. External features disabled.');
