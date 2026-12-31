/* core.js — 공용 런타임: 렌더러·장면·카메라, 테이블 좌표계, 트윈, 프레임 루프.  전역: P3D
 *
 * 좌표계 (미터): +x = 내 오른쪽, +y = 위, +z = 나(플레이어) 쪽. 테이블 중심이 원점, 윗면 높이 P3D.TOP.
 * 테이블은 반지름 TA(x) × TB(z) 타원. 나는 +z 쪽 가장자리에 앉아 -z 를 바라본다. 딜러는 맞은편(-z).
 *
 * 좌석: P3D.seats[0] = 나, 1… = 상대(시계 방향, 즉 내 왼쪽부터). 5인 또는 9인(P3D.setSeats(인원, 내 의자)). 각 좌석:
 *   place    그 좌석이 놓인 의자 번호(0 = 딜러 맞은편 가운데, 시계 방향)   show  깐 패의 가운데 [x, z](없으면 베팅 자리)
 *   heading  그 사람 쪽을 가리키는 yaw (카드 rotation.y 로 쓰면 카드 아래쪽이 그 사람을 향함)
 *   tan      그 사람의 오른쪽을 가리키는 단위 벡터
 *   cards    홀 카드 두 장의 중심      bet    베팅 칩 놓는 곳
 *   stack    자기 칩 더미              button 딜러 버튼 놓는 곳
 *   body     의자(바닥) 위치           eye    눈높이 지점(시선 목표용)
 *   edge     그 자리의 테이블 가장자리 점  normal 바깥(그 사람) 쪽 단위 법선
 * P3D.spots: pot, deck, burn, muck, tray, dealerBody, board(i)
 */
