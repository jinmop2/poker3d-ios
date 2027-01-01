/* seatcard.js — 토너먼트 싯카드: 카운터에서 받아 들고 걸어가 딜러에게 내민다.  전역: SeatCard
 *
 *   참가비를 내면(counter.js) 직원이 싯카드를 내 앞에 놓는다 → 집어 들고 걸어간다(lounge.js walk) → 내 앞 펠트에 놓는다
 *   → 첫 판을 돌리기 전에 game.js 의 run() 이 give() 를 부른다: '싯카드 내밀기' → 딜러가 받아 보고 시작 칩을 밀어 준다(Dealer.sell)
 *   규칙의 칩(players[0].chips)은 참가할 때 이미 정해 둔다. 받을 때까지는 화면의 숫자(Lounge.lag)와 내 칩 더미만 비워 둔다
 *   → 그사이 앱이 닫히거나 새 버전이 올라와도 돈은 맞다(다시 열면 칩이 놓인 채로 잇는다).
 *
 *   SeatCard.pending                  칩을 아직 못 받았다
 *   SeatCard.issue(no) → Promise      카운터: 직원이 꺼내 내 앞에 놓는다             SeatCard.back() → Promise    도로 가져간다(참가 취소)
 *   SeatCard.show(no)                 카운터 위에 바로 놓는다(앱을 다시 열었을 때)     SeatCard.reseat(no)          자리를 바꿨다: 직원이 새 카드로 바꿔 준다
 *   SeatCard.lift() → Promise         내가 집어 든다                                SeatCard.land() → Promise    내 자리 앞에 내려놓는다
 *   SeatCard.give(changed) → Promise  내밀고 칩을 받을 때까지. false = 그사이 게임이 바뀌었다(changed() 가 참)
 *   SeatCard.eye                      카운터 직원이 카드를 보고 있을 때 그 자리(Vector3), 아니면 null
 */
(function () {
'use strict';
const T = THREE, { TOP, V, scene, sleep } = P3D, PI = Math.PI;
const fmt = n => Game.fmt(n), me = () => Game.players[0];
const W = 0.09, H = 0.06, TH = 0.0009, R = 0.0032;                    // 가로 9 × 세로 6 cm, 두께 0.9 mm, 둥근 모서리

/* ═════════════ 그림 ═════════════ 0.1 mm 를 한 칸으로(900 × 600) 그린다 */
const FONT = '"IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif', GREEN = '#123a2b', GOLD = '#c39a45', IVORY = '#f5eddb', INK = '#1b1512';
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function drawFront(g, no) {
  g.fillStyle = IVORY; g.fillRect(0, 0, 900, 600);
  g.fillStyle = GREEN; g.fillRect(0, 0, 900, 148); g.fillStyle = GOLD; g.fillRect(0, 148, 900, 7);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left'; g.fillStyle = '#f0dca6'; g.font = '600 84px ' + FONT; g.fillText(I18n.t(kind === 'c' ? '캐시 게임' : '토너먼트'), 42, 105);
  g.textAlign = 'right'; g.fillStyle = IVORY; g.font = '500 58px ' + FONT; g.fillText(I18n.t(kind === 'c' && tag ? tag : '테이블 1'), 858, 97);
  /* 자리 번호: 숫자와 '번' 을 한 덩어리로 가운데에 */
  g.fillStyle = INK; g.textAlign = 'left'; const n = String(no); g.font = '700 372px ' + FONT; const a = g.measureText(n).width; g.font = '600 168px ' + FONT; const b = g.measureText('번').width, x = 450 - (a + 14 + b) / 2;
  g.font = '700 372px ' + FONT; g.fillText(I18n.t(n), x, 468); g.font = '600 168px ' + FONT; g.fillText('번', x + a + 14, 460);
  g.fillStyle = GREEN; g.font = '600 56px ' + FONT; g.fillText(I18n.t(kind === 'c' ? '칩 ' + fmt(me().chips) : '시작 칩 ' + fmt(Game.START_CHIPS)), 42, 562);
  g.strokeStyle = 'rgba(18,58,43,.28)'; g.lineWidth = 3; rr(g, 12, 12, 876, 576, 24); g.stroke();
}
function drawBack(g) {
  g.fillStyle = GREEN; g.fillRect(0, 0, 900, 600);
  g.strokeStyle = 'rgba(195,154,69,.42)'; g.lineWidth = 2.5; g.save(); rr(g, 46, 46, 808, 508, 18); g.clip();
  for (let i = -600; i < 900; i += 46) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 600, 600); g.moveTo(i + 600, 0); g.lineTo(i, 600); g.stroke(); }
  g.restore();
  g.strokeStyle = GOLD; g.lineWidth = 6; rr(g, 30, 30, 840, 540, 24); g.stroke(); g.lineWidth = 2.5; rr(g, 46, 46, 808, 508, 18); g.stroke();
  g.fillStyle = GREEN; rr(g, 250, 205, 400, 190, 95); g.fill(); g.strokeStyle = GOLD; g.lineWidth = 5; g.stroke();
  /* 어느 쪽에서 봐도 똑같게(딜러가 들어 볼 때 내 쪽에서는 거꾸로다) */
  g.fillStyle = '#ecd08a'; for (const [x, r] of [[450, 62], [336, 26], [564, 26]]) { g.beginPath(); g.moveTo(x, 300 - r); g.quadraticCurveTo(x + r * 0.22, 300 - r * 0.3, x + r * 0.76, 300); g.quadraticCurveTo(x + r * 0.22, 300 + r * 0.3, x, 300 + r); g.quadraticCurveTo(x - r * 0.22, 300 + r * 0.3, x - r * 0.76, 300); g.quadraticCurveTo(x - r * 0.22, 300 - r * 0.3, x, 300 - r); g.fill(); }
}

