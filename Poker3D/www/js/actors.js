/* actors.js — 테이블에 앉은 사람들의 몸짓(상대 넷 + 1인칭 내 팔).  전역: Actors
 *
 * game.js 가 규칙상 일어난 일을 알려 주면, 여기서 그것을 몸으로 연기한다(칩을 내밀고, 카드를 밀고, 테이블을 두드리고…).
 *
 *   Actors.init(players)             상대 모형을 만들어 players[i].figure 에 넣는다. 내 팔은 Actors.self
 *   Actors.turn(player|null)         누구 차례인지(시선·차례 표시). 내 차례면 Sfx 'turn'
 *   Actors.act(player, r) → Promise  r = Engine.Hand.act() 의 결과 {type, amount, to, allIn, opened} 또는 블라인드 {type:'blind', amount}
 *        call/raise/blind: 칩을 stackGroup → betGroup 으로 옮긴다(끝나면 stack = player.chips, bet = player.bet)
 *        check: 테이블을 두드린다.   fold: 카드를 앞으로 민다(걷어 가는 것은 Dealer.muck)
 *        {type:'muck'}: 쇼다운에서 진 패를 보여 주지 않고 엎은 채 앞으로 밀어 버린다(걷어 가는 것은 Dealer.muck)
 *   Actors.think(player, d) → Promise   상대가 고민하는 시간과 몸짓. d = Engine.decide() 의 결과 {type, to, thinkMs, tell:'snap'|'normal'|'tank'|'act', line}.
 *        d.thinkMs 만큼(P3D.sleep 기준) 지난 뒤 resolve — 그 뒤 game.js 가 행동을 확정하고 Actors.act 를 부른다
 *   Actors.peek(player) → Promise    받은 홀 카드를 슬쩍 확인하는 몸짓(상대용). 사람마다 다른 때에 본다 — 기다리지 않고 불러도 된다
 *   Actors.showCards(player[, opt]) → Promise   패를 깐다: 손으로 홀 카드 두 장을 집어 뒤집으며 가운데 쪽으로 던진다. 카드는 미끄러져
 *        P3D.showPose(seat, i) 에 정확히 선다(앞면이 위, 내 쪽으로 똑바로, SHOW_SCALE 배, 점보 앞면). 두 장이 다 멎으면 resolve.
 *        사람마다 다르게 깐다(민준 가지런히 · 서연 툭 · 도윤 휙 · 하은 천천히, 센 패는 탁 내리친다). 보드가 다 깔리기 전(올인 런아웃)에
 *        불리면 뜸을 들이는 긴장한 방식이 되고, 그 뒤로 그 사람은 몸을 내밀고 보드를 지켜본다. 0번 자리는 1인칭 내 팔이 깐다.
 *        opt = { tense(런아웃 방식 강제 true|false), style:'neat'|'toss'|'flick'|'slow'|'slam' }  — 둘 다 생략 가능
 *   Actors.react(player, kind)       'win' | 'lose' | 'bust'
 *   Actors.takeBack(player, n) → Promise   아무도 받지 않은 베팅 n 을 제 손으로 베팅에서 도로 가져온다(betGroup −n, stackGroup +n)
 *   Actors.setOut(player, out)       true = 탈락: 고개를 떨군 채 앉아 있는다(친구 테이블에서만 한 박자 뒤 스스로 일어난다). false = 다시 앉은 자세로
 *   Actors.leave(player) → Promise   자리를 비운다(사람은 감추고 의자는 조금 틀어 놓는다). 화면이 어두울 때 부른다
 *   Actors.recast(player, id) → Promise   그 자리에 CAST[id] 의 사람을 새로 앉힌다(앞 모형은 치운다. 이름표·칩·자리는 그대로).
 *                                         player.look = 지금 모습의 번호(없으면 id), player.left = 자리를 비움 — 자리를 다시 짤 때(reseat) 본다
 *
 * ── 지키는 것 ──
 *   · 금액·카드 자리 같은 "결과"는 몸짓과 따로 정해진다. 칩 금액은 act() 가 불린 그 자리에서 Chips.transfer 로 확정하고, 카드는
 *     정해진 자리(Actors.foldPose / Actors.shownPose)에 가서 선다. 몸짓이 도중에 끊기거나(다음 행동, 탈락, 판 정리)
 *     빨리 감기(P3D.speed < 0.05)·모션 줄이기로 몸짓을 건너뛰어도 최종 상태는 똑같다.
 *   · 손이 닿아야 움직인다: 카드는 손이 와서 얹힌 뒤에야 그 손(접점 노드)을 따라 움직이고, 손이 놓으면 그 순간의 손 속도로
 *     떠나 일정하게 느려지며 제자리에 선다(스스로 빨라지거나 꺾이지 않는다). 칩은 Chips 가 정한 길을 손이 그대로 따라간다
 *     (던질 때는 손이 칩과 같은 속도로 지나가며 놓고, 내려놓을 때는 끝까지 들고 가며, 밀 때는 가장 빠른 순간까지 밀고 놓는다).
 *   · 한 사람의 몸짓은 한 번에 하나다. 새 몸짓이 시작되면 앞의 것은 그 자리에서 멎고(들춘 카드는 바로 덮이고 쥔 카드는 놓인다).
 *   · 상대 카드의 앞면은 패를 깔기 전에는 내 눈에 보이지 않는다: 들춰 보는 몸짓은 주인 쪽 모서리만 주인 쪽으로 들고, 매 프레임
 *     Cards.bendPoint 로 들린 면의 법선을 실제 카메라에 대어 보아 조금이라도 보일 각이면 곧바로 덮는다. 깔 때도 손이 뒤집기
 *     시작하기 전까지 카드는 엎어진 채 들린다.
 *   · Squeeze.hands 인 동안에는 내 팔(Actors.self)을 건드리지 않는다(쪼기 모듈이 쓴다).
 *
 * ── 추가된 것 ──
 *   Actors.foldPose(seat, i) → {x,y,z,rx,ry}    폴드·머크한 카드가 가서 멎는 자리(뒷면이 위, 딜러 쪽으로 밀린 곳)
 *   Actors.shownPose(seat, i) → {x,y,z,rx,ry,s} 깐 카드의 자리 = P3D.showPose(seat, i)
 *   Actors.runout(seat) → bool                  그 자리 사람이 올인 런아웃으로 패를 까 놓고 보드를 지켜보는 중인지
 *   Actors.manner(seat) → {…}                   그 자리 사람의 버릇(빠르기, 칩 놓는 법, 두드리는 법 …). 읽기용
 *   Actors.busy(player) → bool                  act() 연기가 진행 중인지
 *   Actors.idle = true|false                    기다리는 동안의 잔동작(칩 셔플, 둘러보기)을 켜고 끈다. 기본 true
 *   Actors.CAST                                 좌석별 차림(look)과 버릇(man) 표
 *   Actors._dbg                                 점검 스크립트용(좌석 상태 표, faceSeen, 몸짓 하나씩 돌리기). 게임 코드에서는 쓰지 않는다
 */