(function () {
'use strict';
const T = window.THREE;
const V = (x, y, z) => new T.Vector3(x, y, z);

const canvas = document.getElementById('scene');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputEncoding = T.sRGBEncoding;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping;      // 모든 모듈의 재질은 이 톤 매핑(ACES, 기존 조명 단위) 아래에서 맞춘다
renderer.toneMappingExposure = 1.3;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(62, 1, 0.03, 40);
camera.rotation.order = 'YXZ';

/* 실제 포커 테이블 크기: 2.44 m × 1.22 m (96"×48") 타원. 폭이 이보다 넓으면 딜러 손이 보드에 닿지 않는다 */
const TOP = 0.78, TA = 1.22, TB = 0.61, LINE = 0.34784;      // LINE = 베팅 선이 테두리에서 안쪽으로 떨어진 거리
/* 눈: 레일 위로 몸을 조금 내민 높은 눈높이 — 가운데 보드를 28° 로 내려다본다(낮으면 눕혀 보여 읽기 어렵다) */
const EYE_Y = 1.30, EYE_BACK = 0.36, CAM_POS = V(0, EYE_Y, TB + EYE_BACK);          // CAM_POS 는 내가 앉은 의자에 따라 바뀐다(setSeats)
const BOARD_SCALE = 1.27, SHOW_SCALE = 1.15, BOARD_GAP = 0.1035;   // 공용 카드는 손패와 같은 그림이고 실제보다 조금만 크다. BOARD_GAP = 카드 사이 간격(가운데에서 가운데)

/* 딜러 자리: 실제 홀덤 테이블처럼 딜러 쪽 레일이 폭 약 70 cm 만큼 안으로 파여 있어 딜러가 판에 바짝 앉는다. (x, z) 에서 바깥 테두리가 안(+z)으로 들어온 거리 */
const DENT = 0.075;
/* (x, z) 가 펠트 위인가: 나무 테두리(테두리에서 17.8 cm)보다 m 만큼 더 안쪽. 카드가 놓이거나 밀려갈 자리는 이 안이어야 한다 */
function onFelt(x, z, m) { const a = TA - 0.178 - (m || 0), b = TB - 0.178 - (m || 0); return x * x / (a * a) + z * z / (b * b) <= 1 && z >= -b + dent(x, z); }
function dent(x, z) { if (z >= 0) return 0; const t = Math.max(0, Math.min(1, (0.44 - Math.abs(x)) / 0.13)); return DENT * t * t * (3 - 2 * t); }

/* 의자(place): 테이블에 박혀 있는 자리. 0 = 딜러 맞은편 가운데, 거기서 시계 방향. 5인(FIVE)과 9인(NINE) 두 배치가 있다.
 * 좌석(seat): 늘 0 = 나. 내가 k 번 의자에 앉으면 좌석 i 는 (k + i) % n 번 의자다 → setSeats(n, k).
 * 자리들은 테이블 가장자리 점(edge)에서 안쪽 법선 방향으로 잰 실제 거리(m)로 잡는다.
 * [각도°, 앉은 방향을 법선에서 튼 각°, 베팅 안쪽·옆(앉은 방향으로)] */
const MID = [90, 0, 0.44, 0];
/* 5인: 손님끼리는 똑같이 1.31 m, 딜러 옆자리는 딜러 쪽으로 붙는다(1.08 m) */
const FIVE = [MID, [149.1, -4.627, 0.448, 0.108], [222, 13.996, 0.438, -0.029], [318, -8.55, 0.447, 0.142], [30.9, 10.352, 0.443, -0.002]];
const NINE = [MID, [120.801, -0.057, 0.44, 0.004], [152.187, -8.64, 0.44, 0.063], [203.859, 10.314, 0.436, -0.037], [235.446, 1.793, 0.414, -0.002],
  [304.208, -3.037, 0.44, -0.035], [336.937, -7.193, 0.436, 0.07], [29.422, 11.831, 0.44, -0.055], [60.468, 3.489, 0.409, 0.026]];
/* 저마다의 구역: 카드와 칩은 레일을 따라 나란히, 나무 테두리와 베팅 선 사이에 놓인다. 칩은 네댓 칸 × 세 줄의 칸(한 칸에 20 개, 큰 액면이 앞줄 — chips.js 의 격자)에 선다.
 * 누가 앉든 같은 자리이고, 옆 사람 카드·칩·버튼·베팅·깐 패와 겹치지 않으며, 내가 앉았을 때 화면에 다 보이게 한꺼번에 찾은 값이다.
 * [카드 안쪽·옆·튼 각(rad), 칩 구역 가운데 안쪽·옆·튼 각, 버튼 안쪽·옆, 깐 패 가운데 안쪽·옆, 칩 칸 수] — 그 의자의 테두리 점에서 법선·접선으로 잰다 */
const ZONE = {
  5: [
    [0.2577, -0.006, 0.0138, 0.252, 0.1778, 0.0364, 0.3303, -0.1399, 0, 0, 5],
    [0.2479, -0.0092, -0.0423, 0.268, 0.1797, 0.1248, 0.2951, -0.1048, 0.4395, 0.142, 5],
    [0.2461, -0.0185, 0.2076, 0.2778, 0.1498, 0.4018, 0.2868, -0.2059, 0.4176, -0.1337, 4],
    [0.2571, -0.0083, -0.0518, 0.2632, 0.1787, 0.0466, 0.3438, -0.0798, 0.4212, 0.2084, 5],
    [0.2495, -0.0421, 0.2357, 0.2842, 0.1254, 0.4469, 0.2991, -0.1866, 0.4349, -0.082, 4],
  ],
  9: [
    [0.2579, -0.0059, 0.0142, 0.252, 0.1779, 0.0357, 0.33, -0.1395, 0, 0, 5],
    [0.2595, -0.001, -0.011, 0.2751, 0.1627, 0.0365, 0.4099, -0.0982, 0.4483, 0.0163, 4],
    [0.262, 0.0538, 0.1168, 0.2735, 0.225, 0.3001, 0.3608, -0.0464, 0.3859, 0.1271, 4],
    [0.2511, -0.0656, 0.2106, 0.2743, 0.0977, 0.3363, 0.3868, 0.0089, 0.4109, -0.1229, 4],
    [0.2537, -0.042, 0.098, 0.2583, 0.1188, 0.0982, 0.3336, -0.1114, 0.4166, -0.0173, 4],
    [0.2572, -0.0111, 0.0389, 0.2405, 0.1479, 0.0707, 0.4225, 0.0837, 0.4874, -0.0157, 4],
    [0.2438, 0.0402, 0.187, 0.2728, 0.1948, 0.2107, 0.3627, -0.0356, 0.4224, 0.1175, 4],
    [0.2558, -0.0555, 0.1354, 0.2552, 0.1078, 0.167, 0.3967, -0.0478, 0.2785, -0.0788, 4],
    [0.2566, -0.0284, 0.0808, 0.2623, 0.1327, 0.0808, 0.3824, -0.1185, 0.4122, 0.0154, 4],
  ],
};
const head = h => ({ n: V(Math.sin(h), 0, Math.cos(h)), t: V(Math.cos(h), 0, -Math.sin(h)) });
const placeAt = (d, z) => {
  const a = d[0] * Math.PI / 180, edge = V(Math.cos(a) * TA, TOP, Math.sin(a) * TB), h0 = Math.atan2(Math.cos(a) / TA, Math.sin(a) / TB), heading = h0 + d[1] * Math.PI / 180, A = head(heading), B = head(h0);
  const pt = (f, inset, lat) => edge.clone().addScaledVector(f.n, -inset).addScaledVector(f.t, lat), sh = pt(B, z[8], z[9]);
  return { angle: d[0], heading, tan: A.t, edge, normal: A.n, bet: pt(A, d[2], d[3]), cards: pt(B, z[0], z[1]), cardH: h0 + z[2], stack: pt(B, z[3], z[4]), pileH: h0 + z[5], button: pt(B, z[6], z[7]), show: [sh.x, sh.z], cols: z[10] };
};
const PLACES = { 5: FIVE.map((d, k) => placeAt(d, ZONE[5][k])), 9: NINE.map((d, k) => placeAt(d, ZONE[9][k])) };
/* 옆자리에 앉은 '나'는 의자 정면이 아니라 보드 쪽으로 몸을 튼다 — 타원 테이블의 옆자리는 의자 정면이 보드에서 많이 벗어나서, 그대로 두면 칩과 카드를 팟이 아니라 옆 사람 쪽으로 낸다.
 * 내 카드와 칩 더미는 다른 자리와 똑같이 제 구역(ZONE)에 레일을 따라 놓이고, 몸짓의 앞뒤와 베팅·깐 패만 이 틀을 따른다.
 * [튼 각(rad), 내 눈에서 잰 앞·오른쪽 거리: 베팅, 깐 패 가운데(좁은 자리는 두 장의 간격도)] */
const MINE = {
  5: [null,
    [-0.271, 0.885, 0.031, 0.592, -0.186, 0.033],
    [0.234, 0.892, -0.019, 0.787, 0.074],
    [-0.287, 0.882, 0.073, 0.592, -0.213, 0.033],
    [0.214, 0.871, 0.104, 0.707, 0.135],
  ],
  9: [null,
    [-0.293, 0.871, 0.075, 0.606, -0.18, 0.031],
    [-0.215, 0.924, -0.095, 0.612, -0.121, 0.031],
    [0.201, 0.884, 0.101, 0.624, 0.104, 0.031],
    [0.322, 0.872, -0.049, 0.701, 0.009],
    [-0.309, 0.84, -0.07, 0.594, -0.205, 0.031],
    [-0.226, 0.804, -0.087, 0.608, -0.127, 0.031],
    [0.192, 0.896, 0.098, 0.636, 0.102],
    [0.253, 0.852, 0.09, 0.661, 0.052],
  ],
};
function turnMine(s, m) {
  const h = s.heading + m[0], { n, t } = head(h), pt = i => V(CAM_POS.x - n.x * m[i] + t.x * m[i + 1], TOP, CAM_POS.z - n.z * m[i] + t.z * m[i + 1]);
  s.heading = h; s.normal = n; s.tan = t; s.bet = pt(1);
  const q = pt(3); s.show = [q.x, q.z, m[5]]; s.showH = h;              // 내가 깐 패는 내 앞에, 내 쪽으로 똑바로
  s.edge = s.cards.clone().addScaledVector(n, 0.25);              // 카드에서 0.25 m 뒤: '가장자리에서 안쪽으로' 로 적은 몸짓들이 카드 기준으로 그대로 맞는다
}
/* 카드의 틀: 카드를 들추고 집는 손은 몸이 아니라 놓인 카드에 맞춘다(edge = 카드에서 0.25 m 뒤) */
const cardFrame = s => { const { n, t } = head(s.cardH); return { heading: s.cardH, normal: n, tan: t, cards: s.cards, edge: s.cards.clone().addScaledVector(n, 0.25) }; };
const seats = [];
let place = 0, lanes = null;      // lanes = 올인 쇼다운에서 보드 양옆에 줄 맞춰 놓일 패들의 자리(setLanes)
/* 좌석 배치를 바꾼다(seats 배열은 그대로 두고 내용만). mine = 내가 앉을 의자. 내 눈(CAM_POS)도 그 의자로 옮긴다 */
function setSeats(n, mine) {
  lanes = null;
  const L = PLACES[n] || PLACES[5]; n = L.length; place = ((mine | 0) % n + n) % n; seats.length = n;
  for (let i = 0; i < n; i++) {
    const k = (place + i) % n, p = L[k], s = seats[i] = seats[i] || {}, body = p.edge.clone().addScaledVector(p.normal, i ? 0.35 : 0.3); body.y = 0;
    Object.assign(s, p, { showH: 0, place: k, chair: p.normal, body, eye: V(body.x, 1.22, body.z) });
  }
  const s = seats[0]; CAM_POS.set(s.edge.x + s.normal.x * EYE_BACK, EYE_Y, s.edge.z + s.normal.z * EYE_BACK); s.eye.copy(CAM_POS);
  const m = MINE[n] && MINE[n][place]; if (m) turnMine(s, m);
  for (const q of seats) { q.cf = cardFrame(q); q.pf = head(q.pileH); }      // pf = 칩 더미의 틀 { n 레일 쪽, t 오른쪽 }
}
setSeats(5, 0);

const spots = {
  pot: V(0, TOP, -0.23),
  /* 딜러(-z 쪽에서 +z 를 봄)의 왼손 쪽 = +x. 오른손잡이 딜러는 왼손에 덱을 쥐고 오른손으로 돌리고 걷으므로 덱·번은 +x, 머크는 -x */
  deck: V(0.23, TOP, -0.33),
  burn: V(0.24, TOP, -0.208),                       // 팟 칩 바로 옆 — 버린 장이 손님들에게 보이는 자리
  muck: V(-0.23, TOP, -0.33),
  tray: V(0, TOP, -(TB - 0.2)),
  dealerBody: V(0, 0, -(TB + 0.19 - 0.055)),
  board: i => V((2 - i) * BOARD_GAP, TOP, 0),          // 딜러의 왼쪽(내가 볼 때 오른쪽)부터 깐다. 테이블 한가운데. 보드 카드는 BOARD_SCALE 배로 놓는다
};

/* 홀 카드가 놓이는 자세(뒷면이 위). i = 0 왼쪽 장, 1 오른쪽 장 */
function holePose(seat, i) {
  const s = seats[seat], side = i ? 1 : -1, h = s.cardH;                     // 두 장이 나란히, 레일과 나란히
  return { x: s.cards.x + Math.cos(h) * side * 0.03, y: TOP + 0.0012 + i * 0.0008, z: s.cards.z - Math.sin(h) * side * 0.03, rx: Math.PI / 2, ry: h + side * 0.03 };
}
/* 공용 카드가 놓이는 자세(앞면이 위) */
function boardPose(i) {
  const b = spots.board(i);
  return { x: b.x, y: TOP + 0.0012, z: b.z, rx: -Math.PI / 2, ry: 0, s: BOARD_SCALE };
}

/* 쇼다운(올인 런아웃 포함)에서 패를 깔 때 카드가 놓이는 자세: 자기 베팅 자리(쇼다운 때는 칩이 팟으로 모여 비어 있다) 근처,
 * 가운데 쪽으로 던져져 읽히게 앞면이 위·가운데 의자 쪽으로 똑바로(ry = 0. 내 패는 내 쪽으로), SHOW_SCALE 배, 두 장이 나란히.
 * 앞면은 점보 그림(Cards.setJumbo)으로 바꿔 놓는다. 보드·팟·덱 자리와 겹치지 않게 잡았다. i = 0 왼쪽 장, 1 오른쪽 장 */
const showPose = (seat, i) => lanePose(seat, i) || showHome(seat, i);
function showHome(seat, i) {
  const p = seats[seat], b = p.bet, side = i ? 1 : -1, half = p.place && p.show[2] || Cards.W * SHOW_SCALE / 2 + 0.003;
  let cx = b.x, cz = b.z;
  if (p.place === 0) cz = Math.max(cz, 0.021 + Cards.H * BOARD_SCALE / 2 + Cards.H * SHOW_SCALE / 2 + 0.035);            // 가운데 의자의 패는 보드 바로 앞
  else { cx = p.show[0]; cz = p.show[1]; }
  const h = p.showH || 0;
  return { x: cx + side * half * Math.cos(h), y: TOP + 0.0012 + i * 0.0008, z: cz - side * half * Math.sin(h), rx: -Math.PI / 2, ry: h, s: SHOW_SCALE };
}
/* 올인 쇼다운: 다투는 패를 모두 보드 둘레에 보드와 나란히 줄 맞춰 놓는다(보드와 모든 패가 한눈에 들어온다). 양옆 사람은 제 쪽의 세로줄에 둘씩,
 * 딜러 맞은편 사람과 넘치는 사람(내 쪽에 앉은 사람부터)은 보드 바로 앞에 셋까지. 여덟이 넘으면 양옆이 셋씩이고 패가 조금 작아진다.
 * setLanes(좌석들, 위아래 틈, 비켜 갈 딜러 버튼 { x, z, r }) 로 켜고 setLanes(null) 로 끈다: 켜져 있는 동안 showPose 는 이 자리를 준다 */
function setLanes(list, gap, off) {
  if (!list) { lanes = null; return; }
  const L = [], R = [], M = [], cap = list.length > 7 ? 3 : 2; for (const k of list) { const x = seats[k].body.x; (Math.abs(x) < 0.2 ? M : x < 0 ? L : R).push(k); }
  for (const C of [L, R]) { C.sort((a, b) => seats[a].body.z - seats[b].body.z); while (C.length > cap) M.push(C.pop()); }      // 먼 사람이 윗줄
  const s = cap > 2 ? 1 : M.length > 2 ? 1.05 : SHOW_SCALE, H = Cards.H * s, hw = Cards.W * s + 0.003, bx = 2 * BOARD_GAP + Cards.W * BOARD_SCALE / 2, bz = Cards.H * BOARD_SCALE / 2, put = (k, x, z, side, row, rows) => { lanes[k] = { x, z, s, hw, side, row, rows, gap }; };
  lanes = {}; if (gap === undefined) gap = 0.016;
  for (const C of [L, R]) {
    const sg = C === L ? -1 : 1, n = C.length, low = spots.burn.z + Cards.H / 2 + 0.006; let x = bx + (cap > 2 || off && off.z < 0 && off.x * sg > 0 && off.x * sg - off.r < bx + 0.03 + 2 * hw ? 0.016 : 0.026) + hw, g = gap, end = 0.22;      // low = 번 카드에 닿지 않는 데, end = 내 쪽 끝
    if (off && off.z > 0 && Math.abs(off.x * sg - x) < hw + 0.016 + off.r) end = Math.min(end, off.z - off.r - 0.004);
    let span = n * H + (n - 1) * g, z0 = -span / 2;             // z0 = 윗줄의 딜러 쪽 변
    if (z0 < low) { if (low + span < Math.min(0.19, end)) z0 = low; else { if (n > 1) g = Math.min(g, (end + 0.25 - n * H) / (n - 1)); span = n * H + (n - 1) * g; z0 = Math.max(-0.25, end - span); if (sg * spots.burn.x > 0) x += 0.016; } }
    C.forEach((k, i) => put(k, sg * x, z0 + H / 2 + i * (H + g), sg, i, n));
  }
  M.sort((a, b) => seats[a].body.x - seats[b].body.x).forEach((k, i) => put(k, (i - (M.length - 1) / 2) * (2 * hw + 0.013), bz + 0.028 + H / 2, 0, i, M.length));
}
function lanePose(seat, i) {
  const q = lanes && lanes[seat]; if (!q) return null;
  return { x: q.x + (i ? 0.5 : -0.5) * (q.hw + 0.003), y: TOP + 0.0012 + i * 0.0008, z: q.z, rx: -Math.PI / 2, ry: 0, s: q.s };
}

/* ── 캔버스 텍스처 ── */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.encoding = T.sRGBEncoding; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

/* ── 트윈 ──
 * tween(obj, to, ms, opt): obj.position / rotation.x,y,z / 균일 scale 을 to = {x,y,z,rx,ry,rz,s} 로 옮긴다.
 *   opt = { delay, arc(가운데에서 y 로 솟는 높이), ease(t→t) }.  Promise 반환.
 * animate(ms, fn, opt): 매 프레임 fn(easedT, rawT) 호출. Promise 반환.
 * 시간은 모두 P3D.speed 배율을 따른다(테스트에서 빨리 감기). */
const tweens = [];
const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
function dur(ms) { return Math.max(1, ms * P3D.speed * (P3D.reduced ? 0.01 : 1)); }
function tween(obj, to, ms, opt) {
  opt = opt || {};
  return new Promise(res => tweens.push({ obj, to, dur: dur(ms), delay: (opt.delay || 0) * P3D.speed, arc: opt.arc || 0, ease: opt.ease || easeInOut, t: 0, from: null, res }));
}
function animate(ms, fn, opt) {
  opt = opt || {};
  return new Promise(res => tweens.push({ fn, dur: dur(ms), delay: (opt.delay || 0) * P3D.speed, ease: opt.ease || easeInOut, t: 0, res }));
}
function stepTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const w = tweens[i]; if (!w) continue;                     // 앞의 fn 이 다른 트윈을 끊어 목록이 줄었다
    if (w.delay > 0) { w.delay -= dt; continue; }
    w.t = Math.min(1, w.t + dt / w.dur);
    const e = w.ease(w.t);
    if (w.fn) { try { w.fn(e, w.t); } catch (x) { w.t = 1; oops(x); } }      // 잘못된 움직임 하나는 거기서 끝내고, 기다리던 판은 이어 간다
    else {
      const o = w.obj;
      if (!w.from) w.from = { x: o.position.x, y: o.position.y, z: o.position.z, rx: o.rotation.x, ry: o.rotation.y, rz: o.rotation.z, s: o.scale.x };
      const f = w.from, t = w.to, L = (a, b) => b === undefined ? a : a + (b - a) * e;
      o.position.set(L(f.x, t.x), L(f.y, t.y) + Math.sin(Math.PI * e) * w.arc, L(f.z, t.z));
      o.rotation.x = L(f.rx, t.rx); o.rotation.y = L(f.ry, t.ry); o.rotation.z = L(f.rz, t.rz);
      if (t.s !== undefined) o.scale.setScalar(L(f.s, t.s));
    }
    if (w.t >= 1) { tweens.splice(tweens.indexOf(w), 1); w.res(); }
  }
}
/* 특정 객체의 진행 중 트윈을 끊는다 */
function killTweens(obj) { for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].obj === obj) { const w = tweens[i]; tweens.splice(i, 1); w.res(); } }

