/* slots.js — 문 옆 벽에 기대 선 옛날식 레버 슬롯머신.  전역: Slots
 *
 *   lounge.js 에 꽂는 자리 하나다. 일어나기·걸어가기·조작부·지갑은 lounge.js 가 맡고 여기에는 기계와 규칙만 있다.
 *   Slots.PAY      심볼마다 셋이 나란할 때의 배당(줄 베팅의 배수)      Slots.eval(stops) → {lines, mult}
 *
 * 규칙: 릴 셋, 릴마다 스무 칸, 줄 다섯(가로 셋 + 대각선 둘). 베팅은 다섯 줄에 똑같이 나뉜다.
 *   세 릴이 멈출 칸은 돌리기 전에 1/20 씩 고르게, 서로 상관없이 뽑는다. 아깝게 비껴가도록 꾸미지 않는다.
 *   돌려받는 비율은 길게 보아 96.06 %, 무엇이든 맞을 확률은 약 39 %(칸 구성과 배당에서 그대로 계산된다).
 *
 * 좌표: 기계의 로컬 좌표는 +z 가 손님 쪽, +x 가 손님이 볼 때 오른쪽, 바닥이 y = 0. 방에서는 남쪽 벽에 180° 돌아서 있다.
 */
(function () {
'use strict';
const T = THREE, { V, scene, sleep } = P3D, PI = Math.PI, TAU = PI * 2;
const fmt = n => Game.fmt(n), { say, note, buttons, hud } = Lounge, me = () => Game.players[0];
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t;

const AT = { x: 2.14, z: 4.1 }, AT2 = { x: 2.86, z: 4.1 };      // 쓰는 기계와 그 옆의 기계(가운데)
const w = (x, y, z) => V(AT.x - x, y, AT.z - z);
const FACE = 0.22, WY = 1.13, N = 20, RAD = 0.2165, RW = 0.105, GAP = 0.009, STEP = TAU / N;
const BETS = [10, 50, 100, 500];

/* ───────────── 규칙 ───────────── */
const [SEVEN, BAR, BELL, MELON, GRAPE, ORANGE, CHERRY] = [0, 1, 2, 3, 4, 5, 6];
const NAME = ['7', 'BAR', '종', '수박', '포도', '오렌지', '체리'], PAY = [500, 150, 50, 40, 25, 10, 10], TWO = 5;
/* 칸 구성은 세 릴이 같고 차례만 다르다: 7 하나, BAR 하나, 종 셋, 수박 둘, 포도 넷, 오렌지 넷, 체리 다섯 */
const STRIP = [
  [0, 6, 4, 5, 2, 6, 3, 4, 6, 5, 1, 4, 6, 2, 5, 4, 3, 6, 2, 5],
  [0, 5, 6, 2, 4, 6, 5, 3, 6, 4, 2, 5, 1, 6, 4, 3, 5, 2, 6, 4],
  [0, 4, 2, 6, 5, 4, 6, 3, 5, 2, 6, 1, 5, 6, 4, 2, 5, 6, 3, 4]];
const LINES = [[0, 0, 0], [1, 1, 1], [-1, -1, -1], [1, 0, -1], [-1, 0, 1]];
const symAt = (r, stop, row) => STRIP[r][(stop + row + N) % N];
function evaluate(stops) {
  const lines = []; let mult = 0;
  LINES.forEach((L, i) => {
    const s = L.map((row, r) => symAt(r, stops[r], row));
    const p = s[0] === s[1] && s[1] === s[2] ? PAY[s[0]] : s[0] === CHERRY && s[1] === CHERRY ? TWO : 0;
    if (p) { lines.push({ i, s: s[0], n: s[2] === s[0] ? 3 : 2, p }); mult += p; }
  });
  return { lines, mult };                                         // 받는 칩 = mult × (베팅 / 5)
}
function pick() { const a = new Uint32Array(1), lim = 4294967296 - 4294967296 % N; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % N; }

/* ───────────── 그림 ───────────── */
const tex = (cw, ch, draw, aniso) => { const t = P3D.canvasTex(cw, ch, draw); if (!aniso) t.anisotropy = 4; return t; };
/* 심볼 하나를 (cx, cy) 가운데, 반높이 s 안에 그린다 */
function sym(g, k, cx, cy, s) {
  g.save(); g.translate(cx, cy); g.scale(s, s); g.lineJoin = g.lineCap = 'round';
  const ball = (x, y, r, a, b, c) => { const q = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r); q.addColorStop(0, a); q.addColorStop(0.45, b); q.addColorStop(1, c); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  const leaf = (x, y, r, a) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#3f8f2f'; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(r * 0.5, -r * 0.45, r, 0); g.quadraticCurveTo(r * 0.5, r * 0.45, 0, 0); g.fill(); g.strokeStyle = '#2a6a20'; g.lineWidth = 0.03; g.beginPath(); g.moveTo(0, 0); g.lineTo(r * 0.85, 0); g.stroke(); g.restore(); };
  if (k === SEVEN) {
    const p = () => { g.beginPath(); g.moveTo(-0.62, -0.82); g.lineTo(0.66, -0.82); g.lineTo(0.66, -0.5); g.bezierCurveTo(0.2, 0, 0.12, 0.35, 0.1, 0.84); g.lineTo(-0.36, 0.84); g.bezierCurveTo(-0.34, 0.3, -0.1, -0.1, 0.16, -0.42); g.lineTo(-0.34, -0.42); g.lineTo(-0.4, -0.2); g.lineTo(-0.62, -0.2); g.closePath(); };
    p(); g.strokeStyle = '#7a4a08'; g.lineWidth = 0.24; g.stroke(); g.strokeStyle = '#f3c64a'; g.lineWidth = 0.16; g.stroke();
    const q = g.createLinearGradient(0, -0.8, 0, 0.85); q.addColorStop(0, '#ff5a3c'); q.addColorStop(0.5, '#d3151b'); q.addColorStop(1, '#8c0a12'); g.fillStyle = q; g.fill();
  } else if (k === BAR) {
    g.fillStyle = '#c8952e'; g.fillRect(-1.12, -0.52, 2.24, 1.04); g.fillStyle = '#15120f'; g.fillRect(-1.04, -0.44, 2.08, 0.88);
    g.strokeStyle = '#e9c262'; g.lineWidth = 0.035; g.strokeRect(-0.97, -0.37, 1.94, 0.74);
    g.fillStyle = '#ffe9ad'; g.font = '900 0.72px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BAR', 0, 0.04);
  } else if (k === BELL) {
    const q = g.createLinearGradient(-0.7, 0, 0.7, 0); q.addColorStop(0, '#b9770f'); q.addColorStop(0.35, '#ffe27a'); q.addColorStop(0.7, '#e6a320'); q.addColorStop(1, '#94590a');
    ball(0, 0.68, 0.19, '#ffdf80', '#c98a18', '#7a4a08'); g.fillStyle = q; g.beginPath(); g.moveTo(-0.76, 0.56); g.quadraticCurveTo(-0.5, 0.3, -0.46, -0.12); g.bezierCurveTo(-0.42, -0.66, -0.2, -0.76, 0, -0.76); g.bezierCurveTo(0.2, -0.76, 0.42, -0.66, 0.46, -0.12); g.quadraticCurveTo(0.5, 0.3, 0.76, 0.56); g.closePath(); g.fill();
    g.strokeStyle = '#7a4a08'; g.lineWidth = 0.05; g.stroke(); g.beginPath(); g.moveTo(-0.56, 0.3); g.lineTo(0.56, 0.3); g.stroke(); g.strokeStyle = q; g.lineWidth = 0.1; g.beginPath(); g.arc(0, -0.82, 0.1, 0, TAU); g.stroke();
  } else if (k === MELON) {
    g.translate(0, -0.42); const half = (r, c) => { g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, PI); g.closePath(); g.fill(); };
    half(1.02, '#1f6b2c'); half(0.92, '#7cc25a'); half(0.86, '#f2f4d8'); half(0.79, '#e23b3f');
    g.fillStyle = '#2a1210'; for (const [x, y] of [[-0.5, 0.18], [-0.22, 0.44], [0, 0.16], [0.24, 0.46], [0.5, 0.18], [0.02, 0.62], [-0.46, 0.44], [0.48, 0.42]]) { g.beginPath(); g.ellipse(x, y, 0.035, 0.065, x * 0.5, 0, TAU); g.fill(); }
  } else if (k === GRAPE) {
    g.strokeStyle = '#6b4a1c'; g.lineWidth = 0.08; g.beginPath(); g.moveTo(0.02, -0.5); g.quadraticCurveTo(0.04, -0.74, 0.18, -0.86); g.stroke(); leaf(0.02, -0.62, 0.62, -0.25);
    for (const [x, y] of [[-0.44, -0.36], [0, -0.4], [0.44, -0.36], [-0.24, -0.06], [0.24, -0.06], [-0.46, -0.02], [0.46, -0.02], [0, 0.22], [-0.27, 0.32], [0.27, 0.32], [0, 0.62]]) ball(x, y, 0.235, '#d9a8f5', '#8a3fbf', '#46166e');
  } else if (k === ORANGE) {
    ball(0, 0.08, 0.72, '#ffd08a', '#f58a1c', '#b9520a'); g.fillStyle = 'rgba(140,60,0,.25)'; for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.62 * Math.sqrt((i + 1) / 27); g.beginPath(); g.arc(Math.cos(a) * r, 0.08 + Math.sin(a) * r, 0.018, 0, TAU); g.fill(); }
    g.fillStyle = '#4b6b1e'; g.beginPath(); g.arc(0.02, -0.6, 0.07, 0, TAU); g.fill(); leaf(0.04, -0.62, 0.56, -0.35);
  } else {
    g.strokeStyle = '#4f7a24'; g.lineWidth = 0.075; g.beginPath(); g.moveTo(-0.42, 0.2); g.quadraticCurveTo(-0.3, -0.4, 0.14, -0.8); g.moveTo(0.44, 0.3); g.quadraticCurveTo(0.42, -0.3, 0.14, -0.8); g.stroke(); leaf(0.14, -0.78, 0.62, 0.25);
    ball(-0.44, 0.42, 0.38, '#ff9a90', '#d3151b', '#7a0810'); ball(0.44, 0.5, 0.38, '#ff9a90', '#d3151b', '#7a0810');
  }
  g.restore();
}
/* 릴 띠: 가로 128, 한 칸 83 px. 빨리 돌 때 쓸 번진 그림도 함께 */
function reelTex(strip) {
  const cw = 160, ch = 104, sharp = document.createElement('canvas'); sharp.width = cw; sharp.height = ch * N;
  const g = sharp.getContext('2d'); g.fillStyle = '#f4eddc'; g.fillRect(0, 0, cw, ch * N);
  for (let k = 0; k < N; k++) {
    const y = ch * (N - 1 - k); g.fillStyle = 'rgba(120,90,50,.16)'; g.fillRect(0, y, cw, 1.5);
    sym(g, strip[k], cw / 2, y + ch / 2, ch * (strip[k] === BAR ? 0.46 : 0.41));
  }
  const e = g.createLinearGradient(0, 0, cw, 0); e.addColorStop(0, 'rgba(60,35,15,.35)'); e.addColorStop(0.08, 'rgba(60,35,15,0)'); e.addColorStop(0.92, 'rgba(60,35,15,0)'); e.addColorStop(1, 'rgba(60,35,15,.35)'); g.fillStyle = e; g.fillRect(0, 0, cw, ch * N);
  const mk = c => { const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t; };
  const blur = document.createElement('canvas'); blur.width = 80; blur.height = 26 * N; const b = blur.getContext('2d'); b.fillStyle = '#f4eddc'; b.fillRect(0, 0, 80, 26 * N);
  for (let i = 0; i < 12; i++) { b.globalAlpha = 1 / (i + 1); const o = (i / 12 - 0.5) * 34; for (const s of [-1, 0, 1]) b.drawImage(sharp, 0, o + s * 26 * N, 80, 26 * N); }
  return [mk(sharp), mk(blur)];
}
const signDraw = (name, sub) => (g, cw, ch) => {
  const q = g.createLinearGradient(0, 0, 0, ch); q.addColorStop(0, '#7a0c14'); q.addColorStop(1, '#c3202a'); g.fillStyle = q; g.fillRect(0, 0, cw, ch);
  g.save(); g.translate(cw / 2, ch * 0.92); for (let i = 0; i < 24; i++) { g.rotate(TAU / 24); g.fillStyle = 'rgba(255,190,80,.13)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-26, -420); g.lineTo(26, -420); g.fill(); } g.restore();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = '800 100px Georgia, "Apple SD Gothic Neo", serif'; g.strokeStyle = '#4a0508'; g.lineWidth = 16; g.strokeText(name, cw / 2, 150);
  const f = g.createLinearGradient(0, 90, 0, 205); f.addColorStop(0, '#fffbe6'); f.addColorStop(1, '#ffc94a'); g.fillStyle = f; g.fillText(name, cw / 2, 150);
  g.font = '700 ' + (sub === LINES5 ? 30 : 44) + 'px Georgia, "Apple SD Gothic Neo", serif'; g.fillStyle = '#ffe9b8'; g.fillText(sub, cw / 2, 244);
};
const LINES5 = '5 LINES', signTex = name => tex(512, 288, signDraw(name, LINES5));
const PW = 0.5, PY0 = 0.9, PY1 = 1.36;                            // 릴 창이 뚫린 앞판
const HW = (3 * RW + 2 * GAP) / 2 + 0.004, HH = 0.106;           // 창의 반너비·반높이
const faceTex = () => tex(1024, 942, (g, cw, ch) => {
  const X = x => (x / PW + 0.5) * cw, Y = y => (1 - (y - PY0) / (PY1 - PY0)) * ch;
  const q = g.createLinearGradient(0, 0, 0, ch); q.addColorStop(0, '#1c0d0c'); q.addColorStop(1, '#2c0f10'); g.fillStyle = q; g.fillRect(0, 0, cw, ch);
  g.strokeStyle = '#d6a548'; g.lineWidth = 7; g.strokeRect(16, 16, cw - 32, ch - 32); g.lineWidth = 2; g.strokeRect(30, 30, cw - 60, ch - 60);
  /* 줄 번호: 창 양옆 */
  const nums = [[2, 1], [1, 0], [3, -1]]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 44px Georgia, serif';
  for (const s of [-1, 1]) {
    for (const [n, row] of nums) { const x = X(s * (HW + 0.034)), y = Y(WY + row * 0.066); g.fillStyle = ['', '#e23b3f', '#3d8fe0', '#e6b23a'][n]; g.beginPath(); g.arc(x, y, 30, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.fillText(n, x, y + 2); }
    for (const [n, row] of [[4, s < 0 ? 1.62 : -1.62], [5, s < 0 ? -1.62 : 1.62]]) { const x = X(s * (HW + 0.034)), y = Y(WY + row * 0.079); g.fillStyle = n === 4 ? '#58b85a' : '#c95fd0'; g.beginPath(); g.arc(x, y, 30, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.fillText(n, x, y + 2); }
  }
  g.fillStyle = '#e9c873'; g.font = '700 38px Georgia, "Apple SD Gothic Neo", serif'; g.fillText('GOOD LUCK', cw / 2, Y(1.312));
});
const bellyTex = () => tex(512, 480, (g, cw, ch) => {
  g.fillStyle = '#2a0c10'; g.fillRect(0, 0, cw, ch); g.strokeStyle = '#c9993f'; g.lineWidth = 6; g.strokeRect(12, 12, cw - 24, ch - 24);
  for (let i = -1; i <= 1; i++) sym(g, SEVEN, cw / 2 + i * 140, 170, 90); [CHERRY, BELL, GRAPE].forEach((k, i) => sym(g, k, cw / 2 + (i - 1) * 140, 365, 58));
});

/* ───────────── 기계 ───────────── */
const COINS = 180, KEEP = 96, reels = [], hits = [], bulbs = {}, coins = []; let root, lever, spinBtn, led, ledTex, lineMs = [], coinMesh, mats;
function build(at, name, live) {
  const g = new T.Group(); g.position.set(at.x, 0, at.z); g.rotation.y = PI; scene.add(g);
  const S = (c, r, o) => new T.MeshStandardMaterial(Object.assign({ color: new T.Color(c).convertSRGBToLinear(), roughness: r }, o));
  mats = mats || { body: S(0x7c1219, 0.36, { envMapIntensity: 1.1 }), dark: S(0x100c0b, 0.5), chrome: S(0xd8d8dc, 0.2, { metalness: 1, envMapIntensity: 1.5 }), brass: S(0xc99a44, 0.3, { metalness: 1, envMapIntensity: 1.4 }), wood: S(0x2a160d, 0.45), belly: null, face: null };
  const bins = new Map(), M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler();
  const add = (geo, m, x, y, z, rx, ry, rz) => { geo.applyMatrix4(M.compose(V(x, y, z), q.setFromEuler(e.set(rx || 0, ry || 0, rz || 0)), V(1, 1, 1))); let b = bins.get(m); if (!b) bins.set(m, b = []); b.push(geo.index ? geo.toNonIndexed() : geo); };
  const box = (sx, sy, sz, m, x, y, z, rx) => add(new T.BoxGeometry(sx, sy, sz), m, x, y, z, rx);
  /* 옆판: 옆에서 본 옛 기계의 윤곽 */
  const prof = new T.Shape(); [[-0.24, 0], [0.24, 0], [0.24, 0.66], [0.33, 0.72], [0.335, 0.79], [0.235, 0.885], [0.235, 1.37], [0.285, 1.42], [0.285, 1.6]].forEach(([z, y], i) => i ? prof.lineTo(z, y) : prof.moveTo(z, y));
  prof.quadraticCurveTo(0.28, 1.73, 0.15, 1.74); prof.lineTo(-0.24, 1.74); prof.closePath();
  for (const s of [-1, 1]) add(new T.ExtrudeGeometry(prof, { depth: 0.03, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 8 }), mats.body, s > 0 ? 0.292 : -0.262, 0, 0, 0, -PI / 2, 0);
  /* ExtrudeGeometry 는 xy 평면의 윤곽을 z 로 뽑는다 → −90° 돌려 윤곽의 x 가 앞(+z)을 보게 한다 */
  const in2 = 0.524;
  box(in2, 0.66, 0.44, mats.body, 0, 0.33, 0.005); box(in2, 0.1, 0.5, mats.wood, 0, 0.05, 0.0);
  box(in2, 0.07, 0.56, mats.body, 0, 0.755, 0.04);                                                              // 조작대 밑
  add(new T.BoxGeometry(in2, 0.012, 0.142), mats.dark, 0, 0.835, 0.283, 0.76);                                  // 비스듬한 조작대
  box(in2, 0.02, 0.34, mats.dark, 0, 0.885, 0.05); box(in2, 0.5, 0.01, mats.dark, 0, 1.13, -0.235);              // 속: 바닥과 뒤
  box(in2, 0.35, 0.5, mats.body, 0, 1.555, 0.02);                                                               // 머리
  for (const y of [0.888, 1.368]) box(in2, 0.012, 0.018, mats.chrome, 0, y, FACE + 0.008);
  for (const s of [-1, 1]) { box(0.012, 0.48, 0.018, mats.chrome, s * 0.256, 1.13, FACE + 0.008); box(0.02, 0.62, 0.012, mats.brass, s * 0.24, 0.36, 0.229); }
  /* 릴 창 테두리 */
  for (const s of [-1, 1]) { box(2 * HW + 0.028, 0.014, 0.026, mats.chrome, 0, WY + s * (HH + 0.007), FACE + 0.004); box(0.014, 2 * HH + 0.028, 0.026, mats.chrome, s * (HW + 0.007), WY, FACE + 0.004); }
  /* 동전 받이 */
  box(0.34, 0.012, 0.13, mats.chrome, 0, 0.565, 0.285); box(0.34, 0.05, 0.01, mats.chrome, 0, 0.588, 0.35); for (const s of [-1, 1]) box(0.01, 0.05, 0.13, mats.chrome, s * 0.17, 0.588, 0.285);
  box(0.12, 0.05, 0.012, mats.chrome, 0, 0.655, 0.235); box(0.1, 0.034, 0.014, mats.dark, 0, 0.653, 0.236);
  /* 레버 축: 쓰는 기계는 앞에서 볼 때 공이 옆판 모서리에 안 가리게 조금 더 나와 있다 */
  const lx = live ? 0.38 : 0.352, hub = lx - 0.302;
  add(new T.CylinderGeometry(0.045, 0.05, hub, 24), mats.chrome, 0.295 + hub / 2, 0.98, 0.04, 0, 0, PI / 2);
  for (const [m, list] of bins) {
    let n = 0; for (const x of list) n += x.attributes.position.count;
    const p = new Float32Array(n * 3), no = new Float32Array(n * 3); let o = 0;
    for (const x of list) { p.set(x.attributes.position.array, o); no.set(x.attributes.normal.array, o); o += x.attributes.position.array.length; x.dispose(); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(p, 3)); geo.setAttribute('normal', new T.BufferAttribute(no, 3));
    const mesh = new T.Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  }
  const plane = (geo, m, x, y, z, rx) => { const k = new T.Mesh(geo, m); k.position.set(x, y, z); k.rotation.x = rx || 0; g.add(k); return k; };
  const glow = (map, k, r) => S(0xffffff, r, { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: k });
  /* 앞판(창이 뚫린 검은 유리) */
  mats.face = mats.face || glow(faceTex(), 0.4, 0.22);
  const sh = new T.Shape(); sh.moveTo(-PW / 2, PY0); sh.lineTo(PW / 2, PY0); sh.lineTo(PW / 2, PY1); sh.lineTo(-PW / 2, PY1); sh.closePath();
  const ho = new T.Path(); ho.moveTo(-HW, WY - HH); ho.lineTo(-HW, WY + HH); ho.lineTo(HW, WY + HH); ho.lineTo(HW, WY - HH); ho.closePath(); sh.holes.push(ho);
  const fg = new T.ShapeGeometry(sh), fp = fg.attributes.position, fu = fg.attributes.uv; for (let i = 0; i < fp.count; i++) fu.setXY(i, fp.getX(i) / PW + 0.5, (fp.getY(i) - PY0) / (PY1 - PY0));
  plane(fg, mats.face, 0, 0, FACE).receiveShadow = true;
  mats.belly = mats.belly || glow(bellyTex(), 0.35, 0.3); plane(new T.PlaneGeometry(0.44, 0.4), mats.belly, 0, 0.32, 0.2275);
  /* 간판: 위가 둥근 유리 + 전구 */
  const top = new T.Shape(); top.moveTo(-0.245, 0); top.lineTo(0.245, 0); top.lineTo(0.245, 0.17); top.quadraticCurveTo(0, 0.31, -0.245, 0.17); top.closePath();
  const tg = new T.ShapeGeometry(top, 24), tp = tg.attributes.position, tu = tg.attributes.uv; for (let i = 0; i < tp.count; i++) tu.setXY(i, tp.getX(i) / 0.49 + 0.5, tp.getY(i) / 0.276);
  const sign = plane(tg, Object.assign(glow(signTex(name), 0.5, 0.5), { color: new T.Color(0xa0a0a0).convertSRGBToLinear() }), 0, 1.44, 0.296);
  const back = new T.Mesh(new T.ExtrudeGeometry(top, { depth: 0.03, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 24 }), mats.brass); back.position.set(0, 1.44, 0.258); back.castShadow = true; g.add(back);
  const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push([lerp(-0.245, 0.245, t), 1.44 + 0.17 + 2 * t * (1 - t) * 0.14]); }
  for (let i = 1; i < 5; i++) for (const s of [-1, 1]) pts.push([s * 0.245, 1.44 + 0.17 - i * 0.042]); pts.sort((a, b) => Math.atan2(a[0], a[1] - 1.5) - Math.atan2(b[0], b[1] - 1.5));
  const bm = new T.InstancedMesh(new T.SphereGeometry(0.0085, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff }), pts.length), col = new T.Color(2, 1.5, 0.7);
  pts.forEach(([x, y], i) => { bm.setMatrixAt(i, M.makeTranslation(x, y, 0.302)); bm.setColorAt(i, col); }); g.add(bm);
  /* 릴 */
  const rg = new T.BufferGeometry(), P = [], No = [], U = [], I = [], seg = 80;
  for (let i = 0; i <= seg; i++) { const a = i / seg * TAU, s = Math.sin(a), c = Math.cos(a); for (const x of [-RW / 2, RW / 2]) { P.push(x, RAD * s, RAD * c); No.push(0, s, c); U.push(x < 0 ? 0 : 1, i / seg); } if (i < seg) { const k = i * 2; I.push(k, k + 1, k + 3, k, k + 3, k + 2); } }
  rg.setAttribute('position', new T.Float32BufferAttribute(P, 3)); rg.setAttribute('normal', new T.Float32BufferAttribute(No, 3)); rg.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); rg.setIndex(I);
  let still = [4, 9, 14]; if (live) do still = [pick(), pick(), pick()]; while (evaluate(still).mult);                       // 처음에 맞은 줄로 서 있으면 왜 안 주나 싶다
  for (let r = 0; r < 3; r++) {
    const tx = mats['r' + r] || (mats['r' + r] = reelTex(STRIP[r])), m = S(0xffffff, 0.55, { map: tx[0], emissive: 0xffffff, emissiveMap: tx[0], emissiveIntensity: 0.3, envMapIntensity: 0.4 });
    const k = new T.Mesh(rg, m); k.position.set((r - 1) * (RW + GAP), WY, FACE - 0.012 - RAD); g.add(k);
    const stop = still[r]; k.rotation.x = (stop + 0.5) * STEP; k.receiveShadow = true;
    if (live) reels.push({ mesh: k, m, tx, th: k.rotation.x, v: 0, mode: 'idle', stop, blur: false });
  }
  /* 창 안쪽 위아래 그늘: 둥근 릴이 창틀 뒤로 넘어가 보이게 */
  const shade = mats.shade || (mats.shade = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: tex(8, 128, (c, cw, ch) => { const q = c.createLinearGradient(0, 0, 0, ch); q.addColorStop(0, 'rgba(10,4,2,.85)'); q.addColorStop(0.2, 'rgba(10,4,2,.12)'); q.addColorStop(0.5, 'rgba(10,4,2,0)'); q.addColorStop(0.8, 'rgba(10,4,2,.12)'); q.addColorStop(1, 'rgba(10,4,2,.85)'); c.fillStyle = q; c.fillRect(0, 0, cw, ch); }) }));
  plane(new T.PlaneGeometry(2 * HW, 2 * HH), shade, 0, WY, FACE - 0.006);
  /* 레버 */
  const lv = new T.Group(); lv.position.set(lx, 0.98, 0.04); g.add(lv);
  const rod = new T.Mesh(new T.CylinderGeometry(0.0085, 0.011, 0.34, 14).translate(0, 0.17, 0), mats.chrome), ball = new T.Mesh(new T.SphereGeometry(0.034, 24, 18), S(0xb3121a, 0.18, { envMapIntensity: 1.6 }));
  ball.position.y = 0.36; rod.castShadow = ball.castShadow = true; lv.add(rod, ball); lv.rotation.x = -0.12;
  /* 표시창과 단추 */
  const ledCv = document.createElement('canvas'); ledCv.width = 512; ledCv.height = 72; const lt = new T.CanvasTexture(ledCv); lt.encoding = T.sRGBEncoding;
  const lp = plane(new T.PlaneGeometry(0.4, 0.056), new T.MeshBasicMaterial({ map: lt }), 0, 0.962, FACE + 0.002); lp.name = 'led';
  drawLed(ledCv, lt, 0, 0);
  const deck = (x, sx, sz, text, c, m0) => {
    const map = tex(Math.round(128 * sx / sz), 128, (c2, cw, ch) => { c2.fillStyle = c; c2.fillRect(0, 0, cw, ch); const q = c2.createRadialGradient(cw / 2, 50, 8, cw / 2, 64, cw * 0.7); q.addColorStop(0, 'rgba(255,255,255,.14)'); q.addColorStop(1, 'rgba(0,0,0,.3)'); c2.fillStyle = q; c2.fillRect(0, 0, cw, ch); c2.fillStyle = '#fff'; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.font = '800 ' + m0 + 'px "Apple SD Gothic Neo", sans-serif'; c2.fillText(text, cw / 2, 68); });
    const sideM = S(0x222222, 0.4), topM = Object.assign(glow(map, 0.4, 0.6), { color: new T.Color(0x6a6a6a).convertSRGBToLinear(), envMapIntensity: 0.3 }), k = new T.Mesh(new T.BoxGeometry(sx, 0.014, sz), [sideM, sideM, topM, sideM, sideM, sideM]);
    k.position.set(x, 0.845, 0.29); k.rotation.x = 0.76; k.castShadow = true; g.add(k); return k;
  };
  const bs = BETS.map((b, i) => deck(-0.2 + i * 0.075, 0.056, 0.05, String(b), '#3a4c8f', 60)), sb = deck(0.165, 0.13, 0.066, '돌리기', '#c3202a', 66);
  if (!live) return;
  root = g; lever = lv; lever.pull = 0; spinBtn = sb; led = ledCv; ledTex = lt; bulbs.mesh = bm; bulbs.n = pts.length; bulbs.sign = sign.material;
  /* 레버는 화면에서 가늘다: 손가락이 살짝 빗나가도 잡히게 보이지 않는 큰 상자를 씌운다 */
  const grab = new T.Mesh(new T.BoxGeometry(0.15, 0.5, 0.16).translate(0.02, 0.22, 0), new T.MeshBasicMaterial({ visible: false })); lv.add(grab);
  hits.push({ m: grab, f: () => go('lever') }, { m: sb, f: () => go('button') }); bs.forEach((k, i) => hits.push({ m: k, f: () => setBet(BETS[i]) }));
  /* 당첨 줄 */
  const lineC = [0xff4a4a, 0x55a8ff, 0xffc83a, 0x6fe06f, 0xe67cf0], pitch = RW + GAP;
  LINES.forEach((L, i) => {
    const a = V(-HW + 0.002, WY + (L[0] + (L[0] - L[1]) * 0.5) * 0.066, 0), b = V(HW - 0.002, WY + (L[2] + (L[2] - L[1]) * 0.5) * 0.066, 0), pt = [a, ...L.map((row, r) => V((r - 1) * pitch, WY + row * 0.066, 0)), b], grp = new T.Group();
    const m = new T.MeshBasicMaterial({ color: new T.Color(lineC[i]).convertSRGBToLinear(), transparent: true, depthWrite: false, toneMapped: false }), rim = new T.MeshBasicMaterial({ color: new T.Color(0x1a0a06).convertSRGBToLinear(), transparent: true, opacity: 0.6, depthWrite: false });
    for (let k = 0; k < 4; k++) { const d = pt[k + 1].clone().sub(pt[k]); for (const [wd, mt, z, o] of [[0.0125, rim, 0.0045, 0], [0.0075, m, 0.003, 1]]) { const s = new T.Mesh(new T.PlaneGeometry(d.length() + wd * 0.5, wd), mt); s.position.copy(pt[k]).addScaledVector(d, 0.5); s.position.z = FACE - z; s.rotation.z = Math.atan2(d.y, d.x); s.renderOrder = 2 + o; grp.add(s); } }
    grp.visible = false; g.add(grp); lineMs.push(grp);
  });
  /* 동전 */
  coinMesh = new T.InstancedMesh(new T.CylinderGeometry(0.0135, 0.0135, 0.0024, 22), S(0xf0c04a, 0.34, { metalness: 0.75, envMapIntensity: 1.6, emissive: 0x6b4308, emissiveIntensity: 0.18 }), COINS); coinMesh.count = 0; coinMesh.castShadow = true; coinMesh.frustumCulled = false; g.add(coinMesh);
}
function drawLed(cv, t, win, b) {
  const g = cv.getContext('2d'); g.fillStyle = '#120403'; g.fillRect(0, 0, 512, 72); g.textBaseline = 'middle'; g.font = '700 26px Georgia, "Apple SD Gothic Neo", serif'; g.fillStyle = '#b9853a'; g.textAlign = 'left'; g.fillText('당첨', 14, 38); g.fillText('베팅', 306, 38);
  g.font = '700 46px "Courier New", ui-monospace, monospace'; g.fillStyle = '#ff5a34'; g.textAlign = 'right'; g.fillText(String(win), 290, 39); g.fillText(String(b), 502, 39); t.needsUpdate = true;
}

