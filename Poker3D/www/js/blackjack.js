/* blackjack.js — 옆 테이블의 블랙잭.  전역: Blackjack
 *
 *   lounge.js 에 꽂는 자리 하나다. 일어나기·걸어가기·조작부·지갑은 lounge.js 가 맡고 여기에는 규칙과 테이블만 있다.
 *   Blackjack.request()     Lounge.request('bj') 과 같다.   Blackjack.here / wanted / leave() 도 마찬가지
 *   Blackjack.total(cards) → {n, soft}    패의 합
 *
 * 규칙: 6덱 슈, 딜러는 모든 17에서 멈춤, 블랙잭 3:2, 인슈어런스 2:1, 아무 두 장이나 더블, 같은 값 스플릿(네 패까지, 스플릿 뒤 더블 가능),
 *   베팅은 한 판 10 ~ 10,000. 에이스를 나누면 한 장씩만 받고 그 21은 블랙잭으로 치지 않는다. 딜러는 A·10 을 보이면 먼저 블랙잭인지 확인한다.
 *
 * 좌표: 테이블마다의 로컬 좌표가 포커 테이블의 세계 좌표와 같은 모양이다(+z 내 쪽, 딜러 -z). w(x, z) 가 세계 좌표로 바꾼다.
 */
(function () {
'use strict';
const T = THREE, { TOP, TB, scene, V, tween, sleep } = P3D, PI = Math.PI, SIT = TB + P3D.EYE_BACK;      // SIT = 테이블 가운데에서 앉은 눈까지
const AT = Scene3D.BJ, RY = AT.ry, COS = Math.cos(RY), SIN = Math.sin(RY);
const w = (x, z, y) => V(AT.x + x * COS + z * SIN, y === undefined ? TOP : y, AT.z - x * SIN + z * COS);
const fmt = n => Game.fmt(n), { say, note, buttons, ask, hud } = Lounge;
const SHOE = [0.54, -0.369], SHOE_RY = -1.134, DISCARD = [-0.5, -0.34], TRAY_Z = -0.485, MIN = 10, MAX = 10000, MAX_HANDS = 4;      // MAX: 한 손에 쥐고 옮길 수 있는 만큼(그보다 많으면 칩이 저절로 나른다)
const CARD_Z = 0.025, BET_Z = 0.147, DEAL_Z = -0.24;      // 베팅 자리는 딜러 손이 닿는 데까지

let fig = null, busy = false, tidyC = null;
let shoe = [], hands = [], cur = -1, dealer = [], hole = false, bet = 0, lastBet = 100, stack = null, house = null, betPile = null, insPile = null, trays = [], self = null, el = {};
const me = () => Game.players[0];

/* ───────────── 규칙 ───────────── */
const rank = id => id % 13;                                   // 0 = 2 … 8 = 10, 9 J, 10 Q, 11 K, 12 = A (Engine.RANKS 순서)
const val = id => { const r = rank(id); return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };
function total(cards) {
  let n = 0, a = 0;
  for (const c of cards) { const v = val(c); n += v; if (v === 11) a++; }
  while (n > 21 && a) { n -= 10; a--; }
  return { n, soft: a > 0 };
}
const ids = l => l.map(c => c.id);
const isBJ = l => l.length === 2 && total(ids(l)).n === 21;
function fill() {
  shoe = [];
  for (let d = 0; d < 6; d++) for (let i = 0; i < 52; i++) shoe.push(i);
  for (let i = shoe.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)), t = shoe[i]; shoe[i] = shoe[j]; shoe[j] = t; }
}

