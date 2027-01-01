/* phone.js — 테이블 위 스마트폰: 3D 폰을 누르면 화면으로 들어 올려 앱을 쓴다.  전역: Phone
 *
 * 앱은 저마다의 파일에서 등록한다(이 파일보다 뒤에 불린다):
 *   Phone.add({
 *     id: 'talk',                      앱 이름(영문)
 *     name: '톡',                      홈 화면에 쓰는 이름(두세 글자)
 *     icon: '<svg viewBox="0 0 24 24">…</svg>',   선 아이콘(stroke = currentColor)
 *     tint: '#c98a2b',                 아이콘 바탕색
 *     order: 10,                       홈 화면 차례(작을수록 앞)
 *     open(el, arg) {},                el = 비어 있는 화면(<div class="ph-app">, 세로로 스크롤되는 칸은 앱이 만든다). arg = Phone.open(id, arg) 로 받은 값
 *     close() {},                      앱에서 나갈 때(없어도 된다). el 의 내용은 폰이 비운다
 *     back() { return false; },        뒤로: 앱 안에서 처리했으면 true(예: 대화방 → 목록)
 *     badge() { return 0; },           홈 화면 아이콘에 붙일 숫자(0 = 없음). 바뀌면 Phone.refresh()
 *     locked() { return ''; },         못 쓰는 까닭(글). 비어 있으면 쓸 수 있다
 *     hidden() { return false; },      홈 화면에서 아예 감출지
 *   })
 *   Phone.open([id[, arg]])   폰을 든다. id 가 있으면 그 앱까지 연다        Phone.close()   내려놓는다(true 를 주면 움직임 없이 바로)
 *   Phone.isOpen              들고 있나                                     Phone.app       지금 연 앱의 id(홈이면 '')
 *   Phone.title(글)           위쪽 가운데 제목을 바꾼다(앱 안에서 화면이 바뀔 때)
 *   Phone.notify({ app, title, text, arg })   알림: 들고 있으면 폰 안 위쪽에, 놓여 있으면 3D 폰 화면이 켜지고 짧은 띠가 뜬다. 누르면 그 앱이 arg 로 열린다.
 *                             내 차례일 때와 카드를 쪼는 동안에는 띠를 띄우지 않고 배지만 남긴다
 *   Phone.refresh()           배지·홈 화면을 다시 그린다
 *   Phone.store(이름[, 값])   localStorage 'p3d.ph.<이름>' 에 JSON 으로 적고 읽는다(막혀 있으면 이번 접속 동안만)
 *   Phone.called              내 차례 재촉을 폰이 맡고 있나(들고 있거나 이미 불렀다). 딜러가 두 번 부르지 않게 dealer.js 가 본다
 *   Phone.spot                테이블에 놓인 폰의 자리 { x, z, h, dots: [x, z, 반지름 …] }. 놓여 있지 않으면 null (쪼는 손과 카드·칩이 비켜 가는 데 쓴다)
 *   Phone.rise(x, z)          거기를 지나는 손이 폰 때문에 펠트에서 더 떠야 하는 높이(people.js 의 floorAt 이 더한다)
 * CSS 변수(#phone 안): --ph-bg 바탕 · --ph-card 칸 · --ph-ink 글자 · --ph-sub 흐린 글자 · --ph-line 선 · --ph-accent 강조. 앱의 CSS 는 자기 파일에서 Phone.css(글) 로 넣는다.
 * 판은 폰을 들고 있어도 그대로 흘러간다. 내 차례가 오면 폰 위쪽에 '내 차례' 띠가 뜨고, 누르면 폰을 내려놓는다.
 *
 * 차례: 놓는 자리 고르기(search) → 3D 폰(build) → 화면 속 폰(make, open, close) → 알림 → 이 파일이 만드는 앱(설정·기록·음악·지갑) */
