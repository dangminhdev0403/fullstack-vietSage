/** @OnlyCurrentDoc */
const SAMPLE = 'VietRadar · Mẫu tháng 11/2026';
const HELP = 'Gắn thẻ @Bot Vietsage kèm một lệnh\n• thống kê\n• tìm Hà Nội hoặc tìm Hilton\n• TP.HCM trên 100 phòng\n• có số phòng\n• Sa Pa trang 2\n• VR001 để xem liên hệ';
const HEADER = 'market,hotel_name,category,address,phone,website,latitude,longitude,entity_keyword,overture_id,matching_records,room_count';
const PAIR = '75b13adfcf00b58a9749fe0af4b7cf8945542f612887ff8f609f6e4c6c79ab75';
const SAMPLE_HASH = '77cc4b5821fd2ced45773df8c4f9c34fe404ddc4fc99b56a0132ac26cb91ba9a';

function setupVietRadar() {
  const sheet = source_();
  const values = sheet.getRange('A1:M61').getDisplayValues();
  if (values.every(r => !r[12])) {
    // Verify the original import before assigning persistent sales references.
    if (hash_(JSON.stringify(values.map(r => r.slice(0,12)))) !== SAMPLE_HASH)
      throw new Error('Dữ liệu không khớp CSV. Kiểm tra định dạng văn bản, điện thoại và tọa độ.');
    sheet.getRange('M1:M61').setValues(values.map((_,i) => [i ? 'VR'+String(i).padStart(3,'0') : 'radar_id']));
  }
  const records = hotels_();
  const table = sheet.getRange('A1:M61');
  table.setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle')
       .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.getRange('A1:M1').setBackground('#e8eef1').setFontColor('#163343').setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(2);
  [105,248,110,240,148,250,115,115,225,200,155,120,102].forEach((w,i) => sheet.setColumnWidth(i+1,w));
  sheet.setRowHeight(1,34);
  sheet.autoResizeRows(2,60);
  if (!sheet.getFilter()) table.createFilter();
  console.log(reply_('thống kê', records));
  const dialog = HtmlService.createHtmlOutput(`
    <style>body{font:15px/1.5 Arial;color:#173441}button,input{font:inherit;margin:6px 0}
    button{background:#07594c;color:white;border:none;padding:8px 15px;border-radius:6px}</style>
    <p>60 cơ sở · 6 thị trường · 11/2026</p>
    <p>Chọn vietradar.env trên máy. Chỉ lưu hai giá trị kết nối trong User Properties của bạn. Bot chỉ trả lời nhóm VietSage Radar.</p>
    <input type="file" id="file"><br>
    <button id="start">Kết nối và kiểm tra mỗi phút</button>
    <div id="result" role="status"></div>
    <script>
    const file=document.getElementById('file'), start=document.getElementById('start'), result=document.getElementById('result');
    start.onclick=async()=>{
      const f=file.files[0];
      if(!f||f.name!=='vietradar.env'||f.size>4096){result.textContent='Hãy chọn đúng tệp vietradar.env';return}
      start.disabled=true;
      try {
        const lines=(await f.text()).trim().split(/\\r?\\n/);
        const read=k=>(lines.find(l=>l.startsWith(k+'='))||'').slice(k.length+1).trim().replace(/^["']|["']$/g,'');
        const token=read('VIETRADAR_ZALO_TOKEN'), group=read('VIETRADAR_ZALO_GROUP_ID');
        file.value='';
        result.textContent='Đang xác thực bot và nhóm…';
        google.script.run.withSuccessHandler(msg=>{result.textContent=msg})
          .withFailureHandler(()=>{result.textContent='Chưa kết nối được. Kiểm tra mục Lần thực thi.';start.disabled=false})
          .configureBot(token,group);
      } catch {result.textContent='Không đọc được tệp.';start.disabled=false}
    };
    </script>`).setWidth(440).setHeight(285);
  SpreadsheetApp.getUi().showModalDialog(dialog,'VietRadar · Kết nối Zalo');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('VietRadar')
    .addItem('Kết nối bot', 'setupVietRadar')
    .addItem('Xem trạng thái', 'radarStatus')
    .addItem('Dừng bot và gỡ kết nối', 'stopRadar').addToUi();
}