/* ───────────── 움직임 ───────────── */
const OM = 10.5;                                                 // 도는 빠르기(rad/s)
let party = 0, chase = 0, blinkT = 0, won = [], shown = 0, target = 0, stopWait = null;
function startReels(stops) { reels.forEach((r, i) => { r.mode = 'spin'; r.v = 0; r.stop = stops[i]; r.t = 0; r.at = [820, 1270, 1720][i]; }); return new Promise(res => { stopWait = res; }); }
function brake(r) {                                               // 뽑아 둔 칸에 딱 서도록 줄이는 거리를 맞춘다
  const goal = (r.stop + 0.5) * STEP; let d = (goal - r.th) % TAU; while (d < 2.4 * STEP) d += TAU;
  /* 아직 먼 칸이면 번져 도는 사이에 칸 수만큼 띠를 건너뛴다: 릴마다 정해진 때에, 언제나 왼쪽부터 차례대로 선다 */
  const k = Math.max(0, Math.ceil(d / STEP - 3.4)); r.th += k * STEP; d -= k * STEP;
  r.mode = 'brake'; r.from = r.th; r.d = d; r.t = 0; r.T = 2 * d / OM * 1000;
}
/* '바로 멈추기': 아직 도는 릴을 왼쪽부터 조금씩 사이를 두고 세운다 */
function stopNow() { let k = 0; for (const r of reels) if (r.mode === 'spin') r.at = Math.min(r.at, r.t + 120 * k++); Sfx.cut('slotReel', 0.12); }
function stepReels(dt) {
  let busy = false;
  for (const r of reels) {
    if (r.mode === 'idle') continue;
    r.t += dt; const s = dt / 1000;
    if (r.mode === 'spin') { r.v = Math.min(OM, r.v + 60 * s); r.th += r.v * s; if (r.t >= r.at && r.v >= OM) brake(r); }
    else if (r.mode === 'brake') {
      const u = Math.min(1, r.t / r.T); r.th = r.from + r.d * (2 * u - u * u); r.v = OM * (1 - u);
      if (u >= 1) { r.mode = 'bounce'; r.t = 0; r.base = (r.stop + 0.5) * STEP; Sfx.play('slotStop', { pos: w((reels.indexOf(r) - 1) * 0.11, WY, FACE) }); }
    } else { const u = r.t / 170; r.v = 0; r.th = r.base + 0.035 * Math.sin(u * PI * 2) * Math.exp(-u * 2.6) * (P3D.reduced ? 0 : 1); if (u >= 1) { r.th = r.base; r.mode = 'idle'; } }
    r.th = r.mode === 'brake' ? r.th : r.th % TAU; r.mesh.rotation.x = r.th;
    const bl = r.v > OM * 0.62; if (bl !== r.blur) { r.blur = bl; r.m.map = r.m.emissiveMap = r.tx[bl ? 1 : 0]; }
    if (r.mode !== 'idle') busy = true;
  }
  if (!busy && stopWait) { const f = stopWait; stopWait = null; f(); }
}
const cm = new T.Matrix4(), cq = new T.Quaternion(), ce = new T.Euler(), cp = new T.Vector3(), c1 = new T.Vector3(1, 1, 1), bc = new T.Color();
/* 동전이 구멍에서 떨어져 받이에 쌓인다. 지난 판의 동전은 받이에 그대로 있고, 너무 많으면 밑에 깔린 것부터 없앤다(남은 것은 그만큼 내려앉는다) */
const heap = k => 0.573 + 0.034 * (1 - Math.exp(-k / 70));        // k 번째 동전의 높이: 쌓일수록 촘촘해져 받이 테두리를 넘지 않는다
let rolling = false;                                              // 아직 움직이는 동전이 있다
function drop(n) {
  if (coins.length > KEEP) { coins.splice(0, coins.length - KEEP); coins.forEach((c, k) => { c.to = heap(k) + c.r; }); }
  n = Math.min(n, COINS - coins.length); const gap = clamp(2400 / n, 24, 62); rolling = true;
  for (let i = 0; i < n; i++) { const k = coins.length, r = Math.random() * 0.002, y = heap(k) + r; coins.push({ t: -i * gap, x: (Math.random() - 0.5) * 0.29, z: 0.235 + Math.random() * 0.1, y, to: y, r, a: Math.random() * TAU, tilt: (Math.random() - 0.5) * 0.5 * Math.min(1, k / 14), snd: false }); }
}
function stepCoins(dt) {
  if (!coins.length) { if (coinMesh.count) coinMesh.count = 0; return; }
  if (!rolling) return;
  let n = 0; rolling = false;
  for (const c of coins) {
    c.t += dt; if (c.t < 230) rolling = true; if (c.t < 0) continue;
    if (Math.abs(c.to - c.y) > 1e-4) { c.y += (c.to - c.y) * (1 - Math.exp(-dt / 160)); rolling = true; }
    const u = Math.min(1, c.t / 230);
    if (u >= 1 && !c.snd) { c.snd = true; Sfx.play('coin', { pos: w(c.x, 0.58, 0.28) }); }
    coinMesh.setMatrixAt(n++, cm.compose(cp.set(c.x * u, lerp(0.65, c.y, u * u), lerp(0.24, c.z, u)), cq.setFromEuler(ce.set((1 - u) * 9 + c.tilt, c.a, c.tilt)), c1));
  }
  coinMesh.count = n; coinMesh.instanceMatrix.needsUpdate = true;
}
function stepLights(dt) {
  party = Math.max(0, party - dt); chase += dt * (P3D.reduced ? 0 : party > 0 ? 0.014 : 0.0035);
  for (let i = 0; i < bulbs.n; i++) { const on = P3D.reduced ? 0.75 : party > 0 ? ((i + Math.floor(chase)) % 2 ? 1 : 0.12) : 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.cos((i - chase) * TAU / 6), 3); bulbs.mesh.setColorAt(i, bc.setRGB(2.3 * on + 0.12, 1.65 * on + 0.07, 0.75 * on + 0.03)); }
  bulbs.mesh.instanceColor.needsUpdate = true;
  blinkT += dt; lineMs.forEach((m, i) => { m.visible = won.length > 0 && won.indexOf(i) >= 0 && (P3D.reduced || (won.length > 1 && blinkT > 1200 ? won[Math.floor(blinkT / 620) % won.length] === i : blinkT % 420 < 300)); });
  if (shown !== target) { shown = target > shown ? Math.min(target, shown + Math.max(1, Math.ceil(target / 45))) : target; drawLed(led, ledTex, shown, bet); }
}
let held = 0;
function frame(dt) {
  if (Lounge.here !== 'slots') return;
  const d = Math.min(dt, 60) / Math.max(P3D.speed, 0.02);
  for (let k = 0, n = Math.min(40, Math.ceil(d / 40)); k < n; k++) stepReels(d / n);
  stepCoins(d); stepLights(dt);
  if (!held && lever.pull > 0 && !lever.busy) lever.pull = Math.max(0, lever.pull - dt / 260);
  lever.rotation.x = -0.12 + 1.35 * lever.pull;
}

