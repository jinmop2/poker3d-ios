/* cards.js — 카드 그림(절차적 텍스처)과 휘어지는 카드 객체.  전역: Cards
 *
 * 카드 객체 규약 (다른 모듈이 모두 이 규약에 기대므로 유지):
 *   card = Cards.make(cardId) → THREE.Mesh(Object3D), P3D.scene 에 붙어 있음, rotation.order = 'YXZ'
 *   로컬 +Z = 앞면(숫자 면), 로컬 -Z = 뒷면, 로컬 +Y = 카드 위쪽, 원점 = 카드 중심
 *     · 뒷면이 위로 가게 눕힘: rotation.x = +π/2      · 앞면이 위로: rotation.x = -π/2
 *     · rotation.y = 방향(heading)                    · P3D.tween 으로 x,y,z,rx,ry,s 를 움직인다
 *   card.userData.cardId
 *
 *   Cards.W, Cards.H, Cards.THICK, Cards.CORNER   카드 크기·두께·모서리 반지름(m)
 *   Cards.make(cardId[, {jumbo}]) / Cards.dispose(card)      만들기 / 장면에서 떼고 자원 해제
 *   Cards.setJumbo(card, on)         P3D.BOARD_SCALE / SHOW_SCALE 배로 놓인 카드(보드·깐 패)라는 표시. 그림은 손패와 같다
 *   Cards.dim(card, f)               밝기 0~1 (쇼다운에서 진 카드 어둡게), 1 이면 원래대로
 *   Cards.makeDeck() → deck          덱 뭉치(원점 = 52장 뭉치의 중심). deck.userData.setCount(n) 으로 두께 변경
 *                                    — 줄어들어도 바닥(로컬 y = -Cards.DECK_H/2)은 제자리, 윗면만 내려온다
 *   Cards.css(cardId) → {rank, suit, red}   HUD 표시용
 *
 * ── 휘기 ─────────────────────────────────────────────────────────────────────────
 *   Cards.setBend(card, bend|null)   bend = { ox, oy, nx, ny, angle, radius, up }      up = true 면 반대쪽(앞면 쪽, +Z)으로 휜다
 *     카드 로컬 평면 좌표(x: -W/2..W/2, y: -H/2..H/2)에서 점 o=(ox,oy) 를 지나고 단위 법선이 n=(nx,ny) 인 직선이 접는 선이다.
 *     평면 위의 점 p 에 대해 d = (p - o)·n 이라 하면
 *        d ≤ 0            : 그대로(펠트에 눌려 있는 쪽)
 *        0 < d ≤ R·A      : 반지름 R = radius 인 원통(축은 접는 선과 평행, 뒷면 쪽 = 로컬 -Z 에 있음)을 따라 θ = d / R 만큼 감긴다
 *        d > R·A          : θ = A = angle 에서 원통을 떠나 접선 방향으로 곧게 뻗는다
 *     결과 위치(카드 두께 중심면):  P = p - d·n + u·n - w·ẑ
 *        원통 구간  u = R sin θ,                      w = R (1 - cos θ)
 *        직선 구간  u = R sin A + (d - R·A) cos A,    w = R (1 - cos A) + (d - R·A) sin A
 *     앞면 법선 N = sin θ·n + cos θ·ẑ.  표면 위에서 d 가 늘어나는 방향 = cos θ·n - sin θ·ẑ (단위 벡터)이므로
 *     접는 선에 수직인 방향의 호 길이가 정확히 보존된다(그림이 늘어나지 않는 가전면 = developable).
 *     즉 뒷면이 위로 놓인 카드에서는 n 쪽 부분이 위로 들리고, 들린 부분의 앞면은 n 방향을 본다.
 *     angle 은 라디안(0 < A, 보통 ≤ 1.6, 최대 π), radius 는 m(작을수록 급하게 꺾임; 0.008 미만은 0.008 로 취급).
 *     null 또는 angle ≈ 0 이면 평평한 공유 지오메트리로 돌아간다(평평한 카드는 정점 100개 남짓, 드로콜 2개).
 *     휜 카드는 카드마다 21×29 격자(앞·뒤·옆면 약 1,450 정점)를 CPU 에서 다시 계산한다 — 법선도 함께 갱신되므로
 *     조명과 그림자가 휨을 따라간다.
 *   Cards.getBend(card) → bend|null                  현재 적용된 휨(복사본 아님, 읽기 전용)
 *   Cards.bendPoint(bend|null, x, y, outPos, outNrm) 평면 점 (x,y) 가 휜 뒤 놓이는 로컬 위치와 앞면 법선(Vector3 에 기록).
 *                                                    setBend 와 똑같은 식 — squeeze.js 가 "무엇이 눈에 드러났는지" 계산할 때 쓴다
 *   Cards.setDetail(card, on)        가까이 들여다볼 카드의 앞면을 고해상도 텍스처로 바꾼다(쪼기용, 카드가 없어질 때 함께 해제)
 *   Cards.setGlow(card, k)           앞면에 약한 자체 발광(0~1). 들춘 면이 등불을 등져도 읽을 수 있게(펠트·손에서 되비치는 빛 흉내)
 *   Cards.INDEX = [{x0,y0,x1,y1,rankY}, …]  두 귀퉁이 인덱스(숫자+무늬)의 잉크가 차지하는 로컬 사각형(왼쪽 위, 오른쪽 아래).
 *                                    rankY = 숫자와 무늬의 경계. 오른쪽 아래 것은 180° 돌아가 있으므로 y1 쪽이 무늬다
 *   Cards.drawFace(ctx, cardId, w, h) / Cards.drawBack(ctx, w, h)   2D 캔버스에 카드 그림을 그린다(텍스처·견본 시트용)
 *   Cards.stats() → {faceTextures, hiTextures, bentCards}          살아 있는 자원 수(점검용)
 *
 * 텍스처: 앞면은 그 카드의 앞면이 카메라 쪽으로 돌 때 처음 만든다(엎어 놓은 카드는 만들지 않음). 카드가 없어지면
 * 참조를 놓고, 쓰이지 않는 텍스처는 최근 것 MAX_IDLE 장만 남기고 해제한다. 뒷면 텍스처 한 장은 모두가 함께 쓴다.
 */
