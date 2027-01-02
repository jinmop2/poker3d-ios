/* dealer.js — 딜러: 카드와 칩이 테이블 위에서 움직이는 모든 연출.  전역: Dealer
 *
 * game.js 가 아래 함수를 순서대로 부르고 Promise 를 기다린다. 규칙·금액 계산은 여기서 하지 않는다.
 *
 *   Dealer.init()
 *   Dealer.figure                         딜러 People 모형
 *   Dealer.potGroup                       팟 칩 더미(Chips 더미)
 *   Dealer.newHand(buttonSeat) → Promise  덱을 섞고(리플·스트립·컷) 딜러 버튼을 그 좌석 앞으로 보낸다
 *   Dealer.dealHole(deals, players) → Promise
 *        deals = [{seat, card, index}] 나눌 순서. 카드 객체를 만들어 players[seat].meshes[index] 에 넣고
 *        P3D.holePose(seat, index) 자세(뒷면이 위)로 보낸다. 카드 객체는 덱에서 뽑히는 순간에 만들어진다.
 *   Dealer.dealBoard(cardIds, startIndex, boardCards) → Promise
 *        번 카드 한 장을 버리고, 공용 카드를 P3D.boardPose(startIndex + k) 에 앞면이 보이게 깐다. 만든 객체를 boardCards 에
 *        (보드 순서대로) push — 카드가 뒤집히는 순간에 들어가고, Promise 가 끝날 때는 전부 들어 있다.
 *   Dealer.muck(player) → Promise         폴드한 사람의 카드(player.meshes)를 먹(버림 더미)으로 걷는다
 *   Dealer.collectBets(bettors, potTotal) → Promise    각자의 betGroup 칩을 팟으로 모은다. 끝나면 팟 더미 = potTotal
 *   Dealer.pullUnused(boardCards, idx) → Promise       승부가 난 뒤: 이긴 족보에 안 쓰인 보드 카드(순번 배열 idx)를 딜러가 손끝으로 짚어 자기 쪽으로
 *        PULL 만큼 당겨 뺀다. 쓰인 카드는 제자리에 남아 이긴 다섯 장이 한눈에 보인다
 *   Dealer.award(payouts, players[, dead]) → Promise   payouts = [{seat, amount}] 만큼 팟에서 각자의 stackGroup 으로 밀어 준다.  Dealer.bury(dead) = 올인 쇼다운에서 진 패를 딜러가 그 자리에서 엎는다(걷는 것은 판을 치울 때).
 *   Dealer.cleanup(players, boardCards) → Promise      판이 끝난 뒤 테이블 위 카드를 전부 걷어 덱에 합친다(배열은 부르는 즉시 비움)
 *   Dealer.sell(player, n) → Promise                   판 사이에 칩을 다시 산 사람에게: 트레이에서 n 어치를 꺼내 그 사람 앞까지 밀어 준다. 끝나면 stackGroup 이 n 만큼 늘어 있다
 *   Dealer.say(text, ms)                  딜러의 말(말풍선)
 *   Dealer.announce(kind, data)           game.js 가 진행 상황을 알려 준다. 딜러가 말·몸짓으로 반응할지는 여기서 정한다.
 *        'newHand' {handNo, hand}   'turn' {player}   'action' {player, result, label}
 *        'street' {name:'플랍'|'턴'|'리버', cards, pot}   'showdown' {players}   'win' {res, winners, title}
 *
 * ── 추가 ──
 *   Dealer.deck                           덱 뭉치 객체(읽기용). 판 중에는 딜러의 덱 손에 들려 있고, 팟을 밀어 줄 때 딜러 앞(섞는 자리)에 내려놓는다.
 *                                         몸짓을 생략하는 방식(아래)에서는 늘 P3D.spots.deck 에 놓여 있다. 섞는 동안에는 visible = false(조각으로 대신 보임)
 *   Dealer.button                         딜러 버튼 객체(읽기용)
 *   Dealer.state() → { deck, onTable, burned, mucked, deckIn:'table'|'hand', stubHand, workHand, busy }   점검용 스냅숏
 *                                         (deck + onTable 은 언제나 52, busy = 진행 중인 await 연출 수)
 *   People.POSES.deck                     덱을 받쳐 쥐는 손 모양(init 에서 등록)
 *
 * 순서: 판 사이 — 카드 걷기(cleanup) → 리플·(첫 판은 리플 한 번 더)·스트립·리플·컷 → 덱을 덱 손에 → 버튼 밀기(newHand)
 *        홀 카드 — 덱 손의 덱에서 한 장씩 낮게 던진다(뒷면이 위, 수직축 회전, 끝에서 미끄러져 계약 자세에 선다)
 *        스트리트 — 펠트를 두드리고, 번 카드 한 장, 플랍은 엎은 묶음을 뒤집으며 펼치고 턴·리버는 한 장씩 뒤집어 놓는다
 *        칩 — 베팅은 팟으로 쓸려 오고, 팟은 승자 앞까지 더미째 밀려 간다. 곧장 가면 깔린 보드를 밟는 더미는 보드 끝을 돌아서 간다
 *             (그동안 그 Chips 그룹의 position 을 옮겼다가 끝나면 제자리로 돌려놓는다). 나눠 먹는 팟은 몫을 갈라 각자에게 보낸다.
 * 손잡이: 덱 자리(P3D.spots.deck)가 있는 쪽 손이 덱을 쥐고(stub hand) 반대 손이 돌리고·깔고·걷는다(work hand).
 *        덱 자리가 딜러의 왼쪽(+x)이면 오른손잡이 딜러, 오른쪽이면 왼손잡이 딜러가 되어 팔이 엇갈리지 않는다.
 * 시간: 모든 대기·이동은 P3D.sleep / animate / tween 을 거친다. P3D.reduced 이거나 P3D.speed < 0.05(테스트 빨리 감기)면
 *        몸짓을 건너뛰고 물건만 제자리로 보낸다 — 배열·금액·최종 자세는 두 방식이 같다.
 * 끊김: muck·말·쉬는 동작처럼 game.js 가 기다리지 않는 몸짓은 다음 일이 시작되면 그 자리에서 접는다. 카드는 손에 붙이지 않고
 *        매 프레임 손을 따라가게만 하므로(뒷면이 늘 위), 끊겨도 손에 남는 카드가 없고 각자 정해진 자리로 스스로 들어간다.
 */
