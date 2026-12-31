/* chips.js — 칩과 칩 더미, 칩이 움직이는 방식.  전역: Chips
 *
 * 칩 더미는 THREE.Group 하나다(장면에 직접 붙어 있고 position = 더미 바닥 중심, 테이블 윗면 높이, rotation.y = heading:
 * 로컬 +z 가 주인 쪽, 로컬 +x 가 주인의 오른쪽). 그룹은 다른 모듈이 옮기거나 트윈해도 된다.
 * 그룹 안에는 InstancedMesh 하나만 들어 있다(더미마다 드로 콜 1 + 그림자 1). 날아가는 칩은 전부 장면에 있는
 * 공용 InstancedMesh 하나로 그린다. 칩 낱개는 Mesh 가 아니므로 group.children 을 칩으로 세지 말 것 → Chips.count(group).
 *
 * ── 기존 계약 (그대로 유지) ──
 *   Chips.makePile(position, heading[, {kind}]) → group   빈 더미를 만들어 장면에 추가
 *        cols = 개인 칩의 한 줄 칸 수(생략하면 4), row = 액면을 가리지 않고 한 줄로 세우는 칸 수(블랙잭).  kind = 'stack'(개인 칩) | 'bet'(베팅) | 'pot'(팟). 생략하면 위치가 P3D.seats[i].stack / .bet / P3D.spots.pot 과
 *        같은지 보고 추정한다(아니면 'stack'). 종류에 따라 쌓는 모양이 다르다.
 *   Chips.setStack(group, amount)      더미를 그 금액으로 맞춘다. group.userData.amount 에 기록.
 *        이미 그 금액이면 아무것도 건드리지 않는다(칩 배치가 그대로 남고, 그 더미로 날아오는 중인 칩도 계속 날아온다).
 *        금액이 다르면: 그 더미로 날아오던 칩을 즉시 없애고(해당 transfer 의 Promise 는 resolve 됨) 새 금액으로 다시 쌓는다.
 *        5 미만 끝수는 칩으로 표시되지 않는다(userData.amount 에는 그대로 기록).
 *   Chips.transfer(from, to, fromAmount, toAmount, opt) → Promise
 *        from 더미의 칩이 to 더미로 옮겨 간다. 호출 즉시 from.userData.amount = fromAmount, to.userData.amount = toAmount
 *        (논리 금액)가 되고, 화면의 칩은 날아가서 내려앉으며 따라온다. 모든 칩이 멈추면 resolve.
 *        같은 더미로 여러 transfer 가 동시에 와도 된다(마지막에 부른 toAmount 가 최종 금액).
 *        실제로 그 더미에 있던 칩이 옮겨 간다(큰 칩부터 골라 금액을 맞춤, 안 맞으면 조용히 잔돈으로 바꿈).
 *        opt = {
 *          amount  날아가는 금액(기본 toAmount − to 의 현재 금액)
 *          ms      칩 하나가 가는 데 걸리는 기준 시간(기본: 거리에 따라 300~700)
 *          arc     던질 때 포물선 높이 m (기본: 거리에 따라 0.03~0.07)
 *          delay   시작 전 대기 ms
 *          style   'toss'(기본) 낱개로 낮게 던짐 — 살짝 구르고, 튀고, 미끄러져 멈춘다. 같은 액면이 6개 이상이면 기둥째 들어 옮기고,
 *                         전부 24개를 넘으면 자동으로 'push' 가 된다.
 *                  'push'  펠트 위로 한 덩어리가 밀려 간다(올인, 팟을 승자에게). 빈 'bet'/'stack' 더미로 밀면 모양 그대로 놓인다.
 *                  'slide' 기둥별로 조금씩 엇갈려 쓸려 간다(베팅을 팟으로 모을 때).
 *          sound   true 면 알맞은 순간에 Sfx.play 를 직접 낸다(기본 false = 소리 없음, 부르는 쪽이 낸다).
 *                  toss: 첫 칩이 닿을 때 'chipBet'(+ 4개 이상이면 마지막 칩), 기둥이 놓일 때 'chipStack'
 *                  push/slide: 밀기 시작할 때 to 가 'stack' 이면 'chipsWin', 아니면 'chipsCollect', 더미에 합쳐질 때 'chipStack'
 *                  문자열을 주면 그 이름 하나만 첫 접촉(또는 밀기 시작) 때 낸다.
 *        }
 *   Chips.DENOMS = [[액면, 색], …]   Chips.R, Chips.HGT  칩 반지름·두께(m)
 *   Chips.counts(amount[, cap]) → [5짜리 개수, 25, 100, 500, 1000]   개인 칩을 처음 쌓을 때의 구성(작은 칩부터 cap=20개씩)
 *
 * ── 추가 ──
 *   Chips.topOf(group[, amount][, out]) → Vector3   더미 맨 위 중심의 월드 좌표(손이 집을 곳). amount 를 주면 그 금액을
 *                                                   낼 때 처음 집게 될 기둥의 꼭대기. 빈 더미면 더미 원점.
 *   Chips.footprint(group) → number    더미가 차지하는 반지름(m, 더미 원점 기준). 빈 더미 0
 *   Chips.count(group) → number        칩 개수        Chips.composition(group) → [n5, n25, n100, n500, n1000]
 *   Chips.busy(group) → bool           그 더미로 날아오거나 자리 잡는 중인 칩이 있는지
 *   Chips.settled() → Promise          움직이는 칩이 하나도 없을 때 resolve
 *   Chips.riffle(group) → Promise<bool>  가만히 있을 때 하는 칩 셔플 묘기(두 줄을 맞물려 한 줄로 → 제자리). 약 1.5초, Sfx 'chipStack'.
 *                                        칩이 모자라거나 더미가 바쁘면 false. 도중에 그 더미가 바뀌면 즉시 정리된다.
 *   Chips.makeButton() → Mesh          딜러 버튼(흰 아크릴 퍽, 'DEALER'). 원점 = 퍽 중심 → y = P3D.TOP + Chips.BUTTON_H / 2 에 놓는다.
 *   Chips.BUTTON_R, Chips.BUTTON_H     버튼 반지름·두께
 *   Chips.setKind(group, kind)         더미 종류를 바꾼다(다음에 다시 쌓일 때 반영)
 *   Chips.setComposition(group, [n5, n25, n100, n500, n1000])   액면별 개수를 직접 정해 쌓는다(금액은 거기서 계산해 기록)
 *   Chips.dispose(group)               더미를 장면에서 떼고 GPU 자원 해제
 *   Chips.contactShadow                칩 밑 접촉 그림자(펠트 위 반투명 얼룩) 켜고 끄기. 기본 true
 *   Chips.stats() → {piles, chips, flying}
 *
 * ── 손으로 옮기기 (grip.js 가 쓴다) ── 칩은 스스로 움직이지 않는다: 손이 집은 만큼 빠지고, 손이 놓은 자리에 그대로 선다
 *   Chips.expect(group, amount)        그 더미의 논리 금액을 먼저 정해 둔다. 칩이 손으로 오가는 동안 setStack(같은 금액)은 아무것도 건드리지 않는다
 *   Chips.neat(group)                  지금 금액 그대로 바로 가지런한 기둥으로 다시 쌓는다
 *   Chips.columnsOf(group) → [{x, z (월드), base, top, n, d (맨 위 액면), run (맨 위부터 같은 액면이 이어진 수), loose, ref}]
 *   Chips.lift(group, column, n[, bunch]) → bunch     기둥 꼭대기의 n 개를 떼어 낸 묶음(더미와 같은 Group). bunch 를 주면 그 아래에 붙는다
 *   Chips.land(bunch, group, {loose}) 묶음을 지금 자리(월드) 그대로 group 의 칩으로 만들고 묶음은 없앤다
 *   kind 'rack' = 플라스틱 칩 홀더에 누워 담긴 칩.  Chips.tubes(group) → 줄 목록   Chips.takeTube(group, t) → bunch(한 줄을 통째로)   Chips.toTube(bunch, group, t)
 *   Chips.rackComp(amount) → 홀더 하나에 담을 구성 | null   Chips.rackable(comp) → 다섯 줄에 액면별로 들어가는가
 *   Chips.fling(bunch, group, list) → Promise     쥐고 있던 묶음이 손을 떠난다: 칩마다 제 길(list 의 path)로 날아 group 의 정해 준 자리에 선다(auto.js 칩 던지기. 함수 앞 설명)
 *   Chips.absorb(from, group, {loose}) from 의 칩 전부를 지금 자리 그대로 group 의 칩으로 옮긴다(from 은 빈 더미로 남는다)
 *   Chips.sweep(from, group, amount, ms[, {pull, loose, shy, shun}]) → Promise     from 의 기둥들이 group 의 빈 옆자리로 펠트 위를 미끄러져 붙는다(손이 덮고 있을 때). shy(x, z) = 그 자리가 얼마나 싫은가(m)
 *   Chips.part(from, group, cs) → 금액     from 의 기둥 몇 개(columnsOf 가 준 것)를 지금 자리 그대로 group 의 칩으로 옮긴다
 *   Chips.pack(group[, wall]) → { cs, at, r }     듬성듬성한 기둥들을 두 손으로 양옆에서 모으면 설 자리(at, 월드)와 그때의 반지름. wall(q) = 못 가는 데에서 q.x, q.z 를 밀어낸다
 *   Chips.squeeze(group, plan, ms) → Promise     pack 이 정한 자리로 미끄러져 모인다(손이 양옆을 감싸고 있을 때)
 *   Chips.rake(group, ux, uz, dist[, cup, done]) → 손날로 흐트러진 칩을 끌어올 때의 움직임(함수 앞 설명)
 *   Chips.slots(group, [액면 번호, …]) → [{x, z, …}, …]     빈 자리에 그 기둥들을 규칙대로 세운다면 설 칸(월드)
 *   Chips.gridPlan(group) → { cs, at, far } | null     다 쌓은 기둥들을 제 칸에 딱 맞추면 설 자리(squeeze 에 그대로 준다)와 가장 많이 옮기는 거리
 *   Chips.freeSpot(group, x, z[, box]) → {x, z}        그 근처에서 기둥 하나를 세울 수 있는 가장 가까운 월드 자리(남의 기둥도 비켜 간다)
 *   Chips.strangers(group[, r, skip]) → 기둥 목록     그 더미 둘레 r 안에 서 있는 다른 더미들의 기둥
 *   Chips.flow(group) → 함수     손에 밀려 가는 더미가 남의 기둥 둘레로 비켜 흐르게 한다: 더미를 옮길 때마다 부른다
 *   Chips.home(group, d[, fits, need]) → {x, z, base, room}  정리할 때 액면 d 가 갈 자리(같은 액면의 덜 찬 기둥 위, 없으면 빈칸). fits(x, z, base) = 거기 놓는 손가락이 옆 기둥에 걸리는 깊이
 *   Chips.onButton(x, z) → bool                        거기 기둥을 세우면 딜러 버튼 위인가
 *   Chips.change(group, amount) → bool amount 를 딱 맞게 낼 수 있도록 큰 칩 하나를 잔돈으로 바꿔 둔다
 *   Chips.colorUp(group, caps[, have[, need]]) → bool 액면마다 caps 개를 넘는 잔칩을 큰 칩으로 올린다(need = 곧 낼 칩: 그 기둥은 맨 나중에)   Chips.tall(group) → { col, spot } | null 스무 개 넘는 기둥과 옮길 칸
 *   Chips.fence(a, w, l) → m       기둥 자리 a 를 나무 테두리와 베팅 선 사이에 붙든다
 */
(function () {
'use strict';
const T = THREE, { scene } = P3D;
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const R = 0.0195, HGT = 0.0034, BEVEL = 0.0006, SEG = 24, ND = 5;
const BUTTON_R = 0.027, BUTTON_H = 0.007;

/* 액면별 디자인. bars = 엣지 스폿 한 묶음 [중심 각도 오프셋°, 반폭°, 색] (윗면에서 옆면으로 이어진다) */
const STYLE = [
  { v: 5, base: '#a51d23', inlay: '#f1e8d4', ink: '#971a20', spots: 6, bars: [[0, 11, '#f1e9d8']] },
  { v: 25, base: '#176a3e', inlay: '#f1e8d4', ink: '#125a34', spots: 4, bars: [[0, 15, '#f1e9d8'], [0, 5, '#dfb23c']] },
  { v: 100, base: '#26221f', inlay: '#f1e8d4', ink: '#1d1a18', spots: 6, bars: [[0, 12, '#f1e9d8'], [0, 4, '#4d7dbb']] },
  { v: 500, base: '#4f2e84', inlay: '#f1e8d4', ink: '#44276f', spots: 4, bars: [[-17, 6, '#f1e9d8'], [0, 6, '#e0bb52'], [17, 6, '#f1e9d8']] },
  { v: 1000, base: '#cb9412', inlay: '#f6efdc', ink: '#2a2420', spots: 6, bars: [[0, 12, '#28231f'], [0, 4, '#f1e9d8']] },
];
const DENOMS = STYLE.map(s => [s.v, s.base]);
const VAL = STYLE.map(s => s.v);

/* ───────────── 난수 ───────────── */
/* 같은 (더미, 액면, 순번)이면 늘 같은 값 → 다시 쌓아도 남아 있는 칩은 제자리에서 움직이지 않는다 */
function hash(a, b, c) {
  let h = (a | 0) ^ Math.imul((b | 0) + 0x7F4A7C15, 0x9E3779B1) ^ Math.imul((c | 0) + 0x165667B1, 0x85EBCA6B);
  h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D); h = Math.imul(h ^ (h >>> 12), 0x297A2D39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function lcg(seed) { let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = t => t * t * (3 - 2 * t);
const floor5 = a => { a = Math.max(0, Math.floor(a || 0)); return a - a % 5; };

/* ───────────── 텍스처 (아틀라스 한 장에 다섯 액면의 윗면 + 옆면 띠) ─────────────
 * 윗면: 336px 칸 3×2, 칩 반지름 = FR px.  옆면: 아래쪽에 64px 높이 띠 다섯 줄(가운데 32px 이 실제 옆면, 위아래는 밉맵 번짐 여유).
 * detail 텍스처는 같은 배치의 절반 크기: R = 높이(범프), G = 거칠기. */
const AT = 1024, CELL = 336, FR = 150, RIM_Y = 688, RIM_H = 64, INLAY = 0.7;
function ring(g, r) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
function disc(g, r) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); }
function faceColor(g, s, i) {
  const rnd = lcg(101 + i * 17);
  g.fillStyle = s.base; g.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
  for (let k = 0; k < s.spots; k++) for (const [off, hw, col] of s.bars) {
    const a = k / s.spots * TAU + off * DEG, h = hw * DEG;
    g.fillStyle = col; g.beginPath(); g.arc(0, 0, FR * 1.2, a - h, a + h); g.arc(0, 0, FR * 0.775, a + h, a - h, true); g.closePath(); g.fill();
  }
  /* 점토 결: 아주 옅은 얼룩 */
  for (let k = 0; k < 1400; k++) {
    const a = rnd() * TAU, r = Math.sqrt(rnd()) * FR * 1.1;
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.07)';
    g.fillRect(Math.cos(a) * r, Math.sin(a) * r, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }
  /* 몰드 링(눌린 무늬) */
  g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1.8; ring(g, FR * 0.785); ring(g, FR * INLAY + 3);
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; ring(g, FR * 0.772);
  /* 인레이: 숫자가 폰에서도 읽히게 넓게 잡고, 굵은 고딕 숫자를 테두리 안에 꽉 차게 넣는다 */
  const ri = FR * INLAY, gr = g.createRadialGradient(-ri * 0.3, -ri * 0.35, ri * 0.1, 0, 0, ri);
  gr.addColorStop(0, '#fffdf6'); gr.addColorStop(1, s.inlay);
  g.fillStyle = gr; disc(g, ri);
  g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1.4; ring(g, ri);
  g.strokeStyle = s.ink; g.lineWidth = 4.5; ring(g, ri * 0.945);
  const label = String(s.v), nar = [1, 0.96, 0.84, 0.74][label.length - 1];
  g.fillStyle = s.ink; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = '800 100px "Helvetica Neue", "SF Pro Display", -apple-system, Roboto, "Arial Black", Arial, sans-serif';
  const w = g.measureText(label).width * nar / 200, h = 0.36, size = Math.min(148, ri * 0.875 / Math.hypot(w, h));      // 글자 네 귀퉁이가 안쪽 테두리에 닿을 때까지 키운다
  g.save(); g.scale(size / 100 * nar, size / 100); g.fillText(label, 0, h * 100); g.lineJoin = 'round'; g.strokeStyle = s.ink; g.lineWidth = 3.5; g.strokeText(label, 0, h * 100); g.restore();
  for (let k = 0; k < 5; k++) { g.fillStyle = 'rgba(60,45,30,' + (0.03 + rnd() * 0.04) + ')'; g.beginPath(); g.arc((rnd() - 0.5) * ri * 1.3, (rnd() - 0.5) * ri * 1.3, 6 + rnd() * 14, 0, TAU); g.fill(); }
  /* 가장자리 닳음: 모서리가 하얗게 일어난 자국 */
  for (let k = 0; k < 110; k++) {
    const a = rnd() * TAU, r = FR * (0.968 + rnd() * 0.034);
    g.strokeStyle = 'rgba(255,244,226,' + (0.05 + rnd() * 0.2) + ')'; g.lineWidth = 1 + rnd() * 2.6;
    g.beginPath(); g.arc(0, 0, r, a, a + 0.04 + rnd() * 0.26); g.stroke();
  }
  g.strokeStyle = 'rgba(255,244,226,.10)'; g.lineWidth = 5; ring(g, FR * 0.984);
}
function faceDetail(g) {
  const rnd = lcg(7);
  g.fillStyle = 'rgb(128,208,0)'; g.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
  for (let k = 0; k < 2200; k++) {
    const a = rnd() * TAU, r = Math.sqrt(rnd()) * FR * 1.1, v = 108 + rnd() * 40;
    g.fillStyle = 'rgba(' + (v | 0) + ',' + (190 + rnd() * 40 | 0) + ',0,.6)';
    g.fillRect(Math.cos(a) * r, Math.sin(a) * r, 2 + rnd() * 2, 2 + rnd() * 2);
  }
  g.strokeStyle = 'rgb(60,208,0)'; g.lineWidth = 2.4; ring(g, FR * 0.785); ring(g, FR * INLAY + 3);
  g.fillStyle = 'rgb(104,148,0)'; disc(g, FR * INLAY);       // 인레이: 살짝 들어가 있고 더 매끈하다
  g.strokeStyle = 'rgb(128,170,0)'; g.lineWidth = 7; ring(g, FR * 0.984);   // 손때로 반들해진 모서리
}
function rimColor(g, y0, s, i) {
  const rnd = lcg(303 + i * 29);
  g.fillStyle = s.base; g.fillRect(0, y0, AT, RIM_H);
  for (let k = 0; k < s.spots; k++) for (const [off, hw, col] of s.bars) {
    const x = (k / s.spots + off / 360) * AT, w = hw / 360 * AT;
    g.fillStyle = col;
    for (const dx of [-AT, 0, AT]) g.fillRect(x - w + dx, y0, w * 2, RIM_H);
  }
  for (let k = 0; k < 900; k++) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.07)'; g.fillRect(rnd() * AT, y0 + rnd() * RIM_H, 1 + rnd() * 3, 1 + rnd() * 2); }
  g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(0, y0 + 31, AT, 1.6);                 // 몰드 이음선
  for (let k = 0; k < 170; k++) {
    const x = rnd() * AT, len = 8 + rnd() * 70, y = y0 + (rnd() < 0.5 ? 15 + rnd() * 5 : 49 - rnd() * 5);
    g.strokeStyle = 'rgba(255,244,226,' + (0.04 + rnd() * 0.15) + ')'; g.lineWidth = 1 + rnd() * 2.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y); g.stroke();
  }
}
function rimDetail(g, y0) {
  const rnd = lcg(9 + y0);
  g.fillStyle = 'rgb(128,208,0)'; g.fillRect(0, y0, AT, RIM_H);
  for (let k = 0; k < 900; k++) { g.fillStyle = 'rgba(' + (108 + rnd() * 40 | 0) + ',' + (190 + rnd() * 40 | 0) + ',0,.6)'; g.fillRect(rnd() * AT, y0 + rnd() * RIM_H, 2 + rnd() * 3, 2); }
  g.fillStyle = 'rgb(128,172,0)'; g.fillRect(0, y0 + 12, AT, 8); g.fillRect(0, y0 + 44, AT, 8);
  g.fillStyle = 'rgb(92,208,0)'; g.fillRect(0, y0 + 30.5, AT, 2.4);
}
const atlasTex = P3D.canvasTex(AT, AT, g => {
  g.fillStyle = '#777'; g.fillRect(0, 0, AT, AT);
  STYLE.forEach((s, i) => {
    g.save(); g.translate((i % 3) * CELL + CELL / 2, Math.floor(i / 3) * CELL + CELL / 2);
    g.beginPath(); g.rect(-CELL / 2, -CELL / 2, CELL, CELL); g.clip(); faceColor(g, s, i); g.restore();
    rimColor(g, RIM_Y + i * RIM_H, s, i);
  });
});
const detailTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = AT / 2;
  const g = c.getContext('2d'); g.scale(0.5, 0.5);
  g.fillStyle = 'rgb(128,208,0)'; g.fillRect(0, 0, AT, AT);
  STYLE.forEach((s, i) => {
    g.save(); g.translate((i % 3) * CELL + CELL / 2, Math.floor(i / 3) * CELL + CELL / 2);
    g.beginPath(); g.rect(-CELL / 2, -CELL / 2, CELL, CELL); g.clip(); faceDetail(g); g.restore();
    rimDetail(g, RIM_Y + i * RIM_H);
  });
  const t = new T.CanvasTexture(c); t.anisotropy = atlasTex.anisotropy; return t;
})();

