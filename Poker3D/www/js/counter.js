/* counter.js — 문 옆 카운터: 바이인(지갑 → 칩)과 캐시아웃(칩 → 지갑), 칩 홀더 나르기.  전역: Counter
 *
 *   lounge.js 에 꽂는 자리 하나(id 'cage')다. 앱을 열면 여기서 시작한다(설정 '카운터에서 시작').
 *   카운터 위는 비어 있다. 직원이 칩을 미리 담아 둔 투명 플라스틱 홀더(다섯 줄 × 20개)를 카운터 아래에서 꺼내 통째로 밀어 준다.
 *   자리(at) = { g 칩 더미, a 내 정면(더미의 heading), p 홀더를 놓을 곳, self 그 자리의 내 몸(People) }. 생략하면 포커 자리
 *   Counter.pickUp(at) → Promise     빈 홀더를 꺼내 그 자리의 칩을 한 기둥씩 담아 든다
 *   Counter.setDown(at) → Promise    들고 온 홀더를 내려놓고 칩을 꺼내 쌓은 뒤 빈 홀더를 치운다
 *   Counter.sway(out, near, at, pos, yaw)     걷는 동안 든 홀더의 자리: 떠난 곳 위(out 1 → 0), 도착할 곳 at 위(near 0 → 1)
 *   Counter.stow() / Counter.unstow()    홀더를 든 채 아래로 내려 두었다가 / 다시 든다(칩을 테이블에 쌓지 않는 게임)
 *   Counter.bring(n, at) → Promise   앉아 있는 나에게 직원이 칩 n 을 홀더에 담아 가져다준다
 *   Counter.carrying                 홀더를 들고 있는가
 *
 * 카운터 윗면은 포커 테이블과 같은 높이다 → 손·칩을 다루는 코드(People, Grip, Chips)를 그대로 쓴다. 좌표는 blackjack.js 와 같은 방식(w).
 * 홀더를 든 두 손(rig)은 방 밖 먼 곳에서 자세를 잡고, 그 모형을 통째로 옮겨 눈이나 직원의 자리에 붙인다.
 */