(function () {
'use strict';
const $ = id => document.getElementById(id), T = THREE, { TOP, TA, TB } = P3D, KEY = 'p3d.ph.', mem = {}, apps = [];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, fmt = n => Math.round(n).toLocaleString('ko-KR');
function css(t) { const s = document.createElement('style'); s.textContent = t; document.head.appendChild(s); }
const store = (k, v) => { k = KEY + k; if (v === undefined) { if (k in mem) return mem[k]; try { return mem[k] = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } } mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} return v; };
const mk = (tag, cls, t) => { const e = document.createElement(tag); if (tag === 'button') e.type = 'button'; if (cls) e.className = cls; if (t !== undefined) e.textContent = t; return e; };
const svg = d => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
const overlay = () => { const o = $('overlay'); return !!o && !o.hidden; };
const guard = (f, ...a) => { try { return f(...a); } catch (e) { console.error(e); } };

/* ───────────── 놓는 자리 ─────────────
 * 내 카드 둘레의 자리들을 하나하나 재서 점수(작을수록 좋다)가 가장 낮은 데에 놓는다. 닿으면 안 되는 것은 크게, 모양새는 작게 매긴다.
 * 자리를 조절하려면 이 절의 숫자만 고치면 된다. 단위는 m 와 rad */
const SIZE = { w: 0.072, l: 0.15, t: 0.008, r: 0.0115 };
const SPOT = {
  side: 0.5, near: 0.2, far: 0.26, tilt: 1.76,      // 찾아볼 넓이: 내 카드에서 좌우 · 내 쪽 · 가운데 쪽 / 화면에서 기울어도 되는 각(1 을 넘으면 가로로 누운 것이라 한결 덜 좋게 친다)
  flat: 0.076, line: 0.337,                         // 가죽 레일이 솟기 시작하는 데(테두리에서 안쪽으로 잰 거리), 베팅 선(폰 윗변이 넘지 않게)
  best: 0.21, lean: 0.16,                           // 가장 그럴듯한 자리: 카드에서 옆으로 21cm, 밑동이 내 쪽을 보게 살짝 튼 모양
  px: 42, edge: 7,                                  // 화면에서 적어도 이만큼(px)은 되게, 화면 가장자리와 아래 HUD 에서 띄울 폭
};
/* 테두리에서 안쪽으로 잰 거리(딜러 앞의 파인 데는 빼고 잰다) */
const len = (x, z) => Math.sqrt(x * x + z * z);
function inset(x, z) {
  z -= P3D.dent(x, z); const px = Math.abs(x), pz = Math.abs(z), E = TA * TA - TB * TB; let c = 0.7071, s = 0.7071;
  for (let i = 0; i < 3; i++) {
    const ex = E * c * c * c / TA, ez = -E * s * s * s / TB, r = len(TA * c - ex, TB * s - ez), q = len(px - ex, pz - ez) || 1e-9;
    c = clamp(((px - ex) * r / q + ex) / TA, 0, 1); s = clamp(((pz - ez) * r / q + ez) / TB, 0, 1); const t = len(c, s); c /= t; s /= t;
  }
  return len(TA * c - px, TB * s - pz) * (x * x / TA / TA + z * z / TB / TB < 1 ? 1 : -1);
}
/* 비켜야 할 것 하나: 튼 네모(둘레를 r 만큼 부풀린 것. 폭이 0 이면 알약·동그라미). pad = 띄울 틈, k = 겹칠 때의 벌점 */
const block = (x, z, h, w, l, r, pad, k) => ({ x, z, w: w / 2, l: l / 2, r, c: Math.cos(h), s: Math.sin(h), pad, k });
const strip = (ax, az, bx, bz, r, pad, k) => block((ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), 0, Math.hypot(bx - ax, bz - az), r, pad, k);
const gap = (o, x, z) => { const dx = x - o.x, dz = z - o.z, u = Math.abs(dx * o.c - dz * o.s) - o.w, v = Math.abs(dx * o.s + dz * o.c) - o.l; return (u > 0 && v > 0 ? len(u, v) : Math.max(u, v)) - o.r; };
/* 내 둘레에 서 있는 개인 칩의 기둥들 */
function piles(p) { const out = []; for (const q of Game.players) if (q.stackGroup && q.stackGroup.visible && len(q.stackGroup.position.x - p.x, q.stackGroup.position.z - p.z) < 1.1) out.push(...Chips.columnsOf(q.stackGroup)); return out; }
function blocks() {
  const S = P3D.seats, me = S[0], out = [], v = new T.Vector3(), ch = s => s.cardH === undefined ? s.heading : s.cardH, sh = s => s.pileH === undefined ? s.heading : s.pileH, H = ch(me);
  const at = (a, f) => [me.cards.x + Math.cos(H) * a + Math.sin(H) * f, me.cards.z - Math.sin(H) * a + Math.cos(H) * f];      // 내 카드에서 오른쪽 a, 내 쪽 f
  const toward = (p, x, z, d) => { const l = Math.hypot(x - p.x, z - p.z) || 1; return [p.x + (x - p.x) * d / l, p.z + (z - p.z) * d / l]; };
  const shown = (i, k) => { const a = P3D.showHome(i, 0), b = P3D.showHome(i, 1); out.push(block((a.x + b.x) / 2, (a.z + b.z) / 2, a.ry, 0.16, 0.108, 0, 0.003, k)); };
  /* 내 것: 카드·칩은 넉넉한 구역으로(칩은 칸이 있는 데를 꼭 비우고, 그 둘레 22×17cm 는 되도록), 베팅·버튼·깐 패, 그리고 카드를 쪼고 들추는 두 손이 내려오는 데 */
  const GP = 0.0412, wide = (me.cols || 4) * GP;      // GP = 칩 칸 하나(chips.js)
  out.push(block(me.cards.x, me.cards.z, H, 0.16, 0.11, 0, 0.008, 60), block(me.stack.x, me.stack.z, sh(me), wide + 0.004, 3 * GP + 0.004, 0, 0.006, 60), block(me.stack.x, me.stack.z, sh(me), Math.max(0.22, wide + 0.03), 0.17, 0, 0.004, 5), block(me.bet.x, me.bet.z, 0, 0, 0, 0.05, 0.008, 60), block(me.button.x, me.button.z, 0, 0, 0, 0.026, 0.012, 60)); shown(0, 14);      // 내가 깐 패는 폰을 보고 조금 비켜 놓인다(actors.js 의 showShift)
  { const p = at(0, 0.155); out.push(block(p[0], p[1], H, 0.2, 0.2, 0, 0, 40)); for (const s of [-1, 1]) { const q = at(s * 0.135, 0.115); out.push(block(q[0], q[1], H, 0.17, 0.1, 0, 0, 14)); } }
  /* 지나가는 길: 받는 카드가 펠트를 미끄러지는 데, 칩을 내는 손(들고 넘어간다), 딴 칩을 쓸어 오는 데(dealer.js 의 landing: 9인은 내 칩 바로 앞, 5인은 팟 쪽) */
  { const c = toward(me.cards, 0.1, -0.42, 0.21), w = S.length > 5 ? [me.stack.x - me.normal.x * 0.3, me.stack.z - me.normal.z * 0.3] : toward(me.stack, P3D.spots.pot.x, P3D.spots.pot.z, 0.34); out.push(strip(me.cards.x, me.cards.z, c[0], c[1], 0.045, 0, 10), strip(me.stack.x, me.stack.z, me.bet.x, me.bet.z, 0.05, 0, 4), strip(me.stack.x, me.stack.z, w[0], w[1], 0.09, 0, 8)); }
  S.forEach((s, i) => {
    if (!i || Math.hypot(s.cards.x - me.cards.x, s.cards.z - me.cards.z) > 1.1) return;
    const n = s.cols || 4, a = (3 - n) / 2 * GP, h = sh(s);      // 상대의 칩은 제 카드 쪽 칸부터 찬다(chips.js): 세 칸은 꼭 비우고, 큰돈을 땄을 때나 쓰는 나머지는 되도록
    out.push(block(s.cards.x, s.cards.z, ch(s), 0.14, 0.105, 0, 0.006, 60), block(s.stack.x + Math.cos(h) * a, s.stack.z - Math.sin(h) * a, h, 3 * GP + 0.012, 0.15, 0, 0.004, 60), block(s.stack.x, s.stack.z, h, n * GP + 0.012, 0.15, 0, 0, 7), block(s.bet.x, s.bet.z, 0, 0, 0, 0.045, 0.004, 50), block(s.button.x, s.button.z, 0, 0, 0, 0.026, 0.004, 50)); shown(i, 30);
  });
  for (const q of piles(me.cards)) out.push(block(q.x, q.z, 0, 0, 0, 0.0195, 0.005, 60));      // 지금 서 있는 기둥
  for (const c of Scene3D.cupHolders) out.push(block(c.x, c.z, 0, 0, 0, 0.048, 0.006, 80));
  /* 딜러가 일하는 데: 칩 트레이, 그 앞에 두는 덱·번·머크와 팟 */
  { const q = P3D.spots, x = Math.max(q.deck.x, -q.muck.x) + 0.05; out.push(block(q.tray.x, q.tray.z, 0, 0.36, 0.112, 0, 0.012, 60), block(0, (q.deck.z + q.burn.z) / 2, 0, 2 * x, q.burn.z - q.deck.z + 0.09, 0, 0.006, 40)); }
  /* 쉬는 손들: 손목에서 손끝까지. 팔뚝은 폰에 닿지는 않아도 내 눈에서 볼 때 가리는 데(눈에서 테이블로 드리운 그림자)를 피한다. 지금 자세가 아니라 내려놓고 쉬는 자세로 잰다 */
  const E = View.sit, u = new T.Vector3(), under = (x, y, z) => { const k = (E.y - TOP) / Math.max(0.2, E.y - y); return [E.x + (x - E.x) * k, E.z + (z - E.z) * k]; };
  const hands = (f, k, pad, still) => { if (f && f._dbg) for (const h of ['L', 'R']) {
    const m = f._dbg.arms[h], q = m.custom || m.rest; if (!q) continue; f.group.updateMatrixWorld(); f.group.localToWorld(v.copy(q.G)); if (len(v.x - me.cards.x, v.z - me.cards.z) > 0.9) continue;
    const y = f.group.rotation.y + q.yaw, dx = Math.sin(y), dz = Math.cos(y), wx = v.x - dx * 0.085, wz = v.z - dz * 0.085; out.push(strip(wx, wz, v.x + dx * 0.05, v.z + dz * 0.05, 0.046, pad, k));
    if (still) { f.group.localToWorld(u.copy(m.S)); const d = 0.25 / (len(u.x - wx, u.z - wz) || 1), a = under(wx, TOP + 0.1, wz), b = under(wx + (u.x - wx) * d, TOP + 0.08, wz + (u.z - wz) * d); out.push(strip(a[0], a[1], b[0], b[1], 0.05, 0.004, 9)); }
  } };
  hands(window.Actors && Actors.self, 60, 0.014, true); for (const p of Game.players) hands(p.figure, 50, 0.002, true); hands(window.Dealer && Dealer.figure, 50, 0.002);      // 딜러의 팔은 늘 오가므로 가리는 것까지 따지지 않는다
  return out;
}
/* 앉은 기본 시선에서 본 화면 좌표(고개를 돌리는 중이어도 흔들리지 않게 실제 카메라 대신 식으로 푼다) */
/* 자리 하나를 잴 때마다 수만 번 불린다: 화면 크기(innerWidth 는 부를 때마다 배치를 확인한다)와 시선의 삼각함수는 aim() 이 한 번 적어 둔 것을 쓴다 */
const SC = { x: 0, y: 0, z: 0, cb: 1, sb: 0, sp: 0, cp: 1, kx: 1, ky: 1, w2: 0, h2: 0, iw: 1, ih: 1 };
function aim() {
  const e = View.sit, p = View.frame.pitch, t = Math.tan(View.frame.fov * Math.PI / 360), iw = innerWidth, ih = innerHeight;
  SC.x = e.x; SC.y = e.y; SC.z = e.z; SC.cb = Math.cos(View.base); SC.sb = Math.sin(View.base); SC.sp = Math.sin(p); SC.cp = Math.cos(p); SC.kx = ih / (2 * t); SC.ky = ih / (2 * t); SC.w2 = iw / 2 - View.insets.dx; SC.h2 = ih / 2; SC.iw = iw; SC.ih = ih;
}
function seen(x, y, z, out) {
  const S = SC, ex = x - S.x, ez = z - S.z, dx = ex * S.cb + ez * S.sb, dy = y - S.y, dz = ez * S.cb - ex * S.sb, zf = dy * S.sp - dz * S.cp, yu = dy * S.cp + dz * S.sp;
  out[0] = S.w2 + dx / zf * S.kx; out[1] = S.h2 - yu / zf * S.ky; return out;
}
const DOTS = []; for (const u of [-1, 0, 1]) for (const v of [-1, -0.6, -0.2, 0.2, 0.6, 1]) DOTS.push([u * SIZE.w / 2, v * SIZE.l / 2]);
const RING = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]], pt = [0, 0], own = block(0, 0, 0, SIZE.w, SIZE.l, 0, 0, 0);
/* (x, z) 에 h 로 놓았을 때의 점수. h = 폰의 밑동(+z)이 향하는 월드 각. 지금까지의 가장 나은 점수(top)를 넘으면 거기서 그만 센다(값싼 것부터 잰다) */
function score(list, room, x, z, h, top) {
  const c = Math.cos(h), s = Math.sin(h), me = P3D.seats[0].cards, B = View.base, W = SIZE.w / 2, L = SIZE.l / 2, dx = x - me.x, dz = z - me.z, a = dx * Math.cos(B) + dz * Math.sin(B), f = dz * Math.cos(B) - dx * Math.sin(B), sd = a < 0 ? -1 : 1;
  const g = Math.atan2(Math.sin(h + B), Math.cos(h + B)); let k = 0.07 * Math.abs(g + sd * SPOT.lean) + 0.12 * Math.max(0, Math.abs(g) - 0.9) + 0.7 * len(a - sd * SPOT.best, f), x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, m = 0, wood = 0; if (k >= top) return k;
  const at = (u, v) => inset(x + u * W * c + v * L * s, z - u * W * s + v * L * c);
  for (let i = 0; i < 4; i++) { const n = at(i & 1 ? 1 : -1, i > 1 ? 1 : -1); k += 80 * Math.max(0, SPOT.flat - n); m = Math.max(m, n); } if (k >= top) return k;
  for (const u of [-1, 1]) for (const v of [0, 0.5]) k += 80 * Math.max(0, SPOT.flat - at(u, v)); if (k >= top) return k;      // 딜러 옆의 가죽은 안으로 불룩해서 옆변 가운데도 본다
  for (const u of [-1, 1]) for (const v of [-1, 1]) { seen(x + u * W * c + v * L * s, TOP + SIZE.t, z - u * W * s + v * L * c, pt); x0 = Math.min(x0, pt[0]); x1 = Math.max(x1, pt[0]); y0 = Math.min(y0, pt[1]); y1 = Math.max(y1, pt[1]); }
  const mid = room.gap && x0 > room.gl + 2 && x1 < room.gr - 2, low = mid ? SC.ih - SPOT.edge : SC.ih - room.hud - SPOT.edge; if (mid) k += 0.002 * (Math.max(0, room.gl + 34 - x0) + Math.max(0, x1 - room.gr + 34));      // 비워 둔 가운데의 두 끝은 어둑하다
  k += 0.06 * (Math.max(0, y1 - low) + Math.max(0, SPOT.edge - x0) + Math.max(0, x1 - SC.iw + SPOT.edge)) + 0.02 * Math.max(0, room.top - y0) + room.big * Math.max(0, SPOT.px - Math.min(x1 - x0, y1 - y0));
  k += 1.2 * Math.max(0, inset(x, z) - 0.24) + 10 * Math.max(0, m - SPOT.line); own.x = x; own.z = z; own.c = c; own.s = s;
  for (let i = 0; i < list.length && k < top; i++) {
    const o = list[i]; if (len(o.x - x, o.z - z) > 0.084 + len(o.w, o.l) + o.r + o.pad) continue; let d = 9;
    for (const q of DOTS) d = Math.min(d, gap(o, x + q[0] * c + q[1] * s, z - q[0] * s + q[1] * c)); for (const q of RING) d = Math.min(d, gap(own, o.x + q[0] * o.w * o.c + q[1] * o.l * o.s, o.z - q[0] * o.w * o.s + q[1] * o.l * o.c) - o.r);
    k += o.k * Math.max(0, o.pad - d);
  }
  if (k >= top) return k; for (const d of DOTS) if (inset(x + d[0] * c + d[1] * s, z - d[0] * s + d[1] * c) < 0.178) wood++;
  k += 0.05 * (1 - wood / DOTS.length); if (k >= top) return k;      // 나무 띠 위가 가장 그럴듯하다
  for (const [u, v] of RIM) k += 0.09 * veiled(x + u * W * c + v * L * s, z - u * W * s + v * L * c); return k;
}
/* 폰 가장자리의 한 점이 내 눈과의 사이에 솟은 가죽 쿠션에 가려지나(딜러 바로 옆자리에서는 쿠션이 내 앞까지 휘어 들어온다) */
const RIM = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, 0], [1, 0], [0, 1]];
function veiled(x, z) {
  const E = View.sit, d = len(E.x - x, E.z - z) || 1, dx = (E.x - x) / d, dz = (E.z - z) / d, up = (E.y - TOP) / d;
  for (let t = 0.015; t < 0.17; t += 0.02) { const q = inset(x + dx * t, z + dz * t) / 0.074; if (q < 0) break; const h = 1 - q * q; if (h > 0 && 0.06 * Math.pow(h, 0.31) > SIZE.t + up * t) return 1; } return 0;
}
/* 화면의 형편. gl·gr = 눕힌 휴대폰에서 HUD 가 비워 둔 가운데의 두 끝(내 정보의 글이 가장 길 때로 친다: 글자가 바뀔 때마다 폰이 자리를 옮기지 않게) */
const sight = () => { const r = document.documentElement.style, n = k => parseFloat(r.getPropertyValue(k)) || 0, gap = document.body.classList.contains('gap'), c = gap && $('myCards'); return { hud: n('--hudH') || 92, gl: Math.max(n('--gl'), c ? Math.round(c.getBoundingClientRect().right) + 164 : 0), gr: n('--gr') || innerWidth, gap, top: Math.min(130, innerHeight * 0.3), big: innerHeight > innerWidth ? 0.05 : 0.006 }; };
/* 가장 나은 자리 { x, z, h, k } 를 찾는다. was = 지금 자리(크게 나아지지 않으면 옮기지 않는다). 재어 볼 자리가 만 군데쯤이라 한 줄 재고 쉬었다가(yield) 다음 프레임에 잇는다 */
function* search(was) {
  aim(); let rows = 0; const list = blocks(), room = sight(), me = P3D.seats[0].cards, B = View.base, c = Math.cos(B), s = Math.sin(B); let best = { k: 1e9 }, fair = [];
  for (let i = 0; i <= SPOT.side * 50; i++) for (const e of [-1, 1]) {      // 그럴듯한 데서 먼 데로: 나은 점수가 일찍 나와야 나머지를 빨리 넘긴다
    const w = SPOT.best + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.02, a = e * w; if (w < 0 || w > SPOT.side) continue;
    for (let f = -SPOT.far; f <= SPOT.near; f += 0.02) {
      const x = me.x + a * c - f * s, z = me.z + a * s + f * c; if (inset(x, z) < 0.1) continue;
      for (let t = -SPOT.tilt; t <= SPOT.tilt; t += 0.16) { const k = score(list, room, x, z, t - B, best.k + 0.2); if (k < best.k + 0.2) { const o = { x, z, h: t - B, k }; fair.push(o); if (k < best.k) best = o; } }
      if (++rows % 6 === 0) { yield; aim(); }      // 여섯 줄마다 쉰다: 느린 폰에서도 한 번에 1 ms 를 크게 넘기지 않게
    }
    yield; aim();
  }
  /* 나은 것 몇 군데(서로 떨어진 데)를 조금씩 옮기고 틀어 본다: 성긴 눈금에 걸리지 않은 좁은 자리도 놓치지 않게 */
  const tops = []; for (const o of fair.sort((a, b) => a.k - b.k)) if (tops.length < 5 && tops.every(q => len(q.x - o.x, q.z - o.z) > 0.045 || Math.abs(q.h - o.h) > 0.5)) tops.push(o);
  for (let b of tops) {
    for (let d = 0.01, t = 0.08, n = 0; n < 10; n++) { const o = b; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let e = -1; e <= 1; e++) { const h = o.h + e * t, k = Math.abs(h + B) > SPOT.tilt + 0.1 ? 9 : score(list, room, o.x + i * d, o.z + j * d, h, b.k); if (k < b.k) b = { x: o.x + i * d, z: o.z + j * d, h, k }; } if (n % 2) { d /= 2; t /= 2; } }
    if (b.k < best.k) best = b; yield; aim();
  }
  if (was) { const k = score(list, room, was.x, was.z, was.h, 1e9); if (k < best.k + 0.06) return { x: was.x, z: was.z, h: was.h, k }; }
  return best;
}