/* ───────────── 지오메트리 ─────────────
 * 옆모습(반지름, 높이)을 돌려 만든 퍽. 모서리는 steps 단계로 둥글린다(1 이면 모따기 + 보간 법선으로 둥글게 보임).
 * 윗면·아랫면(모서리 포함)은 평면 투영 UV, 옆면은 원통 UV. aRim = 옆면 정점 표시(셰이더가 아틀라스 칸을 고를 때 쓴다). */
function puck(rad, h, bev, seg, steps, faceUV, rimUV) {
  const rings = [{ r: 0, y: h / 2, nr: 0, ny: 1, k: 0 }];
  for (let i = 0; i <= steps; i++) { const a = i / steps * Math.PI / 2; rings.push({ r: rad - bev + bev * Math.sin(a), y: h / 2 - bev + bev * Math.cos(a), nr: Math.sin(a), ny: Math.cos(a), k: 0 }); }
  rings.push({ r: rad, y: h / 2 - bev, nr: 1, ny: 0, k: 1, t: 0 }, { r: rad, y: -h / 2 + bev, nr: 1, ny: 0, k: 1, t: 1 });
  for (let i = steps; i >= 0; i--) { const a = i / steps * Math.PI / 2; rings.push({ r: rad - bev + bev * Math.sin(a), y: -(h / 2 - bev + bev * Math.cos(a)), nr: Math.sin(a), ny: -Math.cos(a), k: 2 }); }
  rings.push({ r: 0, y: -h / 2, nr: 0, ny: -1, k: 2 });
  const pos = [], nor = [], uv = [], rim = [], idx = [];
  for (const g of rings) for (let s = 0; s <= seg; s++) {
    const ph = s / seg * TAU, cx = Math.cos(ph), sz = Math.sin(ph);
    pos.push(g.r * cx, g.y, g.r * sz); nor.push(g.nr * cx, g.ny, g.nr * sz);
    const q = g.k === 1 ? rimUV(s / seg, g.t) : faceUV((g.k === 2 ? -1 : 1) * g.r * cx / rad, g.r * sz / rad);
    uv.push(q[0], q[1]); rim.push(g.k === 1 ? 1 : 0);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    if (rings[i].k !== rings[i + 1].k) continue;
    const a0 = i * (seg + 1), b0 = a0 + seg + 1;
    for (let s = 0; s < seg; s++) {
      if (rings[i].r > 0) idx.push(a0 + s, a0 + s + 1, b0 + s);
      if (rings[i + 1].r > 0) idx.push(a0 + s + 1, b0 + s + 1, b0 + s);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aRim', new T.Float32BufferAttribute(rim, 1));
  geo.computeBoundingSphere();
  return geo;
}
const chipGeo = puck(R, HGT, BEVEL, SEG, 1,
  (x, z) => [(CELL / 2 + x * FR) / AT, 1 - (CELL / 2 + z * FR) / AT],
  (u, t) => [u, 1 - (RIM_Y + 16 + t * 32) / AT]);

/* 인스턴스마다 다른 값은 instanceColor 에 실어 보낸다: x = 액면 번호(아틀라스 칸), y = 밝기(칩마다 조금씩 다른 손때) */
const chipMat = new T.MeshStandardMaterial({ map: atlasTex, roughnessMap: detailTex, bumpMap: detailTex, bumpScale: 0.0014, roughness: 1, metalness: 0 });
chipMat.onBeforeCompile = sh => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <color_pars_vertex>', 'attribute float aRim;\nvarying float vChipTint;')
    .replace('#include <uv_vertex>', [
      '#ifdef USE_UV',
      '  vUv = uv;',
      '  #ifdef USE_INSTANCING_COLOR',
      '    float cRow = floor( instanceColor.x / 3.0 + 0.001 );',
      '    vUv += mix( vec2( ( instanceColor.x - cRow * 3.0 ) * ' + (CELL / AT).toFixed(8) + ', -cRow * ' + (CELL / AT).toFixed(8) + ' ), vec2( 0.0, -instanceColor.x * ' + (RIM_H / AT).toFixed(8) + ' ), aRim );',
      '  #endif',
      '#endif'].join('\n'))
    .replace('#include <color_vertex>', '#ifdef USE_INSTANCING_COLOR\n  vChipTint = instanceColor.y;\n#else\n  vChipTint = 1.0;\n#endif');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <color_pars_fragment>', 'varying float vChipTint;')
    .replace('#include <map_fragment>', T.ShaderChunk.map_fragment.replace('texture2D( map, vUv )', 'texture2D( map, vUv, -0.6 )'))      // 한 단계 또렷한 밉맵: 숫자 가장자리가 덜 뭉갠다
    .replace('#include <color_fragment>', 'diffuseColor.rgb *= vChipTint;');
};
chipMat.customProgramCacheKey = () => 'p3d-chip';

/* ───────────── 더미 상태 ─────────────
 * 칩 기록 c = { d 액면 번호, tint, x,y,z, qx,qy,qz,qw (더미 로컬 자리), j 기둥 안 높이 순번, n 기둥 칩 수, set, fly(날고 있으면 그 비행) }
 * den[d] = 그 액면의 칩 기록 배열(아래 → 위 순서). 배열 끝이 기둥 꼭대기라서 낼 때는 끝에서부터 뺀다. */
const states = new WeakMap(), piles = [];
function guessKind(group) {
  const p = group.position, near = v => v && Math.abs(v.x - p.x) + Math.abs(v.z - p.z) < 0.02;
  if (P3D.spots && near(P3D.spots.pot)) return 'pot';
  for (const s of P3D.seats || []) { if (near(s.bet)) return 'bet'; if (near(s.stack)) return 'stack'; }
  return 'stack';
}
function ensure(group, kind) {
  let p = states.get(group);
  if (p) return p;
  p = {
    group, kind: kind || guessKind(group), seed: (Math.random() * 0x7fffffff) | 0, epoch: 0,
    den: [[], [], [], [], []], mesh: null, cap: 0, dirty: false, nfly: 0, riffle: null,
    wide: 4, flat: false, cellKey: '', cells: null, cols: [], pend: 0, radius: 0, top: new T.Vector3(), maxZ: 0, siteMap: null, sites: null, nextSite: 0,
    wq: new T.Quaternion(), mx: NaN, my: 0, mz: 0, mr: 0, vis: false,
  };
  states.set(group, p); piles.push(p);
  if (group.userData.amount === undefined) group.userData.amount = 0;
  return p;
}
const total = p => p.den[0].length + p.den[1].length + p.den[2].length + p.den[3].length + p.den[4].length;
const value = p => p.den[0].length * 5 + p.den[1].length * 25 + p.den[2].length * 100 + p.den[3].length * 500 + p.den[4].length * 1000;
const rec = (d, tint) => ({ d, tint: tint || 0.84 + Math.random() * 0.17, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, j: 0, n: 1, set: false, fly: null });
function syncWorld(p) { p.group.updateWorldMatrix(true, false); p.wq.setFromRotationMatrix(p.group.matrixWorld); }
function inScene(o) { for (; o; o = o.parent) { if (!o.visible) return false; if (o === scene) return true; } return false; }

function writeMat(a, o, x, y, z, qx, qy, qz, qw) {
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
  a[o] = 1 - (yy + zz); a[o + 1] = xy + wz; a[o + 2] = xz - wy; a[o + 3] = 0;
  a[o + 4] = xy - wz; a[o + 5] = 1 - (xx + zz); a[o + 6] = yz + wx; a[o + 7] = 0;
  a[o + 8] = xz + wy; a[o + 9] = yz - wx; a[o + 10] = 1 - (xx + yy); a[o + 11] = 0;
  a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
}
function makeMesh(cap) {
  const m = new T.InstancedMesh(chipGeo, chipMat, cap);
  m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.instanceColor.setUsage(T.DynamicDrawUsage);
  m.castShadow = true; m.receiveShadow = true;
  /* 경계 구를 칩 하나가 아니라 가장 큰 더미도 들어가는 크기로 잡아, 화면 밖 더미는 그리지 않는다(날아다니는 칩의 메시는 온 테이블에 퍼지므로 끈다) */
  m.frustumCulled = true;             // InstancedMesh 는 기본이 꺼짐
  if (!chipGeo.userData.pile) { chipGeo.userData.pile = true; chipGeo.boundingSphere = new T.Sphere(new T.Vector3(0, 0.08, 0), 0.26); }
  m.count = 0; m.visible = false;
  return m;
}
/* 밀어 준 팟처럼 더미 자리에서 멀리 놓인 칩이 있는 더미는 같은 모양에 큰 경계 구를 단다: 작은 구로는 자리가 화면 밖일 때 그림자만 남고 칩이 통째로 사라진다 */
let wideGeo = null;
function geoFor(far) {
  if (far < 0.055) return chipGeo;
  if (!wideGeo) { wideGeo = new T.BufferGeometry(); wideGeo.setIndex(chipGeo.index); for (const k in chipGeo.attributes) wideGeo.setAttribute(k, chipGeo.attributes[k]); wideGeo.groups = chipGeo.groups; wideGeo.boundingSphere = new T.Sphere(new T.Vector3(0, 0.08, 0), 0.8); }
  return wideGeo;
}
/* 쉬고 있는 칩을 더미의 InstancedMesh 에 다시 적는다(프레임당 한 번, 바뀐 더미만) */
function flush(p) {
  p.dirty = false;
  let n = 0, far = 0;
  for (let d = 0; d < ND; d++) { const a = p.den[d]; for (let i = 0; i < a.length; i++) if (!a[i].fly) n++; }
  if (!n) { if (p.mesh) { p.mesh.count = 0; p.mesh.visible = false; } return; }
  if (!p.mesh || n > p.cap) {
    let cap = Math.max(32, p.cap); while (cap < n) cap *= 2;
    if (p.mesh) { p.group.remove(p.mesh); p.mesh.dispose(); }
    p.mesh = makeMesh(cap); p.cap = cap; p.group.add(p.mesh);
  }
  const m = p.mesh, a = m.instanceMatrix.array, col = m.instanceColor.array;
  let i = 0;
  for (let d = 0; d < ND; d++) {
    const arr = p.den[d];
    for (let k = 0; k < arr.length; k++) {
      const c = arr[k]; if (c.fly) continue;
      writeMat(a, i * 16, c.x, c.y, c.z, c.qx, c.qy, c.qz, c.qw); far = Math.max(far, c.x * c.x + c.z * c.z);
      col[i * 3] = d; col[i * 3 + 1] = c.tint; col[i * 3 + 2] = 0; i++;
    }
  }
  m.count = n; m.visible = true; m.geometry = geoFor(far); m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
}

/* ───────────── 금액 ↔ 칩 구성 ───────────── */
/* 개인 칩: 작은 칩부터 cap 개씩(목록이면 액면마다) 쓰고 나머지를 큰 칩으로 (잔돈이 넉넉한 구성) */
function counts(amount, cap) {
  cap = cap || 20; const lim = i => cap.length ? cap[i] : cap;
  let rem = floor5(amount); const out = [];
  for (let i = 0; i < ND; i++) {
    const d = VAL[i], q = rem / d; let k = q;
    if (i < ND - 1) { const m = VAL[i + 1] / d; k = Math.min(lim(i), q); while (k % m !== q % m) k--; }
    out.push(k); rem -= k * d;
  }
  return out;
}
function minCount(amount) {
  let rem = floor5(amount); const out = [0, 0, 0, 0, 0];
  for (let i = ND - 1; i >= 0; i--) { out[i] = Math.floor(rem / VAL[i]); rem -= out[i] * VAL[i]; }
  return out;
}
const canonical = (kind, v) => kind === 'rack' ? rackComp(v) || minCount(v) : kind === 'bet' ? minCount(v) : counts(v, kind === 'pot' ? 10 : 20);
/* comp 에서 amount 를 꺼낸다. 큰 칩부터 고르고(액면이 서로 배수라 이 방법으로 안 되면 정확히 맞출 길이 없다),
 * 안 맞으면 exact=false: 날아갈 칩은 최소 개수 구성, 남는 쪽은 있던 칩을 최대한 살리고 모자란 만큼만 잔돈으로. */
function split(comp, amount) {
  let rem = amount; const take = [0, 0, 0, 0, 0];
  for (let i = ND - 1; i >= 0; i--) { const k = Math.min(comp[i], Math.floor(rem / VAL[i])); take[i] = k; rem -= k * VAL[i]; }
  if (rem === 0) return { take, rest: comp.map((n, i) => n - take[i]), exact: true };
  let left = Math.max(0, comp.reduce((s, n, i) => s + n * VAL[i], 0) - amount);
  const rest = [0, 0, 0, 0, 0];
  for (let i = ND - 1; i >= 0; i--) { const k = Math.min(comp[i], Math.floor(left / VAL[i])); rest[i] = k; left -= k * VAL[i]; }
  minCount(left).forEach((k, i) => { rest[i] += k; });
  return { take: minCount(amount), rest, exact: false };
}
function rebuild(p, v) {
  for (let d = 0; d < ND; d++) { for (const c of p.den[d]) if (c.fly) kill(c.fly); p.den[d].length = 0; }
  p.epoch++; p.siteMap = null;
  (p.kind === 'stack' && p.start ? counts(v, p.start) : canonical(p.kind, v)).forEach((k, d) => { while (k-- > 0) p.den[d].push(rec(d)); });
}
/* 금액이 조금 어긋났을 때(5 미만 끝수 등) 더미 전체를 갈아엎지 않고 칩 몇 개만 더하거나 뺀다 */
function adjust(p, v) {
  const cur = value(p);
  if (v > cur) minCount(v - cur).forEach((k, d) => { while (k-- > 0) p.den[d].push(rec(d)); });
  else if (v < cur) {
    const sp = split(p.den.map(a => a.length), cur - v);
    for (let d = 0; d < ND; d++) {
      const arr = p.den[d];
      while (arr.length > sp.rest[d]) { const c = arr.pop(); if (c.fly) kill(c.fly); }
      while (arr.length < sp.rest[d]) arr.push(rec(d));
    }
  }
}
function fix(p) {
  const v = floor5(p.group.userData.amount), cur = value(p);
  if (cur + p.pend === v) return;
  if (cur > 0 && Math.abs(v - cur) <= 20) adjust(p, v); else rebuild(p, v);
  layout(p, false, 0);
}

/* ───────────── 쌓는 모양 ─────────────
 * stack: 기둥 20개까지, 큰 액면이 앞줄(테이블 가운데 쪽)인 바둑판(아래 '개인 칩의 칸').
 * bet:   5개 이하면 던져 놓은 모양(비뚤게 겹치거나 기대어 놓인 칩), 그보다 많으면 작은 기둥들.
 * pot:   기둥 10개까지, 육각 격자 위에서 가운데부터 불규칙하게 퍼지는 무더기. 한번 자리 잡은 기둥은 팟이 빌 때까지 안 움직인다. */
const cols = [], S = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
const POT_PITCH = 2 * R + 0.0065, POT_LATTICE = (() => {
  const a = [];
  for (let j = -6; j <= 6; j++) for (let i = -7; i <= 7; i++) { const x = (i + (j & 1) / 2) * POT_PITCH, z = j * POT_PITCH * 0.866; if (Math.hypot(x, z) < POT_PITCH * 5.2) a.push(x, z); }
  return a;
})();
/* 팟마다(빌 때마다 새로) 격자를 아무 각도로 돌리고 칸마다 조금씩 어긋나게 해서, 가운데부터 가까운 순서로 자리를 쓴다 */
function potSites(seed) {
  const th = hash(seed, 3, 19) * Math.PI / 3, cs = Math.cos(th), sn = Math.sin(th), out = [];
  for (let i = 0; i < POT_LATTICE.length; i += 2) {
    const lx = POT_LATTICE[i], lz = POT_LATTICE[i + 1], ja = hash(seed, i, 6) * TAU, jr = Math.sqrt(hash(seed, i, 7)) * 0.003;
    const x = lx * cs - lz * sn + Math.cos(ja) * jr, z = lx * sn + lz * cs + Math.sin(ja) * jr;
    out.push({ x, z, m: (x / 1.3) * (x / 1.3) + z * z + (hash(seed, i, 5) - 0.5) * 0.0022 });
  }
  return out.sort((p, q) => p.m - q.m);
}
function flatSlot(x, y, z, yaw) { S.x = x; S.y = y; S.z = z; S.qx = 0; S.qy = Math.sin(yaw / 2); S.qz = 0; S.qw = Math.cos(yaw / 2); }
/* (cx,cz) 에 있는 m 개 높이 기둥에 dir 방향에서 비스듬히 기댄 칩: 먼 쪽 모서리는 펠트에, 아랫면은 기둥 윗모서리에 닿는다 */
function leanSlot(cx, cz, m, dir, dist, yaw) {
  const th = Math.atan2(m * HGT, dist), ux = Math.cos(dir), uz = Math.sin(dir);
  const s = dist + R - R * Math.cos(th) + HGT / 2 * Math.sin(th);
  S.x = cx + ux * s; S.z = cz + uz * s; S.y = R * Math.sin(th) + HGT / 2 * Math.cos(th);
  const st = Math.sin(th / 2), ct = Math.cos(th / 2), sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2);
  S.qx = st * (uz * cy + ux * sy); S.qy = ct * sy; S.qz = st * (uz * sy - ux * cy); S.qw = ct * cy;
}
function commit(p, c, anim, delay) {
  if (anim && c.set && !c.fly) {
    const dx = S.x - c.x, dy = S.y - c.y, dz = S.z - c.z;
    if (dx * dx + dy * dy + dz * dz > 1.6e-7) hop(p, c, delay, Math.abs(dy) > 0.0005 ? clamp(Math.hypot(dx, dz) * 0.3, 0.004, 0.02) : 0);
  }
  c.x = S.x; c.y = S.y; c.z = S.z; c.qx = S.qx; c.qy = S.qy; c.qz = S.qz; c.qw = S.qw; c.set = true; c.loose = false;
}
function measure(p) {
  let rad = 0, ty = -1, maxZ = -1;
  p.top.set(0, 0, 0);
  for (let d = 0; d < ND; d++) for (const c of p.den[d]) {
    const r = Math.hypot(c.x, c.z) + R; if (r > rad) rad = r;
    if (c.z > maxZ) maxZ = c.z;
    if (c.y > ty + 1e-5 || (c.y > ty - 1e-5 && c.z > p.top.z)) { ty = c.y; p.top.set(c.x, c.y + HGT / 2, c.z); }
  }
  const cs = p.cols = [];                                          // 칩 기둥들(가운데 x, z 와 꼭대기 t) — 손·팔이 피할 때 쓴다
  for (let d = 0; d < ND; d++) for (const c of p.den[d]) {
    let o = null; for (const k of cs) if (Math.abs(k.x - c.x) < 0.007 && Math.abs(k.z - c.z) < 0.007) { o = k; break; }
    if (o) o.t = Math.max(o.t, c.y + HGT / 2); else cs.push({ x: c.x, z: c.z, t: c.y + HGT / 2 });
  }
  p.radius = rad; p.maxZ = maxZ < -0.5 ? 0 : maxZ;
  p.dirty = true; aoDirty = true;
}
/* rack: 투명 플라스틱 칩 홀더. 다섯 줄에 스무 개씩, 칩이 옆으로 누워 담긴다. 원점 = 홀더 바닥 가운데, 로컬 x 로 줄이 늘어서고 z 로 칩이 이어진다(+z 가 주인 쪽) */
const TUBE = 2 * R + 0.0018, TUBE_Y = R + 0.0034, TUBE_N = 20, H2 = Math.SQRT1_2;
function tubeSlot(t, k, yaw) {
  const s = H2 * Math.sin(yaw / 2), c = H2 * Math.cos(yaw / 2);
  S.x = (t - 2) * TUBE; S.y = TUBE_Y; S.z = (k + 0.5 - TUBE_N / 2) * HGT; S.qx = c; S.qy = s; S.qz = s; S.qw = c;
}
function layoutRack(p) {
  const own = p.den.reduce((a, l) => a + Math.ceil(l.length / TUBE_N), 0) <= 5; let t = -1, k = TUBE_N;      // 액면마다 새 줄. 줄이 모자라면 이어 담는다
  for (let d = ND - 1; d >= 0; d--) {
    if (own && p.den[d].length) k = TUBE_N;
    for (const c of p.den[d]) { if (k >= TUBE_N && t < 4) { t++; k = 0; } tubeSlot(t, Math.min(k, TUBE_N - 1), Math.random() * TAU); k++; commit(p, c, false, 0); c.j = 1; c.n = 1; }
  }
  p.epoch++; measure(p);
}
/* 줄마다 [{t, n, d (액면), list (안쪽 → 주인 쪽), x, y, z (칩들 가운데, 월드)}] */
function tubes(p) {
  const out = []; syncWorld(p);
  for (let d = 0; d < ND; d++) for (const c of p.den[d]) { const t = Math.round(c.x / TUBE) + 2, o = out.find(k => k.t === t) || (out[out.push({ t, list: [] }) - 1]); o.list.push(c); }
  for (const o of out) {
    o.list.sort((a, b) => a.z - b.z); o.n = o.list.length; o.d = o.list[0].d;
    V1.set((o.t - 2) * TUBE, TUBE_Y, (o.list[0].z + o.list[o.n - 1].z) / 2).applyMatrix4(p.group.matrixWorld); o.x = V1.x; o.y = V1.y; o.z = V1.z;
  }
  return out.sort((a, b) => a.t - b.t);
}
const LIE = new T.Quaternion(H2, 0, 0, H2);
/* 한 줄을 통째로 빼낸 묶음(누운 채). 묶음의 로컬 +y 가 칩들이 이어지는 쪽, 원점은 그 밑면 */
function takeTube(group, t) {
  const p = ensure(group), o = tubes(p).find(k => k.t === t); if (!o) return null;
  const b = new T.Group(), q = ensure(b, 'held'); b.userData.amount = 0; scene.add(b);
  b.position.set((t - 2) * TUBE, TUBE_Y, o.list[0].z - HGT / 2).applyMatrix4(group.matrixWorld); b.quaternion.copy(p.wq).multiply(LIE); b.updateMatrixWorld(); syncWorld(q);
  QT.copy(q.wq).invert();
  o.list.forEach((c, i) => {
    slotWorld(p, c); QE.premultiply(QT); const a = p.den[c.d]; a.splice(a.indexOf(c), 1); p.pend += VAL[c.d];
    c.x = c.z = 0; c.y = (i + 0.5) * HGT; c.qx = QE.x; c.qy = QE.y; c.qz = QE.z; c.qw = QE.w; c.j = 1; c.loose = false; q.den[c.d].push(c);
  });
  b.userData.amount = value(q); measure(p); measure(q); return b;
}
/* 손에 든 묶음을 그 줄의 빈 데에 누인다 */
function toTube(bunch, group, t) {
  const q = ensure(bunch), p = ensure(group), had = tubes(p).find(k => k.t === t); let k = had ? had.n : 0;
  syncWorld(q); QT.copy(p.wq).invert();
  for (const c of q.den.flat().sort((a, b) => a.y - b.y)) {
    slotWorld(q, c); QE.premultiply(QT); tubeSlot(t, k++, 0);
    c.x = S.x; c.y = S.y; c.z = S.z; c.qx = QE.x; c.qy = QE.y; c.qz = QE.z; c.qw = QE.w; c.j = 1; c.n = 1; c.set = true; c.loose = false; p.den[c.d].push(c); p.pend -= VAL[c.d];
  }
  for (const l of q.den) l.length = 0;
  measure(p); window.Chips.dispose(bunch);
}
/* 그 금액을 홀더 하나에 담을 구성(칩 100 개, 액면마다 제 줄). 다 안 들어가면 null */
const rackable = comp => comp.reduce((a, n) => a + Math.ceil(n / TUBE_N), 0) <= 5;
function rackComp(amount) {
  for (const cap of [20, 14, 9]) { const c = counts(amount, cap); if (rackable(c)) return c; }
  /* 큰돈: 1,000 한 개를 헐어 잔돈을 5 한 줄과 100 한 줄(자리가 없으면 100 만)로 남긴다. 1,000 짜리만 들고 앉으면 블라인드도 콜도 제 손으로 낼 수 없다 */
  const v = floor5(amount), k = Math.floor(v / 1000) - 1, r = v - k * 1000, s = r % 100 || 100;
  for (const c of [[s / 5, 0, (r - s) / 100, 0, k], counts(v, 4), r % 100 ? null : [0, 0, r / 100, 0, k], minCount(v)]) if (c && rackable(c)) return c;
  return null;
}

