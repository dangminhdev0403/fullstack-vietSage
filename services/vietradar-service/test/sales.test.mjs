import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCommand, renderReply, renderDigest, renderReleaseNotice } from '../src/sales.mjs';
import { menuMarker } from '../src/menu.mjs';

const release = '2026-11-18.0';
const row = {
  radar_id: 'VR001',
  market: 'Hà Nội',
  hotel_name: 'Khách sạn Sóng',
  category: 'hotel',
  address: '12 Phố Mới',
  phone: '0900123456',
  website: 'https://hotel.example',
  latitude: 0,
  longitude: 105.85,
  entity_keyword: 'hotel song',
  overture_id: 'abc-123',
  matching_records: 2,
  room_count: 40,
  room_count_source_url: 'https://hotel.example/rooms',
  first_seen: '2026-11-03',
  status: 'CLAIMED',
  assignee: 'An',
};

test('ignores unrelated group chat and never mutates records from ambiguous messages', () => {
  for (const text of [
    null,
    '',
    'Hôm nay đi Hà Nội',
    'Anh nhận VR001',
    'đã gọi VR001 VR002',
    'nhận VR000',
    'nhận VR-1',
    'nhận VR001 giúp tôi',
    '@An nhận VR004',
    'a'.repeat(501),
  ]) {
    assert.equal(parseCommand(text), null, text);
  }
  assert.equal(parseCommand('@Bot Vietsage nhận VR001 hay VR002').type, 'help');
  assert.equal(parseCommand('@Bot Vietsage thống kê').type, 'stats');
  assert.doesNotMatch(
    renderReply(parseCommand('@Bot Vietsage mới khai trương')),
    /chỉ ghi nhận theo GERS|cần lịch sử GERS/,
  );
});

test('sales commands preserve stable codes beyond three digits', () => {
  assert.deepEqual(parseCommand('nhận vr1'), { type: 'claim', id: 'VR001' });
  assert.deepEqual(parseCommand('@Bot Vietsage: ĐÃ GỌI VR10000'), { type: 'called', id: 'VR10000' });
  assert.deepEqual(parseCommand('chi tiết VR 4567'), { type: 'detail', id: 'VR4567' });
  assert.deepEqual(parseCommand('cua toi trang 3'), { type: 'mine', page: 3 });
  assert.deepEqual(parseCommand('mới tháng này Hội An'), { type: 'new', market: 'Hội An', page: 1 });
});

test('normalizes searches and combines market, availability, room bounds and page', () => {
  assert.deepEqual(parseCommand('tìm Sóng tại HN'), {
    type: 'list',
    search: 'song',
    market: 'Hà Nội',
    page: 1,
  });
  assert.deepEqual(parseCommand('TP.HCM trên 100 phòng không có website có SĐT trang 2'), {
    type: 'list',
    page: 2,
    market: 'TP.HCM',
    minRooms: 101,
    hasWebsite: false,
    hasPhone: true,
  });
  assert.deepEqual(parseCommand('Sapa dưới 40 phòng có website'), {
    type: 'list',
    page: 1,
    market: 'Sa Pa',
    maxRooms: 39,
    hasWebsite: true,
  });
  assert.deepEqual(parseCommand('Đà Nẵng từ 20 đến 50 phòng'), {
    type: 'list',
    page: 1,
    market: 'Đà Nẵng',
    minRooms: 20,
    maxRooms: 50,
  });
  assert.deepEqual(parseCommand('Phú Quốc có số phòng'), {
    type: 'list',
    page: 1,
    market: 'Phú Quốc',
    hasRooms: true,
  });
  assert.equal(parseCommand('Hà Nội trang 0').type, 'help');
  assert.equal(parseCommand('từ 80 đến 10 phòng').type, 'help');
});

test('detail contains all requested data, preserves zeros and leaves missing fields blank', () => {
  const reply = renderReply(parseCommand('VR001'), {
    release,
    rows: [{ ...row, business_status: 'OPERATIONAL', owner: 'PRIVATE' }],
  });
  for (const [key, value] of Object.entries(row)) {
    if (key === 'first_seen') assert.ok(reply.includes('03/11/2026'));
    else if (key !== 'status' && key !== 'assignee') assert.ok(reply.includes(String(value)), key);
  }
  assert.ok(reply.includes('Trạng thái · Đang hoạt động'));
  assert.doesNotMatch(reply, /Phụ trách|Nhận phụ trách/);
  assert.doesNotMatch(reply, /PRIVATE/);
  const empty = renderReply(parseCommand('VR001'), {
    release,
    rows: [{ market: 'Sa Pa', overture_id: 'a', phone: null }],
  });
  assert.match(empty, /SĐT · \nWebsite · \n/);
  assert.doesNotMatch(empty, /null|undefined|chưa rõ/);
});

