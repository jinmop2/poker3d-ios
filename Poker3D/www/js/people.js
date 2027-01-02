/* people.js — 사람 모형(상대 넷, 딜러, 1인칭 내 팔·몸).  전역: People
 *
 *   fig = People.create({ role:'opponent'|'dealer'|'self', position:Vector3(바닥), facing:yaw, look:{…}, seat? })
 *
 * ── 기본 계약(기존 그대로) ──
 *   fig.group                      THREE.Group (장면에 추가됨). 로컬 +z = 그 사람의 정면, +x = 그 사람의 왼쪽
 *   fig.update(dt, now)            매 프레임 호출(만든 쪽 책임: Actors / Dealer)
 *   fig.lookAt(worldVec3|null)     눈이 먼저 가고 머리가 뒤따라 그 지점을 본다. null = 정면(가끔 자기 카드·팟을 훑어봄)
 *   fig.reach(hand, worldVec3, ms, opt) → Promise
 *        'L'|'R' = 그 사람의 왼손|오른손. 손바닥 밑 접점(fig.hand 의 원점)을 그 지점으로 옮긴다. 도착하면 resolve.
 *        같은 손에 새 reach/rest 가 오면 앞의 것은 즉시 resolve 되고 새 동작이 현재 위치에서 이어진다.
 *        팔 길이 안이면 1 cm 이내로 정확히 닿고(몸통·어깨가 알아서 숙여지고 엉덩이도 당겨 앉음), 밖이면 그 방향으로 팔을
 *        다 뻗은 곳에서 멈춘다(손은 테이블·레일 위에 뜬 채로; 약속은 그대로 resolve). 미리 알고 싶으면 fig.reachable().
 *        앉은 사람은 가슴이 레일에 닿는 데까지만 숙일 수 있어서 팔이 닿는 범위가 정해져 있다(지금 테이블에서: 딜러는 덱·번·
 *        머크·팟과 양옆 두 자리의 카드, 플레이어는 자기 카드·칩, 가운데 자리와 나는 자기 베팅 자리까지). 그보다 먼 곳(보드, 끝
 *        자리의 베팅 자리, 먼 자리의 카드)은 닿는 데까지 뻗은 뒤 fig.handPos() 에서 물건을 밀거나 던져 보내야 한다.
 *        테이블 위(y = P3D.TOP)를 목표로 주면 손이 펠트에 얹힌다(손가락·손목이 파고들지 않게 접점이 잡혀 있음).
 *        opt = { lift   경로 가운데서 솟는 높이(m). 기본은 거리에 비례(1.5~7 cm)
 *                grip   도착 자세 'open'|'relaxed'|'pinch'|'hold'|…  (fig.grip 과 동일, 이동 중에 바뀜)
 *                palm   'down'(기본, 손바닥이 아래) | 'side'(엄지가 위, 손날로 섬) | 'up' | 숫자(rad, 바깥으로 젖히는 각)
 *                pitch  손끝을 아래로 기울이는 각(rad, 기본 0)      yaw  손끝 방향을 몸 기준 yaw(rad, +면 왼쪽)로 고정
 *                dir    손끝이 향할 월드 방향(Vector3) — yaw 대신 }
 *   fig.over = (hand, to) → m      rest 의 길이 칩 위를 지날 때 띄울 높이(undefined = 보통대로). actors.js 가 채운다
 *   fig.rest(hand, ms) → Promise   기본 자세로. 상대: 팔뚝을 레일에 걸치고 손은 레일 바로 안쪽 펠트(자기 카드 앞)에 얹음.
 *                                  나(self): 손목을 레일 위에 얹어 화면 아래 두 구석에 둠(내 카드·칩을 가리지 않음).
 *                                  딜러: 두 손을 칩 트레이(P3D.spots.tray) 바로 앞 펠트에 모아 얹음.
 *   fig.hand(hand) → Object3D      손바닥 밑 접점 노드(손과 함께 움직이고 회전함). hand.attach(obj) 로 카드·칩을 쥐게 하고
 *                                  scene.attach(obj) 로 내려놓는다. 접점의 로컬 축: +z 손끝, +y 손등 쪽(= 테이블 법선), 원점은
 *                                  손을 테이블에 얹었을 때 테이블에 닿는 평면 위(손바닥 가운데 아래).
 *   fig.handPos(hand) → Vector3    그 접점의 월드 좌표(새 벡터)
 *   fig.grip(hand, pose, ms)       손가락 모양: 'open' 편 손 | 'relaxed' 힘 뺀 손(기본) | 'pinch' 엄지·검지·중지로 집기 |
 *                                  'hold' 감싸 쥐기 | 'flat' 붙여 편 손 | 'point' 검지로 가리킴 | 'fist' 주먹 | 'tap' 두 손가락 세움
 *   fig.warm(k)                   얼굴에 미소를 띄운다(0~1). 몇 초에 걸쳐 가신다
 *   fig.talk(env[, lag])          lag ms 뒤부터 입을 움직인다. env = 40 ms 마다의 크기(0~1), 글을 주면 글자 수만큼 오물거린다
 *   fig.emote(name, opt) → Promise 'idle' | 'think'(몸을 숙이고 자기 카드·칩을 내려다봄) | 'peek'(고개를 카드 쪽으로 숙임) —
 *                                  이 셋은 바꿀 때까지 유지.  'win' | 'lose' | 'nod' | 'shake' — 한 번 하고 idle 로(끝나면 resolve).
 *                                  'bust' 는 축 처진 채 유지.  reach 로 움직인 팔은 rest() 를 부를 때까지 몸짓이 건드리지 않는다.
 *   fig.setVisible(bool)
 *   fig.labelPos() → Vector3       이름표를 띄울 머리 바로 위 월드 좌표(매번 같은 벡터 객체를 돌려줌)
 *
 * ── 추가된 것 ──
 *   opts.seat                      좌석 번호(생략하면 position 에서 가장 가까운 P3D.seats 로 추정). 쉬는 손 위치 계산에 쓴다.
 *   opts.look                      { suit, skin, hair, extra:'glasses'|'long'|'hat'|'' } 는 그대로 통한다. 더 정하고 싶으면:
 *        build 'm'|'f'   top 'jacket'|'hoodie'|'sweater'|'blouse'|'vest'   shirt(색)  tie(색|false)  pants(색)
 *        hairStyle 'short'|'crew'|'swept'|'long'|'bob'|'bun'|'bald'   glasses 'clear'|'sun'|false   hat 'fedora'|'cap'|false
 *        headphones(bool)  watch(bool)  beard 'stubble'|false  eyes(홍채 색)  lips(색)  badge(딜러 명찰 글자)
 *   fig.role, fig.look             만들어진 역할과 확정된 look (look.tone = 조명에 맞춰 보정한 실제 살색)
 *   fig.reachable(hand, worldVec3) → bool      몸을 숙이면 그 지점에 닿는지
 *   fig.setRest(hand, worldVec3|null, opt)     쉬는 자리를 바꾼다(null = 기본값으로). opt 는 reach 의 opt 와 같다
 *   fig.isBusy(hand) → bool        reach 로 뻗어 있거나 이동 중이면 true
 *   fig.headPos() → Vector3        눈 사이 지점의 월드 좌표(시선 목표용, 새 벡터)
 *   fig.state                      읽기용: { emote, lean(rad), maxLean, short:[왼손, 오른손] 손목 목표가 팔 길이를 넘은 거리(m, 0 = 닿음) }
 *   fig.dispose()                  장면에서 떼고 이 모형만의 자원 해제
 *   fig.setRise({up, fwd, side, hold}|null)   일어서기를 켠다(딜러용, 기본은 꺼짐). 앉은 채 닿지 않는 곳으로 손을 뻗으면 엉덩이를 최대 up(m) 들고
 *                                  fwd(m) 앞으로·side(m) 옆(먼 손 쪽)으로 옮기며 더 깊이 숙인다(가슴이 레일을 뚫지 않는 데까지). 손이 돌아오면 도로 앉는다.
 *                                  hold = 손과 상관없이 지키는 최소 일어선 정도(0~1). 켜 두면 fig.reachable 도 일어선 자세까지 따지고,
 *                                  fig.state.rise(0~1)·fig.state.maxLean 이 지금 값을 알려 준다. 다리는 따라오지 않는다(테이블에 가려지는 자리에서만 쓸 것).
 *   People.config                  { railIn, railOut, railTop } 레일이 테이블 타원(TA×TB) 안팎으로 차지하는 폭과 펠트 위 높이(m).
 *                                  팔이 레일을 뚫지 않게 하는 데 쓴다. 테이블 모양을 바꾸면 create 전에 맞춰 준다.
 *                                  { albedo:{skin, cloth, hair} } 장면 노출에 맞춘 반사율 배수(create 전에만 의미 있음).
 *   People.POSES                   손 자세 표(이름 → 관절각). 새 자세를 넣고 People.refreshPoses() 를 부르면 쓸 수 있다.
 *
 *
 * ── 직접 구동(추가 — 1인칭 카드 쪼기처럼 손끝을 매 프레임 움직이는 목표에 붙여야 할 때. 기존 동작은 그대로) ──
 *   fig.track(hand, wristWorld, quatWorld)   손목 관절을 그 점에, 손 좌표계를 그 방향(월드 쿼터니언)에 "바로" 놓는다. 이징이 없으므로
 *        매 프레임 불러 움직이는 목표를 따라가게 한다(부드럽게 하는 것은 부르는 쪽 몫). 손 좌표계: 원점 = 손목 관절, +z 손끝, +y 손등,
 *        엄지는 오른손 +x · 왼손 −x. 팔꿈치·어깨는 평소처럼 IK 가 풀고 레일을 피해 팔꿈치를 들지만, 손목은 띄우지 않는다(준 자리에 정확히).
 *        이 손에 reach()/rest() 를 부르면 그 자세에서 부드럽게 이어 가고 track 은 끝난다. 그동안 fig.isBusy(hand) = true.
 *   fig.wrist(hand, outPos, outQuat)         지금 손목 관절의 월드 위치와 손 방향을 읽는다(둘 다 생략 가능, outPos 를 돌려줌)
 *   fig.fingers(hand, angles|null, ms)       관절각 People.NANG(21)개를 직접 넣는다: 손가락 4개(검지→새끼) × [mcp, pip, dip, 벌림] + 엄지 [굽힘, 벌림, 비틂, mcp, ip]
 *        (People.POSES 의 값과 같은 단위·순서). 값은 복사되며 전환 없이 바로 적용된다. null 이면 쉬는 자세의 손 모양으로 ms 동안 돌아간다.
 *        fig.grip()/reach({grip})/rest() 를 부르면 이름 붙은 자세가 다시 이어받는다.
 *   fig.fingerAngles(hand) → Float32Array    지금 관절각(읽기 전용)
 *   fig.follow(eyeWorld|null, opt)           1인칭용: "몸을 숙여 눈이 이 점에 와 있다"고 알려 준다. 어깨 관절이 눈 기준 자리로 부드럽게 옮겨 가
 *        팔이 화면 아래 양옆에서 들어온다(몸통 메시는 그대로 두므로, 눈이 몸통 앞으로 나간 시점에서만 쓴다). null 이면 원래 어깨로 돌아간다.
 *        opt = { wide(어깨 반폭, 기본 체형 + 0.03), drop(눈 아래로, 기본 0.05), back(눈 뒤로, 기본 0.19), ms(옮겨 가는 시간, 기본 350) }
 *   People.NANG                              관절각 개수(21)
 *   People.poseAngles(name[, out]) → out     자세 이름의 관절각(새 Float32Array 또는 out 에 기록)
 *   People.handBones(m, angles) → Matrix4[16]  그 관절각에서 뼈들의 손 좌표계 행렬(m = +1 오른손, −1 왼손). 0 손바닥, 1+3f+k = 손가락 f(0 검지…3 새끼)의
 *        k 번째 마디(0 첫마디…2 끝마디), 13·14·15 = 엄지 마디. 마디의 로컬 +z 가 뻗는 방향, −y 가 손바닥(지문) 쪽. 돌려주는 배열은 공용 작업
 *        공간이라 다음 호출 때 덮어쓴다. 마디 길이·굵기는 People.HAND = { fingers:[{len:[…], r}], thumb:{len:[…], r} }
 *   People.handExtent(m, angles, dx, dy, dz) → number   그 관절각의 손 메시가 손 좌표계의 방향 (dx,dy,dz) 로 손목에서 가장 멀리 나간 거리(m).
 *        손을 면에 정확히 얹을 때 쓴다(면의 법선 반대 방향을 손 좌표로 바꿔 넣으면 손목이 면에서 떠야 할 높이가 나온다).
 *   People.handProbe(m, angles, b0, b1, out[, dense]) → n   그 관절각의 (정밀) 손 메시 꼭짓점 가운데 뼈 b0..b1 에 주로 묶인 것들의 손 좌표를
 *        out(Float32Array, 3n 칸 이상; 손 전체라도 꼭짓점은 720 개를 넘지 않는다)에 채우고 개수를 돌려준다. 범위 밖의 뼈에 반쯤 묶인 관절
 *        고리(예: 손가락 뿌리)는 빠진다. dense 가 참이면 그 꼭짓점들로 된 삼각형마다 변 가운데 셋과 무게중심도 넣는다(개수는 약 8 배까지). 손가락이 실제 생김새로 무엇에 닿고 무엇을 뚫는지 잴 때 쓴다
 *        (Squeeze 가 쪼는 손을 카드 면에 붙이는 데 쓴다). 할당이 없어 매 프레임 불러도 된다.
 *
 * 손 메시: 손가락 끝은 둥글게 막혀 있고(끝마디 지문 쪽이 도톰하다) 끝마디 등에 손톱 판이, 관절 등 쪽에 마디 주름이, 손등에 너클 네 개가 있다.
 *   가까이 보는 손(hi: 내 손·딜러 손) 은 꼭짓점 약 620 개, 멀리 보는 손(상대)은 약 380 개. 뼈·관절각·자세 표·접점 계산은 그대로다.
 *
 * 좌우: 'L' 은 그 사람 자신의 왼손(해부학적 왼쪽)이다. 마주 앉은 상대의 'L' 은 화면에서 오른쪽에 보인다.
 * fig._dbg 는 검증 스크립트용 내부 상태로, 계약이 아니다.
 *
 * 구현 메모: 뼈대 메시(스킨) 없이 강체 토막을 관절에서 겹쳐 잇는다. 팔은 해석적 2-본 IK(팔꿈치는 아래·바깥으로, 레일 위로는
 * 자동으로 들어 올림), 손은 손마다 메시 하나를 CPU 에서 스키닝한다(자세가 바뀌는 프레임에만 다시 계산).
 * 모든 대기·이동 시간은 P3D.animate / P3D.speed 를 따르고, P3D.reduced 면 흔들림·잔동작을 줄인다.
 */
(function () {
'use strict';
const T = THREE, { scene, TOP, TA, TB, dent } = P3D;
const V3 = T.Vector3, QT = T.Quaternion, M4 = T.Matrix4;
const PI = Math.PI;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (d, s) => Math.exp(-(d * d) / (s * s));
const minJerk = t => t * t * t * (10 + t * (-15 + 6 * t));        // 사람 손이 뻗을 때의 속도 곡선
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const X_AXIS = new V3(1, 0, 0), Y_AXIS = new V3(0, 1, 0), Z_AXIS = new V3(0, 0, 1);

const CFG = { railIn: 0.07, railOut: 0.09, railTop: 0.06,
  /* 이 장면의 조명·노출(ACES, 노출 1.3)에서는 색을 그대로 넣으면 하얗게 날아간다. look 에 적힌 색이 화면에서 그 색으로
     보이도록 재질에 곱하는 반사율. 조명이 바뀌면 create 전에 여기만 손보면 된다 */
  albedo: { skin: 0.56, cloth: 0.62, hair: 0.8 } };

/* 치수(m). 앉은 성인: 좌판 0.47, 어깨 관절 1.02(어깨 윗면 1.07), 눈 1.215, 정수리 1.32 */
const SINK = 0.02;                           // 딜러가 숙일 때 배·가슴이 레일에 눌리는 깊이
const HIP_Y = 0.53, HIP_Z = -0.152;          // 몸통이 숙여지는 축(골반)
const BASE_LEAN = 0.14;                      // 평소에도 살짝 앞으로 기운 자세
const SH_Y = 0.495, SH_Z = -0.004;           // 몸통 기준 어깨 관절
const NECK_Y = 0.641, NECK_Z = 0.014;        // 몸통 기준 머리 회전축(목 위)
const L1 = 0.31, L2 = 0.27;                 // 위팔, 아래팔
const ARM = L1 + L2;

/* 부드러운 1차원 보간 함수. pts = [[x, y], …] x 오름차순 */
function spline(pts) {
  const n = pts.length, m = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    m[i] = (b[1] - a[1]) / ((b[0] - a[0]) || 1);
  }
  return x => {
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/* ── 테이블 형상(월드 xz) ── 팔·손이 레일과 펠트를 뚫지 않게 하는 데 쓴다 */
function edgeDist(x, z) {                    // 테이블 타원 가장자리까지의 부호 거리 근사(안쪽이 음수)
  const ex = x / TA, ez = z / TB, e = Math.sqrt(ex * ex + ez * ez);
  if (e < 1e-4) return -Math.min(TA, TB);
  const gx = ex / TA, gz = ez / TB;
  return (e - 1) * e / Math.sqrt(gx * gx + gz * gz);
}
/* 딜러 자리의 파인 레일(P3D.dent)을 편 좌표로 되돌려 잰다: 레일과 그 바깥은 통째로, 레이스트랙은 안쪽으로 갈수록 덜 밀려 있다 */
function edgeMain(x, z) {
  const s = dent(x, z); if (!s) return edgeDist(x, z);
  let z0 = z; for (let i = 0; i < 3; i++) z0 = z - s * Math.max(0, Math.min(1, (0.172 + edgeDist(x, z0)) / 0.1035));
  return edgeDist(x, z0);
}
function floorAt(x, z, other) {                     // 그 자리에서 손·팔이 내려갈 수 있는 가장 낮은 높이
  const d = other ? edgeDist(x, z) : edgeMain(x, z), a = CFG.railIn + 0.015, b = CFG.railOut + 0.015;
  if (d > b) return -10;
  if (d < -a) return TOP + (!other && window.Phone && Phone.rise ? Phone.rise(x, z) : 0);      // 테이블에 놓인 내 폰 위로는 그만큼 떠서 지난다
  const k = d < 0 ? -d / a : d / b;
  return TOP + CFG.railTop * Math.sqrt(1 - k * k);
}

/* ═════════════ 겹침 막기 ═════════════
 * 손과 팔을 캡슐(선분 + 굵기)로 보고, 다른 손·팔·칩 기둥과 겹치면 비킨다.
 *  · 하던 일이 덜 급한 손(쉬는 손 < 돌아가는 손 < 뻗는 손 < 붙잡은 손)이 비킨다. 쉬는 손은 옆이나 제 몸 쪽으로 물러나고, 일하는 손은 위로 살짝 넘어간다
 *  · 팔꿈치는 손 자리를 그대로 둔 채 어깨-손목 축을 돌아 비킨다(solveArm)
 * 캡슐은 월드 좌표 8 개씩: 두 끝(x, y, z) · 굵기 · 반길이. 0…17 손, 18 아래팔, 19 위팔 */
const NC = 20, CS = 8, ARMS = [], GAP = 0.004; let armId = 0;
const PR = { rest: 0, resting: 1, reach: 2, hold: 3, track: 4 };
const sg = { d: 0, x: 0, y: 0, z: 0 };
function capDepth(P, i, ox, oy, oz, Q, j) {                         // P 의 i 번(ox… 만큼 옮긴 것)이 Q 의 j 번에 파고든 깊이 → sg.d, 밀어낼 방향 sg.(x,y,z)
  i *= CS; j *= CS;
  const px = P[i] + ox, py = P[i + 1] + oy, pz = P[i + 2] + oz, ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2];
  const vx = Q[j + 3] - Q[j], vy = Q[j + 4] - Q[j + 1], vz = Q[j + 5] - Q[j + 2], lim = P[i + 6] + Q[j + 6], far = lim + P[i + 7] + Q[j + 7];
  const wx = px - Q[j], wy = py - Q[j + 1], wz = pz - Q[j + 2];
  const mx = wx + (ux - vx) / 2, my = wy + (uy - vy) / 2, mz = wz + (uz - vz) / 2;
  if (mx * mx + my * my + mz * mz > far * far) { sg.d = -1; return -1; }
  const a = ux * ux + uy * uy + uz * uz, e = vx * vx + vy * vy + vz * vz, b = ux * vx + uy * vy + uz * vz, c = ux * wx + uy * wy + uz * wz, f = vx * wx + vy * wy + vz * wz, dn = a * e - b * b;
  let s = dn > 1e-12 ? clamp((b * f - c * e) / dn, 0, 1) : 0, t = (b * s + f) / (e || 1);
  if (t < 0) { t = 0; s = clamp(-c / (a || 1), 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / (a || 1), 0, 1); }
  const x = wx + ux * s - vx * t, y = wy + uy * s - vy * t, z = wz + uz * s - vz * t, l = Math.sqrt(x * x + y * y + z * z);
  sg.d = lim - l; if (l > 1e-5) { sg.x = x / l; sg.y = y / l; sg.z = z / l; } else { sg.x = 0; sg.y = 1; sg.z = 0; }
  return sg.d;
}
function setCap(P, i, a, b, r) {
  i *= CS; P[i] = a.x; P[i + 1] = a.y; P[i + 2] = a.z; P[i + 3] = b.x; P[i + 4] = b.y; P[i + 5] = b.z; P[i + 6] = r; P[i + 7] = a.distanceTo(b) / 2;
}
/* 캡슐 n 개를 감싸는 공(중심 x, y, z · 반지름). 공끼리 떨어져 있으면 안의 캡슐은 하나하나 재 보지 않는다 */
function ballOf(P, n, B) {
  let x = 0, y = 0, z = 0, r = 0;
  for (let i = 0, k = 0; i < n; i++, k += CS) { x += P[k] + P[k + 3]; y += P[k + 1] + P[k + 4]; z += P[k + 2] + P[k + 5]; }
  x /= 2 * n; y /= 2 * n; z /= 2 * n;
  for (let i = 0, k = 0; i < n; i++, k += CS) {
    const dx = (P[k] + P[k + 3]) / 2 - x, dy = (P[k + 1] + P[k + 4]) / 2 - y, dz = (P[k + 2] + P[k + 5]) / 2 - z;
    r = Math.max(r, Math.sqrt(dx * dx + dy * dy + dz * dz) + P[k + 6] + P[k + 7]);
  }
  B[0] = x; B[1] = y; B[2] = z; B[3] = r;
}
const apart = (x, y, z, r, B) => { x -= B[0]; y -= B[1]; z -= B[2]; r += B[3] + 0.01; return x * x + y * y + z * z > r * r; };      // 0.01: 틈(GAP)까지 넉넉히
const capApart = (P, i, x, y, z, B) => { i *= CS; return apart((P[i] + P[i + 3]) / 2 + x, (P[i + 1] + P[i + 4]) / 2 + y, (P[i + 2] + P[i + 5]) / 2 + z, P[i + 6] + P[i + 7], B); };
const cA = new V3(), cB = new V3();
/* 관절각에서 손 캡슐 18 개를 손 좌표계로 뽑는다(L 에 6 개씩: 두 끝) */
function handCaps(m, ang, L) {
  computeBones(m, ang, hb.G);
  let n = 0; const G = hb.G, put = (a, b, r) => { L[n++] = a.x; L[n++] = a.y; L[n++] = a.z; L[n++] = b.x; L[n++] = b.y; L[n++] = b.z; L[n++] = r; };
  for (let f = 0; f < 4; f++) for (let k = 0; k < 3; k++) {
    const M = G[1 + f * 3 + k], F = FINGERS[f]; put(cA.set(0, 0, 0).applyMatrix4(M), cB.set(0, 0, F.len[k] - (k === 2 ? F.r : 0)).applyMatrix4(M), F.r * 0.9);
  }
  for (let k = 0; k < 2; k++) put(cA.set(0, 0, 0).applyMatrix4(G[13 + k]), k ? cB.set(0, 0, THUMB.len[2] - THUMB.r).applyMatrix4(G[15]) : cB.set(0, 0, 0).applyMatrix4(G[14]), THUMB.r * 0.88);
  for (let f = 0; f < 4; f++) put(cA.set(0, 0, 0.012), cB.set(0, 0, 0).applyMatrix4(G[1 + f * 3]), 0.0118);
}

/* 색 도우미 */
const _c = new T.Color();
function hex(c) { return '#' + _c.set(c).getHexString(); }
function shade(c, k, toward) {               // k<0 어둡게, k>0 밝게(또는 toward 색 쪽으로)
  const a = new T.Color(c), b = new T.Color(toward !== undefined ? toward : (k < 0 ? 0x000000 : 0xffffff));
  return a.lerp(b, Math.abs(k));
}
function rgba(c, a) { const k = new T.Color(c); return 'rgba(' + Math.round(k.r * 255) + ',' + Math.round(k.g * 255) + ',' + Math.round(k.b * 255) + ',' + a + ')'; }
function lum(c) { const k = new T.Color(c); return 0.3 * k.r + 0.59 * k.g + 0.11 * k.b; }

/* ═════════════ 형상 만들기 ═════════════ */
const shared = {};                           // 모형들이 함께 쓰는 형상·재질(한 번만 만듦)
function once(key, make) { return shared[key] || (shared[key] = make()); }

/* 둘레 각 매개변수: u(0..1) → 각. 정면(u = 0.5) 쪽에 세로줄이 더 촘촘하게 몰리도록 한다(얼굴·앞섶에 해상도를 씀) */
const angOf = u => 2 * PI * u + 0.4 * Math.sin(2 * PI * u);
function uOfAng(a) { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (angOf(m) < a) lo = m; else hi = m; } return (lo + hi) / 2; }
/* 초타원 단면 위의 점. a = 0 뒤(-z), π/2 = -x, π = 앞(+z) */
function ringXZ(a, rx, rf, rb, n, out) {
  const s = Math.sin(a), c = Math.cos(a), p = 2 / n;
  out.x = -Math.sign(s) * Math.pow(Math.abs(s), p) * rx;
  out.z = -Math.sign(c) * Math.pow(Math.abs(c), p) * (c < 0 ? rf : rb);
  return out;
}
function fixSeam(geo, cols, rows) {          // u = 0 과 u = 1 에서 겹친 꼭짓점의 법선을 맞춰 이음매를 없앤다
  const n = geo.attributes.normal;
  for (let i = 0; i < rows; i++) {
    const a = i * (cols + 1), b = a + cols;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
}
function gridGeo(pos, uv, cols, rows, opt) {   // opt.down: 줄이 위→아래로 내려감, opt.open: 둘레가 닫히지 않음
  opt = opt || {};
  const idx = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + cols + 1;
    if (opt.down) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  if (opt.extra) for (const k of opt.extra) idx.push(k);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (!opt.open) fixSeam(g, cols, rows);
  return g;
}
/* 단면을 아래에서 위로 쌓아 만든 몸통류. rings = [{y, rx, rf, rb, n, cz}] (아래→위), 정면이 u = 0.5 */
function loft(rings, cols, capTop, capBottom) {
  const pos = [], uv = [], nr = rings.length, y0 = rings[0].y, y1 = rings[nr - 1].y, p = { x: 0, z: 0 }, extra = [];
  for (let i = 0; i < nr; i++) {
    const r = rings[i];
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      ringXZ(angOf(u), r.rx, r.rf, r.rb === undefined ? r.rf : r.rb, r.n || 2, p);
      pos.push(p.x, r.y + (r.sl || 0) * p.z, p.z + (r.cz || 0)); uv.push(u, (r.y - y0) / (y1 - y0));   // sl: 앞이 낮고 뒤가 높은 기울기(목둘레)
    }
  }
  const cap = (ri, dy, flip) => {
    const r = rings[ri], c = pos.length / 3, base = ri * (cols + 1);
    pos.push(0, r.y + dy, r.cz || 0); uv.push(0.5, flip ? 0 : 1);
    for (let j = 0; j < cols; j++) flip ? extra.push(c, base + j + 1, base + j) : extra.push(c, base + j, base + j + 1);
  };
  if (capTop !== undefined) cap(nr - 1, capTop, false);
  if (capBottom !== undefined) cap(0, -capBottom, true);
  return gridGeo(pos, uv, cols, nr, { extra });
}
/* +y 로 뻗은 가늘어지는 캡슐(팔·다리·목 토막). 양 끝이 반구라 관절에서 겹쳐도 틈이 안 난다 */
function capsule(r0, r1, len, seg) {
  const pts = [], k = Math.SQRT1_2;
  pts.push(new T.Vector2(0.0001, -r0), new T.Vector2(r0 * k, -r0 * k), new T.Vector2(r0, 0),
           new T.Vector2(lerp(r0, r1, 0.5) * 1.0, len * 0.5),
           new T.Vector2(r1, len), new T.Vector2(r1 * k, len + r1 * k), new T.Vector2(0.0001, len + r1));
  return new T.LatheGeometry(pts, seg || 12);
}

/* ── 머리 ──
 * 머리 좌표: 원점 = 눈높이의 머리 중심축, +z 얼굴, 정수리 +0.108, 턱끝 -0.110.
 * 높이별 반폭 W, 앞 깊이 F, 뒤 깊이 B 의 표를 초타원 단면으로 쌓고, 눈두덩·광대·입 주변을 살짝 밀고 당긴다.
 * 얼굴 텍스처와 눈·코·입·머리카락은 모두 같은 함수(point / faceZ / uvOf)로 자리를 잡으므로 서로 어긋나지 않는다. */
const HEAD_YS = [0.108, 0.1045, 0.097, 0.087, 0.075, 0.061, 0.046, 0.032, 0.019, 0.007, -0.005, -0.017, -0.029, -0.041, -0.053, -0.065, -0.076, -0.086, -0.095, -0.1025, -0.108, -0.1005];
const HEAD_COLS = 28;
function headModel(jaw) {
  return once('head' + jaw, () => {
    const j = jaw, tab = [                    // y, W, F, B, n
      [-0.112, 0.020 + 0.006 * j, 0.058, 0.004, 2.0],
      [-0.108, 0.027 + 0.007 * j, 0.068, 0.010, 2.0 + 0.3 * j],
      [-0.1025, 0.037 + 0.008 * j, 0.0765, 0.026, 2.05 + 0.4 * j],
      [-0.095, 0.046 + 0.008 * j, 0.0815, 0.042, 2.1 + 0.4 * j],
      [-0.085, 0.055 + 0.007 * j, 0.0845, 0.058, 2.15 + 0.35 * j],
      [-0.066, 0.0645 + 0.004 * j, 0.0868, 0.074, 2.2 + 0.2 * j],
      [-0.045, 0.070 + 0.002 * j, 0.0875, 0.088, 2.25],
      [-0.020, 0.0738, 0.0868, 0.098, 2.25],
      [0.000, 0.0752, 0.0862, 0.102, 2.22],
      [0.018, 0.0752, 0.0885 + 0.0015 * j, 0.101, 2.2],
      [0.040, 0.073, 0.085, 0.096, 2.12],
      [0.065, 0.066, 0.075, 0.085, 2.05],
      [0.085, 0.054, 0.059, 0.067, 2.0],
      [0.100, 0.034, 0.037, 0.041, 2.0],
      [0.1045, 0.022, 0.024, 0.026, 2.0],
      [0.108, 0.0, 0.0, 0.0, 2.0]];
    const col = k => spline(tab.map(r => [r[0], r[k]]));
    const W = col(1), F = col(2), B = col(3), N = col(4);
    const bump = (x, y) => {
      const ax = Math.abs(x);
      return -0.0068 * gauss(ax - 0.0315, 0.0185) * gauss(y - 0.001, 0.0125)          // 눈두덩이 들어감
        + 0.0035 * gauss(x, 0.011) * sstep(-0.05, -0.02, y) * (1 - sstep(0.0, 0.03, y))  // 콧등 뿌리
        + 0.0028 * gauss(ax - 0.044, 0.02) * gauss(y + 0.028, 0.02)                    // 광대
        + 0.0036 * gauss(x, 0.026) * gauss(y + 0.062, 0.02)                            // 입 둘레
        + 0.003 * gauss(x, 0.02) * gauss(y + 0.096, 0.011);                            // 턱 끝
    };
    const tmp = { x: 0, z: 0 };
    const point = (a, y, out) => {            // 각 a, 높이 y 의 표면점
      ringXZ(a, Math.max(0, W(y)), Math.max(0, F(y)), Math.max(0, B(y)), N(y), tmp);
      const front = sstep(0.1, 0.6, -Math.cos(a));
      out.x = tmp.x; out.y = y; out.z = tmp.z + (front > 0 ? bump(tmp.x, y) * front : 0);
      return out;
    };
    const faceZ = (x, y) => {                 // 얼굴 앞면에서 (x, y) 의 z
      const s = Math.pow(Math.min(1, Math.abs(x) / W(y)), N(y) / 2), c = Math.sqrt(1 - s * s);
      return Math.pow(c, 2 / N(y)) * F(y) + bump(x, y) * sstep(0.1, 0.6, c);
    };
    const vOfY = y => {                       // 높이 → 텍스처 v (줄 번호에 비례)
      const ys = HEAD_YS, n = ys.length - 1;
      if (y >= ys[0]) return 1;
      for (let i = 0; i < n - 1; i++) if (y >= ys[i + 1]) return 1 - (i + (ys[i] - y) / (ys[i] - ys[i + 1])) / n;
      return 1 / n;
    };
    const uvOf = (x, y) => {                  // 얼굴 앞면의 (x, y) → 텍스처 (u, v)
      const s = Math.pow(Math.min(1, Math.abs(x) / W(y)), N(y) / 2);
      return [uOfAng(PI + Math.sign(x) * Math.asin(s)), vOfY(y)];
    };
    const uvAt = (a, y) => [uOfAng(a), vOfY(y)];
    /* 메시 */
    const pos = [], uv = [], rows = HEAD_YS.length, p = new V3();
    for (let i = 0; i < rows; i++) for (let k = 0; k <= HEAD_COLS; k++) {
      const u = k / HEAD_COLS;
      if (i === 0) pos.push(0, HEAD_YS[0], -0.006);
      else if (i === rows - 1) pos.push(0, HEAD_YS[i], 0.03);       // 턱 밑 한가운데(목이 덮는다)
      else { point(angOf(u), HEAD_YS[i], p); pos.push(p.x, p.y, p.z); }
      uv.push(u, 1 - i / (rows - 1));
    }
    const geo = gridGeo(pos, uv, HEAD_COLS, rows, { down: true });
    return { W, F, B, N, point, faceZ, uvOf, uvAt, vOfY, geo };
  });
}

/* ── 머리카락 ──
 * 머리 표면을 바깥으로 띄운 껍질. 헤어라인 높이는 정면에서 잰 각 α(0 = 이마 한가운데, π = 뒤통수)의 함수. */
const HAIRLINES = {
  m: spline([[0, 0.071], [0.5, 0.073], [0.82, 0.062], [1.02, 0.034], [1.2, -0.008], [1.42, -0.013], [1.55, 0.013], [1.85, 0.010], [2.1, -0.030], [2.6, -0.056], [PI, -0.062]]),
  f: spline([[0, 0.061], [0.4, 0.060], [0.72, 0.047], [0.96, 0.024], [1.2, 0.002], [1.45, 0.000], [1.6, 0.014], [1.85, 0.010], [2.1, -0.032], [2.6, -0.060], [PI, -0.066]]),
};
const HAIR_STYLES = {                        // line: 헤어라인, vol(α, y, x): 두피에서 띄우는 두께
  short: { line: 'm', vol: (al, y, x) => 0.0065 + 0.011 * sstep(0.03, 0.095, y) + 0.006 * sstep(0.05, 0.1, y) * (1 - sstep(0.4, 1.3, al)) + 0.0035 * sstep(0.04, 0.1, y) * sstep(-0.01, 0.03, x) },
  crew: { line: 'm', vol: (al, y) => 0.004 + 0.004 * sstep(0.04, 0.1, y) },
  swept: { line: 'm', vol: (al, y) => 0.006 + 0.008 * sstep(0.03, 0.1, y) + 0.016 * sstep(0.055, 0.1, y) * (1 - sstep(0.3, 1.5, al)) },
  bald: { line: 'm', none: true },
  long: { line: 'f', vol: (al, y, x) => 0.0075 + 0.008 * sstep(0.02, 0.1, y) - 0.0035 * gauss(x - 0.012, 0.006) * sstep(0.05, 0.09, y) * (1 - sstep(0.5, 1.6, al)), curtain: -0.128 },
  bob: { line: 'f', vol: (al, y, x) => 0.0085 + 0.009 * sstep(0.02, 0.1, y) - 0.003 * gauss(x, 0.006) * sstep(0.05, 0.09, y) * (1 - sstep(0.5, 1.6, al)), curtain: -0.088, curl: 1 },
  bun: { line: 'f', vol: (al, y) => 0.006 + 0.005 * sstep(0.02, 0.1, y), bun: 1 },
};
const HAIR_COLS = 24, HAIR_ROWS = 8;
function hairGeo(style, hm) {
  return once('hair' + style + hm.geo.uuid, () => {
    const st = HAIR_STYLES[style], line = HAIRLINES[st.line], pos = [], uv = [], p = new V3(), o = new V3();
    for (let i = 0; i <= HAIR_ROWS + 1; i++) for (let k = 0; k <= HAIR_COLS; k++) {
      const u = k / HAIR_COLS, a = 2 * PI * u, al = Math.abs(a - PI), yh = line(al);
      const f = Math.min(1, i / HAIR_ROWS), y = lerp(0.1078, yh, Math.pow(f, 0.8));
      hm.point(a, i > HAIR_ROWS ? yh - 0.003 : y, p);
      o.set(p.x, (p.y - 0.01) * 0.75, p.z + 0.008).normalize();
      let th = i > HAIR_ROWS ? -0.0015 : st.vol(al, y, p.x) * (0.55 + 0.45 * sstep(1, 0.72, f));
      if (i === 0) { p.set(0, 0.108, -0.006); o.set(0, 1, 0); th = st.vol(0.6, 0.108, 0) * 0.72; }
      pos.push(p.x + o.x * th, p.y + o.y * th, p.z + o.z * th);
      uv.push(u * 6, 1 - i / (HAIR_ROWS + 1));
    }
    return gridGeo(pos, uv, HAIR_COLS, HAIR_ROWS + 2, { down: true });
  });
}
/* 긴 머리·단발의 드리운 부분: 목 둘레로 뒤와 옆을 감싸고 얼굴 쪽은 열려 있다 */
function curtainGeo(style, hm) {
  return once('curt' + style + hm.geo.uuid, () => {
    const st = HAIR_STYLES[style], yEnd = st.curtain, cols = 18, rows = 6, pos = [], uv = [], bMax = 2.2;
    for (let i = 0; i <= rows; i++) for (let k = 0; k <= cols; k++) {
      const b = lerp(-bMax, bMax, k / cols), f = i / rows, ab = Math.abs(b);
      const yb = yEnd + 0.018 * sstep(1.5, 2.2, ab) + 0.004 * Math.sin(b * 9);       // 앞쪽 가닥은 조금 짧게, 끝은 들쭉날쭉
      const y = lerp(0.062, yb, f);
      const hw = hm.W(Math.max(y, -0.03)), hb = hm.B(Math.max(y, -0.02));
      const drop = sstep(0.0, -0.12, y);                                             // 아래로 갈수록 두상 대신 어깨선 쪽으로
      let rx = lerp(hw + 0.0095, 0.089, drop), rb = lerp(hb + 0.0095, 0.108, drop), rf = lerp(0.07, 0.062, drop);
      if (st.curl) { const c = sstep(0.6, 1, f); rx -= 0.008 * c; rb -= 0.012 * c; }
      const wav = 0.0025 * Math.sin(b * 6 + y * 55);
      const s = Math.sin(b), c = Math.cos(b);
      pos.push(s * (rx + wav), y, c > 0 ? -c * (rb + wav) : -c * rf);
      uv.push(k / cols * 5, 1 - f);
    }
    return gridGeo(pos, uv, cols, rows + 1, { open: true });
  });
}

/* ═════════════ 텍스처(모두 캔버스로 그림) ═════════════ */
function noise(g, w, h, n, a) {              // 천·피부의 고운 입자
  for (let i = 0; i < n; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,' + a + ')' : 'rgba(0,0,0,' + a * 1.3 + ')'; g.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6); }
}
/* (x, y) 미터 좌표 → 캔버스 픽셀 변환 P 를 받아 부드러운 얼룩·선·다각형을 그리는 붓 */
function brush(g, P) {
  const scaleAt = (x, y) => { const c = P(x, y), a = P(x + 0.004, y), b = P(x, y + 0.004); return [c, Math.abs(a[0] - c[0]) / 0.004, Math.abs(b[1] - c[1]) / 0.004]; };
  return {
    blob(x, y, rx, ry, col, a) {
      const [c, sx, sy] = scaleAt(x, y);
      g.save(); g.translate(c[0], c[1]); g.scale(Math.max(0.5, rx * sx), Math.max(0.5, ry * sy));
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, rgba(col, a)); gr.addColorStop(0.55, rgba(col, a * 0.55)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
    },
    path(pts, close) { g.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); if (close) g.closePath(); },
    poly(pts, fill, stroke, lw) { this.path(pts, true); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1.5; g.lineJoin = 'round'; g.stroke(); } },
    line(pts, stroke, lw) { this.path(pts, false); g.strokeStyle = stroke; g.lineWidth = lw || 1.5; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); },
    dot(x, y, r, fill) { const [c, sx] = scaleAt(x, y); g.fillStyle = fill; g.beginPath(); g.arc(c[0], c[1], Math.max(0.8, r * sx), 0, 7); g.fill(); },
  };
}