/* ───────────── 3D 폰 ───────────── */
const SW = 360, SH = 750, GLOW = 0.8, WAKE = 5200, FONT = '"IBM Plex Sans KR","Apple SD Gothic Neo",sans-serif';
let ph = null, glass = null, scr = null, spot = null, next = null, job = null, seatKey = 0, sightKey = '', tick = 0, pocket = 1, lit = 0, litTo = 0, litTill = 0, over = false, begun = false;      // pocket = 0 테이블 위 ~ 1 주머니 속
const two = n => String(n).padStart(2, '0'), clock = d => d.getHours() + ':' + two(d.getMinutes()), day = d => (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + '일월화수목금토'[d.getDay()] + '요일';
/* 가운데가 원점이고 모서리가 둥근 네모 */
function slab(w, l, r) { const s = new T.Shape(), x = w / 2, y = l / 2, q = Math.PI / 2; s.moveTo(r - x, -y); s.lineTo(x - r, -y); s.absarc(x - r, r - y, r, -q, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, q); s.lineTo(r - x, y); s.absarc(r - x, y - r, r, q, 2 * q); s.lineTo(-x, r - y); s.absarc(r - x, r - y, r, 2 * q, 3 * q); return s; }
function join(list) {                                     // 한 번에 그리게 한 덩어리로
  const out = new T.BufferGeometry(); list = list.map(g => g.index ? g.toNonIndexed() : g);
  for (const [k, n] of [['position', 3], ['normal', 3]]) { const a = new Float32Array(list.reduce((m, g) => m + g.attributes[k].array.length, 0)); let i = 0; for (const g of list) { a.set(g.attributes[k].array, i); i += g.attributes[k].array.length; } out.setAttribute(k, new T.BufferAttribute(a, n)); }
  return out;
}
/* 뒤판이 아래, 화면이 위. 폰의 윗변이 −z */
function build() {
  const { w, l, t, r } = SIZE, e = 0.0015, flat = -Math.PI / 2, body = new T.ExtrudeGeometry(slab(w - 2 * e, l - 2 * e, r - e), { depth: t - 2 * e, bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 4, curveSegments: 10 });
  body.rotateX(flat); body.translate(0, e, 0);
  const key = (x, z, len) => { const g = new T.BoxGeometry(0.0012, 0.0026, len); g.translate(x, t / 2, z); return g; };
  const metal = new T.Mesh(join([body, key(w / 2, -0.024, 0.017), key(-w / 2, -0.034, 0.011), key(-w / 2, -0.020, 0.011)]), new T.MeshStandardMaterial({ color: 0x6f6b64, metalness: 0.5, roughness: 0.58, envMapIntensity: 0.9 }));
  const m = 0.0017, face = new T.ShapeGeometry(slab(w - 2 * m, l - 2 * m, r - m), 10), p = face.attributes.position, uv = face.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (w - 2 * m) + 0.5, p.getY(i) / (l - 2 * m) + 0.5);
  face.rotateX(flat); face.translate(0, t + 0.00025, 0);
  scr = {}; scr.tex = P3D.canvasTex(SW, SH, g => { scr.g = g; g.fillRect(0, 0, SW, SH); });
  glass = new T.Mesh(face, new T.MeshPhysicalMaterial({ color: 0, metalness: 0, roughness: 0.05, reflectivity: 0.18, envMapIntensity: 1, emissive: 0xffffff, emissiveMap: scr.tex, emissiveIntensity: 0 }));      // 되비침은 작고 또렷하게: 천장 등이 비쳐도 화면 글이 보인다
  metal.castShadow = metal.receiveShadow = glass.receiveShadow = true; ph = new T.Group(); ph.add(metal, glass); ph.visible = false; P3D.scene.add(ph);
}
/* 켜졌을 때의 화면: 시계와 날짜, 그리고 알림 한 장. 멀리서도 보이게 크게 */
function paint(card) {
  const g = scr.g, d = new Date(), box = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const cut = (t, w) => { t = String(t || ''); while (t.length > 1 && g.measureText(t).width > w) t = t.replace(/…$/, '').slice(0, -1) + '…'; return t; };
  g.save(); g.fillStyle = '#000'; g.fillRect(0, 0, SW, SH); box(10, 10, SW - 20, SH - 20, 44); g.clip();
  const b = g.createLinearGradient(0, 0, 0, SH); b.addColorStop(0, '#0b2018'); b.addColorStop(0.6, '#0f3022'); b.addColorStop(1, '#091a13'); g.fillStyle = b; g.fillRect(0, 0, SW, SH);
  g.beginPath(); g.ellipse(SW / 2, SH + 90, 300, 250, 0, 0, 7); g.fillStyle = '#17603f'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#d6a94a'; g.stroke();
  g.fillStyle = '#000'; g.beginPath(); g.arc(SW / 2, 38, 11, 0, 7); g.fill();
  g.textAlign = 'center'; g.fillStyle = '#f7f1e4'; g.font = '600 124px ' + FONT; g.fillText(I18n.t(clock(d)), SW / 2, 212); g.font = '500 34px ' + FONT; g.fillStyle = '#d8d0c0'; g.fillText(day(d), SW / 2, 268);
  if (card) {
    box(26, 316, SW - 52, 148, 28); g.fillStyle = card.hot ? '#d6a94a' : '#2b2622'; g.fill(); g.textAlign = 'left'; g.fillStyle = card.hot ? '#1b1512' : '#f3ecdd';
    g.font = '600 38px ' + FONT; g.fillText(I18n.t(cut(card.t, SW - 100)), 50, 378); g.font = '500 33px ' + FONT; if (!card.hot) g.fillStyle = '#c9c0b0'; g.fillText(cut(card.s, SW - 100), 50, 432);
  }
  box(SW / 2 - 62, SH - 34, 124, 7, 3.5); g.fillStyle = 'rgba(247,241,228,.8)'; g.fill(); g.restore(); scr.tex.needsUpdate = true;
}
/* 놓인 폰의 화면을 켠다: 잠깐 뒤에 저절로 꺼진다 */
function wake(card, ms) { if (!ph || !spot || box || pocket) return; paint(card); litTo = 1; litTill = performance.now() + (ms || WAKE); if (P3D.reduced) lit = 1; }
function sleepNow() { litTo = lit = 0; if (glass) glass.material.emissiveIntensity = 0; }

build();                                                  // 미리 만들어 장면에 넣어 둔다: 셰이더와 화면 그림이 게임을 시작할 때 함께 준비된다(scene.js 의 warm)