/* ───────────── 테이블 위 물건 ───────────── */
function arcText(g, str, cx, cy, r, size, S, gap) {
  g.font = '700 ' + size * S + 'px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const ws = [...str].map(ch => g.measureText(ch).width + gap * S), sum = ws.reduce((a, b) => a + b, 0);
  let s = -sum / 2;
  [...str].forEach((ch, i) => {
    const a = (s + ws[i] / 2) / (r * S); s += ws[i];
    g.save(); g.translate(cx + r * S * Math.sin(a), cy + r * S * Math.cos(a)); g.rotate(-a); g.fillText(ch, 0, 0); g.restore();
  });
}
function buildFelt() {
  const S = 900, W = 2.2 * S, H = 1.24 * S, X = x => (x + 1.1) * S, Z = z => (z + 0.6) * S;
  const tex = P3D.canvasTex(W, H, g => {
    g.fillStyle = '#17466b'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.028)' : 'rgba(0,0,0,.05)'; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
    g.fillStyle = '#ecc766'; arcText(g, 'BLACKJACK PAYS 3 TO 2', X(0), Z(-0.995), 0.872, 0.05, S, 0.006);
    g.fillStyle = 'rgba(243,236,221,.85)'; arcText(g, 'Dealer stands on all 17s', X(0), Z(-0.995), 0.924, 0.026, S, 0.002);
    g.strokeStyle = 'rgba(243,236,221,.75)'; g.lineWidth = 0.0035 * S;
    for (const x of [-0.72, -0.38, 0, 0.38, 0.72]) {
      const z = x ? -0.53 + 0.69 * Math.sqrt(1 - Math.pow(x / 0.88, 2)) : BET_Z;
      g.beginPath(); g.arc(X(x), Z(z), 0.052 * S, 0, PI * 2); g.stroke();
    }
    g.strokeStyle = '#ecc766'; g.beginPath(); g.arc(X(0), Z(BET_Z), 0.06 * S, 0, PI * 2); g.stroke();
  });
  const geo = new T.ShapeGeometry(Scene3D.bjShape(0.02), 48), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 1.1) / 2.2, 1 - (-p.getY(i) + 0.6) / 1.24);
  geo.rotateX(-PI / 2);
  const m = new T.Mesh(geo, new T.MeshStandardMaterial({ map: tex, roughness: 0.94, envMapIntensity: 0.35 }));
  m.position.copy(w(0, 0)); m.rotation.y = RY; m.receiveShadow = true; scene.add(m);
}
function buildProps() {
  const g = new T.Group(); g.position.copy(w(0, 0)); g.rotation.y = RY; scene.add(g);
  const dark = new T.MeshStandardMaterial({ color: 0x17120f, roughness: 0.35 }), red = new T.MeshStandardMaterial({ color: 0x5a1218, roughness: 0.4 });
  const box = (sx, sy, sz, x, y, z, mat, ry) => { const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.rotation.y = ry || 0; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  /* 슈(카드 상자)와 버림 상자 */
  const sh = new T.Group(); sh.position.set(SHOE[0], 0, SHOE[1]); sh.rotation.y = SHOE_RY; g.add(sh);
  const add = (sx, sy, sz, x, y, z, mat, rx) => { const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.rotation.x = rx || 0; m.castShadow = m.receiveShadow = true; sh.add(m); };
  add(0.1, 0.085, 0.2, 0, 0.0425, -0.05, dark); add(0.094, 0.05, 0.012, 0, 0.03, 0.06, red, -0.5); add(0.074, 0.004, 0.05, 0, 0.012, 0.075, new T.MeshStandardMaterial({ color: 0xf3ecdd, roughness: 0.6 }));
  inShoe(Cards.make(0), 0);                                     // 슈 입에 나와 있는 다음 장
  box(0.1, 0.012, 0.13, DISCARD[0], 0.006, DISCARD[1], dark); box(0.1, 0.07, 0.008, DISCARD[0], 0.035, DISCARD[1] - 0.064, red);
  /* 딜러 칩 트레이 */
  box(0.4, 0.012, 0.1, 0, 0.006, TRAY_Z, dark);
  [[-0.15, 1000], [-0.09, 500], [-0.03, 100], [0.03, 100], [0.09, 25], [0.15, 5]].forEach(([x, d]) => {
    const pl = Chips.makePile(w(x, TRAY_Z, TOP + 0.012), RY, { kind: 'bet' }), k = [5, 25, 100, 500, 1000].indexOf(d), comp = [0, 0, 0, 0, 0];
    comp[k] = 9; Chips.setComposition(pl, comp); trays[k] = trays[k] || pl;
  });
  stack = Chips.makePile(w(0.195, 0.335), RY, { kind: 'stack', row: 6 });      // 여섯 기둥까지 한 줄로: 두 줄이면 손가락이 들어갈 틈이 없다
  house = Chips.makePile(w(0, -0.39), RY, { kind: 'bet' });
  betPile = Chips.makePile(w(0, BET_Z), RY, { kind: 'bet' });
  insPile = Chips.makePile(w(0.115, 0.2), RY, { kind: 'bet' });      // 베팅의 오른쪽: 놓는 팔이 카드와 베팅 위를 가로지르지 않는다
}

/* ───────────── 딜러와 카드 ───────────── */
const REST = { L: [0.105, -1.1], R: [-0.105, 1.1] };            // 트레이 앞에서 쉬는 손: [x, 손목 각]
function makeDealer() {
  if (fig) return;
  fig = People.create({ role: 'dealer', position: w(0, -(TB + 0.145), 0), facing: RY, table: Object.assign({ lip: -0.59 }, AT), look: { cast: 'yeji', build: 'f', hairStyle: 'bun' } });
  fig.setRise({ up: 0.07, fwd: 0.1, side: 0.12, lean: 0.85 });
  for (const h of ['L', 'R']) fig.setRest(h, w(REST[h][0], -0.36), { yaw: REST[h][1] });
  /* 처음 보일 때 이미 손을 얹고 서 있게(카운터 직원과 같다): 쉬는 자리에 바로 놓고, 몸의 스프링이 가라앉을 때까지 미리 풀어 둔다 */
  for (const h of ['L', 'R']) { const a = fig._dbg.arms[h]; a.G.copy(a.custom.G); a.yawFix = a.custom.yaw; fig.rest(h, 1); }
  const t = performance.now(); for (let i = 0; i < 45; i++) fig.update(16, t); fig.group.visible = false;
}
/* 내 몸: 칩을 놓고 걷는 내 손이 보인다 */
function makeSelf() {
  if (self) return;
  self = People.create({ role: 'self', position: w(0, SIT, 0), facing: RY + PI, table: AT });
  self.setRest('L', w(-0.3, 0.6, TOP + 0.02), { yaw: -0.5 }); self.setRest('R', w(0.36, 0.53, TOP + 0.02), { yaw: 0.35 });
  self.rest('L', 1); self.rest('R', 1); self.group.visible = false;
}
const calm = () => P3D.reduced || P3D.speed < 0.05;
function reach(h, x, z, ms, grip) { if (fig && !calm()) fig.reach(h, w(x, z, TOP + 0.012), ms, { grip: grip || 'relaxed', lift: 0.03 }); }
function rest() { if (fig && !calm()) { if (!dealing) toRest('L', 420); toRest('R', 420); } }
const MY_S = 1.36, HIS_S = 1.4, STEP = 0.031, EDGE = 0.004;      // 카드 크기(앉은 자리에서 숫자가 또렷하게)와 겹쳐 놓는 간격, 손끝이 무는 깊이
/* 나눈 패의 자리: 있던 패는 그대로 두고 새 패만 가까운 빈자리로 간다 — 오른쪽(칩을 놓는 내 팔이 카드 위를 가로지르지 않는다), 왼쪽, 그다음은 윗줄. 이미 놓인 카드와 걸어 둔 칩은 비키지 않는다 */
const SEATS = [[0.205, -0.02], [-0.205, -0.02], [0.1025, -0.15], [-0.1025, -0.15]];
function seatFor(h) {
  const far = s => Math.hypot(s[0] - h.x, s[1] - h.z) + (s[1] < -0.1 ? 0.06 : 0);
  return SEATS.filter(s => !hands.some(k => k.x === s[0] && k.z === s[1])).sort((a, b) => far(a) - far(b))[0];
}
const lay = (x, y, z, up, s) => { const p = w(x, z); return { x: p.x, y: TOP + 0.0014 + y, z: p.z, rx: up ? -PI / 2 : PI / 2, ry: up ? RY : RY + PI, s, at: [x, z] }; };
/* 먼저 놓인 카드는 새 카드가 와도 제자리에 있다: 새 카드가 오른쪽에 겹쳐 놓인다(나눈 패는 옆 패를 덮지 않는 데까지만) */
const fanX = (h, j) => Math.min((j - 0.5) * STEP, hands.length < 2 ? 1 : h.x > 0.2 ? 0.06 : 0.09);
const handPose = (i, j) => lay(hands[i].x + fanX(hands[i], j), j * 0.0009, CARD_Z + hands[i].z - j * (hands[i].z < -0.1 ? 0.004 : 0.013), true, MY_S);
const dealerX = j => j < 2 ? (j - 0.5) * 0.1 : 0.068 + (j - 1) * 0.04;
const dealerPose = j => lay(dealerX(j), Math.max(0, j - 1) * 0.0009, DEAL_Z, !(j === 1 && hole), HIS_S);

/* ── 손끝에 매달린 카드 ──
 * 엄지와 검지로 카드의 긴 변을 집고, 뒤집을 때는 그 변을 축으로 카드가 돈다(홀덤 딜러가 플랍을 세워 뒤집는 손놀림). 손은 사람 모형이 움직이고 카드는 매 프레임 실제 손끝을 따라온다.
 *   { m 카드, h 손, sg 왼손 1 · 오른손 −1(카드가 도는 쪽), y0 → y1 카드 방향, a0 → a1 손끝에서 카드 가운데까지 변을 따라 잰 거리, s0 → s1 크기, d0 → d1 손끝 높이 − 카드 높이, flip, k 진행 } */
const held = [], hv = new T.Vector3(), ha = new T.Vector3(), Q_BACK = new T.Quaternion(), hq = new T.Quaternion(), he = new T.Euler(0, 0, 0, 'YXZ'), UP = V(0, 1, 0);
const mj = t => t * t * t * (10 + t * (-15 + 6 * t)), mix = (a, b, t) => a + (b - a) * t;
function heldStep() {
  for (const f of held) {
    if (f.pile) { self.hand(f.h).getWorldPosition(hv); f.m.position.set(hv.x + f.ox, f.m.position.y, hv.z + f.oz); continue; }
    if (f.push) { fig.hand(f.h).getWorldPosition(hv); f.m.position.set(hv.x + f.ox, mix(f.y0, f.y1, f.k) + f.up * Math.sin(PI * f.k), hv.z + f.oz); if (f.turn) f.m.rotation.y = f.r0 + f.turn * f.k; continue; }
    const k = f.k, th = f.flip ? PI * k * k * (3 - 2 * k) : 0, yaw = mix(f.y0, f.y1, k), a = mix(f.a0, f.a1, k), s = mix(f.s0, f.s1, k), r = Cards.W * s / 2 - EDGE, c = Math.cos(yaw), n = Math.sin(yaw), d = f.sg * r * Math.cos(th);
    fig.hand(f.h).getWorldPosition(hv);
    f.m.position.set(hv.x + c * d + n * a, Math.max(TOP + 0.0014, hv.y - mix(f.d0, f.d1, k) - r * Math.sin(th)), hv.z - n * d + c * a);
    f.m.quaternion.setFromAxisAngle(ha.set(n, 0, c), -f.sg * th).multiply(hq.setFromEuler(he.set(PI / 2, yaw + PI, 0))); f.m.scale.setScalar(s);
  }
}
const letGo = m => { const i = held.findIndex(f => f.m === m); if (i >= 0) held.splice(i, 1); };
/* 손끝에서 놓인 카드가 남은 1 cm 남짓을 미끄러져 제자리에 납작하게 눕는다 */
function settleCard(m, to, ms) {
  letGo(m); const p0 = m.position.clone(), q0 = m.quaternion.clone(), q1 = new T.Quaternion().setFromEuler(new T.Euler(to.rx, to.ry, 0, 'YXZ')), s0 = m.scale.x;
  return P3D.animate(ms, e => { if (m.userData.disposed) return; m.position.set(mix(p0.x, to.x, e), mix(p0.y, to.y, e), mix(p0.z, to.z, e)); m.quaternion.slerpQuaternions(q0, q1, e); m.scale.setScalar(mix(s0, to.s, e)); }, { ease: t => t * (2 - t) })
    .then(() => { if (!m.userData.disposed) m.rotation.set(to.rx, to.ry, 0); });
}
/* 손 h 의 끝에 카드를 물려 to 까지 옮긴다. grip = 손끝이 무는 자리(변을 따라 a1) */
const TIP = 0.0035;                                             // 놓을 때 손끝 접점과 카드의 높이 차
async function carryCard(m, h, to, o) {
  const sg = h === 'L' ? 1 : -1, r1 = Cards.W * to.s / 2 - EDGE, side = o.flip ? 1 : -1, f = { m, h, sg, y0: o.y0, y1: RY, a0: o.a0, a1: o.a1, s0: m.scale.x, s1: to.s, d0: o.d0, d1: TIP, flip: o.flip, k: 0 };
  const goal = w(to.at[0] + sg * side * r1, to.at[1] - o.a1, to.y + TIP);
  held.push(f); P3D.animate(o.ms, e => { f.k = e; }, { ease: mj });
  await fig.reach(h, goal, o.ms, { grip: 'pinch', yaw: o.yaw, lift: o.lift });
  await arrive(fig, h, goal, 0.014);
}
/* ── 카드 돌리기 ── 왼손이 슈 입의 카드를 집어 낮게 끌고 가며 뒤집어 놓고, 다음 장을 가지러 슈로 돌아간다 */
const SHOE_YAW = SHOE_RY + PI, TIP0 = [0.036, 0.085], IN_SHOE = 0.05;      // 슈 틀에서 손끝이 닿는 자리(x, z)와 나와 있는 카드의 가운데 z
const inShoeAt = (x, z, y) => { const c = Math.cos(SHOE_RY), n = Math.sin(SHOE_RY); return w(SHOE[0] + x * c + z * n, SHOE[1] - x * n + z * c, TOP + y); };
function inShoe(m, lift) { m.position.copy(inShoeAt(0, IN_SHOE, 0.0152 + lift)); m.rotation.set(PI / 2, RY + SHOE_YAW + PI, 0); m.scale.setScalar(1.1); return m; }
let dealing = false, shoeHand = null;                            // 판이 도는 동안 왼손은 슈 위에서 쉰다
/* 쉬는 자리에도 '놓아 둔' 손으로 간다: fig.rest 로 두면 내 팔이 다가올 때 손을 멀리 빼서 트레이의 칩 속으로 들어간다 */
function toRest(h, ms) { if (h === 'L') shoeHand = null; return fig.reach(h, w(REST[h][0], -0.36), ms, { grip: 'relaxed', yaw: REST[h][1], lift: 0.02 }); }
function toShoe(ms, lift) {
  if (!fig || calm()) return Promise.resolve();
  return shoeHand = shoeHand || fig.reach('L', inShoeAt(TIP0[0], TIP0[1], 0.019), ms, { grip: 'pinch', yaw: 0.9, lift: lift || 0.035 });
}
async function draw(list, pose, j) {
  if (!shoe.length) fill();
  const id = shoe.pop();
  if (!calm() && fig) await toShoe(260);
  const mesh = inShoe(Cards.make(id), 0.0008); list.push({ id, mesh });
  const to = pose(j), s = mesh.position.clone(), d = Math.hypot(to.x - s.x, to.z - s.z), up = to.rx < 0;
  if (calm() || !fig) { Sfx.play('cardDeal', { pos: s }); await tween(mesh, to, 360, { arc: 0.04 }); labels(); return; }
  const ms = 120 + 225 * d;
  Sfx.play('cardDeal', { pos: s, ms: ms + 110, land: ms + (list === dealer ? -20 : 40) });      // 카드는 손에 들려 가다 내려놓일 때 닿는다(내 카드는 놓인 뒤 조금 더 밀려가며 눕는다)
  await carryCard(mesh, 'L', to, { ms, flip: up, y0: RY + SHOE_YAW, a0: TIP0[1] - IN_SHOE, a1: 0.05, d0: 0.003, yaw: up ? -0.6 : -0.75, lift: up ? Cards.W * to.s + 0.006 : 0.012 });
  settleCard(mesh, to, 70); labels();
  fig.grip('L', 'open', 60); shoeHand = null; toShoe((cur < 0 && list.length < 3 ? 85 : 190) + 195 * d, 0.1);
}
const drawHand = i => draw(hands[i].cards, j => handPose(i, j), hands[i].cards.length);
const drawDealer = () => draw(dealer, dealerPose, dealer.length);
/* 히든 카드: 오른손이 카드의 왼쪽 긴 변(내가 보기에 오른쪽)을 집어 세우고 그대로 넘겨 앞면으로 눕힌다 */
async function turnHole() {
  const m = dealer[1].mesh, to = dealerPose(1);
  if (calm() || !fig) { Sfx.play('cardFlip', { pos: m.position }); await tween(m, to, 380, { arc: 0.04 }); return; }
  const r = Cards.W * to.s / 2 - EDGE, a = 0.03;
  await fig.reach('R', w(to.at[0] + r, to.at[1] - a, to.y + TIP), 260, { grip: 'pinch', yaw: 0.6, lift: 0.03 });
  Sfx.play('cardFlip', { pos: m.position, ms: 310 });
  await carryCard(m, 'R', to, { ms: 340, flip: true, y0: RY, a0: a, a1: a, d0: TIP, yaw: 0.6, lift: Cards.W * to.s + 0.006 });
  settleCard(m, to, 60); fig.grip('R', 'open', 60); toRest('R', 420);
}
/* 펠트 위의 카드를 손끝으로 눌러 to 까지 민다. 멀면 살짝 들어 다른 카드를 넘어간다. on = 손끝이 카드에 닿은 때 */
async function slide(m, to, on) {
  if (calm() || !fig) { on(); await tween(m, to, 320, { arc: 0.02 }); return; }
  const p = m.position, x = (p.x - AT.x) * COS - (p.z - AT.z) * SIN, z = toZ(p.x, p.z), D = Math.hypot(to.at[0] - x, to.at[1] - z), h = to.at[0] > x ? 'L' : 'R';
  const ox = h === 'L' ? 0.022 : -0.022, oz = -0.11, up = D > 0.25 ? 0.02 : 0, ms = 200 + 520 * D, o = { grip: 'flat', pitch: 0.16, yaw: 0, lift: 0.04 };      // 편 손의 손끝은 접점에서 8.5 cm 앞
  if (h === 'L') shoeHand = null;
  await fig.reach(h, w(x + ox, z + oz, p.y + 0.006), 330, o);
  on(); Sfx.play('cardSlide', { pos: p }); fig.hand(h).getWorldPosition(hv);
  const f = { m, h, push: true, ox: p.x - hv.x, oz: p.z - hv.z, y0: p.y, y1: to.y, up, k: 0 };
  held.push(f); P3D.animate(ms, e => { f.k = e; }, { ease: mj });
  o.lift = up; await fig.reach(h, w(to.at[0] + ox, to.at[1] + oz, to.y + 0.006), ms, o);
  settleCard(m, to, 90); if (h === 'L') toShoe(300, 0.08); else toRest('R', 420);
}
/* 걷기: 딜러가 오른손으로 자기 패를 덮어 쥐고 내 패까지 차례로 쓸어 모아 버림 상자에 넣는다(몸 앞으로 도로 당기지 않으니 팔이 편하다). 카드는 손 밑에 붙어 다닌다.
 * next = 바로 다음 판을 시작한다: 왼손은 그사이 슈로 간다 */
let carry = null;
const cv = new T.Vector3();
function carryStep(dt) {
  if (!carry) return;
  const p = fig.hand('R').getWorldPosition(cv), k = 1 - Math.exp(-dt / 90);
  carry.forEach((c, i) => {
    c.ox += (0 - c.ox) * k; c.oz += (0 - c.oz) * k; c.mesh.scale.setScalar(c.mesh.scale.x + (1 - c.mesh.scale.x) * k);
    c.mesh.position.set(p.x + c.ox, Math.max(TOP + 0.0014 + i * 0.0006, p.y - 0.011), p.z + c.oz);
  });
}
async function clearCards(next) {
  const groups = hands.map(h => h.cards.slice()).concat([dealer.slice()]).filter(l => l.length), all = groups.flat();
  dealer = []; hole = false; const old = hands; hands = []; cur = -1; labels();
  if (!all.length) return;
  const d = w(DISCARD[0], DISCARD[1], WASTE_Y + wasteH(wasteN) + 0.001), tidy = () => { all.forEach(c => Cards.dispose(c.mesh)); wasteAt(wasteN + all.length); old.forEach(h => { if (h.pile !== betPile) Chips.dispose(h.pile); }); };
  const drop = (c, i, ms) => tween(c.mesh, { x: d.x, y: d.y + i * 0.0006, z: d.z, rx: PI / 2, ry: RY, s: 1 }, ms, { arc: 0.03 });
  if (calm() || !fig) { Sfx.play('cardSlide', { pos: w(0, 0) }); await Promise.all(all.map((c, i) => drop(c, i, 300))); tidy(); return; }
  if (next) toShoe(420); else fig.reach('L', w(0.27, -0.38), 260, { grip: 'relaxed', yaw: -0.9, lift: 0.02 });      // 카드를 걷는 오른손이 지나가게 왼손이 먼저 비켜 준다
  const mid = l => { const p = new T.Vector3(); for (const c of l) p.add(c.mesh.position); p.multiplyScalar(1 / l.length); p.y = TOP + 0.012; return p; };
  const lx = p => (p.x - w(0, 0).x) * Math.cos(RY) - (p.z - w(0, 0).z) * Math.sin(RY);      // 테이블 좌표의 x
  const mine = groups.slice(0, -1).map(l => ({ l, p: mid(l) })).sort((a, b) => lx(b.p) - lx(a.p)), dl = groups[groups.length - 1], seq = [{ l: dl, p: mid(dl) }].concat(mine);
  carry = []; overTray(true);
  try {
    let last = null;
    for (const g of seq) {
      const D = last ? last.distanceTo(g.p) : 0.3; last = g.p;
      await fig.reach('R', g.p, (230 + 380 * D), { grip: 'flat', lift: carry.length ? 0.004 : 0.03 });
      const p = fig.hand('R').getWorldPosition(cv);
      Sfx.play('cardSlide', { pos: g.p, vol: 0.6 });
      for (const c of g.l) { P3D.killTweens(c.mesh); carry.push(Object.assign(c, { ox: c.mesh.position.x - p.x, oz: c.mesh.position.z - p.z })); }
    }
    await fig.reach('R', w(DISCARD[0] + 0.03, DISCARD[1] + 0.02, d.y + 0.029), 380, { grip: 'flat', lift: 0.035 });
  } finally { carry = null; }
  await Promise.all(all.map((c, i) => drop(c, i, 170)));
  tidy(); overTray(false); rest();
}

/* ── 버림 더미와 새 슈 ── 걷은 카드는 버림 상자에 쌓인다(두께는 실제의 1/3). 슈가 얇아지면 오른손이 그 더미를 가져와 두 손으로 갈라 맞물려 섞고, 왼손이 슈 뒤로 넣는다 */
const MIX_Z = -0.3, SLABS = 12, WASTE_Y = TOP + 0.0125, wasteH = n => Cards.DECK_H * n / 156;
let waste = null, wasteN = 0, rig = null, slabs = [];
function wasteAt(n) {
  if (!waste) waste = Cards.makeDeck();
  n = Math.min(n, 240); const m = waste.children[0]; wasteN = n; m.visible = n > 0; m.scale.y = Math.max(0.01, n / 156); waste.visible = true;
  waste.position.copy(w(DISCARD[0], DISCARD[1], WASTE_Y + wasteH(n) / 2)); waste.rotation.y = RY;
}
const dirW = (x, z) => w(x, z, 0).sub(w(0, 0, 0));
/* 더미를 손 h 로 눌러 쥐고 (x, z) 로. up = 넘어가는 높이, turn = 가는 동안 도는 각 */
async function haulPack(h, x, z, H, ms, up, turn) {
  const p = waste.position; fig.hand(h).getWorldPosition(hv);
  const f = { m: waste, h, push: true, ox: p.x - hv.x, oz: p.z - hv.z, y0: p.y, y1: TOP + H / 2, up, r0: waste.rotation.y, turn, k: 0 }, q = w(x, z, TOP + H + 0.01); q.x -= f.ox; q.z -= f.oz;
  Sfx.play('cardSlide', { pos: p, vol: 0.6 }); held.push(f); P3D.animate(ms, e => { f.k = e; }, { ease: mj });
  await fig.reach(h, q, ms, { grip: 'hold', lift: up }); await arrive(fig, h, q, 0.012); letGo(waste);
}
async function mixShoe() {
  say('새 슈를 섞습니다'); fill();
  if (calm() || !fig) { Sfx.play('shuffle', { pos: w(SHOE[0], SHOE[1]) }); await sleep(1300); wasteAt(0); return; }
  if (wasteN < 100) wasteAt(100);
  const H = wasteH(wasteN), TH = H / SLABS, HK = SLABS / 2, L = Cards.H / 2, at = w(0, MIX_Z, TOP);
  const hands2 = (d, y, ms, lift) => { for (const s of [1, -1]) fig.reach(s > 0 ? 'L' : 'R', w(s * d, MIX_Z + 0.004, TOP + y), ms, { grip: 'hold', dir: dirW(-s * 0.32, 0.95), lift: lift || 0 }); };
  shoeHand = null; fig.lookAt(at); fig.reach('L', w(0.12, MIX_Z, TOP + 0.012), 440, { grip: 'relaxed', yaw: -0.5, lift: 0.04 });
  await fig.reach('R', w(DISCARD[0], DISCARD[1], WASTE_Y + H + 0.01), 330, { grip: 'hold', lift: 0.05 });
  await haulPack('R', 0, MIX_Z, H, 430, 0.03, PI / 2);
  if (!rig) {
    rig = new T.Group(); rig.rotation.y = RY + PI / 2; rig.position.copy(at); const src = waste.children[0];
    for (let i = 0; i < SLABS; i++) { const m = new T.Mesh(src.geometry, src.material); m.castShadow = m.receiveShadow = true; rig.add(m); slabs.push(m); Cards.live.add(m); }
  }
  for (const m of slabs) m.scale.y = 1 / SLABS * H / Cards.DECK_H;
  /* 조각 i 의 자리: u 테이블 x, y 펠트에서 잰 높이. bent = 바깥 끝을 축으로 안쪽 끝이 ph 만큼 들린 자세(s 뭉치가 있는 쪽, c 뭉치 가운데) */
  const lv = l => (l + 0.5) * TH, slab = (i, u, y, tilt) => { const m = slabs[i]; m.position.set(0, y, u); m.rotation.x = tilt || 0; };
  const bent = (i, s, c, ph, y) => slab(i, c + s * L * (1 - Math.cos(ph)), y + L * Math.sin(ph), s * ph), rise = (j, top) => Math.asin((j + top) * TH / Cards.H);
  for (let i = 0; i < SLABS; i++) slab(i, 0, lv(i)); scene.add(rig); waste.visible = false;
  try {
    for (const ms of [320, 280]) {                              // 두 번 갈라 맞물린다. 윗절반은 오른손 쪽으로
      const side = i => i >= HK ? -1 : 1, row = i => i >= HK ? i - HK : i, up = i => i >= HK ? 1 : 0;
      hands2(0.062, H / 2 + 0.008, 135, 0.008);
      await P3D.animate(135, e => { for (let i = 0; i < SLABS; i++) slab(i, side(i) * 0.048 * e, up(i) ? mix(lv(i), lv(row(i)), e) + 0.012 * Math.sin(PI * e) : lv(i)); });
      Sfx.play('riffle', { pos: at, ms }); hands2(0.058, H / 2 + 0.018, ms * 0.3); sleep(ms * 0.35).then(() => hands2(0.055, H / 2 + 0.008, ms * 0.6));
      await P3D.animate(ms, u => {
        const k = Math.min(1, u / 0.2), c = mix(0.048, 0.043, u);
        for (let i = 0; i < SLABS; i++) { const j = row(i), f = Math.max(0, Math.min(1, (u - (0.24 + 0.62 * (j + up(i) * 0.5) / HK)) / 0.13)); bent(i, side(i), side(i) * c, mix(0.2 * k, rise(j, up(i)), f), lv(j)); }
      }, { ease: t => t });
      Sfx.play('cardSlide', { pos: at, ms: 150, vol: 0.5 }); hands2(0.052, H + 0.01, 150);      // 양 끝을 밀어 합친다(더 다가오면 두 손이 겹친다)
      await P3D.animate(150, e => { for (let i = 0; i < SLABS; i++) { const j = row(i); bent(i, side(i), side(i) * 0.043 * (1 - e), rise(j, up(i)) * (1 - e), mix(j + 0.5, 2 * j + up(i) + 0.5, e) * TH); } });
      const l = []; for (let j = 0; j < HK; j++) l.push(slabs[j], slabs[HK + j]); slabs = l;
      Sfx.play('deckTap', { pos: at, n: 1, vol: 0.55 }); await sleep(40);
    }
  } finally { scene.remove(rig); waste.visible = true; }
  waste.position.set(at.x, TOP + H / 2, at.z); waste.rotation.y = RY + PI / 2; toRest('R', 400);
  await fig.reach('L', w(0.044, MIX_Z, TOP + H + 0.01), 90, { grip: 'hold', lift: 0.004 });
  await haulPack('L', 0.58, -0.5, H, 470, 0.05, SHOE_RY + PI / 2);
  Sfx.play('deckTap', { pos: waste.position, n: 1, vol: 0.5 }); wasteAt(0); fig.lookAt(P3D.camera.position);
}

/* ───────────── 돈 ───────────── */
/* 칩은 손으로만 오간다(grip.js): 내 베팅은 내 손이, 배당과 잃은 칩은 딜러 손이, 딴 칩은 내 손이 옮긴다 */
const grab = (f, h, pace) => ({ fig: f, hand: h, pace, mine: true, face: f === self ? 0 : PI, home: f === self && home, first: 0, wait: sleep, reach: (n, v, ms, o) => over(f, n, v, ms, o) });
/* 칩을 다루는 손의 길: 길에 선 기둥들보다 높이 넘어가서, 그 자리의 옆 기둥보다 위에서 곧게 내려온다(기둥 옆구리를 스치지 않는다) */
const ha0 = new T.Vector3(), hb0 = new T.Vector3();
async function over(f, h, v, ms, o) {
  const a = f.hand(h).getWorldPosition(ha0), b = hb0.copy(v), H = Grip.held.find(k => k.fig === f && k.hand === h), low = (o.low || 0.012) + (H ? H.drop : 0), dx = b.x - a.x, dz = b.z - a.z, D = dx * dx + dz * dz;
  if (f === fig) ms = Math.max(ms, 780 * Math.sqrt(D));          // 손이 몸보다 먼저 돌아오면 팔꿈치가 옆으로 확 접힌다
  if (o.lift) {
    const cs = [...new Set([stack, betPile, insPile, ...hands.map(k => k.pile), ...(f === fig ? trays : [])])].flatMap(g => Chips.columnsOf(g)); let lift = o.lift;
    for (const k of cs) { const d = Math.hypot(k.x - b.x, k.z - b.z); if (d > 0.012 && d < 0.06) b.y = Math.max(b.y, k.top + low); }
    if (D > 4e-4) for (const k of cs) {
      const e = ((k.x - a.x) * dx + (k.z - a.z) * dz) / D; if (e > 0.06 && e < 0.94 && Math.hypot(a.x + dx * e - k.x, a.z + dz * e - k.z) < 0.05) lift = Math.max(lift, (k.top + low - a.y - (b.y - a.y) * e) / Math.sin(PI * e));
    }
    const q = b.clone(); await f.reach(h, q, ms, Object.assign({}, o, { lift: Math.min(lift, 0.13) })); if (f === fig) await arrive(f, h, q, 0.012); return;
  }
  await f.reach(h, v, Math.max(ms, 1600 * Math.abs(v.y - a.y)), o); await arrive(f, h, v);
}
/* 멀리 뻗으면 몸이 따라 숙느라 손이 조금 늦는다: 칩에 닿은 다음에 쥐고 놓는다 */
async function arrive(f, h, v, near) { for (let i = 0; i < 20; i++) { f.hand(h).getWorldPosition(hv); if (Math.hypot(hv.x - v.x, hv.z - v.z) < (near || 0.006)) return; await sleep(16); } }
/* 내 칩을 쌓을 자리: 같은 액면의 덜 찬 기둥 위, 없으면 내 앞의 한 줄에서 오른쪽부터 손가락이 들어갈 틈이 있는 데(slot) */
function home(g, d) {
  const cs = Chips.columnsOf(g), same = cs.filter(c => !c.loose && c.d === d && c.run === c.n && c.n < 20).sort((a, b) => b.n - a.n)[0];
  return same ? { x: same.x, z: same.z, base: same.top, room: 20 - same.n } : Object.assign(slot(g), { room: 20 });
}
function slot(g) {
  for (let x = 0.27; x > -0.24; x -= 0.01) { const p = w(x, 0.335); if (clear(g, p.x, p.z)) return { x: p.x, z: p.z, base: TOP }; }
  return beside(g, w(0, 0.35).x, w(0, 0.35).z, 0.28, 0.385)();
}
const toX = (x, z) => (x - AT.x) * COS - (z - AT.z) * SIN, toZ = (x, z) => (x - AT.x) * SIN + (z - AT.z) * COS;      // 월드 → 테이블 좌표
const GAP = 0.06;                                               // 기둥 사이에 손가락이 들어갈 틈
const clear = (g, x, z) => Chips.columnsOf(g).every(c => Math.hypot(c.x - x, c.z - z) > GAP);
const beside = (g, x, z, z0, z1) => () => { const s = Chips.freeSpot(g, x, z, (a, b) => { const q = toZ(a, b); return q > (z0 || BET_Z - 0.048) && q < (z1 || 1) && clear(g, a, b); }); s.base = TOP; return s; };      // 카드 쪽으로는 번지지 않게
const byHand = () => !calm() && fig && self && self.group.visible;
const settled = (...l) => { for (const g of l) if (Chips.pending(g)) Chips.sync(g); };
/* 딴 칩을 가지런히 쌓는다. 돈을 걸 때가 되면 쥔 것까지만 놓고 그만둔다 */
let tidyOn = false, tidying = null;
const neat = () => { for (const k of Chips.columnsOf(stack)) if (k.loose && k.run === k.n && home(stack, k.d).base === TOP) for (const c of k.list) c.loose = false; };      // 한 액면으로 선 기둥인데 얹을 데가 없으면(제 기둥이 꽉 찼으면) 내려놓은 그 자리가 제자리다
function tidyUp() {
  if (tidying || calm() || !self || !Chips.loose(stack)) return;
  tidyOn = true; const c = tidyC = grab(self, 'R', 0.8);
  tidying = (async () => { for (let i = 0; tidyOn && i < 14; i++) { neat(); if (await Grip.tidy(c, stack, 1)) break; } tidying = null; if (tidyOn) self.rest('R', 380); tidyOn = false; })();
}
async function handsFree() { tidyOn = false; if (tidying) { if (tidyC) tidyC.pace = 0.35; await tidying; } }      // 기다리게 하지 않는다: 쥔 것만 얼른 놓는다
async function putIn(pile, amt, total) {                         // 내 칩에서 amt 만큼 쥐어 pile 에
  const p = me(), q = pile.position;
  await handsFree();
  if (!byHand()) { Sfx.play('chipBet', { pos: q }); return Chips.transfer(stack, pile, p.chips, total, {}); }
  Chips.expect(stack, p.chips); Chips.expect(pile, total);
  /* 가진 칩을 다 걸 때 여러 줌이면 더미를 통째로 민다 */
  const to = p.chips < 5 && Chips.count(stack) > Grip.CAP && fit(stack, pile, 0, BET_Z, -0.16, 0.16, BET_Z - 0.03, 0.31);
  if (to) await haul(stack, 'R', to, pile); else await Grip.move(grab(self, 'R', 0.9), stack, pile, amt, beside(pile, q.x, q.z));
  settled(stack, pile); self.rest('R', 380);
}
/* 트레이 기둥 d 의 칩 수를 n 만큼 늘리거나(배당) 되돌린다. 꼭대기 높이는 그대로라 늘어난 만큼은 상자 밑에 숨는다 */
const TRAY_N = 9, TRAY_Y = TOP + 0.012;
function trayAt(d, n) {
  const g = trays[d], c = [0, 0, 0, 0, 0]; c[d] = TRAY_N + n;
  P3D.killTweens(g); Chips.setComposition(g, c); g.position.y = TRAY_Y - n * Chips.HGT; g.updateMatrixWorld();
}
const DEN = [5, 25, 100, 500, 1000];
let overN = 0;
const overTray = on => {                                         // 오른팔이 트레이 너머에서 일하는 동안 팔꿈치를 들어 칩을 넘긴다. 쉬는 자리로 돌아온 다음에 내린다
  if (!fig.avoid) return; const n = ++overN, p = w(0, TRAY_Z);
  if (on) fig.avoid({ x: p.x, z: p.z, r: 0.17, h: 0.016 + TRAY_N * Chips.HGT }); else sleep(420).then(() => { if (n === overN) fig.avoid(null); });
};
async function payFrom(pile, amt) {                              // 딜러가 트레이에서 배당을 꺼내 베팅 옆에 놓는다
  overTray(true); const c = grab(fig, 'R', 0.8), need = [0, 0, 0, 0, 0], q = pile.position, o = w(Math.max(toX(q.x, q.z), ...Chips.columnsOf(pile).map(k => toX(k.x, k.z))) + GAP + 0.001, toZ(q.x, q.z)), put = beside(pile, o.x, o.z, 0, toZ(q.x, q.z) + 0.02);      // 베팅의 오른쪽 옆. 내 쪽으로 더 나가면 딜러 손이 닿지 않는다
  let r = amt; for (let d = 4; d >= 0; d--) { need[d] = Math.floor(r / DEN[d]); r %= DEN[d]; trayAt(d, need[d]); }
  const cnt = need.slice(); let H = null;
  for (let d = 4, g = 0; d >= 0 && g < 40; g++) {
    if (!need[d]) { d--; continue; }
    const n = Math.min(need[d], Grip.CAP);
    if (H && H.n + n > Grip.CAP) { await Grip.put(c, H, pile, put()); H = null; }
    const col = Chips.columnsOf(trays[d]).sort((a, b) => b.n - a.n)[0], had = H ? H.n : 0, G = col && await Grip.pick(c, trays[d], col, n, H);
    if (!G) { H = null; break; }
    H = G; H.group = pile; H.spot = put(); need[d] -= H.n - had;
  }
  if (H) await Grip.put(c, H, pile, put());
  settled(pile); overTray(false);
  cnt.forEach((n, d) => { if (n) { trayAt(d, 0); trays[d].position.y = TRAY_Y - n * Chips.HGT; tween(trays[d], { y: TRAY_Y }, 500 + 250 * n); } });
}
/* 한 번에 쥘 기둥: 오른쪽 것에 곁의 기둥들을 모아 most 개까지(액면은 가리지 않는다) → [기둥, 개수, 모을 기둥들] */
function handful(pile, most) {
  const l = Chips.columnsOf(pile).sort((a, b) => toX(b.x, b.z) - toX(a.x, a.z)), k = l[0], more = []; if (!k) return null;
  let m = Math.min(k.n, most); for (const q of l) if (q !== k && m + q.n <= most && Math.hypot(q.x - k.x, q.z - k.z) < 0.085) { more.push(q); m += q.n; }
  return [k, m, more];
}
async function takeTo(pile) {                                    // 딜러가 잃은 칩을 통째로 쥐어 가서, 트레이를 따라가며 밑에서부터 액면대로 놓는다
  overTray(true); const c = grab(fig, 'R', 0.7), got = [0, 0, 0, 0, 0], tray = d => Chips.columnsOf(trays[d]).sort((a, b) => b.n - a.n)[0];
  for (let d = 0; d < 5; d++) trayAt(d, 0);
  for (let g = 0; g < 20; g++) {
    const q = handful(pile, 20); if (!q) break;
    let H = await Grip.pick(c, pile, q[0], q[1], null, q[2]);
    while (H) {
      const l = Chips.columnsOf(H.b)[0].list, d = l[0].d, t = tray(d); let r = 0; while (r < l.length && l[r].d === d) r++;
      const up = l.length - r; got[d] += r;
      await Grip.put(c, H, trays[d], { x: t.x, z: t.z, base: t.top }); c.pace = 0.5; H = up ? await Grip.pick(c, trays[d], tray(d), up) : null;      // 트레이 안에서 옆 칸으로 옮기는 짧은 손은 재빠르게
    }
    c.pace = 0.7;
  }
  settled(pile); overTray(false);
  got.forEach((n, d) => { if (n) tween(trays[d], { y: TRAY_Y - n * Chips.HGT }, 420 + 250 * n).then(() => { if (Math.abs(trays[d].position.y - (TRAY_Y - n * Chips.HGT)) < 1e-6) trayAt(d, 0); }); });
}
/* 더미 g 의 기둥들을 그 모양 그대로 옮겨 to 의 기둥과 겹치지 않게 놓을 자리: (cx, cz) 에 가장 가까운 [dx, dz](테이블 좌표). 상자 안에 자리가 없으면 null */
function fit(g, to, cx, cz, x0, x1, z0, z1) {
  const P = k => [toX(k.x, k.z), toZ(k.x, k.z)], l = Chips.columnsOf(g).map(P), o = Chips.columnsOf(to).map(P); let mx = 0, mz = 0, best = null, bk = 1e9;
  for (const [x, z] of l) { mx += x / l.length; mz += z / l.length; }
  for (let i = -20; i <= 20; i++) for (let j = -9; j <= 9; j++) {
    const dx = cx - mx + i * 0.01, dz = cz - mz + j * 0.01, k = Math.hypot(i, j * 1.5);
    if (k < bk && l.every(([x, z]) => x + dx > x0 && x + dx < x1 && z + dz > z0 && z + dz < z1 && o.every(c => Math.hypot(c[0] - x - dx, c[1] - z - dz) > GAP))) { bk = k; best = [dx, dz]; }
  }
  return best;
}
/* 통째로 밀기: 손날을 세워 더미 g 뒤에 대고 [dx, dz] 만큼 그대로 밀거나 끌어 to 의 칩이 되게 한다. 오른손은 내 더미를 베팅 자리로, 왼손은 베팅 자리의 칩을 내 앞으로 */
async function haul(g, h, [dx, dz], to, loose) {
  const D = Math.hypot(dx, dz), ux = dx / D, uz = dz / D, s = h === 'R' ? 1 : -1, ex = -uz * s, ez = ux * s, home = g.position.clone(); let a = 1e9, b0 = 1e9, b1 = -1e9;      // u 미는 쪽, e 손가락 쪽
  for (const k of Chips.columnsOf(g)) { const x = toX(k.x, k.z), z = toZ(k.x, k.z), b = x * ex + z * ez; a = Math.min(a, x * ux + z * uz); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  a -= Chips.R + 0.018; const b = (b0 + b1) / 2 - 0.025, x = a * ux + b * ex, z = a * uz + b * ez, o = { grip: 'flat', palm: 'side', dir: w(ex, ez, 0).sub(w(0, 0, 0)), lift: 0.05 }, ms = 330 + 900 * D;
  await over(self, h, w(x, z, TOP + 0.04), 420, Object.assign({ low: 0.05 }, o));
  self.hand(h).getWorldPosition(hv); held.push({ m: g, h, pile: true, ox: home.x - hv.x, oz: home.z - hv.z }); Sfx.play('chipPush', { pos: home, ms, vol: 0.7 });
  o.lift = 0; await self.reach(h, w(x + dx, z + dz, TOP + 0.04), ms, o); letGo(g);
  const e = w(dx, dz).sub(w(0, 0)).add(home); await tween(g, { x: e.x, z: e.z }, 80);
  g.updateMatrixWorld(); Chips.absorb(g, to, { loose }); Sfx.play('chipStack', { pos: e, n: 6, vol: 0.5 });
  await sleep(30); g.position.copy(home); g.updateMatrixWorld();      // 빈 더미는 칩 그림이 바뀐 다음 프레임에 제자리로
}
/* 베팅 자리의 칩을 거둬 온다: 곁의 기둥까지 손안에 모아 한 줌에(액면은 나중에 가린다), 많으면 왼손으로 통째로 끌어서 */
async function bring(pile) {
  const n = Chips.count(pile), empty = !Chips.count(stack), to = n > Grip.CAP * 1.5 && fit(pile, stack, empty ? 0.19 : 0.04, 0.34, -0.2, 0.275, 0.285, 0.39);
  if (to) {
    await haul(pile, 'L', to, stack, true); self.rest('L', 420);
    for (const k of Chips.columnsOf(stack)) if (k.loose && k.run === k.n && k.n > 4) for (const c of k.list) c.loose = false;      // 한 액면으로 선 기둥은 이미 가지런하다
    return;
  }
  const c = grab(self, 'R', 0.85);                              // 기둥 줄에서 손 하나만큼 떨어진 데 내려놓고, 틈이 날 때 쌓는다
  for (let g = 0; g < 20; g++) {
    const q = handful(pile, Grip.CAP), H = q && await Grip.pick(c, pile, q[0], q[1], null, q[2]); if (!H) break;
    const l = Chips.columnsOf(H.b)[0].list, t = l.every(k => k.d === l[0].d) && home(stack, l[0].d);      // 한 액면이면 바로 제 기둥에
    await Grip.put(c, H, stack, t && t.room >= H.n ? t : Object.assign(slot(stack), { loose: true }));
  }
  self.rest('R', 380);
}
/* 정산: bet 이 놓인 pile 에서 back(전체로 돌려받는 돈, 0 = 잃음)을. me().chips 는 이미 더해져 있다.
 * last = 판의 마지막 정산: 배당까지만 기다리고, 칩을 거두는 손은 다음 베팅을 고르는 동안 마저 움직인다(after) */
let after = Promise.resolve();
async function payOut(pile, bet, back, last) {
  const p = me(), end = () => { settled(stack, pile); Chips.setStack(house, 0); Chips.setStack(pile, 0); Chips.setStack(stack, p.chips); };
  if (byHand()) {
    if (back > bet) { Chips.expect(pile, back); await payFrom(pile, back - bet); rest(); }
    Chips.expect(pile, 0); if (back) Chips.expect(stack, p.chips);
    after = (back ? bring(pile) : takeTo(pile).then(rest)).then(end); if (!last) await after;
    return;
  }
  if (back > bet) { Chips.setStack(house, back - bet); await Chips.transfer(house, pile, 0, back, { sound: true }); await sleep(200); }
  if (back) await Chips.transfer(pile, stack, 0, p.chips, { style: 'push', sound: true });
  else await Chips.transfer(pile, house, 0, bet, { style: 'slide', sound: true });
  end();
}
function pay(h, amt) {                                          // 내 칩에서 그 패의 베팅 자리로
  const p = me(); p.chips -= amt; p.total += amt; h.bet += amt; hud();
  return putIn(h.pile, amt, h.bet);
}
async function settle(h, back, text, cls, last) {               // back = 돌려받는 전체 금액(0 = 잃음)
  const p = me(), b = h.bet;
  h.res = text; h.cls = cls; h.net = back - b; h.bet = 0; p.total -= b; p.chips += back; labels(); hud();
  await payOut(h.pile, b, back, last);
}

/* ───────────── 이름표 ───────────── */
function labels() {
  /* 새로 나오는 표는 카드 옆에 자리를 잡은 다음(follow)에 보인다: 바로 켜면 한 프레임 동안 화면 왼쪽 위 구석이나 지난 판의 자리에 번쩍인다 */
  const put = (n, text, cls) => { if (text && n.hidden) { n.style.opacity = 0; n.at = null; } n.hidden = !text; if (text) { n.textContent = text; n.className = 'bjTot ' + (cls || ''); if (n.at) n.at.w = 0; } };
  /* 에이스가 든 패는 아직 고르는 중일 때만 '8 / 18' 로, 멈춘 뒤에는 쓰이는 합 하나로 */
  const sum = (l, open) => { const t = total(ids(l)); return l.length === 1 && t.n === 11 ? 'A' : isBJ(l) ? '블랙잭' : (open && t.soft && t.n < 21 ? t.n - 10 + ' / ' : '') + t.n; };
  put(el.dTot, dealer.length > 1 ? '딜러 ' + (hole ? (val(dealer[0].id) === 11 ? 'A' : val(dealer[0].id)) : sum(dealer)) : '');
  for (let i = 0; i < MAX_HANDS; i++) {
    const h = hands[i];
    const open = !h || !h.res && !h.done && (cur < 0 ? hole || dealer.length < 2 : i >= cur), n = h && h.cards.length ? h.split && total(ids(h.cards)).n === 21 && h.cards.length === 2 ? '21' : sum(h.cards, open) : '';
    put(el.tots[i], h && h.res ? n + (hands.length > 1 ? '\n' : ' · ') + h.res : n, h ? (h.cls || '') + (h.res && hands.length > 1 ? ' two' : '') + (i === cur && hands.length > 1 ? ' on' : '') : '');      // 나눈 패는 옆이 좁아 합 아래에 결과를
  }
}
/* 합계는 카드 옆에 붙인다: 카드 아래에 두면 베팅 원과 칩을, 위에 두면 딜러 카드를 덮는다. side 0 오른쪽 · 2 왼쪽 · 1 위(옆이 막힌 가운데 패).
 * 표는 첫 카드를 따라다닌다. 카드가 늘거나 패가 나뉘어 붙는 자리가 바뀌면 스르르 옮겨 가고, 카드를 쥔 손이 밑으로 지나갈 때는 비쳐 보인다(표는 화면 맨 위에 그려져 손을 덮는다) */
const HALF = 0.052, bp = { x: 0, y: 0, visible: false }, bq = { x: 0, y: 0, visible: false }, bv = new T.Vector3();
function follow(n, c, x, z, side, dt) {                         // x, z = 첫 카드에서 붙는 자리까지(테이블 좌표)
  if (n.hidden || !c) { n.at = null; return; }
  const p = c.mesh.position, o = n.at || (n.at = { w: 0, h: 0, x: NaN, y: 0, side, off: 0, fade: 0 }); if (!o.w) { o.w = n.offsetWidth; o.h = n.offsetHeight; }
  const off = side ? side > 1 ? -o.w / 2 : 0 : o.w / 2; if (o.side !== side) { o.x += o.off - off; o.side = side; } o.off = off;      // o.x 는 카드에 붙은 쪽 끝이다: 글자가 길어지면 바깥으로만 자라고, 붙는 쪽이 바뀌어도 튀지 않는다
  View.project(p, bp); View.project(bv.set(p.x + x * COS + z * SIN, p.y, p.z - x * SIN + z * COS), bq);
  const tx = bq.x - bp.x + (side ? side > 1 ? -6 : 0 : 6), ty = bq.y - bp.y - (side === 1 ? o.h / 2 + 3 : 0), k = o.x === o.x ? 1 - Math.exp(-dt / 70) : 1;
  o.x = k === 1 ? tx : o.x + (tx - o.x) * k; o.y += (ty - o.y) * k;
  const cx = Math.max(o.w / 2 + 4, Math.min(bp.x + o.x + off, innerWidth - o.w / 2 - 4)), cy = bp.y + o.y;
  let a = bp.visible && bp.x > -30 && bp.x < innerWidth + 30 ? 1 : 0;      // 고개를 돌려 카드가 화면 밖이면 표도 없다
  for (const f of held) { View.project(f.m.position, bq); if (a && Math.abs(bq.x - cx) < o.w / 2 + 24 && Math.abs(bq.y - cy) < o.h / 2 + 24) a = 0.15; }
  if (a !== o.fade) { o.fade = a; n.style.opacity = a; }
  n.style.transform = 'translate(-50%,-50%) translate(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px)';
}
function frame(dt, now) {
  if (!fig || !fig.group.visible) return;
  fig.update(dt, now); if (self && self.group.visible) self.update(dt, now); carryStep(dt); heldStep();
  follow(el.dTot, dealer[0], dealerX(Math.max(1, dealer.length - 1)) - dealerX(0) + HALF, 0, 0, dt);
  /* 나눈 패: 맨 왼쪽 패는 왼쪽에, 맨 오른쪽 패는 오른쪽에, 가운데 패는 위에(윗줄 패를 비켜서). 윗줄 패는 바깥쪽에 */
  let lo = 9, hi = -9, back = 0; for (const h of hands) if (h.z < -0.1) back = h.x; else { lo = Math.min(lo, h.x); hi = Math.max(hi, h.x); }
  for (let i = 0; i < MAX_HANDS; i++) {
    const h = hands[i], n = h ? h.cards.length : 0, one = hands.length < 2, side = !h || one ? 0 : h.z < -0.1 ? h.x < 0 ? 2 : 0 : h.x === hi ? 0 : h.x === lo ? 2 : 1, span = n > 1 ? fanX(h, n - 1) - fanX(h, 0) : 0;
    if (side === 1) follow(el.tots[i], n && h.cards[0], span / 2 - Math.sign(back) * 0.035, -Cards.H * MY_S / 2 - (n - 1) * 0.013, 1, dt);
    else follow(el.tots[i], n && h.cards[0], side ? -HALF : (one ? Math.max(span, STEP) : span) + HALF, side ? 0 : -(one ? Math.max(1, n - 1) : n - 1) * 0.0065, side, dt);
  }
}

/* ───────────── 한 판 ───────────── */
function betList() {
  const have = Math.min(MAX, me().chips), room = have - bet;
  const chip = v => ({ t: '+' + v, off: room < v, cls: 'chip bet', key: String([10, 50, 100, 500].indexOf(v) + 1), go: () => { bet += v; showBet(); } });
  return [chip(10), chip(50), chip(100), chip(500),
    { t: '지우기', off: !bet, cls: 'chip side', go: () => { bet = 0; showBet(); } },
    { t: me().chips > MAX ? '최대' : '올인', off: room < MIN, cls: 'chip side', go: () => { bet = have - have % MIN; showBet(); } },
    { t: '카드 받기', sub: bet ? fmt(bet) + ' 베팅' : '금액 고르기', off: bet < MIN, cls: 'next most', key: 'Enter', enter: true, go: () => Lounge.pick('deal') }];
}
function showBet() { Sfx.play('chipClick', { pos: betPile.position }); buttons(betList()); hud(bet); }
async function betting() {
  const p = me(), out = p.chips < MIN;
  if (out) await after;
  if (!await Lounge.broke(MIN)) return 'leave';
  if (out) lastBet = 100;                                       // 올인으로 다 잃고 새로 받은 칩이 또 통째로 걸려 있지 않게
  Chips.setStack(stack, p.chips); after.then(() => { if (busy) return; dealing = false; if (fig && !calm()) toRest('L', 420); tidyUp(); });      // 딜러 왼손은 오른손이 칩을 다 치운 뒤에 슈에서 돌아온다
  bet = lastBet <= p.chips ? Math.min(lastBet, MAX) : [500, 100, 50, 10].find(v => v <= p.chips); hud(bet);      // 지난 베팅만큼 없으면 낼 수 있는 한 단계 아래(슬롯과 같다). 고르지도 않은 올인을 미리 걸어 두지 않는다
  return Lounge.wait(betList());
}
const isPair = h => h.cards.length === 2 && val(h.cards[0].id) === val(h.cards[1].id) && hands.length < MAX_HANDS, canSplit = h => isPair(h) && me().chips >= h.bet;
async function playHandAt(i) {
  const h = hands[i]; cur = i; labels();
  for (;;) {
    if (h.cards.length === 1) { await drawHand(i); rest(); }
    const t = total(ids(h.cards));
    if (t.n >= 21 || (h.aces && !canSplit(h))) break;
    const two = h.cards.length === 2;
    note((hands.length > 1 ? i + 1 + '번째 패 · ' : '') + '내 합 ' + t.n, 'mine');
    const a = await ask([
      !h.aces && { t: '히트', cls: 'call', key: 'H', v: 'hit' }, { t: '스탠드', cls: 'fold', key: 'S', v: 'stand' },
      two && !h.aces && { t: '더블', sub: '+' + fmt(h.bet), key: 'D', off: me().chips < h.bet, v: 'double' },
      isPair(h) && { t: '스플릿', sub: '+' + fmt(h.bet), key: 'P', off: !canSplit(h), v: 'split' }].filter(Boolean));
    note('');
    if (a === 'stand') { Sfx.play('check'); break; }
    if (a === 'split') {
      /* 딜러 손이 위의 카드를 새 자리로 밀고, 그사이 내 손이 같은 금액을 그 앞에 놓는다 */
      const c = h.cards[1], s = seatFor(h), n = { cards: [c], bet: 0, x: s[0], z: s[1], pile: Chips.makePile(w(s[0], BET_Z + (s[1] < -0.1 ? 0 : s[1])), RY, { kind: 'bet' }), split: true, aces: rank(c.id) === 12 };
      const cut = () => { h.cards.pop(); h.split = true; h.aces = n.aces; hands.splice(i + 1, 0, n); labels(); };
      await Promise.all([slide(c.mesh, lay(n.x - STEP / 2, 0, CARD_Z + n.z, true, MY_S), cut), pay(n, h.bet)]);
      continue;
    }
    if (a === 'double') await pay(h, h.bet);
    await drawHand(i); rest();
    if (a === 'double') break;
  }
  h.done = true; labels();
  const t = total(ids(h.cards)).n;
  if (t > 21) { say('버스트입니다'); await settle(h, 0, '버스트', 'down', !hands.some(k => k !== h && !k.res)); }
}
async function round() {
  busy = Lounge.busy = true; const start = me().chips;
  lastBet = bet; note('');
  dealing = true; if (!calm()) toShoe(420); await after;            // 지난 판의 칩을 거두던 손이 끝나면
  const late = 350 + 300 * Math.max(0, hands.length - 1), swept = clearCards(true).then(() => shoe.length < 78 && mixShoe());
  hands = [{ cards: [], bet: 0, x: 0, z: 0, pile: betPile }]; betPile.position.copy(w(0, BET_Z));
  const b = bet; if (!calm()) { toShoe(700); await sleep(late); } await pay(hands[0], b); bet = 0; hud(0); await swept;      // 딜러가 지난 카드를 걷는 동안 나는 칩을 건다. 나눈 패가 많으면 그 손이 베팅 자리 앞을 떠난 다음에
  await drawHand(0); await drawDealer(); await drawHand(0); hole = true; await drawDealer(); rest();
  fig.lookAt(P3D.camera.position);
  const up = val(dealer[0].id), mine = isBJ(hands[0].cards); let ins = 0, even = false;
  if (up === 11 && mine) {                                      // 내 블랙잭에 딜러 A: 보험을 들면 결과가 어느 쪽이든 1배라서, 칩을 걸 것 없이 지금 1배를 받는다
    say('이븐머니 하시겠습니까?'); note('');
    even = await ask([{ t: '이븐머니', sub: '+' + fmt(b), key: 'Y', v: true }, { t: '안 함', cls: 'call', key: 'N', v: false }]); note('');
  } else if (up === 11 && me().chips >= b / 2) {
    const half = Math.floor(b / 10) * 5;
    say('인슈어런스 하시겠습니까?'); note('');      // 안내는 한 줄: 두 줄이 되면 조작부가 자라 화면이 따라 움직인다
    if (await ask([{ t: '인슈어런스', sub: fmt(half) + ' · 2배', key: 'Y', v: true }, { t: '안 함', cls: 'call', key: 'N', v: false }])) {
      ins = half; me().chips -= ins; me().total += ins; hud(); await putIn(insPile, ins, ins);
    }
    note('');
  }
  let peeked = false;
  if (up >= 10 && !even) { await sleep(500); peeked = isBJ(dealer); }
  const reveal = async () => { if (!hole) return; hole = false; await turnHole(); labels(); await sleep(350); };
  if (peeked) await reveal();
  if (ins) {                                                    // 보험은 본 판과 따로 정산한다
    me().total -= ins;
    if (peeked) me().chips += ins * 3;
    Game.toast(peeked ? '인슈어런스 +' + fmt(ins * 2) : '인슈어런스 −' + fmt(ins)); hud();
    await payOut(insPile, ins, peeked ? ins * 3 : 0);
  }
  if (even) { say('이븐머니입니다'); await settle(hands[0], b * 2, '+' + fmt(b), 'up', true); after = after.then(reveal); }
  else if (peeked || mine) {
    await reveal();
    if (mine && !peeked) { say('블랙잭! 축하합니다'); Sfx.play('win'); await settle(hands[0], b * 2.5, '+' + fmt(b * 1.5), 'up', true); }
    else if (mine) { say('둘 다 블랙잭, 무승부입니다'); await settle(hands[0], b, '무승부', '', true); }
    else { say('딜러 블랙잭입니다'); await settle(hands[0], 0, '−' + fmt(b), 'down', true); }
  } else {
    for (let i = 0; i < hands.length; i++) await playHandAt(i);
    cur = -1; labels();
    const live = hands.filter(h => !h.res);
    if (!live.length) after = after.then(reveal);
    else {
      await reveal();
      while (total(ids(dealer)).n < 17) { await drawDealer(); await sleep(420); }
      rest();
      const d = total(ids(dealer)).n;
      say(d > 21 ? '딜러 버스트입니다' : '딜러 ' + d + '입니다');
      await sleep(500);
      for (const h of live) {
        const t = total(ids(h.cards)).n, s = h.bet, last = h === live[live.length - 1];
        if (d > 21 || t > d) await settle(h, s * 2, '+' + fmt(s), 'up', last); else if (t === d) await settle(h, s, '무승부', '', last); else await settle(h, 0, '−' + fmt(s), 'down', last);
      }
    }
  }
  const net = me().chips - start;
  note(net > 0 ? '+' + fmt(net) : net < 0 ? '−' + fmt(-net) : hands.every(h => h.res === '무승부') ? '무승부' : '본전', net > 0 ? 'up' : net < 0 ? 'down' : '');
  Game.logLine('블랙잭 ' + (net > 0 ? '+' : net < 0 ? '−' : '±') + fmt(Math.abs(net)), net > 0 ? 'win' : 'me');
  busy = Lounge.busy = false; hud();
}

/* ───────────── 자리 ───────────── */
/* 구도는 하나로 고정한다(판마다 다가갔다 물러나면 어지럽다). 세로 화면은 딜러 얼굴부터 내 칩까지, 가로 화면은 딜러 앞 트레이부터 내 칩까지가
 * 위쪽 단추와 아래 조작부 사이에 꼭 차게 고개와 화각을 정한다 */
function view(look) {
  const W = innerWidth, H = innerHeight, port = W < H * 0.9 || H > 640, y = 1.46, z = port ? 1.06 : 0.86;
  const t = document.getElementById('top').offsetHeight + (port ? 0 : -30), b = H - document.getElementById('hud').offsetHeight + (port ? 6 : 14);
  const hi = port ? Math.atan2(1.385 - y, z + 0.76) : -Math.atan2(y - TOP - 0.03, z + 0.5), lo = -Math.atan2(y - TOP, z - 0.4);
  const fit = p => (b - t) / (Math.tan(hi - p) - Math.tan(lo - p)), top = p => H / 2 - F * Math.tan(hi - p), low = p => H / 2 - F * Math.tan(lo - p);
  let p0 = lo, p1 = 0.2, p = 0, F = 0;
  for (let i = 0; i < 30; i++) { p = (p0 + p1) / 2; F = Math.min(fit(p), W / 2 / 0.31 * Math.hypot(y - TOP, z - CARD_Z)); if (top(p) + low(p) > t + b) p1 = p; else p0 = p; }      // 위아래 여백이 같아지는 고개
  const fov = 2 * Math.atan(H / 2 / F) * 180 / PI;
  return { pos: w(0, z, y), pitch: p, fov, key: look.toFixed(4) + '|' + [p, fov, z].map(v => v.toFixed(4)).join() };
}
const EYE = w(0, SIT, P3D.EYE_Y);
const TALL = V(0, 0.22, -0.03);
const at = () => ({ g: stack, a: RY, p: w(-0.06, 0.33), self, tall: TALL });      // 홀더를 놓고 칩을 꺼내 쌓는 자리
Lounge.add({
  id: 'bj', name: '블랙잭', sub: '', yaw: -RY, turn: 0.75,
  route: [V(-0.9, 1.62, 2.05), V(EYE.x + 0.35, 1.6, EYE.z + 0.02), EYE],
  light: { pos: w(0, 0, 2.14), target: w(0, 0) },
  near(r) { const t = (TOP - r.origin.y) / r.direction.y; return t > 0 && Math.hypot(r.origin.x + r.direction.x * t - AT.x, r.origin.z + r.direction.z * t - AT.z) < 0.95; },
  show(b) { if (fig) fig.group.visible = b; }, body: w(0, -(TB + 0.17), 1.2), prep: makeDealer,
  arrive() { makeDealer(); makeSelf(); bet = 0; Chips.setStack(stack, Counter.carrying ? 0 : me().chips); }, at, land: at,
  async enter() { fig.lookAt(P3D.camera.position); say('어서 오세요', 2000); if (!shoe.length) fill(); if (Counter.carrying) { Lounge.busy = true; await Counter.setDown(at()); Lounge.busy = false; } self.group.visible = true; },
  async play() { if (await betting() === 'leave') return 'leave'; await round(); },
  async leave() { await after; await handsFree(); await clearCards(); await Counter.pickUp(at()); self.group.visible = false; },
  gone() { Chips.setStack(stack, 0); },
  view, tall: betList, sayPos: Lounge.chin(() => fig), get leaveText() { return Lounge.busy ? '' : '일어나는 중'; },
  init() {
    buildFelt(); buildProps();
    el = { dTot: Lounge.tag('bjTot'), tots: [0, 1, 2, 3].map(() => Lounge.tag('bjTot')) }; for (const n of [el.dTot].concat(el.tots)) n.style.transition = 'opacity .12s';
    P3D.onFrame(frame);
  },
});
window.Blackjack = {
  request() { return Lounge.here === 'bj' ? Lounge.leave() : Lounge.request('bj'); }, leave: () => Lounge.leave(), visit: () => Lounge.visit(), total,
  get wanted() { return Lounge.wanted === 'bj'; }, get here() { return Lounge.here === 'bj'; },
  /* 점검용 */
  _dbg: { get fig() { return fig; }, get self() { return self; }, get carry() { return carry; }, get held() { return held; }, rig: l => { shoe = shoe.concat(l.slice().reverse()); }, get shoe() { return shoe; }, get state() { return { busy, seated: Lounge.here === 'bj' && Lounge.seated, bet, hands: hands.map(h => ({ cards: ids(h.cards), bet: h.bet, net: h.net, res: h.res })), dealer: ids(dealer), chips: me().chips, total: me().total }; } },
};
})();