function faceTexture(look, hm, hairKey, hairAlpha) {
  const FW = 1024, FH = 512;
  return P3D.canvasTex(FW, FH, (g, w, h) => {
    const P = (x, y) => { const q = hm.uvOf(x, y); return [q[0] * w, (1 - q[1]) * h]; };
    const b = brush(g, P), fem = look.build === 'f';
    const skin = look.tone, dark = shade(shade(skin, -0.45), 0.25, 0x5a2418), light = shade(skin, 0.3, 0xfff0e0), blush = shade(skin, 0.5, 0xc4524a);
    g.fillStyle = hex(skin); g.fillRect(0, 0, w, h);
    b.blob(0, 0.048, 0.06, 0.03, light, 0.16);                                         // 이마
    b.blob(0, -0.02, 0.012, 0.03, light, 0.12);
    for (const s of [-1, 1]) {
      b.blob(s * 0.0315, 0.006, 0.026, 0.017, dark, 0.34);                            // 눈두덩 그늘
      b.blob(s * 0.031, -0.015, 0.019, 0.008, dark, 0.13);                            // 눈 밑
      b.line([[s * 0.017, 0.0125], [s * 0.025, 0.0165], [s * 0.035, 0.017], [s * 0.046, 0.012]], rgba(dark, 0.3), 2.2);   // 쌍꺼풀 선
      b.blob(s * 0.044, -0.036, 0.026, 0.02, blush, fem ? 0.24 : 0.13);               // 볼
      b.blob(s * 0.015, -0.022, 0.007, 0.024, dark, 0.15);                            // 콧방울 옆
      b.blob(s * 0.027, -0.066, 0.006, 0.006, dark, 0.22);                            // 입꼬리
      b.blob(s * 0.058, -0.075, 0.018, 0.03, dark, 0.14);                             // 턱선
      b.blob(s * 0.071, 0.01, 0.012, 0.05, dark, 0.12);                               // 관자놀이·옆얼굴
    }
    b.blob(0, -0.0505, 0.015, 0.0055, dark, 0.34);                                     // 코 밑
    b.blob(0, -0.066, 0.024, 0.0075, look.lips, 0.55);                                 // 입술 밑색
    b.blob(0, -0.0815, 0.016, 0.0055, dark, 0.24);                                     // 아랫입술 밑
    b.blob(0, -0.096, 0.014, 0.009, light, 0.1);
    for (const s of [-1, 1]) {                                                          // 얼굴의 굴곡을 살리는 그늘
      b.blob(s * 0.052, -0.05, 0.02, 0.03, dark, 0.2);                                // 광대 아래
      b.blob(s * 0.066, -0.02, 0.014, 0.06, dark, 0.2);                               // 옆얼굴
      b.blob(s * 0.02, 0.012, 0.012, 0.006, dark, 0.3);                               // 눈썹뼈 밑
      b.blob(s * 0.009, -0.004, 0.006, 0.016, dark, 0.22);                            // 콧등 옆(눈 안쪽)
    }
    b.blob(0, -0.104, 0.05, 0.012, dark, 0.3);                                         // 턱 밑
    b.blob(0, 0.085, 0.07, 0.02, dark, 0.12);
    if (look.beard) {                                                                  // 깎은 수염 자국
      const bc = shade(look.hair, 0.2, 0x2a3038);
      b.blob(0, -0.094, 0.05, 0.022, bc, 0.2); b.blob(0, -0.056, 0.026, 0.006, bc, 0.2);
      for (const s of [-1, 1]) b.blob(s * 0.05, -0.078, 0.02, 0.026, bc, 0.2);
      for (let i = 0; i < 16000; i++) {
        const x = (Math.random() * 2 - 1) * 0.068, y = -0.044 - Math.random() * 0.066;
        if (Math.abs(x) > hm.W(y) * 0.98) continue;
        const m = Math.max(gauss(y + 0.056, 0.007) * (Math.abs(x) < 0.028 ? 1 : 0), sstep(-0.068, -0.086, y), sstep(0.028, 0.05, Math.abs(x)) * sstep(-0.045, -0.07, y));
        if (Math.random() < m) { const q = P(x, y); g.fillStyle = rgba(bc, 0.3); g.fillRect(q[0], q[1], 1.2, 1.2); }
      }
    }
    /* 머리카락 밑 두피를 머리색으로 덮어 헤어라인 틈이 살색으로 비치지 않게 한다 */
    if (hairKey) {
      const line = HAIRLINES[hairKey];
      g.save(); g.shadowColor = rgba(look.hair, hairAlpha); g.shadowBlur = 9; g.fillStyle = rgba(shade(look.hair, 0.08), hairAlpha);
      g.beginPath(); g.moveTo(0, -20);
      for (let px = 0; px <= w; px += 8) { const al = Math.abs(wrapPi(angOf(px / w) - PI)); g.lineTo(px, (1 - hm.vOfY(line(al) + 0.004)) * h); }
      g.lineTo(w, -20); g.closePath(); g.fill(); g.restore();
    }
    noise(g, w, h, 5000, 0.022);
  });
}

/* 눈알: 극(텍스처 맨 윗줄)이 동공 한가운데. 세로 = 동공에서 벗어난 각 */
const EYE_ARC = 1.9;
function eyeTexture(col) {
  return once('eyeTex' + col, () => P3D.canvasTex(64, 256, (g, w, h) => {
    const at = r => r / EYE_ARC, iris = new T.Color(col);
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#060505'); gr.addColorStop(at(0.17), '#060505');
    gr.addColorStop(at(0.2), hex(shade(iris, 0.25))); gr.addColorStop(at(0.36), hex(iris)); gr.addColorStop(at(0.445), hex(shade(iris, -0.6)));
    gr.addColorStop(at(0.475), '#e9e3dc'); gr.addColorStop(at(0.9), '#e4dcd4'); gr.addColorStop(1, '#c9b2a8');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.16)'; g.fillRect(x, h * at(0.2), 1.5, h * at(0.23)); }   // 홍채 결
  }));
}
/* 머리카락 결: 색에 곱해지는 밝기 줄무늬 */
function hairTexture() {
  return once('hairTex', () => {
    const t = P3D.canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = '#d2d2d2'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) {
        const x = Math.random() * w, l = Math.random();
        g.strokeStyle = l < 0.5 ? 'rgba(0,0,0,' + (0.1 + Math.random() * 0.25) + ')' : 'rgba(255,255,255,' + (0.08 + Math.random() * 0.25) + ')';
        g.lineWidth = 0.6 + Math.random() * 1.6;
        g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 3, h * 0.3, x - 3, h * 0.6, x + (Math.random() - 0.5) * 6, h); g.stroke();
      }
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,.18)'); gr.addColorStop(0.3, 'rgba(255,255,255,.10)'); gr.addColorStop(1, 'rgba(0,0,0,.12)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    t.wrapS = T.RepeatWrapping; return t;
  });
}
/* 소매용 천 요철(반복) */
function weaveTexture() {
  return once('weave', () => {
    const t = P3D.canvasTex(64, 64, (g, w, h) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const v = ((x + y) / 2 & 1 ? 150 : 106) + (Math.random() * 30 - 15) | 0; g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(x, y, 2, 2); }
    });
    t.encoding = T.LinearEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(10, 22); return t;
  });
}

/* ── 몸통 단면 표와 옷 텍스처 ── y 는 골반 축 기준 높이 */
const TORSO = {                              // y, 반폭, 앞 깊이, 뒤 깊이, 초타원 지수, 기울기
  m: [[-0.07, 0.158, 0.104, 0.105, 2.6], [0, 0.170, 0.112, 0.108, 2.6], [0.10, 0.162, 0.116, 0.102, 2.5], [0.21, 0.152, 0.108, 0.096, 2.4], [0.31, 0.166, 0.112, 0.100, 2.4],
      [0.40, 0.178, 0.116, 0.104, 2.4], [0.465, 0.176, 0.108, 0.100, 2.3], [0.512, 0.150, 0.090, 0.092, 2.2, -0.08], [0.540, 0.100, 0.070, 0.078, 2.1, -0.22], [0.558, 0.060, 0.056, 0.062, 2.0, -0.36]],
  f: [[-0.07, 0.160, 0.100, 0.105, 2.5], [0, 0.170, 0.106, 0.108, 2.5], [0.10, 0.150, 0.103, 0.096, 2.4], [0.21, 0.129, 0.094, 0.086, 2.3], [0.31, 0.141, 0.108, 0.090, 2.3],
      [0.39, 0.152, 0.121, 0.094, 2.3], [0.455, 0.152, 0.100, 0.090, 2.25], [0.505, 0.128, 0.082, 0.084, 2.2, -0.08], [0.534, 0.085, 0.062, 0.070, 2.1, -0.22], [0.553, 0.052, 0.049, 0.054, 2.0, -0.36]],
};
const TORSO_COLS = 26;
function torsoGeo(build, cap) {
  return once('torso' + build + (cap ? 'c' : ''), () => loft(TORSO[build].map(r => ({ y: r[0], rx: r[1], rf: r[2], rb: r[3], n: r[4], sl: r[5] || 0 })), TORSO_COLS, cap ? 0.012 : undefined));
}
function torsoTexture(look) {
  const tab = TORSO[look.build], y0 = tab[0][0], y1 = tab[tab.length - 1][0];
  const RX = spline(tab.map(r => [r[0], r[1]])), NN = spline(tab.map(r => [r[0], r[4]]));
  return P3D.canvasTex(512, 512, (g, w, h) => {
    /* 아래 그림의 y 값은 목 밑동이 0.582 인 몸통을 기준으로 적혀 있다. 실제 몸통 높이에 맞춰 윗부분만 옮겨 쓴다 */
    const fit = y => y + (y1 - 0.582) * sstep(0.2, 0.45, y), Y = y => (1 - (fit(y) - y0) / (y1 - y0)) * h;
    const P = (x, y) => { const yy = fit(y), s = Math.pow(Math.min(1, Math.abs(x) / RX(yy)), NN(yy) / 2); return [uOfAng(PI + Math.sign(x) * Math.asin(s)) * w, (1 - (yy - y0) / (y1 - y0)) * h]; };
    const b = brush(g, P);
    const cloth = look.suit, dk = rgba(shade(cloth, -0.55), 0.85), lt = rgba(shade(cloth, 0.22), 0.55), top = look.top;
    const neckW = look.build === 'f' ? 0.043 : 0.05, yN = 0.586;
    g.fillStyle = hex(cloth); g.fillRect(0, 0, w, h);
    const sideShade = () => {                                                        // 겨드랑이·옆구리는 어둡게, 가슴은 밝게
      const gr = g.createLinearGradient(0, 0, w, 0);
      [[0, 0.1], [0.25, 0.3], [0.38, 0], [0.5, 0], [0.62, 0], [0.75, 0.3], [1, 0.1]].forEach(s => gr.addColorStop(s[0], 'rgba(0,0,0,' + s[1] + ')'));
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      b.blob(0, 0.40, 0.12, 0.08, 0xffffff, 0.06);
    };
    if (top === 'jacket') {
      for (let i = -h; i < w; i += 5) { g.strokeStyle = 'rgba(255,255,255,.028)'; g.lineWidth = 1; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); }
      sideShade();
      b.poly([[-neckW - 0.004, yN], [neckW + 0.004, yN], [0.008, 0.235]], hex(look.shirt));                     // 셔츠 앞
      b.blob(0, 0.5, 0.05, 0.1, 0x000000, 0.1);
      b.line([[0, yN], [0.004, 0.24]], 'rgba(0,0,0,.16)', 1.2);
      if (look.tie) {
        const tc = hex(look.tie);
        b.poly([[-0.013, 0.572], [0.013, 0.572], [0.0095, 0.545], [-0.0095, 0.545]], tc, 'rgba(0,0,0,.35)', 1);
        b.poly([[-0.009, 0.545], [0.009, 0.545], [0.023, 0.33], [0.004, 0.24], [-0.019, 0.33]], tc, 'rgba(0,0,0,.3)', 1);
        g.save(); b.path([[-0.009, 0.545], [0.009, 0.545], [0.023, 0.33], [0.004, 0.24], [-0.019, 0.33]], true); g.clip();
        for (let i = 0; i < 26; i++) { g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; g.beginPath(); g.moveTo(w * 0.4, Y(0.58) + i * 11); g.lineTo(w * 0.6, Y(0.58) + i * 11 - 26); g.stroke(); }
        g.restore();
      } else for (let y = 0.52; y > 0.27; y -= 0.07) b.dot(0.002, y, 0.0035, 'rgba(120,120,125,.8)');
      for (const s of [-1, 1]) {
        b.poly([[s * neckW, yN], [s * 0.012, 0.553], [s * 0.04, 0.528], [s * (neckW + 0.012), 0.566]], hex(shade(look.shirt, 0.06)), 'rgba(0,0,0,.28)', 1.2);   // 셔츠 깃
        const lap = [[s * (neckW + 0.002), yN], [s * 0.083, 0.565], [s * 0.103, 0.492], [s * 0.078, 0.488], [s * 0.088, 0.462], [0.008 + s * 0.004, 0.235], [s * 0.03, 0.44]];
        b.poly(lap, hex(shade(cloth, 0.07)), dk, 1.6);                                                             // 라펠
        b.line([[s * 0.086, 0.46], [0.008 + s * 0.006, 0.24]], lt, 1);
      }
      b.line([[0.008, 0.235], [0.014, 0.1], [0.03, -0.07]], dk, 2);                                                // 여밈선
      b.dot(0.004, 0.215, 0.006, 'rgba(15,12,10,.95)'); b.dot(0.007, 0.13, 0.006, 'rgba(15,12,10,.95)');
      b.line([[0.082, 0.40], [0.135, 0.405]], dk, 1.6);                                                            // 가슴 주머니
      if (look.pocket !== false) b.poly([[0.09, 0.402], [0.1, 0.422], [0.108, 0.406], [0.118, 0.42], [0.126, 0.405]], hex(look.shirt));
      for (const s of [-1, 1]) b.line([[s * 0.075, 0.08], [s * 0.14, 0.085]], dk, 1.6);
    } else if (top === 'hoodie') {
      noise(g, w, h, 16000, 0.05); sideShade();
      b.poly([[-neckW, yN], [neckW, yN], [0, 0.53]], hex(look.shirt));                                           // 안에 받쳐 입은 티
      for (const s of [-1, 1]) {
        b.line([[s * (neckW + 0.012), yN], [s * 0.045, 0.56], [s * 0.012, 0.52], [0, 0.505]], dk, 5);             // 후드 가장자리
        b.line([[s * (neckW + 0.016), yN], [s * 0.05, 0.558], [s * 0.016, 0.516]], lt, 1.4);
        b.line([[s * 0.022, 0.535], [s * 0.028, 0.47], [s * 0.031, 0.405]], 'rgba(235,230,220,.92)', 2.4);        // 조임끈
        b.dot(s * 0.031, 0.4, 0.004, 'rgba(190,190,195,.95)');
      }
      b.line([[0, 0.505], [0, -0.07]], 'rgba(0,0,0,.55)', 4); b.line([[0, 0.505], [0, -0.07]], 'rgba(170,172,178,.9)', 1.4);   // 지퍼
      b.poly([[-0.105, 0.04], [-0.075, 0.17], [0.075, 0.17], [0.105, 0.04]], null, dk, 2);                         // 캥거루 주머니
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, Y(-0.01), w, h);
      for (let x = 0; x < w; x += 4) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x, Y(-0.01), 1.4, h); }
    } else if (top === 'sweater') {
      for (let x = 0; x < w; x += 3) { g.fillStyle = (x / 3 & 1) ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.05)'; g.fillRect(x, 0, 1.5, h); }
      for (let y = 0; y < h; y += 3) { g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(0, y, w, 1); }
      sideShade();
      if (look.shirt !== false) for (const s of [-1, 1]) b.poly([[s * neckW * 0.9, yN], [s * 0.006, 0.566], [s * 0.03, 0.542], [s * (neckW + 0.006), 0.568]], hex(look.shirt), 'rgba(0,0,0,.3)', 1.2);
      g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, Y(0.0), w, h);
      for (let x = 0; x < w; x += 4) { g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x, Y(0.0), 1.5, h); }
      b.blob(0, 0.3, 0.1, 0.2, 0xffffff, 0.04);
    } else if (top === 'blouse') {
      for (let i = 0; i < 9; i++) { const x = (i + Math.random()) / 9 * w; const gr = g.createLinearGradient(x - 16, 0, x + 16, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, i & 1 ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.09)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - 16, 0, 32, h); }
      sideShade();
      b.poly([[-neckW - 0.006, yN], [neckW + 0.006, yN], [0, 0.445]], hex(look.tone));                           // 파인 목선
      b.blob(0, 0.5, 0.03, 0.05, shade(look.tone, -0.4), 0.18);
      for (const s of [-1, 1]) b.line([[s * 0.008, 0.548], [s * 0.04, 0.558]], rgba(shade(look.tone, -0.4), 0.3), 2);   // 쇄골
      b.line([[-0.036, 0.572], [-0.02, 0.528], [0, 0.512], [0.02, 0.528], [0.036, 0.572]], 'rgba(214,176,92,.95)', 1.3);  // 목걸이
      b.dot(0, 0.509, 0.0035, 'rgba(232,200,120,1)');
      for (const s of [-1, 1]) b.poly([[s * (neckW + 0.004), yN], [s * 0.082, 0.562], [s * 0.066, 0.5], [0, 0.445], [s * 0.03, 0.52]], hex(shade(cloth, 0.1)), dk, 1.4);   // 깃
      b.line([[0, 0.445], [0, -0.07]], dk, 1.4);
      for (let y = 0.4; y > 0; y -= 0.065) b.dot(0.004, y, 0.0032, 'rgba(240,236,228,.95)');
    } else if (top === 'vest') {
      g.fillStyle = hex(look.shirt); g.fillRect(0, 0, w, h); noise(g, w, h, 4000, 0.02); sideShade();
      const vest = hex(cloth), yA = 0.405;
      g.fillStyle = vest; g.fillRect(0, Y(yA), w, h);                                                              // 겨드랑이 아래는 빙 둘러 조끼
      g.fillRect(0, 0, w * 0.17, Y(yA) + 1); g.fillRect(w * 0.83, 0, w * 0.17, Y(yA) + 1);                          // 등판
      for (const s of [-1, 1]) {
        b.poly([[s * 0.165, yA], [s * 0.132, 0.47], [s * 0.118, 0.53], [s * 0.108, yN], [s * neckW, yN], [s * 0.004, 0.275], [s * 0.004, yA - 0.01]], vest);   // 앞판 어깨끈
        b.line([[s * neckW, yN], [s * 0.004, 0.275]], 'rgba(90,90,100,.9)', 2);                                    // 새틴 테두리
        b.line([[s * 0.165, yA], [s * 0.132, 0.47], [s * 0.118, 0.53], [s * 0.108, yN]], 'rgba(90,90,100,.7)', 1.5);
      }
      b.line([[0, yN], [0, 0.28]], 'rgba(0,0,0,.14)', 5); b.line([[0.006, yN], [0.006, 0.28]], 'rgba(0,0,0,.2)', 1);  // 셔츠 단추줄
      for (let y = 0.5; y > 0.3; y -= 0.06) b.dot(0, y, 0.003, 'rgba(205,205,210,.95)');
      b.line([[0, 0.275], [0, -0.01]], 'rgba(70,70,80,.9)', 1.5);
      for (let y = 0.235; y > 0; y -= 0.062) { b.dot(0.006, y, 0.006, 'rgba(196,160,84,1)'); b.dot(0.005, y + 0.001, 0.003, 'rgba(240,214,150,.9)'); }
      for (const s of [-1, 1]) b.line([[s * 0.06, 0.1], [s * 0.13, 0.108]], 'rgba(90,90,100,.8)', 1.5);           // 조끼 주머니
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, Y(yA), w * 0.17, h); g.fillRect(w * 0.83, Y(yA), w * 0.17, h);
      b.blob(0, 0.2, 0.12, 0.2, 0xffffff, 0.05);
    }
    noise(g, w, h, 9000, 0.03);
  });
}
function badgeTexture(text) {
  return P3D.canvasTex(256, 96, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f1dc9c'); gr.addColorStop(0.5, '#d6b25a'); gr.addColorStop(1, '#b08a36');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(80,56,10,.8)'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#231a0c'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 46px "IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif';
    g.fillText(text, w / 2, h / 2 + 3, w - 30);
  });
}