(function () {
'use strict';
const mat = (hex, o) => { const m = new THREE.MeshStandardMaterial(Object.assign({ color: hex }, o)); m.color.convertSRGBToLinear(); return m; };
const T = THREE, { TOP, TB, scene, V, sleep } = P3D, PI = Math.PI;
const AT = Scene3D.CAGE, RY = AT.ry, COS = Math.cos(RY), SIN = Math.sin(RY);
const w = (x, z, y) => V(AT.x + x * COS + z * SIN, y === undefined ? TOP : y, AT.z - x * SIN + z * COS);
const fmt = n => Game.fmt(n), me = () => Game.players[0], calm = () => P3D.reduced || P3D.speed < 0.05;
const { say, note, hud } = Lounge;
const SPOT = [0, 0.13];                                              // 손님 앞, 홀더를 놓아 주는 곳
const RW = 5 * Chips.TUBE + 0.005, RD = Chips.TUBE_N * Chips.HGT + 0.0065, RH = Chips.TUBE_Y;      // 홀더의 폭·깊이·옆면 높이

let fig = null, pick = 0, what = null, card = null, fast = false, hurry = false;
addEventListener('pointerdown', () => { hurry = true; hint(false); }, true);       // 옮기는 동안 화면을 누르면 손이 빨라진다
/* 그걸 처음 세 번만 알려 준다 */
const HINT = '화면 누르면 빨리'; let hints = 0; try { hints = +localStorage.getItem('p3d.hurry') || 0; } catch (e) {}
function hint(on) {
  const el = document.getElementById('bjNote'); if (!on) { if (el && el.textContent === HINT) Lounge.note(''); return; }
  if (hints > 2 || P3D.speed < 0.3) return; hints++; try { localStorage.setItem('p3d.hurry', String(hints)); } catch (e) {}
  Lounge.note(HINT);
}
const pace = p => ({ get pace() { return p * (hurry ? 0.45 : 1); } });

/* ───────────── 플라스틱 칩 홀더 ───────────── */
const plastic = mat(0xdfeaf0, { roughness: 0.07, metalness: 0, transparent: true, opacity: 0.26, side: T.DoubleSide, depthWrite: false, envMapIntensity: 1.5 });
const shine = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
let rackGeo = null;
function rackGeometry() {
  if (rackGeo) return rackGeo;
  const r = Chips.R + 0.0005, y = Chips.TUBE_Y, s = new T.Shape(); s.moveTo(-RW / 2, 0); s.lineTo(RW / 2, 0); s.lineTo(RW / 2, RH);
  for (let t = 4; t >= 0; t--) { const x = (t - 2) * Chips.TUBE; s.lineTo(x + r, RH); for (let i = 1; i <= 12; i++) { const a = PI * i / 12; s.lineTo(x + r * Math.cos(a), y - r * Math.sin(a)); } }
  s.lineTo(-RW / 2, RH); s.closePath();
  const body = new T.ExtrudeGeometry(s, { depth: RD, bevelEnabled: false }); body.translate(0, 0, -RD / 2);
  /* 양 끝 막이: 칩이 앞뒤로 빠지지 않게 조금 높다 */
  const e = new T.Shape(); e.moveTo(-RW / 2, 0); e.lineTo(RW / 2, 0); e.lineTo(RW / 2, RH + 0.004); e.lineTo(-RW / 2, RH + 0.004); e.closePath();
  const wall = z => { const g = new T.ExtrudeGeometry(e, { depth: 0.0026, bevelEnabled: false }); g.translate(0, 0, z); return g; };
  /* 한 덩어리로 합친다(홀더마다 드로 콜을 줄인다) */
  const join = l => { const g = new T.BufferGeometry(); for (const n of ['position', 'normal']) { if (!l[0].attributes[n]) continue; const a = l.map(q => q.attributes[n].array), out = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } g.setAttribute(n, new T.BufferAttribute(out, 3)); } return g; };
  return rackGeo = { body: join([body, wall(-RD / 2 - 0.0002), wall(RD / 2 - 0.0024)]), line: join([new T.EdgesGeometry(body, 40), new T.EdgesGeometry(wall(-RD / 2), 40), new T.EdgesGeometry(wall(RD / 2 - 0.0026), 40)]) };
}
/* 홀더 하나: { g 모형, pile 담긴 칩(kind 'rack') } */
function makeRack() {
  const g = new T.Group(), k = rackGeometry(), R = { g, pile: null, n: 0 };
  const m = new T.Mesh(k.body, plastic), l = new T.LineSegments(k.line, shine); m.renderOrder = 3; l.renderOrder = 4; g.add(m, l);
  const sh = new T.Mesh(new T.PlaneGeometry(RW * 1.12, RD * 1.3), new T.MeshBasicMaterial({ map: shade(), transparent: true, depthWrite: false, opacity: 0.55 })); sh.rotation.x = -PI / 2; sh.position.y = 0.0006; sh.renderOrder = 1; g.add(sh); R.sh = sh;
  g.visible = false; scene.add(g); R.pile = Chips.makePile(V(0, -5, 0), 0, { kind: 'rack' });
  R.put = (p, a) => { g.position.copy(p); g.rotation.y = a; R.pile.position.copy(p); R.pile.rotation.y = a; R.pile.updateMatrixWorld(); sh.visible = p.y < TOP + 0.02; return R; };
  R.show = b => { g.visible = R.pile.visible = b; return R; };
  R.fill = n => { R.n = n; const c = Chips.rackComp(n); if (c) { Chips.setComposition(R.pile, c); R.pile.userData.amount = n; } else Chips.setStack(R.pile, n); return R; };
  return R;
}
let shadeTex = null;
function shade() {
  return shadeTex || (shadeTex = P3D.canvasTex(128, 64, (g, W, H) => { g.clearRect(0, 0, W, H); g.filter = 'none'; for (let i = 0; i < 12; i++) { g.fillStyle = 'rgba(0,0,0,.075)'; g.fillRect(i, i * 0.6, 128 - 2 * i, 64 - 1.2 * i); } }));
}

/* ───────────── 홀더를 든 두 손 ─────────────
 * 기준 눈 E0 에서 앞(-z)을 보고 홀더를 HOLD 만큼 앞·아래에 든 자세 */
const FAR = 60, E0 = V(0, 1.6, FAR), HOLD = V(0, -0.38, -0.44), UP = V(0, 1, 0), ZERO = V(0, 0, 0);
/* 홀더의 양 끝을 앞뒤로 집는다: 엄지가 내 쪽 벽, 손가락이 저쪽 벽에 닿는다(값은 grip.js 의 ENDS) */
for (const [name, k] of [['rack', 'c'], ['rackOpen', 'o']]) { const a = Grip.grasp(Grip.ENDS, 'R')[k], f = [0, 1, 2, 3]; const m = [0, 1, 2].map(j => (a[j] + a[4 + j] + a[8 + j]) / 3);      // 네 손가락을 한 모양으로 모아 굽힌다: 손가락마다 따로 맞추면 부챗살처럼 벌어져 손이 갈라져 보인다
  People.POSES[name] = { f: f.map(i => [m[0] + (i === 3 ? 0.06 : 0), m[1] - (i === 3 ? 0.08 : 0), m[2]]), spread: f.map(() => 0), thumb: Array.from(a.slice(16)), tilt: 0.08, fwd: 0.066 }; }
if (People.refreshPoses) People.refreshPoses();
const relP = {}, relQ = {};                                         // 홀더(주인 쪽 +z)에서 본 손목 자리와 손 방향
for (const h of ['L', 'R']) { const g = Grip.grasp(Grip.ENDS, h); relQ[h] = g.q; relP[h] = g.p.setY(g.p.y + Chips.TUBE_Y); }
/* 잡으러 갈 때(k 0 → 1): 손을 벌린 채 홀더 위로 갔다가 곧장 내려와 끝을 집는다 — 옆이나 밑에서 들어가면 벽을 뚫는다 */
const OVER = 0.062, OUT = 0.36, TALL = V(0, 0.28, -0.14), HIGH = V(0, 0.4, -0.14), e01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }, tq = new T.Quaternion();
const blend = (f, h, from, p, q, k) => {
  if (k < 1) {
    const a = e01(k / 0.62), y = p.y + OVER * (1 - e01((k - 0.55) / 0.35)), y0 = from.p.y; tq.copy(q); p.lerpVectors(from.p, p, a); p.y = y0 + (y - y0) * (from.idle ? e01(a * 4) : a) + 0.03 * Math.sin(PI * a); q.copy(from.q).slerp(tq, a);
    const g = from.idle && k < 0.3 ? 'relaxed' : k < (from.out ? 1 : 0.88) ? 'rackOpen' : 'rack'; if (from.g !== g) { from.g = g; f.grip(h, g, g === 'rack' || g === 'rackOpen' && from.out ? 70 : 200); }
  }
  f.track(h, p, q);
};
const wristOf = (f, h) => { const o = { p: V(0, 0, 0), q: new T.Quaternion() }; f.wrist(h, o.p, o.q); return o; };
function makeRig(look) {
  const f = People.create({ role: 'self', position: V(0, 0, FAR + 0.1), facing: PI, table: { x: 0, z: FAR - 3, ry: 0 }, look });
  const r = { f, rack: null, eye: V(0, 0, 0), a: 0, t: V(0, 0, 0), sh: V(0, 0, 0), on: false, cam: false, hold: true, d: OUT, p0: f.group.position.clone(), ry0: f.group.rotation.y, free: { L: false, R: false }, mix: { L: 1, R: 1 }, from: {}, off: { L: null, R: null } };
  const p = { L: V(0, 0, 0), R: V(0, 0, 0) }, q = { L: new T.Quaternion(), R: new T.Quaternion() };
  f.group.visible = false;
  /* 테이블 위에서 일하는 동안(r.over)은 어깨를 TALL 만큼 높이·앞으로: 낮은 어깨로는 팔꿈치가 레일을 뚫는다. 들고 걸을 때는 눈 아래 그대로. 9인(HIGH)은 옆 사람 팔 위로 넘어가게 더 높이 */
  r.over = false; r.tall = TALL; const rest = () => r.over ? r.tall : ZERO; for (const c of f.group.children) { c.visible = false; if (c === f._dbg.fb.torso) break; }      // 다리·의자·몸통은 숨긴다: 두 팔만 보인다
  r.pose = () => { f.follow(E0, { wide: 0.21, drop: 0.24, back: 0.1, ms: 1 }); for (const h of ['L', 'R']) if (!r.free[h]) { p[h].copy(relP[h]).add(HOLD).add(E0).sub(r.sh); q[h].copy(relQ[h]); if (r.off[h]) r.from[h].p.copy(r.off[h]).sub(r.sh); blend(f, h, r.from[h], p[h], q[h], r.mix[h]); } };
  r.pose(); for (const h of ['L', 'R']) f.grip(h, 'rack', 1);
  /* 눈이 eye 에 있고 a(three 의 y 회전)를 볼 때의 자리로 */
  r.place = (eye, a) => {
    r.eye.copy(eye); r.a = a;
    f.group.position.copy(r.p0).sub(E0).add(r.sh).applyAxisAngle(UP, a).add(eye); f.group.rotation.y = r.ry0 + a;
    r.t.copy(HOLD).applyAxisAngle(UP, a).add(eye);
    if (r.hold && r.rack) r.rack.put(r.t, a);
  };
  r.eyeFor = (spot, a) => spot.clone().sub(HOLD.clone().applyAxisAngle(UP, a));
  r.show = b => { r.on = b; f.group.visible = b; };
  /* 옆 사람들이 내 팔을 비키게: 겹침을 재는 자리(두 팔의 caps 와 손목)를 보이는 자리로 옮겨 적어 두고, 다음에 자세를 풀기 전에 먼 곳의 값으로 되돌린다 */
  const AL = [f._dbg.arms.L, f._dbg.arms.R], keep = AL.map(a => ({ c: new Float32Array(a.caps.length), w: V(0, 0, 0), v: V(0, 0, 0), was: V(0, 0, 0), vel: V(0, 0, 0), t: 0 })), mv = V(0, 0, 0);
  const seen = v => v.sub(E0).add(r.sh).applyAxisAngle(UP, r.a).add(r.eye), seenAt = (C, i) => { seen(mv.set(C[i], C[i + 1], C[i + 2])); C[i] = mv.x; C[i + 1] = mv.y; C[i + 2] = mv.z; };
  /* 고개를 숙인 채 일어서면 몸통 없는 위팔 끝이 화면 안에서 뭉툭하게 끊겨 보인다: 어깨가 화면 안에 들어오면 거기서 카메라 아래(화면 밖)까지 소매를 이어 준다 */
  const tg = new T.CylinderGeometry(0.078, 0.05, 1, 16, 1, true); tg.translate(0, 0.5, 0); const tails = AL.map(a => { const m = new T.Mesh(tg, a.upper.material); m.receiveShadow = true; m.visible = m.frustumCulled = false; f.group.add(m); return m; }), tS = V(0, 0, 0), tP = V(0, 0, 0), tQ = new T.Quaternion(), YY = V(0, 1, 0);
  const sleeve = () => {
    const c = P3D.camera, v = Math.tan(c.fov * PI / 360), g = f.group;
    AL.forEach((a, i) => {
      const m = tails[i]; tS.copy(a.sh.position).applyQuaternion(g.quaternion).add(g.position).sub(c.position).applyQuaternion(tQ.copy(c.quaternion).conjugate()); const d = -tS.z;
      if (!(m.visible = d > 0 && tS.y > -d * v - 0.07 && Math.abs(tS.x) < d * v * c.aspect + 0.07)) return;
      tP.set(tS.x, -0.45, 0.1).applyQuaternion(c.quaternion).add(c.position).sub(g.position).applyQuaternion(tQ.copy(g.quaternion).conjugate()).sub(a.sh.position); const l = tP.length() || 1;
      m.position.copy(a.sh.position); m.quaternion.setFromUnitVectors(YY, tP.divideScalar(l)); m.scale.set(1, l, 1);
    });
  };
  r.update = (dt, now) => {
    for (let i = 0; i < 2; i++) { const a = AL[i], k = keep[i]; if (k.t) { a.caps.set(k.c); a.wc.copy(k.w); a.wv.copy(k.v); } }
    f.update(dt, now); sleeve();
    for (let i = 0; i < 2; i++) {
      const a = AL[i], k = keep[i], C = a.caps, on = dt > 0 && now - k.t < 100; k.c.set(C); k.w.copy(a.wc); k.v.copy(a.wv); k.t = now;
      for (let j = 0; j < C.length; j += 8) { seenAt(C, j); seenAt(C, j + 3); }
      seen(a.wc); if (on) k.vel.lerp(mv.subVectors(a.wc, k.was).multiplyScalar(1000 / dt).clampLength(0, 3), 0.5); else k.vel.set(0, 0, 0); k.was.copy(a.wc); a.wv.copy(k.vel);
    }
  };
  /* (eye, a) 로 ms 동안. arc = 가운데에서 솟는 높이 */
  r.go = (eye, a, ms, arc) => {
    const e0 = r.eye.clone(), s0 = r.sh.clone(), a0 = r.a, d = Math.atan2(Math.sin(a - a0), Math.cos(a - a0)), e = V(0, 0, 0);
    return P3D.animate(ms * (hurry ? 0.6 : 1), s => { e.lerpVectors(e0, eye, s); r.sh.lerpVectors(s0, rest(), s); e.y += (arc || 0) * Math.sin(PI * s); r.place(e, a0 + d * s); }, { ease: P3D.easeInOut });
  };
  /* 제자리에 선 채 한 손을 놓아 칩을 옮긴다(Grip 의 c). 손을 놓은 동안의 좌표는 먼 곳의 모형 기준으로 바꿔 준다 */
  const near = v => v.clone().sub(r.eye).applyAxisAngle(UP, -r.a).add(E0), far = v => near(v).sub(r.sh);
  /* 멀리 뻗을 때는 어깨가 따라 나간다(몸은 보이지 않는다): 팔 길이가 모자란 만큼만 몸을 옮긴다 */
  const follow = (h, p) => { const S = V(h === 'L' ? -0.21 : 0.21, -0.24, 0.1).add(E0), b = rest(), d = near(p).sub(S).sub(b), l = d.length(); r.sh.copy(d).multiplyScalar(Math.max(0, l - 0.5) / l).add(b); r.place(r.eye, r.a); };
  r.seen = h => { const o = wristOf(f, h); o.p.sub(E0).add(r.sh).applyAxisAngle(UP, r.a).add(r.eye); o.q.premultiply(new T.Quaternion().setFromAxisAngle(UP, r.a)); return o; };      // 보이는 자리의 손목
  r.hand = (h, k) => { r.free[h] = true; return Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(pace(k))), { fig: f, hand: h, first: 0, reach: (n, v, ms, o) => f.reach(n, far(v), ms, o), wait: sleep,
    track: (n, p, q) => { follow(n, p); f.track(n, far(p), new T.Quaternion().setFromAxisAngle(UP, -r.a).multiply(q)); },
    wrist: r.seen }); };
  const near0 = h => { const o = wristOf(f, h); o.p.add(r.sh); return o; };
  r.regrip = async h => { const s0 = r.sh.clone(); if (s0.distanceTo(rest()) > 1e-4) await P3D.animate(120, s => { const w = near0(h); r.sh.lerpVectors(s0, rest(), s); r.place(r.eye, r.a); f.track(h, w.p.sub(r.sh), w.q); }); r.from[h] = wristOf(f, h); r.mix[h] = 0; r.free[h] = false; await P3D.animate(430, s => { r.mix[h] = s; }, { ease: x => x }); r.mix[h] = 1; f.grip(h, 'rack', 60); };
  /* 다른 손이 칩을 옮기는 동안 이 손은 홀더를 놓고 앉은 내 몸(self)의 쉬는 자리로 물러나 있다: 끝을 잡은 채로는 가까운 두 줄을 집는 엄지에 뚫린다 */
  const swing = (h, a, b) => P3D.animate(560 * (hurry ? 0.5 : 1), s => { r.mix[h] = a + (b - a) * s; }, { ease: x => x });
  r.leave = async (h, self) => { if (!self) return; const o = { p: V(0, 0, 0), q: new T.Quaternion(), idle: true, out: true }; self.wrist(h, o.p, o.q); r.off[h] = near(o.p); o.q.premultiply(new T.Quaternion().setFromAxisAngle(UP, -r.a)); r.from[h] = o; swing(h, 1, 0); await sleep(hurry ? 70 : 160); };
  r.back = async h => { if (!r.off[h]) return; r.from[h].out = false; await swing(h, r.mix[h], 1); r.mix[h] = 1; r.off[h] = null; f.grip(h, 'rack', 60); };
  r.grip = (k, ms) => { for (const h of ['L', 'R']) f.grip(h, k, ms); };
  return r;
}
let mine = null, staff = null, spare = null;
const need = () => { if (!mine) mine = makeRig(); if (!mine.rack) { mine.rack = spare || makeRack(); spare = null; } return mine; };
const camA = () => P3D.camera.rotation.y;
const back = (eye, a, d, y) => V(0, y, d).applyAxisAngle(UP, a).add(eye);      // 그 자리에서 d 만큼 물러나 y 만큼 내린 곳(화면 밖)
/* 놓여 있는 홀더(가운데 spot, 방향 a)를 두 손으로 들어 눈앞으로 */
async function lift(r, spot, a) { await reachFor(r, spot, a); raise(r, spot); }
/* 빈 두 손이 화면 아래에서 올라와 홀더 위를 넘어 내려오며 양 끝을 집는다. 레일 밖(r.d)에서 솟아 레일을 위로 넘어 들어온다 */
async function reachFor(r, spot, a) {
  const e = r.eyeFor(spot, a); r.hold = false; r.over = true; r.sh.copy(r.tall); r.grip('rackOpen', 1); r.place(back(e, a, r.d + 0.26, -0.2), a); r.show(true);
  await r.go(back(e, a, r.d, 0.1), a, 170, 0);
  await r.go(back(e, a, 0.03, OVER + 0.012), a, 270, 0.03); await r.go(e, a, 130, 0); r.grip('rack', 60); await sleep(60);
}
function raise(r, spot) { r.hold = true; r.place(r.eye, r.a); Sfx.play('chipClick', { pos: spot, vol: 0.6 }); }
async function lower(r, spot, a, ms) {
  const near = r.pin && r.pin.k > 0.9; r.pin = null; r.over = true;      // 다 와서 이미 그 위에 들고 있으면 내려놓기만 한다
  await r.go(r.eyeFor(spot, a), a, near ? 430 : ms || 620, near ? 0 : 0.03); r.hold = false; Sfx.play('chipStack', { pos: spot, n: 6, vol: 0.5 });
}
const leaveHands = async (r, a) => { r.grip('rackOpen', 80); await sleep(80); const e = r.eye.clone(); await r.go(back(e, a, 0, OVER), a, 170, 0); await r.go(back(e, a, r.d, 0.1), a, 300, 0); await r.go(back(e, a, r.d + 0.26, -0.2), a, 240, 0); r.show(false); };
/* 손에 든(또는 잡고 있는) 홀더를 몸 쪽으로 빼 화면 아래로 내린다 / 아래에서 꺼내 온다 */
async function away(r, a, self, quick) {
  const k = quick ? 0.75 : 1; r.hold = true; const e = r.eye.clone(); await r.go(back(e, a, 0.01, 0.09), a, 230 * k, 0);
  const dn = r.go(back(e, a, r.d, 0.1), a, 320 * k, 0).then(() => r.go(back(e, a, r.d + 0.26, -0.2), a, 260 * k, 0));
  if (self) await sleep(190 * k).then(() => handsUp(r, self)); await dn; r.show(false); r.rack.show(false);      // 홀더가 화면 아래로 빠지자마자 앉은 내 두 손(self)이 거기서 이어받는다
}
async function fetch(r, spot, a) {
  const e = r.eyeFor(spot, a); r.hold = true; r.over = true; r.sh.copy(r.tall); r.place(back(e, a, r.d + 0.26, -0.2), a); r.show(true); r.rack.show(true);
  await r.go(back(e, a, r.d, 0.1), a, 260, 0); await r.go(back(e, a, 0.01, 0.09), a, 320, 0); await r.go(e, a, 230, 0); r.hold = false; Sfx.play('chipClick', { pos: spot, vol: 0.5 });
}
const deskA = RY, desk = () => w(SPOT[0], SPOT[1]), land = () => ({ p: desk(), a: deskA, tall: ZERO, hang: 0.07 });
function drop() { Lounge.quiet(false); if (mine) { mine.cam = false; mine.pin = null; mine.show(false); if (mine.rack) { mine.rack.show(false); Chips.setStack(mine.rack.pile, 0); } } }