(function () {
'use strict';
const T = THREE, { scene, TOP, seats, spots, tween, sleep, animate, CAM_POS, camera } = P3D;
const V3 = T.Vector3, PI = Math.PI;
const V = (x, y, z) => new V3(x, y, z);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const chance = p => Math.random() < p;
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const CANCEL = { cancel: true };
/* 빨리 감기·모션 줄이기에서는 몸짓을 건너뛴다(결과는 그대로) */
const quiet = () => P3D.speed < 0.05 || P3D.reduced;

/* ── 네 사람: 차림과 버릇 ──
 * pace 손놀림 빠르기(클수록 느림) · reach 칩/카드까지 손이 가는 시간 · beat 쥐는 뜸 · bet 칩 내는 법 · check 두드리는 법
 * watch 차례인 사람을 지켜볼 확률 · curious 일이 생기면 쳐다볼 확률 · lag 쳐다보기까지 걸리는 시간 · nosy 쪼는 나를 힐끗거릴 정도
 * riffle 칩 셔플을 할 확률 · fid 잔동작 간격 · peekDelay 카드를 받고 보기까지 · peekMs 들여다보는 시간 · guard 본 뒤 카드에 손을 얹어 둘 확률 */
const CAST = [null,
  { /* 민준 · 정석파: 단정하고 일정하다. 칩을 가지런히 내려놓고, 상대를 똑바로 본다 */
    look: { cast: 'minjun', build: 'm', top: 'jacket', suit: 0x26303f, shirt: 0xdde4ee, tie: 0x6e1f2b, skin: 0xd9a47e, hair: 0x1a1512, hairStyle: 'short',
      glasses: 'clear', hat: false, headphones: false, beard: false, watch: true, earrings: false, extra: 'glasses' },
    man: { id: 'tag', pace: 1, reach: 330, beat: 70, bet: 'place', check: 'tap', knockVol: 0.8, watch: 0.8, curious: 0.85, lag: [180, 420], nosy: 0.5,
      riffle: 0.3, fid: [14000, 30000], peekDelay: [500, 1300], peekMs: 1250, guard: 0.35, lose: 0.5 } },
  { /* 서연 · 콜링 스테이션: 느긋하다. 칩을 툭 던지고, 여기저기 둘러본다 */
    look: { cast: 'seoyeon', build: 'f', top: 'blouse', suit: 0x6b2230, skin: 0xe8bf9d, hair: 0x2a1810, hairStyle: 'long',
      glasses: false, hat: false, headphones: false, beard: false, watch: false, earrings: true, tie: false, extra: 'long' },
    man: { id: 'station', pace: 1.12, reach: 380, beat: 90, bet: 'toss', check: 'knock', knockVol: 0.75, watch: 0.55, curious: 0.7, lag: [250, 700], nosy: 1,
      riffle: 0, fid: [9000, 20000], peekDelay: [900, 2000], peekMs: 1500, guard: 0.1, lose: 0.75 } },
  { /* 도윤 · 승부사: 가만있지 못한다. 손이 빠르고, 쉬지 않고 칩을 섞고, 상대를 쏘아본다 */
    look: { cast: 'doyun', build: 'm', top: 'hoodie', suit: 0x3a3d45, shirt: 0xd8d4cc, skin: 0xc98f68, hair: 0x0f0c0a, hairStyle: 'crew',
      glasses: 'sun', hat: 'cap', headphones: false, beard: 'stubble', watch: false, earrings: false, tie: false, extra: 'hat' },
    man: { id: 'lag', pace: 0.78, reach: 250, beat: 45, bet: 'toss', check: 'knock', knockVol: 1, watch: 0.9, curious: 1, lag: [90, 260], nosy: 0.9,
      riffle: 0.85, fid: [5000, 11000], peekDelay: [80, 500], peekMs: 850, guard: 0, lose: 0.2 } },
  { /* 하은 · 바위: 거의 움직이지 않는다. 느리고 신중하며, 카드를 손으로 덮어 둔다 */
    look: { cast: 'haeun', build: 'f', top: 'sweater', suit: 0x2f4a3c, shirt: 0xe6e2da, skin: 0xedc7a8, hair: 0x1c1410, hairStyle: 'bun',
      glasses: false, hat: false, headphones: false, beard: false, watch: false, earrings: false, tie: false, extra: '' },
    man: { id: 'nit', pace: 1.35, reach: 450, beat: 120, bet: 'place', check: 'tap', knockVol: 0.65, watch: 0.35, curious: 0.45, lag: [350, 900], nosy: 0.25,
      riffle: 0, fid: [30000, 60000], peekDelay: [1300, 2600], peekMs: 1900, guard: 0.9, lose: 0.9 } },
  { /* 태오 · 9인에서 함께 앉는 네 사람(모형은 avatar.js 의 변형): 수다스러운 레귤러 */
    look: { cast: 'taeo', build: 'm', top: 'jacket', suit: 0x5a4632, shirt: 0xdde4ee, tie: false, skin: 0xd9a47e, hair: 0x3a2416, hairStyle: 'short', glasses: false, hat: false, headphones: false, beard: false, watch: false, earrings: false, extra: '' },
    man: { id: 'station', pace: 1.05, reach: 340, beat: 75, bet: 'toss', check: 'knock', knockVol: 0.85, watch: 0.7, curious: 0.9, lag: [200, 520], nosy: 0.7,
      riffle: 0.35, fid: [10000, 22000], peekDelay: [500, 1500], peekMs: 1300, guard: 0.1, lose: 0.6 } },
  { /* 유나 · 조용한 정석파 */
    look: { cast: 'yuna', build: 'f', top: 'blouse', suit: 0x27405f, skin: 0xe8bf9d, hair: 0x4a2c1a, hairStyle: 'bun', glasses: false, hat: false, headphones: false, beard: false, watch: false, earrings: true, tie: false, extra: '' },
    man: { id: 'tag', pace: 0.96, reach: 320, beat: 65, bet: 'place', check: 'tap', knockVol: 0.7, watch: 0.75, curious: 0.7, lag: [220, 520], nosy: 0.35,
      riffle: 0.15, fid: [16000, 32000], peekDelay: [500, 1400], peekMs: 1200, guard: 0.4, lose: 0.4 } },
  { /* 강민 · 조금 거친 승부사 */
    look: { cast: 'gangmin', build: 'm', top: 'hoodie', suit: 0x4d2a22, shirt: 0xd8d4cc, skin: 0xc98f68, hair: 0x0f0c0a, hairStyle: 'crew', glasses: false, hat: false, headphones: false, beard: 'stubble', watch: false, earrings: false, tie: false, extra: '' },
    man: { id: 'lag', pace: 0.86, reach: 270, beat: 50, bet: 'toss', check: 'knock', knockVol: 0.95, watch: 0.85, curious: 0.9, lag: [120, 320], nosy: 0.8,
      riffle: 0.6, fid: [7000, 15000], peekDelay: [150, 700], peekMs: 950, guard: 0, lose: 0.35 } },
  { /* 소희 · 신중한 바위 */
    look: { cast: 'sohee', build: 'f', top: 'sweater', suit: 0x5c4a66, shirt: 0xe6e2da, skin: 0xedc7a8, hair: 0x2a1712, hairStyle: 'bob', glasses: false, hat: false, headphones: false, beard: false, watch: false, earrings: false, tie: false, extra: '' },
    man: { id: 'nit', pace: 1.2, reach: 410, beat: 105, bet: 'place', check: 'tap', knockVol: 0.6, watch: 0.45, curious: 0.6, lag: [300, 800], nosy: 0.45,
      riffle: 0, fid: [22000, 45000], peekDelay: [900, 2100], peekMs: 1700, guard: 0.7, lose: 0.8 } },
];
/* 내 팔: 방금 누른 것이 곧바로 일어나야 한다 */
const SELF_MAN = { id: 'self', pace: 0.62, reach: 230, beat: 40, bet: 'toss', check: 'knock', knockVol: 1, watch: 0, curious: 0, lag: [0, 0], nosy: 0,
  riffle: 0, fid: [1e9, 1e9], peekDelay: [0, 0], peekMs: 0, guard: 0, lose: 0.5 };

let players = [], self = null, turnSeat = -1, clock = 0, boardN = 0, sqzT = 3000, idleOn = true;
const ST = [];                                   // 좌석별 연기 상태
const SQZ_CAM = V(0, 0, 0);      // 쪼기 카메라 자리(squeeze.js 의 CAM_BACK·CAM_UP)

/* ───────────── 자리 계산 ───────────── */
/* 좌석 기준 점: 테이블 가장자리에서 안쪽으로 inset, 그 사람의 오른쪽으로 side, 펠트 위로 y */
function at(s, inset, side, y) { return V(s.edge.x - s.normal.x * inset + s.tan.x * side, TOP + (y || 0), s.edge.z - s.normal.z * inset + s.tan.z * side); }
/* 좌석 기준 방향: 앞(테이블 안쪽)으로 f, 오른쪽으로 r */
function dirOf(s, f, r) { return V(-s.normal.x * f + s.tan.x * r, 0, -s.normal.z * f + s.tan.z * r).normalize(); }
const up = (v, y) => { const o = v.clone(); o.y += y; return o; };
const valid = m => !!(m && m.parent && m.userData && !m.userData.disposed);
const hasCards = p => p.meshes && p.meshes.length === 2 && valid(p.meshes[0]) && valid(p.meshes[1]);
function sfx(name, pos, opt) { if (window.Sfx && Sfx.play) Sfx.play(name, Object.assign({ pos }, opt || {})); }

/* 폴드한 카드가 멎는 곳: 자기 카드에서 앞(테이블 가운데 쪽)으로 민 자리. 폴드할 때마다 그때 놓인 것(칩 기둥·베팅·버튼·남의 카드·보드)을 보고,
 * 멎을 자리와 가는 길이 모두 빈 데를 고른다(foldPlan). FOLD_AT[좌석] = [가장자리에서 안쪽으로, 오른쪽으로(+), 도는 각] */
const FOLD_AT = [], FOLD0 = [0.38, -0.075, 0.6];
const away = (a, b) => { const x = b.x - a.x, z = b.z - a.z, u = -a.x, w = -0.12 - a.z; return Math.acos(clamp((x * u + z * w) / (Math.hypot(x, z) * Math.hypot(u, w) || 1), -1, 1)); };      // a → b 가 팟 쪽에서 벗어난 각
/* 카드 바로 옆이 자기 칩 더미다: 카드를 들어 뒤집기 전에 더미 반대쪽(왼쪽)으로 이만큼 끌어 놓는다. 왼쪽 사람의 칩까지는 가지 않는다 */
function stackShift(p) {
  const s = seats[p.seat].cf, HW = 0.068, WANT = 0.05; let r = 9, l = 9;      // HW = 두 장의 반폭, WANT = 뒤집는 손이 칩에 닿지 않는 틈
  for (const q of players) for (const g of [q.stackGroup, q.betGroup]) if (g.visible) for (const c of Chips.columnsOf(g)) {
    const dx = c.x - s.cards.x, dz = c.z - s.cards.z, a = dx * s.tan.x + dz * s.tan.z; if (Math.abs(dx * s.normal.x + dz * s.normal.z) > 0.085 || Math.abs(a) > 0.3) continue;
    if (a > 0) { if (c.top > TOP + 0.02) r = Math.min(r, a - Chips.R - HW); } else l = Math.min(l, -a - Chips.R - HW);
  }
  const b = window.Dealer && Dealer.button; if (b && b.visible) { const dx = b.position.x - s.cards.x, dz = b.position.z - s.cards.z, a = dx * s.tan.x + dz * s.tan.z; if (a < 0 && Math.abs(dx * s.normal.x + dz * s.normal.z) < 0.075) l = Math.min(l, -a - Chips.BUTTON_R - HW); }
  return r > WANT ? 0 : clamp(WANT - r, 0, clamp(l - 0.008, 0, 0.05));
}
function foldPose(seat, i, at_) {
  const s = seats[seat], F = at_ || FOLD_AT[seat] || FOLD0, sg = F[1] > 0 ? 1 : -1;
  const c = at(s, F[0] + (i ? 0.012 : -0.008), F[1] + sg * (i ? 0.01 : -0.01));
  return { x: c.x, y: TOP + 0.0012 + i * 0.0008, z: c.z, rx: PI / 2, ry: s.heading + F[2] + (i ? 0.2 : -0.17) };
}
/* 깐 카드의 자리: 가운데 쪽으로 던져져 내 자리에서 바로 읽히는 곳(core 가 정한다) */
function shownPose(seat, i) {
  if (P3D.showPose) { const q = P3D.showPose(seat, i), t = ST[seat] && ST[seat].shift; if (t) { q.x += t.x; q.z += t.z; } return q; }
  const s = seats[seat], side = (i ? 1 : -1) * (Cards.W / 2 + 0.004), f = Cards.H;
  return { x: s.cards.x - s.normal.x * f + s.tan.x * side, y: TOP + 0.0012 + i * 0.0004, z: s.cards.z - s.normal.z * f + s.tan.z * side, rx: -PI / 2, ry: 0, s: 1 };
}

/* 올인 쇼다운(보드 옆 줄): 던진 패는 제 칸 언저리에 조금 삐뚤게 멎는다. 딜러가 곧 반듯이 놓는다(dealer.js 의 square). 보드 쪽으로는 거의 넘어가지 않게 */
function tossPose(q, L, i, r) {
  const dz = Math.min(0.013, 0.004 + L.gap * 0.14), c = Math.cos(r.a), s = Math.sin(r.a), o = q.x - L.x;
  return Object.assign({}, q, { x: L.x + o * c + (L.side ? L.side * (0.004 + 0.014 * r.x) : 0.012 * (r.x - 0.5)) + 0.004 * (r.u[i] - 0.5), z: L.z - o * s + dz * (r.z * 2 - 1) + 0.008 * (r.w[i] - 0.5), ry: r.a + 0.24 * (r.v[i] - 0.5) });
}

/* ───────────── 연기 상태 ───────────── */
function newState(p, fig, man, isSelf) {
  const st = { p, fig, man, seat: p.seat, s: seats[p.seat], self: !!isSelf, gen: 0, script: null, busy: 0, out: false, gone: false, outGen: 0,
    gazeOn: false, gazeNull: false, gazeV: V(0, 0, 0), gazeUntil: 0, attV: V(0, 0, 0), attFrom: 0, attUntil: 0, watching: false, watchNext: 0,
    peeked: true, peekGen: 0, bent: null, bendOK: true, tidyT: 700, bend: [{ ox: 0, oy: 0, nx: 0, ny: 1, angle: 0, radius: 0.016 }, { ox: 0, oy: 0, nx: 0, ny: 1, angle: 0, radius: 0.016 }],
    guard: false, way: null, want: -1e9, easy: false, actAt: -1, fidT: rnd(man.fid[0], man.fid[1]) * rnd(0.3, 1), askew: rnd(-0.5, 0.5), runout: false, ahead: null, seenN: 0, seeAt: 0 };
  fig.over = (hand, to) => overChips(st, hand, to);
  return st;
}
/* 내 팔은 쪼는 동안 쪼기 모듈 것이다 */
const allowed = st => st.self ? !(window.Squeeze && Squeeze.hands) : !st.gone;
/* 손이 제 칩 위를 가로질러 to(월드)로 갈 때 기둥 윗면을 스치지 않게 띄울 높이. 칩을 지나지 않으면 undefined(보통대로) */
const OVW = V(0, 0, 0);
function overChips(st, hand, to) {
  const g = !st.gone && !st.out && st.p.stackGroup, cols = g ? Chips.columnsOf(g) : []; if (g && st.self) cols.push(...Chips.strangers(g, 0.5).filter(c => c.top)); if (!cols.length) return;      // 내 손은 옆 사람 칩도 넘어간다
  const a = st.fig.handPos(hand), w = st.fig.wrist(hand, OVW) || OVW, l = Math.hypot(a.x - w.x, a.z - w.z) || 1, ux = (a.x - w.x) / l, uz = (a.z - w.z) / l;
  let need = 0;
  for (let u = 0.2; u < 0.85; u += 0.1) for (const c of cols) {
    const dx = c.x - lerp(a.x, to.x, u), dz = c.z - lerp(a.z, to.z, u), t = clamp(dx * ux + dz * uz, -0.09, 0.06);      // 손 = 손목에서 손끝까지의 선분
    if (Math.hypot(dx - ux * t, dz - uz * t) < Chips.R + 0.042) need = Math.max(need, (c.top + 0.066 - lerp(a.y, to.y, u)) / Math.sin(PI * u));
  }
  return need > clamp(a.distanceTo(to) * 0.16, 0.015, 0.07) ? Math.min(need, 0.12) : undefined;
}
/* 몸짓이 아직 유효한가: 새 몸짓에 밀려나지 않았고, 내 팔이라면 쪼기가 시작되지 않았다 */
const live = k => k.st.gen === k.gen && allowed(k.st);
async function wait(k, ms) { await sleep(ms); if (!live(k)) throw CANCEL; }
async function reach(k, hand, v, ms, opt) { if (!live(k)) throw CANCEL; await k.st.fig.reach(hand, v, ms, opt); if (!live(k)) throw CANCEL; }
/* 시선을 ms 동안 붙든다(v = null 이면 그동안 People 의 기본 시선) */
function gaze(st, v, ms) { st.gazeOn = true; st.gazeNull = !v; if (v) st.gazeV.copy(v); st.gazeUntil = clock + ms; }
function flatten(st) {
  if (!st.bent) return;
  for (const m of st.bent) if (valid(m)) Cards.setBend(m, null);
  st.bent = null;
}
/* 카드에 얹어 둔 손을 거둔다(쉬는 자리를 되돌린다). 얹고 있었으면 true — 부른 쪽이 손을 옮긴다 */
function clearGuard(st) {
  if (!st.guard) return false;
  st.guard = false;
  if (!st.gone) homeRest(st, 'L', true);
  return true;
}
/* 쉬는 손의 자리: 손을 '손목-손끝' 선분에 두께를 준 것으로 보고, 제 칩·옆 사람 칩·버튼·다른 손과 겹치지 않으면서
 * 기본 자세(카드 양옆, 안쪽으로 살짝 튼 손)에 가장 가까운 자리를 찾는다. 자리가 모자라면 손을 레일 쪽으로 물린다 */
const HAND_R = 0.046, REST0 = { inset: 0.162, lat: 0.125, turn: 0.5 };
function handLine(s, side, r) {
  const g = at(s, r.inset, side * r.lat), ux = -s.normal.x * Math.cos(r.turn) - s.tan.x * side * Math.sin(r.turn), uz = -s.normal.z * Math.cos(r.turn) - s.tan.z * side * Math.sin(r.turn);
  return { g, ux, uz, ax: g.x - ux * 0.075, az: g.z - uz * 0.075, bx: g.x + ux * 0.062, bz: g.z + uz * 0.062 };
}
function segPt(l, x, z) { const dx = l.bx - l.ax, dz = l.bz - l.az, t = clamp(((x - l.ax) * dx + (z - l.az) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(l.ax + dx * t - x, l.az + dz * t - z); }
function linePt(a, b) { let d = 9; for (let i = 0; i <= 5; i++) d = Math.min(d, segPt(b, lerp(a.ax, a.bx, i / 5), lerp(a.az, a.bz, i / 5)), segPt(a, lerp(b.ax, b.bx, i / 5), lerp(b.az, b.bz, i / 5))); return d; }
function restGap(l, cols, o) { let m = 0.03; for (const c of cols) m = Math.min(m, segPt(l, c[0], c[1]) - HAND_R - c[2]); if (o) m = Math.min(m, linePt(l, o) - 2 * HAND_R); return m; }
function restCols(st) {
  const cols = [];
  for (const q of players) {
    const g = q.stackGroup; if (!g || !g.visible || Math.hypot(g.position.x - st.s.cards.x, g.position.z - st.s.cards.z) > 0.6) continue;
    const c = Math.cos(g.rotation.y), n = Math.sin(g.rotation.y);
    for (const k of Chips.columns(g)) cols.push([g.position.x + k.x * c + k.z * n, g.position.z - k.x * n + k.z * c, Chips.R]);
  }
  const b = window.Dealer && Dealer.button; if (b && b.visible) cols.push([b.position.x, b.position.z, 0.02]);
  if (seats.length < 6 && !st.self) { const c = st.s.cf; for (const a of [-0.036, 0, 0.036]) cols.push([c.cards.x + c.tan.x * a + c.normal.x * 0.012, c.cards.z + c.tan.z * a + c.normal.z * 0.012, 0.03]); }      // 제 카드 자리(손을 펠트에 얹는 5인만)
  return cols;
}
/* 이웃의 쉬는 팔(손 + 아래팔). 팔꿈치는 몸 옆 레일 언저리로 어림한다 */
const ELB_OUT = 0.05, ELB_LAT = 0.235, FORE_R = 0.04;
function elbowOf(s, side) { return at(s, -ELB_OUT, side * ELB_LAT); }
function restElbow(s, side, me) { return seats.length < 6 ? elbowOf(s, side) : me ? at(s, -ELB_OUT, side * 0.3) : at(s, -0.3, side * 0.19); }      // 쉴 때: 9인은 손을 레일에 얹고 팔꿈치를 몸 옆에 늘어뜨린다(내 팔은 레일에 걸친다)
const asLine = (ax, az, bx, bz) => ({ ax, az, bx, bz });
function armsNear(st) {
  const out = [];
  for (const q of ST) {
    if (!q || q === st || q.gone || Math.hypot(q.s.cards.x - st.s.cards.x, q.s.cards.z - st.s.cards.z) > 0.75) continue;
    for (const side of [-1, 1]) {
      let l = q[side < 0 ? 'restL' : 'restR'];
      if (q.self) { const p = q.fig.handPos(side < 0 ? 'L' : 'R'); l = asLine(p.x + q.s.normal.x * 0.075, p.z + q.s.normal.z * 0.075, p.x - q.s.normal.x * 0.062, p.z - q.s.normal.z * 0.062); }
      if (!l) continue;
      const e = restElbow(q.s, side, q.self); out.push(l, asLine(e.x, e.z, l.ax, l.az));
    }
  }
  return out;
}
function armCost(s, side, l, nb) {
  if (!nb.length) return 0;
  const e = restElbow(s, side), f = asLine(e.x, e.z, l.ax, l.az); let c = 0;
  for (let i = 0; i < nb.length; i += 2) {
    c = Math.max(c, 2 * HAND_R + 0.008 - linePt(l, nb[i]), HAND_R + FORE_R + 0.008 - linePt(l, nb[i + 1]), HAND_R + FORE_R + 0.008 - linePt(f, nb[i]));
  }
  return c * 8;
}
/* 9인은 옆자리까지 24~56 cm 뿐이라, 이웃 둘이 한꺼번에 몸을 내밀면 벌어진 팔꿈치끼리 만난다. 바쁘지 않은 몸짓(패 들춰 보기·칩 정리·심심풀이)은 옆 사람이 팔을 거둔 뒤에 시작한다.
 * ms = 이 몸짓이 걸릴 시간: 고민하는 옆 사람이 그 안에 손을 뻗을 참이어도 기다린다. low = 급하지 않은 일: 패를 보려고 기다리는 옆 사람에게도 양보한다 */
function nextBusy(st, ms, low) {
  const n = ST.length; if (n < 6) return false;
  for (const d of [1, n - 1]) {
    const q = ST[(st.seat + d) % n]; if (!q || q.gone || q.out || Math.hypot(q.s.cards.x - st.s.cards.x, q.s.cards.z - st.s.cards.z) > 0.7) continue;
    if (low && clock - q.want < 250) return true;
    if (q.easy) continue;                                                       // 손을 거두고 기다려 주는 중
    if (q.self) { if (q.busy || q.fig._dbg.arms.L.mode === 'resting' || q.fig._dbg.arms.R.mode === 'resting') return true; continue; }
    if (q.fig.isBusy('L') || q.fig.isBusy('R')) return true;
    const a = q.actAt - clock; if (q.script ? q.actAt < 0 || a < ms : a > -400 && a < ms) return true;
  }
  return false;
}
/* 칩을 정리하는 손은 급하지 않다: 옆 사람이 팔을 쓰거나 패를 보려고 기다리면 손을 거두고 먼저 하게 한다 */
async function letPass(k, hand, max) {
  const st = k.st, f = st.fig;
  try { for (let t = 0; t < max && nextBusy(st, 900, true); t += 50) { if (!t && f.isBusy(hand)) f.rest(hand, 320); st.easy = !f.isBusy(hand); await wait(k, 50); } } finally { st.easy = false; }
}
/* 딜러가 이 사람 카드 위로 팔을 뻗었거나 곧 뻗을 참인가(폴드한 패를 걷을 때) */
function dealerNear(st) {
  const D = window.Dealer, c = st.s.cards; if (!D || !D.crosses || ST.length < 6) return false;
  return D.crosses(c.x, c.z) || c.z < -0.2 && D.over(Math.sign(c.x));
}
/* 할 일을 마친 손이 제자리로 돌아오는 시간. 내 손은 눈앞을 가로질러 오므로 천천히(그사이 단추를 누르면 거기서 바로 다시 나간다) */
const home = (st, ms) => Math.max(ms * st.man.pace, st.self ? 760 : 0);
function homeRest(st, hand, force) {
  if (st.self || st.gone || st.runout || (hand === 'L' && st.guard)) return;
  const s = st.s, side = hand === 'L' ? -1 : 1, cols = restCols(st), o = st.restL && hand === 'R' ? st.restL : st.restR && hand === 'L' ? st.restR : null;
  const cur = st['rest' + hand]; if (!force && cur && restGap(cur, cols, o) > -0.002) return;      // 아직 괜찮으면 그대로 둔다
  let best = null; const nb = armsNear(st), tight = seats.length > 5, I0 = tight ? -0.012 : 0.162, L0 = tight ? 0.098 : 0.125;      // 9인: 손을 레일 위에 얹고 팔꿈치는 몸 옆에 늘어뜨린다(펠트까지 뻗어 두면 팔꿈치가 레일에 걸려 옆으로 벌어져, 옆 사람 팔이 지나갈 데가 없다)
  for (const inset of tight ? [-0.012, -0.03] : [0.162, 0.145, 0.128, 0.11]) for (let lat = -0.01; lat <= 0.2; lat += 0.015) for (const turn of [0.5, 0.25, 0, -0.25]) {
    const l = handLine(s, side, { inset, lat, turn }), gap = restGap(l, cols, o);
    const cost = Math.abs(lat - L0) + (I0 - inset) * 0.8 + (0.5 - turn) * 0.05 - Math.min(0, gap - 0.004) * 12 + armCost(s, side, l, nb);
    if (!best || cost < best.cost) best = Object.assign(l, { cost, gap });
  }
  st['rest' + hand] = best; best.g.y += 0.008;
  st.fig.setRest(hand, best.g, { pitch: 0.3, dir: V(best.ux, 0, best.uz) });
}
/* 카드에 왼손을 얹으면 그 팔뚝이 테이블에 놓인 내 폰을 덮나 */
function onPhone(s, c) { const q = window.Phone && Phone.spot; if (!q) return false; const e = restElbow(s, -1), l = asLine(c.x, c.z, e.x, e.z), D = q.dots; return [0, 3, 6].some(i => segPt(l, D[i], D[i + 1]) < D[i + 2] + FORE_R - 0.015); }
/* 카드에 얹어 둔 왼손(guard)도 오른손 자리를 정할 때 피해야 할 손이다 */
function guardLine(st, g, d) { st.restL = { g, ax: g.x - d.x * 0.075, az: g.z - d.z * 0.075, bx: g.x + d.x * 0.062, bz: g.z + d.z * 0.062 }; homeRest(st, 'R'); }
/* 하던 몸짓을 멈춘다: 들춘 카드는 덮고, 숙였던 몸은 편다. 손은 다음 몸짓이 이어받거나 제자리로 돌아간다 */
function halt(st, keepHands) {
  st.gen++; if (st.script) st.cut = clock; st.script = null; st.gazeOn = false;
  flatten(st);
  if (!allowed(st)) return;
  const f = st.fig, e = f.state.emote;
  if (e === 'think' || e === 'peek') f.emote('idle');
  if (!keepHands) { if (f.isBusy('L')) f.rest('L', 340); if (f.isBusy('R')) f.rest('R', 340); }
}
/* 끊긴 몸짓이 뻗어 둔 손을 새 몸짓이 쓰지 않으면 거둔다: 그 자리에 뜬 채 남아 다른 손의 길을 막지 않게 */
function stale(st, k) {
  const A = st.fig._dbg.arms, t = [A.L.token, A.R.token];
  sleep(200).then(() => { if (st.script === k && live(k) && !quiet()) ['L', 'R'].forEach((h, i) => { const a = A[h]; if (a.token === t[i] && a.mode !== 'rest' && a.mode !== 'resting') st.fig.rest(h, st.self ? 520 : 360); }); });
}
/* 몸짓 하나를 시작한다. 금액·카드 같은 결과는 여기 맡기지 않는다(끊겨도 되는 것만) */
function run(st, fn) {
  const cut = !!st.script || st.cut === clock; halt(st, true);
  const k = { st, gen: st.gen, t0: performance.now(), tv: 0, ended: false };
  st.script = k; if (cut && !st.gone && !quiet()) stale(st, k);
  return (async () => {
    let bad = false;
    try { await fn(k); } catch (e) { if (e !== CANCEL) { bad = true; console.error('[Actors]', e); } }
    k.ended = true;
    if (st.script === k) { st.script = null; if (bad) halt(st); }
  })();
}
/* 맞수: 마지막으로 베팅한 사람, 없으면 다음 차례, 그도 없으면 맞은편 */
function rival(st) {
  const H = window.Game && Game.hand; let seat = -1;
  if (H) { if (H.aggressor >= 0 && H.aggressor !== st.seat) seat = H.aggressor; else if (H.toAct >= 0 && H.toAct !== st.seat) seat = H.toAct; }
  if (seat < 0 || !seats[seat]) seat = st.seat === 0 ? 2 : 0;
  return seats[seat].eye;
}
/* 무슨 일이 생기면 다른 사람들이 저마다 조금 늦게, 저마다의 확률로 쳐다본다 */
function notice(fromSeat, pos, hold, prob) {
  for (const st of ST) {
    if (!st || st.self || st.gone || st.seat === fromSeat) continue;
    if (!chance((prob === undefined ? 1 : prob) * st.man.curious)) continue;
    st.attV.copy(pos); st.attFrom = clock + rnd(st.man.lag[0], st.man.lag[1]); st.attUntil = st.attFrom + hold * rnd(0.6, 1.2);
  }
}

/* ───────────── 손이 옮기는 것 ─────────────
 * 카드: cardJob 이 "그 카드는 dest 에 가서 선다"는 결과를 맡는다. 손이 와서 grab 하면 그 손의 접점 노드에 붙어 따라다니고,
 *       release 하면 그때의 속도로 떠나 일정하게 느려지며(펠트 마찰) dest 에 선다. 몸짓이 끊기면 그 자리에서 놓인 것으로 친다.
 * 손:   drive 가 손 접점을 매 프레임 계산한 자리에 그대로 놓는다(People.track) — Chips 가 정한 칩의 길을 손이 따라갈 때 쓴다. */
const spK = () => Math.max(P3D.speed, 1e-4) * (P3D.reduced ? 0.01 : 1);      // 실제 ms → 연출 ms (Chips 와 같은 식)
const JOBS = [], DRV = [];
const _q = new T.Quaternion(), _q2 = new T.Quaternion(), _q3 = new T.Quaternion(), _v = V(0, 0, 0), _w = V(0, 0, 0), _n0 = V(0, 0, 0), _n1 = V(0, 0, 0), _eu = new T.Euler(0, 0, 0, 'YXZ');
const Y_UP = V(0, 1, 0), FALL_G = 3e-6;                                      // 떨어지는 카드의 가속(m/ms²) — 얇은 카드는 공기를 타서 중력보다 느리게 내려앉는다
/* 기운 카드의 가장 낮은 모서리가 중심보다 얼마나 아래에 있나 */
function tiltExt(m) {
  const q = m.quaternion, xy = 2 * (q.x * q.y + q.w * q.z), yy = 1 - 2 * (q.x * q.x + q.z * q.z);      // 카드의 가로·세로 축이 위로 선 정도
  return (Math.abs(xy) * Cards.W / 2 + Math.abs(yy) * Cards.H / 2) * m.scale.x;
}
function cardJob(st, mesh, dest) {
  const j = { st, mesh, dest, state: 0, k: null, node: null, lp: V(0, 0, 0), lq: new T.Quaternion(), has: false, vx: 0, vz: 0, sHold: 1, bite: -1, lq0: null, lq1: null,
    t: 0, T: 1, Tf: 1, h0: 0, vy: 0, hy: 0, g: 0, gT: 0, gt: 0, lp0: V(0, 0, 0), lp1: V(0, 0, 0), p0: V(0, 0, 0), c: V(0, 0, 0), q0: new T.Quaternion(), qf: new T.Quaternion(), s0: 1, yaw: 0, snd: null, res: null, done: null };
  j.done = new Promise(r => { j.res = r; });
  j.qf.setFromEuler(_eu.set(dest.rx, dest.ry, 0, 'YXZ'));
  JOBS.push(j);
  return j;
}
function finish(j) {
  if (j.state === 3) return;
  const i = JOBS.indexOf(j), m = j.mesh, d = j.dest;
  if (i >= 0) JOBS.splice(i, 1);
  j.state = 3;
  if (valid(m)) { P3D.killTweens(m); Cards.setBend(m, null); m.position.set(d.x, d.y, d.z); m.rotation.set(d.rx, d.ry, 0); m.scale.setScalar(d.s || 1); }
  j.res();
}
/* 손(접점 노드)이 카드를 잡는다: 지금 놓인 그대로 손에 붙는다 */
function grab(j, k, hand) {
  if (j.state !== 0 || !valid(j.mesh)) return;
  const node = k.st.fig.hand(hand);
  P3D.killTweens(j.mesh); Cards.setBend(j.mesh, null);
  node.updateWorldMatrix(true, false);
  j.node = node; j.k = k; j.state = 1; j.has = false; j.vx = j.vz = j.vy = 0; j.gT = 0;
  node.worldToLocal(j.lp.copy(j.mesh.position));
  j.lq.copy(node.getWorldQuaternion(_q)).invert().multiply(j.mesh.quaternion);
}
/* ── 끝을 집은 카드(패를 깔 때) ── 엄지와 손가락 끝이 카드의 가까운 짧은 변만 문다(People.POSES.edge — 딜러와 같은 손 모양).
 * 카드는 손끝 앞으로 나가 있어서, 손목을 뒤집어도 내려놓아도 손을 지나가지 않는다. 접점 좌표에서 물린 카드의 자리는 (0, B, A + 반 길이) */
const Q_DOWN = new T.Quaternion().setFromAxisAngle(V(1, 0, 0), PI / 2), Q_HALF = new T.Quaternion().setFromAxisAngle(V(0, 0, 1), PI), PARK = new T.Object3D();
function edgeOf(st, hand) {
  if (st.edge) return st.edge;
  const f = st.fig, h = f._dbg.arms[hand].hand, c = People.poseContact(h.rig, 'edge').c, cs = Math.cos(0.5889915), sn = Math.sin(0.5889915);
  return st.edge = { B: -0.00136 - (c[1] * cs + c[2] * sn), A: 0.108953 + 0.0045 - (c[2] * cs - c[1] * sn) };
}
function biteLocal(E, i, s, p, q) {
  const sw = (i ? -1 : 1) * 0.055, l = Cards.H * s / 2;
  p.set(Math.sin(sw) * l, E.B + 0.0004 - 0.0008 * i, E.A + Math.cos(sw) * l); q.setFromAxisAngle(Y_UP, sw).multiply(Q_DOWN);
}
/* 카드를 지금 자리에 세워 둔다(손과 떼어) — q1 을 주면 ms 동안 그 자세로 기운다 */
function park(j) { if (j.state !== 1) return; PARK.updateMatrixWorld(); j.node = PARK; j.lp.copy(j.mesh.position); j.lq.copy(j.mesh.quaternion); j.gT = 0; j.lq1 = null; }
function lean(j, p1, q1, ms) { j.lp0.copy(j.lp); j.lp1.copy(p1); j.lq0 = j.lq.clone(); j.lq1 = q1.clone(); j.gt = 0; j.gT = ms; }
function bite(j, k, hand, i, ms) {
  if (j.state !== 1 || !valid(j.mesh)) return;
  const node = k.st.fig.hand(hand), E = edgeOf(k.st, hand);
  node.updateWorldMatrix(true, false); j.node = node;
  node.worldToLocal(j.lp.copy(j.mesh.position)); j.lq.copy(node.getWorldQuaternion(_q)).invert().multiply(j.mesh.quaternion);
  biteLocal(E, i, j.mesh.scale.x, _v, _q3);
  if (Math.abs(_q.copy(_q3).multiply(Q_HALF).dot(j.lq)) > Math.abs(_q3.dot(j.lq))) _q3.copy(_q);          // 뒷면은 위아래가 같다: 덜 도는 쪽으로
  j.bite = i; lean(j, _v, _q3, ms);
}
/* 쥔 카드를 손안에서 c 쪽으로 모은다(두 장을 겹쳐 쥔다): 지금 벌어진 만큼의 keep 배만 남긴다 */
function gather(j, c, keep, ms) {
  if (j.state !== 1) return;
  const m = j.mesh;
  _w.set(c.x + (m.position.x - c.x) * keep, m.position.y, c.z + (m.position.z - c.z) * keep);
  j.node.updateWorldMatrix(true, false);
  j.lp0.copy(j.lp); j.node.worldToLocal(j.lp1.copy(_w)); j.gt = 0; j.gT = ms; j.lq1 = null;
}
/* 놓는다: 지금 속도로 떠나 dest 에 선다. opt = { spin(더 도는 바퀴 수 ±1), snd:[이름, 세기](펠트에 닿을 때), maxT } */
function release(j, opt) {
  if (j.state > 1) return;
  const m = j.mesh, d = j.dest; opt = opt || {};
  if (!valid(m)) { finish(j); return; }
  if (j.state === 0) { j.vx = j.vz = j.vy = 0; P3D.killTweens(m); Cards.setBend(m, null); }
  j.state = 2; j.t = 0; j.snd = opt.snd || null;
  j.p0.copy(m.position); j.q0.copy(m.quaternion); j.s0 = m.scale.x;
  const sp = Math.hypot(j.vx, j.vz), dx = d.x - m.position.x, dz = d.z - m.position.z, D = Math.hypot(dx, dz);
  let Tm = 0;
  if (sp > 5e-5) { const par = (dx * j.vx + dz * j.vz) / sp; if (par > 0.004) Tm = 2 * par / sp; }      // 일정한 감속으로 딱 그 거리에서 서는 시간
  if (!Tm) Tm = 240 + D * 900;
  j.T = Tm = clamp(Tm, 130, opt.maxT || 800);
  j.c.set(dx - j.vx * Tm / 2, 0, dz - j.vz * Tm / 2);                        // 겨냥이 어긋난 만큼은 가는 동안 부드럽게 메운다
  /* 떠 있던 카드는 손이 주던 위아래 속도로 떠나 포물선으로 내려앉는다(얇은 카드라 천천히 떨어진다). 멎기 전에는 닿게 한다 */
  const h0 = Math.max(0, m.position.y - d.y), vy = clamp(j.vy, -0.0008, 0.0008);
  j.h0 = h0; j.Tf = 0; j.vy = 0; j.g = 0;
  if (h0 > 1e-4) {
    j.Tf = clamp((vy + Math.sqrt(vy * vy + 2 * FALL_G * h0)) / FALL_G, 50, Tm * 0.9);
    j.vy = vy; j.g = 2 * (h0 + vy * j.Tf) / (j.Tf * j.Tf);
    if (j.g <= 0) { j.vy = 0; j.g = 2 * h0 / (j.Tf * j.Tf); }
    /* 낮은 칩 위로 넘길 때(opt.hop = [멎기 전 남은 거리, 그 윗면]): 그 칩을 다 지날 때까지는 윗면보다 높이 떠 간다 */
    if (opt.hop && opt.hop[1]) {
      let t = Tm; const top = opt.hop[1] + 0.004;
      for (let u = 0.98; u > 0; u -= 0.02) { const g = u - u * u / 2, sm = u * u * (3 - 2 * u); if (Math.hypot(dx - j.vx * Tm * g - j.c.x * sm, dz - j.vz * Tm * g - j.c.z * sm) > opt.hop[0]) { t = (u + 0.02) * Tm; break; } }
      if (h0 + j.vy * t - j.g * t * t / 2 < top || j.Tf < t) {
        j.Tf = Math.min(Tm * 0.99, t + clamp((Tm - t) * 0.6, 30, 90)); const r = Math.min(0.96, t / j.Tf);
        j.vy = Math.max(0, (top - h0 * (1 - r * r)) / (t * (1 - r))); j.g = 2 * (h0 + j.vy * j.Tf) / (j.Tf * j.Tf);
      }
    }
  }
  /* 눕는 것(기울기)은 펠트에 닿을 때까지 끝내고, 남은 방향 차이(yaw)는 미끄러지는 동안 풀린다 */
  _n0.set(0, 0, 1).applyQuaternion(j.q0); _n1.set(0, 0, 1).applyQuaternion(j.qf);
  _q.setFromUnitVectors(_n0, _n1).multiply(j.q0).multiply(_q2.copy(j.qf).invert());
  j.yaw = wrapPi(2 * Math.atan2(_q.y, _q.w)) + (opt.spin || 0) * 2 * PI;
  j.q0.premultiply(_q.setFromAxisAngle(Y_UP, -j.yaw));
}
function stepJobs(dtv) {
  for (let i = JOBS.length - 1; i >= 0; i--) {
    const j = JOBS[i], m = j.mesh;
    if (!valid(m)) { finish(j); continue; }
    if (j.state < 2 && (!j.k || j.k.ended || !live(j.k))) release(j);         // 몸짓이 끊겼다(또는 없다)
    if (j.state === 1) {
      const node = j.node;
      node.updateWorldMatrix(true, false);
      if (j.gT > 0) { j.gt += dtv; const u = Math.min(1, j.gt / j.gT); const e = u * u * (3 - 2 * u); j.lp.lerpVectors(j.lp0, j.lp1, e); if (j.lq1) j.lq.slerpQuaternions(j.lq0, j.lq1, e); if (u >= 1) j.gT = 0; }
      else if (j.bite >= 0 && j.sHold !== m.scale.x) biteLocal(j.k.st.edge, j.bite, m.scale.x, j.lp, _q3);      // 커지는 동안에도 문 자리는 그대로
      node.localToWorld(_v.copy(j.lp)); node.getWorldQuaternion(_q).multiply(j.lq);
      if (j.has && dtv > 0) { const k = 0.65; j.vx += ((_v.x - m.position.x) / dtv - j.vx) * k; j.vz += ((_v.z - m.position.z) / dtv - j.vz) * k; j.vy += ((_v.y - j.hy) / dtv - j.vy) * k; }
      j.hy = _v.y;
      j.has = true;
      m.quaternion.copy(_q);
      if (j.sHold !== m.scale.x) m.scale.setScalar(m.scale.x + (j.sHold - m.scale.x) * (1 - Math.exp(-dtv / 140)));
      _v.y = Math.max(_v.y, TOP + 0.0012 + tiltExt(m));                       // 기울어도 모서리가 펠트 밑으로 내려가지 않는다(모서리가 펠트를 짚고 선다)
      m.position.copy(_v);
    } else if (j.state === 2) {
      const d = j.dest, was = j.t;
      j.t += dtv;
      const u = Math.min(1, j.t / j.T), sm = u * u * (3 - 2 * u), eo = 1 - (1 - u) * (1 - u) * (1 - u), g = u - u * u / 2;
      const air = j.Tf > 0 && j.t < j.Tf, fall = j.Tf > 0 ? Math.min(1, j.t / j.Tf) : 1, w = 1 - (1 - fall) * (1 - fall);
      m.quaternion.copy(j.q0).slerp(j.qf, w).premultiply(_q.setFromAxisAngle(Y_UP, j.yaw * (1 - eo)));
      m.scale.setScalar(lerp(j.s0, d.s || 1, eo));
      const y = air ? Math.max(d.y + j.h0 + j.vy * j.t - j.g * j.t * j.t / 2, d.y + tiltExt(m)) : d.y;
      m.position.set(j.p0.x + j.vx * j.T * g + j.c.x * sm, y, j.p0.z + j.vz * j.T * g + j.c.z * sm);
      if (j.snd && was < j.Tf && j.t >= j.Tf) { sfx(j.snd[0], m.position, { vol: j.snd[1] }); j.snd = null; }
      if (u >= 1) finish(j);
    }
  }
}
/* 손 접점을 fn(t, out, q) 이 주는 자리에 매 프레임 놓는다(손 방향 q 는 fn 이 바꾸지 않으면 시작할 때 그대로). fn 이 false 를 돌려주면 끝. t 는 연출 ms */
function drive(k, hand, fn, t0) {
  if (!live(k)) return Promise.reject(CANCEL);
  const f = k.st.fig, d = { k, f, hand, fn, t: t0 || 0, q: new T.Quaternion(), off: null, age: 0, res: null, rej: null };
  f.wrist(hand, _v, d.q);
  DRV.push(d);
  return new Promise((res, rej) => { d.res = res; d.rej = rej; });
}
function stepDrives(dtv) {
  for (let i = DRV.length - 1; i >= 0; i--) {
    const d = DRV[i];
    if (!live(d.k)) { DRV.splice(i, 1); d.rej(CANCEL); continue; }
    d.t += dtv;
    const more = d.fn(d.t, _v, d.q), c = d.f.hand(d.hand).position;
    if (!d.off) { d.off = d.f.handPos(d.hand).sub(_v); if (d.off.lengthSq() < 1.5e-4) d.off.set(0, 0, 0); }      // 아직 다 오지 못한 손은 한 프레임에 건너뛰지 않고 이어서 따라붙는다
    if (d.age < 170 && d.off.lengthSq()) { const u = d.age / 170; _v.addScaledVector(d.off, 1 - u * u * (3 - 2 * u)); } d.age += dtv;
    _w.copy(c).applyQuaternion(d.q);                                         // 접점 → 손목
    d.f.track(d.hand, _v.sub(_w), d.q);
    if (more === false) { DRV.splice(i, 1); d.res(); }
  }
}

/* ───────────── 칩 ───────────── */
const VAL = Chips.DENOMS.map(d => d[0]);
/* Chips.transfer 가 그 금액을 어떻게 덜어 낼지 미리 본다(큰 칩부터; 안 맞으면 최소 개수로 바꿔 준다) → 몸짓을 고르는 데 쓴다 */
function chipPlan(group, amount) {
  const comp = Chips.composition(group), a = Math.floor(amount / 5) * 5, take = [];
  let rem = a, exact = true;
  for (let i = VAL.length - 1; i >= 0; i--) { const n = Math.min(comp[i], Math.floor(rem / VAL[i])); take[i] = n; rem -= n * VAL[i]; }
  if (rem > 0) { exact = false; rem = a; for (let i = VAL.length - 1; i >= 0; i--) { take[i] = Math.floor(rem / VAL[i]); rem -= take[i] * VAL[i]; } }
  let n = 0, same = 0, singles = 0;
  for (const t of take) { n += t; same = Math.max(same, t); if (t <= 5) singles += t; }
  return { n, same, singles, take, exact };
}
/* 더미에 놓인 칩들의 월드 좌표에서: 가운데, dir 반대쪽(뒤) 끝까지의 거리, 가운데에서 가장 먼 칩까지 */
const _m4 = new T.Matrix4();
function pileShape(g, ux, uz) {
  const mesh = g.children[0], out = { x: g.position.x, z: g.position.z, back: Chips.footprint(g), rad: Chips.footprint(g) };
  if (!mesh || !mesh.isInstancedMesh || !mesh.count) return out;
  g.updateWorldMatrix(true, false);
  const a = mesh.instanceMatrix.array, e = g.matrixWorld.elements, n = mesh.count;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { const x = a[i * 16 + 12], z = a[i * 16 + 14]; cx += e[0] * x + e[8] * z + e[12]; cz += e[2] * x + e[10] * z + e[14]; }
  cx /= n; cz /= n;
  let back = 0, rad = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i * 16 + 12], z = a[i * 16 + 14], wx = e[0] * x + e[8] * z + e[12] - cx, wz = e[2] * x + e[10] * z + e[14] - cz;
    back = Math.max(back, -(wx * ux + wz * uz) + Chips.R); rad = Math.max(rad, Math.hypot(wx, wz) + Chips.R);
  }
  out.x = cx; out.z = cz; out.back = back; out.rad = rad;
  return out;
}
/* grip.js 에 넘기는 손: 몸짓이 끊기면 throw 한다 */
const hands = (k, hand, first) => ({ fig: k.st.fig, hand, pace: k.st.man.pace, first: first ? first / k.st.man.pace : 0, reach: (h, v, ms, o) => reach(k, h, v, ms, o), wait: ms => wait(k, ms) });
/* 다 옮기지 못하고 끊겼다: 남은 칩을 마저 보내 논리 금액과 맞춘다 */
async function settle(g, b) {
  const rest = () => Chips.pending(b) - Grip.held.reduce((n, H) => n + (H.group === b ? H.b.userData.amount : 0), 0);
  if (rest() >= 5) await sleep(300);                                             // 끊기며 손에서 놓인 묶음이 내려앉을 틈
  if (rest() >= 5) await Chips.transfer(g, b, g.userData.amount, b.userData.amount, { amount: rest(), sound: true });
}
/* 베팅 더미는 올인 때 칩이 멎은 데로 옮겨 앉는다(home0 = 원래 자리). 비었으면 제자리로 */
function betHome(b) { const h = b.userData.home0; if (h && !Chips.count(b)) { b.position.copy(h); delete b.userData.home0; b.updateMatrixWorld(); } }

/* ── 올인: 더미를 통째로 민다 ──
 * 칩은 손이 미는 대로만 간다: 기둥마다 자리 그대로 임시 더미에 옮겨 담아 손과 함께 움직이고, 멎은 자리에서 베팅의 칩이 된다.
 * 갈 자리는 베팅 줄 너머에서 몸 정면에 가까운 데 — 제 카드·먼저 낸 칩·버튼·남의 칩과 카드·보드를 비키고, 길이 막히면 옆으로 휘어 간다.
 * 길이 좁으면 기둥들이 손 사이로 모여 지나간다(서로 밀칠 뿐 겹치지 않는다). 길은 떠나기 전에 한 번 풀어 둔다 */
const SHOVE_GAP = 0.006, SHOVE_N = 24, _nv = { x: 0, z: 0 };
function inWay(o, x, z, n) {                                                   // 기둥 하나(중심 x, z)가 장애물에 얼마나 파고드나(n = 밀려날 쪽): 원 [x, z, 반지름] / 네모 [x, z, 반폭, 반높이, cos, sin]
  const dx = x - o[0], dz = z - o[1]; let u, v, d;
  if (o.length === 3) { d = Math.hypot(dx, dz) || 1e-6; if (n) { n.x = dx / d; n.z = dz / d; } return Chips.R + SHOVE_GAP + o[2] - d; }
  const p = dx * o[4] + dz * o[5], q = dz * o[4] - dx * o[5], a = Math.abs(p) - o[2], b = Math.abs(q) - o[3];
  if (a > 0 || b > 0) { u = Math.max(a, 0); v = Math.max(b, 0); d = Math.hypot(u, v); u /= d; v /= d; } else { d = Math.max(a, b); u = a > b ? 1 : 0; v = 1 - u; }
  if (n) { if (p < 0) u = -u; if (q < 0) v = -v; n.x = u * o[4] - v * o[5]; n.z = u * o[5] + v * o[4]; }
  return Chips.R + SHOVE_GAP - d;
}
function shoveObst(st, x, z, fold, mine) {                                      // fold: 미는 것이 칩이 아니라 제 카드다(mine = 그 카드들)
  const ob = [], add = (o, h) => { if (Math.hypot(o[0] - x, o[1] - z) < 0.75) { o.h = h || 0; ob.push(o); } }, B = Dealer.button;      // h = 펠트에서 잰 높이
  for (const q of players) {
    for (const h of [q.stackGroup, q.betGroup]) if (h.visible && (fold || h !== st.p.stackGroup)) for (const c of Chips.columnsOf(h)) add([c.x, c.z, Chips.R], c.top - TOP);
    if (q !== st.p && q.inHand && !q.folded && !Chips.count(q.betGroup)) { const v = seats[q.seat].bet; add([v.x, v.z, 0.024], 1); }      // 아직 안 낸 사람이 낼 자리
    if (!fold || q !== st.p) for (const m of q.meshes || []) if (valid(m)) { const e = m.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1; add([m.position.x, m.position.z, Cards.W / 2 * m.scale.x, Cards.H / 2 * m.scale.x, e[0] / l, e[2] / l], 1); }
  }
  if (mine) {                                                                // 딜러가 아직 안 걷은 남의 패(이미 내놓아 주인 손을 떠난 것)와, 지금 밀려 가고 있는 패가 멎을 자리
    const card = (o, x, z, ry) => add([x, z, Cards.W / 2 * o, Cards.H / 2 * o, Math.cos(ry), -Math.sin(ry)], 1);
    for (const m of Dealer.strewn || []) if (valid(m) && !mine.includes(m) && m.position.y < TOP + 0.02 && Math.abs(m.position.z) > 0.09 && Math.hypot(m.position.x - spots.muck.x, m.position.z - spots.muck.z) > 0.07) card(m.scale.x, m.position.x, m.position.z, cardAt(m)[2]);
    for (const q of ST) if (q && q !== st && q.give) for (const j of q.give) if (valid(j.mesh) && Math.hypot(j.mesh.position.x - j.dest.x, j.mesh.position.z - j.dest.z) > 0.01) card(j.dest.s, j.dest.x, j.dest.z, j.dest.ry);
  }
  for (const c of Chips.columnsOf(Dealer.potGroup)) add([c.x, c.z, Chips.R], 1);
  if (B && B.parent && B.visible) add([B.position.x, B.position.z, Chips.BUTTON_R], Chips.BUTTON_H);
  { const k = window.Phone && Phone.spot; if (k) add([k.x, k.z, 0.036, 0.075, Math.cos(k.h), -Math.sin(k.h)], 0.008); }      // 테이블에 놓인 내 폰
  if (!fold || (window.Game && Game.boardCards && Game.boardCards.length) || Dealer.boardOn) ob.push(Object.assign([0, 0, 0.26, 0.062, 1, 0], { h: 1 })); add([spots.burn.x, spots.burn.z, 0.05], 1); add([spots.muck.x, spots.muck.z, 0.06], 1);
  return ob;
}
/* 막 딴 큰 더미가 베팅 자리까지 퍼져 있으면 그 곁의 빈 데(팟 쪽부터)에 낸다: 남의 칩 속에 섞이면 누가 얼마를 냈는지 알 수 없다. 자리는 걷은 뒤 betHome·딜러가 되돌린다 */
function betClear(st) {
  const b = st.p.betGroup, h = b.position; if (b.userData.home0 || Chips.count(b)) return;
  const ob = shoveObst(st, h.x, h.z); for (const c of Chips.columnsOf(st.p.stackGroup)) ob.push([c.x, c.z, Chips.R]);
  const room = (x, z) => { let m = 0.05; for (const o of ob) m = Math.min(m, -inWay(o, x, z)); return m; };      // 거기 세운 기둥과 가장 가까운 것 사이의 틈(m)
  if (room(h.x, h.z) > 0) return;
  const to = Math.atan2(spots.pot.z - h.z, spots.pot.x - h.x); let best = null;
  for (let r = 0.02; r <= 0.3; r += 0.02) for (let a = -8; a <= 8; a++) {
    const x = h.x + Math.cos(to + a * 0.2) * r, z = h.z + Math.sin(to + a * 0.2) * r, m = room(x, z); if (m < 0.01) continue;
    const cost = r + Math.abs(a) * 0.006 - m * 1.2; if (!best || cost < best.cost) best = { cost, x, z };
  }
  if (!best) return;
  b.userData.home0 = h.clone(); h.x = best.x; h.z = best.z; b.updateMatrixWorld();
}
/* 놓인 카드 c = [x, z, 각, 크기] 가 장애물 o 에 얼마나 파고드나(여유 gap 까지) */
const CARD_EDGE = [[1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
function cardHit(c, o, gap) {
  const k = c[3] || 1, hw = Cards.W / 2 * k, hh = Cards.H / 2 * k, cs = Math.cos(c[2]), sn = -Math.sin(c[2]);
  if (Math.abs(c[0] - o[0]) > 0.4 || Math.abs(c[1] - o[1]) > 0.4) return 0;
  if (o.length === 3) return Math.max(0, inWay([c[0], c[1], hw, hh, cs, sn], o[0], o[1]) - Chips.R - SHOVE_GAP + o[2] + gap);
  let w = 0; for (const [a, b] of CARD_EDGE) w = Math.max(w, inWay(o, c[0] + a * hw * cs - b * hh * sn, c[1] + a * hw * sn + b * hh * cs) - Chips.R - SHOVE_GAP + gap);
  return w;
}
const cardAt = m => { _eu.setFromQuaternion(m.quaternion, 'YXZ'); return [m.position.x, m.position.z, _eu.y, m.scale.x]; };
const cardsHit = (ob, cs, gap) => { let t = 0; for (const o of ob) { let w = 0; for (const c of cs) w = Math.max(w, cardHit(c, o, gap)); t += w; } return t; };      // 장애물마다 가장 깊은 것의 합
const cardsOn = (ob, cs) => { for (const o of ob) for (const c of cs) if (cardHit(c, o, 0) > 0.001) return 1; return 0; };      // 무엇 위에 걸쳐 멎나
/* 손이 민 카드들이 a 에서 b 로 가는 길: 손 밑에서는(처음 s0 m) 나란히 곧게 가고, 놓인 뒤에 서로 모이며 돈다(actFold·release 와 같은 셈). f(0…1) → 그때의 카드들 */
function slideOf(a, b) {
  const n = a.length, mx = a.reduce((v, c, i) => v + b[i][0] - c[0], 0) / n, mz = a.reduce((v, c, i) => v + b[i][1] - c[1], 0) / n, D = Math.hypot(mx, mz) || 1, ux = mx / D, uz = mz / D, s0 = Math.min(0.07, D * 0.5) * 0.6;
  return f => a.map((c, i) => {
    const e = b[i], l = (e[0] - c[0]) * ux + (e[1] - c[1]) * uz, t = l * f, u = t > s0 ? 1 - Math.sqrt(Math.max(0, 1 - (t - s0) / (l - s0 || 1))) : 0, k = u * u * (3 - 2 * u);
    return [c[0] + ux * t + (e[0] - c[0] - ux * l) * k, c[1] + uz * t + (e[1] - c[1] - uz * l) * k, c[2] + wrapPi(e[2] - c[2]) * (1 - (1 - u) * (1 - u) * (1 - u)), c[3]];
  });
}
/* 그 길에 장애물마다 파고드는 깊이의 합 가운데 가장 큰 것. o.b = 떠날 때 이미 닿아 있던 만큼(그 장애물에만 눈감아 준다).
 * 길 곁의 것만 골라 1.5 cm 마다 잰다(성기게 재면 기둥 모서리를 스치는 것을 놓친다) */
const cardsWay = (ob, a, b) => {
  const ln = a.map((c, i) => asLine(c[0], c[1], b[i][0], b[i][1])), by = ob.filter(o => { const r = 0.078 + (o.length === 3 ? o[2] : Math.hypot(o[2], o[3])); return ln.some(l => segPt(l, o[0], o[1]) < r); }); if (!by.length) return 0;
  const N = Math.max(5, Math.ceil(Math.max(...a.map((c, i) => Math.hypot(b[i][0] - c[0], b[i][1] - c[1]))) / 0.015)), go = slideOf(a, b); let w = 0;
  for (let k = 1; k < N; k++) { const u = k / N, cs = go(u); let t = 0; for (const o of by) { let v = 0; for (const c of cs) v = Math.max(v, cardHit(c, o, 0.007)); t += Math.max(0, v - o.b * (1 - u)); } w = Math.max(w, t); }
  return w;
};
/* 패를 깔 자리에 칩 기둥이 서 있으면(옆 사람의 큰 더미) 가장 가까운 빈 데로 조금 비켜 깐다. 비킬 만큼 {x, z} 또는 null */
function showShift(st) {
  const P = [0, 1].map(i => P3D.showPose(st.seat, i)), ob = shoveObst(st, (P[0].x + P[1].x) / 2, (P[0].z + P[1].z) / 2, true).filter(o => o[2] !== 0.024), at = (x, z) => P.map(q => [q.x + x, q.z + z, q.ry, q.s]);
  if (cardsHit(ob.filter(o => o[2] === Chips.R || o[2] === 0.036), at(0, 0), 0) < 0.0015) return null;
  let best = { c: cardsHit(ob, at(0, 0), 0.003) * 20, x: 0, z: 0 };
  for (let r = 0.01; r <= 0.15; r += 0.01) for (let a = 0; a < 16; a++) { const x = Math.cos(a * PI / 8) * r, z = Math.sin(a * PI / 8) * r, c = r + cardsHit(ob, at(x, z), 0.003) * 20; if (c < best.c) best = { c, x, z }; }
  return best;
}
/* 폴드한 카드 두 장이 갈 자리: 딜러(머크) 쪽으로 가깝고, 멎은 자리도 미끄러져 가는 길도 무엇에 닿지 않는 데.
 * 버튼이나 낮은 베팅·막 딴 칩이 앞을 막았으면 카드를 살짝 띄워 그 위로 던진다(넷째 값 = [길의 얼마까지 떠 있어야 하나, 얼마나 높이]) */
const LOW = 0.018;
/* 낮은 것들 위로 던질 때: 마지막 것을 다 지나는 데(길의 비율)와 그중 가장 높은 것의 윗면 */
function hopOver(ob, a, b, cap) {
  let u1 = 0, h = 0; const low = ob.filter(o => o.h <= (cap || LOW)), N = 40, go = slideOf(a, b);
  for (let k = 1; k <= N; k++) { const u = k / N, cs = go(u); for (const o of low) if (cs.some(c => cardHit(c, o, 0.003) > 0)) { u1 = u; h = Math.max(h, o.h); } }
  return [Math.min(0.97, u1 + 0.5 / N), h];
}
/* 딜러가 (x, z) 의 카드를 집으러 뻗으면 옆자리 사람의 높은 칩 더미에 얼마나 걸리나: 손목이 그 위에 얹히거나, 더미 너머로 깊이 뻗을수록 팔꿈치가 낮아져 걸린다 */
function dealerOver(tall, x, z) {
  const dx = (x > 0.24 ? 0.27 : -0.27) - x, dz = -0.62 - z, l = Math.hypot(dx, dz) || 1, ln = asLine(x + dx / l * 0.05, z + dz / l * 0.05, x + dx / l * 0.2, z + dz / l * 0.2); let w = 0;
  for (const c of tall) {
    w = Math.max(w, 0.04 + Chips.R - segPt(ln, c.x, c.z));
    if (c.z < -0.15 && Math.abs(c.x) < 0.55 && x * Math.sign(c.x) > Math.abs(c.x) - 0.07) w = Math.max(w, clamp((z + 0.07) * 0.25, 0, 0.025));
  }
  return w;
}
const _dv = V(0, 0, 0);
function foldPlan(st, ms) {
  const tall = []; for (const q of players) if (q.stackGroup.visible && q.stackGroup.position.z < 0.05) for (const c of Chips.columnsOf(q.stackGroup)) if (c.top > TOP + 0.045) tall.push(c);
  const s = st.s, seat = st.seat, ob = shoveObst(st, s.cards.x, s.cards.z, true), L = [], from = ms.map(cardAt); for (const o of ob) o.b = cardsHit([o], from, 0.007);
  for (let ins = 0.3; ins <= 0.561; ins += 0.02) for (let side = -0.2; side <= 0.201; side += 0.02) {
    const p = at(s, ins, side); if (Math.abs(p.x) < 0.36 && Math.abs(p.z) < 0.13 || !P3D.onFelt(p.x, p.z, 0.04)) continue;
    const F = [ins, side, 0.6], cs = from.map((_, i) => { const q = foldPose(seat, i, F); return [q.x, q.z, q.ry]; });
    L.push({ F, cs, k: cardsHit(ob, cs, 0.006) * 30 + Math.abs(ins - 0.4) + Math.hypot(p.x, p.z + 0.33) * 0.35 + (seat ? 0 : away(s.cards, p) * 0.5) + (window.Dealer && Dealer.canReach && !Dealer.canReach(p.x, p.z) ? 0.5 : Math.min(0.2, dealerOver(tall, p.x, p.z) * 8)) });      // 나는 팟 쪽으로 곧장. 딜러 손이 닿는 데까지 한 번에 민다
  }
  /* 값이 싼 자리부터 본다. 손 곁에 선 높은 것(제 칩·옆 사람 칩·남의 카드)에 길이 걸리는 데는 거기서 접고 다음으로: 가까운 자리들이 모두 같은 기둥에 걸리면 그 너머까지 찾아본다 */
  const high = ob.filter(o => o.h > LOW), by = high.filter(o => Math.hypot(o[0] - s.cards.x, o[1] - s.cards.z) < 0.28), cost = w => w * 30 + Math.max(0, w - 0.007) * 60;
  L.sort((a, b) => a.k - b.k); let best = null, n = 0;
  for (const q of L) {
    if (best && (q.k >= best.k || n > 70)) break;
    q.k += cardsOn(ob, q.cs) * 0.6; if (best && q.k + cost(cardsWay(by, from, q.cs)) >= best.k) continue; n++;
    let w = cardsWay(ob, from, q.cs), over = 0;
    if (w > 0.003) { const v = cardsWay(high, from, q.cs) + 0.005; if (v < w) { w = v; over = 1; } }
    const tx = (q.cs[0][0] + q.cs[q.cs.length - 1][0]) / 2 - s.cards.x, tz = (q.cs[0][1] + q.cs[q.cs.length - 1][1]) / 2 - s.cards.z, D = Math.hypot(tx, tz), d = _dv.set(tx / D, 0, tz / D);
    const k = q.k + cost(w) + Math.max(0, Math.min(foldArm(st, 1, s.cards, d, 0.07), foldArm(st, -1, s.cards, d, 0.07))) * 12; if (!best || k < best.k) best = { k, F: [q.F[0], q.F[1], q.F[2], over], cs: q.cs };
  }
  if (best && best.F[3]) best.F[3] = hopOver(ob, from, best.cs);
  return best ? best.F : FOLD0;
}
/* 손을 on 에 두고 d 쪽으로 push 만큼 밀 때 팔이 있을 선들 [선, 반지름] */
function armLines(st, sd, on, d, push) {
  const s = st.s, ls = [];
  for (const q of push ? [0, push] : [0]) {
    const x = on.x + d.x * (q - 0.08), z = on.z + d.z * (q - 0.08), e = at(s, -(x - s.edge.x) * s.normal.x - (z - s.edge.z) * s.normal.z - 0.19, sd * 0.17);
    ls.push([asLine(e.x, e.z, x, z), 0.036], [asLine(x, z, on.x + d.x * (q + 0.075), on.z + d.z * (q + 0.075)), 0.044], [asLine(x, z, on.x + d.x * (q + 0.03) + d.z * sd * 0.055, on.z + d.z * (q + 0.03) - d.x * sd * 0.055), 0.016]);      // 팔뚝, 손, 엄지
  }
  return ls;
}
/* 실제로 있는 팔 하나(손바닥 양쪽·아래팔·위팔)가 테이블 가까이에서 그 선들과 닿나 */
function onArm(P, ls, pad) {
  for (const i of [18, 14, 17, 19]) {
    const o = i * 8, r = P[o + 6] + pad; if (Math.min(P[o + 1], P[o + 4]) - P[o + 6] > TOP + 0.13) continue;
    for (let u = 0; u <= 1; u += 0.2) { if (lerp(P[o + 1], P[o + 4], u) - P[o + 6] > TOP + 0.13) continue; const x = lerp(P[o], P[o + 3], u), z = lerp(P[o + 2], P[o + 5], u); for (const [a, ra] of ls) if (segPt(a, x, z) < ra + r) return true; }
  }
  return false;
}
/* 그 선들이 지금 뻗어 있는 이웃의 팔과 엇갈리나. lanes 면 이웃이 곧 패를 밀 참이라고 알려 둔 길(lane)과도 */
function crossed(st, ls, lanes) {
  for (const q of ST) {
    if (!q || q === st || q.gone || Math.hypot(q.s.cards.x - st.s.cards.x, q.s.cards.z - st.s.cards.z) > 0.9) continue;
    for (const h of ['L', 'R']) { const a = q.fig._dbg.arms[h]; if (a.mode !== 'rest' && onArm(a.caps, ls, 0.025)) return true; }      // 팔꿈치가 어디로 나올지는 어림이라 조금 넉넉히
    if (lanes && q.lane) for (const [a, ra] of ls) for (const [b, rb] of q.lane) if (linePt(a, b) < ra + rb - 0.006) return true;
  }
  return false;
}
/* 딜러의 팔(덱을 쥐고 굽은 팔꿈치까지)과 엇갈리나 */
const dealerIn = ls => { const F = window.Dealer && Dealer.figure; return !!F && ['L', 'R'].some(h => onArm(F._dbg.arms[h].caps, ls, 0)); };
/* 9인: 이웃의 팔이 지나갈 때까지 잠깐 기다린다(기다리는 동안 손은 거둔다) */
async function letArm(k, hand, on, d, push, max, lanes) {
  if (seats.length < 6 || quiet()) return; const st = k.st, ls = armLines(st, hand === 'L' ? -1 : 1, on, d, push);
  for (let t = 0; t < max && crossed(st, ls, lanes); t += 40) { if (!t && st.fig.isBusy(hand)) st.fig.rest(hand, 300); await wait(k, 40); }
}
/* 카드를 미는 팔(팔꿈치 → 손끝)이 칩 기둥에 얼마나 걸리나. on 에서 d 쪽으로 push 만큼 민다(몸이 따라 숙여 팔꿈치는 손목 19 cm 뒤에 온다) */
function foldArm(st, sd, on, d, push) {
  const ls = armLines(st, sd, on, d, push); let w = 0;
  for (const q of players) for (const g of [q.stackGroup, q.betGroup]) if (g.visible) for (const c of Chips.columnsOf(g)) if (c.top > TOP + 0.03) for (const [l, r] of ls) w = Math.max(w, r + Chips.R - segPt(l, c.x, c.z));
  return w;
}
/* 미는 손이 향할 쪽: 미는 쪽 그대로, 다만 팔이 오는 방향에서 40° 넘게 틀지 않는다(손목이 꺾인다) */
function handDir(st, hand, on, d) {
  const s = st.s, e = at(s, -(on.x - s.edge.x) * s.normal.x - (on.z - s.edge.z) * s.normal.z - 0.27, hand === 'L' ? -0.17 : 0.17), a = Math.atan2(on.x - e.x, on.z - e.z), t = a + clamp(wrapPi(Math.atan2(d.x, d.z) - a), -0.7, 0.7);
  return V(Math.sin(t), 0, Math.cos(t));
}
/* 칩 더미를 뚫고 뻗어야 하는 팔이면 반대 손을 쓴다. h0 = 원래 쓰려던 손 */
function freeHand(st, h0, on, d, push) {
  const sd = h0 === 'L' ? -1 : 1, w = foldArm(st, sd, on, d, push);
  return w > 0.006 && foldArm(st, -sd, on, d, push) < w - 0.01 ? (h0 === 'L' ? 'R' : 'L') : h0;
}
/* 기둥 q[i] = [x, z] 를 서로, 그리고 장애물에서 떼어 놓는다. 남은 겹침(m)을 돌려준다 */
function apart(q, ob, it) {
  const D = 2 * Chips.R + 0.0012; let w = 0;
  while (it--) {
    w = 0;
    for (let i = 0; i < q.length; i++) for (let j = 0; j < i; j++) { const dx = q[i][0] - q[j][0], dz = q[i][1] - q[j][1], l = Math.hypot(dx, dz) || 1e-6, d = (D - l) / 2; if (d > 0) { q[i][0] += dx / l * d; q[i][1] += dz / l * d; q[j][0] -= dx / l * d; q[j][1] -= dz / l * d; w = Math.max(w, d * 2); } }
    for (const c of q) for (const o of ob) { const d = inWay(o, c[0], c[1], _nv); if (d > 0) { const m = Math.min(d, 0.008); c[0] += _nv.x * m; c[1] += _nv.z * m; w = Math.max(w, d); } }
    if (w < 2e-4) break;
  }
  return w;
}
/* sq = 옆 폭을 줄이는 비율(1 = 모양 그대로). 길 to(u) 와 걸음마다 기둥이 설 자리 K[j][i] */
function shovePlan(st, cs, sq) {
  const s = st.s, fx = -s.normal.x, fz = -s.normal.z, rx = s.tan.x, rz = s.tan.z, n = cs.length; let cx = 0, cz = 0, half = 0.001;
  for (const c of cs) { cx += c.x / n; cz += c.z / n; }
  const ins = v => (v.x - s.edge.x) * fx + (v.z - s.edge.z) * fz, lat = v => (v.x - s.edge.x) * rx + (v.z - s.edge.z) * rz, C = V(cx, TOP, cz), i0 = ins(C), r0 = lat(C), iB = ins(s.bet), rB = lat(s.bet), ob = shoveObst(st, cx, cz);
  const raw = cs.map(c => ({ f: ins(c) - i0, r: lat(c) - r0 })); for (const o of raw) half = Math.max(half, Math.abs(o.r));
  /* 모인 모양: 옆으로 좁히면 가운데 기둥이 앞으로 밀려 나온다 */
  const goal = (o, g) => [o.f + g * (1 - sq) * 0.07 * (1 - Math.abs(o.r) / half), o.r * (1 - g + g * sq)], tight = raw.map(o => goal(o, 1)); if (sq < 1) apart(tight, [], 60);
  const hit = (a, b, T) => { let w = 0, t = 0; for (const c of T) for (const o of ob) { const f = a + c[0], r = b + c[1], d = inWay(o, cx + fx * f + rx * r, cz + fz * f + rz * r); if (d > 0) { t += d; if (d > w) w = d; } } return w + t * 0.15; };
  const L = [], A = raw.map(o => [o.f, o.r]), h0 = hit(0, 0, A);
  for (let i = -2; i <= 4; i++) for (let r = Math.min(rB, r0) - 0.06; r <= Math.max(rB, r0) + 0.061; r += 0.02) {
    const a = iB + i * 0.02 - i0, b = r - r0; if (a < 0.07) continue;
    L.push({ a, b, k: hit(a, b, tight) * 20 + Math.abs(i) * 0.012 + Math.abs(r - rB) * 0.35 + Math.max(0, Math.abs(Math.atan2(b, a)) - 0.2) * 0.1 });
  }
  L.sort((p, q) => p.k - q.k); const W = [];
  for (const q of L.slice(0, 16)) for (const h of [0, 0.03, -0.03, 0.06, -0.06, 0.09, -0.09]) {
    const l = Math.hypot(q.a, q.b), na = -q.b / l * h * 4, nb = q.a / l * h * 4; let w = 0;
    for (const u of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) w = Math.max(w, hit(q.a * u + na * u * (1 - u), q.b * u + nb * u * (1 - u), u < 0.3 ? A : tight) - (u < 0.3 ? h0 : 0));
    W.push({ k: q.k + w * 20 + Math.abs(h) * 0.4, na, nb, a: q.a, b: q.b });
    if (!h && w <= 0) break;
  }
  if (!W.length) W.push({ k: 0, na: 0, nb: 0, a: iB - i0, b: rB - r0 });
  W.sort((p, q) => p.k - q.k); let best = null;
  for (const { a, b, na, nb, k } of W.slice(0, 5)) {
    /* 걸음마다: 가던 대로 가면서 모양을 잡고, 닿는 것에서 밀려난다 */
    const pos = (u, i) => { const v = u * (1 - u); return i ? b * u + nb * v : a * u + na * v; }, K = [cs.map(c => [c.x, c.z])]; let w = 0;
    for (let j = 1; j <= SHOVE_N; j++) {
      const u = j / SHOVE_N, v = (j - 1) / SHOVE_N, g = Math.min(1, u / 0.4), e = g * g * (3 - 2 * g), pf = pos(u, 0), pr = pos(u, 1), df = pf - pos(v, 0), dr = pr - pos(v, 1);
      const q = K[j - 1].map((c, i) => {
        const t = goal(raw[i], e), x = c[0] + fx * df + rx * dr, z = c[1] + fz * df + rz * dr;
        return [x + (cx + fx * (pf + t[0]) + rx * (pr + t[1]) - x) * 0.4, z + (cz + fz * (pf + t[0]) + rz * (pr + t[1]) - z) * 0.4];
      });
      const m = apart(q, ob, 12); if (u > 0.2) w = Math.max(w, m);
      for (let i = 0; i < n; i++) w = Math.max(w, Math.hypot(q[i][0] - K[j - 1][i][0], q[i][1] - K[j - 1][i][1]) - Math.hypot(df, dr) - 0.012);      // 무엇에 걸렸다가 튀어 넘어간 길
      K.push(q);
    }
    const c = k + w * 40; if (!best || c < best.c) best = { c, k, w, K, C, len: Math.hypot(a, b) }; if (w < 0.0015) break;
  }
  return best;
}
const bestShove = (st, cs) => { const p = shovePlan(st, cs, 1); if (p.w < 0.002 || cs.length < 2) return p; const q = shovePlan(st, cs, 0.45); return q.w < p.w - 0.001 ? q : p; };
/* 걸음마다 손이 설 자리 [x, z, 도는 각]: 몸 정면 쪽에서 V 자로 더미 뒤를 감싼다(팔뚝이 오는 방향 그대로 — 손목이 꺾이거나 두 손이 포개지지 않는다).
 * F = 손의 앞 윤곽 [옆, 앞](접점 기준). 처음에는 어림값으로 조금 떨어져 서고, 손이 온 뒤에는 실제 모양(handFront)으로 재서 붙인다 */
const HAND_F = [-0.036, -0.024, -0.012, 0, 0.012, 0.024, 0.036].map(l => [l, 0.0168 + 0.102]);
function shoveHand(s, K, sd, two, F) {
  const R = Chips.R, out = K.map(q => {
    let lo = 9, hi = -9, mf = 0; for (const c of q) { const r = (c[0] - s.edge.x) * s.tan.x + (c[1] - s.edge.z) * s.tan.z; lo = Math.min(lo, r); hi = Math.max(hi, r); mf -= ((c[0] - s.edge.x) * s.normal.x + (c[1] - s.edge.z) * s.normal.z) / q.length; }
    const A = at(s, mf, (lo + hi) / 2 + (two ? sd * clamp((hi - lo) * 0.375 + 0.0145, 0.046, 0.08) : 0)), e = elbowOf(s, sd), lx = (A.x - e.x) * s.tan.x + (A.z - e.z) * s.tan.z, lf = -(A.x - e.x) * s.normal.x - (A.z - e.z) * s.normal.z;
    const th = clamp(Math.atan2(lx, lf) * 0.85, -0.6, 0.85), d = dirOf(s, Math.cos(th), Math.sin(th)); let adv = 9;
    for (const c of q) { const x = c[0] - A.x, z = c[1] - A.z, p = x * d.x + z * d.z, l = z * d.x - x * d.z; for (const o of F || HAND_F) { const v = l - o[0]; if (Math.abs(v) < R) adv = Math.min(adv, p - Math.sqrt(R * R - v * v) - o[1]); } }
    A.addScaledVector(d, adv > 8 ? -R - 0.13 : adv);
    return [A.x, A.z, -th];
  });
  for (let t = 0; t < 2; t++) for (let j = 1, was = out[0]; j < out.length - 1; j++) { const now = out[j]; out[j] = now.map((v, i) => (was[i] + 2 * v + out[j + 1][i]) / 4); was = now; }
  return out;
}
/* 그 팔(팔꿈치 → 손끝)이 남의 칩 기둥에 얼마나 걸리나 */
function shoveArm(st, H, sd) {
  const e = elbowOf(st.s, sd), from = st.fig.handPos(sd < 0 ? 'L' : 'R'); let w = 0; const ls = [asLine(from.x, from.z, H[0][0], H[0][1])];
  for (const j of [0, SHOVE_N >> 1, SHOVE_N]) { const d = dirOf(st.s, Math.cos(H[j][2]), -Math.sin(H[j][2])); ls.push(asLine(e.x, e.z, H[j][0] + d.x * 0.05, H[j][1] + d.z * 0.05)); }
  for (const q of players) if (q !== st.p) for (const g of [q.stackGroup, q.betGroup]) for (const c of Chips.columnsOf(g)) if (c.top > TOP + 0.03) for (const l of ls) w = Math.max(w, 0.034 + Chips.R - segPt(l, c.x, c.z));
  return w;
}
/* 지금 손 모양의 앞 윤곽: 펠트 위 yMax 아래에 있는 점들을 옆으로 4 mm 씩 나눠 가장 앞의 것만 [옆, 앞] 으로(접점 기준, d = 손끝 쪽) */
function handFront(f, hand, d, yMax) {
  const node = f.hand(hand), root = node.parent, B = {}; if (!root) return null;
  root.updateWorldMatrix(true, true); node.getWorldPosition(_lv);
  root.traverse(o => {
    const q = o.isMesh && o.geometry, pa = q && q.attributes.position; if (!pa || o.visible === false) return;
    const e = o.matrixWorld.elements, a = pa.array;
    for (let i = 0; i < a.length; i += 3) {
      if (e[1] * a[i] + e[5] * a[i + 1] + e[9] * a[i + 2] + e[13] > yMax) continue;
      const x = e[0] * a[i] + e[4] * a[i + 1] + e[8] * a[i + 2] + e[12] - _lv.x, z = e[2] * a[i] + e[6] * a[i + 1] + e[10] * a[i + 2] + e[14] - _lv.z, l = z * d.x - x * d.z, p = x * d.x + z * d.z, k = Math.round(l / 0.004);
      if (!B[k] || p > B[k][1]) B[k] = [l, p];
    }
  });
  const L = Object.values(B); return L.length > 4 ? L.map(o => [o[0], o[1] + 0.001]) : null;
}
function shove(st) {
  const p = st.p, m = st.man, s = st.s, g = p.stackGroup, b = p.betGroup, amt = g.userData.amount || 0, cs = Chips.columnsOf(g), P = bestShove(st, cs), K = P.K;
  const T1 = cs.map(c => { const t = Chips.makePile(V(c.x, TOP, c.z), s.heading, { kind: 'bet' }); Chips.land(Chips.lift(g, c, c.n), t); return t; });
  Chips.expect(g, stackOf(p)); Chips.expect(b, betOf(p));
  const want = b.userData.amount, ms = clamp(430 + 900 * P.len, 520, 800) * Math.sqrt(m.pace); let far = 0;
  const mix = (A, u, i) => { const j = Math.min(SHOVE_N - 1, Math.floor(u * SHOVE_N)), k = u * SHOVE_N - j; return A[j][i] + (A[j + 1][i] - A[j][i]) * k; };
  /* 길을 정한 뒤에 옆 사람이 낸 칩도 뚫고 지나가지 않게, 걸음마다 지금 놓인 기둥들에서 떼어 놓는다 */
  const live = () => Chips.strangers(b, 0.45, T1).concat(Chips.columnsOf(b)).map(c => [c.x, c.z, Chips.R + 0.0014 - SHOVE_GAP]);
  const to = u => { const j = Math.min(SHOVE_N - 1, Math.floor(u * SHOVE_N)), k = u * SHOVE_N - j, q = T1.map((t, i) => [lerp(K[j][i][0], K[j + 1][i][0], k), lerp(K[j][i][1], K[j + 1][i][1], k)]); const near = live(); if (near.length) apart(q, near, 12); T1.forEach((t, i) => { t.position.x = q[i][0]; t.position.z = q[i][1]; t.updateMatrixWorld(); }); };
  return run(st, async k => {
    /* 넓은 더미는 두 손으로. 한쪽 팔이 옆 사람 칩에 걸리면 다른 손만 쓴다 */
    const f = st.fig; let half = 0; for (const c of cs) half = Math.max(half, Math.abs((c.x - P.C.x) * s.tan.x + (c.z - P.C.z) * s.tan.z) + Chips.R);
    const wide = half > 0.05, HR = shoveHand(s, K, 1, wide), HL = shoveHand(s, K, -1, wide), wr = shoveArm(st, HR, 1), wl = shoveArm(st, HL, -1);
    const use = wide && wl < 0.004 && wr < 0.004 ? { L: HL, R: HR } : wr > 0.004 && wl < wr - 0.008 ? { L: shoveHand(s, K, -1, false) } : { R: wide ? shoveHand(s, K, 1, false) : HR };
    const reachMs = m.reach * rnd(0.95, 1.1) * 1.15, near = 110 * Math.sqrt(m.pace), lift = 220, main = use.R ? 'R' : 'L', two = !!(use.L && use.R); gaze(st, P.C, reachMs + 300);
    const base = h => V(use[h][0][0], TOP + TIP * Math.sin(PUSH_PITCH) + 0.004, use[h][0][1]), dir = h => dirOf(s, Math.cos(use[h][0][2]), -Math.sin(use[h][0][2])), opt = h => ({ grip: 'flat', pitch: PUSH_PITCH, dir: dir(h), lift: h === 'L' ? 0.075 : 0.06 });      // 칩 위로 넘어온다
    await Promise.all([two && reach(k, 'L', base('L'), reachMs, opt('L')), reach(k, main, base(main), reachMs, opt(main))]);      // 내 손은 멀리 있던 쪽이 늦게 닿는다: 두 손이 다 온 다음에 민다
    await wait(k, m.beat);
    /* 실제 손 모양으로 다시 풀어 더미에 딱 붙인 다음 함께 간다 */
    const go = {}, topY = Math.min(...cs.map(c => c.top)); for (const h in use) { const y0 = use[h][0][2], F = handFront(f, h, dir(h), topY); if (F) use[h] = shoveHand(s, K, h === 'L' ? -1 : 1, two, F); go[h] = { w: f.handPos(h).clone(), y0, q: null }; }
    sfx('chipPush', P.C, { delay: near, ms });
    const path = h => (T, out, q) => {
      const c = clamp(T / near, 0, 1), v = clamp((T - near) / ms, 0, 1), e = v * v * (3 - 2 * v), l = clamp((T - near - ms - 60) / lift, 0, 1), o = go[h], U = use[h], r = 1 - c * (2 - c); if (h === main && e > far) { far = e; to(e); }
      if (!o.q) o.q = q.clone();
      out.set(mix(U, e, 0) + (o.w.x - U[0][0]) * r, o.w.y + 0.045 * l * (2 - l), mix(U, e, 1) + (o.w.z - U[0][1]) * r).addScaledVector(s.normal, 0.05 * l * l);
      q.setFromAxisAngle(Y_UP, mix(U, e, 2) - o.y0).multiply(o.q);
      return l < 1;
    };
    gaze(st, V(K[SHOVE_N][0][0], TOP, K[SHOVE_N][0][1]), near + ms);
    const dl = two ? drive(k, 'L', path('L'), 0) : null; if (dl) dl.catch(() => {});
    sleep(near + ms).then(() => { if (far > 0.98) sfx('chipStack', b.position, { vol: 0.55 }); });
    await drive(k, main, path(main), 0);
    gaze(st, rival(st), 1800);
    for (const h in use) f.rest(h, 560 * m.pace);
  }).then(() => far < 1 ? animate(Math.max(1, 320 * (1 - far)), e => to(far + (1 - far) * e)) : null).then(() => {
    /* 멎은 자리에서 베팅이 된다: 먼저 낸 칩까지 한 무더기로 보고, 그 가운데를 베팅 더미의 자리로 삼는다(금액표와 딜러의 손이 그곳을 찾는다) */
    if (b.parent && b.userData.amount === want && Chips.pending(b) >= amt - 4) {
      if (!Chips.busy(b)) {
        if (!b.userData.home0) b.userData.home0 = b.position.clone();
        if (Chips.count(b)) Chips.absorb(b, T1[0]);
        let x0 = 9, x1 = -9, z0 = 9, z1 = -9; for (const t of T1) for (const c of Chips.columnsOf(t)) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); }
        b.position.set((x0 + x1) / 2, b.position.y, (z0 + z1) / 2); b.updateMatrixWorld(); Chips.expect(b, want);
      }
      for (const t of T1) Chips.absorb(t, b);
    }
    T1.forEach(Chips.dispose);
  });
}
/* ── 돌려받기 ── 아무도 받지 않은 만큼을 제 손으로 베팅에서 도로 가져온다: 적으면 한 줌 집어 오고, 많으면 두 손으로 감싸 덩어리째 들어 온다.
 * 금액은 부른 그 자리에서 정해지고, 도중에 끊기면 칩은 가던 자리에 내려앉는다 */
function takeBack(p, n) {
  const st = ST[p.seat], g = p.stackGroup, b = p.betGroup; n = Math.min(Math.round(n || 0), b.userData.amount || 0);
  if (!(n > 0)) return Promise.resolve();
  const B = b.userData.amount - n, S = (g.userData.amount || 0) + n;
  if (!st || quiet()) { Chips.setStack(b, B); Chips.setStack(g, S); betHome(b); return Promise.resolve(); }
  if (n < 5 || !allowed(st) || Chips.busy(b) || Chips.busy(g)) return Chips.transfer(b, g, B, S, { amount: n, sound: true }).then(() => betHome(b));
  const q = chipPlan(b, n), kinds = q.take.filter(Boolean).length, m = st.man, s = st.s, fw = dirOf(s, 1, 0), many = q.n > Grip.CAP || kinds > 2, sel = st.self && many && besides(b, B), one = !!sel && sel.length > 0 && sel.length < 4 && sel.reduce((a, c) => a + c[1], 0) <= 20, big = many && !one;      // 얼마 안 되면 액면이 여럿이라도 한 손으로 기둥째 집어 온다(두 손으로 감싸면 손끝이 서로 엇갈린다)
  Chips.expect(b, B); Chips.expect(g, S); gaze(st, b.position, 900); st.busy++;
  const ob = shoveObst(st, g.position.x, g.position.z), free = (x, z) => ob.every(o => inWay(o, x, z) <= 0);
  if (st.fig.isBusy('L')) st.fig.rest('L', 340);                               // 칩을 쓸어 모으다 만 손
  if (st.self) overOwn(st, true);                                              // 앞에 쌓인 내 기둥 위로 팔뚝이 넘어간다
  const job = big && carryBack(st, b, g, B, free) || run(st, async k => {
    let late = 0;
    try {
      late = await makeWay(k, b.position.x, b.position.z, 700); if (st.self) for (const ls = armLines(st, 1, b.position, dirOf(s, 1, 0), 0); late < 1100 && dealerIn(ls); late += 40) await wait(k, 40);      // 패를 걷느라 기울인 딜러의 팔꿈치가 내 베팅 곁에 나와 있으면 지나간 다음에
    } catch (e) { await settle(b, g); throw e; }                                 // 기다리는 사이에 끊겨도(카드를 들춰 보면) 돌려받을 칩은 온다
    const c = hands(k, 'R', m.reach * 0.9), o = Chips.footprint(g) * 0.9 + 0.02, d = q.exact && kinds === 1 ? q.take.findIndex(Boolean) : -1; let ok = false; c.pace = Math.min(1, m.pace) * (late > 150 ? 0.72 : 0.85);      // 기다렸으면 조금 서두른다
    if (one) {
      let H = null;
      try {
        for (const [col, i] of sel.sort((a, b) => b[1] - a[1])) H = await Grip.pick(c, b, col, i, H) || H;
        if (H) { const at_ = Object.assign(Chips.freeSpot(g, g.position.x + fw.x * o, g.position.z + fw.z * o, free), { base: TOP }); H.group = g; H.spot = at_; await Grip.put(c, H, g, at_, { loose: true }); ok = Chips.pending(g) < 5; }
      } finally { if (!ok) { for (const K of Grip.held.slice()) if (K.fig === st.fig && K.hand === 'R') { K.group = g; Grip.drop(K); } await settle(b, g); } }
      gaze(st, rival(st), 1200); st.fig.rest('R', home(st, 430)); return;
    }
    try {
      ok = !await Grip.move(c, b, g, n, () => {
        const h = d >= 0 && Chips.home(g, d); if (h && h.room >= q.n) return h;      // 같은 액면이면 바로 그 기둥에
        return Object.assign(Chips.freeSpot(g, g.position.x + fw.x * o, g.position.z + fw.z * o, free), { base: TOP, loose: true });
      });
    } finally { if (!ok) await settle(b, g); }
    gaze(st, rival(st), 1200); st.fig.rest('R', home(st, 430));
  });
  return job.then(() => { st.busy--; betHome(b); homeRest(st, 'R'); if (Chips.loose(g)) st.tidyT = 0; });      // 끌어온 칩은 손을 거두었다가 다시 나오지 않고 이어서 쌓는다
}
/* 두 손으로 들어 올 기둥들 [[기둥, 꼭대기에서 몇 개], …]: B 어치는 큰 액면부터 기둥 바닥에 남긴다(남는 것이 몇 개 안 되어 손에 걸리지 않는다). 못 맞추면 null */
function besides(b, B) {
  let rem = Math.floor(B / 5) * 5; const out = [];
  for (const c of Chips.columnsOf(b).sort((x, y) => y.list[0].d - x.list[0].d || y.n - x.n)) { let k = 0; while (k < c.n && VAL[c.list[k].d] <= rem) rem -= VAL[c.list[k++].d]; if (k < c.n) out.push([c, c.n - k]); }
  return rem ? null : out;
}
function carryBack(st, b, g, B, free) {
  const m = st.man, s = st.s, f = st.fig, pc = Math.sqrt(Math.min(m.pace, 1.1)), T1 = [], X = s.tan, F = dirOf(s, 1, 0), R = Chips.R; let far = 0;
  const sel = besides(b, B); if (!sel || !sel.length) return null;
  const left = Chips.columnsOf(b).filter(c => !sel.some(q => q[0].list[0] === c.list[0]));      // 손대지 않는 기둥
  let cx = 0, cz = 0; for (const [c] of sel) { cx += c.x / sel.length; cz += c.z / sel.length; }
  /* 내려놓을 데: 제 칩 자리, 거기 칩이 남아 있으면 그 앞이나 옆의 빈 데 */
  const own = Chips.columnsOf(g).concat(left).map(c => [c.x, c.z, R]); let best = null;
  for (let i = -1; i <= 9; i++) for (let r = -5; r <= 6; r++) {
    const x = g.position.x + F.x * i * 0.02 + X.x * r * 0.02 - cx, z = g.position.z + F.z * i * 0.02 + X.z * r * 0.02 - cz; let w = 0;
    for (const [c] of sel) { if (!free(c.x + x, c.z + z)) w += 1; for (const o of own) w += Math.max(0, inWay(o, c.x + x, c.z + z)) * 200; }
    const k = w + Math.hypot(i, r) * 0.02; if (!best || k < best.k) best = { k, x, z };
  }
  /* 두 손: 팔뚝이 오는 쪽으로 손끝을 안으로 돌려(손목이 꺾이지 않게) 더미를 양옆에서 감싼다. d 손끝 쪽, i 손바닥이 보는 쪽, a 닿을 기둥 곁의 자리 */
  const dot = (c, v) => c.x * v.x + c.z * v.z, H2 = {}; let y0 = 0;
  for (const [h, sg] of [['L', -1], ['R', 1]]) {
    const e = elbowOf(s, sg), mx = cx + best.x / 2 - e.x, mz = cz + best.z / 2 - e.z, th = -sg * clamp(-sg * Math.atan2(mx * X.x + mz * X.z, mx * F.x + mz * F.z) * 0.85, 0, 0.6), d = dirOf(s, Math.cos(th), Math.sin(th)), i = dirOf(s, sg * Math.sin(th), -sg * Math.cos(th));
    let c = null; for (const [o] of sel) if (!c || dot(o, i) < dot(c, i)) c = o;
    for (const o of left) if (dot(o, i) < dot(c, i) + R && dot(c, i) - dot(o, i) < 0.075 && Math.abs(dot(o, d) - dot(c, d)) < 0.11) y0 = Math.max(y0, o.top - TOP + 0.002);      // 손이 설 자리에 남겨 둘 칩이 있으면 그 위로
    H2[h] = { d, i, a: V(c.x - i.x * (R + 0.02), 0, c.z - i.z * (R + 0.02)), c: 0 };
  }
  if (y0 > 0.02) return null;                                                    // 높은 기둥이 막고 있으면 이 방법은 쓰지 않는다
  for (const h of ['L', 'R']) H2[h].a.y = TOP + 0.042 + y0;
  const len = Math.hypot(best.x, best.z), sq = 90 * pc, tr = (250 + 560 * len) * pc, dn = 80 * pc; let up = 120 * pc, H0 = 0.02;
  const to = T => {                                                              // 들어 올려 옮기고 내려놓는다
    const e = clamp((T - sq - up * 0.85) / tr, 0, 1), v = e * e * (3 - 2 * e), w = clamp((v - 0.35) / 0.65, 0, 1), a = clamp((T - sq) / up, 0, 1), d = clamp((T - sq - up * 0.85 - tr * 0.72) / (tr * 0.28 + dn), 0, 1);
    const h = H0 * a * a * (3 - 2 * a) * (1 - d * d * (3 - 2 * d));
    for (const o of T1) { o.g.position.set(o.x + best.x * v, lerp(o.y, TOP, w * w * (3 - 2 * w)) + h, o.z + best.z * v); o.g.updateMatrixWorld(); }
    return { v, h };
  };
  const END = () => sq + up * 0.85 + tr + dn;
  const landAll = () => { for (const o of T1.splice(0)) { o.g.position.set(o.x + best.x, TOP, o.z + best.z); o.g.updateMatrixWorld(); Chips.land(o.g, g, { loose: true }); } sfx('chipStack', g.position, { n: 8, vol: 0.6 }); };
  return new Promise(done => run(st, async k => {
    await makeWay(k, b.position.x, b.position.z, 800, true);
    const o = h => ({ grip: 'flat', palm: 'side', dir: H2[h].d, lift: 0.06 }), ms = m.reach * 0.95 * (st.self ? 1.15 : 1);
    await Promise.all([reach(k, 'L', H2.L.a, ms, o('L')), reach(k, 'R', H2.R.a, ms, o('R'))]);
    /* 손바닥이 더미 옆면에 닿는 데까지 모은다 */
    for (const h of ['L', 'R']) { const { i, a } = H2[h]; let g = 0.05; for (const [c] of sel) g = Math.min(g, dot(c, i) - dot(a, i) - R - 0.0005 - Math.max(-0.02, handExtent(f, h, i.x, i.z, c.top, c.x, c.z, R))); H2[h].c = Math.max(0, g); }
    const path = h => (T, out) => {
      const c = clamp(T / sq, 0, 1), q = clamp((T - END()) / (110 * pc), 0, 1), A = H2[h];
      if (h === 'R') {
        if (T >= sq && !T1.length && !far) { for (const [c, i] of sel) { const l = Chips.lift(b, c, i); if (l) T1.push({ g: l, x: l.position.x, y: l.position.y, z: l.position.z }); } let top = TOP; for (const o of Chips.columnsOf(b)) top = Math.max(top, o.top); H0 = Math.max(0.014, top - TOP + 0.005); up = (90 + 900 * H0) * pc; sfx('chipClick', b.position, { vol: 0.6 }); }
        far = Math.max(far, T > sq ? T : 0); if (T1.length && T >= END()) { landAll(); done(); }
      }
      const e = T1.length || T < END() ? to(Math.min(T, END())) : { v: 1, h: 0 };
      out.copy(A.a).addScaledVector(A.i, A.c * c - 0.03 * q); out.x += best.x * e.v; out.z += best.z * e.v; out.y += e.h + 0.02 * q;
      return q < 1;
    };
    const dl = drive(k, 'L', path('L'), 0); dl.catch(() => {});
    gaze(st, g.position, 900);
    await drive(k, 'R', path('R'), 0);
    gaze(st, rival(st), 1200); f.rest('L', home(st, 460)); f.rest('R', home(st, 460));
  }).then(() => {
    if (!T1.length) return settle(b, g);                                   // 다 옮겼거나(남은 것 0), 들기 전에 끊겼다
    const a = far; return animate(Math.max(1, 0.6 * (END() - a)), e => to(a + (END() - a) * e)).then(landAll);
  }).then(done, done));
}
const betOf = p => p.bet + (p.held || 0) + (p.dead || 0) - (p.late || 0) + (p.owed || 0), stackOf = p => p.chips + (p.late || 0) - (p.owed || 0);      // late = 앤티를 먼저 내는 동안 아직 스택에 있는 빅 블라인드      // 베팅 더미에 놓인 칩: 베팅 + 빅 블라인드 앤티
const pushG = u => u * u * (6 - 8 * u + 3 * u * u), pushV = u => 12 * u * (1 - u) * (1 - u);      // Chips 의 밀기 곡선(위치·속도)
function actChips(st, r) {
  const p = st.p, m = st.man, g = p.stackGroup, b = p.betGroup, amount = r.amount || 0, q = quiet() || !allowed(st) || amount < 5;
  betHome(b); betClear(st);
  st.way = [g.position, b.position];
  const plan = chipPlan(g, amount), dist = Math.hypot(b.position.x - g.position.x, b.position.z - g.position.z);
  const flung = r.toss && st.self && plan.n <= Auto.TOSS, kind = flung ? 'grab' : r.allIn && plan.n >= 4 ? 'shove' : plan.n > 36 || r.pay && plan.n >= 4 ? 'push' : 'grab';      // flung = 튕겨서 냈다: 던진다(auto.js)
  const pushy = kind === 'shove' || kind === 'push';
  if (r.type !== 'blind' && !r.pay) notice(st.seat, r.allIn ? st.s.eye : b.position, r.allIn ? 2600 : 1300, r.allIn ? 1.5 : 0.8);      // pay = 올인 쇼다운에서 진 칩을 내놓는다(game.js 의 payHeld): 베팅이 아니다
  let done;
  if (q) {
    /* 몸짓 없이: 한 번에 옮긴다(금액·칩 구성은 아래와 같다) */
    const ms = pushy ? 520 : clamp(300 + dist * 520, 300, 700);
    done = Chips.transfer(g, b, stackOf(p), betOf(p), pushy ? { amount, ms, style: 'push', sound: true } : { amount, ms, sound: true });
    halt(st);
  } else if (kind === 'shove' && Chips.count(g) === plan.n && !Chips.busy(g)) done = shove(st);
  else if (pushy) {
    /* 밀기: 손이 더미 뒤에 닿은 뒤 밀기 시작해, 가장 빠를 때까지 밀고 놓는다. 올인은 두 손 */
    const two = kind === 'shove', reachMs = m.reach * rnd(0.95, 1.1) * (two ? 1.15 : 1), T0 = reachMs + m.beat + 60, ms = (two ? 600 : 520) * Math.sqrt(m.pace);
    const all = Chips.count(g) === plan.n, sh0 = pileShape(g, 0, 0), bx = b.position.x, bz = b.position.z;
    let D = Math.hypot(bx - sh0.x, bz - sh0.z), ux = (bx - sh0.x) / D, uz = (bz - sh0.z) / D;
    const sh = pileShape(g, ux, uz), travel = Chips.count(b) === 0 ? D : D - Math.min(D, Chips.footprint(b) + (all ? sh.rad : Chips.R * 2) + 0.004);
    done = Chips.transfer(g, b, stackOf(p), betOf(p), { amount, delay: T0, ms, style: 'push', sound: false, keep: true });     // keep: 먼저 낸 칩 앞에 멎은 그대로 둔다(칩이 스스로 올라가 쌓이지 않게)
    sfx('chipPush', g.position, { delay: T0, ms }); sfx('chipStack', b.position, { delay: T0 + ms, vol: 0.55 });
    run(st, k => pushScript(k, { two, reachMs, T0, ms, travel: done.travel === undefined ? travel : done.travel, adopt: Chips.count(b) === 0 || !!Chips.keepPush, u: V(ux, 0, uz), c: V(sh.x, TOP, sh.z), back: sh.back }));
  } else {
    /* 낼 만큼 쥐어서 내려놓는다: 칩은 손이 집은 것만 빠지고 손이 놓은 자리에 선다 */
    Chips.expect(g, stackOf(p)); Chips.expect(b, betOf(p));
    gaze(st, Chips.topOf(g), 700);
    const L = Math.random() * 2 * PI, x0 = b.position.x + Math.cos(L) * 0.006, z0 = b.position.z + Math.sin(L) * 0.006;
    done = run(st, async k => {
      const c = hands(k, 'R', m.reach * rnd(0.92, 1.1)); let ok = false; if (!st.self) { overOwn(st, true); if (st.fig.isBusy('L')) st.fig.rest('L', 300); }      // 끊긴 몸짓의 왼손이 카드 곁에 떠 있지 않게
      try {
        if (r.type === 'blind' && ST.length > 5) { const n = ST.length, on = i => { const o = ST[(st.seat + i) % n]; return o && o.busy && Math.hypot(o.s.cards.x - st.s.cards.x, o.s.cards.z - st.s.cards.z) < 0.7; }; for (let t = 0; t < 320 && (on(1) || on(n - 1)); t += 40) await wait(k, 40); const F = dirOf(st.s, 1, 0); await letArm(k, 'R', b.position, F, 0, 800, true); st.lane = armLines(st, 1, b.position, F, 0); }      // 옆 사람과 나란히 블라인드를 낼 때는 한 박자 늦게, 그 팔이 내 길에서 비킨 다음에(먼저 나선 사람이 갈 길을 알려 둔다)
        const spot = () => { gaze(st, b.position, 900); return Object.assign(Chips.freeSpot(b, x0, z0), { base: TOP }); };
        const left = flung ? await Auto.fling(c, g, b, amount, spot, { drive: fn => drive(k, 'R', fn, 0), ob: shoveObst(st, b.position.x, b.position.z), inWay }) : await Grip.move(c, g, b, amount, spot);
        ok = !left;
      } finally { if (r.type === 'blind') st.lane = null; if (!ok) await settle(g, b); }
      gaze(st, rival(st), 1200);
      st.fig.rest('R', home(st, 430)); if (c.fly) await c.fly;
    });
  }
  st.busy++;
  return done.then(() => { st.busy--; st.way = null; homeRest(st, 'R'); });
}
/* 손끝이 더미 뒤 가장자리에 닿게 편 손을 숙여 대고(접점은 그만큼 뒤·위), Chips 의 밀기 곡선대로 같이 나간다 */
const TIP = 0.112, PUSH_PITCH = 0.42, U_REL = 0.37;
async function pushScript(k, o) {
  const st = k.st, f = st.fig, m = st.man, b = st.p.betGroup.position, u = o.u, lat = V(-u.z, 0, u.x);
  const tip = o.c.clone().addScaledVector(u, -(o.back + 0.006)), base = tip.clone().addScaledVector(u, -TIP * Math.cos(PUSH_PITCH)); base.y = TOP + TIP * Math.sin(PUSH_PITCH) + 0.004;
  const R0 = base.clone().addScaledVector(lat, o.two ? 0.047 : 0), L0 = base.clone().addScaledVector(lat, -0.047), go = { grip: 'flat', pitch: PUSH_PITCH, dir: u };
  gaze(st, o.c, o.T0 + 200); if (!st.self) overOwn(st, true);
  if (o.two) f.reach('L', L0, o.reachMs, go);
  await reach(k, 'R', R0, o.reachMs, go);
  const t0 = k.tv - o.T0;                                                    // 칩이 떠날 때까지 남은 시간(음수) — Chips 와 같은 프레임 시계
  const vRel = o.travel * pushV(U_REL) / o.ms, xRel = o.travel * pushG(U_REL), stop = 0.035, tStop = 2 * stop / vRel;
  const path = base0 => (t, out) => {
    if (!o.adopt) {
      /* 이미 낸 칩이 있으면 더미는 그 앞에서 멎는다(그다음 칩이 제자리로 올라가는 것은 Chips 의 일): 손은 멎을 때까지 같이 가서 뗀다 */
      const te = t - o.ms - 90, e = clamp(te / 170, 0, 1);
      out.copy(base0).addScaledVector(u, (t <= 0 ? 0 : o.travel * pushG(Math.min(1, t / o.ms))) - 0.02 * e);
      out.y += 0.018 * e;
      return te < 170;
    }
    const tt = t - o.ms * U_REL;
    const x = t <= 0 ? 0 : tt <= 0 ? o.travel * pushG(t / o.ms) : tt < tStop ? xRel + vRel * tt * (1 - tt / (2 * tStop)) : xRel + stop;
    out.copy(base0).addScaledVector(u, x);
    if (tt > 0) out.y += 0.012 * Math.min(1, tt / tStop);                     // 놓으면서 손을 살짝 든다
    return tt < tStop + 60;
  };
  gaze(st, b, o.T0 + o.ms * 0.5);
  const dl = o.two ? drive(k, 'L', path(L0), t0) : null;
  if (dl) dl.catch(() => {});
  await drive(k, 'R', path(R0), t0);
  gaze(st, rival(st), 1800);
  await wait(k, 200 * m.pace);
  if (o.two) f.rest('L', home(st, 560));
  f.rest('R', home(st, 560));
}
/* 손(손가락 포함)의 가장 낮은 곳이 접점 노드보다 얼마나 아래에 있나(m, 양수 = 아래). 지금 손 자세·방향 그대로 잰다 —
 * 두드릴 때 손마디(또는 세운 손끝)가 펠트에 딱 닿는 높이를 정하는 데 쓴다(자세마다 달라서 어림값으로는 파묻히거나 뜬다) */
const _lv = V(0, 0, 0);
function handDrop(f, hand) {
  const node = f.hand(hand), root = node.parent;
  if (!root) return 0;
  root.updateWorldMatrix(true, true);
  let lo = Infinity;
  root.traverse(o => {
    const g = o.isMesh && o.geometry, pa = g && g.attributes.position;
    if (!pa || o.visible === false) return;
    const e = o.matrixWorld.elements, a = pa.array;
    for (let i = 0; i < a.length; i += 3) { const y = e[1] * a[i] + e[5] * a[i + 1] + e[9] * a[i + 2] + e[13]; if (y < lo) lo = y; }
  });
  node.getWorldPosition(_lv);
  return lo === Infinity ? 0 : _lv.y - lo;
}

/* 손이 접점 노드에서 (dx,dz) 쪽으로 얼마나 나와 있나(m) — 손바닥·손가락이 칩 더미 옆면에 딱 닿는 자리를 정하는 데 쓴다. yMax 보다 높은 곳은 빼고 잰다 */
function handExtent(f, hand, dx, dz, yMax, cx, cz, half) {
  const node = f.hand(hand), root = node.parent;
  if (!root) return 0;
  root.updateWorldMatrix(true, true);
  node.getWorldPosition(_lv);
  let hi = -Infinity;
  root.traverse(o => {
    const g = o.isMesh && o.geometry, pa = g && g.attributes.position;
    if (!pa || o.visible === false) return;
    const e = o.matrixWorld.elements, a = pa.array;
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i], y = a[i + 1], z = a[i + 2];
      if (e[1] * x + e[5] * y + e[9] * z + e[13] > yMax) continue;
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (half && Math.abs((wx - cx) * dz - (wz - cz) * dx) > half) continue;      // 더미 옆에 걸치는 부분만(더미를 지나 뻗은 손끝·손목은 뺀다)
      const d = (wx - _lv.x) * dx + (wz - _lv.z) * dz;
      if (d > hi) hi = d;
    }
  });
  return hi === -Infinity ? 0 : hi;
}