(function () {
'use strict';
const T = THREE, { scene, canvasTex } = P3D;
const { RANKS, SUITS } = Engine;
const W = 0.073, H = 0.102, THICK = 0.0006, CORNER = 0.0040;
const DW = 250, DH = 350;                     // 그림 설계 좌표(2.5 × 3.5 인치의 100배)
const PAPER = '#f8f4ea';
const small = Math.min(screen.width || 1280, screen.height || 760) * (devicePixelRatio || 1) < 900 || (navigator.deviceMemory && navigator.deviceMemory <= 2);
const STD = small ? [256, 512] : [512, 512];  // 2의 거듭제곱(WebGL1 밉맵). 가로·세로 밀도가 달라도 UV 가 펴 준다
const HI = small ? [512, 1024] : [1024, 1024];
const MAX_IDLE = 8;

/* ═════════════ 그림 ═════════════ */
const INK_BLACK = '#17130f', INK_RED = '#c3202a';
const C = { gold: '#ecbb2a', goldD: '#a8780d', red: '#c8242c', blue: '#20418f', black: '#1b1714', skin: '#f6dfc6', white: '#fdfaf1', steel: '#dfe5ea', green: '#2f7d3a' };
const FONT = 'Georgia, "Times New Roman", "Noto Serif", "DejaVu Serif", serif';

function suitShape(g, s, cx, cy, size, inverted) {
  g.save(); g.translate(cx, cy); if (inverted) g.rotate(Math.PI); g.scale(size, size);
  g.beginPath();
  if (s === 1) {                               // ♥
    g.moveTo(0, 0.5);
    g.bezierCurveTo(-0.1, 0.32, -0.5, 0.1, -0.5, -0.2); g.bezierCurveTo(-0.5, -0.4, -0.36, -0.5, -0.24, -0.5);
    g.bezierCurveTo(-0.12, -0.5, -0.03, -0.42, 0, -0.3); g.bezierCurveTo(0.03, -0.42, 0.12, -0.5, 0.24, -0.5);
    g.bezierCurveTo(0.36, -0.5, 0.5, -0.4, 0.5, -0.2); g.bezierCurveTo(0.5, 0.1, 0.1, 0.32, 0, 0.5);
  } else if (s === 2) {                        // ♦
    g.moveTo(0, -0.52);
    g.bezierCurveTo(0.1, -0.31, 0.26, -0.11, 0.4, 0); g.bezierCurveTo(0.26, 0.11, 0.1, 0.31, 0, 0.52);
    g.bezierCurveTo(-0.1, 0.31, -0.26, 0.11, -0.4, 0); g.bezierCurveTo(-0.26, -0.11, -0.1, -0.31, 0, -0.52);
  } else if (s === 0) {                        // ♠
    spadePath(g);
  } else {                                     // ♣ — 원 셋 + 줄기. 감는 방향이 섞이면 구멍이 나므로 따로따로 칠한다
    g.arc(0, -0.245, 0.235, 0, 7); g.fill();
    g.beginPath(); g.arc(-0.262, 0.09, 0.235, 0, 7); g.fill();
    g.beginPath(); g.arc(0.262, 0.09, 0.235, 0, 7); g.fill();
    g.beginPath(); g.arc(0, 0, 0.13, 0, 7); g.fill();
    g.beginPath(); g.moveTo(0.035, 0.05); g.bezierCurveTo(0.05, 0.36, 0.1, 0.46, 0.2, 0.5); g.lineTo(-0.2, 0.5);
    g.bezierCurveTo(-0.1, 0.46, -0.05, 0.36, -0.035, 0.05);
  }
  g.fill(); g.restore();
}
function spadePath(g) {
  g.moveTo(0, -0.5);
  g.bezierCurveTo(0.08, -0.33, 0.48, -0.12, 0.48, 0.14); g.bezierCurveTo(0.48, 0.3, 0.36, 0.38, 0.25, 0.38);
  g.bezierCurveTo(0.16, 0.38, 0.08, 0.33, 0.04, 0.24); g.bezierCurveTo(0.05, 0.38, 0.1, 0.46, 0.2, 0.5);
  g.lineTo(-0.2, 0.5);
  g.bezierCurveTo(-0.1, 0.46, -0.05, 0.38, -0.04, 0.24); g.bezierCurveTo(-0.08, 0.33, -0.16, 0.38, -0.25, 0.38);
  g.bezierCurveTo(-0.36, 0.38, -0.48, 0.3, -0.48, 0.14); g.bezierCurveTo(-0.48, -0.12, -0.08, -0.33, 0, -0.5);
  g.closePath();
}
/* 글꼴이 무엇이든 글자의 실제 잉크 상자를 재서 (cx, top) 기준 높이 hgt, 폭 maxW 이하로 맞춘다 */
function glyph(g, str, cx, top, hgt, maxW) {
  g.font = '700 100px ' + FONT; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const m = g.measureText(str);
  const l = m.actualBoundingBoxLeft || 0, r = m.actualBoundingBoxRight || m.width, a = m.actualBoundingBoxAscent || 70, d = m.actualBoundingBoxDescent || 0;
  const sy = hgt / (a + d), sx = Math.min(sy * 1.05, maxW / (l + r));
  g.save(); g.translate(cx, top); g.scale(sx, sy); g.fillText(str, (l - r) / 2, a); g.restore();
}
const IDX = { cx: 24, top: 12, h: 55, w: 38, suitY: 90, suit: 35 };
function drawIndex(g, r, s) {
  const str = RANKS[r];
  if (str === '10') { const k = IDX.w / 31; glyph(g, '1', IDX.cx - 9.5 * k, IDX.top, IDX.h, 10 * k); glyph(g, '0', IDX.cx + 6 * k, IDX.top, IDX.h, 19 * k); }
  else glyph(g, str, IDX.cx, IDX.top, IDX.h, IDX.w);
  suitShape(g, s, IDX.cx, IDX.suitY, IDX.suit);
}
const PIP_X = [125 - 51, 125, 125 + 51], PIP_T = 71, PIP_B = 279, PIP = 49;
const L = 0, M = 1, R_ = 2;
const PIPS = {                                 // [열, 세로 위치 0(위)~1(아래)]
  0: [[M, 0], [M, 1]],
  1: [[M, 0], [M, 0.5], [M, 1]],
  2: [[L, 0], [R_, 0], [L, 1], [R_, 1]],
  3: [[L, 0], [R_, 0], [M, 0.5], [L, 1], [R_, 1]],
  4: [[L, 0], [R_, 0], [L, 0.5], [R_, 0.5], [L, 1], [R_, 1]],
  5: [[L, 0], [R_, 0], [M, 0.25], [L, 0.5], [R_, 0.5], [L, 1], [R_, 1]],
  6: [[L, 0], [R_, 0], [M, 0.25], [L, 0.5], [R_, 0.5], [M, 0.75], [L, 1], [R_, 1]],
  7: [[L, 0], [R_, 0], [L, 1 / 3], [R_, 1 / 3], [M, 0.5], [L, 2 / 3], [R_, 2 / 3], [L, 1], [R_, 1]],
  8: [[L, 0], [R_, 0], [M, 1 / 6], [L, 1 / 3], [R_, 1 / 3], [L, 2 / 3], [R_, 2 / 3], [M, 5 / 6], [L, 1], [R_, 1]],
};

function drawAceOfSpades(g) {
  const cx = 125, cy = 170, S = 168;
  g.fillStyle = INK_BLACK; suitShape(g, 0, cx, cy, S);
  g.save(); g.translate(cx, cy); g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = C.white;
  g.save(); g.translate(0, -3); g.scale(S * 0.8, S * 0.8); g.beginPath(); spadePath(g); g.lineWidth = 2.2 / (S * 0.8); g.stroke(); g.restore();
  g.save(); g.translate(0, -8); g.scale(S * 0.4, S * 0.4); g.beginPath(); spadePath(g); g.lineWidth = 1.8 / (S * 0.4); g.stroke(); g.restore();
  /* 안쪽 덩굴 무늬와 별 */
  g.lineWidth = 1.5;
  for (const sx of [-1, 1]) {
    g.beginPath(); g.moveTo(sx * 22, 14); g.bezierCurveTo(sx * 46, 6, sx * 56, 30, sx * 40, 40); g.bezierCurveTo(sx * 30, 46, sx * 22, 36, sx * 30, 30); g.stroke();
    g.beginPath(); g.moveTo(sx * 9, -52); g.bezierCurveTo(sx * 20, -40, sx * 30, -24, sx * 44, -12); g.stroke();
    g.beginPath(); g.arc(sx * 37, 31, 2, 0, 7); g.fillStyle = C.white; g.fill();
  }
  g.fillStyle = C.white; g.beginPath();
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8 - Math.PI / 2, rr = i % 2 ? 3.2 : 9; g.lineTo(Math.cos(a) * rr, -10 + Math.sin(a) * rr); }
  g.closePath(); g.fill();
  /* 아래 월계수 가지 */
  g.fillStyle = INK_BLACK; g.strokeStyle = INK_BLACK; g.lineWidth = 1.3;
  for (const sx of [-1, 1]) {
    g.beginPath(); g.moveTo(sx * 30, 94); g.quadraticCurveTo(sx * 60, 92, sx * 78, 66); g.stroke();
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.6) / 6.4, x = sx * (30 + 48 * t + 6 * t * (1 - t)), y = 94 - 2 * t - 26 * t * t;
      for (const side of [-1, 1]) { g.save(); g.translate(x, y); g.rotate(sx * (-0.5 - t * 0.7) + side * sx * 0.75); g.beginPath(); g.ellipse(sx * 5.5, 0, 6, 2.1, 0, 0, 7); g.fill(); g.restore(); }
    }
  }
  g.beginPath(); g.arc(0, 100, 3, 0, 7); g.fill();
  g.restore();
}

