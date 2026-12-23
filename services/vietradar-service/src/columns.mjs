import { createHash } from 'node:crypto';

const PILOT_COLUMNS = [
  'market',
  'hotel_name',
  'category',
  'address',
  'phone',
  'website',
  'latitude',
  'longitude',
  'entity_keyword',
  'overture_id',
  'matching_records',
  'room_count',
];
export const COLUMNS = Object.freeze([
  ...PILOT_COLUMNS,
  'room_count_source_url',
  'first_seen',
  'radar_id',
  'status',
  'assignee',
]);

function csvCell(value, column) {
  if (value == null || value === '') return '';
  let text = String(value);
  if (column === 'phone' || (typeof value === 'string' && /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(text))) {
    text = "'" + text;
  }
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function toCsv(rows) {
  const lines = [COLUMNS.join(',')];
  for (const row of rows) lines.push(COLUMNS.map((key) => csvCell(row[key], key)).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

const PILOT_HASH = '77cc4b5821fd2ced45773df8c4f9c34fe404ddc4fc99b56a0132ac26cb91ba9a';
const NUMERIC = new Set(['latitude', 'longitude', 'matching_records', 'room_count']);

// The pinned November file has one record per line and may end with a bare empty field.
function pilotLine(line) {
  const input = line + ',';
  const field = /(?:"((?:[^"]|"")*)"|([^",]*)),/y;
  const values = [];
  while (field.lastIndex < input.length) {
    const match = field.exec(input);
    if (!match) throw new Error('Định dạng CSV không hợp lệ.');
    values.push(match[1]?.replaceAll('""', '"') ?? match[2]);
  }
  return values;
}

export function parsePilot(text) {
  const matrix = text
    .replace(/^\uFEFF/, '')
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .map(pilotLine);
  const hash = createHash('sha256').update(JSON.stringify(matrix)).digest('hex');
  if (hash !== PILOT_HASH) throw new Error('Dữ liệu không khớp mẫu VietRadar tháng 11.');
  return matrix.slice(1).map((values, index) => {
    const row = {};
    PILOT_COLUMNS.forEach((key, i) => {
      const value = values[i];
      row[key] = value === '' ? null : NUMERIC.has(key) ? Number(value) : value;
    });
    row.room_count_source_url = null;
    row.first_seen = null;
    row.radar_id = 'VR' + String(index + 1).padStart(3, '0');
    return row;
  });
}
