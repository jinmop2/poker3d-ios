/* squeeze.js — 내 홀 카드를 쪼아 보는 조작(카드 쪼기).  전역: Squeeze
 *
 * 내 카드는 뒷면이 위로 놓여 있고, 직접 들춰 보기 전에는 HUD 에도 보이지 않는다.
 *
 *   Squeeze.init()
 *   Squeeze.available() → bool      지금 쪼아 볼 카드가 있는지(내 카드 두 장이 있고, 폴드·쇼다운 전)
 *   Squeeze.active → bool           쪼는 자세인지(힐끗 보기는 아니다)
 *   Squeeze.enter() → Promise       쪼는 자세로 들어간다(몸을 숙여 카드 가까이)
 *   Squeeze.exit() → Promise        카드를 덮고 원래 자세로. 폴드·쇼다운 직전에 game.js 가 호출한다(끄는 도중이어도 안전)
 *   Squeeze.toggle()
 *   Squeeze.onPeek = fn(index)      index 번 카드의 숫자·무늬가 내 눈에 드러난 순간 한 번 호출(game.js 가 설정)
 *   Squeeze.onChange = fn(active)   자세가 바뀔 때(game.js 가 설정, HUD 갱신용)
 *  추가:
 *   Squeeze.glance(ms) → Promise<bool>   힐끗 보기(오토 '카드 바로 보기'): 앉은 눈 그대로 두 손만 와서 두 장의 가까운 변을 ms 동안 들었다 놓는다. 들리면 onPeek.
 *                                   지금 할 수 없으면 false. 도중에 행동하면 exit() 가 덮고, 내 카드를 누르면 그대로 숙여서 쫀다
 *   Squeeze.hands → bool            내 두 손과 카드를 이 파일이 움직이는 중인지(쪼기·힐끗 보기)
 *   Squeeze.quick(on?)              '바로 보기' — 두 장의 가까운 변을 한꺼번에 들어 인덱스를 읽는다(인자 없으면 토글)
 *   Squeeze.turn(landscape?)        두 장을 가로(긴 변이 내 쪽)/세로로 돌려 놓는다(인자 없으면 토글) — 바카라식 "다리" 세기용
 *   Squeeze.landscape → bool        Squeeze.quickOn → bool
 *   Squeeze.state() → [{angle, exposed, index, peeked}, …]   카드별 현재 휨 각(rad)·눈에 보이는 앞면 비율·인덱스 가독 여부(점검용)
 *   Squeeze.handSpots() → {L, R, center, right, toward} | null   쪼는 동안 두 손이 카드를 감쌀 자리(월드 좌표). 1인칭 손 연출용
 *   Squeeze._dbg                    튜닝·점검용(계약 아님): { TENT, FCURL, CAM, HL, HR, repose() }. HL/HR.err = 엄지 끝이 받칠 자리에서 벗어난
 *                                   거리(m), HL/HR.c = 그 손이 지금 쪼는 카드(없으면 null)
 *
 * 내 두 손(1인칭): 쪼는 동안(active)에만 Actors.self 의 두 손을 이 파일이 직접 움직인다(People 의 fig.track / fingers / follow).
 *   들어가면 두 손이 카드 양옆에 손날을 대고 서서 카드를 감싸고, 끌면 그 장 쪽 손의 엄지가 들린 변 밑에 붙어 휨을 매 프레임 따라간다.
 *   다른 손은 조금 더 서서 가린다. exit() 는 follow(null) 과 rest() 로 손을 놓아 주고, 그 뒤로는 손에 아무 명령도 하지 않는다(actors.js 몫).
 *   Actors.self 나 People 의 직접 구동 API 가 없으면 손 없이 예전처럼 동작한다. 자세한 것은 아래 "내 두 손" 절.
 * 자리: 두 손이 설 자리에 내 칩이나 테두리가 있으면 두 장을(시선과 함께) 조금 옮기고 돌려 놓고 쫀다(roomShift). 덮으면 P3D.holePose 로 정확히 돌아간다.
 * 화면: 쪼는 동안 body 에 'sqz-on' 클래스를 붙인다(둘러보기 안내 #hint 를 가리는 데 쓴다).
 *
 * 조작: 카드의 변이나 귀퉁이 근처를 누른 채 끌면 그 쪽이 들린다. 접는 선은 끄는 방향에 수직이고(누른 곳이 귀퉁이면
 * 그 귀퉁이 쪽으로 조금 기운다), 반대쪽은 손가락에 눌려 있다고 본다. 끈 거리 s 에 대해
 *     들리는 각  A = A_MAX·(1 − e^(−s/S0))        — 처음엔 포인터를 거의 그대로 따라오고 갈수록 뻣뻣해진다
 *     접는 선까지 ℓ = L0 + KL·s                    — 더 밀수록 더 깊이 벗겨진다(끝은 항상 PIN 만큼 눌려 있음)
 *     원통 반지름 R = max(R_MIN, BETA·ℓ / A)       — 들린 길이의 BETA 만큼이 둥글게 휘고 나머지 끝은 곧다(외팔보 흉내)
 * 놓으면 스프링처럼 튕겨 펠트에 탁 붙는다.
 * 본 것만 안다: 매 프레임 Cards.bendPoint 로 인덱스 영역(숫자+무늬)의 휜 뒤 위치·법선을 구해, 전부 카메라를 향하고
 * 화면에서 읽을 만한 크기일 때에만 onPeek 를 낸다. 앞면의 60 % 이상이 눈에 드러나도 낸다.
 */
(function () {
'use strict';
const T = THREE, { TOP, seats, tween, camera, canvas } = P3D;
const W = Cards.W, H = Cards.H;
const A_MAX = 1.5, S0 = 0.030, L0 = 0.022, KL = 0.45, PIN = 0.012, R_MIN = 0.009, BETA = 0.62, KAPPA = 0.35;
/* 눈의 자리(카드 중심 기준, 내 쪽으로 back·펠트 위로 up). 좁은 화면은 카드만 크게 보도록 가깝고 낮게(30 cm·12.5 cm),
 * 넓은 화면은 두 손과 팔뚝이 함께 들어오도록 조금 물러나 높게(37 cm·17 cm). 어느 쪽이든 들린 변의 밑면이 보이는 낮은 눈높이다 */
const CAM = { back0: 0.30, up0: 0.125, back: 0.37, up: 0.17, wide: 0.19, base: 0.27 };
let camDist = 0.33;
const GAP = 0.012, REST_Y = TOP + Cards.THICK / 2 + 0.0005;
const GLOW = 0.1;
const READ_RANK = 12, READ_SUIT = 3.6, SUIT_PART = 0.55, READ_WIDE = 8, MIN_COS = 0.03;   // 인덱스가 "읽힌다"고 볼 화면 크기(CSS px): 숫자 높이·무늬 윗부분(칸의 SUIT_PART 만큼) 높이·폭

let active = false, ready = false, gen = 0, exiting = null, glim = false;      // glim: 힐끗 보기(active 이면서 시점·안내는 그대로)
let cards = [], landscape = false, quick = false, drag = null, lastTap = null, hudH = -1, hudT = 0, learned = false, hintT = 0, shows = 0;
let ui = null, shiftX = 0, roomR = 0.07;        // roomR: 오른손이 바깥으로 더 비켜날 수 있는 폭(칩 더미까지)
let intent = null, wantQuick = false, twist = null, keyT = -1e9, callT = -1e9;
const ptrs = new Map();                        // 캔버스에 닿아 있는 포인터: id → {id, x, y, x0, y0, t0, moved, role}
const eyePos = new T.Vector3();                // 쪼는 자세에서 내 눈이 있는 곳(어깨가 여기를 따라온다)
const HAND_ROOM = 0.105;                       // 오른쪽 장의 바깥 변에서 칩 더미까지 손 하나가 들어갈 폭
const PRESS_PAD = 0.02, GRAB = 0.012, NEAR = 0.07;   // 앉은 자세에서 "내 카드를 눌렀다"고 볼 여유 / 쪼는 자세에서 바로 잡히는 여유 / 바깥에서 밀고 들어와도 잡히는 거리(m)
const HINT_SHOWS = 3;                          // 안내 한 줄은 처음 몇 번만
const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), inv = new T.Matrix4(), tb = { ox: 0, oy: 0, nx: 0, ny: 1, angle: 0, radius: 1 };
const sm = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const timeScale = () => 1 / Math.max(P3D.speed, 0.001);
try { learned = localStorage.getItem('p3d.sqz') === '1'; shows = +localStorage.getItem('p3d.sqzN') || 0; } catch (e) {}
/* 다 숙였을 때의 카메라(유령): 숙이는 도중에 누르고 있던 손가락이 "도착한 화면에서" 어디를 짚는지 미리 셈하는 데 쓴다 */
const ghost = new T.PerspectiveCamera(50, 1, 0.03, 40), gray = new T.Raycaster(), gndc = new T.Vector2();
ghost.rotation.order = 'YXZ';

/* ── 자리 ── */
const FR = { c: new T.Vector3(), h: 0, rx: 1, rz: 0, fx: 0, fz: 1 };
let shiftF = 0, turnA = 0;                       // 쪼는 자리: 놓인 자리에서 오른쪽(shiftX)·내 쪽(shiftF)으로 옮긴 거리와 돌린 각
function frame0() {
  const s = seats[0], h = s.heading + turnA;
  FR.h = h; FR.rx = Math.cos(h); FR.rz = -Math.sin(h); FR.fx = Math.sin(h); FR.fz = Math.cos(h);       // r = 내 오른쪽, f = 내 쪽
  FR.c.set(s.cards.x + s.tan.x * shiftX + s.normal.x * shiftF, s.cards.y, s.cards.z + s.tan.z * shiftX + s.normal.z * shiftF);
  return FR;
}
/* 테이블 바깥 테두리에서 안쪽으로 잰 거리(m). 나무 테두리와 금색 선은 0.178 까지, 불룩한 가죽은 0.07 까지다 */
function inset(x, z) {                          // 딜러 자리로 파여 들어온 만큼(P3D.dent)은 빼고 잰다: 가죽은 통째로, 나무는 안쪽으로 갈수록 덜 밀려 있다
  const s = P3D.dent(x, z); if (!s) return oval(x, z);
  let d = oval(x, z - s); for (let i = 0; i < 2; i++) d = oval(x, z - s * Math.max(0, Math.min(1, (0.172 - d) / 0.1035)));
  return d;
}
function oval(x, z) {                           // 타원에서 가장 가까운 점을 곡률 중심으로 찾아간다
  const A = P3D.TA, B = P3D.TB, px = Math.abs(x), pz = Math.abs(z); let tx = 0.7071, tz = 0.7071;
  for (let i = 0; i < 4; i++) {
    const ex = (A * A - B * B) * tx * tx * tx / A, ez = (B * B - A * A) * tz * tz * tz / B;
    const ax = A * tx - ex, az = B * tz - ez, r = Math.sqrt(ax * ax + az * az), qx = px - ex, qz = pz - ez, q = Math.sqrt(qx * qx + qz * qz) || 1e-9;
    tx = Math.max(0, Math.min(1, (qx * r / q + ex) / A)); tz = Math.max(0, Math.min(1, (qz * r / q + ez) / B));
    const t = Math.sqrt(tx * tx + tz * tz); tx /= t; tz /= t;
  }
  return Math.hypot(A * tx - px, B * tz - pz) * (x * x / A / A + z * z / B / B < 1 ? 1 : -1);
}
/* 두 장과 두 손이 들어설 자리 찾기: 카드는 나무 테두리에 걸치지 않고, 손은 가죽 레일·내 칩·옆 사람 물건에 닿지 않는 곳 가운데
 * 놓인 자리에서 가장 덜 옮기는 곳(옆·앞뒤로 밀고 조금 돌린다). roomR = 오른손이 바깥으로 더 비켜날 수 있는 폭 */
const CARD_IN = 0.183, HAND_IN = 0.1;
/* 눈의 자리: 카드 가운데에서 내 쪽으로 back, 위로 up. 가죽 쿠션의 높이(테두리에서 d 안쪽, 꼭대기 6 cm) */
const eyeK = () => sm((innerWidth / innerHeight - 0.6) / 0.9), hump = d => { const q = d / (d > 0 ? 0.07 : 0.09), k = 1 - q * q; return k > 0 ? 0.06 * Math.pow(k, 0.31) : 0; };
/* 쪼는 손과 팔뚝이 바닥에서 6 cm 안에 차지하는 넓이(모든 쥠새를 합쳐 잰 값): [내 쪽 거리 f, 카드 바깥 변에서 안쪽·바깥쪽 끝] */
const REACH_P = [[-0.03, -0.02, 0.05], [-0.01, -0.04, 0.08], [0.01, -0.05, 0.10], [0.03, -0.05, 0.11], [0.05, -0.04, 0.12], [0.07, -0.04, 0.15], [0.09, -0.03, 0.16], [0.11, -0.01, 0.16], [0.13, 0.02, 0.16], [0.15, 0.03, 0.16], [0.17, 0.03, 0.16]],
  REACH_L = [[-0.05, -0.02, 0.04], [-0.03, -0.05, 0.08], [-0.01, -0.05, 0.09], [0.01, -0.06, 0.10], [0.03, -0.06, 0.12], [0.05, -0.04, 0.15], [0.07, -0.01, 0.16], [0.09, 0.04, 0.16], [0.11, 0.04, 0.16], [0.13, 0.04, 0.16], [0.15, 0.05, 0.16], [0.17, 0.06, 0.15]];
let ELBOW = 3;                                  // 쪼는 동안 팔꿈치를 들어 팔뚝이 옆 칩 위로 지나가게(rad)
function roomShift(list, stay) {
  const old = stay && [shiftX, shiftF, turnA]; shiftX = shiftF = turnA = 0; roomR = 0.07;
  const s = seats[0], obs = [], w = (landscape ? H : W) + GAP / 2, l = (landscape ? W : H) / 2, hw = w + HAND_ROOM;
  /* 가까운 더미는 기둥 하나하나를, 먼 더미는 통째로 */
  const pile = (g, pad) => {
    const r = g ? Chips.footprint(g) : 0; if (!r || Math.hypot(g.position.x - s.cards.x, g.position.z - s.cards.z) > 0.6 + r) return;
    if (list) obs.push(g.position.x, g.position.z, r + pad); else for (const c of Chips.columnsOf(g)) obs.push(c.x, c.z, Chips.R + pad);
  };
  try {
    (list || Game.players).forEach((p, i) => {
      pile(p.stackGroup, 0.006); pile(p.betGroup, 0.004);
      if (i && p.meshes) for (const m of p.meshes) if (m && m.parent) obs.push(m.position.x, m.position.z, 0.062);
    });
    { const b = Dealer.buttonSpot || (Game.dealer >= 0 && seats[Game.dealer] && seats[Game.dealer].button); if (b) obs.push(b.x, b.z, 0.03); }
    const d = Dealer.figure;                                   // 딜러 바로 옆자리에서는 딜러의 쉬는 손과 팔뚝도 비켜 앉는다(내 손과 겹치고, 소매가 카드를 가린다)
    if (d) for (const h of ['L', 'R']) {
      d.wrist(h, v1); d.hand(h).getWorldPosition(v2); if (Math.hypot(v2.x - s.cards.x, v2.z - s.cards.z) > 0.5) continue;
      obs.push((v1.x + v2.x) / 2, (v1.z + v2.z) / 2, 0.05, v2.x, v2.z, 0.045); const c = d._dbg.arms[h].caps, j = 18 * 8;      // 팔뚝 캡슐의 두 끝(월드)
      for (let q = 0; q <= 1; q += 0.25) obs.push(c[j] + (c[j + 3] - c[j]) * q, c[j + 2] + (c[j + 5] - c[j + 2]) * q, 0.045);
    }
  } catch (e) {}
  obs.push(s.bet.x, s.bet.z, 0.03);                            // 쪼는 동안 칩을 내도 손에 걸리지 않게
  { const k = window.Phone && Phone.spot; if (k && k.dots) obs.push(...k.dots); }      // 테이블에 놓인 내 폰
  const t0 = -(s.heading - Math.atan2(s.chair.x, s.chair.z)), tMin = Math.min(0, t0) - 0.2, tMax = Math.max(0, t0) + 0.2;      // 보드를 보는 방향과 테두리에 똑바로 앉은 방향 사이까지는 돌려도 어색하지 않다. 거기서 더 돌면(11도 넘게) 몸이 옆으로 꺾여 보인다
  let best = 1e9; const ek = eyeK(), eb = CAM.back0 + (CAM.back - CAM.back0) * ek, eu = CAM.up0 + (CAM.up - CAM.up0) * ek;
  const cost = (sx, sf, t) => {                                // 더하기만 하므로 지금까지의 가장 나은 값(best)을 넘으면 거기서 그만 센다
    const h = s.heading + t, rx = Math.cos(h), rz = -Math.sin(h), fx = -rz, fz = rx;
    const cx = s.cards.x + s.tan.x * sx + s.normal.x * sf, cz = s.cards.z + s.tan.z * sx + s.normal.z * sf;
    const far = Math.hypot(sx, sf); let k = 0.2 * far + 6 * Math.max(0, far - 0.13) + 0.05 * Math.abs(t) + 4 * Math.max(0, tMin - t, t - tMax);
    if (old) k += 0.08 * Math.hypot(sx - old[0], sf - old[1]) + 0.06 * Math.abs(t - old[2]);      // 카드만 돌려 놓을 때는 보던 자리 가까이에(화면이 크게 돌지 않게)
    if (k >= best) return k;
    for (let u = -1; u <= 1 && k < best; u += 2) {
      k += 40 * Math.max(0, CARD_IN - inset(cx + rx * u * w + fx * l, cz + rz * u * w + fz * l));
      if (k < best) k += 18 * Math.max(0, HAND_IN - inset(cx + rx * u * hw + fx * 0.075, cz + rz * u * hw + fz * 0.075));
    }
    for (let i = 0; i < obs.length && k < best; i += 3) {
      const dx = obs[i] - cx, dz = obs[i + 1] - cz, r = Math.abs(dx * rx + dz * rz), f = dx * fx + dz * fz, o = r - w; let near = 9;
      if (f > -0.12 && r < 0.42) for (const q of ROWS) { const u = Math.max(q[1] - o, 0, o - q[2]), v = f - q[0], d = u ? Math.hypot(u, v) : Math.max(0, Math.abs(v) - 0.01) - (Math.abs(v) < 0.011 ? Math.min(o - q[1], q[2] - o) : 0); if (d < near) near = d; }
      k += 15 * Math.max(0, obs[i + 2] - near);
      k += 30 * Math.max(0, obs[i + 2] + 0.006 - Math.hypot(Math.max(0, r - w), Math.max(0, Math.abs(f) - l)));
      if (f > 0.04 && f < 0.36) k += 30 * Math.max(0, (w + 0.02) * Math.max(0.35, 1 - f / 0.36) + obs[i + 2] - r);        // 내 눈과 카드 사이도 비운다
    }
    /* 눈에서 카드의 앞 귀퉁이(엄지가 서는 바로 바깥)까지 쿠션이 가리지 않게. 눈이 이미 쿠션 안쪽에 있으면 가릴 것이 없다 */
    const ex = cx + fx * eb, ez = cz + fz * eb; if (k >= best || inset(ex, ez) > 0.08) return k;
    for (let u = -1; u <= 1 && k < best; u += 2) {
      const x = cx + rx * u * (w + 0.02) + fx * l, z = cz + rz * u * (w + 0.02) + fz * l; let hid = 0;
      for (let q = 0.3; q < 0.8; q += 0.15) hid = Math.max(hid, hump(inset(x + (ex - x) * q, z + (ez - z) * q)) + 0.008 - eu * q);
      k += 30 * hid;
    }
    return k;
  };
  const ROWS = landscape ? REACH_L : REACH_P; best = cost(0, 0, 0); let bx = 0, bf = 0, bt = 0;
  for (let step = 0.02, ts = 0.12, n = 7; step > 0.002; step /= 3, ts /= 3, n = 3) {
    const x0 = bx, f0 = bf, t0 = bt;
    for (let i = n > 3 ? -14 : -n, i1 = n > 3 ? 11 : n; i <= i1; i++) for (let j = n > 3 ? -12 : -n; j <= n; j++) for (let q = -5; q <= 5; q++) {
      const x = x0 + i * step, f = f0 + j * step, t = t0 + q * ts, k = cost(x, f, t);
      if (k < best) { best = k; bx = x; bf = f; bt = t; }
    }
  }
  shiftX = bx; shiftF = bf; turnA = bt; roomShift.left = best;
  const F = frame0(); let gap = 9;
  for (let i = 0; i < obs.length; i += 3) {
    const dx = obs[i] - F.c.x, dz = obs[i + 1] - F.c.z, a = dx * F.rx + dz * F.rz, f = dx * F.fx + dz * F.fz;
    if (a > w && Math.abs(f) < 0.09 + obs[i + 2]) gap = Math.min(gap, a - obs[i + 2] - w);
  }
  roomR = Math.max(0.01, Math.min(0.07, gap - HAND_ROOM + 0.01));
}
function slot(i) {
  const F = frame0(), w = landscape ? H : W, off = (i ? 1 : -1) * (w + GAP) / 2;
  return { x: F.c.x + F.rx * off, y: REST_Y + i * 0.0002, z: F.c.z + F.rz * off, rx: Math.PI / 2, ry: F.h + (landscape ? Math.PI / 2 : 0) + (i ? -0.012 : 0.016), rz: 0, s: 1 };
}
function pose() {
  const F = frame0(), asp = innerWidth / innerHeight, k = eyeK(), CAM_BACK = CAM.back0 + (CAM.back - CAM.back0) * k, CAM_UP = CAM.up0 + (CAM.up - CAM.up0) * k;
  const span = (landscape ? CAM.base + 0.04 : CAM.base) + CAM.wide * k;       // 좁은 화면은 카드만, 넓은 화면은 두 손이 들어올 자리까지
  const D = camDist = Math.hypot(CAM_BACK, CAM_UP);
  const fov = Math.max(34, Math.min(84, 2 * Math.atan(span / 2 / (asp * D)) * 180 / Math.PI));
  const top = innerHeight * 0.17, bottom = innerHeight - Math.max(60, hudH) - 62;
  const fy = Math.max(0.3, Math.min(0.62, (top + (bottom - top) * 0.56) / innerHeight));   // 카드가 놓일 화면 높이(HUD 를 피해)
  const pitch = Math.atan2(-CAM_UP, CAM_BACK) - Math.atan((1 - 2 * fy) * Math.tan(fov * Math.PI / 360));
  return { pos: new T.Vector3(F.c.x + F.fx * CAM_BACK, TOP + CAM_UP, F.c.z + F.fz * CAM_BACK), yaw: Math.atan2(-F.fx, F.fz), pitch, fov };
}
function applyPose(ms) {
  const p = pose(); eyePos.copy(p.pos);
  ghost.position.copy(p.pos); ghost.rotation.set(p.pitch, -p.yaw, 0); ghost.fov = p.fov; ghost.aspect = innerWidth / innerHeight; ghost.view = P3D.camera.view;
  ghost.updateProjectionMatrix(); ghost.updateMatrixWorld(true);
  View.setPose(p, ms); if (window.Scene3D && Scene3D.setFocus) Scene3D.setFocus(camDist);
}
/* 화면 점을 지나는 시선. fin = 다 숙였을 때의 카메라로(숙이는 도중에 쓴다) */
function rayAt(cx, cy, fin) {
  if (!fin) return View.ray(cx, cy);
  gndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1); gray.setFromCamera(gndc, ghost);
  return gray.ray;
}