function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(b => (b & 255).toString(16).padStart(2,'0')).join('');
}

function source_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book && book.getSheetByName('hotel_scan_T11_room_count');
  if (!sheet || sheet.getLastRow() !== 61) throw new Error('Cần đúng 60 hồ sơ tháng 11 và hàng tiêu đề.');
  return sheet;
}

function hotels_() {
  const [header,...rows] = source_().getRange('A1:M61').getDisplayValues();
  if (header.join(',') !== HEADER+',radar_id' || new Set(rows.map(r=>r[12])).size !== 60)
    throw new Error('Kiểm tra cột dữ liệu và mã VR.');
  return rows.map(r=>{
    if (!/^VR\d{3}$/.test(r[12]) || !r[0] || !r[1] || (r[11] && !/^[1-9]\d*$/.test(r[11])))
      throw new Error('Kiểm tra mã, khu vực, tên và số phòng.');
    return {market:r[0],name:r[1],address:r[3],phone:r[4],website:r[5],rooms:r[11]?Number(r[11]):null,id:r[12]};
  }).sort((a,b)=>a.id.localeCompare(b.id));
}

function normalize_(s) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d')
    .replace(/[^a-z0-9]+/g,' ').trim()
    .replace(/\b(?:tp\s*hcm|hcm|(?:tp |thanh pho )?ho chi minh|sai gon|saigon)\b/g,'tp hcm')
    .replace(/\bsapa\b/g,'sa pa').replace(/\bhn\b/g,'ha noi');
}