/* ═════════════ 손 ═════════════
 * 손 좌표: 원점 = 손목 관절, +z 손끝, +y 손등, 엄지는 오른손(m = +1)에서 +x 쪽. 왼손은 x 를 뒤집어 만든다.
 * 뼈 16개(손바닥, 네 손가락 × 3마디, 엄지 × 3마디)를 가진 메시 하나를 CPU 에서 스키닝한다. 관절 고리는 두 뼈에
 * 반반 묶여 있어 굽혀도 틈이 벌어지지 않는다. 자세가 변하는 동안에만 다시 계산하므로 평소 비용은 0 이다. */
const FINGERS = [                            // 손허리 관절 위치, 벌어진 각, 마디 길이, 굵기
  { x: 0.0272, z: 0.090, splay: 0.06, len: [0.039, 0.023, 0.019], r: 0.0096 },
  { x: 0.0088, z: 0.094, splay: 0.0, len: [0.043, 0.027, 0.020], r: 0.0099 },
  { x: -0.0096, z: 0.090, splay: -0.06, len: [0.040, 0.025, 0.019], r: 0.0093 },
  { x: -0.0265, z: 0.082, splay: -0.14, len: [0.032, 0.018, 0.017], r: 0.0083 }];
const THUMB = { x: 0.0215, y: -0.009, z: 0.021, len: [0.040, 0.030, 0.026], r: 0.0122, rest: [0.26, 0.62, -0.9] };
const NANG = 21;                             // 손가락 4 × [mcp, pip, dip, 벌림] + 엄지 [굽힘, 벌림, 비틂, mcp, ip]

const POSES = {
  open:    { f: [[0.05, 0.06, 0.04], [0.03, 0.05, 0.03], [0.05, 0.06, 0.04], [0.08, 0.08, 0.05]], spread: [0.08, 0, -0.06, -0.14], thumb: [-0.3, -0.03, 0, 0.05, 0.05], tilt: 0.05, fwd: 0.068 },
  flat:    { f: [[0.02, 0.03, 0.02], [0.01, 0.03, 0.02], [0.02, 0.03, 0.02], [0.03, 0.04, 0.03]], spread: [-0.05, 0, 0.05, 0.13], thumb: [0.1, -0.4, 0.1, 0.1, 0.05], tilt: 0.02, fwd: 0.068 },
  relaxed: { f: [[0.26, 0.52, 0.34], [0.32, 0.56, 0.36], [0.38, 0.60, 0.38], [0.44, 0.62, 0.38]], spread: [0.0, 0, 0.0, -0.03], thumb: [0.18, -0.2, 0.1, 0.2, 0.25], tilt: 0.2, fwd: 0.066 },
  pinch:   { f: [[1.0, 0.85, 0.4], [1.05, 0.9, 0.4], [1.25, 1.1, 0.5], [1.35, 1.15, 0.5]], spread: [0, 0, 0, 0], thumb: [0.7, -0.3, 0.5, 0.35, 0.3], tilt: 0.1, fwd: 0.074, tips: true },
  /* 칩 기둥 쥐기: 검지·중지·약지가 저쪽 옆면, 엄지가 이쪽 옆면에 닿는다. 접점(at) = 기둥의 축, 손끝 높이. 기둥은 손바닥 밑으로 38 mm 까지 들어간다 */
  chips:   { f: [[0.647, 1.025, 0.615], [0.512, 1.261, 0.757], [0.618, 1.139, 0.683], [0.738, 1.289, 0.773]], spread: [-0.12, -0.12, 0.12, 0.12], thumb: [0.466, 0.276, 0.327, 0.642, 0.668], tilt: -0.301, at: [0.0099, -0.0621, 0.0904], fwd: 0.09 },
  chipsOpen: { f: [[0.50, 1.0, 0.60], [0.37, 1.22, 0.74], [0.47, 1.11, 0.67], [0.60, 1.26, 0.76]], spread: [-0.12, -0.12, 0.12, 0.12], thumb: [0.33, 0.30, 0.327, 0.56, 0.60], tilt: -0.301, at: [0.0099, -0.0621, 0.0904], fwd: 0.09 },
  /* 카드 끝 집기: 검지 끝은 카드 위, 엄지 끝은 그 옆 3 cm 의 가까운 변에 닿고 나머지 세 손가락은 접는다. 접점(at) = 두 끝의 가운데 */
  pick:    { f: [[1.377, 0.514, 0.202], [1.15, 1.35, 0.75], [1.25, 1.45, 0.8], [1.3, 1.45, 0.8]], spread: [0.12, 0, 0, 0], thumb: [0.276, 0.352, 0.328, 0.045, 0.107], tilt: 0.108, at: [0.0409, -0.0788, 0.0781], fwd: 0.0781 },
  hold:    { f: [[0.95, 1.2, 0.7], [1.0, 1.25, 0.7], [1.05, 1.28, 0.7], [1.1, 1.3, 0.7]], spread: [0, 0, 0, -0.03], thumb: [0.55, -0.45, 0.4, 0.5, 0.5], tilt: 0.08, fwd: 0.066 },
  point:   { f: [[0.06, 0.05, 0.03], [1.25, 1.45, 0.8], [1.3, 1.5, 0.8], [1.35, 1.5, 0.8]], spread: [0, 0, 0, 0], thumb: [0.6, -0.5, 0.5, 0.6, 0.6], tilt: 0.1, fwd: 0.066 },
  fist:    { f: [[1.35, 1.6, 0.9], [1.4, 1.65, 0.9], [1.4, 1.65, 0.9], [1.45, 1.6, 0.9]], spread: [0, 0, 0, 0], thumb: [0.65, -0.55, 0.5, 0.7, 0.7], tilt: 0.05, fwd: 0.06 },
  tap:     { f: [[0.5, 0.35, 0.2], [0.52, 0.36, 0.2], [1.1, 1.35, 0.7], [1.2, 1.4, 0.7]], spread: [0.03, -0.03, 0, 0], thumb: [0.5, -0.45, 0.4, 0.5, 0.5], tilt: 0.3, fwd: 0.085 },
};

const hb = { G: [], S: [], e: new T.Euler(), q: new QT(), q2: new QT(), v: new V3(), one: new V3(1, 1, 1), m: new M4() };
for (let i = 0; i < 16; i++) { hb.G.push(new M4()); hb.S.push(new M4()); }

function poseAngles(p, out) {                // 자세 표 → 관절각 배열
  for (let f = 0; f < 4; f++) { out[f * 4] = p.f[f][0]; out[f * 4 + 1] = p.f[f][1]; out[f * 4 + 2] = p.f[f][2]; out[f * 4 + 3] = p.spread[f]; }
  for (let k = 0; k < 5; k++) out[16 + k] = p.thumb[k];
  return out;
}
function computeBones(m, ang, G) {           // 관절각 → 뼈의 손 좌표계 행렬
  const { e, q, q2, v, one, m: tm } = hb;
  G[0].identity();
  for (let f = 0; f < 4; f++) {
    const F = FINGERS[f], b = 1 + f * 3, a = f * 4;
    q.setFromEuler(e.set(ang[a], m * (F.splay + ang[a + 3]), 0, 'YXZ'));
    G[b].compose(v.set(m * F.x, -0.001, F.z), q, one);
    tm.makeRotationX(ang[a + 1]).setPosition(0, 0, F.len[0]); G[b + 1].multiplyMatrices(G[b], tm);
    tm.makeRotationX(ang[a + 2]).setPosition(0, 0, F.len[1]); G[b + 2].multiplyMatrices(G[b + 1], tm);
  }
  q.setFromEuler(e.set(THUMB.rest[0], m * THUMB.rest[1], m * THUMB.rest[2], 'YXZ'));
  q2.setFromEuler(e.set(ang[16], m * ang[17], m * ang[18], 'YXZ')); q.multiply(q2);
  G[13].compose(v.set(m * THUMB.x, THUMB.y, THUMB.z), q, one);
  tm.makeRotationX(ang[19]).setPosition(0, 0, THUMB.len[0]); G[14].multiplyMatrices(G[13], tm);
  tm.makeRotationX(ang[20]).setPosition(0, 0, THUMB.len[1]); G[15].multiplyMatrices(G[14], tm);
}

/* 손 한 종류(오른손/왼손 × 정밀도)의 기준 자세 데이터 */
function handRig(m, hi) {
  return once('rig' + m + (hi ? 'h' : 'l'), () => {
    const rad = hi ? 10 : 8, zero = new Float32Array(NANG), G0 = [];
    computeBones(m, zero, hb.G);
    for (let i = 0; i < 16; i++) G0.push(hb.G[i].clone());
    const inv = G0.map(g => g.clone().invert());
    const pos = [], col = [], bA = [], bB = [], wA = [], idx = [], v = new V3();
    const push = (bone, x, y, z, parent, w, c) => {
      v.set(x, y, z).applyMatrix4(G0[bone]); pos.push(v.x, v.y, v.z);
      bA.push(bone); bB.push(parent); wA.push(w); col.push(c[0], c[1], c[2]);
      return pos.length / 3 - 1;
    };
    const SKIN = [1, 1, 1], NAIL = [1.3, 1.13, 1.12], EDGE = [1.52, 1.44, 1.38], KNUCK = [0.93, 0.83, 0.82], PALM = [1.1, 0.95, 0.92], PAD = [1.13, 0.93, 0.9];
    /* 손가락 하나: 마디마다 고리를 쌓는다(마디의 로컬 +y 가 손등 쪽, 고리의 첫 꼭짓점이 손등 한가운데).
     *   관절 고리는 등 쪽이 도드라지고(너클) 바닥 쪽은 주름으로 들어가며, 마디 가운데는 바닥 쪽 살이 도톰하다.
     *   끝마디는 손톱 자리가 평평하고 지문 쪽이 도톰하며, 끝은 고리를 좁혀 가며 둥글게 막는다(원뿔이 아니라 뭉툭한 반타원).
     *   손톱은 끝마디 등 쪽 면을 그대로 따라 0.35 mm 떠 있는 작은 판이다(가장자리가 또렷하게 보이고, 끝은 손끝보다 조금 나와 있다). */
    const digit = (bones, lens, r, parent, taper, thumb) => {
      const rings = [], locs = [], wx = thumb ? 1.1 : 1, wy = thumb ? 0.84 : 0.9;      // 엄지 끝마디는 넓고 납작하다
      const ring = (bone, par, w, z, rr, kind, flat) => {    // kind: 0 마디 가운데, 1 관절, 2 끝마디, 3 끝마감, 4 손허리 관절(손바닥의 너클이 덮는다)
        const out = [], loc = [], sx = flat ? wx : 1, sy0 = flat ? wy : 0.9;
        for (let j = 0; j < rad; j++) {
          const g = PI / 2 + j / rad * 2 * PI, cx = Math.cos(g), sy = Math.sin(g), dorsal = sy > 0.45, palmar = sy < -0.3;
          let ky = 1, c = palmar ? PALM : SKIN;
          if (kind === 1) { if (dorsal) { ky = 1.09; c = KNUCK; } else if (palmar) ky = 0.93; }
          else if (kind === 0) { if (palmar) ky = 1.07; }
          else if (kind === 2 || kind === 3) { if (dorsal) ky = kind === 3 ? 0.8 : 0.93; else if (palmar) { ky = kind === 3 ? 1.04 : 1.08; c = PAD; } }
          const x = cx * rr * sx, y = sy * rr * sy0 * ky;
          out.push(push(bone, x, y, z, par, w, c)); loc.push([x, y, z]);
        }
        rings.push(out); locs.push(loc);
      };
      for (let s = 0; s < 3; s++) {
        const par = s === 0 ? parent : bones[s - 1], fr = s < 2 ? (hi ? [0, 0.5] : [0]) : [0, 0.5, 0.84];   // 멀리서 보는 손은 마디 가운데 고리를 뺀다
        for (const t of fr) {
          const k = s * 2 + (t === 0 ? 0 : t === 0.5 ? 1 : 2);
          ring(bones[s], par, t === 0 ? 0.5 : 1, t * lens[s], r * taper[k] * (t === 0 ? 1.07 : 1), t === 0 ? (s === 0 ? 4 : 1) : s < 2 ? 0 : 2, s === 2 && t > 0);
        }
      }
      const z0 = 0.84 * lens[2], zA = lens[2] + r * 0.28, rT = r * taper[6], nr = rings.length;
      for (const f of (hi ? [0.62, 1.12] : [0.88])) ring(bones[2], bones[2], 1, z0 + (zA - z0) * Math.sin(f), rT * Math.cos(f), 3, true);
      for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < rad; j++) {
        const a = rings[i][j], b = rings[i][(j + 1) % rad], c = rings[i + 1][j], d = rings[i + 1][(j + 1) % rad];
        idx.push(a, b, c, b, d, c);
      }
      const tip = push(bones[2], 0, -r * 0.08, zA, bones[2], 1, PAD), last = rings[rings.length - 1];
      for (let j = 0; j < rad; j++) idx.push(last[j], last[(j + 1) % rad], tip);
      /* 손톱: 끝마디의 고리 넷(관절 · 가운데 · 0.84 · 첫 끝마감) 사이를 따라가는 3×3 판 */
      const side = hi ? 1 : 0.8, mix = (A, B, k) => [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k];
      const col = (L, j) => j === 1 ? L[0] : mix(L[0], L[j === 0 ? rad - 1 : 1], side);          // j: 0 = 고리의 마지막 쪽(각이 작은 쪽), 2 = 다음 쪽
      const rows = [[nr - 3, nr - 2, 0.8], [nr - 1, nr - 1, 0], [nr - 1, nr, 0.72]].map((q, i) => {
        const row = [];
        for (let j = 0; j < 3; j++) {
          const v = mix(col(locs[q[0]], j), col(locs[q[1]], j), q[2]), l = Math.hypot(v[0], v[1]) || 1, lift = 0.00035 + 0.0003 * i * i / 4;
          row.push(push(bones[2], v[0] + v[0] / l * lift, v[1] + v[1] / l * lift + (i === 2 ? 0.0003 : 0), v[2], bones[2], 1, i === 2 ? EDGE : NAIL));
        }
        return row;
      });
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) idx.push(rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
    };
    for (let f = 0; f < 4; f++) digit([1 + f * 3, 2 + f * 3, 3 + f * 3], FINGERS[f].len, FINGERS[f].r, 0, [1, 0.98, 0.95, 0.91, 0.88, 0.85, 0.79], false);
    digit([13, 14, 15], THUMB.len, THUMB.r, 0, [1.4, 1.2, 1.0, 0.92, 0.9, 0.9, 0.84], true);
    /* 손바닥: 손목에서 손허리까지 단면을 쌓는다. 손등 쪽 꼭짓점은 네 손가락 뿌리의 x 에 맞춰 놓아, 끝의 두 단면에서 너클이 솟고 그 사이가 꺼진다 */
    /* 첫 단면은 관절 뒤로 둥글게 오므린다: 손목이 크게 꺾여도 손의 뒤끝이 아래팔 끝(wrist) 밖으로 비어져 나와 인형 관절처럼 보이지 않는다 */
    const PR = [[-0.009, 0.0195, 0.0105, 0.0112], [0.004, 0.0292, 0.0152, 0.0178], [0.03, 0.036, 0.0135, 0.0172], [0.06, 0.0395, 0.012, 0.0146], [0.082, 0.039, 0.0108, 0.0122], [0.0925, 0.0368, 0.0097, 0.0092], [0.0992, 0.0335, 0.006, 0.0056]];   // 끝의 두 단면이 손허리뼈 머리(너클)를 둥글게 감싼다
    const DEG = PI / 180, PG = (hi ? [16, 36, 53, 68, 83, 90.5, 98, 111.5, 125, 143, 163, 198, 226, 256, 286, 316, 343] : [24, 53, 68, 83, 98, 111.5, 125, 155, 204, 250, 292, 336]).map(d => d * DEG);
    const KN = hi ? { 2: 1, 4: 1, 6: 1, 8: 1, 3: -1, 5: -1, 7: -1 } : { 1: 1, 3: 1, 4: 1, 6: 1, 2: -1, 5: -1 }, prad = PG.length;
    const prings = PR.map((r, ri) => {
      const ring = [];
      for (let j = 0; j < prad; j++) {
        const g = PG[j], cx = Math.cos(g), sy = Math.sin(g);
        let x = Math.sign(cx) * Math.pow(Math.abs(cx), 0.7) * r[1], y = Math.sign(sy) * Math.pow(Math.abs(sy), 0.7) * (sy > 0 ? r[2] : r[3]), z = r[0], c = y < -0.004 ? PALM : SKIN;
        if (ri >= 4 && x < 0) z -= 0.011 * (x / 0.04) * (x / 0.04);                    // 새끼손가락 쪽은 짧다
        if (y < 0 && x > 0.004) y -= 0.0055 * gauss(z - 0.026, 0.022) * sstep(0.004, 0.03, x);   // 엄지 두덩
        if (y < 0 && x < -0.008) y -= 0.0022 * gauss(z - 0.02, 0.024) * sstep(0.008, 0.03, -x);  // 새끼 두덩
        if (KN[j] && ri >= 3) {                                                          // 너클과 그 사이 골, 손등의 힘줄 자리
          const k = ri === 4 ? 0.8 : ri === 5 ? 1 : ri === 6 ? 0.5 : 0.25;
          if (KN[j] > 0) { y += 0.0013 * k; if (ri >= 4) c = KNUCK; } else y -= 0.0004 * k;
        }
        ring.push(push(0, m * x, y - 0.0015, z, 0, 1, c));
      }
      return ring;
    });
    const flip = m < 0;                                                                // 왼손은 x 를 뒤집었으므로 면 방향도 뒤집는다
    for (let i = 0; i < prings.length - 1; i++) for (let j = 0; j < prad; j++) {
      const a = prings[i][j], b = prings[i][(j + 1) % prad], c = prings[i + 1][j], d = prings[i + 1][(j + 1) % prad];
      flip ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c);
    }
    const capA = push(0, 0, -0.002, -0.0125, 0, 1, SKIN), capB = push(0, 0, -0.002, 0.1012, 0, 1, SKIN), pl = prings.length - 1;
    for (let j = 0; j < prad; j++) {
      const a = prings[0][j], b = prings[0][(j + 1) % prad], c = prings[pl][j], d = prings[pl][(j + 1) % prad];
      flip ? idx.push(capA, a, b, capB, d, c) : idx.push(capA, b, a, capB, c, d);
    }
    const base = new Float32Array(pos), geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const rig = { m, base, nrm: new Float32Array(geo.attributes.normal.array), bA: Uint8Array.from(bA), bB: Uint8Array.from(bB), wA: new Float32Array(wA),
      index: geo.index, color: new T.Float32BufferAttribute(col, 3), inv, n: base.length / 3, poses: {} };
    geo.dispose();
    return rig;
  });
}
/* 관절각대로 꼭짓점을 옮겨 pos/nrm 배열에 쓴다 */
function skinHand(rig, ang, pos, nrm) {
  const { G, S } = hb;
  computeBones(rig.m, ang, G);
  for (let i = 0; i < 16; i++) S[i].multiplyMatrices(G[i], rig.inv[i]);
  const { base, bA, bB, wA, n } = rig, n0 = rig.nrm;
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const x = base[o], y = base[o + 1], z = base[o + 2], a = S[bA[i]].elements, w = wA[i];
    let px = a[0] * x + a[4] * y + a[8] * z + a[12], py = a[1] * x + a[5] * y + a[9] * z + a[13], pz = a[2] * x + a[6] * y + a[10] * z + a[14];
    const u = n0[o], v = n0[o + 1], t = n0[o + 2];
    let nx = a[0] * u + a[4] * v + a[8] * t, ny = a[1] * u + a[5] * v + a[9] * t, nz = a[2] * u + a[6] * v + a[10] * t;
    if (w < 1) {
      const b = S[bB[i]].elements, k = 1 - w;
      px = px * w + (b[0] * x + b[4] * y + b[8] * z + b[12]) * k; py = py * w + (b[1] * x + b[5] * y + b[9] * z + b[13]) * k; pz = pz * w + (b[2] * x + b[6] * y + b[10] * z + b[14]) * k;
      nx = nx * w + (b[0] * u + b[4] * v + b[8] * t) * k; ny = ny * w + (b[1] * u + b[5] * v + b[9] * t) * k; nz = nz * w + (b[2] * u + b[6] * v + b[10] * t) * k;
    }
    pos[o] = px; pos[o + 1] = py; pos[o + 2] = pz; nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz;
  }
}
/* 자세별 접점: 손을 평평한 면에 얹었을 때 그 면에 닿는 평면(가장 낮은 꼭짓점을 지남) 위, 손바닥 가운데 아래.
 * 'pinch' 처럼 tips 가 켜진 자세는 엄지와 검지·중지 끝이 만나는 곳을 접점으로 삼는다. → {c:[x,y,z], tilt} */
function poseContact(rig, name) {
  if (rig.poses[name]) return rig.poses[name];
  const p = POSES[name], ang = poseAngles(p, new Float32Array(NANG)), pos = new Float32Array(rig.n * 3), nrm = new Float32Array(rig.n * 3);
  skinHand(rig, ang, pos, nrm);
  const cy = Math.cos(p.tilt), sz = Math.sin(p.tilt);
  let low = -0.0182 * cy;                                                              // 손목 관절도 면에 닿지 않게
  for (let i = 0; i < rig.n; i++) low = Math.min(low, pos[i * 3 + 1] * cy + pos[i * 3 + 2] * sz);
  let x = 0, z = p.fwd;
  if (p.tips) {
    const a = new V3(0, 0, THUMB.len[2]).applyMatrix4(hb.G[15]), b = new V3(0, 0, FINGERS[0].len[2]).applyMatrix4(hb.G[3]), c = new V3(0, 0, FINGERS[1].len[2]).applyMatrix4(hb.G[6]);
    b.lerp(c, 0.5).lerp(a, 0.5); x = b.x; z = b.z;
  }
  if (p.at) return (rig.poses[name] = { ang, c: [p.at[0] * rig.m, p.at[1], p.at[2]], tilt: p.tilt });
  return (rig.poses[name] = { ang, c: [x, (low - z * sz) / cy, z], tilt: p.tilt });
}

/* 그 관절각의 손 메시가 손 좌표계의 방향 d 로 가장 멀리 나간 거리(손을 면에 정확히 얹는 데 쓴다) */
function handExtent(m, ang, dx, dy, dz) {
  const rig = handRig(m < 0 ? -1 : 1, true);
  if (!rig.tp) { rig.tp = new Float32Array(rig.n * 3); rig.tn = new Float32Array(rig.n * 3); }
  const p = rig.tp;
  skinHand(rig, ang, p, rig.tn);
  let best = -1e9;
  for (let i = 0, o = 0; i < rig.n; i++, o += 3) { const d = p[o] * dx + p[o + 1] * dy + p[o + 2] * dz; if (d > best) best = d; }
  return best;
}

/* 그 관절각의 손 메시 꼭짓점들을 손 좌표로 out 에 채운다(뼈 b0..b1 에 주로 묶인 것만) → 개수. 손이 무엇에 닿는지·파고드는지 재는 데 쓴다.
 * dense 면 그 꼭짓점들로만 이루어진 삼각형마다 변의 가운데 셋과 무게중심도 넣는다(꼭짓점 사이로 얇은 것이 파고드는지까지 보려고) */
/* 내가 카드를 쪼는 동안 눈(eye)과 카드(pts) 사이로 들어온 남의 팔을 비쳐 보이게 한다. 매 프레임 부르고, veil(null) 이면 모두 되돌린다 */
const VEIL = { on: false, hook: false, eye: new V3(), pts: [] }, vd = new V3(), vp = new V3();
function veiled(a) {                             // 이 팔이 시선을 가리나
  const C = a.caps, e = VEIL.eye;
  if (Math.hypot(C[18 * 8] - e.x, C[18 * 8 + 2] - e.z) > 0.9 && Math.hypot(C[0] - e.x, C[2] - e.z) > 0.9) return false;
  for (const q of VEIL.pts) {
    vd.subVectors(q, e); const D = vd.length(); vd.divideScalar(D || 1);
    for (let i = 0; i < NC; i++) {
      const o = i * CS, r = C[o + 6] + (a.veil ? 0.03 : 0.018);
      for (let s = 0, n = i < 18 ? 2 : 9; s <= n; s++) {
        const t = s / n; vp.set(C[o] + (C[o + 3] - C[o]) * t - e.x, C[o + 1] + (C[o + 4] - C[o + 1]) * t - e.y, C[o + 2] + (C[o + 5] - C[o + 2]) * t - e.z);
        const k = vp.dot(vd); if (k > -0.03 && k < D - 0.045 && vp.lengthSq() - k * k < r * r) return true;
      }
    }
  }
  return false;
}
function veilStep(dt) {
  let any = VEIL.on;
  for (const a of ARMS) {
    if (a.self) continue;
    const want = VEIL.on && a.caps && a.live && veiled(a) ? 1 : 0; a.veil = a.veil || 0;
    if (!want && !a.veil) continue;
    a.veil = Math.max(0, Math.min(1, a.veil + (want ? 1 : -1) * dt / 160)); any = true;
    if (!a.ghost) a.ghost = new Map();
    for (const root of [a.sh, a.upper, a.fore, a.hand.group]) root && root.traverse(m => {
      if (!m.isMesh || Array.isArray(m.material)) return;
      const solid = m.userData.solid || m.material;
      if (!a.veil) { if (m.userData.solid) { if (m.material === a.ghost.get(solid)) m.material = solid; m.userData.solid = null; } return; }
      let g = a.ghost.get(solid);
      if (!g) { g = solid.clone(); g.onBeforeCompile = solid.onBeforeCompile; g.customProgramCacheKey = solid.customProgramCacheKey; g.transparent = true; g.depthWrite = false; a.ghost.set(solid, g); }
      if (m.material !== g) { m.userData.solid = solid; m.material = g; }
      g.opacity = 1 - 0.9 * a.veil;
    });
  }
  return any;
}
function veil(eye, pts) {
  VEIL.on = !!eye; if (eye) { VEIL.eye.copy(eye); VEIL.pts = pts; }
  if (!VEIL.hook) { VEIL.hook = true; P3D.onFrame(dt => veilStep(dt)); }
}
function handProbe(m, ang, b0, b1, out, dense) {
  const rig = handRig(m < 0 ? -1 : 1, true), { G, S } = hb;
  if (!rig.order) {                                                                    // 뼈별로 묶은 꼭짓점 차례(한 번만 만든다)
    const first = new Uint16Array(17), order = new Uint16Array(rig.n);
    for (let i = 0; i < rig.n; i++) first[rig.bA[i] + 1]++;
    for (let b = 0; b < 16; b++) first[b + 1] += first[b];
    const at = Uint16Array.from(first);
    for (let i = 0; i < rig.n; i++) order[at[rig.bA[i]]++] = i;
    rig.order = order; rig.first = first; rig.pp = new Float32Array(rig.n * 3); rig.ok = new Uint8Array(rig.n);
  }
  b0 = Math.max(0, b0); b1 = Math.min(15, b1);
  computeBones(rig.m, ang, G);
  for (let i = 0; i < 16; i++) S[i].multiplyMatrices(G[i], rig.inv[i]);
  const { base, bA, bB, wA, order, first, pp, ok } = rig, e = first[b1 + 1];
  let k = 0;
  for (let q = first[b0]; q < e; q++) {
    const i = order[q], o = i * 3, x = base[o], y = base[o + 1], z = base[o + 2], a = S[bA[i]].elements, w = wA[i];
    if (w < 1 && (bB[i] < b0 || bB[i] > b1)) { ok[i] = 0; continue; }                  // 범위 밖의 뼈에 반쯤 묶인 관절 고리(그 뼈를 굽혀도 거의 안 움직인다)는 뺀다
    let px = a[0] * x + a[4] * y + a[8] * z + a[12], py = a[1] * x + a[5] * y + a[9] * z + a[13], pz = a[2] * x + a[6] * y + a[10] * z + a[14];
    if (w < 1) {
      const b = S[bB[i]].elements, u = 1 - w;
      px = px * w + (b[0] * x + b[4] * y + b[8] * z + b[12]) * u; py = py * w + (b[1] * x + b[5] * y + b[9] * z + b[13]) * u; pz = pz * w + (b[2] * x + b[6] * y + b[10] * z + b[14]) * u;
    }
    out[k++] = px; out[k++] = py; out[k++] = pz;
    if (dense) { pp[o] = px; pp[o + 1] = py; pp[o + 2] = pz; ok[i] = 1; }
  }
  if (dense) {
    const ix = rig.index.array, nt = ix.length;
    for (let t = 0; t < nt; t += 3) {
      const i0 = ix[t], i1 = ix[t + 1], i2 = ix[t + 2];
      if (bA[i0] < b0 || bA[i0] > b1 || bA[i1] < b0 || bA[i1] > b1 || bA[i2] < b0 || bA[i2] > b1 || !ok[i0] || !ok[i1] || !ok[i2]) continue;
      const a = i0 * 3, b = i1 * 3, c = i2 * 3;
      const ax = pp[a], ay = pp[a + 1], az = pp[a + 2], bx = pp[b], by = pp[b + 1], bz = pp[b + 2], cx = pp[c], cy = pp[c + 1], cz = pp[c + 2];
      out[k++] = (ax + bx) / 2; out[k++] = (ay + by) / 2; out[k++] = (az + bz) / 2;
      out[k++] = (bx + cx) / 2; out[k++] = (by + cy) / 2; out[k++] = (bz + cz) / 2;
      out[k++] = (cx + ax) / 2; out[k++] = (cy + ay) / 2; out[k++] = (cz + az) / 2;
      out[k++] = (ax + bx + cx) / 3; out[k++] = (ay + by + cy) / 3; out[k++] = (az + bz + cz) / 3;
    }
  }
  return k / 3;
}

/* 손 한 개: 메시 + 접점 노드 + 자세 전환 상태 */
function makeHand(m, hi, mat) {
  const rig = handRig(m, hi), geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(rig.base), 3));
  geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(rig.nrm), 3));
  geo.setAttribute('color', rig.color); geo.setIndex(rig.index);
  geo.boundingSphere = new T.Sphere(new V3(0, -0.01, 0.08), 0.14);
  const mesh = new T.Mesh(geo, mat); mesh.castShadow = true;
  const group = new T.Group(), grip = new T.Object3D();
  group.add(mesh, grip);
  const st = poseContact(rig, 'relaxed');
  const h = { m, rig, group, mesh, grip, geo, pose: 'relaxed',
    ang: new Float32Array(st.ang), from: new Float32Array(NANG), to: st.ang,
    c: new V3().fromArray(st.c), cFrom: new V3(), cTo: new V3().fromArray(st.c), tilt: st.tilt, tiltFrom: 0, tiltTo: st.tilt, t: 1, dur: 1, dirty: true };
  return h;
}
function setHandPose(h, name, ms) {
  if (!POSES[name]) name = 'relaxed';
  if (h.pose === name && h.t >= 1) return;
  const st = poseContact(h.rig, name);
  h.pose = name; h.from.set(h.ang); h.to = st.ang; h.cFrom.copy(h.c); h.cTo.fromArray(st.c); h.tiltFrom = h.tilt; h.tiltTo = st.tilt;
  h.t = 0; h.dur = Math.max(1, (ms === undefined ? 170 : ms) * P3D.speed * (P3D.reduced ? 0.01 : 1));
}
function stepHand(h, dt) {
  if (h.t < 1) {
    h.t = Math.min(1, h.t + dt / h.dur);
    const e = h.t * h.t * (3 - 2 * h.t), a = h.ang, f = h.from, t = h.to;
    for (let i = 0; i < NANG; i++) a[i] = f[i] + (t[i] - f[i]) * e;
    h.c.lerpVectors(h.cFrom, h.cTo, e); h.tilt = lerp(h.tiltFrom, h.tiltTo, e);
    h.dirty = true;
  }
  if (h.dirty) {
    h.dirty = false;
    skinHand(h.rig, h.ang, h.geo.attributes.position.array, h.geo.attributes.normal.array);
    if (h.taper) {                                         // 손목 쪽으로 갈수록 가늘게: 손목이 꺾여도 테두리가 소매를 뚫지 않는다
      const P = h.geo.attributes.position.array;
      for (let i = 0; i < P.length; i += 3) if (P[i + 2] < 0.02) { const k = lerp(h.taper, 1, clamp((P[i + 2] + 0.016) / 0.036, 0, 1)); P[i] *= k; P[i + 1] *= k; }
    }
    h.geo.attributes.position.needsUpdate = true; h.geo.attributes.normal.needsUpdate = true;
    h.grip.position.copy(h.c); h.grip.rotation.x = h.tilt;
  }
}

