/* charts.js — 폰 앱 둘: 프리플랍 차트(id preflop)와 실시간 레인지(id range).  앱의 꼴은 phone.js 머리말의 계약 그대로
 *
 * 차트: 여기에는 숫자를 적어 두지 않는다. 표는 모두 Engine.chart 에서 받는다 = 컴퓨터 상대가 실제로 쓰는 뼈대 전략(9인의 앞자리 폭, 짧은 스택의 올인·폴드 표까지).
 *   판이 돌아가는 중이면 '지금 판'(내 자리 · 내가 맞은 상황 · 내 스택)을 골라 두고 판을 따라 바뀐다. 아래에서 하나라도 고르면 그 표에 멈추고, '지금 판' 단추로 돌아온다.
 * 레인지: Engine._range 가 공개된 행동만으로 추적한 확률을 13×13 농도로 보여 준다. 고른 사람이 없으면 마지막으로 베팅한 사람을 따라간다.
 * 새면 안 되는 것: 남의 홀 카드와 덱은 이 파일 어디에서도 읽지 않는다. 바닥 카드는 테이블에 펼쳐진 장수(Game.openN)까지만, 내 카드는 내가 두 장 다 본 뒤(peeked)에만 쓴다.
 * 색: 레이즈·콜·폴드는 밝기도 함께 갈린다(밝은 금 > 파랑 > 어두운 바탕). 레인지는 한 가지 색의 어두움 → 밝음. */
(function () {
'use strict';
if (!window.Phone) return;
const RK = 'AKQJT98765432', SAY = { A: '에이스', K: '킹', Q: '퀸', J: '잭', T: '텐' }, SUIT = '♠♥♦♣', SUIT_SAY = ['스페이드', '하트', '다이아', '클로버'];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const attr = (e, o) => { for (const k in o) e.setAttribute(k, o[k]); return e; };
const put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
const num = x => String(Math.round(x * 10) / 10), bb = x => (x < 20 ? num(x) : Math.round(x)) + 'BB';
const pct = p => p <= 0 ? '0%' : p < 0.01 ? '1% 미만' : p < 0.095 ? num(p * 100) + '%' : Math.round(p * 100) + '%';

/* ── 표의 169칸과 1326 조합 ── 대각선 페어, 오른쪽 위 같은 무늬, 왼쪽 아래 다른 무늬. k 는 엔진의 번호 */
const CELL = [], AT = new Int16Array(169), CA = new Uint8Array(1326), CB = new Uint8Array(1326), CK = new Uint8Array(1326);
for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
  const a = RK[Math.min(i, j)], b = RK[Math.max(i, j)], k = (12 - i) * 13 + 12 - j, say = c => SAY[c] || c;
  AT[k] = CELL.length;
  CELL.push({ k, name: a + b + (i < j ? 's' : i > j ? 'o' : ''), say: i === j ? say(a) + ' 페어' : say(a) + ' ' + say(b) + (i < j ? ' 같은 무늬' : ' 다른 무늬'), n: i === j ? 6 : i < j ? 4 : 12 });
}
const clsOf = (a, b) => { const x = a % 13, y = b % 13, hi = Math.max(x, y), lo = Math.min(x, y); return (a / 13 | 0) === (b / 13 | 0) ? hi * 13 + lo : lo * 13 + hi; };
for (let a = 0, i = 0; a < 52; a++) for (let b = a + 1; b < 52; b++, i++) { CA[i] = a; CB[i] = b; CK[i] = clsOf(a, b); }

/* ── 자리 이름 ── 프리플랍에 말하는 차례대로(맨 앞 … 빅 블라인드). dead = 이번 판에 스몰 블라인드가 없다 */
const LONG = { BB: '빅 블라인드', SB: '스몰 블라인드', BTN: '버튼', CO: '컷오프', HJ: '하이잭', LJ: '로우잭', UTG: '언더 더 건', '+1': '언더 더 건 다음 자리', '+2': '언더 더 건에서 둘째 다음 자리' };
function names(n, dead) {
  const back = ['BB'].concat(dead ? [] : 'SB', 'BTN', 'CO', 'HJ').slice(0, n), rest = n - back.length;
  return (rest ? ['UTG'].concat(rest > 2 ? ['+1', '+2'].slice(0, rest - 2) : [], rest > 1 ? 'LJ' : []) : []).concat(back.reverse());
}
/* 진행 중인 판의 자리: { seats: 말하는 차례대로의 좌석, names, me: 그 안에서 나 } */
function places(H) {
  const seats = []; for (let i = 1; i <= H.n; i++) { const s = (H.bbSeat + i) % H.n; if (H.players[s].inHand) seats.push(s); }
  return { seats, names: names(seats.length, H.sbDead), me: seats.indexOf(0) };
}
/* 테이블에서 눈에 보인 바닥 카드 수(0·3·4·5). 엔진은 딜러가 펼치기 전에 이미 알고 있으므로 H.board 의 길이를 믿으면 안 된다. 카드를 거둔 뒤에도 그 판에서 본 만큼은 남는다 */
const eye = { H: null, n: 0 };
function seen(H) { if (eye.H !== H) { eye.H = H; eye.n = 0; } eye.n = Math.max(eye.n, H.settled ? H.board.length : Math.min(Game.openN, H.board.length)); return eye.n < 3 ? 0 : eye.n; }
const myCards = () => { const me = Game.players[0]; return me && me.inHand && me.peeked && me.peeked[0] && me.peeked[1] && me.cards.length === 2 ? me.cards.slice().sort((a, b) => b % 13 - a % 13) : null; };      // 두 장 다 본 뒤에만. 표의 이름처럼 높은 카드부터
const cardEl = c => { const s = c / 13 | 0, r = '23456789TJQKA'[c % 13]; return attr(el('span', 'c' + (s === 1 || s === 2 ? ' red' : ''), (r === 'T' ? '10' : r) + SUIT[s]), { 'aria-label': SUIT_SAY[s] + ' ' + (SAY[r] || r) }); };

/* ── 두 앱이 함께 쓰는 표 ── pick(칸) 누름, hover(칸 | -1) 마우스를 올리거나 글쇠로 옮겨 다님 */
function board(pick, hover) {
  const g = attr(el('div', 'cx-g'), { role: 'grid', 'aria-rowcount': 13, 'aria-colcount': 13 }), cells = [], txt = [];
  for (let i = 0; i < 13; i++) {
    const row = attr(el('div', 'cx-r'), { role: 'row' });
    for (let j = 0; j < 13; j++) { const c = attr(el('div', 'cx-c'), { role: 'gridcell' }), b = el('b', '', CELL[i * 13 + j].name); c.tabIndex = i + j ? -1 : 0; c.dataset.i = i * 13 + j; c.append(b); row.append(c); cells.push(c); txt.push(b); }
    g.append(row);
  }
  const at = e => { const c = e.target.closest ? e.target.closest('.cx-c') : null; return c ? +c.dataset.i : -1; };
  let tab = 0; const go = i => { cells[tab].tabIndex = -1; cells[tab = i].tabIndex = 0; };
  g.addEventListener('click', e => { const i = at(e); if (i >= 0) { go(i); pick(i); } });
  g.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') { const i = at(e); if (i >= 0) hover(i); } });
  g.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hover(-1); });
  g.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -13, ArrowDown: 13 }[e.key]; if (!d && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); e.stopPropagation(); if (!d) { pick(tab); return; }
    const i = tab + d; if (i < 0 || i > 168 || Math.abs(d) === 1 && (i / 13 | 0) !== (tab / 13 | 0)) return; go(i); cells[i].focus(); hover(i);
  });
  g.addEventListener('focusout', () => hover(-1));
  const was = { mine: -1, on: -1 };
  const mark = (key, cls, i) => { if (was[key] === i) return; if (was[key] >= 0) cells[was[key]].classList.remove(cls); if (i >= 0) cells[i].classList.add(cls); was[key] = i; };
  return { el: g, cells, txt, mine: i => mark('mine', 'mine', i), on: i => mark('on', 'on', i) };
}
/* 비율 막대 + 범례: parts = [[색 이름, 글, 0~1] …] */
function bar(label) {
  const box = el('div', 'cx-mix'), line = attr(el('div', 'cx-bar'), { 'aria-hidden': 'true' }), leg = el('p', 'cx-leg'); box.append(line, leg);
  return { el: box, set(parts) {
    const n = parts.length; while (line.children.length < n) { line.append(el('i')); const s = el('span'); s.append(el('i'), el('em'), el('b')); leg.append(s); }
    let left = 100, big = 0; const p = parts.map((x, i) => { const v = Math.round(x[2] * 100); left -= v; if (x[2] > parts[big][2]) big = i; return v; }); p[big] += left;      // 반올림해도 더하면 늘 100
    for (let i = 0; i < line.children.length; i++) {
      const on = i < n, x = parts[i], a = line.children[i], s = leg.children[i]; a.hidden = !on || x[2] < 0.005; s.hidden = !on; if (!on) continue;
      a.className = 'k-' + x[0]; a.style.flexGrow = Math.max(0.01, x[2]); s.children[0].className = 'k-' + x[0]; put(s.children[1], x[1]); put(s.children[2], p[i] + '%');
    }
    attr(box, { role: 'img', 'aria-label': label + ' ' + parts.map((x, i) => x[1] + ' ' + p[i] + '%').join(', ') });
  } };
}
/* 폰 안의 크기에 맞춘다: 넓고 낮으면(가로 휴대폰) 표를 왼쪽에, 나머지를 오른쪽에 */
function fit(root, done) {
  const f = () => {
    const W = root.clientWidth, H = root.clientHeight; if (!W || !H) return;
    const wide = W >= 480 && W > H * 1.1; root.classList.toggle('wide', wide);
    const gw = Math.round(Math.min(Math.max(344, H * 1.2), W * 0.56, 400)); root.style.setProperty('--gw', gw + 'px'); root.style.setProperty('--m', Math.round((W - 12) * 1.1) + 'px');
    done(wide, wide ? W - gw - 36 : W - 12);
  };
  if (!window.ResizeObserver) { addEventListener('resize', f); setTimeout(f, 0); return () => removeEventListener('resize', f); }
  const o = new ResizeObserver(f); o.observe(root.parentNode); return () => o.disconnect();      // root 는 여기서 여백을 바꾸므로, 크기가 그대로인 바깥 칸을 본다
}