/* ───────────── 자리에서 담고 꺼내기 ───────────── */
const seatAt = () => { const s = P3D.seats[0], c = rackSpot(); return { g: me().stackGroup, a: s.heading, p: c.clone(), d: c.d, tall: P3D.seats.length > 5 ? HIGH : TALL, self: Actors.self }; };
/* 홀더를 놓을 곳: 내 카드 자리 둘레에서, 네 귀퉁이가 펠트 위에 있고 내 칩·옆 사람 칩·딜러 버튼과 닿지 않는 데 */
const RAIL = 0.176;
/* 테이블 가장자리까지의 거리. 같은 방향의 둘레 점 근처만 훑는다(이 셈이 자리에 도착하는 순간 수천 번 불린다) */
const RIM = Array.from({ length: 360 }, (_, i) => [P3D.TA * Math.cos(i / 180 * PI), TB * Math.sin(i / 180 * PI)]);
const edgeGap = (x, z) => { const m = Math.round(Math.atan2(z / TB, x / P3D.TA) / PI * 180); let b = 81; for (let i = m - 14; i <= m + 14; i++) { const e = RIM[(i + 360) % 360], u = e[0] - x, v = e[1] - z, d = u * u + v * v; if (d < b) b = d; } return Math.sqrt(b); };
/* 위에서 본, 홀더를 든 왼손이 홀더 밖으로 나오는 데(손끝 · 손등 · 엄지 · 아래팔: 두 끝과 굵기). 오른손은 뒤집은 것 */
const HANDS = [[-0.098, -0.041, -0.052, -0.058, 0.009], [-0.052, -0.058, -0.033, -0.049, 0.009], [-0.092, 0.041, -0.098, -0.041, 0.012], [-0.069, 0.043, -0.041, 0.047, 0.011], [-0.104, 0.061, -0.268, 0.255, 0.036]];
const handGap = (x, z) => { let m = 9; for (const h of HANDS) for (const X of [x, -x]) { const u = h[2] - h[0], v = h[3] - h[1], t = Math.max(0, Math.min(1, ((X - h[0]) * u + (z - h[1]) * v) / (u * u + v * v))); m = Math.min(m, Math.hypot(X - h[0] - u * t, z - h[1] - v * t) - h[4]); } return m; };
/* 두 손이 레일 바깥에서 솟을 수 있는 거리: 옆자리는 레일이 비스듬해서 더 물러나야 한다 */
const outside = (c, a) => { let d = OUT; for (const n of [-0.16, 0, 0.16]) for (; d < 0.8; d += 0.02) { const x = c.x + n * Math.cos(a) + (d - 0.066) * Math.sin(a), z = c.z - n * Math.sin(a) + (d - 0.066) * Math.cos(a); if ((x / P3D.TA) ** 2 + (z / TB) ** 2 > 1 && edgeGap(x, z) > 0.105) break; } return d; };
let spotKey = '', spotV = null;
function rackSpot() {
  const L = P3D.seats, s = L[0], B = Dealer.buttonSpot || L[Game.dealer] && L[Game.dealer].button, key = L.length + '|' + P3D.place + '|' + Game.dealer + (B ? '|' + B.x.toFixed(2) + ',' + B.z.toFixed(2) : ''); if (key === spotKey) return spotV;
  const cos = Math.cos(s.heading), sin = Math.sin(s.heading), at = (x, z) => V(s.cards.x + x * cos + z * sin, TOP, s.cards.z - x * sin + z * cos);
  const obs = Chips.slots(me().stackGroup, [4, 3, 2, 1, 0]).map(q => [q, Chips.R + 0.002]); L.forEach((q, i) => { if (i) obs.push([q.stack, 0.075], [q.cards, 0.07]); }); if (B) obs.push([B, 0.035]);
  let best = null;
  for (let i = -18; i <= 14; i++) for (let j = -24; j <= 7; j++) {
    const x = i * 0.01, z = j * 0.01, c = at(x, z); let k = Math.hypot(x, z) * 0.12;
    for (const a of [-1, 1]) for (const b of [-1, 1]) k += 8 * Math.max(0, RAIL - edgeGap(c.x + a * RW / 2 * cos + b * RD / 2 * sin, c.z - a * RW / 2 * sin + b * RD / 2 * cos));
    for (const [o, r] of obs) { const dx = o.x - c.x, dz = o.z - c.z, u = Math.abs(dx * cos - dz * sin) - RW / 2, v = Math.abs(dx * sin + dz * cos) - RD / 2; k += 10 * Math.max(0, r + 0.004 - (Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(0, Math.max(u, v)))); }
    if (!Game.dealer && B) { const dx = B.x - c.x, dz = B.z - c.z; k += 10 * Math.max(0, 0.033 - handGap(dx * cos - dz * sin, dx * sin + dz * cos)); }
    if (!best || k < best.k) best = { k, c };
  }
  spotKey = key; spotV = best.c; spotV.k = best.k; spotV.d = outside(spotV, s.heading); return spotV;
}
/* 걸어 나갈 때는 집어 든 자리 위에서 눈앞으로, 다 와서는 눈앞에서 내려놓을 자리 위로 고개와 함께 옮겨 간다(pin.k 0 = 눈앞, 1 = 그 자리 위). 눈앞에 든 채 고개를 숙이면 두 팔이 테이블 가운데로 뻗은 것처럼 보인다.
 * HANG = 그 위로 드는 높이(낮으면 비스듬한 옆자리에서 레일을 스친다. 레일이 없는 카운터는 at.hang 으로 낮게). 그 자리는 언제나 눈(pos, 고개 y)에서 본 것으로 적는다: 테이블에 못박으면 손이 몸을 두고 먼저 가거나 뒤에 남는다 */