/* ───────────── 한 판 ───────────── */
let bet = 100, spins = 0, net = 0, rigged = null, ready = false, table;      // ready: 돌리기를 기다리는 중(칩을 더 받을지 묻는 동안에는 기계의 단추와 레버가 듣지 않는다)
const afford = v => me().chips >= v;
const showBet = () => { target = shown = 0; drawLed(led, ledTex, 0, bet); hud(bet); fillTable(); };
function setBet(v) { if (!ready || !afford(v)) return; bet = v; Sfx.play('chipClick', { pos: w(0, 0.84, 0.3) }); won = []; note('한 줄 ' + fmt(v / 5)); showBet(); buttons(list()); }      // 지난 판의 결과는 치운다
function list() {
  return BETS.map((v, i) => ({ t: fmt(v), off: !afford(v), on: v === bet, cls: 'chip bet', key: String(i + 1), go: () => setBet(v) })).concat([
    { t: '배당표', cls: 'chip side', key: 'T', go: () => showTable(true) },
    { t: '돌리기', sub: fmt(bet) + ' 베팅', cls: 'next most', key: 'Enter', enter: true, go: () => go('button') }]);
}
function go(how) { if (!ready || !Lounge.seated) return; showTable(false); Lounge.pick(how); }
async function pullLever() {
  const p0 = lever.pull; lever.busy = true; Sfx.play('slotLever', { pos: w(0.35, 1.1, 0.1) });
  await P3D.animate(Math.max(60, 230 * (1 - p0)), s => { lever.pull = lerp(p0, 1, s); }); lever.busy = false;
}
/* 옆을 본 채 레버를 당겨도 도는 릴이 보이게 시선을 가운데로 */
function front() { const l = Lounge.look; if (l) P3D.animate(450, k => { Lounge.look = l * (1 - k); }); }
async function round(how) {
  Lounge.busy = true; const p = me(), b = bet; let win = 0;
  won = []; target = shown = 0; note(''); front();
  p.chips -= b; p.total += b; hud(); drawLed(led, ledTex, 0, b); spins++;
  const stops = rigged || [pick(), pick(), pick()]; rigged = null;
  if (how === 'lever') await pullLever(); else { Sfx.play('button', { pos: w(0.16, 0.84, 0.3) }); spinBtn.position.y -= 0.005; setTimeout(() => { spinBtn.position.y = 0.845; }, 130); }
  Sfx.play('slotReel', { pos: w(0, WY, FACE), ms: 1930 });
  buttons([{ t: '바로 멈추기', cls: 'next', key: 'Enter', enter: true, go: stopNow }]);
  await startReels(stops);
  const res = evaluate(stops); win = res.mult * b / 5;
  p.total -= b; p.chips += win; net += win - b; hud(b);
  if (win) {
    won = res.lines.map(l => l.i); blinkT = 0; target = win; party = win >= b * 5 ? 3200 : 900;
    const top = res.lines.reduce((a, l) => l.p > a.p ? l : a), what = NAME[top.s] + ' ' + (top.n === 3 ? '셋' : '둘') + (res.lines.length > 1 ? ' · ' + res.lines.length + '줄' : '');
    note((win > b ? '+' + fmt(win - b) : win < b ? '−' + fmt(b - win) : '본전') + ' · ' + what, win >= b ? 'up' : 'down');
    drop(Math.round(clamp(4 + 8 * Math.sqrt(win / b), 5, 90)));
    if (win >= b * 5) { Sfx.play('slotBell', { pos: w(0, 1.6, 0.2) }); shout(top.s === SEVEN && top.n === 3 ? '777 잭팟' : '당첨', fmt(win)); }
    if (win >= b * 10) Game.logLine('슬롯머신 ' + what + ' +' + fmt(win), 'win');
    buttons(list().map(x => Object.assign(x, { off: true }))); await sleep(win >= b * 5 ? 1100 : 350);
  } else note('−' + fmt(b), 'down');
  Lounge.busy = false; hud(b);
}

