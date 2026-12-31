/* view.js — 1인칭 카메라.  전역: View
 *
 * 평소에는 자리에 앉아 드래그로 고개를 돌린다(자유 시점). 다른 모듈은 setPose 로 카메라를 잠시 빌릴 수 있다
 * (예: 카드를 쪼려고 몸을 숙일 때). 빌린 동안에는 드래그 시점이 멈춘다.
 *
 *   View.setPose({pos:Vector3, look:Vector3 | yaw,pitch, fov}, ms) → Promise   지정 자세로 부드럽게 이동
 *   View.release(ms) → Promise                                                 자유 시점으로 복귀
 *   View.seat()                     P3D.setSeats 로 내 의자가 바뀐 뒤에: 그 의자의 정면으로 다시 앉는다.  View.base = 정면의 월드 yaw
 *   View.lock(bool)                 드래그 시점 조작을 끄고 켠다 (다른 모듈이 캔버스 포인터를 직접 쓸 때)
 *   View.reset()                    정면 보기
 *   View.project(worldVec3[, out]) → {x, y, visible}   화면 픽셀 좌표. out 을 주면 그 객체에 써서 돌려준다(매 프레임용, 할당 없음)
 *   View.pick(clientX, clientY, objects, recursive) → THREE 교차 결과 | null
 *   View.ray(clientX, clientY) → THREE.Ray     (테이블 평면과의 교점 계산 등에 사용)
 *   View.free = {yaw, pitch, zoom}   자유 시점 상태(읽기/쓰기 가능)
 *   View.overridden → bool
 *   View.onTap(e) / View.onLook() / View.onResize(w, h)   끌지 않고 누름 / 처음 둘러봄 / 창 크기 바뀜 (다른 모듈이 설정)
 *
 *  추가(2라운드):
 *   View.sit                         앉아서 보는 눈 자리(의자의 눈 CAM_POS 보다 조금 앞·위. 보드가 잘 보이게 늘 이 높이에 있다)
 *   View.setInsets(topPx, bottomPx[, basePx, dxPx, headPx])  HUD 가 화면 위·아래를 가리는 높이. 앉은 기본 시선(pitch·fov)을 거기에 맞춘다:
 *                                    (basePx: 아래 HUD 가 평소 높이 basePx 에서 잠깐 bottomPx 로 커진 것일 때 — 시야는 평소대로 두고 고개만 숙여 내 카드를 그 위로 올린다)
 *                                    (dxPx: 장면을 왼쪽으로 이만큼 민다 — 좌우 조작부 사이의 빈 곳 가운데에 오게)
 *                                    (headPx: 세로 화면에서 딜러가 앞쪽 시야에 드는 자리면 딜러의 정수리가 이보다 위로 올라가지 않게 시야를 조금 넓힌다)
 *   View.dealerYaw                   정면에서 잰 딜러 쪽 각(rad, + = 오른쪽)
 *                                    내 카드·칩은 아래 HUD 바로 위에, 맞은편 사람들 머리 위(이름표 자리)는 topPx 아래에 온다.
 *                                    화면이 넓으면 양끝 사람까지, 세로로 긴 화면이면 딜러·보드·내 카드만 담는다(나머지는 끌어서 본다).
 *   View.frame → {pitch, fov}        지금 화면에 맞춘 기본 시선(읽기용).  View.DEF_PITCH 도 같은 pitch 를 돌려준다
 *   View.follow(worldVec3|null[, 바로])  자동 시선: 그 지점이 화면 밖에 있으면 가장자리에 걸칠 만큼만(많아야 8°) 천천히 고개를 돌린다. null = 제자리로.
 *                                    사용자가 직접 끌면 그때부터는 사용자의 시선이 우선한다(몇 초 뒤 다음 follow 부터 다시 따라감).
 *   View.autoFollow = true|false     자동 시선 사용 여부(설정). P3D.reduced 면 항상 꺼진다
 *   View.followMore = true|false     '따라가기': 화면 안에 있어도 가운데 쪽으로 조금 끌어 오고, 많아야 28°까지 정해진 빠르기로 천천히 따라간다.
 *                                    follow(null, true)(내 차례)면 바로 정면으로. 손으로 둘러본 뒤에는 그 시선 그대로 쉬다가 다음 차례부터 다시 따라간다.
 *   View.claim = fn(e) → {move(e), end(e|null)} | null    캔버스를 누를 때 먼저 묻는다: 객체를 돌려주면 그 끌기는 고개를 돌리지 않고 그쪽으로 간다(그냥 눌렀다 떼면 onTap 은 그대로 온다).
 *                                    도중에 손가락이 하나 더 닿거나 시점이 잠기거나 끊기면 end(null)
 *   View.offCenter() → bool          정면에서 벗어나 있는지('정면 보기' 단추 표시용)
 *   View.nudge(dYaw, dPitch)         키보드로 고개 돌리기
 *   View.angle(worldVec3) → rad      보는 방향에서 그 지점까지 옆으로 벌어진 각(왼쪽 −)      View.half() → 화면 반폭의 각
 *   View.side(worldVec3) → -1|0|1    그 지점이 시야의 왼쪽 밖 / 안 / 오른쪽 밖 (이름표를 화면 가장자리에 붙일 때. 카메라 뒤쪽도 판정)
 *   두 손가락을 벌리고 오므리면 확대·축소(터치).
 *
 *  추가(3라운드 — 가운데 보드를 읽기 좋게):
 *   View.lean(worldVec3|null, opt) → Promise   자리에 앉은 채로 그 지점 쪽으로 몸을 숙여(눈이 다가가고 시야가 좁아진다) 들여다본다. null = 제자리로.
 *        setPose 와 달리 시점을 "빌리는" 것이 아니다: View.overridden 은 false 그대로이고, 쪼기 같은 setPose 가 오면 그쪽이 우선하며 숙임은 풀린다.
 *        opt = { dist   눈이 그 지점 쪽으로(수평으로) 다가가는 거리 m (기본 0.14, 지점에서 0.42 m 안으로는 들어가지 않는다)
 *                rise   눈높이 변화 m (기본 −0.18·dist — 다가갈수록 조금 낮아진다)
 *                span   화면 가로에 꼭 담을 폭 m → 거기에 맞춰 시야각을 정한다.  fill  그 폭이 화면 가로에서 차지할 비율(기본 0.9)
 *                fov    시야각을 직접 지정(°).  span·fov 가 없으면 지금 시야에서 zoom(기본 5)° 만큼 좁힌다.  fovMin / fovMax  한계(°)
 *                near   겨누는 점을 그 지점에서 내 쪽으로 당기는 거리 m (내 카드가 함께 담기게)
 *                at     겨눈 점이 놓일 화면 세로 위치(NDC, 0 = 한가운데, +1 = 맨 위). HUD 를 뺀 빈 영역의 가운데를 game.js 가 계산해 준다
 *                keep   { p: Vector3, y: ndc, max: ndc } — 점 p 가 화면 y(ndc) 보다 아래로 내려가지 않게 더 숙인다(대상이 max 위로 올라가지 않는 한도에서)
 *                amp    0~1: 앉은 자세에서 이 비율만큼만 움직인다(자동 연출이 어지럽지 않게)
 *                ms     숙이는 데 걸리는 시간(기본 650)   hold  머무는 시간 ms — 지나면 저절로 돌아온다(0/생략 = lean(null) 이나 사용자의 조작이 올 때까지)
 *                fit    [Vector3…] 이 점들이 모두 담기는 가장 좁은 시야로: 가로 fitX(ndc, 기본 0.96), 세로 fitY [아래, 위](ndc). at·keep·span 은 쓰지 않고 amp 는 눈 자리에만 듣는다
 *                soft   true = 자동 연출용: 사용자가 방금(2.5초 안) 직접 둘러봤거나 정면에서 벗어나 있거나 끌고 있는 중이면 아무것도 하지 않는다 }
 *        사용자가 끌거나 휠·두 손가락으로 확대하면 숙임은 바로 풀린다(사용자의 시선이 언제나 우선). P3D.reduced 면 soft 는 무시되고, 나머지는 바로 바뀐다.
 *        시간은 P3D.speed 를 따른다. 반환 Promise 는 다 숙였을(또는 무시됐을) 때 resolve.
 *   View.leaning → bool             숙여 있는지(돌아오는 중이면 false)       View.leanK → 0~1  지금 숙인 정도
 *   View.onLean = fn(on)            숙임이 시작·끝날 때(사용자 조작·hold 만료·setPose 로 풀릴 때 포함)
 *   View.addTap(fn(e))              끌지 않고 눌렀다 뗀 것을 듣는 쪽을 하나 더 건다(View.onTap 자리는 squeeze.js 가 쓴다 — 서로 덮어쓰지 않게)
 *   View.hover = fn(clientX, clientY) | null   마우스가 캔버스 위에서 움직일 때(끌지 않는 동안, 프레임당 한 번). 커서 모양을 바꾸는 데 쓴다
 */