const HANG = 0.17, pinE = V(0, 0, 0), turned = d => Math.atan2(Math.sin(d), Math.cos(d));
const above = at => ({ at, k: 1, eye: mine.eyeFor(at.p, at.a).add(V(0, at.hang || HANG, 0)), rel: V(0, 0, 0), da: 0, tall: at.tall || TALL });
const from = (g, pos, y) => { g.rel.copy(g.eye).sub(pos).applyAxisAngle(UP, -y); g.da = turned(g.at.a - y); return g; };
function ride(r) {
  const c = P3D.camera, y = c.rotation.y, g = r.pin, k = g ? g.k : 0; if (!(k > 0)) { r.sh.set(0, 0, 0); return r.place(c.position, y); }
  r.sh.copy(g.tall).multiplyScalar(k); r.place(pinE.copy(g.rel).multiplyScalar(k).applyAxisAngle(UP, y).add(c.position), y + g.da * k);
}
/* out 1 → 0 = 떠난 자리에서 멀어짐, near 0 → 1 = at 에 다 옴(그때 눈은 pos, 고개는 yaw) */
function sway(out, near, at, pos, yaw) {
  const r = mine; if (!r || !r.cam) return; if (r.sway) return r.sway(out, near, pos, -yaw);      // 싯카드를 들고 있다(seatcard.js)
  if (near > 0 && at) { if (!r.pin || r.pin.at !== at) r.pin = above(at); from(r.pin, pos, -yaw).k = near; } else if (r.pin) r.pin.k = Math.min(r.pin.k, out);
}
/* 집은 홀더를 그 자리 위로 한 뼘 들고 떠날 채비를 한다 */
async function perch(at) { Lounge.quiet(true); const g = above(at); mine.tall = g.tall; mine.over = true; await mine.go(g.eye, at.a, 300, 0); mine.pin = from(g, P3D.camera.position, camA()); mine.cam = true; }
async function toCam(ms) { const c = View.cur; mine.pin = null; mine.over = false; Lounge.quiet(true); await mine.go(c.pos.clone(), camA(), ms, 0.02); mine.cam = true; }
/* 앉아 있는 내 몸(두 손)을 아래로 내려 감춘다: 홀더를 다루는 손과 같이 보이지 않게 */
async function body(self) {
  if (!self) return; const g = self.group, y = self._y0 === undefined ? self._y0 = g.position.y : self._y0;
  await P3D.animate(240, s => { g.position.y = y - 0.3 * s; }); g.visible = false; g.position.y = y;
}
/* 빈 홀더를 레일 아래로 내린 그 두 손이 곧장 쉬는 자리로 돌아온다: 먼저 레일 위로 올라서고, 레일을 따라 양옆으로 벌어진다(밑으로 돌아가면 손이 한동안 보이지 않다가 양 구석에서 불쑥 나온다) */
async function handsUp(r, self) {
  for (const h of ['L', 'R']) self.rest(h, 1); for (let i = 0, t = performance.now(); i < 12; i++) self.update(16, t);      // 떠날 때 칩을 쌓던 손이 테이블 위에 그대로 멎어 있을 수 있다: 쉬는 자리에서 시작한다
  const B = V(0, 0, 1).applyAxisAngle(UP, r.a), p = V(0, 0, 0), q = new T.Quaternion();
  const W = ['L', 'R'].map(h => { const a = r.seen(h), b = wristOf(self, h), d = b.p.clone().sub(a.p), k = d.dot(B); return { h, a, b, d, k }; });
  const put = s => { const u = e01(s / 0.5), k = e01((s - 0.12) / 0.88); for (const { h, a, b, d, k: bk } of W) { p.copy(a.p).addScaledVector(d, k).addScaledVector(B, bk * (u - k)); p.y = a.p.y + d.y * u + 0.05 * Math.sin(PI * e01(s)); self.track(h, p, q.copy(a.q).slerp(b.q, k)); } };
  if (self._y0 !== undefined) self.group.position.y = self._y0; put(0); self.group.visible = true; r.show(false);
  await P3D.animate(430, put, { ease: x => x }); for (const { h } of W) self.rest(h, 120);
}
const FULL = 5 * Chips.TUBE_N, haste = k => k < 4 ? 0.72 : k < 5 ? 0.66 : 0.6;      // 홀더 하나에 담기는 칩 / 옮길 기둥이 많을수록 손이 빨라진다
/* 손으로 옮기기에 너무 많은 칩은 화면이 어두운 사이에 옮긴다: 저절로 움직이는 것처럼 보이지 않게 */
async function dark(f) { if (document.hidden) return f(); const b = document.body.classList; b.add('away'); await sleep(240); f(); await sleep(140); b.remove('away'); await sleep(160); }
async function pickUp(at) {
  const p = me(); at = at || seatAt(); need(); const R = mine.rack; if (SeatCard.cash) SeatCard.cancel();      // 칩을 받기 전에 일어났다: 카드 대신 칩을 담아 간다
  if (p.chips < 5 || calm()) { if (at.self) at.self.group.visible = false; drop(); Chips.setStack(at.g, 0); return; }
  hurry = false; Lounge.label('칩을 담는 중');
  /* 홀더에 다 안 들어가거나 오갈 기둥이 너무 많은 더미(방금 딴 칩 무더기)는 한 줄씩 담지 않고 한꺼번에 담는다 */
  const k = Chips.columnsOf(at.g).length, many = Chips.pending(at.g) || Chips.count(at.g) > FULL || k > 5;
  if (!many) hint(true);
  if (at.self && at.self.group.visible) await body(at.self); R.fill(0); mine.tall = at.tall || TALL; mine.d = at.d || OUT; await fetch(mine, at.p, at.a);
  if (!document.hidden && !many) {
    Chips.expect(at.g, 0); Chips.expect(R.pile, p.chips);
    try { const c = mine.hand('R', haste(k)); await mine.leave('L', at.self); await Grip.rise(c, OVER); await Grip.enrack(c, at.g, R.pile); } catch (e) {}
    if (Chips.pending(R.pile)) R.fill(p.chips); await Promise.all([mine.regrip('R'), sleep(90).then(() => mine.back('L'))]);
  } else await dark(() => { R.fill(p.chips); Chips.setStack(at.g, 0); Sfx.play('chipStack', { pos: at.p, n: 8 }); });
  hint(false); Chips.setStack(at.g, 0); raise(mine, at.p); await perch(at);
}
/* 놓여 있는 홀더(두 손으로 잡고 있다)에서 칩을 꺼내 쌓고 빈 홀더를 치운다 */
async function unload(at, left, quick) {
  const p = me(), R = mine.rack, g = at.g; if (!left) Chips.setStack(g, 0);      // left = 자리에 칩이 남아 있었다: 그 옆·위에 이어 쌓는다
  if (!document.hidden && Chips.count(R.pile) <= FULL) {
    if (Lounge.here) hint(true); Chips.expect(g, p.chips); Chips.expect(R.pile, 0);
    try {
      /* 큰 액면은 앞줄, 작은 액면은 뒷줄(Chips.slots). 앞줄 왼쪽부터 세워 손가락이 먼저 선 기둥에 닿지 않게 한다 */
      const ts = Chips.tubes(R.pile), at_ = Chips.slots(g, ts.map(k => k.d)), c = mine.hand('R', haste(ts.length) * (quick || 1)), q = ts.map((k, i) => [k.t, at_[i]]).sort((a, b) => Math.abs(a[1].j - b[1].j) > 0.01 ? a[1].j - b[1].j : a[1].i - b[1].i);
      await mine.leave('L', at.self); await Grip.rise(c, OVER);
      for (const [t, s] of q) await Grip.unrack(c, R.pile, t, g, left ? null : { x: s.x, z: s.z, base: TOP, room: 20 });
    } catch (e) {}
    Chips.setStack(R.pile, 0); if (Chips.pending(g)) Chips.sync(g); await Promise.all([mine.regrip('R'), sleep(90).then(() => mine.back('L'))]);
  } else await dark(() => { Chips.setStack(R.pile, 0); Chips.setStack(g, p.chips); Sfx.play('chipStack', { pos: g.position, n: 8 }); });
  hint(false); await away(mine, at.a, at.self, quick);
}
async function setDown(at) {
  if (SeatCard.pending) return SeatCard.land();                                  // 홀더 대신 싯카드를 들고 왔다: 칩은 딜러가 준다
  const p = me(); at = at || seatAt();
  if (!mine || !mine.cam) { drop(); Chips.setStack(at.g, p.chips); return; }
  hurry = false; mine.cam = false; mine.tall = at.tall || TALL; mine.d = at.d || OUT; await lower(mine, at.p, at.a, 500); Lounge.quiet(false); await unload(at, false, 0.68);      // 자리에 앉아서는 칩을 빨리 꺼내 놓는다: 판이 기다리고 있다
}
async function stow() { if (!mine || !mine.cam) return drop(); mine.cam = false; mine.pin = null; mine.d = OUT; await away(mine, mine.a); Lounge.quiet(false); }
async function unstow() {
  need(); if (me().chips < 5 || calm()) return drop();
  const c = View.cur, a = camA(); mine.over = false; mine.sh.set(0, 0, 0); mine.rack.fill(me().chips).show(true); mine.hold = true; mine.place(back(c.pos, a, 0.5, -0.32), a); mine.show(true); await toCam(520);
}