/* ───────────── 개인 칩의 칸 ─────────────
 * 개인 칩은 늘 같은 규칙으로 선다: 한 칸에 한 액면만 스무 개(FULL)까지, 앞줄(테이블 가운데 쪽)에 큰 액면(BIG 부터), 뒷줄(레일 쪽)에 작은 액면. 칸은 레일과 나란한 바둑판이고 서로 딱 붙는다(GP).
 * 칸 (i, j): i = 왼쪽부터 0…cols−1, j = 앞에서부터 0·1·2(더미 원점 = 가운데 줄 한가운데). 큰 액면은 0 → 1 → 2 줄, 작은 액면은 1 → 2 → 0 줄 순서로 쓴다(flat = 블랙잭 자리: 액면을 가리지 않고 한 줄로).
 * 나무 테두리나 베팅 선에 걸치는 칸은 쓰지 않는다. */
const GP = 2 * R + 0.0022, FULL = 20, BIG = 2;
/* 그 액면이 그 줄을 싫어하는 정도 */
const rowCost = (p, d, j) => p.flat ? [1, 0, 2][j] : d >= BIG ? [0, 1, 1.6][j] : [1.6, 0, 0.8][j];
/* 그 칸이 얼마나 뒷전인가. side = 채우기 시작하는 쪽(1 오른쪽 끝, −1 왼쪽 끝, 0 가운데부터). 나(1)는 내 카드에서 먼 쪽부터: 카드 곁 칸이 비어 있어야 쪼는 손과 팔뚝이 들어간다. 상대(−1)는 제 카드 쪽부터: 그 바깥이 이웃한 내 카드다 */
const NEAR_ = [[1.3, 0, 0], [1.3, 0.7, 0], [1.2, 0.6, 0.25]];
const cellCost = (p, d, c) => { const off = p.side > 0 ? p.wide - 1 - c.i : p.side ? c.i : Math.abs(c.i - (p.wide - 1) / 2 + 0.1); return rowCost(p, d, c.j) + 0.2 * off + (p.side > 0 && NEAR_[c.j][c.i] || 0); };
function cells(p) {
  syncWorld(p); const e = p.group.matrixWorld.elements, key = e[12].toFixed(4) + e[14].toFixed(4) + e[0].toFixed(4) + e[8].toFixed(4) + p.wide; if (p.cellKey === key) return p.cells;
  const L = [], on = onTable(p.group);
  for (let j = 0; j < 3; j++) for (let i = 0; i < p.wide; i++) { const lx = (i - (p.wide - 1) / 2) * GP, lz = (j - 1) * GP, x = e[0] * lx + e[8] * lz + e[12], z = e[2] * lx + e[10] * lz + e[14]; if (!on || offFelt(x, z) <= 0 && overLine(x, z) <= 0) L.push({ i, j, lx, lz, x, z }); }
  p.cellKey = key; return (p.cells = L);
}
/* 한 줄의 쓸 수 있는 칸들 가운데 m 개가 나란히 설 데: cost(칸 목록) 가 가장 적은 곳 */
function run(row, m, cost) { let best = null, bk = 1e9; for (let a = 0; a + m <= row.length; a++) { const w = row.slice(a, a + m); if (w[m - 1].i - w[0].i !== m - 1) continue; const k = cost(w); if (k < bk) { bk = k; best = w; } } return best; }
/* 처음부터 가지런히 쌓을 때의 칸: 기둥 cols[0…M) 에 자리(x, z)를 준다. 큰 액면부터 가장 나은 칸에 */
function seatGrid(p, M) {
  const L = cells(p).slice(), rows = [[], [], []], rest = []; let k = 0;
  if (p.flat) { const row = [1, 0, 2].map(j => L.filter(c => c.j === j)), all = cols.slice(0, M); for (const r of row) { const l = all.splice(0, r.length), w = l.length && run(r, l.length, c => Math.abs((c[0].i + c[l.length - 1].i) / 2 - (p.wide - 1) / 2 + 0.1)) || r; l.forEach((o, n) => { o.x = w[n].lx; o.z = w[n].lz; }); } rest.push(...all); }
  else {
    for (let m = 0; m < M; m++) { let b = -1, bk = 1e9; L.forEach((c, i) => { const q = cellCost(p, cols[m].d, c); if (q < bk) { bk = q; b = i; } }); if (b < 0) rest.push(cols[m]); else { const c = L.splice(b, 1)[0]; rows[c.j].push([c, cols[m]]); } }      // cols 는 큰 액면부터 들어 있다
    for (const r of rows) { const at = r.map(q => q[0]).sort((a, b) => a.i - b.i); r.map(q => q[1]).sort((a, b) => b.d - a.d || a.c - b.c).forEach((o, n) => { o.x = at[n].lx; o.z = at[n].lz; }); }      // 줄 안에서는 왼쪽이 큰 액면
  }
  for (const o of rest) { o.over = true; o.x = (k++ - (rest.length - 1) / 2) * GP; o.z = -2 * GP; }      // 칸을 다 채운 더미: 앞으로 한 줄 더
}
/* 빈 자리에 액면 번호 ds 의 기둥들을 세운다면 설 칸 [{ x, z, i, j }](월드), ds 와 같은 차례 */
function slots(group, ds) {
  const p = ensure(group), L = ds.map((d, i) => [d, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]), e = p.group.matrixWorld.elements, out = [];
  L.forEach(([d], m) => { const o = cols[m] || (cols[m] = {}); o.d = d; o.c = m; o.n = FULL; o.x = o.z = o.mess = o.lean = o.dir = 0; }); seatGrid(p, L.length);
  L.forEach(([, i], m) => { const o = cols[m]; out[i] = { x: e[0] * o.x + e[8] * o.z + e[12], z: e[2] * o.x + e[10] * o.z + e[14], i: o.x, j: o.z }; }); return out;
}
/* 지금 서 있는 기둥들을 칸에 맞추면 설 자리 → { cs, at(월드), far 가장 많이 옮기는 거리 } | null: 저마다 가까운 칸으로, 줄 안에 빈칸 없이. 남의 기둥이나 버튼이 있는 칸은 건너뛴다 */
function gridPlan(group) {
  const p = ensure(group); if (p.kind !== 'stack' || p.nfly || p.riffle) return null;
  const cs = columnsOf(p).filter(k => !k.loose), n = cs.length; if (!n) return null;
  const ob = strangers(p, p.radius + 0.12), L = cells(p).filter(c => !onButton(c.x, c.z) && ob.every(o => Math.hypot(o.x - c.x, o.z - c.z) >= PIT - 0.0004)), to = match(p, cs, L), far = k => Math.hypot(k.x - k.to.x, k.z - k.to.z);
  for (let j = 0; j < 3; j++) {
    const l = cs.filter((k, i) => to[i] && to[i].j === j && (k.to = to[i])).sort((a, b) => a.to.i - b.to.i); if (!l.length) continue;
    const w = run(L.filter(c => c.j === j), l.length, c => l.reduce((a, k, i) => a + Math.hypot(k.x - c[i].x, k.z - c[i].z), 0)); if (w) l.forEach((k, i) => { k.to = w[i]; });
  }
  const mv = cs.filter(k => k.to); if (!mv.length) return null;
  return { cs: mv, at: mv.map(k => ({ x: k.to.x, z: k.to.z })), far: Math.max(...mv.map(far)) };
}
/* (x, z) 에 선 칩이 이 더미의 앞·가운데 줄 빈칸을 덮고 있나 */
function onGrid(group, x, z) { const p = ensure(group); if (p.kind !== 'stack') return false; const st = columnsOf(p).filter(k => !k.loose); return cells(p).some(c => c.j < 2 && Math.hypot(c.x - x, c.z - z) < PIT - 0.002 && !st.some(k => Math.hypot(k.x - c.x, k.z - c.z) < R)); }
/* 기둥들을 칸에 하나씩 짝짓는다(가까운 것끼리, 그다음 바꿔서 덜 멀면 바꾼다) → 기둥마다의 칸(모자라면 undefined) */
function match(p, cs, L) {
  const to = [], used = new Set(), D = (k, c) => { const dx = k.x - c.x, dz = k.z - c.z; return dx * dx + dz * dz; }, q = [];
  cs.forEach((k, i) => L.forEach((c, j) => q.push([D(k, c) + rowCost(p, k.d, c.j) * 2e-5, i, j]))); q.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of q) if (!to[i] && !used.has(j)) { to[i] = L[j]; used.add(j); }
  for (let it = 0, go = true; go && it < 6; it++) { go = false; for (let i = 1; i < cs.length; i++) for (let j = 0; j < i; j++) if (to[i] && to[j] && D(cs[i], to[j]) + D(cs[j], to[i]) < D(cs[i], to[i]) + D(cs[j], to[j]) - 1e-7) { const t = to[i]; to[i] = to[j]; to[j] = t; go = true; } }
  return to;
}