Phone.css(`.cx{flex:1;min-width:0;min-height:0;box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr);align-content:space-between;gap:6px;padding:4px 6px 8px;overflow:hidden auto;overscroll-behavior:contain;
  font:400 13px/1.35 var(--body);color:var(--ph-ink);--k-r:#cc9025;--k-c:#2f67a9;--k-f:#2a221d;--k-1:#cc9025;--k-2:#95591f;--k-3:#4683c5;--k-4:#524c47}
.cx>*{min-width:0}
.cx p{margin:0}
.cx button{-webkit-tap-highlight-color:transparent}
.cx-side{display:contents}.cx-side>*{min-width:0}.cx-mix,.cx-pick,.cx-tip{order:2}.cx-g{order:1}.cx-log{order:3}
.cx-a{grid-template-rows:auto auto minmax(299px,var(--m)) auto auto}
.cx-b{grid-template-rows:auto auto minmax(299px,var(--m)) auto auto auto}
.cx-g{display:grid;grid-template-rows:repeat(13,minmax(0,1fr));gap:1px;touch-action:manipulation}
.cx-r{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:1px}
.cx-g.out .cx-c{opacity:.5}
.cx-c{position:relative;border-radius:3px;background:var(--k-f);display:flex;align-items:center;cursor:pointer;outline:none;min-width:0}
.cx-c b{flex:1;min-width:0;text-align:center;font-weight:600;font-size:11px;line-height:1.3;letter-spacing:-.02em;color:var(--ph-sub);white-space:nowrap}
.cx-c b.two{background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent}
.cx-c.mine{z-index:1;box-shadow:0 0 0 1px var(--ph-bg),0 0 0 3px #fff8ea}
.cx-c.on{z-index:2;transform:scale(1.22);box-shadow:0 0 0 1.5px var(--ph-bg),0 0 0 2.5px rgba(243,236,221,.75),0 3px 8px rgba(0,0,0,.6)}
.cx-c.on.mine{box-shadow:0 0 0 1px var(--ph-bg),0 0 0 3px #fff8ea,0 3px 8px rgba(0,0,0,.6)}
body.keys .cx-c:focus-visible{outline:2px solid #fff8ea;outline-offset:1px;z-index:3}
.k-r{background:var(--k-r)}.k-c{background:var(--k-c)}.k-f{background:var(--k-f)}.k-1{background:var(--k-1)}.k-2{background:var(--k-2)}.k-3{background:var(--k-3)}.k-4{background:var(--k-4)}
.cx-bar{display:flex;gap:2px;height:8px;border-radius:4px;overflow:hidden}
.cx-bar i{min-width:2px;flex:1 1 0}.cx-bar .k-f{background:#4a3f38}
.cx-leg{display:flex;flex-wrap:wrap;gap:1px 12px;margin-top:5px!important;font-size:12.5px;line-height:1.4;color:var(--ph-sub)}
.cx-leg span{display:inline-flex;align-items:center;white-space:nowrap}
.cx-leg i{width:10px;height:10px;border-radius:3px;margin-right:5px;flex:none}.cx-leg .k-f{background:#4a3f38}
.cx-b .cx-leg{gap:1px 6px;justify-content:space-between}.cx-b .cx-leg i{width:9px;margin-right:4px}
.cx-leg em{font-style:normal;margin-right:4px}.cx-leg b{font-weight:600;color:var(--ph-ink);font-variant-numeric:tabular-nums}
.cx-top{display:flex;align-items:center;gap:8px;min-height:38px;padding:0 2px 0 4px}
.cx-top div{flex:1;min-width:0}
.cx-top b{display:block;font-weight:600;font-size:15px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cx-top span{display:block;font-size:12px;line-height:1.3;color:var(--ph-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cx-now{flex:none;min-height:36px;padding:0 13px 0 11px;border-radius:18px;border:1px solid var(--ph-accent);background:none;color:var(--ph-accent);font:600 12.5px/1 var(--body);display:flex;align-items:center;gap:6px;cursor:pointer}
.cx-now::before{content:"";width:7px;height:7px;border-radius:50%;box-shadow:inset 0 0 0 1.5px currentColor}
.cx-now[aria-pressed=true]{border-color:var(--ph-line);color:var(--ph-ink);background:var(--ph-card)}
.cx-now[aria-pressed=true]::before{background:var(--ph-accent);box-shadow:none}
.cx-ans{display:flex;align-items:center;gap:4px 10px;min-height:36px;padding:3px 10px;border-radius:10px;background:var(--ph-card);font-size:13px;line-height:1.3}
.cx-ans.hint{color:var(--ph-sub);font-size:12.5px}
.cx-ans .who{display:flex;align-items:center;gap:4px;font-weight:600;font-size:15px;white-space:nowrap}
.cx-ans .who small{font-weight:400;font-size:12px;color:var(--ph-sub);margin-right:3px}
.cx-ans .c{font-size:14px;padding:0 4px;border-radius:4px;line-height:1.5}
.cx-ans .f{margin-left:auto;display:flex;gap:10px;white-space:nowrap}
.cx-ans .f span{display:inline-flex;align-items:center;color:var(--ph-sub)}
.cx-ans .f span:first-child{color:var(--ph-ink);font-weight:600}
.cx-ans .f i{width:9px;height:9px;border-radius:3px;margin-right:5px}.cx-ans .k-f{background:#5a4d44}
.cx-pick{display:grid;gap:5px}
.cx-row{display:grid;grid-template-columns:28px minmax(0,1fr);align-items:center}
.cx-row>span{font-size:12px;line-height:1.2;color:var(--ph-sub)}.cx-row>span i{display:block;font-style:normal;font-size:10.5px}
.cx-seg{display:grid;grid-template-columns:repeat(var(--n,5),minmax(0,1fr));gap:3px 2px}
.cx-seg button{position:relative;min-width:0;min-height:36px;padding:0;border:0;border-radius:8px;background:var(--ph-card);color:var(--ph-ink);font:600 12.5px/1.2 var(--body);letter-spacing:-.01em;cursor:pointer;white-space:nowrap}
.cx-seg.tall button{min-height:40px}
.cx-seg i{display:block;font-style:normal;font-weight:400;font-size:10.5px;line-height:1.25;color:var(--ph-sub)}
.cx-seg button[aria-checked=true]{background:var(--ph-ink);color:#1b1512}.cx-seg button[aria-checked=true] i{color:#5b5046}
.cx-seg button:disabled{opacity:.38;cursor:default}
.cx-seg .me::after{content:"";position:absolute;top:4px;right:4px;width:5px;height:5px;border-radius:50%;background:var(--ph-accent)}
.cx-seg .me[aria-checked=true]::after{background:#a8741a}
.cx-sum{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.cx-sum div{position:relative;min-width:0;padding:5px 10px 6px;border-radius:10px;background:var(--ph-card)}
.cx-sum div>span,.cx-sum em{display:block;font-style:normal;font-size:12px;line-height:1.35;color:var(--ph-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cx-sum b{display:block;font-weight:600;font-size:19px;line-height:1.25;white-space:nowrap}
.cx-sum .my{position:absolute;right:8px;top:6px;display:flex;gap:3px}
.cx-tip{display:flex;align-items:center;gap:7px;min-height:20px;font-size:12px;color:var(--ph-sub);white-space:nowrap;padding:0 2px}
.cx-tip i{width:74px;height:9px;border-radius:3px}.cx.wide .cx-tip i{width:40px}
.cx-tip span:last-child{margin-left:auto;overflow:hidden;text-overflow:ellipsis}.cx-tip b{font-weight:600;color:var(--ph-ink)}
.cx-log{font-size:12.5px;line-height:1.6;color:var(--ph-sub);min-height:40px;padding:0 2px!important}
.cx-log b{font-weight:600;color:var(--ph-ink);margin-right:4px}.cx-log>span{display:inline-block;margin-right:10px}.cx-log .c{margin-right:3px}.cx-log .c:last-of-type{margin-right:5px}
.cx-none{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:0 28px 40px;text-align:center;color:var(--ph-sub);font:400 14px/1.5 var(--body);text-wrap:balance}
.cx-none svg{width:46px;height:46px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round;opacity:.7;margin-bottom:4px}
.cx-none b{font-weight:600;font-size:16px;color:var(--ph-ink)}
.cx.wide{column-gap:14px;grid-template-columns:var(--gw) minmax(0,1fr);align-content:stretch;overflow:hidden;padding:4px 12px 8px 10px}
.cx.wide{grid-template-rows:minmax(0,1fr)}
.cx.wide .cx-seg button{min-height:34px}.cx.wide .cx-seg.tall button{min-height:38px}
.cx.wide .cx-top span{white-space:normal}.cx-b.wide .cx-leg{font-size:12px}
.cx.wide .cx-g{grid-column:1;grid-row:1}
.cx.wide .cx-side{display:grid;grid-column:2;grid-row:1;grid-template-columns:minmax(0,1fr);align-content:start;gap:6px;min-height:0;overflow:hidden auto;overscroll-behavior:contain}
.cx-a.wide .cx-side{grid-template-rows:auto auto auto minmax(0,1fr);overflow:hidden}
.cx-a.wide .cx-pick{overflow:hidden auto;overscroll-behavior:contain;align-content:start}`);

