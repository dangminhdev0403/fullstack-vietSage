// Candidate comparison keys stay local. BigQuery receives only equality tokens.
const normalize = value => (value || '').normalize('NFD').toLowerCase()
  .replaceAll('đ','d').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'');
function phone(value) {
  let digits = (value || '').replace(/\D/g,'').replace(/^00/,'');
  if (/^0\d{9,10}$/.test(digits)) digits = '84' + digits.slice(1);
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}
function site(value) {
  if (!value) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    const host = url.hostname.replace(/^www\./,'');
    if (!host.includes('.') || /(^|\.)(facebook\.com|booking\.com|agoda\.com|instagram\.com|google\.com|maps\.app\.goo\.gl|tripadvisor\.com|zalo\.me)$/.test(host)) return '';
    return host + url.pathname.replace(/\/+$/,'');
  } catch { return ''; }
}
export function qualify(rows, release) {
  const ids = new Set();
  const codes = new Map();
  const index = new Map();
  function token(market,kind,value) {
    if (!value) return null;
    const key = JSON.stringify([market,kind,value]);
    if (!codes.has(key)) codes.set(key,codes.size+1);
    return codes.get(key);
  }
  const records = rows.map(row => {
    const {market,geo_status:geo,overture_id:id} = row;
    if (!id || ids.has(id) || !['LAND','COAST','OUT'].includes(geo)) throw Error('Missing geography or duplicate identity');
    ids.add(id);
    const name = normalize(row.hotel_name), number = phone(row.phone), web = site(row.website);
    const addr = normalize(row.address);
    const specific = addr.length >= 10 && /\d/.test(addr) ? addr : '';
    const point = Number.isFinite(row.latitude) && Number.isFinite(row.longitude)
      ? [row.latitude,row.longitude].join(',') : '';
    const keys = [name, number, web, specific, point].map((v,i)=>token(market,i,v));
    const fresh = row.first_seen?.slice(0,7) === release.slice(0,7);
    const score = (geo==='LAND'?16:0)+(number?8:0)+(web?4:0)+(addr?2:0)+(name?1:0);
    const record = {row,id,geo,market,fresh,score,keys};
    for (const k of keys.filter(Boolean)) {
      if (!index.has(k)) index.set(k,[]);
      index.get(k).push(record);
    }
    return record;
  });
  const relevant = new Set();
  const winners = [];
  const better = (a,b) => !a.fresh || a.score>b.score || (a.score===b.score && a.id<b.id);
  for (const a of records) {
    if (!a.fresh) continue;
    relevant.add(a);
    const duplicate = [], review = [], reasons = new Set(), strong = new Set();
    if (a.geo!=='LAND') reasons.add(a.geo==='OUT'?'Ngoài lãnh thổ Việt Nam':'Tọa độ ngoài phần đất Việt Nam');
    if (!a.keys[0]) reasons.add('Thiếu tên');
    const others = new Set(a.keys.filter(Boolean).flatMap(k=>index.get(k)));
    for (const b of others) {
      if (a===b || b.geo==='OUT') continue;
      const [name,num,web,addr,point] = a.keys.map((k,i)=>!!k && k===b.keys[i]);
      if (!(name||num||web||point)) continue;
      relevant.add(b);
      if (name && (num || addr)) {
        if (better(b,a)) {
          duplicate.push(b.id);
          strong.add(num?'Trùng tên và điện thoại':'Trùng tên và địa chỉ có số');
        }
        continue;
      }
      if (name) reasons.add('Trùng tên');
      if (num) reasons.add('Chung điện thoại');
      if (web) reasons.add('Chung website');
      if (point) reasons.add('Chung tọa độ');
      review.push(b.id);
    }
    const row = a.row;
    row.sales_decision = duplicate.length?'DUPLICATE':reasons.size?'REVIEW':'KEEP';
    row.sales_reason = [...(duplicate.length?strong:reasons)].sort().join(', ') || 'Đạt bộ lọc';
    row.related_ids = (duplicate.length?duplicate:review).sort().join(', ');
    if (row.sales_decision==='KEEP') winners.push(a.id);
  }
  const inputs = [...relevant].sort((a,b)=>a.id.localeCompare(b.id)).map(a=>
    [a.id,a.market,a.fresh,a.geo,a.score,...a.keys]);
  return {inputs,winners:winners.sort()};
}

export const decisionSql = `
comparison AS (
  SELECT JSON_VALUE(v,'$[0]') AS id, JSON_VALUE(v,'$[1]') AS market,
    CAST(JSON_VALUE(v,'$[2]') AS BOOL) AS fresh, JSON_VALUE(v,'$[3]') AS geo,
    CAST(JSON_VALUE(v,'$[4]') AS INT64) AS quality,
    JSON_VALUE(v,'$[5]') AS n,JSON_VALUE(v,'$[6]') AS p,JSON_VALUE(v,'$[7]') AS w,
    JSON_VALUE(v,'$[8]') AS a,JSON_VALUE(v,'$[9]') AS xy
  FROM UNNEST(JSON_QUERY_ARRAY(@comparison)) v
),
links AS (
  SELECT c.*, k FROM comparison c, UNNEST([n,p,w,xy]) k WHERE k IS NOT NULL
),
pairs AS (
  SELECT x.id,
    IFNULL(x.n=y.n AND (x.p=y.p OR x.a=y.a),FALSE) AS strong_match,
    (NOT y.fresh OR y.quality>x.quality OR (y.quality=x.quality AND y.id<x.id)) AS preferred
  FROM links x JOIN links y ON x.k=y.k AND x.market=y.market AND x.id!=y.id
  WHERE x.fresh AND y.geo!='OUT'
),
signals AS (
  SELECT id, LOGICAL_OR(strong_match AND preferred) AS dup, LOGICAL_OR(NOT strong_match) AS weak
  FROM pairs GROUP BY id
),
decisions AS (
  SELECT id,market,CASE WHEN dup THEN 'DUPLICATE'
    WHEN geo!='LAND' OR n IS NULL OR weak THEN 'REVIEW' ELSE 'KEEP' END AS decision
  FROM comparison LEFT JOIN signals USING(id) WHERE fresh
)`;
