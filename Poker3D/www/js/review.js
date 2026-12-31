/* review.js — 판 복기: 내 결정을 봇이 쓰는 계산과 견준다.  전역: Review
 *
 * 결정하는 동안 Engine.advise 를 불러 둔다. 내 패와 그때까지 공개된 정보만 쓰므로 나중에 깔린 카드나 남의 패는 섞이지 않는다.
 *   Review.prep(H)           내 차례가 됐다(계산을 시작한다)
 *   Review.start(H, no)      새 판          Review.note(H, a)   내 행동 a 를 두기 직전에
 *   Review.end({ d, name })  판이 끝났다 → { dec, good }        Review.last  방금 끝난 판(결정이 없었으면 null)
 *   Review.head(r)           단추에 쓸 한 줄 { t, c }            Review.draw(el, r?)  '복기' 화면
 */
(function () {
'use strict';
const KEEP = 30, PART = 6, FULL = 6, LEAST = 3, STREET = ['프리플랍', '플랍', '턴', '리버'], WORD = { fold: '폴드', check: '체크', call: '콜', raise: '레이즈' };
const list = []; let cur = null, at = 0, job = null;
const sample = H => { const l = []; for (let i = 0; i < PART; i++) l.push(Engine.advise(H, 0, 1)); return l; };      // 하나씩 물어야 봇이 섞어 쓰는 크기를 알 수 있다(평균은 아무도 안 쓰는 크기가 된다)
/* 계산은 내 차례 동안 조금씩 나눠서 한다(누르는 순간에 화면이 멈칫하지 않게). 일찍 누르면 모자란 만큼만 마저 한다 */
function prep(H) {
  if (job) clearInterval(job.t);
  const j = job = { H, k: H.history.length, parts: [], t: 0 };
  j.t = setInterval(() => { if (job !== j || j.parts.length >= FULL || H.history.length !== j.k) { clearInterval(j.t); return; } try { j.parts.push(sample(H)); } catch (e) { clearInterval(j.t); } }, 110);
}
function advice(H) {
  if (!job || job.H !== H || job.k !== H.history.length) { if (job) clearInterval(job.t); job = { H, k: H.history.length, parts: [], t: 0 }; }
  const ps = job.parts; clearInterval(job.t); job = null;
  while (ps.length < LEAST) ps.push(sample(H));
  const p = { fold: 0, check: 0, call: 0, raise: 0 }, all = ps.flat(), sizes = []; let eq = 0;
  for (const r of all) { for (const k in p) p[k] += r.p[k] / all.length; eq += r.eq / all.length; if (r.p.raise) sizes.push(r.size); }
  sizes.sort((a, b) => a - b);
  return { p, eq, sizes, size: sizes.length ? sizes[sizes.length >> 1] : 0 };
}
const fmt = n => Math.round(n).toLocaleString('ko-KR'), pc = x => Math.round(x * 100);
const rai = d => d.bet ? '벳' : '레이즈', word = (t, d) => t === 'raise' ? rai(d) : WORD[t];
function judge(d) {
  const f = d.p[d.type], top = ['fold', 'check', 'call', 'raise'].reduce((a, b) => d.p[b] > d.p[a] ? b : a);
  d.best = top;
  const close = d.street > 0 && d.toCall > 0 && (d.type === 'call' || d.type === 'fold') && top !== 'raise' && Math.abs(d.eq - d.price) < 0.05;
  d.v = f >= 0.3 || d.type === top ? 'good' : f >= 0.1 || close ? 'ok' : 'bad';
  /* 올린 것은 맞았는데 크기가 많이 달랐다. 봇도 크기를 섞어 쓰니 여섯에 하나라도 비슷하게 올렸으면 괜찮다 */
  if (d.v === 'good' && d.type === 'raise' && d.size) {
    const k = d.eff / d.size, add = d.eff - d.toCall, same = d.sizes.filter(x => d.eff > x * 0.5 && d.eff < x * 2.2).length >= d.sizes.length / 6;
    if (d.allIn ? k > 3 && add > 1.8 * d.pot : !same && k > 1) { d.v = 'ok'; d.big = k > 4 ? 2 : 1; }      // 올인은 남은 칩이 팟에 견줘 아주 많을 때만
    else if (!d.allIn && !same && k < 1) {
      if (d.size < d.max * 0.8 || (d.street && add < d.pot * 0.25)) { d.v = 'ok'; d.big = -1; }
      else d.jam = true;                                        // 스택이 짧아 봇은 바로 올인했다: 보통 크기로 올린 것도 나쁘지 않다
    }
  }
}
/* 이 결정으로 놓친 값의 어림(칩). 단추 한 줄에는 그 판에서 가장 큰 실수를 보여 준다 */
function cost(d) {
  const e = d.street ? d.eq : Math.pow(0.35 + 0.5 * (1 - d.pct) * (1 - d.pct), Math.max(1, Math.min(3, d.opp)));      // 프리플랍의 eq 는 승률이 아니라 패의 순위라 따로 어림한다
  const call = e * (d.pot + d.toCall) - d.toCall, up = Math.max(0.1 * d.pot, (2 * e - 1) * (d.size - d.toCall));        // up = 올렸으면 더 받았을(밀어냈을) 값
  return Math.max(0.02 * d.pot, d.type === 'fold' ? Math.max(0, call) + (d.best === 'raise' ? up : 0) : d.best === 'raise' ? up : d.type === 'call' ? -call : (1 - e) * d.put - e * d.pot);
}
function why(d) {
  const s = [];
  if (d.street === 0) {
    s.push('시작 패 상위 ' + Math.max(1, pc(d.pct)) + '%' + (d.opp > 1 ? ', 상대 ' + d.opp + '명' : '') + (d.type === 'check' ? ' · 공짜' : ''));
    if (d.v === 'bad') s.push(d.type === 'fold' ? d.best === 'call' && d.price < 0.25 ? '싸게 볼 자리' : d.best === 'raise' && d.ups < 2 ? '올리고 들어갈 패' : '접기 아까운 패'
      : d.best === 'fold' ? d.shove ? '올인을 받기엔 약한 패' : d.ups > 1 ? '여러 번 오른 판치고 약한 패' : d.ups ? '레이즈를 받기엔 약한 패' : d.back > 2 && d.pct < 0.5 ? '뒤에 ' + d.back + '명 남은 자리치고 약한 패' : '들어가기엔 약한 패'
      : d.type === 'raise' ? '올리면 더 센 패만 남는 자리' : d.type === 'check' ? '올려 볼 만한 패' : '콜보다 레이즈가 나은 패');
  }
  else {
    s.push('이길 확률 ' + (pc(d.eq) < 1 ? '1% 미만' : '약 ' + pc(d.eq) + '%') + (d.toCall > 0 ? ' · 콜에 필요한 확률 ' + pc(d.price) + '%' : ''));
    if (d.type === 'fold' && d.v === 'bad') s.push(d.price < 0.2 ? '싸게 볼 자리' : d.eq - d.price > 0.12 ? '접기 아까운 패' : d.eq > d.price ? '콜할 만한 값' : '쉽게 접을 자리는 아님');
    else if (d.type === 'call' && d.best === 'fold' && d.v !== 'good') s.push(d.price - d.eq > 0.03 ? '값에 비해 모자란 패' : '거의 본전인 자리');
    else if ((d.type === 'check' || d.type === 'call') && d.best === 'raise' && d.v !== 'good') s.push(d.eq > 0.55 ? '앞설 때 팟을 키울 기회' : '밀어내 볼 만한 자리');
    else if (d.type === 'raise' && d.v === 'bad') s.push(d.best === 'check' ? '올려도 약한 패만 접는 자리' : d.best === 'fold' ? '올려서 버티기엔 약한 패' : '올리면 더 센 패만 남는 자리');
  }
  if (d.jam) s.push('짧은 스택이면 바로 올인');
  if (d.big) s.push(d.size < d.max * 0.8 ? '보통 크기 ' + fmt(d.size) : '보통 크기 팟의 절반');
  return s.join('<br>');
}
const verdict = d => d.v === 'good' ? '좋음' : d.v === 'ok' ? d.big ? (d.big > 1 ? '너무 큼' : d.big > 0 ? '조금 큼' : '조금 작음') : '무난' : word(d.best, d) + ' 추천';
const Review = window.Review = {
  last: null, prep,
  start(H, no) { cur = { no, ds: [], cards: null, board: null, d: 0, name: '' }; },
  note(H, a) {
    if (!cur) return;
    try {
      const L = H.legal(0), me = H.players[0], r = advice(H);
      const type = a.type === 'fold' && L.toCall <= 0 ? 'check' : a.type === 'call' && L.toCall <= 0 ? 'check' : a.type;
      const d = { street: H.street, type, to: type === 'raise' ? a.to : 0, allIn: type === 'raise' && a.to >= L.maxTo, bet: H.currentBet === 0, toCall: Math.min(L.toCall, me.chips), pot: H.potFor(0), opp: H.live().length - 1,
        p: r.p, size: r.size, sizes: r.sizes, eq: r.eq, pct: Engine.prePct(me.cards[0], me.cards[1]) };
      d.max = Math.min(L.maxTo, H.live().reduce((m, o) => o === me ? m : Math.max(m, o.chips + o.bet), 0)); d.eff = Math.min(d.to, d.max); d.put = Math.max(0, d.eff - me.bet);      // 상대가 받을 수 있는 만큼만 친 것과 같다
      d.price = d.toCall / Math.max(1, d.pot + d.toCall); judge(d); cur.ds.push(d);
      if (!d.street) { const did = H.history.filter(e => e.type !== 'sb' && e.type !== 'bb'); d.ups = did.filter(e => e.type === 'raise').length; d.back = H.live().filter(o => o !== me && !did.some(e => H.players[e.seat] === o)).length; d.shove = d.toCall > 0 && d.toCall >= me.chips; }      // 프리플랍의 까닭: 앞에서 몇 번 올렸나, 내 뒤에 몇 명 남았나, 다 걸어야 하나
      cur.cards = me.cards.slice();
    } catch (e) { if (window.console) console.warn('복기 계산 실패', e); }
  },
  end(o) {
    const c = cur; cur = null; Review.last = null; if (!c || !c.ds.length) return { dec: 0, good: 0 };
    c.d = o.d; c.name = o.name || ''; c.board = o.board.slice(); list.push(c); if (list.length > KEEP) list.shift();
    at = list.length - 1; Review.last = c;
    return { dec: c.ds.length, good: c.ds.filter(d => d.v !== 'bad').length };
  },
  /* 뻔한 프리플랍 폴드 하나뿐인 판은 복기하자고 하지 않는다 */
  worth: r => !!r && (r.ds.length > 1 || r.ds[0].v === 'bad' || r.ds[0].type !== 'fold'),
  head(r) { const b = r.ds.filter(d => d.v === 'bad').sort((x, y) => cost(y) - cost(x))[0]; if (b) return { t: STREET[b.street] + '에서 ' + word(b.type, b) + '보다 ' + word(b.best, b), c: 'bad' };
    const g = r.ds.find(d => d.v === 'ok' && d.big > 1) || r.ds.find(d => d.v === 'ok' && d.big); return g ? { t: STREET[g.street] + ' ' + (g.allIn ? '올인' : rai(g)) + (g.big > 1 ? ' 너무 큼' : g.big > 0 ? ' 조금 큼' : ' 조금 작음'), c: '' } : { t: '무난한 판', c: 'good' }; },      // 고른 것은 맞아도 크기가 어긋났으면 열었을 때의 딱지와 같은 말을 한다
  latest() { at = list.length - 1; },
  draw, list,
};
function draw(el) {
  if (!list.length) { el.innerHTML = '<p class="empty">복기할 판 없음</p>'; return; }
  at = Math.max(0, Math.min(list.length - 1, at)); const r = list[at], mini = c => { const k = Cards.css(c); return '<span class="c' + (k.red ? ' red' : '') + '">' + k.rank + k.suit + '\uFE0E</span>'; };
  let h = '<div class="rvNav"><button type="button" id="rvP" aria-label="앞 판"' + (at ? '' : ' disabled') + '>‹</button><b>' + r.no + '번째 판<small>' + (r.d ? (r.d > 0 ? '+' : '−') + fmt(Math.abs(r.d)) : '본전') + (r.name ? ' · ' + r.name : '') + '</small></b><button type="button" id="rvN" aria-label="다음 판"' + (at < list.length - 1 ? '' : ' disabled') + '>›</button></div>'
    + '<div class="rvCards"><span><small>내 패</small>' + r.cards.map(mini).join('') + '</span>' + (r.board.length ? '<span><small>보드</small>' + r.board.map(mini).join('') + '</span>' : '') + '</div>';
  for (const d of r.ds) {
    const act = d.type === 'raise' ? (d.allIn ? '올인 ' : rai(d) + ' ') + fmt(d.to) : d.type === 'call' ? '콜 ' + fmt(d.toCall) : WORD[d.type];
    const seg = [['fold', '폴드', 'f'], ['check', '체크', 'k'], ['call', '콜', 'k'], ['raise', rai(d), 'r']].filter(s => d.p[s[0]] >= 0.02);
    h += '<section class="rv ' + d.v + '"><h4>' + STREET[d.street] + ' · 팟 ' + fmt(d.pot) + '<i>' + verdict(d) + '</i></h4><div class="do">' + act + '</div><p>' + why(d) + '</p>'
      + '<div class="bars" aria-hidden="true">' + seg.map(s => '<i class="' + s[2] + '" style="flex:' + d.p[s[0]].toFixed(3) + '"></i>').join('') + '</div><div class="barsL"><span>봇이라면</span>' + seg.map(s => '<span class="' + s[2] + '">' + s[1] + ' ' + pc(d.p[s[0]]) + '%</span>').join('') + '</div></section>';
  }
  el.innerHTML = h + '<p class="fine">봇의 어림 계산 기준</p>';
  const go = n => { at += n; draw(el); el.scrollTop = 0; const b = document.getElementById(n < 0 ? 'rvP' : 'rvN'); if (b && !b.disabled) b.focus({ preventScroll: true }); };
  document.getElementById('rvP').onclick = () => go(-1); document.getElementById('rvN').onclick = () => go(1);
}
})();
