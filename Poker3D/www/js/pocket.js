/* pocket.js — 폰 앱: 폰 속 포커(id pocket). 진짜 테이블에서 접고 기다리는 동안 하는 가벼운 게임 둘.  앱의 꼴은 phone.js 머리말의 계약 그대로
 *
 * 헤즈업     상대 하나와 10/20 · 100BB. 규칙은 Engine.Hand, 상대의 머리는 Engine.decide 로 테이블과 똑같다. 상대의 칩을 다 따면 다음 상대가 온다(이긴 상대 수가 기록).
 * 올인 퀴즈  모두 5~15BB 인 다섯 자리(앤티 없음). 먼저 올인할지, 앞사람의 올인을 받을지 고르면 컴퓨터 상대가 쓰는 균형표(gto.js 의 PF, Engine.chart 로 읽는다)로 채점한다.
 *            연속으로 맞힐수록 한두 BB 차이로 답이 갈리는 패가 나온다. 섞어 치는 패(35~65%)가 나오면 어느 쪽을 골라도 맞다.
 * 칩은 점수일 뿐이다: 지갑·테이블의 칩과 아무 상관이 없고, 다 잃으면 바로 다시 채워진다.
 * 테이블과 섞이지 않게
 *   · 엔진이 기억하는 것은 모두 선수·판 객체에 매달려 있다(공개 통계는 선수에, 판의 기분과 레인지 추적은 판에). 그래서 선수 둘(PS)을 여기서 따로 만든다.
 *   · 추적의 작업 공간 하나는 나눠 쓴다: 다른 판이 끼어들면 엔진이 공개 기록을 다시 읽어 같은 값으로 되살린다.  · 난수는 여기 것(rng)만 쓴다: Math.random 은 한 번도 부르지 않는다.
 * 저장(Phone.store('pocket'))  기록과 함께 하던 판(live = 덱 · 버튼 · 시작 칩 · 한 일)도 적어 둔다. 폰을 내려놓으면 멈추고 다시 들면 그 자리에서, 새로 고친 뒤에도 같은 판을 되감아 이어 간다. */
