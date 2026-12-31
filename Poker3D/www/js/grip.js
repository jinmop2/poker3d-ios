/* grip.js — 칩을 손으로 집어 옮긴다.  전역: Grip
 *
 * 칩은 스스로 움직이지 않는다: 손이 기둥 꼭대기에서 필요한 만큼 쥐어(People.POSES.chips) 빼내면 그 묶음이 손을 따라다니고, 손이 놓은 자리에 그대로 선다.
 * 몸짓이 도중에 끊기면 쥐고 있던 묶음은 놓으려던 자리에 내려앉는다(금액은 Chips.expect 로 먼저 정해 두므로 어긋나지 않는다).
 *
 *   c = { fig, hand:'R'|'L', reach(hand, v, ms, opt) → Promise(끊기면 throw), wait(ms) → Promise, pace, mine, face, home }     누구의 어느 손인가(mine = 가까이 보이는 손: 옆 기둥을 비켜 쥔다. face = 그 사람이 더미를 보는 쪽(더미의 방향에서 잰 각). home(group, d) = 액면 d 를 쌓을 자리, 없으면 Chips.home)
 *   H = await Grip.pick(c, group, column, n[, H])       기둥에서 n 개를 쥔다. H 를 주면 쥔 묶음을 그 기둥에 얹어 함께 쥔다
 *   await Grip.put(c, H, group, {x, z, base}[, opt])    내려놓는다. opt = {ms, loose, sound}
 *   await Grip.move(c, from, to, amount, spot)          from 에서 amount 만큼 액면을 골라 쥐어 to 로 옮긴다(한 줌 16 개, 가까이 있는 같은 액면은 한꺼번에 모아 쥔다, 모자라면 여러 번). spot(i) → {x, z, base}
 *   await Grip.tidy(c, group[, max])                    흐트러진(loose) 기둥들을 액면끼리 모아 가지런히 쌓는다
 *   await Grip.unrack(c, rack, t, group[, spot])               홀더에서 t 번째 줄의 양 끝을 집어 들어 세워 group 옆에 쌓는다. c 에 track(hand, p, q)·wrist(hand) 도 있어야 한다(월드 좌표)
 *   await Grip.enrack(c, group, rack)                   group 의 기둥들을 하나씩 집어 눕혀 홀더에 담는다
 *   Grip.drop(H)                                        쥔 것을 놓으려던 자리에 바로 내려놓는다(끊겼을 때)
 */