/* 놓을 자리와 주머니: 어디쯤에 어떤 자세로 있는지 */
const P0 = new T.Vector3(), P1 = new T.Vector3(), soft = t => t * t * (3 - 2 * t);
/* 카운터 앞에서도 폰을 카운터 위에 올려 둔다(테이블의 자리 spot 은 그대로 두고, 놓는 곳만 바꾼다) */
const cage = () => Lounge.here === 'cage', off = () => !!Lounge.here && !cage(); let atCage = false, cs = null;
function lay() {
  const e = soft(pocket);
  if (atCage) {
    if (!cs) cs = Counter.phoneAt(); const c = View.cur.pos; P0.set(cs.x, TOP + 0.0004, cs.z); P1.set(cs.x + (c.x - cs.x) * 0.7, TOP - 0.3, cs.z + (c.z - cs.z) * 0.7);
    ph.position.lerpVectors(P0, P1, e); ph.position.y += Math.sin(Math.PI * Math.min(1, e * 1.6)) * 0.03; ph.rotation.set(e * 0.9, cs.h, 0, 'YXZ'); return;
  }
  const n = P3D.seats[0].normal; P0.set(spot.x, TOP + 0.0004, spot.z); P1.set(View.sit.x + n.x * 0.16, View.sit.y - 0.36, View.sit.z + n.z * 0.16);
  ph.position.lerpVectors(P0, P1, e); ph.position.y += Math.sin(Math.PI * Math.min(1, e * 1.6)) * 0.03; ph.rotation.set(e * 0.9, spot.h + (Math.atan2(n.x, n.z) - spot.h) * e, 0, 'YXZ');
}
function settle() {                                       // 자리를 새로 찾는다(찾는 동안 폰은 주머니에)
  seatKey = P3D.place + P3D.seats.length * 16; spot = next = null; pocket = 1; sleepNow(); job = search(null);
}
P3D.onFrame((dt, now) => {
  if (!Game.players.length) return;
  if (!begun) { begun = true; settle(); const h = View.hover; View.hover = (x, y) => { const on = hit(x, y); if (on !== over) { over = on; P3D.canvas.classList.toggle('ph-over', on); } if (h) h(x, y); }; }
  if (seatKey !== P3D.place + P3D.seats.length * 16) settle();
  if ((tick -= dt) < 0 && !Lounge.here) {                 // 화면이나 HUD 의 모양이 바뀌었으면 자리를 다시 견준다
    tick = 500; const r = sight(), k = [innerWidth, innerHeight, Math.round(r.hud / 12), r.gap, Math.round(r.gl / 12), Math.round(r.gr / 12)].join(); if (k !== sightKey) { sightKey = k; if (!job) job = search(spot); }
  }
  if (job) { const t = performance.now(); let r; do r = job.next(); while (!r.done && performance.now() - t < 1.2); if (r.done) { job = null; const s = r.value; next = !s || s.k > 2 || spot && len(s.x - spot.x, s.z - spot.z) < 0.004 && Math.abs(s.h - spot.h) < 0.02 ? null : s; } }
  if (next && (!spot || pocket === 1)) { spot = next; next = null; dots(); }      // 자리를 옮길 때는 주머니에 넣었다가 새 자리에 꺼내 놓는다
  if (spot && !Lounge.here) clearWay(dt);
  if (pocket === 1) atCage = cage();
  const put = atCage ? cage() && !Lounge.moving && !Lounge.leaving && !!spot : spot && !next && !tuck && !(job && pocket === 1) && !Lounge.here && !Lounge.leaving, was = pocket;
  pocket = clamp(pocket + (put ? -1 : 1) * (P3D.reduced || document.body.classList.contains('away') ? 1 : dt / 420), 0, 1);
  const see = !!spot && pocket < 1 && !box && !landing; if (ph.visible !== see) { ph.visible = see; if (see) lay(); } else if (see && pocket !== was) lay();
  if (!see) { if (lit) sleepNow(); return; }
  if (litTo && now > litTill) litTo = 0;
  if (lit !== litTo) { lit += clamp(litTo - lit, -dt / 260, dt / 140); glass.material.emissiveIntensity = GLOW * lit; }
});
/* 사람들이 자리를 잡고 손을 내려놓은 뒤에 한 번 더 견준다(훨씬 나은 데가 있을 때만 옮긴다) */
let fresh = true; P3D.on('table', () => { fresh = true; if (begun && !job) job = search(spot); }); P3D.on('dealt', () => { if (fresh && begun && !job && !Lounge.here) { fresh = false; job = search(spot); } });
/* 칩이 불어나 폰에 닿았으면 다음 판을 시작할 때 다른 데로 옮긴다 */
const mind = () => { own.x = spot.x; own.z = spot.z; own.c = spot.c; own.s = spot.s; }, crowd = () => { mind(); if (piles(spot).some(q => gap(own, q.x, q.z) < 0.022)) job = search(spot); };
P3D.on('hand', () => { if (spot && !tuck && !job && !Lounge.here) crowd(); });
/* 딴 칩을 내 앞으로 쓸어 올 길(밀려온 자리에서 내 카드 자리까지: actors.js 의 sweepIn)에 폰이 있으면 칩을 다 쌓을 때까지 주머니에 넣어 둔다(tuck) */
let tuck = false, heapT = 0;
function clearWay(dt) {
  const g = Game.players[0].stackGroup; if (!g || P3D.reduced || !Chips.loose(g)) { if (tuck) { tuck = false; if (!job) crowd(); } heapT = 0; return; }
  if (tuck || (heapT -= dt) > 0) return; heapT = 100;
  const cs = Chips.columnsOf(g).filter(c => c.loose), to = P3D.seats[0].cards; let x = 0, z = 0, n = 0, out = false; for (const c of cs) { x += c.x / cs.length; z += c.z / cs.length; n += c.n; if (Chips.overLine(c.x, c.z) > 0.004) out = true; }
  const way = out && (cs.length > 2 || n > 20) ? [0, 0.2, 0.4, 0.6, 0.8, 1, 1.15] : [0]; mind(); tuck = cs.some(c => way.some(t => gap(own, c.x + (to.x - x) * t, c.z + (to.z - z) * t) < Chips.R + 0.006));
}
/* 쪼는 손이 비켜 앉도록 알려 주는 동그라미 셋 */
function dots() { const c = spot.c = Math.cos(spot.h), s = spot.s = Math.sin(spot.h); spot.dots = []; for (const v of [-0.045, 0, 0.045]) spot.dots.push(spot.x + v * s, spot.z + v * c, 0.042); }
/* 손이 폰 위를 지날 때 떠야 하는 높이: 둘레 2cm 에서 비스듬히 오르내린다 */
function rise(x, z) {
  if (!spot || pocket || Lounge.here) return 0; const dx = x - spot.x, dz = z - spot.z; if (dx * dx + dz * dz > 0.0112) return 0;
  const u = Math.abs(dx * spot.c - dz * spot.s) - SIZE.w / 2, v = Math.abs(dx * spot.s + dz * spot.c) - SIZE.l / 2, k = 1 - Math.max(0, u > 0 && v > 0 ? len(u, v) : Math.max(u, v)) / 0.02; return k > 0 ? (SIZE.t + 0.001) * soft(k) : 0;
}
/* 지금 화면에 보이는 폰 화면의 네 귀(왼위·오른위·오른아래·왼아래). 화면 밖이면 null */
const Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]], qv = new T.Vector3(), qp = { x: 0, y: 0, visible: false };
function quad() {
  if (!ph || !spot || pocket || off() || cage() !== atCage) return null; const out = []; lay(); ph.updateMatrixWorld(); let on = 0;
  for (const [u, v] of Q) { View.project(ph.localToWorld(qv.set(u * SIZE.w / 2, SIZE.t, v * SIZE.l / 2)), qp); if (!qp.visible) return null; if (qp.x > 0 && qp.x < innerWidth && qp.y > 0 && qp.y < innerHeight) on++; out.push(qp.x, qp.y); }
  return on ? out : null;
}
/* 그 점이 폰 위인가. 손가락으로 쓰는 화면에서는 작은 폰의 둘레를 44px 이 되게 넓혀 준다 */
function hit(x, y) {
  if (!ph || !ph.visible || Squeeze.active || View.overridden && !atCage || overlay()) return false; const q = quad(); if (!q) return false; let inside = true, near = 1e9, side = 1e9;
  for (let i = 0; i < 4; i++) {
    const ax = q[i * 2], ay = q[i * 2 + 1], bx = q[(i * 2 + 2) % 8], by = q[(i * 2 + 3) % 8], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1, t = clamp(((x - ax) * dx + (y - ay) * dy) / l, 0, 1);
    if (dx * (y - ay) - dy * (x - ax) < 0) inside = false; near = Math.min(near, Math.hypot(x - ax - dx * t, y - ay - dy * t)); side = Math.min(side, Math.sqrt(l));
  }
  return inside || near <= Math.max(6, (46 - side) / 2);
}
View.addTap(e => { if (!box && hit(e.clientX, e.clientY)) open(); });
P3D.canvas.addEventListener('click', e => { if (atCage && !box && hit(e.clientX, e.clientY)) open(); });      // 카운터에서는 시점을 라운지가 쥐고 있어 View 의 탭이 오지 않는다