/* ───────────── 체크 ───────────── */
/* 두드릴 자리: 카드 앞 오른쪽. 내 칩이 그 앞에 놓인 자리에서는 칩·카드·베팅을 비켜 가장 가까운 데 */
function knockAt(st) {
  const s = st.s, d = at(s, 0.36, 0.11);
  if (!st.self) {                                                              // 상대: 손목·아래팔이 제 칩 기둥에 걸리면 걸리지 않을 만큼만 카드 앞 가운데로 들인다
    const e = restElbow(s, 1), cs = Chips.columnsOf(st.p.stackGroup).filter(c => c.top - TOP > 0.024), bs = Chips.columnsOf(st.p.betGroup); let b = d, k0 = 9; if (!cs.length) return d;
    for (let i = 0.36; i < 0.42; i += 0.02) for (let r = 0.11; r > 0.02; r -= 0.015) {
      const q = at(s, i, r), l = asLine(q.x, q.z, lerp(q.x, e.x, 0.6), lerp(q.z, e.z, 0.6)); let k = 0.13 - r + i - 0.36; for (const c of cs) k += 6 * Math.max(0, FORE_R + Chips.R + 0.004 - segPt(l, c.x, c.z)); if (st.guard && st.restL) k += 6 * Math.max(0, HAND_R + FORE_R - linePt(l, st.restL));      // 카드에 얹어 둔 왼손도
      for (const c of bs) k += 6 * Math.max(0, 0.085 - Math.hypot(q.x - c.x, q.z - c.z));
      if (k < k0) { k0 = k; b = q; }
    }
    return b;
  }
  const p = Game.players[st.seat], obs = []; for (const g of [p.stackGroup, p.betGroup]) if (g) for (const c of Chips.columnsOf(g)) obs.push([c.x, c.z, 0.082]);
  if (!obs.some(o => Math.hypot(o[0] - d.x, o[1] - d.z) < o[2])) return d;
  for (const m of p.meshes || []) if (m.parent) obs.push([m.position.x, m.position.z, 0.095]);
  let best = d, bk = 9;
  for (let i = 0.3; i <= 0.48; i += 0.02) for (let r = -0.18; r <= 0.3; r += 0.02) {
    const q = at(s, i, r); let k = Math.hypot(i - 0.36, r - 0.11); for (const o of obs) k += 20 * Math.max(0, o[2] - Math.hypot(o[0] - q.x, o[1] - q.z));
    if (k < bk) { bk = k; best = q; }
  }
  return best;
}
function actCheck(st) {
  const m = st.man, s = st.s;
  if (quiet() || !allowed(st)) { halt(st); sfx('check', s.bet); return sleep(260); }
  const spot = knockAt(st), reachMs = m.reach * 0.85, T0 = reachMs + 90; st.way = [spot];
  sfx('check', spot, { delay: T0, vol: m.knockVol });                    // 소리 안의 둘째 노크는 약 145ms 뒤
  notice(st.seat, spot, 900, 0.5);
  run(st, async k => {
    const f = st.fig, grip = m.check === 'tap' ? 'tap' : 'fist', pitch = grip === 'tap' ? 0.5 : 0.42; if (!st.self) { overOwn(st, true); if (f.isBusy('L')) f.rest('L', 300); }      // 하던 몸짓이 끊겨 카드 곁에 떠 있던 왼손은 바로 거둔다
    const HI0 = 0.034, hi = up(spot, HI0);
    gaze(st, spot, 320);
    await reach(k, 'R', hi, reachMs, { grip, pitch, lift: overChips(st, 'R', hi) });
    gaze(st, rival(st), 1000);
    /* 손마디(세운 손끝)가 펠트에 닿는 접점 높이 LO — 그 사이에는 1.6 cm 든다 */
    const LO = handDrop(f, 'R') + 0.0004, MID = LO + 0.016, HI = Math.max(f.handPos('R').y - spot.y, LO + 0.012);
    /* 두 번 두드린다: 손이 탁자에 닿는 때를 소리(T0, T0+145)에 맞춘다 — 몸짓 시계(프레임)로 높이를 직접 준다 */
    const dip = (t, t0, t1, a, b) => a + (b - a) * (0.5 - 0.5 * Math.cos(PI * clamp((t - t0) / (t1 - t0), 0, 1)));
    await drive(k, 'R', (t, out) => {
      const h = t < 0 ? dip(t, -70, 0, HI, LO) : t < 72 ? dip(t, 0, 72, LO, MID) : t < 145 ? dip(t, 72, 145, MID, LO) : dip(t, 145, 240, LO, LO + 0.02);
      out.copy(spot); out.y += h;
      return t < 240;
    }, k.tv - T0);
    f.rest('R', home(st, 420));
  });
  st.busy++;
  return sleep(T0 + 230).then(() => { st.busy--; st.way = null; });
}