/* ═════════════ 카드 ═════════════ 카드 좌표: +z 앞면, +y 글자의 위, +x 글자의 오른쪽. 재질 = [앞, 뒤, 옆] */
let card = null, cv = null, printed = 0, key = '', kind = 't', tag = '';      // kind 't' 토너먼트 · 'c' 캐시(칩 금액이 적힌다). tag = 캐시 테이블의 블라인드
function geometry() {
  const ring = [], pos = [], nor = [], uv = [], idx = [], g = new T.BufferGeometry();
  for (const [cx, cy, a0] of [[W / 2 - R, H / 2 - R, 0], [R - W / 2, H / 2 - R, 1], [R - W / 2, R - H / 2, 2], [W / 2 - R, R - H / 2, 3]]) for (let i = 0; i <= 5; i++) { const a = (a0 + i / 5) * PI / 2; ring.push([cx + R * Math.cos(a), cy + R * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  const n = ring.length, put = (x, y, z, a, b, c, u, v) => { pos.push(x, y, z); nor.push(a, b, c); uv.push(u, v); return pos.length / 3 - 1; };
  for (const s of [1, -1]) {
    const o = put(0, 0, s * TH / 2, 0, 0, s, 0.5, 0.5), at = idx.length;
    for (const q of ring) put(q[0], q[1], s * TH / 2, 0, 0, s, 0.5 + s * q[0] / W, 0.5 + q[1] / H);
    for (let i = 0; i < n; i++) { const a = o + 1 + i, b = o + 1 + (i + 1) % n; idx.push(o, s > 0 ? a : b, s > 0 ? b : a); }
    g.addGroup(at, idx.length - at, s > 0 ? 0 : 1);
  }
  const at = idx.length, o = pos.length / 3;
  for (const q of ring) { put(q[0], q[1], TH / 2, q[2], q[3], 0, 0, 0); put(q[0], q[1], -TH / 2, q[2], q[3], 0, 0, 1); }
  for (let i = 0; i < n; i++) { const a = o + i * 2, b = o + (i + 1) % n * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  g.addGroup(at, idx.length - at, 2);
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
function print(no) {
  const k = no + kind + (kind === 'c' ? tag + me().chips : ''); if (!cv || key === k) return; key = k; printed = no;
  const g = cv.image.getContext('2d'); g.setTransform(1.2, 0, 0, 1.2, 0, 0); drawFront(g, no); cv.needsUpdate = true;
}
function make() {
  if (card) return card;
  const tex = (w, h, k, f) => P3D.canvasTex(w, h, g => { g.scale(k, k); f(g); }), sharp = m => Scene3D.sharp ? Scene3D.sharp(m) : m;
  cv = tex(1080, 720, 1.2, g => { g.fillStyle = IVORY; g.fillRect(0, 0, 900, 600); });
  const paper = (o, hex) => sharp(new T.MeshStandardMaterial(Object.assign({ roughness: 0.82, metalness: 0, color: new T.Color(hex || 0xffffff).convertSRGBToLinear().multiplyScalar(0.74) }, o)));
  const face = paper({ map: cv }), back = paper({ map: tex(720, 480, 0.8, drawBack) }), side = paper({}, 0xe6dcc4);
  card = new T.Mesh(geometry(), [face, back, side]); card.rotation.order = 'YXZ'; card.castShadow = card.receiveShadow = true; card.visible = false; card.userData.face = face; scene.add(card); Cards.live.add(card);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { const n = printed; printed = 0; if (n) print(n); });
  P3D.onFrame(frame); return card;      // 카드는 손을 따라가니 사람들(딜러·직원·내 손)의 프레임보다 뒤에 건다
}

/* ═════════════ 카드를 문 손 ═════════════
 * 딜러가 카드 끝을 무는 손 모양(People.POSES.edge)을 함께 쓴다: 손가락 끝은 앞면, 엄지는 뒷면에서 변 하나를 1 cm 쯤 문다.
 * 카드는 그 손에 굳게 붙어 손목이 도는 대로 같이 돈다. 카드가 있어야 할 자리(o.p, o.q)를 옮기면 손목이 따라가고, 문 뒤(o.on)에는 진짜 손이 간 데에 카드가 있다.
 *   who = { f 사람 모형, track, wrist } · turn = 카드가 손끝 방향에서 돌아간 각(펠트에 누운 카드의 ry − 손끝의 yaw) · lat = 카드 가운데가 엄지 쪽으로 치우친 거리 */
const Q = () => new T.Quaternion(), O = () => V(0, 0, 0), X1 = V(1, 0, 0), Y1 = V(0, 1, 0), HALF = PI / 2;
const EDGE = [[0, H / 2], [W / 2, 0], [0, -H / 2], [-W / 2, 0]], CORN = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(k => V(k[0] * W / 2, k[1] * H / 2, -TH / 2));      // 변: 0 위 · 1 오른쪽 · 2 아래 · 3 왼쪽
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), e01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }, jerk = t => t * t * t * (10 - 15 * t + 6 * t * t);
function holder(who, h, turn, lat) {
  const f = who.f, rig = f._dbg.arms[h].hand.rig, c = People.poseContact(rig, 'edge'), cs = Math.cos(c.tilt), sn = Math.sin(c.tilt), side = ((Math.round(wrap(turn) / HALF) % 4) + 4) % 4, e = EDGE[side], m = lat * rig.m;
  const cq = Q().setFromEuler(new T.Euler(-HALF, turn, 0, 'YXZ')), b = V(e[0] - m * Math.cos(turn), e[1] + m * Math.sin(turn), 0);
  const cp = V(0, -0.00136 - (c.c[1] * cs + c.c[2] * sn), 0.1123 - (c.c[2] * cs - c.c[1] * sn)).sub(b.applyQuaternion(cq)), t = Q().setFromAxisAngle(X1, c.tilt);
  cp.applyQuaternion(t).add(O().fromArray(c.c)); cq.premultiply(t); const wq = cq.clone().invert(), o = { who, h, turn, side, cp, cq, wp: cp.clone().applyQuaternion(wq).negate(), wq, p: O(), q: Q(), on: false, mix: 1, dead: false };
  who.wrist(h, _w, _r); o.q.copy(_r).multiply(cq); o.p.copy(cp).applyQuaternion(_r).add(_w); return o;      // 지금 손이 있는 데서 시작한다
}
const _w = O(), _r = Q(), _p = O(), _q = Q(), _y = Q(), _a = O();
function lead(o) { _q.copy(o.q).multiply(o.wq); _p.copy(o.wp).applyQuaternion(o.q).add(o.p); o.who.track(o.h, _p, _q); }
function stick(o, dt) {                               // 카드를 진짜 손에. 막 문 순간에는 어긋난 만큼을 이어서 푼다
  o.who.wrist(o.h, _w, _r); _q.copy(_r).multiply(o.cq); _p.copy(o.cp).applyQuaternion(_r).add(_w);
  if (o.mix < 1) { o.mix = Math.min(1, o.mix + dt / 90); card.position.lerp(_p, o.mix); card.quaternion.slerp(_q, o.mix); } else { card.position.copy(_p); card.quaternion.copy(_q); }
}
const bite = o => { o.on = true; o.mix = 0; hand = o; };
/* 카드를 to = { p, q } 까지. arc = 가운데에서 솟는 높이, first 1 = 먼저 올라온 다음 앞으로 · -1 = 먼저 물러난 다음 아래로(카운터 뒷전과 레일을 뚫지 않게) */
function glide(o, to, ms, arc, first) {
  const p0 = o.p.clone(), q0 = o.q.clone();
  return P3D.animate(ms, s => {
    if (o.dead) return;
    const e = jerk(s), y = !first ? e : first > 0 ? e01(s / 0.7) : e01((s - 0.3) / 0.7), f = !first ? e : first > 0 ? e01((s - 0.3) / 0.7) : e01(s / 0.7);
    o.p.lerpVectors(p0, to.p, f); o.p.y = p0.y + (to.p.y - p0.y) * y + (arc || 0) * Math.sin(PI * e); o.q.copy(q0).slerp(to.q, e); lead(o);
  }, { ease: x => x });
}
const settled = async o => { for (let i = 0; i < 40 && o.on && card.position.distanceTo(o.p) > 0.0025; i++) await sleep(16); };      // 몸이 덜 따라와 손이 처져 있으면 다 올 때까지
/* 카드의 자리 */
const flat = (x, z, ry, up) => ({ p: V(x, TOP + (up || 0) + TH / 2 + 0.0003, z), q: Q().setFromEuler(new T.Euler(-HALF, ry, 0, 'YXZ')), ry });
const lean = (q, yaw, th) => Q().setFromAxisAngle(_a.set(Math.cos(yaw), 0, -Math.sin(yaw)), th).multiply(q);      // yaw 를 보는 손을 th 만큼 숙인다(손 쪽 변이 들린다)
/* 누운 카드 b 를 손 쪽 변만 th 만큼 든 자세. 저쪽 변은 바닥을 짚고 있다. 엄지가 밑으로 들어가려면 0.4 는 들려야 한다 */
function tilted(b, o, th) {
  const q = lean(b.q, b.ry - o.turn, th), e = EDGE[o.side], a = V(-e[0], -e[1], -TH / 2), c = O(); let low = 9; for (const k of CORN) low = Math.min(low, c.copy(k).applyQuaternion(q).y);
  const p = a.clone().applyQuaternion(b.q).add(b.p).sub(a.applyQuaternion(q)); p.y = b.p.y - TH / 2 - low; return { p, q };
}
const held = (x, y, z, o, yaw, th) => ({ p: V(x, y, z), q: lean(flat(0, 0, o.turn + yaw).q, yaw, th) });      // 공중에 든 자세: 손끝이 yaw 쪽, th 만큼 숙임(음수면 카드 앞면이 손 주인 쪽)
const behind = (t, o, d, up) => ({ p: V(Math.sin(o.turn), Math.cos(o.turn), 0).applyQuaternion(t.q).multiplyScalar(d).add(t.p).add(V(0, up || 0, 0)), q: t.q.clone() });      // 카드에서 손 쪽으로 d 만큼 물러난 데
const set = t => { card.position.copy(t.p); card.quaternion.copy(t.q); card.visible = true; };
const LIFT = 0.42;
/* 누워 있는 카드 b 를 문다: 손이 변 앞에 오면 그 변이 들리고 엄지가 밑으로 들어간다 */
async function take(o, b, ms, arc, first) {
  const t = tilted(b, o, LIFT); o.who.f.grip(o.h, 'edge', Math.min(260, ms * 0.6)); await glide(o, behind(t, o, 0.034, 0.006), ms, arc, first); if (o.dead) return;
  const up = P3D.animate(120, s => { if (!o.dead) set(tilted(b, o, LIFT * s)); }, { ease: P3D.easeOut }); await glide(o, t, 140); await up; bite(o);
}
/* 쥔 카드를 b 에 내려놓는다: 저쪽 변부터 닿고, 엄지가 빠지며 이쪽 변이 내려앉는다 */
async function lay(o, b, ms, arc, th, first) {
  const t = tilted(b, o, th || LIFT); await glide(o, t, ms, arc, first); await settled(o); if (o.dead) return;
  o.on = false; hand = null; const p0 = card.position.clone(), q0 = card.quaternion.clone();
  Sfx.play('cardSlide', { pos: b.p, vol: 0.35 });
  const fall = P3D.animate(130, s => { card.position.lerpVectors(p0, b.p, s); card.quaternion.copy(q0).slerp(b.q, s); }, { ease: x => x * x }); o.who.f.grip(o.h, 'relaxed', 260);
  await glide(o, behind(t, o, 0.05, 0.014), 170); await fall;
}

/* ═════════════ 상태 ═════════════
 * where 카드가 어디 있나: '' 없음 · desk 카운터 위 · hand 내 손 · felt 내 앞 · push 내밀어 확인받는 중 · kept 딜러가 트레이 뒤에 치웠다 */
let where = '', pend = false, hand = null, eye = null, ask = null, btn = null, line = Promise.resolve();
const calm = () => P3D.reduced || P3D.speed < 0.05, off = () => calm() || document.hidden, K = () => Counter.kit;
const order = f => line = line.then(f).catch(e => { console.error(e); });
const plainly = f => ({ f, track: (h, p, q) => f.track(h, p, q), wrist: (h, p, q) => f.wrist(h, p, q) });
const owe = b => { pend = b; Lounge.lag(b ? me().chips : 0); };      // 화면의 칩: 받기 전에는 0

/* ═════════════ 카운터의 직원 ═════════════ */
let mat = null;
const RY = Scene3D.CAGE.ry, desk = now => { if (now || !mat) { const c = K().w(0, P3D.camera.aspect > 1.2 ? 0.03 : 0.165); mat = flat(c.x, c.z, RY, 0.0002); } return mat; };      // 천 위 카드 자리(now = 새로 놓는다). 가로 화면에서는 천의 앞쪽이 아래 HUD 에 가리니 안쪽에
const away = o => { const c = K().w(-0.05, -0.57, TOP - 0.21); return held(c.x, c.y, c.z, o, RY, 0.95); }, over = o => { const c = K().w(-0.05, -0.36, TOP + 0.085); return held(c.x, c.y, c.z, o, RY, 0.4); };
async function bring(no, there) {                     // 카운터 아래에서 꺼내 내 앞에. there = 바꿔 줄 카드를 거둔 손이 이미 아래에 있다
  const c = make(), b = desk(true); if (off()) { print(no); set(b); return; }
  const o = holder(plainly(K().fig), 'R', 0, 0.022); eye = K().w(-0.05, -0.5, TOP - 0.05); o.who.f.grip('R', 'edge', 300);
  await glide(o, away(o), there ? 220 : 470, 0, -1); print(no); set(away(o)); bite(o); await sleep(70);
  eye = c.position; await glide(o, over(o), 430, 0, 1); await lay(o, b, 640, 0.012); o.who.f.rest('R', 620); setTimeout(() => { if (where === 'desk') eye = null; }, 500);
}
async function recall(stay) {                          // 도로 가져가 카운터 아래로. stay = 손은 거기 둔다(바꿔 줄 카드를 꺼내러)
  if (!card || !card.visible) return; if (off()) { card.visible = false; return; }
  const o = holder(plainly(K().fig), 'R', 0, 0.022); eye = card.position; await take(o, desk(), 560, 0.03); await glide(o, over(o), 560, 0.01); await glide(o, away(o), 380, 0, -1);
  o.on = false; hand = null; card.visible = false; if (stay) return; eye = null; o.who.f.grip('R', 'relaxed', 200); const up = K().w(-0.08, -0.5, TOP + 0.06); await glide(o, held(up.x, up.y, up.z, o, RY, 0.2), 260, 0, 1); o.who.f.rest('R', 420);
}
function issue(no, cash) { kind = cash ? 'c' : 't'; tag = cash && cash.tag || ''; want = no; where = 'desk'; make(); owe(true); return order(() => bring(no)); }
/* 캐시: 금액이나 테이블이 바뀌었다 → 다시 적는다 */
function amount(t) { if (t) tag = t; if (pend && kind === 'c') { print(want || printed); owe(true); } }
/* 캐시 카드를 없던 일로(칩을 홀더에 담아 들고 갈 때) */
function cancel() { if (hand) hand.dead = true; hand = eye = null; where = ''; if (card) card.visible = false; if (pend) { owe(false); Chips.setStack(me().stackGroup, me().chips); Game.updateHUD(); } }
const back = () => order(async () => { await recall(); where = ''; owe(false); });      // 돈은 부른 쪽(counter.js)이 바로 이어서 돌려준다
const show = no => { kind = 't'; want = no; where = 'desk'; make(); print(no); set(desk(true)); owe(true); };
/* 카드를 받아 둔 채 설정에서 자리를 바꿨다: 설정 창이 닫히면 직원이 새 카드로 바꿔 준다 */
let want = 0, swapping = false;
function reseat(no) {
  want = no; if (where !== 'desk' || swapping || no === printed) return; if (off()) return print(no);
  swapping = true; order(async () => {
    try {
      while (where === 'desk' && document.body.dataset.sheet && !Lounge.leaving) await sleep(120);
      if (where !== 'desk' || want === printed) return; if (off()) return print(want);
      Lounge.say('자리 바꿔 드릴게요', 1500); await recall(true); let n = want; await bring(n, true); if (n !== want) print(n = want); Lounge.say(n + '번 자리예요', 1900);
    } finally { swapping = false; }
  });
}

/* ═════════════ 내 손 ═════════════ 카운터의 홀더를 드는 두 팔(counter.js 의 rig)을 빌린다. 왼팔은 몸 옆에 늘어뜨린다 */
const SEE = 0.56, BACK = 0.3, AIM = PI - 0.42, LOW = V(0.03, -0.15, -0.16), tall = O(), goal = { p: O(), q: Q(), w: null }, _e = new T.Euler(0, 0, 0, 'YXZ'); let near = 0, out = 1, look = 0;
/* 눈에서 본 카드: 눈높이보다 a 만큼 아래, 팔을 반쯤 편 거리. 내 눈을 보되 조금 눕히고 어깨(LOW)는 낮게 앞으로 둔다(팔꿈치가 내려가야 손목이 덜 꺾인다). 화면의 어디쯤(k: 0 가운데 · 1 맨 아래)에 있으려면 얼마나 아래인가 = down */
const inEye = (a, p, q) => { p.set(-0.03, -SEE * Math.sin(a), -SEE * Math.cos(a)); q.setFromEuler(_e.set(-a - BACK, 0.06, 0.1)); }, down = (pitch, k) => Math.atan(k * Math.tan(P3D.camera.fov * PI / 360)) - pitch;
function mine(r) {
  const c = r.hand('R', 1), E0 = K().E0; r.hand('L', 1); r.f.grip('L', 'relaxed', 1); r.f.track('L', V(-0.28, -0.7, 0.36).add(E0), Q().setFromEuler(new T.Euler(1.1, PI, 0, 'YXZ')));
  return { f: r.f, track: (h, p, q) => c.track(h, p, q), wrist(h, p, q) { r.f.wrist(h, p, q); p.sub(E0).add(r.sh).applyAxisAngle(Y1, r.a).add(r.eye); q.premultiply(_y.setFromAxisAngle(Y1, r.a)); } };
}
async function lift() {
  await line; const r = K().rig(), b = desk(), cam = P3D.camera; if (off()) return;
  Lounge.quiet(true); r.rack.show(false); r.hold = false; r.pin = null; r.over = true; r.tall = tall.copy(LOW); r.sh.copy(LOW); r.place(cam.position, cam.rotation.y);
  const o = holder(mine(r), 'R', AIM, 0.04), s = K().w(0.12, 0.66, TOP + 0.0), t = held(s.x, s.y, s.z, o, RY - AIM, 0.15); o.p.copy(t.p); o.q.copy(t.q); r.f.grip('R', 'edge', 1); lead(o); r.show(true);
  await take(o, b, 520, 0.02); where = 'hand'; Sfx.play('cardPull', { pos: b.p, vol: 0.4 });
  const p = O(), q = Q(); look = down(cam.rotation.x, 0.16); inEye(look, p, q); _y.setFromAxisAngle(Y1, cam.rotation.y); await glide(o, { p: p.applyQuaternion(_y).add(cam.position), q: q.premultiply(_y) }, 600);
  near = 0; out = 1; goal.w = null; r.ride = ride; r.sway = sway; r.cam = true;
}
/* 걷는 동안 매 프레임(counter.js): 읽던 카드를 손이 화면 아래로 물러날 만큼 내려 들고 가다가, 다 와서는 고개와 함께 내려놓을 자리 위로. 그 자리는 언제나 다 와서 볼 눈에서 본 것으로 적는다 */
function ride(r) {
  const o = hand, c = P3D.camera, y = c.rotation.y; if (!o) return; r.eye.copy(c.position); r.a = y; r.tall.copy(LOW).multiplyScalar(1 - near); _y.setFromAxisAngle(Y1, y);
  inEye(look * out + down(-0.3, 0.6) * (1 - out), o.p, o.q); o.p.lerp(goal.p, near).applyQuaternion(_y).add(c.position); o.q.slerp(goal.q, near).premultiply(_y); lead(o);
}
function sway(off, k, pos, a) {
  out = Math.min(out, off); near = k; if (!(k > 0)) return;
  if (!goal.w) { goal.w = tilted(spot(), hand, 0.3); goal.w.p.y += 0.11; }
  _y.setFromAxisAngle(Y1, -a); goal.p.copy(goal.w.p).sub(pos).applyQuaternion(_y); goal.q.copy(goal.w.q).premultiply(_y);
}
/* 내 앞 어디에 놓나: 내 카드가 오는 자리. 옆 사람 칩이 바짝 와 있으면 카드를 미는 손이 스치지 않을 만큼 옆으로 비킨다 */
function spot() {
  const s = P3D.seats[0], c = s.cards; let lo = -0.045, hi = 0.045;
  for (const q of Game.players) if (q !== me() && q.stackGroup.visible) for (const k of Chips.columnsOf(q.stackGroup)) {
    const x = k.x - c.x, z = k.z - c.z, u = x * s.tan.x + z * s.tan.z, v = -x * s.normal.x - z * s.normal.z; if (v < -0.08 || v > 0.24) continue;
    if (u < 0) lo = Math.max(lo, u + 0.12); else hi = Math.min(hi, u - 0.12);
  }
  const t = lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, 0)); return flat(c.x + s.tan.x * t, c.z + s.tan.z * t, s.heading);
}
const loose = r => { r.free.L = r.free.R = false; r.mix.L = r.mix.R = 1; r.ride = r.sway = null; r.cam = false; r.f.grip('L', 'rack', 1); r.f.grip('R', 'rack', 1); };      // 빌린 팔을 돌려준다
async function land() {
  const r = K().rig(), o = hand, b = spot(); make();
  if (!r.cam || !o || off()) { if (o) o.dead = true; hand = null; K().drop(); loose(r); set(b); where = 'felt'; return; }
  r.cam = false; r.ride = r.sway = null; await lay(o, b, 430, 0); where = 'felt'; Lounge.quiet(false);
  glide(o, behind(tilted(b, o, 0.1), o, 0.27, 0.12), 460); await sleep(200); o.dead = true; await K().handsUp(r, Actors.self); loose(r);
}