test('only confirms a successful claim or call', () => {
  assert.match(
    renderReply(parseCommand('nhận VR001'), { release, rows: [row] }),
    /Bạn đã nhận phụ trách/,
  );
  assert.match(
    renderReply(parseCommand('đã gọi VR001'), { release, rows: [{ ...row, status: 'CALLED' }] }),
    /Đã ghi nhận cuộc gọi/,
  );
  assert.equal(
    renderReply(parseCommand('nhận VR001'), { error: 'Đã có người nhận.' }),
    'Đã có người nhận.\nHướng dẫn · /menu',
  );
  assert.match(renderReply(parseCommand('đã gọi VR001'), { release, rows: [] }), /Không tìm thấy/);
});

test('digest distinguishes unverified first_seen from a verified zero and dates from opening', () => {
  const stats = [
    { market: 'Hà Nội', total: 10, phones: 4, websites: 3, rooms: 2, fresh: 0, verified: 0 },
  ];
  assert.doesNotMatch(renderDigest({ release, stats }), /0 mới|Mới tháng này · 0/);
  assert.doesNotMatch(renderDigest({ release, stats }), /GERS ghi nhận/);
  const verified = renderReply(
    { type: 'stats' },
    {
      release,
      stats: [
        ...stats,
        {
          market: 'Hội An',
          total: 3,
          phones: 1,
          websites: 0,
          rooms: 3,
          fresh: 2,
          qualified: 1,
          verified: 3,
        },
      ],
    },
  );
  assert.match(verified, /13 cơ sở · 2 thị trường/);
  assert.match(verified, /5 có SĐT · 3 có website · 5 có số phòng/);
  assert.match(verified, /Có dữ liệu lịch sử · 2 hồ sơ/);
  assert.match(verified, /2 mới · 1 đạt/);
  assert.match(verified, /Qua sàng lọc cho Sales · 1/);
  assert.match(verified, /Lịch sử GERS là dữ liệu bổ sung/);
  assert.match(renderDigest({ release: null }), /chờ đồng bộ BigQuery/);
});

test('paginates five at a time and keeps replies bounded', () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    ...row,
    hotel_name: '🌊'.repeat(2500),
    radar_id: 'VR00' + (i + 1),
  }));
  const result = { release, total: 6, rows };
  const reply = renderReply(parseCommand('Hà Nội'), result);
  assert.match(reply, /VR005.*\n.*\n.*trang 2/);
  assert.doesNotMatch(reply, /VR006/);
  assert.match(renderReply(parseCommand('Hà Nội trang 3'), result), /từ 1 đến 2/);
  for (const message of [reply, renderReply(parseCommand('VR001'), result)]) {
    assert.ok(message.length <= 1900 && message.isWellFormed());
  }
});

test('channel hints can be sent verbatim without changing search filters', () => {
  const data = { release:'2026-12-16.0', total:20, rows:[{...row,radar_id:'VR4164'}] };
  for (const input of ['/hoian','/hanoi','/moi','/phong 20-50','/phong 100','/tim Hilton','/cuatoi','/dienthoai Hà Nội','TP.HCM trên 100 phòng có SĐT']) {
    const cmd = parseCommand(input);
    const reply = renderReply(cmd,data,{provider:'zalo',input});
    assert.ok(reply.startsWith('VietRadar · 16/12/2026\n'));
    assert.ok(reply.includes('@Bot Vietsage /xem VR4164'));
    const next = reply.split('Sang trang 2 · ')[1];
    if (input === '/hoian') assert.equal(next,'@Bot Vietsage /hoian 2');
    assert.deepEqual(parseCommand(next),{...cmd,page:2},next);
    const middle = renderReply(parseCommand(next),data,{provider:'telegram',input:next});
    assert.ok(!middle.includes('@Bot Vietsage'));
    assert.deepEqual(parseCommand(middle.split('Về trang 1 · ')[1]),cmd);
  }
  const last = renderReply(parseCommand('/hoian 4'),data,{provider:'zalo',input:'/hoian 4'});
  assert.doesNotMatch(last,/Sang trang/);
  assert.ok(last.endsWith('@Bot Vietsage /hoian 3'));
  assert.ok(renderDigest(data,'zalo').includes('16/12/2026'));
  assert.ok(renderReply({type:'help'}, {}, {provider:'zalo'}).includes('@Bot Vietsage /hoian 2'));
  const tgNotice = renderReleaseNotice({
    release: '2026-12-16.0',
    stats: [{ market: 'Hà Nội', total: 4000, contactable: 3861, phones: 3100, websites: 2000, rooms: 500 }],
  }, 'telegram');
  assert.ok(tgNotice.startsWith(menuMarker));
  assert.match(tgNotice, /Đã cập nhật dữ liệu mới \(Kỳ T12\/2026 · 16\/12\/2026\)/);
  assert.match(tgNotice, /3861 khách sạn có thông tin liên hệ/);
  assert.match(tgNotice, /gọi \/all/);
  const zaloNotice = renderReleaseNotice({
    release: '2026-12-16.0',
    stats: [{ market: 'Hà Nội', total: 4000, contactable: 3861, phones: 3100, websites: 2000, rooms: 500 }],
  }, 'zalo');
  assert.match(zaloNotice, /@Bot Vietsage \/all/);
});
