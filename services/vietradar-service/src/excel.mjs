import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { displayDate } from './sales.mjs';

export const markets = new Map([
  ['hoian','Hội An'], ['hanoi','Hà Nội'], ['sapa','Sa Pa'],
  ['danang','Đà Nẵng'], ['hochiminh','TP.HCM'], ['phuquoc','Phú Quốc'], ['all',null],
]);
export const marker = 'EXCEL:';

export function parseExport(text) {
  const match = text?.trim().toLowerCase().match(/^\/([a-z]+)(?:\s+(.+))?$/);
  if (!match || !markets.has(match[1])) return null;
  const [, key, args = ''] = match;
  if (/^\d+$|^trang \d+$/.test(args) && key !== 'all') return null;
  const parts = args.match(/^(?:t(0?[1-9]|1[012])(?:\s*-\s*t(0?[1-9]|1[012]))?)?(?:\s*(\d{1,5})p)?$/);
  if (!parts || Number(parts[2]) < Number(parts[1]) || Number(parts[3]) === 0) return { invalid:true };
  return { key, from:Number(parts[1]) || null, to:Number(parts[2]) || null, rooms:Number(parts[3]) || null };
}

export async function prepareExport(db, request, provider) {
  const prefix = provider === 'zalo' ? '@Bot Vietsage ' : '';
  if (request.invalid) return 'Ví dụ · ' + prefix + '/hoian t11 hoặc ' + prefix + '/hoian t11-t12';
  const { rows } = await db.query('SELECT release,pilot FROM releases ORDER BY release DESC');
  if (!rows.length) return 'Chưa có bản quét.';
  const newest = rows[0].release;
  const year = newest.slice(0,4);
  const end = request.to ?? Number(newest.slice(5,7));
  const start = request.from ?? end;
  const chosen = [];
  for (let i=start; i<=end; i++) {
    const month = year + '-' + String(i).padStart(2,'0');
    const found = rows.filter(r => r.release.startsWith(month + '-'));
    if (!found.length) return 'Chưa có bản quét T' + i + '/' + year + '. Bản mới nhất · ' + displayDate(newest);
    chosen.push(...found);
  }
  if (!chosen.length) return 'Bản mới nhất · ' + displayDate(newest) + '. Thử ' + prefix + '/' + request.key;
  return marker + JSON.stringify({ ...request, releases:chosen, year, start, end });
}

export async function report(db, job) {
  const { key, rooms, releases, year, start, end } = job;
  if (!markets.has(key)) throw Error('Unknown market');
  const market = markets.get(key);
  const { rows } = await db.query(
    "SELECT c.market,c.hotel_name,c.address,c.phone,c.website,c.room_count,c.category," +
    "to_char(c.first_seen,'YYYY-MM-DD') AS first_seen,c.release,c.latitude,c.longitude," +
    "c.room_count_source_url,c.entity_keyword,c.matching_records,c.overture_id,c.sales_decision " +
    'FROM catalog c WHERE c.release=ANY($1::text[]) ' +
    "AND ($2::text IS NULL OR c.market=$2) AND c.geo_status IS DISTINCT FROM 'OUT' " +
    'ORDER BY c.release DESC,c.market,c.hotel_name,c.overture_id', [releases.map(r => r.release),market]);
  const unique = new Map();
  for (const row of rows) {
    const newer = unique.get(row.overture_id);
    if (!newer) {
      unique.set(row.overture_id,row);
      continue;
    }
    for (const field of ['phone','website','address']) if (!newer[field]) newer[field] = row[field];
    if (newer.room_count == null && row.room_count != null) {
      newer.room_count = row.room_count;
      newer.room_count_source_url = row.room_count_source_url;
    }
  }
  // Apply the latest decision after merging, so an older sample cannot revive a duplicate.
  const results = [...unique.values()]
    .filter(row => row.sales_decision !== 'DUPLICATE' && (!rooms || row.room_count >= rooms))
    .map(({sales_decision, ...place}) => place);
  const collator = new Intl.Collator('vi', {numeric:true});
  results.sort((a,b) => collator.compare(a.market,b.market) || collator.compare(a.hotel_name,b.hotel_name));
  const period = 'T' + start + (start === end ? '' : '-T' + end);
  const sample = releases.filter(r=>r.pilot).map(r=>displayDate(r.release));
  const note = (sample.length ? 'Bản mẫu ' + sample.join(', ') + ' chỉ có 60 hồ sơ trên 6 vùng. ' : '') +
    'Đã gộp theo mã Overture và loại hồ sơ xác định trùng. Tháng tính theo bản quét.';
  const title = (market || '6 thị trường') + ' · ' + period + '/' + year + (rooms ? ' · từ ' + rooms + ' phòng' : '');
  const filename = 'VietRadar_' + key + '_' + period + '_' + year + (rooms ? '_' + rooms + 'p' : '') + '.xlsx';
  return { title, note, filename, rows:results };
}

export function workbook(payload) {
  return new Promise((resolve,reject) => {
    const proc = spawn('python',[fileURLToPath(new URL('../scripts/workbook.py',import.meta.url))],
      { timeout:90000, windowsHide:true, env:{ PATH:process.env.PATH, PYTHONUTF8:'1', PYTHONDONTWRITEBYTECODE:'1' } });
    const chunks = [];
    proc.stdout.on('data',chunk=>chunks.push(chunk));
    proc.stderr.resume();
    proc.on('error',reject);
    proc.stdin.on('error',reject);
    proc.on('close',code=>{
      const data = Buffer.concat(chunks);
      if (code !== 0 || data.length < 4 || data.readUInt16LE(0) !== 0x4b50) return reject(Error('Workbook generation failed'));
      resolve(data);
    });
    proc.stdin.end(JSON.stringify(payload));
  });
}

export async function deliverExport(db, channel, body) {
  const payload = await report(db, JSON.parse(body.slice(marker.length)));
  if (!payload.rows.length) return channel.send(payload.title + '\nKhông có hồ sơ khớp trong các bản quét đã chọn.');
  const caption = payload.title + ' · ' + payload.rows.length + ' hồ sơ\n' + payload.note;
  let file;
  try { file = await workbook(payload); }
  catch { return channel.send('Chưa tạo được tệp Excel. Vui lòng thử lại sau.'); }
  return channel.sendFile(file, payload.filename, caption);
}