/* ═════════════ 딜러에게 ═════════════ */
function button() {
  if (btn) return; const css = document.createElement('style'); css.textContent = '#seatCardBtn{min-width:168px}#seatCardBtn:not([hidden]){animation:rise .28s ease-out backwards}#seatCardBtn:not([hidden])~#nextBtn{display:none}@media (max-width:600px){#seatCardBtn{min-width:0}}'; document.head.appendChild(css);
  btn = document.createElement('button'); btn.type = 'button'; btn.id = 'seatCardBtn'; btn.className = 'btn next'; btn.hidden = true; btn.innerHTML = '<span>싯카드 내밀기</span><kbd>Enter</kbd>'; btn.onclick = () => { if (ask) ask.go(); };
  const nx = document.getElementById('nextBtn'); if (nx) nx.before(btn); else document.getElementById('actions').appendChild(btn);      // '다음 판' 단추(auto.js) 바로 앞에: 싯카드를 내밀 때는 그 단추를 감춘다
  View.addTap(e => {                                  // 카드를 직접 눌러도 된다(작으니 둘레 3 cm 까지)
    if (!ask) return; const r = View.ray(e.clientX, e.clientY), t = (TOP - r.origin.y) / r.direction.y, d = O().copy(r.direction).multiplyScalar(t).add(r.origin).sub(card.position), ry = spot().ry;
    if (t > 0 && Math.abs(d.x * Math.cos(ry) - d.z * Math.sin(ry)) < W / 2 + 0.03 && Math.abs(d.x * Math.sin(ry) + d.z * Math.cos(ry)) < H / 2 + 0.03) ask.go();
  });
}
function waiting() {
  button(); return new Promise(res => {
    const go = () => { if (!ask) return; ask = null; Game.waitNext = null; btn.hidden = true; res(); };
    ask = { t: 0, said: 0, go }; Game.waitNext = go; btn.hidden = false; Game.updateHUD();
  });
}
const HX = h => h === 'L' ? 1 : -1, KEPT = o => { const t = P3D.spots.tray; return flat(t.x, t.z - 0.093, Math.round(o.turn / PI) * PI); };
const yawTo = (h, x, z) => { const t = Math.max(0, Math.min(1, (Math.hypot(x - HX(h) * 0.3, z + 0.6) - 0.3) / 0.4)); return Math.atan2(x - HX(h) * (0.42 - 0.2 * t), z + 0.5 + 0.14 * t); };      // 그 손이 거기로 뻗을 때 손끝이 보는 쪽
const gapTo = (ob, ax, az, bx, bz, r) => { let g = 9; const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1e-9; for (const o of ob) { const t = Math.max(0, Math.min(1, ((o[0] - ax) * dx + (o[1] - az) * dz) / l)); g = Math.min(g, Math.hypot(ax + dx * t - o[0], az + dz * t - o[1]) - o[2] - r); } return g; };
/* 그 손이 거기로 뻗은 팔이 ob 에서 얼마나 떨어지나(위에서 본 것). 팔꿈치가 어깨와 손목을 잇는 선에 있을 때와 바깥으로 벌어질 때 가운데 가까운 쪽 */
function armGap(ob, h, x, z, y) {
  const k = HX(h), sx = k * 0.19, sz = -0.7, wx = x - Math.sin(y) * 0.11, wz = z - Math.cos(y) * 0.11, l = Math.hypot(wx - sx, wz - sz) || 1, ex = (sx + wx) / 2 + k * (wz - sz) / l * 0.09, ez = (sz + wz) / 2 - k * (wx - sx) / l * 0.09;
  return Math.min(gapTo(ob, sx, sz, wx, wz, 0.045), gapTo(ob, sx, sz, ex, ez, 0.05), gapTo(ob, ex, ez, wx, wz, 0.045), gapTo(ob, wx, wz, x, z, 0.045));
}
/* 어디까지 밀고 딜러는 어느 손으로 집나: 딜러가 앉은 채 닿는 데 가운데, 카드와 내 손이 가는 길도 딜러 팔이 뻗을 길도 남의 칩과 버튼에서 떨어진 가까운 데 */
function meet(c, ry) {
  const s = P3D.seats[0], B = Dealer.button, st = Dealer.state(), ob = [], my = [].concat(...['L', 'R'].map(h => [Actors.self.wrist(h, O()), Actors.self.handPos(h)])).map(w => [w.x, w.z, 0.05]), to = Math.atan2(-0.2 - c.z, -c.x), cx = Math.cos(ry) * 0.015, cz = -Math.sin(ry) * 0.015;
  for (const q of Game.players) if (q !== me() && q.stackGroup.visible) for (const k of Chips.columnsOf(q.stackGroup)) ob.push([k.x, k.z, Chips.R]);
  const all = B && B.parent && B.visible ? ob.concat([[B.position.x, B.position.z, Chips.BUTTON_R]]) : ob;      // 버튼은 낮아서 카드만 비키면 된다
  const side = -c.x * s.tan.x + (-0.74 - c.z) * s.tan.z, beside = Math.hypot(c.x, c.z + 0.74) < 0.95; let best = null;
  for (let a = -9; a <= 9; a++) {
    const ux = Math.cos(to + a * 0.1), uz = Math.sin(to + a * 0.1), lt = ux * s.tan.x + uz * s.tan.z, sd = beside ? side > 0 ? -1 : 1 : lt > 0.2 ? 1 : -1, ax = s.edge.x + s.tan.x * sd * 0.17 + s.normal.x * 0.2, az = s.edge.z + s.tan.z * sd * 0.17 + s.normal.z * 0.2; let way = 9;      // 내 손: 미는 쪽의 손(팔이 몸 앞을 가로지르지 않게). 딜러 바로 옆자리면 딜러에게서 먼 쪽 손
    for (let d = 0; d <= 0.62; d += 0.03) {
      const x = c.x + ux * d, z = c.z + uz * d; way = Math.min(way, gapTo(all, x - cx, z - cz, x + cx, z + cz, 0.03)); if (d < 0.13) way = Math.min(way, gapTo(ob, x - ux * 0.08, z - uz * 0.08, x + ux * 0.07, z + uz * 0.07, 0.055), gapTo(ob, x - ux * 0.08, z - uz * 0.08, x + ux * 0.03 - uz * sd * 0.055, z + uz * 0.03 + ux * sd * 0.055, 0.016), gapTo(ob, ax, az, x - ux * 0.08, z - uz * 0.08, 0.036));
      if (d < 0.1 || !Dealer.canReach(x, z)) continue;
      for (const h of st.deckIn === 'hand' ? [st.workHand] : ['L', 'R']) {
        if (Math.hypot((x * HX(h) - 0.19) * 0.8, z + 0.62) > 0.65 && st.deckIn !== 'hand') continue; const y = yawTo(h, x, z), arm = Math.min(armGap(ob, h, x, z, y), armGap(my, h, x, z, y));
        const cost = d + a * a * 0.005 + 12 * Math.max(0, 0.016 - way) + 12 * Math.max(0, 0.05 - arm) + ((x > 0.06) === (h === 'L') ? 0 : 0.12); if (!best || cost < best.cost) best = { cost, way, arm, bad: 0, u: V(ux, 0, uz), d, h: sd > 0 ? 'R' : 'L', dh: h, x, z, yaw: y };
      }
    }
  }
  return best;
}
const clear = async () => { const f = Actors.self, w = O(); for (let i = 0; i < 24 && ['L', 'R'].some(h => { f.wrist(h, w); return f.isBusy(h) && Math.hypot(w.x - card.position.x, w.z - card.position.z) < 0.22; }); i++) await sleep(25); };      // 밀던 내 손이 물러난 다음에 딜러 손이 내려온다
async function present() {
  const c = card, p = me(), f = Dealer.figure, who = plainly(f); where = 'push'; Dealer.hush(); for (let i = 0; i < 30 && Dealer.state().busy; i++) await sleep(50);
  if (off()) return settle();
  Dealer.attend(false); const s = spot(), m = meet(c.position, s.ry), slid = m && Actors.pushIn(p, [c], 0, false, false, m), h = m && m.dh; if (!slid) return settle();
  eye = c.position; await sleep(430);
  let o = holder(who, h, s.ry - m.yaw, 0.018); f.grip(h, 'edge', 260); const come = glide(o, behind(tilted(flat(m.x, m.z, s.ry), o, LIFT), o, 0.1, 0.055), 560, 0.03);
  await slid; await come; await clear(); if (off()) return settle(o);
  const x = c.position.x, z = c.position.z; o.dead = true; o = holder(who, h, s.ry - yawTo(h, x, z), 0.018); await take(o, flat(x, z, s.ry), 130 + 900 * Math.hypot(x - m.x, z - m.z)); Sfx.play('cardPull', { pos: c.position, vol: 0.4 });      // 멎은 데서 다시 잰다
  await glide(o, held(HX(h) * 0.07, TOP + 0.2, -0.36, o, -HX(h) * 0.25, -0.85), 520, 0.02);
  Dealer.say(kind === 'c' ? printed + '번 자리, ' + fmt(p.chips) + ' 확인했습니다' : printed + '번 자리, 확인했습니다', 1900); f.emote('nod'); await sleep(560);
  await lay(o, KEPT(o), 480, 0.02, 0.62); where = 'kept'; eye = null;
  await Dealer.sell(p, p.chips, null, true); paid();
}
function paid() { where = 'kept'; owe(false); Game.updateHUD(); Actors.tidy(true); Game.logLine('싯카드 확인 · ' + (kind === 'c' ? '칩 ' : '시작 칩 ') + fmt(me().chips) + ' 받음', 'me'); }
/* 몸짓 없이 끝낸다(동작 줄이기 · 빨리 감기 · 화면이 꺼져 있을 때) */
function settle(o) {
  if (o) { o.dead = true; Dealer.figure.rest(o.h, 300); } hand = eye = null; const p = me(), t = P3D.spots.tray; P3D.killTweens(card); set(flat(t.x, t.z - 0.093, 0)); Chips.setStack(p.stackGroup, p.chips); if (P3D.reduced && !Game.auto) Dealer.say(printed + '번 자리, 확인했습니다', 1900); paid();
}
async function give(changed) {
  if (where !== 'felt') { make(); set(spot()); where = 'felt'; } Chips.setStack(me().stackGroup, 0); Lounge.lag(me().chips); Game.updateHUD();
  if (!Game.auto) { await waiting(); if (changed()) return false; }
  if (Game.auto) settle(); else await present();
  return !changed();
}