/* 그림 카드(J/Q/K)의 위쪽 절반. 틀 안 좌표 (0..FW, 0..FH/2), 가운데 x = FW/2. 아래 절반은 180° 돌린 같은 그림 */
const FX = 46, FY = 33, FW = 158, FH = 284;
function drawCourtHalf(g, r, s) {
  const red = s === 1 || s === 2, main = red ? C.red : C.blue, alt = red ? C.blue : C.red;
  const hair = r === 11 ? (red ? '#8a4a1c' : '#3a2a20') : r === 10 ? (red ? '#e2ac2c' : '#5a3418') : (red ? '#d99a26' : '#6b4320');
  const dir = (s === 0 || s === 2) ? -1 : 1;   // 얼굴이 보는 쪽
  const cx = FW / 2, HH = FH / 2;
  const ln = C.black;
  g.lineJoin = 'round'; g.lineCap = 'round'; g.lineWidth = 1.1; g.strokeStyle = ln;
  const shape = (fill, fn, stroke) => { g.beginPath(); fn(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke !== false) g.stroke(); };

  /* 망토(바깥)와 옷(안) */
  shape(alt, () => { g.moveTo(-2, HH + 2); g.lineTo(-2, 112); g.bezierCurveTo(6, 96, 22, 86, 48, 82); g.lineTo(FW - 48, 82); g.bezierCurveTo(FW - 22, 86, FW - 6, 96, FW + 2, 112); g.lineTo(FW + 2, HH + 2); g.closePath(); });
  const robe = () => { g.moveTo(26, HH + 2); g.lineTo(40, 100); g.bezierCurveTo(48, 88, 62, 84, cx, 84); g.bezierCurveTo(FW - 62, 84, FW - 48, 88, FW - 40, 100); g.lineTo(FW - 26, HH + 2); g.closePath(); };
  shape(main, robe);
  g.save(); g.beginPath(); robe(); g.clip();
  g.strokeStyle = C.gold; g.lineWidth = 1.6;
  if (s === 0 || s === 1) { for (let i = -6; i < 12; i++) { g.beginPath(); g.moveTo(i * 14, HH + 4); g.lineTo(i * 14 + 60, HH - 62); g.stroke(); g.beginPath(); g.moveTo(i * 14 + 60, HH + 4); g.lineTo(i * 14, HH - 62); g.stroke(); } }
  else { g.fillStyle = C.gold; for (let y = 90; y < HH + 6; y += 11) for (let x = 30 + ((y / 11) | 0) % 2 * 5.5; x < FW - 28; x += 11) { g.beginPath(); g.moveTo(x, y - 3.2); g.lineTo(x + 2.6, y); g.lineTo(x, y + 3.2); g.lineTo(x - 2.6, y); g.fill(); } }
  g.restore(); g.strokeStyle = ln; g.lineWidth = 1.1;
  /* 망토 안깃(흰 털에 검은 점) */
  for (const sx of [-1, 1]) {
    const X = x => cx + sx * (x - cx);
    shape(C.white, () => { g.moveTo(X(48), 82); g.bezierCurveTo(X(40), 92, X(34), 110, X(22), HH + 2); g.lineTo(X(34), HH + 2); g.bezierCurveTo(X(42), 114, X(48), 98, X(58), 84); g.closePath(); });
    g.fillStyle = ln; for (let i = 0; i < 4; i++) { const t = i / 3.4; g.beginPath(); g.ellipse(X(47 - 17 * t), 92 + 44 * t, 1.1, 2.6, sx * 0.35, 0, 7); g.fill(); }
  }
  /* 가운데 금띠와 보석 */
  shape(C.gold, () => g.rect(cx - 9, 84, 18, HH - 82));
  for (let i = 0, y = 95; y < HH + 4; y += 13, i++) shape(i % 2 ? main : alt, () => { g.moveTo(cx, y - 4.5); g.lineTo(cx + 4, y); g.lineTo(cx, y + 4.5); g.lineTo(cx - 4, y); g.closePath(); });

  /* 여왕의 베일 — 머리카락보다 뒤 */
  if (r === 10) shape(alt, () => { g.moveTo(cx - 17, 30); g.bezierCurveTo(cx - 40, 40, cx - 36, 72, cx - 42, 96); g.lineTo(cx - 24, 90); g.lineTo(cx + 24, 90); g.lineTo(cx + 42, 96); g.bezierCurveTo(cx + 36, 72, cx + 40, 40, cx + 17, 30); g.closePath(); });

  /* 머리카락 */
  for (const sx of [-1, 1]) {
    const X = x => cx + sx * x;
    if (r === 11) shape(hair, () => { g.moveTo(X(10), 34); g.bezierCurveTo(X(24), 38, X(25), 58, X(21), 68); g.bezierCurveTo(X(30), 70, X(30), 84, X(19), 82); g.bezierCurveTo(X(14), 80, X(14), 74, X(10), 72); g.closePath(); });
    else if (r === 10) shape(hair, () => { g.moveTo(X(8), 33); g.bezierCurveTo(X(26), 36, X(24), 56, X(27), 68); g.bezierCurveTo(X(30), 80, X(24), 90, X(30), 98); g.bezierCurveTo(X(20), 100, X(14), 92, X(13), 82); g.lineTo(X(9), 70); g.closePath(); });
    else shape(hair, () => { g.moveTo(X(9), 34); g.bezierCurveTo(X(24), 38, X(22), 56, X(24), 64); g.bezierCurveTo(X(32), 66, X(33), 78, X(22), 77); g.bezierCurveTo(X(15), 76, X(13), 70, X(10), 70); g.closePath(); });
  }
  /* 목과 깃 */
  shape(C.skin, () => g.rect(cx - 7, 66, 14, 20));
  if (r === 11) {
    shape(C.white, () => { g.moveTo(cx - 30, 84); g.quadraticCurveTo(cx, 108, cx + 30, 84); g.lineTo(cx + 22, 76); g.quadraticCurveTo(cx, 92, cx - 22, 76); g.closePath(); });
    g.fillStyle = ln; for (let i = -2; i <= 2; i++) { g.beginPath(); g.ellipse(cx + i * 9.5, 92 - Math.abs(i) * 3.4, 1.1, 2.5, -i * 0.25, 0, 7); g.fill(); }
  } else if (r === 10) {
    shape(C.skin, () => { g.moveTo(cx - 20, 86); g.lineTo(cx, 104); g.lineTo(cx + 20, 86); g.lineTo(cx + 7, 80); g.lineTo(cx - 7, 80); g.closePath(); });
    g.fillStyle = C.gold; for (let i = -3; i <= 3; i++) { g.beginPath(); g.arc(cx + i * 4.4, 85 + (9 - i * i) * 0.75, 2, 0, 7); g.fill(); g.stroke(); }
  } else {
    for (const sx of [-1, 1]) shape(C.white, () => { g.moveTo(cx, 80); g.lineTo(cx + sx * 20, 80); g.lineTo(cx + sx * 15, 97); g.closePath(); });
  }
  /* 얼굴 */
  shape(C.skin, () => g.ellipse(cx, 54, 14.5, 18.5, 0, 0, 7));
  if (r === 11) {                               // 수염
    shape(hair, () => { g.moveTo(cx - 14, 56); g.bezierCurveTo(cx - 15, 72, cx - 8, 84, cx, 86); g.bezierCurveTo(cx + 8, 84, cx + 15, 72, cx + 14, 56); g.bezierCurveTo(cx + 9, 64, cx + 5, 62, cx, 62); g.bezierCurveTo(cx - 5, 62, cx - 9, 64, cx - 14, 56); g.closePath(); });
    shape(null, () => { g.moveTo(cx, 78); g.lineTo(cx, 86); });
  }
  g.lineWidth = 1;
  for (const e of [-1, 1]) {                    // 눈·눈썹
    const ex = cx + e * 6 + dir * 1.2;
    shape(C.white, () => { g.moveTo(ex - 3.2, 50.5); g.quadraticCurveTo(ex, 47.6, ex + 3.2, 50.5); g.quadraticCurveTo(ex, 52.4, ex - 3.2, 50.5); });
    g.fillStyle = ln; g.beginPath(); g.arc(ex + dir * 0.8, 50.2, 1.25, 0, 7); g.fill();
    shape(null, () => { g.moveTo(ex - 3.8, 46.2); g.quadraticCurveTo(ex, 44.2, ex + 3.8, 46); });
  }
  shape(null, () => { g.moveTo(cx + dir * 0.8, 50); g.lineTo(cx + dir * 3.2, 59); g.lineTo(cx + dir * 0.2, 59.8); });
  if (r === 11) shape(hair, () => { g.moveTo(cx - 9, 63); g.quadraticCurveTo(cx - 4, 59.5, cx + dir * 0.6, 62.2); g.quadraticCurveTo(cx + 4, 59.5, cx + 9, 63); g.quadraticCurveTo(cx + 4, 64.5, cx + dir * 0.6, 63.5); g.quadraticCurveTo(cx - 4, 64.5, cx - 9, 63); });
  shape(C.red, () => { g.moveTo(cx - 3.4 + dir * 0.6, 65.6); g.quadraticCurveTo(cx + dir * 0.6, 64.3, cx + 3.4 + dir * 0.6, 65.6); g.quadraticCurveTo(cx + dir * 0.6, 68.2, cx - 3.4 + dir * 0.6, 65.6); }, false);
  g.lineWidth = 1.1;

  /* 왕관·모자 */
  if (r === 11) {
    shape(alt, () => { g.moveTo(cx - 17, 30); g.quadraticCurveTo(cx, 6, cx + 17, 30); g.closePath(); });
    shape(C.gold, () => { g.moveTo(cx - 19, 31); g.lineTo(cx - 23, 11); g.lineTo(cx - 12.5, 22); g.lineTo(cx - 7, 7); g.lineTo(cx, 20); g.lineTo(cx + 7, 7); g.lineTo(cx + 12.5, 22); g.lineTo(cx + 23, 11); g.lineTo(cx + 19, 31); g.closePath(); });
    for (const x of [-23, -7, 7, 23]) shape(C.white, () => g.arc(cx + x, x * x > 100 ? 10 : 6, 2.5, 0, 7));
    shape(C.gold, () => g.rect(cx - 20, 30, 40, 8));
    for (let i = -1; i <= 1; i++) shape(i ? main : alt, () => g.arc(cx + i * 11, 34, 2.4, 0, 7));
  } else if (r === 10) {
    shape(C.gold, () => { g.moveTo(cx - 18, 32); g.lineTo(cx - 19, 22); g.arc(cx - 12, 22, 7, Math.PI, 0); g.arc(cx, 19, 7, Math.PI, 0); g.arc(cx + 12, 22, 7, Math.PI, 0); g.lineTo(cx + 18, 32); g.closePath(); });
    for (const [x, y] of [[-12, 14], [0, 10.5], [12, 14]]) shape(C.white, () => g.arc(cx + x, y, 2.6, 0, 7));
    shape(C.gold, () => g.rect(cx - 19, 31, 38, 7));
    for (let i = -1; i <= 1; i++) shape(i ? alt : main, () => g.arc(cx + i * 10, 34.5, 2.2, 0, 7));
  } else {
    shape(C.white, () => { g.moveTo(cx - dir * 14, 26); g.bezierCurveTo(cx - dir * 26, 14, cx - dir * 40, 12, cx - dir * 50, 20); g.bezierCurveTo(cx - dir * 40, 20, cx - dir * 30, 26, cx - dir * 20, 34); g.closePath(); });
    shape(null, () => { g.moveTo(cx - dir * 17, 30); g.bezierCurveTo(cx - dir * 28, 20, cx - dir * 38, 17, cx - dir * 47, 20); });
    shape(main, () => { g.moveTo(cx - 24, 34); g.bezierCurveTo(cx - 26, 14, cx - 8, 12, cx, 12); g.bezierCurveTo(cx + 8, 12, cx + 26, 14, cx + 24, 34); g.closePath(); });
    shape(C.gold, () => { g.moveTo(cx - 26, 32); g.quadraticCurveTo(cx, 26, cx + 26, 32); g.lineTo(cx + 26, 39); g.quadraticCurveTo(cx, 33, cx - 26, 39); g.closePath(); });
    shape(alt, () => g.arc(cx, 33, 2.6, 0, 7));
  }

  /* 손에 든 것 — 오른쪽(큰 무늬는 왼쪽 위에 놓이므로) */
  const hx = FW - 24;
  if (r === 11) {                               // 칼
    shape(C.steel, () => { g.moveTo(hx, 5); g.lineTo(hx + 4.5, 15); g.lineTo(hx + 3.5, 94); g.lineTo(hx - 3.5, 94); g.lineTo(hx - 4.5, 15); g.closePath(); });
    shape(null, () => { g.moveTo(hx, 12); g.lineTo(hx, 92); });
    shape(C.gold, () => { g.moveTo(hx - 14, 92); g.lineTo(hx + 14, 92); g.lineTo(hx + 12, 99); g.lineTo(hx - 12, 99); g.closePath(); });
    shape(alt, () => g.rect(hx - 3, 99, 6, 20));
    shape(C.gold, () => g.arc(hx, 122, 4, 0, 7));
  } else if (r === 10) {                        // 꽃
    g.save(); g.strokeStyle = C.green; g.lineWidth = 2.2; g.beginPath(); g.moveTo(hx - 2, 126); g.quadraticCurveTo(hx + 6, 96, hx, 66); g.stroke(); g.restore();
    shape(C.green, () => { g.moveTo(hx + 3, 96); g.quadraticCurveTo(hx + 16, 88, hx + 18, 76); g.quadraticCurveTo(hx + 6, 80, hx + 3, 96); });
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4 - Math.PI / 2; shape(red ? C.red : C.white, () => g.arc(hx + Math.cos(a) * 7.5, 58 + Math.sin(a) * 7.5, 6, 0, 7)); }
    shape(C.gold, () => g.arc(hx, 58, 4.2, 0, 7));
  } else {                                      // 미늘창
    shape('#8a5a2b', () => g.rect(hx - 1.8, 26, 3.6, HH));
    shape(C.steel, () => { g.moveTo(hx, 4); g.lineTo(hx + 4.5, 22); g.lineTo(hx, 28); g.lineTo(hx - 4.5, 22); g.closePath(); });
    shape(C.steel, () => { g.moveTo(hx + 2, 28); g.quadraticCurveTo(hx + 20, 28, hx + 17, 50); g.quadraticCurveTo(hx + 10, 40, hx + 2, 42); g.closePath(); });
    shape(C.gold, () => g.rect(hx - 4, 42, 8, 5));
  }
  /* 손 */
  shape(C.skin, () => { g.ellipse(hx - 1, 109, 9.5, 7, 0, 0, 7); });
  for (let i = -1; i <= 1; i++) shape(null, () => { g.moveTo(hx - 8, 109 + i * 3.2); g.lineTo(hx + 1, 109 + i * 3.2); });
  /* 소맷부리 */
  shape(C.gold, () => { g.moveTo(hx - 13, 117); g.lineTo(hx + 9, 114); g.lineTo(hx + 11, 121); g.lineTo(hx - 11, 124); g.closePath(); });

  /* 틀 안 왼쪽 위의 큰 무늬 */
  g.fillStyle = red ? INK_RED : INK_BLACK; suitShape(g, s, 21, 25, 30);
}
function drawCourt(g, r, s) {
  g.save(); g.beginPath(); g.rect(FX, FY, FW, FH); g.clip();
  g.fillStyle = '#fbf3df'; g.fillRect(FX, FY, FW, FH);
  for (let k = 0; k < 2; k++) {
    g.save();
    if (k) { g.translate(FX + FW, FY + FH); g.rotate(Math.PI); } else g.translate(FX, FY);
    g.beginPath(); g.rect(-1, -1, FW + 2, FH / 2 + 1 + (k ? 0 : 1)); g.clip();      // 위 절반을 1 더 그려 이음매에 틈이 없게
    drawCourtHalf(g, r, s);
    g.restore();
  }
  g.restore();
  const red = s === 1 || s === 2;
  g.strokeStyle = red ? '#8a1a22' : '#1c2f6b'; g.lineWidth = 2; g.strokeRect(FX, FY, FW, FH);
  g.lineWidth = 0.8; g.strokeRect(FX + 3.2, FY + 3.2, FW - 6.4, FH - 6.4);
}