/* ── 화면 점 → 카드 로컬 평면 좌표. 카드 밖이면 가장자리까지의 거리(m)를 함께 돌려준다 ── */
function localHit(mesh, cx, cy, out, fin) {
  const ray = rayAt(cx, cy, fin);
  mesh.updateMatrixWorld();
  inv.copy(mesh.matrixWorld).invert();
  v1.copy(ray.origin).applyMatrix4(inv); v2.copy(ray.direction).transformDirection(inv);
  if (Math.abs(v2.z) < 1e-5) return -1;
  const t = -v1.z / v2.z; if (t <= 0) return -1;
  out.x = v1.x + v2.x * t; out.y = v1.y + v2.y * t;
  const ex = Math.max(0, Math.abs(out.x) - W / 2), ey = Math.max(0, Math.abs(out.y) - H / 2);
  return Math.hypot(ex, ey);
}
const hp = { x: 0, y: 0 };
/* 그 화면 점에서 margin 안에 있는 가장 가까운 장. c.hx, c.hy = 그 장 위의 가장 가까운 점, c.px, c.py = 짚은 점 그대로(장 밖일 수 있다) */
function cardAt(cx, cy, margin, fin) {
  let best = null, bd = margin;
  for (const c of cards) {
    const d = localHit(c.mesh, cx, cy, hp, fin);
    if (d >= 0 && d <= bd) { bd = d; best = c; c.px = hp.x; c.py = hp.y; c.hx = Math.max(-W / 2, Math.min(W / 2, hp.x)); c.hy = Math.max(-H / 2, Math.min(H / 2, hp.y)); }
  }
  return best;
}

/* ── 끌기 → 휨 ── 카드 c 의 (c.hx, c.hy) 를 잡고, 화면의 (x, y) 를 끌기의 출발점으로 삼는다 */
const DB = { erx: 1, ery: 0, eux: 0, euy: 1 };
function dragBasis(m) {                         // 화면의 오른쪽·위쪽이 카드 평면에서 어느 방향인가(다 숙였을 때의 카메라 기준)
  const el = ghost.matrixWorld.elements;
  m.updateMatrixWorld(); inv.copy(m.matrixWorld).invert();
  v1.set(el[0], el[1], el[2]).transformDirection(inv); const rl = Math.hypot(v1.x, v1.y) || 1; DB.erx = v1.x / rl; DB.ery = v1.y / rl;
  v1.set(el[4], el[5], el[6]).transformDirection(inv); const ul = Math.hypot(v1.x, v1.y) || 1; DB.eux = v1.x / ul; DB.euy = v1.y / ul;
  return DB;
}
function beginDrag(c, id, x, y) {
  const m = c.mesh, el = ghost.matrixWorld.elements, B = dragBasis(m);
  v1.set(c.hx, c.hy, 0).applyMatrix4(m.matrixWorld).sub(ghost.position);
  v2.set(-el[8], -el[9], -el[10]);
  const depth = Math.max(0.05, v1.dot(v2));
  drag = { id, c, gx: c.hx, gy: c.hy, sx: x, sy: y, x, y, fx: x, fy: y,
    erx: B.erx, ery: B.ery, eux: B.eux, euy: B.euy, mpp: 2 * depth * Math.tan(ghost.fov * Math.PI / 360) / innerHeight, moved: 0, t0: performance.now(), mark: 0, sfxT: 0 };
  c.mode = 'drag'; c.vel = 0; c.peak = 0;
  canvas.style.cursor = 'grabbing';
}
function dragBend(d, c) {
  const px = d.fx - d.sx, py = d.fy - d.sy, dist = Math.hypot(px, py), s = dist * d.mpp;
  /* 눌린 쪽(카드 중심)을 향하는 방향 — 귀퉁이를 잡으면 접는 선이 그만큼 비스듬해진다 */
  let ix = -d.gx, iy = -d.gy; const il = Math.hypot(ix, iy);
  if (il > 0.004) { ix /= il; iy /= il; } else { ix = d.eux; iy = d.euy; }
  let vx = ix, vy = iy;
  if (dist > 0.4) {
    const dx = (px * d.erx - py * d.eux) / dist, dy = (px * d.ery - py * d.euy) / dist;
    vx = dx * (1 - KAPPA) + ix * KAPPA; vy = dy * (1 - KAPPA) + iy * KAPPA;
    const l = Math.hypot(vx, vy); if (l > 1e-4) { vx /= l; vy /= l; } else { vx = ix; vy = iy; }
  }
  let ahead = -1;
  for (let k = 0; k < 4; k++) { const a = ((k & 1 ? W : -W) / 2 - d.gx) * vx + ((k & 2 ? H : -H) / 2 - d.gy) * vy; if (a > ahead) ahead = a; }
  const ell = Math.min(L0 + KL * s, ahead - PIN);
  if (ell < 0.006) { c.ang = 0; return; }                    // 밀 곳이 없다(바깥쪽으로 끄는 중)
  c.nx = -vx; c.ny = -vy; c.ell = ell;
  c.ox = d.gx + vx * ell; c.oy = d.gy + vy * ell;
  c.ang = A_MAX * (1 - Math.exp(-s / S0));
}
function quickBend(c) {
  /* 내 쪽을 향하는 카드 로컬 방향 = 가까운 변의 바깥 법선 */
  const F = frame0(), m = c.mesh;
  m.updateMatrixWorld(); inv.copy(m.matrixWorld).invert();
  v1.set(F.fx, 0, F.fz).transformDirection(inv);
  const l = Math.hypot(v1.x, v1.y) || 1, nx = v1.x / l, ny = v1.y / l;
  const ext = Math.abs(nx) * W / 2 + Math.abs(ny) * H / 2, ell = Math.abs(ny) > 0.7 ? 0.055 : 0.03;      // 세로 카드는 숫자 밑의 무늬(변에서 30 mm)까지 곧게 서게 든다
  c.nx = nx; c.ny = ny; c.ell = ell; c.ox = nx * (ext - ell); c.oy = ny * (ext - ell);
}
function push(c) {
  if (c.ang > 0.004) {
    tb.ox = c.ox; tb.oy = c.oy; tb.nx = c.nx; tb.ny = c.ny; tb.angle = c.ang; tb.radius = Math.max(R_MIN, BETA * c.ell / c.ang);
    Cards.setBend(c.mesh, tb);
  } else if (Cards.getBend(c.mesh)) Cards.setBend(c.mesh, null);
}
function release(c) { if (c.mode !== 'idle') { c.mode = c.ang > 0.004 ? 'free' : 'idle'; c.vel = 0; letGo(c); } }
/* 놓는 순간: 그 장을 쥐고 있던 손(엄지가 들린 변 밑에 있다)이 먼저 빠져나온 다음에 카드가 튕겨 내려간다(c.hold). 손이 없으면 바로 튕긴다 */
function letGo(c) {
  c.hold = false; c.holdT = 0;
  if (c.mode !== 'free' || c.ang < 0.08 || !selfFig()) return;
  for (const h of [HL, HR]) if (h.c === c && h.on && h.e >= 1) { h.rel = c; h.relMode = h.mode; c.hold = true; }
}
function endDrag() {
  if (!drag) return;
  release(drag.c); drag = null; canvas.style.cursor = 'default';
}