/* 크게 맞으면 기계의 간판이 알린다(이 자리에는 말할 사람이 없고, 말풍선은 간판과 릴을 가린다) */
let shoutT = 0;
const paint = (a, b) => { const t = bulbs.sign.map, c = t.image; signDraw(a, b)(c.getContext('2d'), c.width, c.height); t.needsUpdate = true; };
function shout(what, n) {
  paint(n, what); clearTimeout(shoutT); shoutT = setTimeout(() => paint('럭키 7', LINES5), 3200);
  document.getElementById('live').textContent = what + ' ' + n + '칩';
}

/* ───────────── 배당표 ───────────── */
function fillTable() {
  if (!table) return;
  table.firstChild.textContent = '배당표 · ' + fmt(bet) + '칩';
  table.querySelectorAll('b').forEach(b => { b.textContent = fmt(b.dataset.p * bet / 5); });
}
function showTable(on) {
  if (!table) {
    table = document.createElement('div'); table.id = 'slotPay'; table.hidden = true; table.setAttribute('role', 'dialog'); table.setAttribute('aria-label', '배당표');
    const icon = k => { const c = document.createElement('canvas'); c.width = 96; c.height = 72; sym(c.getContext('2d'), k, 48, 36, k === BAR ? 34 : 31); return c; };
    const h = document.createElement('h3'); const ul = document.createElement('ul');
    const row = (k, n, p) => { const li = document.createElement('li'), d = document.createElement('span'), b = document.createElement('b'); for (let i = 0; i < 3; i++) if (i < n) d.appendChild(icon(k)); else { const x = document.createElement('i'); x.textContent = '아무거나'; d.appendChild(x); } d.setAttribute('role', 'img'); d.setAttribute('aria-label', NAME[k] + ' ' + n + '개'); b.dataset.p = p; li.append(d, b); ul.appendChild(li); };
    PAY.forEach((p, k) => row(k, 3, p)); row(CHERRY, 2, TWO);
    const q = document.createElement('p'); q.textContent = '가로 3줄 · 대각선 2줄 · 환수율 96%';
    const x = document.createElement('button'); x.type = 'button'; x.className = 'btn'; x.textContent = '닫기'; x.onclick = () => showTable(false);
    table.append(h, ul, q, x); document.body.appendChild(table);
    addEventListener('keydown', e => { if (e.key === 'Escape' && !table.hidden) { showTable(false); e.stopPropagation(); } }, true);
    document.addEventListener('pointerdown', e => { if (!table.hidden && !table.contains(e.target) && !e.target.closest('#bjActs')) showTable(false); }, true);
    addEventListener('resize', () => setTimeout(() => { if (!table.hidden) { table.hidden = true; showTable(true); } }, 120));      // 연 채로 화면을 돌리면 자리를 다시 잡는다
  }
  const was = !table.hidden;
  if (on) {                                                     // 베팅 단추와 돌아가기 단추를 가리지 않게 그 위에. 낮은 화면(작은 폰·가로)에서는 넓게 펴고 닫기를 오른쪽 위에 두며, 그래도 안 들어가면 위쪽 단추를 비켜 왼쪽 끝에
    fillTable(); const s = table.style, x = table.querySelector('button'), a = document.getElementById('top').getBoundingClientRect().bottom, b = document.getElementById('hud').getBoundingClientRect().top, low = b - a < 330;
    x.style.cssText = low ? 'position:absolute;top:8px;right:12px;width:auto;min-height:36px;padding:4px 16px' : '';
    s.width = low ? Math.min(560, innerWidth - 24) + 'px' : ''; s.paddingBottom = low ? '4px' : ''; s.maxHeight = Math.round(low ? b - 14 : Math.max(240, b - a - 12)) + 'px'; table.hidden = false;
    const tight = low && table.offsetHeight > b - a - 4;
    s.top = Math.round(tight ? (b + 6) / 2 : (a + b) / 2) + 'px'; s.left = tight ? '212px' : ''; if (tight) s.width = '400px';
  }
  table.hidden = on ? was : true;                               // 단추를 한 번 더 누르면 닫힌다
  if (on && !was) table.querySelector('button').focus({ preventScroll: true });
}

