/* stats.js — 내 전적: 앱을 닫아도 남는 기록.  전역: Stats
 *
 * 혼자 치는 홀덤 판만 센다(친구 테이블·자동 진행은 빼고). 저장: localStorage 'p3d.stats' + 새 버전이 올라올 때의 스냅숏.
 *   Stats.hand(r)            한 판의 결과. r = { d 손익, vpip, pfr, won, sd 쇼다운까지 갔나, name 이긴 족보, tour 토너먼트인가, good, dec 복기에서 봇과 맞은 결정/전체 }
 *   Stats.tourney(place, entrants, prize)   토너먼트를 마쳤다
 *   Stats.met(p)             같은 판에 앉은 상대(성격 이름은 충분히 본 뒤에 알려 준다)
 *   Stats.draw(el)           '전적' 화면을 그린다
 *   Stats.load(hot) / Stats.state()
 */
(function () {
'use strict';
const KEY = 'p3d.stats', LINE = 240, SEEN = 12;
const blank = () => ({ hands: 0, vpip: 0, pfr: 0, won: 0, sd: 0, sdw: 0, dec: 0, good: 0, net: 0, best: 0, bestN: '', worst: 0, cash: 0, step: 1, line: [0], tours: [], tn: 0, tw: 0, ti: 0 });
let S = blank(), armed = 0;
const num = v => Number.isFinite(+v) ? Math.round(+v) : 0, fmt = n => Math.round(Math.abs(n)).toLocaleString('ko-KR');
const sign = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(n), pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
function take(o) {
  const n = blank(); if (!o || typeof o !== 'object') return n;
  for (const k in n) if (typeof n[k] === 'number') n[k] = num(o[k]);
  n.step = Math.max(1, n.step); n.bestN = typeof o.bestN === 'string' ? o.bestN.slice(0, 20) : '';
  if (Array.isArray(o.line) && o.line.length) n.line = o.line.slice(-LINE - 1).map(num);
  if (Array.isArray(o.tours)) n.tours = o.tours.slice(-8).filter(t => Array.isArray(t)).map(t => [num(t[0]), num(t[1]), num(t[2])]);
  return n;
}
/* 캐시 게임 손익의 흐름. 점이 많아지면 둘에 하나만 남기고 그다음부터 두 배 간격으로 찍는다 */
function track(d) {
  S.net += d; S.cash++;
  if (S.cash % S.step) { S.line[S.line.length - 1] = S.net; return; }
  S.line.push(S.net);
  if (S.line.length > LINE) { S.line = S.line.filter((_, i) => i % 2 === 0 || i === S.line.length - 1); S.step *= 2; }
}
const Stats = window.Stats = {
  hand(r) {
    S.hands++; if (r.vpip) S.vpip++; if (r.pfr) S.pfr++; if (r.won) S.won++; if (r.sd) { S.sd++; if (r.won) S.sdw++; }
    S.dec += r.dec || 0; S.good += r.good || 0;
    if (!r.tour) { track(r.d); if (r.d > S.best) { S.best = r.d; S.bestN = r.name || ''; } if (r.d < S.worst) S.worst = r.d; }
    save();
  },
  tourney(place, entrants, prize) { S.tn++; if (place === 1) S.tw++; if (prize) S.ti++; S.tours.push([place, entrants, prize]); if (S.tours.length > 8) S.tours.shift(); save(); },
  met(p) { p.seenBy = (p.seenBy || 0) + 1; },
  draw, state: () => S, get data() { return S; },
  load(hot) { let old = null; try { old = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {} S = take(old || hot); },
};
/* ───────────── 화면 ───────────── */
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const row = (a, b, sub) => '<div><dt>' + a + '</dt><dd>' + b + (sub ? '<small>' + sub + '</small>' : '') + '</dd></div>';
const W = 320, H = 92;
function graph() {
  const L = S.line, lo = Math.min(0, ...L), hi = Math.max(0, ...L), span = hi - lo || 1, x = i => 2 + i / Math.max(1, L.length - 1) * (W - 8), y = v => 8 + (hi - v) / span * (H - 16);
  const pts = L.map((v, i) => x(i).toFixed(1) + ' ' + y(v).toFixed(1));
  return { x, y, svg: '<svg class="gr" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="캐시 게임 손익 흐름. 지금 ' + sign(S.net) + ', 가장 높을 때 ' + sign(hi) + ', 가장 낮을 때 ' + sign(lo) + '">'
    + '<line x1="0" x2="' + W + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="rgba(243,236,221,.25)" stroke-width="1" vector-effect="non-scaling-stroke"/>'
    + '<path d="M' + pts.join('L') + '" fill="none" stroke="#bd8a26" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><line class="cx" y1="0" y2="' + H + '" stroke="rgba(243,236,221,.5)" stroke-width="1" vector-effect="non-scaling-stroke" visibility="hidden"/></svg>' };
}
function draw(el) {
  const st = S, ps = Game.players.filter(p => !p.isHuman && !p.out && p.net !== 'peer'); clearTimeout(armed); armed = 0;
  if (!st.hands && !st.tn) { el.innerHTML = '<p class="empty">기록 없음</p>'; return; }
  const v = st.vpip / Math.max(1, st.hands), g = st.cash >= 5 ? graph() : null;
  let h = '<dl class="big3"><div><dt>캐시 손익</dt><dd>' + sign(st.net) + '</dd></div><div><dt>친 판</dt><dd>' + fmt(st.hands) + '</dd></div><div><dt>이긴 판</dt><dd>' + pct(st.won, st.hands) + '</dd></div></dl>';
  if (g) h += '<h3>손익 흐름</h3>' + g.svg + '<p class="fine" id="grTxt">캐시 게임 ' + fmt(st.cash) + '판</p>';
  h += '<h3>내 스타일</h3><dl class="kv">' + row('참여율', pct(st.vpip, st.hands), st.hands < 30 ? '30판부터 정확' : v > 0.4 ? '많이 들어가는 편' : v < 0.18 ? '아주 가려서 들어감' : '알맞은 편')
    + row('먼저 올린 판', pct(st.pfr, st.hands)) + row('쇼다운에서 이김', pct(st.sdw, st.sd), st.sd ? st.sd + '번 중' : '') + row('봇 계산과 맞은 결정', pct(st.good, st.dec), st.dec ? st.dec + '번 중' : '') + '</dl>';
  h += '<h3>기록</h3><dl class="kv">' + row('제일 크게 딴 판', st.best ? '+' + fmt(st.best) : '–', esc(st.bestN)) + row('제일 크게 잃은 판', st.worst ? '−' + fmt(st.worst) : '–')
    + row('토너먼트', st.tn ? st.tn + '번' : '–', st.tn ? '우승 ' + st.tw + '번 · 상금권 ' + st.ti + '번' : '') + '</dl>';
  if (st.tours.length) h += '<p class="fine">최근 순위 ' + st.tours.slice().reverse().map(t => t[0] + '위/' + t[1] + '명').join(' · ') + '</p>';
  if (ps.length) h += '<h3>지금 상대</h3><dl class="kv" id="foes"></dl>' + (ps.some(p => (p.seenBy || 0) < SEEN) ? '<p class="fine">스타일은 ' + SEEN + '판부터</p>' : '');
  h += '<button class="link" type="button" id="statClr">전적 지우기</button>';
  el.innerHTML = h;
  const foes = document.getElementById('foes');
  if (foes) for (const p of ps) {
    const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'), s = document.createElement('small'), n = p.seenBy || 0, k = Engine.notes(p);
    a.textContent = p.name; b.textContent = n >= SEEN && p.style.title ? p.style.title : '파악 중'; s.textContent = n >= SEEN ? '참여 ' + Math.round(k.vpip * 100) + '%' + (p.tilt >= 0.3 ? ' · 지금 욱함' : '') : n + '/' + SEEN + '판';
    b.append(s); d.append(a, b); foes.appendChild(d);
  }
  const svg = el.querySelector('svg.gr'), txt = document.getElementById('grTxt');
  if (svg) {
    const cx = svg.querySelector('.cx'), base = txt.textContent;
    const at = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(S.line.length - 1, Math.round((((e.clientX - r.left) / r.width) * W - 2) / (W - 8) * (S.line.length - 1)))), last = i === S.line.length - 1;
      cx.setAttribute('x1', g.x(i)); cx.setAttribute('x2', g.x(i)); cx.setAttribute('visibility', 'visible'); txt.textContent = (last ? S.cash : i * S.step) + '판째 ' + sign(S.line[i]); };
    svg.onpointermove = svg.onpointerdown = at; svg.onpointerleave = () => { cx.setAttribute('visibility', 'hidden'); txt.textContent = base; };
  }
  const c = document.getElementById('statClr');
  c.onclick = () => { if (!armed) { c.textContent = '한 번 더 누르면 삭제'; armed = setTimeout(() => { armed = 0; c.textContent = '전적 지우기'; }, 3500); return; } S = blank(); save(); draw(el); };
}
})();
