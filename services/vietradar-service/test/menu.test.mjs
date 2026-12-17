import test from 'node:test';
import assert from 'node:assert/strict';
import { commands } from '../src/menu.mjs';
import { parseCommand as parse } from '../src/sales.mjs';
test('all menu actions are safe on tap and work with Zalo mention', () => {
  for(const {command} of commands) {
    const cmd = parse('/'+command);
    assert.ok(cmd && !['claim','called'].includes(cmd.type), command);
    assert.deepEqual(parse('@Bot Vietsage /'+command),cmd);
  }
  assert.deepEqual(parse('/dienthoai Hà Nội trang 2'), {type:'new',page:2,market:'Hà Nội',hasPhone:true});
  assert.deepEqual(parse('/hanoi'),parse('mới tháng này Hà Nội'));
  assert.deepEqual(parse('/phong 20-50'),parse('từ 20 đến 50 phòng'));
  assert.equal(parse('/dagoi VR1234').type,'called');
  assert.equal(parse('/nhan VR1234').type,'claim');
  assert.equal(parse('/dagoi VR1234 VR005'),null);
  assert.equal(parse('/xem VR1234').type,'detail');
});