/* 던져서 내놓을 자리: 딜러 손이 닿는 펠트 위의 빈 데. 날아가는 길은 공중이라 내려앉을 자리만 비면 된다 → FOLD_AT 꼴 [안쪽, 옆, 도는 각, null, 1(던짐)]. 없으면 null */
const REACH = [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]], inReach = (x, z) => REACH.every(r => Dealer.canReach(x + r[0], z + r[1]));      // 딜러 손이 넉넉히 닿는 데
function tossPlan(st, ms) {
  if (!window.Dealer || !Dealer.canReach || !ms.length) return null;
  const s = st.s, seat = st.seat, c = midOf(ms), ob = shoveObst(st, 0, -0.12, true, ms); let best = null;
  for (const loose of [0, 1]) {                                              // 넉넉한 자리가 없으면 빠듯한 자리라도(손끝이 겨우 닿고 무엇에 바짝 붙는 데)
    for (let z = -0.3; z <= 0.1; z += 0.03) for (let x = -0.62; x <= 0.621; x += 0.04) {
      const D = Math.hypot(x - c.x, z - c.z); if (D < 0.2 || !P3D.onFelt(x, z, 0.05) || Math.abs(x) < 0.4 && Math.abs(z) < 0.17) continue;      // 보드가 깔릴 가운데는 비워 둔다
      const k = D * 0.55 + Math.hypot(x, z + 0.24) * 0.3 + rnd(0, 0.08); if (best && k >= best.k || !(loose ? Dealer.canReach(x, z) : inReach(x, z))) continue;
      const F = [-((x - s.edge.x) * s.normal.x + (z - s.edge.z) * s.normal.z), (x - s.edge.x) * s.tan.x + (z - s.edge.z) * s.tan.z, rnd(-0.2, 1.2), null, 1];
      if (cardsHit(ob, ms.map((_, i) => { const q = foldPose(seat, i, F); return [q.x, q.z, q.ry]; }), loose ? 0.003 : 0.012) > 0) continue;
      best = { k, F };
    }
    if (best) break;
  }
  return best && best.F;
}