(function () {
'use strict';
const T = THREE, { scene, TOP, spots, seats, tween, sleep, animate } = P3D;
const V3 = T.Vector3, QT = T.Quaternion;
const PI = Math.PI, HALF = PI / 2, TAU = PI * 2;
const CW = Cards.W, CH = Cards.H, DH = Cards.DECK_H;
const FELT = TOP + 0.0012;                           // 펠트에 놓인 카드의 중심 높이(P3D.holePose / boardPose 와 같은 값)
const lin = t => t, smooth = t => t * t * (3 - 2 * t), clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const hash01 = (i, k) => { const h = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return h - Math.floor(h); };
const fmt = n => Math.round(n).toLocaleString('ko-KR');
const plain = () => P3D.reduced || P3D.speed < 0.05;  // 몸짓 없이 물건만 옮기는 방식

/* 손잡이. C(x, y, z): 오른손잡이 기준(덱 손 쪽이 +x)으로 쓴 딜러 앞 좌표 → 월드 */
const SG = spots.deck.x >= 0 ? 1 : -1, SH = SG > 0 ? 'L' : 'R', WH = SG > 0 ? 'R' : 'L';
const HM = SH === 'L' ? -1 : 1;                      // people.js 손 좌표의 좌우(왼손은 x 가 뒤집혀 있다)
const C = (x, y, z) => new V3(SG * x, TOP + y, z);
const MAT = C(0, 0, -0.325);                         // 섞는 자리(딜러 바로 앞, 트레이와 팟 사이)
const Y_AXIS = new V3(0, 1, 0);

let fig = null, deck = null, button = null, potGroup = null, sayEl = null, sayTimer = 0, sayW = 0, sayTop = 0, sayLow = 0, sayOn = false, sayX = 0, sayY = 0, saySX = 0, saySY = 0, sayGX = 0, sayGY = 0, sayTail = 0;
const sayEye = new V3(), sayAt = new V3();
const tagUnder = (x, y) => Game.players.find(p => p.tag && !p.tag.hidden && p.tagF !== 0 && p.tagX !== undefined && x - sayW / 2 < p.tagX + p.tagW + 4 && p.tagX - 4 < x + sayW / 2 && y < p.tagY + p.tagH + 4 && p.tagY - 4 < y + 30);      // 말풍선 밑에 깔리는 이름표
let deckN = 52, deckIn = 'table', onTable = 0;
let mucked = [], burned = [], seen = [], scooping = [];
let job = 0, busy = 0, handCount = 0, gazeSeat = -1, guest = false, greet = 0, eyes = null;
let hurry = 0, stubLine = Promise.resolve();
const line = { L: Promise.resolve(), R: Promise.resolve() }, actH = { L: 0, R: 0 };          // 손마다: 기다리지 않는 몸짓(먹)의 줄, 기다리는 일이 그 손을 쓰는 중인지
const HS = ms => hurry ? ms * 0.6 : ms;
/* 손끼리, 손님 팔과 서로 기다릴 때의 끝: 까닭이 무엇이든 이만큼 지나면 그냥 간다(잠깐 포개지는 것이 판이 서는 것보다 낫다) */
async function until(ok, ms) { for (let t = 0; !ok(); t += 20) { if (t >= ms) { console.warn('딜러가 기다리다 그냥 갑니다', ms, String(ok).slice(0, 90)); return false; } await sleep(20); } return true; }
const upTo = (p, ms) => Promise.race([p, sleep(ms)]);
const mj = t => t * t * t * (10 + t * (-15 + 6 * t));
/* 엄지·검지로 카드의 딜러 쪽 변을 집는 자리: 카드 가운데에서 변 쪽으로 이만큼(검지는 카드 위, 엄지는 변에) */
const nip = c => CH / 2 * c.scale.x - 0.006, NIP_Y = 0.0024;
const A_TIP = 0.085, TIP_PITCH = 0.16;               // 편 손의 접점에서 손끝(지문)까지의 거리, 손끝이 바닥에 닿게 숙이는 각
const v1 = new V3(), v2 = new V3(), v3 = new V3(), q1 = new QT(), q2 = new QT(), e1 = new T.Euler();

/* ═════════════ 자리 ═════════════ */
function burnPose(k) {                               // 번 카드는 조금씩 어긋나게 포갠다
  const b = spots.burn;                              // 다음 번 카드는 먼저 놓은 번 카드 옆에 그 밑으로 끼운다(몇 장 버렸는지 보인다)
  return { x: b.x - SG * 0.034 * k, y: FELT + Math.max(0, 2 - k) * 0.0007, z: b.z + 0.005 * k, rx: HALF, ry: SG * (0.05 - 0.05 * k) };
}
function muckPose(j) {                               // 먹 더미: 순번으로 정해지는 흐트러진 자리(빨리 감아도 같은 자리)
  const m = spots.muck, a = hash01(j, 1) * TAU, r = 0.005 + 0.015 * hash01(j, 2);
  return { x: m.x + Math.cos(a) * r, y: FELT + j * 0.0007, z: m.z + Math.sin(a) * r, rx: HALF, ry: (hash01(j, 3) - 0.5) * 1.5 + (j & 1 ? PI : 0) };
}
function place(card, to) {                           // 그 자세로 바로 놓는다
  unfollow(card); if (card.userData.dFly) card.userData.dFly.dead = true;
  P3D.killTweens(card);
  card.position.set(to.x, to.y, to.z); card.rotation.set(to.rx, to.ry, to.rz || 0); card.scale.setScalar(to.s || 1);
}

/* ═════════════ 덱 ═════════════ */
function setDeck(n) { deckN = n; deck.userData.setCount(n); }
function deckTop(out) { return deck.localToWorld(out.set(0, DH * (deckN / 52) - DH / 2, 0)); }
/* 덱 맨 윗장을 뽑는다(덱이 한 장 얇아진다). 뒷면이 위, 덱과 같은 방향 */
function drawCard(id) {
  const c = Cards.make(id);
  deck.updateWorldMatrix(true, false);
  deckTop(v1); v2.set(0, 0, 1).transformDirection(deck.matrixWorld);
  c.position.set(v1.x, Math.max(v1.y, FELT), v1.z); c.rotation.set(HALF, Math.atan2(v2.x, v2.z), 0);
  setDeck(deckN - 1); onTable++;
  return c;
}
function discard(card) { if (!card.userData.disposed) { unfollow(card); if (card.userData.dFly) card.userData.dFly.dead = true; Cards.dispose(card); onTable--; } }

/* 물체를 부모 좌표에서 옮긴다(자세는 구면 보간). 같은 물체에 새 glide 가 오면 앞의 것은 멈춘다 */
function glide(obj, pos, quat, ms, arc, ease) {
  const ud = obj.userData, id = ud.glide = (ud.glide || 0) + 1, p0 = obj.position.clone(), qa = obj.quaternion.clone(), qb = quat ? quat.clone() : null, p1 = pos.clone();
  return animate(ms, e => {
    if (ud.glide !== id) return;
    obj.position.lerpVectors(p0, p1, e); if (arc) obj.position.y += arc * Math.sin(PI * e);
    if (qb) obj.quaternion.slerpQuaternions(qa, qb, e);
  }, ease ? { ease } : undefined);
}
function stopGlide(obj) { obj.userData.glide = (obj.userData.glide || 0) + 1; }

/* 덱 손(stub hand): 손바닥을 위로 해 덱을 받쳐 쥔다(메카닉 그립). 덱은 손 좌표에 붙어 손과 함께 움직인다 */
const PSI = -0.55 * SG;                              // 손끝이 몸 안쪽·앞을 향한다
const QP = new QT().setFromEuler(new T.Euler(0, PSI, PI, 'YXZ'));
const DL = new V3(0.006 * HM, -0.019 - DH / 2, 0.078), QL = new QT().setFromEuler(new T.Euler(0, -0.5 * HM, PI));
const STUB_OPT = { palm: PI, yaw: PSI, grip: 'deck' };
const REST_C = new V3(spots.deck.x, TOP + 0.049, spots.deck.z);     // 쉴 때: 손등을 펠트에 얹고 덱 자리 바로 위에
/* 내가 딜러 바로 옆(덱 손 쪽)에 앉으면 덱을 가슴 앞으로 당겨 쥐고 있는다: 덱 자리 위에 두면 벌어진 팔꿈치가 칩을 내는 내 팔이 지나는 데에 있다 */
const HOLD_C = C(0.115, 0.075, -0.47), holdC = () => { const c = P3D.seats[0].cards; return P3D.seats.length > 5 && c.z < -0.2 && c.x * SG > 0.3 ? HOLD_C : offPot(actH[WH] && !central ? SIDE_C : IDLE_C); };
/* 보통은 덱을 쥔 채 몸 앞에 모아 든다: 아래팔을 레일에 얹고 덱은 트레이 앞 끝 위에 살짝 떠 있다. 덱 자리(x 0.23) 위에 두면 그쪽 팔만 바깥으로 뻗어 팔꿈치가 벌어진다 */
const IDLE_C = C(0.11, 0.092, -0.314), SIDE_C = C(0.235, 0.066, -0.332);      // SIDE_C: 작업 손이 몸 앞을 오가며 일하는 동안 비켜서 기다리는 자리
const DEAL_C = C(0.07, 0.056, -0.335);                              // 돌릴 때: 몸 앞으로 조금 당겨 든다
let stubC = null, openC = null;                                     // 'deck' · 'open' 손 자세의 접점(손 좌표)
const stubGoal = c => new V3().copy(stubC).sub(DL).applyQuaternion(QP).add(c);   // 덱 중심이 c 에 오게 하는 손 목표
function stubTo(c, ms) { return fig.reach(SH, stubGoal(c), ms, STUB_OPT); }
function palmUp(c, ms) { return fig.reach(SH, new V3().copy(openC).sub(DL).applyQuaternion(QP).add(c), ms, { palm: PI, yaw: PSI, grip: 'open' }); }      // 손바닥을 펴고 덱이 얹히기를 기다린다
const REST_X = 0.105, REST_Z = -0.344, REST_UP = 0.0285, REST_TILT = 0.35;               // 쉬는 두 손은 손끝이 맞닿지 않고 팟 더미에도 걸리지 않을 만큼 벌린다(머크·덱은 덮지 않는다). 손목을 조금 세워 손끝만 펠트에 댄다: 손바닥을 붙이면 레일을 넘어오는 아래팔이 가팔라져 팔꿈치가 들리고 벌어진다
function freeRest() { restBy(SH); }                  // 덱을 내려놓은 덱 손이 쉬는 자리(작업 손과 대칭)
/* 팟이 크면 쉬는 손도 덱을 쥔 손도 팟 기둥에 묻힌다: 그쪽으로 나온 만큼 벌려 둔다(팟이 달라질 때만 다시 잰다) */
const restX = { L: REST_X, R: REST_X }; let potWas = 0;
function potSide(dir, z0, z1) { let e = 0; if (potGroup && potGroup.userData.amount) for (const k of Chips.columnsOf(potGroup)) if (k.z > z0 && k.z < z1) e = Math.max(e, k.x * dir + Chips.R); return e; }
const offPot = c => { const e = potSide(SG, c.z - 0.08, c.z + 0.09) + 0.062; return new V3(SG * Math.max(c.x * SG, Math.min(e, 0.25)), e > 0.25 ? Math.max(c.y, TOP + 0.12) : c.y, c.z); };      // 비킬 자리가 모자라면 팟 위로 든다
function restBy(h) { const x = restX[h]; fig.setRest(h, C(HX[h] * x, REST_UP, REST_Z), { pitch: REST_TILT, yaw: -HX[h] * lerp(0.72, 0.35, clamp((x - REST_X) / 0.06, 0, 1)) }); }
function restWide(now) {
  if (!actH[WH]) { central = false; if (waits && !using[WH]) { waits = false; if (deckIn === 'hand' && !using[SH] && !mucking[SH] && !braced[SH]) restH(SH, 440); } }      // 비켜서 기다리던 덱을 다시 몸 앞으로
  const a = potGroup.userData.amount || 0; if (!now && (a === potWas || using.L || using.R)) return; potWas = a;
  if (deckIn === 'hand' && deckAt && holdC().distanceTo(deckAt) > 0.006) restDeck();
  for (const h of ['L', 'R']) { const x = clamp(potSide(HX[h], -0.4, -0.18) + 0.07, REST_X, Math.min(0.27, roomOf(h))); if (Math.abs(x - restX[h]) < 0.006) continue; restX[h] = x; if (h !== SH || deckIn !== 'hand') restBy(h); }
}
/* 쉬러 가는 손이 팟 위를 지나면 기둥 꼭대기를 넘을 만큼 든다 */
const ov = new V3();
function potTop(a, b, w) {                           // a→b 길(옆으로 w 까지)에 선 팟 기둥 가운데 가장 높은 꼭대기. 없으면 0
  if (!potGroup || !potGroup.userData.amount) return 0;
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1; let top = 0;
  for (const k of Chips.columnsOf(potGroup)) {
    const e = clamp(((k.x - a.x) * dx + (k.z - a.z) * dz) / L2, 0, 1);
    if (Math.hypot(k.x - a.x - dx * e, k.z - a.z - dz * e) < Chips.R + w) top = Math.max(top, k.top);
  }
  return top;
}
function overPot(h, to, w) {                        // w = 길 옆 이만큼까지의 기둥을 넘는다(손끝이 앞으로 뻗은 손은 넓게)
  if (!potGroup || !potGroup.userData.amount) return undefined;
  fig.hand(h).getWorldPosition(ov); const dx = to.x - ov.x, dz = to.z - ov.z, D = Math.hypot(dx, dz); if (D < 0.05) return undefined;
  let lift = clamp(D * 0.16, 0.015, 0.07);
  for (const k of Chips.columnsOf(potGroup)) {
    const m = ((k.x - ov.x) * dx + (k.z - ov.z) * dz) / D; if (Math.abs((k.x - ov.x) * dz - (k.z - ov.z) * dx) / D > Chips.R + (w || 0.045)) continue;
    for (let i = -1; i < 2; i++) { const e = (m + i * 0.035) / D; if (e > 0.06 && e < 0.94) lift = Math.max(lift, (k.top + 0.022 - ov.y - (to.y - ov.y) * e) / Math.sin(PI * e)); }
  }
  return Math.min(lift, 0.13);
}
let deckAt = null, waits = false, central = false;                                   // 덱을 쥐고 쉬는 자리(팟이 커지면 옆으로 비킨다). waits = 비켜서 기다리는 중, central = 작업 손이 제 쪽에서만 일하니 비키지 않아도 된다
function restDeck() { const c = deckAt = holdC(); waits = !!actH[WH] && !central && c !== HOLD_C; fig.setRest(SH, stubGoal(c), c === HOLD_C ? Object.assign({ stay: 0.03 }, STUB_OPT) : STUB_OPT); }
function deckToHand(ms) {
  stopGlide(deck);
  fig.hand(SH).parent.attach(deck); deckIn = 'hand';
  restDeck();
  return glide(deck, DL, QL, ms);
}
const QY = new QT();
function deckToTable(pos, yaw, ms, arc) {
  stopGlide(deck);
  if (deck.parent !== scene) scene.attach(deck);
  deckIn = 'table'; freeRest();
  return glide(deck, v1.set(pos.x, TOP + DH / 2, pos.z), QY.setFromAxisAngle(Y_AXIS, yaw || 0), ms, arc || 0);
}
function deckSnap(pos, yaw) {
  stopGlide(deck); scene.add(deck);
  deck.position.set(pos.x, TOP + DH / 2, pos.z); deck.rotation.set(0, yaw || 0, 0);
  if (deckIn !== 'table') { deckIn = 'table'; freeRest(); }
}
/* 덱 손이 쥔 덱을 제 자리(덱 자리)에 내려놓는다 — 그 손으로 다른 일을 해야 할 때 */
const stubDrop = ms => (stubLine = stubLine.then(() => doStubDrop(ms)).catch(e => { console.error(e); }));
const stubUp = () => (stubLine = stubLine.then(doStubUp).catch(e => { console.error(e); }));
async function doStubDrop(ms) {
  if (deckIn !== 'hand') return;
  deck.getWorldPosition(v1);
  /* 덱 자리 바로 위로 가져가서 내려놓는다. 몸 앞에서 오는 길이면(12 cm 남짓) 다 가서 멈추지 않고 지나가며 놓는다: 손은 어차피 그쪽으로 나가는 길이라 그만큼 늦어지지 않는다 */
  const far = Math.hypot(v1.x - spots.deck.x, v1.z - spots.deck.z);
  if (far > 0.015) { const G = stubGoal(REST_C), t = HS(far < 0.2 ? 50 + 600 * far : 170), go = fig.reach(SH, G, t, STUB_OPT); if (far < 0.2) await sleep(t * 0.6); else { await go; await settleHand(SH, G, 0.01); } }
  stopGlide(deck); scene.attach(deck);
  deckIn = 'table'; freeRest();
  await glide(deck, v1.set(spots.deck.x, TOP + DH / 2, spots.deck.z), QY.setFromAxisAngle(Y_AXIS, 0), ms);
}
/* 덱 손이 내려놓은 덱으로 가서 다시 받쳐 쥔다 */
async function doStubUp() {
  if (deckIn === 'hand') return;
  const c = v3.set(deck.position.x, deck.position.y + 0.03, deck.position.z).clone(), G = stubGoal(c);
  for (let i = 0; i < 3; i++) { await fig.reach(SH, G, 250, { palm: PI, grip: 'deck' }); if (await settleHand(SH, G, 0.02)) break; }   // 다른 몸짓에 밀렸으면 다시 간다
  if (deckIn === 'hand') return;
  const pick = deckToHand(HS(130)); restH(SH, 260);
  await pick;
}
/* 이 판에 카드를 더 돌릴 일이 남았나 — 아니면 덱을 도로 집지 않는다(집자마자 팟을 밀어 주러 다시 내려놓게 된다) */
const moreCards = () => (!boardRef || boardRef.length < 5) && seen.filter(p => p.inHand && !p.folded).length > 1;
/* 내려놓인 덱을 손으로 눌러 섞는 자리로 끌어다 놓는다(가는 동안 가로로 돌려 놓는다) */
async function deckToMat(h) {
  await stubDrop(HS(100));
  stopGlide(deck);
  const top = DH * Math.max(8, deckN) / 52, dx = MAT.x - deck.position.x, dz = MAT.z - deck.position.z, G = new V3(deck.position.x, TOP + top + 0.003, deck.position.z);
  if (Math.hypot(dx, dz) < 0.004 && Math.abs(wrapPi(deck.rotation.y - HALF)) < 0.02) { deckSnap(MAT, HALF); return; }
  await touch(h, G, 240, { grip: 'hold', lift: 0.04 });
  stick(deck, h, { yFix: TOP + DH / 2, qTo: new QT().setFromAxisAngle(Y_AXIS, HALF), qMs: 70 });
  G.x += dx; G.z += dz;
  await fig.reach(h, G, HS(120 + 600 * Math.hypot(dx, dz)), { grip: 'hold', lift: 0 }); await settleHand(h, G, 0.006);
  await sleep(60);
  unfollow(deck); deckSnap(MAT, HALF);
}
/* 작업 손이 덱에서 윗장을 집는 점(덱 손이 c 에 있을 때) — 윗장은 엄지에 밀려 작업 손 쪽·앞으로 살짝 나와 있다 */
const GDIR = new V3(SG * 0.7, 0, 0.714).normalize();
function grabAt(c, out) { return out.set(c.x - SG * 0.012, c.y + DH * (deckN / 52 - 0.5) + 0.003, c.z + 0.008); }
const PINCH = { grip: 'pinch', dir: GDIR, lift: 0.02 };

/* ═════════════ 손을 따라가는 카드 ═════════════
 * 카드는 손의 자식으로 붙이지 않는다: 매 프레임 손끝 접점의 월드 좌표만 받아 수평을 지킨 채 따라간다(뒷면이 늘 위) */
const followers = [];
function follow(card, h, a, b, yawTo) {              // 손끝 접점 앞 a, 위 b 에 바로 붙인다
  unfollow(card); if (card.userData.dFly) card.userData.dFly.dead = true;
  const f = { card, h, a, b, yawTo: yawTo === undefined ? null : yawTo, ox: 0, oz: 0, yFix: null, up: 0, minY: FELT, qTo: null, qMs: 100, sTo: 0, pile: false, drop: null, vx: 0, vz: 0 };
  followers.push(f); stepFollower(f, 0);
  return f;
}
/* 지금 놓인 자리 그대로 손에 붙인다(펄쩍 뛰지 않는다). 물건은 손 접점 앞 a 지점을 따라 돌고, 그 점과의 어긋남(ox, oz)은 그대로 둔다.
 *   o = { a, yFix(높이 고정) | 생략(손 높이를 따라감), minY, qTo(이 자세로 돌아간다)·qMs, sTo(이 크기로), pile(칩 더미), drop{x, dir, pose}, sq{x, z}(어긋남이 이 값으로 모인다 = 뭉치가 가지런해진다) } */
function stick(obj, h, o) {
  o = o || {};
  unfollow(obj); if (obj.userData.dFly) obj.userData.dFly.dead = true;
  P3D.killTweens(obj);
  const g = fig.hand(h), a = o.a || 0;
  g.getWorldPosition(v1); g.getWorldQuaternion(q1);
  v2.set(0, 0, 1).applyQuaternion(q1); v2.y = 0; const l = v2.length() || 1;
  const f = { card: obj, h, a, b: obj.position.y - v1.y, yawTo: null, ox: obj.position.x - (v1.x + v2.x / l * a), oz: obj.position.z - (v1.z + v2.z / l * a),
    yFix: o.yFix === undefined ? null : o.yFix, up: 0, minY: o.minY === undefined ? FELT : o.minY, qTo: o.qTo || null, qMs: o.qMs || 100, sTo: o.sTo || 0, pile: !!o.pile, drop: o.drop || null, sq: o.sq || null, vx: 0, vz: 0, rise: o.pile ? rider(obj) : null, flow: o.flow ? Chips.flow(obj) : null };      // flow: 펠트 위로 미는 칩 더미 — 다른 기둥에 닿으면 둘레로 비켜 흐른다
  followers.push(f);
  return f;
}
function follower(obj) { for (let i = 0; i < followers.length; i++) if (followers[i].card === obj) return followers[i]; return null; }
function unfollow(card) { for (let i = followers.length - 1; i >= 0; i--) if (followers[i].card === card) followers.splice(i, 1); }
function stepFollower(f, dt) {
  const g = fig.hand(f.h), c = f.card;
  if (c.userData.disposed) { unfollow(c); return; }
  if (f.edge) { stepEdge(f, g, c, dt); return; }
  if (f.hinge) { stepHinge(f, g, c); return; }
  g.getWorldPosition(v1); g.getWorldQuaternion(q1);
  v2.set(0, 0, 1).applyQuaternion(q1); v2.y = 0;
  if (f.sq && dt > 0) { const k = Math.min(1, dt / (110 * Math.max(P3D.speed, 0.01))); f.ox += (f.sq.x - f.ox) * k; f.oz += (f.sq.z - f.oz) * k; }
  const l = v2.length() || 1; let x = v1.x + v2.x / l * f.a + f.ox, z = v1.z + v2.z / l * f.a + f.oz;
  if (f.way) { const o = f.way(); x = o.x; z = o.z; }      // 손이 미는 더미 앞에서 길을 따라 밀려 가는 더미(deliver)
  if (dt > 0) { f.vx = (x - c.position.x) / dt; f.vz = (z - c.position.z) / dt; }
  c.position.set(x, f.yFix !== null ? f.yFix : Math.max(f.minY, v1.y + f.b + f.up), z);
  if (f.rise) c.position.y = Math.max(c.position.y, (f.yFix === null ? f.minY : f.yFix) + f.rise(dt));
  if (dt > 0) {
    const sp = Math.max(P3D.speed, 0.01);
    if (f.yawTo !== null) c.rotation.y += wrapPi(f.yawTo - c.rotation.y) * Math.min(1, dt / (60 * sp));
    if (f.qTo) c.quaternion.slerp(f.qTo, Math.min(1, dt / (f.qMs * sp)));
    if (f.sTo) c.scale.setScalar(lerp(c.scale.x, f.sTo, Math.min(1, dt / (90 * sp))));
  }
  if (f.pile) { c.updateMatrixWorld(); if (f.flow) f.flow(); }
  if (f.drop && (x - f.drop.x) * f.drop.dir >= 0) place(c, f.drop.pose);
}

/* ── 끝을 집은 카드 ──
 * 'edge' 손 모양은 엄지와 손가락 끝 사이에 카드의 짧은 변 1.3 cm 만 문다. 카드는 그 손에 굳게 붙어 손목이 도는 대로 같이 돈다(따로 돌리면 손을 뚫는다).
 *   손 좌표: +z 손끝, +y 손등. 카드 앞면은 손바닥 쪽 → 손을 엎어(palm 0) 쥐면 뒷면이 보이고, 손목을 바깥으로 젖혀 손바닥이 위로 오면(palm PI) 앞면이 위로 온다.
 *   (오른손이면 딜러가 보기에 시계 방향으로 돌려 뒤집는 것이다 — 실제 딜러가 턴·리버를 까는 쪽)
 *   f = { sw: 손 안에서 카드가 비스듬히 물린 각, lift: 묶음에서 이 장의 높이, t/ms: 덱에서 나온 자세가 손에 물리기까지, p0/q0: 그때의 손 좌표 자세 } */
const EDGE = { A: 0, B: 0 }, Q_FACE = new QT().setFromEuler(new T.Euler(-HALF, 0, 0)).multiply(new QT().setFromAxisAngle(new V3(0, 1, 0), Math.PI)), X_AXIS = new V3(1, 0, 0), Z_AXIS = new V3(0, 0, 1);
const eP = new V3(), eQ = new QT(), eG = new V3(), eH = new QT();
function edgeLocal(sw, lift, s, p, q) {              // 물린 카드의 손 좌표 자세
  const l = CH * s / 2;
  p.set(Math.sin(sw) * l, EDGE.B + lift, EDGE.A + Math.cos(sw) * l);
  if (q) q.setFromAxisAngle(Y_AXIS, sw).multiply(Q_FACE);
  return p;
}
function stepEdge(f, g, c, dt) {
  g.getWorldPosition(eG); g.getWorldQuaternion(eH);
  edgeLocal(f.sw, f.lift, c.scale.x, eP, eQ);
  if (f.t < 1) {
    f.t = Math.min(1, f.t + dt / (f.ms * Math.max(P3D.speed, 0.01)));
    const e = smooth(f.t); eP.lerpVectors(f.p0, eP, e); eQ.slerpQuaternions(f.q0, eQ, e);
  }
  c.position.copy(eP).applyQuaternion(eH).add(eG); c.quaternion.multiplyQuaternions(eH, eQ);
}
function holdEdge(c, h, sw, lift, ms) {              // 지금 자리에서 손에 물린다
  unfollow(c); if (c.userData.dFly) c.userData.dFly.dead = true; P3D.killTweens(c);
  const g = fig.hand(h), f = { card: c, h, edge: true, sw, lift, t: 0, ms, p0: new V3(), q0: new QT(), vx: 0, vz: 0 };
  g.getWorldPosition(eG); g.getWorldQuaternion(eH).invert();
  f.p0.copy(c.position).sub(eG).applyQuaternion(eH); f.q0.multiplyQuaternions(eH, c.quaternion);
  edgeLocal(sw, lift, 1, eP, eQ);
  const alt = f.q0.clone().multiply(q1.setFromAxisAngle(Z_AXIS, PI));                 // 뒷면은 위아래가 같다: 덜 도는 쪽으로 문다
  if (Math.abs(alt.dot(eQ)) > Math.abs(f.q0.dot(eQ))) f.q0.copy(alt);
  followers.push(f); return f;
}
/* 기울어진 카드가 제 자세로 툭 떨어진다(오일러 각을 섞으면 옆으로 돌아 보이므로 쿼터니언으로) */
/* 막 깐 카드는 아주 살짝 삐뚤게 놓인다(2~3°, 2~3 mm, 플랍의 첫 자리 장은 반듯하다). 바로 이어 손끝으로 정렬한다(tidy) */
let runNow = false;      // 올인 쇼다운으로 보드를 까는 중: 반듯이 놓고, 줄 맞추기·손 펴 보이기는 하지 않는다
function askew(to, k) {
  if (runNow) return to;
  const sg = (k & 1 ? -1 : 1) * (Math.random() < 0.8 ? 1 : -1);
  return Object.assign({}, to, { x: to.x + (Math.random() - 0.5) * 0.005, z: to.z + sg * (0.002 + Math.random() * 0.002), ry: sg * (0.036 + Math.random() * 0.02) });
}
function settle(c, to, ms) {
  const qa = c.quaternion.clone(), qb = new QT().setFromEuler(new T.Euler(to.rx, to.ry, 0, 'YXZ')), p0 = c.position.clone(), p1 = new V3(to.x, to.y, to.z), s0 = c.scale.x, s1 = to.s || s0;
  return animate(ms, e => { if (c.userData.disposed) return; c.position.lerpVectors(p0, p1, e); c.quaternion.slerpQuaternions(qa, qb, e); c.scale.setScalar(lerp(s0, s1, e)); }, { ease: t => t * t }).then(() => { if (!c.userData.disposed) c.rotation.set(to.rx, to.ry, 0); });
}
/* ── 긴 변을 집은 카드 ── 엄지와 검지로 카드의 긴 변(펠트의 z 방향)을 집고, 그 변을 축으로 카드가 돈다.
 *   th 0 = 엎은 채 손 왼쪽(-x)으로 누움 → PI/2 = 집은 변에 매달려 섬 → PI = 앞면이 위로 손 오른쪽(+x)에 누움.  st = 묶음 상태(여러 장이 함께 쓴다) */
const Q_BACK = new QT().setFromEuler(new T.Euler(HALF, PI, 0, 'YXZ'));
function stepHinge(f, g, c) {
  g.getWorldPosition(eG);
  const st = f.st, w = CW * c.scale.x / 2, cs = Math.cos(st.th), sn = Math.sin(st.th), k = f.lift;          // k: 묶음 두께(뒷면 쪽으로 쌓인다)
  c.position.set(eG.x + st.ox - cs * w - sn * k, eG.y + st.oy - sn * w + cs * k, st.z);
  c.quaternion.setFromAxisAngle(Z_AXIS, st.th).multiply(Q_BACK);
  if (f.drop && (c.position.x - f.drop.pose.x) * f.drop.dir >= -0.004) { const to = f.drop.pose, on = f.drop.on; unfollow(c); settle(c, to, 38); if (on) on(); }
}
function hinge(c, h, st, lift) { unfollow(c); P3D.killTweens(c); const f = { card: c, h, hinge: true, st, lift, vx: 0, vz: 0, drop: null }; followers.push(f); return f; }
/* 카드 한가운데가 at 에 오게 하는 손 목표(yaw 손끝 방향, palm 손바닥 각, pitch 숙임) */
const wq = new QT();
function edgeGoal(at, yaw, palm, pitch, sw, s, out) {
  wq.setFromEuler(e1.set(pitch, yaw, -HM * palm, 'YXZ'));
  return out.copy(edgeLocal(sw, 0, s, eP, null)).applyQuaternion(wq).negate().add(at);
}
/* 그 자세에서 카드의 가장 낮은 모서리가 한가운데보다 얼마나 아래인가 */
function edgeDrop(yaw, palm, pitch, sw, s) {
  wq.setFromEuler(e1.set(pitch, yaw, -HM * palm, 'YXZ')); q2.setFromAxisAngle(Y_AXIS, sw); wq.multiply(q2);
  return Math.abs(eP.copy(X_AXIS).applyQuaternion(wq).y) * CW * s / 2 + Math.abs(eP.copy(Z_AXIS).applyQuaternion(wq).y) * CH * s / 2;
}

/* ═════════════ 날아가는 카드 ═════════════
 * 뒷면이 위인 카드를 낮게 던진다: 일정한 속도로 날다가 펠트에 닿은 뒤 마찰로 미끄러져 to 에 정확히 선다.
 *   o = { turns 수직축 회전 수, spin ±1, slide 미끄러지는 거리(m), lat 옆으로 휘는 폭(m), lift 더 솟는 높이, over 앞에 선 칩 기둥 위로 넘겨 바로 뒤에 떨구는 높이, still 도는 것이 멎는 때(0…1), flip true 면 자세를 구면 보간(앞면 → 뒷면 걷기용) }
 * 다른 모듈이 이 카드를 직접 옮기기 시작하면(쪼기·폴드) 위치가 내가 쓴 값과 달라지므로 그 순간 손을 뗀다 */
const airH = (k, h0, hl, bump) => hl + (h0 - hl) * Math.pow(1 - k, 1.25) + bump * Math.sin(PI * k);
/* 던진 카드의 길: (x0, y0, z0)·yaw0 에서 to 까지. at(u, q) = 때 u(0…1)의 자리와 각도(q.k = 펠트에 닿기까지의 때).
 * fly 가 이대로 움직이고, 홀 카드는 던지기 전에 여러 길을 미리 걸어 보고 고른다(pitchWay) */
function flight(x0, y0, z0, yaw0, to, ms, o) {
  const x1 = to.x, z1 = to.z, D = Math.hypot(x1 - x0, z1 - z0);
  const over = o.over || 0, slide = D > 1e-4 ? Math.min(over ? 0.008 : o.slide === undefined ? 0.05 : o.slide, D * 0.4) : 0;
  const da = D > 1e-4 ? 1 - slide / D : 1;
  let ta = da / (2 - da), prog = null;
  if (o.v && D > 1e-4) {                             // 손을 떠난 속도 v 로 나가 공기 중에서 조금, 펠트에 닿은 뒤 마찰로 마저 느려진다
    const v1 = (over ? 0.55 : 0.82) * o.v, tA = da * D / ((o.v + v1) / 2), tS = slide > 0 ? 2 * slide / v1 : 0, T = tA + tS;
    ms = T * 1000; ta = tA / T;
    prog = u => { const t = u * T; if (t < tA) return (o.v * t - (o.v - v1) * t * t / (2 * tA)) / D; const w = t - tA; return da + (tS > 0 ? (v1 * w - v1 * w * w / (2 * tS)) / D : 0); };
  }
  const h0 = Math.max(0, y0 - to.y), hl = Math.min(h0, 0.004), bump = (o.bump === undefined ? 0.006 : o.bump) + (o.lift || 0);
  const lat = o.lat || 0, cx = (x0 + x1) / 2 - (D > 1e-4 ? (z1 - z0) / D : 0) * 2 * lat, cz = (z0 + z1) / 2 + (D > 1e-4 ? (x1 - x0) / D : 0) * 2 * lat;
  const dYaw = wrapPi(to.ry - yaw0) + TAU * (o.turns || 0) * (o.spin || 1), still = o.still || 1;
  return { ms, ta, at(u, q) {
    let s, y; q.k = 1;
    if (u < ta) { const k = q.k = u / ta; s = prog ? prog(u) : da * k; y = airH(k, h0, hl, bump) + (over && over * (k < 0.95 ? smooth(Math.min(1, k / 0.55)) : 1 - (k - 0.95) * (k - 0.95) * 400)); }
    else { const w = ta < 1 ? (u - ta) / (1 - ta) : 1; s = prog ? Math.min(1, prog(u)) : da + (1 - da) * (1 - (1 - w) * (1 - w)); y = hl * Math.max(0, 1 - w * 5); }
    const a = (1 - s) * (1 - s), b = 2 * s * (1 - s), c = s * s;
    q.x = a * x0 + b * cx + c * x1; q.y = to.y + y; q.z = a * z0 + b * cz + c * z1; q.yaw = yaw0 + dYaw * (1 - Math.pow(1 - Math.min(1, u / still), 2.2));
    return q;
  } };
}
function fly(card, to, ms, o) {
  o = o || {};
  const ud = card.userData; if (ud.dFly) ud.dFly.dead = true; unfollow(card);
  const p = card.position, x0 = p.x, z1 = to.z, F = flight(p.x, p.y, p.z, card.rotation.y, to, ms, o), q = {}; ms = F.ms;
  const qa = o.flip ? card.quaternion.clone() : null, qb = o.flip ? new QT().setFromEuler(e1.set(to.rx, to.ry, to.rz || 0, 'YXZ')) : null;
  const s0 = card.scale.x, wob = 0.04 * (hash01(x0 * 1000, z1 * 1000) - 0.5) * 2;
  const rec = { card, to, dead: false, lx: p.x, ly: p.y, lz: p.z, done: null, ms, land: ms * F.ta };      // land = 펠트에 닿는 때
  ud.dFly = rec;
  rec.done = animate(ms, (e, u) => {
    if (rec.dead) return;
    if (ud.disposed || p.x !== rec.lx || p.y !== rec.ly || p.z !== rec.lz) { rec.dead = true; return; }
    F.at(u, q); p.set(q.x, q.y, q.z);
    if (qa) card.quaternion.slerpQuaternions(qa, qb, smooth(Math.min(1, u / 0.8)));
    else card.rotation.set(HALF + wob * Math.sin(PI * q.k), q.yaw, 0);
    if (s0 !== (to.s || 1)) card.scale.setScalar(lerp(s0, to.s || 1, Math.min(1, u * 2)));
    if (u >= 1) { p.set(to.x, to.y, to.z); card.rotation.set(to.rx, to.ry, to.rz || 0); card.scale.setScalar(to.s || 1); if (!to.s && card.userData.jumbo) Cards.setJumbo(card, false); }
    rec.lx = p.x; rec.ly = p.y; rec.lz = p.z;
  }, { ease: lin }).then(() => { if (ud.dFly === rec) ud.dFly = null; });
  return rec;
}
/* 뒷면이 위인 카드를 긴 변을 축으로 뒤집어 via 에 내려놓고(탁) to 까지 민다. dir = 구르는 방향(±1, 월드 x) */
function turnOver(card, to, via, msFlip, msSlide, dir) {
  const ud = card.userData; if (ud.dFly) ud.dFly.dead = true; unfollow(card);
  const p = card.position, x0 = p.x, y0 = p.y, z0 = p.z, yaw0 = card.rotation.y, dyaw = wrapPi(to.ry + PI - yaw0);
  const total = msFlip + msSlide, tf = msFlip / total;
  const rec = { card, to, dead: false, lx: x0, ly: y0, lz: z0, done: null };
  ud.dFly = rec;
  rec.done = animate(total, (e, u) => {
    if (rec.dead) return;
    if (ud.disposed || p.x !== rec.lx || p.y !== rec.ly || p.z !== rec.lz) { rec.dead = true; return; }
    if (u < tf) {
      const k = u / tf, s = smooth(k);
      p.set(lerp(x0, via.x, s), Math.max(lerp(y0, via.y, s), via.y + (CW / 2) * Math.sin(PI * s) + 0.004 * Math.sin(PI * k)), lerp(z0, via.z, s));
      card.quaternion.setFromEuler(e1.set(HALF, yaw0 + dyaw * s, 0, 'YXZ')).multiply(q2.setFromAxisAngle(Y_AXIS, dir * PI * s));
    } else {
      const w = (u - tf) / (1 - tf), s = 1 - (1 - w) * (1 - w);
      p.set(lerp(via.x, to.x, s), lerp(via.y, to.y, s), lerp(via.z, to.z, s)); card.rotation.set(to.rx, to.ry, 0);
    }
    if (u >= 1) { p.set(to.x, to.y, to.z); card.rotation.set(to.rx, to.ry, to.rz || 0); }
    rec.lx = p.x; rec.ly = p.y; rec.lz = p.z;
  }, { ease: lin }).then(() => { if (ud.dFly === rec) ud.dFly = null; });
  return rec;
}

/* ═════════════ 길 찾기 ═════════════
 * 칩 더미는 카드·버튼이 지나가지 못한다(낮게 나는 카드는 그보다 높으면 넘는다). 직선이 막히면 옆으로 휜 길을 고른다 */
const obs = [];
function addPile(g) {
  if (!g || !g.parent) return;
  const r = Chips.footprint(g); if (!(r > 0)) return;
  obs.push({ x: g.position.x, z: g.position.z, r, h: Chips.topOf(g, v3).y - TOP });
}
/* 펠트에 놓인 카드 한 장(엎은 패든 깐 패든 지금 있는 그 자리): 돌아간 네모 */
function addCard(m) { const k = m.scale.x, a = m.rotation.y; obs.push({ x: m.position.x, z: m.position.z, r: 0.063 * k, h: 1, hw: Cards.W / 2 * k, hh: Cards.H / 2 * k, c: Math.cos(a), s: Math.sin(a) }); }
/* c 에서 r 안에 놓인 카드들을 칩이 피해 설 점으로: 기둥 사이 간격만큼 떨어지면 카드 가장자리에 걸치지 않는다 */
function cardPts(c, r) {
  const out = []; for (const q of seen) for (const m of q.meshes || []) {
    if (!m || !m.parent || m.userData.disposed || m.position.y > TOP + 0.02 || Math.hypot(m.position.x - c.x, m.position.z - c.z) > r) continue;
    const k = m.scale.x, a = m.rotation.y, C = Math.cos(a), S = Math.sin(a), u = Math.max(0, CW / 2 * k - 0.016), w = Math.max(0, CH / 2 * k - 0.016);
    for (const i of [-1, 1]) for (const j of [-1, 0, 1]) out.push({ x: m.position.x + i * u * C + j * w * S, z: m.position.z - i * u * S + j * w * C });
  }
  return out;
}
/* 장애물의 가장자리까지의 거리 */
function gapTo(o, x, z) {
  const dx = x - o.x, dz = z - o.z; if (o.hw === undefined) return Math.hypot(dx, dz) - o.r;
  return Math.hypot(Math.max(Math.abs(dx * o.c - dz * o.s) - o.hw, 0), Math.max(Math.abs(dx * o.s + dz * o.c) - o.hh, 0));
}
/* 밀려가는 칩 더미는 깔린 카드(번 카드는 팟 바로 옆에 있다)를 뚫지 않고 카드 두께만큼 올라타고 지난다 */
function flats() {                                   // 펠트에 깔린 카드들 { …네모, top 펠트에서 카드 윗면까지 }
  const old = obs.slice(), ms = burned.concat(mucked, boardRef || [], ...seen.map(p => p.meshes || [])).filter(m => m && !m.userData.disposed && m.position.y < TOP + 0.012); obs.length = 0; ms.forEach(addCard);
  const l = obs.map((o, i) => Object.assign(o, { top: ms[i].position.y + 0.0007 - TOP })), k = window.Phone && Phone.spot; if (k) l.push({ x: k.x, z: k.z, hw: 0.036, hh: 0.075, c: Math.cos(k.h), s: Math.sin(k.h), top: 0.0086 }); obs.length = 0; obs.push(...old); return l;
}
function rider(g) {
  const under = flats(), cols = Chips.columnsOf(g).map(c => ({ x: c.x - g.position.x, z: c.z - g.position.z }));
  let y = clamp(g.position.y - TOP, 0, 0.004), px = g.position.x, pz = g.position.z;
  return dt => {                                     // 가는 쪽으로 0.05초 앞까지 보고 미리 올라탄다
    const x = g.position.x, z = g.position.z, sp = Math.max(P3D.speed, 0.01), k = dt > 0 ? Math.min(50 * sp / dt, 6) : 0, ax = (x - px) * k, az = (z - pz) * k; let to = 0; px = x; pz = z;
    for (const o of under) if (o.top > to && Math.hypot(o.x - x, o.z - z) < 0.4 && cols.some(c => gapTo(o, x + c.x, z + c.z) < Chips.R + 0.003 || (ax || az) && gapTo(o, x + ax + c.x, z + az + c.z) < Chips.R + 0.003)) to = o.top;
    return y += (to - y) * Math.min(1, dt / ((to > y ? 16 : 35) * sp));
  };
}
/* 테이블에 놓인 내 폰(phone.js): 카드는 비켜 날거나 넘고, 미는 칩은 돌아간다 */
function addPhone() { const k = window.Phone && Phone.spot; if (k) for (let i = 0; i < k.dots.length; i += 3) obs.push({ x: k.dots[i], z: k.dots[i + 1], r: k.dots[i + 2], h: 0.009 }); }
/* 펠트 위로 미끄러지는 것(칩 더미·버튼)은 카드도 밟지 않는다: 깔린 보드는 사각형, 나머지 카드 뭉치는 원으로 본다 */
let boardRef = null;
const PULL = 0.055;                                  // 안 쓰인 보드 카드를 당겨 빼는 거리(m) — 카드 반 장. 팟 더미에는 닿지 않는다
let pulled = false;
const rect = { on: false, a: 0, b: 0, c: 0, d: 0 };
let ghost = null;                                    // 이 사람들의 카드는 없는 셈 친다(먼저 걷을 진 패: blockers)
function groundObstacles(skipA, skipB, margin) {
  obs.length = 0;
  for (const p of seen) {
    if (p.stackGroup !== skipA && p.stackGroup !== skipB) addPile(p.stackGroup);
    if (p.betGroup !== skipA && p.betGroup !== skipB) addPile(p.betGroup);
    if (!ghost || !ghost.has(p)) for (const m of p.meshes || []) if (m && !m.userData.disposed && mucked.indexOf(m) < 0) addCard(m);
  }
  if (potGroup !== skipA && potGroup !== skipB) addPile(potGroup); addPhone();
  if (mucked.length || train) obs.push({ x: spots.muck.x, z: spots.muck.z, r: train ? 0.06 : 0.04, h: 1 });
  const n = boardRef ? boardRef.length : 0;
  rect.on = n > 0;
  if (n) { const z = spots.board(0).z; const xa = spots.board(0).x, xb = spots.board(n - 1).x; rect.a = Math.min(xa, xb) - CW / 2 - margin; rect.b = Math.max(xa, xb) + CW / 2 + margin; rect.c = z - CH / 2 - margin - (pulled && !train ? PULL : 0); rect.d = z + CH / 2 + margin; if (train && pulled) for (const m of boardRef) if (m && m.position.z < z - 0.02) addCard(m); }
  return obs;
}
const LATS = [0, 0.07, -0.07, 0.14, -0.14, 0.22, -0.22, 0.3, -0.3, 0.38, -0.38];
/* hAt(s) = 경로의 s 지점에서 물체 밑면의 높이(펠트 기준). 반환 { lat, lift } */
function route(x0, z0, x1, z1, list, margin, hAt, s0, s1, useRect) {
  const D = Math.hypot(x1 - x0, z1 - z0);
  if (D < 1e-4) return { lat: 0, lift: 0 };
  const px = -(z1 - z0) / D, pz = (x1 - x0) / D;
  let worst = 0;
  for (const lat of LATS) {
    const cx = (x0 + x1) / 2 + px * 2 * lat, cz = (z0 + z1) / 2 + pz * 2 * lat;
    let ok = true;
    for (let s = s0 === undefined ? 0.1 : s0; s <= (s1 === undefined ? 0.97 : s1) && ok; s += 0.04) {
      const a = (1 - s) * (1 - s), b = 2 * s * (1 - s), c = s * s, x = a * x0 + b * cx + c * x1, z = a * z0 + b * cz + c * z1, h = hAt ? hAt(s) : 0;
      if (useRect && rect.on && x > rect.a && x < rect.b && z > rect.c && z < rect.d) { ok = false; break; }
      if (useRect && s > 0.9) continue;              // 도착점 바로 앞은 원 장애물을 따지지 않는다(거기서부터는 칩이 스스로 합쳐진다)
      for (const o of list) if (h < o.h + 0.01 && gapTo(o, x, z) < margin) { ok = false; if (!lat) worst = Math.max(worst, o.h + 0.015 - h); break; }
    }
    if (ok) return { lat, lift: 0, ok: true };
  }
  return { lat: 0, lift: worst, ok: false };                    // 돌아갈 길이 없으면 넘어간다
}
/* 칩 더미(그룹)를 통째로 펠트 위로 밀어 옮긴다. 보드·카드·다른 더미를 피해 간다: 한 번 휜 길(2차)로 안 되면
 * 보드 끝을 크게 돌아가는 ㄷ자 길(3차 — 옆으로 빠져나가 보드 옆을 지난 뒤 다시 들어온다)을 찾는다.
 * 길만 돌려준다(mkPath) — 옮기는 것은 손이다(haul) */
/* 팟이 놓이는 데: 딜러의 칩 트레이와 (당겨 뺀) 바닥 카드 사이, 먹 더미와 번 카드 사이. 큰 팟은 옆으로 넓어지다가 그래도 모자라면 넘친다 */
const LANE = { a: -0.35 + Chips.R, b: -(CH * P3D.BOARD_SCALE / 2 + PULL + 0.004) - Chips.R, m: 0.2 - Chips.R, n: spots.burn.x * SG - 0.068 - CW / 2 - 0.004 - Chips.R };      // m = 먹 더미 쪽, n = 번 카드 석 장이 놓일 쪽
const shy = (x, z) => 8 * (Math.max(0, z - LANE.b) + (Math.abs(x) < 0.2 + Chips.R ? Math.max(0, LANE.a - z) : 0) + Math.max(0, x * SG - LANE.n, -x * SG - LANE.m));
const wall = q => { q.z = clamp(q.z, LANE.a, LANE.b); q.x = SG * clamp(q.x * SG, -LANE.m, LANE.n); };
const LOOSE = 0.118;                                 // 반지름이 이보다 큰 팟은 밀기 전에 두 손으로 모아 조인다
let tightR = 0, tightAt = null;                                      // 지금 주려는 팟을 두 손으로 조였을 때의 반지름(0 = 조일 것 없다)과 기둥 자리
let slim = 0;                                        // 팟에서 떼어 줄 작은 몫의 길을 미리 볼 때 그 몫의 반지름
let train = 0;                                       // 아주 큰 팟을 앞뒤 두 무더기로 갈라 한 줄로 밀 때 두 무더기의 사이(m, 0 = 한 덩어리)
const girth = g => Math.min(slim || 9, g === potGroup && tightR || 9, Chips.footprint(g), WIDE), brim = g => Math.min(g === potGroup && tightR || 9, Chips.footprint(g), slim || 0.2) - girth(g);      // girth = 꼭 지나가야 하는 반지름, brim = 거기서 비어져 나온 만큼(되도록 비켜 간다)
const giant = () => tightR > WIDE && (potGroup.userData.amount || 0) >= 2400;      // 둘로 갈라 밀 만큼 큰 팟(아홉 명 올인). 그보다 작으면 조인 반지름이 커도 늘 하던 대로 한 번에 민다
const WIDE = 0.13;                                   // 아주 큰 더미(아홉 명 올인)는 가운데만 보고 길과 자리를 고른다: 다 피하려 들면 길이 없어서 보드를 넘어간다
/* 더미를 미는 길: 깔린 카드·남의 칩·보드를 돌아가는 가장 짧은 길을 3 cm 격자에서 찾아 곧게 당긴 다음 모퉁이를 둥글린다(빙 돌아갔다 되돌아오지 않는다).
 * 보드·카드·칩 위를 지나는 1 m 는 빈 자리 몇 m 만큼 비싸다: 웬만하면 돌아가지만, 판이 꽉 차 있으면 한 바퀴를 도는 대신 가장자리를 스친다.
 * → { far(x, z) 거기까지 가는 값(m), path(x, z) 길 } */
/* 같은 판·같은 더미·같은 쪽이면 다시 찾지 않는다: 팟을 주기 전에 길을 미리 보고(blockers) 곧 같은 길을 또 찾는다. 격자 3천 칸을 훑는 일이라 한 번이 느린 폰에서 몇 프레임이다 */
const fieldMemo = [], rawMemo = []; let rawGrid = null;      // rawGrid = 손과 상관없는 값(장애물까지의 거리)의 격자: 왼손·오른손 길을 잇달아 찾을 때 같이 쓴다
function pushField(g, skip, side) {
  const r3 = v => Math.round(v * 1000), m = girth(g) + 0.012; let k = [g.uuid, r3(g.position.x), r3(g.position.z), r3(m), r3(brim(g)), r3(slim), r3(train), side, skip ? skip.uuid : '', rect.on ? [r3(rect.a), r3(rect.b), r3(rect.c), r3(rect.d)].join() : '', button && button.visible ? r3(button.position.x) + ',' + r3(button.position.z) : ''].join('|');
  for (const o of groundObstacles(g, skip, m)) { k += '|'; for (const n in o) if (typeof o[n] === 'number') k += r3(o[n]) + ','; }
  const hit = fieldMemo.find(e => e.k === k); if (hit) return hit.F;
  const k0 = k.replace('|' + side + '|', '||'); let rm = rawMemo.find(e => e.k === k0); if (!rm) { rm = { k: k0, R: new Float32Array(81 * 37) }; rawMemo.unshift(rm); if (rawMemo.length > 4) rawMemo.pop(); }
  rawGrid = rm.R; const F = pushField0(g, skip, side); fieldMemo.unshift({ k, F }); if (fieldMemo.length > 6) fieldMemo.pop(); return F;
}
function pushField0(g, skip, side) {
  const x0 = g.position.x, z0 = g.position.z, W = 81, H = 37, S = 0.03, N = W * H, A = { x: x0, z: z0 };
  const m = girth(g) + 0.012, out = brim(g) + 0.02, list = groundObstacles(g, skip, m).slice().concat(button && button.visible ? { x: button.position.x, z: button.position.z, r: 0.024, h: 1 } : []), bd = Object.assign({}, rect), tz = -0.36 + m * 0.8, tx = 0.19 + m * 0.8;
  /* side(+1 = +x 쪽)의 손이 민다: 그 손이 못 따라가는 데(칩만 미끄러져야 하는 데)는 멀리 가지 않는다 */
  const h = handSide(side), hand = (x, z) => x * side < -0.05 ? 4 : z < 0.02 || canPush(h, x * 0.92, z - 0.09) ? 0 : 2.5, cost = (x, z) => raw(x, z) + hand(x, z), RG = rawGrid;
  const raw = (x, z) => {
    if (ell(x, z) > 0.86 || z < tz && Math.abs(x) < tx) return 14;                    // 레일 · 딜러의 칩 트레이
    if (bd.on && x > bd.a && x < bd.b && z > bd.c && z < bd.d) return 11;
    let q = 9; for (const o of list) q = Math.min(q, gapTo(o, x, z));
    if (bd.on) q = Math.min(q, m + Math.hypot(Math.max(bd.a - x, x - bd.b, 0), Math.max(bd.c - z, z - bd.d, 0)));
    if (q < m) { q = 1 - Math.max(0, q) / m; return 1.1 + 7 * q * q; } return q < m + out ? 1.05 + (out > 0.021 ? 2 * (1 - (q - m) / out) : 0) : 1;
  };
  const line = (p, q) => { const l = Math.hypot(q.x - p.x, q.z - p.z), n = Math.max(1, Math.ceil(l / 0.02)); let v = 0; for (let k = 0.5; k < n; k++) v += cost(lerp(p.x, q.x, k / n), lerp(p.z, q.z, k / n)); return v * l / n; };
  const X = i => i % W * S - 1.2, Z = i => Math.floor(i / W) * S - 0.54, id = (x, z) => clamp(Math.round((z + 0.54) / S), 0, H - 1) * W + clamp(Math.round((x + 1.2) / S), 0, W - 1);
  const C = new Float32Array(N), val = i => C[i] || (C[i] = (RG[i] || (RG[i] = raw(X(i), Z(i)))) + hand(X(i), Z(i))), far = new Float32Array(N).fill(1e9), from = new Int16Array(N).fill(-1), done = new Uint8Array(N), a = id(x0, z0), open = [a]; far[a] = 0;
  /* 가장 가까운 칸부터(더미 힙: 같은 칸이 값이 줄 때마다 다시 들어가고, 이미 끝난 칸은 꺼낼 때 버린다) */
  const hk = [0], hv = [a], up = (v, c) => { let i = hk.length; hk.push(v); hv.push(c); while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= v) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = v; hv[i] = c; };
  const pop = () => { const c = hv[0], v = hk.pop(), w = hv.pop(), n = hk.length; if (n) { let i = 0; for (;;) { let j = 2 * i + 1; if (j >= n) break; if (j + 1 < n && hk[j + 1] < hk[j]) j++; if (hk[j] >= v) break; hk[i] = hk[j]; hv[i] = hv[j]; i = j; } hk[i] = v; hv[i] = w; } return c; };
  open.length = 0;
  while (hk.length) {
    const c = pop(); if (done[c]) continue; const u = c % W; done[c] = 1;
    for (let dz = -1; dz < 2; dz++) for (let dx = -1; dx < 2; dx++) {
      const n = c + dz * W + dx; if (!dx && !dz || u + dx < 0 || u + dx >= W || n < 0 || n >= N || done[n]) continue;
      const v = far[c] + (dx && dz ? S * 1.4142 : S) * (val(c) + val(n)) / 2; if (v < far[n]) { far[n] = v; from[n] = c; up(v, n); }
    }
  }
  const path = (x, z) => {
    const B = { x, z }; if (Math.hypot(x - x0, z - z0) < 1e-3) return mkPath([A, B]);
    const L = [B]; for (let i = from[id(x, z)]; i >= 0 && i !== a; i = from[i]) L.push({ x: X(i), z: Z(i) }); L.push(A); L.reverse();
    const acc = [0]; for (let i = 1; i < L.length; i++) acc.push(acc[i - 1] + line(L[i - 1], L[i]));
    let P = [A]; for (let i = 0; i < L.length - 1;) { let j = L.length - 1; while (j > i + 1 && line(L[i], L[j]) > acc[j] - acc[i] + 0.002) j--; P.push(L[j]); i = j; }
    if (train) { const Q = [P[0]]; for (let i = 1; i < P.length; i++) { const p = P[i - 1], q = P[i], l = Math.hypot(q.x - p.x, q.z - p.z); if (l > 0.2) Q.push({ x: lerp(p.x, q.x, 0.09 / l), z: lerp(p.z, q.z, 0.09 / l) }, { x: lerp(q.x, p.x, 0.09 / l), z: lerp(q.z, p.z, 0.09 / l) }); Q.push(q); } P = Q; }      // 아주 큰 팟은 모퉁이를 조금만 둥글린다(보드 끝을 베어 먹지 않게)
    for (let r = 0; r < 4; r++) { const Q = [P[0]]; for (let i = 0; i < P.length - 1; i++) { const p = P[i], q = P[i + 1]; if (i) Q.push({ x: lerp(p.x, q.x, 0.25), z: lerp(p.z, q.z, 0.25) }); if (i < P.length - 2) Q.push({ x: lerp(p.x, q.x, 0.75), z: lerp(p.z, q.z, 0.75) }); } Q.push(P[P.length - 1]); P = Q; }
    return mkPath(P);
  };
  /* 그 자리로 들어오는 방향(마지막 한 뼘) */
  const into = (x, z, o) => { let i = id(x, z); for (let k = 0; k < 4 && from[i] >= 0; k++) i = from[i]; const dx = x - X(i), dz = z - Z(i), l = Math.hypot(dx, dz); o.x = l > 0.01 ? dx / l : 0; o.z = l > 0.01 ? dz / l : 1; return o; };
  return { far: (x, z) => far[id(x, z)], path, into };
}
/* 꺾은선 길(월드 xz). at(s, out) = 처음부터 s(m) 간 지점 */
function mkPath(pts) {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const len = L[L.length - 1], n = pts.length;
  return { pts, L, len, at(s, o) {
    if (s <= 0 || n < 2) { o.x = pts[0].x; o.z = pts[0].z; return o; }
    if (s >= len) { o.x = pts[n - 1].x; o.z = pts[n - 1].z; return o; }
    let i = 1; while (L[i] < s) i++;
    const t = (s - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
    o.x = lerp(pts[i - 1].x, pts[i].x, t); o.z = lerp(pts[i - 1].z, pts[i].z, t); return o;
  } };
}

/* ═════════════ 손 ═════════════ */
function clampReach(h, target, anchor) {             // anchor → target 선 위에서 손이 닿는 가장 먼 점
  const probe = p => fig.reachable(h, v3.set(p.x, p.y + 0.05, p.z));
  if (probe(target)) return target.clone();
  let lo = 0, hi = 1; const out = new V3();
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (probe(out.lerpVectors(anchor, target, m))) lo = m; else hi = m; }
  return out.lerpVectors(anchor, target, Math.max(0, lo - 0.02));
}
const HX = { L: SH === 'L' ? SG : -SG, R: SH === 'R' ? SG : -SG };          // 그 손 쪽 어깨의 월드 x 부호
/* 그 손이 (x, z) 로 뻗었을 때 손끝이 향할 방향(어림: 팔꿈치쯤에서 그 점을 본다) */
function fwdEst(h, x, z, out) {                      // 몸 가까이에서는 팔뚝이 옆에서 들어오고, 멀리 뻗을수록 앞을 향한다
  const t = clamp((Math.hypot(x - HX[h] * 0.3, z + 0.6) - 0.3) / 0.4, 0, 1);
  return out.set(x - HX[h] * lerp(0.42, 0.22, t), 0, z + lerp(0.5, 0.64, t)).normalize();
}
function fwdNow(h, out) { fig.hand(h).getWorldQuaternion(q1); out.set(0, 0, 1).applyQuaternion(q1); out.y = 0; return out.normalize(); }
const hdist = (h, G) => { fig.hand(h).getWorldPosition(v1); return Math.hypot(v1.x - G.x, v1.z - G.z); };
async function settleHand(h, G, tol) {              // 몸이 따라 일어서 손이 제자리에 올 때까지 잠깐 기다린다
  for (let i = 0; i < 12 && hdist(h, G) > (tol || 0.012); i++) await sleep(25);
  return hdist(h, G) <= 0.03;
}
/* 한 손이 멀리 뻗으면 몸이 일어나 그쪽으로 쏠린다. 그때 다른 손이 쉬던 자리에 그대로 있으면 팔이 몸 밑에 깔려 꼬이므로,
 * 놀고 있는 반대 손을 몸 앞 펠트에 짚는다(덱을 쥐고 있으면 덱째 몸 앞으로 당긴다). 일이 끝나면 unbrace 가 제자리로 돌려보낸다 */
/* 손 h 가 옆으로 나갈 수 있는 데: 바로 옆자리 사람의 칩(9인) 위로는 팔을 걸치지 않는다 */
function roomOf(h) { let w = 0.45; for (const s of seats) if (s.stack.z < -0.25 && s.stack.x * HX[h] > 0.3) w = Math.min(w, s.stack.x * HX[h] - 0.15); return w; }
const using = { L: 0, R: 0 }, braced = { L: false, R: false };
const other = h => h === 'L' ? 'R' : 'L';
const nearBy = (h, x, z) => Math.hypot((x - HX[h] * 0.19) * 0.8, z + 0.62) < 0.6;      // 몸을 기울이지 않고 닿는 데
/* 어깨에서 (x, z) 까지 가는 길에 남의 칩 기둥이 걸리면 팔꿈치를 들어 그 위로 넘긴다(9인: 딜러 바로 옆자리의 칩, 이긴 사람 앞에 밀어 준 칩). 더미 자리에서 멀리 놓인 기둥도 있으니 기둥마다 본다 */
function overPile(h, x, z) {
  if (!fig.avoid || !People.piles) return;
  const sx = HX[h] * 0.25, sz = -0.6, dx = x - sx, dz = z - sz, dd = dx * dx + dz * dz || 1, L = [];
  for (const p of People.piles) {
    if (p.bet || !p.group.visible) continue;
    const q = p.group.position, cs = Math.cos(p.group.rotation.y), sn = Math.sin(p.group.rotation.y); let a = 9, b = -9, c = 9, d = -9, top = 0;
    for (const k of Chips.columns(p.group)) {
      const X = q.x + k.x * cs + k.z * sn, Z = q.z - k.x * sn + k.z * cs, t = clamp(((X - sx) * dx + (Z - sz) * dz) / dd, 0, 1);
      if (t < 0.85 && Math.hypot(sx + dx * t - X, sz + dz * t - Z) < 0.085) { a = Math.min(a, X); b = Math.max(b, X); c = Math.min(c, Z); d = Math.max(d, Z); top = Math.max(top, k.t); }
    }
    if (top) L.push({ x: (a + b) / 2, z: (c + d) / 2, r: Math.hypot(b - a, d - c) / 2 + Chips.R, h: top + 0.004 });
  }
  /* 팟 너머로 뻗거나 팟까지 끌어온 팔뚝은 팟 기둥 위로 */
  if (potGroup.visible && potGroup.userData.amount && !follower(potGroup) && Chips.columnsOf(potGroup).some(k => wayTo(h, x, z, k.x, k.z) < 0.085)) L.push(heap(potGroup));
  if (L.length) fig.avoid(L, h);
}
const heap = g => ({ x: g.position.x, z: g.position.z, r: Chips.footprint(g), h: Chips.topOf(g, v3).y - TOP + 0.004 });
/* 손 o 로 짚을 자리: 깔린 카드(바닥 카드·번 카드·아직 안 걷은 패)를 손으로 덮지 않게 몸 쪽이나 옆으로 비킨다 */
function clearSpot(o, x0, z0, out, pot) {               // pot: 팟의 칩도 비킨다(펠트에 짚는 맨손. 짚은 손가락이 칩 속에 들어가 있었다)
  const fs = flats(), ks = pot && potGroup.visible && potGroup.userData.amount && !follower(potGroup) ? Chips.columnsOf(potGroup) : [];
  const ok = (x, z) => { fwdEst(o, x, z, v2); return [-0.04, 0, 0.04, 0.085].every(t => { const X = x + v2.x * t, Z = z + v2.z * t; return fs.every(f => gapTo(f, X, Z) > 0.036) && ks.every(k => Math.hypot(k.x - X, k.z - Z) > Chips.R + 0.066); }); }; let c = 9;      // 엄지는 팟 쪽으로 6~7 cm 벌어져 있다
  out.x = x0; out.z = z0; if (!fs.length && !ks.length) return out;
  for (let i = 0; i < 12; i++) for (let j = 0; j < 9; j++) { const x = x0 + (j & 1 ? 1 : -1) * ((j + 1) >> 1) * 0.03, z = z0 - i * 0.02, k = i * 0.02 + Math.abs(x - x0) * 1.2; if (k < c && z > -0.37 && x * HX[o] > 0.09 && x * HX[o] < 0.5 && ok(x, z)) { c = k; out.x = x; out.z = z; } }
  /* 짚을 데가 없다(9인: 바로 옆사람이 깐 패): 카드 위에 얹지 말고 트레이 옆 제 앞 레일 쪽으로 거둔다 */
  if (c === 9) for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) { const x = HX[o] * (0.3 + (j & 1 ? -1 : 1) * ((j + 1) >> 1) * 0.03), z = -0.38 - i * 0.022, k = Math.abs(x - HX[o] * 0.3) + i * 0.022; if (k < c && ok(x, z)) { c = k; out.x = x; out.z = z; } }
  return out;
}
const BP = { x: 0, z: 0 };
function brace(h, x, z) {
  const o = other(h); overPile(h, x, z);
  if (using[o] || braced[o] || nearBy(h, x, z)) return;
  if (o === WH && asideW) { if (mucking[SH]) return; asideW = false; }      // 덱 손이 잇달아 먹을 걷는 동안에는 비켜 선 채로 있는다(가운데 짚으면 가로지르는 팔과 부딪힌다)
  braced[o] = true;
  /* 몸이 뻗는 쪽으로 따라가므로, 짚는 손도 옮겨 간 어깨 앞에 둔다(제자리에 두면 팔꿈치가 손보다 앞으로 꺾인다). 팟 더미는 피한다 */
  let bx = HX[o] * 0.19 + clamp(x * 0.38, -0.33, 0.33), bz = -0.13;
  if (!(o === SH && deckIn === 'hand') && (!potGroup.userData.amount || follower(potGroup))) { const k = roomOf(o) < 0.45; bx = HX[o] * (k ? 0.1 : 0.13) + clamp(x * 0.1, -0.06, 0.06); bz = k ? -0.2 : -0.26; }      // 팟 자리가 비었으면 몸 가까이 — 팔꿈치가 옆 사람 칩까지 벌어지지 않는다
  else bx = HX[o] * Math.max(0.17, bx * HX[o]);      // 제 쪽에 짚는다 — 팟을 가로질러 짚으면 팔뚝이 팟을 덮고, 칩을 끌고 돌아오는 손과 부딪힌다
  if (o === SH && deckIn === 'hand') {                // 덱을 쥔 손은 팟 기둥에 걸리면 그 위로 든다
    let up = 0.012; if (holdC() === HOLD_C) { BP.x = HX[o] * (0.14 + clamp(x * HX[o] * 0.2, -0.14, 0)); BP.z = -0.18; up = 0.03; } else clearSpot(o, bx, -0.16, BP);      // 바로 옆에 앉은 내가 칩을 내는 데로는 내밀지 않고 제 몸 앞에 든다
    if (potGroup.userData.amount) for (const k of Chips.columnsOf(potGroup)) if (Math.hypot(k.x - BP.x, k.z - BP.z) < 0.1) up = Math.max(up, k.top - TOP + 0.008);
    fig.reach(o, stubGoal(v3.set(BP.x, REST_C.y + up, BP.z)), 300, { palm: PI, grip: 'deck' });
  }
  else { clearSpot(o, bx, bz, BP, true); fig.reach(o, v3.set(BP.x, TOP, BP.z), 300, { grip: 'flat', lift: overPot(o, v3) }); }
}
function unbrace(h) { const o = other(h); if (braced[o]) { braced[o] = false; if (!using[o]) restH(o, 420); } }
/* 손을 쉬는 자리로 거둔다. 다른 손이 멀리 뻗어 몸이 나가 있는 동안 몸 앞에 있던 손은 그 자리에 둔 채 몸이 돌아온 뒤에 거둔다
 * (숙인 몸 밑으로 손을 당기면 팔꿈치가 손 앞에서 뒤로 홱 넘어간다). 쉬는 자리가 바로 옆이면 기다리지 않는다(트레이 위에 손이 떠 있지 않게) */
