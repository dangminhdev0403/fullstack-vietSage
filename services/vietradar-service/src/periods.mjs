const monthName = value => 'T' + Number(value.slice(5)) + '/' + value.slice(0,4);
export function parsePeriod(value='') {
  value=value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').trim();
  if (!value || value==='latest') return {latest:true};
  if (['current','hientai','hien tai','thang nay'].includes(value)) return {current:true};
  const m=value.match(/^t(0?[1-9]|1[0-2])(?:\/(20\d{2}))?(?:\s*-\s*t(0?[1-9]|1[0-2])(?:\/(20\d{2}))?)?$/);
  if (!m) return {invalid:true};
  if(m[3] && (Number(m[4]||m[2]||2000)*12+Number(m[3]) < Number(m[2]||2000)*12+Number(m[1])))return {invalid:true};
  return {from:Number(m[1]),fromYear:m[2]&&Number(m[2]),to:m[3]&&Number(m[3]),toYear:m[4]&&Number(m[4])};
}
export function resolvePeriod(request, releases, now=new Date()) {
  const current=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit'}).format(now);
  const latest=releases[0]?.release.slice(0,7);
  if (!latest && !request.current && !request.fromYear) return {error:'Dữ liệu VietRadar đang chờ đồng bộ và đối soát GERS.'};
  const year=request.fromYear || Number((latest||current).slice(0,4));
  const start=request.current ? current : request.latest ? latest : year+'-'+String(request.from).padStart(2,'0');
  const end=request.current ? current : request.latest ? latest : request.to ? (request.toYear||year)+'-'+String(request.to).padStart(2,'0') : request.fromYear ? start : latest;
  if (!start || !end || start>end) return {error:'Khoảng tháng không hợp lệ. Ví dụ: t11/2026-t1/2027.'};
  const chosen=[];
  for(let date=start;date<=end;) {
    const found=releases.find(r=>r.release.startsWith(date+'-'));
    if (!found) return {error:'Dữ liệu kỳ '+monthName(date)+' chưa được công bố trong VietRadar.'};
    if (found.pilot || found.source!=='bigquery' || found.gers_ready!==true)
      return {error:'Dữ liệu GERS kỳ '+monthName(date)+' đang chờ đồng bộ và đối soát.'};
    chosen.push(found);
    const [y,m]=date.split('-').map(Number);
    date=m===12 ? (y+1)+'-01' : y+'-'+String(m+1).padStart(2,'0');
  }
  return {releases:chosen,startDate:start+'-01',endDate:end+'-01',period:monthName(start)+(start===end?'':'–'+monthName(end))};
}