/* ───────────── 폴드 · 머크 ───────────── */
/* 편 손을 카드에 얹고 앞으로 밀다가 놓는다 — 카드는 손 밑에서 같이 가다가 그 속도로 미끄러져 foldPose 에 선다 */
function actFold(st, soft) {
  const p = st.p, s = st.s, m = st.man, q = quiet() || !allowed(st), cards = (p.meshes || []).filter(valid);
  halt(st, true); st.way = [s.cards];
  /* 한 번에 딜러 손이 닿는 데까지 내놓는다: 밀어서 닿으면 밀고(가끔은 던지고), 밀어서는 못 닿는 자리(먼 자리, 앞이 칩으로 막힌 자리)면 딜러 앞으로 던진다 */
  const slide = foldPlan(st, cards), sp = at(s, slide[0], slide[1]), near = !window.Dealer || !Dealer.canReach || inReach(sp.x, sp.z);
  const toss = !q && cards.length && (!near || chance(soft ? 0.2 : 0.4)) ? tossPlan(st, cards) : null;
  const jobs = []; FOLD_AT[p.seat] = toss || slide;
  cards.forEach((mesh, i) => { Cards.setBend(mesh, null); const j = cardJob(st, mesh, foldPose(p.seat, i)); j.from = mesh.position.clone(); jobs.push(j); });
  notice(st.seat, s.cards, 800, 0.4);
  if (q || !jobs.length) {
    halt(st); if (clearGuard(st) && !quiet()) st.fig.rest('L', 300);
    if (quiet()) jobs.forEach(finish);                                        // 몸짓 없이: 바로 제자리(빨리 감기) 또는 스스로 미끄러져 간다(내 팔을 못 쓸 때)
    else sfx('fold', s.cards, { ms: 300, vol: soft ? 0.45 : 1 });
  } else run(st, async k => {
    for (const j of jobs) j.k = k;
    const f = st.fig, t = jobs[0].dest, t1 = (jobs[1] || jobs[0]).dest;
    const tx = (t.x + t1.x) / 2 - s.cards.x, tz = (t.z + t1.z) / 2 - s.cards.z, D = Math.hypot(tx, tz), d = V(tx / D, 0, tz / D), on = up(s.cards, 0.004);
    if (toss) {
      /* 던진다: 두 장을 겹쳐 집어 살짝 뒤로 당겼다가 손목으로 튕긴다. 카드는 낮게 돌며 날아가 딜러 앞에 내려앉아 조금 미끄러진다 */
      const hand = freeHand(st, st.guard ? 'L' : 'R', on, d, 0.12), dir = handDir(st, hand, on, d), sg = chance(0.5) ? 1 : -1, top = D > 0.42 ? 0.085 : 0.06, fly = clamp(330 + D * 520, 430, 780);
      if (st.guard && hand === 'R') { clearGuard(st); f.rest('L', 260); } else if (!st.self) { const o = hand === 'R' ? 'L' : 'R'; if (f.isBusy(o)) f.rest(o, 260); }
      gaze(st, on, m.reach + 200); if (!st.self) overOwn(st, true);
      await reach(k, hand, on, m.reach * 0.85, { grip: 'pinch', dir, lift: overChips(st, hand, on) });
      for (const j of jobs) { grab(j, k, hand); gather(j, s.cards, 0.25, 90); }
      sfx('cardSlide', s.cards, { ms: 90, vol: 0.3 });
      await reach(k, hand, up(on, 0.03).addScaledVector(d, -0.035), 130, { grip: 'pinch', dir, lift: 0 });
      gaze(st, V((t.x + t1.x) / 2, TOP, (t.z + t1.z) / 2), 700);
      const go = f.reach(hand, up(on, 0.075).addScaledVector(d, 0.12), 125, { grip: 'pinch', dir, lift: 0 });
      await wait(k, 70);                                                      // 손이 가장 빠를 때 놓는다
      sfx('cardWhip', s.cards, { ms: fly * 0.7, vol: 0.5 });
      jobs.forEach((j, i) => release(j, { maxT: fly + i * 40, spin: sg * (D > 0.45 ? 1 : 0), hop: [0.055 + 0.02 * i, top], snd: ['cardSlap', 0.45] }));
      f.grip(hand, 'open', 100);
      await go; if (!live(k)) throw CANCEL;
      await wait(k, 150);
      clearGuard(st);
      gaze(st, rival(st), 900);
      f.rest('L', 460 * m.pace); f.rest('R', 460 * m.pace);
      return;
    }
    /* 밀어 주는 거리와 빠르기: 놓인 뒤 남은 거리를 펠트 마찰(약 1.8 m/s²)로 서는 속도로 */
    const over = FOLD_AT[p.seat][3], push = Math.min(soft ? 0.085 : 0.07, D * 0.5), rem = D - push * 0.6, v = Math.sqrt(3.6 * rem), ms = 1875 * push / v;
    const hand = freeHand(st, st.guard ? 'L' : 'R', on, d, push), dir = handDir(st, hand, on, d);
    if (st.guard && hand === 'R') { clearGuard(st); f.rest('L', 260); } else if (!st.self) { const o = hand === 'R' ? 'L' : 'R'; if (f.isBusy(o)) f.rest(o, 260); }
    gaze(st, on, m.reach + ms + 150); if (!st.self) overOwn(st, true);
    await reach(k, hand, on, m.reach * (soft ? 1.1 : 0.9), { grip: 'flat', dir });
    await wait(k, soft ? 90 : 40);
    for (const j of jobs) grab(j, k, hand);
    if (over && over[1]) await reach(k, hand, up(on, over[1] + 0.014), 130, { grip: 'flat', dir, lift: 0 });      // 바로 앞에 칩이 있을 수 있다: 먼저 살짝 들고 민다
    sfx('fold', s.cards, { ms: ms * 0.6 + 2000 * rem / v, vol: soft ? 0.45 : 1 });
    const go = f.reach(hand, up(on, over ? 0.048 : 0).addScaledVector(d, push), ms, { grip: 'flat', dir, lift: 0 });
    await wait(k, ms * 0.56);                                                 // 손이 가장 빠를 때 놓는다
    jobs.forEach(j => release(j, { maxT: 900, hop: over && [Math.hypot(j.dest.x - j.from.x, j.dest.z - j.from.z) * (1 - over[0]), over[1]] }));
    f.grip(hand, 'open', 120);
    await go; if (!live(k)) throw CANCEL;
    await wait(k, soft ? 220 : 140);
    clearGuard(st);
    gaze(st, rival(st), 900);
    f.rest('L', 460 * m.pace); f.rest('R', 460 * m.pace);
  });
  st.busy++;
  return Promise.all(jobs.map(j => j.done)).then(() => { st.busy--; st.way = null; });
}

/* 딜러 버튼을 (x0, z0) → (x1, z1) 로 옮길 때 쓸 손(밀어 줄 때는 왼손, take = 받아 올 때는 오른손: 버튼은 늘 왼쪽 사람에게 간다)과 그 손끝이 닿는 구간 a ~ e(m). 할 수 없으면 null */
function buttonArm(p, x0, z0, x1, z1, take) {
  const st = ST[p.seat]; if (!st || quiet() || !allowed(st)) return null;
  const D = Math.hypot(x1 - x0, z1 - z0) || 1, u = V((x1 - x0) / D, 0, (z1 - z0) / D), h0 = take ? st.self && (x1 - st.s.edge.x) * st.s.tan.x + (z1 - st.s.edge.z) * st.s.tan.z < -0.03 ? 'L' : 'R' : freeHand(st, 'L', V(x0, TOP, z0), u, 0.1);      // 내 왼쪽에 놓을 버튼은 왼손이 받는다(오른팔이 몸 앞을 가로질러 접히지 않게)
  const span = hand => {
    const sh = at(st.s, -0.12, hand === 'L' ? -0.18 : 0.18); let a = -1, e = -1;
    for (let d = 0; d <= D + 0.019; d += 0.02) {
      const c = Math.min(d, D), x = x0 + u.x * c, z = z0 + u.z * c, l = Math.hypot(x - sh.x, z - sh.z) || 1, k = (l - (take ? -0.03 : 0.055)) / l;      // 미는 손은 접점이 손끝(버튼 위)에서 8.5 cm 뒤다. 팔을 끝까지 펴지 않게 3 cm 는 남긴다
      if (st.fig.reachable(hand, V(sh.x + (x - sh.x) * k, TOP + 0.03, sh.z + (z - sh.z) * k))) { if (a < 0) a = c; e = c; } else if (a >= 0) break;
    }
    return a < 0 || take && e < D - 0.03 ? null : { hand, a, e };
  };
  return span(h0) || (take ? span(h0 === 'L' ? 'R' : 'L') : null);
}
const FTIP = 0.085, onTip = (st, hand, x, z, u) => { const v = V(x, TOP + Chips.BUTTON_H + 0.003, z), dir = handDir(st, hand, v, u); v.addScaledVector(dir, -FTIP); v.o = { grip: 'flat', pitch: 0.16, dir }; return v; };      // 손끝을 버튼에 얹는 손의 접점과 방향
/* 딜러 버튼 b(자리)를 손끝으로 밀어 보낸다. u 방향으로 push 만큼 ms 동안 따라가고 손을 거둔다.
 * 손끝이 닿는 순간 true 로 끝난다(그때부터 버튼은 부른 쪽이 같은 곡선으로 옮긴다). 할 수 없으면 false */
function passButton(p, b, u, push, ms, hand) {
  const st = ST[p.seat]; if (!st || quiet() || !allowed(st)) return Promise.resolve(false);
  const on = onTip(st, hand, b.x, b.z, u), end = onTip(st, hand, b.x + u.x * push, b.z + u.z * push, u);
  return new Promise(ok => run(st, async k => {
    gaze(st, b, 900); overOwn(st, true);
    await reach(k, hand, on, 320, Object.assign({ lift: 0.035 }, on.o)); ok(true);
    await reach(k, hand, end, ms, Object.assign({ lift: 0 }, end.o));
    await wait(k, 60); st.fig.rest(hand, 420);
  }).then(() => ok(false)));
}
/* 집어 든 버튼이 m 에서 b 로 가며 넘어야 할 높이: 제 칩뿐 아니라 옆 사람이 길목에 쌓아 둔 기둥까지 */
function clearAll(m, b) {
  let need = 0;
  for (const st of ST) if (st && st.p && !st.gone) for (const g of [st.p.stackGroup, st.p.betGroup]) if (g && g.visible && g.userData.amount) for (const c of Chips.columnsOf(g)) for (let u = 0.08; u < 0.95; u += 0.06) {
    if (Math.hypot(c.x - lerp(m.x, b.x, u), c.z - lerp(m.z, b.z, u)) < Chips.BUTTON_R + Chips.R + 0.004) need = Math.max(need, (c.top + 0.006 - TOP) / Math.max(0.45, Math.sin(PI * u)));
  }
  return Math.min(need, 0.13);
}
/* 밀려오는 버튼을 받는다: 손을 m 위에 마중 내놓았다가 버튼이 오면(when) 엄지·검지로 집어, 제 칩을 넘어 제 자리 b 에 ms 동안 옮겨 놓는다.
 * 집는 순간 드는 높이로 끝난다(그때부터 버튼은 부른 쪽이 같은 곡선으로 옮긴다). 할 수 없으면 0 */
function takeButton(p, m, b, ms, hand, when) {
  const st = ST[p.seat]; if (!st || quiet() || !allowed(st)) return Promise.resolve(0);
  const D = Math.hypot(b.x - m.x, b.z - m.z) || 1, u = V((m.x - b.x) / D, 0, (m.z - b.z) / D), y = Chips.BUTTON_H * 0.6, on = V(m.x, TOP + y, m.z), end = V(b.x, TOP + y, b.z), hi = up(on, 0.028), o = v => ({ grip: 'pinch', dir: handDir(st, hand, v, u) });
  return new Promise(ok => run(st, async k => {
    gaze(st, on, 900); overOwn(st, true);      // 제 칩 너머로 뻗는 팔뚝이 기둥에 묻히지 않게
    await reach(k, hand, hi, 340, Object.assign({ lift: overChips(st, hand, hi) }, o(on)));
    await when; if (!live(k)) throw CANCEL;
    await reach(k, hand, on, 70, Object.assign({ lift: 0 }, o(on)));
    const lift = Math.max(0.018, overChips(st, hand, end) || 0, clearAll(m, b)); ok(lift);
    await reach(k, hand, end, ms, Object.assign({ lift }, o(end)));
    await wait(k, 50); st.fig.rest(hand, 420);
  }).then(() => ok(0)));
}
const midOf = cards => { const c = V(0, TOP, 0); for (const m of cards) { c.x += m.position.x / cards.length; c.z += m.position.z / cards.length; } return c; };
/* 제 패를 딜러 쪽 어디로 밀까: 가장 조금 밀어도 딜러 손이 닿고, 가는 길에 칩·버튼·남의 카드를 지나지 않는 자리. pots = 곧 놓일 팟들 [[x, z, 반지름], …](지금 가운데 있는 팟 대신 거기 있다고 본다) */
function wayIn(st, cards, c, min, snug, pots) {
  let ob = shoveObst(st, c.x, c.z, true, cards); if (pots) { const P = Dealer.potGroup, r = Chips.footprint(P) + 0.004; ob = ob.filter(o => o[2] !== Chips.R || Math.hypot(o[0] - P.position.x, o[1] - P.position.z) > r); for (const q of pots) ob.push(Object.assign(q.slice(), { h: 1 })); }
  const from = cards.map(cardAt), to = Math.atan2(-0.2 - c.z, -c.x); let best = null; for (const o of ob) o.b = cardsHit([o], from, 0.007);
  for (const A of [8, 14]) for (let a = -A; a <= A && !(A > 8 && best && best.bad < 0.02); a++) if (A === 8 || Math.abs(a) > 8) for (let d = min || 0.06; d <= 0.6; d += 0.03) {      // 앞이 막혔으면 더 비스듬한 길도 본다
    const dx = Math.cos(to + a * 0.1), dz = Math.sin(to + a * 0.1), x = c.x + dx * d, z = c.z + dz * d;
    if (!Dealer.canReach(x, z)) continue;
    let bad = !snug && Math.abs(x) < 0.37 && z < 0.16 && z > -0.16 && ((Game.boardCards && Game.boardCards.length) || Dealer.boardOn) ? 1 : 0;
    { const cs = from.map(q => [q[0] + dx * (d + 0.02), q[1] + dz * (d + 0.02), q[2], q[3]]); bad += (cardsHit(ob, cs, 0.004) + cardsWay(ob, from, cs)) * 20; if (cs.some(q => !P3D.onFelt(q[0], q[1], 0.03))) bad += 5; }      // 펠트 밖(나무 테두리·레일)으로는 밀지 않는다
    const cost = d + Math.abs(a) * 0.02 + bad;
    if (!best || cost < best.cost) best = { cost, bad, d: d + 0.02, u: V(dx, 0, dz) };
    break;
  }
  return best;
}
/* 깔아 둔 패를 팟들이 놓인 뒤에도 딜러 쪽으로 밀어 내놓을 수 있나(dealer.js 가 팟을 밀기 전에 묻는다). 내 패가 아니면 딜러 손이 닿기만 하면 된다 */
function canGive(p, pots) {
  const st = ST[p.seat], cs = p.mucked ? [] : (p.meshes || []).filter(valid); if (!st || !cs.length || P3D.laneOf(p.seat) || quiet() || !allowed(st)) return true;
  const c = midOf(cs), near = Dealer.canReach(c.x, c.z); if (!st.self && near) return true;
  return (near ? [[0.1, false], [0.03, true]] : [[0, false]]).some(([min, snug]) => { const b = wayIn(st, cs, c, min, snug, pots); return b && b.bad <= (st.self ? 0.3 : 0.06); });      // 나눠 주는 팟은 어림한 것보다 넓게 퍼지기도 한다: 남의 길은 빠듯하면 막힌 것으로 본다
}
/* 딜러 손이 닿지 않는 자리의 내 카드들을 딜러 쪽으로 밀어 준다 → 카드가 멎으면 끝나는 Promise. 밀 수 없으면 null */
function pushIn(p, cards, min, soft, snug, way) {                            // soft: 바닥 카드나 칩을 건드릴 것 같으면 밀지 않는다(null). snug: 바닥 카드에 닿지만 않으면 그 바로 앞까지 민다. way: 갈 길과 손을 부른 쪽이 정했다 { u, d, bad, h }
  const st = ST[p.seat]; cards = cards.filter(valid);
  if (!st || quiet() || !allowed(st) || !cards.length || !window.Dealer || !Dealer.canReach) return null;
  const s = st.s, c = midOf(cards), best = way || wayIn(st, cards, c, min, snug);
  if (!best || (soft && best.bad > 0.3)) return null;
  halt(st, true); clearGuard(st);
  const u = best.u, D = best.d, _e = new T.Euler(0, 0, 0, 'YXZ');
  const jobs = cards.map((m, i) => { _e.setFromQuaternion(m.quaternion, 'YXZ'); return cardJob(st, m, { x: m.position.x + u.x * D, y: TOP + 0.0012 + i * 0.0008, z: m.position.z + u.z * D, rx: _e.x, ry: _e.y, s: m.scale.x }); });
  /* 어느 손으로: 카드가 있는 쪽 손. 내 패가 가운데면 방금 받은 칩 더미의 반대쪽 손(팔이 더미 위로 지나가지 않고, 다른 손은 곧바로 더미로 갈 수 있다) */
  let lat = (c.x - s.edge.x) * s.tan.x + (c.z - s.edge.z) * s.tan.z; if (st.self && Math.abs(lat) < 0.06) { const g = p.stackGroup.position; for (const q of Chips.columnsOf(p.stackGroup)) if (q.loose) lat -= (q.x - g.x) * s.tan.x + (q.z - g.z) * s.tan.z; }
  const on = up(c, 0.006), hand = best.h || freeHand(st, lat > 0 ? 'R' : 'L', on, u, Math.min(0.12, D * 0.6)), dir = handDir(st, hand, on, u);
  run(st, async k => {
    for (const j of jobs) j.k = k;
    const push = Math.min(0.12, D * 0.6), v = Math.sqrt(3.6 * (D - push * 0.6)), ms = 1875 * push / v, lane = st.lane = !st.self && seats.length > 5 ? armLines(st, hand === 'L' ? -1 : 1, on, dir, push) : null;
    try {
      { const o = hand === 'R' ? 'L' : 'R'; if (st.fig.isBusy(o)) st.fig.rest(o, 380); }      // 방금 패를 깐 손은 거둔다(두 팔이 엇갈리지 않게)
      if (lane) await letArm(k, hand, on, dir, push, 1000);                   // 딴 칩을 옮기는 옆 사람(나)의 팔이 지나간 다음에 민다
      gaze(st, on, 900); if (!st.self) overOwn(st, true);
      await reach(k, hand, on, 330, { grip: 'flat', dir, lift: overChips(st, hand, on) });      // 제 칩 기둥 위로 넘어간다
      for (const j of jobs) grab(j, k, hand);
      sfx('cardSlide', c, { vol: 0.6 });
      const go = st.fig.reach(hand, on.clone().addScaledVector(u, push), ms, { grip: 'flat', dir, lift: 0 });
      await wait(k, ms * 0.56);
      jobs.forEach(j => release(j, { maxT: 700 }));
      await go; if (!live(k)) throw CANCEL;
      await wait(k, 120);
      st.fig.rest(hand, 420);
    } finally { if (st.lane === lane) st.lane = null; }
  });
  st.give = jobs; const all = Promise.all(jobs.map(j => j.done)); all.then(() => { if (st.give === jobs) st.give = null; });      // 이웃이 같은 때 제 패를 밀며 비켜 갈 자리
  return all;
}

/* 올인 쇼다운에서 졌다: 보드 옆에 깔아 둔 제 패를 제 손으로 집어 그 자리에 엎어 놓는다(카드가 혼자 날아가지 않는다). 몸짓 없이 하는 때에는 null */
function turnDown(p, cards) {
  const st = ST[p.seat]; cards = cards.filter(valid);
  if (!st || quiet() || !allowed(st) || !cards.length) return null;
  const s = st.s, c = midOf(cards); let ux = c.x - s.edge.x, uz = c.z - s.edge.z; const L = Math.hypot(ux, uz) || 1, u = V(ux / L, 0, uz / L);
  halt(st, true); clearGuard(st);
  const _e = new T.Euler(0, 0, 0, 'YXZ');
  const jobs = cards.map((m, i) => { _e.setFromQuaternion(m.quaternion, 'YXZ'); return cardJob(st, m, { x: m.position.x - u.x * 0.012, y: TOP + 0.0012 + i * 0.0008, z: m.position.z - u.z * 0.012, rx: PI / 2, ry: _e.y, s: m.scale.x }); });
  const lat = (c.x - s.edge.x) * s.tan.x + (c.z - s.edge.z) * s.tan.z, on = up(c, 0.006), hand = freeHand(st, lat > 0 ? 'R' : 'L', on, u, 0.02), dir = handDir(st, hand, on, u);
  run(st, async k => {
    for (const j of jobs) j.k = k;
    { const o = hand === 'R' ? 'L' : 'R'; if (st.fig.isBusy(o)) st.fig.rest(o, 380); }
    gaze(st, on, 800); if (!st.self) overOwn(st, true);
    await reach(k, hand, on, 300, { grip: 'flat', dir, lift: overChips(st, hand, on) });
    for (const j of jobs) grab(j, k, hand);
    sfx('cardSlide', c, { vol: 0.5 });
    const go = st.fig.reach(hand, on.clone().addScaledVector(u, -0.03).setY(on.y + 0.03), 150, { grip: 'flat', dir, lift: 0 });
    await wait(k, 110);
    jobs.forEach(j => release(j, { maxT: 230 }));
    await go; if (!live(k)) throw CANCEL;
    await wait(k, 90);
    st.fig.rest(hand, 400);
  });
  return Promise.all(jobs.map(j => j.done));
}

/* 팟을 받았다(내 자리): 깔아 둔 패부터 딜러 쪽으로 밀어 내놓고 그 손으로 곧장 딴 칩을 쓸어 온다. 남의 패가 다 걷히기를 기다리지 않는다(resume) */
function takePot(p) {
  const st = ST[p.seat]; if (!st || !st.self || quiet()) return;
  const cs = p.mucked ? [] : (p.meshes || []).filter(m => valid(m) && !(window.Dealer && Dealer.holds && Dealer.holds(m))); let x = 0, z = 0; for (const m of cs) { x += m.position.x / cs.length; z += m.position.z / cs.length; }
  const go = !cs.length || P3D.laneOf(p.seat) ? null : window.Dealer && Dealer.canReach && Dealer.canReach(x, z) ? pushIn(p, cs, 0.1, true) || pushIn(p, cs, 0.03, true, true) : pushIn(p, cs);
  st.put = cs; st.gave = go || true; st.tidyT = 0; if (go) go.then(() => { if (st.gave === go) st.gave = true; });
}

/* ───────────── 패를 깐다 ───────────── */
/* 까는 방식: lift 드는 높이 · turn 'lift'(들면서 다 뒤집는다)|'throw'(던지면서 뒤집는다) · v 놓는 속도(m/s) · len 던지는 팔 길이
 * pre 카드에 손을 얹고 뜸 들이는 시간 · up 드는 시간 · spin 더 도는 바퀴 · snap 닿는 소리 세기 */