/* 앉아 있는 나에게: 오른쪽 뒤에서 직원의 두 손이 담아 온 홀더를 내려놓는다. 두 팔이 다 내 오른쪽에서 들어온다(SIDE = 직원 어깨가 비켜 선 만큼): 가운데서 뻗으면 내 팔처럼 보인다 */
const SIDE = V(0.33, 0.03, 0.03);
async function bring(n, at) {
  at = at || seatAt(); if (calm() || Game.auto) return Chips.setStack(at.g, me().chips);
  need(); if (!staff) staff = makeRig({ top: 'vest', suit: 0x17130f, shirt: 0xe9e5dc, watch: false, skin: 0xe0b190 });
  const R = mine.rack; hurry = false; staff.rack = R; staff.hold = true; staff.over = true; mine.tall = at.tall || TALL; staff.tall = mine.tall.clone().add(SIDE); mine.d = at.d || OUT; staff.sh.copy(staff.tall);
  const e = staff.eyeFor(at.p, at.a), far = back(e, at.a + 0.42, 0.62, 0.12);
  const left = Chips.count(at.g) > 0; Lounge.lag(n); R.fill(left ? n : me().chips).show(true); staff.place(far, at.a + 0.42); staff.show(true); const hide = body(at.self);
  await staff.go(e, at.a, 1100, 0.03); Sfx.play('chipStack', { pos: at.p, n: 8 });
  Lounge.lag(0); if (Lounge.here) Lounge.hush(); else Game.updateHUD(); Game.toast('칩 도착', true);      // 숫자와 알림은 홀더가 놓이는 순간에
  staff.hold = false; staff.rack = null; staff.grip('rackOpen', 80); await sleep(100);
  await staff.go(back(e, at.a, 0, OVER), at.a, 190, 0); await staff.go(back(e, at.a + 0.42, 0.62, 0.09), at.a + 0.42, 600, 0.02); staff.grip('rack', 1); staff.show(false); await hide;
  await reachFor(mine, at.p, at.a);
  if (Lounge.wanted) { if (left) { R.fill(me().chips); Chips.setStack(at.g, 0); } raise(mine, at.p); return perch(at); }      // 그사이 일어나기로 했다: 꺼냈다 도로 담지 않고 가져온 홀더를 그대로 들고 일어난다
  await unload(at, left);
}