/* ── 무엇이 보였나 ── */
const pr = [0, 0, 0, 0, 0, 0, 0, 0];
function seen(c, b, x, y, k) {                 // 평면 점이 카메라를 향하면 cos(시선각) 을, 화면 좌표는 pr[k], pr[k+1] 에
  Cards.bendPoint(b, x, y, v1, v2);
  v1.applyMatrix4(c.mesh.matrixWorld); v2.transformDirection(c.mesh.matrixWorld);
  v3.copy(camera.position).sub(v1);
  const cs = v2.dot(v3) / (v3.length() || 1);
  if (k >= 0) { v1.project(camera); if (Math.abs(v1.x) > 1 || Math.abs(v1.y) > 1 || v1.z > 1) return -1; pr[k] = (v1.x * 0.5 + 0.5) * innerWidth; pr[k + 1] = (-v1.y * 0.5 + 0.5) * innerHeight; }
  return cs;
}
function indexReadable(c, b, r) {
  /* 숫자 칸 전부와 무늬 칸의 윗부분이 카메라를 향하고, 화면에서 각각 읽을 만한 높이·폭으로 보여야 한다: 무늬는 반만 나와도(옆의 큰 무늬까지 보이니) 무슨 카드인지 안다 */
  const flip = Math.abs(r.y1 - r.rankY) < Math.abs(r.rankY - r.y0), a = flip ? r.y0 : r.y1, e = r.rankY + ((flip ? r.y1 : r.y0) - r.rankY) * SUIT_PART;      // 오른쪽 아래 인덱스는 뒤집혀 있다
  let mc = 1;
  for (let j = 0; j <= 4; j++) for (let i = 0; i <= 2; i++) mc = Math.min(mc, seen(c, b, r.x0 + (r.x1 - r.x0) * i / 2, a + (e - a) * j / 4, -1));
  if (mc < MIN_COS) return false;
  const xm = (r.x0 + r.x1) / 2;
  if (seen(c, b, xm, a, 0) < 0 || seen(c, b, xm, r.rankY, 2) < 0 || seen(c, b, xm, e, 4) < 0) return false;
  const rank = Math.hypot(pr[2] - pr[0], pr[3] - pr[1]), suit = Math.hypot(pr[4] - pr[2], pr[5] - pr[3]);
  if (seen(c, b, r.x0, r.rankY, 0) < 0 || seen(c, b, r.x1, r.rankY, 2) < 0) return false;
  const wide = Math.hypot(pr[2] - pr[0], pr[3] - pr[1]);
  c.dbg.cos = mc; c.dbg.rank = rank; c.dbg.suit = suit; c.dbg.wide = wide;
  const k = c.mode === 'quick' ? 0.85 : 1;       // '바로 보기'는 읽으려고 든 것: 좁은 화면에서 문턱에 걸려 못 본 것으로 치지 않게 조금 너그럽게
  return rank >= READ_RANK * k && suit >= READ_SUIT * k && wide >= READ_WIDE * k;
}
function exposed(c, b) {
  let n = 0;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 6; i++) if (seen(c, b, (i + 0.5) / 6 * W - W / 2, (j + 0.5) / 8 * H - H / 2, -1) >= 0.2) n++;
  return n / 48;
}
function look(c) {
  if (glim) { if (c.ang > 1.05 && !c.mesh.userData.sqPeeked) saw(c); return; }      // 힐끗 보기는 읽으려고 든 것: 작게 보여도 다 들리면 본 것이다
  const b = Cards.getBend(c.mesh);
  c.exposed = 0; c.index = false; c.dbg.cos = c.dbg.rank = c.dbg.suit = c.dbg.wide = 0;
  if (!b) return;
  c.mesh.updateMatrixWorld();
  c.index = indexReadable(c, b, Cards.INDEX[0]) || indexReadable(c, b, Cards.INDEX[1]);
  c.exposed = exposed(c, b);
  if ((c.index || c.exposed >= 0.6) && !c.mesh.userData.sqPeeked) saw(c);
}
function saw(c) { c.mesh.userData.sqPeeked = true; if (Squeeze.onPeek) Squeeze.onPeek(c.i); }

/* ── 매 프레임 ── */
function update(dtRaw) {
  dtNow = dtRaw;
  watchCards();
  if (intent) stepIntent();
  if (!active) return;
  if (!Squeeze.available()) { Squeeze.exit(); return; }
  const dt = Math.min(1000, dtRaw * timeScale());
  if (drag) {
    /* 포인터를 조금 늦게 따라간다 — 많이 휠수록 더 묵직하게(뻣뻣한 종이를 미는 손맛) */
    const d = drag, stiff = d.c.ang / A_MAX, k = 1 - Math.exp(-dt / (30 + 55 * stiff * stiff));
    d.fx += (d.x - d.fx) * k; d.fy += (d.y - d.fy) * k;
    const before = d.c.ang;
    dragBend(d, d.c);
    const a = d.c.ang, now = performance.now();
    d.c.peak = Math.max(d.c.peak || 0, a);
    /* 휘는 잔소리: 각이 조금 달라질 때마다(빠를수록 크게, 많이 휠수록 팽팽하게). 솎는 일은 Sfx 가 한다 */
    if (Math.abs(a - d.mark) > 0.055) {
      const rate = Math.abs(a - before) / Math.max(1, dt);
      Sfx.play('cardBend', { vol: 0.22 + 0.6 * Math.min(1, rate / 0.0035), amt: Math.min(1, a / A_MAX), rate: 0.92 + 0.3 * Math.min(1, a / A_MAX) });
      d.mark = a; d.sfxT = now;
    }
    if (a > 0.6) { hintT = -1e9; if (!learned) { learned = true; try { localStorage.setItem('p3d.sqz', '1'); } catch (e) {} } }
  }
  for (const c of cards) {
    if (c.mode === 'quick') {
      /* 처음엔 천천히 들리기 시작해(엄지가 변 밑으로 들어갈 틈) 빨라졌다가 멎는다 */
      for (let t = Math.min(dt, 200); t > 0; t -= 4) { const h = Math.min(4, t) / 1000; c.vel += (480 * ((glim ? A_MAX : 1.3) - c.ang) - 44 * c.vel) * h; c.ang += c.vel * h; }      // 앉은 눈은 더 위에 있어서 그만큼 더 세워야 앞면이 보인다
      if (c.ang < 0) c.ang = 0;
    } else if (c.mode === 'free' && c.hold) {
      c.holdT += dt; c.ang *= Math.exp(-dt / 700);               // 엄지가 빠져나오는 동안 들린 변은 엄지를 타고 조금 내려앉는다
      if (c.holdT > 260 || P3D.reduced) c.hold = false;
    } else if (c.mode === 'free') {
      /* 놓인 카드: 뻣뻣한 스프링으로 되돌아가 펠트를 탁 친다(작게 한 번 튄다) */
      if (P3D.reduced || dt > 400) { c.ang = 0; c.vel = -8; }
      for (let t = dt; t > 0 && c.ang > 0; t -= 3) {
        const h = Math.min(3, t) / 1000;
        c.vel += (-560 * c.ang - 15 * c.vel) * h; c.ang += c.vel * h;
      }
      if (c.ang <= 0) {
        const hit = -c.vel;
        if (!c.bounced && hit > 6 && !P3D.reduced && dt <= 400) { c.bounced = true; c.ang = 0.004; c.vel = hit * 0.16; }
        else { c.ang = 0; c.vel = 0; c.mode = 'idle'; c.bounced = false; }
        if ((c.peak || 0) > 0.1 && !c.snapped) { c.snapped = true; Sfx.play('cardSnap', { vol: Math.min(1, 0.35 + c.peak * 0.5) }); }
      }
    }
    if (c.mode === 'idle') { c.snapped = false; c.peak = 0; }
    push(c);
    look(c);
  }
  stepHands(dt);
  /* HUD 높이가 바뀌면(내 차례 버튼 등) 카드가 가리지 않게 시선을 다시 맞춘다 */
  hudT += dtRaw;
  if (hudT > 300 && !glim) {
    hudT = 0;
    if (measure()) applyPose(350);
    if (ui && !ui.hint.hidden && performance.now() - hintT > 7000) ui.hint.style.opacity = 0;
  }
}

function measure() {
  const h = document.getElementById('hud'), hh = h ? h.offsetHeight : 80;
  if (Math.abs(hh - hudH) <= 4) return false;
  hudH = hh; if (ui) { ui.root.style.bottom = (hh + 6) + 'px'; const r = ui.turn.getBoundingClientRect(); ui.box = r.width ? { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } : null; }
  return true;
}

/* ── 내 카드가 제자리에 놓여 있나 ── 딜러가 돌리는 중인 장은 날아오는 동안 건드리지 않는다(두 프레임 동안 움직이지 않으면 놓인 것) */
const still = [{ m: null, x: 0, y: 0, z: 0, n: 0 }, { m: null, x: 0, y: 0, z: 0, n: 0 }], HOME = [P3D.holePose(0, 0), P3D.holePose(0, 1)];
function watchCards() {
  const me = window.Game && Game.players && Game.players[0], ms = me && me.meshes;
  for (let i = 0; i < 2; i++) {
    const m = ms ? ms[i] : null, s = still[i];
    if (!m) { s.m = null; s.n = 0; continue; }
    const p = m.position;
    if (s.m === m && s.x === p.x && s.y === p.y && s.z === p.z) { if (s.n < 9) s.n++; } else { s.m = m; s.x = p.x; s.y = p.y; s.z = p.z; s.n = 0; }
  }
}
const settled = () => !!exiting || (still[0].n >= 2 && still[1].n >= 2);
/* 쫄 수 있거나 곧 쫄 수 있게 될 판인가(내 카드가 한 장이라도 와 있고, 폴드·쇼다운 전) */
function claimable() {
  const me = window.Game && Game.players && Game.players[0];
  return !!(me && me.inHand && !me.folded && !Game.revealed && me.meshes && (me.meshes[0] || me.meshes[1]));
}
/* 앉은 자세: 그 화면 점이 내 두 장(놓인 자리, 날아오는 중이면 놓일 자리)에서 pad 안인가 */
function overMine(cx, cy, pad) {
  const me = Game.players[0];
  for (let i = 0; i < 2; i++) {
    const m = me.meshes[i];
    if (m && !m.userData.disposed && (still[i].n >= 2 || exiting)) { const d = localHit(m, cx, cy, hp); if (d >= 0 && d <= pad) return true; continue; }
    const ray = View.ray(cx, cy), h = HOME[i]; if (ray.direction.y > -1e-4) continue;
    const t = (h.y - ray.origin.y) / ray.direction.y, dx = ray.origin.x + ray.direction.x * t - h.x, dz = ray.origin.z + ray.direction.z * t - h.z;
    const cs = Math.cos(h.ry), sn = Math.sin(h.ry), lx = dx * cs - dz * sn, ly = dx * sn + dz * cs;
    if (Math.hypot(Math.max(0, Math.abs(lx) - W / 2), Math.max(0, Math.abs(ly) - H / 2)) <= pad) return true;
  }
  return false;
}

/* ── 숙이기 청하기 ── 카드가 제자리에 놓여 있으면 바로, 아직 날아오는 중이면 놓이는 대로 숙인다 */
function request() {
  if (active) return Promise.resolve();
  if (Squeeze.available() && settled()) return doEnter();
  if (!claimable()) return Promise.resolve();
  if (!intent) { let res = null; const pr = new Promise(r => { res = r; }); intent = { until: performance.now() + 2500, res, pr }; }
  return intent.pr;
}
function pressDown() { for (const p of ptrs.values()) if (p.role === 'press') return true; return false; }
function stepIntent() {
  const it = intent, now = performance.now();
  if (active) { intent = null; it.res(); return; }
  if (pressDown()) it.until = Math.max(it.until, now + 1200);
  if (!claimable() || now > it.until || View.overridden) { cancelIntent(); return; }
  if (Squeeze.available() && settled()) { intent = null; doEnter().then(it.res); }
}
function cancelIntent() {
  const it = intent; if (!it) return;
  intent = null; wantQuick = false;
  let held = false;
  for (const p of ptrs.values()) if (p.role === 'press') { p.role = 'idle'; held = true; }
  if (held && !active) View.lock(false);
  it.res();
}

/* ── 포인터 ──
 * 포인터마다 맡은 일(role)이 있다:
 *   press  앉은 자세에서 내 카드를 누른 손가락. 누르는 순간 숙이기 시작하고, 다 숙였을 때 아직 닿아 있으면 그 자리에서 drag 로 바뀐다
 *   drag   카드를 쪼는 손가락          out   카드 바깥을 누른 손가락(카드 쪽으로 밀고 들어오면 drag, 그대로 떼면 덮기)
 *   quick  두 번 눌러 '바로 보기'를 연 손가락(누르고 있는 동안만 보는 데 쓴다)      twist 두 손가락 비틀기(가로/세로)      idle  모른 체하는 손가락 */