/* ═════════════ 프리플랍 차트 ═════════════ */
const DEEP = 100, SHORT = [40, 25, 15, 10, 6];
/* 지금 보는 표. live = 지금 판을 따라간다. 아니면 n 명 · 내 자리 pos · 올린 사람 vs(없으면 undefined) · 스택 bb(0 = 지금 내 스택) */
const C = { live: true, n: 5, pos: 2, vs: undefined, bb: DEEP, pick: -1, hov: -1, now: null, ui: null };
const depth = () => C.bb || (C.now ? C.now.eff : DEEP);
/* 올인 아니면 폴드로 치는 깊이인가: 상대들도 그렇게 치는 깊이다(토너먼트는 앤티가 있는 표) */
const anteOn = () => !!(Game.tourney && Game.tourney.on && !(window.Net && Net.on)), shortAt = x => Engine.chart({ n: 5, pos: 0, stack: x, ante: anteOn() }).kind === 'jam', push = () => shortAt(depth());
/* 진행 중인 판에서 내가 맞은 프리플랍 상황. 블라인드도 안 낸 새 판이면 지난 판 것을 그대로 둔다(화면이 잠깐 딴 표로 튀지 않게) */
function liveSpot() {
  const H = Game.hand, me = Game.players[0]; if (!H || !me || !me.inHand) return null;
  if (!H.history.some(h => h.type === 'bb')) return C.now;
  let len = 0; while (len < H.history.length && !H.history[len].street) len++;      // 플랍 전에 있었던 일의 수. 그대로면 표도 그대로다
  if (C.now && C.now.H === H && C.now.len === len) { C.now.mine = myCards(); return C.now; }
  let d = null, tuned = false; try { d = Engine.chart({ hand: H, seat: 0 }); if (d) { const p = Engine.chart({ hand: H, seat: 0, plain: true }); tuned = Math.abs(total(d.r) - total(p.r)) + Math.abs(total(d.c) - total(p.c)) > 0.01; } } catch (e) { console.warn(e); }
  if (!d) return null;                      // tuned = 상대들의 공개된 버릇을 셈해서 기본 표와 눈에 띄게 달라졌다
  const P = places(H), r = P.seats.indexOf(d.raiser), first = P.seats.slice(0, P.me);
  const text = d.rz ? P.names[r] + ' ' + (d.allIn ? '올인' : d.rz === 1 ? '레이즈' : d.rz + 1 + '벳') + ' ' + bb(d.to)
    : d.limpers ? '앞에서 콜 ' + d.limpers + '명' : !d.free && !first.length ? '내가 첫 차례' : !d.free && first.every(s => Game.players[s].folded) ? '앞에서 모두 접음' : '아직 레이즈 없음';
  const more = d.rz ? Game.players[d.raiser].name + (d.callers ? ' · 콜 ' + d.callers + '명' : '') + ' · ' : '';
  /* 아래 고르기에 있는 상황이면 그 단추에도 불을 켠다: 먼저 열기(-1) · 앞사람의 레이즈 · 내 레이즈 뒤의 3벳. 림프가 끼는 등 없는 상황이면 아무것도 켜지 않는다(-2) */
  const opened = H.history.some(h => !h.street && h.seat === 0 && h.type === 'raise'), sit = d.rz === 0 ? (d.free || d.limpers ? -2 : -1) : d.rz === 1 && r < P.me ? r : d.rz === 2 && opened && r > P.me ? r : -2;
  return { H, len, d, tuned, names: P.names, me: P.me, sit, text, more, eff: d.eff, mine: myCards() };
}
const total = a => { let t = 0; for (const c of CELL) t += a[c.k] * c.n; return t / 1326; };
function chartData() {
  if (C.live && C.now) return C.now.d;
  try { return Engine.chart({ n: C.n, pos: C.pos, vs: C.vs, stack: depth(), jam: push(), ante: anteOn() }); } catch (e) { console.warn(e); return null; }
}
/* 고르기를 규칙에 맞춘다: 나 자신은 올린 사람이 될 수 없고, 빅 블라인드는 먼저 열 수 없고, 올인 표에는 뒤에서 다시 올리는 사람이 없다 */
function tidyPick() {
  if (C.vs !== undefined && (C.vs === C.pos || C.vs >= C.n || C.vs > C.pos && push())) C.vs = undefined;
  if (C.vs === undefined && C.pos === C.n - 1) C.vs = Math.max(0, C.n > 2 ? C.n - 3 : 0);
}
/* 자리 수가 바뀌면 빅 블라인드에서 센 자리를 지킨다 */
function setN(n) { if (n === C.n) return tidyPick(); const f = x => x === undefined ? x : Math.max(0, n - (C.n - x)); C.pos = f(C.pos); C.vs = f(C.vs); C.n = n; tidyPick(); }
function choose(o) {
  if (C.live && C.now) { const w = C.now, std = names(w.names.length), at = i => Math.max(0, std.indexOf(w.names[i])); C.n = w.names.length; C.pos = at(w.me); C.vs = w.sit >= 0 ? at(w.sit) : undefined; C.bb = Math.abs(w.eff - DEEP) < 0.5 ? DEEP : 0; }
  C.live = false; Object.assign(C, o); tidyPick(); drawChart();
}
/* 한 패의 비율: [[색, 글, %] …] 많은 것부터 */
function freq(d, k) {
  const r = Math.round(d.r[k] * 100), c = Math.min(100 - r, Math.round(d.c[k] * 100)), w = d.kind === 'jam' ? '올인' : '레이즈';
  return [['r', w, r], ['c', '콜', c], ['f', d.free ? '체크' : '폴드', 100 - r - c]].filter(x => x[2] > 0).sort((a, b) => b[2] - a[2]);
}
const INK = { r: '#1a1206', c: '#fffaf0', f: '#a39a8b' };
function paintCell(c, b, r, q) {
  if (r < 0.03) r = 0; if (q < 0.03) q = 0; if (r + q > 0.97) { if (r) r = 1 - q; else q = 1; }
  const seg = [['r', r], ['c', q], ['f', 1 - r - q]].filter(x => x[1] > 0.001);
  if (seg.length === 1) { c.style.background = 'var(--k-' + seg[0][0] + ')'; b.className = ''; b.style.backgroundImage = ''; b.style.color = INK[seg[0][0]]; return; }
  let a = 0; const bg = [], ink = []; for (const [k, v] of seg) { const from = (a * 100).toFixed(1) + '%', to = ((a += v) * 100).toFixed(1) + '%'; bg.push('var(--k-' + k + ') ' + from + ' ' + to); ink.push(INK[k] + ' ' + from + ' ' + to); }
  c.style.background = 'linear-gradient(90deg,' + bg.join(',') + ')'; b.className = 'two'; b.style.color = ''; b.style.backgroundImage = 'linear-gradient(90deg,' + ink.join(',') + ')';      // 칸이 갈린 자리에서 글자색도 갈린다
}
function drawChart() {
  const u = C.ui; if (!u) return;
  const live = C.live && !!C.now, d = u.d = chartData(), w = C.now, nm = live ? w.names : names(C.n), me = live ? w.me : C.pos, sit = live ? w.sit : C.vs === undefined ? -1 : C.vs;
  if (!d) return;
  const jam = d.kind === 'jam', open = !live && C.vs !== undefined && C.vs > C.pos;
  const R = total(d.r), Q = total(d.c);
  const only = R < 0.0005 && Q > 0 && d.rz && !d.free ? '콜 아니면 폴드' : jam && Q < 0.0005 && !d.free ? '올인 아니면 폴드' : '';
  put(u.title, nm[me] + ' · ' + (live ? w.text : C.vs === undefined ? (me ? '앞에서 모두 접음' : '내가 첫 차례') : nm[C.vs] + (d.allIn ? ' 올인 ' : open ? ' 3벳 ' : ' 레이즈 ') + bb(d.to)));
  put(u.sub, (live ? w.more + '유효 스택 ' : '') + bb(live ? w.eff : depth()) + (only ? ' · ' + only : live ? (w.tuned ? ' · 상대 성향 반영' : '') : open ? ' · 내가 ' + bb(d.mine || 2) + '로 연 뒤' : ''));
  u.now.style.visibility = w ? '' : 'hidden'; u.now.setAttribute('aria-pressed', live);
  if (u.drawn !== d) { u.drawn = d; for (let i = 0; i < 169; i++) { const c = CELL[i]; paintCell(u.g.cells[i], u.g.txt[i], d.r[c.k], d.c[c.k]); u.g.cells[i].setAttribute('aria-label', c.say + ', ' + freq(d, c.k).map(x => x[1] + ' ' + x[2] + '%').join(', ')); } }
  u.g.el.setAttribute('aria-label', '프리플랍 차트, ' + LONG[nm[me]] + ', ' + u.title.textContent.split(' · ').slice(1).join(', '));
  u.mix.set([['r', jam ? '올인' : '레이즈', R], ['c', '콜', Q]].filter(x => x[2] > 0.0005).concat([['f', d.free ? '체크' : '폴드', Math.max(0, 1 - R - Q)]]));
  /* 고르기 */
  const own = w && Math.abs(w.eff - DEEP) >= 0.5, st = (own ? [0] : []).concat(DEEP, SHORT), on = live || !C.bb ? own ? 0 : DEEP : C.bb;
  u.stack.set(st.map(x => ({ t: bb(x || w.eff).slice(0, -2), s: x ? '' : '지금', on: x === on, say: x ? x + 'BB' + (shortAt(x) ? ', 올인 아니면 폴드' : '') : '지금 내 스택 ' + bb(w.eff), go: () => choose({ bb: x }) })));
  u.seat.set(nm.map((t, i) => ({ t, on: i === me, me: !!w && t === w.names[w.me] && nm.length === w.names.length, say: LONG[t] + (w && t === w.names[w.me] ? ', 지금 내 자리' : ''), go: () => choose({ pos: i }) })));
  const short = live ? sit === -1 && jam : push(), act = short ? '올인' : '레이즈';
  u.vs.set([{ t: '먼저', s: short ? '올인' : '열기', on: sit === -1, off: me === nm.length - 1, say: short ? '먼저 올인하기' : '먼저 열기', go: () => choose({ vs: undefined }) }]
    .concat(nm.map((t, i) => i === me ? null : { t, s: i < me ? (live && i === sit && d.allIn ? '올인' : act) : short ? '–' : '3벳', on: sit === i, off: i > me && short, say: LONG[t] + (i < me ? ' ' + act : ' 3벳') + ' 받음', go: () => choose({ vs: i }) }).filter(Boolean)));
  drawAnswer();
}
/* 표 위의 한 줄: 짚은 칸, 아니면 본 내 패, 아니면 안내 */
function drawAnswer() {
  const u = C.ui, d = u && u.d; if (!d) return;
  const hand = C.now && C.now.mine, mine = hand ? AT[clsOf(hand[0], hand[1])] : -1, i = C.hov >= 0 ? C.hov : C.pick >= 0 ? C.pick : mine;
  u.g.mine(mine); u.g.on(C.hov >= 0 ? C.hov : C.pick);
  u.ans.textContent = ''; u.ans.classList.toggle('hint', i < 0);
  if (i < 0) { u.ans.textContent = C.live && C.now && !C.now.H.settled && !Game.players[0].folded ? '카드 보기 전' : 's 같은 무늬 · o 다른 무늬'; return; }
  const who = el('span', 'who'), f = el('span', 'f');
  if (i === mine) { who.append(el('small', '', '내 패')); for (const c of hand) who.append(cardEl(c)); } else who.append(CELL[i].name);
  for (const x of freq(d, CELL[i].k)) { const s = el('span'); s.append(el('i', 'k-' + x[0]), x[1] + ' ' + x[2] + '%'); f.append(s); }
  u.ans.append(who, f);
}
/* 단추 한 줄(하나만 켜진다) */
function picks(label, name, cls, unit) {
  const row = el('div', 'cx-row'), seg = attr(el('div', 'cx-seg' + (cls || '')), { role: 'radiogroup', 'aria-label': name }), l = attr(el('span', '', label), { 'aria-hidden': 'true' }), bs = []; let items = []; if (unit) l.append(el('i', '', unit)); row.append(l, seg);
  seg.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key], i = bs.indexOf(e.target); if (!d || i < 0) return; e.preventDefault(); e.stopPropagation(); for (let k = i + d; k >= 0 && k < items.length; k += d) if (!bs[k].disabled) { bs[k].focus(); bs[k].click(); break; } });
  const self = { el: label ? row : seg, w: 0, set(a) {
    items = a; while (bs.length < a.length) { const b = attr(el('button'), { type: 'button', role: 'radio' }), i = bs.length; b.append(el('span'), el('i')); b.onclick = () => items[i].go(); seg.append(b); bs.push(b); }
    bs.forEach((b, i) => { const x = a[i]; b.hidden = !x; if (!x) return; put(b.children[0], x.t); put(b.children[1], x.s || ''); b.children[1].hidden = !x.s; b.setAttribute('aria-checked', !!x.on); b.setAttribute('aria-label', x.say); b.disabled = !!x.off; b.className = x.me ? 'me' : ''; b.tabIndex = x.on || !a.some(y => y.on) && !i ? 0 : -1; });
    self.size(self.w);
  }, size(w) { self.w = w; if (w) { const n = items.length; seg.style.setProperty('--n', (w - (label ? 28 : 0) - 2 * (n - 1)) / n >= 31 ? n : Math.ceil(n / 2)); } } };
  return self;
}
function openChart(box) {
  closeChart(true);
  const root = el('div', 'cx cx-a'), side = el('div', 'cx-side'), top = el('div', 'cx-top'), tx = el('div'), u = C.ui = { title: el('b'), sub: el('span'), now: attr(el('button', 'cx-now', '지금 판'), { type: 'button' }), ans: attr(el('div', 'cx-ans'), { 'aria-live': 'polite' }), mix: bar('전체 비율') };
  tx.append(u.title, u.sub); top.append(tx, u.now); u.now.onclick = () => { C.live = true; C.pick = -1; look(true); };
  u.g = board(i => { C.pick = C.pick === i ? -1 : i; drawAnswer(); }, i => { if (C.hov !== i) { C.hov = i; drawAnswer(); } });
  u.stack = picks('스택', '스택', '', 'BB'); u.seat = picks('자리', '내 자리'); u.vs = picks('상황', '상황', ' tall');
  const pick = el('div', 'cx-pick'); pick.append(u.stack.el, u.seat.el, u.vs.el); side.append(top, u.ans, u.mix.el, pick); root.append(side, u.g.el); box.append(root);
  u.off = fit(root, (wide, w) => { u.stack.size(w); u.seat.size(w); u.vs.size(w); });
  let sig = null;
  const look = force => {
    const H = Game.hand, me = Game.players[0], s = H ? [H.history.length, me && me.peeked && me.peeked[0] && me.peeked[1], H.settled, H.street].join() : 'x'; if (!force && u.H === H && sig === s) return;
    const was = C.now; u.H = H; sig = s; C.now = liveSpot(); if (C.now && was && C.now.H !== was.H) C.pick = -1;
    if (!C.live) setN(Math.max(2, C.now ? C.now.names.length : seated())); else if (!C.now) { C.n = -1; standard(); }
    drawChart();
  };
  u.look = look; u.t = setInterval(look, 250); Phone.title('프리플랍 차트'); look(true);
}
/* 다음 판에 앉을 사람 수. 현금 게임에서 칩을 다 잃은 상대는 판 사이에 다시 사므로 센다(토너먼트의 탈락과 친구 테이블의 빈자리만 뺀다) */
const seated = () => Game.players.filter(p => p && p.net !== 'none' && !(p.out && Game.tourney.on)).length;
function standard() { const n = Math.max(2, seated()); if (C.n !== n) { C.n = n; C.pos = Math.max(0, n - 3); C.vs = undefined; C.bb = DEEP; tidyPick(); } }
function closeChart(again) { const u = C.ui; if (u) { clearInterval(u.t); u.off(); } C.ui = null; if (!again) { C.live = true; C.pick = C.hov = -1; C.now = null; } }