/* ═════════════ 차림새(look) ═════════════ */
const BUILDS = {
  m: { sx: 0.176, sr: 0.056, arm: 1, neck: 0.052, head: 1, jaw: 1 },
  f: { sx: 0.152, sr: 0.047, arm: 0.86, neck: 0.043, head: 0.955, jaw: 0 },
};
/* 기존 키(extra)만 주어져도 네 사람이 확실히 달라 보이도록, extra 별로 준비한 차림을 차례로 돌려 쓴다 */
const PRESETS = {
  glasses: [{ build: 'm', top: 'jacket', hairStyle: 'short', glasses: 'clear', tie: 0x6e1f2b, shirt: 0xdde4ee },
            { build: 'f', top: 'jacket', hairStyle: 'bob', glasses: 'clear', tie: false, shirt: 0xece6dc }],
  long:    [{ build: 'f', top: 'blouse', hairStyle: 'long', earrings: true },
            { build: 'f', top: 'sweater', hairStyle: 'long', shirt: false, headphones: true }],
  hat:     [{ build: 'm', top: 'hoodie', hairStyle: 'crew', hat: 'cap', beard: 'stubble', shirt: 0xd8d4cc },
            { build: 'm', top: 'jacket', hairStyle: 'crew', hat: 'fedora', tie: false, beard: 'stubble' }],
  '':      [{ build: 'm', top: 'sweater', hairStyle: 'swept', shirt: 0xe6e2da },
            { build: 'm', top: 'hoodie', hairStyle: 'short', shirt: 0xd8d4cc, headphones: true },
            { build: 'f', top: 'sweater', hairStyle: 'bun', shirt: false }],
};
const used = { glasses: 0, long: 0, hat: 0, '': 0 };
function resolveLook(role, given) {
  given = given || {};
  let base;
  if (role === 'dealer') base = { build: 'm', top: 'vest', suit: 0x141316, shirt: 0xf2eee6, skin: 0xe0b48f, hair: 0x15100d, hairStyle: 'short', bow: 0x101012, badge: '딜러', pants: 0x131316, extra: '' };
  else if (role === 'self') base = Object.assign({ build: 'm', top: 'jacket', suit: 0x23262d, shirt: 0xe9e5dc, skin: 0xd9a47e, hair: 0x1a1512, hairStyle: 'short', tie: false, watch: false, pants: 0x1b1c21, extra: '' }, window.Me ? Me.self() : null);
  else {
    const ex = PRESETS[given.extra] ? given.extra : '', list = PRESETS[ex];
    base = Object.assign({ suit: 0x26303f, skin: 0xd9a47e, hair: 0x1a1512, extra: ex, shirt: 0xe9e5dc, pants: 0x1d1e24 }, list[used[ex]++ % list.length]);
  }
  const L = Object.assign(base, given);
  if (L.extra === 'glasses' && L.glasses === undefined) L.glasses = 'clear';
  if (L.extra === 'hat' && L.hat === undefined) L.hat = 'cap';
  if (L.extra === 'long' && given.hairStyle === undefined && L.hairStyle !== 'bob') L.hairStyle = 'long';
  if (!BUILDS[L.build]) L.build = 'm';
  if (!HAIR_STYLES[L.hairStyle]) L.hairStyle = L.build === 'f' ? 'long' : 'short';
  if (L.hat && L.hairStyle !== 'long' && L.hairStyle !== 'bob') L.hairStyle = 'crew';       // 모자 밑으로 삐져나오지 않게
  if (!TOPS[L.top]) L.top = 'sweater';
  if (L.tie === undefined) L.tie = false;
  if (L.eyes === undefined) L.eyes = 0x3b2414;
  L.tone = skinTone(L.skin);                           // 화면에 쓰는 살색(조명 보정)
  if (L.lips === undefined) L.lips = shade(L.tone, L.build === 'f' ? 0.55 : 0.32, L.build === 'f' ? 0xb23a48 : 0x9c5248).getHex();
  if (L.pants === undefined) L.pants = 0x1d1e24;
  return L;
}
/* 윗옷별 소매·깃 구성: sleeve = 소매 색 출처, cuff = 소맷부리 색 출처와 굵기 */
const TOPS = {
  jacket:  { sleeve: 'suit', cuff: 'shirt', cuffR: 0.95, rough: 0.82 },
  vest:    { sleeve: 'shirt', cuff: 'shirt', cuffR: 1.06, rough: 0.7 },
  hoodie:  { sleeve: 'suit', cuff: 'rib', cuffR: 1.1, rough: 0.95 },
  sweater: { sleeve: 'suit', cuff: 'rib', cuffR: 1.06, rough: 0.92 },
  blouse:  { sleeve: 'suit', cuff: 'suit', cuffR: 1.04, rough: 0.55 },
};

/* 색은 모두 sRGB 로 적혀 있다고 보고 선형으로 바꿔 넣는다(캔버스 텍스처에 칠한 같은 색과 정확히 맞도록) */
/* 밝은 살색은 강한 조명 아래에서 분필처럼 뜬다: 채도를 올리고 조금 눌러 둔다 */
function skinTone(c) { const o = new T.Color(c), h = {}; o.getHSL(h); return o.setHSL(h.h, Math.min(0.72, h.s * 1.22 + 0.03), h.l * (h.l > 0.7 ? 0.93 : 0.97)).getHex(); }
function lin(c, k) { return new T.Color(c).convertSRGBToLinear().multiplyScalar(k === undefined ? CFG.albedo.cloth : k); }
function std(c, rough, extra) { return new T.MeshStandardMaterial(Object.assign({ color: lin(c), roughness: rough === undefined ? 0.8 : rough }, extra || {})); }
function skinStd(c, rough, extra) { return new T.MeshStandardMaterial(Object.assign({ color: lin(c, CFG.albedo.skin), roughness: rough }, extra || {})); }
function sharedMat(key, make) { return once('mat' + key, make); }

/* 여러 형상을 하나로 합친다(의자·다리처럼 움직이지 않는 묶음의 그리기 호출을 줄임). parts = [[geometry, Matrix4], …] */
function merge(parts) {
  const pos = [], nrm = [], uv = [], idx = [], v = new V3(), nm = new T.Matrix3();
  for (const [g, m] of parts) {
    const base = pos.length / 3, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nrm.push(v.x, v.y, v.z);
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) idx.push(base + i);
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3)); out.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
const mat4 = (x, y, z, rx, ry, rz, sx, sy, sz) => new M4().compose(new V3(x, y, z), new QT().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)), new V3(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy, sz === undefined ? (sx === undefined ? 1 : sx) : sz));
function span(a, b) {                        // 높이 1 인 원기둥을 a–b 사이에 걸치는 행렬
  const d = new V3().subVectors(b, a), l = d.length();
  return new M4().compose(new V3().addVectors(a, b).multiplyScalar(0.5), new QT().setFromUnitVectors(Y_AXIS, d.normalize()), new V3(1, l, 1));
}
function between(a, b) {                     // +y 축 캡슐을 a→b 로 세우는 행렬
  const d = new V3().subVectors(b, a).normalize();
  return new M4().compose(a, new QT().setFromUnitVectors(Y_AXIS, d), new V3(1, 1, 1));
}

/* 의자: 가죽 좌판·등받이(등받이는 어깨 위로 올라와 정면에서도 보인다) + 나무 다리 */
function chairGeos() {
  return once('chair', () => {
    const sq = (y0, y1, rx, rz, n) => loft([{ y: y0, rx: rx * 0.94, rf: rz * 0.94, n }, { y: y0 + 0.012, rx, rf: rz, n }, { y: y1 - 0.014, rx, rf: rz, n }, { y: y1, rx: rx * 0.93, rf: rz * 0.93, n }], 14, 0.004, 0);
    const back = loft([{ y: 0, rx: 0.2, rf: 0.03, n: 4 }, { y: 0.03, rx: 0.218, rf: 0.036, n: 4 }, { y: 0.36, rx: 0.232, rf: 0.04, n: 4 }, { y: 0.5, rx: 0.226, rf: 0.038, n: 3.6 }, { y: 0.565, rx: 0.2, rf: 0.032, n: 3 }, { y: 0.6, rx: 0.15, rf: 0.02, n: 2.6 }], 14, 0.004, 0);
    const leather = merge([[sq(0.405, 0.47, 0.235, 0.225, 4.5), mat4(0, 0, -0.1)], [back, mat4(0, 0.51, -0.36, -0.13)]]);
    const leg = new T.CylinderGeometry(0.02, 0.014, 0.42, 6), post = new T.CylinderGeometry(0.016, 0.018, 0.16, 6), rail = new T.BoxGeometry(0.4, 0.035, 0.4);
    const wood = merge([[rail, mat4(0, 0.4, -0.1)], [post, mat4(-0.17, 0.5, -0.335, -0.13)], [post, mat4(0.17, 0.5, -0.335, -0.13)],
      [leg, mat4(-0.19, 0.2, 0.09, 0.06, 0, 0.05)], [leg, mat4(0.19, 0.2, 0.09, 0.06, 0, -0.05)], [leg, mat4(-0.19, 0.2, -0.29, -0.08, 0, 0.05)], [leg, mat4(0.19, 0.2, -0.29, -0.08, 0, -0.05)]]);
    leg.dispose(); post.dispose(); rail.dispose(); back.dispose();
    return { leather, wood };
  });
}
/* 다리와 신발(바지 한 덩어리, 신발 한 덩어리) */
function legGeos() {
  return once('legs', () => {
    const thigh = capsule(0.078, 0.06, 0.44, 8), shin = capsule(0.056, 0.04, 0.40, 8), parts = [], shoes = [];
    const shoe = loft([{ y: 0, rx: 0.046, rf: 0.15, rb: 0.07, n: 2.6 }, { y: 0.03, rx: 0.048, rf: 0.15, rb: 0.072, n: 2.6 }, { y: 0.065, rx: 0.042, rf: 0.07, rb: 0.066, n: 2.3 }, { y: 0.085, rx: 0.038, rf: 0.04, rb: 0.055, n: 2.2 }], 12, 0.004, 0);
    for (const s of [-1, 1]) {
      const hip = new V3(s * 0.088, 0.515, HIP_Z + 0.03), knee = new V3(s * 0.115, 0.5, 0.31), ankle = new V3(s * 0.12, 0.1, 0.36);
      parts.push([thigh, between(hip, knee)], [shin, between(knee, ankle)]);
      shoes.push([shoe, mat4(s * 0.122, 0, 0.37, 0, s * -0.12, 0)]);
    }
    const out = { pants: merge(parts), shoes: merge(shoes) };
    thigh.dispose(); shin.dispose(); shoe.dispose();
    return out;
  });
}

/* ═════════════ 머리·얼굴 ═════════════ */
const EYE_R = 0.0128, EYE_X = 0.0315;
function eyeGeos() {
  return once('eyeGeos', () => ({
    ball: new T.SphereGeometry(EYE_R, 12, 5, 0, 2 * PI, 0, EYE_ARC).rotateX(PI / 2),
    upper: new T.SphereGeometry(EYE_R + 0.0011, 12, 4, 0, 2 * PI, 0, 1.1),      // 감아도 뒤쪽이 비지 않게 온 둘레
    lash: new T.SphereGeometry(EYE_R + 0.0014, 10, 1, 0, PI, 1.02, 0.1),
    lower: new T.SphereGeometry(EYE_R + 0.001, 10, 4, 0, PI, PI - 1.13, 1.13),
  }));
}
function noseGeo(hm) {
  return once('nose' + hm.geo.uuid, () => {
    const g = new T.SphereGeometry(1, 10, 9), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = (1 - y) / 2, rr = Math.hypot(x, z) || 1, cx = x / rr, cz = z / rr;
      const base = sstep(0.6, 0.86, t) * (1 - 0.35 * sstep(0.93, 1, t));              // 콧방울이 있는 아래쪽
      const w = lerp(0.0046, 0.0086, sstep(0.2, 0.75, t)) + 0.0072 * base;
      const prot = lerp(0.0045, 0.0225, Math.pow(sstep(0, 0.84, t), 1.5)) * (1 - 0.55 * sstep(0.87, 1, t));
      const Y = lerp(0.015, -0.0475, t), side = Math.abs(cx);
      /* 옆으로 갈수록 뒤로 물러나 코끝–콧방울이 한 덩어리의 둥근 세모꼴이 된다 */
      const zz = cz > 0 ? cz * prot * (1 - 0.42 * base * side * side) : cz * 0.004;
      p.setXYZ(i, cx * w * (0.25 + 0.75 * Math.min(1, rr * 1.6)), Y, hm.faceZ(0, Y) - 0.003 + zz * Math.min(1, rr * 1.6));
    }
    g.computeVertexNormals();
    return g;
  });
}
/* 눈썹: 얼굴 면을 따라 살짝 띄운 띠. 오른쪽(+x) 것을 만들고 왼쪽은 뒤집는다 */
function browGeo(hm, fem, side) {
  return once('brow' + hm.geo.uuid + fem + side, () => {
    const n = 7, pos = [], idx = [], th = fem ? 0.0024 : 0.0036;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = side * lerp(0.0105, 0.05, t), y = 0.0205 + 0.0042 * Math.sin(PI * Math.pow(t, 0.75)) - 0.0035 * t * t;
      const h = th * (0.55 + 0.45 * sstep(0, 0.3, t)) * (1 - 0.6 * sstep(0.5, 1, t));
      for (const k of [1, 0, -1]) { const yy = y + k * h; pos.push(x, yy, hm.faceZ(x, yy) + (k ? 0.0002 : 0.0019)); }
    }
    for (let i = 0; i < n; i++) for (let r = 0; r < 2; r++) {
      const a = i * 3 + r, b = a + 3;
      side > 0 ? idx.push(a, a + 1, b, a + 1, b + 1, b) : idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  });
}
/* 입: 꼭짓점 색으로 입술 → 살색이 번지는 띠. smile(-1…1)에 따라 입꼬리를 올리고 내린다(모형마다 따로 가짐) */
const MOUTH_N = 10, MOUTH_Y = -0.0665;
function makeMouth(hm, look) {
  const fem = look.build === 'f', hw = fem ? 0.0225 : 0.0245, hu = fem ? 0.0056 : 0.0044, hl = fem ? 0.0074 : 0.006;
  const cnt = (MOUTH_N + 1) * 5, pos = new Float32Array(cnt * 3), col = new Float32Array(cnt * 3), idx = [];
  const K = CFG.albedo.skin, skin = lin(look.tone, K), lip = lin(look.lips, K), dark = lin(shade(look.lips, -0.5).getHex(), K), cs = [skin, lip, dark, lip, skin];
  for (let i = 0; i <= MOUTH_N; i++) for (let r = 0; r < 5; r++) { const c = cs[r].clone(); if (r === 1 || r === 3) c.lerp(skin, 0.25 * Math.abs(i / MOUTH_N * 2 - 1)); col.set([c.r, c.g, c.b], (i * 5 + r) * 3); }
  for (let i = 0; i < MOUTH_N; i++) for (let r = 0; r < 4; r++) { const a = i * 5 + r, b = a + 5; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3)); geo.setIndex(idx);
  const mesh = new T.Mesh(geo, sharedMat('lips', () => new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 })));
  const m = { mesh, smile: 99 };
  m.set = s => {
    if (Math.abs(s - m.smile) < 0.01) return;
    m.smile = s;
    for (let i = 0; i <= MOUTH_N; i++) {
      const t = i / MOUTH_N * 2 - 1, at = Math.abs(t), x = t * hw * (1 + 0.1 * Math.max(0, s)), prof = 1 - Math.pow(at, 2.3);
      const yc = MOUTH_Y + s * 0.0052 * at * at - Math.max(0, s) * 0.0008 * (1 - at);
      const ys = [yc + hu * prof * (1 - 0.2 * gauss(t, 0.16)), yc + hu * prof * 0.5, yc, yc - hl * prof * 0.55, yc - hl * prof];
      const zo = [-0.0005, 0.0015, 0.0004, 0.0021, -0.0005];
      for (let r = 0; r < 5; r++) { const o = (i * 5 + r) * 3; pos[o] = x; pos[o + 1] = ys[r]; pos[o + 2] = hm.faceZ(x, ys[r]) + zo[r] * (0.35 + 0.65 * prof) - 0.0012 * at * at; }
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
  };
  m.set(0);
  return m;
}

function hatGeos(kind) {
  return once('hat' + kind, () => {
    if (kind === 'cap') {
      const crown = new T.SphereGeometry(1, 18, 8, 0, 2 * PI, 0, PI / 2), brim = new T.CylinderGeometry(1, 1, 1, 18, 1, false, -PI / 2, PI), btn = new T.SphereGeometry(0.008, 8, 6);
      const g = { a: merge([[crown, mat4(0, 0.038, -0.008, 0, 0, 0, 0.0855, 0.078, 0.107)], [btn, mat4(0, 0.116, -0.008)]]), b: merge([[brim, mat4(0, 0.045, 0.074, 0.2, 0, 0, 0.074, 0.005, 0.088)]]) };
      crown.dispose(); brim.dispose(); btn.dispose(); return g;
    }
    const V2 = (x, y) => new T.Vector2(x, y);
    const crown = new T.LatheGeometry([V2(0.0835, 0), V2(0.082, 0.045), V2(0.075, 0.078), V2(0.058, 0.094), V2(0.03, 0.09), V2(0.0001, 0.084)], 20);
    const brim = new T.LatheGeometry([V2(0.082, 0.002), V2(0.108, -0.004), V2(0.132, -0.003), V2(0.14, 0.004), V2(0.132, 0.001), V2(0.108, 0), V2(0.082, 0.006)], 20);
    const band = new T.CylinderGeometry(0.0842, 0.0846, 0.02, 20, 1, true);
    const g = { a: merge([[crown, mat4(0, 0.058, -0.008, -0.05, 0, 0, 0.98, 1, 1.2)], [brim, mat4(0, 0.058, -0.008, -0.05, 0, 0, 1, 1, 1.18)]]), b: merge([[band, mat4(0, 0.07, -0.0085, -0.05, 0, 0, 0.98, 1, 1.2)]]) };
    crown.dispose(); brim.dispose(); band.dispose(); return g;
  });
}
function glassesGeos() {
  return once('glasses', () => {
    const rim = new T.TorusGeometry(0.0205, 0.0016, 6, 20), bar = new T.CylinderGeometry(0.0013, 0.0013, 1, 6), parts = [];
    for (const s of [-1, 1]) {
      parts.push([rim, mat4(s * 0.0325, 0, 0, 0, 0, 0, 1.12, 0.92, 1)]);
      parts.push([bar, span(new V3(s * 0.0555, 0.004, 0), new V3(s * 0.0795, 0.002, -0.098))]);       // 다리는 귀 쪽으로 벌어진다
    }
    parts.push([bar, mat4(0, 0.006, 0, 0, 0, PI / 2, 1, 0.022, 1)]);
    const g = { frame: merge(parts), lens: new T.CircleGeometry(0.0205, 18) };
    rim.dispose(); bar.dispose(); return g;
  });
}
function phonesGeos() {
  return once('phones', () => {
    const band = new T.TorusGeometry(0.09, 0.0055, 5, 14, PI), cup = new T.CylinderGeometry(0.032, 0.034, 0.024, 12), pad = new T.TorusGeometry(0.027, 0.009, 5, 10);
    const a = [[band, mat4(0, 0, 0, 0, 0, 0, 1, 1.22, 1)]], b = [];
    for (const s of [-1, 1]) { a.push([cup, mat4(s * 0.094, -0.012, 0, 0, 0, PI / 2)]); b.push([pad, mat4(s * 0.08, -0.012, 0, 0, PI / 2, 0)]); }
    const g = { a: merge(a), b: merge(b) };
    band.dispose(); cup.dispose(); pad.dispose(); return g;
  });
}

function buildHead(look, B, M, own) {
  const hm = headModel(B.jaw), fem = look.build === 'f', style = HAIR_STYLES[look.hairStyle];
  const head = new T.Group(); head.rotation.order = 'YXZ';
  const skull = new T.Group(); skull.position.set(0, 0.05, 0.02); skull.scale.setScalar(B.head); head.add(skull);
  const faceTex = faceTexture(look, hm, style.line, style.none ? 0.2 : 0.94); own.push(faceTex);
  const faceMat = new T.MeshStandardMaterial({ map: faceTex, roughness: 0.6, color: new T.Color().setScalar(CFG.albedo.skin) }); own.push(faceMat);
  const hmesh = new T.Mesh(hm.geo, faceMat); hmesh.castShadow = true; skull.add(hmesh);
  /* 눈 */
  const eg = eyeGeos(), eyeMat = sharedMat('eye' + look.eyes, () => new T.MeshStandardMaterial({ map: eyeTexture(look.eyes), roughness: 0.08, color: new T.Color().setScalar(0.62) }));
  const lashMat = sharedMat('lash', () => std(0x140d0a, 0.7)), eyes = [];
  for (const s of [-1, 1]) {
    const eye = new T.Group(), es = fem ? 1.1 : 1; eye.position.set(s * EYE_X, 0, hm.faceZ(s * EYE_X, 0) - EYE_R * es + 0.0056); eye.scale.setScalar(es);
    const ball = new T.Mesh(eg.ball, eyeMat), upper = new T.Mesh(eg.upper, M.lid), lower = new T.Mesh(eg.lower, M.lid), lash = new T.Mesh(eg.lash, lashMat);
    upper.add(lash); eye.add(ball, upper, lower); skull.add(eye);
    eyes.push({ ball, upper, lower });
  }
  /* 코·귀 */
  const nose = new T.Mesh(noseGeo(hm), M.skin); skull.add(nose);
  const ball8 = once('ball8', () => new T.SphereGeometry(1, 10, 7));
  for (const s of [-1, 1]) {
    const ear = new T.Mesh(ball8, M.skin); ear.scale.set(0.0068, 0.029, 0.0165); ear.position.set(s * (hm.W(-0.018) + 0.0015), -0.019, -0.012); ear.rotation.set(-0.12, -s * 0.36, -s * 0.06); skull.add(ear);
    const hole = new T.Mesh(once('ball6', () => new T.SphereGeometry(1, 6, 4)), M.skinDark); hole.scale.set(0.003, 0.012, 0.006); hole.position.set(s * (hm.W(-0.018) + 0.0056), -0.016, -0.0085); hole.rotation.copy(ear.rotation); skull.add(hole);
    if (look.earrings) { const er = new T.Mesh(ball8, M.gold); er.scale.setScalar(0.0042); er.position.set(s * (hm.W(-0.045) + 0.006), -0.051, -0.008); skull.add(er); }
  }
  /* 눈썹·입 */
  const browMat = sharedMat('brow' + look.hair + look.tone, () => std(shade(look.hair, 0.22, look.tone).getHex(), 0.85)), brows = [];
  for (const s of [-1, 1]) { const b = new T.Mesh(browGeo(hm, fem, s), browMat); skull.add(b); brows.push(b); }
  const mouth = makeMouth(hm, look); skull.add(mouth.mesh); own.push(mouth.mesh.geometry);
  /* 머리카락 */
  let top = 0.118;
  if (!style.none) {
    const cap = new T.Mesh(hairGeo(look.hairStyle, hm), M.hair); cap.castShadow = true; skull.add(cap);
    if (style.curtain) { const c = new T.Mesh(curtainGeo(look.hairStyle, hm), M.hair); c.castShadow = true; skull.add(c); }
    if (style.bun) { const b = new T.Mesh(ball8, M.hair); b.scale.set(0.034, 0.03, 0.03); b.position.set(0, 0.035, -0.118); skull.add(b); }
  } else top = 0.11;
  /* 장신구 */
  if (look.hat) {
    const hg = hatGeos(look.hat === 'fedora' ? 'fedora' : 'cap'), hc = look.hatColor !== undefined ? look.hatColor : (look.hat === 'fedora' ? 0x2a2420 : 0x15171c);
    const a = new T.Mesh(hg.a, sharedMat('hatA' + hc, () => std(hc, 0.85, { side: T.DoubleSide }))); a.castShadow = true;
    const b = new T.Mesh(hg.b, sharedMat('hatB' + hc + look.hat, () => std(look.hat === 'fedora' ? 0x0e0c0b : shade(hc, 0.08).getHex(), 0.7, { side: T.DoubleSide }))); b.castShadow = true;
    skull.add(a, b); top = look.hat === 'fedora' ? 0.16 : 0.128;
  }
  if (look.glasses) {
    const gg = glassesGeos(), sun = look.glasses === 'sun', gl = new T.Group();
    gl.add(new T.Mesh(gg.frame, sharedMat('frame' + sun, () => std(sun ? 0x0c0c0e : 0x1a1614, 0.35, { metalness: 0.4 }))));
    const lensMat = sharedMat('lens' + sun, () => new T.MeshStandardMaterial({ color: sun ? 0x06070a : 0xbfd8e6, roughness: 0.05, metalness: sun ? 0.6 : 0, transparent: true, opacity: sun ? 0.93 : 0.16, depthWrite: false }));
    for (const s of [-1, 1]) { const l = new T.Mesh(gg.lens, lensMat); l.position.set(s * 0.0325, 0, 0); l.scale.set(1.12, 0.92, 1); gl.add(l); }
    gl.position.set(0, 0.0005, hm.faceZ(EYE_X, 0) + 0.0165); skull.add(gl);
  }
  if (look.headphones) {
    const pg = phonesGeos(), wide = style.curtain ? 1.085 : 1, ph = new T.Group();
    const a = new T.Mesh(pg.a, sharedMat('phA', () => std(0x1b1c20, 0.45, { metalness: 0.3 }))), b = new T.Mesh(pg.b, sharedMat('phB', () => std(0x0c0c0d, 0.9)));
    a.castShadow = true; ph.add(a, b); ph.position.set(0, -0.004, -0.012); ph.scale.set(wide, 0.94, 0.9); ph.rotation.x = -0.12; skull.add(ph);
    top = Math.max(top, 0.125);
  }
  return { head, skull, eyes, brows, mouth, top: 0.05 + top * B.head, hm };
}

/* ═════════════ 몸 조립 ═════════════ */
function armGeos(a, selfHi) {
  return once('arm' + a + (selfHi ? 'h' : ''), () => {
    const seg = selfHi ? 16 : 10, YS = L2 - 0.05, r0 = 0.0405 * a, rs = 0.0325 * a, k = Math.SQRT1_2, P2 = (x, y) => new T.Vector2(x, y), n3 = new V3();
    /* 손목 쪽으로 갈수록 납작한 단면(손목은 둥글지 않다). 법선도 같이 눌러 준다 */
    const flat = (g, y0, y1) => {
      const p = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const t = sstep(y0, y1, p.getY(i)), sx = lerp(1, 1.1, t), sz = lerp(1, 0.8, t);
        p.setX(i, p.getX(i) * sx); p.setZ(i, p.getZ(i) * sz);
        n3.set(n.getX(i) / sx, n.getY(i), n.getZ(i) / sz).normalize(); n.setXYZ(i, n3.x, n3.y, n3.z);
      }
      return g;
    };
    const ring = (r, y0, y1, lip) => flat(new T.LatheGeometry([P2(r, y0), P2(r, y1), P2(r - lip, y1 + 0.0005)], seg), -2, -1);
    return {
      upper: capsule(0.05 * a, 0.041 * a, L1, seg),
      fore: flat(new T.LatheGeometry([P2(0.0001, -r0), P2(r0 * k, -r0 * k), P2(r0, 0), P2(lerp(r0, rs, 0.5), YS * 0.5), P2(rs, YS), P2(rs - 0.0055, YS + 0.0006)], seg), YS * 0.3, YS),
      cuffIn: ring(rs - 0.0034, YS - 0.012, YS + 0.014, 0.0042),      // 재킷 소매 밖으로 나온 셔츠 소맷부리
      cuffOut: ring(rs + 0.004, YS - 0.024, YS + 0.006, 0.0095),     // 소매 끝을 감싼 소맷부리(셔츠·니트 시보리)
      ball: new T.SphereGeometry(1, 10, 7),
    };
  });
}
/* 손목 살갗: 아래팔에서 손등까지 한 장으로 이어지는 관. 뒤 고리는 아래팔에, 앞 고리는 손에 붙고 그 사이 고리들이 꺾인 각을 나눠 갖는다
 * (공 같은 관절이 손등 위로 솟거나 이음매가 벌어져 인형 관절처럼 보이지 않는다). 메시 좌표 = 아래팔(+y 손 쪽, −z 손등), 원점 = 손목 관절.
 * 고리: [손목 관절에서의 거리(손 쪽 +), 손을 따라가는 몫, 손 표면보다 더 나온 두께]. 맨 앞 고리는 손 살 밑으로 파고들어 끝이 보이지 않는다 */