function track(e, role) {
  const p = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: 0, role, far: false };
  ptrs.set(p.id, p);
  try { canvas.setPointerCapture(p.id); } catch (err) {}
  return p;
}
const isTwice = (x, y, now) => !!lastTap && now - lastTap.t < 380 && Math.hypot(x - lastTap.x, y - lastTap.y) < 34;
function onDown(e) {
  if (e.target !== canvas || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const now = performance.now(), x = e.clientX, y = e.clientY;
  if (e.pointerType !== 'touch' || e.isPrimary) ptrs.clear();          // 떼는 것을 놓친 포인터가 남아 있지 않게
  else ptrs.delete(e.pointerId);
  if (!ptrs.size) twist = null;
  if (glim) {                                   // 힐끗 보는 중에 내 카드를 누르면 든 채로 숙여서 자세히 본다. 다른 데를 누른 것은 둘러보기(view.js)
    if (!ptrs.size && !View.overridden && overMine(x, y, PRESS_PAD)) { closer(); track(e, 'idle'); }
    return;
  }
  if (!active) {
    if (ptrs.size || (e.pointerType === 'touch' && !e.isPrimary) || View.overridden || !claimable() || !overMine(x, y, PRESS_PAD)) { if (intent && !ptrs.size) cancelIntent(); return; }
    /* 내 카드를 눌렀다: 고개 돌리기 대신 몸을 숙인다. 손가락을 떼지 않으면 다 숙였을 때 그 자리에서 쪼기로 이어진다 */
    if (lastTap && lastTap.seat && isTwice(x, y, now)) { wantQuick = true; lastTap = null; }
    View.lock(true);
    track(e, 'press');
    request();
    return;
  }
  if (!ready) {                                 // 숙이는 중·돌리는 중: 한 번 더 두드린 것이면 도착해서 바로 보기
    if (lastTap && lastTap.seat && isTwice(x, y, now)) { wantQuick = true; lastTap = null; }
    track(e, 'idle'); return;
  }
  if (ptrs.size) {                              // 손가락이 하나 더 닿았다
    let other = null; for (const p of ptrs.values()) other = p;
    if (ptrs.size > 1 || twist || (drag && drag.c.ang > 0.12)) { track(e, 'idle'); return; }     // 쪼는 도중이면 모른 체한다(쪼기는 첫 손가락이 계속 쥔다)
    endDrag(); if (quick) setQuick(false);
    other.role = 'twist'; const p = track(e, 'twist');
    twist = { a: other, b: p, a0: Math.atan2(p.y - other.y, p.x - other.x) };
    return;
  }
  const c = cardAt(x, y, GRAB);
  if (quick) { setQuick(false); lastTap = null; if (!c) { track(e, 'out'); return; } }      // 바깥을 톡 누른 것이면 덮고 일어난다(안내 '바깥 톡 덮기' 그대로 한 번에)
  if (isTwice(x, y, now) && (c || lastTap.seat)) { lastTap = null; setQuick(true); track(e, 'quick'); return; }     // 두 번 누름 → 바로 보기
  if (c) beginDrag(c, track(e, 'drag').id, x, y);
  else track(e, 'out');
}
/* 카드 바깥을 누른 손가락이 카드 쪽으로 밀고 들어온다 → 가장 가까운 변·귀퉁이를 잡은 것으로 본다(누른 자리가 끌기의 출발점) */
function pull(p) {
  const c = cardAt(p.x0, p.y0, NEAR);
  if (!c) { p.far = true; return; }
  const B = dragBasis(c.mesh), dx = p.x - p.x0, dy = p.y - p.y0, l = Math.hypot(dx, dy) || 1;
  const nx = c.hx - c.px, ny = c.hy - c.py, nl = Math.hypot(nx, ny);
  if (nl > 1e-5 && ((dx * B.erx - dy * B.eux) * nx + (dx * B.ery - dy * B.euy) * ny) / (l * nl) < 0.3) { p.far = true; return; }     // 카드 쪽으로 미는 것이 아니다
  p.role = 'drag'; beginDrag(c, p.id, p.x0, p.y0);
  drag.x = p.x; drag.y = p.y; drag.moved = p.moved;
}
let hoverOn = false;
function hover(x, y) {
  if (active && !glim) { canvas.style.cursor = ready && cardAt(x, y, GRAB) ? 'grab' : 'default'; return; }
  const on = !View.overridden && Squeeze.available() && overMine(x, y, PRESS_PAD);
  if (on !== hoverOn) { hoverOn = on; canvas.style.cursor = on ? 'zoom-in' : ''; }
}
function onMove(e) {
  const p = ptrs.get(e.pointerId);
  if (!p) { if (e.pointerType === 'mouse' && !e.buttons) hover(e.clientX, e.clientY); return; }
  p.x = e.clientX; p.y = e.clientY;
  const mv = Math.hypot(p.x - p.x0, p.y - p.y0); if (mv > p.moved) p.moved = mv;
  if (p.role === 'drag') { if (drag && drag.id === p.id) { drag.x = p.x; drag.y = p.y; drag.moved = p.moved; } }
  else if (p.role === 'out') { if (active && ready && !quick && !drag && !p.far && p.moved > 8) pull(p); }
  else if (p.role === 'twist' && twist && active && ready) {
    const d = Math.atan2(twist.b.y - twist.a.y, twist.b.x - twist.a.x) - twist.a0, w = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(w) > 0.5) { twist.a0 += w; Squeeze.turn(); }            // 두 손가락을 30° 쯤 비틀면 가로/세로로 돌려 놓는다
  }
}
/* 잡은 곳이 카드의 먼 쪽(화면에서 위쪽) 끝인가 */
function fromTop(d) {
  const F = frame0(), m = d.c.mesh;
  v1.set(d.gx, d.gy, 0).applyMatrix4(m.matrixWorld);
  return (v1.x - m.position.x) * F.fx + (v1.z - m.position.z) * F.fz < -(landscape ? W : H) * 0.2;
}
function onUp(e) {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(p.id);
  try { canvas.releasePointerCapture(p.id); } catch (err) {}
  const now = performance.now(), up = e.type === 'pointerup', tap = up && p.moved < 8 && now - p.t0 < 350;
  if (twist && (twist.a === p || twist.b === p)) { const o = twist.a === p ? twist.b : twist.a; twist = null; o.role = 'idle'; return; }
  if (p.role === 'press') {                     // 다 숙이기 전에 뗐다: 숙이고 기다린다
    lastTap = tap ? { t: now, x: p.x, y: p.y, seat: true } : null;
    if (!active) View.lock(false);              // 카드가 아직 날아오는 중 — 놓이면 숙인다(그동안 고개는 돌릴 수 있다)
  } else if (p.role === 'drag') {
    if (!drag || drag.id !== p.id) return;
    const dy = p.y - p.y0, flick = up && now - p.t0 < 320 && dy > 44 && dy > 1.2 * Math.abs(p.x - p.x0) && fromTop(drag);
    lastTap = tap ? { t: now, x: p.x, y: p.y, seat: false } : null;
    endDrag();
    if (flick) Squeeze.exit();                  // 카드 위쪽 끝에서 아래로 쓸어내림 → 덮기
  } else if (p.role === 'out') { if (up && active && ready && !quick && p.moved < 14) Squeeze.exit(); }      // 카드 바깥 펠트를 누름 → 덮기
  else if (p.role === 'quick') { if (now - p.t0 > 480) setQuick(false); }       // 누르고 있던 동안만 본 것
}
function onLost(e) { if (ptrs.has(e.pointerId)) onUp({ type: 'lost', pointerId: e.pointerId }); }
function keyToggle() {
  const now = performance.now(); if (now - callT < 60) return;           // 같은 키를 game.js 가 이미 받아 toggle() 을 불렀다
  keyT = now;
  if (active && !glim) Squeeze.exit(); else Squeeze.enter();
}
function onKey(e) {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || ''))) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 's') { const ov = document.getElementById('overlay'); if (!(ov && !ov.hidden) && document.body.dataset.sheet !== 'settings') keyToggle(); return; }
  if (!active || glim) return;
  if (k === 'Escape') { e.preventDefault(); Squeeze.exit(); }
  else if (k === 'v') Squeeze.quick();
  else if (k === 't') Squeeze.turn();
}
function onBlur() { endDrag(); ptrs.clear(); twist = null; }
function onResize() { if (active && !glim) { hudH = -1; hudT = 1000; if (ui && !ui.hint.hidden) hintText(); } }      // 다음 프레임에 다시 재서 시선을 맞춘다
/* 다 숙였다: 아직 닿아 있는 손가락은 그 자리에서 쪼기를 잇는다 — 손가락 밑(없으면 가장 가까운) 장의 가장 가까운 점을 잡고, 지금 자리를 출발점으로 */
function adopt() {
  if (wantQuick) { wantQuick = false; for (const p of ptrs.values()) if (p.role === 'press') p.role = 'idle'; setQuick(true); return; }
  for (const p of ptrs.values()) if (p.role === 'press') {
    const c = cardAt(p.x, p.y, 1e9, true);
    if (!c || drag) { p.role = 'idle'; continue; }
    p.role = 'drag'; p.x0 = p.x; p.y0 = p.y; p.moved = 0;
    beginDrag(c, p.id, p.x, p.y);
  }
}

function setQuick(on) {
  if (!active || quick === !!on) return;
  if (on && !ready) return;
  quick = !!on;
  if (quick) { endDrag(); for (const c of cards) { c.ang = Math.min(c.ang, 0.02); c.vel = 0; quickBend(c); c.mode = 'quick'; c.peak = 1; c.hold = false; } Sfx.play('cardBend', { vol: glim ? 0.35 : 0.6 }); }
  else for (const c of cards) if (c.mode === 'quick') { c.mode = 'free'; c.vel = 0; c.peak = c.ang; letGo(c); }
  syncUI();
}

/* ── 화면 위 안내 ── 큰 단추 줄은 없다. 처음 몇 번만 뜨는 안내 한 줄과, 가로/세로로 돌려 놓는 작은 단추 하나뿐 */
function buildUI() {
  const css = document.createElement('style');
  css.textContent =
    '#sqz{position:fixed;left:0;right:0;bottom:86px;height:0;pointer-events:none;z-index:4;font-family:var(--body,system-ui,sans-serif)}' +
    '#sqz[hidden]{display:none}' +
    '#sqzHint{position:absolute;left:50%;bottom:0;transform:translateX(-50%);max-width:calc(100% - 124px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px;line-height:1.45;color:var(--ivory,#f3ecdd);background:rgba(13,10,9,.72);border:1px solid rgba(243,236,221,.35);padding:5px 14px;border-radius:99px;transition:opacity .6s}' +
    '#sqzHint[hidden]{display:none}' +
    '#sqzTurn{position:absolute;right:calc(12px + env(safe-area-inset-right,0px));bottom:0;width:40px;height:40px;padding:0;border-radius:50%;display:grid;place-items:center;pointer-events:auto;cursor:pointer;color:rgba(243,236,221,.72);background:rgba(27,21,18,.46);border:1px solid rgba(243,236,221,.18);transition:color .2s,border-color .2s,background .2s}' +
    '#sqzTurn:hover,#sqzTurn:focus-visible,#sqzTurn[aria-pressed="true"]{color:var(--brass,#f3ecdd);border-color:var(--brass,#f3ecdd);background:rgba(27,21,18,.85)}' +
    '#sqzTurn svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;transition:transform .3s}' +
    '#sqzTurn[aria-pressed="true"] svg{transform:rotate(90deg)}' +
    'body.sqz-on #hint{opacity:0!important}' +                  // 둘러보기 안내는 쪼는 동안 해당 없음
    '@media (max-width:640px){#sqzHint{font-size:12px;max-width:calc(100% - 16px);padding:5px 14px;white-space:pre;text-align:center;border-radius:16px}#sqzTurn{width:38px;height:38px;right:calc(8px + env(safe-area-inset-right,0px));bottom:34px}}';
  document.head.appendChild(css);
  const root = document.createElement('div'); root.id = 'sqz'; root.hidden = true;
  root.innerHTML = '<div id="sqzHint" role="status"></div>' +
    '<button type="button" id="sqzTurn" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.2" y="6" width="7.6" height="11.4" rx="1.5"/><path d="M18.6 5.2a9.3 9.3 0 0 1 2 8.6M20.6 13.8l-2.2-1.3M20.6 13.8l1.2-2.3M5.4 18.8a9.3 9.3 0 0 1-2-8.6M3.4 10.2l2.2 1.3M3.4 10.2l-1.2 2.3"/></svg></button>';
  document.body.appendChild(root);
  ui = { root, hint: root.firstChild, turn: root.querySelector('#sqzTurn') };
  ui.turn.onclick = () => Squeeze.turn();
}
function syncUI() {
  if (!ui) return;
  const t = landscape ? '카드를 세로로 돌리기 (T)' : '카드를 가로로 돌리기 (T)';
  ui.turn.setAttribute('aria-pressed', landscape); ui.turn.setAttribute('aria-label', t); ui.turn.title = t;
}
function hintText() {                                  // 쪼는 채 화면을 돌려도 그 폭에 맞는 글로 바뀐다(onResize)
  const touch = window.matchMedia && matchMedia('(pointer:coarse)').matches, t = innerWidth <= 640 ? '끝을 밀어 올려 쪼기\n두 번 톡 펼치기'          // 두 줄: 양옆에 붙은 이름표 사이에 들어가는 폭
    : '끝을 밀어 올려 쪼기 · 두 번 ' + (touch ? '톡' : '눌러') + ' 펼치기';
  if (ui.hint.textContent !== t) ui.hint.textContent = t;
}
function showUI(on) {
  if (!ui) buildUI();
  ui.root.hidden = !on; document.body.classList.toggle('sqz-on', !!on);
  if (!on) return;
  const show = shows < HINT_SHOWS;
  ui.hint.hidden = !show;
  if (show) {
    shows++; try { localStorage.setItem('p3d.sqzN', String(shows)); } catch (e) {}
    hintText(); ui.hint.style.opacity = 1; hintT = performance.now();
  }
  syncUI();
}
/* ═════════════ 내 두 손 ═════════════
 * 쪼는 동안에만(active) Actors.self 의 두 손을 직접 구동한다(People 의 track / fingers / follow). 밖에서는 건드리지 않는다.
 *
 * 자세는 하나의 "천막" 계열이다: 손날(새끼손가락 쪽)을 펠트에 대고 손바닥을 카드 쪽으로 기울여 덮고, 엄지는 내 쪽 변의 바깥
 * 귀퉁이에 댄다. 두 손이 그렇게 서면 카드는 좌우와 위가 가려진 작은 공간에 놓이고, 나는 그 앞의 트인 틈으로 들여다본다.
 * 끌면 그 장을 맡은 손의 엄지 끝이 들린 변 밑(앞면 쪽)에 붙어 휨을 매 프레임 따라가고, 손은 손날을 축으로 더 서면서 열린다.
 * 인덱스가 있는 귀퉁이(세로로 놓았을 때 왼쪽, 가로일 때 오른쪽)를 맡은 엄지는 귀퉁이 바깥 테두리에서 받쳐 인덱스를 가리지 않는다.
 * 왼쪽 장은 왼손, 오른쪽 장은 오른손이 맡고(팔이 다른 장 위를 가로지르지 않는다), 맡지 않은 손은 조금 더 서서 가린다.
 * 어느 쪽을 드느냐에 따라 쥠새가 다르다(contact 의 mode):
 *   0 내 쪽 변·내 쪽 귀퉁이 — 엄지 끝이 들린 변 밑을 받치고, 네 손가락 끝은 카드 등에 얹혀 휘는 면을 따라 오른다(눌러 두는 손가락)
 *   1 이 손 쪽 긴 변 — 손이 그 장의 앞면 쪽(들린 면의 밑·바깥)으로 물러나 펠트에 눕는다("열린 손", OPEN·poseAt). 엄지는 내 쪽 변에서
 *     닿는 높이(THUMB_UP)까지만 따라 올라가 받친다
 *   2 먼 변·안쪽 변 — 손이 얹힌 데가 서므로 손은 걸리지 않을 만큼만 열리고(blocked 로 이분) 엄지로 내 쪽 귀퉁이를 눌러 둔다
 *
 * 한 프레임의 풀이(stepHand)는 지난 프레임의 풀이에 기대지 않는다(프레임 사이를 오가는 떨림이 없게): 열림 → 엄지 1차(followAt: 기준 자세에서
 * 풀고 모자란 만큼 손목이 따라간다) → 들림(쥠새 0) → 엄지 2차(실제 살과 카드의 틈만큼 받칠 자리를 고친다) → 네 손가락(fingerDrop: 닿을 때까지
 * 내린다) → 내보내는 관절각은 속도를 제한(h.out) → 펠트 밑으로 간 꼭짓점이 있으면 손을 그만큼 든다.
 * 놓을 때는 카드가 곧장 눕지 않는다(letGo·c.hold, 최대 260 ms): 밑에 건 엄지가 빠져나오거나 열린 손이 비킬 때까지 기다렸다가 눕는다.
 *
 * 계산은 "기준 오른손" 좌표(자리 틀: X 오른쪽, Y 펠트 위, Z 내 쪽)에서 하고 왼손은 X 를 뒤집어 쓴다. */
