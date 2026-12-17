import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/overture.py', import.meta.url));

export async function fetchOverture({ lastRelease, dryRun, stage }, execute = run) {
  const mode = dryRun ? 'probe' : stage ? 'stage' : 'sync';
  const { stdout } = await execute('python', ['-B', script, lastRelease || '', mode], {
    env: Object.fromEntries(
      ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'SystemRoot', 'USERPROFILE'].filter(k => process.env[k])
        .map(k => [k, process.env[k]]),
    ),
    maxBuffer: 64 * 1024 * 1024,
    timeout: 90 * 60 * 1000,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}