function layout(p, anim, delay) {
  if (p.kind === 'rack') return layoutRack(p);
  const den = p.den, kind = p.kind, seed = kind === 'stack' ? p.seed : p.seed ^ Math.imul(p.epoch, 0x51ED27); let cap = kind === 'pot' && total(p) <= 120 ? 10 : FULL;
  if (kind === 'stack') for (const room = cells(p).length || 1; cap < 200 && den.reduce((a, l) => a + Math.ceil(l.length / cap), 0) > room;) cap += FULL;      // 칸이 모자랄 만큼 많으면 더 높이
  let N = 0, M = 0;
  for (let d = ND - 1; d >= 0; d--) {
    const n = den[d].length; N += n;
    for (let c = 0; c * cap < n; c++) { const o = cols[M] || (cols[M] = {}); o.d = d; o.c = c; o.n = Math.min(cap, n - c * cap); o.x = o.z = o.mess = o.lean = o.dir = 0; M++; }
  }
  if (!N) { p.siteMap = null; p.epoch++; measure(p); return; }
  if (kind === 'pot') {
    if (!p.siteMap) { p.siteMap = {}; p.nextSite = 0; p.sites = potSites(seed); }
    for (let m = 0; m < M; m++) {
      const o = cols[m], key = o.d * 64 + o.c;
      if (p.siteMap[key] === undefined) p.siteMap[key] = p.nextSite++;
      const s = p.sites[p.siteMap[key] % p.sites.length];
      o.x = s.x; o.z = s.z; o.mess = o.n <= 3 ? 1.2 : 0.4;
    }
  } else if (kind === 'bet' && N <= 5) {
    /* 던져 놓은 모양: 액면별로 한 자리씩 비뚤게 한 줄, 맨 위 칩은 가끔 미끄러져 기대거나 옆에 떨어져 있다 */
    const psi = (hash(seed, 1, 8) - 0.5) * 0.8, pitch = 2 * R + 0.002, cs = Math.cos(psi), sn = Math.sin(psi);
    for (let m = 0; m < M; m++) {
      const o = cols[m], off = (m - (M - 1) / 2) * pitch, h = hash(seed, o.d, 9);
      o.x = cs * off + (hash(seed, o.d, 10) - 0.5) * 0.003; o.z = sn * off + (hash(seed, o.d, 11) - 0.5) * 0.004;
      o.mess = 2.2;
      o.dir = psi + (hash(seed, o.d, 12) < 0.5 ? 1 : -1) * Math.PI / 2 + (hash(seed, o.d, 13) - 0.5) * 0.5;
      if (o.n >= 2 && o.n <= 4) o.lean = h < 0.42 ? 1 : h < 0.6 && o.n === 2 ? 2 : 0;
    }
  } else if (kind === 'stack') {
    seatGrid(p, M);
    for (let m = 0; m < M; m++) { const o = cols[m]; o.x += (hash(seed, o.d * 64 + o.c, 14) - 0.5) * 0.0008; o.z += (hash(seed, o.d * 64 + o.c, 15) - 0.5) * 0.0008; o.mess = 0.12; }
  } else {
    const pitch = 2 * R + 0.003, dz = pitch * 0.866, a = M <= 3 ? M : M <= 6 ? 3 : M <= 12 ? 4 : M <= 20 ? 5 : 6, rows = Math.ceil(M / a), skew = rows > 1 && M % a === 0 ? pitch / 4 : 0;       // 줄 길이가 같으면 반 칸 엇갈리게, 전체는 가운데로
    for (let m = 0; m < M; m++) {
      const o = cols[m], r = Math.floor(m / a), cnt = Math.min(a, M - r * a);
      o.x = (m - r * a - (cnt - 1) / 2) * pitch + (cnt === a && (r & 1) ? pitch / 2 : 0) - skew + (hash(seed, o.d * 64 + o.c, 14) - 0.5) * 0.0012;
      o.z = ((rows - 1) / 2 - r) * dz + (hash(seed, o.d * 64 + o.c, 15) - 0.5) * 0.0016; o.mess = o.n <= 8 ? 1 : 0.45;
    }
  }
  for (let m = 0; m < M; m++) {
    const o = cols[m], arr = den[o.d], base = o.c * cap, ck = o.d * 64 + o.c;
    const lp = hash(seed, ck, 16) * TAU, lq = hash(seed, ck, 17) * TAU, la = 0.0003 + hash(seed, ck, 18) * 0.0006;
    const jit = 0.00035 + o.mess * 0.0012;
    for (let j = 0; j < o.n; j++) {
      const k = base + j, c = arr[k], id = o.d * 4099 + k;
      const yaw = hash(seed, id, 1) * TAU, w = Math.min(1, j / 7);
      if (j === o.n - 1 && o.lean === 1) leanSlot(o.x, o.z, o.n - 1, o.dir, R * (1.25 + 0.35 * hash(seed, id, 4)), yaw);
      else if (j === o.n - 1 && o.lean === 2) flatSlot(o.x + Math.cos(o.dir) * (2 * R + 0.0015), HGT / 2, o.z + Math.sin(o.dir) * (2 * R + 0.0015), yaw);
      else {
        const jr = j ? jit * Math.sqrt(hash(seed, id, 2)) : 0, ja = hash(seed, id, 3) * TAU;
        flatSlot(o.x + Math.cos(ja) * jr + Math.sin(lp + j * 0.33) * la * w, (j + 0.5) * HGT, o.z + Math.sin(ja) * jr + Math.sin(lq + j * 0.29) * la * w, yaw);
      }
      const lone = j === o.n - 1 && o.lean;
      c.j = lone ? 0 : j; c.n = lone ? 1 : o.n - (o.lean ? 1 : 0);
      commit(p, c, anim, delay);
    }
  }
  measure(p);
}

/* ───────────── 움직이는 칩 ─────────────
 * 움직이는 칩은 전부 flights 에 있고 공용 InstancedMesh(fmesh, 월드 좌표)로 그린다. 시간 t 는 "가상 ms":
 * 실제 dt 를 P3D.speed(와 reduced 일 때 0.01)로 나눠 더하므로 빨리 감기·모션 줄이기를 그대로 따른다.
 * 도착점은 매 프레임 (목적 더미의 matrixWorld × 칩 자리)로 다시 구하므로 더미가 움직여도 따라간다. */
const TOSS = 0, CARRY = 1, SLIDE = 2, RIFF = 3;
const flights = [], waiters = [];
let fmesh = null, fcap = 0, aoDirty = true;
const QE = new T.Quaternion(), QO = new T.Quaternion(), QT = new T.Quaternion(), AX = new T.Vector3(), INV = new T.Matrix4(), V1 = new T.Vector3();
let ox = 0, oy = 0, oz = 0, tx = 0, ty = 0, tz = 0;

function newFlight(p, c, tr, mode) {
  const f = { p, c, tr, mode, t: 0, d1: 1, w: 0, d2: 0, total: 1, x0: 0, y0: 0, z0: 0, q0: new T.Quaternion(), vx: 0, vy: 0, vz: 0,
    arc: 0, dx: 0, dz: 0, sl: 0, bh: 0, uL: 1, A: 0, aL: 0, b0: 0, turns: 0, flip: 0, lag: 0, hit: false, unit: -1, rf: null, side: 0, i: 0 };
  c.fly = f; p.nfly++; flights.push(f);
  return f;
}
function dropFlight(f) {
  const i = flights.indexOf(f);
  if (i < 0) return false;
  flights[i] = flights[flights.length - 1]; flights.pop();
  if (f.c.fly === f) f.c.fly = null;
  f.p.nfly--; f.p.dirty = true; aoDirty = true;
  return true;
}
/* 비행을 중간에 없앤다(칩이 다른 곳으로 불려 가거나 더미가 다시 쌓일 때). 그 transfer 의 남은 칩 수도 줄인다 */
function kill(f) {
  if (!dropFlight(f)) return;
  if (f.rf) { if (--f.rf.left === 0) { f.p.riffle = null; f.rf.res(false); } }
  else if (f.tr && --f.tr.left === 0) f.tr.res();
}
function slotWorld(p, c) {
  const e = p.group.matrixWorld.elements;
  tx = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12]; ty = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13]; tz = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
  QE.set(c.qx, c.qy, c.qz, c.qw).premultiply(p.wq);
}
/* 칩의 지금 월드 자세 → ox,oy,oz / QO */
function world(p, c) {
  if (c.fly) evalFlight(c.fly);
  else { slotWorld(p, c); ox = tx; oy = ty; oz = tz; QO.copy(QE); }
}
function tiltBy(angle, beta) {      // 수평축(방위 beta) 둘레로 기울임을 QO 앞에 곱한다
  if (Math.abs(angle) < 1e-4) return;
  QT.setFromAxisAngle(AX.set(Math.cos(beta), 0, Math.sin(beta)), angle); QO.premultiply(QT);
}
function evalFlight(f) {
  if (f.mode === RIFF) { evalRiffle(f); return; }
  if (f.path) { f.path(Math.max(0, f.t), FLY); ox = FLY.x; oy = FLY.y; oz = FLY.z; QO.copy(FLY.q); return; }
  slotWorld(f.p, f.c);
  const t = f.t;
  if (t <= 0) { ox = f.x0; oy = f.y0; oz = f.z0; QO.copy(f.q0); return; }
  if (f.mode === TOSS) {
    const u = Math.min(1, t / f.d1), uL = f.uL, uB = uL + (1 - uL) * 0.42;
    const lx = tx - f.dx * f.sl, lz = tz - f.dz * f.sl;       // 닿는 곳: 자리보다 조금 못 미쳐 떨어져 미끄러져 들어간다
    let tilt = 0;
    if (u < uL) {
      const s = u / uL;
      ox = f.x0 + (lx - f.x0) * s; oz = f.z0 + (lz - f.z0) * s; oy = f.y0 + (ty - f.y0) * s + f.arc * 4 * s * (1 - s);
      tilt = f.A * Math.sin(Math.PI * s) + f.aL * s * s + f.flip * TAU * s;
    } else if (u < uB) {
      const s = (u - uL) / (uB - uL);
      ox = lx + (tx - lx) * 0.5 * s; oz = lz + (tz - lz) * 0.5 * s; oy = ty + f.bh * 4 * s * (1 - s);
      tilt = f.aL * (1 - s) * Math.cos(s * Math.PI * 1.5);
    } else {
      const s = (u - uB) / (1 - uB), g = 0.5 + 0.5 * (1 - (1 - s) * (1 - s));
      ox = lx + (tx - lx) * g; oz = lz + (tz - lz) * g; oy = ty;
      tilt = f.aL * 0.22 * (1 - s) * (1 - s) * Math.sin(s * 17);       // 내려앉으며 잦아드는 달그락거림
    }
    const w = 1 - (1 - u) * (1 - u);
    QO.copy(f.q0).slerp(QE, w);
    if (f.turns) { QT.set(0, Math.sin(Math.PI * f.turns * w), 0, Math.cos(Math.PI * f.turns * w)); QO.multiply(QT); }
    tiltBy(tilt, f.b0 + u * 0.9);
  } else if (f.mode === CARRY) {
    const u = Math.min(1, t / f.d1), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    ox = f.x0 + (tx - f.x0) * e; oz = f.z0 + (tz - f.z0) * e; oy = f.y0 + (ty - f.y0) * e + f.arc * Math.sin(Math.PI * e);
    QO.copy(f.q0).slerp(QE, e);
  } else {                                                      // SLIDE: 펠트 위를 미끄러져(vx,vy,vz 까지) → 잠깐 → 자리로 폴짝
    const direct = f.d2 === 0, ex = direct ? tx : f.vx, ey = direct ? ty : f.vy, ez = direct ? tz : f.vz;
    if (t < f.d1) {
      const u = t / f.d1, g = 1 - (1 - u) * (1 - u) * (1 - u) * (1 + 3 * u);      // 손이 밀어 주다 놓으면 마찰로 선다
      const sh = f.lag * 12 * (1 - u) * (1 - 3 * u) * Math.min(1, u * 10);        // 기둥 위쪽 칩은 가속 때 처지고 설 때 앞으로 쏠린다
      ox = f.x0 + (ex - f.x0) * g - f.dx * sh; oz = f.z0 + (ez - f.z0) * g - f.dz * sh;
      oy = f.y0 + (ey - f.y0) * smooth(Math.min(1, u * 3.5));
      QO.copy(f.q0); if (direct) QO.slerp(QE, g);
    } else if (direct || t < f.d1 + f.w) { ox = ex; oy = ey; oz = ez; QO.copy(direct ? QE : f.q0); }
    else {
      const v = Math.min(1, (t - f.d1 - f.w) / f.d2), e = v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v);
      ox = ex + (tx - ex) * e; oz = ez + (tz - ez) * e; oy = ey + (ty - ey) * e + f.arc * Math.sin(Math.PI * e);
      QO.copy(f.q0).slerp(QE, e);
    }
  }
}
/* 다시 쌓일 때 제자리에 있던 칩이 새 자리로 옮겨 가는 짧은 움직임(같은 높이면 미끄러지고, 높이가 바뀌면 폴짝) */
function hop(p, c, delay, arc) {
  slotWorld(p, c);
  const f = newFlight(p, c, null, CARRY);
  f.x0 = tx; f.y0 = ty; f.z0 = tz; f.q0.copy(QE);
  f.arc = arc; f.t = -(delay || 0) - c.j * 5; f.d1 = 210 + c.j * 4; f.total = f.d1; f.hit = true;
}
function sfx(name, p, vol, rate) {
  if (!window.Sfx || !Sfx.play) return;
  const now = performance.now();
  if (now - (sfx.last[name] || -1e9) < 60) return;              // 여러 transfer 가 한꺼번에 같은 소리를 겹쳐 내지 않게
  sfx.last[name] = now;
  Sfx.play(name, { pos: p.group.getWorldPosition(new T.Vector3()), vol: vol === undefined ? 1 : vol, rate: rate || 1 });
}
sfx.last = {};
function contact(f) {                                           // 칩이 펠트/더미에 닿는 순간
  f.hit = true;
  const tr = f.tr; if (!tr || !tr.snd) return;
  if (typeof tr.snd === 'string') { if (!tr.hits++) sfx(tr.snd, f.p); return; }
  if (f.mode === TOSS) { const k = tr.hits++; if (k === 0) sfx('chipBet', f.p, 1); else if (k === tr.singles - 1 && tr.singles >= 4) sfx('chipBet', f.p, 0.6, 1.12); }
  else if (f.mode === CARRY) { if (!tr.unitHit[f.unit]) { tr.unitHit[f.unit] = true; sfx('chipStack', f.p, 0.9); } }
  else if (f.d2 > 0 && !tr.merged) { tr.merged = true; sfx('chipStack', f.p, 0.6); }
}
function land(f) {
  const p = f.p, tr = f.tr;
  dropFlight(f);
  if (f.rf) { if (--f.rf.left === 0) { p.riffle = null; f.rf.res(true); } return; }
  if (!f.hit) contact(f);
  if (p.nfly === 0) fix(p);
  if (tr && --tr.left === 0) tr.res();
}
function stepFlights(dt) {
  const n0 = flights.length;
  if (n0) {
    const k = dt / (Math.max(P3D.speed, 1e-4) * (P3D.reduced ? 0.01 : 1));
    for (const p of piles) if (p.nfly) syncWorld(p);
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i], was = f.t; f.t += k;
      if (f.t >= f.total) { land(f); continue; }
      const tr = f.tr;
      if (tr && tr.snd && f.t > 0) {
        if (f.mode === SLIDE && !tr.started && was <= 0) { tr.started = true; if (tr.snd === true) sfx(tr.B.kind === 'stack' ? 'chipsWin' : 'chipsCollect', tr.A); else contact(f); }
        if (!f.hit && f.mode === TOSS && f.t >= f.uL * f.d1) contact(f);
      }
    }
  }
  const n = flights.length;
  if (!n) {
    if (fmesh && fmesh.visible) { fmesh.count = 0; fmesh.visible = false; }
    if (n0 || waiters.length) { const w = waiters.splice(0); for (const r of w) r(); }
    return;
  }
  if (!fmesh || n > fcap) {
    let cap = Math.max(128, fcap); while (cap < n) cap *= 2;
    fmesh = makeMesh(cap); fmesh.frustumCulled = false; fcap = cap; scene.add(fmesh);
  }
  const a = fmesh.instanceMatrix.array, col = fmesh.instanceColor.array;
  for (let i = 0; i < n; i++) {
    const f = flights[i]; evalFlight(f);
    f.wx = ox; f.wy = oy; f.wz = oz;
    writeMat(a, i * 16, ox, oy, oz, QO.x, QO.y, QO.z, QO.w);
    col[i * 3] = f.c.d; col[i * 3 + 1] = f.c.tint; col[i * 3 + 2] = 0;
  }
  fmesh.count = n; fmesh.visible = true; fmesh.instanceMatrix.needsUpdate = true; fmesh.instanceColor.needsUpdate = true;
}