/* ───────────── 화면 속 폰 ───────────── */
css(`#scene.ph-over{cursor:pointer}
#phone{position:fixed;inset:0;z-index:7;outline:0;color:var(--ph-ink);font:400 15px/1.4 var(--body);
  --ph-bg:#16110e;--ph-card:#231b17;--ph-ink:#f3ecdd;--ph-sub:#a39a8b;--ph-line:rgba(243,236,221,.12);--ph-accent:#d6a94a}
.ph-dim{position:absolute;inset:0;background:rgba(8,6,5,.6)}
.ph-body{position:absolute;inset:calc(var(--st) + 8px) calc(var(--sr) + 8px) max(8px,calc(var(--sb) - 12px)) calc(var(--sl) + 8px);margin:auto;max-width:392px;max-height:820px;padding:9px;border-radius:47px;display:flex;transform-origin:0 0;
  background:linear-gradient(150deg,#6d6963,#35322f 22%,#262422 60%,#5a5650) padding-box;box-shadow:0 8px 22px rgba(0,0,0,.55)}
.ph-body::before,.ph-body::after{content:"";position:absolute;width:3px;background:#4b4844}
.ph-body::before{right:-3px;top:23%;height:64px;border-radius:0 3px 3px 0}
.ph-body::after{left:-3px;top:19%;height:92px;border-radius:3px 0 0 3px}
.ph-scr{position:relative;z-index:1;flex:1;min-width:0;border-radius:39px;overflow:hidden;overflow:clip;background:var(--ph-bg);display:flex;flex-direction:column;box-shadow:0 0 0 6.5px #050505}
.ph-wall{position:absolute;inset:0;background:radial-gradient(150% 62% at 50% 116%,#1a6a46 0,#17603f 42%,#124c32 66.4%,#d6a94a 66.8%,#b98d38 67.5%,#33231a 68%,#241811 79%,rgba(20,14,10,0) 79.4%),radial-gradient(90% 50% at 50% 0,rgba(214,169,74,.13),transparent),linear-gradient(#0c1d16,#10281d 55%,#0d2018)}
.ph-st{position:relative;z-index:3;flex:none;height:32px;padding:7px 24px 0 27px;display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums;pointer-events:none}
.ph-st span{display:flex;align-items:center;gap:5px;font-size:11px}
.ph-st svg{height:11px;width:auto;fill:currentColor}
.ph-cam{position:absolute;left:50%;top:9px;width:11px;height:11px;margin-left:-5px;border-radius:50%;background:#050505;box-shadow:inset 0 0 0 2px #14181c}
.ph-view{position:relative;z-index:1;flex:1;min-height:0}
.ph-foot{position:relative;flex:none;height:20px}
.ph-hb{position:absolute;z-index:4;left:25%;right:25%;bottom:-8px;height:44px;border:0;padding:0;background:none;cursor:pointer;touch-action:none;color:var(--ph-ink)}
.ph-hb::before{content:"";position:absolute;left:50%;bottom:24px;width:122px;height:5px;margin-left:-61px;border-radius:3px;background:currentColor;opacity:.75}
#phone .ph-put{position:absolute;z-index:3;right:6px;top:0;min-width:44px;height:44px;border:0;padding:0 10px;background:none;color:var(--ph-ink);font:500 13.5px/1 var(--body);display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;opacity:.9}
.ph-home.off~.ph-put b,.ph-scr.my .ph-put b{display:none}.ph-put b{font-weight:500}.ph-put svg{margin:0 -2px}
.ph-put svg,.ph-back svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.ph-home{position:absolute;inset:0;display:flex;flex-direction:column;padding:56px 14px 12px;transition:opacity .16s}
.ph-home.off{visibility:hidden}
.ph-clk{text-align:center;font:400 74px/1 var(--display);letter-spacing:-.02em;font-variant-numeric:tabular-nums;text-shadow:0 1px 6px rgba(0,0,0,.35)}
.ph-day{text-align:center;font-size:15px;margin-top:8px;color:#e4dcca}
#phone .ph-wid{display:flex;align-items:center;gap:12px;width:calc(100% - 12px);margin:20px 6px 0;min-height:64px;padding:10px 16px;border:0;border-radius:20px;background:rgba(12,9,8,.62);color:inherit;text-align:left;cursor:pointer}
.ph-wid i{flex:none;width:10px;height:38px;border-radius:5px;background:var(--ph-accent)}
.ph-wid span{min-width:0;flex:1}.ph-wid b{display:block;font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ph-wid small{display:block;font-size:12.5px;color:#cfc6b5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ph-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 0;margin-top:26px}
.ph-dock{display:flex;justify-content:space-evenly;margin-top:auto;padding:11px 4px 8px;border-radius:26px;background:rgba(10,8,7,.5)}
#phone .ph-ic{position:relative;border:0;background:none;color:var(--ph-ink);font:500 12.5px/1.2 var(--body);display:flex;flex-direction:column;align-items:center;gap:6px;min-width:72px;padding:0;cursor:pointer;text-shadow:0 1px 3px rgba(0,0,0,.7)}
.ph-ic i,.ph-pop i{display:grid;place-items:center;width:58px;height:58px;border-radius:17px;color:#fff8ea;background-image:linear-gradient(155deg,rgba(255,248,234,.26),rgba(255,248,234,0) 48%,rgba(0,0,0,.24));box-shadow:inset 0 0 0 1px rgba(255,248,234,.12),0 2px 5px rgba(0,0,0,.35)}
.ph-ic svg,.ph-pop i svg{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.ph-ic:active i{filter:brightness(.72)}
.ph-ic.no i{filter:grayscale(.75) brightness(.72)}
.ph-ic em{position:absolute;top:-5px;left:calc(50% + 15px);min-width:21px;height:21px;padding:0 6px;border-radius:11px;background:#c8372f;color:#fff;font:600 12px/21px var(--body);font-style:normal;text-align:center;text-shadow:none}
.ph-page{position:absolute;z-index:2;inset:0;display:flex;flex-direction:column;background:var(--ph-bg)}
.ph-page::before,.ph-page::after{content:"";position:absolute;left:0;right:0;height:60px;background:var(--ph-bg)}.ph-page::before{bottom:100%}.ph-page::after{top:100%}
.ph-head{flex:none;position:relative;height:44px;display:flex;align-items:center;justify-content:center;padding:0 54px}
.ph-head h2{margin:0;min-width:0;font:700 17px/1.2 var(--display);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#phone .ph-back{position:absolute;left:6px;top:0;width:44px;height:44px;border:0;padding:0;background:none;color:inherit;display:grid;place-items:center;cursor:pointer}
#phone .ph-app{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;overflow:clip}
#phone .ph-turn{position:absolute;z-index:5;left:56px;right:56px;top:32px;height:44px;max-width:290px;margin:0 auto;padding:0 6px 0 18px;border:0;border-radius:22px;background:var(--ph-accent);color:#1b1512;font:600 15px/1 var(--body);display:flex;align-items:center;gap:8px;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.4)}
.ph-turn span{flex:1;min-width:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ph-turn b{flex:none;padding:9px 12px;border-radius:16px;background:#1b1512;color:var(--ph-ink);font-size:13px;font-weight:600}
#phone .ph-pop{position:absolute;z-index:6;left:8px;right:8px;top:36px;min-height:60px;padding:8px 14px 8px 9px;border:0;border-radius:20px;background:#322823;color:var(--ph-ink);font:400 14px/1.35 var(--body);display:flex;align-items:center;gap:11px;text-align:left;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.5)}
.ph-pop i{flex:none;width:42px;height:42px;border-radius:12px}.ph-pop i svg{width:23px;height:23px}
.ph-pop span{flex:1;min-width:0}.ph-pop b,.ph-pop small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ph-pop b{font-size:14px;font-weight:600}.ph-pop small{font-size:13.5px;color:#d3cabb}
#phBand{position:fixed;z-index:8;top:calc(var(--st) + 6px);right:calc(var(--sr) + 8px);width:min(386px,calc(100% - 16px));color:#f3ecdd}
#phBand .ph-pop{width:100%;min-height:56px;padding:6px 14px 6px 8px;border:1px solid rgba(214,169,74,.45);border-radius:18px;background:#251d18;color:inherit;font:400 14px/1.35 var(--body);display:flex;align-items:center;gap:11px;text-align:left;cursor:pointer}
.ph-tip{position:absolute;z-index:6;left:50%;bottom:112px;transform:translateX(-50%);width:max-content;max-width:calc(100% - 40px);padding:10px 16px;border-radius:16px;background:#f3ecdd;color:#1b1512;font-size:14px;line-height:1.4;text-align:center;pointer-events:none}
.ph-off{position:absolute;z-index:9;inset:0;background:#040404;pointer-events:none;opacity:0}
/* 가로 휴대폰: 폰도 눕혀 든다. 상태 줄은 제목 줄 오른쪽에, 홈은 왼쪽 시계 · 오른쪽 앱 */
@media (max-height:500px){
  .ph-body{inset:calc(var(--st) + 5px) calc(var(--sr) + 8px) max(5px,calc(var(--sb) - 14px)) calc(var(--sl) + 8px);max-width:728px;border-radius:38px;padding:8px}
  .ph-body::before{right:auto;top:-3px;left:23%;width:64px;height:3px;border-radius:3px 3px 0 0}
  .ph-body::after{top:auto;bottom:-3px;left:19%;width:92px;height:3px;border-radius:0 0 3px 3px}
  .ph-scr{border-radius:31px;box-shadow:0 0 0 5.5px #050505}
  .ph-cam{display:none}
  .ph-put b{display:none}.ph-st{position:absolute;right:54px;top:0;height:44px;padding:0;gap:12px;font-size:13px}
  .ph-foot{height:15px}.ph-hb{left:35%;right:35%;height:38px}.ph-hb::before{bottom:20px;height:4px}
  #phone .ph-turn{top:0;left:52px;right:52px}#phone .ph-pop{top:6px;left:52px;right:200px;max-width:420px}
  .ph-home{display:grid;grid-template:1fr auto/minmax(0,38%) minmax(0,1fr);gap:8px 20px;padding:14px 16px 4px 18px}
  .ph-top{grid-area:1/1/3/2;align-self:center}.ph-clk{font-size:62px}#phone .ph-wid{width:100%;margin:16px 0 0}
  .ph-grid{grid-template-columns:repeat(auto-fill,minmax(74px,1fr));align-content:center;margin-top:34px;gap:12px 0}
  .ph-dock{margin:0}.ph-tip{bottom:26px}
  #phBand{width:min(330px,calc(100% - 16px))}
}
/* 키 작은 세로 화면: 시계와 아이콘을 조금 줄이고 다섯 칸으로 */
@media (min-height:501px) and (max-height:650px){.ph-home{padding:46px 12px 8px}.ph-clk{font-size:54px}.ph-day{margin-top:4px}#phone .ph-wid{margin-top:12px;min-height:54px;padding:7px 14px}.ph-wid i{height:32px}
  .ph-grid{grid-template-columns:repeat(5,1fr);margin-top:18px;gap:10px 0}#phone .ph-ic{min-width:58px;gap:5px}.ph-ic i{width:52px;height:52px;border-radius:15px}.ph-dock{padding:9px 4px 7px}.ph-tip{bottom:100px}}
/* 넓은 화면(PC): 판을 보면서 쓰게 오른쪽에, 뒤는 덜 어둡게 */
@media (min-width:1000px) and (min-height:501px){.ph-body{margin-right:max(20px,7vw)}.ph-dim{background:rgba(8,6,5,.34)}}
body.reduced .ph-home{transition:none}`);
const BACK = svg('<path d="M14.5 5.5 8 12l6.5 6.5"/>'), PUT = '<b>내려놓기</b>' + svg('<path d="m6.5 9.5 5.5 5.5 5.5-5.5"/>');
const CELL = '<svg viewBox="0 0 18 11" aria-hidden="true"><rect x="0" y="7" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="6" rx="1"/><rect x="10" y="2.5" width="3" height="8.5" rx="1"/><rect x="15" y="0" width="3" height="11" rx="1"/></svg>';
let box = null, dom = null, cur = null, page = null, turn = null, landing = null, leaving = null, focus0 = null, openAt = -1e9, ticker = 0, popT = 0, tipT = 0, band = null, bandT = 0, late = 0;
const missed = {}, calm = () => P3D.reduced || !Element.prototype.animate, DOCK = ['talk', 'preflop', 'settings'], byOrder = (a, b) => (a.order || 99) - (b.order || 99);
const bad = a => a.badge ? guard(a.badge) || 0 : missed[a.id] || 0;
const button = (cls, label, html, fn) => { const b = mk('button', cls); if (label) b.setAttribute('aria-label', label); b.innerHTML = html; b.onclick = fn; return b; };
function make() {
  const p = mk('div'); p.id = 'phone'; p.tabIndex = -1; p.hidden = true; for (const [k, v] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-label', '스마트폰']]) p.setAttribute(k, v);
  dom = { p, dim: mk('div', 'ph-dim'), body: mk('div', 'ph-body'), scr: mk('div', 'ph-scr'), time: mk('b'), bat: mk('span'), view: mk('div', 'ph-view'), home: mk('div', 'ph-home'), off: mk('div', 'ph-off'), clk: mk('div', 'ph-clk'), day: mk('div', 'ph-day'), wid: mk('button', 'ph-wid'), grid: mk('div', 'ph-grid'), dock: mk('div', 'ph-dock') };
  const st = mk('div', 'ph-st'), top = mk('div', 'ph-top'), w = mk('span'); st.append(dom.time, mk('i', 'ph-cam'), dom.bat); dom.w1 = mk('b'); dom.w2 = mk('small'); w.append(dom.w1, dom.w2); dom.wid.append(mk('i'), w); dom.wid.onclick = () => open('wallet');
  top.append(dom.clk, dom.day, dom.wid); dom.home.append(top, dom.grid, dom.dock); dom.put = button('ph-put', '폰 내려놓기', PUT, () => close()); dom.view.append(dom.home, dom.put);
  dom.turn = button('ph-turn', '', '<span></span><b>테이블로</b>', () => close()); dom.turn.hidden = true;
  dom.hb = button('ph-hb', '홈', '', () => goHome()); let y0 = null;                       // 홈 막대: 누르거나 위로 쓸어 올리면
  dom.hb.onpointerdown = e => { y0 = e.clientY; try { dom.hb.setPointerCapture(e.pointerId); } catch (x) {} }; dom.hb.onpointerup = dom.hb.onpointercancel = () => { y0 = null; };
  dom.hb.onpointermove = e => { if (y0 !== null && y0 - e.clientY > 24) { y0 = null; dom.hb.dataset.swept = '1'; setTimeout(() => { delete dom.hb.dataset.swept; }, 350); goHome(); } };
  dom.scr.append(mk('div', 'ph-wall'), st, dom.view, mk('div', 'ph-foot'), dom.turn, dom.off); dom.body.append(dom.scr, dom.hb); p.append(dom.dim, dom.body); dom.dim.onclick = () => close(); dom.scr.onscroll = () => { dom.scr.scrollTop = dom.scr.scrollLeft = 0; };      // 안의 칸에 초점이 가도 화면째 밀려 올라가지 않게(overflow:clip 을 모르는 브라우저)
  /* 폰을 들자마자 오는 '유령 누름'(3D 폰을 누른 손가락의 click)과, 쓸어 올린 뒤에 따라오는 누름은 삼킨다 */
  p.addEventListener('click', e => { if (landing || performance.now() - openAt < 320 || dom.hb.dataset.swept && e.target === dom.hb) { e.preventDefault(); e.stopPropagation(); } }, true);
  p.addEventListener('keydown', e => { keys(e); e.stopPropagation(); });
  document.body.append(p);
}
/* 폰 안에서의 자판(게임 단축키는 듣지 않는다). Esc = 뒤로, P = 내려놓기 */
const typing = t => !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'INPUT' && t.type !== 'range' || t.isContentEditable), isP = e => !e.repeat && (e.key === 'p' || e.key === 'P' || e.code === 'KeyP') && !typing(e.target);
function keys(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); back(); } else if (isP(e)) { e.preventDefault(); close(); }
  else if (e.key === 'Tab') {                              // 초점이 폰 안에서만 돈다
    const l = [...dom.body.querySelectorAll('button,input,[tabindex="0"]')].filter(b => !b.disabled && b.tabIndex >= 0 && b.offsetParent && getComputedStyle(b).visibility !== 'hidden'), i = l.indexOf(document.activeElement); if (!l.length) return;
    if (i < 0 || (e.shiftKey ? i === 0 : i === l.length - 1)) { e.preventDefault(); l[e.shiftKey ? l.length - 1 : 0].focus(); }
  }
}
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || overlay()) return;
  if (box) { if (!box.contains(e.target)) { keys(e); e.stopPropagation(); } } else if (isP(e) && ready()) { e.preventDefault(); e.stopPropagation(); open(); }
}, true);
/* 폰 밖에 떠 있는 창이 있나 */
const sheet = (...l) => l.some(n => { const e = $(n); return !!e && !e.hidden && !e.closest('#phone'); });
const ready = () => Game.players.length > 0 && !overlay() && !Squeeze.active && !document.body.classList.contains('away') && !$('boot') && !sheet('gameMenu', 'party');