const THUMB_UP = 0.02;                          // 펠트에 누운(열린) 손의 엄지가 받칠 수 있는 높이
const RT = 0.0085;                              // 엄지 끝마디 반지름(변에 닿는 원)
const TENT = { yaw: 0.6, pitch: -0.12, roll0: 0.62, roll1: 1.05, rollIdle: 0.85, follow: 0.6, rise: 0.045 };
const FCURL = [0.28, 0.4, 0.22, -0.05, 0.31, 0.43, 0.25, 0, 0.35, 0.45, 0.27, 0.05, 0.39, 0.47, 0.28, 0.12];   // 검지→새끼 × [mcp, pip, dip, 벌림]
const TH_KEY = [0.3, 0.05, 0.15, 0.25, 0.375], TH_UP = [-0.55, 0, 0.2, 0.1, 0.3];                       // 엄지: IK 출발값 / 손을 얹을 높이를 잴 때 치워 두는 값
const TH_LIM = [-0.75, 0.95, -0.6, 0.8, -0.2, 1.1];
const FREE = 0.45, WRAP = 0.7, HOVER = 0.5;                   // 손가락 첫 관절이 FCURL 에서 더 펴질 수 있는 각 / 끝마디를 감싸려고 둘째·셋째 관절이 더 굽을 수 있는 각
const AX = new T.Vector3(1, 0, 0), AY = new T.Vector3(0, 1, 0), AZN = new T.Vector3(0, 0, -1), Q180 = new T.Quaternion(0, 1, 0, 0);
const hq = new T.Quaternion(), hq2 = new T.Quaternion(), hv = new T.Vector3(), hv2 = new T.Vector3(), hv3 = new T.Vector3(), hE = new T.Vector3(), hN = new T.Vector3();
const angP = new Float32Array(21), jc = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
const CT = { x: 0, y: 0, z: 0, x0: 0, z0: 0, ax: 0, az: 0, tau: 0, mode: 0, under: false, wall: 0, wax: 0 };
const OPEN = { yaw: 0.3, roll: 0.1, out: 0.05, ms: 170 };  // 다 열린 손: 손끝이 거의 앞을 보고 손날로 선 자세, 그래도 걸리면 물러날 수 있는 폭(m), 다 여는 데 걸리는 시간
const angU = new Float32Array(21), angE = new Float32Array(21), KT = new T.Vector3(), WP = new T.Vector3();
let ktOk = false;
function keyTip() {                             // 기준 자세(TH_KEY)의 엄지 끝(손 좌표) — 손목 자리를 정하는 기준점
  if (!ktOk) { for (let i = 0; i < 16; i++) angP[i] = FCURL[i]; for (let i = 0; i < 5; i++) angP[16 + i] = TH_KEY[i]; thumbTip(angP, KT); ktOk = true; }
  return KT;
}
/* 열린 정도 o(0 평소 ~ 1) 의 손 자세 → hq(자세)·hq2(그 역), WP = 손목 자리(자리 틀, 기준 손). 엄지 끝(h.PX, h.PZ)을 축으로 돌고, 손날은 펠트에 얹힌다 */
/* 지금 자세(poseAt 가 정한 hq·WP)에서 기준 엄지로 받칠 자리에 닿으려면 손목이 얼마나 따라가야 하나 → FV(자리 틀). 엄지 풀이는 angT 에 남는다.
 * 닿을락 말락 하면 엄지가 쭉 뻗은 채(더 못 고치는 자세)로 남으므로 모자란 것보다 조금 더(최대 3 mm) 다가간다. 손날은 펠트에 얹혀 있으니 아래로는 가지 않는다 */
const FV = new T.Vector3(), angT = new Float32Array(21);
function followAt(h) {
  const gx = h.C.x + h.fixS.x, gy = h.C.y + h.fixS.y, gz = h.C.z + h.fixS.z;
  hv2.set(gx - WP.x, gy - WP.y, gz - WP.z).applyQuaternion(hq2);
  for (let i = 0; i < 16; i++) angT[i] = FCURL[i];
  for (let i = 0; i < 5; i++) angT[16 + i] = TH_KEY[i];
  h.err = thumbIK(angT, hv2.x, hv2.y, hv2.z, 9);
  if (h.err > 0.002) {                                              // 기준 자세에서 풀다 관절 끝에 걸렸다: 밑으로 건 자세에서 한 번 더 풀어 보고 나은 쪽을 쓴다
    const e0 = h.err, k0 = angT[16], k1 = angT[17], k2 = angT[19];
    angT[16] = 0.3; angT[17] = -0.05; angT[19] = 0.25;
    h.err = thumbIK(angT, hv2.x, hv2.y, hv2.z, 9);
    if (h.err >= e0) { angT[16] = k0; angT[17] = k1; angT[19] = k2; angT[20] = 0.25 + 0.5 * k2; h.err = e0; }
  }
  thumbTip(angT, hv).applyQuaternion(hq);
  const rx = gx - WP.x - hv.x, ry = gy - WP.y - hv.y, rz = gz - WP.z - hv.z, rl = Math.hypot(rx, ry, rz);
  const k = rl > 1e-6 ? Math.min(0.03, rl + Math.min(0.003, 3 * rl)) / rl : 0;
  FV.set(rx * k, Math.max(0, ry * k), rz * k);
}
function poseAt(h, o, outMax) {
  handQuat(h.yaw + (OPEN.yaw - h.yaw) * o, TENT.pitch, h.roll + (OPEN.roll - h.roll) * o, hq);
  hq2.copy(hq).invert();
  hv.set(0, -1, 0).applyQuaternion(hq2);
  const wy = People.handExtent(1, angU, hv.x, hv.y, hv.z) + 0.0008;
  hv.copy(KT).applyQuaternion(hq);
  WP.set(h.PX - hv.x + outMax * Math.max(0, o - 0.6) / 0.4, wy, h.PZ - hv.z);
}
function mkHand(key, sg) {
  return { key, sg, c: null, rel: null, relMode: 0, mode: 0, fk: 1, on: false, e: 0, glide: 1, open: 0, PX: 0, PZ: 0,
    X: 0, Z: 0, roll: TENT.rollIdle, yaw: TENT.yaw, mX: 0, mZ: 0, mRoll: TENT.rollIdle, mYaw: TENT.yaw,       // 손목 자리·기울기(두 단계로 부드럽게)
    C: new T.Vector3(), fix: new T.Vector3(), fixS: new T.Vector3(), res: new T.Vector3(), th: new Float32Array(5), ang: new Float32Array(21), out: new Float32Array(21), fresh: true, err: 0, gap: 0, ret: 0, lift: 0,
    p0: new T.Vector3(), q0: new T.Quaternion(), a0: new Float32Array(21), pos: new T.Vector3(), quat: new T.Quaternion() };
}
const HL = mkHand('L', -1), HR = mkHand('R', 1);
const selfFig = () => { const me = window.Actors && Actors.self; return me && me.track && me.fingers && window.People && People.handBones ? me : null; };

function handQuat(yaw, pitch, roll, out) {      // 기준 오른손: 손바닥이 아래·손끝이 -Z 인 자세에서 roll(엄지 쪽이 들림) → pitch(손끝이 내려감) → yaw(손끝이 안쪽으로)
  return out.setFromAxisAngle(AY, yaw).multiply(hq2.setFromAxisAngle(AX, -pitch)).multiply(hq2.setFromAxisAngle(AZN, roll)).multiply(Q180);
}
function thumbTip(ang, out) {                   // 엄지 끝마디 끝의 둥근 부분 중심(손 좌표)
  return out.set(0, 0, People.HAND.thumb.len[2] - 0.003).applyMatrix4(People.handBones(1, ang)[15]);
}
/* 엄지 끝을 손 좌표의 목표점에 맞춘다: 굽힘·벌림·둘째 마디 세 각을 감쇠 최소제곱으로(끝마디는 둘째 마디를 따라 굽는다) */
function thumbIK(ang, tx, ty, tz, its) {
  let err = 0, bE = 1e9, b16 = ang[16], b17 = ang[17], b19 = ang[19];
  for (let it = 0, n = its || 5; it < n; it++) {
    ang[20] = 0.25 + 0.5 * ang[19];
    thumbTip(ang, hv);
    const ex = tx - hv.x, ey = ty - hv.y, ez = tz - hv.z, px = hv.x, py = hv.y, pz = hv.z;
    err = Math.hypot(ex, ey, ez);
    if (err < bE) { bE = err; b16 = ang[16]; b17 = ang[17]; b19 = ang[19]; }
    if (err < 1.5e-4) break;
    for (let k = 0; k < 3; k++) {
      const i = k === 2 ? 19 : 16 + k, keep = ang[i];
      ang[i] = keep + 0.01; ang[20] = 0.25 + 0.5 * ang[19];
      thumbTip(ang, hv); jc[k].set((hv.x - px) * 100, (hv.y - py) * 100, (hv.z - pz) * 100);
      ang[i] = keep;
    }
    const a = jc[0], b = jc[1], c = jc[2], l = 3e-5;
    const m00 = a.dot(a) + l, m01 = a.dot(b), m02 = a.dot(c), m11 = b.dot(b) + l, m12 = b.dot(c), m22 = c.dot(c) + l;
    const r0 = a.x * ex + a.y * ey + a.z * ez, r1 = b.x * ex + b.y * ey + b.z * ez, r2 = c.x * ex + c.y * ey + c.z * ez;
    const c00 = m11 * m22 - m12 * m12, c01 = m02 * m12 - m01 * m22, c02 = m01 * m12 - m02 * m11;
    const det = m00 * c00 + m01 * c01 + m02 * c02; if (Math.abs(det) < 1e-18) break;
    const d0 = (c00 * r0 + c01 * r1 + c02 * r2) / det;
    const d1 = (c01 * r0 + (m00 * m22 - m02 * m02) * r1 + (m01 * m02 - m00 * m12) * r2) / det;
    const d2 = (c02 * r0 + (m01 * m02 - m00 * m12) * r1 + (m00 * m11 - m01 * m01) * r2) / det;
    ang[16] = Math.max(TH_LIM[0], Math.min(TH_LIM[1], ang[16] + Math.max(-0.3, Math.min(0.3, d0))));
    ang[17] = Math.max(TH_LIM[2], Math.min(TH_LIM[3], ang[17] + Math.max(-0.3, Math.min(0.3, d1))));
    ang[19] = Math.max(TH_LIM[4], Math.min(TH_LIM[5], ang[19] + Math.max(-0.3, Math.min(0.3, d2))));
  }
  /* 닿지 않는 자리 근처에서는 큰 걸음이 관절 끝으로 튀어 나가 거기 눌러앉기도 한다: 거쳐 온 것 가운데 가장 가까웠던 자세로 끝낸다 */
  ang[20] = 0.25 + 0.5 * ang[19]; thumbTip(ang, hv);
  { const e = Math.hypot(tx - hv.x, ty - hv.y, tz - hv.z); if (e <= bE) return e; }
  ang[16] = b16; ang[17] = b17; ang[19] = b19; err = bE;
  ang[20] = 0.25 + 0.5 * ang[19];
  return err;
}
/* 손 h 의 엄지가 카드 c 의 어디를 받치나 → CT: 엄지 끝 중심(x,y,z), 카드가 평평할 때의 그 자리(x0,z0), 들린 정도 tau. 모두 기준 오른손 좌표 */
function toFrame(h, F, v, ax, az, out, first) {
  const px = v.x + ax - F.c.x, pz = v.z + az - F.c.z, x = (px * F.rx + pz * F.rz) * h.sg + out, z = px * F.fx + pz * F.fz;
  if (first) { CT.x0 = x; CT.z0 = z; } else { CT.x = x; CT.z = z; }
}
function contact(h, c, F, busy, flat) {            // flat: 휨을 모른 체하고 누워 있을 때의 자리를 준다(놓고 빠져나올 때)
  const m = c.mesh, b = flat ? null : Cards.getBend(m), port = !landscape, Lh = (port ? W : H) / 2, D = (port ? H : W) / 2;
  let lo = -Lh, hi = Lh, bent = !!b, mode = 0;
  m.updateMatrixWorld();
  if (b) {                                      // 내 쪽 변 위의 점 s(오른쪽이 +) 가운데 들린 구간 [lo, hi]
    const d0 = port ? -b.ox * b.nx + (D - b.oy) * b.ny : (-D - b.ox) * b.nx - b.oy * b.ny, ds = port ? b.nx : b.ny;
    if (Math.abs(ds) < 1e-4) bent = d0 > 0.002;
    else { const s0 = (0.002 - d0) / ds; if (ds > 0) lo = Math.max(lo, s0); else hi = Math.min(hi, s0); bent = hi - lo > 0.008; }
    /* 어느 쪽이 들리나(접는 선의 법선을 이 손 기준으로): 내 쪽 → 엄지가 밑에서 받친다(0), 이 손 쪽 긴 변 → 엄지는 귀퉁이·손끝은 변 밑(1),
     * 먼 쪽·안쪽 → 이 손이 얹힌 데가 서므로 손은 비켜나고 엄지로 내 쪽 귀퉁이만 눌러 둔다(2) */
    hN.set(b.nx, b.ny, 0).transformDirection(m.matrixWorld);
    const nX = h.sg * (hN.x * F.rx + hN.z * F.rz), nZ = hN.x * F.fx + hN.z * F.fz;
    mode = bent && nZ >= 0.45 ? 0 : bent && nX >= 0.7 ? 1 : 2;
    if (mode === 2) { lo = -Lh; hi = Lh; }
  }
  const pin = mode === 2;
  const end = h.sg > 0 ? hi : lo, corner = Math.abs(end) > Lh - 1e-4, idx = corner && (pin || !busy || (port ? h.sg < 0 : h.sg > 0));
  /* 인덱스가 있는 귀퉁이 쪽을 드는 엄지는 인덱스를 가리지 않게 귀퉁이 바깥에서 다가가 모서리만 받친다
   * (3 mm 안쪽을 짚으면 풀이가 귀퉁이 안쪽 면에 자리 잡기도 해서, 숫자의 절반을 덮어 6·8·0 을 가릴 수 없었다) */
  let s = corner ? (!busy || pin ? end : idx ? end + h.sg * 0.003 : end - h.sg * 0.013) : end - h.sg * Math.min(0.01, (hi - lo) / 2);
  const out = 0;
  if (mode === 1) {
    /* 이 손 쪽 변이 높이 서면 그 변의 귀퉁이는 펠트에 누운 손의 엄지가 닿지 못하는 데까지 올라간다: 엄지는 내 쪽 변을 따라 접는 선 쪽으로 내려와, 닿는 높이(THUMB_UP)에서 받친다 */
    const inner = h.sg > 0 ? lo : hi, hAt = q => { Cards.bendPoint(b, port ? q : -D, port ? D : q, hE, hN); return hE.applyMatrix4(m.matrixWorld).y - m.position.y; };
    if (hAt(s) > THUMB_UP) {
      let t0 = 0, t1 = 1;
      for (let it = 0; it < 7; it++) { const mid = (t0 + t1) / 2; if (hAt(inner + (s - inner) * mid) > THUMB_UP) t1 = mid; else t0 = mid; }
      s = inner + (s - inner) * t0;
    }
  }
  const lx = port ? s : -D, ly = port ? D : s;
  hv3.set(lx, ly, 0).applyMatrix4(m.matrixWorld);                  // 평평할 때의 그 점
  CT.wall = 0; CT.wax = port ? 0 : 1;
  const base = hv3.y - TOP;
  toFrame(h, F, hv3, F.fx * 0.55 * RT, F.fz * 0.55 * RT, out, true);
  CT.mode = mode;
  if (pin) bent = false;                        // 손이 비켜나 있는 동안 엄지는 평소처럼 내 쪽 귀퉁이에 닿아 있다(카드 위로 올라가 누르려 들면 닿지 않는다)
  let w = 0, cs = 1, dx = F.fx, dz = F.fz;
  if (bent) {
    Cards.bendPoint(b, lx, ly, hE, hN); cs = Math.max(0, Math.min(1, hN.z));
    hE.applyMatrix4(m.matrixWorld); w = Math.max(0, hE.y - hv3.y);
    hN.set(b.nx, b.ny, 0).transformDirection(m.matrixWorld);       // 접는 선의 법선(들린 쪽) — 엄지는 그쪽과 내 쪽 사이에서 받친다
    dx = hN.x + F.fx * 0.8; dz = hN.z + F.fz * 0.8;
    const l = Math.hypot(dx, dz); if (l < 0.3 || dx * F.fx + dz * F.fz < 0.25 * l) { dx = F.fx; dz = F.fz; } else { dx /= l; dz /= l; }
  } else hE.copy(hv3);
  const cv = Math.max(RT + base, base + w - RT * cs), a = Math.max(0.55 * RT, Math.sqrt(Math.max(0, RT * RT - (cv - base - w) * (cv - base - w))));
  toFrame(h, F, hE, dx * a, dz * a, out, false); CT.y = cv; CT.under = bent && w > 0.0015;             // 변이 들리기 시작하면 엄지는 그 밑(앞면 쪽)에만 있을 수 있다: 변이 엄지 살을 가르고 지나가지 않게
  CT.ax = CT.x0 + (CT.x - CT.x0) * TENT.follow; CT.az = CT.z0 + (CT.z - CT.z0) * TENT.follow;
  CT.tau = Math.max(0, Math.min(1, (cv - base - RT) / TENT.rise));
}
/* ── 진짜 손 생김새로 재는 접촉 ──
 * 엄지 끝을 공 하나로 본 위의 계산은 출발점일 뿐이고, 실제로 닿는지는 손 메시의 꼭짓점(People.handProbe)을 휜 카드 면에 대어 보고 맞춘다.
 *   sheet()      카드 로컬의 점 → 휜 면까지의 부호 거리(+ 뒷면 쪽) 와 그 점이 닿는 카드 위(펴 놓은) 좌표. Cards 의 휨 식(원통 + 접선)을 거꾸로 푼다
 *   clearance()  손가락 뼈들의 꼭짓점이 펠트·카드 등에서 떠 있는 최소 거리(음수 = 파고듦)
 *   thumbGap()   엄지 끝 두 마디가 카드(면이든 가장자리든)에서 떨어진 거리와 그 방향 */