const SHOW = {
  neat:  { lift: 0.062, turn: 'lift',  v: 0.74, len: 0.135, pre: 70,  up: 300, spin: 0, snap: 0.3 },      // 민준: 손안에서 뒤집어 가지런히 내민다
  toss:  { lift: 0.072, turn: 'throw', v: 0.9,  len: 0.15,  pre: 60,  up: 230, spin: 0, snap: 0.45 },     // 서연: 집어서 툭 던진다
  flick: { lift: 0.05,  turn: 'throw', v: 1.2,  len: 0.15,  pre: 30,  up: 150, spin: 1, snap: 0.6 },      // 도윤: 손목으로 휙
  slow:  { lift: 0.055, turn: 'lift',  v: 0.66, len: 0.12,  pre: 150, up: 360, spin: 0, snap: 0.25 },     // 하은: 천천히 뒤집어 조용히 민다
  slam:  { lift: 0.115, turn: 'throw', v: 1.3,  len: 0.16,  pre: 40,  up: 210, spin: 0, snap: 1 },        // 센 패: 들어 올렸다 탁 내리친다
  self:  { lift: 0.078, turn: 'lift',  v: 1,    len: 0.13,  pre: 30,  up: 230, spin: 0, snap: 0.5 },      // 나: 누르자마자. 놓일 자리까지 밀고 간다(len 은 안 씀)
};
const SHOW_OF = { tag: 'neat', station: 'toss', lag: 'flick', nit: 'slow', self: 'self' };
/* 내 패가 얼마나 센가(깔 때의 기세): 보드가 있으면 족보, 없으면 시작 패 */
function monster(p) {
  const H = window.Game && Game.hand;
  if (!H || !p.cards || p.cards.length < 2 || !window.Engine) return false;
  try {
    if (H.board && H.board.length >= 3) return Engine.category(Engine.evalHand(p.cards.concat(H.board))) >= 5;
    return Engine.prePct(p.cards[0], p.cards[1]) < 0.02;
  } catch (e) { return false; }
}
function showCards(p, opt) {
  const st = ST[p.seat], s = seats[p.seat];
  if (!st) return Promise.resolve();
  opt = opt || {};
  const m = st.man, q = quiet() || !allowed(st), H = window.Game && Game.hand, L = P3D.laneOf && P3D.laneOf(p.seat);      // L = 올인 쇼다운: 보드 옆 줄로 날린다
  const tense = L ? false : opt.tense !== undefined ? !!opt.tense : !!(opt.allin || opt.allIn || opt.runout || opt.suspense || (H && H.board && H.board.length < 5));
  halt(st, true);
  if (clearGuard(st) && !q) st.fig.rest('L', 300);                           // 카드에 얹어 둔 손부터 치운다
  if (st.self) overOwn(st, true);
  st.shift = !L && P3D.showPose && window.Dealer && Dealer.button ? showShift(st) : null;
  const jobs = [], ob = L && !q ? shoveObst(st, L.x, L.z, true).filter(o => o.h > 0 && o.h < 0.075) : null;      // ob = 던진 패가 스칠 만한 낮은 것(딜러 버튼·칩 기둥·내 폰)
  let mess = null; if (ob) for (let n = 0; n < 12 && !mess; n++) {              // 삐뚤게 멎을 자리: 딜러 버튼이나 칩에 걸치지 않게 고른다
    const w = 1 - n / 12, c5 = () => 0.5 + rnd(-0.5, 0.5) * w, r = { a: (chance(0.5) ? 1 : -1) * rnd(0.05, 0.2) * w, x: rnd(0, 1) * w - 0.04 * n, z: c5(), u: [c5(), c5()], v: [c5(), c5()], w: [c5(), c5()] };      // 고를수록 덜 삐뚤게, 아주 조금 보드 쪽으로
    const cs = [0, 1].map(i => tossPose(shownPose(p.seat, i), L, i, r)); if (n > 10 || !ob.some(o => cs.some(c => cardHit([c.x, c.z, c.ry, c.s], o, 0.003) > 0))) mess = r;
  }
  (p.meshes || []).forEach((mesh, i) => {
    if (!valid(mesh)) return;
    Cards.setBend(mesh, null);
    if (Cards.setJumbo) Cards.setJumbo(mesh, true);                           // 아직 엎어져 있을 때 앞면 그림을 바꿔 둔다(바뀌는 것이 보이지 않는다)
    jobs.push(cardJob(st, mesh, mess ? tossPose(shownPose(p.seat, i), L, i, mess) : shownPose(p.seat, i)));
  });
  const mid = shownPose(p.seat, 0), mid1 = shownPose(p.seat, 1), C = V((mid.x + mid1.x) / 2, TOP, (mid.z + mid1.z) / 2);
  notice(st.seat, C, 2400, 1.2);
  if (tense || L) setRunout(st, true);
  if (q || !jobs.length) {
    halt(st);
    if (quiet()) jobs.forEach(finish); else sfx('cardFlip', C, { ms: 300 });
    return Promise.all(jobs.map(j => j.done));
  }
  const name = opt.style && SHOW[opt.style] ? opt.style : st.self ? 'self' : monster(p) && m.id !== 'nit' ? 'slam' : SHOW_OF[m.id] || 'toss', S = L ? Object.assign({}, SHOW[name], { v: Math.max(1.3, SHOW[name].v * 1.15), len: 0.15, lift: Math.max(0.062, SHOW[name].lift), up: Math.min(230, SHOW[name].up), pre: Math.min(50, SHOW[name].pre) }) : SHOW[name], put = st.self && !L;      // put = 내 패를 놓일 자리까지 밀어 놓는다(보드 옆으로는 나도 던진다)
  run(st, async k => {
    for (const j of jobs) j.k = k;
    const f = st.fig, hand = 'R', pc = Math.sqrt(m.pace);
    const shift = stackShift(p);                                              // 칩 더미가 바짝 붙은 자리: 뒤집기 전에 옆으로 끌어 놓는다
    const from = at(s.cf, 0.25, -shift);
    /* 던지는 방향: 카드 자리 → 깔릴 자리. 내 손은 옆으로 뉘어 얹어야 뒤집힌 카드가 내 쪽으로 똑바로 선다 */
    const D = Math.hypot(C.x - from.x, C.z - from.z), d = V((C.x - from.x) / D, 0, (C.z - from.z) / D);
    const fd = st.self ? dirOf(s, 0.5, -0.87) : d, on = up(s.cards, 0.004);
    const len = put ? D : Math.min(S.len, D * 0.8), v = S.v * (tense ? 0.94 : 1), rt = m.reach * (tense ? 1.05 : L ? 0.8 : 0.9);
    const lag = rnd(0, 160) * (L ? 0.3 : st.self ? 0.2 : tense ? 0 : 1);
    if (lag > 20) await wait(k, lag);                                         // 여럿이 한꺼번에 깔 때 조금씩 어긋나게
    /* 뜸(올인): 카드에 손을 얹으며 상대를 한 번 보고, 눈을 내려 깐다. 한 사람씩 차례로 까니 손이 멎어 있는 시간은 짧게 */
    if (tense && !st.self) gaze(st, rival(st), rt + 130 * pc); else gaze(st, on, 2000);
    await reach(k, hand, on, rt, { grip: 'flat', dir: fd, lift: overChips(st, hand, on) });
    if (tense && !st.self) { await wait(k, 130 * pc); gaze(st, on, 1500); }
    await wait(k, S.pre * pc * (tense ? 0.7 : 1));
    /* 두 장을 겹쳐 모은다. 내 손은 몸 바로 앞에서 집으므로 곧장 앞을 보고 집으면 손목이 크게 꺾인다: 모으면서 왼쪽으로 돌려(skew) 비스듬히 집고, 내밀면서 바로 세운다 */
    const skew = st.self ? 0.45 : 0, tw = skew + wrapPi(s.heading - s.cardH);      // 카드는 레일과 나란히 놓여 있다: 앞을 보는 손에 맞춰 그만큼 더 돌린다
    /* 옆으로 뒤집으면 카드의 위쪽은 그대로다: 내 쪽에서 거꾸로 엎어져 있던 카드는 (뒷면은 위아래가 같으니) 집기 전에 바로 돌려 둔다. 안 그러면 앞면이 거꾸로 나왔다가 놓이면서 반 바퀴 돈다 */
    if (st.self) for (const j of jobs) { _v.set(0, 1, 0).applyQuaternion(j.mesh.quaternion); _w.set(0, 1, 0).applyQuaternion(j.qf); if (_v.x * _w.x + _v.z * _w.z < 0) j.mesh.quaternion.multiply(Q_HALF); }
    for (const j of jobs) { grab(j, k, hand); gather(j, s.cards, 0.12, 130); if (Math.abs(tw) > 0.02) { j.lq0 = j.lq.clone(); j.lq1 = j.node.getWorldQuaternion(new T.Quaternion()).invert().multiply(_q3.setFromAxisAngle(Y_UP, tw)).multiply(j.mesh.quaternion); } }
    sfx('cardSlide', s.cards, { ms: 130, vol: 0.35 });
    await wait(k, 140);
    /* 뒤집는 자리에서 왼손을 비킨다. 내 왼손은 더 멀리: 옆자리에서는 뒤집고 물러나는 오른손 손가락이 왼손을 파고들었다 */
    if (st.self) { const L = f.handPos('L'), far = seats.length > 5 ? -0.3 : -0.36; if (shift || (L.x - s.edge.x) * s.tan.x + (L.z - s.edge.z) * s.tan.z > far + 0.04) f.reach('L', at(s, 0.09, far, 0.012), 200, { grip: 'relaxed' }); }
    else f.reach('L', shift ? at(s, 0.15, -0.215, 0.012) : at(s, 0.1, -0.15, 0.012), 200, { grip: 'relaxed' });
    if (shift) await reach(k, hand, up(from, 0.004), 150 + 1600 * shift, { grip: 'flat', dir: fd, lift: 0 });
    /* 가까운 끝을 집는다: 손을 뒤로 물려 엄지를 카드 밑으로 밀어 넣는다(그만큼 가까운 끝이 들린다) */
    /* 손은 늘 앞을 본다(fc): 카드를 옆으로 끌어 놓은 자리(shift)에서는 깔릴 데가 옆이나 뒤라, 그쪽을 보면 손목이 휙 뒤집힌다 */
    const PIT = 0.2, UP = 3.02, E = edgeOf(st, hand), hm = f._dbg.arms[hand].hand.m, fw = Math.atan2(-s.normal.x, -s.normal.z), dy = Math.atan2(d.x, d.z) - fw, yaw = fw + clamp(Math.atan2(Math.sin(dy), Math.cos(dy)), st.self ? -0.6 : -1, st.self ? 0.6 : 1), fc = V(Math.sin(yaw), 0, Math.cos(yaw)), half = Cards.H / 2, dv = V(0, 0, 0); let yw = 0; const face = a => { yw = yaw + a; dv.set(Math.sin(yw), 0, Math.cos(yw)); }; face(skew);      // dv: 손끝이 보는 쪽
    const c0 = V((jobs[0].mesh.position.x + jobs[jobs.length - 1].mesh.position.x) / 2, 0, (jobs[0].mesh.position.z + jobs[jobs.length - 1].mesh.position.z) / 2);
    const goal = (cx, cy, cz, palm, pitch, sc, out) => {                     // 카드 한가운데를 그 자리에 두려면 접점이 있어야 할 곳
      _q3.setFromEuler(_eu.set(pitch, yw, hm * palm, 'YXZ'));
      return out.set(0, E.B, E.A + half * sc).applyQuaternion(_q3).negate().add(_w.set(cx, cy, cz));
    };
    const G = V(0, 0, 0), tilt = TOP + 0.0016 + Math.sin(PIT) * half, ro = { grip: 'edge', dir: dv, lift: 0, palm: 0, pitch: PIT };
    jobs.forEach(park);
    goal(c0.x - dv.x * 0.032, tilt + 0.004, c0.z - dv.z * 0.032, 0, PIT, 1, G);
    await reach(k, hand, G, 170 * pc, { grip: 'edge', dir: dv, pitch: PIT, lift: 0.022 });
    const lead = 75 * pc;
    for (const j of jobs) {
      _q3.setFromAxisAngle(_n1.set(dv.z, 0, -dv.x), PIT).multiply(j.mesh.quaternion);
      lean(j, _v.copy(j.mesh.position).setY(tilt + (j.mesh.position.y - TOP - 0.0012)), _q3, lead * 0.8);
    }
    await reach(k, hand, goal(c0.x, tilt, c0.z, 0, PIT, 1, G), lead, ro);
    jobs.forEach((j, i) => bite(j, k, hand, i, 40));
    /* 들면서 손목을 뒤집고, 앞쪽 끝부터 바닥에 대며 내민다. 깔릴 자리가 카드 바로 곁이면(9인 옆자리) 밀 거리가 거의 없어도 손목이 다 돌 시간은 준다 */
    const wrap = u => u * u * (3 - 2 * u), T1 = S.up * pc * (tense ? 1.3 : 1.25), T2 = Math.max(1700 * len / v, (L ? 170 : 230) * pc), END = L ? 0.16 : 0.5, HI = S.lift * 0.55 + 0.045, OFF = L ? 0.05 : 0.0022;      // OFF = 놓는 높이: 보드 옆으로는 손이 펠트에 닿기 전에 놓아 날려 보낸다
    const pose = (x, h, palm, pitch) => {
      if (!live(k)) return;
      const sc = jobs[0].mesh.scale.x; ro.palm = palm; ro.pitch = pitch;
      const lo = 0.0022 + Math.abs(Math.sin(palm)) * Cards.W / 2 * sc + Math.abs(Math.sin(pitch) * Math.cos(palm)) * half * sc;
      f.reach(hand, goal(c0.x + d.x * x, TOP + Math.max(lo, h), c0.z + d.z * x, palm, pitch, sc, G), 0, ro);
    };
    for (const j of jobs) j.sHold = 1.1;
    sfx('cardWhip', c0, { ms: T1 * 0.8, vol: 0.5 });                       // 손안에서 도는 동안은 바람 소리만, '착'은 펠트에 닿을 때
    await animate(T1, (e, u) => pose(-0.02 * wrap(u), lerp(tilt - TOP, HI, wrap(u)), 2.1 * wrap(clamp((u - 0.12) / 0.88, 0, 1)), lerp(PIT, 0.1, wrap(u))), { ease: t => t });
    if (!live(k)) throw CANCEL;
    if (name === 'slow' || tense) await wait(k, 70 * pc);
    gaze(st, C, T2 + 900);
    /* 내 패는 던지지 않는다: 손끝이 깔릴 자리까지 밀고 가 멎고, 미는 동안 두 장을 제자리만큼 벌려 놓는다. 손목이 다 돌아가지 않은 만큼은 손안에서 카드를 돌려 똑바로 놓는다 */
    let open = false; const pb = jobs.map(j => j.lp.clone()), qb = jobs.map(j => j.lq.clone());
    const part = () => {
      if (!open) for (const j of jobs) { j.bite = -1; lean(j, j.lp, j.lq, T2 * 0.6); } open = true; _q3.setFromEuler(_eu.set(ro.pitch, yw, hm * ro.palm, 'YXZ'));
      jobs.forEach((j, i) => { j.node.updateWorldMatrix(true, false); j.lp1.copy(pb[i]).applyQuaternion(_q3).add(G); j.lp1.x += j.dest.x - C.x; j.lp1.z += j.dest.z - C.z; j.node.worldToLocal(j.lp1); if (j.lq1) j.lq1.copy(j.node.getWorldQuaternion(_q)).invert().multiply(_q3).multiply(qb[i]); });
    };
    await animate(T2, (e, u) => { const w = wrap(clamp(u / 0.72, 0, 1)); face(skew * (1 - w)); pose(-0.02 + (len + 0.02) * (put ? wrap(u) : Math.pow(u, 1.7)), lerp(HI, OFF, wrap(clamp(u / 0.95, 0, 1))), lerp(2.1, UP, w), lerp(0.1, END, w)); if (put && u > 0.4 && live(k)) part(); }, { ease: t => t });
    if (!live(k)) throw CANCEL;
    /* 놓는 순간 손은 뒤로 빠진다: 카드는 손끝을 떠나 앞으로 미끄러지며 눕는다 */
    const turn = chance(0.5) ? 1 : -1;
    const hop = j => { const a = [cardAt(j.mesh)], h = hopOver(ob, a, [[j.dest.x, j.dest.z, j.dest.ry, j.dest.s]], 0.075); return h[1] ? [Math.hypot(j.dest.x - a[0][0], j.dest.z - a[0][1]) * (1 - h[0]), h[1]] : null; };      // 가는 길에 버튼이나 칩이 있으면 그 위로 난다
    jobs.forEach((j, i) => release(j, { spin: S.spin && !tense && chance(0.5) ? turn : 0, snd: !i && S.snap > 0.7 ? ['cardSnap', S.snap] : null, maxT: put ? 170 : 900, hop: ob && hop(j) }));
    sfx('cardFlip', C, { ms: Math.max(20, Math.min(...jobs.map(j => j.Tf))), vol: 0.35 + S.snap * 0.5 });      // 두 장 가운데 먼저 닿는 때
    const outp = G.clone().addScaledVector(fc, -0.085); outp.y += 0.03;
    await reach(k, hand, outp, 150, { grip: 'edge', dir: fc, palm: UP, pitch: END, lift: 0 });
    if (put) outp.addScaledVector(fc, -0.08);                              // 손을 펴면 손끝이 그만큼 나간다: 내가 놓은 카드 위로 다시 덮이지 않게 더 물러서 편다
    f.reach(hand, up(outp, 0.02), 200, { grip: 'relaxed', dir: fc, palm: 0.2, lift: 0.01 });
    await wait(k, (tense ? 260 : 160) * m.pace);
    gaze(st, tense || L ? C : rival(st), 1300);
    f.rest('L', home(st, 480)); f.rest('R', home(st, 480));
  });
  return Promise.all(jobs.map(j => j.done));
}

/* ───────────── 홀 카드 들춰 보기 ───────────── */
const _p = V(0, 0, 0), _n = V(0, 0, 0), _c = V(0, 0, 0);
/* 휜 카드의 앞면이 cam 에서 조금이라도 보이는가 */
function faceSeen(card, b, cam) {
  card.updateMatrixWorld();
  const hw = Cards.W / 2, hh = Cards.H / 2;
  for (let iy = 0; iy <= 4; iy++) for (let ix = 0; ix <= 3; ix++) {
    Cards.bendPoint(b, -hw + ix * hw * 2 / 3, -hh + iy * hh / 2, _p, _n);
    _p.applyMatrix4(card.matrixWorld); _n.transformDirection(card.matrixWorld);
    if (_n.dot(_c.subVectors(cam, _p)) > -1e-4) return true;
  }
  return false;
}
/* 접는 선을 정한다: 주인 쪽(조금 오른쪽) 귀퉁이에서 depth 만큼 들어온 곳. 엎어 둔 카드에서 그쪽이 들리고, 들린 앞면은 주인을 향한다.
 * 가장 크게 들 각 A 에서 내 눈(앉은 자리·쪼는 자리·지금 카메라)에 앞면이 보이면 아예 들지 않는다(false). */
function prepBend(st, A) {
  const s = st.s.cf, cards = st.p.meshes, a = 0.28, dx = s.normal.x * Math.cos(a) + s.tan.x * Math.sin(a), dz = s.normal.z * Math.cos(a) + s.tan.z * Math.sin(a);
  st.bendOK = true;
  for (let i = 0; i < 2; i++) {
    const card = cards[i], b = st.bend[i], ry = card.rotation.y;
    if (Math.abs(card.rotation.x - PI / 2) > 0.02) { st.bendOK = false; break; }      // 엎어 놓인 카드만
    b.nx = dx * Math.cos(ry) - dz * Math.sin(ry); b.ny = dx * Math.sin(ry) + dz * Math.cos(ry);
    const h = Math.abs(b.nx) * Cards.W / 2 + Math.abs(b.ny) * Cards.H / 2 - 0.052;
    b.ox = b.nx * h; b.oy = b.ny * h; b.radius = 0.016; b.angle = A;
    if (faceSeen(card, b, CAM_POS) || faceSeen(card, b, SQZ_CAM) || faceSeen(card, b, camera.position)) { st.bendOK = false; break; }
  }
  for (const b of st.bend) b.angle = 0;
  return st.bendOK;
}
function applyBend(st, A) {
  const cards = st.p.meshes;
  if (!st.bendOK || !hasCards(st.p)) return;
  for (let i = 0; i < 2; i++) {
    const b = st.bend[i]; b.angle = A;
    if (A < 0.01) { Cards.setBend(cards[i], null); continue; }
    if (faceSeen(cards[i], b, camera.position)) { st.bendOK = false; flatten(st); Cards.setBend(cards[0], null); Cards.setBend(cards[1], null); return; }
    Cards.setBend(cards[i], b);
  }
  st.bent = A < 0.01 ? null : cards;
}
async function bendTo(k, a0, a1, ms) {
  const st = k.st;
  await animate(ms, e => { if (live(k)) applyBend(st, lerp(a0, a1, e)); });
  if (!live(k)) throw CANCEL;
}
/* 가리는 왼손이 설 자리와 방향: 카드 너머 왼쪽 앞에서 비스듬히 막되, 손목·아래팔이 왼쪽 사람의 칩이나 쉬는 손에 닿으면(9인은 내 카드에서 6 cm 옆이 남의 칩이다) 닿지 않을 때까지 제 카드 위로 들이고 손끝을 앞으로 돌린다 */
function screenAt(st) {
  const s = st.s.cf, cols = restCols(st), nb = armsNear(st), e = at(st.s, -0.02, -0.215); let best = null;
  for (let l = -0.062; l < 0.001; l += 0.0155) for (let t = 0.986; t > 0.3; t -= 0.14) {
    const g = at(s, 0.28, l, 0.044), d = dirOf(s, Math.cos(t), Math.sin(t)), h = asLine(g.x - d.x * 0.08, g.z - d.z * 0.08, g.x + d.x * 0.1, g.z + d.z * 0.1), a = asLine(e.x, e.z, h.ax, h.az); let w = 0;
    for (const c of cols) w = Math.max(w, 0.034 + c[2] - segPt(h, c[0], c[1]), FORE_R + 0.012 + c[2] - segPt(a, c[0], c[1]));
    for (const q of nb) w = Math.max(w, 0.034 + FORE_R - linePt(h, q), 2 * FORE_R - linePt(a, q));
    const k = w * 14 + (l + 0.062) + (0.986 - t) * 0.045; if (!best || k < best.k) best = { k, g, d, l, t, w };
  }
  return best;
}
/* 두 손으로 카드를 감싸고 가까운 모서리만 들어 본다. ms = 손이 닿아서 카드를 다시 덮을 때까지 */
async function peekCore(k, ms, settle) {
  const st = k.st, f = st.fig, s = st.s.cf, p = st.p, m = st.man;
  if (!hasCards(p)) return;
  const tIn = clamp(ms * 0.28, 150, 330), tUp = clamp(ms * 0.2, 110, 260), tDn = 120, hold = Math.max(60, ms - tIn - tUp - tDn);
  const A = ms < 700 ? 0.85 : 1.05, c = s.cards;
  gaze(st, c, ms + 150); f.emote('peek');
  clearGuard(st); const lk = st.look = [at(s, 0.28, -0.062), at(s, 0.2, 0.058)];      // 두 손이 갈 자리: 패를 걷으러 오는 딜러가 미리 보고 기다린다(handIn)
  try {
  /* 왼손은 카드 너머에 손날을 세워 가리고, 오른손 끝이 가까운 귀퉁이를 든다 */
  const L = screenAt(st); f.reach('L', L.g, tIn, { grip: 'flat', palm: 'side', dir: L.d });
  await reach(k, 'R', at(s, 0.25 - 0.05, 0.058, 0.012), tIn, { grip: 'pinch', palm: 0.5, dir: dirOf(s, 0.8, -0.6) });
  const ok = hasCards(p) && prepBend(st, A);
  if (ok) await bendTo(k, 0, A, tUp); else await wait(k, tUp);
  st.peeked = true;
  if (hold > 700 && ok) {                        // 한 번 더 확인
    await wait(k, hold * 0.45);
    await bendTo(k, A, A * 0.5, 140); await bendTo(k, A * 0.5, A, 170);
    await wait(k, Math.max(60, hold * 0.55 - 310));
  } else await wait(k, hold);
  if (ok && st.bendOK) { await bendTo(k, A, 0, tDn); sfx('cardSnap', c, { vol: 0.28 }); }
  } finally { if (st.look === lk) st.look = null; }
  flatten(st);
  f.emote('idle'); st.gazeOn = false;
  if (settle && !st.guard && chance(m.guard) && !onPhone(s, c)) {  // 본 뒤 카드에 손을 얹어 둔다
    st.guard = true; f.setRest('L', up(c, 0.004), { grip: 'relaxed', dir: dirOf(s, 0.9, 0.35) }); guardLine(st, up(c, 0), dirOf(s, 0.9, 0.35));
  }
  f.rest('L', 400 * m.pace); f.rest('R', 400 * m.pace);
}
function peek(p) {
  const st = ST[p.seat];
  if (!st || st.self || st.gone) return Promise.resolve();
  st.peeked = false;
  if (clearGuard(st) && !quiet() && !st.script) st.fig.rest('L', 420);
  const m = st.man, token = ++st.peekGen;
  if (quiet()) { st.peeked = true; return Promise.resolve(); }
  /* 저마다 다른 때에 본다. 그 전에 차례가 오면 think 가 먼저 보게 한다 */
  return (async () => {
    await sleep(rnd(m.peekDelay[0], m.peekDelay[1]));
    for (const t0 = clock; clock - t0 < 7000;) {
      if (st.peekGen !== token || st.peeked || st.gone || p.folded || !hasCards(p) || quiet()) return;
      const ms = m.peekMs * rnd(0.85, 1.15);
      if (st.script || st.busy || turnSeat === st.seat) await sleep(380);
      else if (nextBusy(st, ms + 300) || dealerNear(st)) { st.want = clock; await sleep(80); }      // 옆 사람이 다 보고 손을 거둔 다음에
      else return run(st, k => peekCore(k, ms, true));
    }
  })();
}

/* ───────────── 고민 ───────────── */
function canRiffle(g) {
  const c = Chips.composition(g); let two = 0, six = false;
  for (const n of c) { if (n >= 3) two++; if (n >= 6) six = true; }
  return (two >= 2 || six) && !Chips.busy(g);
}
/* 딜러 바로 옆자리: 딜러가 이 사람 칩 너머로 팔을 뻗고 있거나 곧 뻗을 참이면(그쪽 사람 차례, 또는 아무 차례도 아닐 때 — 걷고 깔고 치운다) 심심풀이로 칩에 손대지 않는다 */
function underDealer(st) {
  const c = st.s.stack, sg = Math.sign(c.x), D = window.Dealer; if (c.z > -0.25 || Math.abs(c.x) > 0.55) return !!(D && D.near) && (D.near(sg, c) || D.crosses(c.x, c.z));      // 딜러 곁이 아니어도: 곧 그 너머 베팅을 걷을 팔이 제 칩 위로 지나갈 때만
  return turnSeat < 0 || (turnSeat !== st.seat && seats[turnSeat].stack.x * sg > -0.1) || !!(window.Dealer && Dealer.over && (Dealer.over(sg) || Dealer.near(sg)));
}
/* 셔플할 자리(더미 앞)가 옆 사람이 쉬는 팔에 걸리지 않나 */
function roomToRiffle(st) {
  const g = st.p.stackGroup; let x = 0, z = -9, n = 0;
  for (const c of Chips.columns(g)) { x += c.x; z = Math.max(z, c.z); n++; }
  if (!n) return false;
  g.localToWorld(_v.set(clamp(x / n, -0.03, 0.03), 0, z + 2 * Chips.R + 0.014)); const px = _v.x, pz = _v.z;
  for (const l of armsNear(st)) if (segPt(l, px, pz) < HAND_R + 2 * Chips.R) return false;
  return true;
}
/* 칩 셔플: 더미 앞(주인 쪽)에 두 줄을 내려 맞물린다 — 그 위에 손을 둔다 */
async function riffleCore(k) {
  const st = k.st, f = st.fig, g = st.p.stackGroup, m = st.man, s = st.s;
  const top = g.worldToLocal(Chips.topOf(g)), rad = Chips.footprint(g);
  const spot = g.localToWorld(V(clamp(top.x, -0.03, 0.03), 0.034, Math.min(rad, 0.045) + Chips.R + 0.012));
  /* 먼저 더미 위에 손을 얹고(칩은 그 손에 들려 나온다), 칩과 같이 앞자리로 내려와 맞물린 뒤, 다시 같이 올려놓는다 — 칩의 시간표는 Chips.riffle 의 것 */
  const comp = Chips.composition(g), two = []; let six = -1;
  for (let d = 0; d < comp.length; d++) { if (comp[d] >= 3 && two.length < 2) two.push(d); if (comp[d] >= 6 && six < 0) six = d; }
  const cA = Chips.topOf(g, VAL[two.length === 2 ? two[0] : six]), cB = two.length === 2 ? Chips.topOf(g, VAL[two[1]]) : cA;      // Chips.riffle 이 칩을 덜어 내는 두 기둥
  const P0 = V((cA.x + cB.x) / 2, Math.max(cA.y, cB.y) + 0.008, (cA.z + cB.z) / 2).addScaledVector(s.normal, 0.022), T1 = 350, T3 = 930, TB = 400;
  await reach(k, 'R', P0, 300 * m.pace, { grip: 'hold', pitch: 0.22, dir: dirOf(s, 1, -0.25) });
  if (!canRiffle(g)) { f.rest('R', 380 * m.pace); return; }
  Chips.riffle(g);
  sfx('chipRiffle', spot, { delay: 360, ms: 400, vol: 0.4 });               // 맞물리는 동안(Chips.riffle 의 350~780 ms)
  let sq = 0;
  await drive(k, 'R', (t, out) => {
    const a = clamp((t - 45) / (T1 - 45), 0, 1), b = clamp((t - T3 - 70) / TB, 0, 1), e = a * a * (3 - 2 * a) * (1 - b * b * (3 - 2 * b));
    out.lerpVectors(P0, spot, e); out.y += 0.016 * Math.sin(PI * e);
    /* 내려놓은 두 줄은 낮다(펠트 위 몇 장) — 손도 그만큼 낮게 덮었다가, 맞물려 높아지는 만큼 따라 올라간다 */
    out.y -= e * 0.016 * (1 - 0.8 * clamp((t - T1) / 430, 0, 1));
    if (sq === 0 && t > T1) { sq = 1; f.grip('R', 'pinch', 180); } else if (sq === 1 && t > T1 + 430) { sq = 2; f.grip('R', 'hold', 160); }
    return t < T3 + TB + 40;
  }, 0);
  await wait(k, 60);
  f.rest('R', 400 * m.pace);
}
/* 딜러 팔이 (x, z) 위로 지나가는 동안은 그 밑으로 손을 넣지 않고 거둔 채 기다린다(딜러도 나와 있는 손은 기다려 준다 — handIn) */
async function makeWay(k, x, z, max, both, hd = 'R') {                                     // both: 두 팔을 다 뻗을 참이면 딜러가 그쪽 일을 마칠 때까지. 기다린 만큼(ms)을 돌려준다
  const D = window.Dealer, c = k.st.s.cards, by = c.z < -0.2; let t = 0; if (!D || !D.crosses || quiet()) return 0;      // by: 딜러 바로 옆자리 — 놓을 자리는 비었어도 내 팔이 지나갈 카드 자리 위에 딜러 팔이 있을 수 있다
  for (; t < max && (D.crosses(x, z) || (by && D.crosses(c.x, c.z)) || (both && D.over(x))); t += 40) { if (!t && k.st.fig.isBusy(hd)) k.st.fig.rest(hd, 300); await wait(k, 40); }
  return t;
}
/* 손끝으로 칩을 센다(더미 꼭대기를 몇 개씩 들었다 놓는다) */
async function countChips(k, ms) {
  const st = k.st, f = st.fig, g = st.p.stackGroup, m = st.man;
  if (m.riffle && ms > 1700 && canRiffle(g) && chance(0.75) && roomToRiffle(st)) { gaze(st, g.position, 500); return riffleCore(k); }
  const top = Chips.topOf(g), hi = up(top, 0.016), o = { grip: 'pinch', lift: 0 }, o2 = { grip: 'hold', lift: 0, pitch: 0.2 };
  gaze(st, top, ms);
  await reach(k, 'R', top, 320 * m.pace, { grip: 'hold', pitch: 0.2 });
  for (let n = clamp(Math.floor((ms - 320 * m.pace) / 340), 1, 4); n > 0; n--) {
    await reach(k, 'R', hi, 130, o);
    await reach(k, 'R', top, 110, o2);
    sfx('chipClick', top, { vol: 0.35 });
    await wait(k, 80);
  }
  f.rest('R', 380 * m.pace);
}
async function thinkScript(k, d, T) {
  const st = k.st, f = st.fig, m = st.man, s = st.s, p = st.p;
  const left = () => T - 130 - (performance.now() - k.t0) / Math.max(P3D.speed, 1e-3);       // act() 가 바로 이어지니 끝에 여유를 둔다
  const board = () => window.Game && Game.boardCards && Game.boardCards.length ? spots.board(Math.min(4, Game.boardCards.length - 1)) : spots.pot;
  /* 아직 패를 안 봤으면 그것부터 */
  if (!st.peeked && hasCards(p)) {
    st.peekGen++;
    while (left() > 760 && (nextBusy(st, 0) || dealerNear(st))) { for (const h of ['L', 'R']) if (f.isBusy(h) && f._dbg.arms[h].mode !== 'resting') f.rest(h, 320); await wait(k, 50); }      // 먼저 보기 시작한 옆 사람(이나 패를 걷는 딜러)이 손을 거둘 때까지 제 손은 거둬 두고(고민하는 시간 안에서. 남는 시간이 짧으면 힐끗만 본다)
    if (left() > 400) await peekCore(k, clamp(left() - 60, 380, m.peekMs), false); else st.peeked = true;
  }
  let L = left();
  if (L < 260) return;
  const tell = d.tell;
  if (tell === 'snap') { gaze(st, chance(0.5) ? p.stackGroup.position : rival(st), L); return; }
  if (tell === 'tank' && L > 1700) {
    f.emote('think');
    await wait(k, L * 0.12);
    if (left() > 2100 && hasCards(p) && !nextBusy(st, 900) && !dealerNear(st)) await peekCore(k, Math.min(950 * m.pace, left() * 0.3), false);      // 패를 다시 본다(옆 사람이나 딜러의 팔이 나와 있으면 그만둔다)
    f.emote('think');
    if (left() > 1300 && !nextBusy(st, 1500)) await countChips(k, Math.min(left() * 0.45, 1500 * m.pace));
    f.emote('idle');
    L = left();
    if (L > 600) { gaze(st, board(), L * 0.45); await wait(k, L * 0.45); }
    gaze(st, rival(st), Math.max(200, left()));
    return;
  }
  if (tell === 'act' && L > 1400) {
    /* 일부러 뜸을 들인다: 상대를 한참 보다가, 칩으로 손이 갔다 멈추고, 카드를 내려다보며 고개를 젓는다 */
    gaze(st, rival(st), L * 0.3);
    await wait(k, L * 0.28);
    const hover = up(Chips.topOf(p.stackGroup), 0.045).addScaledVector(s.normal, 0.02);
    gaze(st, hover, 500);
    await reach(k, 'R', hover, 400 * m.pace, { grip: 'relaxed' });
    f.emote('think'); gaze(st, s.cards, 900);
    await wait(k, clamp(left() * 0.4, 150, 900));
    f.rest('R', 400 * m.pace); f.emote('idle');
    if (left() > 900) { f.emote('shake', { ms: 750 }); await wait(k, 700); }
    gaze(st, rival(st), Math.max(200, left()));
    return;
  }
  /* 성격대로: 바위는 큰돈 앞에서 제 패를 한 번 더 들춰 보고, 승부사는 올리기 전에 칩을 굴린다. 욱한 사람은 뜸 들이지 않고 칩부터 쥔다 */
  if (p.tilt >= 0.5 && d.type === 'raise') { gaze(st, rival(st), L); f.grip('R', 'tap', 160); await wait(k, L); return; }
  if (m.id === 'nit' && d.type !== 'fold' && L > 1100 && hasCards(p) && chance(0.6) && !nextBusy(st, 900) && !dealerNear(st)) { await peekCore(k, Math.min(900 * m.pace, L * 0.6), false); gaze(st, board(), left()); return; }
  if (m.id === 'lag' && d.type === 'raise' && L > 900 && chance(0.7)) { await countChips(k, Math.min(L * 0.7, 1800)); gaze(st, rival(st), Math.max(200, left())); return; }
  /* 보통: 자기 카드나 칩을 한 번 보고, 상대(없으면 보드)를 본다 */
  gaze(st, chance(0.55) ? s.cards : p.stackGroup.position, L * 0.45);
  if (L > 800 && chance(0.4)) f.grip(chance(0.5) ? 'R' : 'L', 'tap', 180);
  await wait(k, L * 0.45);
  if (L > 800 && !f.isBusy('R')) f.grip('R', 'relaxed', 200);
  /* 허세로 크게 거는 사람은 눈을 마주치지 않을 때가 많다 */
  if (d.type === 'raise' && /bluff|barrel|stab|probe/.test(d.line || '') && chance(m.id === 'lag' ? 0.35 : 0.65)) { gaze(st, chance(0.5) ? s.cards : board(), Math.max(200, left())); return; }
  const H = window.Game && Game.hand;
  gaze(st, H && H.aggressor >= 0 && H.aggressor !== st.seat ? seats[H.aggressor].eye : board(), Math.max(200, left()));
}