/* ───────────── 카운터 위 물건과 직원 ───────────── */
function sign() {
  const tex = P3D.canvasTex(1024, 192, (g, W, H) => {
    W = 1024; H = 192; g.fillStyle = '#14100c'; g.fillRect(0, 0, W, H); g.strokeStyle = '#c9a04a'; g.lineWidth = 6; g.strokeRect(12, 12, W - 24, H - 24);
    g.fillStyle = '#ecc766'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 96px Georgia, "Times New Roman", serif'; g.fillText('C A S H I E R', W / 2, H / 2 + 6);
  });
  const m = new T.Mesh(new T.PlaneGeometry(0.98, 0.184), new T.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6 }));
  m.position.copy(w(0, 0.055, 2.03)); m.rotation.y = RY; scene.add(m);
}
function props() {
  const cloth = new T.Mesh(new T.BoxGeometry(0.62, 0.003, 0.34), mat(0x1b5a40, { roughness: 0.94, envMapIntensity: 0.35 })); cloth.position.copy(w(0, 0.14, TOP - 0.0013)); cloth.rotation.y = RY; cloth.receiveShadow = true; scene.add(cloth);
}
function makeFig() {
  if (fig) return;
  fig = People.create({ role: 'dealer', position: w(0, -(TB + 0.17), 0), facing: RY, table: Object.assign({ flat: TB - 0.49, lip: -0.49 }, AT), look: { cast: 'mina', build: 'f', hairStyle: 'bob' } });
  fig.setRise({ up: 0.02, fwd: 0.05, side: 0.12, lean: 0.8 });
  for (const h of ['L', 'R']) fig.setRest(h, w(h === 'L' ? 0.1 : -0.1, -0.56, TOP - 0.13), { yaw: h === 'L' ? -0.7 : 0.7 });      // 쉬는 손은 카운터 아래에(몸 앞에 모아 내린다)
  /* 처음 보일 때 이미 손을 내리고 있게: 쉬는 자리에 바로 놓고, 몸의 스프링이 가라앉을 때까지 미리 풀어 둔다 */
  for (const h of ['L', 'R']) { const a = fig._dbg.arms[h]; a.G.copy(a.custom.G); a.yawFix = a.custom.yaw; fig.rest(h, 1); }
  const t = performance.now(); for (let i = 0; i < 45; i++) fig.update(16, t); fig.group.visible = false;
}
/* 직원이 홀더 R 을 두 손으로 잡고 있다. 잡는 정도 k 0 → 1 */
let grab = null;
function gripRack() {
  if (!grab) return; const a = grab.R.g.rotation.y + PI;
  for (const h of ['L', 'R']) { const p = relP[h].clone().applyAxisAngle(UP, a).add(grab.to || grab.R.g.position), q = new T.Quaternion().setFromAxisAngle(UP, a).multiply(relQ[h]); p.y += grab.up; blend(fig, h, grab.from[h], p, q, grab.k); }
}
async function hold(R) { hurry = false; grab = { R, k: 0, up: 0, stick: false, from: { L: wristOf(fig, 'L'), R: wristOf(fig, 'R') } }; await P3D.animate(520, s => { if (grab) grab.k = s; }, { ease: x => x }); if (grab) grab.k = 1; }
/* edge: 카운터 뒷전을 넘나들 때 1 = 먼저 올라온 다음 앞으로, -1 = 먼저 물러난 다음 아래로(한꺼번에 가면 상판을 뚫는다) */
const slide = (R, to, ms, arc, edge) => {
  const a = grab && grab.to ? grab.to.clone() : R.g.position.clone(), p = V(0, 0, 0);
  return P3D.animate(ms, s => { const e = P3D.easeInOut(s), y = !edge ? e : edge > 0 ? e01(s / 0.7) : e01((s - 0.3) / 0.7), f = !edge ? e : edge > 0 ? e01((s - 0.3) / 0.7) : e01(s / 0.7); p.lerpVectors(a, to, f); p.y = a.y + (to.y - a.y) * y + (arc || 0) * Math.sin(PI * e); R.put(p, RY); if (grab && grab.R === R) grab.to = p; }, { ease: x => x });
};
/* 놓을 때도 손을 벌리고 위로 뺀 다음 물러난다 */
async function letGo() {
  const g = grab; if (g) { for (const h of ['L', 'R']) fig.grip(h, 'rackOpen', 70); await sleep(60); await P3D.animate(170, s => { g.up = OVER * s; }); }
  if (grab !== g) return;                                                       // 그사이 다른 것을 잡았다
  grab = null; fig.rest('L', 880); fig.rest('R', 880);      // 몸이 펴지는 빠르기에 맞춘다(손만 먼저 당기면 팔꿈치가 양옆으로 벌어졌다)
}
/* 홀더는 직원의 손에 붙어 간다: 몸이 덜 따라와 손이 처지면 홀더도 그만큼 뒤에 있다 */
const lagV = V(0, 0, 0), lagP = V(0, 0, 0);
function stick() {
  if (!grab || grab.k < 1 || grab.up || !grab.to) return; const a = grab.R.g.rotation.y + PI; lagV.set(0, 0, 0);
  for (const h of ['L', 'R']) lagV.add(wristOf(fig, h).p).sub(lagP.copy(relP[h]).applyAxisAngle(UP, a));
  lagV.multiplyScalar(0.5); grab.lag = lagV.distanceTo(grab.to); grab.R.put(lagV, RY);
}
const settle = async () => { for (let i = 0; i < 40 && grab && grab.lag > 0.002; i++) await sleep(16); };
const under = () => w(0, -0.62, TOP - 0.16), brink = () => w(0, -0.4, TOP + 0.05);      // 카운터 뒤 아래 / 뒷전 위
/* 카운터 아래에서 미리 담아 둔 홀더를 꺼내 내 앞으로 밀어 준다. 이미 받은 홀더가 있으면 거두고, 합친 금액으로 담은 것을 준다 */
async function serve(total) {
  need(); const R = mine.rack;
  if (calm() || document.hidden) { R.fill(total).put(desk(), deskA).show(true); Lounge.lag(0); return; }
  const kept = R.g.visible && await takeBack(true);                          // 거둔 손이 아래에서 바꿔 담은 홀더를 그대로 들고 올라온다
  if (kept) await sleep(360);
  R.fill(total).put(under(), RY).show(true); if (!kept) await hold(R); await slide(R, brink(), 480, 0, 1); Sfx.play('chipClick', { pos: brink(), vol: 0.5 });
  Sfx.play('chipPush', { pos: R.g.position.clone(), ms: 700, vol: 0.45 }); await slide(R, desk(), 820, 0.01); await settle();
  R.put(desk(), deskA); Sfx.play('chipClick', { pos: desk(), vol: 0.6 }); Lounge.lag(0); await letGo();
}
/* 내 앞의 홀더를 직원이 당겨 가 카운터 아래로 내린다 */
async function takeBack(keep) {
  const R = mine.rack; if (!R || !R.g.visible) return false;
  const by = !calm() && !document.hidden;
  if (by) { await hold(R); Sfx.play('chipPush', { pos: desk(), ms: 700, vol: 0.4 }); await slide(R, brink(), 780, 0); await slide(R, under(), 420, 0, -1); await settle(); R.show(false); if (!keep) { for (const h of ['L', 'R']) fig.grip(h, 'relaxed', 160); await slide(R, w(0, -0.62, TOP - 0.05), 240, 0); grab = null; fig.rest('L', 420); fig.rest('R', 420); } }      // 빈손은 뒷전을 넘을 만큼만 올라와 바로 카운터 위에 얹는다
  R.show(false).fill(0); return by;
}

/* ───────────── 영수증 ───────────── */
function receipt(chips) {
  const net = Wallet.net(0), s = Game.stats, mins = Math.max(1, Math.round((Date.now() - Wallet.since) / 60000)), row = (a, b, c) => '<div' + (c ? ' class="' + c + '"' : '') + '><dt>' + a + '</dt><dd>' + b + '</dd></div>';
  const w = Wallet, cash = w.buys || !w.fees, tour = w.fees ? row('토너먼트 참가비 ' + w.fees + '번', fmt(w.fee)) + (w.prize ? row('토너먼트 상금', fmt(w.prize)) : '') : '';
  card.innerHTML = '<h3>영수증</h3><dl>' + (cash ? row('바이인 ' + w.buys + '번', fmt(w.inn - w.fee)) + row('돌려준 칩', fmt(w.out - w.prize)) : '') + tour + row(net > 0 ? '오늘 딴 돈' : net < 0 ? '오늘 잃은 돈' : '오늘 손익', (net > 0 ? '+' : net < 0 ? '−' : '') + fmt(Math.abs(net)), 'sum ' + (net > 0 ? 'up' : net < 0 ? 'down' : ''))
    + (s.hands ? row('홀덤', s.hands + '판 · ' + s.won + '판 이김') : '') + row('논 시간', mins >= 60 ? Math.floor(mins / 60) + '시간 ' + mins % 60 + '분' : mins + '분') + row('지갑', fmt(Wallet.cash)) + '</dl>';
  card.hidden = false; setTimeout(place, 60);
}

/* 조작부 바로 위(카운터 매트 위)에 놓는다. 단추가 다시 그려진 뒤에 잰다 */
function place() { card.style.setProperty('--rcB', Math.round(innerHeight - document.getElementById('bj').getBoundingClientRect().top) + 'px'); }

/* ───────────── 한 번의 주문 ─────────────
 * what = 어느 게임으로 바이인하는가: 'cash' 홀덤 캐시 · 'tourney' 홀덤 토너먼트 · 'bj' · 'slots' (null = 고르는 중) */