const PB = new Float32Array(3 * 6000), HT = Cards.THICK / 2, FELT = 0.0002, EDGE = 0.0015, TOUCH = 0.0002, PAD = 0.0003;
const HM = new T.Matrix4(), AM = new T.Matrix4(), ONE = new T.Vector3(1, 1, 1);
const CM = [new T.Matrix4(), new T.Matrix4()], CINV = [new T.Matrix4(), new T.Matrix4()], CB = [null, null];
const SH = { dist: 0, fx: 0, fy: 0, in: false };
let CLOW = 0;
const TG = { gap: 0, x: 0, y: 0, z: 0, low: 0, out: 1, wx: 0, wy: 0, wz: 0 };
function sheet(b, px, py, pz) {
  let fx = px, fy = py, dist = -pz;
  if (b) {
    const nx = b.nx, ny = b.ny, A = b.angle, R = Math.max(0.008, b.radius);
    const U = (px - b.ox) * nx + (py - b.oy) * ny, s = -(px - b.ox) * ny + (py - b.oy) * nx, Wq = -pz;
    if (U > 0) {
      const sA = Math.sin(A), cA = Math.cos(A), ph = Math.atan2(U, R - Wq);
      let best = 1e9, d = U;
      if (ph >= 0 && ph <= A) { best = R - Math.hypot(U, R - Wq); d = R * ph; }
      const l = (U - R * sA) * cA + (Wq - R * (1 - cA)) * sA;
      if (l >= 0) { const dd = -(U - R * sA) * sA + (Wq - R * (1 - cA)) * cA; if (Math.abs(dd) < Math.abs(best)) { best = dd; d = R * A + l; } }
      if (best < 1e8) dist = best;
      fx = b.ox + nx * d - ny * s; fy = b.oy + ny * d + nx * s;
    }
  }
  SH.dist = dist; SH.fx = fx; SH.fy = fy;
  SH.in = Math.abs(fx) <= W / 2 + EDGE && Math.abs(fy) <= H / 2 + EDGE;
}
/* 기준 손(오른손)의 자리 (x, y, z)·자세 hq → HM(손 → 자리 틀), CM[k](손 → 카드 k 의 로컬). 왼손은 X 를 뒤집은 틀에서 같은 손으로 센다 */
function handMat(h, F, x, y, z) {
  HM.compose(hv3.set(x, y, z), hq, ONE);
  AM.set(F.rx * h.sg, 0, F.fx, F.c.x, 0, 1, 0, TOP, F.rz * h.sg, 0, F.fz, F.c.z, 0, 0, 0, 1).multiply(HM);
  for (let k = 0; k < cards.length; k++) CM[k].multiplyMatrices(CINV[k], AM);
}
function clearance(ang, b0, b1, dense, face) {
  const n = People.handProbe(1, ang, b0, b1, PB, dense), e = HM.elements, nc = cards.length;
  let best = 1e9, low = 1e9;
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const x = PB[o], y = PB[o + 1], z = PB[o + 2];
    let c = e[1] * x + e[5] * y + e[9] * z + e[13] - FELT;
    if (c < low) low = c;
    if (c < 0.09) for (let k = 0; k < nc; k++) {
      const m = CM[k].elements, px = m[0] * x + m[4] * y + m[8] * z + m[12], py = m[1] * x + m[5] * y + m[9] * z + m[13];
      if (Math.abs(px) > W / 2 + EDGE || Math.abs(py) > H / 2 + EDGE) continue;        // 휜 면은 펴 놓은 자리 안쪽으로만 온다
      sheet(CB[k], px, py, m[2] * x + m[6] * y + m[10] * z + m[14]);
      if (k === face) { if (Math.abs(SH.fx) <= W / 2 - 0.0005 && Math.abs(SH.fy) <= H / 2 - 0.0005 && -SH.dist - HT - 0.0015 < c) c = -SH.dist - HT - 0.0015; }      // 앞면 쪽에 있어야 하는 손
      else if (SH.in && SH.dist - HT - PAD < c) c = SH.dist - HT - PAD;
    }
    if (c < best) best = c;
  }
  CLOW = low;
  return best;
}
/* 손가락 f 의 첫 관절을 편 데서부터 굽혀 내려 처음 무엇에 닿는 각을 찾아 ang 에 넣는다 → 닿은 곳에서 그 손가락의 가장 낮은 점의 높이(m, 펠트 기준).
 * 끝까지 굽혀도 닿는 것이 없으면 -1(허공), 다 편 채로도 걸리면 -2. 들린 면이 손가락과 받침 사이에 끼어들 수 있어서 이분법 대신 훑어 내려간다 */
function fingerDrop(ang, f, face) {
  const a = f * 4, b0 = 1 + f * 3, lo = FCURL[a] - FREE, STEP = 0.11;
  ang[a] = lo;
  if (clearance(ang, b0, b0 + 2, false, face) <= 0) return -2;
  let free = lo, hit = 9;
  for (let q = lo + STEP; q < 1.35 + STEP; q += STEP) {
    ang[a] = Math.min(1.35, q);
    if (clearance(ang, b0, b0 + 2, false, face) <= 0) { hit = ang[a]; break; }
    free = ang[a];
  }
  if (hit > 8) { ang[a] = 1.35; return -1; }
  for (let it = 0; it < 5; it++) { const mid = (free + hit) / 2; ang[a] = mid; if (clearance(ang, b0, b0 + 2, false, face) > 0) free = mid; else hit = mid; }
  ang[a] = free; clearance(ang, b0, b0 + 2, false, face);
  return CLOW;
}
/* 지금 손 자리(handMat 로 정한)에서 손이 걸리는가: 다 편 손이 카드에 걸리거나, 손가락을 내렸을 때 받침(펠트·누운 카드)에 닿기 전에 들린 면에 얹혀 버리면 걸린 것 */
function blocked(face) {
  if (clearance(angE, 0, 12, false, face) < 0) return true;
  for (let i = 0; i < 16; i++) angP[i] = FCURL[i];
  for (let f = 1; f < 4; f++) { const low = fingerDrop(angP, f, face); if (low === -2 || low > 0.005) return true; }
  return false;
}
/* 엄지 끝 두 마디가 카드 k 에서 얼마나 떨어져 있나 → TG.gap(음수 = 파고듦), TG.(x,y,z) = 그 틈을 메우려면 엄지가 갈 방향(자리 틀, 기준 손), TG.low = 엄지의 가장 낮은 높이.
 * side: 엄지가 있어야 할 쪽(+1 뒷면 쪽·바깥, −1 들린 면의 밑) */