/* ───────────── 이기고 지고 ───────────── */
/* (x, z) 에 선 칩이 다음 판 카드 두 장이 놓일 자리를 덮는가 */
const onSpot = (s, x, z) => { const c = s.cf, dx = x - c.cards.x, dz = z - c.cards.z; return Math.abs(dx * c.tan.x + dz * c.tan.z) < 0.0675 + Chips.R && Math.abs(dx * c.normal.x + dz * c.normal.z) < 0.053 + Chips.R; };
/* 나: 딴 칩을 먼저 다 내 앞(선 안쪽, 카드가 나가 비어 있는 자리)으로 쓸어 온다. 두 손을 앞으로 뻗어 무더기 너머에 손끝을 짚고 몸 쪽으로 당긴다 — 팔뚝이 무더기 위로 지나가서 옆 사람 칩도 내 기둥도 건드리지 않는다 */
const RAKE = { pitch: 0.82, cup: 0.18, at: 0.047 };
async function sweepIn(k, hand) {
  const st = k.st, s = st.s, f = st.fig, g = st.p.stackGroup, cf = s.cf, cs = Chips.columnsOf(g).filter(c => c.loose); if (!cs.length || Chips.busy(g)) return;
  const out = cs.filter(c => Chips.overLine(c.x, c.z) > 0.004); if (!out.length || cs.length < 3 && cs.reduce((a, c) => a + c.n, 0) <= 20) return;      // 벌써 선 안쪽이거나 한 손에 드는 만큼이면 바로 집는다
  let cx = 0, cz = 0; for (const c of cs) { cx += c.x / cs.length; cz += c.z / cs.length; }
  let J = null, u = null, bad = 1e9; const cost = q => { let n = 0; for (const o of q) if (Chips.overLine(o.x, o.z) > 0.004) n++; return n; };
  for (const [a, b] of [[0, 0], [-0.03, 0], [0.03, 0], [0, 0.04]]) {
    const gx = cf.cards.x + cf.tan.x * a - cf.normal.x * b - cx, gz = cf.cards.z + cf.tan.z * a - cf.normal.z * b - cz, d = Math.hypot(gx, gz); if (d < 0.03) continue;
    const j = Chips.rake(g, gx / d, gz / d, d + 0.07, RAKE.cup, q => !cost(q)); if (!j) continue;
    const n = cost(j.ends().map(q => ({ x: q[0], z: q[1] }))) + j.len * 4; if (n < bad - 0.5) { bad = n; J = j; u = V(gx / d, 0, gz / d); } if (n < 1) break;
  }
  if (!J || J.len < 0.03) return;
  const back = u.clone().negate(), lat = V(-u.z, 0, u.x); if (lat.x * s.tan.x + lat.z * s.tan.z < 0) lat.negate();      // lat = 내 오른쪽
  const L = Math.hypot(1, RAKE.cup), top = Math.max(...cs.map(c => c.top)) + 0.003, pc = Math.sqrt(st.man.pace), y = TOP + TIP * Math.sin(RAKE.pitch) + 0.004, w = clamp(J.half * 0.55, RAKE.at, 0.075);
  const side = sd => { const n = u.clone().addScaledVector(lat, -sd * RAKE.cup).multiplyScalar(1 / L), dir = n.clone().negate(), face = V(J.x, y, J.z).addScaledVector(lat, sd * w).addScaledVector(u, RAKE.cup * Math.max(0, w - 0.02)); return { h: sd > 0 ? 'R' : 'L', sd, n, dir, face, ext: -TIP * Math.cos(RAKE.pitch) + 0.012, opt: { grip: 'flat', pitch: RAKE.pitch, dir, lift: 0.07 } }; };
  const S = [side(-1), side(1)], at_ = q => q.face.clone().addScaledVector(q.n, -q.ext);
  gaze(st, V(cx, TOP, cz), 1800);
  await handsOff(k, J, u, S.map(at_));
  await Promise.all(S.map(q => reach(k, q.h, at_(q).addScaledVector(q.n, -0.03), 360 * pc, q.opt)));
  for (const q of S) q.ext = handExtent(f, q.h, q.n.x, q.n.z, top, q.face.x - q.n.x * 0.03, q.face.z - q.n.z * 0.03, 0.05);
  const ms = clamp(300 + 1500 * J.len, 380, 700) * pc, near = 110 * pc; let far = 0, on = false;
  const path = (q, own) => (t, o) => {
    const c = clamp(t / near, 0, 1), e = clamp((t - near) / ms, 0, 1), v = e * e * (3 - 2 * e);
    if (own) { if (t >= near && !on) { on = true; sfx('chipPush', V(cx, TOP, cz), { ms, vol: 0.7 }); } if (e > 0) { far = v; J.to(v); } }
    o.copy(q.face).addScaledVector(q.n, -q.ext - 0.001 - 0.03 * (1 - c * (2 - c))).addScaledVector(u, J.len * v); return t < near + ms;
  };
  try { const a = drive(k, 'L', path(S[0]), 0); a.catch(() => {}); await drive(k, 'R', path(S[1], true), 0); } finally { if (far < 1 && far > 0) { const a = far; animate(160, e => J.to(a + (1 - a) * e)); } }
  sfx('chipStack', V(cx + u.x * J.len, TOP, cz + u.z * J.len), { n: cs.length, vol: 0.5 }); f.rest(hand === 'L' ? 'R' : 'L', 440 * pc);      // 쌓지 않는 손은 바로 물러난다(옆 사람 칩 위에 머물지 않게)
}
/* 딜러 손이 그 자리에서 일하는 중이거나(내가 내놓은 패를 집거나 보드를 모은다) 내놓은 내 패가 칩을 쓸어 올 길에 놓여 있으면, 비킬 때까지만 기다린다. at = 내 두 손이 설 자리 */
async function handsOff(k, J, u, at) {
  if (!window.Dealer || !Dealer.figure) return;
  const st = k.st, s = st.s, D = Dealer.figure, E = J.ends(), l = at.map((p, i) => ({ ax: p.x, az: p.z, bx: s.edge.x + s.tan.x * (i ? 0.17 : -0.17), bz: s.edge.z + s.tan.z * (i ? 0.17 : -0.17) }));
  const on = h => { const v = D.isBusy(h) && D.handPos(h); return v && l.some(q => segPt(q, v.x, v.z) < (st.p.mucked ? 0.16 : 0.12)); };
  const put = () => (st.put || []).some(m => valid(m) && m.position.y < TOP + 0.02 && E.some(q => segPt({ ax: q[0], az: q[1], bx: q[0] - u.x * J.len, bz: q[1] - u.z * J.len }, m.position.x, m.position.z) < Chips.R + 0.04));
  const to = e => l.some(q => Dealer.crosses(lerp(q.ax, q.bx, e), lerp(q.az, q.bz, e)));
  for (let t = 0; t < 4000 && (on('L') || on('R') || to(0) || to(0.35) || to(0.7) || put()); t += 40) await wait(k, 40);
}
/* 딴 칩을 두 손으로 감싸 제 더미 앞으로 쓸어 온다. 손날을 무더기 너머에 세우고 몸 쪽으로 당기면 닿는 칩부터 따라온다 */
async function rakeIn(k, hand) {
  if (k.st.self) return sweepIn(k, hand);
  if (seats.length > 5) return;                                                 // 9인은 자리가 좁아 쓸어 오는 팔이 옆 사람 칩·손을 지난다: 딜러가 더미에 바짝 붙여 주니(landing) 그대로 하나씩 집는다
  const st = k.st, s = st.s, f = st.fig, g = st.p.stackGroup, cs = Chips.columnsOf(g).filter(c => c.loose); if (!cs.length || st.self && cs.length < 3 && cs.reduce((a, c) => a + c.n, 0) <= 20) return;      // 한 손에 드는 만큼은 쓸어 오지 않고 바로 집는다
  let cx = 0, cz = 0, rad = 0; for (const c of cs) { cx += c.x / cs.length; cz += c.z / cs.length; }
  for (const c of cs) rad = Math.max(rad, Math.hypot(c.x - cx, c.z - cz) + Chips.R);
  /* 닿을 자리: 제 더미 바로 앞. 몸 쪽(법선)과 더미 쪽을 섞은 방향으로 끈다. 무더기가 크면 카드 받을 자리와 레일을 덮지 않는 데까지만(카드 반대쪽·안쪽으로 그만큼 비켜) */
  const D = V(g.position.x - s.cards.x, 0, g.position.z - s.cards.z), la = D.dot(s.tan), sg = la < 0 ? -1 : 1, inn = V(s.edge.x - g.position.x, 0, s.edge.z - g.position.z).dot(s.normal); let eC = 0, eR = 0;
  for (const c of cs) { const dx = c.x - cx, dz = c.z - cz; eC = Math.max(eC, Chips.R - sg * (dx * s.tan.x + dz * s.tan.z)); eR = Math.max(eR, Chips.R + dx * s.normal.x + dz * s.normal.z); }
  const off = sg * clamp(eC + 0.09 - Math.abs(la), 0, 0.08), fw = clamp(eR + 0.19 - inn, 0.035, 0.12);
  let J = null, u = null, few = 1e9; const over = (x, z) => onSpot(s, x, z) || Chips.onButton(x, z) || Chips.offFelt(x, z) > 0.004;      // 카드 받을 자리와 딜러 버튼, 나무 테두리 위에는 끌어다 놓지 않는다
  const B = window.Dealer && Dealer.button && Dealer.button.visible ? Dealer.button.position : null, thru = q => !!B && segPt({ ax: q[2], az: q[3], bx: q[0], bz: q[1] }, B.x, B.z) < Chips.BUTTON_R + Chips.R + 0.002;      // 끌고 가는 길에 버튼이 있다
  const drag = (fw, off) => {
    const gx = g.position.x - s.normal.x * fw + s.tan.x * off - cx, gz = g.position.z - s.normal.z * fw + s.tan.z * off - cz, dist = Math.hypot(gx, gz); if (dist < 0.05) return;
    const j = Chips.rake(g, gx / dist, gz / dist, dist), n = j ? j.ends().filter(q => over(q[0], q[1]) || thru(q)).length : 1e9; if (n < few) { few = n; J = j; u = V(gx / dist, 0, gz / dist); }
  };
  drag(fw, off);
  /* 큰 무더기를 카드 쪽에서 끌어오면 제 기둥에 막혀 카드 받을 자리 위에서 멎는다: 그럴 때는 제 칩 앞 안쪽으로 더 들여 놓는다 */
  if (few && (J || cs.some(c => over(c.x, c.z)))) for (let i = 1; few && i < 8; i++) for (const o of [0, 0.03, 0.06]) if (few) drag(fw + 0.025 * i, off + sg * o);
  if (!J || J.len < 0.05 || J.ends().some(thru)) return;                                        // 버튼을 뚫고 끌지 않는다: 그럴 바에는 손으로 집어 넘긴다
  const out = u.clone().negate(), lat = V(-u.z, 0, u.x); if (lat.x * s.tan.x + lat.z * s.tan.z < 0) lat.negate();      // lat = 그 사람의 오른쪽
  const m = st.man, y = TOP + 0.04, side = u.x * s.tan.x + u.z * s.tan.z;
  /* 앞에서 몸 쪽으로 끌 때는 두 손을 V 자로 모아(손끝이 서로 닿기 직전까지), 옆에서 끌어올 때는 그쪽 한 손만 쓴다 */
  const two = J.half > 0.055 && Math.abs(side) < 0.62, one = side > 0 ? -1 : 1, H = two || one > 0 ? 'R' : 'L', w = two ? clamp(J.half * 0.9, 0.112, 0.135) : 0, back = two ? 0.034 : 0.018;
  if (!two && Math.abs(side) > 0.42 && u.x * s.normal.x + u.z * s.normal.z < 0) lat.negate();      // 칩이 제 더미보다 몸 쪽에 있을 때: 손끝이 제 몸이 아니라 테이블 안쪽을 보게(손목이 뒤집혀 손이 한 프레임에 17 cm 씩 휘둘렸다)
  const base = sd => V(J.x, y, J.z).addScaledVector(out, back).addScaledVector(lat, two ? sd * w : sd * 0.02), opt = sd => ({ grip: 'flat', palm: 'side', dir: out.clone().multiplyScalar(two ? 0.36 : 0.12).addScaledVector(lat, -sd).normalize(), lift: 0.05 });
  const R0 = base(two ? 1 : one), L0 = base(-1), ms = clamp(380 + 900 * J.len, 420, 760) * Math.sqrt(m.pace);
  gaze(st, V(cx, TOP, cz), 1800);
  /* 딜러 손이 그 자리에서 일하는 중이거나(내가 내놓은 패를 집거나 보드를 모은다) 내놓은 내 패가 칩을 쓸어 올 길에 놓여 있으면, 비킬 때까지만 기다린다 */
  if (st.self && window.Dealer && Dealer.figure) {
    const D = Dealer.figure, q = H === 'R' ? 0.2 : -0.2, l = { ax: R0.x, az: R0.z, bx: s.edge.x + s.tan.x * q, bz: s.edge.z + s.tan.z * q }, on = h => { const v = D.isBusy(h) && D.handPos(h); return v && segPt(l, v.x, v.z) < (st.p.mucked ? 0.16 : 0.12); }, E = J.ends(), put = () => (st.put || []).some(m => valid(m) && m.position.y < TOP + 0.02 && E.some(q => segPt({ ax: q[0], az: q[1], bx: q[0] - u.x * J.len, bz: q[1] - u.z * J.len }, m.position.x, m.position.z) < Chips.R + 0.04)), to = e => Dealer.crosses(lerp(l.ax, l.bx, e), lerp(l.az, l.bz, e));
    for (let t = 0; t < 4000 && (on('L') || on('R') || to(0) || to(0.35) || to(0.7) || put()); t += 40) await wait(k, 40);
  }
  await Promise.all([two && reach(k, 'L', L0, 430 * Math.sqrt(m.pace), opt(-1)), reach(k, H, R0, 430 * Math.sqrt(m.pace), opt(two ? 1 : one))]);
  sfx('chipPush', V(cx, TOP, cz), { ms, vol: 0.7 });
  let far = 0;
  const path = (p0, sd, own) => (t, o) => { const e = clamp(t / ms, 0, 1), v = e * e * (3 - 2 * e); if (own) { far = v; J.to(v); } o.copy(p0).addScaledVector(u, J.len * v); return t < ms; };
  try {
    const dl = two ? drive(k, 'L', path(L0, -1), 0) : null; if (dl) dl.catch(() => {});
    await drive(k, H, path(R0, 1, true), 0);
  } finally { if (far < 1) { const a = far; animate(160, e => J.to(a + (1 - a) * e)); } }
  sfx('chipStack', g.position, { n: cs.length, vol: 0.5 });
  if (two || H === 'L') f.rest('L', 420 * m.pace);
  await wait(k, 60);
}
/* 제 칩 너머로 손을 뻗는 동안 팔꿈치를 든다(팔뚝이 높은 기둥을 지나지 않게). false 면 푼다. 상대는 팔이 다 돌아온 뒤에 frame 이 푼다: 돌아오는 팔도 기둥 위를 지난다 */
function overOwn(st, on) {
  st.over = !!on && !st.self;
  const g = st.p.stackGroup; let r = 0, h = 0; if (on) for (const c of Chips.columnsOf(g)) if (!c.loose) { r = Math.max(r, Math.hypot(c.x - g.position.x, c.z - g.position.z) + Chips.R); h = Math.max(h, c.top - TOP); }
  st.fig.avoid(h > 0.03 ? { x: g.position.x, z: g.position.z, r, h } : null);
}
/* 내 기둥들이 제 칸에서 min 보다 멀리 벗어나 있나 → 칸에 맞출 때의 움직임(Chips.gridPlan) | null */
function settleMine(st, t) {
  const g = st.p.stackGroup; if (t < 600 && Chips.busy(g)) { setTimeout(() => settleMine(st, t + 40), 40); return; }
  const G = spread(st, 0.001); if (G) Chips.squeeze(g, G, 140); st.wide = false;
}
function spread(st, min) { const G = Chips.gridPlan(st.p.stackGroup); return G && G.far > min ? G : null; }
/* 손가락이 들어갈 틈을 두고 놓느라 칸에서 조금씩 벗어난 내 기둥들을 두 손날로 양옆에서 모아 칸에 딱 맞춘다. 왼손이 설 데(카드 자리)에 내 카드가 놓여 있으면 다음 틈에 한다 */
async function gatherUp(k, hd) {
  const st = k.st, f = st.fig, s = st.s, g = st.p.stackGroup, pc = Math.sqrt(st.man.pace), D = dirOf(s, 1, 0); st.wide = true;
  for (let t = 0; t < 600 && Chips.busy(g); t += 30) await wait(k, 30);          // 방금 놓은 칩과 손가락에 밀린 기둥이 다 설 때까지
  const G = spread(st, 0.004); if (!G) { st.wide = false; return; } if (cardsHome(st)) return;
  const tx = s.pf.t.x, tz = s.pf.t.z, o = g.position, A = c => (c.x - o.x) * tx + (c.z - o.z) * tz, F = c => (c.x - o.x) * tz - (c.z - o.z) * tx;      // A = 오른쪽으로, F = 앞(테이블 안쪽)으로
  const cs = Chips.columnsOf(g), end = c => { const i = G.cs.findIndex(q => q.ref === c.ref); return i < 0 ? c : G.at[i]; }, all = cs.map(c => [c, end(c)]), f0 = Math.min(...cs.map(F)), f1 = Math.max(...cs.map(F)), mid = clamp((f0 + f1) / 2, -0.02, 0.03), y = TOP + 0.045, top = Math.max(...cs.map(c => c.top)) + 0.004;
  const side = (h, sg) => {                                                       // 그쪽 손이 설 자리: 떨어져 선 데 → 닿는 데 → 다 모은 데
    const a0 = sg * Math.max(...all.map(q => sg * A(q[0]))), a1 = sg * Math.max(...all.map(q => sg * A(q[1]))), at_ = a => V(o.x + tx * a + tz * mid, y, o.z + tz * a - tx * mid);
    return { h, sg, a0, a1, p0: at_(a0 + sg * (Chips.R + 0.045)), at: at_ };
  }, L = side('L', -1), R = side('R', 1), opt = { grip: 'flat', palm: 'side', dir: D };
  gaze(st, o, 1200); await Promise.all([reach(k, 'L', L.p0, 300 * pc, Object.assign({ lift: clamp(top - TOP + 0.04, 0.05, 0.12) }, opt)), reach(k, 'R', R.p0, 260 * pc, opt)]);
  for (const q of [L, R]) q.ext = handExtent(f, q.h, -q.sg * tx, -q.sg * tz, top, q.p0.x, q.p0.z, 0.06);
  if (cardsHome(st) || !(spread(st, 0.004))) { f.rest(hd === 'L' ? 'R' : 'L', 420); return; }
  const near = 90 * pc, ms = clamp(150 + 5000 * G.far, 170, 320) * pc, u0 = q => q.a0 + q.sg * (Chips.R + q.ext + 0.001), u1 = q => q.a1 + q.sg * (Chips.R + q.ext + 0.0006); let go = null;
  const path = q => (t, out) => {
    const w0 = q.a0 + q.sg * (Chips.R + 0.045), c = clamp(t / near, 0, 1), e = clamp((t - near) / ms, 0, 1), v = e * e * (3 - 2 * e); if (t >= near && !go) { go = Chips.squeeze(g, G, ms); sfx('chipPush', o, { ms, vol: 0.5 }); }
    const a = w0 + (u0(q) - w0) * c * (2 - c), b = u0(q) + (u1(q) - u0(q)) * v; out.copy(q.at(t < near ? a : b)); return t < near + ms + 40;
  };
  await Promise.all([drive(k, 'L', path(L), 0), drive(k, 'R', path(R), 0)]); sfx('chipStack', o, { n: 5, vol: 0.45 });
  st.wide = false; f.rest(hd === 'L' ? 'R' : 'L', 460 * pc);
}
/* 내 카드가 받은 자리에 놓여 있나(칩을 모으는 왼손이 그 위를 덮는다) */
const cardsHome = st => (st.p.meshes || []).some(m => valid(m) && Math.hypot(m.position.x - st.s.cards.x, m.position.z - st.s.cards.z) < 0.09);
/* 받은 칩(흐트러진 기둥)을 한 줌씩 집어 액면끼리 가지런히 쌓는다. 끊기면 남은 칩은 그 자리에 그대로 있고, 틈이 나면 이어서 한다 */
async function tidyScript(k) {
  const st = k.st, g = st.p.stackGroup;
  /* 9인에서 딜러가 바로 오른쪽이면 오른팔은 덱을 모아 섞는 딜러 팔과 같은 자리에서 엇갈린다: 먼 쪽인 왼손으로 쌓는다 */
  const s = st.s, dx = spots.dealerBody.x - s.edge.x, dz = spots.dealerBody.z - s.edge.z, hd = st.self && seats.length > 5 && Math.hypot(dx, dz) < 0.8 && dx * s.tan.x + dz * s.tan.z > 0 ? 'L' : 'R';
  await rakeIn(k, hd);
  gaze(st, g.position, 6000);
  const c = hands(k, hd), go = c.reach, slim = seats.length > 5, give = hd === 'L' || st.self && slim; c.pace *= 0.8;
  c.reach = async (h, v, ms, o) => {
    if (!Grip.held.some(H => H.fig === st.fig)) {
      if (!canTidy(st)) throw CANCEL;
      const far = () => st.fig.handPos(h).distanceTo(v), d0 = far(); await makeWay(k, v.x, v.z, 4000, false, hd); if (!st.self) await letPass(k, hd, 2600); else await letArm(k, hd, v, dirOf(s, 1, 0), 0, 1500, true);
      const d = far(); if (d > d0 + 0.03) { if (o && o.back) return; ms = Math.max(ms, (170 + 700 * d) * c.pace); o = Object.assign({}, o, { lift: Math.max(o && o.lift || 0, 0.05) }); }      // 기다리는 동안 손이 물러나 있었다: 짧은 걸음으로 짠 시간에 거기까지 튀지 않게(내려놓고 떼는 걸음이면 이미 떨어져 있으니 그만둔다)
      if (!st.self && slim) ms = Math.max(ms, 850 * d);
    }
    return go(h, v, ms, o);
  };      // 빈손일 때만 비킨다. 판이 끝나 딜러가 패를 걷기 시작하면 쥔 것만 놓고 나중에 이어서 한다
  /* 큰 팟을 따면 정리가 다음 판까지 이어진다: 새 카드가 칩 밑에 깔리지 않게 카드 받을 자리(9인은 옆 사람 것도)를 덮은 기둥부터, 그다음은 옆 사람이 칩을 놓고 베팅할 자리 */
  c.clear = [...(st.self ? [(x, z) => Chips.onGrid(g, x, z)] : []), (x, z) => seats.some(o => onSpot(o, x, z)), (x, z) => seats.some(o => o !== st.s && Math.hypot(x - o.stack.x, z - o.stack.z) < 0.09), (x, z) => seats.some(o => Math.hypot(x - o.bet.x, z - o.bet.z) < 0.075)];
  overOwn(st, true); if (give) st.fig.giveWay(true);
  try { await Grip.tidy(c, g); if (st.self) await gatherUp(k, hd); else st.wide = false; } catch (e) { if (e !== CANCEL || !live(k)) throw e; } finally { if (give) st.fig.giveWay(false); }      // 팔뚝을 제 기둥 위로 넘기는 것은 켜 둔다: 남은 손이 다 쉬면 풀리고(남), 나는 다음 정리 때 새로 잰다
  st.gazeOn = false; st.fig.rest(hd, 420 * st.man.pace); homeRest(st, hd);
}
/* 딜러 손이 닿지 않는 자리의 내 베팅을 손끝으로 (x, z) 까지 밀어 준다. 못 하면 null */
function slideBet(p, x, z) {
  const st = ST[p.seat], g = p.betGroup; if (!st || quiet() || !allowed(st) || Chips.busy(g)) return null;
  const x0 = g.position.x, z0 = g.position.z, D = Math.hypot(x - x0, z - z0); if (D < 0.005) return Promise.resolve();
  const u = V((x - x0) / D, 0, (z - z0) / D), sh = pileShape(g, u.x, u.z), base = V(sh.x, TOP + TIP * Math.sin(PUSH_PITCH) + 0.004, sh.z).addScaledVector(u, -(sh.back + 0.006 + TIP * Math.cos(PUSH_PITCH)));
  const ms = clamp(300 + 700 * D, 300, 620), flow = Chips.flow(g), at_ = e => { g.position.set(x0 + u.x * D * e, g.position.y, z0 + u.z * D * e); g.updateMatrixWorld(); flow(); };
  let far = 0;
  return run(st, async k => {
    gaze(st, g.position, 900);
    await reach(k, 'R', base, 320 * Math.sqrt(st.man.pace), { grip: 'flat', pitch: PUSH_PITCH, dir: u });
    sfx('chipPush', g.position, { ms, vol: 0.5 });
    await drive(k, 'R', (t, out) => { const e = clamp(t / ms, 0, 1); far = e * e * (3 - 2 * e); at_(far); out.copy(base).addScaledVector(u, D * far); return t < ms; }, 0);
    st.fig.rest('R', 460);
  }).then(() => { if (far < 1) return P3D.tween(g, { x, z }, 200 * (1 - far)).then(() => { g.updateMatrixWorld(); flow(); }); });
}
/* 올인 쇼다운으로 갈 때: 건 칩 더미를 통째로 제 칩 자리로 도로 끌어다 붙인다 — 손바닥을 더미 위에 얹고 당긴다(낱개로 집어 오지 않는다).
 * 보드 옆에 패가 깔릴 자리가 비고, 승부가 나면 진 사람 것만 다시 나간다(game.js 의 payHeld). betGroup → 0, stackGroup + 그만큼 */