let more = false, tbl = false;                                                   // 칩이 있는데 더 받으려고 금액을 고르는 중
const holdem = () => what !== 'bj' && what !== 'slots', people = () => Game.opts.seats === 9 ? 45 : 30;
const GO = { cash: '테이블로 가기', tourney: '테이블로 가기', bj: '블랙잭으로 가기', slots: '슬롯으로 가기' };
/* 캐시 게임은 열린 테이블이 둘 이상이면 어느 테이블인지부터 묻는다 */
const stakes = () => Game.STAKES.map((s, i) => i).filter(i => Game.canStake(i)), asking = () => what === 'cash' && !tbl && !me().chips && stakes().length > 1, now = () => Game.STAKES[Game.opts.stake];
const HELP = { cash: '캐시 게임 도와드릴게요', tourney: '토너먼트 도와드릴게요', bj: '블랙잭 칩으로 도와드릴게요', slots: '슬롯머신 칩으로 도와드릴게요' };
function choose(k) {
  if (k && !me().chips) say(HELP[k], 1500);                                      // '어느 게임 하시겠어요?' 가 고른 뒤에도 떠 있지 않게
  if (k) card.hidden = true;                                                      // 새로 고르기 시작하면 지난 영수증은 거둔다
  what = k; more = false; tbl = false; if (k) Game.choose(k === 'tourney' ? 'tourney' : 'cash'); idle(); hud(); Lounge.buttons(list());
}
const go = () => Lounge.leave(holdem() ? undefined : what);
/* 설정에서 게임 방식을 바꿨다: 카운터의 주문도 따라간다. 지금 여기서 맡을 수 없으면 false */
function mode(v) {
  if (Lounge.here !== 'cage' || !Lounge.waiting || Lounge.busy) return false;
  if (v === 'tourney') { if (what !== 'tourney') { if (me().chips) Lounge.pick('swap'); else choose('tourney'); } }
  else if (what === 'tourney') { if (Game.ticket) Lounge.pick('refund'); else choose('cash'); }
  return true;
}
const seatNo = () => P3D.seatNo(App.settings.chair, App.settings.seats);
/* 설정에서 인원·자리를 바꿨다: 단추에 적힌 자리도 바로 따라간다 */
function seat() { if (Lounge.here !== 'cage') return false; SeatCard.reseat(seatNo()); if (Lounge.waiting && !Lounge.busy && holdem()) { if (what === 'tourney' && !Game.ticket) idle(); Lounge.buttons(list()); } return true; }
function list() {
  const p = me(), o = Wallet.options(Game.wantBB); if (!o.includes(pick)) pick = Wallet.pick(Game.wantBB);
  const both = holdem() && what !== 'tourney' && !Game.ticket, seat = { t: both ? '자리 · 테이블' : '자리 고르기', sub: App.settings.seats + '인 · ' + seatNo() + '번 자리', cls: 'chip', key: 'S', go: () => App.open('settings', 'seatMap') };
  if (p.chips && Game.ticket) return [{ t: '참가 취소', cls: 'chip', key: 'O', go: () => Lounge.pick('refund') }, seat, { t: GO.tourney, cls: 'next', key: 'Enter', enter: true, go }];
  if (p.chips && what && !more) return [
    { t: '칩 더 받기', cls: 'chip', key: 'B', go: () => { more = true; idle(); hud(); Lounge.buttons(list()); } }, { t: '캐시아웃', cls: 'chip', key: 'O', go: () => Lounge.pick('out') },
    holdem() ? seat : { t: '게임 바꾸기', cls: 'chip', key: 'S', go: () => choose(null) }, { t: GO[what], cls: 'next', key: 'Enter', enter: true, go }];
  if (!what) return [['cash', '캐시 게임', stakes().length > 1 ? '홀덤 10/20 ~ ' + Game.STAKES[stakes().pop()].sb + '/' + Game.STAKES[stakes().pop()].bb : '홀덤 ' + now().sb + '/' + now().bb], ['tourney', '토너먼트', '참가비 ' + fmt(Game.FEE)], ['bj', '블랙잭', '베팅 10부터'], ['slots', '슬롯머신', '베팅 10부터']]
    .map(([k, t, sub], i) => ({ t, sub, cls: 'chip game', key: String(i + 1), enter: k === (Game.opts.mode === 'tourney' ? 'tourney' : 'cash'), go: () => { if (k === 'tourney' && p.chips) Lounge.pick('swap'); else choose(k); } }));
  if (asking()) return Game.STAKES.map((s, i) => ({ t: s.name + ' ' + s.sb + '/' + s.bb, sub: !Game.canStake(i) ? '지갑 ' + fmt(s.need) + '부터' : Game.shot(i) ? '도전 · ' + fmt(Wallet.range(s.bb)[0]) + '칩부터' : fmt(Wallet.range(s.bb)[0]) + '칩부터', off: !Game.canStake(i), cls: 'chip stake', key: String(i + 1), enter: i === Game.opts.stake, go: () => { App.set('stake', i); tbl = true; idle(); hud(); Lounge.buttons(list()); } }));
  if (what === 'tourney' ? Wallet.cash < Game.FEE : !o.length) return [Wallet.canFill ? { t: '지갑 채우기', sub: '+' + fmt(Lounge.refill()) + (Wallet.daily ? ' · 오늘 ' + Wallet.fillsLeft + '번 남음' : ''), cls: 'next', enter: true, go: () => Lounge.pick('fill') } : { t: '내일 다시 채워져요', cls: 'chip', off: true }];
  if (what === 'tourney') return Game.TIERS.map((t, i) => ({ t: t.name + ' 대회', sub: fmt(t.fee), cls: 'chip', i })).filter(b => b.i <= Game.ladder.top && b.i !== Game.tier() && Wallet.cash >= Game.TIERS[b.i].fee).map(b => Object.assign(b, { go: () => { Game.tier(b.i); idle(); hud(); Lounge.buttons(list()); } }))
    .concat([seat, { t: Game.TIERS[Game.tier()].name + ' 대회 참가', sub: fmt(Game.FEE), cls: 'next', key: 'Enter', enter: true, go: () => Lounge.pick('enter') }]);
  return o.map((n, i) => ({ t: fmt(n), sub: holdem() ? Math.round(n / Game.wantBB) + 'BB' : undefined, cls: 'chip', on: n === pick, key: String(i + 1), go: () => { pick = n; Lounge.buttons(list()); } }))
    .concat({ t: '칩 받기', sub: fmt(pick), cls: 'next', key: 'Enter', enter: true, go: () => Lounge.pick('buy') });
}
const short = (what, n) => Wallet.cash ? '지갑 ' + fmt(Wallet.cash) + ' · ' + what + ' ' + fmt(n) : '지갑이 비었어요', least = () => Wallet.range(Game.wantBB)[0];
const idle = () => note(more ? Wallet.cash >= least() ? '추가 바이인' : short('최소 바이인', least()) : Game.ticket ? '' : me().chips ? what ? '' : '게임 고르기' : !what ? '게임 고르기'
  : what === 'tourney' ? Wallet.cash < Game.FEE ? short('참가비', Game.FEE) : people() + '명 · 1위 상금 ' + fmt(Game.prize(1, people())) : asking() ? '테이블 고르기' : Wallet.cash >= least() ? '바이인 금액' : short('최소 바이인', least()), 'mine');
const toTable = () => tbl && what === 'cash' && !me().chips && stakes().length > 1;
/* 되돌아가기 단추: 고르던 것을 하나 물린다. 물릴 게 없으면 false(일어난다) */
function undo() {
  if (Lounge.busy || Game.ticket) return false;
  if (more) { more = false; idle(); hud(); Lounge.buttons(list()); return true; }
  if (toTable()) { tbl = false; idle(); hud(); Lounge.buttons(list()); return true; }
  if (what && !me().chips) { choose(null); return true; }
  return false;
}
async function cashOut() {
  const n = me().chips; note(''); if (SeatCard.cash) { say('취소해 드릴게요'); await SeatCard.back(); } else { say('칩 확인하겠습니다'); await takeBack(); } me().chips = 0; Wallet.cashOut(n); hud(); return n;
}
/* 들고 갈 칩이 새로 고른 테이블의 바이인 범위를 벗어나면 떠나기 전에 바꿔 준다(자리에 앉아 꺼내는 순간 저절로 달라지지 않게). bought = 칩을 받을 때 골라 둔 테이블 */
let bought = -1;
async function match() {
  const p = me(), s = now(), [lo, hi] = Wallet.range(s.bb), n = p.chips; if (n >= lo && n <= hi || !Game.stakeWant() && (bought < 0 || bought === Game.opts.stake)) return;
  say(s.sb + '/' + s.bb + ' 테이블은 ' + fmt(lo) + '~' + fmt(hi) + '입니다', 3200);
  let fill = 0; if (Game.stakeWant()) { fill = await Game.moveStake(true); Chips.setStack(p.stackGroup, 0); }
  else { Wallet.cashOut(n); if (!Wallet.pick(s.bb)) fill = Wallet.fill(); p.chips = Wallet.buy(Wallet.pick(s.bb)); Game.logLine('테이블에 맞춰 ' + fmt(p.chips) + '칩으로 바꿈 · 지갑 ' + fmt(Wallet.cash), 'me'); }
  if (SeatCard.cash) { SeatCard.amount(s.sb + '/' + s.bb); say(fmt(p.chips) + '칩으로 고쳐 드렸어요', 2200); if (fill) Game.toast('지갑 +' + fmt(fill) + ' · 칩 ' + fmt(p.chips)); await sleep(500); return; }
  Lounge.lag(Math.max(0, p.chips - n)); await serve(p.chips); say(fmt(p.chips) + '칩 여기 있습니다', 2200); if (fill) Game.toast('지갑 +' + fmt(fill) + ' · 칩 ' + fmt(p.chips)); await sleep(500);
}
let told = false, first = '';                                                    // 방금 한 안내를 다음 주문까지 남겨 둔다. first = 앱을 열자마자 알려 줄 것(지난번 칩이 지갑으로 돌아왔다)
async function play() {
  if (!card.hidden) setTimeout(place, 60); else if (first) note(first, 'up'); else if (!told) idle();
  first = '';
  told = false; hud();
  const a = await Lounge.wait(list()), p = me(), add = more; more = false;
  if (a === 'leave') { card.hidden = true; return a; }
  card.hidden = true;
  if (a === 'fill') { const n = Wallet.fill(); if (n) note('지갑 +' + fmt(n), 'up'); told = true; more = add; Sfx.play('chipsWin'); hud(); return; }
  Lounge.busy = true;
  if (a === 'buy') {
    const n = Wallet.buy(pick);
    if (n) {
      /* 홀덤 캐시: 칩 대신 자리와 금액이 적힌 싯카드를 준다. 칩은 자리에서 딜러가 내준다(칩을 들고 카운터에 온 사람은 홀더 그대로) */
      const had = p.chips, s = now(), slip = holdem() && !calm() && (SeatCard.cash || !had);
      p.chips += n; p.out = false; bought = Game.opts.stake; note('');
      if (slip && SeatCard.cash) { SeatCard.amount(s.sb + '/' + s.bb); say('합쳐서 ' + fmt(p.chips) + '칩으로 적어 드렸어요', 2400); }
      else if (slip) { say(fmt(n) + '칩 바이인 도와드릴게요'); await SeatCard.issue(seatNo(), { tag: s.sb + '/' + s.bb }); say(seatNo() + '번 자리예요. 딜러에게 내시면 칩을 드려요', 3000); }
      else { Lounge.lag(n); say(add ? '합쳐서 다시 담아 드릴게요' : fmt(n) + '칩 여기 있습니다'); await serve(p.chips); say('확인해 주세요. 즐거운 시간 보내세요', 2400); } Game.logLine('카운터에서 ' + fmt(n) + '칩 바이인 · 지갑 ' + fmt(Wallet.cash), 'me');
    }
  } else if (a === 'enter') {
    if (enterT()) { say('토너먼트 참가 도와드릴게요'); note(''); await SeatCard.issue(seatNo()); say(seatNo() + '번 자리예요. 딜러에게 보여 주세요', 3000); }
  } else if (a === 'refund') {
    note(''); say('참가 취소해 드릴게요'); await SeatCard.back(); p.chips = 0; Game.ticket = false; Wallet.refund(Game.FEE); what = null; Game.choose('cash'); Game.logLine('토너먼트 참가 취소 · 지갑 ' + fmt(Wallet.cash), 'me');
  } else if (a === 'swap') {                                          // 캐시 칩은 토너먼트에서 못 쓴다: 먼저 돈으로 바꾼다
    const n = await cashOut(); say('칩 ' + fmt(n) + '은 지갑에 넣어 드렸어요', 2400); Game.logLine('캐시아웃 ' + fmt(n), 'me'); what = 'tourney'; Game.choose('tourney');
  } else if (a === 'out') {
    const n = await cashOut(); what = null;
    receipt(n); const net = Wallet.net(0); say(Wallet.last > 0 ? '축하드립니다! ' + fmt(n) + ' 돌려드렸습니다' : fmt(n) + ' 돌려드렸습니다', 2600);
    note(net > 0 ? '오늘 +' + fmt(net) : net < 0 ? '오늘 −' + fmt(-net) : '본전', net > 0 ? 'up' : net < 0 ? 'down' : ''); Game.logLine('캐시아웃 ' + fmt(n) + ' · 오늘 ' + (net < 0 ? '−' : '+') + fmt(Math.abs(net)), net > 0 ? 'win' : 'me');
  }
  Lounge.busy = false; hud();
}
/* 토너먼트 참가: 참가비를 내고 시작 칩을 받는다. 실제 대회는 자리에 앉은 뒤 game.js 가 시작한다 */
function enterT() {
  const p = me(); if (!Wallet.enter(Game.FEE)) return false;
  p.chips = Game.START_CHIPS; p.out = false; what = 'tourney'; Game.choose('tourney'); Game.ticket = true; Game.logLine('토너먼트 참가비 ' + fmt(Game.FEE) + ' · 지갑 ' + fmt(Wallet.cash), 'me'); return true;
}