function thumbGap(h, F, k, ang, side, wall, wax, dense) {
  const n = People.handProbe(1, ang, 14, 15, PB, dense || !!CB[k]), e = HM.elements, m = CM[k].elements, b = CB[k], mesh = cards[k].mesh, half = wax ? H / 2 : W / 2;
  let best = 1e9, low = 1e9, out = 1e9, dx = 0, dy = 0, dz = 0;
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const x = PB[o], y = PB[o + 1], z = PB[o + 2], yy = e[1] * x + e[5] * y + e[9] * z + e[13];
    if (yy < low) low = yy;
    const px = m[0] * x + m[4] * y + m[8] * z + m[12], py = m[1] * x + m[5] * y + m[9] * z + m[13], pz = m[2] * x + m[6] * y + m[10] * z + m[14];
    sheet(b, px, py, pz);
    if (wall) { const t = wall * (wax ? SH.fy : SH.fx) - half; if (t < out) out = t; }
    const fx = SH.fx, fy = SH.fy, cx = Math.max(-W / 2, Math.min(W / 2, fx)), cy = Math.max(-H / 2, Math.min(H / 2, fy));
    if (cx === fx && cy === fy) {
      const sd = side || (SH.dist >= 0 ? 1 : -1), g = sd * SH.dist - HT;          // side 0: 어느 쪽이든 지금 있는 쪽에서 다가간다(눌러 두는 엄지 — 귀퉁이 곁의 면이 살짝 들려 그 밑에 걸쳐도 된다)
      if (g >= 0) { if (g < best) { best = g; Cards.bendPoint(b, cx, cy, hE, hN); dx = hN.x * sd; dy = hN.y * sd; dz = hN.z * sd; } }      // 법선은 앞면 쪽을 본다
      else {                                      // 있으면 안 되는 쪽(들린 면을 가로지름): 가장 가까운 가장자리 밖으로 나간다
        const ex = W / 2 - Math.abs(fx), ey = H / 2 - Math.abs(fy), d = -Math.min(ex, ey) - 0.0005;
        if (d < best) { best = d; dx = ex < ey ? -Math.sign(fx || 1) : 0; dy = ex < ey ? 0 : -Math.sign(fy || 1); dz = 0; }
      }
    } else {
      Cards.bendPoint(b, cx, cy, hE, hN);
      const ux = hE.x - px, uy = hE.y - py, uz = hE.z - pz, l = Math.hypot(ux, uy, uz), g = l - HT; if (g >= best) continue;
      best = g; dx = ux / (l || 1); dy = uy / (l || 1); dz = uz / (l || 1);
    }
  }
  hN.set(dx, dy, dz).transformDirection(mesh.matrixWorld);
  TG.gap = best; TG.low = low; TG.x = h.sg * (hN.x * F.rx + hN.z * F.rz); TG.y = hN.y; TG.z = hN.x * F.fx + hN.z * F.fz;
  /* 옆 변을 지나는 벽: 그 안쪽으로 넘어온 만큼(TG.out < 0)은 바깥으로 밀어낸다 → TG.w(x,y,z) 는 바깥 방향 */
  TG.out = wall ? out : 1;
  if (wall) { hN.set(wax ? 0 : wall, wax ? wall : 0, 0).transformDirection(mesh.matrixWorld); TG.wx = h.sg * (hN.x * F.rx + hN.z * F.rz); TG.wy = hN.y; TG.wz = hN.x * F.fx + hN.z * F.fz; }
}
function assignHands() {
  if (quick) { HL.c = cards[0] || null; HR.c = cards[1] || null; return; }
  const act = drag ? drag.c : null;                // 놓은 장(튕겨 내려가는 중)은 더는 쥐고 있지 않다
  if (!act) { HL.c = HR.c = null; return; }
  /* 왼쪽 장은 왼손, 오른쪽 장은 오른손: 팔이 다른 장 위를 가로지르면 그 장도, 들린 면도 가린다 */
  HL.c = act.i ? null : act; HR.c = act.i ? act : null;
}
function stepHand(h, me, F, dt, other) {
  /* 놓고 빠져나오는 중(letting): 그 장이 아직 들려 있는 채로 이 손을 기다린다. 손은 쥐던 방식(relMode)대로 카드를 피하면서 누운 카드 곁의 평소 자리로 간다 */
  if (h.rel && (h.c || !h.rel.hold || h.rel.mode !== 'free' || cards.indexOf(h.rel) < 0)) { if (h.rel.hold && !h.c) h.rel.hold = false; h.rel = null; }
  const letting = !!h.rel, own = cards[h.sg > 0 ? 1 : 0], c = h.c || h.rel || own; if (!c) return;
  const busy = !!h.c;
  contact(h, c, F, busy, !busy);
  const tau = busy ? CT.tau : 0, mode = letting ? h.relMode : CT.mode, under = CT.under ? -1 : 1, wall = CT.wall, wax = CT.wax;
  if (busy) h.mode = mode;
  /* 목표: 손목 자리(평평할 때의 접점에 엄지를 댄 자리 + 변이 물러난 만큼의 일부), 손날을 축으로 선 각 */
  /* 쪼기 시작할 때 손이 따로 누웠다가 다시 서지 않게: 변이 들리는 만큼만 평소 각에서 더 선다 */
  const tRoll = busy && mode === 0 ? TENT.rollIdle + (TENT.roll1 - TENT.rollIdle) * tau : TENT.rollIdle + (other ? 0.12 : 0), tYaw = TENT.yaw + (other ? 0.1 : 0);
  if (h.was !== c || h.wasBusy !== busy) { h.glide = 1; h.was = c; h.wasBusy = busy; }
  const k1 = 1 - Math.exp(-dt / (letting || (busy && c.mode === 'free') ? 28 : 55)), kc = 1 - Math.exp(-dt / (letting ? 18 : 5 + 50 * h.glide));
  h.glide *= Math.exp(-dt / 140);
  h.mRoll += (tRoll - h.mRoll) * k1; h.roll += (h.mRoll - h.roll) * k1;
  h.mYaw += (tYaw - h.mYaw) * k1; h.yaw += (h.mYaw - h.yaw) * k1;
  keyTip();
  handQuat(h.yaw, TENT.pitch, TENT.roll0, hq);
  hv.copy(KT).applyQuaternion(hq);                                  // 기준 자세에서 손목 → 엄지 끝
  const tX = CT.ax - hv.x - (other ? 0.012 : 0), tZ = CT.az - hv.z;
  if (!h.on) { h.on = true; h.X = h.mX = tX; h.Z = h.mZ = tZ; h.roll = h.mRoll = tRoll; h.yaw = h.mYaw = tYaw; h.C.set(CT.x, CT.y, CT.z); for (let i = 0; i < 16; i++) h.ang[i] = FCURL[i]; for (let i = 0; i < 5; i++) h.ang[16 + i] = TH_KEY[i]; }
  h.mX += (tX - h.mX) * k1; h.X += (h.mX - h.X) * k1; h.mZ += (tZ - h.mZ) * k1; h.Z += (h.mZ - h.Z) * k1;
  h.C.x += (CT.x - h.C.x) * kc; h.C.y += (CT.y - h.C.y) * kc; h.C.z += (CT.z - h.C.z) * kc;
  h.PX = h.X + hv.x; h.PZ = h.Z + hv.z;                             // 손이 돌 때의 축: 기준 자세의 엄지 끝이 있는 곳
  for (let i = 0; i < 16; i++) h.ang[i] = angU[i] = angE[i] = FCURL[i];
  for (let f = 0; f < 4; f++) angE[f * 4] = FCURL[f * 4] - FREE;    // 네 손가락을 한껏 편 손(비켜야 하는지 잴 때)
  for (let i = 0; i < 5; i++) { angU[16 + i] = TH_UP[i]; angE[16 + i] = TH_KEY[i]; }
  /* 손 열기(쥠새 1·2): 이 손 쪽·먼 쪽·안쪽 변이 들리면 카드 위에 얹혀 있던 손가락이 들리는 면에 걸린다. 엄지 끝을 축으로 손을 세우고(손날로 선 벽)
   * 손끝을 바깥으로 돌려, 그래도 걸리면 바깥으로 물러난다. 얼마나 열지는 걸리지 않는 최소를 이분법으로 찾고, 여는 속도는 제한한다(손이 튀지 않게).
   * 쥠새 1 에서는 이 손이 통째로 그 장의 앞면 쪽(들린 면의 밑·바깥)에 있어야 한다 → face = 그 장 */
  const open = ((busy || letting) && mode !== 0) || (!busy && !letting && h.open > 0.01 && !!CB[c.i]), face = (busy || letting) && mode === 1 ? c.i : -1, bendC = CB[c.i], outMax = h.sg > 0 ? Math.max(0.012, Math.min(OPEN.out, roomR + 0.02)) : OPEN.out;
  /* 받칠 자리에는 2차 풀이가 고친 값(h.fix)을 천천히 따라가는 값(h.fixS)을 더한다: 고친 자리가 엄지만으로 닿지 않으면 손목이 마저 다가간다 */
  { const kf = 1 - Math.exp(-dt / 90); h.fixS.x += (h.fix.x - h.fixS.x) * kf; h.fixS.y += (h.fix.y - h.fixS.y) * kf; h.fixS.z += (h.fix.z - h.fixS.z) * kf; }
  let need = 0;
  if (letting && mode === 1) CB[c.i] = null;                                      // 빠져나올 때는 카드가 누운 뒤에도 걸리지 않을 자리까지 연다
  if (open) {
    /* 손목은 엄지가 모자란 만큼 따라간다(followAt). 그 따라간 자리에서 걸리는지를 잰다: 따라가지 못하면 엄지가 카드에서 떨어진다 */
    poseAt(h, 0, outMax); followAt(h); handMat(h, F, WP.x + FV.x, WP.y + FV.y, WP.z + FV.z);
    if (blocked(face)) {
      let a0 = 0, a1 = 1;
      for (let it = 0; it < 7; it++) {
        const mid = (a0 + a1) / 2;
        poseAt(h, mid, outMax); followAt(h); handMat(h, F, WP.x + FV.x, WP.y + FV.y, WP.z + FV.z);
        if (blocked(face)) a0 = mid; else a1 = mid;
      }
      need = a1;
    }
  }
  h.open = need > h.open ? Math.min(need, h.open + dt / (letting ? 110 : OPEN.ms)) : h.open + (need - h.open) * (1 - Math.exp(-dt / 150));
  if (h.open < 0.002) h.open = 0;
  let clear = !letting || mode === 2 || (mode === 1 && h.open >= need - 0.03);
  poseAt(h, h.open, outMax);
  const wy = WP.y;
  /* 엄지(1차): 고친 값·들림을 넣지 않은 손목에서(= 부드럽게 변하는 값만으로) 기준 자세부터 풀어 보고, 모자란 만큼은 손 전체가 따라간다(followAt).
   * 지난 프레임의 풀이에 기대지 않으므로 프레임 사이에 오락가락하는 고리가 생기지 않는다. 따라가는 양은 조금 늦춰 준다(접점이 한 프레임에 옮겨 가도 손목은 미끄러지듯 간다) */
  followAt(h);
  for (let i = 0; i < 5; i++) h.ang[16 + i] = angT[16 + i];
  const kr = 1 - Math.exp(-dt / 32);
  h.res.x += (FV.x - h.res.x) * kr; h.res.y += (FV.y - h.res.y) * kr; h.res.z += (FV.z - h.res.z) * kr;
  /* 열린 손은 엄지를 따라가다 도로 들린 면에 걸리면 안 된다: 걸리지 않는 데까지만 따라간다 */
  let fk = 1;
  if (open && h.res.lengthSq() > 1e-8) {
    handMat(h, F, WP.x + h.res.x, wy + h.res.y, WP.z + h.res.z);
    if (blocked(face)) {
      let a0 = 0, a1 = 1;
      for (let it = 0; it < 5; it++) { const mid = (a0 + a1) / 2; handMat(h, F, WP.x + h.res.x * mid, wy + h.res.y * mid, WP.z + h.res.z * mid); if (blocked(face)) a1 = mid; else a0 = mid; }
      fk = a0;
    }
  }
  CB[c.i] = bendC;
  h.fk = fk < h.fk ? fk : h.fk + (fk - h.fk) * (1 - Math.exp(-dt / 120)); fk = h.fk;      // 막혔던 것이 풀려도 한 프레임에 확 따라가지 않는다
  const X0 = WP.x + h.res.x * fk, Y0 = wy + h.res.y * fk, Z = WP.z + h.res.z * fk;
  /* 그래도 네 손가락이 들린 면에 걸리면(쥠새 0: 내 쪽 변을 깊이 들 때) 손 전체가 들린 면을 타고 위로 오른다.
   * 필요한 만큼은 그 프레임에 바로 비키고(뚫지 않게), 돌아올 때만 천천히 돌아온다 */
  need = 0;
  handMat(h, F, X0, Y0, Z);
  if (!open && clearance(angE, 1, 12, false, -1) < 0) {
    let a0 = 0, a1 = 0.09;
    for (let it = 0; it < 8; it++) {
      const mid = (a0 + a1) / 2;
      handMat(h, F, X0, Y0 + mid, Z);
      if (clearance(angE, 1, 12, false, -1) < 0) a0 = mid; else a1 = mid;
    }
    need = a1;
  }
  h.ret = 0; h.lift = need > h.lift ? need : h.lift + (need - h.lift) * (1 - Math.exp(-dt / 110));
  const X = X0 * h.sg, Y = Y0 + h.lift;
  handMat(h, F, X0, Y, Z);
  /* 엄지(2차): 자리가 정해진 손목에서 다시 풀고, 실제 엄지 살(메시)이 카드에서 떠 있거나 파고든 만큼 받칠 자리를 고친다(h.fix).
   * 닿지 않는 자리를 좇고 있었으면 먼저 받칠 자리를 엄지 끝이 실제로 간 곳으로 당겨 놓고(쌓이지 않게), 거기서 카드 쪽으로 틈만큼 다가간다 */
  const ctx = c.i * 100 + mode * 10 + (under < 0 ? 4 : 0) + (wall ? 2 : 0) + (busy ? 1 : 0);
  if (ctx !== h.ctx) { h.ctx = ctx; h.fix.set(0, 0, 0); }          // 받치는 방식이 바뀌면 고친 값은 버린다(새 자리에서 다시 맞춘다)
  const WX = X0 + h.ret;
  for (let pass = 0; pass < 5; pass++) {
    hv2.set(h.C.x + h.fix.x - WX, h.C.y + h.fix.y - Y, h.C.z + h.fix.z - Z).applyQuaternion(hq2);
    h.err = thumbIK(h.ang, hv2.x, hv2.y, hv2.z, 6);
    if (pass === 4) break;
    thumbGap(h, F, c.i, h.ang, under, wall, wax);
    h.gap = TG.gap;
    if (h.err > 0.001) { if (TG.gap < -0.0005) h.fix.multiplyScalar(0.8); continue; }      // 엄지가 아직 그 자리에 닿지 못했다: 더 고치지 않고 손목이 따라오기를 기다린다(파고든 채 못 닿으면 고친 값을 조금씩 푼다)
    let g = Math.max(-0.008, Math.min(0.008, TG.gap - TOUCH)) * 0.85; if (Math.abs(g) < 0.0002) g = 0;      // 이만하면 닿은 것: 더 건드리면 떤다
    if (letting && g > 0) g = 0;                                    // 빠져나오는 엄지는 아직 떠 있는 변을 좇아 올라가지 않는다
    let sx = TG.x * g, sy = TG.y * g, sz = TG.z * g;
    if (TG.low < FELT + 0.0004 && sy < 0) sy = 0;                   // 펠트에 얹힌 엄지는 더 내려가지 않고 옆으로만 다가간다
    if (TG.out < TOUCH + 0.0005) {                                  // 벽에 닿아 있으면 벽 안쪽으로는 가지 않고 벽을 따라 미끄러진다
      const d = sx * TG.wx + sy * TG.wy + sz * TG.wz; if (d < 0) { sx -= d * TG.wx; sy -= d * TG.wy; sz -= d * TG.wz; }
      if (TG.out < TOUCH - 0.0001) { const o = TOUCH - TG.out; sx += TG.wx * o; sy += TG.wy * o; sz += TG.wz * o; }
    }
    h.fix.x += sx; h.fix.y += sy; h.fix.z += sz;
    if (TG.low < FELT - 0.00005) h.fix.y += FELT - TG.low;
    const fl = h.fix.length(); if (fl > 0.03) h.fix.multiplyScalar(0.03 / fl);
  }
  /* 네 손가락: 첫 관절을 굽혀 손가락 어디든 바닥(펠트·카드 등·들린 면)에 닿을 때까지 내리고, 끝마디가 아직 떠 있으면 둘째·셋째 관절을 더 굽혀 감싼다 */
  for (let f = 0; f < 4; f++) {
    const a = f * 4, b0 = 1 + f * 3;
    let fc = face, low = fingerDrop(h.ang, f, fc);
    if (low === -2 && fc >= 0) { fc = -1; low = fingerDrop(h.ang, f, fc); }        // 손이 아직 열리는 중(카드 등 위에 남아 있다): 그동안은 평소처럼 카드 등에 얹어 둔다
    if (low === -1) { h.ang[a] = Math.min(1.35, FCURL[a] + HOVER); continue; }      // 닿을 데가 없는 손가락(천막의 지붕)은 자연스럽게 굽힌 채 떠 있다
    if (low === -2) continue;
    if (clearance(h.ang, b0 + 2, b0 + 2, false, fc) > 0.0012) {
      let k0 = 0, k1 = WRAP;
      for (let it = 0; it < 6; it++) {
        const mid = (k0 + k1) / 2; h.ang[a + 1] = FCURL[a + 1] + mid; h.ang[a + 2] = FCURL[a + 2] + mid * 0.7;
        if (clearance(h.ang, b0 + 1, b0 + 2, false, fc) > 0) k0 = mid; else k1 = mid;
      }
      h.ang[a + 1] = FCURL[a + 1] + k0; h.ang[a + 2] = FCURL[a + 2] + k0 * 0.7;
    }
    /* 휜 카드 곁에서는 꼭짓점 사이로 들린 변이 파고들 수 있다: 촘촘히 한 번 더 재서 그만큼 손가락을 든다 */
    if (CB[0] || CB[1]) for (let it = 0; it < 2; it++) {
      const cl = clearance(h.ang, b0, b0 + 2, true, fc); if (cl >= 0) break;
      h.ang[a] = Math.max(FCURL[a] - FREE, h.ang[a] + cl / 0.05 - 0.01);
    }
  }
  /* 관절각은 한 프레임에 조금씩만 변한다(풀이가 다른 가지로 넘어가도 손가락이 튀지 않게). 처음 한 번은 그대로 */
  if (h.fresh) { h.fresh = false; h.out.set(h.ang); }
  else { const m = Math.min(40, dt); for (let i = 0; i < 21; i++) { const d = h.ang[i] - h.out[i], up = (i < 16 ? 0.03 : 0.016) * m, dn = (i < 16 ? 0.012 : 0.016) * m; h.out[i] += d > up ? up : d < -dn ? -dn : d; } }      // 손가락은 내려앉기는 빠르게, 들리기는 천천히(한 프레임짜리 튐을 지운다)
  /* 늦춘 손이 카드를 파고들면 그 손가락만은 늦추지 않는다(물체끼리는 어떤 순간에도 겹치지 않는다): 네 손가락은 풀이 쪽으로 필요한 만큼, 엄지는 파고든 쪽 반대로 민다 */
  for (let f = 0; f < 4; f++) {
    const a = f * 4, b0 = 1 + f * 3;
    if (clearance(h.out, b0, b0 + 2, true, -1) >= -0.0002) continue;
    if (clearance(h.out, b0, b0 + 2, true, face) >= -0.0002) continue;
    for (let k = 0; k < 4; k++) h.out[a + k] = h.ang[a + k];
    for (let it = 0; it < 5; it++) { const cl = clearance(h.out, b0, b0 + 2, true, face); if (cl >= -0.0002) break; h.out[a] = Math.max(FCURL[a] - FREE - 0.35, h.out[a] + cl / 0.05 - 0.02); }
  }
  let sx = 0, sy = 0, sz = 0;                                       // 엄지만으로 못 비키면 손 전체가 비킨다
  for (let it = 0; it < 9; it++) {
    thumbGap(h, F, c.i, h.out, under, wall, wax, true);
    if (TG.gap >= -0.0002) break;
    if (it >= 5) { const g = TG.gap - 0.0002; sx += TG.x * g; sy += Math.max(0, TG.y * g); sz += TG.z * g; handMat(h, F, X0 + sx, Y + sy, Z + sz); continue; }
    const g = Math.max(-0.006, TG.gap - 0.0003);
    thumbTip(h.out, hv3).applyQuaternion(hq); hv2.set(hv3.x + TG.x * g, hv3.y + TG.y * g, hv3.z + TG.z * g).applyQuaternion(hq2);
    thumbIK(h.out, hv2.x, hv2.y, hv2.z, 6);
  }
  /* 그렇게 늦춘 손 모양이 펠트 밑으로 내려가 있으면 그만큼 손을 든다(어떤 경우에도 펠트를 파고들지 않게) */
  let Yf = Y + sy;
  { const n = People.handProbe(1, h.out, 1, 15, PB, false), e = HM.elements; let low = 1e9;
    for (let i = 0, o = 0; i < n; i++, o += 3) { const y = e[1] * PB[o] + e[5] * PB[o + 1] + e[9] * PB[o + 2] + e[13]; if (y < low) low = y; }
    if (low < FELT) Yf += FELT - low; }
  const Xf = X + sx * h.sg, Zf = Z + sz;
  /* 놓고 빠져나오는 중: 엄지가 들린 면 밑에서 다 나왔으면 카드를 놓아 준다(그때 튕겨 내려간다) */
  if (letting) {
    if (!clear && mode === 0) { thumbGap(h, F, c.i, h.out, 1, 0, 0); clear = TG.gap > -0.0004; }
    if (clear) { c.hold = false; h.rel = null; }
  }
  /* 자리 틀 → 월드. 왼손은 거울상 */
  h.pos.set(F.c.x + F.rx * Xf + F.fx * Zf, TOP + Yf, F.c.z + F.rz * Xf + F.fz * Zf);
  if (h.sg < 0) hq.set(hq.x, -hq.y, -hq.z, hq.w);
  h.quat.setFromAxisAngle(AY, F.h).multiply(hq);
  /* 들어올 때: 쉬던 자세에서 이 자세로 */
  if (h.e < 1) {
    h.e = Math.min(1, h.e + dt / 430);
    const e = h.e * h.e * h.e * (10 + h.e * (-15 + 6 * h.e));
    h.pos.lerpVectors(h.p0, h.pos, e); h.pos.y += h.arc * Math.sin(Math.PI * e);
    h.quat.copy(hq.copy(h.q0).slerp(h.quat, e));
    for (let i = 0; i < 21; i++) angP[i] = h.a0[i] + (h.out[i] - h.a0[i]) * e;
    me.track(h.key, h.pos, h.quat); me.fingers(h.key, angP);
  } else { me.track(h.key, h.pos, h.quat); me.fingers(h.key, h.out); }
}
let dtNow = 16;
/* 눈에서 보는 카드의 점들(두 장의 가운데와 바깥쪽) */
const SIGHT = [-1, -0.45, 0.45, 1].map(() => new T.Vector3());
function sightTo(F) {
  const w = (landscape ? H : W) + GAP / 2;
  [-0.95, -0.45, 0.45, 0.95].forEach((u, i) => SIGHT[i].set(F.c.x + F.rx * u * w, TOP + 0.012, F.c.z + F.rz * u * w)); return SIGHT;
}
function stepHands(dt) {
  const me = selfFig(); if (!me) return;
  const F = frame0();
  if (!glim) me.follow(eyePos); me.elbow('L', ELBOW); me.elbow('R', ELBOW);
  assignHands();
  for (let k = 0; k < cards.length; k++) { const m = cards[k].mesh; m.updateMatrixWorld(); CINV[k].copy(m.matrixWorld).invert(); CB[k] = Cards.getBend(m); }
  stepHand(HL, me, F, dt, !!HR.c && !HL.c); stepHand(HR, me, F, dt, !!HL.c && !HR.c);
  if (!glim) People.veil(eyePos, sightTo(F));
  me.update(dtNow, performance.now());                                       // 정한 손을 이 프레임에 바로 그린다
}
function hands(on) {
  const me = selfFig(); if (!me) return;
  if (on) {
    for (const h of [HL, HR]) {
      h.on = false; h.fresh = true; h.e = P3D.reduced ? 1 : 0; h.c = null; h.rel = null; h.was = null; h.glide = 1; h.ret = 0; h.lift = 0; h.open = 0; h.fk = 1; h.fix.set(0, 0, 0); h.fixS.set(0, 0, 0); h.res.set(0, 0, 0); h.ctx = -1;
      me.wrist(h.key, h.p0, h.q0); h.a0.set(me.fingerAngles(h.key));
      const F = frame0(), u = h.sg * ((landscape ? H : W) + GAP / 2 + 0.02); h.arc = Math.max(0.02, me.over && me.over(h.key, v3.set(F.c.x + F.rx * u, TOP + 0.03, F.c.z + F.rz * u)) || 0);      // 쉬던 손과 카드 사이에 내 칩이 서 있으면 그 위로 넘어온다
    }
  } else {
    HL.c = HR.c = null; HL.rel = HR.rel = null; HL.on = HR.on = false; People.veil(null);
    me.elbow('L'); me.elbow('R'); me.follow(null); me.rest('L', 460); me.rest('R', 460);
  }
}

