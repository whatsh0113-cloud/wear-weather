// 옷날씨 아침 알림: 동작구 날씨를 받아서 ntfy 앱으로 폰 알림을 보냅니다.
const TOPIC = process.env.NTFY_TOPIC;
const APP_URL = process.env.APP_URL || '';

const URL = 'https://api.open-meteo.com/v1/forecast?latitude=37.5124&longitude=126.9393'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min'
  + '&hourly=precipitation,rain,snowfall,precipitation_probability'
  + '&timezone=Asia%2FSeoul&past_days=1&forecast_days=2';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function kind(c) { if (c == null) return '흐림'; if (c === 0) return '맑음'; if (c <= 2) return '구름 조금'; if (c === 3) return '흐림'; if (c <= 48) return '안개'; if ((c >= 71 && c <= 77) || c === 85 || c === 86) return '눈'; if (c >= 95) return '뇌우'; return '비'; }
function baseOuter(t) { if (t < -5) return '롱패딩'; if (t <= 4) return '숏패딩'; if (t <= 11) return '코트'; if (t <= 16) return '자켓'; if (t <= 19) return '가디건'; if (t <= 22) return '얇은 가디건'; return '안 입어도 됨'; }
function hk(h) { h = h % 24; return h === 0 ? '밤 12시' : h < 12 ? '오전 ' + h + '시' : h === 12 ? '낮 12시' : '오후 ' + (h - 12) + '시'; }
const r1 = v => Math.round(v * 10) / 10;

export function build(j, day) {
  const i = j.daily.time.indexOf(day);
  if (i < 0) throw new Error('오늘 날씨가 없어요');
  const mn = j.daily.temperature_2m_min[i], mx = j.daily.temperature_2m_max[i], code = j.daily.weather_code[i];
  const t = r1(mn * 0.6 + mx * 0.4);
  const lines = [`추천 아우터: ${baseOuter(t)} (기준 기온 ${t}°, 기본 기준)`];
  if (i > 0) {
    const d = Math.round((mn + mx) / 2 - (j.daily.temperature_2m_min[i - 1] + j.daily.temperature_2m_max[i - 1]) / 2);
    lines.push(d === 0 ? '어제와 비슷한 기온이에요' : `어제보다 ${Math.abs(d)}° ${d > 0 ? '따뜻해요' : '추워요'}`);
  }
  // 비·눈 시간대
  const H = j.hourly, segs = []; let cur = null;
  H.time.forEach((tm, k) => {
    if (tm.slice(0, 10) !== day) return;
    const p = H.precipitation[k] || 0, h = +tm.slice(11, 13);
    if (p >= 0.1) {
      if (!cur) { cur = { s: h, e: h + 1, mm: 0, cm: 0, rmm: 0, max: 0, prob: 0 }; segs.push(cur); }
      cur.e = h + 1; cur.mm += p; cur.rmm += H.rain[k] || 0; cur.cm += H.snowfall[k] || 0; cur.max = Math.max(cur.max, p);
      if (H.precipitation_probability && H.precipitation_probability[k] != null) cur.prob = Math.max(cur.prob, H.precipitation_probability[k]);
    } else cur = null;
  });
  for (const g of segs) {
    const type = g.cm > 0 && g.rmm > 0.2 ? '비/눈' : g.cm > 0 ? '눈' : '비';
    const time = `${hk(g.s)}~${g.e >= 24 ? '밤 12시' : hk(g.e)}`;
    const amt = type === '눈' ? `적설 약 ${r1(g.cm)}cm` : `총 ${r1(g.mm)}mm`;
    lines.push(`${type}: ${time} · ${amt}${g.prob ? ` · 확률 ${g.prob}%` : ''}`);
  }
  if (segs.length) lines.push(segs.some(g => g.cm === 0 || g.rmm > 0.2) ? '우산 챙기세요' : '미끄럼 조심하세요');
  return {
    title: `오늘 ${Math.round(mn)}° / ${Math.round(mx)}° · ${segs.length ? segs.map(g => hk(g.s) + '부터 ' + (g.cm > 0 && g.rmm <= 0.2 ? '눈' : '비')).join(', ') : kind(code)}`,
    message: lines.join('\n'),
  };
}

async function main() {
  if (!TOPIC) throw new Error('NTFY_TOPIC 비밀값이 없어요.');
  const res = await fetch(URL);
  if (!res.ok) throw new Error('날씨를 못 받았어요: ' + res.status);
  const { title, message } = build(await res.json(), today);
  const body = { topic: TOPIC, title, message, tags: ['coat'], priority: 4 };
  if (APP_URL) body.click = APP_URL;
  const send = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!send.ok) throw new Error('알림 전송 실패: ' + send.status);
  console.log('보냄:', title, '\n' + message);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