const restWait = { L: null, R: null };
function restH(h, ms) {
  restWait[h] = null; restWide(true); fig.hand(h).getWorldPosition(v3);
  if (fig.state.rise > 0.3 && v3.z < -0.05 && Math.abs(v3.x) < 0.45 && Math.hypot(v3.x - HX[h] * restX[h], v3.z - REST_Z) > 0.14) { restWait[h] = { ms: ms || 300, n: 0, p: v3.clone() }; return sleep(ms || 300); }
  return fig.rest(h, Math.max(ms || 300, Math.min(800, 200 + 900 * Math.hypot(v3.x - HX[h] * REST_X, v3.z - REST_Z))));      // 멀리 뻗었던 손은 몸이 돌아오는 만큼 천천히(서두르면 팔꿈치가 테이블 밑으로 꺼진다)
}
function restStep() {
  for (const h of ['L', 'R']) {
    const w = restWait[h]; if (!w) continue;
    if (using[h] || fig.hand(h).getWorldPosition(v3).distanceTo(w.p) > 0.02) { restWait[h] = null; continue; }   // 그새 다른 일을 맡았다
    if (fig.state.rise < 0.3 || ++w.n > 90) { restWait[h] = null; fig.rest(h, w.ms); }
  }
}
/* 몸 바로 앞(트레이 앞줄)의 것을 집기 전에: 멀리 뻗느라 숙였던 몸이 돌아올 때까지 손을 거두고 기다린다(숙인 채로 집으면 팔꿈치가 손보다 앞으로 꺾인다) */
async function bodyBack(h, z) {
  if (z > -0.2 || fig.state.rise < 0.22) return;
  fig.hand(h).getWorldPosition(v3); if (v3.z > -0.05 || Math.abs(v3.x) > 0.45) fig.rest(h, 240);
  for (let i = 0; i < 28 && fig.state.rise > 0.22; i++) await sleep(25);
}
/* 앉은 사람의 손과 번갈아: 뻗을 길에 그 사람 손이 나와 있으면(칩을 정리하거나 돌려받는 중) 거둘 때까지 잠깐 기다리고,
 * 뻗기로 한 뒤에는(aim) 그쪽에서 기다린다(Dealer.crosses) */
const aim = { L: null, R: null }, soon = { L: [], R: [] }, WAY = 0.13;      // soon: 판이 끝나 걷는 동안, 지금 갈 패와 그다음 패
function wayTo(h, tx, tz, x, z) { const sx = HX[h] * 0.25, sz = -0.6, dx = tx - sx, dz = tz - sz, t = clamp(((x - sx) * dx + (z - sz) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(sx + dx * t - x, sz + dz * t - z); }
async function aimAt(h, x, z, lax) {
  aim[h] = { x, z }; if (Math.abs(x) < 0.3 || plain() || !window.Actors || !Actors.handIn) return;
  const mk = !!mucking[h];      // 접은 패를 걷으러 갈 때는 기다리는 동안 길을 비워 두어 이웃이 제 패를 먼저 보게 한다(서로 기다리지 않게)
  for (let i = 0, n = P3D.seats.length > 5 ? 55 : 30; i < n && Actors.handIn((q, r) => lax && Math.hypot(q - x, r - z) < 0.2 ? 1 : wayArm(h, x, z, q, r), WAY, false, mk && i < 15); i++) { if (mk) aim[h] = null; await sleep(40); }
  aim[h] = { x, z };
}
/* 옆으로 뻗은 팔은 곧은 줄이 아니라 팔꿈치가 바깥으로 9 cm 쯤 나온 줄이다: 그 줄에서도 잰다 */
function wayArm(h, tx, tz, x, z) {
  const sx = HX[h] * 0.2, sz = -0.6, mx = (sx + tx) / 2, mz = (sz + tz) / 2, l = Math.hypot(tx - sx, tz - sz) || 1, u = HX[h] > 0 ? 1 : -1, ex = mx - (tz - sz) / l * -0.09 * u, ez = mz + (tx - sx) / l * -0.09 * u;
  const seg = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
  return Math.min(wayTo(h, tx, tz, x, z), seg(sx, sz, ex, ez) + 0.03, seg(ex, ez, tx, tz) + 0.03);
}
/* 손을 보낸다. 가는 도중에 내가 단추를 눌러 내 손이 그 길로 들어오면 기다리는 쪽은 딜러다: 손을 조금 물려 두었다가 내 손이 빠진 뒤 다시 간다 */
async function goClear(h, G, ms, opt, x, z, lax) {
  const go = fig.reach(h, G, ms, opt), a = fig._dbg && fig._dbg.arms[h]; if (Math.abs(x) < 0.3 || plain() || !a || !window.Actors || !Actors.handIn) return go;
  const mine = () => Actors.handIn((q, r) => lax && Math.hypot(q - x, r - z) < 0.2 ? 1 : wayArm(h, x, z, q, r), WAY, true), tk = a.token; let on = true; go.then(() => { on = false; });
  for (; on; await sleep(30)) if (a.token === tk && a.mt < 0.6 && mine()) {
    const p = fig.hand(h).getWorldPosition(new V3()), sx = HX[h] * 0.22, d = Math.hypot(p.x - sx, p.z + 0.6) || 1, k = Math.min(0.14, d * 0.6) / d;
    fig.reach(h, v3.set(p.x - (p.x - sx) * k, Math.max(p.y, TOP + 0.03), p.z - (p.z + 0.6) * k), 220, Object.assign({}, opt, { lift: 0 }));
    for (let i = 0; i < 45 && mine(); i++) await sleep(40);
    return fig.reach(h, G, ms, opt);
  }
  return go;
}
/* 손바닥 접점을 G 에 댄다 */
async function touch(h, G, ms, opt, lax, gate) { G = G.clone(); await bodyBack(h, G.z); await aimAt(h, G.x, G.z, lax); if (gate) await gate(HS(ms)); brace(h, G.x, G.z); await goClear(h, G, HS(ms), opt, G.x, G.z, lax); aim[h] = null; return settleHand(h, G); }      // lax: 그 더미를 막 놓은 손은 기다리지 않는다. gate: 다른 손과 번갈아 나가는 문
/* 손끝(접점 앞 a)을 (x, z) 에 댄다. 손끝 방향은 팔이 가는 대로 두고, 닿은 뒤 실제 방향으로 한 번 더 맞춘다 */
const tipG = new V3(), tipF = new V3();
async function touchTip(h, x, z, a, y, ms, opt, lax, gate) {
  await bodyBack(h, z);
  await aimAt(h, x, z, lax); if (gate) await gate(HS(ms));
  if (opt.dir) tipF.copy(opt.dir).normalize(); else fwdEst(h, x, z, tipF);
  brace(h, x, z);
  await goClear(h, new V3(x - tipF.x * a, TOP + y, z - tipF.z * a), HS(ms), opt, x, z, lax); aim[h] = null;
  const o2 = Object.assign({}, opt, { lift: 0 });
  for (let i = 0; i < 6; i++) {
    fwdNow(h, tipF); tipG.set(x - tipF.x * a, TOP + y, z - tipF.z * a);
    if (hdist(h, tipG) < 0.01) return true;
    fig.reach(h, tipG, 45, o2); await sleep(45);
  }
  return hdist(h, tipG) < 0.035;
}
const CROSS = 0.24;                                  // 손이 몸 가운데를 넘어 반대쪽으로 갈 수 있는 한계(m) — 더 넘어가면 팔꿈치가 뒤집힌다
const tipOK = (h, x, z) => { if (x * HX[h] < -CROSS) return false; fwdEst(h, x, z, v2); return fig.reachable(h, v3.set(x - v2.x * A_TIP, TOP + 0.03, z - v2.z * A_TIP)); };
/* 손 h 에 붙은 물건들(objs[0] 이 기준)을 길 따라 옮긴다. 매 프레임 손을 길 위의 다음 점으로 보내고 물건은 실제 손을 따라온다.
 * 팔이 길 끝까지 닿으면 끝까지 들고 가고, 못 미치면 닿는 데까지 속도를 붙여 밀어 보낸다 — 물건은 손을 떠난 속도로 나가 느려지며 길 끝에 선다.
 *   o = { msOf(길이) 걸리는 시간, y 손 접점 높이(펠트 기준), onS(s) 진행 알림, palm, pitch, ease 편한 데까지만, flick 못 밀어도 이만큼은 튕긴다, free() 손을 거둬도 될 때,
 *         off(s, out) 물건 가운데에서 본 손의 자리(가는 방향의 뒤쪽으로 돌아 들어간다) — 있으면 팔이 다 뻗을 때까지 붙어 있다가 마지막 한 뼘만 놓아 보낸다 } */
const RAMP = 0.35;
/* 딜러 손이 제 쪽(ax = 몸 가운데에서 그 손 쪽으로 간 거리)에서 닿는 z 의 끝. 딜러는 늘 같은 데 앉아 있으니 한 번만 잰다 */
let armEdge = null;
function armZ(ax) {
  if (!armEdge) {
    armEdge = [];
    for (let i = 0; i < 18; i++) { let lo = -0.5, hi = 0.4; for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (fig.reachable(WH, v3.set(HX[WH] * i * 0.05, TOP + 0.03, m))) lo = m; else hi = m; } armEdge.push(lo); }
  }
  const t = clamp(ax / 0.05, 0, 16.999), i = t | 0; return lerp(armEdge[i], armEdge[i + 1], t - i);
}
/* 그 손으로 팟을 밀 수 있는 데인가: 몸 가운데를 넘지 않고, 몸을 더 일으키지 않고 닿는 데까지 */
const canPush = (h, x, z) => { const ax = x * HX[h]; return ax > -0.06 && ax < 0.58 && z < armZ(ax); };
async function haul(h, objs, path, o) {
  const f0 = follower(objs[0]), g = fig.hand(h), p = { x: 0, z: 0 }, G = new V3(), fw = new V3();
  if (!f0 || path.len < 1e-3) return;
  const a = f0.a, ropt = { lift: 0, palm: o.palm, pitch: o.pitch, dir: o.dir };
  g.getWorldPosition(v1); const hx = v1.x - objs[0].position.x, hz = v1.z - objs[0].position.z;
  let sMax = path.len;
  /* o.ease: 밀어 보내는 일(버튼·팟)은 몸을 테이블에 엎드릴 만큼 뻗지 않는다 — 편한 데까지만 밀고 놓아서 나머지는 미끄러져 간다 */
  const wide = roomOf(h), easy = (x, z) => !o.ease || (o.off ? canPush(h, x, z) : Math.abs(x) < wide && x * HX[h] > -0.02 && z < 0.1), F = { x: hx, z: hz }, off = o.off || (() => F);
  while (sMax > 0) { path.at(sMax, p); off(sMax, F); if (easy(p.x + F.x, p.z + F.z) && (p.x + F.x) * HX[h] > -CROSS - 0.06 && fig.reachable(h, v3.set(p.x + F.x, TOP + 0.03, p.z + F.z))) break; sMax -= 0.02; }
  path.at(Math.max(0, sMax), p); off(Math.max(0, sMax), F); { const x = p.x + F.x, z = p.z + F.z; if (objs[0] === potGroup) sleep(130).then(() => { if (using[h] && follower(potGroup)) brace(h, x, z); }); else brace(h, x, z); }      // 짚는 손은 팟이 떠난 자리로 들어간다
  const step = s => {
    path.at(s, p); if (o.off) { off(s, F); f0.ox = -F.x; f0.oz = -F.z; }
    if (a) fwdNow(h, fw); else fw.set(0, 0, 0);
    fig.reach(h, G.set(p.x - fw.x * a - f0.ox, TOP + o.y, p.z - fw.z * a - f0.oz), 0, ropt);
    if (o.onS) o.onS(s);
  };
  if (sMax >= path.len - 0.012) {
    const prof = o.snap ? u => 0.4 * mj(u) + 0.6 * u * u : mj;      // snap: '스윽 탁' — 끝으로 갈수록 빨라지다 팟에 부딪혀 선다
    await animate(HS(o.msOf(path.len)), (e, u) => step(prof(u) * path.len), { ease: lin });
    step(path.len); await sleep(20); if (!o.soft) await settleHand(h, G);      // soft: 곧바로 팟에 합칠 칩은 딱 맞춰 세우느라 쉬지 않는다
    return;
  }
  const sStop = Math.max(o.flick || 0.05, sMax), UP = o.off ? clamp(1 - 0.05 / sStop, 0.6, 0.94) : 0.7, sRel = UP * sStop, V = o.off ? (2 - UP) / (1 - RAMP / 2) : 2;      // V = 놓는 순간의 빠르기(sStop / T)
  /* 놓은 뒤 갈 길이 멀수록 세게(짧고 빠르게) 민다: 미끄러지는 시간이 0.75초를 넘지 않게 */
  const T = o.off ? HS(o.msOf(sStop)) : clamp(2 * sStop / (2 * (path.len - sRel) / 750), 140, HS(o.msOf(sStop)));
  let coast = null;
  const release = () => {
    const o0 = objs[0], f = follower(o0), plan = V * sStop / T;                    // m / ms(기준 시간)
    const v0 = clamp(f ? Math.hypot(f.vx, f.vz) * P3D.speed : plan, plan * 0.5, plan * 1.1);
    const rel = objs.map(q => { const f = follower(q); return { q, dx: q.position.x - o0.position.x, dz: q.position.z - o0.position.z, rise: f && f.yFix !== null && f.rise, y: f && f.yFix, flow: f && f.flow }; }); let was = 0;
    let sA = sRel, bd = 1e9;                         // 물건이 실제로 와 있는 데서부터 간다(손이 계획보다 뒤처져 있을 수 있다)
    for (let q = Math.max(0, sRel - 0.2); q <= sRel + 0.02; q += 0.005) { path.at(q, p); const d = Math.hypot(o0.position.x - p.x, o0.position.z - p.z); if (d < bd) { bd = d; sA = q; } }
    path.at(sA, p); const rx = o0.position.x - p.x, rz = o0.position.z - p.z;        // 길에서 옆으로 벗어난 만큼은 가는 동안 없앤다
    for (const q of objs) unfollow(q);
    const Lr = path.len - sA;
    return animate(2 * Lr / v0, (e, u) => {
      const w = 2 * u - u * u; path.at(sA + Lr * w, p);
      const x = p.x + rx * (1 - w), z = p.z + rz * (1 - w);
      for (const r of rel) { if (r.q.userData.disposed) continue; if (o.ahead && r.q !== o0) o.ahead(sA + Lr * w, r); r.q.position.x = x + r.dx; r.q.position.z = z + r.dz; if (r.rise) r.q.position.y = r.y + r.rise((u - was) * 2 * Lr / v0); if (r.q.isGroup) { r.q.updateMatrixWorld(); if (r.flow) r.flow(); } }
      was = u;
    }, { ease: lin });
  };
  /* 팟: 천천히 붙어서 고르게 밀다가(놓는 때 uR) 팔이 다 뻗으며 선다.  버튼: 줄곧 붙이다가 놓는다 */
  const uR = o.off ? 1 - 2 * (1 - UP) / V : UP, run = o.off ? u => u < RAMP ? V * u * u / (2 * RAMP) : u < uR ? V * (u - RAMP / 2) : 1 - V * (1 - u) * (1 - u) / (2 * (1 - uR)) : u => u < UP ? u * u / UP : 1 - (1 - u) * (1 - u) / (1 - UP);
  await animate(T, (e, u) => {
    step(run(u) * sStop);
    if (!coast && u >= uR) coast = release();
  }, { ease: lin });
  coast = coast || release();
  if (o.free) { await sleep(90); o.free(); }          // 물건은 제 힘으로 미끄러져 가고, 손은 기다리지 않고 거둔다
  await coast;
}
const mucking = { L: false, R: false };              // 그 손이 지금 먹 카드를 걷는 중인가(줄만 서 있는 것은 기다려 주지 않는다 — 손이 빌 때 한다)
const want = { L: 0, R: 0 };                         // 기다리는 일이 그 손을 쓰려고 대기 중(줄 선 먹은 그 뒤로 미룬다)
async function handFree(h) { hurry++; want[h]++; try { await until(() => !mucking[h], 9000); } finally { hurry--; want[h]--; } }
let trail = null;                                    // 카드를 연 뒤에 이어지는 손질(줄 맞추기, 보드 보여 주기): 첫 차례는 기다리지 않고, 다음 일이 손을 쓰기 전에 기다린다
async function handsFree() { hurry++; want.L++; want.R++; if (betJob) shut(betJob); try { await until(() => !(trail || betJob || mucking.L || mucking.R), 15000); } finally { hurry--; want.L--; want.R--; } }
function relook() { if (!gazeSeat) fig.warm(0.45); fig.lookAt(gazeSeat >= 0 ? seats[gazeSeat].eye : null); }
const claim = () => ++job;

/* ═════════════ 홀 카드 돌리기 ═════════════ */
/* 덱을 쥔 손의 손가락과 부딪히지 않게 가까운 모서리(카드 가운데에서 PITCH_OFF)를 살짝 위(PITCH_UP)에서 집는다 */
const PITCH_GAP = 205, PITCH_FLICK = 110, PITCH_OFF = 0.042, PITCH_UP = 0.01, WIND = [0, 0.03, -0.03, 0.06, -0.06, 0.09, -0.09, 0.12, -0.12, 0.16, -0.16, 0.2, -0.2];
/* 홀 카드 한 장을 던지는 여러 길: 옆으로 휘고(lat), 솟고(lift), 일찍 멎고(still: 제 칩 곁에 놓이는 카드가 빙 돌며 모서리로 기둥을 치지 않게),
 * 딜러 쪽에 칩을 세워 둔 자리로는 칩 위로 넘겨 떨군다(over). k = 곧고 낮게 던지는 것에서 벗어난 만큼의 값 */
const AIMS = [1, 0.72, 0.55].flatMap((still, i) => [0, 0.03, 0.06, 0.1].flatMap(lift => WIND.map(lat => ({ lat, lift, over: 0, still, k: Math.abs(lat) + lift * 2 + i * 0.04 }))))
  .concat([0.72, 0.55].flatMap((still, i) => [0.045, 0.065, 0.085, 0.105].flatMap(over => WIND.slice(0, 9).map(lat => ({ lat, lift: 0, over, still, k: 0.1 + over + Math.abs(lat) + i * 0.04 }))))).sort((a, b) => a.k - b.k), AQ = {};
/* 그 길로 가는 카드(네모, 도는 각도까지)가 기둥을 얼마나 깊이 스치나(m). lim 보다 깊으면 더 보지 않는다 — 스치는 데는 거의 다 내려앉기 바로 앞이라 끝에서부터 본다 */
function scrape(F, list, lim) {
  let w = 0;
  for (let u = 0.985; u > 0.1 && w <= lim; u -= 0.015) {
    F.at(u, AQ); const c = Math.cos(AQ.yaw), s = Math.sin(AQ.yaw), y = AQ.y - TOP - 0.004;
    for (const o of list) {
      const dx = o.x - AQ.x, dz = o.z - AQ.z; if (y > o.h || dx * dx + dz * dz > 0.0081) continue;
      const v = o.r + 0.002 - Math.hypot(Math.max(Math.abs(dx * c - dz * s) - CW / 2, 0), Math.max(Math.abs(dx * s + dz * c) - CH / 2, 0)); if (v > w) w = v;
    }
  }
  return w;
}
/* 아무것도 스치지 않는 길 가운데 가장 곧고 낮은 것(없으면 가장 덜 스치는 것) */
function pitchWay(c, pose, o) {
  const p = c.position, list = pitchList(p.x, p.z, pose.x, pose.z); let best = AIMS[0], b = 9;
  for (const q of AIMS) {
    if (q.k >= b) break;
    const w = list.length ? scrape(flight(p.x, p.y, p.z, c.rotation.y, pose, 0, Object.assign({}, o, q)), list, (b - q.k) / 60) : 0, k = q.k + w * 60; if (k < b) { b = k; best = q; }
  }
  return Object.assign(o, best);
}
/* 길 (x0, z0) → (x1, z1) 곁에 선 칩 기둥들과 내 폰 */
function pitchList(x0, z0, x1, z1) {
  const l = [], dx = x1 - x0, dz = z1 - z0, D2 = dx * dx + dz * dz || 1; obs.length = 0; addPhone(); const add = (x, z, r, h) => { const t = clamp(((x - x0) * dx + (z - z0) * dz) / D2, 0, 1); if (Math.hypot(x0 + dx * t - x, z0 + dz * t - z) < 0.32) l.push({ x, z, r, h }); };
  for (const o of obs) add(o.x, o.z, o.r, o.h);
  for (const g of [potGroup].concat(...seen.map(p => [p.stackGroup, p.betGroup]))) if (g && g.parent && g.visible) for (const c of Chips.columnsOf(g)) add(c.x, c.z, Chips.R, c.top - TOP);
  for (const p of seen) if (p.bet > 0 && !Chips.count(p.betGroup)) add(p.betGroup.position.x, p.betGroup.position.z, 0.03, 0.02);      // 블라인드 칩이 아직 손에 있다: 카드가 갈 즈음엔 놓여 있다
  return l;
}
async function pitchAll(deals, players, tk) {
  const jobs = [], g = new V3(), gh = new V3(), rel = new V3(), dT = new V3(), dH = new V3();
  await stubUp();
  /* 9인에서 바로 옆에 앉은 내가 블라인드를 내느라 팔을 뻗고 있으면 덱을 가슴 앞에 둔 채 돌리기 시작하고, 내 팔이 빠지는 대로 한 장에 4 cm 씩 내민다.
   * 거기서 쉬고 있던 덱 손은 다시 뻗지 않는다(같은 자리라도 팔꿈치가 14 cm 들려 내 위팔과 부딪힌다) */
  const out = () => holdC() === HOLD_C && !!(window.Actors && Actors.handIn && Actors.handIn(() => 0, 1, true)), near = out(), dc = (near ? HOLD_C : DEAL_C).clone(), md = near && fig._dbg ? fig._dbg.arms[SH].mode : '';
  if (md === 'rest') deck.getWorldPosition(dc); else if (md !== 'resting') stubTo(dc, 230);
  grabAt(dc, g); gh.copy(g).addScaledVector(GDIR, -PITCH_OFF).setY(g.y + PITCH_UP);
  fig.reach(WH, gh, 230, PINCH); fig.lookAt(DEAL_C);
  await sleep(250);
  for (let i = 0; i < deals.length; i++) {
    const d = deals[i], pose = P3D.holePose(d.seat, d.index), c = drawCard(d.card);
    players[d.seat].meshes[d.index] = c;
    if (tk !== job) { place(c, pose); continue; }    // 끊겼으면 남은 장은 바로 놓는다
    grabAt(dc, g); gh.copy(g).addScaledVector(GDIR, -PITCH_OFF).setY(g.y + PITCH_UP);
    dT.set(pose.x - g.x, 0, pose.z - g.z); const D0 = dT.length(); dT.normalize();
    const side = Math.max(0, dT.x * SG);             // 덱 손 쪽 자리로는 덱 손 손가락 앞을 돌아 나간다
    /* 멀리 갈수록 세게 챈다: 손이 가장 빠른 순간(뻗는 길의 한가운데)에 카드를 놓는다 */
    const want = clamp(1.2 + 2.0 * D0, 1.5, 3.0), reachL = want * PITCH_FLICK / 1875;      // 세게 채서 보내고, 닿은 뒤 스르륵 미끄러져 선다
    rel.copy(gh).addScaledVector(dT, reachL); rel.y = g.y + PITCH_UP - 0.006 + 0.08 * side; rel.z += 0.035 * side;
    /* 손끝은 던지는 쪽으로 돌리되 손목이 꺾이지 않는 데까지만(집는 방향에서 0.6 rad) */
    const ang = Math.atan2(dT.x, dT.z) - Math.atan2(GDIR.x, GDIR.z), lim = clamp(wrapPi(ang), -0.6, 0.6) + Math.atan2(GDIR.x, GDIR.z);
    dH.set(Math.sin(lim), 0, Math.cos(lim));
    const f = follow(c, WH, PITCH_OFF, -0.003 - PITCH_UP);
    fig.reach(WH, rel, PITCH_FLICK, { grip: 'toss', dir: dH, lift: 0.004 });
    fig.lookAt(seats[d.seat].cards);
    await sleep(PITCH_FLICK * 0.5);
    const v = clamp(Math.hypot(f.vx, f.vz) * 1000 * P3D.speed, want * 0.7, want * 1.15);
    unfollow(c);
    const D = Math.hypot(pose.x - c.position.x, pose.z - c.position.z), rec = fly(c, pose, 0, pitchWay(c, pose, { v, turns: D > 0.95 ? 3 : D > 0.5 ? 2 : 1, spin: SG, slide: 0.07 + 0.03 * hash01(i, 7) }));
    jobs.push(rec.done);
    Sfx.play('cardDeal', { pos: seats[d.seat].cards, ms: rec.ms, land: rec.land });
    await sleep(PITCH_FLICK * 0.5);
    if (i < deals.length - 1) { const far = dc.distanceTo(DEAL_C); if (far > 1e-4 && !out()) stubTo(dc.lerp(DEAL_C, Math.min(1, 0.04 / far)), PITCH_GAP - PITCH_FLICK); grabAt(dc, g); gh.copy(g).addScaledVector(GDIR, -PITCH_OFF).setY(g.y + PITCH_UP); fig.reach(WH, gh, PITCH_GAP - PITCH_FLICK, { grip: 'pinch', dir: GDIR, lift: 0.012 + 0.045 * side }); }
    await sleep(PITCH_GAP - PITCH_FLICK);
  }
  if (tk === job) { restH(WH, 380); restH(SH, 420); relook(); }
  await Promise.all(jobs);
}
async function plainHole(deals, players) {
  const jobs = [];
  for (const d of deals) {
    const c = drawCard(d.card);
    players[d.seat].meshes[d.index] = c;
    Sfx.play('cardDeal', { pos: seats[d.seat].cards });
    jobs.push(tween(c, P3D.holePose(d.seat, d.index), 420, { arc: 0.05, ease: P3D.easeOut }));
    await sleep(120);
  }
  await Promise.all(jobs);
}

/* ═════════════ 번 + 보드 ═════════════ */
/* 덱 손이 c 에 들고 있는 덱의 윗장을 집으러 간다 */
async function reachTop(c, ms) {
  const g = grabAt(c, new V3()).addScaledVector(GDIR, -PITCH_OFF); g.y += PITCH_UP;
  await fig.reach(WH, g, ms, { grip: 'pinch', dir: GDIR, lift: 0.045 }); await settleHand(WH, g, 0.016);
}
/* 집은 윗장을 낮고 수평하게 가져가 to 에 엎어 놓고 손끝으로 톡 누른다 */
async function layDown(c, to, ms, amt, D) {
  const G = new V3();
  follow(c, WH, PITCH_OFF, -0.004 - PITCH_UP, to.ry);
  Sfx.play('cardPull', { pos: c.position, ms: 70, amt: 0.4, vol: 0.75 });
  fig.lookAt(v3.set(to.x, TOP, to.z));
  fwdEst(WH, to.x, to.z, tipF); G.set(to.x - tipF.x * PITCH_OFF, TOP + 0.005, to.z - tipF.z * PITCH_OFF);
  await fig.reach(WH, G, D(ms), { grip: 'pinch', lift: 0.03 });
  await settleHand(WH, G, 0.014);      // 손끝이 1 cm 남짓 못 미친 채 멎기도 한다: 그만큼은 기다리지 않는다(카드는 제자리에 내려앉는다)
  Sfx.play('cardSlap', { pos: c.position, ms: 18, amt, vol: 0.55 });
  unfollow(c); tween(c, to, 26, { ease: lin });      // 손끝 밑 4 mm 를 내려앉는 동안 손은 벌써 다음 장으로 간다
}
/* 번 카드는 튕겨 보낸다: 반쯤 가져가다 손끝으로 밀어 놓으면 카드가 펠트 위를 미끄러져 제자리에 선다(먼저 버린 장 밑으로 끼어든다) */
async function flickDown(c, to, ms, D) {
  const G = new V3(), x0 = c.position.x, z0 = c.position.z, mx = lerp(x0, to.x, 0.5), mz = lerp(z0, to.z, 0.5);
  follow(c, WH, PITCH_OFF, -0.004 - PITCH_UP, to.ry);
  Sfx.play('cardPull', { pos: c.position, ms: 70, amt: 0.4, vol: 0.75 });
  fig.lookAt(v3.set(to.x, TOP, to.z));
  fwdEst(WH, mx, mz, tipF); G.set(mx - tipF.x * PITCH_OFF, TOP + 0.006, mz - tipF.z * PITCH_OFF);
  await fig.reach(WH, G, D(ms * 0.62), { grip: 'toss', lift: 0.022 });
  if (c.userData.disposed) return;
  const L = Math.hypot(to.x - c.position.x, to.z - c.position.z), sm = clamp(110 + 900 * L, 130, 210);
  unfollow(c); Sfx.play('cardSlide', { pos: c.position, ms: sm, vol: 0.5 });
  tween(c, to, sm, { ease: t => 1 - Math.pow(1 - t, 2.6) });      // 빠르게 나가 마찰로 멎는다. 손은 벌써 다음 장으로 간다
}
/* 3. 플랍: 석 장을 엎어서 겹쳐 놓기 → 엄지·검지로 밀어 모으기 → 엄지로 세워 뒤집기 → 딜러 왼쪽 끝부터 '차라란' 펼치기 → 손끝 정리 */
async function flopFull(cardIds, startIndex, boardCards, cards, D, top) {
  const n = cardIds.length, G = new V3(), BS = P3D.BOARD_SCALE, DF = C(0.235, 0.078, -0.19), FX = 0.07, STEP = 0.043;
  const Q = ms => D(ms * 0.66), A = 0.76;      // 플랍은 '슥슥슥 촤잔': 석 장을 놓는 손과 뒤집어 펼치는 박자를 턴·리버보다 빠르게
  stubTo(DF, Q(190));
  /* 나중에 놓은 장이 위 → 뒤집으면 맨 밑 → 펼칠 때 첫 자리에 남는다 */
  for (let j = 0; j < n; j++) {
    const k = n - 1 - j;
    await reachTop(DF, Q(j ? 125 : 150));
    const c = drawCard(cardIds[k]); Cards.setJumbo(c, true); cards.list[k] = c;
    await top(c, { x: SG * (FX - STEP * j), y: FELT + j * 0.0008, z: 0.004 + 0.007 * j, rx: HALF, ry: PI }, 160 * 0.66, 0.2 + 0.08 * j);
  }
  await sleep(16);
  /* 맨 위 장의 가까운 변을 엄지와 검지로 집어 */
  const tc = cards.list[0], xt = tc.position.x, zt = tc.position.z, px = SG * FX, W = CW, hz = nip(tc), from = cards.list.map(c => ({ x: c.position.x, z: c.position.z }));
  fig.lookAt(v3.set(px, TOP, 0));                       // 덱 손은 카드를 뽑아 주던 그 자리에 둔다: 숙인 몸 밑으로 당기면 팔꿈치만 옆으로 크게 벌어진다(boardFull 이 두 손을 함께 거둔다)
  await fig.reach(WH, G.set(xt, TOP + NIP_Y, zt - hz), Q(130), { grip: 'pick', lift: 0.024 }); await settleHand(WH, G, 0.014);
  /* 옆으로 밀면 지나가는 장마다 걸려 와 한 뭉치가 된다 */
  Sfx.play('cardSlide', { pos: tc.position, ms: 170 * A, vol: 0.8 });
  await animate(D(180 * A), (e, u) => {
    const k = smooth(u), x = lerp(xt, px, k);
    cards.list.forEach((c, i) => { if (c.userData.disposed) return; c.position.x = SG * Math.max(SG * from[i].x, SG * x); c.position.z = lerp(from[i].z, 0.004, k); });
    fig.reach(WH, G.set(x, TOP + NIP_Y, lerp(zt, 0.004, k) - hz), 0, { grip: 'pick', lift: 0 });
  }, { ease: lin });
  Sfx.play('cardSlap', { pos: cards.list[0].position, amt: 0.1, vol: 0.4 });
  /* 엄지로 오른쪽 변을 걸어 세운다: 집은 변에 카드가 매달린 채 펼칠 쪽으로 옮겨 간다 */
  const HY = SG * 0.75, hd = new V3(Math.sin(HY), 0, Math.cos(HY)), HO = { grip: 'pinch', dir: hd, lift: 0 }, DY = 0.004;
  await fig.reach(WH, G.set(px + SG * W / 2, TOP + 0.001, -0.006), Q(105), { grip: 'pinch', dir: hd, lift: 0.026 });
  await settleHand(WH, G, 0.014);
  fig.hand(WH).getWorldPosition(v1);
  const st = { th: 0, ox: px + SG * W / 2 - v1.x, oy: FELT - v1.y, z: 0.004 }, ox0 = st.ox, oy0 = st.oy, p0 = P3D.boardPose(startIndex), xe = p0.x - SG * W * BS / 2, OPEN = 0.3;
  cards.list.forEach((c, k) => hinge(c, WH, st, (n - 1 - k) * 0.0008));
  for (let k = 0; k < n; k++) boardCards.push(cards.list[k]);
  cards.pushed = true;
  const mT = 290 * A; let xs = px + SG * W / 2;
  fig.lookAt(p0);
  Sfx.play('cardWhip', { pos: p0, ms: mT });
  await animate(mT, (e, u) => {
    const r = 0.45 * smooth(u) + 0.55 * u * u, s1 = lerp(1, BS, smooth(u));
    st.th = (PI - OPEN) * r; st.ox = ox0 * (1 - u); st.oy = lerp(oy0, DY, u); st.z = lerp(0.004, p0.z, u);
    for (const c of cards.list) c.scale.setScalar(s1);
    const x = lerp(xs, xe, smooth(u)), y = FELT + W * s1 * Math.sin(st.th) + 0.004 * Math.sin(PI * u) + n * 0.0008;
    fig.reach(WH, G.set(x - st.ox, y - st.oy, -0.006), 0, HO);
  }, { ease: lin });
  Sfx.play('cardSlap', { pos: p0, ms: 80 * A, amt: 0.6 });
  /* 윈도 카드: 묶음을 반듯이 내려놓으면 맨 윗장 한 장만 보인다. 한 박자 보여 주고 펼친다(이 장은 턴 자리 옆에 놓인다) */
  const FLAT = 0.03, lay = th => { st.th = PI - th; fig.reach(WH, G.set(xe, FELT + W * BS * Math.sin(st.th) + 0.001 - st.oy, -0.006), 0, HO); };
  await animate(80 * A, (e, u) => lay(lerp(OPEN, FLAT, u * u)), { ease: lin });
  await sleep(64);                                  // 한 박자 끊는다: 윈도 카드가 보이고 손이 딱 멎었다가 한 번에 펼친다
  /* '촤라라': 반듯이 누운 묶음을 손끝으로 옆으로 훑는다. 맨 윗장은 손끝에 붙어 끝까지 가고, 밑의 장들은 제 자리 앞에서 손끝을 놓쳐 미끄러지다 멎는다(카드는 펠트에 붙어 흐른다 — 들어서 놓지 않는다) */
  const last = P3D.boardPose(startIndex + n - 1), dx = Math.sign(last.x - p0.x) || -1, total = Math.abs(last.x - p0.x), sT = 195, hit = [];
  const tos = cards.list.map((c, k) => k ? askew(P3D.boardPose(startIndex + k), k) : P3D.boardPose(startIndex)), y0 = k => p0.y + k * 0.0008;
  const slip = r => r < 0.75 ? r : r < 1.25 ? 0.75 + 0.25 * (1 - Math.pow(1 - (r - 0.75) / 0.5, 2)) : 1;
  cards.list.forEach((c, k) => { if (!c.userData.disposed) place(c, Object.assign({}, p0, { y: y0(k) })); });
  Sfx.play('cardSpread', { pos: spots.board(startIndex + 1), ms: sT, n: 1, vol: 1 });
  await animate(sT, (e, u) => {
    const d = total * (1 - Math.pow(1 - u, 2.1)), fl = smooth(clamp((u - 0.72) / 0.28, 0, 1));      // 처음에 확 나가고 끝에서 흐르듯 멎는다. fl = 마지막 장을 놓으며 손끝이 살짝 더 나가 들린다
    cards.list.forEach((c, k) => {
      if (!k || c.userData.disposed) return;
      const to = tos[k], f = k === n - 1 ? d / total : slip(d / Math.abs(to.x - p0.x));
      c.position.set(lerp(p0.x, to.x, f), lerp(y0(k), to.y, f * f), lerp(p0.z, to.z, f)); c.rotation.y = lerp(p0.ry, to.ry, f);
      if (f > 0.9 && !hit[k]) { hit[k] = 1; Sfx.play('cardSlap', { pos: to, ms: 20, amt: 0.35 + 0.15 * k, vol: 0.8, rate: 1 + 0.07 * k }); }
    });
    fig.reach(WH, G.set(xe + dx * (d + 0.016 * fl), FELT + W * BS * Math.sin(FLAT) + 0.001 - st.oy + 0.01 * fl, -0.006), 0, HO);
  }, { ease: lin });
  cards.list.forEach((c, k) => { if (!c.userData.disposed) place(c, tos[k]); });
  await sleep(36);                                  // 펼친 끝에서 손이 딱 멎는다
  const row = []; for (let k = n - 1; k > 0; k--) row.push([cards.list[k], P3D.boardPose(startIndex + k)]);
  return () => tidy(row);
}
/* 쓱쓱쓱: 살짝 삐뚤어진 카드를 한 장씩 엄지와 검지로 가까운 변을 집어 줄을 맞춘다. list = [[카드, 바른 자세], …] 손이 지나갈 순서대로 */
/* 바닥 카드를 집을 때 손목이 놓일 데에 높은 팟 기둥이 있으면(모두 올인) 손을 세워 그 위에 둔다 */
const overTall = () => { const t = potGroup.visible && potGroup.userData.amount ? Chips.topOf(potGroup, v3).y - TOP : 0; return t > 0.04 ? clamp(0.1 + (t - 0.04) * 14, 0.1, 0.55) : undefined; };
async function tidy(list) {
  if (runNow) return;
  const pitch = overTall();
  for (let i = 0; i < list.length; i++) {
    const [c, to] = list[i], x0 = c.position.x, z0 = c.position.z, dx = to.x - x0, dz = to.z - z0, tw = (to.ry - c.rotation.y) * 0.03;
    const gx = to.x, gz = to.z - nip(c), L = { grip: 'pick', lift: i ? 0.01 : 0.03, pitch };
    await fig.reach(WH, v1.set(gx - dx - tw, TOP + NIP_Y, gz - dz), i ? 120 : 170, L);
    if (c.userData.disposed) return;
    Sfx.play('cardSlide', { pos: c.position, ms: 90, vol: 0.45 });
    const go = tween(c, { x: to.x, y: to.y, z: to.z, rx: to.rx, ry: to.ry, rz: 0 }, 100, { ease: P3D.easeOut });       // 손끝에 물려 함께 돌아온다
    await Promise.all([go, fig.reach(WH, v1.set(gx, TOP + NIP_Y, gz), 100, { grip: 'pick', lift: 0, pitch })]);
  }
}
/* 올인 쇼다운: 보드 옆으로 날아온 패들을 두 손이 저마다 제 쪽 줄을 맡아 반듯이 놓는다. 나란히 누운 두 장의 가까운 변을 엄지와 검지로 함께 집어 돌려 맞춘다.
 * 먼 줄부터: 놓아 둔 패 위로 팔이 다시 지나가지 않게. list = [{ cs 두 장, to 바른 자세 둘 }, …] */
async function squareSide(h, list) {
  const pitch = overTall(), seam = (a, b) => { const e = q => [q.x - Math.sin(q.ry) * CH / 2 * q.s, q.z - Math.cos(q.ry) * CH / 2 * q.s], p = e(a), q = e(b); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + 0.006]; }, now = c => ({ x: c.position.x, z: c.position.z, ry: c.rotation.y, s: c.scale.x });
  list.sort((a, b) => b.to[0].z - a.to[0].z); using[h]++;
  try {
    if (h === SH) await stubDrop(90);
    for (let i = 0; i < list.length; i++) {
      const { cs, to } = list[i], p = seam(now(cs[0]), now(cs[1])), q = seam(to[0], to[1]); if (cs.some(c => c.userData.disposed)) continue;
      const ok = await touchTip(h, p[0], p[1], 0, NIP_Y, i ? 210 : 290, { grip: 'pick', lift: Math.max(i ? 0.03 : 0.045, overPot(h, v1.set(p[0], TOP + NIP_Y, p[1])) || 0), pitch });      // 가는 길에 선 팟 기둥 위로
      Sfx.play('cardSlide', { pos: cs[0].position, ms: 130, vol: 0.5 });
      if (ok) fig.reach(h, v1.set(q[0], TOP + NIP_Y, q[1]), 170, { grip: 'pick', lift: 0, pitch });
      await Promise.all(cs.map((c, k) => tween(c, { x: to[k].x, y: to[k].y, z: to[k].z, rx: to[k].rx, ry: to[k].ry, rz: 0, s: to[k].s }, 170, { ease: P3D.easeOut })));
      Sfx.play('cardSlap', { pos: cs[0].position, ms: 16, amt: 0.12, vol: 0.4 });
    }
  } finally { using[h]--; unbrace(h); if (h === SH && moreCards()) stubUp(); else restH(h, 320); }
}
/* 올인 쇼다운이 끝나고 진 패: 딜러가 제 쪽 손으로 두 장의 가까운 변을 함께 집어 그 자리에서 엎는다(걷는 것은 판을 치울 때). 먼 줄부터.
 * list = [{ cs 두 장 }, …] */