/* ───────────── setStack / transfer ───────────── */
function stopRiffle(p) { if (p.riffle) for (let i = flights.length - 1; i >= 0; i--) if (flights[i] && flights[i].rf === p.riffle) kill(flights[i]); }
function setStack(group, amount) {
  const p = ensure(group), v = floor5(amount);
  group.userData.amount = amount;
  if (value(p) + p.pend === v) return;                       // 손이 옮기는 중인 칩까지 치면 이미 맞다
  p.pend = 0;
  if (value(p) === v) return;
  stopRiffle(p);
  /* 금액이 달라졌다 → 이 더미로 오던 칩은 버린다(기록째), 자리만 옮기던 칩은 그 자리에 놓는다 */
  for (let d = 0; d < ND; d++) {
    const arr = p.den[d];
    for (let i = arr.length - 1; i >= 0; i--) { const f = arr[i].fly; if (!f) continue; const tr = f.tr; kill(f); if (tr) arr.splice(i, 1); }
  }
  const cur = value(p);
  if (cur !== v) { if (cur > 0 && Math.abs(v - cur) <= 20) adjust(p, v); else rebuild(p, v); }
  layout(p, false, 0);
}
function transfer(from, to, fromAmount, toAmount, opt) {
  opt = opt || {};
  const A = ensure(from), B = ensure(to);
  const fly = floor5(opt.amount === undefined ? Math.max(0, toAmount - (to.userData.amount || 0)) : opt.amount);
  if (A === B || fly < 5) { if (A !== B) setStack(from, fromAmount); setStack(to, toAmount); return Promise.resolve(); }
  stopRiffle(A); stopRiffle(B);
  from.userData.amount = fromAmount; to.userData.amount = toAmount; A.pend = B.pend = 0;
  syncWorld(A); syncWorld(B); if (A.kind === 'stack' && !A.nfly && !split(A.den.map(a => a.length), fly).exact) change(from, fly);

  /* 1. from 에서 칩을 빼낸다(기둥 꼭대기부터). 지금 자세가 출발점 */
  const comp = A.den.map(a => a.length), sp = split(comp, fly), capA = A.kind === 'pot' ? 10 : 20;
  let fl = [];
  for (let d = ND - 1; d >= 0; d--) {
    const arr = A.den[d];
    let out = sp.exact ? sp.take[d] : Math.max(0, comp[d] - sp.rest[d]);
    while (out-- > 0) {
      const c = arr.pop(); world(A, c); if (c.fly) kill(c.fly);
      fl.push({ d, tint: c.tint, x: ox, y: oy, z: oz, q: QO.clone(), col: d * 64 + Math.floor(arr.length / capA), j: c.j, f: null, c: null });
    }
    if (!sp.exact) while (arr.length < sp.rest[d]) arr.push(rec(d));
  }
  if (!sp.exact) {                 // 잔돈 바꾸기: 빠진 칩의 자리를 빌려 다른 액면의 칩이 날아간다
    const src = fl; fl = [];
    V1.copy(A.top).applyMatrix4(from.matrixWorld);
    for (let d = ND - 1; d >= 0; d--) for (let k = 0; k < sp.take[d]; k++) {
      const s = src.length ? src[fl.length % src.length] : null;
      fl.push(s ? { d, tint: 0, x: s.x, y: s.y, z: s.z, q: s.q.clone(), col: s.col, j: s.j, f: null, c: null }
        : { d, tint: 0, x: V1.x, y: V1.y + HGT / 2, z: V1.z, q: A.wq.clone(), col: 0, j: 0, f: null, c: null });
    }
  }
  /* 같은 자리에 포개져 있던 칩끼리 한 기둥으로 묶는다(손으로 쌓은 더미는 기둥마다 높이가 달라, 배열 순서로 나누면 한 기둥이 둘로 갈려 같은 높이에 겹친다) */
  const cols = []; for (const m of fl) { let o = cols.find(q => Math.abs(q.x - m.x) < 0.007 && Math.abs(q.z - m.z) < 0.007); if (!o) cols.push(o = { x: m.x, z: m.z, l: [] }); o.l.push(m); }
  cols.forEach((o, i) => o.l.sort((a, b) => a.y - b.y || a.j - b.j).forEach((m, j) => { m.col = i; m.j = j; }));
  const n = fl.length;
  let style = opt.style === 'push' || opt.style === 'slide' ? opt.style : 'toss';
  if (style === 'toss' && n > 24) style = 'push';

  /* 2. to 쪽에 기록을 만들고 자리를 잡는다 */
  const wasEmpty = total(B) === 0, bRadius = B.radius;
  const tr = { left: n, res: null, A, B, snd: opt.sound === true ? true : typeof opt.sound === 'string' ? opt.sound : null, hits: 0, singles: 0, unitHit: {}, started: false, merged: false };
  const promise = new Promise(r => { tr.res = r; });
  const delay0 = opt.delay || 0, order = [];
  for (let i = 0; i < n;) {
    let e = i; while (e < n && fl[e].d === fl[i].d) e++;
    /* 낱개로 던질 때는 위 칩부터 떠나 아래 자리부터 채우고, 기둥째 옮길 때는 순서를 그대로 지킨다 */
    const single = style === 'toss' && e - i <= 5;
    for (let k = 0; k < e - i; k++) { const m = fl[single ? i + k : e - 1 - k]; m.single = single; order.push(m); }
    i = e;
  }
  for (const m of order) { m.c = rec(m.d, m.tint); B.den[m.d].push(m.c); m.f = newFlight(B, m.c, tr, style === 'toss' ? (m.single ? TOSS : CARRY) : SLIDE); m.f.x0 = m.x; m.f.y0 = m.y; m.f.z0 = m.z; m.f.q0.copy(m.q); }

  let cx = 0, cz = 0, rForm = 0;
  for (const m of fl) { cx += m.x / n; cz += m.z / n; }
  for (const m of fl) rForm = Math.max(rForm, Math.hypot(m.x - cx, m.z - cz) + R);
  const bx = to.matrixWorld.elements[12], by = to.matrixWorld.elements[13], bz = to.matrixWorld.elements[14];
  const dist = Math.hypot(bx - cx, bz - cz), ux = dist > 1e-6 ? (bx - cx) / dist : 0, uz = dist > 1e-6 ? (bz - cz) / dist : 1;
  /* 한 기둥에서 빠져나온 칩들이 펠트에 내려앉았을 때의 높이 순번 */
  const minJ = {}; for (const m of fl) if (minJ[m.col] === undefined || m.j < minJ[m.col]) minJ[m.col] = m.j;
  const adopt = style !== 'toss' && wasEmpty && B.kind !== 'pot';
  /* keep: 이미 칩이 놓인 베팅 자리로 밀 때(opt.keep) — 밀려온 덩어리는 먼저 낸 칩 바로 앞에 멎은 그대로 그 더미의 일부가 된다(스스로 폴짝 올라가지 않는다) */
  const keep = style === 'push' && !adopt && !!opt.keep && B.kind === 'bet';
  /* 널리 흩어진 기둥들을 밀 때는 두 손 사이로 모이며 간다: 모양 그대로 밀면 베팅이 제 더미 곁에 흩어져 얼마를 냈는지 알 수 없다 */
  const felt = B.kind === 'bet' && onTable(to), snug = R + PIT * 0.56 * Math.sqrt(cols.length), wide = felt && (adopt || keep) && rForm > snug * 1.3, rGo = wide ? snug * 1.1 : rForm;
  const keepGo = keep ? dist - Math.min(dist, bRadius + rGo + 0.004) : dist;
  let launchSpan = 0, end = 0, goal = null;

  if (adopt || keep) {
    /* 빈 자리로 밀어 넣으면 밀려온 모양 그대로가 그 더미의 배치가 된다 */
    const ob = strangers(B, rForm + 0.2, []).concat(keep ? columnsOf(B) : []), back = l => Math.min(...l.map(q => q.x * ux + q.z * uz)); goal = cols.map(o => ({ x: o.x + ux * keepGo, z: o.z + uz * keepGo }));
    if (wide || felt || ob.length) { spread(goal, ob, wide ? 74 : 40, felt, wide ? 0.07 : 0, cx + ux * keepGo, cz + uz * keepGo); goal.forEach((a, i) => { const all = ob.concat(goal.filter((b, j) => j !== i)); if (!all.every(o => Math.hypot(o.x - a.x, o.z - a.z) >= PIT - 0.0015)) Object.assign(a, clear(a.x, a.z, all, felt)); }); }      // 남의 기둥이나 제 남은 기둥 위에 멎지 않게
    promise.travel = back(goal) - back(cols);                   // 뒤에서 미는 손이 갈 거리
    INV.copy(to.matrixWorld).invert(); QT.copy(B.wq).invert();
    const colN = {}; for (const m of fl) colN[m.col] = (colN[m.col] || 0) + 1;
    for (const m of fl) {
      const c = m.c, j = m.j - minJ[m.col], o = cols[m.col], a = goal[m.col];
      V1.set(a.x + m.x - o.x, by + (j + 0.5) * HGT, a.z + m.z - o.z).applyMatrix4(INV);
      const yaw = 2 * Math.atan2(m.q.y, m.q.w);
      QO.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)).premultiply(QT);
      c.x = V1.x; c.y = V1.y; c.z = V1.z; c.qx = QO.x; c.qy = QO.y; c.qz = QO.z; c.qw = QO.w; c.set = true; c.j = j; c.n = colN[m.col];
    }
    measure(B);
  } else if (B.kind === 'stack' && !wasEmpty) seatIn(B, order); else layout(B, true, 0);

  if (style === 'toss') {
    let li = 0, ui = 0; const units = {};
    for (const m of order) if (m.single) tr.singles++;
    const span = tr.singles * 55;
    for (const m of order) {
      const f = m.f, c = m.c; slotWorld(B, c);
      const d = Math.hypot(tx - m.x, tz - m.z), dx = d > 1e-6 ? (tx - m.x) / d : ux, dz = d > 1e-6 ? (tz - m.z) / d : uz;
      const ms = opt.ms || clamp(300 + d * 520, 300, 700);
      if (m.single) {
        const felt = c.y < HGT && Math.abs(c.qx) + Math.abs(c.qz) < 0.01;
        f.dx = dx; f.dz = dz;
        f.arc = opt.arc === undefined ? clamp(0.03 + d * 0.07, 0.03, 0.07) * (0.85 + Math.random() * 0.3) : opt.arc;
        f.sl = felt ? Math.min(d * 0.4, 0.014 + Math.random() * 0.022) : Math.min(d * 0.2, 0.003);
        f.bh = felt ? 0.004 + Math.random() * 0.004 : 0.0012;
        f.uL = felt ? 0.68 : 0.84;
        f.d1 = ms * (felt ? 1.3 : 1.12) * (0.94 + Math.random() * 0.12);
        f.A = (0.14 + Math.random() * 0.26) * (Math.random() < 0.5 ? -1 : 1); f.aL = (Math.random() - 0.5) * 0.3;
        f.b0 = Math.atan2(dx, -dz) + (Math.random() - 0.5) * 1.2;       // 진행 방향에 수직인 수평축 ± 조금
        f.turns = d > 0.12 ? (Math.random() < 0.5 ? 1 : -1) : 0;
        f.flip = d > 0.25 && Math.random() < 0.14 ? 1 : 0;
        f.t = -(delay0 + li * 55 + Math.random() * 18); li++;
      } else {
        if (units[m.col] === undefined) units[m.col] = ui++;
        f.unit = units[m.col];
        f.arc = (opt.arc === undefined ? 0.028 : opt.arc) + 0.004 * f.unit;
        f.d1 = ms * 1.2;
        f.t = -(delay0 + span + f.unit * 95);
      }
      f.total = f.d1;
      launchSpan = Math.max(launchSpan, -f.t); end = Math.max(end, -f.t + f.total);
    }
  } else {
    /* push: 한 덩어리로 밀려와 더미 바로 앞에 서고, 칩들이 차례로 제자리에 올라간다.  slide: 기둥별로 엇갈려 출발 */
    const stop = adopt ? 0 : Math.min(dist, bRadius + rForm + 0.004), travel = dist - stop;
    const ms = opt.ms || clamp(320 + travel * 800, 320, 900);
    const colIdx = {}; let nc = 0, hi = 0;
    for (const m of fl) if (colIdx[m.col] === undefined) colIdx[m.col] = nc++;
    const hopGap = Math.min(22, 300 / n);
    for (const m of order) {
      const f = m.f, j = m.j - minJ[m.col];
      f.dx = ux; f.dz = uz; f.lag = 0.000012 * j;
      f.vx = m.x + ux * travel; f.vz = m.z + uz * travel; f.vy = by + (j + 0.5) * HGT;
      const lagMs = style === 'slide' ? colIdx[m.col] * Math.min(60, 240 / nc) : 0;
      f.t = -(delay0 + lagMs); f.d1 = ms;
      if (adopt || keep) { const o = cols[m.col], a = goal[m.col]; f.vx = a.x + m.x - o.x; f.vz = a.z + m.z - o.z; f.d2 = 0; f.w = 0; }
      else {
        if (style === 'slide') { f.vx += (cx + ux * travel - f.vx) * 0.25; f.vz += (cz + uz * travel - f.vz) * 0.25; }
        f.w = 30 + hi * hopGap - lagMs * 0.5; if (f.w < 0) f.w = 0; hi++;
        f.d2 = 190; f.arc = 0.012 + Math.random() * 0.01;
      }
      f.total = f.d1 + f.w + f.d2;
      launchSpan = Math.max(launchSpan, -f.t + 60); end = Math.max(end, -f.t + f.total);
    }
  }

  /* 3. from 을 정리한다: 남은 칩은 떠나는 칩이 다 뜬 뒤에 자리를 고친다 */
  if (A.kind === 'stack' && sp.exact) sink(A, launchSpan); else layout(A, true, launchSpan);
  if (value(A) !== floor5(fromAmount)) fix(A);
  return promise;
}
/* 사람의 더미는 손이 쌓은 그대로 둔다(다시 늘어놓지 않는다). 칩이 빠진 기둥은 제자리에서 내려앉기만 한다 */
function sink(p, delay) {
  for (const k of columnsOf(p)) k.list.forEach((c, j) => { const y = (j + 0.5) * HGT; if (Math.abs(c.y - y) > 0.0006) { hop(p, c, delay, 0); c.y = y; } c.j = j; c.n = k.n; });
  reorder(p); measure(p);
}
/* 이미 쌓아 둔 더미로 손 없이 오는 칩(카드를 들춰 보느라 손이 바쁠 때)은 제 액면의 기둥 위나 빈자리로 간다 */
function seatIn(p, order) {
  const y0 = p.group.matrixWorld.elements[13], put = [];
  for (let d = ND - 1; d >= 0; d--) for (let l = order.filter(m => m.d === d); l.length;) {
    const h = home(p.group, d, null, 1, put), k = l.splice(0, Math.max(1, Math.min(h.room, 20))), n0 = Math.round((h.base - y0) / HGT), n = n0 + k.length, at = local(p, h.x, y0, h.z), x = at.x, z = at.z;
    k.forEach((m, i) => { const c = m.c, y = Math.random() * TAU; c.x = x; c.z = z; c.y = (n0 + i + 0.5) * HGT; c.qx = c.qz = 0; c.qy = Math.sin(y / 2); c.qw = Math.cos(y / 2); c.j = n0 + i; c.n = n; c.set = true; c.loose = false; });
    const o = { x: h.x, z: h.z, base: y0, top: h.base + k.length * HGT, n, run: n, d, loose: false, list: [] }, was = put.findIndex(q => Math.hypot(q.x - h.x, q.z - h.z) < 0.012); if (was < 0) put.push(o); else put[was] = o;
  }
  measure(p);
}

