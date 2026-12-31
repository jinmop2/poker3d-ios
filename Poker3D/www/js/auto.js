/* auto.js — 오토(손으로 하는 일을 하나씩 맡기기)와 칩 던지기.  전역: Auto
 *
 * 오토는 손이 하는 일만 맡는다. 폴드·콜·레이즈 같은 판단은 늘 내가 한다. 설정 → 오토 탭에서 켜고 끈다(App.settings 의 aPeek · aMuck · aNext · aRebuy).
 *   Auto.on(k)          그 오토가 켜져 있나
 *   Auto.waits          '다음 판' 단추를 기다리는 중인가. game.js 가 저절로 넘기지 않고 블라인드 시계도 세운다.
 *                       친구 테이블은 늘 저절로 넘어간다(한 사람이 단추를 안 누르면 모두가 기다린다)
 *   Auto.sync()         '다음 판' 단추를 지금 상태에 맞춘다(game.js syncActions 가 부른다)
 *
 * 칩 던지기(설정 toss): 내 차례에 테이블 위 내 칩에서 손가락(마우스)을 위로 짧고 빠르게 튕기면 콜, 금액 칸을 열어 두었으면 그 금액을 낸다. 아무도 안 걸었으면 금액 칸을 연다.
 *   단추를 누른 것과 똑같이 처리되고 손짓만 다르다: 이번 행동의 r 에 toss 를 적어 두면 actors.js actChips 가 놓는 대신 던진다.
 *   내 칩에서 시작한 끌기는 언제나 고개를 돌리지 않는다(View.claim). 그냥 누르는 것은 그대로 통한다
 *   Auto.TOSS           한 번에 던지는 칩 수(넘으면 지금처럼 놓거나 민다)
 *   Auto.fling(c, from, to, amount, spot, o) → 못 낸 금액     쥐고 → 살짝 당겼다 → 휘두르며 놓는다. c = grip.js 의 손(다 던지면 c.fly = 칩이 다 멎을 때 풀리는 Promise), o = { drive(fn) actors.js 의 손 몰기, ob 비켜 갈 것들, inWay(ob, x, z) 거기 세운 칩이 파고드는 깊이 }
 */