/* ───────────── 자리 ───────────── */
const EY = 1.3, EYE = w(0, EY, 1.12);
function view(look) {
  /* 간판부터 동전 받이까지, 레버까지 한눈에: 조작부 위 빈 곳에 맞춰 선 거리와 화각을 정한다 */
  const W = innerWidth, H = innerHeight, top = document.getElementById('top').offsetHeight + 6, free = Math.max(160, H - top - document.getElementById('hud').offsetHeight - 8);
  const wide = W > H * 1.2 && free < 400, y0 = wide ? 0.925 : 0.6, y1 = wide ? 1.4 : 1.74, cw = 0.82,      // 가로로 든 폰은 낮다: 간판과 아랫배 대신 릴·표시창·레버만 크게(가까이 서면 레버가 옆판 뒤에 숨으니 멀리서 당겨 본다)
    F0 = H / 2 / Math.tan(29 * PI / 180), dist = wide ? 1.5 : clamp(F0 * Math.max(cw / W, (y1 - y0) / free), 0.72, 1.5);
  const F = Math.min(W / cw, free / (y1 - y0)) * dist, fov = clamp(2 * Math.atan(H / 2 / F) * 180 / PI, 20, 78), Fr = H / 2 / Math.tan(fov * PI / 360);
  const pitch = Math.atan2((y0 + y1) / 2 - EY, dist) - Math.atan((H / 2 - top - free / 2) / Fr);
  return { pos: w(wide ? 0.12 : 0.035, EY, FACE + dist), pitch, fov, key: look.toFixed(4) + '|' + [pitch, fov, dist].map(v => v.toFixed(3)).join() };
}
const rc = new T.Raycaster();
function hit(ray) { rc.ray.copy(ray); const h = rc.intersectObjects(hits.map(x => x.m), false)[0]; return h && hits.find(x => x.m === h.object); }
Lounge.add({
  id: 'slots', name: '슬롯머신', sub: '', yaw: PI, turn: 0.6,
  route: [V(1.15, 1.6, 2.1), EYE],
  light: { pos: w(0.12, 2.35, 1.25), target: w(0, 1.0, 0.1) },
  near(r) { const b = new T.Box3(V(AT2.x - 0.4, 0, 3.8), V(AT.x + 0.4, 1.75, 4.4)); return r.intersectsBox(b); },
  show() {},
  arrive() { spins = 0; net = 0; won = []; coins.length = 0; target = shown = 0; while (bet > 10 && !afford(bet)) bet = BETS[BETS.indexOf(bet) - 1]; drawLed(led, ledTex, 0, bet); hud(bet); },
  async enter() { await Counter.stow(); note(''); },
  async play() {
    if (!await Lounge.broke(BETS[0])) return 'leave';
    if (!afford(bet)) { while (bet > BETS[0] && !afford(bet)) bet = BETS[BETS.indexOf(bet) - 1]; showBet(); }
    hud(bet); ready = true; const v = await Lounge.wait(list()); ready = false;
    if (v === 'leave') return 'leave';
    await round(v);
  },
  async leave() { showTable(false); won = []; if (spins) Game.logLine('슬롯머신 ' + spins + '번 ' + (net > 0 ? '+' : net < 0 ? '−' : '±') + fmt(Math.abs(net)), net > 0 ? 'win' : 'me'); await Counter.unstow(); },
  gone() { coins.length = 0; coinMesh.count = 0; },
  view, frame, tall: list, get leaveText() { return Lounge.busy ? '' : '일어나는 중'; },
  tap(ray) { const h = hit(ray); if (h) h.f(); },
  /* 레버를 잡고 끌어내린다 */
  drag(d, e) {
    if (d.lever === undefined) { const h = ready && hit(View.ray(d.x0, d.y0)); d.lever = !!h && h.m.parent === lever; if (d.lever) held++; }
    if (!d.lever) return false;
    if (d.pull) return true;                                     // 한 번 당겼으면 더 끌어도 레버는 제 힘으로 돌아간다
    lever.pull = clamp((e.clientY - d.y0) / (innerHeight * 0.16), 0, 1); if (lever.pull > 0.8 && !d.pull) { d.pull = true; held = 0; go('lever'); }
    return true;
  },
  /* 끝까지 안 당겼어도 어느 만큼 당겨 놓으면 돌아간다 */
  drop(d, up) { if (!d.lever) return; held = 0; if (up && !d.pull && lever.pull > 0.25) { d.pull = true; go('lever'); } },
  init() { build(AT, '럭키 7', true); build(AT2, '체리 골드', false); },
});
window.Slots = { PAY, STRIP, LINES, eval: evaluate, _dbg: { rig: s => { rigged = s; }, reels, get state() { return { bet, spins, net, waiting: Lounge.waiting, busy: Lounge.busy, stops: reels.map(r => Math.round(r.th / STEP - 0.5 + N) % N), coins: coins.length }; }, get root() { return root; }, get lever() { return lever; }, pull: () => go('lever') } };
})();