/* ───────────── 손으로 옮기기 ───────────── */
const PIT = 2 * R + 0.0014;
/* 더미의 칩을 기둥으로 묶는다(액면이 섞여 있어도 한 자리에 쌓였으면 한 기둥). list 는 아래 → 위 */
function columnsOf(p) {
  const out = [];
  for (let d = 0; d < ND; d++) for (const c of p.den[d]) {
    if (c.fly) continue;
    let o = null; for (const k of out) if (Math.abs(k.lx - c.x) < 0.007 && Math.abs(k.lz - c.z) < 0.007) { o = k; break; }
    if (o) o.list.push(c); else out.push({ lx: c.x, lz: c.z, list: [c] });
  }
  syncWorld(p); const e = p.group.matrixWorld.elements;
  for (const o of out) {
    const l = o.list.sort((a, b) => a.y - b.y), c = l[0], t = l[l.length - 1];
    o.lx = c.x; o.lz = c.z; o.x = e[0] * c.x + e[8] * c.z + e[12]; o.z = e[2] * c.x + e[10] * c.z + e[14]; o.base = e[13] + c.y - HGT / 2; o.top = e[13] + t.y + HGT / 2;
    o.n = l.length; o.d = t.d; o.run = 0; while (o.run < l.length && l[l.length - 1 - o.run].d === t.d) o.run++;
    o.loose = l.some(k => k.loose); o.ref = c;
  }
  return out;
}
const local = (p, x, y, z) => V1.set(x, y, z).applyMatrix4(INV.copy(p.group.matrixWorld).invert());
/* 이 더미 둘레(원점에서 r 안)의 펠트에 서 있는 다른 더미의 기둥들. 날아오는 칩이 설 자리도 넣는다. 손에 들린 것과 홀더에 담긴 것은 뺀다. 한 걸음(30 ms) 안에서는 재 둔 것을 쓴다 */
function strangers(p, r, skip) {
  const now = performance.now(), m = p.group.matrixWorld.elements;
  if (!skip && p.nb && now >= p.nb.t && now - p.nb.t < 30 && p.nb.r >= r && Math.hypot(p.nb.x - m[12], p.nb.z - m[14]) < 0.002) return p.nb.l;
  const out = [];
  for (const q of piles) {
    if (q === p || q.kind === 'held' || q.kind === 'rack' || skip && skip.includes(q.group) || !total(q) || !inScene(q.group)) continue;
    syncWorld(q); const e = q.group.matrixWorld.elements; if (Math.hypot(e[12] - m[12], e[14] - m[14]) > r + q.radius || Math.abs(e[13] - m[13]) > 0.012) continue;
    const l = columnsOf(q); if (q.nfly) for (const a of q.den) for (const c of a) if (c.fly) { const x = e[0] * c.x + e[8] * c.z + e[12], z = e[2] * c.x + e[10] * c.z + e[14]; if (!l.some(k => Math.hypot(k.x - x, k.z - z) < 0.007)) l.push({ x, z }); }
    for (const c of l) if (Math.hypot(c.x - m[12], c.z - m[14]) < r + R) out.push(c);
  }
  if (!skip) p.nb = { t: now, r, x: m[12], z: m[14], l: out };
  return out;
}
/* 기둥이 설 자리들 at 을 고친다: 서로, 또 남의 기둥 ob 와 겹치지 않고 나무 테두리에 걸치지 않게. pull = 걸음마다 (gx, gz) 로 모이는 비율(마지막 14 걸음은 떼어 놓기만 한다). 남은 겹침(m)을 돌려준다 */
function spread(at, ob, it, wood, pull, gx, gz) {
  const G = 2 * R + 0.0014 - 1e-5, n = at.length, A = P3D.TA - 0.178, B = P3D.TB - 0.178; let w = 0;
  while (it-- > 0) {
    const go = pull && it >= 14; w = 0;
    if (go) for (const a of at) { a.x += (gx - a.x) * pull; a.z += (gz - a.z) * pull; }
    for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) {
      const a = at[i], b = at[j], dx = a.x - b.x, dz = a.z - b.z; if (dx > G || dx < -G || dz > G || dz < -G) continue;
      const d = Math.hypot(dx, dz); if (d >= G) continue;
      const u = (G - d) / 2, c = d > 1e-6 ? dx / d : Math.cos(i), s = d > 1e-6 ? dz / d : Math.sin(i); a.x += c * u; a.z += s * u; b.x -= c * u; b.z -= s * u; if (u > 1e-4) a.hit = b.hit = true; w = Math.max(w, G - d);
    }
    for (const a of at) {
      for (const o of ob) { const dx = a.x - o.x, dz = a.z - o.z; if (dx > G || dx < -G || dz > G || dz < -G) continue; const d = Math.hypot(dx, dz); if (d >= G) continue; const u = G - d; a.x += (d > 1e-6 ? dx / d : 1) * u; a.z += (d > 1e-6 ? dz / d : 0) * u; if (u > 1e-4) a.hit = true; w = Math.max(w, u); }
      if (wood) { const u = offFelt(a.x, a.z); if (u > 0) { const x = a.x / (A * A), z = a.z / (B * B), l = Math.hypot(x, z) || 1; a.x -= x / l * u; a.z -= z / l * u; a.hit = true; } }
    }
    if (w < 2e-4 && !go) break;
  }
  return w;
}
/* 손에 밀려 가는 더미의 기둥이 다른 더미의 기둥에 닿으면 뚫고 지나가지 않고 그 둘레로 비켜 흐른다. 돌려준 함수를 더미를 옮길 때마다 부른다 */
function flow(group) {
  const p = ensure(group), wood = onTable(group); let cs = null, n = 0;
  return () => {
    if (!group.parent || p.nfly || p.riffle) { cs = null; return; }
    syncWorld(p); if (!cs || n !== total(p)) { cs = columnsOf(p); n = total(p); }
    const e = group.matrixWorld.elements, ob = strangers(p, p.radius + PIT, []); let near = false; for (const k of cs) { k.x = e[0] * k.lx + e[8] * k.lz + e[12]; k.z = e[2] * k.lx + e[10] * k.lz + e[14]; k.hit = false; if (!near) near = wood && offFelt(k.x, k.z) > 0 || ob.some(o => Math.hypot(o.x - k.x, o.z - k.z) < PIT - 3e-4); }
    if (!near) return;
    spread(cs, ob, 12, wood); INV.copy(group.matrixWorld).invert();
    for (const k of cs) if (k.hit) { V1.set(k.x, e[13], k.z).applyMatrix4(INV); const dx = V1.x - k.lx, dz = V1.z - k.lz; for (const c of k.list) { c.x += dx; c.z += dz; } k.lx = V1.x; k.lz = V1.z; }
    measure(p);
  };
}
/* den 의 순서 약속(배열 끝 = 기둥 꼭대기)을 되살린다: 한 액면으로만 된 가장 높은 기둥이 맨 뒤 */
function reorder(p) {
  const cs = columnsOf(p).sort((a, b) => (a.run === a.n) - (b.run === b.n) || a.n - b.n), fl = p.den.map(l => l.filter(c => c.fly));
  for (let d = 0; d < ND; d++) p.den[d] = fl[d];
  for (const o of cs) for (const c of o.list) p.den[c.d].push(c);
}
function expect(group, amount) { const p = ensure(group); stopRiffle(p); group.userData.amount = amount; p.pend = floor5(amount) - value(p); }
function lift(group, col, n, bunch) {
  const p = ensure(group), now = columnsOf(p).find(o => o.list.indexOf(col.ref) >= 0); if (!now) return bunch || null;
  n = Math.min(n, now.n);
  const take = now.list.slice(now.n - n), base = now.top - n * HGT;
  let b = bunch;
  if (!b) { b = new T.Group(); b.position.set(now.x, base, now.z); b.userData.amount = 0; scene.add(b); ensure(b, 'held'); }
  const q = ensure(b); syncWorld(p);
  if (bunch) { for (const l of q.den) for (const c of l) c.y += n * HGT; b.position.y -= n * HGT; }
  b.updateMatrixWorld(); syncWorld(q);
  QT.copy(q.wq).invert();
  take.forEach((c, i) => {
    slotWorld(p, c); const a = p.den[c.d]; a.splice(a.indexOf(c), 1); p.pend += VAL[c.d];
    local(q, tx, base + (i + 0.5) * HGT, tz); if (bunch) { V1.x = V1.x * 0.15; V1.z = V1.z * 0.15; }
    QE.premultiply(QT); c.x = V1.x; c.y = V1.y; c.z = V1.z; c.qx = QE.x; c.qy = QE.y; c.qz = QE.z; c.qw = QE.w; c.j = 1; c.loose = false;
    q.den[c.d].push(c);
  });
  if (bunch) { const all = q.den.flat(); all.forEach(c => { c.j = 1; }); }
  b.userData.amount = value(q); reorder(p); measure(p); measure(q); if (!total(p)) { p.siteMap = null; p.epoch++; }
  return b;
}
function absorb(from, group, o) {                              // 지금 자리(월드) 그대로 다른 더미의 칩이 된다
  const q = ensure(from), p = ensure(group); syncWorld(q); syncWorld(p); QT.copy(p.wq).invert();
  const by = group.matrixWorld.elements[13], moved = [];
  for (const k of columnsOf(q)) {
    const under = columnsOf(p).find(t => Math.hypot(t.x - k.x, t.z - k.z) < 0.012);
    k.list.forEach((c, i) => {
      slotWorld(q, c); const jx = tx - k.x, jz = tz - k.z;
      local(p, (under ? under.x : k.x) + jx * 0.5, by, (under ? under.z : k.z) + jz * 0.5);
      QE.premultiply(QT);
      moved.push([c, V1.x, (under ? under.top - by : 0) + (i + 0.5) * HGT, V1.z, QE.x, QE.y, QE.z, QE.w, (under ? under.n : 0) + i, (under ? under.n : 0) + k.n]);
    });
  }
  for (const [c, x, y, z, a, b, d, w, j, n] of moved) {
    c.x = x; c.y = y; c.z = z; c.qx = a; c.qy = b; c.qz = d; c.qw = w; c.j = j; c.n = n; c.set = true; c.loose = !!(o && o.loose);
    p.den[c.d].push(c); p.pend -= VAL[c.d];
  }
  for (const l of q.den) l.length = 0;
  q.pend = 0; from.userData.amount = 0; reorder(p); measure(p); measure(q); q.siteMap = null; q.epoch++;
}
/* 기둥 몇 개(cs = columnsOf 가 준 것)를 지금 자리(월드) 그대로 다른 더미로 옮긴다 → 옮긴 금액 */
function part(from, group, cs) {
  const q = ensure(from), p = ensure(group); syncWorld(q); syncWorld(p); QT.copy(p.wq).invert(); let v = 0;
  for (const k of cs) k.list.forEach((c, i) => {
    slotWorld(q, c); local(p, tx, ty, tz); QE.premultiply(QT); q.den[c.d].splice(q.den[c.d].indexOf(c), 1); p.den[c.d].push(c); v += VAL[c.d];
    c.x = V1.x; c.y = V1.y; c.z = V1.z; c.qx = QE.x; c.qy = QE.y; c.qz = QE.z; c.qw = QE.w; c.j = i; c.n = k.n; c.set = true;
  });
  from.userData.amount -= v; group.userData.amount = (group.userData.amount || 0) + v; for (const o of [q, p]) { reorder(o); measure(o); o.siteMap = null; o.epoch++; }
  return v;
}
function landBunch(bunch, group, o) { absorb(bunch, group, o); window.Chips.dispose(bunch); }
/* 던진 묶음: 부른 순간 칩마다 제 길로 날아간다. list = [{ c 묶음의 칩 기록(columnsOf 의 list), x, z 설 자리(월드), j 그 기둥의 아래에서 몇 번째, n 그 기둥의 칩 수, yaw 멎었을 때의 각, ms 걸리는 시간, path(t, o) }, …](아래 칩부터).
 * path 는 떠난 지 t ms 뒤의 월드 자세를 o { x, y, z, q } 에 적는다(t = ms 일 때 설 자리와 같아야 한다). 금액은 Chips.expect 로 먼저 정해 둔다. 다 멎으면 resolve */
const FLY = { x: 0, y: 0, z: 0, q: new T.Quaternion() };
function fling(bunch, group, list) {
  const q = ensure(bunch), p = ensure(group), tr = { left: list.length, res: null, A: q, B: p, snd: null, hits: 0 }, pr = new Promise(r => { tr.res = r; });
  stopRiffle(p); syncWorld(p); const by = group.matrixWorld.elements[13], qi = p.wq.clone().invert();
  for (const l of list) {
    const c = l.c, a = q.den[c.d]; a.splice(a.indexOf(c), 1); p.den[c.d].push(c); p.pend -= VAL[c.d];
    local(p, l.x, by + (l.j + 0.5) * HGT, l.z); QO.set(0, Math.sin(l.yaw / 2), 0, Math.cos(l.yaw / 2)).premultiply(qi);
    c.x = V1.x; c.y = V1.y; c.z = V1.z; c.qx = QO.x; c.qy = QO.y; c.qz = QO.z; c.qw = QO.w; c.j = l.j; c.n = l.n; c.set = true; c.loose = false;
    const f = newFlight(p, c, tr, TOSS); f.path = l.path; f.d1 = f.total = l.ms; f.hit = true;
  }
  measure(p); if (!list.length) tr.res(); window.Chips.dispose(bunch); return pr;
}
/* 손안에서 모으기: 같은 더미의 기둥 list 를 col 위로 모아 한 기둥으로 만든다(ms 동안 미끄러져 들어온다). 끝나면 resolve */
function gather(group, col, list, ms) {
  const p = ensure(group), cs = columnsOf(p), into = cs.find(o => o.list.indexOf(col.ref) >= 0), tr = { left: 0, res: null, A: p, B: p, snd: null, hits: 0, singles: 0, unitHit: {}, started: true, merged: true }, pr = new Promise(r => { tr.res = r; });
  syncWorld(p); let j = into ? into.n : 0, y = into ? into.list[j - 1].y : 0; const all = into ? into.n + list.reduce((a, k) => a + k.n, 0) : 0;
  if (into) for (const k of list) {
    const o = cs.find(q => q.list.indexOf(k.ref) >= 0); if (!o || o === into) continue;
    for (const c of o.list) {
      slotWorld(p, c); const x0 = tx, y0 = ty, z0 = tz; y += HGT;
      c.x = into.lx + (c.x - o.lx) * 0.4; c.z = into.lz + (c.z - o.lz) * 0.4; c.y = y; c.j = j++; c.n = all; c.loose = true;
      const f = newFlight(p, c, tr, SLIDE); f.x0 = x0; f.y0 = y0; f.z0 = z0; f.q0.copy(QE); f.d2 = 0; f.d1 = f.total = ms || 130; f.hit = true; tr.left++;
    }
  }
  measure(p); reorder(p); if (!tr.left) tr.res();
  return pr;
}
/* 쓸어 오기: 흐트러진(loose) 기둥들을 u 쪽으로 dist 만큼 끌어온다. 손의 앞면이 지나가며 닿은 기둥부터 밀리고, 밀린 기둥은 앞의 기둥을 민다. 가지런한 기둥·남의 기둥·딜러 버튼·나무 테두리에 닿으면 그 둘레로 흐르고, 더 흐를 데가 없으면 손이 거기서 멎는다.
 * cup = 두 손을 모은 모양(바깥쪽이 그만큼 앞서 나와 칩을 가운데로 모은다. 0 = 곧은 손날 하나). done(자리들) 이 참이면 dist 에 못 미쳐도 거기서 그친다.
 * 돌려주는 값: { x, z (손 앞면이 시작하는 가운데), half (무더기의 옆 반폭), len (손이 가는 거리), to(f) f = 0…1 만큼 민 상태로 놓는다, ends() 다 끌었을 때 기둥들이 설 자리와 지금 자리 }. 쓸 칩이 없으면 null */
function rake(group, ux, uz, dist, cup, done) {
  const p = ensure(group), all = columnsOf(p), cs = all.filter(k => k.loose); if (!cs.length || p.nfly) return null; cup = cup || 0;
  const wood = onTable(group), ob = all.filter(k => !k.loose).concat(strangers(p, p.radius + 0.1)), B = window.Dealer && Dealer.button, b = B && B.visible && B.position; if (b) for (let i = 0; i < 6; i++) ob.push({ x: b.x + Math.cos(i * TAU / 6) * 0.008, z: b.z + Math.sin(i * TAU / 6) * 0.008 });
  let cx = 0, cz = 0; for (const k of cs) { cx += k.x / cs.length; cz += k.z / cs.length; }
  const vx = -uz, vz = ux, A = q => (q.x - cx) * ux + (q.z - cz) * uz, S = q => (q.x - cx) * vx + (q.z - cz) * vz, a0 = Math.min(...cs.map(A)) - R, half = Math.max(...cs.map(k => Math.abs(S(k)))) + R, L = Math.hypot(1, cup), STEP = 0.006;
  const q = cs.map(k => ({ x: k.x, z: k.z })), K = [q.map(o => [o.x, o.z])]; let len = 0;
  while (len + 0.002 < dist) {
    const d = Math.min(STEP, dist - len), U = a0 + len + d; let w = 9, deep = 9;
    for (let it = 0; it < 14 && (w > 4e-4 || deep > 4e-4); it++) {
      deep = 0;
      for (const o of q) { const s = S(o), e = (U + cup * Math.max(0, Math.abs(s) - 0.02) + R * L - A(o)) / L; if (e <= 0) continue; const m = cup && Math.abs(s) > 0.02 ? cup * Math.sign(s) : 0; o.x += (ux - vx * m) / L * e; o.z += (uz - vz * m) / L * e; if (it > 10) deep = Math.max(deep, e); else deep = 1; }
      w = spread(q, ob, 3, wood); if (it < 11 && w <= 4e-4 && deep === 1) deep = Math.max(0, ...q.map(o => (U + cup * Math.max(0, Math.abs(S(o)) - 0.02) + R * L - A(o)) / L));
    }
    if (w > 0.0016 || deep > 0.0025) break;
    len += d; K.push(q.map(o => [o.x, o.z])); if (done && done(q)) break;
  }
  if (len <= 0.012) return null;
  for (const k of cs) k.c = k.list.map(c => [c, c.x - k.lx, c.z - k.lz]);
  return { x: cx + ux * a0, z: cz + uz * a0, half, len,
    ends() { const l = K[K.length - 1]; return cs.map((k, i) => [l[i][0], l[i][1], k.x, k.z]); },
    to(f) {
      const t = clamp(f, 0, 1) * len / STEP, j = Math.min(K.length - 2, Math.floor(t)), u = Math.min(1, (t - j) / (j === K.length - 2 ? Math.max(1e-3, len / STEP - j) : 1)); syncWorld(p);
      cs.forEach((k, i) => { local(p, K[j][i][0] + (K[j + 1][i][0] - K[j][i][0]) * u, 0, K[j][i][1] + (K[j + 1][i][1] - K[j][i][1]) * u); for (const [c, x, z] of k.c) if (!c.fly) { c.x = V1.x + x; c.z = V1.z + z; } });
      measure(p); if (f >= 1) reorder(p);
    } };
}
const clear = (x, z, cs, wood) => { const fine = (a, b) => cs.every(c => Math.hypot(c.x - a, c.z - b) >= PIT - 1e-5) && !(wood && offFelt(a, b) > 0); for (let r = 0; r < 0.4; r += 0.004) { const n = Math.max(1, Math.ceil(r * 360)); for (let i = 0; i < n; i++) { const a = i / n * TAU, u = x + Math.cos(a) * r, v = z + Math.sin(a) * r; if (fine(u, v)) return { x: u, z: v }; } } return { x, z }; };
function freeSpot(group, x, z, ok, extra) {
  const p = ensure(group), cs = columnsOf(p); cs.push(...strangers(p, Math.max(0.35, p.radius + 0.1))); if (extra) cs.push(...extra);
  const wood = onTable(group), fine = (a, b) => (!ok || ok(a, b)) && cs.every(c => Math.hypot(c.x - a, c.z - b) >= PIT - 1e-5) && !(wood && offFelt(a, b) > 0);
  if (fine(x, z)) return { x, z };
  for (let r = 0.004; r < 0.3; r += 0.004) { const n = Math.ceil(r * 60 * 6); let best = null;
    for (let i = 0; i < n; i++) { const a = i / n * TAU, u = x + Math.cos(a) * r, v = z + Math.sin(a) * r; if (fine(u, v)) { best = { x: u, z: v }; break; } }
    if (best) return best; }
  return ok ? freeSpot(group, x, z, null, extra) : { x, z };      // 바라는 데에 빈자리가 없으면 적어도 다른 기둥과 겹치지 않는 데
}
/* (x, z) 에 세운 기둥이 펠트를 벗어나 나무 테두리에 걸치는 만큼(m, 0 이하 = 펠트 위). 0.178 = scene.js 의 TRACK_IN */
const offFelt = (x, z) => { const a = P3D.TA - 0.178, b = P3D.TB - 0.178; return R + 0.001 + ((x / a) * (x / a) + (z / b) * (z / b) - 1) / (Math.hypot(x / a / a, z / b / b) * 2 || 1e-9); };
/* 거기 세운 기둥이 베팅 선(scene.js 의 BET_LINE)을 밟는 만큼(m, 0 이하 = 선 안쪽) */
const overLine = (x, z) => { const a = P3D.TA - P3D.LINE, b = P3D.TB - P3D.LINE; return R + 0.002 + (1 - (x / a) * (x / a) - (z / b) * (z / b)) / (Math.hypot(x / a / a, z / b / b) * 2 || 1e-9); };
/* 밀려나는 기둥 a {x, z} 를 나무 테두리와 베팅 선 사이에 붙든다. w, l = 처음부터 그만큼 넘어 있던 것은 봐준다(m). 고친 만큼을 돌려준다 */
const pull = (a, u, A, B, s) => { if (u <= 0) return 0; const x = a.x / (A * A), z = a.z / (B * B), l = Math.hypot(x, z) || 1; a.x += s * x / l * u; a.z += s * z / l * u; return u; };
const fence = (a, w, l) => pull(a, offFelt(a.x, a.z) - w, P3D.TA - 0.178, P3D.TB - 0.178, -1) + pull(a, overLine(a.x, a.z) - l, P3D.TA - P3D.LINE, P3D.TB - P3D.LINE, 1);
const onTable = g => offFelt(g.position.x, g.position.z) < 0;      // 홀덤 테이블 위의 더미인가(블랙잭·카운터에서는 재지 않는다)
/* 딜러 버튼이 놓인 자리인가: 그 위에는 기둥을 세우지 않는다 */
const onButton = (x, z) => { const b = window.Dealer && Dealer.button, g = b && b.visible && Dealer.buttonSpot, near = q => Math.hypot(q.x - x, q.z - z) < BUTTON_R + R + 0.001; return !!b && b.visible && (near(b.position) || !!g && near(g)); };      // 지금 자리와 가고 있는 자리
/* 다음 판에 버튼이 갈 자리인가: 거기 세운 기둥은 곧 버튼 밑에 깔린다 */
const nextSpot = () => { const G = window.Game, k = G && window.Engine && G.players && G.dealer >= 0 && G.players.length === P3D.seats.length ? Engine.Hand.nextButton(G.players, G.dealer) : -1, s = P3D.seats[k]; return s && s.button; };
const near = (q, x, z) => !!q && Math.hypot(q.x - x, q.z - z) < BUTTON_R + R + 0.001;
/* 남의 카드 자리(받는 자리와 까는 자리)인가: 기둥을 세울 때 비켜 간다(좁은 자리에서는 옆 사람이 깐 패가 내 칩에 박혔다). 자리 배치마다 한 번만 재 둔다 */
let yardKey = '', yards = [], owner = new WeakMap();
function onYard(x, z, group) {
  const S = P3D.seats, key = S.length + ':' + P3D.place;
  if (key !== yardKey) { yardKey = key; owner = new WeakMap(); yards = S.map((s, k) => [0, 1].flatMap(i => [P3D.holePose(k, i), P3D.showHome(k, i)]).map(q => ({ x: q.x, z: q.z, c: Math.cos(q.ry), s: Math.sin(q.ry), w: Cards.W / 2 * (q.s || 1), h: Cards.H / 2 * (q.s || 1) }))); }
  let own = owner.get(group); if (own === undefined) { const p = group.position; let b = 0.12; own = -1; S.forEach((s, k) => { const d = Math.hypot(s.stack.x - p.x, s.stack.z - p.z); if (d < b) { b = d; own = k; } }); owner.set(group, own); }
  return own >= 0 && yards.some((l, k) => k !== own && l.some(q => { const dx = x - q.x, dz = z - q.z; return Math.hypot(Math.max(Math.abs(dx * q.c - dz * q.s) - q.w, 0), Math.max(Math.abs(dx * q.s + dz * q.c) - q.h, 0)) < R + 0.002; }));
}
/* 액면 d 를 쌓을 자리(월드) { x, z, base, room }: 덜 찬 같은 액면의 기둥 위 → 그 액면의 줄에서 이미 선 기둥 바로 옆 칸. need = 적어도 이만큼은 더 쌓을 수 있는 기둥, extra = 곧 설 기둥들.
 * fits(x, z, base) = 거기 놓을 때 손가락이 옆 기둥에 걸리는 깊이(m): 걸리면 손가락이 들어갈 만큼 칸에서 조금 비켜 놓고, 다 쌓은 뒤 손으로 모아 칸에 맞춘다(gridPlan) */