async function flipSide(h, list) {
  const pitch = overTall(), mid = cs => { let x = 0, z = 0; for (const c of cs) { x += c.position.x - Math.sin(c.rotation.y) * CH / 2 * c.scale.x; z += c.position.z - Math.cos(c.rotation.y) * CH / 2 * c.scale.x; } return [x / cs.length, z / cs.length + 0.006]; };
  list.sort((a, b) => b.cs[0].position.z - a.cs[0].position.z); using[h]++;
  try {
    if (h === SH) await stubDrop(90);
    for (let i = 0; i < list.length; i++) {
      const cs = list[i].cs.filter(c => !c.userData.disposed); if (!cs.length) continue;
      const p = mid(cs), UP = 0.034;
      const ok = await touchTip(h, p[0], p[1], 0, NIP_Y, i ? 200 : 270, { grip: 'pick', lift: Math.max(i ? 0.03 : 0.045, overPot(h, v1.set(p[0], TOP + NIP_Y, p[1])) || 0), pitch });
      Sfx.play('cardSlide', { pos: cs[0].position, ms: 110, vol: 0.5 });
      const pose = (c, k, y, rx) => ({ x: c.position.x, y, z: c.position.z, rx, ry: c.rotation.y, rz: 0, s: c.scale.x });
      if (ok) fig.reach(h, v1.set(p[0], TOP + NIP_Y + UP, p[1]), 120, { grip: 'pick', lift: 0, pitch });
      await Promise.all(cs.map((c, k) => tween(c, pose(c, k, TOP + UP, (c.rotation.x + HALF) / 2), 120, { ease: P3D.easeOut })));      // 집어 들며 반쯤 세우고
      if (ok) fig.reach(h, v1.set(p[0], TOP + NIP_Y, p[1]), 110, { grip: 'pick', lift: 0, pitch });
      await Promise.all(cs.map((c, k) => tween(c, pose(c, k, TOP + 0.0012 + k * 0.0008, HALF), 110, { ease: P3D.easeOut })));      // 엎어 놓는다
      Sfx.play('cardSlap', { pos: cs[0].position, ms: 16, amt: 0.2, vol: 0.5 });
    }
  } finally { using[h]--; unbrace(h); if (h === SH && moreCards()) stubUp(); else restH(h, 300); }
}
/* 4. 턴·리버: 번 카드를 놓자마자 윗장을 세워 들어 멈추지 않고 바로 깐다(올인이어도 뜸 들이지 않는다) */
async function streetFull(id, slot, boardCards, cards, D, np, BS) {
  const G = new V3(), at = new V3(), a0 = new V3(), BC = offPot(C(0.15, 0.1, -0.29)), UPP = 0.12, FACE = PI, gy = Math.atan2(GDIR.x, GDIR.z), last = slot >= 4;
  stubTo(BC, D(165)); fig.lookAt(BC);
  a0.set(BC.x, BC.y + DH * (deckN / 52 - 0.5), BC.z).addScaledVector(GDIR, -0.034);
  edgeGoal(a0, gy, UPP, 0, 0, 1, G);
  await fig.reach(WH, G, D(180), { grip: 'edge', palm: UPP, dir: GDIR, lift: Math.max(0.02, overPot(WH, G, 0.09) || 0) });
  await settleHand(WH, G, 0.01);
  const c = drawCard(id); Cards.setJumbo(c, true); cards.list[0] = c;
  const pl = D(80);
  holdEdge(c, WH, 0, 0, pl);
  Sfx.play('cardPull', { pos: BC, ms: pl, amt: 1 });
  await sleep(pl);
  central = true; restH(SH, 300); fig.lookAt(np);
  fwdEst(WH, np.x, np.z - 0.06, tipF);
  const yw = clamp(Math.atan2(tipF.x, tipF.z), -0.55, 0.55), PIT = 0.27, TILT = 0.36, FR = 0.4, BOW = 0.24, HI = Math.max(0.062, potTop(a0, np, 0.075) - TOP + 0.034), U0 = 0.3, dir = new V3(), ro = { grip: 'edge', lift: 0, dir, palm: 0, pitch: 0 };
  /* 영상의 딜러처럼: 엎은 손으로 뽑은 카드를 엎은 채 낮게 가져가다가(u 0→U0 에 덱 높이에서 내려온다) 자리 바로 앞에서 손목을 바깥으로(딜러가 보기에 시계 방향) 한 번에 젖혀 앞면을 내고, 집은 쪽이 들린 채 먼 끝부터 닿아 '착' 눕는다.
   * 높이 들어 뒷면을 보였다가 거꾸로 돌려 엎던 것은 뺐다(뒤집는 쪽이 반대로 보였다).
   * 스냅: 손은 펠트에서 손 두께만큼 떠 있다. 거기서 카드를 내리치듯 놓으면 먼 끝이 먼저 닿아 카드가 휘고(먼 쪽 FR 만큼은 펠트에 붙고 가까운 쪽은 들린 채) 곧바로 '탁' 펴지며 눕는다 */
  const bow = a => Cards.setBend(c, a > 0.004 ? { ox: 0, oy: CH * (FR - 0.5), nx: 0, ny: -1, angle: a, radius: CH * FR * 0.8 / a, up: true } : null);
  const pose = u => {
    const k = smooth(clamp(u / 0.92, 0, 1)), h = clamp(u / U0, 0, 1), w = clamp((u - U0) / (1 - U0), 0, 1), r = smooth(clamp((w - 0.2) / 0.38, 0, 1)), dn = smooth(clamp((w - 0.28) / 0.3, 0, 1));      // 손은 시킨 것보다 0.08초쯤 늦게 따라온다: 그만큼 먼저 내려 보낸다      // r = 손목이 돈 정도, dn = 내려앉는 정도
    const yaw = gy + (yw - gy) * smooth(clamp(u / 0.75, 0, 1)), sw = yw * r, s1 = lerp(1, BS, r);
    const bk = smooth(clamp((w - 0.7) / 0.3, 0, 1)), palm = lerp(UPP, FACE, r), pitch = lerp(TILT * r, PIT, bk);
    const f = follower(c); if (f) { f.sw = sw; c.scale.setScalar(s1); }
    at.x = lerp(a0.x, np.x, k); at.z = lerp(a0.z, np.z, k);
    const lo = FELT + 0.0006 + edgeDrop(yaw, palm, pitch, sw, s1), hi = w > 0 ? TOP + HI : lerp(a0.y, TOP + HI, smooth(h));
    at.y = w > 0 ? Math.max(lo, lerp(hi, lo, dn)) : Math.max(lo, hi);
    ro.palm = palm; ro.pitch = pitch; dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    fig.reach(WH, edgeGoal(at, yaw, ro.palm, pitch, sw, s1, G), 0, ro);
  };
  boardCards.push(c); cards.pushed = true;
  Sfx.play('cardWhip', { pos: np, ms: 380 });
  await animate(400, (e, u) => pose(u), { ease: lin });
  /* '탁!' — 손끝을 떠난 카드: ① 먼 끝이 닿으며 휜다 ② 펴지며 면 전체가 붙는다. 손은 그 자리에 아주 잠깐 멎었다가 물러난다 */
  dir.set(Math.sin(yw), 0, Math.cos(yw));
  unfollow(c);
  const fin = askew(np, slot), qf = new QT().setFromEuler(new T.Euler(fin.rx, fin.ry, 0, 'YXZ')), qm = qf.clone().multiply(q1.setFromAxisAngle(X_AXIS, BOW));
  if (v2.set(0, 1, 0).applyQuaternion(qm).y < 0) qm.copy(qf).multiply(q1.setFromAxisAngle(X_AXIS, -BOW));      // 가까운 변(로컬 +y)이 들리는 쪽으로
  const qa = c.quaternion.clone(), pa = c.position.clone(), pm = new V3(fin.x, FELT + 0.0008 + ((0.5 - FR) * Math.sin(BOW) + FR * 0.8 / BOW * (1 - Math.cos(BOW))) * CH * BS, fin.z), pf = new V3(fin.x, fin.y, fin.z);
  try {
    Sfx.play('cardSlap', { pos: np, ms: 44, amt: 0.3, vol: 0.5, rate: 1.25 });      // 먼 끝이 먼저 '틱'
    await animate(46, e => { if (c.userData.disposed) return; c.position.lerpVectors(pa, pm, e); c.quaternion.slerpQuaternions(qa, qm, e); c.scale.setScalar(BS); bow(BOW * e); }, { ease: t => t * t });
    Sfx.play('cardSlap', { pos: np, ms: 32, amt: 1 });
    await animate(34, e => { if (c.userData.disposed) return; c.position.lerpVectors(pm, pf, e); c.quaternion.slerpQuaternions(qm, qf, e); bow(BOW * (1 - e)); }, { ease: t => t * t });
  } finally { if (!c.userData.disposed) { Cards.setBend(c, null); place(c, fin); } }
  await sleep(40);
  v1.copy(G).addScaledVector(dir, -0.05); v1.y = TOP + 0.04;
  await fig.reach(WH, v1, 100, { grip: 'edge', dir, pitch: PIT, palm: FACE, lift: 0 });
  return async () => {
    await tidy([[c, np]]);
    if (last && !runNow) {                                      // '짠' — 손바닥을 펴 보드를 보여 준다
      fig.lookAt(spots.board(2));
      await fig.reach(WH, C(-0.13, 0.075, -0.13), 230, { grip: 'open', palm: 2.5, dir: v3.set(0.55 * SG, 0, 0.84), lift: 0.02 });
      await sleep(130);
    }
  };
}
/* 큰 팟(또는 g) 위로 팔을 뻗을 때 팔꿈치를 들어 넘긴다 */
function armOver(g) {
  if (!fig.avoid) return;
  g = g || potGroup; fig.avoid(g && g.parent && Chips.footprint(g) > 0 ? heap(g) : null);
}
async function boardFull(cardIds, startIndex, boardCards, tk, cards, run) {      // run = 올인 쇼다운: 두드리지 않고 바로 이어서 깐다
  runNow = !!run; const n = cardIds.length, D = ms => ms, fresh = run || n === 1 || raked && deckIn === 'hand'; raked = false;
  armOver();
  const D0 = offPot(C(0.2, 0.07, -0.31)), ready = stubUp().then(() => {
    if (n > 1 || run) { stubTo(D0, D(170)); return; }
    /* 턴·리버: 덱 쥔 손이 내밀며 한 번 '톡' 까딱인다(작업 손이 윗장으로 가는 동안이라 시간은 더 들지 않는다) */
    stubTo(v2.copy(D0).setY(D0.y - 0.022).clone(), D(105));
    sleep(D(105)).then(() => { if (tk === job) { Sfx.play('deckTap', { pos: D0, n: 1, vol: 0.5 }); stubTo(D0, D(80)); } });
  });
  /* 1. 플랍 전에는 펠트를 가볍게 두드린다(턴·리버는 바로 깐다). 방금 칩을 걷은 손은 그대로 덱으로 간다: 덱 손이 덱을 집는 동안이 비면 그때 두드린다 */
  const tap = C(HX[WH] * clamp(potSide(HX[WH], -0.37, -0.19) + 0.05, 0.125, 0.24), 0, -0.295);      // 큰 팟의 기둥을 짚지 않게 그 옆을
  if (!fresh) fig.lookAt(tap);
  if (!fresh) for (let i = 0; i < 14 && fig.hand(SH).getWorldPosition(v1).x * HX[SH] < 0.04; i++) await sleep(15);      // 먹을 걷은 덱 손이 건너간 다음에(두 손이 먹 더미 앞에서 포개지지 않게)
  if (!fresh) {
    fig.reach(WH, tap, 110, { grip: 'tap', lift: 0.03 });
    await sleep(110);
    Sfx.play('dealerTap', { pos: tap });
    fig.reach(WH, v1.copy(tap).setY(TOP + 0.014), 45, { grip: 'tap', lift: 0 });
    await sleep(45);
    fig.reach(WH, tap, 45, { grip: 'tap', lift: 0 });
    await sleep(45);
  }
  await ready;
  /* ── 홀덤펍 딜러의 보드 까는 법(영상 보고 옮김) ──
   * 2. 번: 맨 윗장을 덱 앞에 내려놓는다. 다음 번 카드는 먼저 놓은 번 카드 밑에 */
  const top = (c, to, ms, snd) => layDown(c, to, ms, snd, D);
  const bp = burnPose(burned.length);
  if (n > 1 && fig.ahead) fig.ahead(WH, C(0.07, 0.005, 0.004));      // 플랍 석 장을 놓을 데까지 몸을 미리 숙인다
  fig.lookAt(D0);
  await reachTop(D0, D(n > 1 ? 125 : fresh ? 190 : 150));      // 플랍은 번 카드부터 빠르게
  const b = drawCard(0);
  burned.push(b); cards.burn = { card: b, pose: bp };
  stubTo(C(0.285, 0.075, -0.365), D(150));         // 덱을 쥔 손은 뒤로 비켜 준다(번 카드 자리가 바로 앞이라 손가락끼리 부딪힌다)
  await flickDown(b, bp, n > 1 ? 125 : 165, D);
  const np = P3D.boardPose(startIndex), BS = np.s || 1;
  let rest; try { rest = n > 1 ? await flopFull(cardIds, startIndex, boardCards, cards, D, top) : await streetFull(cardIds[0], startIndex, boardCards, cards, D, np, BS); } finally { if (fig.ahead) fig.ahead(WH, null); }
  /* 카드는 다 열렸다. 줄을 맞추고 손을 거두는 것은 첫 사람이 생각하는 동안 이어서 한다 */
  return async () => {
    try {
      await rest();
      if (startIndex + n < 5 && tk === job && !run) {      // 플랍·턴: 손바닥을 짧게 펴 보이고 거둔다(리버는 streetFull 이 길게 보여 준다)
        await fig.reach(WH, C(-0.13, 0.07, -0.135), 170, { grip: 'open', palm: 2.5, dir: v3.set(0.55 * SG, 0, 0.84), lift: 0.016 });
        await sleep(60);
      }
    } finally { restH(WH, 400); if (n > 1 && deckIn === 'hand') restH(SH, 460); }      // 손을 바로 거둬 깔린 카드를 가리지 않는다
  };
}
async function plainBoard(cardIds, startIndex, boardCards) {
  const bp = burnPose(burned.length), b = drawCard(0), jobs = [];
  burned.push(b);
  Sfx.play('cardSlide', { pos: spots.burn, vol: 0.55 });
  jobs.push(tween(b, bp, 260, { arc: 0.01 }));
  cardIds.forEach((id, k) => {
    const c = drawCard(id);
    boardCards.push(c);
    Sfx.play('cardFlip', { delay: 200 + k * 170, pos: spots.board(startIndex + k) });
    jobs.push(tween(c, P3D.boardPose(startIndex + k), 520, { arc: 0.1, delay: 200 + k * 170 }));
  });
  await Promise.all(jobs);
  await sleep(300);
}

/* ═════════════ 판 사이: 카드 걷기 ═════════════
 * 덱을 섞는 자리에 내려놓고, 먹·번·보드·남은 홀 카드를 가까운 것부터 덱 위로 쓸어 모은다(앞면이던 카드는 오는 길에 엎어진다) */
function finishScoop() {
  if (!scooping.length) return;
  for (const m of scooping) discard(m);
  scooping = []; setDeck(52 - onTable);
}
function absorb(m) { const k = scooping.indexOf(m); unfollow(m); if (k >= 0) { scooping.splice(k, 1); if (m.userData.jumbo) Cards.setJumbo(m, false); discard(m); setDeck(Math.min(52, deckN + 1)); } }
const Q_DOWN = new QT().setFromEuler(new T.Euler(HALF, HALF, 0, 'YXZ'));
function flyToDeck(m, i) {                           // 손이 닿지 않는 카드: 예전처럼 덱으로 날아든다
  const D = Math.hypot(m.position.x - MAT.x, m.position.z - MAT.z), to = { x: MAT.x, y: TOP + DH * Math.min(1, (deckN + 1) / 52) + 0.0008, z: MAT.z, rx: HALF, ry: HALF };
  return fly(m, to, 220 + 300 * D + (i || 0) * 30, { flip: true, slide: 0.03, lift: 0.02 }).done.then(() => absorb(m));
}
/* 한 무더기(cl.cards)를 손 h 로 걷어 덱 위에 얹는다. 보드는 한쪽 끝 장에 손끝을 대고 옆으로 쓸어 모은 뒤 든다 */
let boardOn = false;                                 // 걷는 동안: 바닥 카드가 아직 깔려 있나
/* 덱 위에는 한 번에 한 손만: 얹은 손은 바로 비키고, 다른 손은 그때까지 제 카드를 쥔 채 기다린다(같이 오면 카드가 남은 손을 뚫고 지나간다) */
let onDeck = null;
async function deckTurn(h) { for (let i = 0; onDeck && onDeck !== h && i < 60; i++) await sleep(15); onDeck = h; }
function offDeck(h) { fig.reach(h, C(HX[h] * 0.2, 0, -0.36), 200, { grip: 'relaxed', lift: 0.02 }); sleep(70).then(() => { if (onDeck === h) onDeck = null; }); }
async function gather(h, cl, deckReady) {
  if (cl.late) {                                     // 바닥 카드에 막혀 있던 패(내 자리): 바닥 카드가 걷힌 뒤에 내놓는다
    restH(h, 300); for (let i = 0; boardOn && i < 60; i++) await sleep(25);
    if (cl.late) { cl.late = false; cl.ready = askPush(cl); }
  }
  if (cl.ready) { restH(h, 300); await cl.ready; }
  const cs = cl.cards.filter(m => !m.userData.disposed && scooping.indexOf(m) >= 0);
  if (!cs.length) return;
  for (const m of cs) { P3D.killTweens(m); if (m.parent !== scene) scene.attach(m); Cards.setBend(m, null); if (m.userData.dFly) m.userData.dFly.dead = true; }
  let cx = 0, cz = 0, ok, a = A_TIP, hy = 0.006, TT = { grip: 'flat', pitch: TIP_PITCH };
  using[h]++;
  try {
  if (cl.kind === 'board' && cs.length > 1) {
    const dir = HX[h];                               // 건너편 끝에서 제 쪽으로 쓸어 온다
    cs.sort((a, b) => (a.position.x - b.position.x) * dir);
    const c0 = cs[0], last = cs[cs.length - 1];
    a = 0; hy = NIP_Y; TT = { grip: 'pick' };                                            // 엄지와 검지로 끝 장을 집어 쓸어 온다
    ok = await touchTip(h, c0.position.x, c0.position.z - nip(c0), 0, NIP_Y, 300, { grip: 'pick', lift: 0.04 });
    if (ok) {
      Sfx.play('cardSlide', { pos: c0.position, ms: 260, vol: 0.4 });
      stick(c0, h, { a, yFix: FELT + 0.0008 * cs.length });
      let j = 1;
      await haul(h, [c0], mkPath([{ x: c0.position.x, z: c0.position.z }, { x: last.position.x - dir * 0.022, z: last.position.z }]), { msOf: L => 150 + 600 * L, y: hy,
        onS: () => { while (j < cs.length && (c0.position.x - (cs[j].position.x - dir * 0.03)) * dir >= 0) { stick(cs[j], h, { a, yFix: FELT + 0.0008 * (cs.length - j) }); j++; } } });
      for (; j < cs.length; j++) stick(cs[j], h, { a, yFix: FELT + 0.0008 * (cs.length - j) });
    }
  } else {
    for (const m of cs) { cx += m.position.x / cs.length; cz += m.position.z / cs.length; }
    const d = Math.hypot(cx - fig.hand(h).getWorldPosition(v1).x, cz - v1.z);
    ok = tipOK(h, cx, cz) && await touchTip(h, cx, cz, A_TIP, 0.006, clamp(200 + 260 * d, 230, 340), { grip: 'flat', pitch: TIP_PITCH, lift: 0.04 });
    if (ok) cs.forEach(m => stick(m, h, { a: A_TIP }));
  }
  } finally { using[h]--; }
  if (!ok && cl.owner && !cl.tried) {                // 닿을 줄 알았는데 못 닿았다: 주인이 밀어 준 뒤 한 번 더
    cl.tried = true; unbrace(h); restH(h, 300);
    const push = Actors.pushIn && Actors.pushIn(cl.owner, cs, 0.13);
    if (push) { cl.ready = null; await upTo(push, 6000); return await gather(h, cl, deckReady); }
  }
  if (!ok && cl.kind !== 'board' && !plain()) { using[h]++; try { await drawIn(h, cs, cx, cz); cs.forEach(m => { if (!m.userData.disposed) stick(m, h, { a: A_TIP }); }); ok = true; } finally { using[h]--; } }
  if (!ok) { if (cl.kind === 'board') boardOn = false; unbrace(h); await Promise.all(cs.map((m, i) => flyToDeck(m, i))); return; }
  await toDeck(h, cs, a, TT, deckReady, cl.kind === 'board');
}
/* 손이 닿지 않는 카드(올인 쇼다운의 보드 아랫줄 같은 데): 뻗을 수 있는 데까지 손을 뻗고, 카드는 그 손끝 밑으로 끌려온다(혼자 덱까지 날아가지 않는다) */
async function drawIn(h, cs, cx, cz) {
  fig.lookAt(v3.set(cx, TOP, cz)); fwdEst(h, cx, cz, tipF); brace(h, cx, cz);
  await fig.reach(h, new V3(cx - tipF.x * A_TIP, TOP + 0.006, cz - tipF.z * A_TIP), HS(420), { grip: 'flat', pitch: TIP_PITCH, lift: 0.04 });
  fwdNow(h, tipF); fig.hand(h).getWorldPosition(v1);
  const dx = v1.x + tipF.x * A_TIP - cx, dz = v1.z + tipF.z * A_TIP - cz, d = Math.hypot(dx, dz); cs = cs.filter(m => !m.userData.disposed);
  if (d > 0.008) { Sfx.play('cardSlide', { pos: v1, ms: 200, vol: 0.35 }); await Promise.all(cs.map(m => tween(m, { x: m.position.x + dx, y: m.position.y, z: m.position.z + dz, rx: m.rotation.x, ry: m.rotation.y, s: m.scale.x }, clamp(110 + 700 * d, 130, 300)))); }
  return d;
}
/* 손 h 에 붙은 카드를 들어 올려 엎으면서 덱 위에 얹는다 */
async function toDeck(h, cs, a, TT, deckReady, board) {
  let cx = 0, cz = 0;
  using[h]++;
  try {
  if (board) boardOn = false;
  aim[h] = MAT;
  const f1 = follower(cs[0]), sq = f1 && !f1.sq ? { x: f1.ox, z: f1.oz } : null;       // 나란히 든 카드는 가는 동안 첫 장 밑으로 모은다(덱 옆에서 한 장이 사라지지 않게)
  cs.forEach((m, i) => { const f = follower(m); if (!f) return; if (sq && i) f.sq = sq; f.yFix = null; f.b = m.position.y - fig.hand(h).getWorldPosition(v1).y; f.minY = FELT + 0.0008 * i; f.qTo = Q_DOWN; f.qMs = 80; f.sTo = 1; });
  await deckReady;
  if (onDeck && onDeck !== h) fig.reach(h, new V3(MAT.x + HX[h] * 0.2, TOP + 0.06, MAT.z + 0.13), HS(320), Object.assign({ lift: 0.03 }, TT));      // 덱 옆까지 와서 기다린다
  await deckTurn(h);
  const f0 = follower(cs[0]); if (f0) { cx = cs[0].position.x; cz = cs[0].position.z; }
  const D = Math.hypot(cx - MAT.x, cz - MAT.z), yTop = DH * Math.min(1, (deckN + cs.length) / 52) + 0.008;
  fwdEst(h, MAT.x, MAT.z, tipF); const G = new V3(MAT.x - tipF.x * a - (f0 ? f0.ox : 0), TOP + yTop, MAT.z - tipF.z * a - (f0 ? f0.oz : 0));
  if (cs.length > 2) Sfx.play('cardSlide', { pos: MAT, ms: 250, vol: 0.4 });
  await fig.reach(h, G, HS(clamp(180 + 380 * D, 240, 480)), Object.assign({ lift: 0.045 }, TT)); await settleHand(h, G, 0.02);
  fwdNow(h, tipF); G.set(MAT.x - tipF.x * a - (f0 ? f0.ox : 0), G.y, MAT.z - tipF.z * a - (f0 ? f0.oz : 0));
  if (hdist(h, G) > 0.008) { fig.reach(h, G, 50, Object.assign({ lift: 0 }, TT)); await sleep(50); }
  for (const m of cs) absorb(m);
  } finally { using[h]--; aim[h] = null; unbrace(h); offDeck(h); }
}
/* 바닥 카드: 두 손이 양 끝 장의 바깥 귀퉁이를 하나씩 집어 가운데로 쓸어 모으고, 작업 손이 한 뭉치로 들어 덱에 얹는다
 * (한 손으로 건너편 끝까지 뻗으면 몸이 그쪽으로 드러눕는다). 못 집으면 false */