const WRIST = [[-0.052, 0, 0], [-0.03, 0.05, 0], [-0.018, 0.24, 0.0002], [-0.007, 0.5, 0.0004], [0.004, 0.77, 0.0005], [0.012, 0.93, 0], [0.021, 1, -0.0014]];
const WQ = new QT().setFromAxisAngle(new V3(1, 0, 0), -PI / 2), WS = { q: new QT(), v: new V3(), n: new V3(), a: new V3() };
function makeWrist(a, hx, taper, seg) {
  const slim = taper ? 0.92 : 1, fw = 0.0262 * a * 1.1 * slim, fh = 0.0262 * a * 0.66 * slim, pos = [0, -0.0785, 0], idx = [], SEC = [[-0.014, 0.0262, 0.0158, 0.0165], [0.004, 0.0292, 0.0152, 0.0178], [0.03, 0.036, 0.0135, 0.0172]];
  const ring = (z, w, h0, h1, e) => { for (let j = 0; j < seg; j++) { const g = j / seg * 2 * PI, c = Math.cos(g), s = Math.sin(g); pos.push(Math.sign(c) * Math.pow(Math.abs(c), e) * w, z, -Math.sign(s) * Math.pow(Math.abs(s), e) * (s > 0 ? h0 : h1)); } };
  ring(-0.0705, fw * 0.73, fh * 0.73, fh * 0.73, 1);
  for (const [z, , fat] of WRIST) {
    const A = z < SEC[1][0] ? SEC[0] : SEC[1], C = z < SEC[1][0] ? SEC[1] : SEC[2], u = clamp((z - A[0]) / (C[0] - A[0]), 0, 1), t = taper ? lerp(taper, 1, clamp((z + 0.016) / 0.036, 0, 1)) : 1, k = sstep(-0.034, 0.004, z), up = 0.0015;
    ring(z, lerp(fw * (z < -0.05 ? 1.03 : 1), lerp(A[1], C[1], u) * t * hx, k) + fat, lerp(fh, (lerp(A[2], C[2], u) - up) * t, k) + fat, lerp(fh, (lerp(A[3], C[3], u) + up) * t, k) + fat, lerp(1, 0.72, k));
  }
  const N = WRIST.length + 1;
  for (let j = 0; j < seg; j++) {
    const j1 = (j + 1) % seg; idx.push(0, 1 + j1, 1 + j);
    for (let r = 0; r < N - 1; r++) { const p = 1 + r * seg; idx.push(p + j, p + j1, p + seg + j, p + j1, p + seg + j1, p + seg + j); }
  }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  geo.boundingSphere = new T.Sphere(new V3(0, -0.03, 0), 0.07);
  return { geo, seg, base: new Float32Array(geo.attributes.position.array), nrm: new Float32Array(geo.attributes.normal.array), q: new QT(0, 0, 0, 0) };
}
/* 손과 아래팔이 이룬 각대로 손목 살갗을 휜다(각이 그대로면 아무것도 하지 않는다) */
function bendWrist(w, fore, hand) {
  const q = WS.q.copy(fore).multiply(WQ).conjugate().multiply(hand); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  if (q.dot(w.q) > 1 - 2e-6) return;
  w.q.copy(q);
  const half = Math.acos(Math.min(1, q.w)), s = Math.sin(half), ax = WS.a.set(q.x, q.y, q.z).multiplyScalar(s > 1e-5 ? 1 / s : 0), P = w.geo.attributes.position, N = w.geo.attributes.normal, { base, nrm, seg } = w, { v, n } = WS;
  for (let r = 1; r < WRIST.length; r++) {
    const h = half * WRIST[r][1], k = Math.sin(h); q.set(ax.x * k, ax.y * k, ax.z * k, Math.cos(h));
    for (let j = 0, o = (1 + (r + 1) * seg) * 3; j < seg; j++, o += 3) {
      v.set(base[o], -base[o + 2], base[o + 1]).applyQuaternion(q); P.array[o] = v.x; P.array[o + 1] = v.z; P.array[o + 2] = -v.y;
      n.set(nrm[o], -nrm[o + 2], nrm[o + 1]).applyQuaternion(q); N.array[o] = n.x; N.array[o + 1] = n.z; N.array[o + 2] = -n.y;
    }
  }
  P.needsUpdate = N.needsUpdate = true;
}
function watchGeos() {
  return once('watch', () => {
    const band = new T.CylinderGeometry(0.029, 0.029, 0.017, 16, 1, true), body = new T.CylinderGeometry(0.0165, 0.0175, 0.008, 20), face = new T.CircleGeometry(0.0138, 20);
    const g = { band: merge([[band, mat4(0, 0, 0, PI / 2, 0, 0, 1, 1, 0.8)]]), body: merge([[body, mat4(0, 0.0235, 0)]]), face: merge([[face, mat4(0, 0.0277, 0, -PI / 2)]]) };
    band.dispose(); body.dispose(); face.dispose(); return g;
  });
}
function watchFaceTex() {
  return once('watchTex', () => P3D.canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#10151d'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9d2c0'; g.lineWidth = 2;
    for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * PI; g.beginPath(); g.moveTo(32 + Math.cos(a) * 24, 32 + Math.sin(a) * 24); g.lineTo(32 + Math.cos(a) * 29, 32 + Math.sin(a) * 29); g.stroke(); }
    g.lineWidth = 2.5; g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 13); g.moveTo(32, 32); g.lineTo(45, 37); g.stroke();
  }));
}

function buildFigure(role, look) {
  const AS = look.cast && window.Avatar && Avatar.has(look.cast) ? Avatar.shape(look.cast) : null;      // 뼈대 메시를 입힐 사람(js/cast-*.js)
  const fem = look.build === 'f';
  /* 팔 길이는 사람마다 제 몸에 맞춘다(모두 같은 길이로 늘리면 어깨가 좁은 사람은 팔만 길어진다) */
  const B = AS ? Object.assign({}, BUILDS[look.build], { sx: AS.sx + (fem ? 0.015 : 0), L1: AS.l1 * 1.1, L2: AS.l2 * 1.07, fw: fem ? 0.05 : 0.02, hx: fem ? (role === 'dealer' ? 0.95 : 0.9) : 1 }) : Object.assign({ L1, L2, fw: 0, hx: 1 }, BUILDS[look.build]), top = TOPS[look.top], isSelf = role === 'self', own = [];
  const g = new T.Group();
  const M = {
    skin: sharedMat('skin' + look.tone, () => skinStd(look.tone, 0.62)),
    neck: sharedMat('neck' + look.tone, () => skinStd(shade(shade(look.tone, -0.2), 0.12, 0x7a3a28).getHex(), 0.66)),
    lid: sharedMat('lid' + look.tone, () => skinStd(shade(shade(look.tone, -0.14), 0.1, 0x6a2a20).getHex(), 0.6)),
    skinDark: sharedMat('skinD' + look.tone, () => skinStd(shade(shade(look.tone, -0.3), 0.2, 0x5a2418).getHex(), 0.8)),
    hand: sharedMat('hand' + look.tone, () => skinStd(look.tone, 0.58, { vertexColors: true })),
    hair: sharedMat('hairM' + look.hair, () => new T.MeshStandardMaterial({ color: lin(shade(look.hair, 0.12).getHex(), CFG.albedo.hair), map: hairTexture(), roughness: 0.48, side: T.DoubleSide })),
    gold: sharedMat('gold', () => std(0xd8b25c, 0.3, { metalness: 0.85 })),
  };
  const sleeveCol = look[top.sleeve], cuffCol = top.cuff === 'rib' ? shade(look.suit, -0.22).getHex() : look[top.cuff];
  M.sleeve = sharedMat('slv' + sleeveCol + look.top, () => std(sleeveCol, top.rough, { bumpMap: weaveTexture(), bumpScale: 0.0005 }));
  M.cuff = sharedMat('cuff' + cuffCol + look.top, () => std(cuffCol, top.cuff === 'rib' ? 0.95 : 0.7));
  M.pants = sharedMat('pants' + look.pants, () => std(look.pants, 0.9));
  const shadow = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  const fixed = m => { m.matrixAutoUpdate = false; m.updateMatrix(); return m; };

  /* 하체와 의자: 움직이지 않는다. 다리·구두·의자 다리는 테이블 그늘 속이라 그림자를 따로 드리우지 않는다 */
  const lg = legGeos(), under = m => { m.receiveShadow = true; return m; };
  g.add(fixed(under(new T.Mesh(lg.pants, M.pants))), fixed(under(new T.Mesh(lg.shoes, sharedMat('shoe', () => std(0x0f0d0c, 0.45))))));
  if (role !== 'dealer') {
    const cg = chairGeos();
    g.add(fixed(shadow(new T.Mesh(cg.leather, sharedMat('leather', () => std(0x4a1c16, 0.5))))), fixed(under(new T.Mesh(cg.wood, sharedMat('chairWood', () => std(0x2a1710, 0.45))))));
    g.children[g.children.length - 1].userData.chair = g.children[g.children.length - 2].userData.chair = true;      // Actors 가 탈락한 사람만 감추고 의자는 남길 수 있게 표시
  }

  /* 몸통: 골반 축에서 숙여진다 */
  const torso = new T.Group(); torso.position.set(0, HIP_Y, HIP_Z); torso.rotation.order = 'YXZ'; g.add(torso);
  const torsoTex = torsoTexture(look), torsoMat = new T.MeshStandardMaterial({ map: torsoTex, roughness: top.rough, color: new T.Color().setScalar(CFG.albedo.cloth) });
  own.push(torsoTex, torsoMat);
  const chest = shadow(new T.Mesh(torsoGeo(look.build, isSelf), torsoMat)); torso.add(chest);
  const yTop = TORSO[look.build][9][0], ball = armGeos(B.arm, isSelf).ball, nr = B.neck, NT = 0.35;     // NT: 목둘레가 앞으로 기운 각
  const addT = (geo, mat, pos, rot, scl) => {
    const m = new T.Mesh(geo, mat); m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]); if (scl) m.scale.set(scl[0], scl[1], scl[2]);
    m.castShadow = true; torso.add(fixed(m)); return m;
  };
  if (!isSelf) addT(once('neck' + look.build, () => capsule(nr * 1.04, nr * 0.94, 0.088, 12)), M.neck, [0, yTop - 0.012, -0.014], [0.24, 0, 0]);
  const shirtMat = () => sharedMat('shirt' + look.shirt, () => std(look.shirt, 0.75, { side: T.DoubleSide }));
  if ((look.top === 'jacket' || look.top === 'vest' || (look.top === 'sweater' && look.shirt !== false)) && !isSelf)       // 셔츠 깃(앞이 트임)
    addT(once('collar' + look.build, () => new T.CylinderGeometry(nr + 0.004, nr + 0.016, 0.03, 16, 1, true, 0.5, 2 * PI - 1.0)), shirtMat(), [0, yTop + 0.012, -0.006], [NT, 0, 0]);
  if (look.top === 'jacket') addT(once('jcol' + look.build, () => new T.TorusGeometry(nr + 0.021, 0.011, 6, 14, PI * 1.1)), M.sleeve, [0, yTop + 0.002, -0.004], [-PI / 2 + NT, 0, -0.05 * PI]);
  if (look.top === 'sweater') addT(once('rib' + look.build, () => new T.TorusGeometry(nr + 0.011, 0.0105, 6, 14)), M.cuff, [0, yTop + 0.003, -0.003], [PI / 2 + NT, 0, 0]);
  if (look.top === 'hoodie') {
    addT(ball, M.sleeve, [0, yTop + 0.004, -0.07], [-0.35, 0, 0], [0.098, 0.05, 0.07]);                               // 등 뒤로 넘긴 후드
    addT(once('hoodrim' + look.build, () => new T.TorusGeometry(nr + 0.022, 0.017, 8, 18, 4.5)), M.sleeve, [0, yTop + 0.004, -0.004], [-PI / 2 + NT, 0, PI / 2 - 2.25]);
  }
  if (role === 'dealer') {
    const bowMat = sharedMat('bow' + look.bow, () => std(look.bow, 0.55)), cone = once('bowCone', () => new T.ConeGeometry(0.017, 0.034, 10));
    for (const s of [-1, 1]) addT(cone, bowMat, [s * 0.019, yTop - 0.02, 0.06], [0, 0, s * PI / 2], [1, 1, 0.42]);
    addT(ball, bowMat, [0, yTop - 0.02, 0.062], null, [0.0075, 0.009, 0.006]);
    const bt = badgeTexture(look.badge || '딜러'), bm = new T.MeshStandardMaterial({ map: bt, roughness: 0.35, metalness: 0.5, color: new T.Color().setScalar(0.8) }); own.push(bt, bm);
    addT(once('badge', () => new T.BoxGeometry(0.056, 0.021, 0.003)), [M.gold, M.gold, M.gold, M.gold, bm, M.gold], [0.088, 0.412, 0.1065], [-0.06, 0.4, 0]);
  }
  if (isSelf) addT(ball, M.cuff, [0, yTop + 0.002, -0.008], [NT, 0, 0], [nr * 1.02, 0.012, nr * 1.02]);                 // 내려다봤을 때 뚫려 보이지 않게 목둘레를 막는다(깃 색)

  /* 머리 */
  let H = null;
  if (!isSelf) {
    H = buildHead(look, B, M, own);
    H.head.position.set(0, AS ? AS.ny : NECK_Y, AS ? AS.nz : NECK_Z); torso.add(H.head);
  }

  /* 팔: 어깨공 · 위팔 · 아래팔(소매 + 소맷부리 + 맨 손목) · 손 */
  const ag = armGeos(B.arm, isSelf), arms = {};
  for (const key of ['L', 'R']) {
    const s = key === 'L' ? 1 : -1;
    const sh = shadow(new T.Mesh(ag.ball, M.sleeve)); sh.scale.set(0.0515 * B.arm, 0.0505 * B.arm, 0.053 * B.arm);     // 위팔 끝과 거의 같은 굵기(이음매가 테로 보이지 않게)
    const upper = shadow(new T.Mesh(ag.upper, M.sleeve));
    const fore = new T.Group(), sleeve = shadow(new T.Mesh(ag.fore, M.sleeve)), taper = AS ? fem ? 0.68 : 0.82 : 0, wr = makeWrist(B.arm, B.hx, taper, isSelf || role === 'dealer' ? 20 : 14), wrist = new T.Mesh(wr.geo, M.skin), cuff = shadow(new T.Mesh(look.top === 'jacket' ? ag.cuffIn : ag.cuffOut, M.cuff));
    wrist.position.y = B.L2; wrist.receiveShadow = true; own.push(wr.geo);
    fore.add(fixed(sleeve), fixed(wrist), fixed(cuff));
    const hand = makeHand(-s, isSelf || role === 'dealer', M.hand); hand.mesh.receiveShadow = true; hand.mesh.scale.x = B.hx; if (taper) hand.taper = taper; own.push(hand.geo);      // 딜러 손은 카드를 돌리는 내내 가까이 보인다: 내 손과 같은 촘촘한 메시
    if (look.watch && key === 'L') {
      const wg = watchGeos(), steel = sharedMat('steel', () => std(0xb9bcc2, 0.25, { metalness: 0.9 }));
      const w = new T.Group(); w.add(new T.Mesh(wg.band, sharedMat('strap', () => std(0x1a1512, 0.6, { side: T.DoubleSide }))), new T.Mesh(wg.body, steel), new T.Mesh(wg.face, sharedMat('wface', () => new T.MeshStandardMaterial({ map: watchFaceTex(), roughness: 0.42 }))));
      w.children[0].scale.set(1.07, 0.66, 1); w.children[1].position.y = w.children[2].position.y = -0.0048;      // 납작한 손목에 맞춘다
      w.position.set(0, B.L2 - 0.02, 0); w.rotation.x = -PI / 2; w.scale.setScalar(B.arm > 0.9 ? 1 : 0.9); fore.add(w);      // 손이 꺾여도 시계는 팔목에 남는다
    }
    g.add(sh, upper, fore, hand.group);
    arms[key] = { key, s, sh, upper, fore, hand, wr };
  }
  /* 뼈대 메시: 옛 몸통·머리·소매를 떼고 그 자리에 입힌다. 손과 손목은 그대로 쓰되 살색을 얼굴에 맞춘다 */
  let av = null;
  if (AS) {
    av = Avatar.build(look.cast, g); own.push(av);
    const skin = Avatar.skinShade(new T.MeshStandardMaterial({ color: new T.Color(AS.tone[0], AS.tone[1], AS.tone[2]).convertSRGBToLinear().multiplyScalar(0.62), roughness: 0.6 })), hand = Avatar.skinShade(skin.clone()); hand.vertexColors = true; own.push(skin, hand);
    const off = [torso], swap = [];
    for (const k of ['L', 'R']) { const a = arms[k]; off.push(a.sh, a.upper, a.fore.children[0], a.fore.children[2]); swap.push([a.fore.children[1], skin], [a.hand.mesh, hand]); }
    const put = on => { av.root.visible = on; for (const o of off) { if (o.parent) o.parent.remove(o); } for (const s of swap) { s[2] = s[2] || s[0].material; s[0].material = s[1]; } };
    const homes = off.map(o => o.parent); put(false);
    av.ready.then(ok => { if (ok) { av.root.visible = true; return; } off.forEach((o, i) => homes[i].add(o)); for (const s of swap) s[0].material = s[2]; });      // 그림을 못 풀면 옛 모형으로
  }
  return { g, torso, chest, H, arms, B, M, own, av, AS, top: AS ? 1.39 - 1.165 : H ? H.top : 0 };
}

/* ═════════════ 움직임 ═════════════ */
const S_ = { a: new V3(), b: new V3(), c: new V3(), d: new V3(), u: new V3(), v: new V3(), q: new QT(), q2: new QT(), e: new T.Euler(), m: new M4() };
const DOWN = new V3(0, -1, 0);
function spring(o, key, target, omega, dt) {           // 임계 감쇠 스프링(프레임이 길어도 안정)
  const d = o[key] - target, vk = key + 'V', e = Math.exp(-omega * dt), tt = (o[vk] + omega * d) * dt;
  o[key] = target + (d + tt) * e; o[vk] = (o[vk] - omega * tt) * e;
}
function palmRoll(palm, m) {                           // 손바닥 방향 → 손끝 축 둘레의 회전각(접점 좌표계)
  if (typeof palm === 'number') return m * palm;
  return palm === 'side' ? m * PI / 2 : palm === 'up' ? m * PI * 0.97 : 0;
}
const ONESHOT = { win: 2600, lose: 2400, nod: 850, shake: 950 };