(function () {
'use strict';
const T = THREE, { TOP } = P3D, { HGT } = Chips, CAP = 16, LOW = TOP + 0.0128;
const V = (x, y, z) => new T.Vector3(x, y, z), v0 = V(0, 0, 0), sfx = (n, p, o) => Sfx.play(n, Object.assign({ pos: p }, o));
const VAL = Chips.DENOMS.map(d => d[0]);
const held = []; let hooked = false;

const hook = () => { if (!hooked) { hooked = true; P3D.onFrame(step); } };           // 손 자세가 정해진 뒤에 돌도록 늦게 건다
function step(dt) {
  for (const H of held) {
    if (H.still) continue;
    H.fig.hand(H.hand).getWorldPosition(v0);
    const k = Math.exp(-dt / (70 * Math.max(P3D.speed, 0.02))); H.ox = H.tx + (H.ox - H.tx) * k; H.oz = H.tz + (H.oz - H.tz) * k;      // (tx, tz) = 옆 기둥을 피해 손을 비켜 대는 만큼 묶음을 반대로 민 자리: 놓을 때 튀지 않는다
    H.b.position.set(v0.x + H.ox, Math.max(TOP, v0.y - H.drop), v0.z + H.oz); H.b.updateMatrixWorld();
  }
}
/* 쥘 때 손끝 높이: 묶음의 가운데쯤, 펠트 바로 위 기둥이면 손끝이 펠트에 닿는 데까지 */
const deep = n => Math.max(Math.min(n * HGT / 2, 0.014), n * HGT - 0.0405);          // 손끝이 묶음 밑에서 이만큼 위. 높은 기둥은 손바닥에 닿지 않게 조금 위를 쥔다
const gripY = (base, n) => Math.max(base + deep(n), LOW);
const UPY = V(0, 1, 0), ax = V(0, 0, 0);
const release = H => { const i = held.indexOf(H); if (i >= 0) held.splice(i, 1); };

/* 한 손에 같이 모아 쥘 수 있는 곁의 기둥들(같은 액면). 모두 n 개를 넘지 않게 */
const SPAN = 0.085;
function near(group, col, n) {
  const out = []; let m = col.n; if (col.run !== col.n) return out;
  for (const k of Chips.columnsOf(group).map(k => [k, Math.hypot(k.x - col.x, k.z - col.z)]).sort((a, b) => a[1] - b[1])) {
    if (k[1] < 0.007 || k[1] > SPAN || k[0].d !== col.d || k[0].run !== k[0].n || m + k[0].n > n) continue;
    out.push(k[0]); m += k[0].n;
  }
  return out;
}
/* 가까이 보이는 손인가: 내 손, 그리고 포커 테이블에서 눈 앞 1.3 m 안에 있는 옆 사람 손 */
const own1 = c => c.mine || !!(window.Actors && Actors.self && c.fig === (Actors.self.fig || Actors.self)), near1 = c => own1(c) || !(window.Lounge && Lounge.here) && c.fig.handPos(c.hand).distanceTo(P3D.camera.position) < 1.3;
/* 내 손이 쥐는 방향(1인칭에서 가까이 보인다): 옆 기둥을 피해 돌린 손의 방향 { dir, dx, dz }. 곁에 걸릴 것이 없으면 {} — 팔뚝이 오는 대로 쥔다 */
function aside(c, group, x, z, base, n, skip) {
  if (!near1(c) || !Chips.columnsOf(group).some(k => { const d = Math.hypot(k.x - x, k.z - z); return d < 0.075 && d > 0.012 && k.top > gripY(base, n) - 0.01 && !has(skip, k); })) return { dx: 0, dz: 0 };
  const R = group.getWorldQuaternion(Q4()); if (c.face) R.multiply(Q4().setFromAxisAngle(UPY, c.face));
  const w = sideYaw(group, x, z, R, base, n, c.hand, skip, null, c.fig), e = w.shift * (c.hand === 'L' ? -1 : 1);
  return { dir: V(-Math.sin(w.yaw), 0, -Math.cos(w.yaw)), dx: e * Math.cos(w.yaw), dz: -e * Math.sin(w.yaw), yaw: w.yaw };
}
/* (x, z) 에 n 개를 내려놓을 때 손가락이 옆 기둥에 얼마나 걸리나(m) */
function fits(c, group, x, z, base, n) { const R = group.getWorldQuaternion(Q4()); if (c.face) R.multiply(Q4().setFromAxisAngle(UPY, c.face)); return sideYaw(group, x, z, R, base, n, c.hand, null, null, c.fig, true).deep; }
const has = (l, k) => !!l && l.some(q => q === k || q.ref === k.ref);
/* 손의 지금 방향(aside 의 yaw 와 같은 잣대) */
function yawNow(c) { c.fig.hand(c.hand).getWorldDirection(v0); return Math.atan2(-v0.x, -v0.z); }
/* 손 모양 name 의 손 메시 점들을 접점(손끝 높이의 기둥 축) 기준으로: [x, y, z, …]. 기둥보다 높이 있는 손등 쪽은 뺀다. 한 번만 만든다 */
const shape = {};
function points(h, name) {
  const key = h + name; if (shape[key]) return shape[key];
  const s = h === 'L' ? -1 : 1, P = People.POSES[name], m = People.handProbe(s, People.poseAngles(name), 0, 15, PB), q = Q4().setFromAxisAngle(XX, -P.tilt), l = [];
  for (let i = 0; i < m; i++) { ax.set(PB[i * 3] - P.at[0] * s, PB[i * 3 + 1] - P.at[1], PB[i * 3 + 2] - P.at[2]).applyQuaternion(q); if (ax.y < 0.056) l.push(ax.x, ax.y, ax.z); }
  return (shape[key] = new Float32Array(l));
}
/* 벌린 손과 오므린 손을 합친 점들(엄지 자리가 1 cm 다르다): 쥐고 놓는 동안 손은 둘 사이를 오간다. 성기게 추린다 */
function both(h) { const key = h + '+'; if (shape[key]) return shape[key]; const l = []; for (const n of ['chipsOpen', 'chips']) { const P = points(h, n); for (let i = 0; i < P.length; i += 9) l.push(P[i], P[i + 1], P[i + 2]); } return (shape[key] = new Float32Array(l)); }
/* 지금 자리에서 to 까지(닿을 때 방향 yaw) 가는 손가락이 길에 선 기둥들을 넘을 높이: up 떠나기 전에 곧게 들 만큼, over 닿기 전 높이, lift 사이의 호. 걸리는 것이 없으면 모두 0 */
const WAY = { up: 0, over: 0, lift: 0 }, STEPS = [0, 0.08, 0.16, 0.27, 0.38, 0.5, 0.62, 0.73, 0.84, 0.92, 1], NEED = [];
function way(c, groups, to, yaw, name, skip) {
  WAY.up = WAY.over = WAY.lift = 0; if (!near1(c)) return WAY;
  const P = points(c.hand, name), y0 = yawNow(c), dy = yaw === undefined ? 0 : Math.atan2(Math.sin(yaw - y0), Math.cos(yaw - y0)), a = c.fig.handPos(c.hand), rr = (Chips.R + 0.003) ** 2, L = [];
  const D = Math.hypot(to.x - a.x, to.z - a.z) || 1, ux = (to.x - a.x) / D, uz = (to.z - a.z) / D, low = Math.min(a.y, to.y) - 0.012;
  for (const g of groups) for (const k of Chips.columnsOf(g)) { const dx = k.x - a.x, dz = k.z - a.z, t = Math.max(0, Math.min(D, dx * ux + dz * uz)); if (k.top > low && !has(skip, k) && Math.hypot(dx - ux * t, dz - uz * t) < 0.13) L.push(k); }
  if (!L.length) return WAY;
  STEPS.forEach((u, j) => {
    const th = y0 + dy * u + Math.PI, cs = Math.cos(th), sn = Math.sin(th), px = a.x + (to.x - a.x) * u, py = a.y + (to.y - a.y) * u, pz = a.z + (to.z - a.z) * u; let need = 0;
    for (const k of L) { const lim = k.top + 0.003 - py; if (lim <= -0.012) continue; for (let i = 0; i < P.length; i += 9) { const n = lim - P[i + 1]; if (n <= need) continue; const x = px + P[i] * cs + P[i + 2] * sn - k.x, z = pz - P[i] * sn + P[i + 2] * cs - k.z; if (x * x + z * z < rr) need = n; } }
    NEED[j] = need; if (u < 0.1) WAY.up = Math.max(WAY.up, need); else if (u > 0.9) WAY.over = Math.max(WAY.over, need);
  });
  STEPS.forEach((u, j) => { if (u > 0.1 && u < 0.9 && NEED[j]) WAY.lift = Math.max(WAY.lift, (NEED[j] - WAY.up * (1 - u) - WAY.over * u) / Math.sin(Math.PI * u)); });
  WAY.lift = Math.min(WAY.lift, 0.08); return WAY;
}
/* 손가락이 비집고 들어갈 자리(접점 x, y, z · 방향 yaw)에 선 흐트러진 칩은 손가락에 밀려 옆으로 비켜난다(ms 동안). 가지런히 쌓은 기둥은 손을 어떻게 돌려도 3 mm 넘게 걸릴 때만 그만큼 밀려난다 */
const seatPile = g => !!(window.Game && Game.players && Game.players.some(p => p.stackGroup === g));
function part(c, group, x, y, z, yaw, skip, ms, spot) {
  if (yaw === undefined || !near1(c)) return;
  const all = Chips.columnsOf(group).filter(k => !has(skip, k)), by = all.filter(k => { const d = Math.hypot(k.x - x, k.z - z); return d > 0.016 && d < 0.13; }); if (!by.length) return;
  const P = both(c.hand), cs = Math.cos(yaw + Math.PI), sn = Math.sin(yaw + Math.PI), pts = [], tall = Math.max(...by.map(k => k.top)), RR = Chips.R + 0.001, PIT = 2 * Chips.R + 0.0014;
  for (let i = 0; i < P.length; i += 3) if (y + P[i + 1] < tall) pts.push(x + P[i] * cs + P[i + 2] * sn, y + P[i + 1], z - P[i] * sn + P[i + 2] * cs);
  const hit = { d: 0, x: 0, z: 0 }, dig = (a, top) => { hit.d = 0; for (let j = 0; j < pts.length; j += 3) if (pts[j + 1] < top) { const w = RR - Math.hypot(a.x - pts[j], a.z - pts[j + 2]); if (w > hit.d) { hit.d = w; hit.x = pts[j]; hit.z = pts[j + 2]; } } return hit.d; };
  const hard = by.some(k => !k.loose && dig(k, k.top) > 0.004), mov = hard ? by : by.filter(k => k.loose), rest = all.filter(k => !mov.includes(k)).concat(spot || [], skip ? skip[0] : [], Chips.strangers(group)), at = mov.map(k => ({ x: k.x, z: k.z })), lim = seatPile(group) && Chips.onTable(group) ? mov.map(k => [Math.max(0, Chips.offFelt(k.x, k.z)), Math.max(0.001, Chips.overLine(k.x, k.z))]) : null;      // 쥐려는 기둥 자리로 밀어 넣지도 않는다(두 기둥이 한자리에 섞여 엉뚱한 칩이 집힌다)
  const push = (a, bx, bz, r, u) => { const dx = a.x - bx, dz = a.z - bz, d = Math.hypot(dx, dz); if (d >= r) return 0; const m = (r - d) * u, l = d || 1; a.x += dx / l * m; a.z += dz / l * m; return m; };
  const D = window.Dealer, BT = D && D.button && D.button.visible ? [D.button.position, D.buttonSpot].filter(Boolean) : [], BR = Chips.R + Chips.BUTTON_R + 0.001;
  /* 앞의 14 번은 손가락에 밀리고, 그다음은 기둥끼리만 마저 떼어 놓는다: 비좁아 다 비킬 수 없으면 기둥끼리 겹치지 않는 것이 먼저다 */
  for (let it = 0, go = 1; it < 54 && (it < 14 || go > 0.0004); it++) { go = 0;
    at.forEach((a, i) => {
      if (it < 14 && dig(a, mov[i].top)) go = Math.max(go, push(a, hit.x, hit.z, RR, 1));
      for (const b of at) if (b !== a) go = Math.max(go, push(a, b.x, b.z, PIT, 0.6)); for (const b of rest) go = Math.max(go, push(a, b.x, b.z, PIT, 1));
      for (const b of BT) if (Math.hypot(mov[i].x - b.x, mov[i].z - b.z) >= BR) go = Math.max(go, push(a, b.x, b.z, BR, 1));      // 밀려난 기둥이 딜러 버튼 위로 올라타지 않게
      if (lim) go = Math.max(go, Chips.fence(a, lim[i][0], lim[i][1]));      // 나무 테두리에 올라가거나 베팅 선을 넘지도 않게
    });
    if (it < 13 && go <= 0.0003) break;
  }
  const lap = l => { let w = 0; l.forEach((a, i) => { for (let j = 0; j < i; j++) w = Math.max(w, PIT - Math.hypot(a.x - l[j].x, a.z - l[j].z)); for (const b of rest) w = Math.max(w, PIT - Math.hypot(a.x - b.x, a.z - b.z)); }); return w; };
  if (lap(at) > Math.max(0.0015, lap(mov))) return;                               // 비킬 데가 없다: 겹쳐 놓느니 그대로 둔다
  const mv = mov.map((k, i) => [k, at[i]]).filter(([k, a]) => Math.hypot(a.x - k.x, a.z - k.z) > 0.0006); if (mv.length) Chips.squeeze(group, { cs: mv.map(q => q[0]), at: mv.map(q => q[1]) }, ms);
}
const facing = (w, o) => { if (w && w.dir) o.dir = w.dir; return o; };
const sum = l => l.reduce((a, k) => a + k.n, 0), worth = (l, n) => l.slice(l.length - n).reduce((a, k) => a + VAL[k.d], 0);
/* 쥔 묶음을 (x, z, 밑면 y1) 로 옮기는 곧은 길에 걸리는 기둥을 넘을 높이: up 떠나기 전에 곧게 들 만큼, over 닿아서 내려놓기 전 높이, lift 사이의 호. 걸리는 것이 없으면 모두 0 */
const HOP = { up: 0, over: 0, lift: 0 };
function hop(H, group, x, z, y1) {
  const b = H.b.position, dx = x - b.x, dz = z - b.z, D = Math.hypot(dx, dz), W = 2 * Chips.R, hit = []; HOP.up = HOP.over = HOP.lift = 0; if (D < 0.012) return HOP;
  for (const g of H.from === group ? [group] : [H.from, group]) for (const k of Chips.columnsOf(g)) {
    const t = ((k.x - b.x) * dx + (k.z - b.z) * dz) / D, d = Math.abs((k.x - b.x) * dz - (k.z - b.z) * dx) / D, top = k.top + 0.004; if (d >= W || top <= Math.min(b.y, y1) + 0.005) continue;
    const w = Math.sqrt(W * W - d * d), u0 = (t - w) / D, u1 = (t + w) / D; if (u0 > 0.98 || u1 < 0.02) continue;
    if (u0 < 0.14) HOP.up = Math.max(HOP.up, top - b.y); if (u1 > 0.86) HOP.over = Math.max(HOP.over, top - y1); hit.push(top, Math.max(u0, 0.14), Math.min(u1, 0.86));
  }
  for (let i = 0; i < hit.length; i += 3) for (let j = 1; j < 3; j++) { const u = hit[i + j]; HOP.lift = Math.max(HOP.lift, (hit[i] - (b.y + HOP.up) * (1 - u) - (y1 + HOP.over) * u) / Math.sin(Math.PI * u)); }
  return HOP;
}
async function pick(c, group, col, n, H, more) {
  hook();
  const p = c.pace || 1, f = c.fig, h = c.hand, o = { grip: H ? 'chips' : 'chipsOpen', lift: 0 };
  const add = more && more.length ? sum(more) : 0, run = add ? Math.min(more.length, 3) * 25 : 0;     // 손가락을 오므리며 곁의 기둥까지 모은다
  if (add) col = Object.assign({}, col, { n: col.n + add, top: col.top + add * HGT });
  n = Math.min(n, col.n);
  const base = col.top - n * HGT, skip = [col].concat(more || []), w = aside(c, group, col.x, col.z, H ? base - H.n * HGT : base, H ? n + H.n : n, [col]); facing(w, o);
  if (!H) {
    const y = gripY(base, n), top = V(col.x + w.dx, Math.max(y + 0.016, col.top + 0.012), col.z + w.dz), q = way(c, [group], top, w.yaw, 'chipsOpen', skip), over = q.over, arc = q.lift, up = q.up; top.y += over; const d = f.handPos(h).distanceTo(top);
    if (up > 0.004) await c.reach(h, f.handPos(h).add(V(0, up, 0)), (45 + 700 * up) * p, { lift: 0 });
    await c.reach(h, top, (c.first || 170 + 420 * d) * p, facing(w, { grip: 'chipsOpen', lift: Math.max(arc, Math.min(0.05, 0.02 + d * 0.1)) })); c.first = 0;
    if (c.ready) { const g = c.ready; c.ready = null; if (g()) return null; }      // 손이 더미를 덮은 때 할 일(잔돈 바꾸기). true 면 기둥을 다시 고른다
    const dn = (85 + run + 400 * over) * p; part(c, group, col.x + w.dx, y, col.z + w.dz, w.yaw, skip, dn);
    const g = add && Chips.gather(group, col, more, (90 + run) * p); if (g) sfx('chipStack', col, { n: add, vol: 0.45 });
    await c.reach(h, V(col.x + w.dx, y, col.z + w.dz), dn, o); if (g) await g;
  } else {                                                                          // 쥔 것을 그 기둥에 얹고 고쳐 쥔다
    const a = V(col.x + w.dx, col.top + H.drop + 0.012, col.z + w.dz), d = f.handPos(h).distanceTo(a), q = Object.assign({}, hop(H, group, col.x, col.z, col.top + 0.012)); H.tx = -w.dx; H.tz = -w.dz;
    { const e = way(c, [group], a, w.yaw, 'chips', skip); if (e.up > 0.004) q.up = Math.max(q.up, e.up); if (e.over > 0.004) q.over = Math.max(q.over, e.over); q.lift = Math.max(q.lift, e.lift); }
    if (q.up > 0) await c.reach(h, f.handPos(h).add(V(0, q.up, 0)), (45 + 900 * q.up) * p, facing(w, { grip: 'chips', lift: 0 }));
    if (q.over > 0) await c.reach(h, V(a.x, a.y + q.over, a.z), (110 + 420 * d) * p, facing(w, { grip: 'chips', lift: Math.max(0.012, q.lift) })); else await c.reach(h, a, (110 + 420 * d) * p, facing(w, { grip: 'chips', lift: Math.max(0.012, q.lift) }));
    const g = add && Chips.gather(group, col, more, (90 + run) * p); if (g) { await c.reach(h, a, (60 + run) * p, facing(w, { grip: 'chips', lift: 0 })); await g; }
    await c.reach(h, V(a.x, col.top + H.drop, a.z), 60 * p, o);
    H.still = true; H.b.position.set(col.x, col.top, col.z); H.b.updateMatrixWorld();
    sfx('chipClick', a, { vol: 0.7 }); f.grip(h, 'chipsOpen', 60 * p);
    const y = gripY(base, n + H.n); part(c, group, a.x, y, a.z, w.yaw, skip, 80 * p);
    await c.reach(h, V(a.x, y, a.z), 80 * p, facing(w, { lift: 0 }));
  }
  f.grip(h, 'chips', 80 * p); await c.wait(80 * p);
  /* 손이 가는 사이에 그 기둥이 달라졌으면(다른 칩이 얹히거나 섞였다) 엉뚱한 칩을 집지 않는다: 쥔 것만 그대로 돌려주고, 부른 쪽이 다시 고른다 */
  const now = Chips.columnsOf(group).find(k => k.list.includes(col.ref)), ok = !!now && now.n >= n && worth(now.list, n) === (add ? n * VAL[col.d] : worth(col.list, n));
  const b = ok ? Chips.lift(group, col, n, H && H.b) : H && H.b; if (!b) return null;
  f.hand(h).getWorldPosition(v0);
  if (!H) { H = { fig: f, hand: h, b, n: 0, still: false, group, from: group, spot: null, tx: 0, tz: 0 }; held.push(H); sfx('chipClick', v0, { vol: 0.5 }); }
  if (ok) H.n += n; H.ox = b.position.x - v0.x; H.oz = b.position.z - v0.z; H.tx = H.tz = 0; H.drop = v0.y - b.position.y; H.still = false;
  if (w.dir) {                                 // 옆 기둥 사이에서는 곧게 뽑아 올린 다음에 손을 돌린다
    let up = 0; for (const k of Chips.columnsOf(group)) if (Math.hypot(k.x - col.x, k.z - col.z) < 0.075) up = Math.max(up, k.top - (v0.y - deep(H.n)) + 0.012);
    if (up > 0.004) await c.reach(h, V(v0.x, v0.y + up, v0.z), (45 + 900 * up) * p, { dir: w.dir, grip: 'chips', lift: 0 });
  }
  return H;
}
async function put(c, H, group, spot, o) {
  o = o || {}; H.group = group; H.spot = spot; H.loose = !!(o.loose || spot.loose);
  const p = c.pace || 1, y = Math.max(spot.base + H.drop, LOW), w = aside(c, group, spot.x, spot.z, spot.base, H.n), a = V(spot.x + w.dx, y, spot.z + w.dz), d = c.fig.handPos(c.hand).distanceTo(a);
  let over = 0.01; if (w.dir) for (const k of Chips.columnsOf(group)) if (Math.hypot(k.x - spot.x, k.z - spot.z) < 0.075) over = Math.max(over, k.top - y + deep(H.n) + 0.01);
  let lift = Math.min(0.05, 0.016 + d * 0.1), up = 0; H.tx = -w.dx; H.tz = -w.dz;
  if (!w.dir) { const q = hop(H, group, spot.x, spot.z, spot.base + 0.01); up = q.up; over = Math.max(over, q.over + 0.01); lift = Math.max(lift, q.lift); }      // 사이에 선 기둥을 뚫지 않고 넘는다
  { const q = way(c, H.from && H.from !== group ? [H.from, group] : [group], V(a.x, y + over, a.z), w.yaw, 'chips'); if (q.up > 0.004) up = Math.max(up, q.up); over += q.over; lift = Math.max(lift, q.lift); }      // 내 손은 손가락도 걸리지 않게
  if (up > 0) await c.reach(c.hand, c.fig.handPos(c.hand).add(V(0, up, 0)), (45 + 900 * up) * p, { grip: 'chips', lift: 0 });
  await c.reach(c.hand, V(a.x, y + over, a.z), (o.ms || 170 + 560 * d) * p, facing(w, { grip: 'chips', lift }));
  part(c, group, a.x, y, a.z, w.yaw, null, (70 + 500 * (over - 0.01)) * p, spot);
  await c.reach(c.hand, a, (70 + 500 * (over - 0.01)) * p, facing(w, { grip: 'chips', lift: 0 }));
  drop(H, 45);
  c.fig.grip(c.hand, 'chipsOpen', 70 * p); await c.wait(60 * p);
  await c.reach(c.hand, V(a.x, y + Math.max(0.012 + H.n * HGT, over), a.z), 90 * p, facing(w, { lift: 0, back: true }));
}
/* 놓는다: 그 자리로 내려앉아 더미의 칩이 된다. 내려앉는 동안(falling)에는 그 더미의 빈자리·높이를 잴 수 없다: 다음 손은 settle 로 기다린다
 * (안 기다리면 끊길 때마다 같은 기둥 위에 한 줌씩 겹쳐 얹혀 50개 높이의 기둥이 된다) */
const falling = new Map();
const inAir = new Set();                               // 놓아서 내려앉는 중인 묶음들
async function settle(c, ...groups) { for (let i = 0; i < 25 && groups.some(g => falling.has(g)); i++) await c.wait(30); }
function drop(H, ms) {
  release(H);
  const { b, group } = H; if (!b || H.done) return Promise.resolve(); H.done = true;
  const s = H.spot || Object.assign(Chips.freeSpot(group, b.position.x, b.position.z), { base: TOP }), d = Math.hypot(b.position.x - s.x, b.position.z - s.z);
  const end = () => { if (H.q1) b.quaternion.copy(H.q1); b.position.set(s.x, s.base, s.z); b.updateMatrixWorld(); Chips.land(b, group, { loose: H.loose || !H.spot }); sfx(H.n > 3 ? 'chipStack' : 'chipBet', s, { n: H.n, vol: H.n > 3 ? 0.6 : 0.75 }); };
  falling.set(group, (falling.get(group) || 0) + 1); inAir.add(H);
  return P3D.tween(b, { x: s.x, y: s.base, z: s.z }, ms || 90 + 500 * d, { arc: d > 0.03 ? 0.03 : 0 }).then(() => { const n = falling.get(group) - 1; if (n) falling.set(group, n); else falling.delete(group); inAir.delete(H); if (!H.gone) end(); });
}
/* 그 사람이 쥐고 있거나 막 놓은 칩을 그 더미의 빈자리에 바로 내려놓는다: 더미를 새로 놓을 때(새 게임·테이블 바꾸기) 손에 남은 칩이 나중에 섞여 들지 않게.
 * 금액이 그대로면 그 칩까지 합쳐 제 금액이고, 금액이 바뀌면 setStack 이 통째로 새로 쌓는다. 내려놓은 것이 있으면 true */
function toss(fig) {
  let n = 0;
  for (const H of [...held, ...inAir]) if (H.fig === fig && !H.gone) {
    release(H); H.done = H.gone = true; n++; if (!H.b) continue;
    const s = Chips.freeSpot(H.group, H.b.position.x, H.b.position.z); H.b.position.x = s.x; H.b.position.z = s.z; H.b.updateMatrixWorld(); Chips.land(H.b, H.group, { loose: true });
  }
  return n > 0;
}
/* amount 를 어떤 기둥에서 몇 개씩 쥘지: 큰 액면부터, 한 번에 가장 많이 쥐어지는 기둥에서(같으면 흐트러진 것부터).
 * 필요한 액면이 다른 칩 밑에 깔려 있으면 그 위의 over 개를 먼저 치워야 한다(cover): 손이 가장 덜 가는 기둥을 고른다 */
function plan(group, amount) {
  const comp = Chips.composition(group), need = [0, 0, 0, 0, 0]; let rem = Math.floor(amount / 5) * 5;
  for (let i = 4; i >= 0; i--) { need[i] = Math.min(comp[i], Math.floor(rem / VAL[i])); rem -= need[i] * VAL[i]; }
  const n = need.reduce((a, b) => a + b, 0), cs = Chips.columnsOf(group); let col = null, cover = null, over = 0, best = 0;
  for (const k of cs) if (need[k.d] && !(col && k.d < col.d)) {
    const lim = Math.min(need[k.d], CAP), v = Math.min(lim, k.run + (k.run < lim ? sum(near(group, k, lim)) : 0));
    if (!col || (k.d - col.d || v - best || k.loose - col.loose || k.n - col.n) > 0) { col = k; best = v; }
  }
  if (n && !col) for (const k of cs) {
    let i = k.n - 1; while (i >= 0 && !need[k.list[i].d]) i--; if (i < 0) continue;
    const d = k.list[i].d, up = k.n - 1 - i; let m = 0; while (i >= 0 && k.list[i].d === d && m < need[d]) { i--; m++; }
    const v = 2 * Math.ceil(up / CAP) + (m < need[d] ? 2 : 0) + up * 0.05; if (!cover || v < best) { cover = k; best = v; over = up; }
  }
  const more = col ? near(group, col, Math.min(need[col.d], CAP)) : [];
  return { need, n, rem, col, more, take: col ? Math.min(need[col.d], more.length ? col.n + sum(more) : col.run, CAP) : 0, cover, over };
}
const SPARE = [15, 30, 40, 60, 1e9];
/* 같은 모습(기둥마다의 액면 차례 + 할 일)이 세 번째로 돌아왔나: 집었다 도로 놓기를 되풀이하고 있다는 뜻이다 */
const again = () => { const seen = {}; return (group, more) => { const k = more + '|' + Chips.columnsOf(group).map(k => (k.loose ? '~' : '') + k.list.map(c => c.d).join('')).sort().join(' '); return (seen[k] = (seen[k] || 0) + 1) > 2; }; };
async function move(c, from, to, amount, spot) {
  let H = null, left = Math.floor(amount / 5) * 5, trip = 0;
  await settle(c, from, to);
  if (plan(from, left).rem) c.ready = () => { Chips.change(from, left); sfx('chipClick', from.position); return true; };
  else if (!own1(c) && seatPile(from)) { const n = Chips.composition(from); if (SPARE.some((m, i) => n[i] > m)) c.ready = () => Chips.colorUp(from, SPARE, null, plan(from, left).need); }      // 상대의 잔칩은 이만큼까지만: 넘치면 큰 칩으로 바꿔 쓴다
  try {
    const same = again();
    for (let guard = 0; (left > 0 || H) && guard < 60; guard++) {
      if (same(from, left + (H ? '+' + H.n : ''))) { if (H) { H.group = to; await put(c, H, to, H.spot = H.spot || spot(trip)); H = null; } break; }      // 제자리걸음: 남은 것은 부른 쪽이 마저 옮긴다
      const q = left > 0 ? plan(from, left) : { n: 0 };
      if (H && (!left || !q.col || H.n + q.take > CAP)) { const s = spot(trip++); H.spot = s; H.group = to; await put(c, H, to, s); H = null; continue; }
      if (q.cover) {
        /* 위에 얹힌 것이 한 액면이면 제 기둥으로, 섞였으면 한 줌에 들어 곁에 세워 둔다(나중에 정리할 때 나눈다). 치우던 기둥에 도로 얹지는 않는다 */
        const k = q.cover, one = q.over <= k.run; let h = one ? (c.home || Chips.home)(from, k.d) : null;
        if (!h || Math.hypot(h.x - k.x, h.z - k.z) < Chips.R) h = Object.assign(Chips.freeSpot(from, k.x, k.z, seatPile(from) && Chips.onTable(from) ? (x, z) => Chips.offFelt(x, z) <= 0.001 && Chips.overLine(x, z) <= 0.003 : null), { base: k.base, room: CAP, loose: !one });
        const G = await pick(c, from, k, Math.min(q.over, h.room, CAP)); if (G) await put(c, G, from, h); continue;
      }
      if (!q.col) {                                                                 // 그 금액을 이룰 작은 칩이 하나도 없다: 바꿀 칩을 손으로 덮고 잔돈으로 바꾼 뒤 다시 고른다
        const k = c.ready && Chips.columnsOf(from).filter(k => VAL[k.d] > q.rem).sort((a, b) => a.d - b.d)[0]; if (!k) break;
        await pick(c, from, k, 1); continue;
      }
      const had = H ? H.b.userData.amount : 0, G = await pick(c, from, q.col, q.take, H, q.more); if (!G) { H = null; continue; }
      H = G; H.group = to; H.spot = H.spot || spot(trip); left -= H.b.userData.amount - had;      // 정말로 집힌 만큼만 뺀다
    }
  } catch (e) { if (H) drop(H); for (const K of held.slice()) if (K.fig === c.fig && K.hand === c.hand) drop(K); throw e; }
  return left;
}
async function tidy(c, group, max) {
  let H = null;
  try {
    const same = again();
    for (let i = 0; i < (max || 40); i++) {
      await settle(c, group);
      if (same(group, '')) break;
      const all = Chips.columnsOf(group).filter(k => k.loose);
      if (!all.length) {                                                          // 칸이 없어 높이 올려 둔 기둥은 빈칸이 나면 스무 개씩 나눈다
        const t = own1(c) && !c.home && Chips.tall(group, (x, z, base) => fits(c, group, x, z, base, 20)); if (!t) return true;
        H = await pick(c, group, t.col, Math.min(CAP, t.col.n - 20), null); if (!H) continue; await put(c, H, group, t.spot); H = null; continue;
      }
      /* c.clear = [(x, z) → bool, …] 먼저 비울 자리(다음 판 카드를 받을 데, 그다음은 옆 사람이 베팅할 데): 거기 선 기둥부터 치운다 */
      const hot = (c.clear || []).find(f => all.some(k => f(k.x, k.z))), cs = hot ? all.filter(k => hot(k.x, k.z)) : all;
      const o = group.position; cs.sort((a, b) => b.d - a.d || Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z));
      const d = cs[0].d, spot = (n, need) => (c.home || Chips.home)(group, d, near1(c) && ((x, z, base) => fits(c, group, x, z, base, n)), need), h = spot(Math.min(CAP, sum(all.filter(k => k.d === d)))), lim = Math.min(CAP, h.room), loose = (k, n) => near(group, k, n).filter(q => q.loose);
      let col = cs[0], best = -1; for (const k of cs) if (k.d === d) { const v = Math.min(k.run, lim) + sum(loose(k, lim)); if (v > best) { best = v; col = k; } }      // 한 번에 가장 많이 모이는 데부터
      const more = loose(col, lim);
      H = await pick(c, group, col, Math.min(more.length ? col.n + sum(more) : col.run, lim), null, more); if (!H) continue;
      H.spot = h; H.group = group;
      while (H.n < lim) {
        const k = Chips.columnsOf(group).filter(k => k.loose && k.d === d && (!hot || hot(k.x, k.z))).sort((a, b) => b.run - a.run)[0]; if (!k) break;
        const m = loose(k, lim - H.n), had = H.n; if (!await pick(c, group, k, Math.min(m.length ? k.n + sum(m) : k.run, lim - H.n), H, m) || H.n === had) break;
      }
      await put(c, H, group, near1(c) && !c.home ? spot(H.n, H.n) : h); H = null;      // 손가락이 들어갈 틈은 쥔 개수에 따라 다르다: 놓기 직전에 다시 고른다
    }
  } catch (e) { for (const K of held.slice()) if (K.fig === c.fig && K.hand === c.hand) drop(K); throw e; }
  return !Chips.loose(group);
}
/* ───────────── 홀더의 한 줄을 집는 손 ─────────────
 * 홀더에서는 옆줄이 붙어 있어 옆구리를 쥘 수 없다: 줄의 양 끝을 엄지(내 쪽)와 검지·중지(저쪽)로 집어 똑바로 들어 올린다.
 * 아래 자세들은 손 메시가 홀더·옆줄·칩을 뚫지 않고 손끝이 줄 끝에 닿도록 찾은 값이다(n = 줄의 칩 수, 오른손 기준).
 *   w: 줄 틀에서 본 손목 [x, y, z, 숙임, 돌림, 기울임]. 줄 틀 = 원점이 줄의 축·홀더 한가운데, +z 가 내 쪽, 첫 칩이 z = −.034 부터
 *   c 쥔 손 · o 끝에서 8 mm 벌린 손 · u 손끝을 16 mm 든 손:  손가락 넷 [첫 관절, 둘째 관절] × 4, 벌림 × 4, 엄지 × 5 */
const ROW = [
  { n: 1, w: [.052, .099, .030, .159, .610, .192],
    c: [.953, .564, 1.089, .722, .856, .743, .764, .742, -.065, -.060, -.066, .006, .569, .170, -.299, .137, -.320],
    o: [.869, .499, 1.009, .700, .866, .731, .790, .736, -.087, -.057, -.061, .006, .421, .184, .006, .244, -.216],
    u: [.750, .832, .894, 1.098, .863, .811, .796, .746, -.078, -.059, -.067, .007, .315, .157, -.215, .415, -.016] },
  { n: 3, w: [.053, .100, .035, .173, .606, .200],
    c: [.871, .562, .996, .755, .798, .750, .719, .748, -.064, -.045, -.071, .002, .489, .186, -.289, .207, -.321],
    o: [.793, .487, .918, .720, .805, .740, .743, .743, -.094, -.045, -.066, .002, .343, .195, -.009, .313, -.225],
    u: [.552, .988, .791, 1.127, .765, .829, .727, .766, -.096, -.049, -.066, .002, .155, .174, -.306, .564, .150] },
  { n: 5, w: [.055, .100, .040, .171, .588, .202],
    c: [.827, .527, .930, .755, .751, .754, .677, .754, -.059, -.032, -.077, .002, .402, .222, -.290, .297, -.325],
    o: [.760, .436, .856, .707, .758, .740, .702, .747, -.093, -.034, -.071, .002, .266, .225, -.030, .395, -.241],
    u: [.770, .528, .899, .755, .770, .756, .707, .749, -.076, -.029, -.071, .001, .352, .237, -.210, .322, -.251] },
  { n: 8, w: [.059, .099, .046, .159, .563, .171],
    c: [.776, .480, .840, .763, .699, .760, .637, .761, -.057, -.024, -.083, .002, .288, .287, -.307, .397, -.300],
    o: [.732, .353, .776, .689, .704, .741, .660, .751, -.092, -.027, -.077, .002, .162, .287, -.071, .479, -.223],
    u: [.429, .874, .603, 1.121, .649, .835, .639, .776, -.091, -.031, -.077, .002, -.026, .268, -.315, .720, .104] },
  { n: 11, w: [.061, .101, .048, .175, .551, .150],
    c: [.749, .423, .778, .755, .654, .771, .602, .772, -.057, -.018, -.091, 0, .183, .366, -.321, .464, -.228],
    o: [.709, .296, .718, .674, .660, .745, .624, .760, -.094, -.024, -.084, 0, .068, .362, -.098, .531, -.166],
    u: [.693, .414, .740, .750, .666, .760, .626, .762, -.076, -.013, -.083, 0, .130, .365, -.225, .489, -.148] },
  { n: 14, w: [.060, .104, .048, .220, .526, .123],
    c: [.717, .428, .733, .767, .615, .784, .562, .775, -.054, -.018, -.098, -.001, .096, .493, -.364, .512, -.129],
    o: [.675, .303, .673, .686, .623, .756, .589, .765, -.089, -.023, -.090, -.001, .011, .494, -.167, .536, -.099],
    u: [.657, .424, .694, .766, .630, .774, .591, .770, -.071, -.013, -.090, -.001, .049, .485, -.258, .523, -.061] },
  { n: 17, w: [.059, .105, .051, .240, .467, .076],
    c: [.661, .440, .646, .798, .567, .801, .529, .779, -.051, -.020, -.105, -.005, .045, .621, -.440, .540, -.007],
    o: [.626, .306, .592, .710, .572, .771, .551, .771, -.081, -.023, -.097, -.004, .008, .650, -.299, .507, .017],
    u: [.586, .455, .596, .816, .569, .800, .551, .778, -.065, -.015, -.097, -.005, -.008, .614, -.328, .562, .049] },
  { n: 20, w: [.058, .101, .056, .233, .444, .087],
    c: [.565, .518, .586, .815, .530, .830, .490, .778, -.052, -.026, -.113, -.005, -.014, .769, -.547, .567, .171],
    o: [.568, .460, .577, .810, .544, .809, .520, .780, -.064, -.018, -.104, -.005, -.145, .842, -.369, .561, .239],
    u: [.636, .592, .678, .901, .578, .832, .532, .787, -.062, -.022, -.104, -.005, -.323, .881, -.364, .805, .521] },
];
/* 홀더의 끝을 앞뒤로 집어 드는 손(오른손, 홀더 틀 기준) */
const ENDS = { w: [.095, .093, .051, .487, .314, -.077], c: [.200, .708, .154, 1.039, .260, .908, .541, .322, -.082, -.042, -.030, -.002, .537, .490, -.801, -.270, .317], o: [.144, .584, .065, .981, .157, .855, .447, .249, -.097, -.054, -.035, -.009, .503, .585, -.663, -.272, .309] };
const PI = Math.PI, HALF = PI / 2, FY = new T.Quaternion().setFromAxisAngle(V(0, 1, 0), PI), Q4 = () => new T.Quaternion(), XX = V(1, 0, 0);
function angles(a) {
  const o = new Float32Array(21);
  for (let i = 0; i < 4; i++) { o[i * 4] = a[i * 2]; o[i * 4 + 1] = a[i * 2 + 1]; o[i * 4 + 2] = a[i * 2 + 1] * 0.6; o[i * 4 + 3] = a[8 + i]; }
  for (let i = 0; i < 5; i++) o[16 + i] = a[12 + i];
  return o;
}
function grasp(k, h) {                          // 표 → { p 손목 자리, q 손 방향, c·o·u 관절각 }. 왼손은 거울상
  const s = h === 'L' ? -1 : 1, w = k.w, q = Q4().setFromEuler(new T.Euler(-w[3], w[4], w[5], 'YXZ')).multiply(FY); if (s < 0) { q.y = -q.y; q.z = -q.z; }
  return { p: V(w[0] * s, w[1], w[2]), q, yaw: w[4] * s, c: angles(k.c), o: angles(k.o), u: angles(k.u || k.o) };
}
function rowGrasp(n, h) {
  let i = 0; while (i < ROW.length - 2 && ROW[i + 1].n < n) i++;
  const a = ROW[i], b = ROW[i + 1], t = Math.max(0, Math.min(1, (n - a.n) / (b.n - a.n))), mix = k => a[k].map((v, j) => v + (b[k][j] - v) * t);
  return grasp({ w: mix('w'), c: mix('c'), o: mix('o'), u: mix('u') }, h);
}
/* 선 기둥(밑면 가운데 p, 높이 n 개)을 옆에서 쥔 손목: People 의 'chips' 자세를 yaw 로 돌린 것 */
function sideGrasp(p, n, yaw, h, shift) {
  const P = People.POSES.chips, s = h === 'L' ? -1 : 1, q = Q4().setFromAxisAngle(UPY, yaw + PI).multiply(Q4().setFromAxisAngle(XX, -P.tilt));
  return { p: V(p.x, gripY(p.y, n), p.z).sub(V((P.at[0] + (shift || 0)) * s, P.at[1], P.at[2]).applyQuaternion(q)), q };
}
/* 손목과 손가락을 직접 몬다: { p, q, a } → { p, q, a }. set(s) 는 같은 박자로 칩 묶음을 옮긴다 */
const ez = t => t * t * (3 - 2 * t), HA = new Float32Array(21), hp = V(0, 0, 0), hq = Q4();
const now = c => { const o = c.wrist(c.hand); o.a = Float32Array.from(c.fig.fingerAngles(c.hand)); return o; };
function fingersAt(c, a, b, s) { for (let i = 0; i < 21; i++) HA[i] = a[i] + (b[i] - a[i]) * s; c.fig.fingers(c.hand, HA); }
function glide(c, to, ms, o) {
  const a = now(c), arc = o && o.arc || 0, lead = o && o.lead || 1;
  return P3D.animate(Math.max(ms, 30), s => {
    hp.lerpVectors(a.p, to.p, s); hp.y += arc * Math.sin(PI * s); hq.copy(a.q).slerp(to.q, s); c.track(c.hand, hp, hq);
    fingersAt(c, a.a, to.a, Math.min(1, s * lead));
  }, { ease: P3D.easeInOut });
}
/* 묶음의 놓임: 밑면 가운데 p, 세운 각 th(0 누움 … 90° 섬), 홀더 방향 R */
const lieQ = (R, th) => R.clone().multiply(Q4().setFromAxisAngle(XX, HALF - th));
const TIP = 0.87;                               // 쥐는 손을 바꾸는 각(50°)
/* 줄을 쥔 손목이 묶음(p, th)에 붙어 있을 때의 자리 */
function wristOn(g, R, p, th) {
  const q = R.clone().multiply(Q4().setFromAxisAngle(XX, -th));
  return { p: V(g.p.x, g.p.y, g.p.z + 0.034).applyQuaternion(q).add(p), q: q.multiply(g.q) };
}
/* 묶음 H 를 쥔 채 (p0, th0) → (p1, th1) */
function carry(c, H, g, R, a, b, ms, arc) {
  const p = V(0, 0, 0); H.still = true;
  return P3D.animate(Math.max(ms, 30), s => {
    p.lerpVectors(a.p, b.p, s); p.y += (arc || 0) * Math.sin(PI * s); const th = a.th + (b.th - a.th) * s, w = wristOn(g, R, p, th);
    H.b.position.copy(p); H.b.quaternion.copy(lieQ(R, th)); H.b.updateMatrixWorld(); c.track(c.hand, w.p, w.q);
  }, { ease: P3D.easeInOut });
}
/* 그 자리 둘레 7 cm 안 기둥들의 꼭대기: 묶음을 눕히거나 세우는 동안 이보다 위에 있어야 걸리지 않는다 */
function crowd(group, x, z, base) {
  let y = base; for (const k of Chips.columnsOf(group)) { const d = Math.hypot(k.x - x, k.z - z); if (d > 0.01 && d < 0.075 + 0.02) y = Math.max(y, k.top + 0.006); } return y;
}
/* 선 기둥(밑면 base, n 개)을 쥘 손의 방향: 실제 손 모양을 돌려 보며 옆 기둥을 가장 덜 건드리는 쪽을 고른다 */
const PB = new Float32Array(3 * 760);
function sideYaw(group, x, z, R, base, n, hand, skip, wall, fig, rough) {
  const r0 = new T.Euler().setFromQuaternion(R, 'YXZ').y, s = hand === 'L' ? -1 : 1, L = Chips.columnsOf(group).concat(wall || []).filter(k => { const d = Math.hypot(k.x - x, k.z - z); return d > 0.012 && d < 0.13 && k.top > gripY(base, n) - 0.012 && !has(skip, k); });      // 손끝은 쥐는 높이보다 1.3 cm 아래까지 내려간다
  if (!L.length) return { yaw: r0 + 0.4 * s, shift: 0, deep: 0 };
  const P = both(hand), y0 = gripY(base, n), RR = Chips.R * Chips.R, now = fig && yawNow({ fig, hand }), bend = []; let best = 1e9, by = 0.4, bs = 0, bd = 0;
  /* 손목은 팔뚝에서 57° 넘게 꺾이지 않는다: 그보다 돌린 손은 실제로는 덜 돌아가 엄지가 옆 기둥에 박힌다. 돌아갈 수 있는 쪽만 견준다 */
  if (fig && fig.bent) { let m = 9; for (let y = -0.8; y <= 2.2; y += 0.15) { const g = sideGrasp(ax.set(x, base, z), n, r0 + y * s, hand, 0), b = fig.bent(hand, g.p, v0.set(0, 0, 1).applyQuaternion(g.q)); bend.push(b); m = Math.min(m, b); } for (let i = 0; i < bend.length; i++) bend[i] = bend[i] > Math.max(0.96, m + 0.05) ? 9 : Math.max(0, bend[i] - 0.8) * 0.03; }
  for (const sh of rough ? [0] : [0, 0.006, -0.006]) for (let y = -0.8, i0 = 0; y <= 2.2; y += 0.15, i0++) {
    if (bend[i0] === 9 || rough && i0 % 2) continue;
    const yaw = r0 + y * s, cs = Math.cos(yaw + PI), sn = Math.sin(yaw + PI), px = x - sh * s * cs, pz = z + sh * s * sn;
    let k = 0.0008 * Math.abs(y - 0.4) + Math.abs(sh) * 0.12 + (bend[i0] || 0) + (fig ? 0.0012 * Math.abs(Math.atan2(Math.sin(yaw - now), Math.cos(yaw - now))) : 0), deepest = 0;
    for (const q of L) { const soft = q.loose ? 0.3 : 1, lim = q.top - y0; let far = 0;      // 흐트러진 칩은 손가락에 밀려 비켜나니(part) 덜 싫다
      for (let i = 0; i < P.length; i += 3) { const h = lim - P[i + 1]; if (h <= 0) continue; const dx = px + P[i] * cs + P[i + 2] * sn - q.x, dz = pz - P[i] * sn + P[i + 2] * cs - q.z, d = dx * dx + dz * dz; if (d >= RR) continue; const w = Math.min(Chips.R - Math.sqrt(d), h); k += w * 0.02 * soft; if (w > far) far = w; }
      if (far * soft > deepest) deepest = far * soft; if (k + deepest >= best) break; }
    k += deepest; if (k < best) { best = k; by = y; bs = sh; bd = deepest; }
  }
  return { yaw: r0 + by * s, shift: bs, deep: bd };
}
const edge = th => Chips.R * Math.cos(th);      // 기운 묶음의 밑면 가운데가 아래 모서리보다 이만큼 높다
/* 홀더 rack 의 t 번째 줄, k 번째 칸에서 시작하는 줄의 밑면 가운데 */
const slotAt = (rack, R, t, k) => V((t - 2) * Chips.TUBE, Chips.TUBE_Y, (k - Chips.TUBE_N / 2) * HGT).applyQuaternion(R).add(rack.position);
async function unrack(c, rack, t, group, spot) {
  hook(); const q = Chips.tubes(rack).find(k => k.t === t); if (!q) return;
  const h = c.hand, n = q.n, R = rack.getWorldQuaternion(Q4()), g = rowGrasp(n, h), k0 = Math.round((q.list[0].z / HGT) + Chips.TUBE_N / 2 - 0.5), P = slotAt(rack, R, t, k0), up = y => V(P.x, P.y + y, P.z);
  let w = wristOn(g, R, up(0.045), 0); const d = c.wrist(h).p.distanceTo(w.p);
  await glide(c, { p: w.p, q: w.q, a: g.o }, (170 + 420 * d) * (c.pace || 1), { arc: Math.min(0.04, d * 0.12), lead: 1.6 });
  w = wristOn(g, R, P, 0); await glide(c, { p: w.p, q: w.q, a: g.o }, 100 * (c.pace || 1));
  await glide(c, { p: w.p, q: w.q, a: g.c }, 70 * (c.pace || 1));
  const b = Chips.takeTube(rack, t); if (!b) return;
  const H = { fig: c.fig, hand: h, b, n, group, spot: null, still: true, q1: R.clone() }; held.push(H); sfx('chipClick', P, { vol: 0.5 });
  try {
    let s = spot && Chips.strangers(group).every(k => Math.hypot(k.x - spot.x, k.z - spot.z) > 2 * Chips.R) ? spot : Chips.home(group, q.d); if (s.room < n) s = Object.assign(Chips.freeSpot(group, s.x, s.z), { base: TOP }); H.spot = s;
    const y = crowd(group, s.x, s.z, s.base), top = Math.max(0.05, y + edge(TIP) - P.y), A = { p: P, th: 0 }, B = { p: up(top), th: 0 }, C = { p: V(s.x, y + edge(TIP), s.z), th: TIP };
    await carry(c, H, g, R, A, B, (90 + 700 * top) * (c.pace || 1));
    await carry(c, H, g, R, B, C, (190 + 620 * B.p.distanceTo(C.p)) * (c.pace || 1), 0.012);
    await swap(c, H, g, R, C, y, 1, sideYaw(group, s.x, s.z, R, s.base, n, h));
    if (y > s.base + 0.001) await lowerTo(c, H, V(s.x, s.base, s.z), g, R, 110 * (c.pace || 1));
    drop(H, 30); const e = now(c); e.a = People.poseAngles('chipsOpen'); await glide(c, e, 60 * (c.pace || 1));
    e.p.y = Math.max(e.p.y, e.p.y + s.base + n * HGT - gripY(s.base, n) + 0.018); await glide(c, e, 100 * (c.pace || 1));
  } catch (e) { drop(H); throw e; }
}
/* 쥐는 손 바꾸기: 기울어 선 묶음의 끝을 집은 손(TIP) ↔ 똑바로 선 기둥의 옆을 쥔 손. 묶음은 아래 모서리를 축으로 선다(dir 1) / 눕는다(−1) */
async function swap(c, H, g, R, C, y, dir, way) {
  const S = sideGrasp(V(C.p.x, y, C.p.z), H.n, way.yaw, c.hand, way.shift), T0 = wristOn(g, R, C.p, TIP), side = People.poseAngles('chips'), wide = People.poseAngles('chipsOpen'), mid = new Float32Array(21);
  const at = s => { const th = TIP + (HALF - TIP) * s; H.b.position.set(C.p.x, y + edge(th), C.p.z); H.b.quaternion.copy(lieQ(R, th)); H.b.updateMatrixWorld(); };
  /* w: 옮겨 쥐는 가운데쯤에 손가락을 이만큼 더 벌린다(묶음이 손 안에서 도는 동안 걸리지 않게) */
  const run = (a, b, ms, from, to, w) => { const p = V(0, 0, 0), q = Q4(); return P3D.animate(ms * (c.pace || 1), s => {
    at(from + (to - from) * s); p.lerpVectors(a.p, b.p, s); q.copy(a.q).slerp(b.q, s); const o = (w || 0) * Math.sin(PI * s); p.y += o * 0.02; c.track(c.hand, p, q);
    for (let i = 0; i < 21; i++) mid[i] = a.a[i] + (b.a[i] - a.a[i]) * s; for (const i of [0, 4, 8, 12, 16]) mid[i] -= o; c.fig.fingers(c.hand, mid);
  }, { ease: P3D.easeInOut }); };
  const a = Object.assign({ a: g.c }, T0), o = Object.assign({ a: g.o }, T0), m = Object.assign({ a: wide }, S), z = Object.assign({ a: side }, S); H.still = true;
  if (dir > 0) { await run(a, o, 50, 0, 0); await run(o, m, 180, 0, 1, 0.45); await run(m, z, 50, 1, 1); }
  else { const e = now(c); await run(e, m, 60, 1, 1); await run(m, o, 180, 1, 0, 0.45); await run(o, a, 60, 0, 0); }
}
function lowerTo(c, H, p, g, R, ms) {
  const a = H.b.position.clone(), w = now(c), v = V(0, 0, 0), u = V(0, 0, 0);
  return P3D.animate(ms, s => { v.lerpVectors(a, p, s); H.b.position.copy(v); H.b.updateMatrixWorld(); c.track(c.hand, u.copy(w.p).add(v).sub(a), w.q); }, { ease: P3D.easeInOut });
}
/* 홀더 끝을 잡고 있던 손을 벌려 위로 뺀다 */
async function rise(c, y) { const e = now(c); e.a = People.poseAngles('rackOpen'); await glide(c, e, 60 * (c.pace || 1)); e.p.y += y; await glide(c, e, 130 * (c.pace || 1)); }
/* 기둥 col 꼭대기의 n 개를 way 쪽에서 쥔다(곁의 같은 액면 more 는 손으로 모아서) */
async function pickSide(c, group, col, n, more, way) {
  hook(); const add = more.length ? sum(more) : 0, top = col.top + add * HGT, base = top - n * HGT, S = sideGrasp(V(col.x, base, col.z), n, way.yaw, c.hand, way.shift), open = People.poseAngles('chipsOpen');
  const up = { p: S.p.clone(), q: S.q, a: open }, tall = crowd(group, col.x, col.z, top) - top; up.p.y += Math.max(0.02, top - gripY(base, n) + 0.014 + tall); const d = c.wrist(c.hand).p.distanceTo(up.p);
  await glide(c, up, (170 + 420 * d) * (c.pace || 1), { arc: Math.min(0.05, 0.015 + d * 0.1), lead: 1.6 });
  if (add) { const g = Chips.gather(group, col, more, 130 * (c.pace || 1)); if (g) { sfx('chipStack', col, { n: add, vol: 0.45 }); await g; } }
  await glide(c, { p: S.p, q: S.q, a: open }, (90 + 500 * tall) * (c.pace || 1)); await glide(c, { p: S.p, q: S.q, a: People.poseAngles('chips') }, 60 * (c.pace || 1));
  const b = Chips.lift(group, col, n); if (!b) return null;
  const H = { fig: c.fig, hand: c.hand, b, n, group, spot: null, still: true }; held.push(H); sfx('chipClick', S.p, { vol: 0.5 }); return H;
}
async function enrack(c, group, rack) {
  const h = c.hand, R0 = rack.getWorldQuaternion(Q4());
  /* 홀더 바로 옆 기둥을 쥘 때 손끝이 홀더의 오른쪽 벽에 들어가지 않게: 벽도 옆 기둥처럼 비켜 쥔다 */
  const wall = [-0.026, 0, 0.026].map(z => { const p = V(2.5 * Chips.TUBE + 0.0025 - Chips.R, 0, z).applyQuaternion(R0).add(rack.position); return { x: p.x, z: p.z, top: p.y + Chips.TUBE_Y + 0.004 }; });
  for (let i = 0; i < 30; i++) {
    const rx = V(1, 0, 0).applyQuaternion(group.getWorldQuaternion(Q4())), cs = Chips.columnsOf(group).sort((a, b) => (b.x - a.x) * rx.x + (b.z - a.z) * rx.z || b.run - a.run), col = cs[0]; if (!col) return true;      // 오른쪽 기둥부터: 손이 들어갈 쪽이 비어 있다
    const ts = Chips.tubes(rack), room = k => Chips.TUBE_N - k.n;
    let t = ts.find(k => k.d === col.d && room(k) > 0), free = t ? room(t) : Chips.TUBE_N, n0 = t ? t.n : 0; t = t ? t.t : [0, 1, 2, 3, 4].find(k => !ts.some(o => o.t === k));
    if (t === undefined) { const k = ts.sort((a, b) => a.n - b.n)[0]; free = room(k); if (free <= 0) return false; t = k.t; n0 = k.n; }      // 빈 줄이 없으면 가장 덜 찬 줄에 이어 담는다
    const more = near(group, col, free), n = Math.min(more.length ? col.n + sum(more) : col.run, free), R = rack.getWorldQuaternion(Q4()), way = sideYaw(group, col.x, col.z, R, col.top + sum(more) * HGT - n * HGT, n, h, more, wall), H = await pickSide(c, group, col, n, more, way); if (!H) continue;
    const g = rowGrasp(n, h), P = slotAt(rack, R, t, n0), o = H.b.position.clone(), y = crowd(group, o.x, o.z, o.y); H.q1 = R.clone(); H.group = group; H.still = true;
    try {
      if (y > o.y + 0.001) await lowerTo(c, H, V(o.x, y, o.z), g, R, 120 * (c.pace || 1));
      const C = { p: V(o.x, y + edge(TIP), o.z), th: TIP }; await swap(c, H, g, R, C, y, -1, way);
      /* 줄이 비어 있으면 바닥까지 넣고, 먼저 담긴 칩이 있으면 손끝이 그 위에 닿지 않게 조금 위에서 놓는다 */
      const gap = n0 ? 0.0175 : 0, B = { p: V(P.x, P.y + 0.05, P.z), th: 0 }, E = { p: V(P.x, P.y + gap, P.z), th: 0 };
      await carry(c, H, g, R, C, B, (190 + 620 * C.p.distanceTo(B.p)) * (c.pace || 1), 0.02);
      await carry(c, H, g, R, B, E, 100 * (c.pace || 1));
      if (gap) { const e = now(c); e.a = g.o; await glide(c, e, 45 * (c.pace || 1)); await P3D.tween(H.b, { x: P.x, y: P.y, z: P.z }, 60); }
    } catch (e) { drop(H); throw e; }
    release(H); H.done = true; Chips.toTube(H.b, rack, t); sfx('chipStack', P, { n: H.n, vol: 0.55 });
    const e = now(c); e.a = g.o; await glide(c, e, 60 * (c.pace || 1)); e.p.y += 0.05; await glide(c, e, 100 * (c.pace || 1));
  }
  return !Chips.count(group);
}
window.Grip = { rise, sideYaw, ENDS, grasp, unrack, enrack, pick, near, put, move, tidy, drop, toss, plan, held, CAP };
})();