function home(group, d, fits, need, extra) {
  const p = ensure(group), cs = extra ? columnsOf(p).filter(c => !extra.some(q => Math.hypot(q.x - c.x, q.z - c.z) < 0.012)).concat(extra) : columnsOf(p), set = cs.filter(c => !c.loose);
  const part = set.filter(c => c.d === d && c.run === c.n && FULL - c.n >= (need || 1)).sort((a, b) => b.n - a.n)[0]; if (part) return { x: part.x, z: part.z, base: part.top, room: FULL - part.n };
  /* 칸은 개인 칩에만 있다. 베팅·팟에서 위의 칩을 치우거나 잔돈을 바꿀 때는 그 곁 빈 데에 세운다(칸을 찾다 못 찾으면 치우던 그 기둥에 도로 얹게 되어, 같은 칩을 집었다 놓기를 되풀이했다) */
  if (p.kind !== 'stack') { const o = p.group.matrixWorld.elements, s = freeSpot(group, o[12], o[14], (x, z) => !onButton(x, z), extra); return { x: s.x, z: s.z, base: o[13], room: FULL }; }
  const e = p.group.matrixWorld.elements, L = cells(p), nb = nextSpot(), far = strangers(p, Math.max(0.35, p.radius + 0.1)), to = match(p, set, L), at = [[], [], []], row = [0, 0, 0]; set.forEach((k, i) => { if (to[i]) { at[to[i].j][to[i].i] = k; row[to[i].j]++; } });
  const hit = (l, x, z) => l.some(c => Math.hypot(c.x - x, c.z - z) < PIT - 0.001), cand = [];
  for (const c of L) {
    if (at[c.j][c.i] || onButton(c.x, c.z) || hit(far, c.x, c.z)) continue;
    const a = at[c.j][c.i - 1], b = at[c.j][c.i + 1]; let gap = row[c.j] ? 9 : 1; if (row[c.j]) at[c.j].forEach((k, i) => { if (k) gap = Math.min(gap, Math.abs(i - c.i)); });
    /* 줄 안에서는 왼쪽이 큰 액면, 같은 액면끼리 나란히 */
    c.k = cellCost(p, d, c) + 0.2 * (gap - 1) + (a && a.d < d || b && b.d > d ? 0.12 : 0) - (a && a.d === d || b && b.d === d ? 0.1 : 0) + (hit(set, c.x, c.z) ? 0.06 : 0) + (hit(cs, c.x, c.z) ? 0.15 : 0) + (near(nb, c.x, c.z) ? 0.3 : 0) + (onYard(c.x, c.z, group) ? 3 : 0); cand.push(c);
  }
  const open = (x, z) => !hit(cs, x, z) && !hit(far, x, z) && !onButton(x, z), felt = !onTable(group) ? () => true : (x, z) => offFelt(x, z) <= 0.001 && overLine(x, z) <= 0.003; cand.sort((a, b) => a.k - b.k);
  for (const c of cand) {                            // 흐트러진 칩이 덮고 있어 놓을 데가 없는 칸은 건너뛰고 다음 칸으로
    let q = open(c.x, c.z) ? { x: c.x, z: c.z, k: fits ? Math.max(0, fits(c.x, c.z, e[13]) - 0.003) : 0 } : null;
    if (!q || q.k > 0) for (const r of [0.009, 0.018, 0.03]) {                 // 칸에서 바깥쪽(빈 쪽)으로 비켜 놓을 자리
      for (let i = 0; i < 8; i++) { const an = i * TAU / 8, x = c.x + (Math.cos(an) * e[0] + Math.sin(an) * e[8]) * r, z = c.z + (Math.cos(an) * e[2] + Math.sin(an) * e[10]) * r; if (!open(x, z) || !felt(x, z)) continue; const k = r * 0.25 + (fits ? Math.max(0, fits(x, z, e[13]) - 0.003) : 0); if (!q || k < q.k) q = { x, z, k }; }
      if (q && q.k <= r * 0.25 + 1e-6) break;
    }
    if (q) return { x: q.x, z: q.z, base: e[13], room: FULL };
  }
  /* 칸이 다 찼다: 같은 액면의 가장 낮은 기둥을 스무 개 넘게 올리고, 그도 없으면 칸 사이 빈 데 */
  const low = set.filter(c => c.d === d && c.run === c.n && 2 * FULL - c.n >= (need || 1)).sort((a, b) => a.n - b.n)[0]; if (low) return { x: low.x, z: low.z, base: low.top, room: 2 * FULL - low.n };
  const wide = (x, z) => { const u = x - e[12], v = z - e[14], lz = u * e[8] + v * e[10]; return Math.abs(u * e[0] + v * e[2]) < p.wide / 2 * GP + 0.03 && lz < 0.07 && lz > -0.2 && felt(x, z) && !onButton(x, z) && !onYard(x, z, group); }, s = freeSpot(group, e[12] - 0.04 * e[8], e[14] - 0.04 * e[10], wide, extra);
  if (wide(s.x, s.z) || !set.length) return { x: s.x, z: s.z, base: e[13], room: FULL };
  const any = set.sort((a, b) => (a.d < d) - (b.d < d) || a.n - b.n)[0]; return { x: any.x, z: any.z, base: any.top, room: FULL };      // 선 안쪽에 빈 데가 없다: 낮은 기둥 위에 얹는다
}
/* 두 손으로 양옆에서 모으기: 기둥들이 다 같이 가운데로 끌려오다 서로 닿는 데서 멎는다 */
function pack(group, wall) {
  const p = ensure(group); syncWorld(p); const e = p.group.matrixWorld.elements, gx = e[12], gz = e[14], cs = columnsOf(p), at = cs.map(k => ({ x: k.x, z: k.z })), n = at.length, G = PIT + 0.0004;
  for (let it = 0; it < 70; it++) {
    if (it < 60) for (const a of at) { a.x += (gx - a.x) * 0.05; a.z += (gz - a.z) * 0.05; }
    for (let k = 0; k < 5; k++) {
      for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) {
        const a = at[i], b = at[j], dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz); if (d >= G) continue;
        const u = (G - d) / 2, c = d > 1e-6 ? dx / d : Math.cos(i), s = d > 1e-6 ? dz / d : Math.sin(i); a.x += c * u; a.z += s * u; b.x -= c * u; b.z -= s * u;
      }
      if (wall) for (const a of at) wall(a);
    }
  }
  let r = 0; for (const a of at) r = Math.max(r, Math.hypot(a.x - gx, a.z - gz) + R);
  return { cs, at, r };
}
function squeeze(group, plan, ms) {
  const p = ensure(group); if (p.nfly || p.riffle || !plan.cs.length) return Promise.resolve();
  const tr = { left: 0, res: null, A: p, B: p, snd: null, hits: 0, singles: 0, unitHit: {}, started: true, merged: true }, pr = new Promise(r => { tr.res = r; }); syncWorld(p);
  const start = plan.cs.map(k => k.list.map(c => { slotWorld(p, c); return [c, tx, ty, tz, QE.clone()]; }));
  plan.cs.forEach((k, i) => start[i].forEach(([c, x, y, z, q]) => {
    local(p, plan.at[i].x + x - k.x, y, plan.at[i].z + z - k.z); c.x = V1.x; c.z = V1.z;
    const f = newFlight(p, c, tr, SLIDE); f.x0 = x; f.y0 = y; f.z0 = z; f.q0.copy(q); f.d2 = 0; f.d1 = f.total = ms || 160; f.hit = true; tr.left++;
  }));
  measure(p); return pr;
}
/* 팟으로 모으기: 손이 덮어 끌어온 기둥들이 이미 있는 기둥에 닿는 데서 멎는다(튀어 오르거나 다시 쌓이지 않는다) */
function sweep(from, group, amount, ms, o) {
  const A = ensure(from), B = ensure(group); syncWorld(A); syncWorld(B);
  if (A.nfly || B.riffle) return transfer(from, group, 0, amount, { style: 'slide', ms });
  const gx = B.group.matrixWorld.elements[12], gz = B.group.matrixWorld.elements[14], cs = columnsOf(A).sort((a, b) => Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
  const start = cs.map(k => k.list.map(c => { slotWorld(A, c); return [c, tx, ty, tz, QE.clone()]; }));
  /* 아직 미끄러져 오는 중인 칩들이 설 자리도 비켜 간다 */
  const put = [], me = B.group.matrixWorld.elements;
  for (const l of B.den) for (const c of l) if (c.fly) { const x = me[0] * c.x + me[8] * c.z + me[12], z = me[2] * c.x + me[10] * c.z + me[14]; if (!put.some(q => Math.hypot(q.x - x, q.z - z) < 0.007)) put.push({ x, z }); }
  put.push(...strangers(B, Math.max(0.35, B.radius + 0.1, ...cs.map(k => Math.hypot(k.x - gx, k.z - gz) + 0.1)), [from]), ...(o && o.shun || []));      // 다른 사람 칩이나 깔린 카드(shun) 위에도 서지 않는다
  const taken = columnsOf(B).concat(put), fits = (x, z) => taken.every(c => Math.hypot(c.x - x, c.z - z) >= PIT - 1e-5), sh = { x: 0, z: 0 };
  const tgt = cs.map(k => {
    let q = null;
    if (o && o.pull === 0) q = freeSpot(group, k.x, k.z, null, put);
    else {                                                       // 이미 모인 칩들 곁의 빈자리 가운데 가운데에 가깝고 온 쪽에 있는 곳
      let best = 1e9;
      for (let r = 0; r < 0.4 && r < best; r += 0.006) for (let i = 0, n = Math.max(1, Math.ceil(r * 700)); i < n; i++) {
        const a = i / n * TAU, x = gx + Math.cos(a) * r, z = gz + Math.sin(a) * r * 0.8; let w = r + 0.45 * Math.hypot(k.x - x, k.z - z); if (w < best && o && o.shy) w += o.shy(x, z);
        if (w < best && fits(x, z)) { best = w; q = { x, z }; }
      }
      q = q || freeSpot(group, k.x, k.z, null, put);
    }
    put.push(q); taken.push(q); sh.x += (q.x - k.x) / cs.length; sh.z += (q.z - k.z) / cs.length; return q;
  });
  absorb(from, group, o); group.userData.amount = amount; B.pend = floor5(amount) - value(B);
  const tr = { left: 0, res: null, A, B, snd: null, hits: 0, singles: 0, unitHit: {}, started: true, merged: true }, pr = new Promise(r => { tr.res = r; });
  cs.forEach((k, i) => start[i].forEach(([c, x, y, z, q]) => {
    local(B, tgt[i].x + (x - k.x) * 0.5, y, tgt[i].z + (z - k.z) * 0.5); c.x = V1.x; c.z = V1.z;
    const f = newFlight(B, c, tr, SLIDE); f.x0 = x; f.y0 = y; f.z0 = z; f.q0.copy(q); f.d2 = 0; f.d1 = f.total = ms || 160; f.hit = true; tr.left++;
  }));
  measure(B); if (!tr.left) tr.res();
  pr.shift = sh;
  return pr;
}
/* 자리가 없어 스무 개 넘게 올린 기둥이 있고 이제 빈칸이 났으면 { col, spot }: 넘는 만큼을 그 칸으로 옮긴다 */
function tall(group, fits) {
  const p = ensure(group); if (p.kind !== 'stack' || p.nfly || p.riffle) return null;
  const c = columnsOf(p).filter(k => k.n > FULL && !k.loose && k.run === k.n).sort((a, b) => b.n - a.n)[0]; if (!c) return null;
  const s = home(group, c.d, fits, Math.min(FULL, c.n - FULL)); return s.base < p.group.matrixWorld.elements[13] + 0.002 || s.room >= c.n - FULL && Math.hypot(s.x - c.x, s.z - c.z) > R && s.base + (c.n - FULL) * HGT <= p.group.matrixWorld.elements[13] + FULL * HGT + 0.001 ? { col: c, spot: s } : null;
}
/* 잔칩 올리기: 액면마다 caps 개를 넘는 만큼(have = 딴 데 이미 가진 개수)을 큰 칩으로 바꾼다. 손이 그 칩을 덮고 있을 때만 부른다. 바꾼 것이 있으면 true */
function colorUp(group, caps, have, need) {
  const p = ensure(group); if (p.nfly || p.riffle || p.kind === 'rack') return false; let did = false; syncWorld(p);
  /* 곧 낼 칩(need = 액면마다 몇 개)이 맨 위에 있는 기둥은 맨 나중에 건드린다: 그것부터 없애면 섞인 기둥 밑의 것을 파내야 한다 */
  const keep = new Set(); if (need) for (let d = 0; d < ND; d++) { let m = need[d]; if (m) for (const c of columnsOf(p).filter(c => c.d === d).sort((a, b) => b.run - a.run)) { if (m <= 0) break; keep.add(c.ref); m -= c.run; } }
  for (let d = 0; d < ND - 1; d++) for (let g = 0; g < 60; g++) {
    const n = p.den[d].length, over = n + (have ? have[d] : 0) - caps[d]; if (over <= 0) break;
    const up = d + 2 < ND && n >= VAL[d + 2] / VAL[d] && over > VAL[d + 2] / VAL[d] * 0.6 ? d + 2 : d + 1, m = VAL[up] / VAL[d]; if (n < m) break;
    let left = m, at = null; const pure = c => c.run === c.n && c.d === d, cs = columnsOf(p).filter(c => c.list.some(k => k.d === d)).sort((a, b) => keep.has(a.ref) - keep.has(b.ref) || pure(b) - pure(a) || a.n - b.n);
    for (const c of cs) {
      if (!left) break; const rm = c.list.filter(k => k.d === d).slice(-left), rest = c.list.filter(k => !rm.includes(k)), y0 = c.list[0].y; left -= rm.length;
      for (const k of rm) p.den[d].splice(p.den[d].indexOf(k), 1); rest.forEach((k, i) => { k.y = y0 + i * HGT; k.j = i; k.n = rest.length; });
      if (!rest.length && !at) at = { x: c.lx, y: y0, z: c.lz, loose: c.loose, n: 1 }; if (rest.length && !left && !at) at = { x: c.lx, y: y0 + rest.length * HGT, z: c.lz, loose: c.loose, n: rest.length + 1 };
    }
    if (p.kind === 'stack') { const h = home(group, up); syncWorld(p); local(p, h.x, h.base, h.z); at = { x: V1.x, y: V1.y + HGT / 2, z: V1.z, loose: false, n: h.base > P3D.TOP + 0.002 ? 2 : 1 }; }
    const k = rec(up), y = Math.random() * TAU; k.x = at.x; k.y = at.y; k.z = at.z; k.qy = Math.sin(y / 2); k.qw = Math.cos(y / 2); k.set = true; k.loose = at.loose; k.j = at.n - 1; k.n = at.n; p.den[up].push(k); did = true;
  }
  if (did) { reorder(p); measure(p); p.siteMap = null; p.epoch++; }
  return did;
}
function change(group, amount) {
  const p = ensure(group), a = floor5(amount);
  for (let g = 0; g < 4; g++) {
    const sp = split(p.den.map(l => l.length), a); if (sp.exact) return true;
    let rem = a; for (let i = ND - 1; i >= 0; i--) rem -= Math.min(p.den[i].length, Math.floor(rem / VAL[i])) * VAL[i];      // 못 맞춘 나머지
    const cs = columnsOf(p); let col = null; for (const c of cs) if (VAL[c.d] > rem && (!col || c.d < col.d)) col = c;
    if (!col || !col.d) return false;
    const c = col.list[col.n - 1], arr = p.den[c.d], m = VAL[c.d] / VAL[c.d - 1]; arr.splice(arr.indexOf(c), 1);
    const h = home(group, c.d - 1); syncWorld(p);
    for (let i = 0; i < m; i++) { const k = rec(c.d - 1); local(p, h.x, h.base + (i + 0.5) * HGT, h.z); const y = Math.random() * TAU; k.x = V1.x; k.y = V1.y; k.z = V1.z; k.qy = Math.sin(y / 2); k.qw = Math.cos(y / 2); k.set = true; k.j = h.base > P3D.TOP + 0.002 ? 1 : i; k.n = m; p.den[c.d - 1].push(k); }
    measure(p);
  }
  return false;
}

/* ───────────── 칩 셔플 묘기 ─────────────
 * 두 줄(각 n 개)을 더미 앞(주인 쪽)에 나란히 내려놓고 → 아래부터 하나씩 맞물려 한 줄로 → 위에서부터 제자리로 돌려놓는다.
 * 자세는 전부 더미 로컬 좌표로 계산하므로 더미가 움직여도 따라간다. */
const RT1 = 260, RLAG = 90, RT2 = 430, RT3 = 150, RGAP = 24, RBACK = 180;
function evalRiffle(f) {
  const rf = f.rf, c = f.c, n = rf.n, t = f.t, s01 = f.side > 0 ? 1 : 0;
  const sx = rf.x0 + f.side * (R + 0.0007), sy = (f.i + 0.5) * HGT, sz = rf.zs, hF = 2 * f.i + s01;
  let x, y, z, tilt = 0, back = 0;
  const tA = t - (s01 ? RLAG : 0), t2 = t - RT1 - RLAG, t3 = t2 - RT2 - RT3;
  if (t2 < 0) {
    const u = clamp(tA / RT1, 0, 1), e = smooth(u);
    x = c.x + (sx - c.x) * e; z = c.z + (sz - c.z) * e; y = c.y + (sy - c.y) * e + 0.022 * Math.sin(Math.PI * e);
  } else if (t3 < 0) {
    const P = clamp(t2 / RT2, 0, 1) * (n + 0.6), ei = smooth(clamp(P - f.i, 0, 1));
    let below = 0; for (let k = 0; k < f.i; k++) below += smooth(clamp(P - k, 0, 1));
    tilt = 0.13 * Math.min(1, t2 / 70) * (1 - ei);
    x = rf.x0 + f.side * (R + 0.0007) * (1 - ei); z = sz; y = (f.i + below + s01 * ei + 0.5) * HGT + R * Math.sin(tilt) * 0.7;
  } else {
    const u = clamp((t3 - (2 * n - 1 - hF) * RGAP) / RBACK, 0, 1), e = smooth(u); back = e;
    x = rf.x0 + (c.x - rf.x0) * e; z = sz + (c.z - sz) * e; y = (hF + 0.5) * HGT + (c.y - (hF + 0.5) * HGT) * e + 0.018 * Math.sin(Math.PI * e);
  }
  const m = f.p.group.matrixWorld.elements;
  ox = m[0] * x + m[4] * y + m[8] * z + m[12]; oy = m[1] * x + m[5] * y + m[9] * z + m[13]; oz = m[2] * x + m[6] * y + m[10] * z + m[14];
  QO.set(c.qx, c.qy, c.qz, c.qw);
  if (tilt) { QT.setFromAxisAngle(AX.set(0, 0, 1), -f.side * tilt); QO.premultiply(QT); }     // 안쪽 모서리가 들린다
  QO.premultiply(f.p.wq);
  if (!rf.clack && t2 > 40 && back === 0) { rf.clack = true; sfx('chipStack', f.p, 0.7, 1.15); }
}
function riffle(group) {
  const p = ensure(group);
  if (p.riffle || p.nfly) return Promise.resolve(false);
  const flat = c => !c.fly && Math.abs(c.qx) + Math.abs(c.qz) < 1e-4;
  const ok = d => { const a = p.den[d]; let k = 0; while (k < 5 && k < a.length && flat(a[a.length - 1 - k])) k++; return k; };
  let a = -1, b = -1;
  for (let d = 0; d < ND; d++) if (ok(d) >= 3) { if (a < 0) a = d; else if (b < 0) b = d; }
  let A, B, n;
  if (b >= 0) { n = Math.min(ok(a), ok(b)); A = p.den[a].slice(-n); B = p.den[b].slice(-n); }
  else {
    const d = [0, 1, 2, 3, 4].find(d => { const arr = p.den[d]; let k = 0; while (k < 10 && k < arr.length && flat(arr[arr.length - 1 - k])) k++; return k >= 6; });
    if (d === undefined) return Promise.resolve(false);
    const arr = p.den[d]; let k = 0; while (k < 10 && k < arr.length && flat(arr[arr.length - 1 - k])) k++;
    n = k >> 1; A = arr.slice(-2 * n, -n); B = arr.slice(-n);
  }
  syncWorld(p);
  return new Promise(res => {
    const rf = p.riffle = { n, left: 2 * n, res, x0: clamp(p.top.x, -0.03, 0.03), zs: p.maxZ + 2 * R + 0.014, clack: false };
    const dur = RT1 + RLAG + RT2 + RT3 + (2 * n - 1) * RGAP + RBACK;
    [A, B].forEach((list, s) => list.forEach((c, i) => {
      const f = newFlight(p, c, null, RIFF); f.rf = rf; f.side = s ? 1 : -1; f.i = i; f.total = dur; f.hit = true;
    }));
    p.dirty = true;
  });
}

/* ───────────── 접촉 그림자 ─────────────
 * 등이 바로 위에 있어 진짜 그림자는 칩 밑에 숨는다. 칩이 펠트에 "놓여" 보이게, 바닥에 닿은 칩마다 옅은 얼룩을 한 장 깐다.
 * 전부 합쳐 InstancedMesh 하나(월드 좌표). 불투명도는 인스턴스 행렬의 y 스케일 칸에 실어 보낸다(쿼드가 평면이라 안 쓰는 칸). */
let aoMesh = null, aoCap = 0, aoOn = true;
const aoMat = new T.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: 'varying vec2 vP; varying float vA;\nvoid main() { vP = position.xz; vA = instanceMatrix[1][1];\n  vec4 w = instanceMatrix * vec4( position.x, 0.0, position.z, 1.0 ); w.y = instanceMatrix[3][1];\n  gl_Position = projectionMatrix * viewMatrix * modelMatrix * w; }',
  fragmentShader: 'varying vec2 vP; varying float vA;\nvoid main() { float r = length( vP ); float a = smoothstep( 1.0, 0.3, r ); gl_FragColor = vec4( 0.0, 0.0, 0.0, vA * a * a ); }',
});
const aoGeo = (() => { const g = new T.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); return g; })();
function decal(a, i, x, y, z, size, alpha) {
  const o = i * 16;
  a[o] = size; a[o + 1] = 0; a[o + 2] = 0; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = alpha; a[o + 6] = 0; a[o + 7] = 0;
  a[o + 8] = 0; a[o + 9] = 0; a[o + 10] = size; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
}
function rebuildDecals() {
  aoDirty = false;
  let need = flights.length + buttons.length;
  for (const p of piles) if (p.vis) for (let d = 0; d < ND; d++) for (const c of p.den[d]) if (c.j === 0 && !c.fly) need++;
  if (!aoOn || !need) { if (aoMesh) { aoMesh.count = 0; aoMesh.visible = false; } return; }
  if (!aoMesh || need > aoCap) {
    let cap = Math.max(64, aoCap); while (cap < need) cap *= 2;
    if (aoMesh) { scene.remove(aoMesh); aoMesh.dispose(); }
    aoMesh = new T.InstancedMesh(aoGeo, aoMat, cap); aoMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    aoMesh.frustumCulled = false; aoMesh.renderOrder = 1; aoCap = cap; scene.add(aoMesh);
  }
  const a = aoMesh.instanceMatrix.array; let i = 0;
  for (const p of piles) {
    if (!p.vis) continue;
    const e = p.group.matrixWorld.elements;
    for (let d = 0; d < ND; d++) for (const c of p.den[d]) {
      if (c.j !== 0 || c.fly) continue;
      const h = Math.min(c.n, 14);
      decal(a, i++, e[0] * c.x + e[8] * c.z + e[12], e[13] + 0.0004, e[2] * c.x + e[10] * c.z + e[14], R * (1.5 + 0.022 * h), 0.4 + 0.018 * h);
    }
  }
  for (const f of flights) {
    const h = f.wy - f.p.group.matrixWorld.elements[13] - HGT / 2;
    if (f.wy === undefined || h > 0.014) continue;
    decal(a, i++, f.wx, f.p.group.matrixWorld.elements[13] + 0.0004, f.wz, R * 1.5, 0.4 * (1 - Math.max(0, h) / 0.014));
  }
  for (const b of buttons) {        // 딜러 버튼: 테이블 윗면(P3D.TOP)에서 떠 있는 만큼 옅어진다
    const h = b.y - BUTTON_H / 2 - P3D.TOP;
    if (b.vis && h < 0.03) decal(a, i++, b.x, P3D.TOP + 0.0004, b.z, BUTTON_R * 1.42, 0.5 * (1 - Math.max(0, h) / 0.03));
  }
  aoMesh.count = i; aoMesh.visible = i > 0; aoMesh.instanceMatrix.needsUpdate = true;
}