function reply_(input, hotels) {
  let q=normalize_(input).replace(/^(?:bot\s*vietsage|vietsage|viet\s*radar)\s*/,'').trim();
  if (/^(help|menu|huong dan|tro giup|lenh)$/.test(q)) return SAMPLE+'\n'+HELP;
  if (/^(thong ke|tong quan|bao cao|stats|co bao nhieu khach san)$/.test(q)) {
    const markets = new Map();
    for (const h of hotels) markets.set(h.market,(markets.get(h.market)||0)+1);
    return [SAMPLE,hotels.length+' cơ sở lưu trú · '+markets.size+' thị trường',
      ...Array.from(markets,([name,count])=>name+' · '+count),
      '',hotels.filter(h=>h.phone).length+' có SĐT · '+hotels.filter(h=>h.website).length+' có website',
      hotels.filter(h=>h.rooms).length+'/'+hotels.length+' có số phòng',
      'Thử @Bot Vietsage Hà Nội hoặc @Bot Vietsage hướng dẫn'].join('\n');
  }
  if (/\b(moi mo|moi ghi nhan|moi xuat hien|khai truong|first seen|thang 12|moi nhat|ngay tao)\b/.test(q))
    return SAMPLE+'\nMẫu này chưa có ngày ghi nhận lần đầu hay ngày khai trương.';
  const code=q.match(/^(?:(?:xem|chi tiet|lien he|sdt|website|so phong) )?vr\s*(\d{1,3})$/);
  if (code) {
    const h=hotels.find(h=>h.id==='VR'+code[1].padStart(3,'0'));
    if (!h) return 'Không có mã này trong mẫu tháng 11/2026.';
    return [SAMPLE,h.id+' · '+h.name,h.market+' · '+(h.address||'chưa có địa chỉ'),
      'SĐT · '+(h.phone||'chưa rõ'),'Web · '+(h.website||'chưa rõ'),
      'Số phòng · '+(h.rooms||'chưa rõ')].join('\n').slice(0,1900);
  }
  const pageMatch=q.match(/(?:^| )trang (\d+)$/);
  const page=pageMatch?Number(pageMatch[1]):1;
  if(pageMatch) q=q.slice(0,pageMatch.index).trim();
  const explicit=/^(tim|quet|liet ke|danh sach|khach san|ds|xem)\b/.test(q);
  q=q.replace(/^(?:(?:tim|quet|liet ke|danh sach|ds|xem|khach san|ks|tai|o)\b *)+/,'');
  const size=q.match(/\b(tren|tu|it nhat|duoi|toi da|hon|bang) (\d+) phong\b/);
  const known=/\bco (so )?phong\b/.test(q);
  const phone=/\bco (sdt|so dien thoai)\b/.test(q);
  const web=/\bco (web|website)\b/.test(q);
  if(size) q=q.replace(size[0],'');
  q=q.replace(/\bco (?:so phong|phong|sdt|so dien thoai|web|website)\b/g,'').trim();
  const market=hotels.find(h=>normalize_(h.market)===q)?.market;
  if (!market && !explicit && !size && !known && !phone && !web) return /@/.test(input)?HELP:'';
  const matches=hotels.filter(h=>{
    if (market ? h.market!==market : q && !normalize_(h.name+' '+h.market+' '+h.address).includes(q)) return false;
    if ((phone&&!h.phone)||(web&&!h.website)||((known||size)&&!h.rooms)) return false;
    if (!size) return true;
    const n=Number(size[2]);
    return {tren:h.rooms>n,hon:h.rooms>n,tu:h.rooms>=n,'it nhat':h.rooms>=n,duoi:h.rooms<n,'toi da':h.rooms<=n,bang:h.rooms===n}[size[1]];
  });
  const pages=Math.ceil(matches.length/5);
  if (!pages) return SAMPLE+'\nKhông có hồ sơ khớp trong mẫu.'+(size?' Chỉ lọc cơ sở đã biết số phòng.':'');
  if (page<1 || page>pages) return 'Hãy chọn trang từ 1 đến '+pages+'.';
  const lines=matches.slice(5*(page-1),5*page).map(h=>h.id+' · '+h.name.slice(0,150)+' · '+(market?'':h.market+' · ')+(h.rooms?h.rooms+' phòng':'chưa rõ số phòng'));
  return [SAMPLE,(market?market+' · ':'')+matches.length+' kết quả · trang '+page+'/'+pages,...lines,
    'Gửi mã VR để xem liên hệ.'+(page<pages?' Thêm “trang '+(page+1)+'” sau lệnh để xem tiếp.':'')].join('\n');
}

function validPair_(token,group) {
  return /^\d+:[\w-]+$/.test(token) && /^[\w.-]{3,128}$/.test(group)
    && hash_(token.split(':')[0]+':'+group)===PAIR;
}

function api_(token,method,body) {
  let data;
  try {
    const r=UrlFetchApp.fetch('https://bot-api.zaloplatforms.com/bot'+token+'/'+method,{
      method:'post',contentType:'application/json',payload:JSON.stringify(body),
      muteHttpExceptions:true,followRedirects:false
    });
    data=JSON.parse(r.getContentText());
  } catch (_) { throw new Error('Zalo '+method+' không phản hồi hợp lệ.'); }
  if (method==='getUpdates' && Number(data.error_code)===408) return null;
  if (!data.ok || !data.result || (method==='sendMessage' && !data.result.message_id))
    throw new Error('Zalo '+method+' báo lỗi '+(Number(data.error_code)||'API'));
  return data.result;
}

function triggers_() {
  return ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='pollZalo');
}