async function boardIn(cs, deckReady) {
  cs = cs.filter(m => !m.userData.disposed && scooping.indexOf(m) >= 0); const n = cs.length; if (n < 2) return false;
  for (const m of cs) { P3D.killTweens(m); if (m.parent !== scene) scene.attach(m); Cards.setBend(m, null); if (m.userData.dFly) m.userData.dFly.dead = true; }
  cs.sort((p, q) => q.position.x - p.position.x);
  const w = CW * cs[0].scale.x / 2 - 0.004, mx = (cs[0].position.x + cs[n - 1].position.x) / 2, mz = (cs[0].position.z + cs[n - 1].position.z) / 2, up = Math.ceil(n / 2), TT = { grip: 'pick' };
  const part = [[handSide(1), 1, cs.slice(0, up)], [handSide(-1), -1, cs.slice(up).reverse()]];
  for (const h of ['L', 'R']) using[h]++;
  try {
    const ok = await Promise.all(part.map(([h, sg, l]) => touchTip(h, l[0].position.x + sg * w, l[0].position.z - nip(l[0]), 0, NIP_Y, 320, { grip: 'pick', lift: 0.04 })));
    if (!ok[0] || !ok[1]) return false;
    Sfx.play('cardSlide', { pos: cs[0].position, ms: 300, vol: 0.4 });
    await Promise.all(part.map(([h, sg, l], k) => {
      const c0 = l[0], y = i => FELT + 0.0008 * (n - 2 * i - k), at = i => { const f = follower(c0); return stick(l[i], h, { yFix: y(i), sq: f && { x: f.ox - sg * 0.002 * i, z: f.oz } }); }; let j = 1;
      stick(c0, h, { yFix: y(0) });
      return haul(h, [c0], mkPath([{ x: c0.position.x, z: c0.position.z }, { x: mx + sg * 0.007, z: mz }]), { msOf: L => 190 + 700 * L, y: NIP_Y,
        onS: () => { while (j < l.length && (l[j].position.x + sg * 0.03 - c0.position.x) * sg >= 0) at(j++); } }).then(() => { while (j < l.length) at(j++); });
    }));
    for (const m of cs) if (!m.userData.disposed) stick(m, WH, { yFix: m.position.y, sq: null });
  } finally { for (const h of ['L', 'R']) using[h]--; unbrace('L'); unbrace('R'); }
  fig.reach(SH, C(0.2, 0, -0.36), 300, { grip: 'relaxed', lift: 0.02 });
  await toDeck(WH, cs.filter(m => !m.userData.disposed), 0, TT, deckReady, true);
  return true;
}
/* 패는 저마다 딜러 쪽으로 밀어 내놓는다: 손이 닿지 않는 자리면 닿는 데까지, 닿는 자리여도 조금 */
function askPush(cl) {
  if (!cl.owner || P3D.laneOf(cl.owner.seat) || !window.Actors || !Actors.pushIn) return null;
  let cx = 0, cz = 0; for (const m of cl.cards) { cx += m.position.x / cl.cards.length; cz += m.position.z / cl.cards.length; }
  if (!tipOK(WH, cx, cz) && !tipOK(SH, cx, cz)) return Actors.pushIn(cl.owner, cl.cards);
  return Actors.pushIn(cl.owner, cl.cards, 0.1, true) || Actors.pushIn(cl.owner, cl.cards, 0.03, true);
}
async function scoopFull(clusters, tk) {
  boardOn = clusters.some(cl => cl.kind === 'board');
  for (const cl of clusters) if (cl.kind === 'hand') { const g = cl.owner && window.Actors && Actors.gave && Actors.gave(cl.owner); cl.ready = g ? g.then && g : askPush(cl); cl.late = !g && !cl.ready && boardOn && !!cl.owner && !P3D.laneOf(cl.owner.seat); }      // 팟을 받고 이미 내놓은 패(takePot)는 다시 밀어 달라고 하지 않는다
  fig.lookAt(spots.board(2));
  /* 덱 손: (번 카드를 덱에 얹고) 덱을 섞는 자리로.  작업 손: 먹 더미.  그다음 두 손이 함께 보드를 모으고, 저마다 제 쪽 자리의 패 */
  const q = { L: [], R: [] }, hS = SH, hW = WH, mid = []; let board = null;
  for (const cl of clusters) {
    if (cl.kind === 'board') board = cl;
    else if (cl.kind === 'muck') q[hW].unshift(cl);
    else if (cl.kind === 'burn') continue;
    else if (Math.abs(cl.x) < 0.25) mid.push(cl);
    else q[cl.x * SG > 0 ? hS : hW].push(cl);
  }
  for (const cl of mid) (q[hS].length <= q[hW].length ? q[hS] : q[hW]).push(cl);
  const burn = clusters.find(cl => cl.kind === 'burn');
  const deckReady = (async () => {
    await stubDrop(100);
    if (burn && Math.hypot(deck.position.x - spots.deck.x, deck.position.z - spots.deck.z) < 0.01) {   // 번 카드는 바로 옆의 덱에 먼저 얹는다
      const cs = burn.cards.filter(m => scooping.indexOf(m) >= 0);
      if (cs.length && await touchTip(hS, cs.reduce((t, m) => t + m.position.x, 0) / cs.length, spots.burn.z, A_TIP, 0.006, 240, { grip: 'flat', pitch: TIP_PITCH, lift: 0.03 })) {
        cs.forEach((m, i) => stick(m, hS, { a: A_TIP, minY: FELT + 0.0008 * i }));
        cs.forEach(m => { const f = follower(m); f.yFix = null; f.b = m.position.y - fig.hand(hS).getWorldPosition(v1).y; });
        fwdNow(hS, tipF); const G = new V3(deck.position.x - tipF.x * A_TIP, TOP + DH * deckN / 52 + 0.008, deck.position.z - tipF.z * A_TIP);
        await fig.reach(hS, G, 190, { grip: 'flat', pitch: TIP_PITCH, lift: 0.03 }); await settleHand(hS, G, 0.02);
        for (const m of cs) absorb(m);
      }
    }
    onDeck = hS; await deckToMat(hS); offDeck(hS);
    if (burn) for (const m of burn.cards) if (scooping.indexOf(m) >= 0) await flyToDeck(m, 0);
  })();
  /* 바닥 카드에 막혀 있던 패들은 보드가 걷히자마자 다 같이 내놓는다: 딜러 손이 올 때마다 한 사람씩 밀면 그만큼 기다린다 */
  if (board) (async () => { for (let i = 0; boardOn && i < 200; i++) await sleep(25); for (const cl of clusters) if (cl.late) { cl.late = false; cl.ready = askPush(cl); } })();
  /* 첫 패로 손이 가기 1.6초쯤 전부터 갈 길을 알려 둔다: 그 길에서 칩을 쌓던 손이 쥔 것만 놓고 미리 비켜, 딜러가 와서 기다리지 않는다(crosses) */
  let out = false; const next = (a, b) => { soon.L = [a, q.L[0]]; soon.R = [b, q.R[0]]; }; sleep(700).then(() => { if (!out) next(); });
  /* 두 손이 한 차례에 하나씩 같이 나갔다 같이 돌아온다(한 손이 몸 앞에서 일하는 동안 다른 손이 멀리 뻗으면 몸이 따라가 팔꿈치가 꺾인다).
   * 첫 차례는 몸 앞의 일끼리: 덱 손은 덱, 작업 손은 먹 더미 */
  const first = q[hW].length && q[hW][0].kind === 'muck' ? q[hW].shift() : null;
  if (!first) fig.reach(hW, C(-0.2, 0, -0.36), 320, { grip: 'relaxed', lift: 0.015 });      // 덱이 들어올 자리를 비운다
  await Promise.all([deckReady, first ? gather(hW, first, deckReady) : null]);
  if (board && !await boardIn(board.cards, deckReady)) await gather(hS, board, deckReady);
  while (q.L.length || q.R.length) {
    const a = q.L.shift(), b = q.R.shift(); out = true; next(a, b);
    for (const h of ['L', 'R']) if (!(h === 'L' ? a : b)) fig.reach(h, C(h === SH ? 0.19 : -0.19, 0, -0.36), 320, { grip: 'relaxed', lift: 0.015 });      // 할 일이 없는 손은 다른 손이 덱으로 모아 올 자리를 비운다(쉬는 자리에 두면 손끝끼리 포개진다)
    await Promise.all([a ? gather('L', a, deckReady) : null, b ? gather('R', b, deckReady) : null]);
  }
  out = true; soon.L = soon.R = []; restH('L', 320); restH('R', 320);
}

/* ═════════════ 섞기 ═════════════
 * 진짜 덱을 잠시 감추고 같은 모양의 얇은 조각 K 장으로 바꿔 세운다(덱의 지오메트리·재질을 그대로 빌려 쓴다 → 따로 해제할 것 없음).
 * 조각은 rig(섞는 자리, y 회전 90°)의 자식: 로컬 z = 월드 x(카드 긴 변), 로컬 x = 월드 −z(딜러 쪽), y = 높이.
 * 리플: 윗절반을 작업 손 쪽으로 갈라 놓고, 두 뭉치의 안쪽 끝을 엄지로 들어 올렸다가 아래 조각부터 번갈아 떨어뜨려 맞물린 뒤 밀어 합친다. */
const K = 12, HK = K / 2, TH = DH / K, HALF_L = CH / 2;
let rig = null, slabs = [];
const lvY = l => (l + 0.5) * TH - DH / 2;
function slab(i, u, y, tilt, w) { const m = slabs[i]; m.position.set(w || 0, y, u); m.rotation.x = tilt || 0; }
/* 바깥 끝(높이 h)을 축으로 안쪽 끝이 ph 만큼 들린 조각. s = 뭉치가 있는 쪽(월드 x 부호), c = 뭉치 중심 */
function slabTilt(i, s, c, ph, h) { slab(i, c + s * HALF_L * (1 - Math.cos(ph)), -DH / 2 + h + HALF_L * Math.sin(ph), s * ph); }
function rigOn() {
  if (!rig) {
    rig = new T.Group(); rig.rotation.y = HALF;
    const src = deck.children[0];
    for (let i = 0; i < K; i++) { const m = new T.Mesh(src.geometry, src.material); m.scale.y = 1 / K; m.castShadow = true; m.receiveShadow = true; rig.add(m); slabs.push(m); Cards.live.add(m); }
  }
  rig.position.set(MAT.x, TOP + DH / 2, MAT.z); scene.add(rig); deck.visible = false;
  for (let i = 0; i < K; i++) slab(i, 0, lvY(i));
}
function rigOff() { if (rig && rig.parent) scene.remove(rig); deck.visible = true; }
const handSide = s => s > 0 ? 'L' : 'R';             // 월드 +x 쪽에 있는 손이 딜러의 왼손
function handsAt(d, y, ms, lift) {                   // 두 손을 뭉치 위(중심에서 ±d)에 얹는다
  for (const s of [1, -1]) fig.reach(handSide(s), v1.set(MAT.x + s * d, TOP + y, MAT.z + 0.004), ms, { grip: 'hold', dir: v2.set(-s * 0.32, 0, 0.95), lift: lift || 0 });
}
const DE = 0.045;                                    // 덱의 양 끝을 쥔 두 손(가운데에서). 더 모으면 두 손이 포개져 한 손이 카드에서 밀려난다
async function riffle(alive, msR) {
  const sB = -SG, sA = SG, d0 = 0.048, d1 = 0.043, PHI = 0.2;
  const phj = (j, top) => Math.asin((j + top) * TH / CH);
  handsAt(0.062, DH / 2 + 0.008, 135, 0.008);
  await animate(135, e => {                          // 윗절반을 들어 옆에 내려놓는다
    if (!alive()) return;
    for (let i = 0; i < K; i++) { const top = i >= HK, j = top ? i - HK : i; slab(i, (top ? sB : sA) * d0 * e, top ? lerp(lvY(i), lvY(j), e) + 0.012 * Math.sin(PI * e) : lvY(j)); }
  });
  if (!alive()) return;
  Sfx.play('riffle', { pos: MAT, ms: msR });
  handsAt(0.058, DH / 2 + 0.018, msR * 0.3, 0);
  sleep(msR * 0.35).then(() => { if (alive()) handsAt(0.055, DH / 2 + 0.008, msR * 0.6, 0); });
  await animate(msR, (e, u) => {
    if (!alive()) return;
    const up = Math.min(1, u / 0.2), c0 = lerp(d0, d1, u);
    for (let i = 0; i < K; i++) {
      const top = i >= HK ? 1 : 0, j = top ? i - HK : i, s = top ? sB : sA;
      const f = clamp((u - (0.24 + 0.62 * (j + top * 0.5) / HK)) / 0.13, 0, 1);       // 엄지에서 떨어진 정도
      slabTilt(i, s, s * c0, lerp(PHI * up, phj(j, top), f), (j + 0.5) * TH);
    }
  }, { ease: lin });
  if (!alive()) return;
  Sfx.play('cardSlide', { pos: MAT, ms: 150, vol: 0.5 });
  handsAt(DE, DH + 0.012, 155, 0);
  await animate(155, e => {                          // 밀어 합친다
    if (!alive()) return;
    for (let i = 0; i < K; i++) { const top = i >= HK ? 1 : 0, j = top ? i - HK : i, s = top ? sB : sA; slabTilt(i, s, s * d1 * (1 - e), phj(j, top) * (1 - e), lerp(j + 0.5, 2 * j + top + 0.5, e) * TH); }
  });
  if (!alive()) return;
  const ns = []; for (let j = 0; j < HK; j++) { ns[2 * j] = slabs[j]; ns[2 * j + 1] = slabs[HK + j]; }
  slabs = ns;
  Sfx.play('deckTap', { pos: MAT, n: 1, vol: 0.55 });
  await sleep(50);
}
async function strip(alive) {                        // 스트립(박스): 덱을 들어 윗뭉치부터 네 번에 나눠 바닥에 내려놓는다
  const LIFT = 0.03, uH = SG * 0.03, uT = -SG * 0.008, uW = 0.036, Q = 3, yT = v => TOP + DH * v + 0.016;
  fig.reach(SH, v1.set(MAT.x + uH + SG * DE, TOP + DH + LIFT + 0.01, MAT.z + 0.004), 110, { grip: 'hold', dir: v2.set(-SG * 0.32, 0, 0.95), lift: 0 });
  fig.reach(WH, v1.set(MAT.x + uH - SG * uW, TOP + DH + LIFT + 0.012, MAT.z + 0.004), 110, { grip: 'hold', dir: v2.set(SG * 0.32, 0, 0.95), lift: 0 });
  await animate(110, e => { if (alive()) for (let i = 0; i < K; i++) slab(i, uH * e, lvY(i) + LIFT * e); });
  for (let b = 0; b < K / Q; b++) {
    if (!alive()) return;
    const first = K - (b + 1) * Q, base = b * Q;
    Sfx.play('cardSlide', { pos: MAT, ms: 80, vol: 0.42 });
    fig.reach(WH, v1.set(MAT.x + uT - SG * uW, yT((base + Q) / K), MAT.z + 0.004), 65, { grip: 'hold', dir: v2.set(SG * 0.32, 0, 0.95), lift: 0 });
    await animate(72, e => { if (alive()) for (let k = 0; k < Q; k++) slab(first + k, lerp(uH, uT, e), lerp(lvY(first + k) + LIFT, lvY(base + k), e * e)); });
    if (b < K / Q - 1) { fig.reach(WH, v1.set(MAT.x + uH - SG * uW, TOP + DH * (first / K) + LIFT + 0.012, MAT.z + 0.004), 40, { grip: 'hold', dir: v2.set(SG * 0.32, 0, 0.95), lift: 0 }); await sleep(40); }
  }
  if (!alive()) return;
  const ns = []; for (let b = 0; b < K / Q; b++) for (let k = 0; k < Q; k++) ns[b * Q + k] = slabs[K - (b + 1) * Q + k];
  slabs = ns;
  Sfx.play('deckTap', { pos: MAT, n: 2, vol: 0.55 });
  handsAt(DE, DH + 0.012, 80, 0);
  await animate(80, e => { if (alive()) for (let i = 0; i < K; i++) slab(i, uT * (1 - e), lvY(i)); });
}
const CUT_Z = 0.082, CUT_MS = 215;
async function cut(alive) {                          // 컷: 윗절반을 앞에 내려놓고 아랫절반을 그 위에 얹는다(소리의 두 '탁'에 맞춘다)
  const hand = (z, y, ms, lift) => fig.reach(WH, v1.set(MAT.x - SG * 0.03, TOP + y + 0.012, MAT.z + z), ms, { grip: 'hold', dir: v2.set(SG * 0.2, 0, 0.98), lift });
  if (holdC() === HOLD_C) palmUp(HOLD_C, 260); else fig.reach(SH, C(0.13, 0, -0.34), 200, { grip: 'relaxed' });      // 바로 옆에 앉은 내가 딴 칩을 정리하는 데에 손을 두지 않는다
  Sfx.play('cut', { pos: MAT, ms: CUT_MS });
  hand(0, DH, 70, 0.004);
  await sleep(70); if (!alive()) return;
  hand(CUT_Z, DH / 2, CUT_MS - 70, 0.02);
  await animate(CUT_MS - 70, e => { if (alive()) for (let i = HK; i < K; i++) slab(i, 0, lerp(lvY(i), lvY(i - HK), e) + 0.018 * Math.sin(PI * e), 0, -CUT_Z * e); });
  if (!alive()) return;
  hand(0, DH / 2, 75, 0.012);
  await sleep(75); if (!alive()) return;
  hand(CUT_Z, DH, CUT_MS - 75, 0.022);
  await animate(CUT_MS - 75, e => { if (alive()) for (let i = 0; i < HK; i++) slab(i, 0, lerp(lvY(i), lvY(i + HK), e) + 0.02 * Math.sin(PI * e), 0, -CUT_Z * e); });
}
async function shuffleFull(tk, long) {
  const alive = () => tk === job;
  await stubLine;
  if (deckIn === 'hand' || Math.hypot(deck.position.x - MAT.x, deck.position.z - MAT.z) > 0.005) {
    fig.reach(WH, v1.set(MAT.x - SG * 0.1, TOP + DH + 0.02, MAT.z + 0.004), 300, { grip: 'hold', dir: v2.set(SG * 0.32, 0, 0.95), lift: 0.02 });      // 덱이 들어올 자리를 비운다
    await deckToMat(SH); handsAt(0.062, DH + 0.014, 150, 0.02); await sleep(150);
  }
  if (!alive()) return;
  deckSnap(MAT, HALF);
  fig.lookAt(MAT);
  let end = MAT;
  rigOn();
  try {
    await riffle(alive, 330); if (!alive()) return;
    if (long) { await riffle(alive, 310); if (!alive()) return; }
    await strip(alive); if (!alive()) return;
    await riffle(alive, 310); if (!alive()) return;
    await cut(alive);
    if (alive()) end = v3.set(MAT.x, TOP, MAT.z + CUT_Z).clone();
  } finally { rigOff(); if (tk === job) deckSnap(end, HALF); }
}
/* 딜러 버튼은 늘 손끝 밑에서 간다: 딜러(손이 닿지 않는 앞자리는 버튼 앞에 앉은 사람)가 닿는 데까지 밀어 주면, 받을 자리 사람이 마중 나온 손으로 집어 제 앞에 놓는다.
 * 저 혼자 미끄러지는 것은 손에서 손으로 넘어가는 한 뼘뿐이다 */
let buttonMove = 0, buttonGen = 0, buttonGoal = null, buttonOf = -1, buttonTo = -1;      // 버튼이 갈(서 있는) 자리, 지금 누구 앞에 있나, 누구에게 가나
/* 버튼이 설 자리: 막 딴 큰 더미가 그 자리까지 퍼져 있으면 그 곁의 빈 데. 칩을 뚫거나 칩 위에 앉지 않게 */
function buttonPlace(k) {
  const o = seats[k].button, R = Chips.BUTTON_R + Chips.R + 0.003, cs = []; for (const p of seen) for (const g of [p.stackGroup, p.betGroup]) if (g.visible && g.userData.amount) for (const c of Chips.columnsOf(g)) cs.push(c);
  const room = (x, z) => { let m = 0.03; for (const c of cs) m = Math.min(m, Math.hypot(c.x - x, c.z - z) - R); return m; };
  if (room(o.x, o.z) > 0) return { x: o.x, z: o.z };
  const no = []; seats.forEach((q, i) => { no.push([q.cards.x, q.cards.z, 0.095], [q.bet.x, q.bet.z, 0.055]); if (i !== k) no.push([q.stack.x, q.stack.z, 0.08]); }); for (const i of [0, 1]) { const q = P3D.showHome(k, i); no.push([q.x, q.z, 0.085]); }
  let best = null;
  for (let r = 0.02; r <= 0.3; r += 0.02) for (let i = 0; i < 24; i++) {
    const x = o.x + Math.cos(i * PI / 12) * r, z = o.z + Math.sin(i * PI / 12) * r, m = room(x, z);
    if (m < 0.004 || ell(x, z) > Math.max(0.75, ell(o.x, o.z)) || Math.abs(x) < 0.3 && Math.abs(z) < 0.09 || no.some(q => Math.hypot(q[0] - x, q[1] - z) < q[2])) continue;
    const cost = r - m * 0.5; if (!best || cost < best.cost) best = { cost, x, z };
  }
  return best || { x: o.x, z: o.z };
}
const aimButton = k => { buttonTo = k; return buttonGoal = buttonPlace(k); };
function buttonSnap(b) { buttonMove++; P3D.killTweens(button); button.position.set(b.x, TOP + Chips.BUTTON_H / 2, b.z); if (b === buttonGoal) buttonOf = buttonTo; }
/* (x0, z0) 에서 b 로 가는 버튼이 칩 기둥을 얼마나 파고드나(m)를 재는 함수: hit(어디서 x, z, 어디까지 u, w) */
function chipWay(x0, z0, b) {
  const R = Chips.BUTTON_R + Chips.R + 0.003, cs = [];
  for (const p of seen) for (const g of [p.stackGroup, p.betGroup]) if (g.visible && g.userData.amount) for (const c of Chips.columnsOf(g)) cs.push({ x: c.x, z: c.z, r: Math.min(R, Math.hypot(c.x - x0, c.z - z0), Math.hypot(c.x - b.x, c.z - b.z)) });
  const hit = (x, z, u, w) => { const dx = u - x, dz = w - z, l = dx * dx + dz * dz || 1; let m = 0; for (const c of cs) { const t = clamp(((c.x - x) * dx + (c.z - z) * dz) / l, 0, 1); m = Math.max(m, c.r - Math.hypot(x + dx * t - c.x, z + dz * t - c.z)); } return m; };
  return hit;
}
/* 넘겨줄 자리: 미는 손이 e(m) 까지, 받는 손이 a 부터 닿을 때 d0 언저리에서, 칩 기둥을 지나지 않고 덜 도는 데 */
function handOver(x0, z0, b, e, a, d0, hit) {
  const D = Math.hypot(b.x - x0, b.z - z0), ux = (b.x - x0) / D, uz = (b.z - z0) / D; let best = null;
  for (let d = Math.min(0.08, D / 2); d < D - 0.05; d += 0.03) for (let i = 0; i < 13; i++) {
    const lat = (i & 1 ? 1 : -1) * ((i + 1) >> 1) * 0.04, x = x0 + ux * d - uz * lat, z = z0 + uz * d + ux * lat; if (ell(x, z) > 0.75) continue;
    const c = Math.hypot(x - x0, z - z0) + Math.hypot(b.x - x, b.z - z) - D + 4 * (Math.max(0, d - e - 0.07) + Math.max(0, a - d)) + Math.abs(d - d0) * 0.3; if (best && c >= best.c) continue;
    const w = hit(x0, z0, x, z), k = c + 30 * Math.max(w, hit(x, z, b.x, b.z)); if (!best || k < best.c) best = { c: k, x, z, w };
  }
  return best;
}
const LET = 0.78;                                    // 미는 손은 이만큼 왔을 때(시간) 놓는다: 다 서기 직전이라 버튼은 한 뼘만 더 간다
async function slideButton(b, tk, off, seat) {       // off = 딜러 손이 버튼에서 떨어지면 부른다(그동안 덱을 집는다)
  const x0 = button.position.x, z0 = button.position.z, D = Math.hypot(b.x - x0, b.z - z0);
  if (D < 0.01) { buttonSnap(b); return; }
  const id = ++buttonMove, on = () => id === buttonMove, ux = (b.x - x0) / D, uz = (b.z - z0) / D, A = window.Actors, sit = k => k >= 0 && seen.find(q => q.seat === k && !q.out);
  P3D.killTweens(button);
  /* 미는 손: 딜러는 몸을 더 일으키지 않고 닿는 데까지. 거기가 너무 가까우면 버튼 앞 사람이 민다(그동안 딜러는 덱을 집는다) */
  let h = null, e = 0, give = null, take = null;
  for (const k of deckIn === 'hand' ? [WH] : ['L', 'R']) {
    const w = Math.max(roomOf(k), Math.abs(x0) + 0.01), ok = d => { const x = x0 + ux * d, z = z0 + uz * d; return tipOK(k, x, z) && z < 0.1 && x * HX[k] > -0.22 && Math.abs(x) < w; };
    let d = -0.02; while (d < D && ok(Math.min(D, d + 0.02))) d = Math.min(D, d + 0.02);
    if (d > Math.max(0, e - ((x0 + b.x) * HX[k] > 0 ? 0.04 : -0.04))) { e = d; h = k; }      // 비슷하게 닿으면 버튼 길이 놓인 쪽 손으로(덱 손이 몸 앞을 가로질러 밀고 급히 돌아오지 않게)
  }
  const at = buttonOf >= 0 && buttonOf < seats.length ? buttonOf : seats.findIndex(s => Math.hypot(s.button.x - x0, s.button.z - z0) < 0.04), own = sit(at), to = seat !== at && sit(seat);
  let by = own;
  if (A && A.buttonArm && (!h || e < Math.min(0.3, D * 0.45))) {
    const arm = q => { const g = A.buttonArm(q, x0, z0, b.x, b.z); return g && g.a < 0.01 && g.e > e ? g : null; };
    if (own) give = arm(own); else if (at >= 0) for (const q of seen) if (!q.out && q !== to) { const g = arm(q); if (g && (!give || g.e > give.e)) { give = g; by = q; } }      // 버튼 임자가 자리를 비웠다: 옆 사람이 대신 민다
    if (give) { h = null; e = give.e; }
  }
  const hit = chipWay(x0, z0, b); let whole = e > D - 0.01 && (!!h || D < 0.34);
  if ((!whole || hit(x0, z0, b.x, b.z) > 0.004) && to && A && A.buttonArm) { take = A.buttonArm(to, x0, z0, b.x, b.z, true); if (take) whole = false; }
  const m = take && handOver(x0, z0, b, e, take.a, h ? e + 0.06 : D * 0.5, hit);
  /* 밀고 갈 길을 칩이 막고 있으면 받을 사람이 와서 집어, 칩 위로 들어 간다 */
  if (m && m.w > 0.004 && take.a < 0.02) {
    if (off) off(); fig.lookAt(button.position); const T = clamp(260 + 480 * D, 300, 560), up = await A.takeButton(to, { x: x0, z: z0 }, b, T, take.hand, sleep(400)); if (!on()) return;
    Sfx.play('button', { pos: button.position, vol: 0.5 }); await animate(T, (_, u) => { if (!on()) return; const k = mj(u); button.position.set(lerp(x0, b.x, k), TOP + Chips.BUTTON_H / 2 + up * Math.sin(PI * k), lerp(z0, b.z, k)); }, { ease: lin }); if (on()) buttonSnap(b); return;
  }
  const M = m || b, L1 = Math.hypot(M.x - x0, M.z - z0), v = new V3((M.x - x0) / L1, 0, (M.z - z0) / L1), S = whole ? L1 : clamp(Math.min(e, L1 - 0.045), 0.04, L1);
  /* S 만큼 밀고(T1), uR 에 놓아 sR 부터 gap 을 미끄러져(tG) M 에 서면, 받는 손이 짚어 b 까지 끈다(T3) */
  const T1 = h ? HS(clamp(230 + 340 * S, 280, 520)) : clamp(240 + 420 * S, 260, 480), uR = whole ? 1 : LET, sR = S * mj(uR), gap = L1 - sR, tG = whole ? 0 : clamp(2 * gap * T1 / (S * 30 * uR * uR * (1 - uR) * (1 - uR)), 60, 650), L3 = m ? Math.hypot(b.x - M.x, b.z - M.z) : 0, T3 = clamp(240 + 420 * L3, 260, 480);
  const put = (x, z) => { if (on()) { button.position.x = x; button.position.z = z; } }, from = (x, z, X, Z, ms, f) => animate(ms, (_, u) => { const k = f(u); put(lerp(x, X, k), lerp(z, Z, k)); }, { ease: lin });
  const slow = u => 2 * u - u * u, glideOn = () => from(button.position.x, button.position.z, M.x, M.z, tG, slow);
  const catchIt = () => { if (!m) return null; const ready = sleep(T1 * uR + tG - 70); return sleep(Math.max(0, T1 * uR + tG - 430)).then(() => A.takeButton(to, M, b, T3, take.hand, ready)); };
  const last = async got => {                        // 받은 손이 집어다 놓는다
    if (m) { const up = await got; if (!on()) return; await (up ? from(M.x, M.z, b.x, b.z, T3, u => { button.position.y = TOP + Chips.BUTTON_H / 2 + up * Math.sin(PI * mj(u)); return mj(u); }) : from(button.position.x, button.position.z, b.x, b.z, Math.min(700, 300 + 300 * L3), slow)); }
    if (on()) buttonSnap(b);
  };
  const noise = () => { Sfx.play('button', { pos: button.position, vol: 0.6 }); Sfx.play('cardSlide', { pos: b, ms: 400, vol: 0.3 }); };
  if (give) {
    if (off) off();
    if (await A.passButton(by, button.position, v, S, T1, give.hand)) {
      if (!on()) return;
      noise(); const got = catchIt();
      await from(x0, z0, x0 + v.x * S, z0 + v.z * S, T1 * uR, u => mj(u * uR)); if (!whole) await glideOn();
      return last(got);
    }
    if (!on()) return;
  }
  const TIP = { grip: 'flat', pitch: TIP_PITCH, lift: 0.04 }, y = Chips.BUTTON_H + 0.003;
  if (h && roomOf(h) < 0.45 && x0 * HX[h] > roomOf(h)) {      // 옆자리 사람의 칩 앞에 놓인 버튼: 팔뚝은 칩 안쪽에 두고 손을 옆으로 돌려 짚는다
    fwdEst(h, x0, z0, v2); const a = Math.atan2(v2.x, v2.z), c = a + clamp(wrapPi(HX[h] * 1.32 - a), -0.9, 0.9);
    TIP.dir = new V3(Math.sin(c), 0, Math.cos(c));
  }
  fig.lookAt(button.position);
  const cross = h && (x0 + v.x * S) * HX[h] < 0.06;  // 몸 가운데를 넘어 밀 때는 쉬는 손을 비켜 둔다
  if (cross) fig.reach(other(h), v3.set(HX[other(h)] * (x0 * HX[h] < -0.05 ? 0.33 : 0.21), TOP, -0.37), 260, { grip: 'relaxed', lift: 0.02 }); else if (h) restH(other(h), 300);
  if (!h || !await touchTip(h, x0, z0, A_TIP, y, clamp(220 + 220 * D, 260, 340), TIP)) {   // 아무 손도 닿지 않는다: 예전처럼 미끄러뜨린다
    await from(x0, z0, b.x, b.z, Math.min(700, 300 + 300 * D), u => 1 - Math.pow(1 - u, 2.6));
    if (on()) buttonSnap(b);
    if (h) unbrace(h);
    return;
  }
  if (!on()) return;
  noise(); fig.lookAt(M);
  let held = true, glided = null, got = null;
  const free = () => { if (!held) return; held = false; using[h]--; unbrace(h); restH(h, 400); if (off) off(); };
  using[h]++;
  try {
    const f = stick(button, h, { a: A_TIP, yFix: TOP + Chips.BUTTON_H / 2 }), fw = new V3(), G = new V3(); got = catchIt();
    await animate(T1, (_, u) => {
      if (!on()) return;
      const s = S * mj(u); fwdNow(h, fw); fig.reach(h, G.set(x0 + v.x * s - fw.x * A_TIP - f.ox, TOP + y, z0 + v.z * s - fw.z * A_TIP - f.oz), 0, { lift: 0, pitch: TIP_PITCH, dir: TIP.dir });
      if (!glided && !whole && u >= uR) { unfollow(button); glided = glideOn(); }
    }, { ease: lin });
  } finally { unfollow(button); free(); }
  await glided;
  return last(got);
}

/* ═════════════ 칩 ═════════════ */
/* 손 h 가 베팅 더미들(list: 먼 것부터)을 한 번에 긁어 팟 옆에 붙인다. 손은 맨 먼 더미 위에 얹히고, 그 더미가 앞의 더미를 밀고 간다.
 * over = 깔린 보드를 건너야 하는 더미(내 자리): 쥐어 들고 넘어온다 */