function drawFace(g, cardId, w, h) {
  const r = cardId % 13, s = (cardId / 13) | 0, ink = s === 1 || s === 2 ? INK_RED : INK_BLACK;
  g.save(); g.scale(w / DW, h / DH);
  g.fillStyle = PAPER; g.fillRect(0, 0, DW, DH);
  if (r >= 9 && r <= 11) drawCourt(g, r, s);
  g.fillStyle = ink;
  if (r === 12) { if (s === 0) drawAceOfSpades(g); else suitShape(g, s, 125, 175, 104); }
  else if (r < 9) for (const [col, t] of PIPS[r]) suitShape(g, s, PIP_X[col], PIP_T + (PIP_B - PIP_T) * t, PIP, t > 0.5);
  g.fillStyle = ink;
  drawIndex(g, r, s);
  g.translate(DW, DH); g.rotate(Math.PI); drawIndex(g, r, s);
  g.restore();
}

function drawBack(g, w, h) {
  const RED = '#9a1b22', DARK = '#7c1319', IV = '#f7f1e3';
  const rr = (x, y, ww, hh, rad) => { g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + ww, y, x + ww, y + hh, rad); g.arcTo(x + ww, y + hh, x, y + hh, rad); g.arcTo(x, y + hh, x, y, rad); g.arcTo(x, y, x + ww, y, rad); g.closePath(); };
  g.save(); g.scale(w / DW, h / DH);
  g.fillStyle = PAPER; g.fillRect(0, 0, DW, DH);
  rr(13, 13, DW - 26, DH - 26, 9); g.fillStyle = RED; g.fill();
  g.save(); g.clip();
  /* 마름모 격자 */
  g.strokeStyle = 'rgba(247,241,227,.55)'; g.lineWidth = 1.1;
  for (let i = -DH; i < DW + DH; i += 13) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + DH * 0.62, DH); g.stroke(); g.beginPath(); g.moveTo(i + DH * 0.62, 0); g.lineTo(i, DH); g.stroke(); }
  g.fillStyle = DARK;
  for (let j = 0; j * 10.48 < DH + 12; j++) for (let i = -1; i * 13 < DW + 13; i++) { const x = i * 13 + (j % 2 ? 6.5 : 0) + 4.6, y = j * 10.48 + 1.4; g.beginPath(); g.arc(x, y, 1.5, 0, 7); g.fill(); }
  g.restore();
  g.strokeStyle = IV; g.lineWidth = 2.4; rr(20, 20, DW - 40, DH - 40, 6); g.stroke();
  g.lineWidth = 0.9; rr(24.5, 24.5, DW - 49, DH - 49, 4); g.stroke();
  /* 가운데 메달 */
  const cx = DW / 2, cy = DH / 2;
  g.fillStyle = RED; g.beginPath(); g.ellipse(cx, cy, 52, 66, 0, 0, 7); g.fill();
  g.lineWidth = 2.4; g.stroke();
  g.lineWidth = 0.9; g.beginPath(); g.ellipse(cx, cy, 46.5, 60.5, 0, 0, 7); g.stroke();
  g.fillStyle = IV;
  for (let i = 0; i < 12; i++) { g.save(); g.translate(cx, cy); g.rotate(i * Math.PI / 6); g.beginPath(); g.moveTo(0, -6); g.bezierCurveTo(7, -18, 6, -32, 0, -42); g.bezierCurveTo(-6, -32, -7, -18, 0, -6); g.fill(); g.restore(); }
  g.fillStyle = RED; g.beginPath(); g.arc(cx, cy, 13, 0, 7); g.fill();
  g.strokeStyle = IV; g.lineWidth = 1.4; g.stroke();
  g.fillStyle = IV; g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, q = i % 2 ? 3.4 : 9; g.lineTo(cx + Math.sin(a) * q, cy - Math.cos(a) * q); } g.fill();
  /* 위·아래 장식과 네 귀 */
  for (const k of [0, 1]) {
    g.save(); g.translate(cx, cy); g.rotate(k * Math.PI);
    g.fillStyle = IV; suitShape(g, 0, 0, -104, 26);
    g.strokeStyle = IV; g.lineWidth = 1.3;
    for (const sx of [-1, 1]) {
      g.beginPath(); g.moveTo(sx * 14, -100); g.bezierCurveTo(sx * 34, -112, sx * 52, -92, sx * 40, -80); g.bezierCurveTo(sx * 33, -74, sx * 26, -82, sx * 32, -88); g.stroke();
      g.beginPath(); g.moveTo(sx * 12, -122); g.bezierCurveTo(sx * 30, -134, sx * 56, -128, sx * 70, -116); g.stroke();
      g.beginPath(); g.arc(sx * 84, -134, 7, 0, 7); g.stroke();
      g.beginPath(); g.arc(sx * 84, -134, 2.4, 0, 7); g.fill();
    }
    g.restore();
  }
  g.restore();
}