/* ── 들고 내려놓기 ── 화면의 네모를 3D 폰의 네 귀에 맞춘 데서 제자리까지 편다(transform 만 움직인다) */
function warp(w, h, q) {                                  // 왼위·오른위·오른아래·왼아래로 보내는 matrix3d
  const [a0, b0, a1, b1, a2, b2, a3, b3] = q, u1 = a1 - a2, v1 = b1 - b2, u2 = a3 - a2, v2 = b3 - b2, su = a0 - a1 + a2 - a3, sv = b0 - b1 + b2 - b3, d = u1 * v2 - u2 * v1 || 1e-9, g = (su * v2 - u2 * sv) / d, k = (u1 * sv - su * v1) / d;
  return 'matrix3d(' + [(a1 - a0 + g * a1) / w, (b1 - b0 + g * b1) / w, 0, g / w, (a3 - a0 + k * a3) / h, (b3 - b0 + k * b3) / h, 0, k / h, 0, 0, 1, 0, a0, b0, 0, 1].map(x => +x.toFixed(7)).join() + ')';
}
function fly(up, done) {
  if (landing) landing(); let q = quad(); const b = dom.body, w = b.offsetWidth, h = b.offsetHeight, l = b.offsetLeft, t = b.offsetTop, ms = up ? 270 : 230;
  if (calm()) { if (done) done(); return; }
  if (q) { if (w > h) q = q.slice(2).concat(q.slice(0, 2)); q = q.map((v, i) => v - (i % 2 ? t : l)); }      // 눕혀 드는 폰은 왼쪽이 위
  const to = [0, 0, w, 0, w, h, 0, h], N = 12, fr = [];
  for (let i = 0; i <= N; i++) { const x = i / N, e = 1 - Math.pow(1 - x, 2.6); fr.push({ transform: q ? warp(w, h, q.map((v, j) => v + (to[j] - v) * e)) : 'translate(0,' + Math.round((innerHeight - t + 20) * (1 - e)) + 'px)' }); }
  fr[N] = { transform: q ? warp(w, h, to) : 'translate(0,0px)' }; if (!up) fr.reverse();
  const o = { duration: ms, easing: up ? 'linear' : 'ease-in-out', fill: 'both' }, dark = up ? [{ opacity: 1 }, { opacity: q ? 0.85 : 0, offset: 0.35 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: q ? 0.9 : 0, offset: 0.7 }, { opacity: q ? 1 : 0 }];
  const L = [b.animate(fr, o), dom.dim.animate(up ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], o), dom.off.animate(dark, o)];
  const end = landing = () => { if (landing !== end) return; landing = null; if (done) done(); for (const a of L) a.cancel(); }; L[0].onfinish = end; setTimeout(end, 900);
}
let lastApp = '';                                          // 내려놓을 때 보던 앱: 다시 들면 그 화면부터(진짜 폰처럼)
function open(id, arg) {
  let a = id && apps.find(x => x.id === id);
  if (!box && !id && lastApp) { const l = apps.find(x => x.id === lastApp); if (l && !(typeof l.hidden === 'function' ? l.hidden() : l.hidden) && !(l.locked && guard(l.locked))) a = l; }
  if (!box) {
    if (landing) landing(); if (!dom) make(); for (const n of ['settings', 'coach']) App.close(n, true);
    focus0 = document.activeElement; hideBand(); box = dom.p; box.hidden = false; openAt = performance.now(); document.body.classList.add('phone'); dom.home.classList.remove('off'); grid(); beat(); ticker = setInterval(beat, 1000); showTurn(); box.focus({ preventScroll: true });
    if (a) enter(a, arg, true); fly(true);
  } else if (a) enter(a, arg);
}
/* now = 움직임 없이 바로(다른 창에 자리를 비켜 줄 때) */
function close(now) {
  if (!box) { if (now === true && landing) landing(); return; }
  const p = box, a = cur, g = page; if (landing) landing(); if (leaving) leaving(); clearInterval(ticker); clearTimeout(late); hidePop(); box = null; document.body.classList.remove('phone');
  cur = page = null; lastApp = a ? a.id : ''; if (a && a.close) guard(a.close);
  const end = () => { if (a && a.gone) guard(a.gone); if (g) g.remove(); p.hidden = true; };
  if (now === true) end(); else fly(false, end);
  const f = focus0; focus0 = null; if (p.contains(document.activeElement)) document.activeElement.blur(); if (f && f !== document.body && f.isConnected && f.focus && document.body.classList.contains('keys')) f.focus({ preventScroll: true });
}