/* 팟이 (ux, uz) 쪽으로 얼마나 나와 있나(폭 w 안에서) */
function potEdge(ux, uz, w) {
  let e = 0; const o = potGroup.position;
  for (const c of Chips.columnsOf(potGroup)) { const x = c.x - o.x, z = c.z - o.z; if (Math.abs(x * uz - z * ux) < w + 0.02) e = Math.max(e, x * ux + z * uz + 0.0195); }
  return e;
}
/* 두 손이 팟 앞에서 엇갈리지 않게: 한 손이 끌어다 붙이는 동안 다른 손은 제 더미에 얹은 채 기다렸다가 끌어온다 */
let pulling = null, parked = null, raked = false;    // parked: 끌어온 칩이 팟에 앉는 동안 그 위에 얹혀 있는 손. raked: 방금 칩을 걷었다(곧이어 카드를 깔면 두드리지 않고 덱으로 간다)
async function rake(h, list, st, over, gate, near) {   // list: 걷을 더미들(joinBets 가 만든 것, 먼 것부터). gate: 다른 손과 번갈아 나가는 문. near(): 나서지 못하고 있던 사이 팟 곁에 놓인 더미들
  const pot = spots.pot, unit = e => { const g = e.g; return { g, x: e.x, z: e.z, r: Chips.footprint(g), top: Chips.topOf(g, v3).y - TOP, home: (g.userData.home0 || g.position).clone(), amt: g.userData.amount || 0 }; }, P = list.map(unit);
  const a0 = P[0], lax = list.some(e => e.lax);
  using[h]++; fig.lookAt(v3.set(a0.x, TOP, a0.z));     // 걷는 쪽을 본다
  for (const t of [50, 200]) sleep(t).then(() => { if (using[h] && aim[h]) overPile(h, a0.x, a0.z); });      // 방금 끌어온 칩이 팟에 앉은 뒤에 한 번 더 본다: 그 위로 팔뚝을 넘긴다
  try {
    const G = new V3(a0.x, TOP + a0.top + 0.003, a0.z), d0 = hdist(h, G), A = 0.06;
    if (over) await touch(h, G, clamp(260 + 380 * d0, 300, 480), { grip: 'hold', lift: 0.045 }, lax, gate);
    else await touchTip(h, G.x, G.z, A, a0.top + 0.002, clamp(260 + 380 * d0, 300, 480), { grip: 'flat', pitch: TIP_PITCH, lift: 0.045 }, lax, gate);   // 손가락을 더미 위에 얹어 끌어온다
    for (const e of near()) { list.push(e); P.push(unit(e)); }
    await upTo(Promise.all(list.map(e => e.push)), 5000);          // 주인이 밀어 주던 더미는 거의 다 와 있다
    st.got[h] = true;
    if (over) {
      stick(a0.g, h, { pile: true, minY: TOP });
      const dx = a0.g.position.x - pot.x, dz = a0.g.position.z - pot.z, d = Math.hypot(dx, dz) || 1, R = potEdge(dx / d, dz / d, a0.r) + a0.r * 0.8;
      G.set(pot.x + dx / d * R, TOP + a0.top + 0.003, pot.z + dz / d * R);
      await fig.reach(h, G, HS(clamp(250 + 320 * d, 290, 400)), { grip: 'hold', lift: 0.06 }); await settleHand(h, G);
    } else {
      /* 기준 더미(맨 먼 것)가 가는 길: 다음 더미에 닿는 점들을 거쳐, 맨 앞 더미가 팟 가장자리에 닿는 데까지 */
      const pts = [{ x: a0.g.position.x, z: a0.g.position.z }], joins = [], lead = P[P.length - 1];
      let train = 0, px = pts[0].x, pz = pts[0].z;
      for (let i = 1; i < P.length; i++) {
        const q = P[i].g.position, ux = q.x - px, uz = q.z - pz, l = Math.hypot(ux, uz) || 1;
        train += (P[i - 1].r + P[i].r) * 0.85;
        px = q.x - ux / l * Math.min(train, l * 0.9); pz = q.z - uz / l * Math.min(train, l * 0.9);
        pts.push({ x: px, z: pz }); joins.push(P[i]);
      }
      const ux = pot.x - px, uz = pot.z - pz, l = Math.hypot(ux, uz) || 1, stop = Math.min(l * 0.95, Math.max(Math.abs(ux) > 0.12 ? 0.085 : 0, potEdge(-ux / l, -uz / l, lead.r) + lead.r * 0.8) + train);
      pts.push({ x: pot.x - ux / l * stop, z: pot.z - uz / l * stop });
      const path = mkPath(pts);
      for (let i = 0; (pulling && pulling !== h || parked === other(h) && !sideOf(a0.x)) && i < 60; i++) await sleep(20);      // 팟 바로 앞(내 자리)에서 끌어오는 길은 짧다: 팟에 얹힌 다른 손이 떨어질 때까지 기다린다(손끝이 엇갈린다)
      pulling = h;
      stick(a0.g, h, { a: A, pile: true, yFix: a0.g.position.y, flow: true });
      let j = 0;
      Sfx.play('chipPush', { pos: a0.g.position, ms: clamp(230 + 340 * path.len, 280, 500) * 0.9, vol: 0.45 });
      await haul(h, [a0.g], path, { soft: true, snap: true, msOf: L => clamp(215 + 320 * L, 260, 470), y: a0.top + 0.002, pitch: TIP_PITCH,
        onS: s => {                                  // 앞의 더미가 실제로 와 닿는 순간 다음 더미가 붙어 밀려 간다
          if (pulling === h && s > path.len * 0.7) { pulling = null; parked = h; }      // 이 손은 거의 다 왔다: 맞은편 손이 끌기 시작해도 팟 앞에서 만나지 않는다
          while (j < joins.length) {
            const a = P[j].g.position, b = joins[j].g.position, f = follower(P[j].g), look = f ? Math.hypot(f.vx, f.vz) * 17 : 0;
            const dd = Math.hypot(a.x - b.x, a.z - b.z) || 1, sp = (P[j].r + P[j + 1].r) * 0.9;
            if (dd - look > sp) break;
            const f2 = stick(joins[j].g, h, { a: A, pile: true, yFix: b.y, flow: true });          // 앞 더미에 맞닿은 자리에서 함께 간다
            if (f) { f2.ox = f.ox + (b.x - a.x) / dd * sp; f2.oz = f.oz + (b.z - a.z) / dd * sp; }
            j++;
          }
        } });
      for (; j < joins.length; j++) stick(joins[j].g, h, { a: A, pile: true, yFix: joins[j].g.position.y, flow: true });
    }
    if (pulling === h) pulling = null; parked = h;
    const ms = HS(clamp(110 + 900 * Math.max(...P.map(q => q.r)), 140, 230));      // 팟에 닿은 칩이 기둥 사이로 들어가 앉는 동안(큰 더미는 조금 더). 손은 그때까지 덮고 있는다
    const o = other(h), q0 = braced[o] ? (o === SH && deckIn === 'hand' ? deck.getWorldPosition(new V3()) : fig.handPos(o).clone()) : null, off = q0 ? (x, z) => shy(x, z) + 8 * Math.max(0, 0.09 - Math.hypot(x - q0.x, z - q0.z)) : shy;      // 팟 곁에 짚고 있는 다른 손 밑으로는 넣지 않는다
    for (let i = P.length - 1; i >= 0; i--) {         // 팟에 닿은 더미부터 합친다: 손이 덮은 채 이미 있는 기둥 옆에 붙인다
      const q = P[i]; unfollow(q.g);
      st.acc += q.amt;
      const job = Chips.sweep(q.g, potGroup, st.acc, ms, { shy: off });
      if (job.shift && !i) { v3.copy(fig.handPos(h)); const x0 = v3.x * HX[h], x1 = x0 + job.shift.x * HX[h]; v3.x = HX[h] * (x1 < 0.085 ? Math.min(x0, 0.085) : x1); v3.z += job.shift.z; fig.reach(h, v3.clone(), ms, { lift: 0 }); }     // 손이 끝까지 밀어 붙인다
      Sfx.play('chipStack', { pos: pot, vol: i === P.length - 1 ? 0.72 : 0.45, n: clamp(Chips.count(potGroup) >> 1, 4, 14) });      // 부딪히는 '탁'은 걷은 칩이 많을수록 길게
      q.g.position.copy(q.home); delete q.g.userData.home0; q.g.updateMatrixWorld();          // 칩은 이미 더미를 떠났다: 빈 베팅 자리를 제자리로
    }
    sleep(ms - 90).then(() => { if (parked === h) parked = null; });
    await sleep(ms);
  } finally { st.got[h] = false; if (pulling === h) pulling = null; if (parked === h) parked = null; using[h]--; unbrace(h); for (const q of P) unfollow(q.g); }
}
/* ── 베팅 걷기 ──
 * 마지막 사람이 정하는 순간 라운드는 끝난 것이다: 그 사람이 칩을 내는(패를 미는) 동안 딜러는 먼저 낸 베팅부터 걷기 시작하고(beginCollect),
 * game.js 가 collectBets 를 부르면 남은 더미가 이어서 들어온다. 덱 손은 제 몫이 끝나는 대로 덱을 집어 번 카드를 낼 채비를 한다.
 *   betJob = { st 팟에 모인 만큼, side 손마다 제 쪽 더미, mid 가운데(내 자리) 더미, all 모두, due 아직 칩을 만지는 중인 사람들, lax 그 사람들(손이 물러나기를 기다리지 않는다), end 더 올 것이 없다, out 지금 나가는 손, load 나가려는 손에 남은 일, go 걷으러 나섰지만 아직 닿지 않은 손, fin 제 몫을 다 걷은 손,
 *            on 손을 넘겨받아 걷는 중, first 라운드가 닫히기 전에 접은 패들(이것부터 걷고 시작한다) } */
let betJob = null;
const ring = g => { const l = g.bells; g.bells = []; for (const f of l) f(); };
const shut = g => { g.due = []; g.end = true; ring(g); return g.job; };
const sideOf = x => x > 0.25 ? handSide(1) : x < -0.25 ? handSide(-1) : null, handAt = x => sideOf(x) || WH;
const pastBoard = z => !!boardRef && boardRef.length > 0 && z > spots.board(0).z + CH / 2 - 0.01;      // 깔린 보드 너머(내 자리): 쥐어 들고 넘어온다
/* 더미들을 걷을 목록에 넣는다. 앉은 채 손이 닿지 않는 베팅은 손님이 팟 쪽으로 밀어 준다: 다 와 갈 즈음 딜러 손이 나선다 */
function joinBets(g, players) {
  for (const p of players) {
    const b = p.betGroup; if (!(b.userData.amount > 0) || g.all.some(e => e.p === p && !e.done)) continue;
    const e = { p, g: b, x: b.position.x, z: b.position.z, ripe: false, push: null, lax: g.lax.includes(p), done: false }; g.all.push(e);
    (g.side[sideOf(e.x)] || g.mid).push(e); bring(g, e).catch(err => { console.error(err); e.ripe = true; ring(g); });
  }
  ring(g);
}
async function bring(g, e) {
  const b = e.g, pot = spots.pot, x0 = e.x, z0 = e.z, h = handAt(x0);
  for (let i = 0; i < 25 && (Chips.busy(b) || !(Chips.footprint(b) > 0)); i++) await sleep(20);      // 막 낸 칩이 내려앉을 때까지
  if (!tipOK(h, x0, z0)) {
    const L = Math.hypot(x0 - pot.x, z0 - pot.z), kMax = Math.max(0, 1 - (Chips.footprint(potGroup) + Chips.footprint(b) + 0.03) / L);
    let k = 0.05; while (k < kMax && !tipOK(h, lerp(x0, pot.x, k), lerp(z0, pot.z, k))) k += 0.05;
    k = Math.min(k, kMax);
    if (k > 0) {
      if (!b.userData.home0) b.userData.home0 = b.position.clone();
      e.x = lerp(x0, pot.x, k); e.z = lerp(z0, pot.z, k); e.lax = true; const D = Math.hypot(e.x - x0, e.z - z0); let on = true;
      e.push = (window.Actors && Actors.slideBet && Actors.slideBet(e.p, e.x, e.z) || tween(b, { x: e.x, z: e.z }, HS(300))).catch(() => {}).then(() => { on = false; });
      await until(() => !on || Math.hypot(b.position.x - x0, b.position.z - z0) >= D * 0.06, 4000);      // 딜러 손이 가는 데 반 초쯤 걸린다: 밀리기 시작할 때 나서면 더미가 서고 손님 손이 물러나는 때에 닿는다
    }
  }
  e.ripe = true; ring(g);
}
const duesOn = (g, h) => g.due.some(p => sideOf(p.betGroup.position.x) === h), dueMid = g => g.due.some(p => !sideOf(p.betGroup.position.x));
/* 손 h 가 다음에 걷을 것: 제 쪽 더미들은 한 번에(그쪽에서 아직 칩을 내는 중이면 기다렸다가 함께 — 두 번 다녀오는 것보다 빠르고 그 팔과 부딪히지도 않는다).
 * 가운데 더미는 작업 손이, 제 쪽 것이 아직 준비되지 않은 동안에. 그 가운데 팟 바로 옆에 놓인 것(by)은 그쪽에서 끌어오는 손이 오는 길에 함께 쓸어 온다:
 * 다른 손이 가운데를 넘어와 집으면 두 손이 팟 앞에서 포개진다 */