/* ═════════════ 텍스처 관리 ═════════════ */
let backTexture = null;
function getBackTex() { return backTexture || (backTexture = canvasTex(HI[0], HI[1], drawBack)); }
const faceCache = new Map();                    // cardId → { tex, refs, stamp }
let clock = 0, hiCount = 0;
function acquireFace(id) {
  let e = faceCache.get(id);
  if (!e) { e = { tex: canvasTex(STD[0], STD[1], (g, w, h) => drawFace(g, id, w, h)), refs: 0, stamp: 0 }; faceCache.set(id, e); }
  e.refs++; return e.tex;
}
function releaseFace(id) {
  const e = faceCache.get(id); if (!e) return;
  e.refs = Math.max(0, e.refs - 1); e.stamp = ++clock;
  const idle = []; faceCache.forEach((v, k) => { if (!v.refs) idle.push([v.stamp, k]); });
  if (idle.length > MAX_IDLE) { idle.sort((a, b) => a[0] - b[0]); for (let i = 0; i < idle.length - MAX_IDLE; i++) { faceCache.get(idle[i][1]).tex.dispose(); faceCache.delete(idle[i][1]); } }
}

/* ═════════════ 지오메트리 ═════════════
 * 둥근 모서리 사각형을 격자로 나눈다. 네 귀퉁이 칸(변 길이 = 모서리 반지름)만 부채꼴로 바꿔 둥글린다.
 * 정점: [앞면 N개][뒷면 N개][옆면 2M개(윤곽선마다 앞·뒤)].  그룹 0 = 앞면+옆면(앞면 재질), 그룹 1 = 뒷면. */