function view(look) {
  const f = View.frame, port = innerWidth / innerHeight < 0.8, top = document.getElementById('top').offsetHeight, z = port ? 1.02 : 0.95, y = 1.48, fov = port ? Math.min(f.fov, 60) : 60;
  /* 홀더와 직원 얼굴의 가운데가 조작부 위 빈 곳의 가운데에 오게 */
  const free = 1 - 2 * (top + (innerHeight - top - document.getElementById('hud').offsetHeight) * 0.5) / innerHeight, hi = Math.atan2((port ? 1.34 : 1.62) - y, z + 0.75), lo = Math.atan2(TOP - y, z - SPOT[1] - 0.12);
  const pitch = (hi + lo) / 2 - Math.atan(free * Math.tan(fov * PI / 360));
  return { pos: w(0, z, y), pitch, fov, key: look.toFixed(4) + '|' + [pitch, fov, z].map(v => v.toFixed(3)).join() };
}
const EYE = w(0, 1.0, 1.5);
Lounge.add({
  id: 'cage', name: '카운터', sub: '', yaw: -PI, turn: 0.75, bet: '지갑',
  route: [V(-0.95, 1.6, 1.95), EYE], light: { pos: w(0, 0.1, 2.14), target: w(0, 0) },
  near(r) { const t = (TOP - r.origin.y) / r.direction.y, x = r.origin.x + r.direction.x * t - AT.x, z = r.origin.z + r.direction.z * t - AT.z; return t > 0 && Math.abs(x) < 0.65 && Math.abs(z) < 0.6; },
  show(b) { if (fig) fig.group.visible = b; }, body: w(0, -(TB + 0.17), 1.2), prep: makeFig,
  tall: () => [{ t: '1' , cls: 'chip', sub: '1' }, { t: '2', cls: 'chip', sub: '2' }, { t: '3', cls: 'chip', sub: '3' }, { t: '4', cls: 'next', sub: '4' }],
  money: () => Wallet.cash, backText: () => more ? '뒤로' : me().chips ? '' : what ? (toTable() ? '테이블' : '게임') + ' 다시 고르기' : Game.opts.mode === 'tourney' ? '바로 토너먼트' : '바로 앉기', leaveText: '자리로 가는 중', back: undo,
  arrive() { makeFig(); need(); what = me().chips ? 'cash' : null; more = tbl = false; bought = -1; const n = Game.fitStake(); if (n !== App.settings.stake) App.set('stake', n); },
  async enter() {
    fig.lookAt(P3D.camera.position); say(me().chips ? '어서 오세요. 무엇을 도와드릴까요?' : '어서 오세요. 어느 게임 하시겠어요?', 2600);
    if (mine.cam) { mine.cam = false; mine.tall = ZERO; mine.d = OUT; Lounge.busy = true; await lower(mine, desk(), deskA, 620); Lounge.quiet(false); await leaveHands(mine, deskA); Lounge.busy = false; }
    else if (Game.ticket) SeatCard.show(seatNo());                        // 참가비만 내고 앱을 닫았다가 다시 열었다
    else if (me().chips) mine.rack.fill(me().chips).put(desk(), deskA).show(true);
  },
  play,
  /* 일어나기: 칩이 없으면 기본 금액으로 바로 앉는다(걷지 않고) */
  async leave(to) {
    card.hidden = true; note(''); const p = me(); fast = false;
    if (!to && !p.chips) {
      const T = Game.opts.mode === 'tourney', had = Wallet.cash, got = (T ? had < Game.FEE : !Wallet.pick(Game.wantBB)) ? Wallet.fill() : 0, fill = got ? '지갑 +' + fmt(got) : '';
      if (T) { if (enterT()) Game.toast(fill ? fill + ' · 참가비 ' + fmt(Game.FEE) : '참가비 ' + fmt(Game.FEE) + ' · 지갑 ' + fmt(Wallet.cash)); }
      else { if (fill) Game.toast(fill); const n = Wallet.buy(Wallet.pick(Game.wantBB)); p.chips += n; p.out = false; Game.logLine(fmt(n) + '칩 바이인 · 지갑 ' + fmt(Wallet.cash), 'me'); }
      hud(); fast = true;
    }
    if (to && Game.ticket) { say('참가 취소해 드릴게요'); await SeatCard.back(); p.chips = 0; Game.ticket = false; Wallet.refund(Game.FEE); Game.logLine('토너먼트 참가 취소 · 지갑 ' + fmt(Wallet.cash), 'me'); hud(); }
    if (to) Game.choose('cash'); else if (Game.ticket) Game.choose('tourney');
    if (fast || !p.chips || calm()) { drop(); return; }
    if (SeatCard.cash && to) { await SeatCard.back(); Lounge.lag(p.chips); await serve(p.chips); }      // 다른 게임으로: 카드를 칩으로 바꿔 준다
    if (SeatCard.cash) await match();
    if (SeatCard.pending) return SeatCard.lift();
    if (!to && !Game.ticket) await match();
    mine.tall = ZERO; mine.d = OUT; await lift(mine, desk(), deskA); await perch(land());
  },
  get fast() { return fast; },
  gone() { if (fig) grab = null; }, land,
  view, sayPos: Lounge.chin(() => fig),
  frame() { if (fig) { if (grab) fig.lookAt(grab.R.g.position); else fig.lookAt(SeatCard.eye || P3D.camera.position); } },
  init() {
    addEventListener('resize', () => { if (!card.hidden) setTimeout(place, 60); });
    sign(); props(); card = document.createElement('div'); card.id = 'receipt'; card.hidden = true; card.setAttribute('role', 'status'); document.body.appendChild(card);
    P3D.onFrame((dt, now) => {
      if (fig && fig.group.visible) { gripRack(); fig.update(dt, now); stick(); }
      for (const r of [mine, staff]) if (r && r.on) { if (r.cam) (r.ride || ride)(r); r.pose(); r.update(dt, now); }
    });
  },
});
window.Counter = { phoneAt: () => { const p = w(-0.2, 0.17); return { x: p.x, z: p.z, h: RY + 0.22 }; }, tell(t) { first = t; }, pickUp, setDown, stow, unstow, sway, seatAt, bring, drop, mode, seat, refill() { if (mine && mine.cam) mine.rack.fill(me().chips); }, get carrying() { return !!(mine && mine.cam); }, kit: { get fig() { makeFig(); return fig; }, rig: need, w, E0, drop, handsUp }, _dbg: { get mine() { return mine; }, get staff() { return staff; }, get fig() { return fig; }, get what() { return what; }, rackSpot, spotK: () => spotV.k, makeRack } };
})();