const farOff = e => Math.hypot(e.x - spots.pot.x, e.z - spots.pot.z), farFirst = l => l.sort((a, b) => farOff(b) - farOff(a)), by = (e, h) => e.x * HX[h] > 0.08 && e.z < 0 && !pastBoard(e.z);
function nearPot(g, h) { const l = []; for (let i = g.mid.length - 1; i >= 0; i--) if (g.mid[i].ripe && by(g.mid[i], h)) l.push(...g.mid.splice(i, 1)); return farFirst(l); }
function nextPile(g, h) {
  const l = g.side[h], coming = h => g.side[h].length > 0 || g.go[h] || duesOn(g, h);
  if (l.length && l.every(e => e.ripe) && !duesOn(g, h)) { g.side[h] = []; return { list: farFirst(l).concat(nearPot(g, h)), over: false }; }
  const i = midOK(g, h) ? g.mid.findIndex(e => e.ripe && !['L', 'R'].some(k => by(e, k) && coming(k))) : -1; if (i < 0) return null;
  const e = g.mid.splice(i, 1)[0]; return { list: [e], over: pastBoard(e.z) };
}
/* 가운데 더미는 작업 손의 일이다. 여럿이거나, 작업 손이 제 쪽 더미에 이어 접은 패까지 걷어야 하면 덱 손이 거든다 */
const midOK = (g, h) => h === WH || g.mid.length > 1 || !!g.fold && !foldOn(g) && (g.go[WH] || g.st.got[WH] || g.side[WH].length > 0 || duesOn(g, WH));
/* 마지막에 접은 패를 덱 손으로 걷어야 하나(그러면 덱은 그때까지 내려 둔다) */
function foldOn(g) { if (!g.fold || !window.Actors) return false; const q = mq.find(e => !e.done) || Actors.foldPose(g.fold.seat, 0); return !tipOK(WH, q.x, q.z); }
async function handLoop(g, h) {
  const o = other(h), more = () => g.side[h].length > 0 || g.mid.length > 0 && midOK(g, h) || duesOn(g, h) || h === WH && dueMid(g);
  /* 두 손이 함께 양 끝으로 뻗으면 테이블에 엎드리게 된다: 한 손이 베팅에 거의 닿을 때 다른 손이 나간다. 갈 일이 많이 남은 손이 먼저(덱 손은 덱을 도로 집을 틈까지 친다) */
  const work = h => (g.side[h].length || duesOn(g, h) ? 1 : 0) + (h === WH ? g.mid.length + (dueMid(g) ? 1 : 0) : 0.4);
  const gate = async ms => {
    for (let i = 0, n = 0; i < 60; i++) {
      const q = g.load[o] || (g.side[o].length && !duesOn(g, o) ? work(o) : 0);
      if (g.out ? g.out === h : !(q > g.load[h] && n++ < (g.load[o] ? 4 : 16))) break;      // 이미 나서려다 그쪽 사람 팔에 막혀 있으면 오래 양보하지 않는다
      await sleep(15);
    }
    g.load[h] = 0; g.out = h; sleep(ms * 0.75).then(() => { if (g.out === h) g.out = null; });
  };
  let away = false;                                  // away: 쉬는 자리로 거둔 채 기다리는 중
  for (;;) {
    if (h === SH && more()) await stubDrop(HS(90));
    const w = work(h), s = nextPile(g, h);
    if (s) {
      away = false; g.load[h] = w; g.go[h] = true; ring(g);
      const near = () => { g.go[h] = false; soon[h] = soon[h].filter(q => g.due.some(p => p.betGroup === q.cards[0])); const l = s.over ? [] : nearPot(g, h); ring(g); return l; };      // 손이 닿았다: 길은 더 비켜 있지 않아도 된다
      try { await rake(h, s.list, g.st, s.over, gate, near); } finally { g.load[h] = 0; g.go[h] = false; if (g.out === h) g.out = null; for (const e of s.list) e.done = true; ring(g); }
      continue;
    }
    const m = more(); if (!m && h === SH && deckIn !== 'hand' && moreCards() && !foldOn(g)) stubUp();      // 덱 손은 제 몫이 끝나는 대로 덱을 다시 쥔다
    else if (!m && g.end && h === WH && foldOn(g) && stepAside(true)) away = true;      // 접은 패는 덱 손이 걷는다: 먹 더미 앞을 비워 준다
    else if (!away && (h === WH || deckIn !== 'hand')) { away = true; restH(h, 380); }
    if (!m && g.end) { g.fin[h] = true; ring(g); return; }
    await Promise.race([new Promise(r => g.bells.push(r)), sleep(400)]);
  }
}
/* 곧 팔이 지나갈 길을 옆 사람들에게 미리 알린다: 거기서 칩을 만지려던 손이 비켜 있게(crosses) */
function heads(ps) { soon.L = []; soon.R = []; for (const p of ps) { const h = sideOf(p.betGroup.position.x); if (h) soon[h].push({ cards: [p.betGroup] }); } }
function openJob(due, fold) {
  const g = betJob = { st: { acc: potGroup.userData.amount || 0, got: { L: false, R: false } }, go: { L: false, R: false }, fin: { L: false, R: false }, side: { L: [], R: [] }, mid: [], all: [], due, lax: due.slice(), fold, end: !due.length, out: null, load: { L: 0, R: 0 }, bells: [], job: null, on: false, first: mq.slice() };
  g.begin = async players => {
    g.on = true; busy++; actH.L++; actH.R++;
    try {
      joinBets(g, players); await Promise.all([handLoop(g, 'L'), handLoop(g, 'R')]);
    } finally {
      for (const e of g.all) if (e.g.userData.home0) { e.g.position.copy(e.g.userData.home0); delete e.g.userData.home0; e.g.updateMatrixWorld(); }      // 중간에 끊겨도 베팅 자리는 제자리로
      busy--; actH.L--; actH.R--; soon.L = soon.R = []; if (betJob === g) betJob = null;
    }
  };
  return g;
}
/* 아무도 받지 않아 곧 돌려받을 베팅이 있는 사람(그 베팅은 제 손으로 가져간 뒤에 걷는다) */
function owed(ps) { let a = null, b = 0; for (const p of ps) if (!a || p.total > a.total) { if (a) b = Math.max(b, a.total); a = p; } else b = Math.max(b, p.total); return a && b > 0 && a.total > b && !a.folded ? a : null; }
/* 마지막 사람이 정했다: 그 사람 것만 빼고 먼저 걷기 시작한다 */
function beginCollect(p, r) {
  const H = window.Game && Game.hand; if (!H || H.toAct >= 0 || betJob || plain() || H.live().length < 2) return;
  if (H.board.length >= 5 ? H.live().some(q => q.allIn) : H.canAct().length <= 1) return;      // 올인 쇼다운으로 간다: 다투는 칩은 걷지 않는다(game.js 의 collect 가 접은 사람 것만 걷게 한다)
  if (p.isHuman && seats[p.seat].stack.z < -0.25) return;      // 딜러 바로 옆에 앉은 내가 칩을 내는(패를 미는) 동안에는 기다린다: 눈앞에서 두 팔이 포개진다
  const back = owed(seen), due = []; if (r.type === 'call' || r.type === 'raise') due.push(p); if (back && back !== due[0]) due.push(back);
  const l = seen.filter(q => q.bet > 0 && !due.includes(q) && q.betGroup.userData.amount > 0); if (!l.length) return;
  const g = openJob(due, r.type === 'fold' ? p : null); heads(l.concat(due.filter(q => q !== back)));      // 돌려받는 사람은 제 칩에서 비키지 않아도 된다
  g.job = (async () => {
    await sleep(140);                                // 콜 소리를 듣고 손이 나가기까지
    hurry++; try { await until(() => !trail && !g.first.some(e => mq.includes(e)), 9000); } finally { hurry--; }      // 걷던 먹 카드는 마저 걷고 나서(한 손이 몸 앞에서 일하는데 다른 손이 멀리 뻗으면 팔꿈치가 꺾인다)
    await g.begin(l);
  })().catch(e => { console.error(e); if (betJob === g) betJob = null; });
}
/* 딜러 바로 옆에 앉은 내 팔이 아직 나와 있으면 거둘 때까지 잠깐 기다린다: 몸을 숙이며 벌어지는 딜러 팔꿈치와 내 팔이 눈앞에서 포개진다 */
async function myArm() {
  const me = seen.find(p => p.isHuman && !p.out), s = me && seats[me.seat]; if (!s || s.stack.z > -0.25 || !window.Actors || !Actors.handIn) return;
  const h = handSide(s.stack.x > 0 ? 1 : -1); for (let i = 0; i < 25 && Actors.handIn((x, z) => wayArm(h, HX[h] * 0.18, -0.27, x, z), WAY, true); i++) await sleep(25);
}
async function collectFull(bettors, tk) {
  let g = betJob;
  if (!g) { await myArm(); await handsFree(); g = openJob([], null); g.job = g.begin(bettors); }
  else { joinBets(g, bettors); shut(g); }
  await g.job;
  if (muckQ) { hurry++; try { await until(() => !muckQ, 9000); } finally { hurry--; } }      // 마지막에 접은 패까지 걷고 나서 다음 카드를 깐다
  raked = true;
  if (tk === job) { Sfx.play('chipStack', { pos: spots.pot, vol: 0.35, n: 4 }); relook(); }
}
/* 팟(또는 갈라 낸 몫) 더미를 승자 앞까지 밀어 가서 그 사람 칩에 합친다. 손은 더미 뒤쪽에 얹혀 밀고, 팔이 다 뻗으면 놓는다 */
const ell = (x, z) => (x / P3D.TA) * (x / P3D.TA) + (z / P3D.TB) * (z / P3D.TB);
/* 두 장이면 양손을 한 장씩 동시에 얹어 한 번에 당기고, 한 장이면 가까운 손 하나로 당긴다 */
async function pullFull(boardCards, idx) {
  const cs = idx.map(i => boardCards[i]).sort((p, q) => p.position.x - q.position.x), z = cs[0].position.z;
  fig.lookAt(spots.board(2));
  const free = handSide(-1), jobs = [];              // 화면 왼쪽(−x)에 있는 손
  if (cs.length > 1) jobs.push([free, cs[0]], [other(free), cs[1]]);
  else jobs.push([tipOK(WH, cs[0].position.x, z) ? WH : SH, cs[0]]);
  for (let k = 2; k < cs.length; k++) jobs[1].push(cs[k]);
  for (const [h] of jobs) using[h]++;
  try {
    if (jobs.some(j => j[0] === SH)) await stubDrop(90);
    const TT = { grip: 'pick', lift: 0.05, pitch: overTall() };      // 엄지와 검지로 가까운 변을 집어 당긴다
    const ok = await Promise.all(jobs.map(([h, c]) => touchTip(h, c.position.x, z - nip(c), 0, NIP_Y, 270, TT)));
    Sfx.play('cardSlide', { pos: cs[0].position, ms: 240, vol: 0.4 });
    await Promise.all(jobs.map(([h, ...list], n) => {
      if (!ok[n]) return Promise.all(list.map(c => tween(c, { z: z - PULL }, 300)));
      list.forEach(c => stick(c, h, { a: 0, yFix: c.position.y }));
      const c0 = list[0].position;
      return haul(h, list, mkPath([{ x: c0.x, z: c0.z }, { x: c0.x, z: c0.z - PULL }]), { msOf: () => 320, y: NIP_Y, pitch: TT.pitch }).then(() => list.forEach(unfollow));
    }));
  } finally { for (const [h] of jobs) { using[h]--; unbrace(h); restH(h, 320); } }
}
const IN = { x: 0, z: 1 };
/* 밀어 준 더미(반지름 rg)가 멈출 곳(b = 손이 더미 가운데에서 얼마나 뒤에 얹히나, F = pushField: 멀리 돌아가야 하는 데보다 가까운 데) → { x, z, gap 가장 가까운 것과의 틈(음수 = 겹침) } */
function landing(g, p, rg, F, b, side) {
  const s = p.stackGroup.position, D = Math.hypot(s.x - g.position.x, s.z - g.position.z) || 1;
  /* 멈출 곳: 그 사람 칩에서 한 뼘 앞(거기서부터는 딴 사람이 제 손으로 쓸어 간다). 깔린 카드·남의 칩·버튼·보드를 밟지 않고, 그 사람 손이 넉넉히 닿는 데로 고른다.
   * 빈 데가 없으면 가장 덜 붐비는 데 */
  const tight = seats.length > 5, R = Math.min(D, Chips.footprint(p.stackGroup) + rg + (tight ? 0.014 : 0.03)), e = seats[p.seat], af = Math.atan2(-e.normal.z, -e.normal.x), a0 = tight ? af : af + clamp(wrapPi(Math.atan2(g.position.z - s.z, g.position.x - s.x) - af), -0.35, 0.35);      // 그 사람이 보기에 제 칩 바로 앞(카드 앞에 놓으면 왼팔이 옆 사람 칩 위로 돌아와야 한다)
  groundObstacles(g, p.stackGroup, rg + 0.01);
  if (p.isHuman && !p.tabled && !p.folded) for (const k of [0, 1]) {      // 나는 이긴 뒤에도 패를 깔 수 있다: 깐 패가 놓일 자리는 비워 둔다(딴 칩 위에 카드가 얹혔다)
    const c = P3D.showPose(p.seat, k), m = c.s; obs.push({ x: c.x, z: c.z, r: 0.063 * m, h: 1, hw: Cards.W / 2 * m + 0.008, hh: Cards.H / 2 * m + 0.008, c: Math.cos(c.ry), s: Math.sin(c.ry) });
  }
  if (button && button.visible) obs.push({ x: button.position.x, z: button.position.z, r: 0.024, h: 1 });
  if (p.isHuman) { for (const m of burned) if (m && !m.userData.disposed) addCard(m); obs.push({ x: spots.deck.x, z: spots.deck.z, r: 0.05, h: 1 }); }
  /* 상대가 딴 칩: 패를 걷어 비어 있어도 남의 카드 자리와 칩 자리는 그 사람 것이다(9인은 옆 사람 카드 자리가 제 칩 바로 앞이다): 거기에 멎으면 다음 판 카드가 칩 위로 온다. 내 팔은 몸을 숙이지 못해 다른 데로 옮기면 닿지 않는다 */
  if (!p.isHuman) for (const q of seen) if (q !== p && !q.out) { const t = seats[q.seat], c = Math.cos(t.cardH), n = Math.sin(t.cardH); obs.push({ x: t.cards.x, z: t.cards.z, r: 0.063, h: 1, hw: 0.05, hh: 0.038, c, s: n }); if (!Chips.count(q.stackGroup)) obs.push({ x: t.stack.x, z: t.stack.z, r: 0.055, h: 1 }); }
  for (const q of seen) if (q !== p && !q.out && q.figure) for (const k of ['L', 'R']) { q.figure.wrist(k, v3); const n = seats[q.seat].normal; obs.push({ x: v3.x - n.x * 0.06, z: v3.z - n.z * 0.06, r: 0.075, h: 1 }); }      // 옆 사람의 쉬는 손
  let tx = s.x + Math.cos(a0) * R, tz = s.z + Math.sin(a0) * R, best = -1e9, room = 0;
  const wide = p.isHuman && innerWidth < innerHeight ? 0.19 : 0.27;                                          // 세로 화면에서는 이보다 옆이면 내 눈에 안 보인다
  /* 그 사람 카드 자리보다 남의 카드 자리에 가까운 데(남의 앞)로는 넘어가지 않는다. 9인 상대는 제 앞에 깐 패 너머로 조금 더 멀리 받는다(far1: 몸을 숙여 닿는다. 나는 못 닿는다) */
  const far1 = tight && !p.isHuman, most = p.isHuman ? tight ? 0.54 : 0.53 : 0.5;      // most = 그 사람 앞으로 더미 끝이 나갈 수 있는 데
  const turf = (x, z) => { const d0 = Math.min(Math.hypot(x - e.cards.x, z - e.cards.z), p.isHuman ? Math.hypot(x - s.x, z - s.z) : 9); let m = p.isHuman ? Math.max(0, d0 - Math.hypot(x - spots.pot.x, z - spots.deck.z)) : 0; for (const q of seen) if (q !== p && !q.out) { const t = seats[q.seat].cards; m = Math.max(m, d0 - Math.hypot(x - t.x, z - t.z)); } return m; };      // 내 것은 딜러 바로 앞(덱과 걷은 카드 자리)에도 놓지 않는다
  const BP = !tight && button && button.visible ? button.position : null, past = (x, z) => { if (!BP) return 0; const dx = s.x - x, dz = s.z - z, t = clamp(((BP.x - x) * dx + (BP.z - z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.max(0, rg * 0.8 + 0.024 - Math.hypot(x + dx * t - BP.x, z + dz * t - BP.z)); };      // 5인은 그대로 쓸어 온다: 그 길에 딜러 버튼이 없는 데로
  /* 기둥이 하나도 나무 테두리에 걸치지 않고 남는 틈(음수 = 걸친 만큼). 테이블이 타원이라 옆으로 벗어날수록 레일이 가깝다. 떼어 줄 몫은 어떤 모양일지 모르니 둥근 더미로 본다 */
  const own1 = p.isHuman ? Chips.columnsOf(p.stackGroup) : null;      // 나: 내 칩에는 동그라미 어림이 아니라 기둥마다 잰다(카드 앞, 칩 바로 옆의 빈 데도 쓴다)
  const cols = slim ? null : (g === potGroup && tightAt || Chips.columnsOf(g)).map(c => [c.x - g.position.x, c.z - g.position.z]);
  const wood = (x, z) => { if (!cols) return Chips.R + 0.009 - rg - Chips.offFelt(x, z); let m = -9; for (const c of cols) m = Math.max(m, Chips.offFelt(x + c[0], z + c[1])); return -m; };
  const test = (x, z, like) => {
    const rx = e.edge.x - x, rz = e.edge.z - z, inn = rx * e.normal.x + rz * e.normal.z, lat = Math.abs(rx * e.tan.x + rz * e.tan.z);
    const own = turf(x, z), deep = far1 ? Math.min(0.1, Math.max(0, inn + rg - 0.5)) : 0;
    let gap = Math.min(most + deep - inn - rg, inn - rg - Math.max(0.185, 0.155 + brim(g)), wood(x, z));                                         // 손이 닿는 데까지만 / 레일 위로 올라서지 않게
    if (rect.on && x > rect.a && x < rect.b && z > rect.c && z < rect.d) gap = Math.min(gap, -0.05);
    for (const o of obs) gap = Math.min(gap, gapTo(o, x, z) - rg - 0.01); if (own1) for (const c of own1) gap = Math.min(gap, Math.hypot(c.x - x, c.z - z) - rg - Chips.R - 0.004);
    F.into(x, z, IN); if (train) { const X = x - IN.x * train, Z = z - IN.z * train; if (rect.on && X > rect.a && X < rect.b && Z > rect.c && Z < rect.d) gap = Math.min(gap, -0.05); for (const o of obs) gap = Math.min(gap, gapTo(o, X, Z) - rg - 0.01); gap = Math.min(gap, wood(X, Z)); like -= Math.max(0, Math.abs((e.edge.x - X) * e.tan.x + (e.edge.z - Z) * e.tan.z) - wide) * 3; }      // 뒤 무더기가 설 자리도
    let far = 0; const sh = handSide(side); while (far < 0.6 && !canPush(sh, x - IN.x * (b + far), z - IN.z * (b + far))) far += 0.03;      // 딜러 손을 떠나 저 혼자 가야 하는 거리
    const lap = tight && !p.isHuman ? Math.max(0, rg + 0.045 - Math.hypot(x - e.cards.x, z - e.cards.z)) : 0;      // 9인 상대: 다음 판 카드를 받을 제 자리도 되도록 비워 둔다(큰 더미는 그때까지 다 못 쌓아 새 카드가 칩 위에 왔다)
    const v = Math.min(gap, 0) * 40 + like - Math.max(0, lat - wide) * 3 - (F.far(x, z) - D) * 0.25 - Math.max(0, far - 0.05) * 2 - own * 25 - deep * 12 - past(x, z) * 5 - lap * 15;
    if (v > best) { best = v; tx = x; tz = z; room = gap; }
  };
  for (const ex of [0.11, 0.09, 0.07, 0.05, 0.02, 0]) for (const da of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25, 1.6, -1.6]) if (D >= R + ex) test(s.x + Math.cos(a0 + da) * (R + ex), s.z + Math.sin(a0 + da) * (R + ex), ex * (tight ? -0.3 : 0.3) - Math.abs(da) * 0.1);      // 9인은 쓸어 올 팔 자리가 없으니 칩 더미에 바짝 붙여 준다
  /* 그 사람 앞의 다른 빈 데(깐 패 옆이나 앞). 칩에서 멀수록 덜 좋다 */
  for (let lat = -0.3; lat < 0.31; lat += 0.05) for (let inn = 0.19 + rg; inn < (far1 ? 0.6 : most - 0.01) - rg; inn += 0.03) {
    const x = e.edge.x - e.normal.x * inn + e.tan.x * lat, z = e.edge.z - e.normal.z * inn + e.tan.z * lat, d = Math.hypot(x - s.x, z - s.z);
    if (d > R || own1) test(x, z, -0.05 - Math.max(0, d - R) * 0.6);
  }
  return { x: tx, z: tz, gap: room, v: best };
}
/* 더미 g 를 그 사람 앞까지 밀고 갈 길. side = 그쪽(+1 = +x) 손으로만 */
function pushWay(g, p, only) {
  const r = girth(g), b = r * 0.6 + 0.01, tip = r + 0.05, sx = p.stackGroup.position.x; let best = null;      // b = 손이 얹히는 데, tip = 다 뻗어 손끝으로 밀 때의 손(더미 가운데에서 뒤로)
  for (const side of only ? [only] : Math.abs(seats[p.seat].edge.x) > 0.15 ? [Math.sign(sx) || 1] : [1, -1]) {      // 맞은편 사람에게는 보드의 왼쪽과 오른쪽 가운데 나은 길로
    const F = pushField(g, p.stackGroup, side), to = landing(g, p, r, F, tip + train, side); if (!best || to.v > best.v) best = { v: to.v, path: F.path(to.x, to.z), side };
  }
  return { path: best.path, side: best.side, v: best.v, b, tip, r };
}
/* 깔린 패를 밟지 않고, 멀리 돌지 않고, 손이 끝까지 따라가는 길인가 */
function easyWay({ path, r, tip, side }) {
  const q = { x: 0, z: 0 }, n = path.pts.length - 1, D = Math.hypot(path.pts[n].x - path.pts[0].x, path.pts[n].z - path.pts[0].z), h = handSide(side); if (path.len > D * 1.3 + 0.08) return false;
  groundObstacles(potGroup, null, 0); const cs = obs.filter(o => o.hw !== undefined);
  for (let s = 0; s < path.len + 0.02; s += 0.02) { path.at(s, q); if (cs.some(c => gapTo(c, q.x, q.z) < Math.max(r, Math.min(tightR, 0.15)) - 0.004)) return false; }
  const e = Math.max(0, path.len - 0.12), u = { x: 0, z: 0 }; path.at(e, q); path.at(Math.max(0, e - 0.08), u); const l = Math.hypot(q.x - u.x, q.z - u.z) || 1;
  return canPush(h, q.x - (q.x - u.x) / l * tip, q.z - (q.z - u.z) / l * tip);
}
/* 팟을 밀고 갈 길에 깔린 진 패의 주인들. 그 패만 먼저 걷고 곧게 민다(빙 돌아가면 손이 못 따라가 칩만 미끄러진다) */
function blockers(payouts, players, dead) {
  const hit = [], q = { x: 0, z: 0 }, live = m => m && !m.userData.disposed && mucked.indexOf(m) < 0; let way = null;
  const me = payouts.length === 1 && players[payouts[0].seat].isHuman ? players[payouts[0].seat] : null, POOR = -0.6;      // POOR = 놓을 자리가 남의 앞이거나 무엇을 1.5 cm 넘게 밟는다
  /* 조여도 보드 옆을 못 지나는 아주 큰 팟: 앞뒤 두 무더기로 갈라 한 줄로 민다 — 길과 자리는 반쪽 크기로 본다 */
  const long = payouts.length === 1 && giant() && !Chips.busy(potGroup), half = long ? Chips.R * 1.2 * Math.sqrt(Chips.columnsOf(potGroup).length / 2) : 0; if (long) { slim = half; train = half * 1.7; tightR = 0; }
  /* 팟이 놓이고 나면 이긴 사람이 깐 패를 내놓을 길이 막히는 자리에서는 그 패부터 걷는다: 칩을 다 쌓도록 패가 칩 밑에 남거나(나), 제 칩 사이로 패를 밀어 넣었다(남) */
  const ends = [], land = (y, r) => { y.path.at(y.path.len, q); ends.push([q.x, q.z, r]); }, stuck = p => !!window.Actors && !!Actors.canGive && !!(p.isHuman ? p.tabled : p.shown) && !p.mucked && !hit.includes(p) && !Actors.canGive(p, ends);
  if (payouts.length === 1) {
    const p = players[payouts[0].seat]; way = pushWay(potGroup, p);
    if (easyWay(way) && (!me || way.v > POOR)) {                            // 깔린 패를 비켜 손으로 다 밀 수 있으면 그대로 간다
      land(way, tightR || Chips.footprint(potGroup)); if (!long && stuck(p)) { ghost = new Set([p]); const w = pushWay(potGroup, p), ok = easyWay(w); ghost = null; if (ok) { way = w; hit.push(p); } }
      way.long = long; slim = train = 0; return { hit, way };
    }
  }
  if (payouts.length > 1) { const top = Math.max(...payouts.map(w => w.amount)); dead = dead.concat(payouts.filter(w => w.amount < top).map(w => players[w.seat]).filter(p => (p.isHuman ? p.tabled : p.shown) && !p.mucked)); }      // 작은 팟을 가져간 사람의 패도 큰 팟이 갈 길이나 놓일 자리에 있으면 먼저 걷는다
  ghost = new Set(long ? [] : dead); ends.length = 0;
  /* 내 앞이 좁은 자리(9인): 진 패를 걷어도 놓을 데가 없으면 깔아 둔 내 패부터 걷고 그 자리에 놓는다 */
  const own = me || (long ? players[payouts[0].seat] : null);      // 아주 큰 팟은 상대가 이겨도 그 사람이 깐 패부터 걷는다(칩이 제 카드 위에 얹히거나 그 카드를 빙 돌아간다)
  if (own && (own.tabled || long && own.shown)) { const v = pushWay(potGroup, own).v; if (v < POOR || long) { ghost.add(own); if (pushWay(potGroup, own).v > v + (long ? 0.1 : 0.3)) dead = dead.concat(own); else ghost.delete(own); } }
  try {
    const all = potGroup.userData.amount || 1, big = Math.max(...payouts.map(w => w.amount)), R0 = Chips.footprint(potGroup);
    for (const w of payouts) {
      slim = w.amount < big ? Math.max(0.03, R0 * Math.sqrt(w.amount / all)) : half; const p = players[w.seat]; let few = null;
      const over = (d, { path, r }) => {
        obs.length = 0; for (const m of d.meshes) if (live(m)) addCard(m); const cs = obs.slice();
        for (let s = 0; s < path.len + 0.02; s += 0.02) { path.at(s, q); if (cs.some(c => gapTo(c, q.x, q.z) < Math.max(r, slim ? 0 : Math.min(tightR, 0.15)) + (long ? -0.045 : 0.004))) return true; }
        return false;
      };
      for (const y of long && Math.abs(seats[p.seat].edge.x) <= 0.15 ? [pushWay(potGroup, p, 1), pushWay(potGroup, p, -1)] : [pushWay(potGroup, p)]) {      // 아주 큰 팟을 맞은편에 줄 때는 걷을 패가 적은 쪽으로 돈다
        const got = dead.filter(d => !hit.includes(d) && over(d, y)); if (!few || got.length < few.length || got.length === few.length && y.v > way.v) { few = got; way = y; }
      }
      hit.push(...few); way.long = long; land(way, slim || tightR || R0);
    }
    if (!long) for (const w of payouts) if (stuck(players[w.seat])) hit.push(players[w.seat]);
  } finally { ghost = null; slim = train = 0; }
  return { hit, way: payouts.length === 1 ? way : null };
}
/* 한 사람이 제 칸(열 칸 남짓)에 스무 개씩 다 세울 수 있는 만큼(액면마다). 손이 팟을 덮은 때, 받을 사람의 잔칩이 이보다 많아질 만큼은 큰 칩으로 바꿔 준다 */
const HOLD = [40, 60, 60, 20, 1e9], round = (g, p) => Chips.colorUp(g, HOLD, Chips.composition(p.stackGroup));
async function deliver(h, g, p, w, first, way, gone) {
  const amount = w.amount;
  const s = p.stackGroup.position, D = Math.hypot(s.x - g.position.x, s.z - g.position.z) || 1;
  const { b, tip, lead } = way, top = Chips.topOf(g, v3).y - TOP, o0 = { x: 0, z: 0 }, q = { x: 0, z: 0 }; let { path } = way, gap = 0;
  /* 앞뒤 두 무더기: 손은 뒤 무더기(g)를 밀고, 앞 무더기(lead)는 같은 길을 한 무더기만큼 앞서 밀려 간다 */
  const e = { x: 0, z: 0 }, front = (s, o) => { const k = Math.max(0, 1 - s / 0.15); path.at(s + gap, o); o.x += e.x * k; o.z += e.z * k; return o; };
  if (lead) {
    const a = lead.position, c = g.position; gap = Math.hypot(a.x - c.x, a.z - c.z); path = mkPath([{ x: c.x, z: c.z }].concat(path.pts)); path = Object.assign({}, path, { len: Math.max(0.05, path.len - gap) });
    front(0, q); e.x = a.x - q.x; e.z = a.z - q.z;
  }
  /* 손은 더미의 뒤쪽(가는 방향의 반대)에 얹힌다. 처음에는 쉬는 손 쪽으로 넘어가 두 손이 포개지지 않게 제 쪽에 얹고, 밀고 가면서 뒤로 돌아 들어간다 */
  const back = (s, o) => {
    path.at(Math.max(0, s - 0.07), q); const x = q.x, z = q.z; path.at(Math.max(0.03, s), q);
    const l = Math.hypot(q.x - x, q.z - z) || 1, t = clamp((s - path.len * 0.4) / (path.len * 0.5), 0, 1), B = lerp(b, tip, t * t * (3 - 2 * t)); o.x = -(q.x - x) / l * B; o.z = -(q.z - z) / l * B; return o;
  };
  back(0, o0); if (o0.x * HX[h] < 0) o0.x = HX[h] * 0.012; if (lead) { o0.x = HX[h] * gap * 0.5; o0.z = 0; }
  const off = (s, o) => { back(s, o); const k = Math.min(1, s / 0.3); o.x = lerp(o0.x, o.x, k); o.z = lerp(o0.z, o.z, k); return o; };
  const G = new V3(g.position.x + o0.x, TOP + top + 0.003, g.position.z + o0.z);
  let held = true;
  const free = () => { if (!held) return; held = false; using[h]--; unbrace(h); if (gone && sellQ) gone(); else restH(h, 420); };
  using[h]++;
  try {
  await touch(h, G, 230, { grip: 'flat', lift: 0.04 + Math.max(0, top - 0.02) });
  round(g, p); if (first) Sfx.play('chipsWin', { pos: g.position, ms: Math.min(900, 460 + 380 * D) });
  if (lead) {                                        // 뒤 무더기가 지금 와 있는 데(길 위의 가장 가까운 점)에서 한 무더기 앞
    const o = { x: 0, z: 0 }; let at = 0;
    stick(lead, h, { pile: true, yFix: TOP, flow: true }).way = () => { let m = 9, s1 = at; for (let s = at; s < at + 0.12; s += 0.006) { path.at(s, o); const d = Math.hypot(o.x - g.position.x, o.z - g.position.z); if (d < m) { m = d; s1 = s; } } at = s1; return front(at, o); };
  }
  stick(g, h, { pile: true, yFix: TOP, flow: true });
  fig.lookAt(seats[p.seat].eye);
  await haul(h, lead ? [g, lead] : [g], path, { msOf: L => clamp(300 + 480 * L, 340, 760), y: top + 0.003, ease: true, off, free, ahead: lead && ((s, r) => { path.at(s, q); const x = q.x, z = q.z; front(s, q); r.dx = q.x - x; r.dz = q.z - z; }) });
  } finally { unfollow(g); if (lead) unfollow(lead); free(); }
  /* 칩은 밀려온 모양 그대로 그 사람 앞에 선다 — 쌓는 것은 받은 사람 손의 일이다(Actors 의 tidyScript) */
  for (let i = 0; i < 45 && Chips.busy(p.stackGroup) && !plain(); i++) await sleep(40);      // 제 칩으로 장난치던 중이면 끝나기를 기다린다
  w.paid = true;
  const v = lead ? lead.userData.amount : 0, shun = cardPts(s, 0.4); if (lead) Chips.sweep(lead, p.stackGroup, (p.stackGroup.userData.amount || 0) + v, 120, { pull: 0, loose: true, shun });
  const in_ = Chips.sweep(g, p.stackGroup, (p.stackGroup.userData.amount || 0) + amount - v, 120, { pull: 0, loose: true, shun }); Sfx.play('chipStack', { pos: s, vol: 0.7, n: clamp(Chips.count(g) >> 1, 5, 16) });
  await in_;
}
/* 팟의 기둥 몇 개를 딴 무더기로 갈라 낸다(보기에는 그대로, 원점만 그 기둥들의 가운데). own = 팟 더미 스스로 그 무더기가 된다 */
function halve(cs, own) {
  let x = 0, z = 0; for (const k of cs) { x += k.x / cs.length; z += k.z / cs.length; }
  const g = Chips.makePile(v1.set(x, TOP, z), 0, { kind: 'pot' }); Chips.part(potGroup, g, cs); if (!own) return g;
  potGroup.position.set(x, TOP, z); potGroup.updateMatrixWorld(); Chips.part(g, potGroup, Chips.columnsOf(g)); Chips.dispose(g); return potGroup;
}
async function awardFull(payouts, players, tk, way) {
  const pot = spots.pot, temps = [], cuts = [], groups = [];
  let remaining = potGroup.userData.amount || 0; payouts = payouts.slice().sort((a, b) => a.amount - b.amount);      // 작은 몫을 떼어 내고 가장 큰 몫은 그 자리에 둔다
  try {
    /* 덱을 내려놓고 손을 팟에 댄다. 나눠 먹는 팟은 그사이에 몫을 갈라 각자 쪽에 떼어 놓는다(마지막 몫은 남은 팟 그대로) */
    const drop = stubDrop(100);
    fig.lookAt(pot);
    /* 누구 몫을 어느 쪽 손이 미나: 맞은편은 일이 적은 쪽 손, 같으면 길이 나은 쪽 */
    const n = { [1]: 0, [-1]: 0 }, mid = w => Math.abs(seats[w.seat].edge.x) <= 0.15, sides = [], R0 = Chips.footprint(potGroup), all = remaining || 1, gone = { [1]: R0, [-1]: R0 };
    for (const w of payouts) if (!mid(w)) n[Math.sign(players[w.seat].stackGroup.position.x) || 1]++;
    for (const w of payouts) { const p = players[w.seat], side = way ? way.side : !mid(w) ? Math.sign(p.stackGroup.position.x) || 1 : n[1] !== n[-1] ? n[1] < n[-1] ? 1 : -1 : pushWay(potGroup, p).side; if (mid(w)) n[side]++; sides.push(side); }
    for (let i = 0; i < payouts.length; i++) {
      const w = payouts[i];
      remaining = Math.max(0, remaining - w.amount);
      if (i === payouts.length - 1) { groups.push(potGroup); break; }
      const sd = sides[i], rg = Math.max(0.03, R0 * Math.sqrt(w.amount / all)), x = Math.min(0.42, gone[sd] + rg + 0.006); gone[sd] = x + rg;      // 남은 팟 바로 옆으로 떼어 놓는다(더미끼리 포개지지 않게)
      const g = Chips.makePile(v1.set(pot.x + sd * x, TOP + Math.max(0, ...flats().filter(o => gapTo(o, pot.x + sd * x, pot.z) < rg).map(o => o.top)), pot.z), 0, { kind: 'pot' });      // 번 카드 위에 놓이면 카드 두께만큼 높게
      temps.push(g); groups.push(g);
      cuts.push(Chips.transfer(potGroup, g, remaining, w.amount, { amount: w.amount, ms: 140, style: 'slide', sound: i === 0 ? 'chipStack' : false }));
    }
    await drop;
    if (cuts.length) {                               // 가르는 동안 두 손은 팟의 양옆에(가운데에 모으면 손끼리 포개진다)
      const r = clamp(Chips.footprint(potGroup) * 0.7, 0.075, 0.13), h = Chips.topOf(potGroup, v3).y - TOP;
      for (const sgn of [1, -1]) fig.reach(handSide(sgn), v1.set(pot.x + sgn * r, TOP + h + 0.004, pot.z - 0.02), 160, { grip: 'flat', lift: 0.03, dir: v2.set(-sgn * 0.25, 0, 1).normalize() });
      cuts.push(sleep(180));
    }
    await Promise.all(cuts);
    if (payouts.length === 1 && Chips.footprint(potGroup) > LOOSE) round(potGroup, players[payouts[0].seat]);
    if (Chips.footprint(potGroup) > LOOSE) {         // 큰 팟은 먼저 두 손으로 양옆에서 모아 조인다: 더미가 작아져 카드 사이로 지나갈 수 있다. 아주 큰 팟(long)은 앞뒤 두 무더기로 모인다
      const wide = Chips.footprint(potGroup), heaps = [potGroup]; if (way && way.long) { const cs = Chips.columnsOf(potGroup).sort((a, b) => (b.x - a.x) * way.side), k = cs.length >> 1, g = halve(cs.slice(0, k)); halve(cs.slice(k), true); potGroup.userData.cut = true; temps.push(g); heaps.push(g); way.lead = g; }
      const cut = way && way.lead ? (heaps[0].position.x + heaps[1].position.x) / 2 : null, W = g => cut === null ? wall : q => { wall(q); q.x = g.position.x < cut ? Math.min(q.x, cut - Chips.R - 0.001) : Math.max(q.x, cut + Chips.R + 0.001); };
      const plan = heaps.map(g => Chips.pack(g, W(g))), wx = Math.max(...plan.flatMap(k => k.at).map(q => Math.abs(q.x - pot.x))) + Chips.R, cup = (x, ms, lift) => { for (const sgn of [1, -1]) fig.reach(handSide(sgn), v1.set(pot.x + sgn * (x + 0.02), TOP + 0.034, pot.z), ms, { grip: 'flat', palm: 'side', dir: v2.set(-sgn * 0.3, 0, 0.95), lift }); };
      cup(Math.min(0.24, wide), 210, 0.05); await sleep(cuts.length ? 150 : 215); cup(wx, 190, 0); Sfx.play('chipStack', { pos: pot, vol: 0.4, n: 5 }); await Promise.all(heaps.map((g, i) => Chips.squeeze(g, plan[i], 190))); tightR = way && way.lead ? 0 : plan[0].r;
      if (payouts.length === 1) restH(other(handSide(sides[0])), 380);
    }
    /* 승자 쪽 손이 민다. 두 손이 한 몫씩 동시에 밀 수 있다 */
    const line = { L: Promise.resolve(), R: Promise.resolve() };
    payouts.forEach((w, i) => {
      const p = players[w.seat], side = sides[i], h = handSide(side);
      line[h] = line[h].then(() => deliver(h, groups[i], p, w, i === 0, way || pushWay(groups[i], p, side)));
    });
    await Promise.all([line.L, line.R]);
  } finally {
    for (const g of groups) unfollow(g);
    for (const w of payouts) if (!w.paid) { const st = players[w.seat].stackGroup; Chips.setStack(st, (st.userData.amount || 0) + w.amount); }   // 끊겼어도 줄 돈은 준다
    for (const g of temps) Chips.dispose(g);
    potGroup.position.copy(pot); potGroup.updateMatrixWorld(); delete potGroup.userData.cut;
    for (const w of payouts) delete w.paid;
  }
}

/* ═════════════ 칩 팔기 ═════════════
 * 트레이에서 두 손이 한 줌씩 꺼내 몸 앞에 세우고, 그 사람 쪽 손으로 밀어 준다. 트레이에 박힌 칩은 붙박이라서 손이 줄을 쥐는 자리에
 * 안 보이는 기둥을 세워 두고 거기서 뽑는다 — 칩은 손이 트레이에서 나올 때 손과 함께 올라온다 */
const ROW_AT = [[-0.11, -0.395], [-0.066, -0.4], [0.066, -0.398], [0.11, -0.436], [0.154, -0.447]];      // 액면마다 꺼낼 줄의 x 와 칩이 있는 z
const CUT = { cut: true };                           // 다른 일에 밀려나 끊겼다
/* n 어치를 몇 개씩 줄까 [5, 25, 100, 500, 1000]: 잔돈은 블라인드 낼 만큼만, 다 해서 스무 개 남짓 */
function chipsFor(n) {
  const v = Chips.DENOMS.map(d => d[0]), want = n < 4000 ? [10, 6, 8, 2] : [0, 8, 8, 4], c = []; let r = Math.floor(n / 5) * 5;
  for (let d = 0; d < 4; d++) { const k = v[d + 1] / v[d], all = r / v[d], m = all % k; c[d] = m + Math.max(0, Math.min(Math.floor((want[d] - m) / k), (all - m) / k)) * k; r -= c[d] * v[d]; }
  c[4] = r / v[4]; return c;
}
async function sellFull(p, n, tk, w, gone) {
  const c = chipsFor(n), ds = [0, 1, 2, 3, 4].filter(d => c[d]), sum = l => l.reduce((a, d) => a + c[d], 0), near = p.stackGroup.position.x < 0 ? -1 : 1, src = [], mine = [], pace = sellQ || selling > 1 ? 0.6 : 0.66;      // 줄이 서 있으면 조금 서두른다
  /* 작은 칩은 월드 −x 쪽 손, 큰 칩은 +x 쪽 손(트레이의 줄 순서). 집는 횟수가 비슷하게 나눈다 */
  let k = 0, best = 99; for (let i = 0; i <= ds.length; i++) { const a = ds.slice(0, i), b = ds.slice(i), q = Math.max(a.length, b.length) + (Math.max(sum(a), sum(b)) > Grip.CAP ? 9 : 0); if (q < best) { best = q; k = i; } }
  const part = { [handSide(-1)]: ds.slice(0, k), [handSide(1)]: ds.slice(k) }, far = handSide(-near), hd = handSide(near);
  const g = Chips.makePile(v1.set(0, TOP, -0.262), 0, { kind: 'pot' }), dead = () => tk !== job || plain();
  const ctl = h => ({ fig, hand: h, pace, reach: async (a, v, ms, o) => { if (dead()) throw CUT; await fig.reach(a, v, ms, o); if (dead()) throw CUT; }, wait: async ms => { await sleep(ms); if (dead()) throw CUT; } });
  const work = async (h, sg, after) => {
    const q = ctl(h); let H = null; using[h]++;
    try {
      await bodyBack(h, ROW_AT[0][1]);
      for (const d of part[h].sort((a, b) => c[b] - c[a])) {
        const s = Chips.makePile(v1.set(d === 2 && sg < 0 ? 0.022 : ROW_AT[d][0], TOP - (H ? Math.min(0.006, Math.max(0, c[d] * Chips.HGT - 0.0142)) : 0), ROW_AT[d][1]), 0, { kind: 'held' }), m = [0, 0, 0, 0, 0];
        src.push(s); s.visible = false; m[d] = c[d]; Chips.setComposition(s, m); s.updateMatrixWorld();
        H = await Grip.pick(q, s, Chips.columnsOf(s)[0], c[d], H); if (!H) throw CUT;
        H.group = g; if (!mine.includes(H)) mine.push(H);
      }
      if (after) { await after; if (dead()) throw CUT; fig.lookAt(seats[p.seat].eye); }
      if (H) await Grip.put(q, H, g, { x: g.position.x + sg * 0.0205, z: g.position.z, base: TOP }, { loose: true });
      if (h === far) fig.reach(h, v1.set(sg * 0.15, TOP, -0.33), 360, { grip: 'relaxed', dir: v2.set(-sg * 0.66, 0, 0.75), lift: 0.02 });      // 옆으로 비켜 준다
    } finally { using[h]--; if (dead()) restH(h, 360); }
  };
  try {
    fig.lookAt(v3.set(0, TOP, -0.36));
    await stubDrop(100);
    const a = work(far, -near), b = work(hd, near, a); a.catch(() => {});
    await b;
    await deliver(hd, g, p, w, true, pushWay(g, p, near), gone);
  } finally {
    unfollow(g); if (!using[far] && selling < 2) restH(far, 400);
    for (const H of mine) if (Grip.held.includes(H)) { Grip.held.splice(Grip.held.indexOf(H), 1); Chips.dispose(H.b); }      // 제가 쥐었던 것만(다음 사람 칩을 벌써 쥐고 있을 수 있다)
    if (!w.paid) await sleep(60);                    // 막 놓은 묶음이 내려앉을 틈
    for (const q of src) Chips.dispose(q);
    Chips.dispose(g);
  }
}
/* 여럿이 사면 줄을 선다. 밀어 준 더미가 미끄러져 가는 동안 손은 벌써 다음 사람 칩을 꺼낸다. sellQ = 줄 선 사람, selling = 아직 덜 끝난 판매 */
let sellLine = Promise.resolve(), sellQ = 0, selling = 0, sellTk = 0;
async function sellOne(p, n, gone, mute) {                              // mute = 부르지 않는다(토너먼트 시작 칩)
  const w = { seat: p.seat, amount: n }, pay = () => { if (!w.paid) { w.paid = true; Chips.setStack(p.stackGroup, (p.stackGroup.userData.amount || 0) + n); } };
  if (!(n > 0)) return;
  if (plain()) return pay();
  for (let i = 0; i < 40 && busy > selling; i++) await sleep(50);       // 하던 일은 마치고
  const tk = selling && sellTk === job ? job : claim(); sellTk = tk; busy++; selling++;
  try {
    if (!mute) call((p.stackGroup.userData.amount > 0 ? '칩 추가 ' : '리바이 ') + fmt(n), 3, 1700);
    await handsFree(); actH.L++; actH.R++;
    try { await sellFull(p, n, tk, w, gone); } finally { actH.L--; actH.R--; }
  } catch (e) { if (e !== CUT) console.error(e); }
  finally { busy--; selling--; pay(); if (tk === job && !selling && !plain()) relook(); }
}

/* ═════════════ 먹 ═════════════
 * 폴드한 패: 손끝을 카드에 대고 집어 먹 더미로 가져온다. 기다려 주지 않는 몸짓이라 줄을 서서 하나씩 하고(muckLine),
 * 그 뒤에 불린 일은 이것이 끝날 때까지 잠깐 기다린다(그동안은 서두른다) */
/* 덱 손이 먹 더미까지 가로질러 올 때: 쉬던 작업 손은 제 어깨 쪽으로 비켰다가, 덱 손이 물러난 뒤에 돌아온다 */
let asideW = false, muckQ = 0; const mq = [], over = { L: 0, R: 0 };     // muckQ = 걷고 있거나 줄 선 먹의 수, mq = 그 먹들 { list 카드, tos 놓일 자리, x, z, done }, over = 그쪽 옆자리 너머의 카드를 걷고 있거나 곧 걷을 일의 수
/* 비켜 설 자리: 딜러 바로 옆사람이 깔아 둔 패를 덮지 않게 몸 쪽으로 물린다 */
function asideSpot() {
  const fs = flats(), s = HX[WH]; let c = 9, to = null;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) { const x = s * (0.37 + (j & 1 ? -1 : 1) * ((j + 1) >> 1) * 0.03), z = -0.37 - i * 0.025, k = Math.abs(x - s * 0.37) + i * 0.025; if (k >= c) continue; fwdEst(WH, x, z, v2); if (fs.every(f => [-0.04, 0, 0.04, 0.085].every(t => gapTo(f, x + v2.x * t, z + v2.z * t) > 0.036 && (t < 0 || gapTo(f, x, z + t) > 0.036)))) { c = k; to = [x, z]; } }      // 몸 가까이에서는 손끝이 거의 곧게 앞을 본다: 어림한 쪽과 곧은 쪽을 다 본다
  return to;
}
function stepAside(now) { if (asideW || !now && (using[WH] || actH[WH])) return; const q = asideSpot(); if (!q) return; asideW = true; braced[WH] = false; fig.reach(WH, C(q[0], 0, q[1]), 300, { grip: 'relaxed' }); return true; }
function comeBack() { if (asideW) sleep(140).then(() => { if (!asideW || mucking[SH]) return; asideW = false; if (!using[WH] && !actH[WH] && !braced[WH]) restH(WH, 380); }); }
const MISS = {};
/* 쇼다운에서는 줄 선 먹 가운데 손 h 가 지나는 길에 있는 것까지 한 번에 쓸어 온다(베팅이 깔려 있는 동안은 남의 칩 위를 지나게 되니 하나씩). → 들를 차례 */
function onWay(e, h) {
  let way = [e]; const at = fig.hand(h).getWorldPosition(new V3()), D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const len = w => { let l = D(at, w[0]) + D(w[w.length - 1], spots.muck); for (let i = 1; i < w.length; i++) l += D(w[i - 1], w[i]); return l; };
  if (window.Game && Game.revealed) for (const f of mq) {
    if (f === e || f.done || f.push || way.length > 2 || !tipOK(h, f.x, f.z)) continue;
    let best = null; const l0 = len(way);
    for (let i = 0; i <= way.length; i++) { const w = way.slice(); w.splice(i, 0, f); const l = len(w); if (!best || l < best.l) best = { w, l }; }
    if (best.l - l0 < 0.45) { way = best.w; f.done = true; }
  }
  return way;
}
/* 라운드를 닫은 폴드: 제 쪽 칩을 다 걷은 손은 다른 손이 마지막 더미를 끌어오는 동안 벌써 그 패로 간다 */
function early(e, h) {
  const g = betJob, o = other(h); if (!g || !e || !g.end || !g.fin[h] || want.L || want.R || h === WH && e.x * HX[WH] < 0) return false;
  return g.fin[o] || g.st.got[o] && !g.side[o].length && !g.mid.length;
}
/* 어느 손으로도 닿지 않는 패는 딜러가 칩을 걷는 동안 주인이 마저 밀어 준다(다 걷고 나서 시키면 모두가 그만큼 기다린다). 그 사람이 낸 칩이 아직 앞에 있으면 걷힌 다음에 */
async function pushOn(e, owner) {
  await sleep(260); for (let i = 0; i < 80 && betJob && owner.betGroup.userData.amount > 0; i++) await sleep(25);
  const cs = e.list.filter(m => !m.userData.disposed && scooping.indexOf(m) < 0), go = !e.done && cs.length && Actors.pushIn(owner, cs, 0); if (!go) return;
  await go; let x = 0, z = 0; for (const m of cs) { x += m.position.x / cs.length; z += m.position.z / cs.length; } e.x = x; e.z = z;
}
/* 걷기가 이 먹이 끝나기를 기다리고 있나: 그러면 곧바로 걷는다(먹도 걷기를 기다리면 둘 다 멈춰 판이 서 버린다) */
const firstUp = e => !!betJob && !betJob.on && (!e || betJob.first.includes(e));
async function muckFull(list, tos, h0, owner, again, e) {
  if (e && e.push) { await upTo(e.push, 6000); e.push = null; h0 = tipOK(WH, e.x, e.z) ? WH : tipOK(SH, e.x, e.z) ? SH : h0; }
  await until(() => !(actH.L || actH.R || !firstUp(e) && (want.L || want.R || betJob && !betJob.on)) || early(e, h0), 15000);
  const g0 = betJob && betJob.on ? betJob : null;    // 아직 다른 손이 칩을 걷는 중이면: 패에 손을 얹고 기다렸다가 끌어온다
  if (e) e.done = true;
  mucking[h0] = true; const goal = new Map(); list.forEach((m, i) => goal.set(m, tos[i])); let missed = false;
  const own = m => !m.userData.disposed && mucked.indexOf(m) >= 0 && scooping.indexOf(m) < 0;
  const cs = list.filter(own);
  let h = null, used = false;
  try {
    if (!cs.length) return;
    let cx = 0, cz = 0;
    for (const m of cs) { cx += m.position.x / cs.length; cz += m.position.z / cs.length; }
    h = tipOK(h0, cx, cz) ? h0 : null; if (h) aim[h] = { x: cx, z: cz };
    if (h === SH) await stubDrop(HS(90));
    if (h) { using[h]++; used = true; }
    const way = e && h ? onWay(e, h) : [null]; if (way[0] && way[0] !== e) { cx = way[0].x; cz = way[0].z; aim[h] = { x: cx, z: cz }; }
    const d = h ? Math.hypot(cx - fig.hand(h).getWorldPosition(v1).x, cz - v1.z) : 0;
    fig.lookAt(v3.set(cx, TOP, cz));
    const TT = { grip: 'flat', pitch: TIP_PITCH, lift: 0.035 };
    if (h === SH && nearBy(h, cx, cz)) stepAside();
    let ok = !!h && await touchTip(h, cx, cz, A_TIP, 0.006, clamp(260 + 380 * d, 300, 480), TT);
    if (!ok) for (const w of way) if (w && w !== e) w.done = false;
    if (!ok && way[0] !== null && way[0] !== e) { missed = true; return; }
    if (!ok && owner && !again) {                    // 닿지 않는다: 주인이 밀어 준 뒤에 다시 걷는다
      const push = Actors.pushIn && Actors.pushIn(owner, cs, h ? 0.13 : 0);
      if (push) {
        if (h) { using[h]--; used = false; unbrace(h); restH(h, 300); }
        await upTo(push, 6000); mucking[h0] = false; let x = 0; for (const m of cs) x += m.position.x / cs.length;
        return await muckFull(list, tos, x * SG > 0 ? SH : WH, owner, true);
      }
    }
    if (!ok && !plain()) { if (!h) { h = h0; using[h]++; used = true; } await drawIn(h, cs.filter(own), cx, cz); ok = true; }      // 닿지 않는다: 끝까지 뻗은 손끝으로 끌어온다
    if (!ok) {
      /* 몸짓 없이: 카드가 미끄러져 온다 */
      await Promise.all(cs.filter(own).map((m, i) => { const to = goal.get(m), D = Math.hypot(m.position.x - to.x, m.position.z - to.z); return fly(m, to, 330 + 320 * D + i * 70, { turns: 0, slide: 0.07, flip: true }).done; }));
      return;
    }
    const mine = [], grab = l => { l.forEach((m, i) => { const to = goal.get(m), f0 = mine.length ? follower(mine[0]) : null; stick(m, h, { a: A_TIP, minY: FELT + 0.0008 * i, qTo: new QT().setFromEuler(e1.set(to.rx, to.ry, 0, 'YXZ')), qMs: 110, sTo: 1, sq: f0 && way.length > 1 ? { x: f0.ox, z: f0.oz } : null }); mine.push(m); }); };
    for (let k = 0; k < way.length; k++) {
      const w = way[k]; if (w && w !== e) { if (!w.list.every(own)) { w.done = false; continue; } w.list.forEach((m, i) => goal.set(m, w.tos[i])); }
      if (k) {                                       // 다음 패로: 쥔 카드를 살짝 들어 그 위에 얹는다
        for (const m of mine) { const f = follower(m); if (f) f.minY += 0.0017; }
        const g = Math.hypot(w.x - fig.hand(h).getWorldPosition(v1).x, w.z - v1.z); fig.lookAt(v3.set(w.x, TOP, w.z));
        if (!await touchTip(h, w.x, w.z, A_TIP, 0.007, clamp(190 + 380 * g, 220, 420), { grip: 'flat', pitch: TIP_PITCH, lift: g > 0.25 ? 0.03 : 0.012 })) { if (w === e) missed = true; else { w.done = false; for (const m of w.list) goal.delete(m); } continue; }
      }
      grab((w ? w.list : cs).filter(own));
    }
    if (!mine.length) return;
    const m0 = mine[0], t0 = goal.get(m0), f0 = follower(m0);
    const D = Math.hypot(m0.position.x - t0.x, m0.position.z - t0.z);
    groundObstacles(null, null, 0);
    const over = rect.on && (m0.position.z - rect.c) * (t0.z - rect.c) < 0;        // 깔린 보드를 건너올 때는 높이 든다
    if (g0) for (let i = 0; i < 400 && (h === SH ? betJob === g0 : pulling === SH); i++) await sleep(15);
    if (h === SH) stepAside();
    aim[h] = t0; fwdEst(h, t0.x, t0.z, tipF);
    const G = new V3(t0.x - tipF.x * A_TIP - f0.ox, TOP + 0.006 + t0.y - FELT, t0.z - tipF.z * A_TIP - f0.oz);
    Sfx.play('cardSlide', { pos: spots.muck });
    await fig.reach(h, G, HS(clamp(260 + 330 * D, 320, 520)), { grip: 'flat', pitch: TIP_PITCH, lift: over ? 0.06 : 0.03 });
    for (let i = 0; i < 4; i++) {                    // 실제 손끝 방향으로 한 번 더 맞춘다
      fwdNow(h, tipF); G.set(t0.x - tipF.x * A_TIP - f0.ox, G.y, t0.z - tipF.z * A_TIP - f0.oz);
      if (hdist(h, G) < 0.008) break;
      fig.reach(h, G, 45, { grip: 'flat', pitch: TIP_PITCH, lift: 0 }); await sleep(45);
    }
    const jobs = [];
    for (const m of mine) if (own(m)) { const to = goal.get(m); unfollow(m); m.rotation.set(to.rx, to.ry, 0); if (m.userData.jumbo) Cards.setJumbo(m, false); jobs.push(tween(m, Object.assign({ s: 1 }, to), mine.length > 2 ? 80 : 50, { ease: lin })); }
    await Promise.all(jobs);
  } finally {
    const last = !missed && !mq.some(f => !f.done);
    if (!missed) for (const [m, to] of goal) { unfollow(m); if (own(m) && !(m.userData.dFly && !m.userData.dFly.dead)) place(m, to); }
    mucking[h0] = false; comeBack(); aim[h0] = null;
    if (h) { if (used) using[h]--; unbrace(h); if (h === SH) { if (!hurry && last && moreCards()) stubUp(); else restH(h, 300); } else if (!actH[h] && !hurry) { restH(h, 380); relook(); if (last && deckIn !== 'hand' && !using[SH] && !actH[SH] && moreCards()) stubUp(); } }      // 줄 선 먹을 걷느라 내려 둔 덱을 다시 쥔다
    if (missed) return MISS;                         // 다른 패를 먼저 들르다 제 패를 놓쳤다: 다시 간다
  }
}

/* ═════════════ 말 ═════════════ */
let lastSay = -1e9, lastPri = 0, nag = 0;
/* 홀 카드 두 장을 부르는 말: 포켓 에이스 / 에이스 킹 수티드 / 잭 텐 */
const RANK_SAY = ['투', '쓰리', '포', '파이브', '식스', '세븐', '에잇', '나인', '텐', '잭', '퀸', '킹', '에이스'];
function holeName(cards) {
  const [p, q] = cards, a = Math.max(p % 13, q % 13), b = Math.min(p % 13, q % 13);
  return a === b ? '포켓 ' + RANK_SAY[a] : RANK_SAY[a] + ' ' + RANK_SAY[b] + ((p / 13 | 0) === (q / 13 | 0) ? ' 수티드' : '');
}
const unsay = () => { sayEl.hidden = true; };
let sayEnd = 0, voiceEnd = 0;                      // 말풍선이 사라질 때 / 나고 있는 목소리가 끝날 때
/* 목소리가 나기 시작했다(voices.js): 말이 끝날 때까지 말풍선을 두고, 입을 소리에 맞춰 움직인다 */
P3D.on('spoke', ({ ms, lag, env }) => {
  voiceEnd = performance.now() + lag + ms; if (!sayEl) return; if (fig.talk && !plain()) fig.talk(env, lag);
  const left = lag + ms + 250; if (!sayEl.hidden && performance.now() + left > sayEnd) { sayEnd = performance.now() + left; clearTimeout(sayTimer); sayTimer = setTimeout(unsay, left); }
});
function call(text, pri, ms) {
  if (P3D.speed < 0.05) return;                      // 빨리 감는 동안에는 말하지 않는다
  const now = performance.now(), gap = 1100 * Math.max(P3D.speed, 0.05);
  if (now - lastSay < gap && pri <= lastPri) return; // 말이 겹치면 더 중요한 것만
  lastSay = now; lastPri = pri;
  Dealer.say(text, ms);
}
const who = p => p.isHuman ? '손님' : p.name + ' 님';

/* ═════════════ 공개 API ═════════════ */
const Dealer = window.Dealer = {
  get figure() { return fig; },
  get strewn() { return scooping; },                                             // 판이 끝나 걷고 있는, 아직 테이블에 남은 카드들
  holds(m) { return mucked.indexOf(m) >= 0; },                                   // 이미 걷은(걷는 중인) 카드인가
  canReach(x, z) { return !!fig && (tipOK(WH, x, z) || tipOK(SH, x, z)); },      // 앉은 채 걷어 갈 수 있는 자리인가
  over(sg) { return over[sg > 0 ? 'L' : 'R'] > 0; },                             // 그쪽(+1 = +x) 옆자리 너머로 팔을 뻗는 중인가
  /* 지금 차례인 사람만 정하면 라운드가 끝나고, 그쪽에 걷을 베팅이 있다: 곧 팔을 뻗는다 */
  near(sg, c) { const H = window.Game && Game.hand; return !!H && H.toAct >= 0 && seen.some(p => { const b = p.bet > 0 && p.betGroup.position; return b && b.x * sg > 0.25 && (!c || wayArm(handSide(sg), b.x, b.z, c.x, c.z) < WAY + 0.02); }) && H.players.filter(p => H._needsAct(p)).length < (c ? 3 : 2); },      // c: 그 팔이 이 칩 위로 지나가나(칩 셔플 한 번이 2초라 두 사람 남았을 때부터)
  crosses(x, z) {                                                                // 딜러 팔이 (x, z) 위에 있거나 곧 그 위로 뻗나
    for (const h of ['L', 'R']) {
      if (aim[h] && wayTo(h, aim[h].x, aim[h].z, x, z) < WAY) return true;
      for (const c of soon[h]) { const p = c && c.cards[0].parent && c.cards[0].position; if (p && Math.abs(p.x) >= 0.3 && wayArm(h, p.x, p.z, x, z) < WAY + 0.04) return true; }      // 갈 길을 미리 비켜 준다(와서 기다리지 않게: aimAt 과 같은 잣대)
      if (fig && fig.isBusy(h)) { const p = fig.handPos(h); if (Math.abs(p.x) > 0.3 && wayTo(h, p.x, p.z, x, z) < WAY) return true; }
    }
    return false;
  },
  get potGroup() { return potGroup; },
  get boardOn() { return boardOn; },
  get deck() { return deck; },
  get button() { return button; },
  /* 버튼이 그 좌석 앞에 와 서 있나 */
  buttonAt(k) { const b = buttonGoal; return !!button && !!b && buttonTo === k && Math.hypot(button.position.x - b.x, button.position.z - b.z) < 0.012; },
  get buttonSpot() { return buttonGoal; },           // 버튼이 서 있거나 가고 있는 자리 {x, z}. 아직 없으면 null
  state() { return { deck: deckN, onTable, burned: burned.length, mucked: mucked.length, deckIn, stubHand: SH, workHand: WH, busy }; },
  init() {
    fig = People.create({ role: 'dealer', position: spots.dealerBody, facing: 0, look: { cast: 'jia', build: 'f', hairStyle: 'bun' } });
    /* 덱을 받쳐 쥐는 손 모양(메카닉 그립): 네 손가락이 덱 앞·옆 모서리를 감아 올리고 엄지가 윗면에 얹힌다 */
    People.POSES.deck = { f: [[0.25, 1.15, 0.55], [0.3, 1.2, 0.55], [0.35, 1.22, 0.55], [0.45, 1.2, 0.5]], spread: [0.04, 0, -0.03, -0.08], thumb: [0.35, 0.25, 0.3, 0.25, 0.3], tilt: 0, fwd: 0.05 };
    /* 카드 끝을 무는 손 모양: 손 메시로 계산해 구한 각(손가락 바닥과 엄지 바닥이 한 평면을 사이에 두고 만난다) */
    const M = 0.7954689;
    People.POSES.edge = { f: [[M, 1.3724531, 0.5344984], [M - 0.1098069, 1.3724531, 0.5344984], [M - 0.0480156, 1.3724531, 0.5344984], [M + 0.1541546, 1.3724531, 0.5344984]], spread: [0.03, 0, -0.02, -0.04],
      thumb: [0.5094461, 0.1925664, 0.0596857, 0.2721085, 0.190777], tilt: 0.5889915, fwd: 0.09, tips: true };
    People.refreshPoses();
    { fig.grip(WH, 'edge', 0); fig.update(16, 0); const c = fig.hand(WH).position, cs = Math.cos(0.5889915), sn = Math.sin(0.5889915);
      EDGE.B = -0.00136 - (c.y * cs + c.z * sn); EDGE.A = 0.108953 - (c.z * cs - c.y * sn); fig.grip(WH, 'relaxed', 0); fig.update(16, 0); }
    /* 카드를 채어 던지는 손: 검지만 펴고 나머지는 접어 둔다(다 펴면 덱을 쥔 손의 손가락을 뚫고 지나간다). 접점은 집는 자세와 같다 */
    { fig.grip(WH, 'pinch', 0); fig.update(16, 0); const c = fig.hand(WH).position; People.POSES.toss = { f: [[0.5, 0.4, 0.2], [1.0, 0.9, 0.4], [1.25, 1.1, 0.5], [1.35, 1.15, 0.5]], spread: [0, 0, 0, 0], thumb: [0.45, -0.3, 0.4, 0.25, 0.2], tilt: 0.1, fwd: 0.074, at: [c.x * HX[WH], c.y, c.z] }; }
    fig.grip(SH, 'open', 0); fig.update(16, 0); openC = fig.hand(SH).position.clone();
    fig.grip(SH, 'deck', 0); fig.update(16, 0); stubC = fig.hand(SH).position.clone();
    fig.grip(SH, 'relaxed', 0); fig.update(16, 0);
    /* 첫 판을 여는 인사(greet ms): 손이 일을 시작해도 눈은 나를 보고 웃는다. 그동안 일이 시키는 시선은 적어 두었다가 인사가 끝나면 그리로 옮긴다 */
    eyes = { look: fig.lookAt, on: false, at: new T.Vector3() }; fig.lookAt = v => { if (greet > 0) { eyes.on = !!v; if (v) eyes.at.copy(v); } else eyes.look(v); };
    if (fig.setRise) fig.setRise({ up: 0.02, fwd: 0.02, side: 0.12, lean: 0.8 });                     // 보드를 깔 때 엉덩이를 살짝 드는 정도까지만. 더 먼 것은 앞으로 밀려온 것을 걷는다(벌떡 일어나 엎드리지 않는다)
    fig.over = overPot;
    restBy(WH); restBy(SH);
    deck = Cards.makeDeck(); deckSnap(spots.deck, 0);
    button = Chips.makeButton(); button.position.copy(C(-0.15, Chips.BUTTON_H / 2, -0.265)); scene.add(button);
    potGroup = Chips.makePile(spots.pot, 0);
    sayEl = document.createElement('div'); sayEl.className = 'say'; sayEl.hidden = true;
    document.getElementById('labels').appendChild(sayEl);
    P3D.onFrame((dt, now) => {
      if (greet > 0) { greet -= dt; eyes.look(greet > 0 ? P3D.camera.position : eyes.on ? eyes.at : null); }
      else if (!busy && (guest || !gazeSeat)) fig.lookAt(P3D.camera.position);      // 나를 볼 때는 앉은 자리의 눈 높이가 아니라 화면 속 내 눈을 본다
      fig.update(dt, now);
      restWide(); restStep();
      for (let i = followers.length - 1; i >= 0; i--) if (followers[i]) stepFollower(followers[i], dt);
      if (!sayEl.hidden) {
        /* 얼굴을 가리지 않게 턱 밑에: 몸을 숙이면 얼굴도 내려오므로 눈의 자리를 따라간다(고개만 까딱일 때 떨리지 않게 늦추어).
         * 테이블로 숙이거나 옆 사람을 보느라 딜러가 화면 밖이면 그쪽 가장자리 안에 붙여, 말은 언제나 읽힌다 */
        const eye = fig.headPos(), said = sayOn; sayEye.lerp(eye, said ? 1 - Math.exp(-dt / Math.max(25, 110 - 900 * sayEye.distanceTo(eye))) : 1); sayOn = true;      // 크게 숙일 때는 바로 따라붙는다
        const at = sayAt.copy(sayEye); at.y -= 0.135; const p = View.project(at), sd = View.side(at);
        if (sayEl.classList.contains('off') !== !!sd) { sayEl.classList.toggle('off', !!sd); sayW = sayEl.offsetWidth; }      // 딜러가 안 보이면 말풍선에 '딜러'라고 적는다(옆에 있는 이름표의 사람이 한 말로 읽히지 않게)
        const hw = sayW / 2 + 8;
        let x = sd < 0 ? hw : sd > 0 ? innerWidth - hw : clamp(p.x, hw, Math.max(hw, innerWidth - hw));
        const tb = Game.toastBox; sayLow += ((tb && x + hw > tb.l && x - hw < tb.r ? Math.max(0, tb.b + 6 - sayTop) : 0) - sayLow) * (1 - Math.exp(-dt / 80));      // 가운데 알림이 떠 있으면 그 밑으로
        const sayTop1 = sayTop + sayLow; let y = sd ? sayTop1 : Math.max(sayTop1, p.y);
        const cards = (a, b) => Game.onCards ? Game.onCards(a - sayW / 2, b, sayW, 28) : 0; let tail = 0;
        if (sd) {                                                         // 그쪽 가장자리에서 가까우면서 이름표도 바닥 카드·깐 패·팟도 덮지 않는 데: 이름표 옆이나 그 아래
          const x0 = x; let bc = 1e9;
          for (let k = 0; k < 44 && k * 4 < bc; k++) {
            const b = sayTop1 + k * 8; let a = x0, t = null; if (b > innerHeight * 0.66) break;
            for (let j = 0; j < 4 && (t = tagUnder(a, b)); j++) a = sd < 0 ? t.tagX + t.tagW - 2 + hw : t.tagX + 2 - hw;
            if (t || a < hw || a > innerWidth - hw) continue;
            const c = k * 4 + Math.abs(a - x0) * 0.6 + cards(a, b) - (said && Math.hypot(a - sayGX, b - sayGY) < 12 ? 24 : 0);
            if (c < bc) { bc = c; x = a; y = b; }
          }
          sayGX = x; sayGY = y;
        } else if (cards(x, y) || tagUnder(x, y)) {                       // 턱 밑에 바닥 카드나 이름표가 있으면 옆이나 아래로 조금(꼬리는 턱 쪽에 남는다)
          const x0 = x, y0 = y, m = Math.max(0, sayW / 2 - 14); let bc = 1e9;
          for (let v = 0; v <= 64; v += 8) for (let d = 0; d <= 100; d += 10) for (const u of d ? [d, -d] : [0]) {
            const a = x0 + u, b = y0 + v, c = d * 0.6 + v - (said && Math.abs(u - sayGX) + Math.abs(v - sayGY) < 12 ? 12 : 0); if (a < hw || a > innerWidth - hw || c >= bc) continue;
            const e = c + cards(a, b) + (tagUnder(a, b) ? 500 : 0); if (e < bc) { bc = e; x = a; y = b; }
          }
          sayGX = x - x0; sayGY = y - y0; tail = clamp(-sayGX, -m, m);
        } else sayGX = sayGY = 0;
        if (tail !== sayTail) { sayTail = tail; sayEl.style.setProperty('--t', tail + 'px'); }
        sayEl.classList.toggle('low', !sd);
        /* 딜러가 화면 끝을 드나들거나 이름표를 비키느라 자리가 건너뛰면 그만큼은 미끄러져 간다 */
        if (!said) saySX = saySY = 0; else if (Math.hypot(x + saySX - sayX, y + saySY - sayY) > 10) { saySX = sayX - x; saySY = sayY - y; }
        const ease = Math.exp(-dt / (tagUnder(x + saySX, y + saySY) ? 30 : 80)); sayX = x += saySX *= ease; sayY = y += saySY *= ease;
        sayEl.style.transform = `translate(-50%,0) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      } else sayOn = false;
    });
  },
  /* 내가 칩을 담아 일어나거나, 돌아와 앉아 칩을 푸는 동안 나를 눈으로 좇는다. nod = 가볍게 목례 */
  attend(on, nod) { guest = !!on; if (on) fig.warm(0.7); if (nod && !busy && !plain()) fig.emote('nod'); if (!on) relook(); },
  /* 자리 배치가 바뀌었다: 버튼은 다음 판이 시작될 때 새 자리로 간다 */
  reseat(players) { seen = players; gazeSeat = buttonOf = -1; relook(); },
  /* 버튼 임자가 떠난 자리에서 화면이 어두운 사이에 다음 사람에게 옮겨 놓는다(민 손이 없으니 밝을 때 옮기면 혼자 미끄러진다) */
  passOver(k) { buttonGen++; buttonSnap(aimButton(k)); },
  get buttonSeat() { return buttonOf; },
  async newHand(buttonSeat) {
    const tk = claim(); busy++;
    let b = null; const gen = ++buttonGen;
    try {
      finishScoop(); handCount++;
      setDeck(52 - onTable);
      if (plain()) {
        b = aimButton(buttonSeat); buttonSnap(b); deckSnap(spots.deck, 0);
        Sfx.play('shuffle', { pos: spots.deck });
        await sleep(500);
        return;
      }
      await handsFree(); actH.L++; actH.R++;
      try {
        await shuffleFull(tk, false);                // 첫 판도 여느 판처럼: 막 앉은 사람을 기다리게 하지 않는다
        if (tk !== job) return;
        /* 버튼을 가까운 손으로 밀어 놓고, 작업 손이 덱을 집어 덱 손에 넘긴다 */
        b = aimButton(buttonSeat); let off; const gone = new Promise(r => { off = r; }), slid = slideButton(b, tk, off, buttonSeat);
        await Promise.race([slid, gone]);                // 버튼이 서기를 기다리지 않고 덱을 집는다
        if (tk !== job) return await slid;
        const G = new V3(deck.position.x, TOP + DH + 0.003, deck.position.z), h0 = holdC(), at = h0 === HOLD_C ? h0 : REST_C;      // 넘겨받을 때는 섞던 자리에서 떨어진 덱 자리 위에서
        palmUp(at, 300);                                 // 손바닥을 펴고 기다렸다가 덱이 얹히면 감싸 쥔다(쥔 채로 받으면 손가락이 덱을 뚫는다)
        await touch(WH, G, 220, { grip: 'hold', lift: 0.035 });
        stick(deck, WH, { minY: TOP + DH / 2 });
        G.set(at.x, at.y + DH / 2 + 0.003, at.z);
        await fig.reach(WH, G, 270, { grip: 'hold', lift: 0.03 }); await settleHand(WH, G, 0.01);
        unfollow(deck); restH(WH, 380); await sleep(60);
        const held = deckToHand(90); fig.reach(SH, stubGoal(at), 140, STUB_OPT);
        await held; restH(SH, 200); relook(); await slid;
      } finally { actH.L--; actH.R--; }
    } finally {
      busy--;
      if (gen === buttonGen) { if (!b) b = aimButton(buttonSeat); if (button.position.x !== b.x || button.position.z !== b.z) buttonSnap(b); }      // 끊겨도 버튼은 제자리에
    }
  },
  async dealHole(deals, players) {
    const tk = claim(); busy++;
    seen = players;
    try {
      if (plain()) { deckSnap(spots.deck, 0); await plainHole(deals, players); }
      else { await handsFree(); actH.L++; actH.R++; try { await pitchAll(deals, players, tk); } finally { actH.L--; actH.R--; } }
    } finally {
      busy--;
      for (const d of deals) {                       // 어떤 경우에도 계약 자세로 끝난다(다른 모듈이 가져간 카드는 건드리지 않는다)
        const c = players[d.seat].meshes[d.index];
        if (c && c.userData.dFly && !c.userData.dFly.dead) place(c, P3D.holePose(d.seat, d.index));
      }
    }
  },
  async dealBoard(cardIds, startIndex, boardCards, opt) {
    if (boardCards && !Array.isArray(boardCards) && boardCards.length === undefined) { opt = boardCards; boardCards = opt.boardCards || []; }   // (ids, start, {run}) 꼴
    const run = !!(opt && opt.run);
    const tk = claim(); busy++;
    const cards = { list: [], burn: null, pushed: false }; let late = false;
    boardRef = boardCards;
    const lay = () => { for (let k = 0; k < cardIds.length; k++) if (cards.list[k] && !cards.list[k].userData.disposed) place(cards.list[k], P3D.boardPose(startIndex + k)); };
    try {
      if (plain()) { deckSnap(spots.deck, 0); await plainBoard(cardIds, startIndex, boardCards); cards.pushed = true; }
      else {
        await handsFree(); actH.L++; actH.R++; let rest = null;
        const free = () => { actH.L--; actH.R--; };
        try { rest = await boardFull(cardIds, startIndex, boardCards, tk, cards, run); } finally { if (!rest) free(); }
        late = true; busy++;
        trail = rest().catch(e => { console.error(e); }).then(() => { trail = null; free(); busy--; lay(); if (!busy) relook(); });
        await sleep(cardIds.length > 1 ? 90 : 160);              // 위 카드 줄이 따라 바뀔 만큼만
      }
    } finally {
      busy--;
      for (const c of boardCards) if (c && !c.userData.jumbo) Cards.setJumbo(c, true);
      if (!late) for (const c of cards.list) if (c) unfollow(c);      // late: 손질하는 손에 물려 있을 수 있다
      if (cards.burn) unfollow(cards.burn.card);
      if (!cards.pushed) {                           // 도중에 끊겼다: 남은 일을 그 자리에서 마친다
        if (!cards.burn) { const b = drawCard(0); burned.push(b); cards.burn = { card: b, pose: burnPose(burned.length - 1) }; }
        for (let k = 0; k < cardIds.length; k++) { if (!cards.list[k]) cards.list[k] = drawCard(cardIds[k]); boardCards.push(cards.list[k]); }
        place(cards.burn.card, cards.burn.pose);
        for (let k = 0; k < cardIds.length; k++) place(cards.list[k], P3D.boardPose(startIndex + k));
      }
      else if (cards.burn) { if (!cards.burn.card.userData.disposed) place(cards.burn.card, cards.burn.pose); if (!late) lay(); }
      for (let k = 0; k < boardCards.length; k++) { const c = boardCards[k]; if (c) { Cards.setJumbo(c, true); c.scale.setScalar(P3D.BOARD_SCALE); } }
    }
  },
  /* 올인 쇼다운: 다들 보드 옆으로 던진 패를 딜러가 제 칸(P3D.showPose)에 반듯이 놓는다 */
  async square(players) {
    const hs = players.map(p => ({ cs: p.meshes.filter(m => m && !m.userData.disposed), to: [0, 1].map(i => P3D.showPose(p.seat, i)) })).filter(h => h.cs.length === 2); if (!hs.length) return;
    claim(); busy++;
    try {
      if (!plain()) {
        await handsFree(); actH.L++; actH.R++; fig.lookAt(spots.board(2));
        const on = sg => hs.filter(h => { const x = (h.to[0].x + h.to[1].x) / 2; return Math.abs(x) < 0.05 ? sg === (WH === handSide(1) ? 1 : -1) : x * sg > 0; });      // 보드 앞 가운데 것은 작업 손이
        try { await Promise.all([1, -1].map(sg => { const l = on(sg); return l.length ? squareSide(handSide(sg), l) : null; })); } finally { actH.L--; actH.R--; }
      }
    } finally { busy--; for (const h of hs) h.cs.forEach((c, i) => { if (!c.userData.disposed) place(c, h.to[i]); }); }
  },
  muck(player) {
    const list = player.meshes.filter(m => m && !m.userData.disposed && mucked.indexOf(m) < 0);
    if (!list.length) return Promise.resolve();
    const simple = plain(), jobs = [], tos = [];
    if (simple) Sfx.play('cardSlide', { pos: spots.muck });
    list.forEach((m, i) => {
      const to = muckPose(mucked.length);
      mucked.push(m); tos.push(to);
      Cards.setBend(m, null); P3D.killTweens(m);
      if (m.parent !== scene) scene.attach(m);
      if (simple) { unfollow(m); if (m.userData.dFly) m.userData.dFly.dead = true; jobs.push(tween(m, Object.assign({ s: 1 }, to), 420, { arc: 0.03, delay: i * 60 })); }
    });
    if (simple) return Promise.all(jobs);
    let cx = 0, cz = 0;
    for (const m of list) { cx += m.position.x / list.length; cz += m.position.z / list.length; }
    const h = tipOK(WH, cx, cz) ? WH : tipOK(SH, cx, cz) ? SH : WH;                  // 제 쪽 손으로(덱 손이면 덱을 잠깐 내려놓는다)
    const sd = cx > 0.3 ? 'L' : cx < -0.3 ? 'R' : ''; if (sd) over[sd]++; muckQ++;
    const e = { list, tos, x: cx, z: cz, done: false }; mq.push(e);
    if (betJob && window.Actors && Actors.pushIn && player.betGroup && !tipOK(WH, cx, cz) && !tipOK(SH, cx, cz)) e.push = pushOn(e, player).catch(q => { console.error(q); });
    const run = line.L.then(async () => { if (!e.done && await muckFull(list, tos, h, player, false, e) === MISS) await muckFull(list, tos, h, player); }).catch(e => { console.error(e); }).then(() => { mq.splice(mq.indexOf(e), 1); if (sd) over[sd]--; muckQ--; });       // 먹은 한 번에 한 손만
    line.L = line.R = run;
    return run;
  },
  async collectBets(bettors, potTotal, ante) {       // ante: 판을 열며 앤티만 걷는다(곧이어 카드를 돌린다 — 보드를 깔 채비가 아니다)
    const tk = claim(); busy++;
    try {
      if (plain()) {
        if (betJob) await shut(betJob);
        let acc = potGroup.userData.amount || 0;
        await Promise.all(bettors.map((p, i) => {
          const amt = p.betGroup.userData.amount || 0; acc += amt;
          return Chips.transfer(p.betGroup, potGroup, 0, acc, { amount: amt, ms: 420, style: 'slide', sound: i === 0 });
        }));
      } else { await collectFull(bettors, tk); if (ante) raked = false; }
    } finally {
      busy--;
      for (const p of bettors) if (p.betGroup.userData.amount) Chips.setStack(p.betGroup, 0);
      Chips.setStack(potGroup, potTotal);
    }
  },
  async pullUnused(boardCards, idx) {
    idx = idx.filter(i => boardCards[i] && !boardCards[i].userData.disposed).sort((a, b) => a - b);
    if (!idx.length || pulled) return;
    claim(); busy++;
    try {
      if (!plain()) { await handsFree(); actH.L++; actH.R++; try { await pullFull(boardCards, idx); } finally { actH.L--; actH.R--; } }
    } finally {
      busy--; pulled = true;
      for (const i of idx) { const c = boardCards[i], b = P3D.boardPose(i); if (c && !c.userData.disposed) place(c, Object.assign({}, b, { z: b.z - PULL })); }
    }
  },
  /* dead = 진 패를 깔아 둔 사람들: 팟이 갈 길을 막는 패는 먼저 걷는다 */
  /* 올인 쇼다운에서 진 패들: 길을 막든 아니든 먼저 다 엎어 걷는다(이긴 패만 남는다) */
  /* 올인 쇼다운에서 진 패: 딜러가 보드 옆에 놓인 그 자리에서 엎는다(걷는 것은 판을 치울 때). 두 손이 저마다 제 쪽 줄을 맡는다 */
  async bury(dead) {
    const hs = dead.map(p => ({ cs: p.meshes.filter(m => m && !m.userData.disposed && mucked.indexOf(m) < 0) })).filter(h => h.cs.length); if (!hs.length) return;
    claim(); busy++;
    try {
      if (!plain()) {
        await handsFree(); actH.L++; actH.R++; fig.lookAt(spots.board(2));
        const on = sg => hs.filter(h => { const x = h.cs.reduce((a, c) => a + c.position.x, 0) / h.cs.length; return Math.abs(x) < 0.05 ? sg === (WH === handSide(1) ? 1 : -1) : x * sg > 0; });
        try { await upTo(Promise.all([1, -1].map(sg => { const l = on(sg); return l.length ? flipSide(handSide(sg), l) : null; })), 6000); } finally { actH.L--; actH.R--; }
      }
    } finally { busy--; for (const h of hs) h.cs.forEach((c, k) => { if (!c.userData.disposed) { c.rotation.x = HALF; c.rotation.z = 0; c.position.y = TOP + 0.0012 + k * 0.0008; } }); }
  },
  async award(payouts, players, dead) {
    let tk = claim(), way = null; busy++;
    seen = players;
    try {
      if (plain() || !payouts.length) {
        let remaining = potGroup.userData.amount || 0;
        for (const w of payouts) {
          const p = players[w.seat];
          remaining = Math.max(0, remaining - w.amount);
          await Chips.transfer(potGroup, p.stackGroup, remaining, (p.stackGroup.userData.amount || 0) + w.amount, { amount: w.amount, ms: 600, style: 'push', sound: true }); Chips.neat(p.stackGroup);      // 받은 사람 손도 쉰다: 밀려온 모양 그대로 새 카드를 덮고 있지 않게
        }
      } else {
        await handsFree(); const snug = payouts.length === 1 && Chips.footprint(potGroup) > LOOSE ? Chips.pack(potGroup, wall) : null; tightR = snug ? snug.r : 0; tightAt = snug && snug.at;
        if (giant() || dead && (dead.length || payouts.some(w => { const p = players[w.seat]; return p.tabled || p.shown && !p.mucked; }))) { const b = blockers(payouts, players, dead || []); way = b.way; if (b.hit.length) { await Promise.all(b.hit.map(p => this.muck(p))); await handsFree(); } }
        actH.L++; actH.R++; try { await awardFull(payouts, players, tk, way); } finally { actH.L--; actH.R--; } }
    } finally { busy--; tightR = slim = train = 0; ghost = tightAt = null; Chips.setStack(potGroup, 0); if (tk === job && !plain()) relook(); }
  },
  /* 칩을 산 사람에게 트레이에서 꺼내 밀어 준다. 여럿이면 차례로(begin = 그 사람 차례가 되면) */
  sell(p, n, begin, mute) {
    let go; const next = new Promise(r => { go = r; }); sellQ++;
    const run = sellLine.then(() => { sellQ--; if (begin) begin(); return sellOne(p, n, go, mute); }).finally(go); sellLine = next; return run;
  },
  async cleanup(players, boardCards) {
    const tk = claim(); busy++;
    seen = players; boardRef = boardCards;
    try {
      finishScoop();
      const all = new Set(), clusters = [], hands = [], live = m => m && !m.userData.disposed;
      for (const p of players) { const l = p.meshes.filter(live); l.owner = p; hands.push(l); for (const m of p.meshes) if (m) all.add(m); p.meshes = []; }
      const board = boardCards.filter(live);
      for (const m of boardCards) all.add(m);
      boardCards.length = 0; pulled = false;
      Chips.setStack(potGroup, 0);
      gazeSeat = -1; clearTimeout(nag);
      if (!plain()) await handsFree();               // 걷던 먹 카드는 마저 걷고 시작한다
      for (const m of burned) all.add(m);
      for (const m of mucked) all.add(m);
      const inMuck = m => mucked.indexOf(m) >= 0 && Math.hypot(m.position.x - spots.muck.x, m.position.z - spots.muck.z) < 0.07;
      const pile = mucked.filter(m => live(m) && inMuck(m)), burnL = burned.filter(live);
      for (const hnd of hands) { const own = hnd.filter(m => live(m) && !inMuck(m)); if (own.length) clusters.push({ kind: 'hand', cards: own, x: own[0].position.x, owner: hnd.owner }); }
      if (board.length) clusters.push({ kind: 'board', cards: board });
      if (burnL.length) clusters.push({ kind: 'burn', cards: burnL });
      if (pile.length) clusters.push({ kind: 'muck', cards: pile });
      mucked = []; burned = [];
      const list = []; for (const m of all) if (!m.userData.disposed) list.push(m);
      if (plain() || !list.length) {
        for (const m of list) discard(m);
        onTable = 0; setDeck(52);
        if (plain()) deckSnap(spots.deck, 0);
        return;
      }
      scooping = list;
      actH.L++; actH.R++;
      try { await scoopFull(clusters, tk); } finally { actH.L--; actH.R--; }
    } finally { busy--; finishScoop(); onTable = 0; setDeck(52); }
  },
  announce(kind, d) {
    clearTimeout(nag);
    if (kind === 'newHand') { gazeSeat = -1; if (d.handNo === 1) { call('시작하겠습니다', 1, 1500); if (!plain()) { eyes.on = false; greet = 1700; fig.warm(1); } } }
    else if (kind === 'turn') {
      gazeSeat = d.player.seat;
      if (!busy) relook();
      if (d.player.isHuman && !Game.auto) nag = setTimeout(() => { if (!(window.Phone && Phone.called)) call('손님, 차례입니다', 1, 1800); }, 12000 * Math.max(P3D.speed, 0.05));
    } else if (kind === 'action') {
      const r = d.result;
      if (r.type === 'raise') call(r.allIn ? '올인, ' + fmt(r.to) : (r.opened ? '벳 ' : '레이즈 ') + fmt(r.to), r.allIn ? 3 : 2, 1500);
      else if (r.type === 'call' && r.allIn) call('올인 콜', 3, 1500);
      beginCollect(d.player, r);
    } else if (kind === 'street') { gazeSeat = -1; call(d.name, 2, 1300); }
    else if (kind === 'allin') { gazeSeat = -1; call('올인, 패를 열어 주세요', 3, 1800); if (!busy) fig.lookAt(spots.board(2)); }
    else if (kind === 'showdown') { gazeSeat = -1; call('쇼다운, 패를 열어 주세요', 3, 1800); }
    else if (kind === 'table') { lastSay = -1e9; call(holeName(d.cards) + (d.allIn ? '' : ' 테이블링'), 4, 2200); }        // 내가 패를 깔면 무슨 패인지 불러 준다(올인 쇼다운은 다 까는 것이라 패 이름만)
    else if (kind === 'win') {
      const res = d.res, ws = d.winners || [];
      const top = res && res.contested && res.scores ? res.scores.find(s => s.seat === res.top) : null;
      /* 한 팟을 여럿이 가를 때만 '나눕니다'. 팟마다 주인이 다르면(사이드 팟) 메인 팟을 가져간 사람을 부른다 */
      const main = res && res.contested && res.pots && res.pots[0] ? res.pots[0].winners : null, ms = main ? main.map(i => ws.find(p => p.seat === i)).filter(Boolean) : ws;
      const text = ms.length > 1 ? '팟을 나눕니다' + (top ? ' · ' + top.name : '') : ms.length ? who(ms[0]) + (top ? ', ' + top.name : '') + ' 승' : '';
      if (text) call(text, 4, 3600);
      if (ms.length) { gazeSeat = ms[0].seat; fig.warm(0.7); if (!busy) relook(); }
    }
  },
  say(text, ms) {
    if (!sayEl) return;
    sayEl.textContent = text; sayEl.hidden = false;
    sayW = sayEl.offsetWidth; sayTop = (parseFloat(document.documentElement.style.getPropertyValue('--topH')) || 60) + 10;
    clearTimeout(sayTimer);
    const left = (ms || 1800) * Math.max(P3D.speed, 0.05); sayEnd = performance.now() + left; sayTimer = setTimeout(unsay, left);
    if (!(window.Voices && Voices.deal && Voices.deal(text)) && !plain() && fig.talk && performance.now() > voiceEnd) fig.talk(text);      // 소리가 없어도 입은 움직인다
  },
  hush() { clearTimeout(sayTimer); if (sayEl) sayEl.hidden = true; lastSay = -1e9; },      // 하던 말을 거둔다(사람들이 바뀔 때)
};
})();