const EDGE_U = 0.5, EDGE_V = 0.012;             // 옆면이 찍어 올 앞면 텍스처의 흰 여백
function buildTopology(sx, sy, K) {
  const line = (half, n) => { const a = [-half, -half + CORNER]; for (let i = 1; i < n; i++) a.push(-half + CORNER + (2 * half - 2 * CORNER) * i / n); a.push(half - CORNER, half); return a; };
  const xs = line(W / 2, sx), ys = line(H / 2, sy), nx = xs.length - 1, ny = ys.length - 1;
  const pts = [], idMap = new Int32Array((nx + 1) * (ny + 1)).fill(-1);
  const id = (i, j) => idMap[j * (nx + 1) + i];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    if ((i === 0 || i === nx) && (j === 0 || j === ny)) continue;
    idMap[j * (nx + 1) + i] = pts.length / 2; pts.push(xs[i], ys[j]);
  }
  const tris = [], corners = [];
  /* 귀퉁이: [중심 i,j, 시작 격자점, 끝 격자점, 시작 각] — 반시계로 90° */
  const cdef = [[1, 1, id(0, 1), id(1, 0), Math.PI], [nx - 1, 1, id(nx - 1, 0), id(nx, 1), Math.PI * 1.5], [nx - 1, ny - 1, id(nx, ny - 1), id(nx - 1, ny), 0], [1, ny - 1, id(1, ny), id(0, ny - 1), Math.PI / 2]];
  for (const [ci, cj, a, b, a0] of cdef) {
    const c = id(ci, cj), ring = [a], nrm = [[Math.cos(a0), Math.sin(a0)]];
    for (let k = 1; k < K; k++) { const an = a0 + Math.PI / 2 * k / K; ring.push(pts.length / 2); nrm.push([Math.cos(an), Math.sin(an)]); pts.push(xs[ci] + Math.cos(an) * CORNER, ys[cj] + Math.sin(an) * CORNER); }
    ring.push(b); nrm.push([Math.cos(a0 + Math.PI / 2), Math.sin(a0 + Math.PI / 2)]);
    for (let k = 0; k < K; k++) tris.push(c, ring[k], ring[k + 1]);
    corners.push({ ring, nrm });
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if ((i === 0 || i === nx - 1) && (j === 0 || j === ny - 1)) continue;
    tris.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1));
  }
  /* 윤곽선(앞에서 보아 반시계): 아래변 → 오른쪽 아래 귀 → 오른변 → 오른쪽 위 귀 → 윗변 → 왼쪽 위 귀 → 왼변 → 왼쪽 아래 귀 */
  const out = [], outN = [];
  const push = (p, n) => { out.push(p); outN.push(n[0], n[1]); };
  const arc = c => { for (let k = 1; k < K; k++) push(corners[c].ring[k], corners[c].nrm[k]); };
  for (let i = 1; i <= nx - 1; i++) push(id(i, 0), [0, -1]); arc(1);
  for (let j = 1; j <= ny - 1; j++) push(id(nx, j), [1, 0]); arc(2);
  for (let i = nx - 1; i >= 1; i--) push(id(i, ny), [0, 1]); arc(3);
  for (let j = ny - 1; j >= 1; j--) push(id(0, j), [-1, 0]); arc(0);
  return { pts: new Float32Array(pts), tris, out, outN: new Float32Array(outN) };
}
function buildGeometry(topo) {
  const N = topo.pts.length / 2, M = topo.out.length, V = 2 * N + 2 * M;
  const pos = new Float32Array(V * 3), nrm = new Float32Array(V * 3), uv = new Float32Array(V * 2), idx = [];
  for (let i = 0; i < N; i++) {
    const x = topo.pts[i * 2], y = topo.pts[i * 2 + 1];
    uv[i * 2] = x / W + 0.5; uv[i * 2 + 1] = y / H + 0.5;
    uv[(N + i) * 2] = 0.5 - x / W; uv[(N + i) * 2 + 1] = y / H + 0.5;      // 뒷면은 뒤에서 보므로 좌우를 뒤집는다
  }
  for (let k = 0; k < 2 * M; k++) { uv[(2 * N + k) * 2] = EDGE_U; uv[(2 * N + k) * 2 + 1] = EDGE_V; }
  for (let t = 0; t < topo.tris.length; t += 3) idx.push(topo.tris[t], topo.tris[t + 1], topo.tris[t + 2]);
  for (let k = 0; k < M; k++) { const f0 = 2 * N + 2 * k, b0 = f0 + 1, k1 = (k + 1) % M, f1 = 2 * N + 2 * k1, b1 = f1 + 1; idx.push(f0, b0, b1, f0, b1, f1); }
  const frontCount = idx.length;
  for (let t = 0; t < topo.tris.length; t += 3) idx.push(N + topo.tris[t], N + topo.tris[t + 2], N + topo.tris[t + 1]);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new T.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.addGroup(0, frontCount, 0); geo.addGroup(frontCount, idx.length - frontCount, 1);
  return { geo, topo, pos, nrm, N, M, frame: new Float32Array(N * 3) };
}
/* 휨 식(머리말 참고). 평면 점 → 위치 P, 앞면 법선 N. q 에 [Px,Py,Pz, Nx,Ny,Nz] 를 쓴다 */
const q6 = new Float64Array(6);
function bendAt(b, x, y, q) {
  if (b) {
    const d = (x - b.ox) * b.nx + (y - b.oy) * b.ny;
    if (d > 0) {
      const Rr = Math.max(0.008, b.radius), A = Math.min(Math.PI, b.angle), arc = Rr * A;
      let th, u, w;
      if (d < arc) { th = d / Rr; u = Rr * Math.sin(th); w = Rr * (1 - Math.cos(th)); }
      else { th = A; const e = d - arc; u = Rr * Math.sin(A) + e * Math.cos(A); w = Rr * (1 - Math.cos(A)) + e * Math.sin(A); }
      const sn = Math.sin(th) * (b.up ? -1 : 1), cs = Math.cos(th);      // up: 앞면 쪽(+Z)으로 휜다(앞면이 위인 카드의 한쪽이 들린다)
      q[0] = x + (u - d) * b.nx; q[1] = y + (u - d) * b.ny; q[2] = b.up ? w : -w;
      q[3] = sn * b.nx; q[4] = sn * b.ny; q[5] = cs;
      return th;
    }
  }
  q[0] = x; q[1] = y; q[2] = 0; q[3] = 0; q[4] = 0; q[5] = 1;
  return 0;
}
function deform(G, b) {
  const { topo, pos, nrm, N, M } = G, pts = topo.pts, h = THICK / 2;
  for (let i = 0; i < N; i++) {
    bendAt(b, pts[i * 2], pts[i * 2 + 1], q6);
    const f = i * 3, k = (N + i) * 3;
    pos[f] = q6[0] + q6[3] * h; pos[f + 1] = q6[1] + q6[4] * h; pos[f + 2] = q6[2] + q6[5] * h;
    pos[k] = q6[0] - q6[3] * h; pos[k + 1] = q6[1] - q6[4] * h; pos[k + 2] = q6[2] - q6[5] * h;
    nrm[f] = q6[3]; nrm[f + 1] = q6[4]; nrm[f + 2] = q6[5];
    nrm[k] = -q6[3]; nrm[k + 1] = -q6[4]; nrm[k + 2] = -q6[5];
  }
  /* 옆면: 윤곽선의 평면 법선 m = a·n + c·t (t = 접는 선 방향) 를 휜 면 위로 옮기면 a·(cosθ·n − sinθ·ẑ) + c·t */
  const bx = b ? b.nx : 1, by = b ? b.ny : 0;
  for (let k = 0; k < M; k++) {
    const p = topo.out[k], f = p * 3, bk = (N + p) * 3, o = (2 * N + 2 * k) * 3;
    const mx = topo.outN[k * 2], my = topo.outN[k * 2 + 1];
    const cs = nrm[f + 2], sn = Math.hypot(nrm[f], nrm[f + 1]) * (nrm[f] * bx + nrm[f + 1] * by < 0 ? -1 : 1);
    const a = mx * bx + my * by, c = -mx * by + my * bx;
    const ex = a * cs * bx - c * by, ey = a * cs * by + c * bx, ez = -a * sn;
    pos[o] = pos[f]; pos[o + 1] = pos[f + 1]; pos[o + 2] = pos[f + 2];
    pos[o + 3] = pos[bk]; pos[o + 4] = pos[bk + 1]; pos[o + 5] = pos[bk + 2];
    nrm[o] = nrm[o + 3] = ex; nrm[o + 1] = nrm[o + 4] = ey; nrm[o + 2] = nrm[o + 5] = ez;
  }
  G.geo.attributes.position.needsUpdate = true; G.geo.attributes.normal.needsUpdate = true;
}
const flat = buildGeometry(buildTopology(1, 1, 5));
deform(flat, null);
flat.geo.computeBoundingSphere(); flat.geo.computeBoundingBox();
const bendPool = [];
let bentCount = 0;
function acquireBend() {
  bentCount++;
  if (bendPool.length) return bendPool.pop();
  const G = buildGeometry(buildTopology(18, 26, 4));
  /* 접혀 넘어간 부분은 원래 자리 밖으로 나갈 수 있으므로 넉넉한 고정 경계(매번 다시 재지 않는다) */
  G.geo.boundingSphere = new T.Sphere(new T.Vector3(), 0.14);
  G.geo.attributes.position.usage = T.DynamicDrawUsage; G.geo.attributes.normal.usage = T.DynamicDrawUsage;
  return G;
}
function releaseBend(G) { bentCount--; if (bendPool.length < 4) bendPool.push(G); else G.geo.dispose(); }