/* 힐끗 보던 것을 그대로 숙여서 본다 */
function closer() { glim = false; lean(); }
function lean() {
  showUI(true); measure();
  View.lock(true); applyPose(620);
  canvas.style.cursor = 'default';
  if (Squeeze.onChange) Squeeze.onChange(true);
}
async function doEnter(soft) {
  if (active || !Squeeze.available()) return;
  const me = Game.players[0], g = ++gen;
  active = true; glim = !!soft; ready = false; landscape = false; quick = false; drag = null; twist = null; hudH = -1; hudT = 0;
  cards = me.meshes.map((mesh, i) => ({ mesh, i, mode: 'idle', ang: 0, vel: 0, ell: L0, ox: 0, oy: 0, nx: 0, ny: 1, peak: 0, exposed: 0, index: false, hx: 0, hy: 0, px: 0, py: 0, dbg: { cos: 0, rank: 0, suit: 0, wide: 0 } }));
  for (const c of cards) { P3D.killTweens(c.mesh); if (c.mesh.parent !== P3D.scene) P3D.scene.attach(c.mesh); Cards.setBend(c.mesh, null); if (!glim) Cards.setGlow(c.mesh, GLOW); }
  roomShift();
  if (!glim) lean();
  hands(true);
  if (glim) await P3D.sleep(330);                // 손이 카드 곁에 닿은 다음에 벌려 놓는다(숙일 때는 시점이 함께 움직여 티가 나지 않는다)
  if (gen !== g) return;
  Sfx.play('cardSlide', { vol: glim ? 0.3 : 0.5 });
  /* 고해상도 앞면은 몸을 숙이는 동안 한 장씩 준비(한 프레임에 몰리지 않게) */
  P3D.sleep(90).then(() => { if (gen === g && cards[0]) Cards.setDetail(cards[0].mesh, true); });
  P3D.sleep(180).then(() => { if (gen === g && cards[1]) Cards.setDetail(cards[1].mesh, true); });
  await Promise.all(cards.map(c => tween(c.mesh, slot(c.i), glim ? 180 : 340, { arc: glim ? 0.0015 : 0.004 })));
  if (gen === g) { ready = true; adopt(); }
}
async function glance(ms) {
  if (active || intent || exiting || !Squeeze.available() || !settled() || View.overridden || !selfFig()) return false;
  const t = doEnter(true), g = gen; await t;
  if (gen !== g || !ready) return true;
  if (glim) setQuick(true);
  await P3D.sleep(230 + ms);
  if (gen !== g || !glim) return true;           // 그사이 행동했거나 숙여서 보기 시작했다
  setQuick(false); await P3D.sleep(150);
  if (gen === g && glim) await Squeeze.exit();
  return true;
}

const Squeeze = window.Squeeze = {
  get active() { return active && !glim; },
  get hands() { return active; },
  get landscape() { return landscape; },
  get quickOn() { return quick; },
  onPeek: null, onChange: null,
  init() {
    P3D.onFrame(update);
    addEventListener('keydown', onKey);
    /* 누름은 창에서 먼저(capture) 받는다: 내 카드를 누른 것이면 View 가 고개 돌리기를 시작하기 전에 잠가야 한다. 전파는 막지 않는다 */
    addEventListener('pointerdown', onDown, true);
    canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onLost);
    addEventListener('blur', onBlur); addEventListener('resize', onResize);
  },
  available() {
    const me = window.Game && Game.players[0];
    return !!(me && me.inHand && !me.folded && me.meshes.length === 2 && me.meshes[0] && me.meshes[1] && !Game.revealed);
  },
  enter() { if (glim && active) { closer(); return Promise.resolve(); } return request(); },
  glance,
  exit() {
    if (intent) cancelIntent();
    if (!active) return exiting || Promise.resolve();
    const soft = glim;
    ++gen; active = glim = false; ready = false; quick = false; wantQuick = false; twist = null; drag = null;
    for (const p of ptrs.values()) p.role = 'idle';             // 아직 닿아 있는 손가락은 떼어질 때까지 아무 일도 하지 않는다
    canvas.style.cursor = ''; hoverOn = false;
    if (ui) { ui.root.hidden = true; document.body.classList.remove('sqz-on'); }
    const list = cards, me = window.Game && Game.players[0]; cards = [];
    let bent = false;
    for (const c of list) {
      if (c.ang > 0.05) bent = true;
      if (!c.mesh.userData.disposed) { Cards.setBend(c.mesh, null); Cards.setGlow(c.mesh, 0); }
    }
    Sfx.play(bent ? 'cardSnap' : 'cardSlide', { vol: 0.6 });
    if (!soft) { View.lock(false); View.release(450); if (window.Scene3D && Scene3D.setFocus) Scene3D.setFocus(null); }
    hands(false);
    if (!soft && Squeeze.onChange) Squeeze.onChange(false);
    const jobs = list.map(c => {
      if (c.mesh.userData.disposed || !c.mesh.parent || !me || me.meshes[c.i] !== c.mesh) return null;
      P3D.killTweens(c.mesh);
      return tween(c.mesh, Object.assign({ rz: 0, s: 1 }, P3D.holePose(0, c.i)), 300, { arc: 0.004 });
    });
    const p = exiting = Promise.all(jobs).then(() => { if (exiting === p) exiting = null; });
    return p;
  },
  toggle() {
    const now = performance.now(); if (now - keyT < 60) return exiting || Promise.resolve();     // 같은 S 키를 이 파일이 이미 받았다
    callT = now;
    return active && !glim ? Squeeze.exit() : Squeeze.enter();
  },
  quick(on) { setQuick(on === undefined ? !quick : on); },
  async turn(on) {
    on = on === undefined ? !landscape : !!on;
    if (!active || !ready || on === landscape) return;
    const g = gen;
    ready = false; endDrag(); setQuick(false);
    for (const c of cards) { c.mode = 'idle'; c.ang = 0; c.vel = 0; push(c); }
    landscape = on; roomShift(null, true); syncUI();
    Sfx.play('cardSlide', { vol: 0.5 });
    applyPose(380);
    await Promise.all(cards.map(c => { P3D.killTweens(c.mesh); return tween(c.mesh, slot(c.i), 300, { arc: 0.006 }); }));
    if (gen === g && active) ready = true;
  },
  state() { return cards.map(c => ({ angle: c.ang, exposed: c.exposed, index: c.index, peeked: !!c.mesh.userData.sqPeeked, mode: c.mode, read: Object.assign({}, c.dbg) })); },
  _dbg: { inset, hump, set land(v) { landscape = v; }, set elbow(v) { ELBOW = v; }, trial(list, stay) { roomShift(list, stay); }, get spot() { return [shiftX, shiftF, turnA, roomR, roomShift.left]; }, TENT, FCURL, TH_KEY, TH_UP, HL, HR, CAM, repose: () => applyPose(1),
    io: () => ({ roles: [...ptrs.values()].map(p => p.role), drag: drag ? drag.c.i : -1, intent: !!intent, ready, quick, landscape, hint: !!ui && !ui.root.hidden && !ui.hint.hidden }) },
  /* 다 숙였을 때 두 장이 차지하는 화면 네모(들린 변의 숫자까지)와 돌리기 단추의 네모(turn). 이름표가 비켜나는 데 쓴다 */
  box() {
    const F = frame0(), w = (landscape ? H : W) + GAP / 2, l = (landscape ? W : H) / 2, b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, turn: ui && ui.box };
    for (let i = 0; i < 8; i++) {
      const u = i & 1 ? w : -w, v = i & 2 ? l : -l;
      v1.set(F.c.x + F.rx * u + F.fx * v, TOP + (i & 4 ? 0.03 : 0), F.c.z + F.rz * u + F.fz * v).project(ghost);
      const x = (v1.x + 1) / 2 * innerWidth, y = (1 - v1.y) / 2 * innerHeight;
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
    }
    return b;
  },
  handSpots() {
    const F = frame0(), w = (landscape ? H : W) + GAP / 2 + 0.045, y = TOP + 0.028;
    const at = k => new T.Vector3(F.c.x + F.rx * k * w + F.fx * 0.012, y, F.c.z + F.rz * k * w + F.fz * 0.012);
    return { L: at(-1), R: at(1), center: new T.Vector3(F.c.x, TOP, F.c.z), right: new T.Vector3(F.rx, 0, F.rz), toward: new T.Vector3(F.fx, 0, F.fz) };
  },
};
})();