(function () {
'use strict';
if (!window.Phone) return;
const SB = 10, BB = 20, STACK = 2000, ALL = STACK * 2, SUIT_SAY = ['스페이드', '하트', '다이아', '클로버'];
/* 상대 여덟: 별명 · 색 · 그림. 차례가 곧 Engine.PERSONAS 의 성격이다 */
const FOES = [
  ['새벽두시', '#35607c', '<path d="M19.4 14.6A8 8 0 1 1 9.4 4.6a6.5 6.5 0 0 0 10 10z"/>'],
  ['콜이조아', '#2a7a58', '<path d="M7 4.2l2.7.5.9 3.500-1.900 1.500a10.800 10.800 0 0 0 5.600 5.600l1.500-1.900 3.500.9.5 2.700c-.3 1.600-1.400 2.500-2.900 2.500C10.300 19.500 4.500 13.700 4.500 7.100 4.500 5.600 5.400 4.500 7 4.200z"/>'],
  ['블러프왕', '#8a3350', '<path d="M4 8.200l4.200 3.600L12 5.200l3.800 6.600L20 8.200l-1.600 9.600H5.600z"/><path d="M6 15h12"/>'],
  ['돌다리', '#6d5a46', '<path d="M3 9.500c5.400-3 12.600-3 18 0M4 9.200v8.300M20 9.200v8.300M8 17.500v-1a4 4 0 0 1 8 0v1M8 7.700v5M16 7.700v5"/>'],
  ['한판만더', '#84512f', '<path d="M19.300 13.200a7.400 7.400 0 1 1-2-6.500M19.500 3.800v4.400h-4.400"/>'],
  ['조용한손', '#4b5a8a', '<path d="M4 9.800v4.400h3.200l4.300 3.800V6L7.200 9.800zM15.500 9.700l4.600 4.600M20.100 9.700l-4.600 4.600"/>'],
  ['쎄게간다', '#9a3a2a', '<path d="M13.400 3.200L6 13.400h5.200L10 20.800l7.800-10.600h-5.300z"/>'],
  ['기다림', '#5a6b3a', '<path d="M7 4h10M7 20h10M8.300 4c0 4.600 2.700 5.300 3.700 8-1 2.700-3.700 3.400-3.700 8M15.700 4c0 4.600-2.700 5.300-3.700 8 1 2.700 3.700 3.400 3.700 8"/>'],
];
/* 상대의 한마디(판이 끝났을 때 가끔) */
const TALK = {
  hi: ['잘 부탁해요', 'ㄱㄱ', '한 수 배울게요', '살살 해주세요'], win: ['ㅋㅋㅋ', '나이스', '잘 먹을게요', '이 맛이지'], lose: ['헐…', '아 이걸 지네', '하…', '그걸 따라와요?', '나이스 핸드'],
  bluff: ['블러프였는데 ㅋㅋ', '뻥이었어요 ㅋㅋ', '이걸 접네 ㅋㅋ'], fold: ['뻥카 같은데…', '이번엔 접을게요', '다음엔 받아요'], out: ['졌어요… 한 판만 더', '오늘은 여기까지…', '잘 치시네요'], bye: ['수고하셨어요 ㅎㅎ', '한 판 더 할래요?', '칩 잘 받을게요'],
};
/* 무늬는 글자 대신 그림: 폰마다 글꼴이 달라 크기가 들쭉날쭉한 것을 막는다 */
const PIP = ['M12 1.800C9 6.600 3.300 9.700 3.300 14.300a4.600 4.600 0 0 0 7.500 3.600L9.300 22h5.400l-1.500-4.100a4.600 4.600 0 0 0 7.500-3.600C20.700 9.700 15 6.600 12 1.800z', 'M12 21.300C5.300 16 2.200 12.300 2.200 8.200A5.200 5.200 0 0 1 12 5.900a5.200 5.200 0 0 1 9.800 2.300c0 4.100-3.100 7.800-9.800 13.100z', 'M12 1.700l7.400 10.300L12 22.300 4.600 12z', 'M12 2.200a4.700 4.700 0 0 1 4.300 6.600 4.700 4.700 0 1 1-3 8.500l1.400 4.700H9.300l1.400-4.700a4.700 4.700 0 1 1-3-8.500A4.700 4.700 0 0 1 12 2.200z'];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, fmt = n => Math.round(n).toLocaleString('ko-KR'), signed = n => (n < 0 ? '−' : '+') + fmt(Math.abs(n));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (tag === 'button') e.type = 'button'; if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const put = (e, t) => { if (e.textContent !== t) e.textContent = t; }, show = (e, on) => { if (e.hidden === on) e.hidden = !on; }, cls = (e, c, on) => { e.classList.toggle(c, !!on); };
const svg = d => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
const calm = () => P3D.reduced || !Element.prototype.animate;

/* 여기서만 쓰는 난수 */
let seed = Date.now() | 0; try { seed ^= crypto.getRandomValues(new Uint32Array(1))[0]; } catch (e) {}
const rng = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rnd = n => Math.floor(rng() * n), any = l => l[rnd(l.length)];

/* ── 남는 것 ── */
const db = (function () {
  const s = Phone.store('pocket') || {}, q = s.q || {}, int = (v, a, b, d) => Number.isFinite(v) ? clamp(Math.round(v), a, b) : d, n = (o, k) => int(o[k], 0, 1e9, 0), mine = int(s.me, 0, ALL, 0);
  return { tab: s.tab ? 1 : 0, foe: int(s.foe, 0, FOES.length - 1, rnd(FOES.length)), me: mine > 0 && mine < ALL && mine % 5 === 0 ? mine : STACK, btn: s.btn === 0 ? 0 : 1, run: n(s, 'run'), best: n(s, 'best'), hands: n(s, 'hands'), live: s.live || null,
    q: { run: n(q, 'run'), best: n(q, 'best'), n: n(q, 'n'), ok: n(q, 'ok'), now: q.now || null } };
})();
const save = () => Phone.store('pocket', db);

/* ── 할 일 하나 ── 폰을 내려놓으면 멈춰 두고, 다시 들면 이어 간다 */
let on = false, timer = 0, job = null;
const fire = () => { const f = job; job = null; if (f) f(); };
function after(ms, f) { clearTimeout(timer); job = f; if (on) timer = setTimeout(fire, ms); }

/* ═════════════ 헤즈업 ═════════════ */
const me = { name: '나', chips: STACK }, op = { name: '', chips: STACK }, PS = [me, op];
/* phase: me 내 차례 · op 상대가 생각 중 · run 카드·칩이 오가는 중 · end 끝.   over: 1 상대의 칩을 다 땄다 · -1 내가 다 잃었다.   open 패를 깠나 · cap 콜·레이즈 단추의 글(내 차례가 아닐 때는 흐리게 남는다) · pct 올인 뒤 내 승률 · paid 팟이 건너갔나 */
let H = null, L = null, res = null, foe = db.foe, open = false, said = ['', ''], log = [], phase = '', pick = 1, list = [], cap = [], over = 0, pct = -1, paid = true, talk = '', upAt = 0;
const label = r => r.type === 'fold' ? '폴드' : r.type === 'check' ? '체크' : r.type === 'call' ? (r.allIn ? '올인 콜' : '콜 ' + fmt(r.to)) : (r.allIn ? '올인 ' : r.opened ? '벳 ' : '레이즈 ') + fmt(r.to);
const tell = r => { said[r.seat] = label(r); log[H.street].push(((r.seat ? '상대 ' : '나 ') + said[r.seat]).replace(/ /g, '\u00a0')); };      // 줄은 행동과 행동 사이에서만 바뀐다

/* 판 하나를 차린다. l = { deck 덱, btn 버튼(둘이면 버튼이 스몰 블라인드), me 내 시작 칩, acts [[누구, 무엇, 얼마까지] …] } */
function begin(l) {
  L = l; me.chips = l.me; op.chips = ALL - l.me; op.name = FOES[foe][0]; res = null; open = false; pct = -1; paid = true; talk = ''; said = ['', '']; log = [[], [], [], []]; list = ['2BB', '2.5BB', '3BB', '4BB', '올인'].map(t => [t, 0, false]); cap = ['콜', '레이즈']; over = 0;
  H = new Engine.Hand(PS, { sb: SB, bb: BB, rng, fixed: { dealer: l.btn, sbSeat: l.btn, bbSeat: 1 - l.btn } }); H.deck = l.deck.slice(); H.postBlinds(); H.dealHole(); H.beginRound();
}
/* 적어 둔 판을 처음부터 되감아 그 자리까지 온다. 조금이라도 어긋나면 버린다 */
function replay(l) {
  try {
    if (!(l && Array.isArray(l.deck) && l.deck.length === 52 && new Set(l.deck).size === 52 && l.deck.every(c => c >= 0 && c < 52 && c % 1 === 0) && l.me > 0 && l.me < ALL && l.me % 5 === 0 && Array.isArray(l.acts))) return false;
    begin({ deck: l.deck, btn: l.btn ? 1 : 0, me: l.me, acts: l.acts });
    for (const [s, type, to] of l.acts) {
      if (H.toAct < 0) { if (!street()) return false; H.beginRound(); }
      if (H.toAct !== s) return false; const r = H.act(s, { type, to }); if (r.type !== type || type === 'raise' && r.to !== to) return false; tell(r);
    }
    if (H.toAct < 0 && H.canAct().length > 1 && street()) H.beginRound();
    return true;
  } catch (e) { return false; }
}
function deal() {
  if (over) { foe = db.foe; Engine.renote(me); Engine.renote(op); }      // 새 상대: 서로 처음 보는 사이
  const first = over || !H && me.chips === STACK && !db.hands; db.btn = 1 - db.btn; db.live = { deck: Engine.newDeck(rng), btn: db.btn, me: db.me, acts: [] };
  if (ui) deck(); begin(db.live); save(); if (first && rng() < 0.7) talk = any(TALK.hi); phase = 'run'; draw(); after(480, step);
}
/* 다음에 할 일: 내 차례면 단추를 켜고 기다리고, 상대 차례면 생각하게 하고, 아무도 없으면 거리를 닫는다 */
function step() {
  if (H.toAct < 0) { round(); return; }
  if (H.toAct === 0) { phase = 'me'; list = sizes(); pick = [1, 2, 0, 3, 4].find(i => list[i][2]); upAt = performance.now(); draw(); return; }
  phase = 'op'; said[1] = ''; draw();
  after(40, () => { const d = Engine.decide(H, 1, Engine.PERSONAS[foe], rng); after(clamp(d.thinkMs * 0.34, 340, 1250), () => act(1, d)); });      // 화면부터 그리고 생각한다
}
function act(seat, a) {
  const r = H.act(seat, a), put = r.amount > 0; L.acts.push(r.type === 'raise' ? [seat, r.type, r.to] : [seat, r.type]); save(); talk = ''; tell(r); phase = 'run'; draw(); if (put && ui) slide(seat ? ui.obet : ui.mbet, seat ? -18 : 18);
  after(seat ? 430 : 230, step);
}
/* 이번 거리를 닫고 다음 카드를 깐다. 판이 끝났으면 false */
function street() { H.returnExtra(); if (H.live().length < 2 || H.street === 3) return false; H.endRound(); H.dealStreet(); said = ['', '']; return true; }
function round() {
  if (!open && H.live().length > 1 && H.street < 3) { H.returnExtra(); if (H.canAct().length < 2) { toPot(); open = true; said = ['', '']; for (const p of PS) p.bet = 0; pct = odds(); phase = 'run'; upAt = performance.now(); draw(); after(1100, round); return; } }      // 더 걸 사람이 없다: 패부터 까고 카드를 차례로 깐다
  const put = toPot(); if (!street()) { finish(put); return; } if (open) pct = odds(); draw(); after(!open ? 430 : H.street < 3 ? 1150 : 700, () => { H.beginRound(); step(); });
}
function finish(put) {
  const bluff = me.folded && H.street > 0 && H.aggressor === 1 && Engine.category(Engine.evalHand(op.cards.concat(H.board))) === 0; res = H.showdown(); const pot = res.pots.reduce((a, p) => a + p.amount, 0); H.settle(res); open = res.contested; phase = 'end'; pct = -1; paid = false; said = ['', '']; upAt = performance.now();
  db.hands++; db.me = me.chips; db.live = null; const big = pot >= BB * 25, win = res.wins.some(w => w.seat === 0), lose = res.wins.some(w => w.seat === 1);
  if (op.chips <= 0) { over = 1; db.run++; db.best = Math.max(db.best, db.run); db.me = STACK; db.foe = (foe + 1 + rnd(FOES.length - 1)) % FOES.length; } else if (me.chips <= 0) { over = -1; db.run = 0; db.me = STACK; }
  if (over) talk = any(over > 0 ? TALK.out : TALK.bye); else if (bluff && pot >= BB * 6 && rng() < (Engine.PERSONAS[foe].bluff > 1 ? 0.6 : 0.3)) { open = true; talk = any(TALK.bluff); } else if (res.contested ? big && win !== lose && rng() < 0.6 : op.folded && H.street === 3 && pot >= BB * 6 && rng() < 0.35) talk = any(!res.contested ? TALK.fold : lose ? TALK.win : TALK.lose);
  save(); draw(); pay(put ? 240 : 0); if (!over) { const ms = res.contested ? 3600 : open ? 2400 : me.folded ? 1000 : 1300; if (ui) ui.n.style.setProperty('--t', ms + 'ms'); after(ms, deal); }
}
/* 단추나 펠트를 누르면: 끝났으면 다음 판, 올인 뒤에 보드가 열리는 중이면 다음 카드를 당긴다 */
const next = () => { if (performance.now() - upAt < 220) return; if (phase === 'end') { clearTimeout(timer); job = null; deal(); } else if (open && job) { clearTimeout(timer); upAt = performance.now(); fire(); } };
/* 고를 수 있는 금액 다섯: [이름, 이번 거리에 모두 얼마가 되게, 지금 낼 수 있나]. 왼쪽부터 작은 것: 자리가 늘 같아야 엄지가 외운다 */
function sizes() {
  const G = H.legal(0), pot = H.pot(), cur = H.currentBet; let was = 0;
  const x = l => l.map(k => [k + '배', cur * k]), all = !H.board.length ? cur <= BB ? [2, 2.5, 3, 4].map(k => [k + 'BB', BB * k]) : x([2.5, 3, 3.5, 4]) : cur > 0 ? x([2.5, 3, 4]).concat([['팟', cur + pot + cur - me.bet]]).sort((a, b) => a[1] - b[1]) : [['⅓', pot / 3], ['½', pot / 2], ['⅔', pot * 2 / 3], ['팟', pot]];
  return all.map(([t, v]) => { const to = Math.round(v / 10) * 10, ok = G.canRaise && to >= G.minTo && to <= G.maxTo * 0.92 && to !== was; was = to; return [t, to, ok]; }).concat([['올인', G.maxTo, G.canRaise]]);
}
/* 깐 두 패의 내 승률(%). 남은 카드가 두 장이면 모두 세고, 플랍 전이면 뽑아서 어림한다 */
function odds() {
  const B = H.board, dead = new Set(me.cards.concat(op.cards, B)), rest = []; for (let c = 0; c < 52; c++) if (!dead.has(c)) rest.push(c);
  const a = me.cards.concat(B), b = op.cards.concat(B), n = rest.length, k = 5 - B.length; let sum = 0, cnt = 0; if (!k) return -1;
  const one = () => { const x = Engine.evalHand(a), y = Engine.evalHand(b); sum += x > y ? 1 : x === y ? 0.5 : 0; cnt++; };
  if (k === 1) for (let i = 0; i < n; i++) { a[6] = b[6] = rest[i]; one(); }
  else if (k === 2) for (let i = 0; i < n; i++) { a[5] = b[5] = rest[i]; for (let j = i + 1; j < n; j++) { a[6] = b[6] = rest[j]; one(); } }
  else for (let t = 0; t < 4000; t++) { for (let i = 0; i < k; i++) { const j = i + rnd(n - i), c = rest[i]; rest[i] = rest[j]; rest[j] = c; a[2 + i] = b[2 + i] = rest[i]; } one(); }
  return Math.round(sum / cnt * 100);
}

/* ═════════════ 올인 퀴즈 ═════════════ */
const POS = ['HJ', 'CO', 'BTN', 'SB', 'BB'], RK = 'AKQJT98765432', combos = k => { const i = k / 13 | 0, j = k % 13; return i === j ? 6 : i > j ? 4 : 12; }; let Q = null;
/* 표의 k 번 패(엔진의 번호: hi*13+lo 같은 무늬·페어, lo*13+hi 다른 무늬). cell = 표에서 [줄, 칸] */
const clsOf = (a, b) => { const x = a % 13, y = b % 13, hi = Math.max(x, y), lo = Math.min(x, y); return x === y || (a / 13 | 0) === (b / 13 | 0) ? hi * 13 + lo : lo * 13 + hi; };
const cell = k => [12 - (k / 13 | 0), 12 - k % 13], nameOf = k => { const [i, j] = cell(k); return RK[Math.min(i, j)] + RK[Math.max(i, j)] + (i < j ? 's' : i > j ? 'o' : ''); }, NAMES = Array.from({ length: 169 }, (_, k) => nameOf(k));
/* 자리마다 2~20BB 의 표: 처음 물을 때 한 번만 읽는다 */
const memo = {}, tables = (pos, vs) => memo[pos + '|' + vs] || (memo[pos + '|' + vs] = Array.from({ length: 21 }, (_, s) => { if (s < 2) return null; const C = Engine.chart({ n: 5, pos, stack: s, vs, jam: true }); return Array.from(C.r, (x, k) => Math.min(1, x + C.c[k])); }));
/* 이 패는 몇 BB 까지 올인(콜)하나: 지금 스택에서 답이 바뀌는 데까지 걸어가 본다.  99 늘 · 0 늘 폴드 */
const till = (T, s, k) => { if (T[s][k] >= 0.5) { while (s < 20 && T[s + 1][k] >= 0.5) s++; return s < 20 ? s : 99; } while (s > 2 && T[s][k] < 0.5) s--; return T[s][k] >= 0.5 ? s : 0; };
function spot(pos, vs, stack, cards) {
  const T = tables(pos, vs), P = T[stack]; let w = 0; for (let k = 0; k < 169; k++) w += P[k] * combos(k) / 1326; return { pos, vs, stack, T, P, w, cards, k: cards ? clsOf(cards[0], cards[1]) : -1, pick: null, ok: false };
}
/* 문제의 어려움 = 답이 바뀌는 스택까지 몇 BB 떨어졌나. 1 이면 한 BB 만 달라도 답이 다르다. 연속으로 맞힐수록 가까워진다 */
function ask() {
  const call = rng() < 0.4, vs = call ? rnd(4) : undefined, q = Q = spot(call ? vs + 1 + rnd(4 - vs) : rnd(4), vs, 5 + rnd(11)), go = rng() < 0.5, r = db.q.run, [lo, hi] = r < 2 ? [3, 6] : r < 5 ? [2, 4] : r < 9 ? [1, 3] : [1, 2];
  const far = q.P.map((_, k) => { const t = till(q.T, q.stack, k); return !t || t === 99 ? 99 : t < q.stack ? q.stack - t : t + 1 - q.stack; }), all = far.map((d, k) => k), side = ([g, a, b]) => all.filter(k => (g ? q.P[k] > 0.8 : q.P[k] < 0.2) && far[k] >= a && far[k] <= b);      // 섞어 치는 패는 묻지 않는다
  const l = [[go, lo, hi], [go, 1, hi + 2], [!go, lo, hi], [!go, 1, 98], [go, 1, 99]].map(side).find(x => x.length) || all;
  let x = rng() * l.reduce((a, k) => a + combos(k), 0), i = 0; while (i < l.length - 1 && (x -= combos(l[i])) > 0) i++;
  const k = q.k = l[i], a = k / 13 | 0, b = k % 13, s = rnd(4), t = a > b ? s : (s + 1 + rnd(3)) % 4; q.cards = [s * 13 + Math.max(a, b), t * 13 + Math.min(a, b)]; db.q.now = [q.pos, call ? vs : -1, q.stack, ...q.cards]; save();
}
function recall() {                                        // 풀다 만 문제
  const v = db.q.now; try { if (Array.isArray(v) && v.length === 5 && v[0] >= 0 && v[0] < (v[1] < 0 ? 4 : 5) && v[1] < v[0] && v[2] >= 5 && v[2] <= 15 && v[3] !== v[4] && v.every(x => x % 1 === 0) && v.slice(3).every(c => c >= 0 && c < 52)) Q = spot(v[0], v[1] < 0 ? undefined : v[1], v[2], [v[3], v[4]]); } catch (e) { Q = null; }
}
function answer(go) {
  if (!Q || Q.pick !== null) return; const p = Q.P[Q.k], q = db.q; Q.pick = go; Q.ok = go ? p >= 0.35 : p <= 0.65; q.now = null; q.n++; if (Q.ok) { q.ok++; q.run++; q.best = Math.max(q.best, q.run); } else q.run = 0; upAt = performance.now(); save(); draw();
}
const more = () => { if (Q && Q.pick !== null && performance.now() - upAt > 220) { ask(); draw(true); } };

/* ═════════════ 화면 ═════════════ */
Phone.css(`#phone .pk{--u:1;flex:1;min-height:0;box-sizing:border-box;display:grid;grid-template:auto minmax(0,1fr) auto auto/minmax(0,1fr);gap:9px;padding:0 12px 9px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;font:400 14px/1.35 var(--body);color:var(--ph-ink);touch-action:manipulation}
.pk button{-webkit-tap-highlight-color:transparent}
.pk-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.pk-top{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.pk-seg{flex:none;display:flex;padding:3px;border-radius:14px;background:var(--ph-card)}
#phone .pk-seg button{min-width:80px;min-height:38px;padding:0 12px;border:0;border-radius:11px;background:none;color:var(--ph-sub);font:600 14px/1 var(--body);cursor:pointer}
#phone .pk-seg button[aria-selected=true]{background:#45362c;color:var(--ph-ink)}
.pk-rec{flex:1;min-width:0;height:22px;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:0 4px;overflow:hidden;font-size:12.5px;line-height:22px;color:var(--ph-sub);font-variant-numeric:tabular-nums;white-space:nowrap}
.pk-rec b{font-weight:600;font-size:15px;color:var(--ph-ink)}
.pk-felt{position:relative;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:4px;padding:13px 14px 14px;border:8px solid transparent;border-radius:58px;overflow:hidden;box-shadow:inset 0 0 0 1.5px rgba(214,169,74,.5);
  background:radial-gradient(82% 56% at 50% 47%,#248459,#17653f 60%,#0f4a30) padding-box,linear-gradient(168deg,#5a3e2c,#2c1d14 34%,#1d130d 64%,#44301f) border-box}
.pk-felt>*{position:relative}
.pk .mini{width:calc(var(--c)*1px);height:calc(var(--c)*1.37px);font-size:calc(var(--c)*.5px);border-radius:calc(var(--c)*.1px);box-shadow:0 1px 3px rgba(0,0,0,.45)}
.pk .mini.blank{background:rgba(255,248,234,.05);box-shadow:inset 0 0 0 1.5px rgba(255,248,234,.1)}
.pk .mini span{display:block;line-height:0;margin-top:calc(var(--c)*.06px)}.pk .mini svg{width:calc(var(--c)*.42px);height:calc(var(--c)*.42px);fill:currentColor}
.pk .mini.gone{visibility:hidden}
.pk .mini.win{box-shadow:0 0 0 2px #f0c462,0 2px 6px rgba(0,0,0,.5)}
.pk .mini.lose{opacity:.42;box-shadow:none}.pk-foe .mini.lose{opacity:.64}
.pk-cs{display:flex;gap:calc(var(--c)*.09px);flex:none}
.pk-foe,.pk-me{display:flex;align-items:center;justify-content:center;gap:calc(var(--u)*12px);max-width:100%}
.pk-foe{--c:calc(var(--u)*40)}
.pk-plate{display:flex;align-items:center;gap:9px;min-width:0;padding:4px 16px 4px 4px;border-radius:30px;background:rgba(8,18,13,.5)}
.pk-face{position:relative;flex:none;width:calc(var(--u)*46px);height:calc(var(--u)*46px);border-radius:50%;display:grid;place-items:center;color:#fff8ea;box-shadow:inset 0 0 0 1.5px rgba(255,248,234,.22)}
.pk-face svg{width:56%;height:56%;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.pk-foe.on .pk-face{box-shadow:0 0 0 2.5px #f0c462}
.pk-d{flex:none;display:inline-block;width:18px;height:18px;border-radius:50%;background:#f3ecdd;color:#1b1512;font:700 11px/18px var(--body);font-style:normal;text-align:center}
.pk-face .pk-d{position:absolute;right:-4px;bottom:-3px;box-shadow:0 1px 2px rgba(0,0,0,.5)}
.pk-who{min-width:0}.pk-who b{display:block;font-size:15px;font-weight:600;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pk-n{font-size:15px;line-height:1.3;color:#e3ecdf;font-variant-numeric:tabular-nums;white-space:nowrap}
.pk-n.up{color:#f0c462;font-weight:600}
.pk-bet{position:relative;display:inline-flex;align-items:center;gap:6px;height:27px;padding:0 13px 0 6px;border-radius:14px;background:rgba(9,8,7,.66);font:600 14px/1 var(--body);font-variant-numeric:tabular-nums;white-space:nowrap}
.pk-bet.none{visibility:hidden}.pk-bet.txt{padding:0 13px}.pk-bet.txt>i{display:none}.pk-bet.pct{background:#f0c462;color:#1b1512;font-size:15px}
.pk-bet.talk{padding:0 13px;background:#f6efe1;color:#1b1512;font-weight:500}.pk-bet.talk>i{display:block;position:absolute;left:50%;top:-6px;width:0;height:0;margin-left:-6px;border:6px solid transparent;border-top:0;border-bottom-color:#f6efe1;background:none;box-shadow:none;border-radius:0}
.pk-bet.dots span::after{content:"";display:inline-block;width:24px;height:6px;vertical-align:1px;background:radial-gradient(circle,#f3ecdd 2.5px,transparent 3px) 0/8px 6px;animation:pkd 1s steps(3,jump-none) infinite}
@keyframes pkd{from{clip-path:inset(0 66% 0 0)}to{clip-path:inset(0)}}
.pk-chip{--k:#a51d23;flex:none;width:16px;height:16px;border-radius:50%;background:radial-gradient(circle,var(--k) 0 3.4px,#f1e8d4 3.9px 4.9px,transparent 5.3px),repeating-conic-gradient(from -15deg,#f1e9d8 0 30deg,var(--k) 0 60deg);box-shadow:0 1px 2px rgba(0,0,0,.5)}
.pk-chip.fly{position:absolute;z-index:3}
.pk-mid{display:flex;flex-direction:column;align-items:center;gap:7px}
.pk-pot{display:flex;align-items:center;gap:7px;font-size:14px;line-height:1.3;color:#e3ecdf;font-variant-numeric:tabular-nums}.pk-pot b{font-size:18px;font-weight:600;color:#fff8ea}.pk-pot.none{visibility:hidden}
.pk-prow{display:flex;align-items:center;justify-content:center;align-self:stretch}
.pk-board{--c:calc(var(--u)*54);display:flex;gap:5px}
.pk-me{--c:calc(var(--u)*74)}
.pk-info{min-width:96px;max-width:106px}.pk.wide .pk-info{max-width:142px}
.pk-info b{display:block;font-size:17px;font-weight:600;line-height:1.3}.pk-info div{display:flex;align-items:center;gap:7px}
.pk-act{display:flex;flex-direction:column;gap:8px;min-width:0}
.pk-sz{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}
#phone .pk-sz button{min-width:0;min-height:46px;padding:0;border:1px solid var(--ph-line);border-radius:12px;background:var(--ph-card);color:var(--ph-ink);font:600 15px/1.15 var(--body);cursor:pointer;font-variant-numeric:tabular-nums}
.pk-sz i{display:block;margin-top:2px;font:400 12px/1.15 var(--body);font-style:normal;color:var(--ph-sub)}
.pk-sz .fr{display:inline-block;font-size:20px;line-height:17px}
#phone .pk-sz button[aria-pressed=true]{border-color:var(--ph-accent);color:#f0c462;background:#35281d}.pk-sz [aria-pressed=true] i{color:#dcc391}
.pk-go{display:flex;gap:7px}
#phone .pk-go button{position:relative;isolation:isolate;flex:1;min-width:0;min-height:56px;padding:0 4px;border:1.5px solid transparent;border-radius:17px;overflow:hidden;font:600 17px/1.15 var(--body);color:var(--ph-ink);background:var(--ph-card);cursor:pointer;font-variant-numeric:tabular-nums;white-space:nowrap}
#phone .pk-go .f{border-color:#9b2f33;background:#261514}#phone .pk-go .c{background:#1a7049}#phone .pk-go .r{border-color:#b98d38;background:#2d231a;color:#f0c462}#phone .pk-go .n{background:var(--ph-accent);color:#1b1512}
.pk button:active{filter:brightness(.8)}#phone .pk-go button:disabled,#phone .pk-sz button:disabled{opacity:.38;cursor:default}
#phone .pk-go .long{font-size:15px;letter-spacing:-.02em}#phone .pk-go .skip{background:var(--ph-card);color:var(--ph-ink);border-color:var(--ph-line)}
.pk-go .n.auto::after{content:"";position:absolute;z-index:-1;inset:0;background:rgba(255,248,234,.34);transform:scaleX(0);transform-origin:0 0;animation:pkt var(--t,2s) linear}
@keyframes pkt{to{transform:none}}
.pk-say{min-height:46px;display:flex;flex-direction:column;justify-content:center;text-align:center;line-height:1.35}.pk-say b{font-size:18px;font-weight:600}.pk-say b.good{color:#8fdcae}.pk-say b.bad{color:#f0a196}.pk-say span{font-size:13.5px;color:#dccfb9}
.pk-row{display:flex;gap:4px;align-self:stretch}
.pk-st{flex:1;min-width:0;padding:7px 0;border-radius:13px;background:rgba(9,8,7,.42);text-align:center;font-size:12.5px;line-height:1.3;color:#d9e6da;white-space:nowrap}
.pk-st b{display:block;font-size:14px;font-weight:600;color:#fff8ea}.pk-st.out{opacity:.6}.pk-st.jam{background:#ab3d22;color:#fff}.pk-st.my{background:#f3ecdd;color:#4a4036;letter-spacing:-.03em}.pk-st.my b{color:#1b1512}
.pk-big{--c:calc(var(--u)*76)}
.pk-map{display:block;width:100%;height:221px}
/* 펠트가 낮을 때(작은 폰 · 가로): 상대의 베팅은 팟과 같은 줄로, 내 베팅은 내 줄 끝으로 */
#phone .pk.low{gap:8px}.pk.low .pk-felt{padding:7px 18px 9px;border-width:6px;border-radius:36px}
.pk.low .pk-foe{--c:calc(var(--u)*31)}.pk.low .pk-face{width:calc(var(--u)*38px);height:calc(var(--u)*38px)}.pk.low .pk-plate{padding:3px 12px 3px 3px;gap:7px}.pk.low .pk-who b{font-size:14px;line-height:1.2}.pk.low .pk-n{font-size:14px;line-height:1.2}
.pk.low .pk-mid{gap:3px}.pk.low .pk-board{--c:calc(var(--u)*46);gap:4px}.pk.low .pk-me{--c:calc(var(--u)*54)}.pk.low .pk-pot{font-size:13px}.pk.low .pk-pot b{font-size:16px}
.pk.low .pk-foe,.pk.low .pk-me{align-self:stretch;justify-content:flex-start}.pk.low .pk-foe .pk-bet,.pk.low .pk-me .pk-bet{margin-left:auto}.pk.low .pk-prow{justify-content:space-between;min-height:25px}
.pk.low .pk-bet{height:25px;font-size:13px;padding-right:10px}.pk.low .pk-bet.talk>i{left:18px}.pk.low .pk-info{min-width:0}.pk.low .pk-info b{font-size:15px}
.pk.low .pk-st{padding:3px 0}.pk.low .pk-big{--c:calc(var(--u)*58)}.pk.low .pk-say{min-height:40px}.pk.low .pk-say b{font-size:16px}.pk.low .pk-say span{font-size:13px}
#phone .pk.low .pk-go button{min-height:50px;border-radius:15px}#phone .pk.low .pk-sz button{min-height:42px}
.pk.slim .pk-felt{padding:7px 12px 9px}.pk.slim .pk-foe{gap:7px}.pk.slim .pct{padding:0 8px}.pk.slim .mb{padding:0 10px}.pk.slim .mb>i{display:none}
#phone .pk.slim .pk-go button{padding:0;font-size:15px}#phone .pk.slim .pk-go .long{font-size:13px}#phone .pk.slim .pk-sz button{font-size:14px}
.pk-log{display:none}
#phone .pk.wide{grid-template:auto minmax(0,1fr) auto/minmax(0,1.16fr) minmax(0,1fr);gap:8px 14px;padding:0 10px 9px 8px}
.pk.wide .pk-felt{grid-area:1/1/4/2}.pk.wide .pk-top{grid-area:1/2}.pk.wide .pk-map{grid-area:2/2;height:100%}.pk.wide .pk-act{grid-area:3/2}
.pk.wide .pk-log{grid-area:2/2;display:flex;flex-direction:column;justify-content:safe center;gap:6px;min-height:0;padding:0 4px;overflow:hidden;font-size:13px;line-height:1.35;color:#d8ccb8;font-variant-numeric:tabular-nums}
.pk-log div{display:flex}.pk-log b{flex:none;width:58px;font-weight:400;color:var(--ph-sub)}
#phone .pk.wide .pk-seg button{min-width:0;padding:0 11px;min-height:36px}#phone .pk.wide .pk-go button{min-height:54px;font-size:16px}#phone .pk.wide .pk-go .long{font-size:14px}#phone .pk.tiny .pk-go button{white-space:normal}#phone .pk.tiny .pk-sz button{font-size:14px}
.pk.slim .pk-st,.pk.tiny .pk-st{font-size:11px;line-height:1.45}`);

let ui = null;
/* 카드 한 장. c: undefined 빈 자리 · null 뒷면 · 숫자 그 카드.  add 붙일 모양(win·lose·gone).  엎어진 것이 앞면이 되면 넘기고, 빈 자리에 오면 떨어뜨린다(n = 몇 번째로) */
function face(e, c, add, n) {
  const key = (c === undefined ? 'x' : c === null ? 'b' : c) + '|' + (add || ''), was = e._k; if (was === key) return; e._k = key; const up = typeof c === 'number', old = was && was.split('|')[0];
  if (up) { const k = Cards.css(c), p = el('span'); e.textContent = k.rank; p.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + PIP[c / 13 | 0] + '"/></svg>'; e.append(p); e.className = 'mini' + (k.red ? ' red' : ''); e.setAttribute('aria-label', SUIT_SAY[c / 13 | 0] + ' ' + k.rank); }
  else { e.textContent = ''; e.className = 'mini ' + (c === null ? 'back' : 'blank'); if (c === null) e.setAttribute('aria-label', '엎어 둔 카드'); else e.removeAttribute('aria-label'); }
  e.setAttribute('role', 'img'); if (add) e.className += ' ' + add; if (!was || calm() || old === String(c) || c === undefined) return;
  if (up && (old === 'b' || e._flip)) e.animate([{ transform: 'rotateY(88deg)' }, { transform: 'none' }], { duration: 150, delay: n * 55, easing: 'ease-out', fill: 'backwards' });
  else if (old === 'x') e.animate([{ transform: 'translateY(-' + (e._drop || 14) + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 150, delay: n * 70, easing: 'ease-out', fill: 'backwards' });
}
const cards = (n, c) => { const b = el('div', c); for (let i = 0; i < n; i++) b.append(el('span', 'mini blank')); return b; };
/* 새 판: 앞 판의 카드를 치워야 새 카드가 떨어지는 것이 보인다 */
function deck() { if (ui.kind) return; for (const b of [ui.mc, ui.oc, ui.board]) for (const e of b.children) face(e, undefined, '', 0); }
const say = t => { if (ui && ui.live.textContent !== t) ui.live.textContent = t; };
/* 칩이 오가는 시늉: 셈과는 상관없는 0.2초짜리 장식 */
const slide = (e, y) => { if (!calm()) e.animate([{ transform: 'translateY(' + y + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 150, easing: 'ease-out' }); };
const tint = n => n >= 1000 ? '#cb9412' : n >= 500 ? '#4f2e84' : n >= 100 ? '#26221f' : '#a51d23';      // 테이블 칩의 색 그대로(초록은 천에 묻혀서 뺐다)
function fly(from, to, n, wait) {
  if (!ui || calm() || !(n > 0)) return; const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), f = ui.felt.getBoundingClientRect(), z = ui.felt.clientLeft; if (!a.width || !b.width) return;
  const x = a.left + a.width / 2, y = a.top + a.height / 2, go = 'translate(' + (b.left + b.width / 2 - x) + 'px,' + (b.top + b.height / 2 - y) + 'px)';
  for (let i = 0; i < 3; i++) {
    const c = el('i', 'pk-chip fly'); c.style.setProperty('--k', tint(n)); c.style.left = x - f.left - z - 8 + 'px'; c.style.top = y - f.top - z - 8 + 'px'; ui.felt.append(c);
    const m = c.animate([{ transform: 'none', opacity: 1 }, { transform: go, opacity: 1, offset: 0.86 }, { transform: go, opacity: 0 }], { duration: 230, delay: (wait || 0) + i * 45, easing: 'cubic-bezier(.4,.1,.5,1)', fill: 'forwards' }); m.onfinish = m.oncancel = () => c.remove();
  }
}
function toPot() { if (!ui || ui.kind) return false; const p = ui.pot.firstChild; fly(ui.obet.firstChild, p, op.bet); fly(ui.mbet.firstChild, p, me.bet); return op.bet + me.bet > 0; }
/* 팟이 이긴 사람에게 건너간 다음에 그 사람의 칩 숫자가 오른다 */
let payT = 0;
function pay(wait) { clearTimeout(payT); const done = () => { if (!paid) { paid = true; draw(); } }; if (!on || !ui || ui.kind || calm()) { done(); return; } for (const w of res.wins) fly(ui.pot.firstChild, w.seat ? ui.ochips : ui.mchips, w.amount, wait); payT = setTimeout(done, wait + 260); }

function make(root) {
  const u = ui = { root: el('div', 'pk') }, top = el('div', 'pk-top'), seg = el('div', 'pk-seg'); root.append(u.root); seg.setAttribute('role', 'tablist');
  u.tabs = ['헤즈업', '올인 퀴즈'].map((t, i) => { const b = el('button', '', t); b.setAttribute('role', 'tab'); b.onclick = () => tab(i); seg.append(b); return b; });
  u.rec = el('div', 'pk-rec'); u.live = el('span', 'pk-sr'); u.live.setAttribute('role', 'status'); top.append(seg, u.rec, u.live); u.felt = el('div', 'pk-felt'); u.act = el('div', 'pk-act'); u.root.append(top, u.felt, u.act); u.kind = -1;
  if (window.ResizeObserver) { u.ro = new ResizeObserver(fit); u.ro.observe(root); } else addEventListener('resize', fit);
}
function tab(i) { if (ui.kind === i) return; clearTimeout(timer); clearTimeout(payT); if (i !== db.tab) { db.tab = i; save(); } resume(); }
/* 고른 게임을 이어 간다. 퀴즈를 보는 동안 헤즈업의 할 일은 멈춰 있다 */
function resume() {
  paid = true; if (db.tab) { if (!Q) recall(); if (!Q) ask(); draw(); return; }
  if (!H) { if (db.live && replay(db.live)) { db.live = L; phase = 'run'; draw(); after(520, step); } else { db.live = null; H = null; deal(); } return; }
  draw(); ui.n.style.setProperty('--t', '520ms'); if (job) timer = setTimeout(fire, 520);
}
/* 뼈대는 게임이 바뀔 때만 새로 짠다 */
function build() {
  const u = ui, i = db.tab; if (u.kind === i) return; u.kind = i; u.felt.textContent = u.act.textContent = ''; if (u.side) u.side.remove(); u.tabs.forEach((b, k) => b.setAttribute('aria-selected', k === i)); u.sizes = u.obet = null; u.who = -1;
  const go = el('div', 'pk-go'), btn = (c, t, f) => { const b = el('button', c, t); b.onclick = f; go.append(b); return b; }, chip = c => { const b = el('div', 'pk-bet ' + c), x = el('span'); b.append(el('i', 'pk-chip'), x); b._t = x; return b; };
  u.say = el('div', 'pk-say'); u.say1 = el('b'); u.say2 = el('span'); u.say.append(u.say1, u.say2);
  if (!i) {
    u.foe = el('div', 'pk-foe'); u.plate = el('div', 'pk-plate'); u.face = el('span', 'pk-face'); u.ini = el('span'); u.ini.style.display = 'contents'; u.d1 = el('i', 'pk-d', 'D'); u.face.append(u.ini, u.d1); const who = el('div', 'pk-who'); u.name = el('b'); u.ochips = el('span', 'pk-n'); who.append(u.name, u.ochips); u.plate.append(u.face, who); u.oc = cards(2, 'pk-cs'); u.pc = chip('pct txt'); u.foe.append(u.plate, u.oc, u.pc); u.obet = chip('ob');
    const mid = el('div', 'pk-mid'); u.pot = el('div', 'pk-pot'); u.potN = el('b'); u.pot.append(el('i', 'pk-chip'), '팟 ', u.potN); u.board = cards(5, 'pk-board'); for (const e of u.board.children) e._flip = true; u.prow = el('div', 'pk-prow'); u.prow.append(u.pot); mid.append(u.prow, u.board); u.mbet = chip('mb');
    u.mine = el('div', 'pk-me'); u.info = el('div', 'pk-info'); const line = el('div'); u.mc = cards(2, 'pk-cs'); for (const e of u.mc.children) e._drop = 30; u.hand = el('b'); u.mchips = el('span', 'pk-n'); u.d0 = el('i', 'pk-d', 'D'); line.append(u.mchips, u.d0); u.info.append(u.hand, line); u.mine.append(u.mc, u.info); u.felt.append(u.foe, mid, u.mine);
    u.sz = el('div', 'pk-sz'); u.sizes = [0, 1, 2, 3, 4].map(k => { const b = el('button'), t = el('span'), n = el('i'); b.append(t, n); b._t = t; b._n = n; b.onclick = () => { if (phase === 'me' && list[k][2]) { pick = k; draw(); } }; u.sz.append(b); return b; });
    u.f = btn('f', '폴드', () => mine({ type: 'fold' })); u.c = btn('c', '체크', () => mine({ type: H.legal(0).toCall > 0 ? 'call' : 'check' })); u.r = btn('r', '레이즈', () => { const x = list[pick]; if (x && x[2]) mine({ type: 'raise', to: x[1] }); }); u.n = btn('n', '다음 판', next); u.felt.onclick = next; u.act.append(u.say, u.sz, go);
    u.side = u.log = el('div', 'pk-log'); for (const t of ['프리플랍', '플랍', '턴', '리버']) { const d = el('div'); d.append(el('b', '', t), el('span')); u.log.append(d); } u.root.insertBefore(u.log, u.act);
  } else {
    u.felt.onclick = null; u.row = el('div', 'pk-row'); u.st = POS.map(p => { const s = el('div', 'pk-st'), t = el('span'); s.append(el('b', '', p), t); s._t = t; u.row.append(s); return s; }); u.big = cards(2, 'pk-cs pk-big'); u.felt.append(u.row, u.big, u.say);
    u.side = u.map = el('canvas', 'pk-map'); u.map.setAttribute('role', 'img'); u.root.insertBefore(u.map, u.act); u.f = btn('f', '폴드', () => answer(false)); u.c = btn('c', '콜', () => answer(true)); u.r = btn('r', '올인', () => answer(true)); u.n = btn('n', '다음 문제', more); u.act.append(go);
  }
  fit();
}
/* 앱 칸에 맞춘다.  wide = 넓고 낮다(가로 휴대폰): 펠트는 왼쪽, 나머지는 오른쪽.  low = 펠트가 낮다: 베팅이 팟 줄과 내 줄로 들어간다.  --u = 카드 크기의 배율 */
function fit() {
  const u = ui, r = u && u.root, W = r && r.clientWidth, h = r && r.clientHeight; if (!W || !h || u.kind < 0) return;
  const wide = u.wide = W >= 480 && W > h * 1.1, low = u.low = wide || h < 520; cls(r, 'wide', wide); cls(r, 'low', low); cls(r, 'slim', W < 320); cls(r, 'tiny', wide && W < 600);
  if (!u.kind) { if (u.obet.parentNode !== (low ? u.prow : u.felt)) { if (low) { u.prow.append(u.obet); u.mine.append(u.mbet); } else { u.felt.insertBefore(u.obet, u.foe.nextSibling); u.felt.insertBefore(u.mbet, u.mine); } } if (H) drawH(); }
  else u.map.style.height = wide ? '' : clamp(Math.floor((h - 128) * 0.44 / 13), 8, 21) * 13 + 'px';
  const f = u.felt, [fw, fh] = u.kind ? low ? [300, 170] : [300, 236] : low ? [300, 232] : [312, 398]; let z = clamp(Math.min(f.clientWidth / fw, f.clientHeight / fh), 0.7, 1.3);
  do r.style.setProperty('--u', z.toFixed(3)); while (f.scrollHeight > f.clientHeight + 1 && (z -= 0.03) > 0.6); r.style.overflowY = r.scrollHeight > r.clientHeight + 4 ? 'auto' : 'hidden'; if (u.kind) map();      // 다 들어가면 손가락에 끌려 출렁이지 않게
}
const mine = a => { if (phase === 'me' && H.toAct === 0 && performance.now() - upAt > 180) act(0, a); };
function draw(fresh) { if (!ui) return; build(); if (db.tab) drawQ(fresh); else drawH(); }
const rec = (t, n, best) => { const k = t + n + '/' + best, r = ui.rec; if (r._k === k) return; r._k = k; const a = el('span', '', t + ' '); a.append(el('b', '', n)); r.textContent = ''; r.append(a); if (best) r.append(el('span', '', '· 최고 ' + best)); };      // 좁으면 최고 기록이 아랫줄로 밀려 숨는다
/* 베팅 자리의 글: 칩과 함께(n > 0), 글만, 또는 상대의 한마디 */
function bet(e, t, n, kind) { cls(e, 'none', !t && kind !== 'dots'); cls(e, 'txt', !(n > 0)); for (const k of ['talk', 'dots', 'pct']) cls(e, k, kind === k); put(e._t, t); if (n > 0) e.firstChild.style.setProperty('--k', tint(n)); }
function drawH() {
  const u = ui, B = H.board, end = phase === 'end', my = phase === 'me', won = end && res.contested ? res.scores.filter(x => res.pots[0].winners.includes(x.seat)).flatMap(x => x.five) : null, tone = c => won ? (won.includes(c) ? 'win' : 'lose') : '', gain = [0, 0], all = end ? res.pots.reduce((a, p) => a + p.amount, 0) : H.pot(); if (end) for (const w of res.wins) gain[w.seat] += w.amount;
  const roll = open && phase === 'run'; rec('이긴 상대', db.run, db.best); put(u.name, op.name); if (u.who !== foe) { u.who = foe; u.ini.innerHTML = svg(FOES[foe][2]); u.face.style.background = FOES[foe][1]; } show(u.d1, H.dealer === 1); show(u.d0, H.dealer === 0); cls(u.foe, 'on', phase === 'op');
  const left = (p, i) => { const v = p.chips - (paid ? 0 : gain[i]); return v || end ? fmt(v) : '올인'; }; put(u.ochips, left(op, 1)); put(u.mchips, left(me, 0)); cls(u.ochips, 'up', end && paid && gain[1]); cls(u.mchips, 'up', end && paid && gain[0]);
  for (let i = 0; i < 2; i++) { face(u.oc.children[i], open ? op.cards[i] : null, op.folded ? 'gone' : open && won ? tone(op.cards[i]) : '', i); face(u.mc.children[i], me.cards[i], me.folded ? 'lose' : tone(me.cards[i]), i); }
  for (let i = 0; i < 5; i++) face(u.board.children[i], B[i], i < B.length ? tone(B[i]) : '', i < 3 ? i : 0);
  put(u.potN, fmt(all)); cls(u.pot, 'none', end && paid); u.pot.firstChild.style.setProperty('--k', tint(all));
  const odd = n => (u.low ? '' : '승률 ') + n + '%'; show(u.pc, u.low && pct >= 0); if (u.low && pct >= 0) put(u.pc._t, odd(100 - pct));
  if (phase === 'op') bet(u.obet, '', 0, 'dots'); else if (talk) bet(u.obet, talk, 0, 'talk'); else if (pct >= 0) bet(u.obet, u.low ? '' : odd(100 - pct), 0, u.low ? '' : 'pct'); else if (end) bet(u.obet, res.contested ? Engine.ranked(op.score) : '', 0); else bet(u.obet, said[1] || (op.bet ? fmt(op.bet) : ''), said[1] === '체크' ? 0 : op.bet);
  if (pct >= 0) bet(u.mbet, odd(pct), 0, 'pct'); else bet(u.mbet, end ? '' : (u.low && me.bet ? '' : said[0]) || (me.bet ? fmt(me.bet) : ''), said[0] === '체크' ? 0 : me.bet);
  put(u.hand, me.folded ? '폴드' : B.length ? Engine.ranked(Engine.evalHand(me.cards.concat(B))) : H.dealer ? '빅 블라인드' : '버튼');
  log.forEach((l, i) => { const d = u.log.children[i]; put(d.lastChild, l.join(' · ')); show(d, l.length > 0); }); if (u.wide) for (const d of u.log.children) { if (u.log.scrollHeight <= u.log.clientHeight + 1) break; show(d, false); }      // 자리가 모자라면 앞 거리부터 감춘다
  /* 단추 */
  const one = end || roll; show(u.sz, !one); show(u.say, one); for (const b of [u.f, u.c, u.r]) show(b, !one); show(u.n, one); cls(u.n, 'auto', end && !over); cls(u.n, 'skip', roll);
  const x = my && list[pick], G = my ? H.legal(0) : null; u.sizes.forEach((b, i) => { const v = list[i], at = !!x && i === pick && x[2]; put(b._t, v[0]); cls(b._t, 'fr', v[0].length === 1 && v[0] !== '팟'); put(b._n, v[2] ? fmt(v[1]) : '–'); b.disabled = !my || !v[2]; if (b._at !== at) { b._at = at; b.setAttribute('aria-pressed', at); } });
  if (roll) { put(u.say1, '올인'); u.say1.className = ''; put(u.say2, '나 ' + fmt(L.me - me.chips) + ' · 상대 ' + fmt(ALL - L.me - op.chips)); show(u.say2, true); put(u.n, '넘기기'); return; }
  if (!end) {
    u.f.disabled = !my || G.canCheck; u.c.disabled = !my; u.r.disabled = !x || !x[2]; if (my) cap = [G.canCheck ? '체크' : G.toCall >= me.chips ? '올인 콜' : '콜 ' + fmt(G.toCall), !x || !x[2] ? '레이즈' : x[1] >= G.maxTo ? '올인 ' + fmt(x[1]) : (H.currentBet > 0 ? '레이즈 ' : '벳 ') + fmt(x[1])];
    [u.c, u.r].forEach((b, i) => { put(b, cap[i]); cls(b, 'long', cap[i].length > 8); }); if (my) say('내 차례. ' + u.hand.textContent + '. ' + (said[1] ? '상대 ' + said[1] + '. ' : '') + u.c.textContent); return;
  }
  const net = me.chips - L.me, tie = gain[0] && gain[1], a = res.contested ? Engine.ranked(me.score) : '', b = res.contested ? Engine.ranked(op.score) : '';
  put(u.say1, tie ? '나눠 가짐' : (over > 0 ? op.name + ' 탈락 ' : over < 0 ? '탈락 ' : me.folded ? '폴드 ' : '') + signed(net)); u.say1.className = tie ? '' : net > 0 ? 'good' : 'bad';
  put(u.say2, a ? a === b ? '둘 다 ' + a + (tie ? '' : net > 0 ? ' · 키커로 승' : ' · 키커로 패') : '나 ' + a + ' · 상대 ' + b : op.folded ? '상대 폴드' : open ? '상대 ' + Engine.ranked(Engine.evalHand(op.cards.concat(B))) : ''); show(u.say2, !!u.say2.textContent);
  put(u.n, over > 0 ? '다음 상대' : over < 0 ? '다시 하기' : '다음 판'); say(u.say1.textContent + '. ' + u.say2.textContent);
}
function drawQ(fresh) {
  const u = ui, q = Q, done = q.pick !== null, call = q.vs !== undefined, verb = call ? '콜' : '올인'; rec('연속 정답', db.q.run, db.q.best);
  u.st.forEach((s, i) => { const jam = i === q.vs, my = i === q.pos, out = i < q.pos && !jam; s.className = 'pk-st' + (jam ? ' jam' : my ? ' my' : out ? ' out' : ''); put(s._t, jam ? '올인' : my ? '나 ' + q.stack + 'BB' : out ? '폴드' : i === 3 ? '0.5BB' : i === 4 ? '1BB' : '대기'); });
  if (fresh) for (const e of u.big.children) face(e, undefined, '', 0); for (let i = 0; i < 2; i++) face(u.big.children[i], q.cards[i], '', i); show(u.f, !done); show(u.c, !done && call); show(u.r, !done && !call); show(u.n, done);
  const p = q.P[q.k], mix = p > 0.05 && p < 0.95, near = p >= 0.35 && p <= 0.65, name = NAMES[q.k], w = Math.max(1, Math.round(q.w * 100));
  const pc = x => Math.round(x * 100) + '%', best = p > 0.5 ? verb : '폴드', upto = done ? till(q.T, q.stack, q.k) : 0;
  put(u.say1, !done ? call ? POS[q.vs] + ' 올인 ' + q.stack + 'BB' : (q.pos ? '앞 모두 폴드 · ' : '첫 차례 · ') + q.stack + 'BB' : near ? '둘 다 정답' : q.ok ? '정답' : '오답 · ' + best); u.say1.className = !done ? '' : q.ok ? 'good' : 'bad';
  put(u.say2, !done ? '5인 · 모두 같은 스택 · 앤티 없음' : name + ' ' + (mix ? verb + ' ' + pc(p) + ' 폴드 ' + pc(1 - p) : !upto ? '늘 폴드' : upto > 20 ? '늘 ' + verb : upto + 'BB까지 ' + verb) + ' · ' + verb + ' 레인지 ' + w + '%'); say(done ? u.say1.textContent + '. ' + u.say2.textContent : '내 자리 ' + POS[q.pos] + '. ' + u.say1.textContent + '. ' + name); map(done);
}
/* 작은 표: 고르기 전에는 내 패의 자리만, 고른 뒤에는 이 자리의 답을 모두. 오른쪽 위 같은 무늬, 왼쪽 아래 다른 무늬 */
function map(glow) {
  const u = ui, c = u.map, W = c && c.clientWidth, h = c && c.clientHeight, q = Q; if (!W || !h || !q || !c.getContext) return; const d = Math.min(3, window.devicePixelRatio || 1), g = c.getContext('2d'), done = q.pick !== null, call = q.vs !== undefined, cw = (W + 1) / 13, ch = (h + 1) / 13, fs = Math.min(11.5, ch * 0.7), few = fs < 8;      // 칸이 낮으면 페어 줄과 내 패에만 이름을 쓴다
  const cx = Math.round(W * d), cy = Math.round(h * d); if (c.width !== cx || c.height !== cy) { c.width = cx; c.height = cy; } g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, h); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 ' + Math.max(8.5, fs) + 'px ' + getComputedStyle(u.root).fontFamily;
  if (!u.fonts && document.fonts) { u.fonts = true; if (!document.fonts.check(g.font, 'AKs')) document.fonts.load(g.font, 'AKs').then(() => { if (ui === u) map(); }, () => {}); }      // 처음 켤 때 글꼴이 아직이면 온 다음에 다시 그린다
  for (let k = 0; k < 169; k++) {
    const [i, j] = cell(k), x = j * cw, y = i * ch, w = cw - 1, z = ch - 1; let p = done ? q.P[k] : 0; if (p < 0.04) p = 0; if (p > 0.96) p = 1;
    g.fillStyle = '#2a211c'; g.fillRect(x, y, w, z); if (p) { g.fillStyle = call ? '#2f67a9' : '#cc9025'; g.fillRect(x, y, w * p, z); }
    if (few && (ch < 9 || i !== j && k !== q.k)) continue; const yes = call ? '#fffaf0' : '#1a1206', no = done ? '#a39a8b' : k === q.k ? '#fff8ea' : '#75695c', ink = c => { g.fillStyle = c; g.fillText(I18n.t(NAMES[k]), x + w / 2, y + z / 2 + (few ? 0 : 0.5)); }, part = (c, a, b) => { g.save(); g.beginPath(); g.rect(x + w * a, y, w * (b - a), z); g.clip(); ink(c); g.restore(); };
    if (p === 0 || p === 1) ink(p ? yes : no); else { part(yes, 0, p); part(no, p, 1); }      // 섞어 치는 칸은 글자색도 반씩
  }
  const [i, j] = cell(q.k); g.lineWidth = 2; g.strokeStyle = '#15100d'; g.strokeRect(j * cw - 2, i * ch - 2, cw + 3, ch + 3); g.strokeStyle = '#fff8ea'; g.strokeRect(j * cw - 0.5, i * ch - 0.5, cw, ch);
  c.setAttribute('aria-label', done ? '이 자리의 표: 상위 ' + Math.round(q.w * 100) + '%' : '표에서 내 패는 ' + NAMES[q.k]); if (glow && !calm()) c.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
}
/* PC 의 자판: 테이블과 같은 글쇠 */
function key(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing || !ui) return; const k = e.key.toLowerCase(), u = ui, hit = b => { if (b && !b.hidden && !b.disabled) { b.click(); e.preventDefault(); } };
  if (k === 'f') hit(u.f); else if (k === 'c') hit(u.c); else if (k === 'r') hit(u.r); else if (k >= '1' && k <= '5' && k.length === 1 && u.sizes) hit(u.sizes[k - 1]); else if ((k === 'enter' || k === ' ') && !(e.target && e.target.tagName === 'BUTTON')) hit(u.n);
}

Phone.add({
  id: 'pocket', name: '포커', tint: '#7c2730', order: 20,
  icon: '<svg viewBox="0 0 24 24"><rect x="4.2" y="5.6" width="10.6" height="14.6" rx="2" transform="rotate(-9 9.5 12.9)"/><path d="M14.9 4.6l3.9.8a2 2 0 0 1 1.5 2.4l-2.2 10"/><path d="M9.6 9.2c1.5 1.9 3 2.7 3 4.3a1.6 1.6 0 0 1-2.6 1.2l.5 1.7H8.7l.5-1.7a1.6 1.6 0 0 1-2.6-1.2c0-1.6 1.5-2.4 3-4.3z" fill="currentColor" stroke="none"/></svg>',
  open(root) { on = true; make(root); addEventListener('keydown', key, true); resume(); },
  close() { on = false; clearTimeout(timer); clearTimeout(payT); paid = true; removeEventListener('keydown', key, true); if (ui && ui.ro) ui.ro.disconnect(); else removeEventListener('resize', fit); ui = null; },
});
})();