/* ── 프레임 루프 ── onFrame(fn(dtMs, nowMs)) 로 등록. 렌더는 P3D.render (scene.js 가 후처리로 바꿔 끼울 수 있음) */
const frameFns = [];
let last = 0, running = false;
/* 한 군데서 오류가 나도 화면 전체가 멎지 않게: 다음 프레임을 먼저 걸어 두고, 나머지 일은 그대로 한다. 같은 오류는 한 번만 적는다 */
const told = new Set();
function oops(e) { const k = String(e && e.message || e); if (told.has(k) || told.size > 20) return; told.add(k); console.error(e); }
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, now - (last || now)); last = now;
  stepTweens(dt);
  for (const fn of frameFns) try { fn(dt, now); } catch (e) { oops(e); }
  P3D.render();
}

/* ── 소식통 ── 모듈끼리 서로를 부르지 않고 알리는 길. P3D.on(이름, fn) 로 듣고 P3D.emit(이름, 값) 으로 알린다. 듣는 쪽의 오류는 게임을 멈추지 않는다.
 * game.js 가 알리는 것(p = Game.players 의 사람, H = Engine.Hand):
 *   'hand'   { no, H }                     새 판이 시작됐다(카드를 돌리기 전)
 *   'dealt'  { H }                         홀 카드를 다 돌렸다
 *   'turn'   { p, toCall }                 p 의 차례가 됐다            'myturn' { on, toCall }   내 차례가 됐다 / 끝났다
 *   'act'    { p, r, label, pot, street }  p 가 행동을 정했다(손이 움직이기 직전). r = Hand.act 의 결과 { type, to, allIn, opened … }
 *   'street' { name, n, cards, H }         바닥 카드가 다 깔렸다(n = 3·4·5)
 *   'runout' { seats }                     올인 쇼다운이 시작됐다
 *   'show'   { p }  'muck' { p }           패를 깠다 / 덮었다
 *   'win'    { H, res, winners }           승패가 갈려 딜러가 부른다(칩을 밀어 주기 전)
 *   'over'   { H, res, winners, d, name, contested }   칩까지 건너가 판이 끝났다(d = 내 손익, name = 내 족보. 내가 안 친 판이면 d = null)
 *   'bust'   { p }                         칩을 다 잃었다
 *   'speak'  { p, kind, text }             p 가 한마디 했다(mood.js). kind = nice good wow sigh damn laugh bluff rebuy thanks talk
 *   'tour'   { place, entrants, prize }    토너먼트가 끝났다(내 순위)
 *   'table'  { why }                       테이블이 바뀌었다(why = 'new' 새 게임 | 'seat' 자리·인원 | 'stake' 블라인드 테이블)
 *   'party'  { on }                        친구 테이블에 들어갔다 · 같이 있는 사람이 바뀌었다(Net.mates()) / 나왔다     'chat' { id, name, text }   친구가 글을 보냈다(net.js)
 *   'set'    { k, v }                      설정이 바뀌었다(main.js)
 *   'voiced' { p, ms, lag, env }           p 의 목소리가 lag ms 뒤부터 ms 동안 난다, env = 40 ms 마다의 크기(voices.js)     'spoke' { ms, lag, env }   딜러의 목소리 */
const ears = {};
function on(name, fn) { (ears[name] = ears[name] || []).push(fn); }
function emit(name, d) { for (const f of ears[name] || []) try { f(d || {}); } catch (e) { oops(e); } }

const P3D = window.P3D = {
  THREE: T, V, canvas, renderer, scene, camera,
  TOP, TA, TB, LINE, dent, onFelt, CAM_POS, EYE_Y, EYE_BACK, PLACES, setSeats,
  seatNo: (k, n) => (k + (n - 1) / 2) % n + 1,                // 의자 k 의 자리 번호: 딜러 왼손 쪽부터 시계 방향으로 1번
  get place() { return place; }, BOARD_SCALE, BOARD_GAP, SHOW_SCALE, seats, spots, holePose, boardPose, showPose, showHome, setLanes, laneOf: k => lanes && lanes[k] || null,
  speed: 1,
  reduced: window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  sleep: ms => new Promise(r => setTimeout(r, ms * P3D.speed)),
  canvasTex, tween, animate, killTweens, easeInOut, easeOut, on, emit,
  onFrame: fn => { frameFns.push(fn); },
  render: () => renderer.render(scene, camera),
  start: () => { if (!running) { running = true; requestAnimationFrame(frame); } },
};
})();
