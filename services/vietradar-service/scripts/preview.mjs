// Local operator preview. No bot token, polling, or provider call.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';
loadEnvFile(fileURLToPath(new URL('../../../secrets/docker/vietradar-server.env', import.meta.url)));
const args = process.argv.slice(2);
const mode = args[0];
const path =
  mode === '--csv'
    ? '/v1/sales.csv'
    : mode === '--status'
      ? '/v1/status'
      : '/v1/search?q=' + encodeURIComponent(args.join(' ') || 'thống kê');
const response = await fetch('http://127.0.0.1:8097' + path, {
  headers: { Authorization: 'Bearer ' + process.env.RADAR_API_TOKEN },
  redirect: 'error',
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw Error('VietRadar HTTP ' + response.status);
if (mode === '--csv') {
  await writeFile(args[1], new Uint8Array(await response.arrayBuffer()), { flag: 'wx' });
  console.log('Đã xuất báo cáo');
} else {
  const result = await response.json();
  console.log(mode === '--status' ? result : result.text);
}