(function () {
'use strict';
const T = THREE, { camera, canvas, CAM_POS } = P3D;
/* 기본 시선을 정하는 두 기준 각(앉은 눈높이에서 본 올려본각, rad): 내 카드·칩의 내 쪽 끝 / 맞은편 사람들의 머리 위 */
const EYE_H = CAM_POS.y - P3D.TOP, D_LOW = CAM_POS.z - P3D.TB + 0.175, D_HIGH = CAM_POS.z + P3D.TB + 0.19; let A_LOW = 0, A_HIGH = 0, FRONT = 0;
/* 앉은 눈 자리: 의자의 눈(CAM_POS)에서 보드 쪽으로 fwd, 위로 up 만큼 — 늘 이만큼 테이블 위로 숙이고 있어 보드 카드가 덜 누워 보인다. 세로 화면일수록 많이,
 * 딜러 맞은편 가운데 자리(보드가 옆으로 반듯하게 보인다)는 딜러 얼굴까지 담기게 덜 */
const SIT = CAM_POS.clone(), UP = { fwd: 0.3, up: 0.55, head: 0.9, face: 0.14, low: 0.02, wide: 0.7 };      // face·low = 딜러 맞은편에 앉은 세로 화면: 위 보드 칸이 딜러 얼굴을 가리지 않게 머리 기준을 높이고 장면을 조금 내린다
function sit() {
  const W = smooth((innerWidth / innerHeight - 0.62) / 0.68), k = smooth(Math.abs(CAM_POS.x) / 0.5), w = 1 - (1 - UP.wide) * W, m = 0.6 + 0.4 * k, c = (1 - W) * (1 - k), f = UP.fwd * w * m, u = UP.up * w * m, d = Math.hypot(CAM_POS.x, CAM_POS.z) || 1; FRONT = c;
  SIT.set(CAM_POS.x * (1 - f / d), CAM_POS.y + u, CAM_POS.z * (1 - f / d)); P3D.seats[0].eye.copy(SIT);      // 딜러와 손님들이 '나' 를 볼 때는 의자의 눈이 아니라 화면의 눈을 본다(그래야 눈이 마주친다)
  A_LOW = -Math.atan2(EYE_H + u, D_LOW + UP.low * c - f); A_HIGH = Math.atan2(1.3615 + (UP.head + UP.face * c - 1.3615) * w * m - CAM_POS.y - u, D_HIGH - f);
}
const RAD = Math.PI / 180, TAU = Math.PI * 2;
/* 앉은 의자의 정면(월드 yaw). 이 파일 안의 yaw 는 모두 여기서 잰 각이고, 밖에서 주고받는 yaw(setPose)는 월드 각이다 */
let base = 0;
const rel = (dx, dz) => { const a = Math.atan2(dx, -dz) - base; return a - TAU * Math.round(a / TAU); };
const frame = { pitch: -0.22, fov: 62 };
const free = { yaw: 0, pitch: frame.pitch, zoom: 0 };
const cur = { pos: SIT.clone(), yaw: 0, pitch: frame.pitch, fov: 62, dx: 0 };
const insets = { top: 150, bottom: 84, base: 0, dx: 0, head: 0 };
const HEAD = { y: 1.4, z: -0.7 };                         // 앉은 딜러의 정수리(x = 0)
const TURN_MAX = 0.14, TURN_W = 1.8;                      // 자동 시선이 도는 한계(rad)와 빠르기(1/s)
const auto = { cur: 0, tg: 0, v: 0, on: false, hold: 0, aim: 0, front: false, live: true }, followAt = new T.Vector3();
/* '따라가기'(View.followMore): max 가장 많이 도는 각, pull 화면 안에 있는 사람을 가운데로 끌어 오는 비율, sp 고개가 도는 빠르기(rad/s)와 정면으로 돌아오는 빠르기, w 스프링, rest 손으로 둘러본 뒤 쉬는 시간 */
const MORE = { max: 0.5, pull: 0.35, sp: 0.3, home: 0.8, w: 2.6, wh: 4.2, rest: 4000 };
const pts = new Map();                                   // 터치 포인터(두 손가락 확대용)
let override = null, locked = false, tau = 45, drag = null, pinch = 0, lastManual = -1e9;
/* 숙임(lean): 자유 시점 위에 얹는 자세. k 가 0→1 로 가며 앉은 자세와 섞인다 */
const lean = { on: false, soft: false, k: 0, ms: 650, hold: 0, t: 0, pos: SIT.clone(), yaw: 0, pitch: 0, fov: 60, m: 1, a: { pos: SIT.clone(), yaw: 0, pitch: 0, fov: 60 } };
const taps = [], leanPos = new T.Vector3();
let hoverXY = null;
const ray = new T.Raycaster(), ndc = new T.Vector2(), tmp = new T.Vector3();
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/* 화면 크기와 HUD 높이에서 기본 pitch·fov 를 푼다.
 * 세로: tan(A_LOW − p)/t = nLo, tan(A_HIGH − p)/t = nHi (n = 화면 정규 좌표, t = tan(fov/2)) 를 p 에 대해 이분법으로.
 * 가로: 화면 비율에 따라 꼭 보여야 하는 반각(넓은 화면 = 양끝 사람 46°, 세로 화면 = 딜러·보드·내 칩 더미 21.5°)을 못 채우면 fov 를 넓힌다. */
const sol = { p: 0, t: 1 };
function solveFrame(w, h) {
  const asp = w / h, bottom = insets.base || insets.bottom;
  const nLo = Math.min(-0.25, 1 - 2 * (h - bottom - 10 + 5 * FRONT) / h);
  const nHi = Math.max(0.12, 1 - 2 * insets.top / h);
  let lo = A_LOW + 0.02, hi = A_HIGH - 0.02;
  for (let i = 0; i < 28; i++) {
    const p = (lo + hi) / 2;
    if (Math.tan(A_LOW - p) * nHi - Math.tan(A_HIGH - p) * nLo > 0) lo = p; else hi = p;     // p 가 커질수록 줄어드는 함수
  }
  let p = (lo + hi) / 2, t = Math.tan(A_HIGH - p) / nHi;
  const need = (21.5 + 24.5 * smooth((asp - 0.62) / 0.68)) * RAD;
  const tFit = clamp(Math.max(t, Math.tan(need) / asp), Math.tan(24 * RAD), Math.tan(46 * RAD));
  if (tFit !== t) { t = tFit; p = A_LOW - Math.atan(nLo * t); }       // fov 가 바뀌면 아래 기준(내 카드가 HUD 위)을 지킨다
  /* 세로 화면에서 딜러가 앞쪽 시야에 드는 자리: 정수리가 위 조작부에 가리거나 화면 밖으로 잘리면 그만큼(많아야 8%) 시야를 넓힌다.
   * 화면에서의 높이는 정면 방향으로 얼마나 앞에 있나(fw)로만 정해지므로 그 각을 A_HIGH 처럼 쓴다. 옆으로 벗어나 화면 밖인 자리는 따지지 않는다 */
  if (insets.head && asp < 0.8) {
    const hz = HEAD.z - SIT.z, fw = -SIT.x * Math.sin(base) - hz * Math.cos(base), sx = -SIT.x * Math.cos(base) + hz * Math.sin(base), A = Math.atan2(HEAD.y - SIT.y, fw), nT = 1 - 2 * insets.head / h;
    if (fw > 0.3 && Math.abs(sx) < 1.2 * asp * t * ((HEAD.y - SIT.y) * Math.sin(p) + fw * Math.cos(p)) && Math.tan(A - p) > nT * t) {
      for (lo = A_LOW + 0.02, hi = A - 0.02; hi - lo > 1e-5;) { const q = (lo + hi) / 2; if (Math.tan(A_LOW - q) * nT - Math.tan(A - q) * nLo > 0) lo = q; else hi = q; }
      t = Math.min(t * 1.08, Math.tan(A - lo) / nT, Math.tan(46 * RAD)); p = A_LOW - Math.atan(nLo * t);
    }
  }
  /* 조작부가 평소(base)보다 커져 있으면: 시야는 평소 그대로 두고 고개만 숙여 내 카드를 조작부 위로 올린다
   * (맞은편 사람들의 머리는 화면 위로 나가도 된다. 내 카드는 화면 한가운데 가까이까지 올라올 수 있다) */
  if (insets.base && insets.bottom > insets.base) p = Math.min(p, A_LOW - Math.atan(Math.min(-0.02, 1 - 2 * (h - insets.bottom - 10) / h) * t));
  const old = frame.pitch;
  frame.pitch = p; frame.fov = 2 * Math.atan(t) / RAD;
  free.pitch += p - old;                                              // 사용자가 돌려 둔 만큼은 유지
}
/* 장면을 통째로 왼쪽으로 dx px 민다(원근은 그대로): 가로로 눕힌 휴대폰에서 내 칩이 오른쪽 단추 밑에 들지 않게 */
function shift() { if (cur.dx) camera.setViewOffset(innerWidth, innerHeight, cur.dx, 0, innerWidth, innerHeight); else if (camera.view) camera.clearViewOffset(); }
function resize() {
  const w = innerWidth, h = innerHeight;
  P3D.renderer.setSize(w, h, false);
  camera.aspect = w / h; sit(); shift();
  solveFrame(w, h);
  camera.updateProjectionMatrix();
  if (View.onResize) View.onResize(w, h);
}
function normPose(p) {
  const o = { pos: p.pos ? p.pos.clone() : SIT.clone(), yaw: (p.yaw === undefined ? base : p.yaw) - base, pitch: p.pitch === undefined ? frame.pitch : p.pitch, fov: p.fov || frame.fov };
  if (p.look) { const d = tmp.subVectors(p.look, o.pos); o.yaw = rel(d.x, d.z); o.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); }
  return o;
}
const freeFov = () => clamp(frame.fov - free.zoom, 18, 100);
function update(dt, now) {
  /* 자동 시선: 대상이 화면 밖에 있을 때만, 가장자리에 걸칠 만큼만, 많아야 TURN_MAX 까지 천천히 돌린다(어지럽지 않게).
   * 대상이 없어져도 잠깐 그대로 있다가 돌아온다 — 차례가 바뀔 때마다 왔다 갔다 하지 않는다 */
  const more = !!View.followMore, may = View.autoFollow && !P3D.reduced && !(drag && !drag.own) && (more ? auto.live : now - lastManual > 2500);
  if (!may) auto.tg = 0;
  else if (auto.on) {
    const want = rel(followAt.x - SIT.x, followAt.z - SIT.z) - free.yaw, half = Math.atan(Math.tan(freeFov() * RAD / 2) * camera.aspect) * 0.94, far = Math.abs(want);
    auto.hold = 1400;
    if (more) { const t = Math.sign(want) * Math.min(MORE.max, Math.max(far * MORE.pull, far - half * 0.72)); if (Math.abs(t - auto.tg) > 0.03) auto.tg = t; }
    else if (Math.abs(want - auto.tg) > half) auto.tg = clamp(want - Math.sign(want) * half, -TURN_MAX, TURN_MAX);
  } else if (auto.hold > 0) auto.hold -= dt; else auto.tg = 0;
  const h = Math.min(dt, 50) / 1000, W = more ? auto.front ? MORE.wh : MORE.w : TURN_W;                                   // 끝을 부드럽게 물고 출발·정지하는 스프링(임계 감쇠)
  auto.aim = more ? auto.aim + clamp(auto.tg - auto.aim, -(auto.front ? MORE.home : MORE.sp) * h, (auto.front ? MORE.home : MORE.sp) * h) : auto.tg;      // 따라가기: 멀리 있는 사람 차례가 되어도 정해진 빠르기를 넘지 않는다
  auto.v += (W * W * (auto.aim - auto.cur) - 2 * W * auto.v) * h; auto.cur += auto.v * h;
  if (Math.abs(auto.cur) < 1e-4 && Math.abs(auto.v) < 1e-4 && !auto.tg) auto.cur = auto.v = auto.aim = 0;

  /* 숙임: 정해진 시간에 걸쳐 들어가고 나온다. hold 가 있으면 다 숙인 뒤 그만큼 머물다 저절로 돌아온다 */
  if (lean.on && lean.hold > 0 && lean.k >= 1) { lean.t += dt; if (lean.t >= lean.hold * P3D.speed) endLean(500); }
  const lt = lean.on && !override ? 1 : 0;
  if (lean.k !== lt) {
    const st = P3D.reduced ? 1 : dt / Math.max(1, lean.ms * P3D.speed);
    lean.k = lt > lean.k ? Math.min(1, lean.k + st) : Math.max(0, lean.k - st);
  }

  if (lean.m < 1) lean.m = P3D.reduced ? 1 : Math.min(1, lean.m + dt / Math.max(1, lean.ms * P3D.speed));      // 숙인 채 다른 곳으로 눈을 옮기는 중

  let k = P3D.reduced ? 1 : 1 - Math.exp(-dt / Math.max(1, tau * (override || tau > 60 ? P3D.speed : 1)));
  if (override) {
    cur.pos.lerp(override.pos, k);
    cur.yaw += (override.yaw - cur.yaw) * k; cur.pitch += (override.pitch - cur.pitch) * k; cur.fov += (override.fov - cur.fov) * k;
  } else if (lean.k > 0) {
    const e = smooth(lean.k), yaw = free.yaw + auto.cur, fov = freeFov();
    const w = smooth(lean.m), A = lean.a, ly = A.yaw + (lean.yaw - A.yaw) * w, lp = A.pitch + (lean.pitch - A.pitch) * w, lf = A.fov + (lean.fov - A.fov) * w;
    cur.pos.lerp(leanPos.copy(A.pos).lerp(lean.pos, w).sub(SIT).multiplyScalar(e).add(SIT), k);
    cur.yaw += (yaw + (ly - yaw) * e - cur.yaw) * k; cur.pitch += (free.pitch + (lp - free.pitch) * e - cur.pitch) * k;
    cur.fov += (fov + (lf - fov) * e - cur.fov) * k;
  } else {
    cur.pos.lerp(SIT, k);
    cur.yaw += (free.yaw + auto.cur - cur.yaw) * k; cur.pitch += (free.pitch - cur.pitch) * k; cur.fov += (freeFov() - cur.fov) * k;
  }
  const dx = window.Lounge && Lounge.here ? 0 : insets.dx;      // 라운지에서는 밀지 않는다
  if (cur.dx !== dx) { cur.dx = Math.abs(dx - cur.dx) < 0.3 || P3D.reduced ? dx : cur.dx + (dx - cur.dx) * (1 - Math.exp(-dt / 140)); shift(); }
  camera.position.copy(cur.pos);
  camera.rotation.set(cur.pitch, -cur.yaw - base, 0);
  if (Math.abs(camera.fov - cur.fov) > 0.01) { camera.fov = cur.fov; camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld();                    // project()·ray() 가 이번 프레임의 자세를 쓰게(그리기 전에 이름표·눌림 판정이 먼저 돈다)
  if (hoverXY && View.hover) { const h = hoverXY; hoverXY = null; View.hover(h.x, h.y); }
}
/* 사용자가 직접 시선을 움직였다: 자동으로 돌아가 있던 만큼을 사용자 시선에 합쳐(튀지 않게) 자동 시선을 잠시 쉰다 */
function manual() {
  free.yaw = clamp(free.yaw + auto.cur, -1.9, 1.9); auto.cur = auto.aim = 0; auto.tg = 0; auto.v = 0; auto.live = false;
  lastManual = performance.now();
}
function endLean(ms) {
  if (!lean.on) return;
  lean.on = false; lean.ms = ms || 450;
  if (View.onLean) View.onLean(false);
}
function pinchDist() {
  let a = null, d = 0;
  for (const p of pts.values()) { if (!a) a = p; else d = Math.hypot(p.x - a.x, p.y - a.y); }
  return d;
}

function disown() { if (drag && drag.own) { const o = drag.own; drag.own = null; o.end(null); } }

const View = window.View = {
  free, cur, frame, insets, sit: SIT, _up(o) { Object.assign(UP, o); resize(); View.seat(); },
  autoFollow: true,
  get DEF_PITCH() { return frame.pitch; },
  get overridden() { return !!override; },
  init() {
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) { disown(); pinch = pinchDist(); drag = null; canvas.classList.remove('dragging'); return; }
      }
      if (locked || override) return;
      drag = { x: e.clientX, y: e.clientY, moved: 0, own: View.claim && View.claim(e) || null };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      if (!drag.own) canvas.classList.add('dragging');
    });
    canvas.addEventListener('pointermove', e => {
      const pt = pts.get(e.pointerId);
      if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
      if (pinch && pts.size === 2) {
        if (locked || override) return;
        const d = pinchDist();
        free.zoom = clamp(free.zoom + (d - pinch) * 0.12, -8, 30); pinch = d; lastManual = performance.now(); endLean(350);
        return;
      }
      if (!drag && e.pointerType === 'mouse' && View.hover) { if (hoverXY) { hoverXY.x = e.clientX; hoverXY.y = e.clientY; } else hoverXY = { x: e.clientX, y: e.clientY }; }
      if (!drag || locked || override) return;
      /* 확대해 있을수록(시야가 좁을수록) 같은 거리를 끌어도 덜 돌아가야 손가락을 따라오는 느낌이 난다 */
      const k = 0.0042 * clamp(cur.fov / 62, 0.4, 1.25), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.own) { drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; drag.own.move(e); return; }      // 다른 모듈이 맡은 끌기(내 칩을 튕기는 손가락): 고개는 가만히 있는다
      if (!drag.moved && (dx || dy)) manual();
      drag.moved += Math.abs(dx) + Math.abs(dy);
      free.yaw = clamp(free.yaw + dx * k, -1.9, 1.9);
      /* 시선은 좌우로만 돌린다(위아래는 고정 — 시점 다루기가 쉬워진다) */
      drag.x = e.clientX; drag.y = e.clientY; lastManual = performance.now();
      if (drag.moved > 6) { endLean(350); if (View.onLook) View.onLook(); }
    });
    const end = e => {
      const wasPinch = pinch > 0;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
      if (drag && drag.own) { const o = drag.own; drag.own = null; o.end(e.type === 'pointerup' ? e : null); }
      if (drag && drag.moved < 6 && !wasPinch && e.type === 'pointerup') {                                   // 끌지 않고 눌렀다 뗌
        if (View.onTap) View.onTap(e);
        for (let i = 0; i < taps.length; i++) taps[i](e);
      }
      drag = null; canvas.classList.remove('dragging');
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      if (!override && !locked) { free.zoom = clamp(free.zoom - e.deltaY * 0.02, -8, 30); lastManual = performance.now(); endLean(350); }
    }, { passive: false });
    addEventListener('resize', resize);
    resize();
    free.pitch = cur.pitch = frame.pitch;
    camera.fov = cur.fov = frame.fov; camera.updateProjectionMatrix();
    P3D.onFrame(update);
    update(1000, 0);
  },
  /* 앉은 의자가 바뀌었다(P3D.setSeats 뒤에 부른다): 정면은 몸이 향한 쪽과 보드 쪽의 사이 — 내 카드와 보드가 함께 보인다 */
  seat() {
    sit(); const s = P3D.seats[0], h = Math.atan2(-s.chair.x, s.chair.z), c = Math.atan2(-CAM_POS.x, CAM_POS.z + 0.03);
    let d = c - h; d -= TAU * Math.round(d / TAU); base = s.place ? h + d * 0.6 : 0; solveFrame(innerWidth, innerHeight);
    override = null; lean.on = false; lean.k = 0; auto.cur = auto.tg = auto.v = auto.aim = 0; free.yaw = cur.yaw = 0; free.zoom = 0; free.pitch = cur.pitch = frame.pitch; cur.pos.copy(SIT); lastManual = -1e9;
  },
  get base() { return base; },
  get dealerYaw() { return rel(-SIT.x, HEAD.z - SIT.z); },
  setPose(pose, ms) { endLean(300); override = normPose(pose); tau = Math.max(20, (ms || 400) / 4); return P3D.sleep(ms || 400); },
  release(ms) { override = null; cur.yaw -= TAU * Math.round((cur.yaw - free.yaw) / TAU); tau = Math.max(20, (ms || 400) / 4); return P3D.sleep(ms || 400).then(() => { if (!override) tau = 45; }); },
  lock(b) { locked = !!b; if (b) { disown(); drag = null; pinch = 0; canvas.classList.remove('dragging'); } },
  reset() { free.yaw = 0; free.pitch = frame.pitch; free.zoom = 0; auto.cur = auto.tg = auto.v = auto.aim = 0; lastManual = -1e9; endLean(450); },
  get leaning() { return lean.on; },
  get leanK() { return lean.k; },
  lean(target, opt) {
    opt = opt || {};
    if (!target) { const ms = opt.ms || 450; endLean(ms); return P3D.sleep(ms); }
    if (override || locked) return Promise.resolve();
    if (opt.soft && (P3D.reduced || drag || pinch || performance.now() - lastManual < 2500 || View.offCenter())) return Promise.resolve();
    const dx = target.x - SIT.x, dz = target.z - SIT.z, hd = Math.hypot(dx, dz) || 1;
    if (lean.k > 0.02) {                                 // 이미 숙여 있으면 지금 보는 곳에서 새 곳으로 미끄러지듯 옮긴다
      const w = smooth(lean.m), A = lean.a;
      A.pos.lerp(lean.pos, w); A.yaw += (lean.yaw - A.yaw) * w; A.pitch += (lean.pitch - A.pitch) * w; A.fov += (lean.fov - A.fov) * w; lean.m = 0;
    } else lean.m = 1;
    const dist = clamp(opt.dist === undefined ? 0.14 : opt.dist, 0, Math.max(0, hd - 0.42));
    lean.pos.set(SIT.x + dx / hd * dist, SIT.y + (opt.rise === undefined ? -0.18 * dist : opt.rise), SIT.z + dz / hd * dist);
    const near = opt.near || 0, ax = target.x - dx / hd * near, az = target.z - dz / hd * near;
    const ex = ax - lean.pos.x, ey = target.y - lean.pos.y, ez = az - lean.pos.z, d = Math.hypot(ex, ey, ez);
    let fov = opt.fov;
    if (!fov) fov = opt.span ? 2 * Math.atan(opt.span / 2 / d / (camera.aspect * (opt.fill || 0.9))) / RAD : freeFov() - (opt.zoom === undefined ? 5 : opt.zoom);
    lean.fov = clamp(fov, opt.fovMin || 26, opt.fovMax || 96);
    lean.yaw = rel(ex, ez);
    const tl = Math.tan(lean.fov * RAD / 2), eh = Math.hypot(ex, ez) || 1, at = Math.atan2(ey, eh);
    let pitch = at - Math.atan((opt.at || 0) * tl);
    if (opt.keep) {                                    // 꼭 보여야 하는 점(내 카드의 내 쪽 끝 등)이 keep.y 아래로 내려가지 않게 더 숙인다. 대신 대상이 keep.max 위로 올라가지는 않게
      const k = opt.keep, kx = k.p.x - lean.pos.x, kz = k.p.z - lean.pos.z;
      pitch = Math.min(pitch, Math.atan2(k.p.y - lean.pos.y, (kx * ex + kz * ez) / eh) - Math.atan(k.y * tl));
      if (k.max !== undefined) pitch = Math.max(pitch, at - Math.atan(k.max * tl));
    }
    lean.pitch = pitch;
    if (opt.amp !== undefined) {                       // 자동 연출은 앉은 자세에서 이 비율만큼만 움직인다
      const m = opt.amp, y0 = free.yaw + auto.cur;
      lean.pos.sub(SIT).multiplyScalar(m).add(SIT); if (!opt.fit) lean.yaw = y0 + (lean.yaw - y0) * m; lean.pitch = free.pitch + (pitch - free.pitch) * m; lean.fov = freeFov() + (lean.fov - freeFov()) * m;
    }
    if (opt.fit) {                                     // 모든 점이 가로는 fitX, 세로는 fitY 안에 드는 가장 좁은 시야. 세로로 남으면 그 가운데에 놓는다
      const P = lean.pos, Y = lean.yaw + base, s = Math.sin(Y), c = Math.cos(Y), lim = f => Math.tan(f * RAD / 2), [y0, y1] = opt.fitY || [-0.9, 0.9], L = opt.fit.map(q => { const x = q.x - P.x, z = q.z - P.z; return { r: Math.abs(x * c + z * s), f: x * s - z * c, y: q.y - P.y }; });
      let hi = -9, lo = 9, tv = lim(opt.fovMin || 26), p = 0, t = tv; for (const q of L) { const a = Math.atan2(q.y, q.f); hi = Math.max(hi, a); lo = Math.min(lo, a); }
      for (let a = tv, b = lim(140), i = 0; i < 24; i++) { tv = (a + b) / 2; if (Math.atan(y1 * tv) - Math.atan(y0 * tv) < hi - lo) a = tv; else b = tv; }
      p = (hi + lo) / 2;
      for (let i = 0; i < 5; i++) {
        let th = 0; for (const q of L) th = Math.max(th, q.r / Math.max(0.1, q.f * Math.cos(p) + q.y * Math.sin(p)));
        t = clamp(Math.max(tv, th / camera.aspect / (opt.fitX || 0.96)), lim(opt.fovMin || 26), lim(opt.fovMax || 96)); p = (hi - Math.atan(y1 * t) + lo - Math.atan(y0 * t)) / 2;
      }
      lean.fov = 2 * Math.atan(t) / RAD; lean.pitch = p;
    }
    lean.ms = opt.ms || 650; lean.hold = opt.hold || 0; lean.t = 0; lean.soft = !!opt.soft;
    const was = lean.on; lean.on = true;
    if (!was && View.onLean) View.onLean(true);
    return P3D.reduced ? Promise.resolve() : P3D.sleep(lean.ms);
  },
  addTap(fn) { if (taps.indexOf(fn) < 0) taps.push(fn); },
  setInsets(top, bottom, base, dx, head) {
    top = Math.round(top); bottom = Math.round(bottom); base = Math.round(base || 0); dx = Math.round(dx || 0); head = Math.round(head || 0);
    insets.dx = dx;                                      // 옮기는 것은 update 가 천천히
    if (top === insets.top && bottom === insets.bottom && base === insets.base && head === insets.head) return;
    insets.top = top; insets.bottom = bottom; insets.base = base; insets.head = head;
    solveFrame(innerWidth, innerHeight);
  },
  follow(v, soon) {
    /* 따라가기: 손으로 돌려 둔 시선은 쉬는 시간이 지난 뒤 다음 차례가 오면 이어받는다(그 자리에서부터 천천히 돌아오므로 튀지 않는다) */
    if (View.followMore && !drag && !auto.live && performance.now() - lastManual > MORE.rest && (v || soon)) { auto.live = true; auto.cur += free.yaw; auto.aim = auto.cur; free.yaw = 0; }
    auto.on = !!v; auto.front = !v && !!soon; if (v) followAt.copy(v); else if (soon) auto.hold = 0;
  },
  offCenter() { return Math.abs(free.yaw) > 0.1 || Math.abs(free.pitch - frame.pitch) > 0.08 || Math.abs(free.zoom) > 1.5 || (lean.on && !lean.soft && !lean.hold); },
  nudge(dyaw, dpitch) {
    if (locked || override) return;
    manual();
    free.yaw = clamp(free.yaw + (dyaw || 0), -1.9, 1.9);
    /* 위아래 고정 */
    if (View.onLook) View.onLook();
  },
  angle(v) { const a = rel(v.x - camera.position.x, v.z - camera.position.z) - cur.yaw; return Math.atan2(Math.sin(a), Math.cos(a)); },
  half() { return Math.atan(Math.tan(camera.fov * RAD / 2) * camera.aspect); },
  side(v) { const a = View.angle(v), half = View.half(); return a < -half ? -1 : a > half ? 1 : 0; },
  project(v, out) {
    tmp.copy(v).project(camera);
    out = out || {};
    out.x = (tmp.x * 0.5 + 0.5) * innerWidth; out.y = (-tmp.y * 0.5 + 0.5) * innerHeight; out.visible = tmp.z < 1 && tmp.z > -1;
    return out;
  },
  ray(cx, cy) {
    ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray;
  },
  pick(cx, cy, objects, recursive) {
    View.ray(cx, cy);
    const hit = ray.intersectObjects(objects, recursive !== false);
    return hit.length ? hit[0] : null;
  },
  onTap: null, onLook: null, onResize: null, onLean: null, hover: null, claim: null,
};
})();
