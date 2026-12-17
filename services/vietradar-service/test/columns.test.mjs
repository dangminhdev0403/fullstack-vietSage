import assert from 'node:assert/strict';
import test from 'node:test';
import { COLUMNS, parsePilot, toCsv } from '../src/columns.mjs';

test('exports a stable UTF-8 header, blank nulls and numeric zeros in order', () => {
  const header =
    'market,hotel_name,category,address,phone,website,latitude,longitude,entity_keyword,overture_id,matching_records,room_count,room_count_source_url,first_seen,radar_id,status,assignee';
  assert.deepEqual(COLUMNS, header.split(','));
  assert.equal(toCsv([]), '\uFEFF' + header + '\r\n');
  const row = {
    market: 'Hội An',
    latitude: 0,
    longitude: -1.5,
    room_count: null,
    assignee: 'An',
    owner: 'ignored',
  };
  assert.equal(toCsv([row]), '\uFEFF' + header + '\r\nHội An,,,,,,0,-1.5,,,,,,,,,An\r\n');
});

test('escapes commas, quotes and embedded line breaks and preserves phone text', () => {
  const csv = toCsv([
    { hotel_name: 'A, "B"', address: 'Dòng 1\r\nDòng 2', phone: '0123456' },
    { phone: '+84123456' },
  ]);
  assert.ok(csv.includes(',"A, ""B""",,"Dòng 1\r\nDòng 2",\'0123456,'));
  assert.ok(csv.includes(",,,,'+84123456,"));
});

test('spreadsheet formulas are inert even after whitespace or invisible characters', () => {
  for (const text of ['=1+1', '+2', '-1', '@SUM(A1)', ' \t=2', '\u200B+3', '＝4']) {
    assert.ok(toCsv([{ hotel_name: text }]).includes(",'" + text + ','));
  }
  assert.ok(toCsv([{ address: '=SUM(1,2)' }]).includes('"\'=SUM(1,2)"'));
});

test('rejects malformed quotes and changed data even with the right row count and headers', () => {
  assert.throws(() => parsePilot('"oops'), /Định dạng/);
  const line = 'Sa Pa,"A, ""B""",,,"0123",,0,1,,abc,1,';
  const file = [COLUMNS.slice(0, 12).join(','), ...Array(60).fill(line)].join('\r\n');
  assert.throws(() => parsePilot('\uFEFF' + file + '\r\n'), /không khớp/);
});