/* ═════════════ 매 프레임 · 소식 ═════════════ */
function frame(dt) {
  if (hand && hand.on) stick(hand, dt);
  if (eye && where === 'push') Dealer.figure.lookAt(card.position);
  if (!ask || document.body.dataset.sheet || window.Phone && Phone.isOpen) return;
  ask.t += dt / Math.max(P3D.speed, 0.05);
  if (App.settings.aCard) { if (ask.t > 450 || off()) ask.go(); }
  else if (ask.said < 2 && ask.t > (ask.said ? 15000 : 500)) { ask.t = 0; const t = ask.said++ ? '싯카드 주시면 칩 드릴게요' : '싯카드 보여 주세요'; setTimeout(() => { if (ask) Dealer.say(t, 2400); }, 0); }      // 여기는 딜러의 프레임보다 뒤다: 바로 말하면 말풍선이 자리를 잡기 전에 화면 구석에 한 장 그려진다
}
P3D.on('table', ({ why }) => {
  if (!card || why === 'stake') return; const no = P3D.seatNo(P3D.place, P3D.seats.length);
  if (where === 'desk' || where === 'hand') { if (why === 'seat') print(no); return; }      // 카운터에서 자리로 떠나는 길이다
  if (why === 'seat' && where === 'felt' && pend) { print(no); set(spot()); Chips.setStack(me().stackGroup, 0); return; }
  if (hand) hand.dead = true; hand = eye = null; where = ''; card.visible = false; if (pend) { owe(false); Game.updateHUD(); }      // 새 게임: 화면이 어두운 동안 치운다
});
P3D.on('set', ({ k, v }) => { if (k === 'mode' && v === 'tourney' && Lounge.here === 'cage' && !card) make(); });      // 카드를 꺼내는 순간에 그림을 만드느라 멈칫하지 않게 미리

window.SeatCard = { issue, back, show, reseat, lift, land, give, amount, cancel, get pending() { return pend; }, get cash() { return pend && kind === 'c'; }, get eye() { return where === 'desk' ? eye : null; }, _dbg: { meet, make, print, holder, tilted, flat, held, get card() { return card; }, get where() { return where; }, get hand() { return hand; }, get ask() { return ask; } } };
})();