/* ═════════════ 재질 ═════════════ */
let backMat = null;
const live = new Set();                          // 살아 있는 카드·덱: 화질을 낮춰도 장면이 이것들만 또렷하게 덧그린다(scene.js sharpCards)
const sharp = m => window.Scene3D && Scene3D.sharp ? Scene3D.sharp(m) : m;
function getBackMat() { return backMat || (backMat = sharp(new T.MeshStandardMaterial({ map: getBackTex(), color: new T.Color(TONE, TONE, TONE), roughness: 0.86, metalness: 0 }))); }      // 무광: 전등 바로 아래(내 자리)에서 번들거리면 빨강이 분홍으로 뜬다
const TONE = 0.74;                               // 밝은 조명 아래에서 종이는 하얗게 두고 붉은·검은 잉크만 진하게 남긴다
const paperColor = new T.Color(PAPER).multiplyScalar(TONE);

function ensureFace(card) {
  const ud = card.userData;
  if (ud.faceLoaded) return;
  ud.faceLoaded = true;
  const f = ud.face; ud.faceKey = ud.cardId; f.map = acquireFace(ud.faceKey);
  if (ud.hiTex) f.map = ud.hiTex;
  if (f.emissiveMap !== undefined && ud.glow) f.emissiveMap = f.map;
  f.color.setScalar(TONE * ud.dimK); f.needsUpdate = true;
}
/* 앞면이 카메라 쪽으로 (거의) 돌았을 때에만 텍스처를 만든다 — 엎어 둔 카드·번 카드는 끝까지 만들지 않는다 */
function lazyFace(renderer, sc, camera) {
  const ud = this.userData;
  if (ud.faceLoaded) return;
  const e = this.matrixWorld.elements, c = camera.matrixWorld.elements;
  const dx = c[12] - e[12], dy = c[13] - e[13], dz = c[14] - e[14];
  if (e[8] * dx + e[9] * dy + e[10] * dz > -0.16 * Math.sqrt(dx * dx + dy * dy + dz * dz) * Math.hypot(e[8], e[9], e[10])) ensureFace(this);
}