/* ── 홈과 앱 ── */
function icon(a) {
  const b = mk('button', 'ph-ic'), i = mk('i'), n = bad(a); i.style.backgroundColor = a.tint || '#59534d'; i.innerHTML = a.icon || ''; b.append(i, a.name); b.dataset.app = a.id; if (n) b.append(mk('em', '', n > 99 ? '99+' : n)); if (n) b.setAttribute('aria-label', a.name + ', 새 소식 ' + n + '개');
  if (a.locked && guard(a.locked)) b.classList.add('no'); b.onclick = () => enter(a); return b;
}
function grid() {
  const on = apps.filter(a => !(a.hidden && guard(a.hidden))).sort(byOrder), had = document.activeElement && document.activeElement.dataset && dom.home.contains(document.activeElement) ? document.activeElement.dataset.app : '';
  dom.grid.textContent = dom.dock.textContent = ''; for (const a of on) if (!DOCK.includes(a.id)) dom.grid.append(icon(a)); for (const k of DOCK) { const a = on.find(x => x.id === k); if (a) dom.dock.append(icon(a)); }
  if (had) { const b = dom.home.querySelector('[data-app="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }
}
const put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
/* 1초마다: 시각·배터리·홈의 돈 한 줄 */
function beat() {
  const d = new Date(), t = clock(d), h = d.getHours() + d.getMinutes() / 60, left = clamp(1 - ((h + 24 - 8) % 24) * 0.042, 0.12, 1);      // 아침 8시에 다 채운 배터리
  put(dom.time, t); put(dom.clk, t); put(dom.day, day(d)); const k = Math.round(left * 18); if (dom.lv !== k) { dom.lv = k; dom.bat.innerHTML = CELL + 'LTE<svg viewBox="0 0 26 12" aria-hidden="true"><rect x=".6" y=".6" width="21.8" height="10.8" rx="3" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.2"/><path d="M24 4v4a2.2 2.2 0 0 0 0-4z" opacity=".5"/><rect x="2.2" y="2.2" width="' + k + '" height="7.6" rx="1.7"' + (left < 0.2 ? ' fill="#e0675c"' : '') + '/></svg>'; }
  if (!cur) { const m = money(); put(dom.w1, m.head); put(dom.w2, m.sub); }
}
function enter(a, arg, now) {
  const why = a.locked ? guard(a.locked) : ''; if (why) { tip(why); return; }
  if (leaving) leaving(); const again = cur === a, old = page; if (cur && !again) { const c = cur; cur = null; if (c.close) guard(c.close); if (c.gone) guard(c.gone); }
  if (again && a.gone) guard(a.gone); cur = a; a.arg = arg; delete missed[a.id]; clearTimeout(tipT); if (dom.tip) dom.tip.remove();
  const g = page = mk('div', 'ph-page'), h = mk('div', 'ph-head'), el = mk('div', 'ph-app'), t = dom.title = mk('h2', '', a.name); h.append(button('ph-back', '뒤로', BACK, () => back()), t); g.append(h, el); if (old) old.replaceWith(g); else dom.view.append(g);
  guard(a.open, el, arg); if (page !== g) return; const done = () => { if (page === g) dom.home.classList.add('off'); };
  if (now || old || calm()) done(); else { const m = g.animate([{ transform: spring(a), opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 230, easing: 'cubic-bezier(.2,.75,.25,1)' }); m.onfinish = done; }
  if (!dom.p.contains(document.activeElement)) dom.p.focus({ preventScroll: true });
}
/* 앱 화면이 제 아이콘에서 펼쳐지고 그리로 접힌다 */
function spring(a) {
  const b = dom.home.querySelector('[data-app="' + a.id + '"] i'), v = dom.view.getBoundingClientRect(); if (!b) return 'translate(0,40px) scale(.9)'; const r = b.getBoundingClientRect(); if (!r.width) return 'translate(0,40px) scale(.9)';
  return 'translate(' + Math.round(r.left + r.width / 2 - v.left - v.width / 2) + 'px,' + Math.round(r.top + r.height / 2 - v.top - v.height / 2) + 'px) scale(' + (r.width / v.width).toFixed(3) + ',' + (r.height / v.height).toFixed(3) + ')';
}
function leave() {
  const a = cur, g = page; if (!a) return; if (leaving) leaving(); cur = page = null; if (a.close) guard(a.close); dom.home.classList.remove('off'); grid(); beat();
  const end = () => { if (leaving !== end) return; leaving = null; if (a.gone) guard(a.gone); g.remove(); }; leaving = end;
  if (calm()) end(); else { g.style.pointerEvents = 'none'; g.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.35 }, { transform: spring(a), opacity: 0 }], { duration: 190, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).onfinish = end; setTimeout(end, 700); }
  const b = dom.home.querySelector('[data-app="' + a.id + '"]'); if (b && document.body.classList.contains('keys')) b.focus({ preventScroll: true });
}
function back() { if (!cur) close(); else if (!(cur.back && guard(cur.back))) leave(); }
function goHome() { if (cur) leave(); else close(); }
function tip(t) { if (!dom || !box) return; if (dom.tip) dom.tip.remove(); clearTimeout(tipT); const e = dom.tip = mk('div', 'ph-tip', t); e.setAttribute('role', 'status'); dom.view.append(e); tipT = setTimeout(() => e.remove(), 2400); }

/* ───────────── 알림과 내 차례 ───────────── */
function card(n, a) { const b = mk('button', 'ph-pop'), i = mk('i'), s = mk('span'); i.style.backgroundColor = a.tint || '#59534d'; i.innerHTML = a.icon || ''; s.append(mk('b', '', n.title || a.name), mk('small', '', n.text || '')); b.append(i, s); return b; }
function hidePop() { clearTimeout(popT); if (dom && dom.pop) { dom.pop.remove(); dom.pop = null; } }
function hideBand() { clearTimeout(bandT); if (band) { band.remove(); band = null; } }
const slide = (e, on) => { if (!calm()) return e.animate(on ? [{ transform: 'translateY(-130%)' }, { transform: 'none' }] : [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-60%)', opacity: 0 }], { duration: on ? 260 : 180, easing: on ? 'cubic-bezier(.2,.8,.25,1)' : 'ease-in', fill: 'both' }); };
/* 화면 가장자리에 잠깐 붙었다 스스로 사라지는 것 */
const later = (e, ms, gone) => setTimeout(() => { const m = slide(e, false); if (m) m.onfinish = gone; setTimeout(gone, m ? 500 : 0); }, ms);
const busy = () => !!turn || Squeeze.active || overlay() || sheet('settings', 'coach', 'gameMenu', 'party') || document.body.classList.contains('away');
function notify(n) {
  const a = n && apps.find(x => x.id === n.app); if (!a || a.hidden && guard(a.hidden)) return; if (cur !== a) missed[a.id] = (missed[a.id] || 0) + 1; refresh();
  if (busy()) return;                                      // 판단해야 할 때는 배지만
  const go = () => { hidePop(); hideBand(); open(a.id, n.arg); }; buzz();
  if (box) { hidePop(); const p = dom.pop = card(n, a); p.onclick = go; dom.scr.append(p); slide(p, true); popT = later(p, 3200, () => { if (dom.pop === p) dom.pop = null; p.remove(); }); return; }
  wake({ t: n.title || a.name, s: n.text }); flash(card(n, a), 3000, go);
}
/* 놓여 있을 때 화면 맨 위에 잠깐 내려오는 띠 */
function flash(p, ms, go) { hideBand(); const w = band = mk('div'); w.id = 'phBand'; w.setAttribute('role', 'status'); p.onclick = () => { hideBand(); go(); }; w.append(p); document.body.append(w); slide(p, true); bandT = later(p, ms, () => { if (band === w) band = null; w.remove(); }); }
/* 나무 위에서 두 번 떠는 작은 진동음 */
let buzzAt = -1e9;
function buzz() {
  const b = window.Sfx && Sfx.bus && Sfx.bus(), now = performance.now(); if (!b || now - buzzAt < 15000) return; buzzAt = now;
  try {
    const c = b.ctx, t = c.currentTime + 0.02, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = 172; f.type = 'lowpass'; f.frequency.value = 520; g.gain.value = 0;
    for (const d of [0, 0.17]) { g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.028, t + d + 0.012); g.gain.setValueAtTime(0.028, t + d + 0.085); g.gain.linearRampToValueAtTime(0, t + d + 0.115); }
    o.connect(f); f.connect(g); g.connect(b.out); o.start(t); o.stop(t + 0.32); o.onended = () => g.disconnect();
  } catch (e) {}
}
const LATE = 7000, turnText = () => turn.toCall ? '내 차례 · 콜 ' + fmt(turn.toCall) : '내 차례 · 체크 가능'; let said = false;
function showTurn() {
  if (!box) return; clearTimeout(late); dom.turn.hidden = !turn; dom.scr.classList.toggle('my', !!turn); if (!turn) return; hidePop(); put(dom.turn.firstChild, turnText()); if (!calm()) dom.turn.animate([{ transform: 'scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'ease-out' });
  if (!said) late = setTimeout(() => {                     // 폰에 빠져 있으면 딜러가 한 번만 부른다. 말풍선은 폰에 가리므로 띠에도 잠깐 적는다
    if (!box || !turn || said) return; said = true; Dealer.say('손님, 차례세요'); put(dom.turn.firstChild, '“손님, 차례세요”');
    if (!calm()) dom.turn.animate([0, -5, 5, -4, 4, -2, 0].map(x => ({ transform: 'translateX(' + x + 'px)' })), { duration: 380 }); late = setTimeout(() => { if (box && turn) put(dom.turn.firstChild, turnText()); }, 3200);
  }, LATE);
}
/* 처음 한 번만: 테이블 위에 폰이 있다고 알려 준다(첫 판이 끝나고 한가할 때) */
P3D.on('over', () => { if (!store('hi')) setTimeout(() => {
  if (store('hi') || box || band || busy() || !spot || pocket || Lounge.here || Game.auto) return; store('hi', 1); const key = window.matchMedia && matchMedia('(pointer:fine)').matches;
  flash(card({ title: '스마트폰', text: key ? '테이블 위 폰 누르기 · P 키' : '테이블 위 폰 누르기' }, { icon: svg('<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6"/><path d="M10.6 18.4h2.8"/>'), tint: '#17603f' }), 5200, () => open()); wake(null, 5200);
}, 2600); });
P3D.on('myturn', d => {
  const was = !!turn; turn = d.on ? d : null; if (turn) { if (!was) said = false; hideBand(); wake({ hot: true, t: '내 차례', s: turn.toCall ? '콜 ' + fmt(turn.toCall) : '체크 가능' }); } else if (litTo) litTill = 0; showTurn();
});
function refresh() { if (box && !cur) grid(); }

/* ───────────── 이 파일이 만드는 앱 ───────────── */
/* 빌려 온 조각: 원래 자리를 적어 두었다가 그대로 돌려놓는 함수를 준다 */
function borrow(e, to) { const mark = document.createComment(''); e.before(mark); to.append(e); return () => mark.replaceWith(e); }
css(`#phone .sheet{position:relative;inset:auto;z-index:auto;width:auto!important;max-height:none!important;flex:1;min-height:0;border:0;border-radius:0;background:none;box-shadow:none;animation:none}
#phone .sheet>header{display:none!important}
#phone .sheet .tabs{padding:0 14px!important;border-bottom:1px solid var(--ph-line)}#phone .sheet .tabs button{flex:1;padding:0 4px}
#phone .sheet .body{flex:1;min-height:0;padding:6px 18px 18px;background:none}
.ph-pad{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px 20px 18px;display:flex;flex-direction:column}
.ph-list{margin:0;display:grid}.ph-list div{display:flex;justify-content:space-between;align-items:baseline;gap:14px;padding:13px 2px;border-top:1px solid var(--ph-line)}.ph-list div:first-child{border-top:0}.ph-list dt{color:var(--ph-sub);font-size:14px}.ph-list dd{margin:0;font-size:16px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.ph-note{margin:auto 0 0;padding-top:14px;font-size:12.5px;line-height:1.5;color:var(--ph-sub)}`);

/* 설정: 위쪽 설정 단추로 여는 바로 그 창을 폰 안으로 옮겨 온다. 나갈 때 제자리로 */
let lending = false, eye = null; const back4 = [];
const giveBack = () => { while (back4.length) back4.pop()(); };
const settings = {
  id: 'settings', name: '설정', tint: '#5d5852', order: 90, icon: svg('<circle cx="12" cy="12" r="3.1"/><path d="' + gear() + '"/>'),
  open(el, at) {
    const s = $('settings'); lending = true; try { App.close('settings', true); App.open('settings', typeof at === 'string' ? at : undefined); } finally { lending = false; }
    delete document.body.dataset.sheet; const y = s.querySelector('[role=tabpanel]:not([hidden])'); back4.push(borrow(s, el)); if (y) y.scrollTop = 0;
    eye = new MutationObserver(() => { if (s.hidden && cur === settings) close(true); }); eye.observe(s, { attributes: true, attributeFilter: ['hidden'] });      // 안의 단추(도움말·새 게임)가 창을 닫았다 → 폰도 비켜 준다
  },
  gone() { if (eye) eye.disconnect(); eye = null; lending = true; try { App.close('settings', true); } finally { lending = false; } giveBack(); },
};
function gear() { let d = ''; for (let i = 0; i < 8; i++) for (const [o, r] of [[-0.2, 6.6], [-0.13, 8.9], [0.13, 8.9], [0.2, 6.6]]) { const a = i * Math.PI / 4 + o; d += (d ? 'L' : 'M') + (12 + Math.sin(a) * r).toFixed(2) + ' ' + (12 - Math.cos(a) * r).toFixed(2); } return d + 'z'; }

/* 기록: 서랍의 복기·전적 화면을 그대로 */
let recTab = 'review';
const record = {
  id: 'record', name: '기록', tint: '#35607c', order: 60, icon: svg('<path d="M4 4.5v13A2.5 2.5 0 0 0 6.5 20H20"/><path d="m7.5 14.5 3.6-4.2 3 2.6L19 7"/>'),
  open(el, at) {
    App.close('log', true); const w = mk('div', 'sheet'), tabs = mk('div', 'tabs'), L = { review: ['복기', Review], stats: ['전적', Stats] }, bs = {}; tabs.setAttribute('role', 'tablist'); w.append(tabs); el.append(w);
    const show = k => { recTab = k; for (const n in L) { const on = n === k, p = $('pane-' + n); p.hidden = !on; bs[n].setAttribute('aria-selected', on); bs[n].tabIndex = on ? 0 : -1; if (on) { if (n === 'review') Review.latest(); L[n][1].draw(p); p.scrollTop = 0; } } };
    for (const n in L) { const b = bs[n] = mk('button', '', L[n][0]); b.setAttribute('role', 'tab'); b.onclick = () => show(n); b.onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const o = bs[n === 'review' ? 'stats' : 'review']; o.click(); o.focus(); } }; tabs.append(b); back4.push(borrow($('pane-' + n), w)); }
    show(L[at] ? at : recTab);
  },
  gone() { for (const n of ['review', 'stats']) { const p = $('pane-' + n); p.hidden = true; p.textContent = ''; } giveBack(); },
};

/* 음악 */
css(`.ph-mus{align-items:center;text-align:center;gap:6px}
.ph-disc{flex:0 1 210px;aspect-ratio:1;min-height:96px;border-radius:50%;margin:14px auto 12px;background:radial-gradient(circle,#0c0a09 0 3.4%,#d6a94a 3.6% 6%,#17603f 6.4% 17%,#d6a94a 17.4% 18.4%,transparent 18.8%),conic-gradient(from 30deg,rgba(255,248,234,.17),transparent 11% 38%,rgba(255,248,234,.12) 50%,transparent 61% 88%,rgba(255,248,234,.17)),repeating-radial-gradient(circle,#1a1715 0 2px,#0f0d0c 2px 4px);animation:phdisc 7s linear infinite paused}
.ph-disc.on{animation-play-state:running}@keyframes phdisc{to{transform:rotate(1turn)}}body.reduced .ph-disc{animation:none}
.ph-mus h3{margin:0;font:700 20px/1.3 var(--display)}.ph-mus h3+p{margin:0;color:var(--ph-sub);font-size:14px;min-height:20px}
.ph-ctl{display:flex;gap:10px;justify-content:center;margin:12px 0 4px;width:100%}
#phone .ph-btn{min-height:48px;min-width:120px;padding:0 20px;border:1px solid var(--ph-line);border-radius:24px;background:var(--ph-card);color:var(--ph-ink);font:600 15px/1 var(--body);cursor:pointer}
#phone .ph-btn.hot{background:var(--ph-accent);border-color:transparent;color:#1b1512}#phone .ph-btn:disabled{opacity:.4;cursor:default}
.ph-vol{display:flex;align-items:center;gap:12px;width:100%;max-width:330px;color:var(--ph-sub);font-size:13.5px}.ph-vol input{flex:1;min-width:0;height:44px;margin:0;accent-color:var(--ph-accent)}
@media (max-height:500px){.ph-mus{display:grid!important;grid-template:auto auto auto auto 1fr/auto 1fr;gap:2px 26px;align-items:center;text-align:left}.ph-disc{grid-area:1/1/6/2;width:min(190px,30vw);margin:0}.ph-ctl{justify-content:flex-start;margin:8px 0 0}.ph-mus .ph-note{padding-top:4px}}`);
let musT = 0;
const music = {
  id: 'music', name: '음악', tint: '#8a3350', order: 70, icon: svg('<path d="M9 17.5V6.2L19 4v11.3"/><circle cx="6.6" cy="17.5" r="2.4"/><circle cx="16.6" cy="15.3" r="2.4"/>'),
  open(el) {
    const S = App.settings, w = mk('div', 'ph-pad ph-mus'), disc = mk('div', 'ph-disc'), t = mk('h3'), by = mk('p'), ctl = mk('div', 'ph-ctl'), on = mk('button', 'ph-btn'), nx = mk('button', 'ph-btn', '다음 곡'), v = mk('label', 'ph-vol', '음량'), r = mk('input'); disc.setAttribute('aria-hidden', 'true');
    r.type = 'range'; r.min = 0; r.max = 100; r.step = 5; r.setAttribute('aria-label', '음악 크기'); r.oninput = () => { App.set('musicVol', r.value / 100); };
    on.onclick = () => { if (!S.sound) { App.set('sound', true); if (!S.music) App.set('music', true); } else App.set('music', !S.music); look(); }; nx.onclick = () => { Music.next(); look(); };
    const look = () => { const live = S.sound && S.music, n = live ? Music.now : null; disc.classList.toggle('on', !!n && !Music.skipping); put(t, n ? n.title : !live ? '음악 꺼짐' : Music.failed ? '음악 연결 안 됨' : '곡 받는 중'); put(by, n ? Music.skipping ? '다음 곡으로 넘기는 중' : n.by : !S.sound ? '게임 소리도 꺼짐' : ''); put(on, live ? '끄기' : '켜기'); on.classList.toggle('hot', !live); nx.disabled = r.disabled = !live; if (document.activeElement !== r) r.value = Math.round(S.musicVol * 100); };
    ctl.append(on, nx); v.append(r); w.append(disc, t, by, ctl, v, mk('p', 'ph-note', '곡: Kevin MacLeod (incompetech.com, CC BY 4.0) · HoliznaCC0 (CC0)')); el.append(w); look(); musT = setInterval(look, 300);
  },
  close() { clearInterval(musT); },
};

/* 지갑(읽기만) */
css(`.ph-card{position:relative;flex:none;overflow:hidden;border-radius:20px;padding:18px 20px;margin:4px 0 12px;background:radial-gradient(120% 130% at 100% 0,rgba(214,169,74,.3),transparent 55%),linear-gradient(150deg,#1d6b48,#0f3f2a);color:#fff8ea}
.ph-card small{display:block;font-size:13px;color:#d5e2d6}.ph-card b{display:block;margin-top:4px;font:700 32px/1.15 var(--display);font-variant-numeric:tabular-nums}.ph-card svg{position:absolute;right:-10px;bottom:-16px;width:104px;height:104px;fill:rgba(255,248,234,.1)}
@media (max-height:500px){.ph-duo{display:grid!important;grid-template:auto 1fr/minmax(0,1fr) minmax(0,1.15fr);gap:0 22px;align-items:start}.ph-duo .ph-list{grid-row:1/3;grid-column:2}.ph-list div{padding:9px 2px}.ph-duo .ph-note{margin:0;padding-top:4px}}`);
/* 돈의 지금 모습. chips = 지갑에서 산 칩만(토너먼트 칩은 돈이 아니다) */
function money() {
  const me = Game.players[0], all = Game.worth(), chips = all - Wallet.cash, tour = Game.tourney.on, d = Wallet.net(chips), here = Lounge.here, away = { cage: '카운터', bj: '블랙잭', slots: '슬롯머신' }[here];
  const day = d ? (d > 0 ? '+' : '−') + fmt(Math.abs(d)) : '본전', live = me ? me.chips : 0;
  return { all, chips, tour, day, head: away || (tour ? '토너먼트 · 칩 ' + fmt(live) : Game.SB + '/' + Game.BB + ' 테이블 · 칩 ' + fmt(live)), sub: '지갑 ' + fmt(Wallet.cash) + ' · 오늘 ' + day };
}
let monT = 0;
const wallet = {
  id: 'wallet', name: '지갑', tint: '#84512f', order: 80, icon: svg('<path d="M4 8.2V17a2.4 2.4 0 0 0 2.4 2.4h11.2A2.4 2.4 0 0 0 20 17v-6.4a2.4 2.4 0 0 0-2.4-2.4H4zm0 0V7a2.4 2.4 0 0 1 2.4-2.4h9.8v3.6"/><path d="M16.4 13.8h.1" stroke-width="2.6"/>'),
  open(el) {
    const w = mk('div', 'ph-pad ph-duo'), c = mk('div', 'ph-card'), sum = mk('b'), l = mk('dl', 'ph-list'), v = {}, note = mk('p', 'ph-note'); c.append(mk('small', '', '합계'), sum); c.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5C9 7 4 9.6 4 14a4.2 4.2 0 0 0 7 3.1c-.2 1.7-.9 3-2 4.4h6c-1.1-1.4-1.8-2.7-2-4.4a4.2 4.2 0 0 0 7-3.1c0-4.4-5-7-8-11.5z"/></svg>');
    for (const [k, t] of [['cash', '지갑 돈'], ['chips', '테이블 위 칩'], ['tour', '토너먼트 칩'], ['day', '오늘 손익']]) { const d = mk('div'); v[k] = mk('dd'); d.append(mk('dt', '', t), v[k]); l.append(d); }
    const look = () => { const m = money(); put(sum, fmt(m.all)); put(v.cash, fmt(Wallet.cash)); put(v.chips, fmt(m.chips)); v.chips.parentNode.hidden = m.tour; v.tour.parentNode.hidden = !m.tour; if (m.tour) put(v.tour, fmt(Game.players[0].chips)); put(v.day, m.day); put(note, m.tour ? '토너먼트 칩은 합계에서 제외' : Net.on ? '친구 테이블 칩은 별도' : '놀이용 돈'); };
    w.append(c, l, note); el.append(w); look(); monT = setInterval(look, 500);
  },
  close() { clearInterval(monT); },
};

window.Phone = {
  add(a) { apps.push(a); refresh(); }, open, close, css, store, apps, notify, refresh, title(t) { if (cur && dom.title) put(dom.title, t || cur.name); },
  get isOpen() { return !!box; }, get app() { return cur ? cur.id : ''; }, get lending() { return lending; }, get called() { return !!box || !!turn && said; },
  get spot() { return spot && !pocket ? spot : null; }, rise,
  _dbg: { SPOT, SIZE, search, blocks, score, sight, seen, inset, quad, hit, wake, get ph() { return ph; }, get spot() { return spot; }, get pocket() { return pocket; }, get lit() { return lit; }, settle },
};
/* 위쪽 단추에서 옮겨 온 것들: 누르면 폰을 내려놓고 그 창을 연다 */
const jump = (id, name, tint, order, d, run, more) => Object.assign({ id, name, tint, order, icon: svg(d), open() { setTimeout(() => { close(true); run(); }, 0); } }, more);
const help = jump('help', '도움말', '#6b5a8a', 80, '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.6 2.3c-.8.5-1.2 1-1.2 1.9"/><path d="M12 16.6h.01" stroke-width="2.4"/>', () => App.open('coach'));
const party = jump('party', '친구방', '#2f6f8f', 20, '<circle cx="8.5" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.4"/><path d="M3 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15 14.6c2.6-.3 4.8 1.200 5.600 4"/>', () => Net.panel(), { locked: () => Game.tourney.on ? '토너먼트 끝난 뒤에 가능' : '' });
const seat = jump('seat', '자리', '#7a5a2e', 85, '<path d="M7 4.5v8.500h10V4.500"/><path d="M5 13h14v3.500H5z"/><path d="M7 16.500V20M17 16.500V20"/>', () => App.open('settings', 'seatMap'), { hidden: () => !!(window.Lounge && Lounge.here) });
for (const a of [settings, record, music, wallet, help, party, seat]) Phone.add(a);
})();