/* ═════════════ 실시간 레인지 ═════════════ */
const RAMP = '#1b2823 #1b312a #1a3b31 #184539 #134f40 #0a5a48 #01644f #036e58 #057860 #008368 #068d71 #079779 #08a282 #09ad8b #24b795 #34c19e #42cba8'.split(' ');      // 한 가지 색, 어두움 → 밝음
const FLOOR = 0.05;                      // 추적기는 어떤 패도 0 으로 지우지 않고 조금씩 남겨 둔다: 그 몫은 뺀다
const L = { want: -1, seat: -1, H: null, pick: -1, hov: -1, ui: null, v: null, eq: null, job: 0 };
/* 판에서 눈여겨볼 사람: 마지막으로 베팅한 상대 → 마지막으로 콜한 상대 → 남은 상대 */
function suggest(H) {
  const on = s => s > 0 && H.players[s].inHand && !H.players[s].folded; for (const t of ['raise', 'call']) for (let k = H.history.length - 1; k >= 0; k--) { const h = H.history[k]; if (h.type === t && on(h.seat)) return h.seat; }
  const P = places(H); return P.seats.slice().reverse().find(on);
}
/* 추적된 확률 → 조합 1326 의 무게(0~1)와 169칸의 농도 */
function weigh(get, dead) {
  const w = new Float32Array(1326), sum = new Float32Array(169), cnt = new Uint8Array(169), d = new Float32Array(169); let top = 0, hi = 0, mass = 0, n = 0;
  for (let i = 0; i < 1326; i++) if (!dead[CA[i]] && !dead[CB[i]]) { w[i] = get(i); if (w[i] > top) top = w[i]; }
  for (let i = 0; i < 1326; i++) if (!dead[CA[i]] && !dead[CB[i]]) { const x = w[i] = top > 0 ? Math.max(0, (w[i] / top - FLOOR) / (1 - FLOOR)) : 0; sum[CK[i]] += x; cnt[CK[i]]++; n++; mass += x; }
  for (let k = 0; k < 169; k++) { d[k] = cnt[k] ? sum[k] / cnt[k] : 0; if (d[k] > hi) hi = d[k]; }
  if (hi > 0) for (let k = 0; k < 169; k++) d[k] /= hi;
  return { w, d, sum, mass, width: hi > 0 ? mass / hi / n : 0 };
}
function readRange(H, s) {
  const nb = seen(H), R = Engine._range(H, s, nb), dead = new Uint8Array(52), cards = H.board.slice(0, nb); for (const c of cards) dead[c] = 1;
  const v = weigh(R.combos ? i => R.combos[i] : i => R.classes[CK[i]], dead); v.cards = cards; v.nb = nb; v.pre = weigh(i => R.pre[CK[i]], new Uint8Array(52)).width;
  v.kinds = [0, 0, 0, 0]; const kind = nb ? sorter(cards) : preKind; if (v.mass > 0) for (let i = 0; i < 1326; i++) if (v.w[i] > 0) v.kinds[kind(CA[i], CB[i])] += v.w[i] / v.mass;
  return v;
}
/* 플랍 전의 네 갈래: 큰 페어(10 이상) · 작은 페어 · 에이스 · 그 밖 */
const preKind = (a, b) => { const x = a % 13, y = b % 13; return x === y ? (x >= 8 ? 0 : 1) : x === 12 || y === 12 ? 2 : 3; };
/* 플랍부터의 네 갈래: 투페어 이상 · 원페어 · 드로 · 빈손. 바닥에 깔린 페어는 모두의 것이므로 세지 않고, 내 두 장이 만든 것만 센다. 드로 = 플러시 드로나 양쪽이 열린 스트레이트 드로(리버에는 없다) */
const RUN = new Uint8Array(8192); for (let m = 0; m < 8192; m++) { const x = m << 1 | m >> 12 & 1; for (let i = 0; i < 10; i++) if ((x >> i & 31) === 31) RUN[m] = 1; }
function sorter(cards) {
  const n = cards.length, h = [0, 0].concat(cards), rk = new Uint8Array(13), su = new Uint8Array(4), base = n === 5 ? Engine.evalHand(cards) : -1; let mask = 0; for (const c of cards) { rk[c % 13]++; su[c / 13 | 0]++; mask |= 1 << c % 13; }
  return (a, b) => {
    h[0] = a; h[1] = b; const s = Engine.evalHand(h), cat = Engine.category(s), x = a % 13, y = b % 13;
    if (s !== base) {
      if (cat >= 4 || cat === 3 && (rk[x] || rk[y])) return 0;                       // 바닥의 트리플은 모두의 것
      const own = x === y ? 1 : (rk[x] === 1 ? 1 : 0) + (rk[y] === 1 ? 1 : 0); if (own > 1) return 0; if (own) return 1;
    }
    if (n === 5) return 3;
    const p = a / 13 | 0, q = b / 13 | 0; if (su[p] + 1 + (p === q ? 1 : 0) >= 4 || su[q] + 1 + (p === q ? 1 : 0) >= 4) return 2;
    const all = mask | 1 << x | 1 << y; let outs = 0; for (let r = 0; r < 13; r++) if (!(all >> r & 1) && RUN[all | 1 << r] && !RUN[mask | 1 << r]) outs++;
    return outs > 1 ? 2 : 3;
  };
}
/* 이 레인지와 둘이 끝까지 갔을 때의 내 승률. 남은 바닥 카드를 깔아 보며 센다(플랍은 1081가지. 레인지가 넓으면 그 가운데 고르게 건너뛰며 40만 번까지만: 오차 1%p 안팎).
 * 화면이 끊기지 않게 한 번에 2만 번(약 2ms)씩 나눠, 다 해서 0.3초쯤 */