(function () {
'use strict';
const G = Game, on = k => !!(window.App && App.settings[k]);
const $ = id => document.getElementById(id);

/* ───────────── 다음 판 단추 ───────────── */
const next = document.createElement('button');
next.id = 'nextBtn'; next.type = 'button'; next.className = 'btn next'; next.hidden = true; next.innerHTML = '<span>다음 판</span><kbd>Enter</kbd>';
next.onclick = () => { if (G.waitNext) G.waitNext(); };
$('showBtn').after(next);

const Auto = window.Auto = {
  on,
  get waits() { return !on('aNext') && !Net.on && !G.auto && !!G.waitNext; },
  sync() { const h = !Auto.waits; if (next.hidden !== h) next.hidden = h; },
};
P3D.on('set', d => { if (d.k === 'aNext' && G.waitNext) G.updateHUD(); });

/* ───────────── 카드 바로 보기 ─────────────
 * 두 장을 다 받으면 내 손이 와서 가까운 변을 살짝 들어 보고 내려놓는다(squeeze.js glance). 숙이지 않으므로 화면은 그대로 있고, 들리는 순간 아래쪽 내 카드에 패가 나온다.
 * 차례가 와도 단추는 그대로 눌린다: 행동하면 들고 있던 카드를 바로 덮는다 */
const seen = me => me.peeked[0] && me.peeked[1];
async function peek(H) {
  const me = G.players[0], mine = () => G.hand === H && on('aPeek') && me.inHand && !me.folded && !G.revealed && !seen(me);
  if (!mine() || G.auto) return;
  if (P3D.reduced || P3D.speed < 0.05) { for (const i of [0, 1]) if (!me.peeked[i]) Squeeze.onPeek(i); return; }      // 동작 줄이기: 손 없이 패만 보여 준다
  await P3D.sleep(160);                                          // 딜러의 손이 내 앞에서 물러난 다음
  for (let t = 0; t < 4000 && mine() && !Squeeze.active; t += 120) { if (await Squeeze.glance(520)) return; await P3D.sleep(120); }      // 내 손이 다른 일을 하고 있으면 기다렸다가
}
P3D.on('dealt', d => { peek(d.H); });

/* ───────────── 칩 던지기: 날아가는 칩 ─────────────
 * 손을 떠난 칩은 그 손의 빠르기 그대로 포물선을 그리고, 기운 모서리부터 펠트에 닿아 한 번 튀고, 달그락거리며 조금 미끄러져 멎는다. 자리는 미리 비어 있는 데로 정해 두고 거기 가도록 빠르기를 푼다 */
const T = THREE, TOP = P3D.TOP, R = Chips.R, GRAV = 9.8e-6, FRIC = 0.35 * GRAV, TAU = Math.PI * 2;      // m, ms
const SLIP = 0.038, MAX = 12;                                    // 닿은 데서 멎는 데까지(m), 던지는 칩 수
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v, sm = u => u * u * (3 - 2 * u);
const _q = new T.Quaternion(), _ax = new T.Vector3(), _v = new T.Vector3();
/* 칩 하나의 길: a 떠나는 자리(칩 가운데), s 설 자리 {x, y, z, n 그 기둥의 칩 수}, u 던지는 쪽, vy 위로 가는 빠르기, th0 떠날 때 앞이 들린 각, yaw 칩 무늬의 각 */
function flight(a, s, u, vy, th0, yaw) {
  const lx = -u.z, lz = u.x, al = (s.x - a.x) * u.x + (s.z - a.z) * u.z, la = (s.x - a.x) * lx + (s.z - a.z) * lz, many = s.n > 1;
  const w = many ? rnd(-1.6, -0.6) * th0 / 200 : rnd(0.4, 3) * 1e-3 * (Math.random() < 0.75 ? 1 : -1.4), spin = rnd(0.5, 2.4) * (Math.random() < 0.5 ? -1 : 1);
  let t1 = 180, th1 = 0;
  for (let i = 0; i < 6; i++) { th1 = th0 + w * t1; t1 = (vy + Math.sqrt(vy * vy + 2 * GRAV * Math.max(0, a.y - s.y - R * Math.abs(Math.sin(th1))))) / GRAV; }
  const slip = Math.min(SLIP, al * 0.4), v = (al - slip) / t1, vb = (GRAV * t1 - vy) * rnd(0.17, 0.26), t2 = 2 * vb / GRAV;
  const A = (v * 0.8) ** 2 / (2 * FRIC), k = A > 1e-9 ? (Math.sqrt((v * t2) ** 2 + 4 * A * slip) - v * t2) / (2 * A) : 0, v2 = v * k, t3 = v2 * 0.8 / FRIC;      // 튀는 동안 v2, 그다음은 마찰로 선다
  const b0 = Math.atan2(u.x, -u.z), roll = rnd(-0.014, 0.014), om = TAU / rnd(125, 165), td = many ? 34 : 62, ms = t1 + Math.max(t2 + t3 + 30, many ? 130 : 250);
  return { ms, t1, yaw: yaw + spin, path(t, o) {
    let f, l, th, b = b0, y;
    if (t < t1) { const c = t / t1; f = v * t; l = la * 0.96 * c; th = th0 + w * t; y = a.y + vy * t - GRAV * t * t / 2; }
    else {
      const q = t - t1, z = Math.max(0, 1 - q / (ms - t1)), g = Math.min(Math.max(0, q - t2), t3);
      f = al - slip + v2 * Math.min(q, t2) + v2 * 0.8 * g - FRIC * g * g / 2; l = la * (0.96 + 0.04 * sm(Math.min(1, q / (t2 + t3))));
      th = th1 * Math.exp(-q / td) * Math.cos(om * q) * z * z; b += roll * q;
      y = s.y + R * Math.abs(Math.sin(th)) + (q < t2 ? vb * q - GRAV * q * q / 2 : 0);
    }
    o.x = a.x + u.x * f + lx * l; o.z = a.z + u.z * f + lz * l; o.y = y;
    const p = (yaw + spin * Math.min(1, f / al)) / 2;
    o.q.setFromAxisAngle(_ax.set(Math.cos(b), 0, Math.sin(b)), th).multiply(_q.set(0, Math.sin(p), 0, Math.cos(p)));
  } };
}
/* 칩 n 개가 설 자리(아래 칩부터): 넷까지는 낱개로, 많으면 두세 개씩 겹쳐 앉는다. 내 베팅 자리(먼저 낸 내 칩) 곁에 모이되 남의 칩·남이 낼 자리와 가까우면 그 반대쪽으로 조금 비키고, 누구 칩인지 헷갈리지 않게 적어도 칩 하나 폭쯤 떨어진다.
 * 카드·버튼·보드를 비키고 미끄러져 들어오는 길도 비어 있어야 한다. 비좁으면 더 겹쳐 앉고, 그래도 자리가 없으면 null(던지지 않고 놓는다) */
const APART = 2 * R + 0.03, NEAR = 0.062;
function landing(n, to, u, o) {
  const c = to.position, a0 = rnd(0, TAU), them = Chips.strangers(to).slice(), low = n <= 4 ? 1 : n <= 8 ? 2 : 3; let sx = 0, sz = 0;
  for (const p of G.players) if (p.seat && p.inHand && !p.folded && !Chips.count(p.betGroup)) them.push(P3D.seats[p.seat].bet);
  for (const k of them) { const x = c.x - k.x, z = c.z - k.z, d = Math.hypot(x, z) || 1, w = Math.max(0, 0.17 - d) * 0.4 / d; sx += x * w; sz += z * w; }
  const far = Math.min(1, 0.028 / (Math.hypot(sx, sz) || 1)), cx = c.x + sx * far, cz = c.z + sz * far, mine = [{ x: cx, z: cz }].concat(Chips.columnsOf(to));
  const free = (x, z) => o.ob.every(q => o.inWay(q, x, z) <= 0), ok = (x, z) => mine.some(k => Math.hypot(k.x - x, k.z - z) < NEAR) && them.every(k => Math.hypot(k.x - x, k.z - z) >= APART) && free(x, z) && free(x - u.x * SLIP * 0.6, z - u.z * SLIP * 0.6) && free(x - u.x * SLIP * 1.2, z - u.z * SLIP * 1.2);
  for (let tall = low; tall < low + 3 && tall <= n; tall++) {
    const m = Math.ceil(n / tall), r = [0, 0.008, 0.0225, 0.026, 0.031][m], at = [], out = [];
    for (let i = 0; i < m; i++) { const a = a0 + (i + rnd(-0.1, 0.1)) / m * TAU, d = r * rnd(1, 1.2), p = Chips.freeSpot(to, cx + Math.cos(a) * d, cz + Math.sin(a) * d, ok, at); if (!ok(p.x, p.z)) break; at.push(p); }
    if (at.length < m) continue;
    at.sort((a, b) => (a.x - b.x) * u.x + (a.z - b.z) * u.z);      // 아래 칩은 가까이, 위 칩은 멀리
    for (let i = 0; i < n; i++) { const p = at[i % m], j = Math.floor(i / m); out.push({ x: p.x + (j ? rnd(-0.003, 0.003) : 0), z: p.z + (j ? rnd(-0.003, 0.003) : 0), j, n: Math.floor((n - 1 - i % m) / m) + 1 }); }
    return out;
  }
  return null;
}
/* ───────────── 칩 던지기: 손 ───────────── */
const BACK = 0.016, SWING = 160, AFTER = 210, CURVE = 0.42;      // 당기는 거리, 휘두르는 시간, 놓고 나서 따라 나가는 시간, 휘두르는 동안 간 거리 = 놓는 빠르기 × 시간 × CURVE
async function swing(c, H, to, at, u, o) {
  const f = c.fig, h = c.hand, p0 = f.handPos(h), D = at.reduce((l, s) => l + (s.x - p0.x) * u.x + (s.z - p0.z) * u.z, 0) / at.length;
  /* 손끝과 쥔 칩이 길에 선 기둥들을 넘을 높이 */
  let need = p0.y + 0.014; for (const k of Chips.columnsOf(H.from).concat(Chips.strangers(H.from))) { const x = k.x - p0.x, z = k.z - p0.z, a = x * u.x + z * u.z; if (k.top && a > -0.06 && a < 0.2 && Math.abs(x * u.z - z * u.x) < 0.055) need = Math.max(need, k.top + 0.018); }
  const t1 = clamp(90 + 1300 * (need - p0.y), 105, 190), tr = t1 + SWING; let V = 8e-4, vy = 3e-4, sR = 0, yR = need;
  for (let i = 0; i < 10; i++) {
    sR = V * SWING * CURVE - BACK; yR = need + vy * SWING * CURVE; const hh = Math.max(0.01, yR - H.drop - TOP), ta = clamp(Math.sqrt(2 * hh / GRAV) * 1.25, 170, 230);
    vy = (GRAV * ta * ta / 2 - hh) / ta; V = clamp((D - sR - SLIP) / ta, 4e-4, 1.5e-3);
  }
  f.hand(h).getWorldDirection(_v); const hl = Math.hypot(_v.x, _v.z) || 1, ha = new T.Vector3(-_v.z / hl, 0, _v.x / hl), ca = new T.Vector3(-u.z, 0, u.x), q0 = new T.Quaternion(); let now = 0, open = false, gone = false, pitch = 0;
  const pose = (t, out, q) => {
    if (!now) q0.copy(q); now = t; let s, y;
    if (t < t1) { const e = sm(t / t1); s = -BACK * e; y = p0.y + (need - p0.y) * e; pitch = -0.1 * e; }
    else if (t < tr) { const x = (t - t1) / SWING, e = x * x * (0.26 + x * 0.16); s = V * SWING * e - BACK; y = need + vy * SWING * e; pitch = -0.1 + 0.3 * x * x; }
    else { const x = Math.min(1, (t - tr) / AFTER), e = (1 - (1 - x) ** 3) / 3; s = sR + V * AFTER * e; y = yR + vy * AFTER * e; pitch = 0.2 + 0.36 * x * (2 - x); }
    out.set(p0.x + u.x * s, y, p0.z + u.z * s); q.setFromAxisAngle(ha, pitch).multiply(q0);
  };
  H.q1 = new T.Quaternion();
  /* 놓는다: 손은 멈추지 않고 지나가고, 이 프레임까지 손에 있던 칩은 다음 프레임부터 그 자리 그 빠르기로 날아간다(프레임을 다 그린 뒤에 불린다) */
  const go = () => {
    if (H.done) return; const chips = Chips.columnsOf(H.b).reduce((l, k) => l.concat(k.list), []).sort((a, b) => a.y - b.y), n = chips.length, list = chips.map((ch, i) => {
      const s = at[i]; s.y = TOP + (s.j + 0.5) * Chips.HGT; const a = H.b.localToWorld(new T.Vector3(ch.x, ch.y, ch.z));
      return Object.assign(s, { c: ch }, flight(a, s, u, vy * (1 + 0.05 * s.j + rnd(-0.03, 0.03)), pitch, 2 * Math.atan2(ch.qy, ch.qw)));
    });
    const hit = list.slice().sort((a, b) => a.t1 - b.t1), air = to.userData; air.air = H.b.userData.amount; P3D.sleep(hit[0].t1).then(() => { air.air = 0; });      // 금액표(game.js)는 첫 칩이 닿을 때 고쳐 적는다
    Grip.held.splice(Grip.held.indexOf(H), 1); H.done = true; c.fly = Chips.fling(H.b, to, list); f.grip(h, 'relaxed', 170);
    if (n > 2) { Sfx.play('chipBet', { pos: hit[0], delay: hit[0].t1, n: Math.min(n, 6) }); Sfx.play('chipClick', { pos: hit[n - 1], delay: hit[n - 1].t1 + 50, vol: 0.5 }); }
    else hit.forEach((s, i) => { Sfx.play('chipFelt', { pos: s, delay: s.t1 }); Sfx.play('chipFelt', { pos: s, delay: s.t1 + 75 + i * 20, vol: 0.35, rate: 1.08 }); });
  };
  await o.drive((t, out, q) => {
    pose(t, out, q); if (!H.done) H.b.quaternion.setFromAxisAngle(ca, pitch);
    if (!open && t > tr - 30) { open = true; f.grip(h, 'chipsOpen', 55); }
    if (t >= tr && !gone) { gone = true; Promise.resolve().then(go); }
    return t < tr + AFTER;
  });
}
async function fling(c, from, to, amount, spot, o) {
  let H = null, left = Math.floor(amount / 5) * 5;
  try {
    if (Grip.plan(from, left).rem) c.ready = () => { Chips.change(from, left); Sfx.play('chipClick', { pos: from.position }); return true; };      // 잔돈이 없으면 손이 덮고 바꾼다(Grip.move 와 같다)
    for (let i = 0; left > 0 && i < 24; i++) {
      const q = Grip.plan(from, left); let col = q.col, take = q.take; if (q.cover || H && H.n + take > MAX) break;
      if (!col) { col = c.ready && Chips.columnsOf(from).filter(k => Chips.DENOMS[k.d][0] > q.rem).sort((a, b) => a.d - b.d)[0]; if (!col) break; await Grip.pick(c, from, col, 1); continue; }
      const had = H ? H.b.userData.amount : 0, K = await Grip.pick(c, from, col, take, H, q.more); if (!K) { H = null; continue; }
      H = K; H.group = to; H.spot = H.spot || spot(); left -= H.b.userData.amount - had;
    }
    if (left > 0) { if (H) { await Grip.put(c, H, to, H.spot); H = null; } return Grip.move(c, from, to, left, spot); }      // 필요한 칩이 다른 칩 밑에 깔려 있다: 던지지 않고 지금까지처럼 놓는다
    if (!H) return left;
    const p = c.fig.handPos(c.hand), x = to.position.x - p.x, z = to.position.z - p.z, d = Math.hypot(x, z) || 1, u = { x: x / d, z: z / d }, at = landing(H.n, to, u, o);
    if (at) await swing(c, H, to, at, u, o); else await Grip.put(c, H, to, H.spot);
    return left;
  } catch (e) { if (H) Grip.drop(H); for (const K of Grip.held.slice()) if (K.fig === c.fig && K.hand === c.hand) Grip.drop(K); throw e; }
}
Auto.TOSS = MAX; Auto.fling = fling;

/* ───────────── 튕기기 ─────────────
 * 짧고 빠르게 위로 튕긴 것만 친다. 천천히 끌거나 옆으로 끌거나, 끌다가 멈춘 뒤에 떼면 아무 일도 없다. 차례가 오기 전부터 누르고 있던 손가락도 치지 않는다 */
const me = () => G.players && G.players[0], _a = { x: 0, y: 0 }, _b = { x: 0, y: 0 }, _c = { x: 0, y: 0 };
let turnAt = 0, thrown = false, picked = false, sure = -1e9;
/* 손가락이 내 칩 위인가: 화면에서 기둥마다 밑동 → 꼭대기 선분까지의 거리 */
function onChips(e) {
  const g = me().stackGroup, pad = e.pointerType === 'mouse' ? 5 : 15; if (!g || !g.visible || !Chips.count(g)) return false;
  for (const k of Chips.columnsOf(g)) {
    View.project(_v.set(k.x, TOP, k.z), _a); View.project(_v.set(k.x, k.top, k.z), _b); View.project(_v.addScaledVector(_ax.setFromMatrixColumn(P3D.camera.matrixWorld, 0), R), _c);
    const dx = _b.x - _a.x, dy = _b.y - _a.y, u = clamp(((e.clientX - _a.x) * dx + (e.clientY - _a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    if (Math.hypot(e.clientX - _a.x - dx * u, e.clientY - _a.y - dy * u) <= Math.abs(_c.x - _b.x) + pad) return true;
  }
  return false;
}
function flick(X, Y, S) {
  const n = X.length - 1, now = S[n]; let i = 0, j = n; while (i < n - 1 && Math.hypot(X[i + 1] - X[0], Y[i + 1] - Y[0]) < 7) i++;      // i = 움직이기 시작한 때. 칩을 누른 채 뜸을 들이다 튕겨도 된다
  const t0 = Math.max(S[i], S[i + 1] - 40);
  while (j > i && now - S[j - 1] <= 90) j--;                                                                                         // j = 떼기 90 ms 앞
  const up = Y[i] - Y[n]; return up >= 34 && Math.abs(X[n] - X[i]) <= up * 0.7 && now - t0 <= 380 && (Y[j] - Y[n]) / Math.max(8, now - S[j]) >= 0.45;
}
View.claim = e => {
  if (!on('toss') || Lounge.here || G.auto || !me() || document.body.dataset.sheet || window.Phone && Phone.isOpen || !onChips(e)) return null;
  const X = [e.clientX], Y = [e.clientY], S = [performance.now()], add = e => { X.push(e.clientX); Y.push(e.clientY); S.push(performance.now()); };
  return { move: add, end(e) { if (!e) return; add(e); if (G.pending && S[0] - turnAt > 300 && flick(X, Y, S)) cast(); } };
};
/* 튕겼다: 금액을 골라 두었으면 그 금액, 걸린 것이 있으면 콜, 아무도 안 걸었으면 금액 고르기. 가진 것을 다 거는 일은 한 번 더 튕겨야 한다 */
function cast() {
  const L = G.hand.legal(0), s = G.sizing(), box = $('raiseBox'), wide = !!s && !s.open && !box.hidden;      // wide = 금액 칸이 늘 보이는 넓은 화면: 이번 차례에 만졌을 때만 고른 것으로 친다
  if (s && (s.open || wide && (picked || s.val !== s.minTo))) press('raiseBtn');
  else if (L.toCall > 0) { if (L.toCall < me().chips || again('올인 콜')) press('callBtn'); }
  else if (s && s.maxTo <= s.minTo) { if (again('올인')) press('raiseBtn'); }
  else if (s) {
    if (wide) { picked = true; box.classList.remove('pick'); void box.offsetWidth; box.classList.add('pick'); } else $('raiseBtn').click();
    tell(2, '금액 고르고 튕기기');
  }
}
function press(id) { thrown = true; $(id).click(); if (G.pending) thrown = false; }      // 단추가 하는 일 그대로(금액이 방금 고쳐졌으면 한 번은 걸지 않는다)
function again(t) { const now = performance.now(); if (now - sure < 4000) return true; sure = now; G.toast('한 번 더 튕기면 ' + t); return false; }
P3D.on('act', d => { if (d.p && d.p.isHuman) { if (thrown) d.r.toss = true; thrown = false; } });
P3D.on('myturn', d => {
  if (!d.on) return; turnAt = performance.now(); thrown = picked = false; sure = -1e9;
  if (d.toCall > 0 && !(told & 1) && on('toss') && !G.auto) P3D.sleep(900).then(() => {      // 처음 한 번만, 바닥이 비어 있을 때 알려 준다. 카드 보는 법을 아직 안내하는 중이면 그다음에
    if (G.pending && !G.openN && !document.body.dataset.sheet && !Squeeze.active && !(window.Phone && Phone.isOpen) && (on('aPeek') || !document.body.classList.contains('new'))) tell(1, '칩 위로 튕기기 = 던지기', true);
  });
});
$('raiseBox').addEventListener('click', () => { picked = true; }); $('raiseBox').addEventListener('input', () => { picked = true; });
const KEY = 'p3d.toss'; let told = 0; try { told = +localStorage.getItem(KEY) || 0; } catch (e) {}
function tell(bit, text, low) { if (told & bit) return; told |= bit; try { localStorage.setItem(KEY, told); } catch (e) {} G.toast(text, low); }
{ const s = document.createElement('style'); s.textContent = '@keyframes pickbox{0%,100%{box-shadow:0 0 0 0 transparent}25%,60%{box-shadow:0 0 0 2px var(--brass)}}#raiseBox.pick{animation:pickbox 1s}'; document.head.appendChild(s); }
})();
