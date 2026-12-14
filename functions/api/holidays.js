/* 한국 공휴일 (일정 달력 표시용)
 *
 * 구글 공개 캘린더 '대한민국의 휴일'(ICS)을 서버에서 받아 공휴일만 골라 준다.
 * 설날·추석(음력), 대체공휴일, 선거일 같은 임시 공휴일도 구글이 넣어 주는 대로 따라감.
 * 기념일(어버이날·식목일 등, DESCRIPTION 이 '기념일')은 뺌.
 * 받은 결과는 Cloudflare 캐시에 하루 보관 → 구글에는 하루 몇 번만 감.
 *
 * GET → {d: {'2026-03-02': '대체공휴일 (삼일절)', ...}, at}
 */
const ICS = 'https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics';

function parse(ics) {
  const t = ics.replace(/\r?\n[ \t]/g, '');            // ICS 줄 이어짐 풀기
  const out = {};
  for (const b of t.split('BEGIN:VEVENT').slice(1)) {
    const d = (b.match(/DTSTART;VALUE=DATE:(\d{8})/) || [])[1];
    let s = (b.match(/\nSUMMARY:(.*)/) || [])[1];
    const desc = (b.match(/\nDESCRIPTION:(.*)/) || [])[1] || '';
    if (!d || !s || !desc.startsWith('공휴일')) continue;
    s = s.trim().replace(/\\,/g, ',');
    const sub = /^쉬는 날\s*(.+)$/.exec(s);                // 구글 표기 '쉬는 날 삼일절' = 대체공휴일
    if (sub) s = '대체공휴일 (' + sub[1] + ')';
    const k = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8);
    out[k] = out[k] && out[k] !== s ? out[k] + ' · ' + s : s;   // 어린이날·부처님오신날 같은 날 겹침
  }
  return out;
}

export async function onRequestGet(ctx) {
  const cache = caches.default;
  const key = new Request(new URL('/api/holidays?v=1', ctx.request.url).href);
  const hit = await cache.match(key);
  if (hit) return hit;
  let body, status = 200;
  try {
    const r = await fetch(ICS, { cf: { cacheTtl: 86400 } });
    if (!r.ok) throw new Error('ics ' + r.status);
    const d = parse(await r.text());
    if (!Object.keys(d).length) throw new Error('empty');
    body = JSON.stringify({ d, at: Date.now() });
  } catch (e) {
    body = JSON.stringify({ error: String(e.message || e) }); status = 502;
  }
  const res = new Response(body, { status, headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': status === 200 ? 'public, max-age=86400' : 'no-store' } });
  if (status === 200) ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