function equity(mine, v, done) {
  const id = ++L.job, [m0, m1] = mine, A = [], B = [], W = []; let den = 0, win = 0;
  for (let i = 0; i < 1326; i++) { const a = CA[i], b = CB[i]; if (v.w[i] > 0 && a !== m0 && a !== m1 && b !== m0 && b !== m1) { A.push(a); B.push(b); W.push(v.w[i]); } }
  if (!A.length) return done(null);
  if (!v.nb) { const x = clsOf(m0, m1) * 169, E = Engine._gto.EQM; for (let i = 0; i < A.length; i++) { den += W[i]; win += W[i] * E[x + clsOf(A[i], B[i])]; } return done(win / den); }
  const used = new Uint8Array(52); used[m0] = used[m1] = 1; for (const c of v.cards) used[c] = 1;
  const rest = []; for (let c = 0; c < 52; c++) if (!used[c]) rest.push(c);
  const runs = v.nb === 5 ? [[]] : v.nb === 4 ? rest.map(c => [c]) : rest.flatMap((c, i) => rest.slice(i + 1).map(e => [c, e])), my = [m0, m1].concat(v.cards), his = [0, 0].concat(v.cards), base = my.length, N = Math.min(runs.length, Math.max(200, Math.ceil(4e5 / A.length))); let k = 0;
  const step = () => {
    if (id !== L.job || !L.ui) return; const t = performance.now(); let n = 0;
    while (k < N) {
      const r = runs[k++ * 389 % runs.length], p = r[0], q = r[1]; for (let i = 0; i < r.length; i++) my[base + i] = his[base + i] = r[i];
      const s = Engine.evalHand(my); for (let i = 0; i < A.length; i++) { const a = A[i], b = B[i]; if (a === p || a === q || b === p || b === q) continue; his[0] = a; his[1] = b; const o = Engine.evalHand(his); den += W[i]; if (s > o) win += W[i]; else if (s === o) win += W[i] / 2; }
      if ((n += A.length) > 20000 || performance.now() - t > 3) break;
    }
    if (k < N) setTimeout(step, 12); else done(den ? win / den : null);
  };
  setTimeout(step, 12);                    // 표를 다시 그린 프레임에 겹치지 않게 다음부터
}
/* 내 패가 내 레인지 안에서 위에서 몇 %인가(지금 바닥에서의 세기, 플랍 전에는 아무 패나 상대로 한 승률) */
let power = null;
function rankIn(mine, v) {
  let s; if (v.nb) { const h = [0, 0].concat(v.cards); s = (a, b) => { h[0] = a; h[1] = b; return Engine.evalHand(h); }; }
  else { if (!power) { const E = Engine._gto.EQM; power = new Float32Array(169); for (let x = 0; x < 169; x++) { let t = 0; for (const c of CELL) t += E[x * 169 + c.k] * c.n; power[x] = t / 1326; } } s = (a, b) => power[clsOf(a, b)]; }
  const m = s(mine[0], mine[1]); let up = 0; for (let i = 0; i < 1326; i++) if (v.w[i] > 0) { const o = s(CA[i], CB[i]); up += v.w[i] * (o > m ? 1 : o === m ? 0.5 : 0); } return v.mass ? up / v.mass : 0;
}
/* 그 사람이 이번 판에 한 일(블라인드 빼고) */
function trail(H, s) {
  const out = [], n = [0, 0, 0, 0]; for (const h of H.history) {
    if (h.type === 'sb' || h.type === 'bb') continue; if (h.type === 'raise') n[h.street]++; if (h.seat !== s) continue;
    const t = h.type === 'fold' ? '폴드' : h.type === 'check' ? '체크' : (h.type === 'call' ? (h.allIn ? '올인 콜' : '콜') : h.allIn ? '올인' : h.street ? (n[h.street] === 1 ? '벳' : '레이즈') : n[0] === 1 ? '레이즈' : n[0] + 1 + '벳') + '\u00a0' + Game.fmt(h.to);
    const x = out[out.length - 1]; if (x && x[0] === h.street) x[1] += ', ' + t; else out.push([h.street, t]);
  } return out;
}
const LOCK = '친구 테이블에서는 안 보임', STREET = ['플랍 전', '플랍', '턴', '리버'];
const EYE = '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.9"/></svg>';
function drawRange() {
  const u = L.ui; if (!u) return; const H = Game.hand, lock = Net.on, none = lock || !H || !H.history.some(h => h.type === 'bb');
  if (none) {
    if (!lock && H && u.main) return;                                    // 새 판의 블라인드가 나오기 전: 지난 판 화면을 그대로
    L.job++; const key = lock ? 'lock' : 'none'; if (u.key === key) return; u.key = key; if (u.off) u.off(); u.off = u.main = null; u.box.textContent = '';
    const m = el('div', 'cx-none'); m.innerHTML = EYE; m.append(el('b', '', lock ? LOCK : '판 시작 전')); u.box.append(m); return;
  }
  if (!u.main) buildRange(u); u.key = 'on';
  const P = places(H), live = s => s >= 0 && P.seats.includes(s) && (!H.players[s].folded || s === 0), rest = P.seats.filter(s => s && !H.players[s].folded);
  if (L.H !== H) { L.H = H; L.pick = -1; L.seat = -1; L.eq = null; }
  let s = L.want >= 0 && live(L.want) ? L.want : suggest(H); if (s === undefined) s = L.seat >= 0 ? L.seat : 0;      // 다 접었으면 보던 사람 그대로
  if (s !== L.seat) { L.seat = s; L.eq = null; L.pick = -1; }
  const p = Game.players[s], me = s === 0, name = me ? '나' : p.name, out = H.players[s].folded;
  u.who.set(P.seats.filter(x => x).concat(P.me >= 0 ? 0 : []).map(x => { const q = H.players[x], pos = P.names[P.seats.indexOf(x)]; return { t: x ? q.name : '나', s: q.folded ? '접음' : q.allIn ? '올인' : pos, on: x === s, off: q.folded && x !== 0 && x !== s, say: (x ? q.name : '나, 상대들이 보는 내 레인지') + ', ' + LONG[pos] + (q.folded ? ', 접음' : ''), go: () => { L.want = x; drawRange(); } }; }));
  let v; try { v = L.v = readRange(H, s); } catch (e) { console.warn(e); return; }
  const did = trail(H, s), acted = did.some(x => x[1] !== '폴드'), top = H.history.some(h => !h.street && h.seat === s && h.type === 'raise') && !H.history.some(h => !h.street && h.seat === s && h.type === 'call');
  u.g.el.classList.toggle('out', out);      // 아직 아무 행동도 없으면 모든 칸이 똑같다: 눈부시지 않게 중간 밝기로
  for (let i = 0; i < 169; i++) { const c = CELL[i], q = Math.round(v.d[c.k] * (acted ? 16 : 7)), t = u.g.txt[i]; u.g.cells[i].style.background = RAMP[q]; t.style.color = q === 0 ? '#a39a8b' : q < 10 ? '#fffaf0' : '#04100b'; u.g.cells[i].setAttribute('aria-label', c.say + ', ' + share(v, c.k)); }
  u.g.el.setAttribute('aria-label', name + '의 추정 레인지, 칸마다 차지하는 비중');
  const high = top ? '상위 ' : '';      // 올리기만 한 사람의 플랍 전 레인지만 '상위 몇 %' 라고 부를 수 있다(콜한 사람은 센 패가 빠지고, 플랍부터는 드로도 섞인다)
  put(u.a1, (v.nb ? '' : high) + (acted ? pct(v.width) : '100%')); put(u.a2, out ? '접기 전까지' : !acted ? '아직 행동 전' : v.nb && Math.abs(v.pre - v.width) > 0.004 ? '플랍 전 ' + high + pct(v.pre) : '시작 패 전체 가운데');
  u.kinds.set(v.nb ? [['1', '투페어 이상', v.kinds[0]], ['2', '원페어', v.kinds[1]]].concat(v.nb < 5 ? [['3', '드로', v.kinds[2]]] : [], [['4', '빈손', v.kinds[3]]]) : [['1', '큰 페어', v.kinds[0]], ['2', '작은 페어', v.kinds[1]], ['3', '에이스', v.kinds[2]], ['4', '그 밖', v.kinds[3]]]);
  /* 거리마다 깔린 카드와 그 사람이 한 일. 폰을 들고 있으면 테이블이 가려지므로 바닥도 함께 적는다(눈에 보인 카드만) */
  u.log.textContent = ''; if (!did.length && !v.nb) u.log.append('아직 행동 없음');
  for (let st = 0; st < STREET.length; st++) {
    const x = did.find(a => a[0] === st), on = st ? v.cards.slice(st > 1 ? st + 1 : 0, st + 2) : []; if (!x && !on.length) continue; const e = el('span'); e.append(el('b', '', STREET[st]));
    for (const c of on) e.append(cardEl(c)); if (x) e.append(x[1]); u.log.append(e);
  }
  /* 내 카드를 다 봤을 때만 */
  const mine = myCards(), gone = Game.players[0].inHand && Game.players[0].folded; put(u.b0, me ? '내 패의 자리' : '내 승률'); { const own = gone || !mine ? '' : mine.join(); if (u.my.dataset.c !== own) { u.my.dataset.c = own; u.my.textContent = ''; if (own) for (const c of mine) u.my.append(cardEl(c)); } }
  u.g.mine(me && mine ? AT[clsOf(mine[0], mine[1])] : -1);
  if (me) { L.job++; put(u.b1, mine && !out ? '위에서 ' + pct(Math.max(0.01, rankIn(mine, v))) : '–'); put(u.b2, out ? '접음' : mine ? '이 레인지 안에서' : '카드 보기 전'); }
  else if (!mine || gone || out) { L.job++; L.eq = null; put(u.b1, '–'); put(u.b2, gone || out ? '접음' : P.me < 0 ? '쉬는 판' : '카드 보기 전'); }
  else { put(u.b1, L.eq === null ? '…' : '약 ' + Math.round(L.eq * 100) + '%'); put(u.b2, name + '와 둘이 붙으면'.replace('와', josa(name))); equity(mine, v, q => { L.eq = q; if (L.ui) put(L.ui.b1, q === null ? '–' : '약 ' + Math.round(q * 100) + '%'); }); }
  drawTip();
}
const share = (v, k) => { const p = v.mass ? v.sum[k] / v.mass : 0; return p < 0.0005 ? '0%' : num(p * 100) + '%'; };      // 한 칸의 몫은 거의 다 1% 안팎이라 소수 한 자리까지
const josa = w => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? '과' : '와'; };
function drawTip() {
  const u = L.ui, v = L.v; if (!u || !u.main || !v) return; const i = L.hov >= 0 ? L.hov : L.pick; u.g.on(i); u.tip.textContent = '';
  if (i < 0) u.tip.append('칸 누르기'); else u.tip.append(el('b', '', CELL[i].name), ' · 이 레인지의 ' + share(v, CELL[i].k));
}
function buildRange(u) {
  u.box.textContent = ''; const root = u.main = el('div', 'cx cx-b'), side = el('div', 'cx-side'), sum = el('div', 'cx-sum'), a = el('div'), b = el('div'), tip = el('div', 'cx-tip'), ramp = el('i');
  u.who = picks('', '볼 사람', ' tall who'); u.a1 = el('b'); u.a2 = el('em'); u.b0 = el('span'); u.my = el('span', 'my'); u.b1 = el('b'); u.b2 = el('em'); a.append(el('span', '', '레인지 폭'), u.a1, u.a2); b.append(u.b0, u.my, u.b1, u.b2); sum.append(a, b);
  u.g = board(i => { L.pick = L.pick === i ? -1 : i; drawTip(); }, i => { if (L.hov !== i) { L.hov = i; drawTip(); } });
  ramp.style.background = 'linear-gradient(90deg,' + RAMP.join(',') + ')'; u.tip = attr(el('span'), { 'aria-live': 'polite' }); tip.append(el('span', '', '적음'), ramp, el('span', '', '많음'), u.tip); u.kinds = bar('패의 종류'); u.log = el('p', 'cx-log');
  side.append(u.who.el, sum, tip, u.kinds.el, u.log); root.append(side, u.g.el); u.box.append(root); u.off = fit(root, (wide, w) => u.who.size(w));
}
function openRange(box) {
  closeRange(true); const u = L.ui = { box, key: '', sig: '' };
  u.look = () => { const H = Game.hand, me = Game.players[0], s = H ? [H.history.length, seen(H), me && me.peeked && me.peeked[0] && me.peeked[1], H.settled, Net.on].join() : 'x' + Net.on; if (u.H === H && u.sig === s) return; u.H = H; u.sig = s; drawRange(); };
  Phone.title('실시간 레인지'); u.look(); u.t = setInterval(u.look, 250);
}
function closeRange(again) { const u = L.ui; if (u) { clearInterval(u.t); if (u.off) u.off(); } L.ui = null; L.job++; L.hov = -1; if (!again) { L.want = -1; L.pick = -1; L.v = null; } }

/* 판이 움직이면 곧바로, 소식이 없는 것(카드를 봤다, 바닥이 펼쳐졌다)은 앱이 열려 있는 동안 0.25초마다 살핀다 */
for (const e of ['hand', 'dealt', 'act', 'street', 'over', 'table']) P3D.on(e, () => { if (C.ui) C.ui.look(); if (L.ui) L.ui.look(); });

Phone.add({ id: 'preflop', name: '차트', tint: '#8a5a1c', order: 30, icon: '<svg viewBox="0 0 24 24"><path d="M3.5 14.8V6A2.5 2.5 0 0 1 6 3.5h8.8v5.7H9.2v5.6z" fill="currentColor" fill-opacity=".55" stroke="none"/><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/></svg>', open: openChart, close: () => closeChart() });
Phone.add({ id: 'range', name: '레인지', tint: '#14705a', order: 40, icon: EYE, open: openRange, close: () => closeRange(), locked: () => Net.on ? LOCK : '' });
})();