const Cards = window.Cards = {
  W, H, THICK, CORNER, DECK_H: 0.016,
  get backTex() { return getBackTex(); },
  INDEX: (() => {
    const x0 = (IDX.cx - IDX.w / 2) / DW * W - W / 2, x1 = (IDX.cx + IDX.w / 2) / DW * W - W / 2;
    const y1 = H / 2 - IDX.top / DH * H, y0 = H / 2 - (IDX.suitY + IDX.suit / 2) / DH * H, ry = H / 2 - (IDX.top + IDX.h + (IDX.suitY - IDX.suit / 2)) / 2 / DH * H;
    return [{ x0, y0, x1, y1, rankY: ry }, { x0: -x1, y0: -y1, x1: -x0, y1: -y0, rankY: -ry }];
  })(),
  make(cardId, opt) {
    const face = sharp(new T.MeshStandardMaterial({ color: paperColor.clone(), roughness: 0.8, metalness: 0 }));
    const m = new T.Mesh(flat.geo, [face, getBackMat()]);
    m.rotation.order = 'YXZ'; m.castShadow = true; m.receiveShadow = true;
    m.userData = { cardId, face, faceLoaded: false, dimK: 1, glow: 0, hiTex: null, bendGeo: null, bend: null, ownBack: null, jumbo: !!(opt && opt.jumbo), faceKey: cardId };
    m.onBeforeRender = lazyFace;
    scene.add(m); live.add(m);
    return m;
  },
  /* 엎어진 카드가 무엇인지 나중에 안 경우(친구 테이블): 앞면을 그 카드로 바꾼다 */
  setId(card, id) {
    const ud = card.userData; if (ud.cardId === id) return;
    ud.cardId = id; if (!ud.faceLoaded) return;
    const old = ud.faceKey; ud.faceKey = id;
    const tex = acquireFace(ud.faceKey); releaseFace(old);
    if (!ud.hiTex) { ud.face.map = tex; if (ud.glow) ud.face.emissiveMap = tex; ud.face.needsUpdate = true; }
  },
  setJumbo(card, on) {
    const ud = card.userData; on = !!on;
    ud.jumbo = on;
  },
  setBend(card, b) {
    const ud = card.userData;
    if (!b || !(b.angle > 1e-4)) {
      if (ud.bendGeo) { releaseBend(ud.bendGeo); ud.bendGeo = null; card.geometry = flat.geo; }
      ud.bend = null; return;
    }
    if (!ud.bendGeo) { ud.bendGeo = acquireBend(); card.geometry = ud.bendGeo.geo; ensureFace(card); ud.bend = { ox: 0, oy: 0, nx: 1, ny: 0, angle: 0, radius: 1 }; }
    const s = ud.bend, l = Math.hypot(b.nx, b.ny) || 1;
    s.ox = b.ox; s.oy = b.oy; s.nx = b.nx / l; s.ny = b.ny / l; s.angle = b.angle; s.radius = b.radius; s.up = !!b.up;
    deform(ud.bendGeo, s);
  },
  getBend(card) { return card.userData.bend; },
  bendPoint(b, x, y, outPos, outNrm) {
    const th = bendAt(b && b.angle > 1e-4 ? b : null, x, y, q6);
    if (outPos) outPos.set(q6[0], q6[1], q6[2]);
    if (outNrm) outNrm.set(q6[3], q6[4], q6[5]);
    return th;
  },
  setDetail(card, on) {
    const ud = card.userData;
    if (on && !ud.hiTex) {
      const id = ud.cardId;
      ud.hiTex = canvasTex(HI[0], HI[1], (g, w, h) => drawFace(g, id, w, h)); hiCount++;
      if (ud.faceLoaded) { ud.face.map = ud.hiTex; if (ud.glow) ud.face.emissiveMap = ud.hiTex; ud.face.needsUpdate = true; } else ensureFace(card);
    } else if (!on && ud.hiTex) {
      ud.hiTex.dispose(); ud.hiTex = null; hiCount--;
      if (ud.faceLoaded) { ud.face.map = faceCache.get(ud.faceKey).tex; if (ud.glow) ud.face.emissiveMap = ud.face.map; ud.face.needsUpdate = true; }
    }
  },
  setGlow(card, k) {
    const ud = card.userData, f = ud.face, had = !!ud.glow;
    ud.glow = k || 0;
    f.emissive.setScalar(ud.glow * ud.dimK);
    if (!!ud.glow !== had) { f.emissiveMap = ud.glow && ud.faceLoaded ? f.map : null; f.needsUpdate = true; }
  },
  dim(card, f) {
    const ud = card.userData;
    ud.dimK = f;
    ud.face.color.copy(ud.faceLoaded ? ud.face.color.setScalar(TONE) : paperColor).multiplyScalar(f);
    ud.face.emissive.setScalar(ud.glow * f);
    /* 뒷면 재질은 공유하므로 어둡게 할 때만 그 카드 전용 사본을 쓴다 */
    if (f < 0.999) { if (!ud.ownBack) { ud.ownBack = sharp(getBackMat().clone()); card.material = [ud.face, ud.ownBack]; } ud.ownBack.color.setScalar(TONE * f); }
    else if (ud.ownBack) { ud.ownBack.dispose(); ud.ownBack = null; card.material = [ud.face, getBackMat()]; }
  },
  dispose(card) {
    P3D.killTweens(card); live.delete(card);
    if (card.parent) card.parent.remove(card);
    const ud = card.userData;
    if (!ud || ud.disposed) return;
    ud.disposed = true;
    if (ud.bendGeo) { releaseBend(ud.bendGeo); ud.bendGeo = null; card.geometry = flat.geo; }
    if (ud.hiTex) { ud.hiTex.dispose(); ud.hiTex = null; hiCount--; }
    if (ud.faceLoaded) releaseFace(ud.faceKey);
    if (ud.ownBack) ud.ownBack.dispose();
    ud.face.dispose();
  },
  makeDeck() {
    const DHT = Cards.DECK_H, d = new T.Group();
    /* 옆면: 카드 결이 보이도록 가는 가로줄 */
    const sideTex = canvasTex(8, 128, (g, w, h) => {
      g.fillStyle = '#efe9db'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2.46) { g.fillStyle = 'rgba(70,58,44,' + (0.16 + 0.2 * Math.random()).toFixed(2) + ')'; g.fillRect(0, y, w, 0.9); }
    });
    const side = sharp(new T.MeshStandardMaterial({ map: sideTex, roughness: 0.75 }));
    const shape = new T.Shape(), hw = W / 2, hh = H / 2, r = CORNER;
    shape.moveTo(-hw + r, -hh); shape.lineTo(hw - r, -hh); shape.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(hw, hh - r); shape.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
    shape.lineTo(-hw + r, hh); shape.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-hw, -hh + r); shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
    const body = new T.ExtrudeGeometry(shape, { depth: DHT, bevelEnabled: false, curveSegments: 5 });
    /* 돌출 방향(z)이 위(y)를 향하게 눕히고, 윗면(뒷면 그림)·옆면 UV 를 손본다 */
    const p = body.attributes.position, n = body.attributes.normal, u = body.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (Math.abs(n.getZ(i)) > 0.5) u.setXY(i, x / W + 0.5, y / H + 0.5); else u.setXY(i, 0.5, z / DHT);
    }
    body.rotateX(-Math.PI / 2); body.translate(0, -DHT / 2, 0);
    const mesh = new T.Mesh(body, [getBackMat(), side]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    d.add(mesh); live.add(mesh);
    d.userData.count = 52;
    d.userData.setCount = cnt => {
      const k = Math.max(0, Math.min(1, cnt / 52));
      d.userData.count = cnt; mesh.visible = cnt > 0;
      mesh.scale.y = Math.max(0.02, k); mesh.position.y = -DHT / 2 * (1 - Math.max(0.02, k));     // 바닥은 제자리
    };
    scene.add(d);
    return d;
  },
  css(cardId) { const s = (cardId / 13) | 0; return { rank: RANKS[cardId % 13], suit: SUITS[s], red: s === 1 || s === 2 }; },
  drawFace, drawBack, live,
  stats() { return { faceTextures: faceCache.size, hiTextures: hiCount, bentCards: bentCount, pooledBendGeos: bendPool.length }; },
};
})();