function configureBot(token,group) {
  if (!validPair_(token,group)) throw new Error('Không đúng cặp bot và nhóm đã xác nhận.');
  const me=api_(token,'getMe',{});
  if (me.account_name!=='bot.OhCDuVwH' || !me.can_join_groups) throw new Error('Kiểm tra bot Vietsage.');
  hotels_();
  const lock=LockService.getUserLock();
  lock.waitLock(10000);
  try {
    const active=triggers_();
    if (!active.length) ScriptApp.newTrigger('pollZalo').timeBased().everyMinutes(1).create();
    active.slice(1).forEach(t=>ScriptApp.deleteTrigger(t));
    PropertiesService.getUserProperties().setProperties({
      vrToken:token,vrGroup:group,vrStart:String(Date.now()),vrLast:'',vrSent:'',vrSeen:'[]'
    });
    return 'Đã kết nối Bot Vietsage · VietSage Radar. Kiểm tra mỗi phút. Gắn thẻ bot và gửi “thống kê”.';
  } finally { lock.releaseLock(); }
}

function allowed_(event,group,started) {
  const m=event?.message;
  const stamp=Number(m?.date);
  return Boolean(event?.event_name==='message.text.received' && m?.chat?.chat_type==='GROUP'
    && String(m.chat.id)===group && m.from?.id && m.from.is_bot===false && m.message_id
    && typeof m.text==='string' && m.text.trim() && m.text.length<=500
    && (stamp<1e12?stamp*1000:stamp)>=Number(started));
}

function pollZalo() {
  const lock=LockService.getUserLock();
  if (!lock.tryLock(100)) return;
  try {
    const props=PropertiesService.getUserProperties();
    const cfg=props.getProperties();
    if (!cfg.vrStart || !validPair_(cfg.vrToken,cfg.vrGroup)) throw new Error('Cần kết nối bot.');
    const seen=JSON.parse(cfg.vrSeen||'[]');
    let rows;
    for (let i=0;i<4;i++) {
      const event=api_(cfg.vrToken,'getUpdates',{timeout:i?'1':'25'});
      if (!event) break;
      if (!allowed_(event,cfg.vrGroup,cfg.vrStart)) { console.log('Bỏ qua sự kiện không phù hợp.'); continue; }
      const m=event.message;
      const key=hash_(String(m.message_id)).slice(0,24);
      if (seen.includes(key)) continue;
      if (!rows) rows=hotels_();
      const answer=reply_(m.text,rows);
      if (!answer) { console.log('Không có lệnh.'); continue; }
      // Reserve before sending so an ambiguous network failure cannot duplicate a reply.
      seen.push(key);
      props.setProperty('vrSeen',JSON.stringify(seen.slice(-50)));
      api_(cfg.vrToken,'sendMessage',{chat_id:cfg.vrGroup,text:answer});
      props.setProperty('vrSent',new Date().toISOString());
      console.log('Đã trả lời trong nhóm đã ghép.');
    }
    props.setProperty('vrLast',new Date().toISOString());
  } finally { lock.releaseLock(); }
}

function radarStatus() {
  const props=PropertiesService.getUserProperties();
  const time=k=>props.getProperty(k)?Utilities.formatDate(new Date(props.getProperty(k)),'Asia/Ho_Chi_Minh','dd/MM/yyyy HH:mm:ss'):'chưa có';
  const status=['Lịch kiểm tra mỗi phút · '+triggers_().length,
    'Kiểm tra thành công · '+time('vrLast'),'Gửi thành công · '+time('vrSent')].join('\n');
  console.log(status);
  SpreadsheetApp.getActiveSpreadsheet().toast(status,'VietRadar',12);
}

function stopRadar() {
  const ui=SpreadsheetApp.getUi();
  if(ui.alert('Dừng kiểm tra và xóa kết nối Zalo của bạn?',ui.ButtonSet.YES_NO)!==ui.Button.YES) return;
  const lock=LockService.getUserLock();
  lock.waitLock(10000);
  try {
    triggers_().forEach(t=>ScriptApp.deleteTrigger(t));
    const props=PropertiesService.getUserProperties();
    ['vrToken','vrGroup','vrStart','vrSeen','vrLast','vrSent'].forEach(k=>props.deleteProperty(k));
  } finally { lock.releaseLock(); }
}
