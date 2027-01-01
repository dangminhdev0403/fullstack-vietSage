import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parsePeriod, resolvePeriod } from './periods.mjs';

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
  const room=args.match(/(?:^|\s)(\d{1,5})p$/);
  const period=parsePeriod(room ? args.slice(0,room.index).trim() : args);
  if(period.invalid || (room && Number(room[1])===0)) return {invalid:true};
  return {key,...period,rooms:room ? Number(room[1]) : null};
}

export async function prepareExport(db, request, provider, now=new Date()) {
  const prefix=provider==='zalo'?'@Bot Vietsage ':'';
  if(request.invalid) return 'Ví dụ · '+prefix+'/hoian t11/2026-t12/2026 hoặc '+prefix+'/all current';
  const {rows}=await db.query('SELECT release,pilot,source,gers_ready FROM releases ORDER BY release DESC');
  const period=resolvePeriod(request,rows,now);
  if(period.error)return period.error;
  return marker+JSON.stringify({...request,...period});
}

export async function report(db, job) {
  const { key, rooms, releases, startDate, endDate, period } = job;
  if (!markets.has(key)) throw Error('Unknown market');
  const market = markets.get(key);
  const { rows } = await db.query(
    "SELECT c.market,c.hotel_name,c.address,c.phone,c.website,c.room_count,c.category," +
    "to_char(c.first_seen,'YYYY-MM-DD') AS first_seen,c.release,c.latitude,c.longitude," +
    "c.room_count_source_url,c.entity_keyword,c.matching_records,c.overture_id,c.sales_decision,c.geo_status " +
    'FROM catalog c WHERE c.release=ANY($1::text[]) ' +
    "AND ($2::text IS NULL OR c.market=$2) AND c.first_seen >= $3::date AND c.first_seen < ($4::date + interval '1 month') " +
    'ORDER BY c.release DESC,c.market,c.hotel_name,c.overture_id', [releases.map(r => r.release),market,startDate,endDate]);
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
    .filter(row => row.sales_decision === 'KEEP' && row.geo_status === 'LAND' && (!rooms || row.room_count >= rooms))
    .map(({sales_decision, geo_status, ...place}) => place);
  const collator = new Intl.Collator('vi', {numeric:true});
  results.sort((a,b) => collator.compare(a.market,b.market) || collator.compare(a.hotel_name,b.hotel_name));
  const note='Mới tính theo lần đầu GERS ghi nhận trong kỳ; ngày khai trương chưa được xác minh. Nguồn: Overture Places và GERS, đối soát qua BigQuery.';
  const title=(market||'6 thị trường')+' · '+period+(rooms?' · từ '+rooms+' phòng':'');
  const filename='VietRadar_'+key+'_'+startDate.slice(0,7)+'_'+endDate.slice(0,7)+(rooms?'_'+rooms+'p':'')+'.xlsx';
  return { title, note, filename, rows:results };
}

export function workbook(payload) {
  return new Promise((resolve,reject) => {
    const proc = spawn(process.env.RADAR_PYTHON || 'python',[fileURLToPath(new URL('../scripts/workbook.py',import.meta.url))],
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