/* ───────────── 딜러 버튼 ───────────── */
let buttonGeo = null, buttonMat = null;
const buttons = [];
function makeButton() {
  if (!buttonGeo) {
    buttonGeo = puck(BUTTON_R, BUTTON_H, 0.0016, 40, 3, (x, z) => [0.5 + x * 0.47, 0.5 - z * 0.47], () => [0.5, 0.012]);
    const tex = P3D.canvasTex(256, 256, (g, w) => {
      g.fillStyle = '#f7f4ec'; g.fillRect(0, 0, w, w);
      g.translate(w / 2, w / 2);
      const gr = g.createRadialGradient(0, 0, 20, 0, 0, 122); gr.addColorStop(0, '#fbf9f3'); gr.addColorStop(1, '#ece7da');
      g.fillStyle = gr; disc(g, 122);
      g.strokeStyle = '#1b1815'; g.lineWidth = 3.5; ring(g, 100); g.lineWidth = 1.2; ring(g, 92);
      g.fillStyle = '#1b1815'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '800 37px "Helvetica Neue", Arial, sans-serif';
      const word = 'DEALER', sp = 25.5;
      for (let i = 0; i < word.length; i++) g.fillText(word[i], (i - (word.length - 1) / 2) * sp, 2);
      g.fillRect(-58, -30, 116, 2.4); g.fillRect(-58, 30, 116, 2.4);
      for (const y of [-52, 52]) { g.beginPath(); g.moveTo(-7, y); g.lineTo(0, y - 9); g.lineTo(7, y); g.lineTo(0, y + 9); g.closePath(); g.fill(); }
    });
    buttonMat = new T.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0 });        // 더 매끈하면 자리에 따라 등불이 비쳐 글자가 하얗게 날아간다
  }
  const m = new T.Mesh(buttonGeo, buttonMat);
  m.castShadow = true; m.receiveShadow = true;
  buttons.push({ m, x: NaN, y: 0, z: 0, vis: false });
  return m;
}

/* ───────────── 프레임 ───────────── */
P3D.onFrame(dt => {
  stepFlights(dt);
  for (const p of piles) {
    if (p.dirty) flush(p);
    const e = p.group.matrixWorld.elements, vis = inScene(p.group);
    if (e[12] !== p.mx || e[13] !== p.my || e[14] !== p.mz || e[0] !== p.mr || vis !== p.vis) { p.mx = e[12]; p.my = e[13]; p.mz = e[14]; p.mr = e[0]; p.vis = vis; aoDirty = true; }
  }
  for (const b of buttons) {
    const e = b.m.matrixWorld.elements, vis = inScene(b.m);
    if (e[12] !== b.x || e[13] !== b.y || e[14] !== b.z || vis !== b.vis) { b.x = e[12]; b.y = e[13]; b.z = e[14]; b.vis = vis; aoDirty = true; }
  }
  if (aoDirty || flights.length) rebuildDecals();
});

window.Chips = {
  DENOMS, R, HGT, BUTTON_R, BUTTON_H, onButton, counts, setStack, transfer, riffle, makeButton,
  /* 셰이더를 미리 만들 때 쓰는 칩 한 개짜리 메시(scene.js warm) */
  sample() { const m = makeMesh(1); m.count = 1; m.visible = true; return m; },
  makePile(pos, heading, opt) {
    const g = new T.Group(); g.position.copy(pos); g.rotation.y = heading || 0; g.userData.amount = 0;
    scene.add(g); const p = ensure(g, opt && opt.kind); if (opt) { p.wide = opt.cols || opt.row || 4; p.flat = !!opt.row; p.start = opt.start; p.side = opt.side || 0; }
    return g;
  },
  setKind(group, kind) { ensure(group).kind = kind; },
  setComposition(group, comp) {
    const p = ensure(group);
    stopRiffle(p);
    for (let d = 0; d < ND; d++) { for (const c of p.den[d]) if (c.fly) kill(c.fly); p.den[d].length = 0; }
    p.epoch++; p.siteMap = null;
    for (let d = 0; d < ND; d++) for (let k = comp[d] || 0; k > 0; k--) p.den[d].push(rec(d));
    group.userData.amount = value(p);
    layout(p, false, 0);
  },
  topOf(group, amount, out) {
    if (amount && amount.isVector3) { out = amount; amount = undefined; }
    const p = ensure(group); out = out || new T.Vector3();
    group.updateWorldMatrix(true, false);
    out.copy(p.top);
    if (amount) {
      const take = split(p.den.map(a => a.length), floor5(amount)).take;
      for (let d = ND - 1; d >= 0; d--) if (take[d] && p.den[d].length) { const c = p.den[d][p.den[d].length - 1]; out.set(c.x, c.y + HGT / 2, c.z); break; }
    }
    return out.applyMatrix4(group.matrixWorld);
  },
  TUBE, TUBE_Y, TUBE_N, tubes(group) { return tubes(ensure(group)); }, takeTube, toTube, rackable, rackComp,
  strangers(group, r, skip) { const p = ensure(group); syncWorld(p); return strangers(p, r || Math.max(0.35, p.radius + 0.1), skip); }, flow,
  expect, lift, gather, rake, gridPlan, slots, onGrid, land: landBunch, fling, absorb, part, sweep, pack, squeeze, freeSpot, home, tall, change, colorUp, offFelt, overLine, onTable, fence,
  sync(group) { const p = ensure(group); p.pend = 0; setStack(group, group.userData.amount); },
  neat(group) { const p = ensure(group); stopRiffle(p); p.pend = 0; rebuild(p, floor5(group.userData.amount)); layout(p, false, 0); },      // 몸짓 없이(동작 줄이기·빨리 감기) 바로 가지런히
  pending(group) { return ensure(group).pend; },
  columnsOf(group) { return columnsOf(ensure(group)); },
  loose(group) { return ensure(group).den.some(l => l.some(c => c.loose)); },
  footprint(group) { return ensure(group).radius; },
  columns(group) { return ensure(group).cols || []; },
  count(group) { return total(ensure(group)); },
  composition(group) { return ensure(group).den.map(a => a.length); },
  busy(group) { return ensure(group).nfly > 0; },
  keepPush: true,                    // transfer opt.keep 를 알아듣는다(actors.js 가 확인한다)
  settled() { return flights.length ? new Promise(r => waiters.push(r)) : Promise.resolve(); },
  dispose(group) {
    const p = states.get(group); if (!p) return;
    stopRiffle(p);
    for (let d = 0; d < ND; d++) { for (const c of p.den[d]) if (c.fly) kill(c.fly); p.den[d].length = 0; }
    if (p.mesh) { group.remove(p.mesh); p.mesh.dispose(); }
    if (group.parent) group.parent.remove(group);
    piles.splice(piles.indexOf(p), 1); states.delete(group); aoDirty = true;
  },
  get contactShadow() { return aoOn; },
  set contactShadow(b) { aoOn = !!b; aoDirty = true; },
  stats() { let chips = 0; for (const p of piles) chips += total(p); return { piles: piles.length, chips, flying: flights.length }; },
};
})();
