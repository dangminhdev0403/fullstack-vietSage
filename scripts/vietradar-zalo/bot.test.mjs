import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const bot = {};
vm.runInNewContext(readFileSync(new URL('./Code.gs', import.meta.url), 'utf8'), bot, {
  filename: 'Code.gs',
});

const hotels = [87, 100, null, null, null, null, 101, null].map((rooms, i) => ({
  id: `VR00${i + 1}`,
  name: `Hotel ${i + 1}`,
  market: i < 6 ? 'Hà Nội' : i === 6 ? 'Sa Pa' : 'TP.HCM',
  address: `${i + 1} Hàng Bạc`,
  phone: '0000000000',
  website: `https://hotel${i + 1}.example`,
  rooms,
}));
const reply = (text) => bot.reply_(text, hotels);
const results = (text) => reply(text).match(/Hotel \d+/g) ?? [];

test('statistics count the supplied hotels with or without a mention', () => {
  const summary = reply('thống kê');
  assert.match(summary, /\b8\b/);
  assert.match(summary, /Hà Nội/);
  assert.equal(reply('@Bot Vietsage thống kê'), summary);
});

test('market search supports unaccented text, aliases and five hotels per page', () => {
  const first = results('tim ha noi');
  const second = results('tim ha noi trang 2');
  assert.equal(first.length, 5);
  assert.deepEqual([...first, ...second].sort(), hotels.slice(0, 6).map((hotel) => hotel.name));
  assert.deepEqual(results('SaPa'), ['Hotel 7']);
  assert.deepEqual(results('TP.HCM'), ['Hotel 8']);
});

test('strict room filters exclude 100 rooms and unknown counts', () => {
  assert.deepEqual(results('trên 100 phòng'), ['Hotel 7']);
  assert.deepEqual(results('dưới 100 phòng'), ['Hotel 1']);
});

test('an ID returns hotel contact details and unrelated chat gets no reply', () => {
  const detail = reply('VR001');
  const { name, address, phone, website } = hotels[0];
  for (const field of [name, address, phone, website]) assert.ok(detail.includes(field), field);
  assert.equal(reply('Mọi người ăn trưa chưa?'), '');
});

test('only human texts from the selected group at or after startup are eligible', () => {
  const started = Date.UTC(2026, 10, 1);
  const chat = { id: '123', chat_type: 'GROUP' };
  const from = { id: '456', is_bot: false };
  const message = { chat, from, date: started, message_id: '789', text: 'thống kê' };
  const allowed = (changes = {}, event_name = 'message.text.received') =>
    bot.allowed_({ event_name, message: { ...message, ...changes } }, chat.id, started);

  assert.equal(allowed(), true);
  assert.equal(allowed({ date: started + 1 }), true);
  assert.equal(allowed({ date: started - 1 }), false);
  assert.equal(allowed({ chat: { ...chat, id: '999' } }), false);
  assert.equal(allowed({ chat: { ...chat, chat_type: 'PRIVATE' } }), false);
  assert.equal(allowed({ from: { ...from, is_bot: true } }), false);
  assert.equal(allowed({}, 'message.image.received'), false);
});