function pullBet(p) {
  const st = ST[p.seat], g = p.stackGroup, b = p.betGroup, n = b.userData.amount || 0; if (!(n > 0)) return Promise.resolve();
  const S = (g.userData.amount || 0) + n, fin = () => { if (b.userData.amount) Chips.setStack(b, 0); if ((g.userData.amount || 0) !== S) Chips.setStack(g, S); betHome(b); if (st && Chips.loose(g)) st.tidyT = 0; };
  if (!st || quiet()) { Chips.setStack(b, 0); Chips.setStack(g, S); betHome(b); return Promise.resolve(); }
  const x0 = b.position.x, z0 = b.position.z, dx = g.position.x - x0, dz = g.position.z - z0, L = Math.hypot(dx, dz) || 1;
  const k = Math.max(0, 1 - (Chips.count(g) ? Chips.footprint(g) + Chips.footprint(b) + 0.012 : 0) / L), x = x0 + dx * k, z = z0 + dz * k, D = L * k;
  if (!b.userData.home0) b.userData.home0 = b.position.clone();
  const join = () => Chips.sweep(b, g, S, 140, { pull: 0, loose: true }).catch(() => {}).then(fin);
  if (!allowed(st) || Chips.busy(b) || D < 0.01) return P3D.tween(b, { x, z }, 320).then(join);
  const fw = dirOf(st.s, 1, 0), top = Chips.topOf(b, V()).y, ms = clamp(320 + 700 * D, 360, 680), flow = Chips.flow(b), base = V(x0, top + 0.008, z0).addScaledVector(fw, -TIP * 0.55);
  const at_ = e => { b.position.set(x0 + dx * k * e, b.position.y, z0 + dz * k * e); b.updateMatrixWorld(); flow(); }, u = V(dx * k, 0, dz * k);
  let far = 0; st.busy++;
  return run(st, async c => {
    gaze(st, b.position, 800);
    await reach(c, 'R', base, 300 * Math.sqrt(st.man.pace), { grip: 'flat', dir: fw, lift: 0.03 });
    sfx('chipPush', b.position, { ms, vol: 0.5 });
    await drive(c, 'R', (t, out) => { const e = clamp(t / ms, 0, 1); far = e * e * (3 - 2 * e); at_(far); out.copy(base).addScaledVector(u, far); return t < ms; }, 0);
    st.fig.rest('R', 460);
  }).catch(() => {}).then(() => { st.busy--; return far < 1 ? P3D.tween(b, { x, z }, 200 * (1 - far)).then(() => { b.updateMatrixWorld(); flow(); }) : null; }).then(join);
}
/* 받은 칩을 두 손으로 모아 가지런히 한다 */
async function squareScript(k, one) {
  const st = k.st, f = st.fig, s = st.s, g = st.p.stackGroup;
  if (Chips.busy(g)) await wait(k, 450);
  const c = g.position, t = V(Math.cos(s.pileH), 0, -Math.sin(s.pileH)), cs = Chips.columnsOf(g), A = q => (q.x - c.x) * t.x + (q.z - c.z) * t.z, d = dirOf(s, 1, 0), y = TOP + 0.042; if (!cs.length) return;
  const hi = Math.max(...cs.map(A)) + Chips.R + 0.03, lo = Math.min(...cs.map(A)) - Chips.R - 0.03, R0 = V(c.x + t.x * hi, y, c.z + t.z * hi), L0 = V(c.x + t.x * lo, y, c.z + t.z * lo);
  const R1 = R0.clone(), L1 = L0.clone();
  const o = { grip: 'flat', palm: 'side', dir: d }, o0 = { grip: 'flat', palm: 'side', dir: d, lift: 0 };
  gaze(st, c, 1000);
  if (!one) f.reach('L', L0, 380, o);
  await reach(k, 'R', R0, 380, o);
  /* 손날(손바닥)이 더미 옆면에 닿는 데까지 민다: 더미의 실제 가장자리 + 손이 접점에서 더미 쪽으로 나온 만큼 */
  const top = Chips.topOf(g).y + 0.004, shR = pileShape(g, -t.x, -t.z), shL = pileShape(g, t.x, t.z);
  const inR = (R0.x - shR.x) * t.x + (R0.z - shR.z) * t.z - shR.back - handExtent(f, 'R', -t.x, -t.z, top, shR.x, shR.z, Chips.R);
  R1.addScaledVector(t, -clamp(inR - 0.0005, 0, 0.05));
  if (!one) { const inL = -((L0.x - shL.x) * t.x + (L0.z - shL.z) * t.z) - shL.back - handExtent(f, 'L', t.x, t.z, top, shL.x, shL.z, Chips.R); L1.addScaledVector(t, clamp(inL - 0.0005, 0, 0.05)); }
  for (let i = 0; i < 2; i++) {
    if (!one) f.reach('L', L1, 110, o0);
    await reach(k, 'R', R1, 110, o0);
    sfx('chipClick', c, { vol: 0.4 });
    if (!one) f.reach('L', L0, 110, o0);
    await reach(k, 'R', R0, 110, o0);
    await wait(k, 70);
  }
  if (!one) f.rest('L', 460);
  f.rest('R', 460);
}
function react(p, kind, o) {
  const st = ST[p.seat];
  if (!st || st.gone) return;
  const f = st.fig, m = st.man, free = !st.busy && allowed(st) && !quiet();
  setRunout(st, false);
  if (st.self) return;                                                        // 딴 칩은 패를 딜러에게 내놓은 뒤에 정리한다(resume)
  if (kind === 'bust') { halt(st); f.emote('bust'); return; }
  if (quiet()) return;
  if (kind === 'win') {
    f.emote('win'); homeRest(st, 'R');
    notice(st.seat, st.s.eye, 1800, 0.8);
  } else {
    f.emote('lose', { variant: clamp(m.lose + rnd(-0.25, 0.25), 0, 1) });
    /* 승부사는 졌을 때, 다른 사람도 욱할 만큼 크게 졌을 때는 테이블을 한 번 툭 친다 */
    const big = o && o.big && p.tilt >= 0.5;
    if (free && (big || m.id === 'lag' && chance(0.6))) run(st, async k => {
      const spot = at(st.s, 0.3, 0.1);
      await wait(k, 500);
      await reach(k, 'R', up(spot, 0.034), 220, { grip: 'fist', pitch: 0.42 });
      await reach(k, 'R', up(spot, handDrop(f, 'R') + 0.0004), 70, { grip: 'fist', pitch: 0.42, lift: 0 });
      sfx('check', spot, { vol: 0.5, rate: 0.9 });
      await wait(k, 120);
      f.rest('R', 420);
    });
  }
}
/* 사람만 감추고 의자는 남긴다(people.js 가 의자에 userData.chair 표시를 해 둔 경우. 없으면 통째로 감춘다) */
function setGone(st, gone) {
  const g = st.fig.group; let chair = false;
  for (const c of g.children) if (c.userData && c.userData.chair) chair = true;
  st.gone = gone;
  if (!chair) { st.fig.setVisible(!gone); return; }
  for (const c of g.children) {
    const u = c.userData;
    if (u.chair) { c.position.set(0, 0, gone ? -0.14 : 0); c.rotation.y = gone ? st.askew : 0; c.updateMatrix(); }      // 일어난 자리의 의자는 조금 밀려 틀어져 있다
    else if (gone) { if (u.wasVisible === undefined) u.wasVisible = c.visible; c.visible = false; }
    else if (u.wasVisible !== undefined) { c.visible = u.wasVisible; u.wasVisible = undefined; }                          // 원래 보이던 것만 되돌린다
  }
}
/* 탈락: 고개를 떨군 채 앉아 있는다. 자리를 비우는 것(leave)과 새 사람을 앉히는 것(recast)은 화면이 어두운 동안 game.js 가 부른다.
 * 친구 테이블에서 비우기로 한 자리(net 'none')는 어두워지는 때가 없으니 한 박자 뒤 스스로 일어난다 */
function setOut(p, out) {
  const st = ST[p.seat];
  if (!st || st.self) return;
  const g = ++st.outGen;
  st.out = !!out;
  if (!out) { if (st.gone) { setGone(st, false); st.fig.emote('idle'); st.fig.rest('L', 1); st.fig.rest('R', 1); } else if (st.fig.state.emote === 'bust') st.fig.emote('idle'); return; }
  if (st.gone) return;
  halt(st); clearGuard(st); st.fig.emote('bust');
  if (!(window.Net && Net.on) || p.net !== 'none') return;
  if (quiet()) { setGone(st, true); return; }
  sleep(1800).then(() => {
    if (st.outGen !== g || !st.out || st.gone) return;
    halt(st); sfx('chair', st.s.body.clone().setY(0.5), { vol: 0.8 });
    setGone(st, true);
  });
}
/* 자리를 비운다: 사람은 감추고 의자는 조금 틀어 놓는다 */
function leave(p) {
  const st = ST[p.seat]; if (!st || st.self) return Promise.resolve();
  st.outGen++; st.out = true;
  if (!st.gone) { halt(st); clearGuard(st); setGone(st, true); }
  return Promise.resolve();
}
/* 한 사람을 그 자리에 앉힌다. 자기 카드·칩이 놓이는 축(가장자리 법선)을 정면으로 — 타원 테이블에서는 중심을 보는 것과 다르다 */
function sit(p, c) {
  const s = seats[p.seat];
  const mine = p.wear && window.Me ? Me.cast(p.wear) : '';      // 친구가 꾸민 모습(얼굴은 c, 색만 다르다)
  p.figure = People.create({ role: 'opponent', seat: p.seat, position: s.body, facing: s.heading + PI, look: Object.assign({}, c.look, mine ? { cast: mine } : null) });
  return ST[p.seat] = newState(p, p.figure, c.man, false);
}
/* 새 사람을 앉힌다: 앞사람의 모형은 치우고 CAST[id] 의 차림과 버릇으로. 이름표·칩·자리는 그대로 */
function recast(p, id) {
  const was = ST[p.seat], c = CAST[id]; if (!was || was.self || !c) return Promise.resolve();
  was.outGen++; was.gen++; was.script = null; flatten(was); clearGuard(was); was.gone = true; was.fig.dispose();
  const st = sit(p, c); homeRest(st, 'L'); homeRest(st, 'R');
  return Promise.resolve();
}

/* ───────────── 올인 런아웃: 패를 까 놓고 보드를 지켜본다 ───────────── */
/* 깐 사람은 두 손을 카드가 있던 자리로 내밀어 짚고 몸을 내민다(팔이 나가면 몸통이 따라 숙여진다) */
function setRunout(st, on) {
  if (st.runout === !!on) return;
  st.runout = !!on; st.ahead = null; st.seeAt = 0;
  if (st.self || st.gone) return;
  if (on) {
    const s = st.s, f = st.fig;
    f.setRest('L', at(s, 0.225, -0.075, 0.008), { pitch: 0.25, dir: dirOf(s, 1, 0.35) });
    f.setRest('R', at(s, 0.225, 0.075, 0.008), { pitch: 0.25, dir: dirOf(s, 1, -0.35) });
  } else { st.restL = st.restR = null; homeRest(st, 'L', true); homeRest(st, 'R', true); }
}
/* 지금 보드에서 깐 사람들 가운데 누가 앞서 있나 → 좌석별 true/false (보드가 없으면 시작 패로 어림) */
function standing() {
  const H = window.Game && Game.hand, out = {};
  if (!H || !window.Engine) return out;
  let best = -Infinity;
  const sc = {};
  for (const st of ST) {
    if (!st || !st.runout || !st.p.cards || st.p.cards.length < 2) continue;
    try { sc[st.seat] = H.board && H.board.length >= 3 ? Engine.evalHand(st.p.cards.concat(H.board)) : -Engine.prePct(st.p.cards[0], st.p.cards[1]); } catch (e) { continue; }
    if (sc[st.seat] > best) best = sc[st.seat];
  }
  for (const k in sc) out[k] = sc[k] >= best;
  return out;
}
/* 보드 카드가 한 장 깔릴 때마다: 깐 사람들은 그 카드를 지켜보다가, 판세가 뒤집히면 한숨 돌리거나 움찔한다 */
function watchBoard(nb) {
  const spot = spots.board(Math.min(4, nb - 1)), H = window.Game && Game.hand, full = !H || !H.board || nb >= H.board.length;
  let any = false;
  for (const st of ST) if (st && st.runout && !st.self && !st.gone) { any = true; gaze(st, spot, rnd(2400, 3400)); if (full) st.seeAt = clock + rnd(380, 820) * st.man.pace; }
  return any;
}
function feel(st) {
  const now = standing()[st.seat], was = st.ahead, f = st.fig, H = window.Game && Game.hand, river = H && H.board && H.board.length >= 5;
  st.seeAt = 0;
  if (now === undefined) return;
  st.ahead = now;
  if (st.script || quiet()) return;
  if (was === null) { if (!now && chance(0.5)) gaze(st, P3D.showPose ? V(P3D.showPose(st.seat, 0).x, TOP, P3D.showPose(st.seat, 0).z) : st.s.cards, 900); return; }
  if (now && !was) { f.emote('nod', { ms: 700 }); gaze(st, rival(st), 1500); }                    // 뒤집었다: 숨을 내쉰다
  else if (!now && was) {                                                                          // 뒤집혔다: 움찔
    if (st.man.id === 'lag' || st.man.id === 'station') f.emote('shake', { ms: 800 }); else gaze(st, st.s.cards, 1300);
    f.grip(chance(0.5) ? 'L' : 'R', 'fist', 220);
  } else if (now && river && chance(0.5)) f.emote('nod', { ms: 600 });
}

/* ───────────── 기다리는 동안 ───────────── */
function fidget(st) {
  const m = st.man, g = st.p.stackGroup, f = st.fig;
  const free = mayTidy && !f.isBusy('R') && !underDealer(st) && !nextBusy(st, 2200, true);                    // 팟을 건네고 치우는 동안에는 칩에 손대지 않는다(받을 칩이 저절로 섞여 들어간다)
  if (m.riffle && free && chance(m.riffle) && canRiffle(g) && roomToRiffle(st)) { run(st, riffleCore); return; }
  const r = Math.random();
  if (r < 0.4) gaze(st, st.s.cards, rnd(700, 1300));                     // 자기 카드를 한 번 내려다본다
  else if (r < 0.7) gaze(st, seats[(Math.random() * seats.length) | 0].eye, rnd(900, 1800));
  else if (free && !Chips.busy(g) && (g.userData.amount || 0) >= 50) run(st, k => countChips(k, 700));     // 칩 꼭대기를 만지작거린다
}

/* ───────────── 차례 표시: 그 자리 펠트에 떨어지는 따뜻한 빛 ───────────── */
let pool = null, poolSeat = -1, poolK = 0;
function buildPool() {
  const tex = P3D.canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.62)'); gr.addColorStop(0.7, 'rgba(255,255,255,.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  pool = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex, color: 0xffbe78, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  pool.rotation.order = 'YXZ'; pool.rotation.x = -PI / 2; pool.scale.set(0.66, 0.5, 1); pool.renderOrder = -1; pool.visible = false;
  scene.add(pool);
}
function stepPool(dt) {
  const want = turnSeat >= 0 && poolSeat === turnSeat ? 1 : 0;
  poolK += (want - poolK) * (1 - Math.exp(-dt / (want ? 260 : 130) / clamp(P3D.speed, 0.05, 1)));
  if (poolSeat !== turnSeat && poolK < 0.03) {
    poolSeat = turnSeat;
    if (poolSeat >= 0) { const s = seats[poolSeat], c = at(s, 0.3, 0.02, 0.0003); pool.position.copy(c); pool.rotation.y = s.heading; }
  }
  pool.visible = poolK > 0.01;
  pool.material.opacity = 0.26 * poolK;
}

/* 흐트러진 칩이 있고 한가하면 정리한다. 판이 끝난 뒤에는 딜러가 패를 다 걷을 때까지(tidy(true)) 기다린다 */
let mayTidy = true;
const canTidy = st => mayTidy || !!st.gave;                                    // 제 패를 이미 내놓은 나(takePot)는 딜러가 다 걷기를 기다리지 않는다
function resume(st, dt) {
  if (P3D.reduced && canTidy(st) && !st.script && !st.busy) { const g = st.p.stackGroup; if (Chips.loose(g) && !Chips.busy(g)) Chips.neat(g); }      // 동작 줄이기에서는 손이 쌓지 않는다: 딴 칩이 흐트러진 채 남아 새 카드를 덮지 않게 바로 가지런히
  if (!canTidy(st) || st.gone || st.out || st.script || st.busy || turnSeat === st.seat || quiet() || !allowed(st) || !Chips.loose(st.p.stackGroup) && !st.wide) { st.tidyT = Math.max(st.tidyT, mayTidy ? 400 : 30); return; }
  if ((st.tidyT -= dt) > 0) return;
  if (!st.self && nextBusy(st, 900, true)) { st.tidyT = 80; return; }
  if (!Chips.loose(st.p.stackGroup)) { if (Chips.busy(st.p.stackGroup)) { st.tidyT = 60; return; } if (st.self && cardsHome(st)) { st.tidyT = 300; return; } if (!spread(st, 0.012)) { st.wide = false; return; } }      // 칩을 내느라 손가락에 밀려 벌어진 기둥만 남았다: 많이 벌어졌을 때만 다시 모은다
  st.tidyT = 1500; run(st, tidyScript);
}

/* ───────────── 매 프레임 ───────────── */
function frame(dt, now) {
  const sp = P3D.speed, calm = sp >= 0.5 && !P3D.reduced && idleOn, dtv = dt / spK();
  clock += dt / clamp(sp, 0.05, 1);
  /* 공용 카드가 깔리면 다들 그쪽을 본다. 걷히면(새 판) 런아웃 자세를 푼다 */
  const nb = window.Game && Game.boardCards ? Game.boardCards.length : 0;
  if (nb !== boardN) {
    if (nb > boardN) { const ro = watchBoard(nb); notice(-1, spots.board(Math.min(4, nb - 1)), ro ? 3200 : 2300, 1.3); }
    else if (nb === 0) for (const st of ST) if (st && st.runout) setRunout(st, false);
    boardN = nb;
  }
  /* 내가 카드를 쪼고 있으면 누군가 이따금 힐끗 본다 */
  if (calm && window.Squeeze && Squeeze.active) {
    sqzT -= dt;
    if (sqzT <= 0) {
      sqzT = rnd(1800, 4200);
      const st = ST[1 + ((Math.random() * (ST.length - 1)) | 0)];
      if (st && !st.gone && !st.script && chance(st.man.nosy)) { st.attV.copy(seats[0].eye); st.attFrom = clock; st.attUntil = clock + rnd(900, 2300); }
    }
  }
  for (const st of ST) if (st && st.script) st.script.tv += dtv;
  stepDrives(dtv);                                                            // 손을 직접 모는 몸짓(칩의 길을 따라가기)
  for (let i = 1; i < ST.length; i++) {
    const st = ST[i];
    if (!st || st.gone) continue;
    if (st.seeAt && nb && window.Game && Game.openN < nb) st.seeAt = Math.max(st.seeAt, clock + 260 * st.man.pace);      // 카드가 다 펼쳐지기 전에는 반응하지 않는다
    if (st.seeAt && clock >= st.seeAt) feel(st);
    let tgt = null;
    if (st.out) st.gazeOn = false;                                              // 탈락한 사람은 고개를 떨군 채 아무도 보지 않는다
    else if (st.gazeOn && clock < st.gazeUntil) tgt = st.gazeNull ? null : st.gazeV;
    else {
      st.gazeOn = false;
      if (clock >= st.attFrom && clock < st.attUntil) tgt = st.attV;
      else if (st.runout && nb) tgt = spots.board(Math.min(4, nb - 1));       // 패를 까 놓은 사람은 보드에서 눈을 떼지 않는다
      else if (turnSeat >= 0 && turnSeat !== st.seat) {
        if (clock >= st.watchNext) { st.watching = chance(st.man.watch); st.watchNext = clock + rnd(1400, 4200); }
        if (st.watching) tgt = seats[turnSeat].eye;
      }
    }
    st.fig.lookAt(tgt);
    st.fig.update(dt, now);
    if (st.over && !st.script && !st.busy && !st.fig.isBusy('L') && !st.fig.isBusy('R')) overOwn(st);
    resume(st, dt);
    if ((st.restT = (st.restT || 0) - dt) <= 0 && !st.script && !st.busy) { st.restT = 400 + 200 * Math.random(); homeRest(st, 'L'); homeRest(st, 'R'); }      // 칩 더미가 커지면 손도 비켜 앉는다
    if (calm && !st.script && !st.busy && !st.out && !st.runout && turnSeat !== st.seat) {
      st.fidT -= dt;
      if (st.fidT <= 0) { st.fidT = rnd(st.man.fid[0], st.man.fid[1]); fidget(st); }
    }
  }
  if (!(window.Squeeze && Squeeze.hands)) self.update(dt, now);                 // 쪼는 동안에는 squeeze.js 가 카드를 휜 바로 뒤에 부른다(손이 카드보다 한 프레임 늦지 않게)
  resume(ST[0], dt);
  stepJobs(dtv);                                                              // 손에 든 카드는 방금 정해진 손 자세를 따라간다
  stepPool(dt);
}

const Actors = window.Actors = {
  CAST,
  get self() { return self; },
  get idle() { return idleOn; },
  set idle(b) { idleOn = !!b; },
  init(list) { buildPool(); this.reseat(list); P3D.onFrame(frame); },
  /* 사람들을 (다시) 앉힌다: 처음 한 번, 그리고 인원·자리를 바꿀 때 판 사이에. 앞의 모형은 치운다 */
  reseat(list) {
    for (const st of ST) if (st) { st.gen++; st.script = null; st.gone = true; clearGuard(st); st.fig.dispose(); }
    players = list; ST.length = 0; FOLD_AT.length = 0; turnSeat = poolSeat = -1; poolK = 0; boardN = 0;
    const me = seats[0]; SQZ_CAM.set(me.cards.x + me.normal.x * 0.30, TOP + 0.125, me.cards.z + me.normal.z * 0.30);
    People.piles = players.flatMap(p => [{ group: p.stackGroup, seat: p.seat, bet: false }, { group: p.betGroup, seat: p.seat, bet: true }]);      // 손·팔이 피할 칩 더미. 사람을 만들기 전에 바꾼다(만들면서 치운 더미를 되살리지 않게)
    for (const p of players) {
      if (p.isHuman) continue;
      sit(p, CAST[p.wear ? +p.wear[0] : p.look || p.id] || CAST[1]);
    }
    self = People.create({ role: 'self', position: V(CAM_POS.x, 0, CAM_POS.z), facing: me.heading + PI, seat: 0 });
    ST[0] = newState(players[0], self, SELF_MAN, true);
    for (const st of ST) if (st && !st.self) { homeRest(st, 'L'); homeRest(st, 'R'); if (st.p.chips <= 0) { if (st.p.left || window.Net && Net.on) { st.out = true; setGone(st, true); } else setOut(st.p, true); } }
  },
  turn(p) {
    turnSeat = p ? p.seat : -1;
    if (p && p.isHuman) Sfx.play('turn');
  },
  act(p, r) {
    const st = ST[p.seat];
    if (!st) return Promise.resolve();
    st.actAt = -1; if (st.self) overOwn(st, true);      // 칩을 내든 두드리든 접든, 내 팔뚝은 내 높은 기둥 위로 지나간다(손이 돌아올 때까지 켜 둔다)
    if (r.type === 'fold' || r.type === 'muck') return actFold(st, r.type === 'muck');
    if (r.type === 'check') return actCheck(st);
    if (st.self) return actChips(st, r).then(() => { settleMine(st, 0); });      // 내 칩은 낸 자리에서 바로 제 칸에 선다(나중에 테이블링할 때 혼자 모이지 않는다)
    return actChips(st, r);
  },
  think(p, d) {
    const st = ST[p.seat], T = d.thinkMs || 0, done = sleep(T);
    if (st) st.actAt = clock + T;
    if (st && !st.self && !quiet() && allowed(st) && T > 350) run(st, k => thinkScript(k, d, T));
    else if (st) st.peeked = true;
    return done;
  },
  /* 누가 손을 뻗어 놓았나(dist(x, z) = 딜러 팔이 갈 길에서 먼 정도). 거두는 중인 손은 들려 있어 팔꿈치에 걸리므로 더 넉넉히 본다.
   * 칩을 내거나 두드리는 사람은 곧 손이 갈 자리(way)까지, 패를 들춰 보는 사람은 그 자리(look)까지, 손이 나와 있으면 그 아래팔까지 본다. me = 나만 */
  handIn(dist, gap, me, soon) {
    /* soon(접은 패를 걷으러 갈 때): 이제 막 차례가 오는데 아직 제 패를 못 본 사람은 곧 두 손으로 들춰 본다. 그 자리도 나온 손으로 친다 */
    let nx = null; if (soon && window.Game && Game.turn >= 0) for (let i = 0; i < ST.length && !nx; i++) { const q = ST[(Game.turn + i) % ST.length]; if (q && !q.p.folded && hasCards(q.p)) nx = q; }
    if (nx && !nx.self && !nx.gone && !nx.peeked && !nx.look && (dist(nx.s.cards.x, nx.s.cards.z) < gap)) return true;
    for (const st of ST) if (st && !st.gone && (st.self || !me)) {
      if (st.way && st.busy && st.script) for (const q of st.way) if (dist(q.x, q.z) < gap) return true;
      if (st.look) for (const q of st.look) if (dist(q.x, q.z) < gap) return true;
      for (const h of ['L', 'R']) if (st.fig.isBusy(h)) {
        const a = st.fig._dbg.arms[h], back = a.mode === 'resting'; if (!back && !st.script) continue;
        const p = st.fig.handPos(h), c = a.caps; if (dist(p.x, p.z) < gap + (back ? 0.07 : 0)) return true;
        for (let i = 0; i < 2; i++) if (dist(lerp(c[144], c[147], i * 0.45), lerp(c[146], c[149], i * 0.45)) < gap - 0.025) return true;      // 팔꿈치 쪽 아래팔
      }
    }
    return false;
  },
  /* 칩을 통째로 새로 놓기 직전(새 게임·테이블 바꾸기): 하던 정리를 그만두고 쥐고 있던 지난 칩은 없앤다 */
  renew() { for (const st of ST) if (st) { st.wide = false; st.gave = null; if (Grip.toss(st.fig) || st.script && !st.gone && !st.out) halt(st); } },
  peek, showCards, pushIn, turnDown, buttonArm, passButton, takeButton, slideBet, react, still(p) { mayTidy = false; const st = ST[p.seat]; if (st) { st.gave = null; st.wide = false; return run(st, async () => {}); } }, takePot, gave(p) { return ST[p.seat] && ST[p.seat].gave; },
  canGive, pullBet, tidy(on) { mayTidy = !!on; for (const st of ST) if (st) { if (!on) st.gave = null; else if (!st.gave) st.tidyT = 150 + 250 * Math.random(); } }, takeBack, setOut, leave, recast, foldPose, shownPose,
  runout(seat) { const st = ST[seat]; return !!(st && st.runout); },
  /* 화면이 어두운 동안(빈자리에 사람이 와 앉을 때): 흐트러져 있던 딴 칩을 가지런한 더미로. 정리하던 손은 쥔 것을 내려놓고 쉰다 */
  async neaten() {
    const L = ST.filter(st => st && !st.gone && Chips.loose(st.p.stackGroup)); if (!L.length) return;
    for (const st of L) if (st.script) halt(st);
    await sleep(420);                                                          // 쥐고 있던 묶음이 더미로 내려앉을 틈
    for (const st of L) if (!st.busy && !Chips.busy(st.p.stackGroup)) Chips.neat(st.p.stackGroup);
  },
  /* 쓸어 와서 아직 못 쌓은 칩이 그 사람의 카드 받을 자리를 덮고 있나(판을 새로 돌리기 전에 game.js 가 잠깐 기다린다) */
  covered(seat) { const st = ST[seat]; return !!st && !st.gone && !st.out && !quiet() && allowed(st) && canTidy(st) && Chips.columnsOf(st.p.stackGroup).some(c => c.loose && onSpot(st.s, c.x, c.z)); },
  manner(seat) { return ST[seat] ? ST[seat].man : null; },
  busy(p) { const st = ST[p.seat]; return !!(st && st.busy); },
  /* 말하는 사람(mood.js): ms 동안 v 를 보고(null 이면 보던 대로), 남들은 heads 의 확률로 말하는 사람을 쳐다본다 */
  look(p, v, ms, heads) { const st = ST[p.seat]; if (!st || st.self || st.gone || quiet()) return; if (v && !st.out) gaze(st, v, ms); if (heads) notice(st.seat, st.s.eye, ms, heads); },
  _dbg: { foldArm, foldPlan, tossPlan, cardsHit, cardsWay, cardAt, shoveObst, foldPose, cardHit, at, elbowOf, ST, JOBS, DRV, faceSeen, get clock() { return clock; }, plan: seat => bestShove(ST[seat], Chips.columnsOf(ST[seat].p.stackGroup)),
    riffle: seat => run(ST[seat], riffleCore), count: (seat, ms) => run(ST[seat], k => countChips(k, ms || 1200)), square: (seat, one) => run(ST[seat], k => squareScript(k, one)), fidget: seat => fidget(ST[seat]) },
};
})();