function createFigure(opts) {
  const role = opts.role === 'dealer' || opts.role === 'self' ? opts.role : 'opponent';
  const look = resolveLook(role, opts.look), fb = buildFigure(role, look), g = fb.g, torso = fb.torso, H = fb.H, B = fb.B;
  const isSelf = role === 'self', isDealer = role === 'dealer';
  g.position.copy(opts.position || new V3()); g.rotation.y = opts.facing || 0; scene.add(g);
  const L1 = B.L1, L2 = B.L2, ARM = L1 + L2;
  /* 딜러의 팔 길이: 손이 가까우면 모델의 제 길이(N1·N2), 멀리 뻗을수록 늘린 길이(L1·L2 — 몸을 얼마나 숙일지는 늘 이 길이로 정한다)까지 부드럽게 자란다(SOFT).
   * 늘린 팔을 가까이에 접어 두면 남는 길이만큼 팔꿈치가 옆으로 벌어져 두 팔이 큰 마름모가 된다 */
  const lithe = isDealer && !!fb.AS && !opts.table, N1 = lithe ? fb.AS.l1 : L1, N2 = lithe ? fb.AS.l2 : L2;
  g.position.x += Math.sin(g.rotation.y) * B.fw; g.position.z += Math.cos(g.rotation.y) * B.fw;      // 팔이 짧은 만큼 테이블에 다가앉는다
  const gx = g.position.x, gy0 = g.position.y, gz = g.position.z, cf = Math.cos(g.rotation.y), sf = Math.sin(g.rotation.y);
  const toLocal = (w, out) => { const dx = w.x - gx, dz = w.z - gz; return out.set(dx * cf - dz * sf, w.y - gy0, dx * sf + dz * cf); };
  /* opts.table = {x, z, ry}: 가운데 테이블이 아닌 다른 테이블에 앉힐 때 그 테이블의 자리와 방향(레일·펠트 계산을 그 좌표로 옮긴다).
   * flat = 레일이 없는 판(카운터): 둘레에서 이만큼 안쪽까지가 판이고, 그 바깥은 비어 있다 — 없는 레일을 넘느라 팔꿈치를 어깨까지 들지 않는다 */
  const tb = opts.table, flat = tb && tb.flat || 0, tc = tb ? Math.cos(tb.ry) : 1, ts = tb ? Math.sin(tb.ry) : 0;
  const onT = fn => tb ? (x, z) => { const dx = x - tb.x, dz = z - tb.z; return fn(dx * tc - dz * ts, dx * ts + dz * tc); } : fn;
  const floorAt_ = onT(flat ? (x, z) => edgeDist(x, z) < -flat ? TOP : -10 : tb ? (x, z) => floorAt(x, z, true) : floorAt), edgeDist_ = onT(edgeDist);
  const floorL = (x, z) => floorAt_(gx + x * cf + z * sf, gz - x * sf + z * cf) - gy0;
  /* 팔뚝이 넘어가야 할 더미들(큰 팟, 옆 사람 칩 등). 팔마다 따로 둔다(a.bp → 그 팔을 풀 때 bump): 그 위에서는 팔꿈치를 들어 칩을 스치지 않는다. 손목 자리는 건드리지 않는다 */
  let bump = null, lap = null;      // lap = 테이블에 놓인 내 폰이 팔 닿는 데 있을 때 그 위로 떠야 하는 높이(phone.js 의 rise)
  const bumpL = (x, z) => {
    const wx = gx + x * cf + z * sf, wz = gz - x * sf + z * cf; let m = -9;
    for (const b of bump) { const k = clamp((b.r + 0.05 - Math.hypot(wx - b.x, wz - b.z)) / 0.05, 0, 1); if (k > 0) m = Math.max(m, TOP - gy0 + b.h * k * k * (3 - 2 * k)); }
    return m;
  };
  const edgeL = (x, z) => edgeDist_(gx + x * cf + z * sf, gz - x * sf + z * cf);
  let seat = opts.seat;
  if (seat === undefined && !isDealer) { let best = 1e9; P3D.seats.forEach((s, i) => { const d = Math.hypot(s.body.x - gx, s.body.z - gz) + (isSelf && i ? 9 : 0); if (d < best) { best = d; seat = i; } }); }
  const SCOOT = isSelf ? 0.03 : 0.06;
  /* 숙일 때 골반이 가는 길. 손님은 멀리 뻗을 때 엉덩이도 앞으로 당겨 앉는다. 딜러는 엉덩이를 살짝 든다: 배가 레일을 파고들지 않고 가슴이 레일 위로 지나간다 */
  const LIFT = isDealer || fb.av && !isSelf ? new Float32Array(20) : null;     // 숙임 0.05 라디안마다 골반을 드는 높이(아래에서 제 몸과 레일로 재어 넣는다)
  const scootOf = l => isDealer ? 0 : SCOOT * sstep(0.4, 0.68, l), liftOf = l => { if (!LIFT) return 0; const x = clamp(l / 0.05, 0, 18.999), i = x | 0; return lerp(LIFT[i], LIFT[i + 1], x - i); };
  if (isDealer) for (let i = 0; i < 20; i++) LIFT[i] = 0.15 * sstep(0.27, 0.72, i * 0.05);
  if (fb.av && !isSelf) {                                // 몸이 닿으면 눌릴 레일(상판)의 귀퉁이: 바깥 가장자리 z, 좌우로 기운·휜 정도, 윗면 높이, 귀퉁이의 뒤·위 반지름. tb.lip = 레일 없이 곧은 가장자리의 z(테이블 좌표)
    const far = onT(tb ? edgeDist : edgeMain), rim = x => { let lo = 0, hi = 1.5; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (far(gx + x * cf + m * sf, gz - x * sf + m * cf) > CFG.railOut) lo = m; else hi = m; } return lo; };
    if (tb && tb.lip) fb.av.rail = { z: tb.lip - (gx - tb.x) * ts - (gz - tb.z) * tc, k: 0, c: 0, top: TOP - gy0, a: 0.015, b: 0.015 };
    else { const z = rim(0), l = rim(-0.2), r = rim(0.2); fb.av.rail = { z, k: (r - l) / 0.4, c: ((r + l) / 2 - z) / 0.04, top: TOP - gy0 + CFG.railTop, a: 0.088, b: 0.06 }; }
  }
  if (LIFT && fb.av) {
    /* 숙임마다, 몸이 레일에 SINK 넘게 눌리지 않을 만큼 엉덩이를 든다 */
    const M = new M4(), Q = new QT(), P = new V3(), one = new V3(1, 1, 1); let u = 0;
    for (let i = 0; i < 20; i++) {
      const deep = up => fb.av.depth(M.compose(P.set(0, HIP_Y + up, HIP_Z), Q.setFromAxisAngle(X_AXIS, i * 0.05), one));
      if (deep(u) > SINK) { let lo = u, hi = 0.35; for (let n = 0; n < 9; n++) { const m = (lo + hi) / 2; if (deep(m) > SINK) lo = m; else hi = m; } u = hi; } LIFT[i] = u;
    }
    for (let n = 0; n < 2; n++) for (let i = 1, p = LIFT[0]; i < 19; i++) { const v = LIFT[i]; LIFT[i] = (p + 2 * v + LIFT[i + 1]) / 4; p = v; }      // 들리기 시작하는 데가 꺾이지 않게
  }
  /* 숙임 한계: 가슴·배가 앞의 레일을 뚫고 들어가지 않는 각까지(푹신한 레일에 4 cm 눌리는 정도는 봐준다) */
  let MAXLEAN = 0.8, press = null;
  if (!isDealer && edgeL(0, 0) > CFG.railOut) {
    let lo = 0, hi = 1.5;
    const mid0 = (CFG.railOut - CFG.railIn) / 2, hw = (CFG.railOut + CFG.railIn) / 2, ty = TOP - gy0;
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (edgeL(0, m) > mid0) lo = m; else hi = m; }
    press = (L, dy, dz) => {                              // dy, dz = 일어서며 골반이 옮겨 간 만큼(없으면 0)
      let m = -9;
      for (let h = 0.05; h <= 0.5; h += 0.015) {
        const k = (HIP_Y + (dy || 0) + h * Math.cos(L) - 0.1 * Math.sin(L) - ty) / CFG.railTop;
        if (Math.abs(k) < 1) m = Math.max(m, HIP_Z + (dz || 0) + scootOf(L) + h * Math.sin(L) + 0.1 * Math.cos(L) - (lo - hw * Math.sqrt(1 - k * k)));
      }
      return m;
    };
    if (LIFT) MAXLEAN = 0.72; else while (MAXLEAN > 0.35 && press(MAXLEAN) > 0.04) MAXLEAN -= 0.01;
  }
  /* 일어서기(setRise 로 켠다): k = 일어선 정도(0 앉음 ~ 1), x = 골반이 옆으로 옮겨 간 거리, lean = 다 일어섰을 때의 숙임 한계 */
  const RISE = { up: 0, fwd: 0, side: 0, hold: 0, k: 0, x: 0, lean: MAXLEAN };
  const leanMax = k => MAXLEAN + (RISE.lean - MAXLEAN) * k;
  const seed = (gx * 12.9898 + gz * 78.233 + (isDealer ? 3 : 0)) % 6.283;
  const arms = fb.arms, AL = [arms.L, arms.R], AHEAD = { i: -1, G: new V3(), w: new V3() };

  /* ── 쉬는 자리 ── */
  /* 내 쉬는 손(손목 x, z 에서 yaw 쪽으로 15 cm)이 옆 사람들의 쉬는 손·아래팔(actors.js 의 homeRest 자리)·딜러의 두 팔·컵홀더에서 얼마나 떨어지나: 두께와 틈을 뺀 거리 */
  function restRoom(x, z, yaw, muck) {
    const S = P3D.seats, W = (x, z) => [gx + x * cf + z * sf, gz - x * sf + z * cf], A = W(x, z), B = [A[0] + 0.15 * Math.sin(yaw + g.rotation.y), A[1] + 0.15 * Math.cos(yaw + g.rotation.y)];
    const at = (s, i, l) => [s.edge.x - s.normal.x * i + s.tan.x * l, s.edge.z - s.normal.z * i + s.tan.z * l], mid = (p, q, k) => [lerp(p[0], q[0], k), lerp(p[1], q[1], k)];
    const gap = (p, q, C) => { let d = 9; for (let i = 0; i <= 80; i++) { const u = mid(A, C || B, (i % 9) / 8), v = mid(p, q, ((i / 9) | 0) / 8); d = Math.min(d, Math.hypot(u[0] - v[0], u[1] - v[1])); } return d; };
    const E = mid(A, W(Math.sign(x) * 0.176, -0.08), 0.5);                                 // 내 아래팔(딜러 옆자리에서는 딜러가 이쪽으로 뻗을 때 위팔이 지나간다)
    if (muck) { const s = A[0] < 0 ? -1 : 1, room = s * P3D.spots.deck.x < 0 ? 0.0545 : 0.036, P = [[s * 0.13, -0.71], [s * 0.385, -0.665], [s * 0.365, -0.45], [s * 0.36, -0.35]]; let m = 9; for (let i = 0; i < 3; i++) for (const C of [B, E]) m = Math.min(m, gap(P[i], P[i + 1], C) - room); return m; }      // 버린 카드를 모으거나 몸을 숙이는 딜러 팔: 팔꿈치가 레일까지 나온다(덱을 쥔 쪽은 조금 안쪽)
    let m = 9; for (const c of Scene3D.cupHolders) m = Math.min(m, gap([c.x, c.z], [c.x, c.z]) - 0.105);
    for (const s of [S[1], S[S.length - 1]]) for (const k of [-1, 1]) { const w = at(s, 0.042, k * 0.128); m = Math.min(m, gap(w, at(s, 0.162, k * 0.062)) - 0.12, gap(w, at(s, -0.05, k * 0.235)) - 0.12); }
    for (const k of [-1, 1]) for (const C of [B, E]) m = Math.min(m, gap([k * 0.142, -0.78], [k * 0.34, -0.61], C) - 0.11, gap([k * 0.34, -0.61], [k * 0.2, -0.4], C) - 0.11);
    return m;
  }
  function defaultRest(a) {
    const st = poseContact(a.hand.rig, 'relaxed'), r = { G: new V3(), yaw: 0, pitch: 0, roll: 0, grip: 'relaxed' };
    if (isDealer) {                                      // 트레이 바로 앞 펠트에 두 손을 모아 얹는다
      toLocal(S_.a.set(P3D.spots.tray.x, TOP, P3D.spots.tray.z), r.G);
      r.G.x += a.s * 0.105; r.G.z += 0.092; r.yaw = -a.s * 1.12;
      return r;
    }
    if (!isSelf) {
      /* 상대: 팔뚝을 레일에 비스듬히 걸치고 손은 레일 바로 안쪽 펠트, 자기 카드 앞에 모은다(포커 테이블의 흔한 자세) */
      const xr = a.s * (fb.AS && B.hx < 1 ? 0.142 : 0.125), inset = CFG.railIn + 0.092;
      let lo = 0, hi = 1.3;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (edgeL(xr, mid) > -inset) lo = mid; else hi = mid; }
      /* 손목을 조금 세워 손끝으로 짚는다(레일을 넘어오는 팔뚝이 레일에 묻히지 않도록) */
      r.G.set(xr, TOP - gy0 + 0.008, lo); r.yaw = -a.s * 0.5; r.pitch = 0.3;
      return r;
    }
    r.yaw = -a.s * 0.22;
    /* 어깨보다 넓게 얹되, 옆 사람 손이나 컵홀더가 가까우면 떨어질 때까지 내 카드 쪽으로 모은다(9인은 옆자리까지 50~63 cm 뿐이다) */
    let xr = 0, lo = 0, best = -9; const cx = tb ? 0 : a.s * toLocal(P3D.seats[0].cards, S_.a).x;
    for (let w = tb || P3D.seats.length < 6 ? 0.36 : 0.29; w - cx > 0.11 && best <= 0; w -= 0.01) {
      let l = 0, hi = 1.3;                               // 손목이 얹힐 레일 중심선까지의 앞 거리
      for (let i = 0; i < 24; i++) { const mid = (l + hi) / 2; if (edgeL(a.s * w, mid) > 0) l = mid; else hi = mid; }
      const k = tb ? 1 : restRoom(a.s * w, l + 0.014, r.yaw); if (k > best) { best = k; xr = a.s * w; lo = l; }
    }
    /* 딜러가 버린 카드를 모으거나 베팅을 걷으러 숙일 때 팔꿈치가 닿는 자리면 그 손만 몸 쪽으로 조금 당겨 둔다 */
    let bk = 0;
    if (!tb && restRoom(xr, lo + 0.014, r.yaw, true) < 0) {
      let c0 = 9; const x0 = xr * a.s;
      for (let i = 0; i < 5; i++) { const w = x0 - i * 0.01; let l = 0, hi = 1.3; for (let j = 0; j < 24; j++) { const mid = (l + hi) / 2; if (edgeL(a.s * w, mid) > 0) l = mid; else hi = mid; }
        for (let j = 0; j < 7; j++) { const c = i + j * 0.6; if (c < c0 && restRoom(a.s * w, l + 0.014 - j * 0.01, r.yaw, true) > 0) { c0 = c; xr = a.s * w; lo = l; bk = j * 0.01; } } }
    }
    const wy = TOP - gy0 + CFG.railTop + 0.031;
    r.pitch = Math.asin(clamp((CFG.railTop + 0.01) / 0.16, 0.05, 0.5)) * (1 - bk / 0.09);
    S_.q.setFromEuler(S_.e.set(r.pitch, r.yaw, 0, 'YXZ')).multiply(S_.q2.setFromAxisAngle(X_AXIS, -st.tilt));
    r.G.fromArray(st.c).applyQuaternion(S_.q).add(S_.a.set(xr, wy, lo + 0.014 - bk));
    return r;
  }
  for (const a of AL) {
    Object.assign(a, { S: new V3(), E: new V3(), W: new V3(), Wt: new V3(), G: new V3(), from: new V3(), to: new V3(), Qh: new QT(),
      fdir: new V3(-a.s * 0.3, -0.1, 1).normalize(), roll: 0, pitch: 0, wFix: 1, yawFix: 0, mode: 'rest', token: 0, resolve: null,
      GG: new V3(), av: new V3(), avT: new V3(), avV: new V3(), rk: 1, yk: 0, sw: 0, swT: 0, caps: new Float32Array(NC * CS), loc: new Float32Array(18 * 7), locAng: new Float32Array(NANG).fill(9), wc: new V3(), wv: new V3(), wo: new V3(), live: false, ph: 0, phV: 0, swK: 0, eDir: new V3(), out: new V3(), ahead: false, fut: new Float32Array(NC * CS), So: new V3(), Eo: new V3(), Wo: new V3(), Sv: new V3(), mt: 1, ms: 1, lift: 0,
      ext: 0, cr: 0, fw: 0, fo: 0, shrug: 0, short: 0, bk: 0, bkV: 0, lf: 0, custom: null, fid: 0, yawLast: -a.s * 0.3, tw: new V3(), tq: new QT() });
    a.rest = defaultRest(a);
    a.G.copy(a.rest.G); a.yawFix = a.rest.yaw; a.pitch = a.rest.pitch; a.roll = a.rest.roll;
  }

  /* ── 상태 ── */
  const P = { lean: 0, hp: 0, tilt: 0, yaw: 0, smile: 0, brow: 0, squint: 0, drop: 0, gazeDown: 0 };      // 몸짓이 주는 값(부드럽게 따라감)
  const Et = { lean: 0, hp: 0, tilt: 0, yaw: 0, smile: 0, brow: 0, squint: 0, drop: 0, gazeDown: 0 };
  const EM = { name: 'idle', t: 0, dur: 0, res: null, variant: 0, glow: 0 }, osc = { hp: 0, yaw: 0 };
  const mouth = { env: null, t: 0, o: 0 };                         // 말하는 입: 40 ms 마다의 크기, 흐른 시간(ms), 지금 벌어진 정도
  const body = { lean: BASE_LEAN, twist: 0, side: 0 };
  const hd = { y: 0, yV: 0, p: 0, pV: 0, gy: 0, gp: 0, ey: 0, ep: 0, jy: 0, jp: 0, jNext: 0 };
  const blink = { next: 1200 + Math.random() * 3000, t: 1 }, glance = { next: 3000 + Math.random() * 5000, t: 1, dur: 1, y: 0, p: 0 };
  const lookT = new V3(), lookL = new V3(), own = new V3(), label = new V3(), pivot = new V3();
  let hasLook = false, fidNext = 6000 + Math.random() * 8000, clock = 0;
  const FW = { on: false, t: 0, w: 0, ms: 350, eye: new V3(), wide: B.sx + 0.03, drop: 0.05, back: 0.19 };
  const QF = new QT().setFromAxisAngle(Y_AXIS, g.rotation.y), QFI = QF.clone().invert();
  if (seat !== undefined) toLocal(P3D.seats[seat].cards, own); else toLocal(P3D.spots.pot, own);

  function shoulderAt(a, lean, twist, side, out, k, x) {      // k, x = 일어선 정도와 옆 이동(생략하면 지금 값)
    if (k === undefined) { k = RISE.k; x = RISE.x; }
    out.set(shX(a), SH_Y + a.shrug, shZ(a)).applyEuler(S_.e.set(lean, twist, side, 'YXZ'));
    out.x += x - midX(lean, twist); out.y += HIP_Y + liftOf(lean) + RISE.up * k; out.z += HIP_Z + scootOf(lean) + RISE.fwd * k; return out;
  }
  /* 어깨 관절의 자리(몸통 좌표): 딜러는 쉴 때 어깨를 1 cm 뒤로·1 cm 바깥으로 펴고, 멀리 뻗거나 몸 앞을 가로지를 때 앞으로 내민다 */
  const shX = a => a.s * (B.sx + (lithe ? 0.01 * (1 - a.ext) : 0) - a.cr * 0.012), shZ = a => SH_Z + a.ext * 0.03 + (lithe ? a.cr * 0.024 - 0.01 * (1 - a.ext) : 0);
  /* 손목(가는 중이면 가려는 데까지)이 제 어깨에서 몸 가운데 쪽으로 얼마나 넘어가 있나(0~1) */
  const crossOf = a => sstep(0.09, 0.27, B.sx - Math.min(a.Wt.x * a.s, (a.mode === 'reach' ? a.Wt.x + a.to.x - a.G.x : a.Wt.x) * a.s));
  const midX = (lean, twist) => tight() ? Math.sin(twist) * (SH_Y * Math.sin(lean) + SH_Z * Math.cos(lean)) : 0;      // 어깨를 돌리면 어깨 가운데가 옆으로 쏠리는 만큼: 좁은 자리에서는 엉덩이를 그만큼 옮겨 옆 사람 쪽으로 가지 않는다
  /* 손목 목표 w 가 팔 길이의 ratio 안에 들어오려면 몸을 얼마나 숙여야 하나(base 이상, 못 미치면 가장 가까워지는 각) */
  let turn = 0;                                            // 좁은 자리에서 먼 손 쪽 어깨를 내미느라 돌릴 각
  const distAt = (a, w, l, k, x) => shoulderAt(a, l, turn, 0, S_.d, k, x).distanceTo(w);
  function leanFor(a, w, base, ratio, k, x) {
    if (k === undefined) { k = RISE.k; x = RISE.x; }
    const R = ARM * ratio;
    let lo = base, dl = distAt(a, w, lo, k, x) - R; if (dl <= 0) return base;
    let hi = clamp(Math.atan2(w.z - HIP_Z - RISE.fwd * k, w.y - HIP_Y - RISE.up * k), base, Math.max(base, leanMax(k))), dh = distAt(a, w, hi, k, x) - R;
    if (dh >= 0) return hi;
    /* 넉 번 반씩 좁힌 뒤 곧은 선으로 어림해 다가간다(늘 닿는 쪽 끝을 돌려준다). 반씩만 좁히면 마지막 칸 크기만큼 몸이 떤다 */
    for (let i = 0; i < 7; i++) { const t = i < 4 ? 0.5 : 0.05 + 0.95 * dl / (dl - dh), mid = lo + (hi - lo) * t, d = distAt(a, w, mid, k, x) - R; if (d > 0) { lo = mid; dl = d; } else { hi = mid; dh = d; } }
    return hi;
  }
  /* 그 목표에 닿으려면 얼마나 일어서야 하나(0~1). 옆 이동은 일어선 만큼 먼 손 쪽으로 따라간다 */
  const sideFor = (a, w) => clamp((w.x - a.s * B.sx) * 0.75, -RISE.side, RISE.side);
  function riseFor(a, w, base, ratio) {
    const R = ARM * ratio, xs = sideFor(a, w), ok = k => distAt(a, w, leanFor(a, w, base, ratio, k, xs * k), k, xs * k) <= R;
    if (ok(0)) return 0;
    if (!ok(1)) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
    return hi;
  }
  /* 손 방향과 손목 목표: 접점 좌표계(Qc) = yaw·pitch·roll, 손 = Qc · 자세별 기울기 */
  function aimHand(a) {
    const h = a.hand, f = a.fdir, G = a.GG.copy(a.G).add(a.av); G.z -= a.bk; G.x += a.fo; if (a.av.x || a.av.z || a.bk) G.y = Math.max(G.y, floorL(G.x, G.z));
    const yawAuto = f.x * f.x + f.z * f.z > 0.06 ? (a.yawLast = Math.atan2(f.x, f.z)) : a.yawLast;      // 팔뚝이 곧추서면 방향이 흔들린다
    const wf = a.wFix * (1 - a.yk);                       // 자리를 비켜 준 쉬는 손은 손목을 꺾지 않고 팔뚝을 따라간다
    const yaw = wf > 0.001 ? yawAuto + wrapPi(a.yawFix - yawAuto) * wf : yawAuto;
    layHand(a, G, a.pitch, yaw);
    /* 손끝이 펠트나 거기 놓인 카드를 파고들지 않게, 손에서 가장 낮은 점을 카드 두 장 두께 위로 든다(딜러 손은 자리마다 따로 재어 놓는다).
     * 레일 바로 옆을 짚어 손목이 레일에 묻히면 접점을 축으로 손을 숙여 손목을 든다. 쉬는 손(rk 1)과 딜러 손은 먼저 든 다음 모자란 만큼만 숙이고, 숙여서 손끝이
     * 더 내려가는 만큼은 손을 들고 그만큼 덜 숙인다(숙이고 나서 또 들면 손목이 4 cm 더 떠 있다가, 접점이 레일에 오르는 순간 한 프레임에 뚝 떨어진다) */
    const want = TOP - gy0 + 0.0028, over = !isDealer && edgeL(G.x, G.z) < -0.03, rk = isDealer ? 1 : a.rk; let up = 0, low = over && rk > 0.001 ? lowest(a) : 0, redo = rk < 0.999;
    if (over && low < want && rk > 0.001) { up = rk * Math.min(0.05, want - low); a.Wt.y += up; low += up; }
    const lack = floorL(a.Wt.x, a.Wt.z) + 0.02 * B.arm - a.Wt.y;
    if (lack > 0.001) {
      let d = Math.asin(clamp(lack / (Math.hypot(h.c.x, h.c.z) || 0.06), 0, 0.7)); if (!over && rk > 0.001) low = lowest(a);
      layHand(a, G, a.pitch + d, yaw); a.Wt.y += up; const dn = rk > 0.001 ? low - lowest(a) : 0; redo = redo || dn <= 0.001;
      if (dn > 0.001) { d *= lack / (lack + rk * dn); layHand(a, G, a.pitch + d, yaw); a.Wt.y += up; const q = rk * Math.max(0, low - lowest(a)); up += q; a.Wt.y += q; }
    }
    const hz = S_.a.set(0, 0, 1).applyQuaternion(a.Qh), ang = Math.acos(clamp(hz.dot(f), -1, 1));
    if (ang > 1.0) {                                     // 손목이 꺾이는 한계: 넘친 만큼 팔뚝 방향으로 돌려 준다
      S_.b.crossVectors(hz, f);
      if (S_.b.lengthSq() > 1e-8) {
        a.Qh.premultiply(S_.q2.setFromAxisAngle(S_.b.normalize(), ang - 1.0));
        a.Wt.copy(h.c).applyQuaternion(a.Qh).negate().add(G); a.Wt.y += up; redo = true;
      }
    }
    if (isDealer) {
      /* 다른 팔을 비켜 레일 쪽으로 물러난 손은 레일 위로 올라선다 */
      const m = Math.hypot(a.av.x, a.av.z); if (m > 1e-3) { const r = Math.max(0, railUnder(a) - 0.004) * Math.min(1, m / 0.03); up += r; a.Wt.y += r; }
      h.grip.position.copy(h.c); if (up > 0) h.grip.position.sub(S_.b.set(0, up, 0).applyQuaternion(S_.q2.copy(a.Qh).invert()));      // 쥔 카드·칩은 손바닥이 들린 만큼 뜨지 않고 손끝 밑 제 높이에 남는다
    } else if (over && redo && (low = lowest(a)) < want) a.Wt.y += Math.min(0.05, want - low);
  }
  /* 접점 G 에 손을 숙인 각 pitch, 방향 yaw 로 놓는다 → a.Qh, a.Wt */
  function layHand(a, G, pitch, yaw) {
    a.Qh.setFromEuler(S_.e.set(pitch, yaw, a.roll, 'YXZ')).multiply(S_.q2.setFromAxisAngle(X_AXIS, -a.hand.tilt));
    a.Wt.copy(a.hand.c).applyQuaternion(a.Qh).negate().add(G);
  }
  /* 지금 그려진 손 모양에서 가장 낮은 점의 높이 */
  function lowest(a) {
    const n = S_.a.set(0, -1, 0).applyQuaternion(S_.q2.copy(a.Qh).invert()), P = a.hand.geo.attributes.position.array;
    let e = -9; for (let i = 0; i < P.length; i += 3) { const d = P[i] * n.x + P[i + 1] * n.y + P[i + 2] * n.z; if (d > e) e = d; }
    return a.Wt.y - e;
  }
  /* 손의 캡슐들이 테이블·레일에 가장 깊이 묻힌 깊이 */
  function railUnder(a) {
    const L = a.loc, sx = a.hand.mesh.scale.x; let m = 0;
    for (let i = 0, o = 0; i < 18; i++, o += 7) for (let k = 0; k < 6; k += 3) { const p = S_.b.set(L[o + k] * sx, L[o + k + 1], L[o + k + 2]).applyQuaternion(a.Qh).add(a.Wt), d = floorL(p.x, p.z) + L[o + 6] - p.y; if (d > m) m = d; }
    return m;
  }
  /* 직접 구동(track): 준 손목 자리·손 방향을 그대로 쓴다. reach()/rest() 가 이어받을 수 있게 접점·yaw·pitch·roll 도 맞춰 둔다 */
  function aimTrack(a) {
    const h = a.hand;
    a.Qh.copy(a.tq); a.Wt.copy(a.tw);
    a.G.copy(h.c).applyQuaternion(a.Qh).add(a.Wt);
    S_.e.setFromQuaternion(S_.q.copy(a.Qh).multiply(S_.q2.setFromAxisAngle(X_AXIS, h.tilt)), 'YXZ');
    a.pitch = S_.e.x; a.yawFix = S_.e.y; a.roll = S_.e.z; a.wFix = 1;
  }
  /* ── 겹침 막기 ── */
  const toW = (v, out) => out.set(gx + v.x * cf + v.z * sf, gy0 + v.y, gz - v.x * sf + v.z * cf);
  const toDir = (v, out) => out.set(v.x * cf + v.z * sf, v.y, v.z * cf - v.x * sf);
  const wa = new V3(), wb = new V3(), qw = new QT(), pv = new V3(), own_ = [0, 1, 2, 3, 4, 5].map(() => new V3()), me_ = own_.map(() => new V3());
  /* 손목 W·손 방향 Qh·팔꿈치 E 에서 캡슐을 월드로 */
  function fillHand(a, W) {
    const h = a.hand, L = a.loc, C = a.locAng; let same = true;
    for (let i = 0; i < NANG; i++) if (Math.abs(C[i] - h.ang[i]) > 1e-4) { same = false; break; }
    if (!same) { C.set(h.ang); handCaps(h.m, h.ang, L); }
    toW(W, a.wc); qw.copy(QF).multiply(a.Qh);
    const sx = h.mesh.scale.x;
    for (let i = 0, o = 0; i < 18; i++, o += 7) {
      wa.set(L[o] * sx, L[o + 1], L[o + 2]).applyQuaternion(qw).add(a.wc); wb.set(L[o + 3] * sx, L[o + 4], L[o + 5]).applyQuaternion(qw).add(a.wc);
      setCap(a.caps, i, wa, wb, L[o + 6] * (sx < 1 ? 0.96 : 1));
    }
  }
  const FR = 0.036 * B.arm, UR = 0.046 * B.arm;
  function armCaps(P, S, E, W) { toW(E, wa); toW(W, wb); wb.lerp(wa, 0.05); setCap(P, 18, wa, wb, FR); toW(S, wb); setCap(P, 19, wb, wa, UR); }
  const fillArm = (a, E, W) => armCaps(a.caps, a.S, E, W);
  for (const a of AL) { a.fig = g; a.id = ++armId; a.self = isSelf; a.dl = isDealer; ARMS.push(a); }
  const near = [], ball = new Float32Array(4), hball = new Float32Array(4), poles = { P: new Float32Array(CS * 48), n: 0 };
  function gather(a) {                                    // 이 팔 가까이에 있는 다른 팔들과 칩 기둥
    near.length = 0;
    for (const b of ARMS) {
      if (b === a || !b.live || !b.fig.visible) continue;
      const dx = b.wc.x - a.wc.x, dz = b.wc.z - a.wc.z; if (dx * dx + dz * dz < 0.64) { near.push(b); ballOf(b.caps, 18, b.ball || (b.ball = new Float32Array(4))); }        // 손 부분(0…17)만: 아래팔·위팔은 따로 잰다
    }
    poles.n = 0;
    if (People.piles) for (const p of People.piles) {
      if (!p.group.visible || Math.hypot(p.group.position.x - a.wc.x, p.group.position.z - a.wc.z) > 0.6) continue;
      if (p.seat === seat && !isDealer && a.mode !== 'rest' && a.mode !== 'resting') continue;      // 제 칩을 만지는 중이다
      if (p.bet && (isDealer || p.seat === seat)) continue;
      const q = p.group.position, c = Math.cos(p.group.rotation.y), s = Math.sin(p.group.rotation.y);
      for (const k of Chips.columns(p.group)) {
        if (poles.n >= 48) break;
        const x = q.x + k.x * c + k.z * s, z = q.z - k.x * s + k.z * c, r = Chips.R;
        wa.set(x, TOP - 0.03, z); wb.set(x, Math.max(TOP - 0.03, TOP + k.t - r * 0.55), z); setCap(poles.P, poles.n++, wa, wb, r);
      }
    }
  }
  /* 내 쉬는 손: 딜러가 베팅·접은 패를 걷느라 팔이 그 위로 오면 몸 쪽으로 최대 5 cm 부드럽게 물렀다가, 지나가면 천천히 돌아온다. 물러나지 않은 자리로 재므로 오락가락하지 않는다 */
  function backOff(a, dts) {
    let d = 0;
    if (a.mode === 'rest' && a.live) for (const b of ARMS) {
      if (!b.dl || !b.live || !b.fig.visible) continue;
      const x = sf * a.bk, z = cf * a.bk; ballOf(a.caps, 18, ball); ball[0] += x; ball[2] += z; ball[3] += 0.02;
      for (let k = 0; k < 2; k++) for (let j = 18, Q = k ? b.fut : b.caps; j < 20; j++) if (!capApart(Q, j, 0, 0, 0, ball)) for (let i = 0; i < 19; i++) d = Math.max(d, capDepth(a.caps, i, x, 0, z, Q, j) + 0.012);
    }
    const w = Math.min(0.05, d * 1.4); if (w || a.bk) { ease2(a, 'bk', w, w > a.bk ? 16 : 5, dts); if (a.bk < 1e-4 && !w) a.bk = a.bkV = 0; }
  }
  const tight = () => !tb && !isDealer && P3D.seats.length > 5;      // 9인: 의자가 촘촘해 팔꿈치를 몸에 붙인다
  const pri = a => (PR[a.mode] || 0) + (a.self ? 6 : 0);
  const yields = (a, b) => { const p = pri(a), q = pri(b); if (p !== q) return p < q; return a.id > b.id; };
  /* 손을 비킬 거리: 겹치는 가운데 가장 깊은 곳부터 조금씩 밀어 본다 → a.avT(제 몸 좌표) */
  let give = false;                                       // 내 손: 켜 둔 동안만, 쉬는 손이 일하는 제 다른 손에 자리를 내준다
  function dodge(a, held) {
    const st = held ? a.avT : a.av; let x = st.x * cf + st.z * sf, y = st.y, z = st.z * cf - st.x * sf;
    a.avT.set(0, 0, 0);
    if (isSelf && !(give && (a.mode === 'rest' || a.mode === 'resting')) || a.mode === 'track') return;
    fillHand(a, pv.copy(a.Wt).sub(a.av)); fillArm(a, S_.b.copy(a.E).sub(a.av), pv); a.bare = true; gather(a);
    if (!near.length && !poles.n) return;
    ballOf(a.caps, 19, ball); ballOf(a.caps, 18, hball);
    const idle = a.mode === 'rest' || a.mode === 'resting', max = idle ? a.custom && a.custom.stay || (tight() || isDealer ? 0.13 : 0.2) : 0.05, ni = 19;
    /* 지금 비켜 있는 자리에서 이어서 푼다: 거기서 더 안 겹치면 그대로 머물고, 조금 돌아가도 넉넉히 빌 때만 돌아간다(매번 처음부터 풀면 두 답 사이를 오가며 떤다) */
    let back = !held && x * x + y * y + z * z > 1e-8;
    const x0 = x, y0 = y, z0 = z, BK = 0.8; let d0 = -1, bd = 9, bx = 0, by = 0, bz = 0;
    /* 제 다른 손은 어디로 가는지 알고 있다: 지금 자리와 곧 지날 자리들을 본다(방금 dodge 를 푼 손의 캡슐에는 비켜 선 만큼이 빠져 있으므로 더한다) */
    const o = a.s > 0 ? arms.R : arms.L, on = !idle ? 1 : o.mt < 1 || o.mode === 'track' ? 6 : o.avT.distanceToSquared(o.av) > 1e-6 ? 2 : 1;      // 일하는 두 손은 일부러 가까이 모으므로 지금 자리만
    const am = a.mt < 1; if (am) for (let q = 1; q < (idle ? 6 : 2); q++) toDir(stride(a, 0.09 * q, pv.set(0, 0, 0)), me_[q]);      // 이 손도 가는 중이면 같은 때의 자리끼리 견준다
    if (o.live) for (let q = 0; q < on; q++) { const v = own_[q]; if (q) toDir(soon(o, 0.09 * q, pv), v); else v.set(0, 0, 0); if (o.bare) v.add(toDir(o.av, pv)); }
    const both = idle && (o.mode === 'rest' || o.mode === 'resting') && o.av.lengthSq() > 4e-4;      // 다른 손이 남의 팔에 밀려 이쪽으로 와 있으면 이 손도 자리를 내준다
    if (back) { x *= BK; y *= BK; z *= BK; }
    for (let it = 0; it < 11; it++) {
      let d = 0, nx = 0, ny = 0, nz = 0, mine = false; const GAP = back ? 0.009 : held && !it ? 0 : 0.004;
      for (const b of near) {
        if (!yields(a, b) && !(both && b === o) || isSelf && b !== o) continue;
        /* 다가오는 팔은 0.45 초 뒤의 자리까지 미리 보고 비킨다 */
        const own = b === o, w = b.wv, ah = own ? on : (PR[b.mode] || 0) > 1 && w.x * w.x + w.z * w.z > 0.02 ? (idle ? 6 : 2) : 1;
        for (let q = 0; q < ah; q++) { const h = own ? 1 : q * 0.09, u = own ? own_[q] : w; let X = x - u.x * h, Y = y - u.y * h, Z = z - u.z * h; if (am && q) { X += me_[q].x; Y += me_[q].y; Z += me_[q].z; }
          const hh = !apart(hball[0] + X, hball[1] + Y, hball[2] + Z, hball[3], b.ball), hA = !capApart(b.caps, 18, -X, -Y, -Z, hball);
          for (let i = hh || hA ? 0 : 18; i < ni; i++) for (let j = (i === 18 || hh) && !capApart(a.caps, i, X, Y, Z, b.ball) ? 0 : 18; j < 19; j++) if (capDepth(a.caps, i, X, Y, Z, b.caps, j) + GAP > d) { d = sg.d + GAP; nx = sg.x; ny = sg.y; nz = sg.z; mine = own; } }
      }
      if (!isSelf) for (let j = 0; j < poles.n; j++) if (!capApart(poles.P, j, -x, -y, -z, ball)) for (let i = 0; i < ni; i++) if (capDepth(a.caps, i, x, y, z, poles.P, j) + GAP / 2 > d) { d = sg.d + GAP / 2; nx = sg.x; ny = sg.y; nz = sg.z; mine = false; }
      if (d < 0.0004) { d0 = -1; break; }
      if (back) { back = false; x = x0; y = y0; z = z0; continue; }
      if (d0 < 0) d0 = d; const far = d + 0.05 * Math.hypot(x - x0, y - y0, z - z0); if (far < bd) { bd = far; bx = x; by = y; bz = z; }
      if (idle) {                                         // 옆으로 밀리되 제 몸 쪽으로 더 기운다. 상대가 제 다른 팔을 비킬 때는 늘 바깥쪽으로(카드에 얹은 왼손이 뻗는 오른팔 밑으로 기어 들어가 제 칩에 박혔다)
        if (mine && !isDealer && !isSelf) { const w = nx * cf - nz * sf; if (w * a.s < 0) { nx -= 2 * w * cf; nz += 2 * w * sf; } }
        let l = Math.hypot(nx, nz); if (l > 1e-3) { nx /= l; nz /= l; } else { nx = nz = 0; }
        nx -= sf * 0.7; nz -= cf * 0.7; l = Math.hypot(nx, nz) || 1; d *= 1.3; x += nx / l * d; z += nz / l * d;
      } else { x += nx * d * 0.35; z += nz * d * 0.35; y += d * (0.45 + 0.55 * Math.max(0, ny)); }
      const l = Math.hypot(x, y, z); if (l > max) { const k = max / l; x *= k; y *= k; z *= k; if (l > max * 1.6) break; }
    }
    if (d0 >= 0) { if (bd < d0 - 0.004) { x = bx; y = by; z = bz; } else { x = x0; y = y0; z = z0; } }      // 다 비킬 자리가 없으면 가장 덜 겹치는 데로. 나아지지 않으면 가만히 있는다
    a.avT.set(x * cf - z * sf, y, x * sf + z * cf);
    /* 몸을 숙인 동안 어깨 밑까지 물러나면 팔이 접히며 팔꿈치가 홱 뒤집힌다: 어깨에서 25 cm 는 떨어뜨린다 */
    if (a.avT.z < 0) { const p = pv.copy(a.Wt).sub(a.av).add(a.avT).sub(a.S), r = 0.0625 - p.x * p.x - p.y * p.y; if (r > 0 && p.z < Math.sqrt(r)) a.avT.z = Math.min(0, a.avT.z + Math.sqrt(r) - p.z); }
  }
  function stepDodge(a, dt) {
    /* 쉬는 손이 크게 비키기로 했으면 잠깐은 그 결정을 지킨다(좌우로 마음을 바꾸며 떨지 않게) */
    const idle = a.mode === 'rest' || a.mode === 'resting';
    const held = idle && a.keep > 0; dodge(a, held);        // 지키는 동안에도 그 자리가 막히면 거기서부터 더 비킨다
    if (held) a.keep -= dt; else a.keep = idle && a.avT.distanceToSquared(a.av) > 0.0009 ? 260 : 0;
    /* 임계 감쇠로 따라간다: 비키러 나설 때도, 마음이 바뀔 때도 손이 한 프레임에 튀지 않는다 */
    const w = a.avT.lengthSq() > a.av.lengthSq() ? 40 : 6.5, t = dt / 1000, e = Math.exp(-w * t), v = a.avV, d = S_.a.copy(a.av).sub(a.avT), c = S_.b.copy(d).multiplyScalar(w).add(v).multiplyScalar(t);
    v.addScaledVector(c, -w).multiplyScalar(e); if (v.lengthSq() > 0.81) v.setLength(0.9); d.add(c).multiplyScalar(e).add(a.avT).sub(a.av); if (d.length() > 0.9 * t) d.setLength(0.9 * t); a.av.add(d);
    if (a.av.lengthSq() < 1e-9 && a.avT.lengthSq() === 0 && v.lengthSq() < 1e-6) { a.av.set(0, 0, 0); v.set(0, 0, 0); }
  }
  /* 팔이 남의 팔·칩에 파고드는 깊이. 지금 자리는 내가 비켜야 할 팔만 보고, next 는 모두가 곧 있을 자리(b.fut: 0.15 초 뒤 + 비키기로 한 각)로 잰다.
     둘이 한꺼번에 비키면 또 만난다: 덜 급한 쪽이 비키고, 다른 쪽은 그래도 겹칠 때만 돕는다 */
  function armHit(a, next) {
    let d = 0;
    for (const b of near) {
      const own = b.fig === g, first = own || isDealer || yields(a, b), ease = first ? 0 : 0.012;
      if (next ? own : !first) continue;
      const Q = next ? b.fut : b.caps, B = b.caps, w = 18 * CS + 3, x = B[w] - Q[w], y = B[w + 1] - Q[w + 1], z = B[w + 2] - Q[w + 2];      // 손도 손목이 옮겨 갈 만큼 앞서 본다: 팔꿈치가 닿기 전에 미리 든다(닿은 뒤에야 들면 몇 프레임은 손을 뚫고 지난다)
      for (let i = 18; i < 20; i++) {
        if (own && i === 19) continue;
        if (!capApart(a.caps, i, x, y, z, b.ball)) for (let j = 0; j < 18; j++) if (capDepth(a.caps, i, x, y, z, B, j) - ease > d) d = sg.d - ease;
        for (let j = 18; j < (own ? 19 : 20); j++) if (capDepth(a.caps, i, 0, 0, 0, Q, j) - ease > d) d = sg.d - ease;
      }
    }
    if (!next) for (let j = 0; j < poles.n; j++) if (capDepth(a.caps, 18, 0, 0, 0, poles.P, j) > d) d = sg.d;
    return d;
  }
  /* ── 팔꿈치 ── 어깨 S 와 손목 W 를 잇는 축 둘레로 도는 각 phi 하나로 푼다: 0 = 축 아래로 늘어뜨림, 커질수록 바깥으로 들린다 */
  const axis = () => ({ S: new V3(), W: new V3(), s: new V3(), t: new V3(), dir: new V3(), u: new V3(), v: new V3(), ak: 0, hk: 0, sg: 1, k: 1 }), AX = axis(), AH = axis(), AB = axis(), RL = { m: 0, n: 0, s: 0 };
  /* 두 토막 l1·l2 로 거리 D 를 이을 때: ak = 어깨에서 팔꿈치 발치까지, hk = 축에서 팔꿈치까지 */
  const fold = (D, l1, l2, X) => { X.ak = (l1 * l1 - l2 * l2 + D * D) / (2 * D); X.hk = Math.sqrt(Math.max(0, l1 * l1 - X.ak * X.ak)); return X; };
  /* 딜러: 거리 d 까지는 제 팔 그대로 접고, 그다음은 팔꿈치 깊이 hk 가 완만한 곡선으로 줄어 다 뻗은 자리에서 늘린 팔과 만난다. 토막 길이로만 풀면 팔이 거의 다 펴지는 순간 팔꿈치가 한 프레임에 2~3 cm 씩 튄다 */
  const SOFT = lithe ? (() => { const d = 0.435, m = ARM * 0.992, w = m - d, a = fold(d, N1, N2, {}), z = fold(m, L1, L2, {}), k = -a.ak * (0.5 - (N1 * N1 - N2 * N2) / (2 * d * d)) / a.hk; return { d, w, h: a.hk, k, c: (z.hk - a.hk - k * w) / (w * w), r: a.ak / d, r1: z.ak / m }; })() : null;
  function setAxis(X, a, S, W) {
    const dir = X.dir.subVectors(W, S), D = clamp(dir.length(), 0.14, ARM * 0.992); dir.normalize();
    X.S.copy(S); X.W.copy(S).addScaledVector(dir, D); const q = SOFT ? D - SOFT.d : 0; if (q > 0) { X.ak = D * lerp(SOFT.r, SOFT.r1, q / SOFT.w); X.hk = SOFT.h + q * (SOFT.k + q * SOFT.c); } else fold(D, N1, N2, X);
    const u = X.u.copy(DOWN).addScaledVector(dir, -DOWN.dot(dir)); X.k = clamp((u.length() - 0.3) / 0.3, 0, 1); if (u.lengthSq() < 0.01) u.set(0, 0, -1).addScaledVector(dir, dir.z);
    X.v.crossVectors(dir, u.normalize()); X.sg = X.v.x * a.s - X.v.z * 0.3 + X.v.dot(a.eDir) * 0.2 >= 0 ? 1 : -1;      // 바깥이 어느 쪽인가: 경계 가까이에서는 팔꿈치가 있던 쪽을 지킨다
  }
  const elbowAt = (X, p, out) => { const c = Math.cos(p) * X.hk, s = Math.sin(p) * X.hk * X.sg, { S, dir, u, v, ak } = X; return out.set(S.x + dir.x * ak + u.x * c + v.x * s, S.y + dir.y * ak + u.y * c + v.y * s, S.z + dir.z * ak + u.z * c + v.z * s); };
  /* 팔이 레일·테이블·앞의 더미에 얼마나 묻히나(slack 만큼은 봐준다) → RL.m 가장 깊은 곳, RL.n 팔꿈치를 그만큼 들면 나온다, RL.s 묻히지 않았으면 떠 있는 틈까지(음수).
     푹신한 레일은 팔 무게로 1.2 cm 눌린다. 표본 사이에서 바깥 모서리를 넘으면 그 자리도 잰다(표본만 재면 손목이 1 cm 움직일 때 팔꿈치가 몇 cm 씩 튄다) */
  const distL = onT(flat ? (x, z) => edgeDist(x, z) + flat + ROUT : tb ? edgeDist : edgeMain), RIN = CFG.railIn + 0.015, ROUT = CFG.railOut + 0.015, RTOP = flat ? 0 : CFG.railTop - 0.012;
  function armLack(S, E, W, slack) {
    RL.m = RL.n = 0; RL.s = -9;
    for (let q = 0; q < 2; q++) {
      const P = q ? S : E, Q = q ? E : W, N = q ? 2 : 4;
      for (let i = 0, d0 = 0, t0 = 0; i <= N; i++) {
        const t = q ? 0.45 + 0.275 * i : 0.21 * i, x = lerp(P.x, Q.x, t), y = lerp(P.y, Q.y, t), z = lerp(P.z, Q.z, t), wx = gx + x * cf + z * sf, wz = gz - x * sf + z * cf;
        const d = distL(wx, wz), r = (q ? 0.05 : lerp(0.045, 0.031, t)) * B.arm - slack - gy0, k = d < 0 ? -d / RIN : d / ROUT;
        let l = d > ROUT ? -9 : TOP + (k < 1 ? RTOP * Math.sqrt(1 - k * k) : 0) + (lap && !q ? lap(wx, wz) : 0) + r - y;
        if (bump && !q && i < 4) l = Math.max(l, bumpL(x, z) + r + gy0 - y);
        if (l > RL.s) RL.s = l;
        if (l > 0) { RL.m = Math.max(RL.m, l); RL.n = Math.max(RL.n, l / (q ? t : 1 - t * 0.9)); }
        if (i && (d > ROUT) !== (d0 > ROUT)) {
          const w = lerp(t0, t, (ROUT - d0) / (d - d0)), e = TOP + r - lerp(P.y, Q.y, w); if (e > RL.s) RL.s = e;
          if (e > 0) { RL.m = Math.max(RL.m, e); RL.n = Math.max(RL.n, e / (q ? w : 1 - w * 0.9)); }
        }
        d0 = d; t0 = t;
      }
    }
    return RL.m;
  }
  /* 팔꿈치를 어디에 둘까: 편한 각에서 시작해, 팔이 닿지 않을 때까지 들어 올린다(남은 깊이는 RL.m) */
  const hang = (a, X) => {
    const m = clamp((X.S.x - X.W.x) * a.s / 0.22, -0.4, 1), p = clamp(B.hx < 1 ? 0.24 + 0.36 * m : 0.42 + 0.45 * m, 0.12, 0.95) * (tight() ? 0.1 : 1);
    return X.k < 1 ? lerp(Math.atan2((X.v.x * a.s * 0.8 - X.v.z * 0.6) * X.sg, X.u.x * a.s * 0.8 - X.u.z * 0.6), p, X.k) : p;      // 손이 어깨 바로 밑에 오면 '아래' 가 어느 쪽인지 홱홱 바뀐다: 그때는 바깥 뒤쪽을 본다
  };
  /* 딜러의 몸통(갈비통 + 가슴)에서 팔이 떨어진 거리(m). 몸통 좌표(골반이 원점, 숙이고 비튼 것을 되돌린 것)로 옮겨 잰다. 겉면은 새 조끼(가슴 +40 mm)에 맞춘 값이다 */
  const TI = new M4(), bq = new V3(), RIB = { x: 0.1324, z: 0.0927, c: 0.0292, up: 0.0081 }, BUST = { x: 0.05, y: 0.4323, z: 0.0754, a: 0.0841, b: 0.0945, c: 0.1149 }, ROOM = 0.013;
  const shell = (x, y, z, a, b, c) => { x /= a; y /= b; z /= c; const e = Math.sqrt(x * x + y * y + z * z); if (e < 0.05) return -0.06; x /= a; y /= b; z /= c; return (e - 1) * e / Math.sqrt(x * x + y * y + z * z); };      // 타원체(또는 기둥) 겉까지의 거리 어림
  function bodyRoom(S, E, W) {
    let m = 9;
    for (let q = 0; q < 2; q++) for (let i = 1; i < 7; i++) {
      const t = q ? i / 6 : 0.28 + 0.12 * i, r = q ? 0.0345 - 0.0065 * t : 0.043 - 0.0085 * t; bq.lerpVectors(q ? E : S, q ? W : E, t).applyMatrix4(TI);
      if (bq.y > 0.1 && bq.y < 0.49) m = Math.min(m, shell(bq.x, 0, bq.z - RIB.c, RIB.x - RIB.up * sstep(0.38, 0.48, bq.y), 1, RIB.z) - r);
      if (bq.y > 0.29 && bq.y < 0.51) m = Math.min(m, shell(Math.abs(bq.x) - BUST.x, bq.y - BUST.y, bq.z - BUST.z, BUST.a, BUST.b, BUST.c) - r);
    }
    return m;
  }
  /* 딜러: 팔이 레일·테이블에서 막 벗어나는 가장 낮은 각. 벗어난 데와 묻힌 데 사이를 끝까지 좁혀 찾는다(어림으로 들어 올리면 늘 필요한 것보다 5 cm 남짓 더 벌어지고, 덜 좁히면 각이 칸칸이 뛰어 떤다).
   * 그 각에서 팔이 몸통에 붙으면(slack 없이 물을 때만) 붙은 만큼 바깥으로 돌린다: 조금씩 세 번, 모두 합쳐 0.55 rad 까지. 딱 떨어지는 각을 찾으려 들면 몸 앞을 가로지르는 팔은 어깨 위까지 팔꿈치를 쳐든다 */
  function least(X, p, slack) {
    let at = 9; const TOPP = 2.2, sl = slack - 0.016 * sstep(0.3, 0.45, Math.abs(X.W.x)), lack = q => { at = q; armLack(X.S, elbowAt(X, q, pv), X.W, sl); return RL.s; };      // 옆으로 멀리 뻗는 팔은 레일에 기대지 않고 조금 띄운다(그 밑에 옆 사람 손이 있다)
    let q = p, f0 = lack(q);
    if (f0 > 0 && q < TOPP) {
      let lo = q, hi = q, f1 = f0; while (f1 > 0 && hi < TOPP) { lo = hi; f0 = f1; hi = Math.min(TOPP, hi + 0.3); f1 = lack(hi); }
      if (f1 <= 0) for (let i = 0, sd = 0; i < 10 && hi - lo > 5e-4; i++) {
        const m = lo + (hi - lo) * clamp(f0 / (f0 - f1 || 1e-9), 0.02, 0.98), v = lack(m);
        if (v > 0) { lo = m; f0 = v; if (sd > 0) f1 *= 0.5; sd = 1; } else { hi = m; f1 = v; if (sd < 0) f0 *= 0.5; sd = -1; if (v > -8e-5) break; }
      }
      q = hi;
    }
    if (!slack) for (let i = 0, left = 0.55; i < 3 && left > 1e-3; i++) { const l = ROOM - bodyRoom(X.S, elbowAt(X, q, pv), X.W); if (l <= 0) break; const d = Math.min(left, l * 6); q += d; left -= d; }
    if (at !== q) lack(q); return q;
  }
  function raise(X, p, slack) {
    if (lithe) return least(X, p, slack);
    const c0 = X.S.y + X.dir.y * X.ak, kk = -X.hk * X.u.y;
    for (let it = 0; ; it++) {
      const y = elbowAt(X, p, pv).y; armLack(X.S, pv, X.W, slack);
      if (RL.n < 2e-4 || it >= 3 || kk < 1e-4) return p;
      const np = Math.acos(clamp((c0 - (y + RL.n)) / kk, -1, 1));
      if (np <= p + 1e-3 || p >= 2.2) return p;
      if (np - p > 0.35 && p < 0.7 && tight()) { for (let i = 1; i < 5; i++) { armLack(X.S, elbowAt(X, p + 0.09 * i, pv), X.W, slack); if (RL.n < 2e-4) return p + 0.09 * i; } }      // 9인: 늘어뜨린 팔꿈치가 레일 바깥 모서리에 스칠 뿐이면 레일 위로 넘기지 않고 조금만 벌려 비킨다
      p = Math.min(2.2, np);
    }
  }
  /* 다른 팔·칩에 걸리면 옆으로 더 돌린다 → a.sw. 좁은 자리(9인)에서는 팔꿈치를 거의 위로 들 때까지 찾아본다 */
  function swivel(a, X, base, dts) {
    gather(a); const slim = tight() || isDealer;
    const Y = a.ahead ? AH : X, gap = a.sw ? GAP : 0;
    const cost = p => {
      armCaps(a.caps, Y.S, elbowAt(Y, p, pv), Y.W); const h = armHit(a, true);
      fillArm(a, elbowAt(X, p, pv), X.W); return Math.max(0, h, armHit(a) + gap) + 2 * Math.max(0, armLack(X.S, pv, X.W, 0) - 0.002);
    };
    let hot = false; a.swT = 0;
    if (near.length || poles.n) {
      let best = cost(base), bp = 0; const c0 = best;
      if (best > 0.001) for (let k = 1, K = slim ? 15 : 4; k <= K && 0.002 * k < best; k++) for (const q of [k, -k]) {
        const p = q * 0.085; if (base + p > 2.2 || base + p < (slim ? -0.9 : -0.5)) continue;
        const c = cost(base + p) + 0.002 * k + (p * a.sw < 0 ? 0.006 : 0); if (c < best - 1e-4) { best = c; bp = p; }
      }
      const pv0 = a.swK; if (pv0 !== bp && (c0 > 0.001 || pv0) && cost(base + pv0) + Math.abs(pv0) * 0.024 < best + 0.004) bp = pv0;      // 거의 같으면 지금 팔꿈치 자리를 지킨다
      a.swT = a.swK = bp; if (a.sw && bp !== a.sw) { fillArm(a, a.E, X.W); hot = armHit(a) > 0.003; }
    } else a.swK = 0;
    hot = hot || Math.abs(a.swT) > Math.abs(a.sw); const m = (hot ? 5.5 : 1.4) * dts;       // 비킬 때와 아직 겹쳐 있을 때는 빨리, 다 비킨 뒤 돌아올 때는 천천히
    a.sw += clamp((a.swT - a.sw) * (1 - Math.exp(-dts / (hot ? 0.065 : 0.4))), -m, m);
    if (Math.abs(a.sw) < 1e-4 && !a.swT) a.sw = 0;
  }
  /* tau 초 뒤에 손목이 지금에서 얼마나 옮겨 가 있을까(제 몸 좌표) */
  function soon(a, tau, out) {
    if (a.mode === 'track' || isDealer && a.ms <= 1 && a.mode === 'reach') return out.set(a.wv.x * cf - a.wv.z * sf, a.wv.y, a.wv.x * sf + a.wv.z * cf).multiplyScalar(tau);
    return stride(a, tau, out.set(0, 0, 0)).addScaledVector(a.avT, 0.8).addScaledVector(a.av, -0.8);
  }
  function stride(a, tau, out) {                          // 가는 길 위에서 그만큼 나아간 거리
    if (a.mt < 1) { const e = minJerk(Math.min(1, a.mt + tau * 1000 / a.ms)); out.lerpVectors(a.from, a.to, e); out.y = Math.max(out.y + a.lift * Math.sin(PI * e), floorL(out.x, out.z)); out.sub(a.G); }
    return out;
  }
  /* 9인 손님과 딜러의 팔꿈치는 어깨·손목이 움직인 것보다 초속 1.2 m 넘게 앞서 가지 않는다. 접힌 팔은 레일 모서리에 스칠 때마다 팔꿈치가 한 프레임에 3~5 cm 씩 튀었다:
     모자란 만큼은 다음 프레임들이 이어서 간다(그동안 레일에 조금 묻혀 있어도 테이블 바깥쪽 아래라 보이지 않는다) */
  function calmElbow(a, X, dts, sm) {
    const E0 = a.Eo, lim = 1.2 * dts + Math.max(sm, a.W.distanceTo(a.Wo)); if (a.E.distanceTo(E0) <= lim) return;
    const e = S_.c.copy(E0).sub(X.S), p1 = a.ph + a.sw; let p0 = Math.atan2(e.dot(X.v) * X.sg, e.dot(X.u)); p0 = p1 + wrapPi(p0 - p1);      // 지금 팔꿈치에서 가장 가까운 각
    let lo = 0, hi = 1; for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (elbowAt(X, p0 + (p1 - p0) * m, pv).distanceTo(E0) <= lim) lo = m; else hi = m; }
    a.ph = p0 + (p1 - p0) * lo - a.sw; a.phV *= lo; elbowAt(X, a.ph + a.sw, a.E);
  }
  /* 해석적 2-본 IK. 팔꿈치는 아래·바깥으로 두되, 팔이 레일·테이블에 닿으면 닿지 않을 때까지 들어 올린다 */
  function solveArm(a, kf, dts) {
    const S = a.S, maxR = ARM * 0.992, minR = 0.14, X = AX, on = !tb && window.Phone && Phone.spot; bump = a.bp || null; lap = on && Math.hypot(on.x - gx, on.z - gz) < 1.1 ? Phone.rise : null;
    let lift = 0, lift0 = false, phi = 0, up = 0; const sm = S.distanceTo(a.So);
    for (let pass = 0; pass < 4; pass++) {
      const d = S_.a.subVectors(a.Wt, S); d.y += up = lift;
      /* 9인: 몸을 숙인 어깨가 쉬는 손 바로 위까지 오면, 비키느라 당겨 두었던 손이 쉬는 자리까지 밀려난다(더 나가면 아래팔이 레일을 파고든다). 팔이 다 접히면 어깨가 조금만 움직여도 팔꿈치가 휙 돈다 */
      if (tight() && !isSelf && (a.mode === 'rest' || a.mode === 'resting')) { const l = d.length(); if (l < 0.3) { const q = 0.15 + l * l / 0.6; d.z = Math.max(d.z, Math.min(restOf(a).G.z - 0.062 - S.z, Math.sqrt(Math.max(0, q * q - d.x * d.x - d.y * d.y)))); } }
      const dist = d.length();
      if (!pass) a.short = Math.max(0, dist - maxR);
      if (dist > maxR) d.multiplyScalar(maxR / dist); else if (dist < minR) { if (dist < 1e-5) d.set(0, -1, 0.3); d.setLength(minR); }
      a.W.copy(S).add(d); setAxis(X, a, S, a.W);
      phi = raise(X, Math.max(hang(a, X), a.mode === 'track' && a.up || 0), 0);
      /* 팔꿈치를 들어도 안 되면(다 뻗은 팔이 레일을 가로지를 때) 손목을 그만큼 띄운다.
         닿을 수 있는 목표라면 손이 제자리에 가는 쪽이 먼저다: 8 mm 까지만 띄운다 */
      const rem = RL.m; if (rem < (pass || a.lf < 0.002 ? 0.003 : 0.001) || a.mode === 'track') break;
      lift += rem * 1.5 + 0.003;
      if (!a.short && lift > 0.008) { if (lift0) break; lift = 0.008; lift0 = true; }
    }
    /* 쉬는 손: 띄울까 말까 하는 문턱에 걸린 손목이 한 프레임씩 8 mm 를 오르내리며 떨지 않게, 띄우는 양은 이어서 바뀐다 */
    if (a.live && (a.mode === 'rest' || a.mode === 'resting')) {
      a.lf += (up - a.lf) * (1 - Math.exp(-dts / 0.06));
      if (!a.short && Math.abs(a.lf - up) > 2e-4) { a.W.y += a.lf - up; setAxis(X, a, S, a.W); a.W.copy(X.W); phi = raise(X, hang(a, X), 0); }
    } else a.lf = up;
    /* 팔꿈치는 한순간에 넘어가지 않는다: 손목이 곧 지날 자리(0.075·0.15 초 뒤)까지 보고 미리 들기 시작해, 정해진 빠르기 안에서 이어서 돈다.
       그래도 늦어 팔이 레일에 8 mm 넘게 묻히면 그만큼만 더 빨리 민다 */
    if (isDealer) { if (dts > 0) { S_.c.subVectors(S, a.So).divideScalar(dts); if (a.live && S_.c.lengthSq() < 4) a.Sv.lerp(S_.c, 0.5); else a.Sv.set(0, 0, 0); } a.So.copy(S); }
    if (a.out.dot(X.v) * X.sg < 0) { a.sw = -a.sw; a.swK = -a.swK; a.phV = -a.phV; } a.out.copy(X.v).multiplyScalar(X.sg);      // '바깥' 이 반대쪽이 되면 돌던 것도 뒤집어 읽는다
    if (!a.live) { a.ph = phi; a.phV = 0; }
    else {
      /* 레일에 얹어 두었던 손이 나설 때(9인)는 늘어뜨린 팔꿈치가 레일을 넘어 올라와야 하므로 0.225 초 앞까지 본다 */
      if (dts < 0.05) for (let k = a.mt < 1 && a.ph < 0.7 && (tight() || isDealer) ? 0 : 1; k < 3; k++) {
        const tau = k ? 0.075 * k : 0.225; setAxis(AH, a, S_.d.copy(S).addScaledVector(a.Sv, tau), soon(a, tau, S_.c).add(a.W)); if (lithe && AH.W.distanceToSquared(X.W) + AH.S.distanceToSquared(X.S) < 1e-6) continue; const p = raise(AH, hang(a, AH), 0); if (RL.m < 0.01) phi = Math.max(phi, p);
      }
      a.ahead = dts < 0.05 && AH.W.distanceToSquared(X.W) + AH.S.distanceToSquared(X.S) > 0.0002;
      /* 축이 돌아도 팔꿈치는 있던 쪽에서 이어진다 */
      const c = S_.c.copy(a.eDir).addScaledVector(X.dir, -a.eDir.dot(X.dir)); if (c.lengthSq() > 0.02) a.ph = Math.atan2(c.dot(X.v) * X.sg, c.dot(X.u));
      if (a.ph < 0 && phi - a.ph > 1.8 && (phi - a.ph > PI || armLack(S, elbowAt(X, 0, pv), a.W, 0.02) > 0)) a.ph += 2 * PI;      // 반대쪽으로 넘어갈 때 아래가 레일·테이블로 막혀 있으면 위로 넘긴다
      const p0 = a.ph, m = 8 * dts; ease2(a, 'ph', phi, phi > p0 ? isDealer ? 28 : 18 : 9, dts); a.ph = clamp(a.ph, p0 - m, p0 + m); a.phV = clamp(a.phV, -8, 8);
    }
    if (!isSelf || tight()) swivel(a, X, phi, dts);
    let p = a.ph + a.sw; elbowAt(X, p, a.E);
    if (armLack(S, a.E, a.W, 0.008) > 0) { const q = Math.min(raise(X, p, 0.008) - p, 10 * dts); a.ph += q; elbowAt(X, p + q, a.E); }
    if (isDealer || tight() && !isSelf) { if (a.live && dts > 0 && dts < 0.05) calmElbow(a, X, dts, sm); a.Eo.copy(a.E); a.Wo.copy(a.W); a.So.copy(S); }
    { const Y = a.ahead ? AH : X; armCaps(a.fut, Y.S, elbowAt(Y, phi + a.swT, pv), Y.W); }
    a.eDir.copy(X.u).multiplyScalar(Math.cos(a.ph)).addScaledVector(X.v, Math.sin(a.ph) * X.sg);
    /* 관절 토막 배치 */
    a.sh.position.copy(S);
    a.upper.position.copy(S); a.upper.quaternion.setFromUnitVectors(Y_AXIS, S_.d.subVectors(a.E, S).normalize());
    /* 손 방향은 팔뚝 방향을 천천히 따라간다. 바로 따라가면 손목 목표 ↔ 팔뚝 방향이 서로를 흔들어 떨린다 */
    a.fdir.lerp(S_.d.subVectors(a.W, a.E).normalize(), kf).normalize();
    /* 아래팔은 손과 같은 쪽으로 비틀어 둔다(납작한 손목·소맷부리가 손등과 나란하도록) */
    const hx = S_.u.set(1, 0, 0).applyQuaternion(a.Qh).addScaledVector(S_.d, -S_.u.dot(S_.d));
    if (hx.lengthSq() < 1e-6) hx.set(0, 0, 1).applyQuaternion(a.Qh);
    hx.normalize(); S_.v.crossVectors(hx, S_.d);
    if (lithe) a.fore.position.copy(a.W).addScaledVector(S_.d, -L2); else a.fore.position.copy(a.E); a.fore.quaternion.setFromRotationMatrix(S_.m.makeBasis(hx, S_.d, S_.v));
    a.hand.group.position.copy(a.W); a.hand.group.quaternion.copy(a.Qh); bendWrist(a.wr, a.fore.quaternion, a.Qh);
    fillHand(a, a.W); fillArm(a, a.E, a.W); a.bare = false;
    if (dts > 0) { if (a.live) a.wv.lerp(S_.d.subVectors(a.wc, a.wo).divideScalar(dts), 0.5); a.wo.copy(a.wc); if (a.wv.lengthSq() > 9) a.wv.setLength(3); }
    a.live = true;
  }

  /* ── 손 뻗기 ── */
  /* 쉬러 돌아가는 손이 제 칩 기둥 위를 지나면 꼭대기를 넘을 만큼 더 높이 든다(기둥에 손이 걸리는 앞뒤까지) */
  function overPiles(from, to, lift) {
    const dx = to.x - from.x, dz = to.z - from.z, D = Math.hypot(dx, dz), r = Chips.R + 0.05;
    if (D > 0.05 && People.piles) for (const p of People.piles) if (p.seat === seat && p.group.visible) {
      const q = p.group.position, c = Math.cos(p.group.rotation.y), s = Math.sin(p.group.rotation.y);
      for (const k of Chips.columns(p.group)) {
        toLocal(S_.a.set(q.x + k.x * c + k.z * s, TOP + k.t + 0.022, q.z - k.x * s + k.z * c), S_.b).sub(from);
        const m = (S_.b.x * dx + S_.b.z * dz) / D, d = Math.abs(S_.b.x * dz - S_.b.z * dx) / D; if (d >= r) continue;
        const w = Math.sqrt(r * r - d * d) * 0.7;
        for (let i = -1; i < 3; i++) { const e = (m + (i < 2 ? i * w : w + 0.04)) / D; if (e > 0.06 && e < 0.94) lift = Math.max(lift, (S_.b.y + (i < 2 ? 0 : 0.008) - (to.y - from.y) * e) / Math.sin(PI * e)); }      // 마지막 하나는 뒤따라오는 손가락 끝
      }
    }
    return Math.min(lift, 0.15);
  }
  function move(a, toL, ms, opt, isRest) {
    opt = opt || {};
    const tk = ++a.token;
    if (a.resolve) { const r = a.resolve; a.resolve = null; r(); }
    const idle = a.mode === 'rest' || a.mode === 'resting'; a.mode = isRest ? 'resting' : 'reach';
    if (idle && !isRest && (a.av.x || a.av.y || a.av.z)) { a.G.add(a.av); a.av.set(0, 0, 0); a.avV.set(0, 0, 0); }      // 쉬면서 남의 팔을 비켜 있던 만큼은 출발점에 넣는다(남겨 두면 뻗은 손이 목표에서 최대 14 cm 벗어난 채 선다)
    if (isSelf && a.bk && !isRest) { a.G.z -= a.bk; a.G.y = Math.max(a.G.y, floorL(a.G.x, a.G.z)); a.bk = a.bkV = 0; }      // 딜러 팔에 자리를 내주느라 물러나 있던 내 손도 거기서 그대로 나선다
    if (!isRest) { a.G.x += a.fo; a.fw = a.fo = 0; }           // 몸에 밀려 있던 만큼도 출발점에 넣는다
    a.from.copy(a.G); a.to.copy(toL);
    a.to.y = Math.max(a.to.y, floorL(a.to.x, a.to.z));
    const from = a.from.clone(), to = a.to.clone(), dist = from.distanceTo(to);
    let lift = opt.lift !== undefined ? opt.lift : dist < 0.01 ? 0 : clamp(dist * 0.16, 0.015, 0.07);
    if (isSelf && ms > 120) ms = Math.max(ms, dist * (isRest ? 950 : 700));                // 내 손은 눈앞이라, 멀리 갈 때 한순간에 휙 사라지지 않게 거리만큼은 시간을 들인다
    if (isRest) lift = isDealer ? Math.max(lift, Math.min(0.12, dist * 0.26)) : overPiles(from, to, lift);      // 딜러: 멀리 뻗었던 팔은 앉은 사람의 쉬는 손 위를 지나 돌아온다
    a.mt = 0; a.ms = Math.max(1, ms); a.lift = lift;
    const roll0 = a.roll, roll1 = palmRoll(opt.palm, a.hand.m), pitch0 = a.pitch, pitch1 = opt.pitch || 0, w0 = a.wFix;
    let yaw1 = null;
    if (opt.dir) { const dx = opt.dir.x, dz = opt.dir.z; yaw1 = Math.atan2(dx * cf - dz * sf, dx * sf + dz * cf); } else if (opt.yaw !== undefined) yaw1 = opt.yaw;
    if (w0 < 0.02 && yaw1 !== null) a.yawFix = yaw1;
    const yaw0 = a.yawFix, w1 = yaw1 === null ? 0 : 1;
    if (yaw1 === null) yaw1 = yaw0;
    if (opt.grip) setHandPose(a.hand, opt.grip, Math.min(ms * 0.7, 240));
    return new Promise(res => {
      a.resolve = res;
      P3D.animate(ms, (e, u) => {
        if (a.token !== tk) return;
        a.mt = u; a.G.lerpVectors(from, to, e); a.G.y += lift * Math.sin(PI * e);
        const fl = floorL(a.G.x, a.G.z); if (a.G.y < fl) a.G.y = fl;
        a.roll = lerp(roll0, roll1, e); a.pitch = lerp(pitch0, pitch1, e); a.wFix = lerp(w0, w1, e); a.yawFix = yaw0 + wrapPi(yaw1 - yaw0) * e;
      }, { ease: minJerk }).then(() => {
        if (a.token !== tk) return;
        a.mode = isRest ? 'rest' : 'hold'; a.resolve = null; res();
      });
    });
  }
  function restOf(a) { return a.custom || a.rest; }
  const armOf = h => (h === 'L' || h === 'l' || h === 'left') ? arms.L : arms.R;

  /* ── 몸짓 ── */
  function stepEmote(dt, t) {
    const n = EM.name;
    Et.lean = Et.hp = Et.tilt = Et.yaw = Et.brow = Et.squint = Et.drop = Et.gazeDown = 0; Et.smile = EM.glow; osc.hp = osc.yaw = 0;
    EM.glow = Math.max(0, EM.glow - dt / 9000);
    if (isDealer && n === 'idle') Et.tilt = -0.03 * EM.glow;      // 웃을 때는 고개를 살짝 기울인다
    if (n === 'think') { Et.lean = 0.075; Et.gazeDown = Math.sin(t * 0.55 + seed) > 0.72 ? 0.1 : 0.92; Et.tilt = 0.07 * Math.sin(t * 0.43 + seed); Et.brow = -0.55; Et.squint = 0.35; }
    else if (n === 'peek') { Et.lean = 0.11; Et.hp = 0.16; Et.gazeDown = 1; Et.squint = 0.2; }
    else if (n === 'bust') { Et.lean = 0.17; Et.hp = 0.3; Et.drop = 0.015; Et.smile = -0.85; Et.brow = -0.3; Et.gazeDown = 0.7; }
    else if (ONESHOT[n]) {
      EM.t += dt;
      const u = Math.min(1, EM.t / EM.dur), bell = Math.sin(PI * u);
      if (n === 'win') { Et.lean = -0.11 * bell; Et.hp = -0.05 * bell; Et.smile = 1; Et.brow = 0.9 * Math.sin(PI * Math.min(1, u * 2.2)); osc.hp = 0.1 * Math.sin(2 * PI * 2.3 * (u - 0.22)) * sstep(0.22, 0.3, u) * (1 - sstep(0.62, 0.78, u)); }
      else if (n === 'lose') {
        Et.smile = -0.75; Et.brow = -0.45; Et.drop = 0.014 * bell;
        if (EM.variant < 0.5) { Et.hp = 0.12 * bell; Et.lean = 0.04 * bell; osc.yaw = 0.15 * Math.sin(2 * PI * 2.6 * u) * bell; } else { Et.hp = 0.34 * bell; Et.lean = 0.1 * bell; }
      } else if (n === 'nod') osc.hp = 0.17 * (1 - Math.cos(4 * PI * u)) / 2 * (1 - 0.35 * u);
      else if (n === 'shake') osc.yaw = 0.2 * Math.sin(2 * PI * 2.2 * u) * (1 - u);
      if (u >= 1) { if (n === 'win') EM.glow = 0.5; EM.name = 'idle'; const r = EM.res; EM.res = null; if (r) r(); }
    }
    const k = 1 - Math.exp(-dt / 230);
    for (const key in P) P[key] += (Et[key] - P[key]) * (key === 'smile' || key === 'brow' ? Math.min(1, k * 1.8) : k);
  }

  /* 임계 감쇠 스프링(정확해라 프레임이 끊겨도 튀지 않는다): 멈춘 데서 서서히 움직이기 시작해 서서히 선다 */
  function ease2(o, key, to, w, s) {
    const vk = key + 'V', d = o[key] - to, v = o[vk] || 0, c = (v + w * d) * s, e = Math.exp(-w * s);
    o[key] = to + (d + c) * e; o[vk] = (v - w * c) * e;
  }
  const Wend = [new V3(), new V3()], FAR = [0, 0], TURN = 0.38, TILT = isDealer ? 0.2 : 0.1, LOOK = { x: 0 };
  function update(dt, now) {
    if (!g.visible) return;
    dt = Math.min(dt === undefined ? 16 : dt, 100);
    clock += dt;
    const t = (now === undefined ? clock : now) * 0.001, calm = P3D.reduced ? 0.25 : 1;
    const sp = clamp(P3D.speed, 0.001, 1) * (P3D.reduced ? 0.01 : 1);
    stepEmote(dt, t);
    /* 손가락 자세·잔동작 */
    if (!P3D.reduced && !isDealer && (EM.name === 'idle' || EM.name === 'think')) {
      fidNext -= dt;
      if (fidNext <= 0) {
        fidNext = (EM.name === 'think' ? 2600 : 7000) + Math.random() * 7000;
        const a = Math.random() < 0.5 ? arms.L : arms.R;
        if (a.mode === 'rest') { a.fid = 520; setHandPose(a.hand, Math.random() < 0.5 ? 'open' : 'tap', 230); }
      }
    }
    const slimRest = tight() && !isSelf;                    // 9인: 한 손을 멀리 뻗느라 몸을 숙이면, 레일에 얹어 둔 다른 손은 몸 쪽으로 조금 물러난다 — 그대로 두면 접힌 팔꿈치가 옆 사람에게 튀어나간다(어깨가 손 바로 위까지 오면 그만둔다: 팔이 다 접혀 팔꿈치가 휙휙 돈다)
    for (const a of AL) {
      if (a.fid > 0) { a.fid -= dt; if (a.fid <= 0 && a.mode === 'rest') setHandPose(a.hand, restOf(a).grip, 320); }
      stepHand(a.hand, dt);
      { const idle = a.mode === 'rest' || a.mode === 'resting', e = 1 - Math.exp(-dt / 120); a.rk += ((idle ? 1 : 0) - a.rk) * e; a.yk += ((idle ? 0.75 * clamp(Math.hypot(a.av.x, a.av.z) / 0.08, 0, 1) : 0) - a.yk) * (idle ? 1 - Math.exp(-dt / 40) : e); }
      /* 딜러: 옆 사람을 보느라 윗몸이 돌면(LOOK) 가슴에 눌리는 쪽의 쉬는 손을 바깥으로 3 cm 까지 옮긴다. 손이 그대로면 그쪽 위팔이 가슴 옆을 파고든다 */
      if (lithe) { if (a.mode === 'rest' || a.mode === 'resting') a.fw += (1 - a.fw) * (1 - Math.exp(-dt / 200)); a.fo = a.fw * a.s * 0.16 * Math.max(0, a.s * LOOK.x); }
      if (slimRest) { const w = a.mode === 'rest' || a.mode === 'resting' ? 0.07 * sstep(0.42, 0.62, body.lean) * sstep(0.16, 0.25, a.S.distanceTo(a.Wt)) : 0; a.bk += (w - a.bk) * (1 - Math.exp(-dt / (45 * sp))); if (a.bk < 1e-5) a.bk = 0; }
      else if (isSelf && !tb) backOff(a, Math.min(dt, 100) / 1000 / Math.max(sp, 0.02));
      if (a.mode === 'track') { a.avV.set(0, 0, 0); if (a.av.lengthSq() > 1e-6) a.av.multiplyScalar(Math.exp(-dt / 50)); else a.av.set(0, 0, 0); aimTrack(a); a.Wt.add(a.av); } else { aimHand(a); if (a.live) stepDodge(a, dt); }
    }
    /* 몸통: 숨·무게 이동 + 몸짓 + 손이 멀면 숙임 */
    const br = Math.sin(t * 1.5 + seed);
    const base = BASE_LEAN + P.lean + (0.011 * Math.sin(t * 0.37 + seed * 2) + 0.006 * Math.sin(t * 0.83 + seed)) * calm + 0.003 * br;
    let need = base, hard = base, tw = 0, sd = 0;
    /* 딜러: 손이 출발할 때 몸도 함께 기울기 시작하도록, 지금 손목과 가려는 곳 가운데 먼 쪽을 보고 몸을 정한다 */
    const dts = Math.min(dt, 100) / 1000 / Math.max(sp, 0.02), aimAt = i => { const a = AL[i]; if (!isDealer || (a.mode !== 'reach' && a.mode !== 'resting')) return a.Wt; const w = Wend[i].copy(a.Wt).add(S_.c.subVectors(a.to, a.G)); return w.z > a.Wt.z ? w : a.Wt; };
    /* 딜러: 먼 손 쪽 어깨를 내미는 각부터 정해 두고, 그만큼은 덜 숙이고 덜 일어선다 */
    turn = 0; if (isDealer) { let t = 0; for (let i = 0; i < 2; i++) { FAR[i] = sstep(0.02, 0.32, leanFor(AL[i], aimAt(i), base, 0.93, 0, 0) - base); t -= AL[i].s * TURN * FAR[i]; } turn = t; }
    if (RISE.up > 0) {                                     // 앉아서는 닿지 않으면 일어선다(천천히 일어나되, 팔이 모자라면 그만큼은 바로)
      let kn = RISE.hold, kh = 0, xt = 0, xw = 0;
      for (let i = 0; i < 2; i++) {
        const a = AL[i], W = aimAt(i), k1 = riseFor(a, W, base, 0.93), w = 0.02 + k1;
        kn = Math.max(kn, k1); if (!isDealer) kh = Math.max(kh, riseFor(a, W, base, 0.985)); xt += sideFor(a, W) * w; xw += w;
      }
      if (isDealer) { ease2(RISE, 'k', kn, 9, dts); RISE.k = clamp(RISE.k, 0, 1); ease2(RISE, 'x', xt / xw * Math.min(1, RISE.k * 1.5), 9, dts); } else {
      const kr = 1 - Math.exp(-dt / ((kn > RISE.k ? 150 : 260) * sp));
      RISE.k += (kn - RISE.k) * kr; if (RISE.k < kh) RISE.k += (kh - RISE.k) * Math.min(1, kr * 4);
      RISE.x += (xt / xw * Math.min(1, RISE.k * 1.5) - RISE.x) * kr;
      }
      if (RISE.k < 1e-4 && kn === 0) RISE.k = 0;
    }
    /* 좁은 자리(9인): 한 손만 멀면 몸을 다 숙이지 않고 그쪽 어깨를 내민다. 덜 숙이면 쉬는 쪽 팔이 접히지 않아 팔꿈치가 옆 사람에게 가지 않는다 */
    const slim = tight(), rk = slim ? 0.968 : 0.93;
    if (slim) tw = clamp((leanFor(AL[1], AL[1].Wt, base, rk) - leanFor(AL[0], AL[0].Wt, base, rk)) * 1.2, -0.38, 0.38);
    for (let i = 0; i < 2; i++) {
      const a = AL[i]; if (slim) turn = tw; const n = leanFor(a, aimAt(i), base, rk), ext = isDealer ? FAR[i] : sstep(0.02, 0.32, n - base);
      if (slim) turn = body.twist; need = Math.max(need, n); hard = Math.max(hard, leanFor(a, a.Wt, base, 0.975));
      if (AHEAD.i === i) need = Math.max(need, leanFor(a, AHEAD.w.copy(a.Wt).add(S_.c.subVectors(AHEAD.G, a.G)), base, rk));      // 곧 뻗을 데로 몸을 미리 숙여 둔다
      a.ext += (ext - a.ext) * (1 - Math.exp(-dt / (110 * sp)));
      a.shrug = a.ext * 0.012 - P.drop + 0.0022 * br;
      if (lithe) { const c = crossOf(a); a.cr += (c - a.cr) * (1 - Math.exp(-dts / 0.11)); tw -= a.s * 0.24 * c * (1 - ext); }      // 가슴 앞을 가로질러 뻗을 때는 그쪽 어깨를 내밀고 윗몸도 함께 돌린다
      if (!slim) tw -= a.s * (isDealer ? TURN : 0.3) * ext; sd -= clamp(a.G.x * 0.45, -TILT, TILT) * ext;
    }
    if (isDealer && H) { const q = clamp(hd.y * 0.26, -0.19, 0.19) * (1 - Math.max(AL[0].ext, AL[1].ext)); tw += q; if (lithe) ease2(LOOK, 'x', q, 10, dts); }      // 옆 사람을 볼 때는 고개만 돌리지 않고 어깨도 조금 따라간다
    turn = slim ? tw : 0;
    const kl = 1 - Math.exp(-dt / (95 * sp));
    if (isDealer) {
      ease2(body, 'lean', clamp(need, -0.2, leanMax(RISE.k)), 11, dts); ease2(body, 'twist', tw, 10, dts); ease2(body, 'side', sd, 10, dts);
    } else {
    body.lean += (need - body.lean) * kl; body.lean = clamp(Math.max(body.lean, hard), -0.2, leanMax(RISE.k));
    body.twist += (tw + 0.014 * Math.sin(t * 0.23 + seed) * calm - body.twist) * kl;
    body.side += (sd + 0.012 * Math.sin(t * 0.29 + seed * 3) * calm - body.side) * kl;
    }
    torso.rotation.set(body.lean, body.twist, body.side); torso.position.set(RISE.x - midX(body.lean, body.twist), HIP_Y + liftOf(body.lean) + RISE.up * RISE.k, HIP_Z + scootOf(body.lean) + RISE.fwd * RISE.k);
    torso.updateMatrix(); if (lithe) TI.copy(torso.matrix).invert();
    fb.chest.scale.set(1 + 0.004 * br, 1, 1 + 0.013 * br);
    const kf = clamp(1 - Math.exp(-dt / (70 * sp)), 0.1, 0.5);
    if (FW.on || FW.w > 0) {                              // 눈을 따라 숙인 어깨(1인칭): 켜고 끌 때 부드럽게 섞는다
      FW.t = clamp(FW.t + (FW.on ? dt : -dt) / Math.max(1, FW.ms * sp), 0, 1); FW.w = FW.t * FW.t * (3 - 2 * FW.t);
    }
    /* 0.15 초 뒤에는 몸이 얼마나 더 숙어(펴져) 있을까: 어깨가 옮겨 갈 빠르기를 a.Sv 에 적어 두면 팔꿈치가 미리 든다(딜러는 몸이 천천히 따라오므로 어깨 빠르기로 어림한다) */
    let ln = body.lean;
    if (!isDealer && !FW.w && (arms.L.mt < 1 || arms.R.mt < 1)) { ln = base; for (const a of AL) ln = Math.max(ln, leanFor(a, soon(a, 0.15, S_.c).add(a.Wt), base, rk)); ln = body.lean + (clamp(ln, -0.2, leanMax(RISE.k)) - body.lean) * 0.85; }
    for (const a of AL) {
      if (!isDealer) { a.Sv.set(0, 0, 0); if (Math.abs(ln - body.lean) > 0.004) a.Sv.copy(shoulderAt(a, ln, body.twist, body.side, S_.a)).sub(shoulderAt(a, body.lean, body.twist, body.side, S_.b)).divideScalar(0.15); }
      a.S.set(shX(a), SH_Y + a.shrug, shZ(a)).applyMatrix4(torso.matrix);
      if (isDealer) { const d = a.S.distanceTo(a.Wt), x = d - ARM * 0.95; if (x > 0) a.S.addScaledVector(S_.c.subVectors(a.Wt, a.S), 0.03 * (1 - Math.exp(-x / 0.03)) / d); }      // 팔을 다 펴고도 모자라면 그쪽 어깨뼈를 3 cm 까지 내민다
      if (FW.w > 0) a.S.lerp(S_.c.set(FW.eye.x + a.s * FW.wide, FW.eye.y - FW.drop, FW.eye.z - FW.back), FW.w);
      solveArm(a, kf, dts);
    }
    if (H) updateHead(dt, t, sp, calm);
  }

  const aimOut = [0, 0], AVS = { headQ: new QT() }, HQ = new QT(), TQI = new QT(), HE = new T.Euler();
  const soft = (x, m) => { const a = m * 0.55, y = Math.abs(x); return y <= a ? x : Math.sign(x) * (a + (m - a) * Math.tanh((y - a) / (m - a))); };      // m 을 넘지 않게, 가까워질수록 부드럽게 누른다
  const aim = (p, o) => { const dx = p.x - pivot.x, dy = p.y - pivot.y, dz = p.z - pivot.z; o[0] = Math.atan2(dx, Math.max(0.05, dz)); o[1] = Math.atan2(-dy, Math.hypot(dx, dz)); };
  function updateHead(dt, t, sp, calm) {
    if (fb.AS) pivot.set(0, fb.AS.ny + fb.AS.ex[1], fb.AS.nz + fb.AS.ex[2]).applyMatrix4(torso.matrix); else pivot.set(0, NECK_Y + 0.05, NECK_Z + 0.09).applyMatrix4(torso.matrix);            // 눈 사이쯤
    let gy = 0, gp = 0.03, hy = 0, hp = 0.02;
    const o = aimOut;
    if (hasLook) { aim(lookL, o); gy = o[0]; gp = o[1]; hy = gy * 0.82; hp = gp * 0.7; }
    if (P.gazeDown > 0.01) { aim(own, o); const w = P.gazeDown; gy = lerp(gy, o[0], w); gp = lerp(gp, o[1], w); hy = lerp(hy, o[0] * 0.8, w); hp = lerp(hp, o[1] * 0.62, w); }
    /* 가끔 다른 곳을 훑어본다(눈이 주로 가고 머리는 조금만) */
    if (EM.name === 'idle' && !P3D.reduced) {
      glance.next -= dt;
      if (glance.next <= 0) {
        glance.next = 3500 + Math.random() * 6500; glance.t = 0; glance.dur = 550 + Math.random() * 1100;
        const r = Math.random(), p = r < 0.4 ? own : r < 0.65 ? toLocal(P3D.spots.pot, S_.c) : toLocal(P3D.seats[(Math.random() * P3D.seats.length) | 0].eye, S_.c);
        aim(p, o); glance.y = o[0]; glance.p = o[1];
        if (Math.abs(glance.y - gy) + Math.abs(glance.p - gp) < 0.12) glance.t = 1;
      }
    }
    if (glance.t < 1) {
      glance.t = Math.min(1, glance.t + dt / glance.dur);
      const w = sstep(0, 0.12, glance.t) * (1 - sstep(0.85, 1, glance.t));
      gy = lerp(gy, glance.y, w); gp = lerp(gp, glance.p, w); hy = lerp(hy, glance.y * 0.8, w * 0.45); hp = lerp(hp, glance.p * 0.6, w * 0.45);
    }
    /* 눈의 잔떨림 */
    hd.jNext -= dt;
    if (hd.jNext <= 0) { hd.jNext = 700 + Math.random() * 1900; hd.jy = (Math.random() - 0.5) * 0.05 * calm; hd.jp = (Math.random() - 0.5) * 0.03 * calm; }
    gy = clamp(gy + hd.jy, -1.5, 1.5); gp += hd.jp;
    if (Math.abs(gy - hd.gy) + Math.abs(gp - hd.gp) > 0.45 && blink.t >= 1) blink.t = 0;   // 시선을 크게 옮길 때는 눈을 깜빡인다
    hd.gy = gy; hd.gp = gp;
    /* 머리는 스프링으로 뒤따르고, 눈은 그 차이를 바로 메운다 */
    const dts = Math.min(dt / 1000, 0.1) / Math.max(sp, 0.02);
    spring(hd, 'y', clamp(hy, -1.05, 1.05), 6.5, dts); spring(hd, 'p', clamp(hp, -0.45, 0.75), 6.5, dts);
    const headYaw = hd.y + P.yaw + osc.yaw, headPitch = hd.p + P.hp + osc.hp;
    const ke = 1 - Math.exp(-dt / (38 * Math.max(sp, 0.02)));
    /* 고개 = 목이 숙인 몸을 되세우는 만큼 · 좌우 돌리기 · 끄덕임(두 귀를 잇는 축). 저마다 목이 편하게 내는 만큼만 하고 모자라는 것은 눈이 메운다.
     * 몸을 깊이 숙일수록 고개는 덜 돌린다(엎드린 채 옆을 보면 목이 부러진 것처럼 보인다) */
    const lx = BASE_LEAN + soft(body.lean - BASE_LEAN, 0.42), yl = 0.84 - 0.26 * sstep(0.3, 0.8, body.lean), Q = H.head.quaternion;
    Q.setFromEuler(HE.set(-lx, soft(headYaw - body.twist, yl), -soft(body.side * 0.85, 0.22), 'ZXY'))
      .multiply(HQ.setFromEuler(HE.set(soft(headPitch, headPitch > 0 ? (isDealer ? 0.16 : 0.42) : 0.3) + 0.012 * Math.sin(t * 0.61 + seed) * calm, 0, P.tilt + 0.012 * Math.sin(t * 0.47 + seed * 2) * calm, 'XYZ')));
    HQ.copy(torso.quaternion).multiply(Q); const cg = Math.cos(gp), gv = S_.c.set(Math.sin(gy) * cg, -Math.sin(gp), Math.cos(gy) * cg).applyQuaternion(TQI.copy(HQ).invert());
    const ey = Math.atan2(gv.x, Math.max(0.05, gv.z)), ep = Math.atan2(-gv.y, Math.hypot(gv.x, gv.z));
    hd.ey += (clamp(ey, -0.46, 0.46) - hd.ey) * ke; hd.ep += (clamp(ep, -0.3, 0.42) - hd.ep) * ke;
    /* 깜빡임 */
    blink.next -= dt;
    if (blink.next <= 0) { blink.next = Math.random() < 0.15 ? 220 : 1800 + Math.random() * 4200; blink.t = 0; }
    let bl = 0;
    if (blink.t < 1) { blink.t = Math.min(1, blink.t + dt / 150); bl = blink.t < 0.36 ? blink.t / 0.36 : 1 - (blink.t - 0.36) / 0.64; bl = bl * bl * (3 - 2 * bl); }
    const lidOpen = 0.13 + hd.ep * 0.55 + P.squint * 0.14 + Math.max(0, P.smile) * 0.06 - Math.max(0, P.brow) * 0.06;
    const up = lerp(lidOpen, 0.88 + hd.ep * 0.3, bl), lowr = -(P.squint * 0.1 + Math.max(0, P.smile) * 0.12) + hd.ep * 0.18;
    for (let i = 0; i < 2; i++) { const e = H.eyes[i]; e.ball.rotation.set(hd.ep, hd.ey, 0); e.upper.rotation.x = up; e.lower.rotation.x = lowr; }
    for (let i = 0; i < 2; i++) { const b = H.brows[i], s = i ? 1 : -1; b.position.y = P.brow * 0.0032; b.rotation.z = s * Math.min(0, P.brow) * 0.1; }
    H.mouth.set(P.smile);
    let open = 0; if (mouth.env) { mouth.t += dt; const i = mouth.t / 40; if (i >= mouth.env.length) mouth.env = null; else if (i >= 0) open = Math.max(mouth.env[i | 0], 0.9 * (mouth.env[(i | 0) + 1] || 0)); }
    if (open || mouth.o) { mouth.o += (Math.min(1, open * 1.15) - mouth.o) * (1 - Math.exp(-dt / (open > mouth.o ? 28 : 55))); if (!open && mouth.o < 0.004) mouth.o = 0; }
    if (fb.av) {
      AVS.headQ.copy(HQ);
      AVS.torso = torso.matrix; AVS.arms = AL; AVS.ep = hd.ep * 0.75; AVS.ey = hd.ey * 0.8;
      AVS.blink = clamp(bl + (1 - bl) * (Math.max(0, hd.ep) * (isDealer ? 1.25 : 0.55) + P.squint * 0.16 + Math.max(0, P.smile) * 0.06), -0.1, 1); AVS.smile = P.smile * 0.75; AVS.brow = P.brow; AVS.talk = mouth.o;
      fb.av.pose(AVS);
    }
  }

  const fig = {
    role, look, group: g, update,
    lookAt(v) {
      if (!v) { hasLook = false; return; }
      if (!hasLook || lookT.distanceToSquared(v) > 1e-4) { lookT.copy(v); toLocal(v, lookL); }
      hasLook = true;
    },
    reach(hand, v, ms, opt) { const a = armOf(hand); return move(a, toLocal(v, S_.c), ms === undefined ? 320 : ms, opt, false); },
    /* 손 hand 가 곧 v(월드)까지 뻗을 것이다: 가까운 데와 먼 데를 빠르게 오갈 때 몸이 그때마다 일어났다 숙였다 하지 않게 숙인 채로 둔다. v 가 없으면 끈다 */
    ahead(hand, v) { if (!v) { AHEAD.i = -1; return; } AHEAD.i = AL.indexOf(armOf(hand)); toLocal(v, AHEAD.G); },
    /* 손목을 w(월드)에 두고 손끝을 d(월드 방향) 쪽으로 두면 손목이 몇 rad 꺾이나(그 자리로 뻗을 때의 몸으로 어림). 1 을 넘으면 손은 그만큼 덜 돌아간다(aimHand) */
    bent(hand, w, d) { const a = armOf(hand); bump = a.bp || null; const t = AB.t.copy(toLocal(w, S_.c)); setAxis(AB, a, shoulderAt(a, leanFor(a, t, BASE_LEAN, tight() ? 0.968 : 0.93), body.twist, 0, AB.s), t); elbowAt(AB, raise(AB, hang(a, AB), 0.008), S_.a); S_.b.subVectors(AB.W, S_.a).normalize(); return Math.acos(clamp((d.x * cf - d.z * sf) * S_.b.x + d.y * S_.b.y + (d.x * sf + d.z * cf) * S_.b.z, -1, 1)); },
    rest(hand, ms) {
      const a = armOf(hand), r = restOf(a), lift = fig.over ? fig.over(hand, S_.c.set(gx + r.G.x * cf + r.G.z * sf, gy0 + r.G.y, gz - r.G.x * sf + r.G.z * cf)) : undefined;
      return move(a, r.G, ms === undefined ? 420 : ms, { yaw: r.yaw, pitch: r.pitch, palm: r.palm, grip: r.grip, lift }, true);
    },
    setRest(hand, v, opt) {
      const a = armOf(hand); opt = opt || {};
      a.custom = v ? { G: toLocal(v, new V3()), yaw: opt.dir ? Math.atan2(opt.dir.x * cf - opt.dir.z * sf, opt.dir.x * sf + opt.dir.z * cf) : opt.yaw !== undefined ? opt.yaw : a.rest.yaw, pitch: opt.pitch || 0, palm: opt.palm, grip: opt.grip || 'relaxed', stay: opt.stay || 0 } : null;
      if (a.mode === 'rest' || a.mode === 'resting') fig.rest(hand, 350);
    },
    hand(h) { return armOf(h).hand.grip; },
    giveWay(on) { give = !!on; },
    avoid(b, h) { b = [].concat(b || []).filter(q => q.h > 0); b = b.length ? b : null; if (h !== 'R') armOf('L').bp = b; if (h !== 'L') armOf('R').bp = b; },      // {x, z, r, h} 월드 좌표의 더미(여럿이면 배열). null 이면 끈다. h 를 주면 그 팔만
    handPos(h) { return armOf(h).hand.grip.getWorldPosition(new V3()); },
    grip(h, pose, ms) { const a = armOf(h); a.fid = 0; setHandPose(a.hand, pose, ms); },
    isBusy(h) { return armOf(h).mode !== 'rest'; },
    /* track 으로 모는 동안 팔꿈치를 드는 각(rad, 0 = 알아서): 팔뚝이 옆의 칩 위로 비스듬히 지나간다 */
    elbow(hand, up) { arms[hand].up = up || 0; },
    track(hand, pos, quat) {
      const a = armOf(hand), on = a.mode === 'track';
      if (!on) { a.token++; if (a.resolve) { const r = a.resolve; a.resolve = null; r(); } a.mode = 'track'; a.fid = 0; }
      toLocal(pos, a.tw); a.tq.copy(QFI).multiply(quat);
      /* 뻗어 둔 손을 직접 몰기 시작할 때: 옆 팔을 비키거나 손끝을 들어 준 만큼 어긋나 있던 것을 한 프레임에 되돌리지 않고 이어서 푼다 */
      if (!on) a.fw = a.fo = 0;
      if (!on && !isSelf) { a.av.subVectors(a.W, a.tw); if (a.av.lengthSq() > 0.0256) a.av.set(0, 0, 0); }
    },
    wrist(hand, outPos, outQuat) {
      const a = armOf(hand), w = a.W;
      outPos = outPos || new V3();
      outPos.set(gx + w.x * cf + w.z * sf, gy0 + w.y, gz - w.x * sf + w.z * cf);
      if (outQuat) outQuat.copy(QF).multiply(a.Qh);
      return outPos;
    },
    fingers(hand, ang, ms) {
      const a = armOf(hand), h = a.hand;
      if (!ang) { if (h.pose === '') setHandPose(h, restOf(a).grip, ms === undefined ? 220 : ms); return; }
      a.fid = 0; h.pose = ''; h.t = 1;
      const cur = h.ang;
      for (let i = 0; i < NANG; i++) if (cur[i] !== ang[i]) { cur[i] = ang[i]; h.dirty = true; }
    },
    fingerAngles(hand) { return armOf(hand).hand.ang; },
    follow(eye, opt) {
      if (!eye) { FW.on = false; if (opt && opt.ms !== undefined) FW.ms = opt.ms; return; }
      opt = opt || {};
      toLocal(eye, FW.eye); FW.on = true;
      FW.wide = opt.wide !== undefined ? opt.wide : B.sx + 0.03; FW.drop = opt.drop !== undefined ? opt.drop : 0.05;
      FW.back = opt.back !== undefined ? opt.back : 0.19; FW.ms = opt.ms !== undefined ? opt.ms : 350;
    },
    reachable(h, v) {
      const a = armOf(h), w = toLocal(v, S_.c), k = 0.066 / (Math.hypot(w.x - a.s * B.sx, w.z) || 1);
      w.x -= (w.x - a.s * B.sx) * k; w.z -= w.z * k; w.y = Math.max(w.y, floorL(w.x, w.z)) + 0.028;      // 손목이 놓일 자리 어림
      if (RISE.up > 0) { const xs = sideFor(a, w), t0 = turn; if (isDealer) turn = -a.s * TURN; const ok = distAt(a, w, leanFor(a, w, BASE_LEAN, 0.975, 1, xs), 1, xs) <= ARM * 0.975 + (isDealer ? 0.012 : 0); turn = t0; return ok; }
      return shoulderAt(a, clamp(Math.atan2(w.z - HIP_Z, w.y - HIP_Y), BASE_LEAN, MAXLEAN), -a.s * 0.3, 0, S_.d).distanceTo(w) <= ARM * 0.99;
    },
    setRise(o) {
      o = o || {};
      RISE.up = Math.max(0, o.up || 0); RISE.fwd = o.fwd || 0; RISE.side = Math.max(0, o.side || 0); RISE.hold = clamp(o.hold || 0, 0, 1);
      let L = Math.max(MAXLEAN, 1.35);
      if (press) while (L > MAXLEAN && press(L, RISE.up, RISE.fwd) > 0.04) L -= 0.01; else L = MAXLEAN;
      if (o.lean) L = Math.min(L, o.lean);                  // 이보다 깊이 숙이지 않는다(테이블에 엎드리지 않게)
      RISE.lean = RISE.up > 0 ? L : MAXLEAN;
    },
    emote(name, opt) {
      if (EM.res) { const r = EM.res; EM.res = null; r(); }
      if (name !== 'idle' && name !== 'think' && name !== 'peek' && name !== 'bust' && !ONESHOT[name]) name = 'idle';
      EM.name = name; EM.t = 0; EM.variant = opt && opt.variant !== undefined ? opt.variant : Math.random();
      if (!ONESHOT[name]) { if (name !== 'idle') EM.glow = 0; return Promise.resolve(); }
      EM.dur = Math.max(1, (opt && opt.ms || ONESHOT[name]) * P3D.speed * (P3D.reduced ? 0.01 : 1));
      return new Promise(res => { EM.res = res; });
    },
    warm(k) { EM.glow = Math.max(EM.glow, k); },
    talk(x, lag) {
      if (P3D.speed < 0.3) return;
      if (typeof x === 'string') {                                  // 소리 없이: 글자 하나에 0.15초, 띄어 쓴 데와 쉼표에서 다문다
        const e = []; for (const c of x) { if (/[가-힣A-Za-z0-9]/.test(c)) { const v = 0.35 + 0.5 * Math.random(); e.push(v * 0.5, v, v * 0.75, v * 0.2); } else e.push(0, 0); if (e.length > 90) break; } x = e;
      }
      mouth.env = x && x.length ? x : null; mouth.t = -(lag || 0);
    },
    setVisible(b) { g.visible = !!b; },
    labelPos() {
      const z = isSelf ? 0 : -0.03, y = isSelf ? 1.36 : 1.165 + fb.top + 0.035;
      return label.set(gx + z * sf, gy0 + y, gz + z * cf);
    },
    headPos() { if (fb.av) return g.localToWorld(fb.av.eyeMid(new V3())); return H ? H.skull.localToWorld(new V3(0, 0, 0.09)) : new V3(gx, gy0 + 1.22, gz); },
    get state() { return { emote: EM.name, lean: body.lean, maxLean: leanMax(RISE.k), rise: RISE.k * (isDealer ? RISE.up / 0.36 : 1), short: [arms.L.short, arms.R.short] }; },
    dispose() { scene.remove(g); for (const a of AL) { ARMS.splice(ARMS.indexOf(a), 1); if (a.ghost) for (const m of a.ghost.values()) m.dispose(); } for (const o of fb.own) o.dispose(); },
    _dbg: { arms, body, fb, LIFT, mouth },
  };
  update(0, 0); update(0, 0);                             // 첫 프레임 전에 자세를 잡아 둔다
  return fig;
}

const People = window.People = {
  create: createFigure,
  config: CFG,
  POSES,
  refreshPoses() { for (const k in shared) if (k.indexOf('rig') === 0) shared[k].poses = {}; },
  L1, L2, NANG,
  piles: null,                                            // [{ group, seat, bet }] 손·팔이 피해야 할 칩 더미들(actors.js 가 넣는다)
  HAND: { fingers: FINGERS, thumb: THUMB },
  poseAngles(name, out) { return poseAngles(POSES[name] || POSES.relaxed, out || new Float32Array(NANG)); },
  handBones(m, ang) { computeBones(m < 0 ? -1 : 1, ang, hb.G); return hb.G; },
  handExtent, handProbe, poseContact, veil,
};
})();
