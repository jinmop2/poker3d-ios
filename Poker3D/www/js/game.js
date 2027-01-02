/* game.js — 한 판의 진행(규칙은 Engine.Hand, 연출은 Dealer/Actors/Squeeze 에 맡김)과 HUD.  전역: Game
 *
 *   Game.players[i]   좌석 i 의 사람. Engine.Hand 가 쓰는 필드(chips, bet, total, folded, allIn, inHand, cards …) 외에
 *                     name, isHuman, style, stackGroup, betGroup, meshes[2](홀 카드 객체), peeked[2](내가 그 카드를 봤는지),
 *                     lastAction, shown, won, out, figure(Actors 가 넣음), tag(이름표 DOM)
 *   Game.hand         진행 중인 Engine.Hand
 *   Game.boardCards   공용 카드 객체들
 *   Game.openN        그 가운데 테이블 위에 앞면으로 다 펼쳐진 장수(위 카드 줄·족보·반응은 이것을 따른다)
 *   Game.revealed     쇼다운으로 패가 공개됐는지
 *   Game.turn         차례인 좌석(-1 = 없음)
 *   Game.auto         true 면 내 자리도 컴퓨터가 둔다(테스트용). 켜는 순간 기다리던 내 차례·다음 판·대화 상자도 알아서 넘어간다
 *   Game.pending(a)   내 차례일 때만 있는 함수. a = {type:'fold'|'check'|'call'|'raise', to}
 *   Game.waitNext()   판이 끝나 '다음 판'을 기다릴 때만 있는 함수
 *   Game.init(saved) / Game.run() / Game.updateHUD() / Game.fmt(n)
 *
 *  추가(2라운드 — HUD·편의 기능. 다른 모듈을 부르는 시점·인자는 그대로다):
 *   Game.opts = { stake(캐시 테이블 번호), autoNextMs(결과를 보여 주고 다음 판으로 저절로 넘어가기까지), follow, speed }   설정(main.js 가 Game.setOpt 로 바꾼다)
 *   Game.setOpt(key, value)      follow: 차례인 사람 쪽으로 고개 돌리기(View.autoFollow)
 *                                speed: P3D.speed 의 기준값('빨리 넘기기'가 끝나면 이 값으로 되돌린다)
 *   Game.stats = { hands, won, best }   이번 자리에서 한 판 수 / 내가 딴 판 수 / 가장 크게 딴 금액
 *   Game.log[]                   진행 기록 {t:글, c:종류}. 화면의 '진행 기록' 서랍(#logList)과 같은 내용
 *   Game.toast(text[, low])      가운데 위에 잠깐 뜨는 한 줄 알림(low = 세로 화면에서 비어 있는 테이블 한가운데에)
 *   Game.opts.seats / chair      인원(5|9)과 내 의자 번호(P3D.PLACES). 판과 판 사이에 바뀐다(reseat)
 *   Game.names(n, k)             n 인 테이블에서 내가 k 번 의자에 앉을 때 의자마다 앉는 사람 이름
 *   Game.requestRestart()        이번 판이 끝나면 모두 처음 칩으로 새 게임
 *   Game.layout()                HUD 높이를 다시 재서 카메라 구도·이름표 한계에 반영(창 크기·글꼴이 바뀌면 자동으로 불린다)
 *   player.actKind               마지막 행동의 종류('fold'|'check'|'call'|'raise'|'allin'|'blind'|'muck'|'out'|'') — 이름표 색
 *   player.wonAmt / side         이번 판에 딴 금액(이름표 표시용) / 사이드팟만 땄는가
 *
 *  추가(3라운드 — 보드 가독성 · 앱식 베팅 금액 · 올인 쇼다운):
 *   Game.opts.lean / Game.setOpt('lean', bool)   바닥 카드가 깔릴 때 잠깐 숙여 보기(View.lean). 동작 줄이기에서는 하지 않는다
 *   Game.lookBoard(on?)          3D 보드를 가까이 본다 / 돌아온다(인자 없으면 토글). 3D 보드나 위쪽 바닥 카드 줄을 누르거나 B 키. Game.boardLook → bool
 *   Game.runout → bool           올인 런아웃 중(베팅이 닫힌 채 남은 카드를 깐다). 이때 Game.revealed 도 true
 *   Game.odds → null | { pct:{좌석:%}, eq:{좌석:0~1}, exact:bool, side:{좌석:%} }   런아웃 중 공개된 패들의 승률(비기면 몫만큼). 남은 카드가 두 장 이하면 전수 계산
 *   Game.calcOdds(players, board) → 위와 같은 객체(Engine.evalHand 만 쓴다)
 *   Game.sizing() → null | { kind:'open'|'raise'|'bet', minTo, maxTo, val, list:[{key, label, to, ok}] }   내 차례의 베팅 금액 조절 상태(점검용)
 *   Game.setRaise(amount)        내 차례의 레이즈 금액을 정한다(칩 단위로 맞추고 Hand.legal 범위로 자른다)
 *   player.tag 의 다섯째 줄(.eq)  런아웃 중 승률
 *  바뀐 것: '카드 쪼기' 단추(#peekBtn)는 없다 — 내 3D 카드를 누르는 것은 squeeze.js 가 직접 받고, HUD 의 작은 카드(#myCards)와 S 키는 Squeeze.toggle().
 *   올인 쇼다운 순서: Squeeze.exit → Dealer.collectBets → P3D.setLanes(보드 양옆의 자리) → Dealer.announce('allin', {seats}) → 다들 잇달아 Actors.showCards(p, {allIn:true}) 로 보드 옆에 패를 던진다
 *     (마지막 공격자부터 시계 방향, 내 패 포함) → 승률 표시 → Dealer.square 로 반듯이 → 남은 거리마다 Dealer.dealBoard(cards, start, boardCards, {run:true}) → 평소 쇼다운. 리버에서 콜된 올인도 같은 자리에 깐다.
 *   옛 dealer.js / actors.js 와도 돌아가게, 연출이 끝난 뒤 카드가 계약 자세(P3D.boardPose / P3D.showPose, 점보 그림)에 있지 않으면
 *   game.js 가 그 자리로 옮겨 놓는다(fixBoard / fixShown — 새 모듈이 계약대로 놓으면 아무 일도 하지 않는다).
 *
 * HUD 구조(index.html): 위 #top(블라인드·남은 시간 #clock · 바닥 카드 줄 #boardBtn · 도구) / 가운데 위 #center(정면 보기 → 알림) / 아래 #hud(내 카드·칩·상태, 행동 단추).
 * 베팅 금액(#raiseBox): 넓은 화면은 조작부 안에 늘 보이고, 좁은 화면은 '레이즈'를 누르면 열린다 — 세로 휴대폰은 #hud 안에 한 줄로 끼어들어
 * (HUD 가 커진 만큼 카메라 구도를 다시 잡아 내 카드를 가리지 않는다), 그 밖에는 행동 단추 위 오른쪽에 뜬다(내 카드·보드 밖).
 * squeeze.js 는 #hud.offsetHeight 를 재서 그 위에 자기 단추를 띄운다. 금액 조절을 열면 쪼기는 덮고, 쪼기에 들어가면 금액 조절은 닫힌다.
 */
(function () {
'use strict';
let SB = 10, BB = 20;
const START_CHIPS = 2000;
/* 블라인드 구조: 정해진 시간(실제로 흐른 시간, 판 사이에만 오른다)마다 다음 단계로. 'fixed' 는 오르지 않는다 */
/* 대회식 블라인드 사다리: 빅 블라인드가 20 → 30 → 40 → 60 → 80 → 100 → 120 → 160 → 200 → 250 → 300 → 400 → 500 → 600 → 800 → 1,000 → … 로
 * 끝없이 이어진다(100 부터의 열 단계가 열 배씩 되풀이). 스몰은 그 절반 */
const BB_STEPS = [20, 30, 40, 60, 80, 100, 120, 160, 200, 250, 300, 400, 500, 600, 800];
/* 캐시 테이블 넷(뱅크롤 사다리). need = 지갑과 칩을 합쳐 이만큼 되면 열린다(한 번 열리면 그대로: LADDER.top). 그 절반이면 한 번 앉아 볼 수 있다. from = 블라인드가 오를 때 이어지는 사다리의 자리.
 * grade = 그 테이블 손님들의 실력(-1 허술 ~ +1 빈틈없음, Engine.graded). GRAD = 맨 위 테이블에서 이만큼 모으면 졸업 */
const STAKES = [{ name: '일반석', sb: 10, bb: 20, need: 0, from: 0, grade: -1 }, { name: '중급석', sb: 25, bb: 50, need: 20000, from: 3, grade: -0.4 }, { name: '고급석', sb: 50, bb: 100, need: 80000, from: 5, grade: 0.25 }, { name: 'VIP석', sb: 100, bb: 200, need: 200000, from: 8, grade: 0.8 }];
const GRAD = 500000, LADDER = (() => { let o = null; try { o = JSON.parse(localStorage.getItem('p3d.ladder') || 'null'); } catch (e) {} return { top: o && o.top | 0 || 0, grad: !!(o && o.grad) }; })();
const ladderSave = () => { try { localStorage.setItem('p3d.ladder', JSON.stringify(LADDER)); } catch (e) {} };
let stake = 0;               // 지금 앉은 캐시 테이블(고른 값은 G.opts.stake — 판과 판 사이에 옮긴다)
const plain = () => T.on || (window.Net && (Net.on || Net.want));           // 토너먼트와 친구 테이블은 늘 10/20 에서 시작한다
const levelAt = i => { const s = plain() ? 0 : stake; return s && !i ? [STAKES[s].sb, STAKES[s].bb] : ladder(i + STAKES[s].from); };
/* 바이인은 지금 블라인드의 50·100·200BB. 블라인드가 올라 그럴 돈이 없으면 그 테이블의 처음 블라인드로 세고(앉으면 블라인드도 처음부터 — fitSeat), 그래도 모자라면 더 낮은 테이블(내려갈 때는 그 테이블이 열리는 금액까지 있어야 한다) */
const buyAt = i => i === stake && Wallet.options(BB).length ? BB : STAKES[i].bb;
const seatFor = i => { if (i > 0 && !Wallet.options(buyAt(i)).length) do i--; while (i > 0 && !(canStake(i) && Wallet.options(buyAt(i)).length)); return i; };
const buyIn = () => plain() ? START_CHIPS : 100 * STAKES[stake].bb;                                       // 새로 앉는 사람의 칩(100BB)
const ladder = i => { const bb = i < 5 ? BB_STEPS[i] : BB_STEPS[5 + (i - 5) % 10] * Math.pow(10, Math.floor((i - 5) / 10)); return [Math.max(5, Math.round(bb / 2 / 5) * 5), bb]; };
const LEVELS = { get length() { return 1e9; } };
const STRUCTURES = {
  fixed: { name: '고정', min: 0, step: 1 },
  deep: { name: '딥', min: 10, step: 1 },
  regular: { name: '일반', min: 6, step: 1 },
  turbo: { name: '터보', min: 3, step: 1 },
  hyper: { name: '하이퍼', min: 1.5, step: 1 },
};
const blind = { level: 0, t0: 0, base: 0 };
/* 사람 번호(id): 0 = 나, 1~4 = 늘 있는 네 사람, 5~8 = 9인일 때 함께 앉는 네 사람. RING[인원][의자] = 거기 앉는 사람.
 * 내가 k 번 의자로 가면 거기 있던 사람과 자리를 맞바꾼다(chairs) */
const NAMES = ['나', '민준', '서연', '도윤', '하은', '태오', '유나', '강민', '소희'];
const RING = { 5: [0, 1, 2, 3, 4], 9: [0, 1, 8, 3, 4, 5, 2, 7, 6] };
const chairs = (n, k) => { const c = RING[n].slice(); c[0] = c[k]; c[k] = 0; return c; };
/* 캐시 테이블마다 앉아 있는 사람이 다르다: LOOKS[테이블][사람 번호] = 모습(Actors.CAST 의 번호), CROWD = 이름. 남녀가 앉는 차례는 같다. 토너먼트와 친구 테이블은 첫 테이블의 모습에서 시작한다 */
const LOOKS = [[0, 1, 2, 3, 4, 5, 6, 7, 8], [0, 5, 6, 7, 8, 1, 2, 3, 4], [0, 3, 8, 5, 2, 7, 4, 1, 6]];
const CROWD = [NAMES, ['나', '재훈', '지아', '성호', '은채', '기태', '보라', '찬우', '미나'], ['나', '형준', '세영', '경민', '다인', '영재', '혜진', '세훈', '수진']];
const tableNo = () => plain() ? 0 : stake;
const people = [];           // 사람 번호 → 선수 객체. 자리를 옮기거나 인원을 바꿔도 칩과 읽힌 버릇이 그 사람을 따라간다
const SUIT_WORDS = ['스페이드', '하트', '다이아몬드', '클로버'];
const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('ko-KR');
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const { sleep, seats } = P3D;

let autoPlay = false;
const G = window.Game = {
  get SB() { return SB; }, get BB() { return BB; }, get tourney() { return T; }, START_CHIPS, STRUCTURES, LEVELS, STAKES, blind, get stake() { return stake; }, get wantBB() { return plain() ? 20 : buyAt(human().chips > 0 ? G.opts.stake : seatFor(G.opts.stake)); },
  players: [], hand: null, handNo: 0, dealer: 0, turn: -1, boardCards: [], openN: 0, revealed: false,
  pending: null, waitNext: null,
  opts: { autoNextMs: 3200, follow: 1, speed: 1, lean: true, blinds: 'regular', mode: 'cash', seats: 5, chair: 0, stake: 0 },
  runout: false, odds: null, boardLook: false,
  /* 끝까지 친 판 수(치던 판은 아직 세지 않는다) */
  get played() { return Math.max(0, G.handNo - (G.hand && !handOver ? 1 : 0)); },
  stats: { hands: 0, won: 0, best: 0 },
  log: [],
};
Object.defineProperty(G, 'auto', {
  enumerable: true,
  get() { return autoPlay; },
  set(v) {
    autoPlay = !!v;
    document.body.classList.toggle('auto', autoPlay);
    if (!autoPlay) return;
    if (G.pending) G.pending(Engine.decide(G.hand, 0, human().style));
    else if (G.waitNext) G.waitNext();
    if (dlgDone) dlgDone('new');
  },
});
const human = () => G.players[0];

const ui = {};
const L = { top: 58, hud: 92, compact: false, short: false, port: false, stack: false, gap: false };     // 재어 둔 HUD 치수와 배치 종류
let turnCtx = null;          // 내 차례 동안: { legal, raise: 금액 조절 상태(buildRaise) | null, open, eff }
let boardSeen = 0, winFive = null, clampAt = 0, tableView = false;
const moved = [];            // game.js 가 계약 자세로 직접 옮겨 놓은 카드(옛 dealer/actors 대비) — 걷기 전에 크기·그림을 되돌린다
const BOARD_C = P3D.V(0, P3D.TOP, 0), tableAt = P3D.V(0, P3D.TOP, 0), sp = { x: 0, y: 0, visible: false };
/* 보드가 차지하는 네모의 반(가장자리 여유 조금) */
const BOARD_X = 2 * P3D.BOARD_GAP + P3D.BOARD_SCALE * 0.0365 + 0.016, BOARD_Z = P3D.BOARD_SCALE * 0.051 + 0.01;
const keepAt = new THREE.Vector3();
const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const bbStr = n => { const v = n / BB; return (v >= 100 ? fmt(v) : Math.round(v * 10) / 10) + 'BB'; };
let pre = null;              // 미리 선택: { type:'cf' } | { type:'call', amt } — 이번 베팅 라운드의 내 다음 차례에 쓴다. 콜은 금액이 달라지면, 전부 다음 카드가 깔리면 풀린다
const quietly = fn => { const q = modeQuiet; modeQuiet = true; try { fn(); } catch (e) {} modeQuiet = q; };      // 알림 없이 설정을 바꾼다
let decided = false, running = false, modeQuiet = false, handOver = false, restartAsked = false, ff = false, dlgDone = null;
let offer = null, offered = false;            // 안 보여 줘도 되는 내 패를 오픈할지 고르는 중 { t, ms, done } / 이번 판에 물어봤는가
let nextT = -1, toastT = 0, titleKeep = '';

function setupPlayers(saved) {
  const n = seats.length, C = chairs(n, P3D.place), who0 = saved && (saved.who || (saved.chips && saved.chips.length === 5 ? RING[5] : null));
  G.players = seats.map((s, i) => {
    const id = C[s.place], t = tableNo(), look = LOOKS[t][id], old = people[id], k = who0 && saved.chips ? who0.indexOf(id) : -1;
    const p = people[id] = Object.assign(old || {
      id, name: CROWD[t][id], look: look === id ? 0 : look, isHuman: id === 0, chips: k >= 0 && saved.chips[k] >= 0 ? saved.chips[k] : buyIn(), tilt: 0,
      style: id && Engine.PERSONAS && Engine.PERSONAS[look - 1] ? Engine.PERSONAS[look - 1] : { aggr: 0.8 + Math.random() * 0.5, tight: (Math.random() - 0.5) * 0.06 },
      wonAmt: 0,
    }, { seat: i, bet: 0, total: 0, folded: false, allIn: false, acted: false, inHand: false, cards: [], meshes: [], peeked: [false, false], lastAction: '', actKind: '', shown: '', won: false, mucked: false,
      stackGroup: Chips.makePile(s.stack, s.pileH, { cols: s.cols, start: id ? [10, 16, 20, 20] : 0, side: id ? -1 : 1 }), betGroup: Chips.makePile(s.bet, s.heading) });
    p.out = p.chips <= 0;
    Chips.setStack(p.stackGroup, p.chips);
    {                                                          // 내 이름표는 올인 쇼다운에서 보드 옆에 놓인 내 패에만 붙는다
      p.tag = document.createElement('div'); p.tag.className = 'tag'; p.tag.hidden = p.isHuman; p.lane = false;
      p.tag.innerHTML = '<div class="nm"><span></span><i class="pos" hidden>D</i><i class="dots"><b></b></i><em class="mood">욱함</em><b class="amt"></b><i class="pos bl"></i></div><div class="ch"></div><div class="act"></div><div class="hc"></div><div class="eq"></div>';
      p.tag.firstChild.firstChild.textContent = who(p);
      p.tagW = 96; p.tagH = 58; p.dock = 0; p.tagX = p.tagY = p.tagF = p.vx = p.drawX = p.lowTag = undefined; p.veil = false; p.veilT = 0;
      /* 깐 패 옆 자리(런아웃·쇼다운 동안 이름표가 내려앉는 곳): 깔린 두 장의 가운데에서 그 사람 쪽으로 한 뼘 */
      const a = P3D.showHome(i, 0), b = P3D.showHome(i, 1), cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, d = Math.hypot(s.body.x - cx, s.body.z - cz) || 1;
      p.showAt = P3D.V(cx + (s.body.x - cx) / d * 0.09, P3D.TOP, cz + (s.body.z - cz) / d * 0.09);
      ui.labels.appendChild(p.tag);
    }
    return p;
  });
  if (!saved) { G.dealer = Math.floor(Math.random() * n); return; }
  G.dealer = saved.dealer != null && saved.dealer < n && (saved.chips || []).length === n ? saved.dealer : Math.floor(Math.random() * n);
  G.handNo = saved.handNo ? saved.handNo : 0;
  if (saved.stats) Object.assign(G.stats, saved.stats);
}
function refreshChips(p) { Chips.setStack(p.stackGroup, p.chips + (p.late || 0) - (p.owed || 0)); Chips.setStack(p.betGroup, p.bet + (p.held || 0) + (p.dead || 0) - (p.late || 0) + (p.owed || 0)); }      // dead = 빅 블라인드 앤티: 블라인드와 한 더미로 내놓았다가 첫 베팅이 걷힐 때 팟으로 간다

/* ───────────── 작은 도우미 ───────────── */
function setText(el, s) { if (el._t === s) return false; el._t = s; el.textContent = s; return true; }
function setHTML(el, s) { if (el._t === s) return false; el._t = s; el.innerHTML = s; return true; }
/* HUD 의 작은 카드. c: undefined = 빈 자리, null = 뒷면, 숫자 = 그 카드. 뒷면이 앞면으로 바뀌는 순간에만 한 번 뒤집히는 효과 */
function setMini(el, c, cls) {
  const key = (c === undefined ? 'x' : c === null ? 'b' : c) + '|' + (cls || '');
  if (el._k === key) return;
  const turned = typeof c === 'number' && el._k !== undefined && (el._k[0] === 'b' || el._k[0] === 'x');
  el._k = key;
  let cn = 'mini';
  if (c === undefined) { cn += ' blank'; el.textContent = ''; }
  else if (c === null) { cn += ' back'; el.textContent = ''; }
  else { const k = Cards.css(c); if (k.red) cn += ' red'; el.innerHTML = k.rank + '<span>' + k.suit + '\uFE0E</span>'; }
  el.className = cn + (cls ? ' ' + cls : '') + (turned ? ' flip' : '');
}
const cardHTML = c => { const k = Cards.css(c); return '<span class="c' + (k.red ? ' red' : '') + '">' + k.rank + k.suit + '\uFE0E</span>'; };
const cardsHTML = cs => cs.map(cardHTML).join('');
const spoken = c => { const k = Cards.css(c); return SUIT_WORDS[(c / 13) | 0] + ' ' + k.rank; };
const who = p => p.isHuman ? '나' : p.name;
const lostWord = () => T.on ? '탈락' : '칩 없음';            // 캐시 게임은 다시 사면 되고 친구 테이블은 다시 받으므로 탈락이 아니다

/* 알림은 한 줄뿐이라, 잇달아 오면 앞 글을 읽을 틈(1.3초)을 주고 차례로 보여 준다. 빈 글 = 지우기 */
const toastQ = []; let toastAt = -1e9, toastText = '', toastLow = '';
function toast(text, low) {                                    // low = 비어 있는 테이블 한가운데에(세로 화면에서는 위쪽 알림이 딜러의 얼굴과 말풍선에 걸린다)
  if (low) toastLow = text;
  if (!text) { toastQ.length = 0; clearTimeout(toastT); ui.hint.textContent = ''; ui.hint.classList.add('dim'); toastAt = -1e9; G.toastBox = null; return; }
  live(text);
  const h = ui.hint, wait = 1300 - (performance.now() - toastAt);
  if (h.textContent && toastText !== text && wait > 0) {
    if (!toastQ.includes(text)) toastQ.push(text);
    if (toastQ.length > 4) toastQ.shift();
    clearTimeout(toastT); toastT = setTimeout(toastNext, wait); return;
  }
  toastShow(text);
}
function toastShow(text) {
  const h = ui.hint, dot = text.indexOf(' · '); h.style.width = ''; h.textContent = toastText = text; h.classList.remove('dim'); toastAt = performance.now();
  const low = L.port && toastLow === text && !document.body.dataset.sheet && View.project(MIDDLE, sp); ui.center.style.top = low ? Math.round(low.y - 14) + 'px' : ''; toastLow = '';
  if (h.offsetHeight > 36) {
    if (dot > 0) h.replaceChildren(text.slice(0, dot), document.createElement('br'), text.slice(dot + 3));      // 두 줄로 접히면 가운뎃점에서 나눈다(첫 줄 끝에 점만 남지 않게)
    const g = document.createRange(); g.selectNodeContents(h); let w = 0; for (const b of g.getClientRects()) w = Math.max(w, b.width);
    const c = getComputedStyle(h), pad = parseFloat(c.paddingLeft) + parseFloat(c.paddingRight) + 3; if (w && w + pad < h.offsetWidth - 4) h.style.width = Math.ceil(w + pad) + 'px';      // 접힌 글의 폭에 맞춰 줄인다(양옆이 휑하지 않게)
  }
  const r = h.getBoundingClientRect(); G.toastBox = low ? null : { l: r.left, r: r.right, t: r.top, b: r.bottom };      // 딜러 말풍선과 머리 곁 이름표는 알림 밑으로 비킨다
  clearTimeout(toastT);
  toastT = setTimeout(toastNext, toastQ.length ? 1300 : 2400);
}
function toastNext() {
  if (toastQ.length) { toastShow(toastQ.shift()); return; }
  const h = ui.hint, left = 2400 - (performance.now() - toastAt); if (left > 60) { toastT = setTimeout(toastNext, left); return; }
  h.classList.add('dim'); G.toastBox = null; toastT = setTimeout(() => { h.textContent = ''; }, 450);
}
/* 이제 맞지 않게 된 알림(그 말이 든 것)을 거둔다. LATER = 골랐지만 이번 판 뒤에 바뀌는 것 */
const LATER = '이번 판 끝나고';
function untoast(part) {
  for (let i = toastQ.length; i--;) if (toastQ[i].includes(part)) toastQ.splice(i, 1);
  if (ui.hint.textContent.includes(part)) { toastAt = -1e9; clearTimeout(toastT); toastNext(); }
}
/* 화면 읽기 프로그램용 알림(보이지 않음). 이름표·알림 줄은 보는 사람용이고(aria-hidden), 읽어 줄 내용은 여기로만 보낸다 */
function live(text) { ui.live.textContent = ''; ui.live.textContent = text; }
function logLine(text, cls, html) {
  G.log.push({ t: text, c: cls || '' });
  if (G.log.length > 400) G.log.splice(0, 100);
  const list = ui.logList, stick = list.scrollTop + list.clientHeight >= list.scrollHeight - 30;
  const d = document.createElement('div');
  if (cls) d.className = cls;
  if (html) d.innerHTML = html; else d.textContent = text;
  list.appendChild(d);
  while (list.childNodes.length > 400) list.removeChild(list.firstChild);
  if (stick) list.scrollTop = list.scrollHeight;
}

/* ───────────── HUD ───────────── */
/* 이름표의 D 는 딜러가 버튼을 그 자리로 정말 옮긴 뒤에 붙는다 */
let btnOn = false;
const buttonOn = () => !!G.hand && !handOver && Dealer.buttonAt(G.hand.dealer);
/* 내가 본 카드로 지금 무엇이 되어 있는가: [글, 'made' | 'none' | ''] */
function myHandText(me, H, known) {
  if (me.folded && me.inHand) return ['폴드', 'none'];
  if (me.mucked || me.cards.length !== 2 || (me.meshes.length !== 2 && !(cleared && me.inHand)) || !known(0) || !known(1)) return ['', ''];      // 작은 카드가 비면 족보 글도 함께 지운다
  const B = seenBoard(), [a, b] = me.cards, ra = a % 13, rb = b % 13;
  if (B.length < 3) return ra === rb ? [Engine.RANKS[ra] + ' 포켓 페어', 'made'] : (a / 13 | 0) === (b / 13 | 0) ? ['같은 무늬', 'none'] : ['', ''];
  const all = me.cards.concat(B), sc = Engine.evalHand(all), cat = Engine.category(sc), name = Engine.handName(sc), full = Engine.ranked(sc), dr = B.length < 5 && cat < 4 ? drawText(all, B) : '';
  /* 바닥에만 있는 페어·트리플·포카드는 모두의 것이라 내 족보처럼 띄우지 않는다: 족보가 된 숫자를 내가 들고 있어야 내 것 */
  const n = {}; for (const c of all) n[c % 13] = (n[c % 13] || 0) + 1;
  const need = cat === 7 ? 4 : cat === 3 ? 3 : 2, made = Object.keys(n).map(Number).filter(r => n[r] >= need).sort((x, y) => y - x).slice(0, cat === 2 ? 2 : 1);
  const own = (cat < 4 || cat === 7 ? made.includes(ra) || made.includes(rb) : true) && (B.length < 5 || Engine.evalHand(B) !== sc);
  if (cat && !own) return [dr || '보드 ' + name, dr ? '' : 'none'];
  if (cat) return [dr && cat === 1 ? full + ' · ' + dr : full, 'made'];
  return dr ? [dr, ''] : [full, 'none'];
}
/* 한 장이면 완성되는 플러시 · 양쪽이 열린 스트레이트(내 카드가 들어간 것만) */
function drawText(all, B) {
  const n = [0, 0, 0, 0], m = [0, 0, 0, 0]; for (const c of all) n[c / 13 | 0]++; for (const c of B) m[c / 13 | 0]++;
  if (n.some((k, i) => k === 4 && m[i] < 4)) return '플러시 드로';
  const has = new Set(all.map(c => c % 13)), bd = new Set(B.map(c => c % 13));
  for (let lo = 0; lo <= 8; lo++) { const run = [lo, lo + 1, lo + 2, lo + 3]; if (run.every(x => has.has(x)) && !run.every(x => bd.has(x)) && lo + 4 <= 12 && lo >= 0) return '스트레이트 드로'; }
  return '';
}
function statusOf(me, H) {
  if (Net.on && Net.ended) return ['혼자 치던 테이블로 돌아가는 중', ''];
  if (Net.paused && !G.pending) return ['방장 화면 꺼짐', ''];
  if (!H) return [Net.guest ? '다음 판 기다리는 중' : '', ''];
  if (G.pending && turnCtx) return ['내 차례', 'mine'];
  if (offer) return me.won ? ['이겼어요', 'mine'] : ['졌어요', ''];
  if (handOver) return Net.on && me.out ? [lostWord() + ' · ' + fmt(Net.BUY) + '칩 리바이', ''] : ['', ''];
  if (me.out) return [lostWord(), ''];
  if (me.allIn && !decided) {                                 // 나보다 칩이 많은 사람끼리 더 걸었으면 그 몫(사이드 팟)은 내 것이 될 수 없다
    const pot = H.pots(), side = pot.pots.some(k => !k.eligible.includes(0)), mine = pot.pots.reduce((a, k) => a + (k.eligible.includes(0) ? k.amount : 0), 0);
    return ['올인' + (side ? ' · 딸 수 있는 팟 ' + fmt(mine) : ''), 'mine'];
  }
  return ['', ''];
}
/* 가로로 눕힌 휴대폰: 알림은 상단 줄에서 바닥 카드 줄과 도구 사이의 빈 곳에 */
function noteRoom() {
  const rs = document.documentElement.style, b = ui.boardBtn.getBoundingClientRect(); if (!b.width) return;
  const bl = b.right + 10, br = ui.tools.getBoundingClientRect().left - 10;
  rs.setProperty('--bx', Math.round((bl + br) / 2) + 'px'); rs.setProperty('--bw', Math.max(110, Math.round(br - bl)) + 'px');
}
function updateHUD() {
  const H = G.hand, me = human();
  setText(ui.handNo, String(G.handNo || 1));
  const mine = me.chips - (Lounge.here && !SeatCard.pending ? 0 : Lounge.late);      // 직원이 들고 오는 칩은 홀더가 놓이는 순간에 센다
  setText(ui.chips, fmt(mine));
  setText(ui.myBB, mine > 0 ? bbStr(mine) : '');
  setText(ui.myAct, me.bet ? '베팅 ' + fmt(me.bet) : '');
  const btn = btnOn = buttonOn(), isD = btn && H.dealer === 0 && me.inHand;
  if (ui.myPos.hidden === isD) { ui.myPos.hidden = !isD; ui.myPos.textContent = 'D'; ui.myPos.title = '딜러 버튼'; }

  const known = i => me.peeked[i];                 // 쪼아 봤거나 테이블에 깐 카드만(깔 때 tableHand 가 peeked 를 세운다)
  const said = [];
  for (let i = 0; i < 2; i++) {
    const has = me.cards[i] !== undefined && (me.meshes[i] || (cleared && me.inHand));
    setMini(ui.mini[i], !has ? undefined : known(i) ? me.cards[i] : null, (me.folded || me.mucked) && has ? 'off' : '');
    if (has) said.push(known(i) ? spoken(me.cards[i]) : '엎어 둔 카드');
  }
  const can = Squeeze.available();
  const cardsLabel = (said.length ? '내 카드: ' + said.join(', ') : '내 카드 없음') + (can ? Squeeze.active ? '. 누르면 덮어요' : '. 누르면 가까이 봐요' : '');
  if (ui.myCards._a !== cardsLabel) { ui.myCards._a = cardsLabel; ui.myCards.setAttribute('aria-label', cardsLabel); }
  const hn = H ? myHandText(me, H, known) : ['', ''];
  if (hn[1] === 'made' && !me.won && (offer || decided && G.revealed)) hn[1] = 'lost';      // 진 족보는 금색으로 띄우지 않는다
  setText(ui.myHand, hn[0]); if (ui.myHand._c !== hn[1]) { ui.myHand._c = hn[1]; ui.myHand.className = hn[1]; }
  /* 이번 판 결과: 칩이 건너온 뒤에 크게. 족보가 이미 내 카드 곁에 적혀 있으면 되풀이하지 않는다 */
  const d0 = H && decided && me.inHand && gained ? gained.d : 0;
  if (d0) { setText(ui.gain.children[0], (d0 > 0 ? '+' : '−') + fmt(Math.abs(d0))); setText(ui.gain.children[1], d0 > 0 && !hn[0].endsWith(gained.name) ? gained.name : ''); ui.gain.className = d0 > 0 ? 'up' : 'down'; }
  if (ui.gain.hidden === !!d0) ui.gain.hidden = !d0;

  if (ui.myCards._can !== can) { ui.myCards._can = can; ui.myCards.classList.toggle('can', can); ui.myCards.tabIndex = can ? 0 : -1; ui.myCards.setAttribute('aria-disabled', !can); }
  /* 아직 보지 않은 채 내 차례가 오면 작은 카드가 은근히 깜박여 '눌러서 본다'는 것을 알린다 */
  ui.myCards.classList.toggle('nudge', can && !Squeeze.active && !!G.pending && !(known(0) && known(1)));
  document.body.classList.toggle('sqz', !!Squeeze.active);
  const eq0 = G.odds && !handOver ? G.odds.pct[0] : undefined, sd0 = eq0 === 0 && G.odds.side[0];      // 메인 팟을 딸 길이 없으면 사이드 팟의 몫을 보여 준다
  if (ui.myEq.hidden === (eq0 !== undefined)) ui.myEq.hidden = eq0 === undefined;
  if (eq0 !== undefined) { setText(ui.myEq.firstChild, (sd0 || eq0) + '%'); setText(ui.myEq.lastChild, sd0 ? '사이드' : '승률'); }

  /* 위쪽 바닥 카드 줄: 3D 보드에 카드가 뒤집혀 놓이는 대로 채운다. 쇼다운 뒤에는 이긴 다섯 장에 든 카드를 띄우고 나머지는 흐리게 */
  const nb = H ? seenBoard().length : 0;
  for (let i = 0; i < 5; i++) setMini(ui.board[i], i < nb ? H.board[i] : undefined, 'bd' + (winFive && i < nb ? winFive.has(H.board[i]) ? ' win' : ' lose' : ''));
  const street = !H ? '' : handOver ? '결과' : ['프리플랍', '플랍', '턴', '리버'][nb ? Math.max(1, nb - 2) : 0];
  setText(ui.street, street);
  const bl = (nb ? '바닥 카드: ' + H.board.slice(0, nb).map(spoken).join(', ') + (cleared ? '' : G.boardLook ? '. 누르면 돌아옵니다' : '. 누르면 가까이 봅니다') : '바닥 카드 없음');
  if (ui.boardBtn._a !== bl) { ui.boardBtn._a = bl; ui.boardBtn.setAttribute('aria-label', bl); }
  if (ui.boardBtn.disabled !== (!nb || !!cleared)) ui.boardBtn.disabled = !nb || !!cleared;
  if (ui.boardBtn._n !== !nb) { ui.boardBtn._n = !nb; ui.boardBtn.classList.toggle('none', !nb); }

  for (const p of G.players) {
    if (p.isHuman && !p.lane) { if (!p.tag.hidden) p.tag.hidden = true; continue; }
    const t = p.tag, nm = t.children[0], ch = t.children[1], act = t.children[2], hc = t.children[3], eq = t.children[4];
    /* 패를 깐 뒤에는 칩 줄 대신 카드와 족보를 보여 준다(이름표 키가 늘지 않게). 딴 금액은 이름 옆에 */
    const fm = p.folded && p.inHand && !p.won && p.foldAt > 0 && performance.now() - p.foldAt < FOLDMS;      // 막 접었다: 이름 자리에 FOLD 가 잠깐 뜨고 이름표가 사라진다
    const dirty0 = false;
    const cls = 'tag' + (G.turn === p.seat ? ' turn' : '') + (fm ? ' fm' : p.folded && p.inHand ? ' folded' : '') + (p.won ? ' win' : '') + (p.shown ? ' show' : '') + (p.tilt >= 0.5 ? ' tilt' : '') + (p.net === 'peer' ? ' friend' : '') + (p.out ? ' out' : '') + (p.veil ? ' under' : '') + (p.lane ? P3D.laneOf(p.seat) && P3D.laneOf(p.seat).rows > 2 ? ' lane one' : ' lane' : p.dock ? ' dock ' + (p.dock < 0 ? 'l' : 'r') : p.lowTag ? ' low' : '');
    let dirty = dirty0;
    if (fm && !t._fx) { t._fx = 1; t.style.setProperty('--fx', ((p.drawX || 0) + (p.tagW || 80) / 2 < innerWidth / 2 ? -1 : 1) * 90 + 'px'); } else if (!fm) t._fx = 0;      // 화면 가까운 쪽 옆으로 빠진다
    if (t._c !== cls) { t._c = cls; t.className = cls; dirty = true; }
    const d = btn && H.dealer === p.seat && p.inHand;
    if (nm.children[1].hidden === d) { nm.children[1].hidden = !d; dirty = true; }
    dirty = setText(ch, p.out ? lostWord() : '칩 ' + fmt(p.chips)) || dirty;
    dirty = setText(nm.children[4], !p.won ? '' : p.wonAmt > 0 ? '+' + fmt(p.wonAmt) : p.side ? '사이드팟' : '나눔') || dirty;
    const bl = p.actKind === 'blind' && !p.won;                       // 블라인드는 딜러 표시처럼 이름 옆에 작게
    dirty = setText(nm.children[5], bl ? p.lastAction[0] === '스' ? 'SB' : 'BB' : '') || dirty;
    const tc = G.turn === p.seat && H && !handOver && !p.isHuman ? H.legal(p.seat).toCall : 0;      // 차례인 사람: 콜하려면 얼마인가
    dirty = setText(act, p.won ? '' : fm ? 'FOLD' : tc > 0 ? fmt(tc) + ' to call' : bl ? '' : p.actKind === 'allin' ? 'ALL-IN' + (p.total > 0 ? ' ' + fmt(p.total) : '') : tagWord(p.lastAction)) || dirty;
    const ak = 'act ' + (tc > 0 ? 'tocall' : p.actKind || '');
    if (act.className !== ak) { act.className = ak; dirty = true; }
    let shown = p.lane ? '' : p.shown;                         // 보드 옆의 패는 카드가 바로 곁에 있다: 족보만
    if ((shown || p.lane) && H && seenBoard().length >= 3) shown += '<em>' + Engine.ranked(Engine.evalHand(p.cards.concat(seenBoard()))) + '</em>';
    dirty = setHTML(hc, shown) || dirty;
    const od = G.odds && !handOver && !p.won ? G.odds.pct[p.seat] : undefined, sd = od === 0 && G.odds.side[p.seat];
    dirty = setHTML(eq, od === undefined ? '' : (sd ? '<small class="s">사이드</small>' + sd : '<small>승률</small>' + od) + '%') || dirty;
    const hide = p.out && !p.inHand && !p.lane || p.folded && p.inHand && !p.won && !fm || !!p.killed;      // 폴드한 사람은 그 판이 끝날 때까지 이름표가 없다. 올인 쇼다운에서 진 패를 걷힌 사람도
    if (t.hidden !== hide) { t.hidden = hide; dirty = true; }
    if (dirty && !hide) { p.tagW = t.offsetWidth; p.tagH = t.offsetHeight; }
  }

  const st = statusOf(me, H);
  setText(ui.status, st[0]);
  if (ui.status._c !== st[1]) { ui.status._c = st[1]; ui.status.className = st[1]; }
  syncActions();
}

/* 이름표: 머리 위에 띄우고, 위에 자리가 없으면 얼굴을 덮지 않게 턱 밑에 단다. 사람이 화면 밖이면 그쪽 가장자리에 줄여서 붙이는데,
 * 위아래 차례는 앉은 차례 그대로다(멀리 앉은 사람이 위). 보드·내 칩·딜러 버튼·깐 패는 덮지 않는다.
 * 자리는 매번 새로 정하고 이름표는 그 자리로 부드럽게 미끄러진다. 값이 바뀔 때만 DOM 을 건드린다. */
const q = { x: 0, y: 0, visible: false }, q2 = { x: 0, y: 0, visible: false }, docks = [[], []], freeTags = [], obs = [], tableAt2 = new THREE.Vector3();
const byAway = (a, b) => a.away - b.away, CHIN = 0.33;
function putTag(p, x, y, fade) {
  if (p.fadeT) return;                                         // 자리를 옮기느라 꺼지는 중: 그 자리에서 다 꺼진 뒤에 옮긴다
  p.tagX = Math.round(x); p.tagY = Math.round(y);
  const f = Math.round(fade * 20) / 20;
  if (f !== p.tagF) { if (!p.tagF) p.vx = undefined; p.tagF = f; p.tag.style.opacity = f >= 1 ? '' : String(f); }
}
function slideTags(ms) {
  const k = P3D.reduced ? 1 : 1 - Math.exp(-Math.min(100, ms) / 75);
  for (const p of G.players) {
    if (!p.tag || p.tag.hidden || p.tagX === undefined) continue;
    if (p.vx === undefined || k === 1) { p.vx = p.tagX; p.vy = p.tagY; } else { p.vx += (p.tagX - p.vx) * k; p.vy += (p.tagY - p.vy) * k; }
    const x = Math.round(clamp(p.vx, 4, Math.max(4, innerWidth - 4 - p.tagW))), y = Math.round(p.vy);
    if (x !== p.drawX || y !== p.drawY) { p.drawX = x; p.drawY = y; p.tag.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
  }
}
/* 탁자 위의 네모(가운데 at, 두 방향 u·v 로 반폭 hu·hv)가 화면에서 차지하는 네모를 obs 에 넣는다 */
const quads = Array.from({ length: 12 }, () => new Float32Array(8)); let nq = 0;
function block(at, u, v, hu, hv, name) {
  const b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, name, q: name === 'board' || name >= 0 ? quads[nq++ % quads.length] : null };      // 납작하게 누운 카드만 네 귀로 따진다(칩은 위로 솟아 있어 둘러싼 네모로)
  for (let i = 0; i < 4; i++) {
    View.project(tableAt2.copy(at).addScaledVector(u, i === 1 || i === 2 ? hu : -hu).addScaledVector(v, i > 1 ? hv : -hv), q);
    if (!q.visible) return;
    if (b.q) { b.q[i * 2] = q.x; b.q[i * 2 + 1] = q.y; }          // 네 귀를 도는 차례대로
    b.x0 = Math.min(b.x0, q.x); b.x1 = Math.max(b.x1, q.x); b.y0 = Math.min(b.y0, q.y); b.y1 = Math.max(b.y1, q.y);
  }
  if (b.x1 > 0 && b.x0 < innerWidth && b.y1 > 0 && b.y0 < innerHeight) obs.push(b);
}
const AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1), MIDDLE = new THREE.Vector3(0, P3D.TOP, 0), handAt = new THREE.Vector3();
const over = (b, x, y, w, h, m = 0) => x < b.x1 + 3 - m && b.x0 - 3 + m < x + w && y < b.y1 + 5 - m && b.y0 - 5 + m < y + h && !apart(b, x, y, w, h, m);
/* 옆자리에서는 바닥 카드가 비스듬히 보인다: 둘러싼 네모끼리 닿아도 카드 쪽 변 하나로 갈라지면 덮은 것이 아니다. m = 이만큼은 물려도 된다(카드 둘레의 여백) */
function apart(b, x, y, w, h, m = 0) {
  const k = b.q; if (!k) return false;
  for (let i = 0; i < 8; i += 2) {
    const j = (i + 2) % 8, o = (i + 4) % 8, ex = k[j] - k[i], ey = k[j + 1] - k[i + 1], l = Math.hypot(ex, ey) || 1, s = ((k[o] - k[i]) * ey - (k[o + 1] - k[i + 1]) * ex < 0 ? -1 : 1) / l, nx = ey * s, ny = -ex * s;      // (nx, ny) = 안쪽
    if (nx * ((nx > 0 ? x + w : x) - k[i]) + ny * ((ny > 0 ? y + h : y) - k[i + 1]) < m * 0.6 - 4) return true;
  }
  return false;
}
const tagHit = (f, x, y, w, h) => f.tagX < x + w + 3 && x < f.tagX + f.tagW + 3 && f.tagY < y + h + 3 && y < f.tagY + f.tagH + 3;
/* 이름표 p 가 그것을 가리면 얼마나 나쁜가: 남이 깐 패는 그 사람 이름표에도 나오니 덜하지만, 제가 깐 패를 제 이름표가 덮고 앉아 있지는 않게 */
const heavy = (b, p) => b.k ? b.name === p.seat ? 0.75 : b.k : 1;
/* 가장자리에 이름표가 많아 서로 겹쳤으면(9인에서 여럿이 한꺼번에 깔 때) 차례를 지키며 다시 나눈다: 서로 겹치지 않는 것이 먼저, 그다음은 가리는 것이 적고 제자리에 가까운 곳 */
function crowd(L, top, bottom, force) {
  const n = L.length; let sum = 0, bad = !!force;
  for (let i = 0; i < n; i++) { sum += L[i].tagH; if (i && L[i].wantY < L[i - 1].wantY + L[i - 1].tagH + 1) bad = true; }
  if (!bad) return;
  const m = Math.max(1, n - 1), gap = Math.min(5, (bottom - top - sum) / m), S = 6, N = Math.max(0, Math.floor((bottom - top - sum - gap * (n - 1)) / S)) + 1, F = [], A = [];
  if (gap < 1) { L.forEach((p, i) => { p.wantY = top + Math.max(0, bottom - top - L[n - 1].tagH) * i / m; }); return; }
  let lo = top;
  L.forEach((p, i) => {                                         // i 번째가 lo + k·S 에 설 때 여기까지의 값(앞사람은 k 칸을 넘지 않는다)
    const f = [], a = []; p.lo = lo;
    for (let k = 0; k < N; k++) {
      const y = lo + k * S; let c = Math.abs(y - p.w0) * 0.3 + Math.abs(y - (p.tagY || y)) * 0.05 + (i ? F[i - 1][k] : 0);
      const cover = (x0, y0, x1, y1, w) => { const u = Math.min(x1, p.dockX + p.tagW) - Math.max(x0, p.dockX), v = Math.min(y1, y + p.tagH) - Math.max(y0, y); if (u > 0 && v > 0) c += u * v * w; };
      for (const b of obs) if (!apart(b, p.dockX, y, p.tagW, p.tagH)) cover(b.x0, b.y0, b.x1, b.y1, 0.05 * heavy(b, p));
      for (const t of freeTags) cover(t.tagX, t.tagY, t.tagX + t.tagW, t.tagY + t.tagH, 0.2);
      const less = k && f[k - 1] <= c; f.push(less ? f[k - 1] : c); a.push(less ? a[k - 1] : k);
    }
    F.push(f); A.push(a); lo += p.tagH + gap;
  });
  for (let i = n - 1, k = N - 1; i >= 0; i--) { k = A[i][k]; L[i].wantY = L[i].lo + k * S; }
}
/* 가장자리 이름표가 지금 있는 높이. 머리 곁에 있다가 막 가장자리로 온 것은 보이던 자리에서 시작한다(처음 나타난 것은 NaN) */
const seenY = (p, s) => p.dockS === s && p.tagY !== undefined ? p.tagY : p.tagF && p.vy !== undefined ? Math.round(p.vy) : NaN;
/* 판이 끝나는 동안(패를 까고, 팟이 건너가고, 다음 판을 기다리는 동안) 가장자리 이름표는 있던 자리를 지킨다: 시선이 돌거나 팟이 지나간다고 튀지 않는다.
 * 새로 붙은 표가 있거나 바닥 카드·깐 패·쌓여 있는 팟을 덮게 됐을 때만 crowd 로 가장 적게 움직여 다시 나눈다 */
function hold(L, s, top, bottom) {
  let bad = false;
  for (let i = 0; i < L.length; i++) {
    const p = L[i], y = clamp(seenY(p, s), top, Math.max(top, bottom - p.tagH));
    if (y === y) p.w0 = p.wantY = y; else bad = true;
    if (i && p.wantY < L[i - 1].wantY + L[i - 1].tagH + 1 || !bad && covering(p) > 0.12) bad = true;
  }
  if (!bad) return;
  crowd(L, top, bottom, true);
  for (let i = 0; i < L.length; i++) {                          // 몇 픽셀 차이면 그대로 둔다(칸에 맞추느라 떨지 않게)
    const p = L[i], y = p.w0; if (p.dockS === s && Math.abs(p.wantY - y) <= 6 && (!i || y > L[i - 1].wantY + L[i - 1].tagH) && (i === L.length - 1 || y + p.tagH < L[i + 1].wantY)) p.wantY = y;
  }
}
/* 이름표에서 가리면 안 되는 것이나 머리 곁 이름표를 덮은 만큼(0~1) */
function covering(p) {
  let a = 0; const x0 = p.dockX, y0 = p.wantY, x1 = x0 + p.tagW, y1 = y0 + p.tagH;
  const add = (bx0, by0, bx1, by1, k) => { const u = Math.min(x1, bx1) - Math.max(x0, bx0), v = Math.min(y1, by1) - Math.max(y0, by0); if (u > 0 && v > 0) a += u * v * k; };
  for (const b of obs) if (!apart(b, x0, y0, p.tagW, p.tagH)) add(b.x0, b.y0, b.x1, b.y1, heavy(b, p));
  for (const t of freeTags) add(t.tagX, t.tagY, t.tagX + t.tagW, t.tagY + t.tagH, 1.5);
  return a / (p.tagW * p.tagH);
}
/* 걸린 칩(베팅 더미)이 화면에서 차지하는 네모들. 머리 곁 이름표가 이것을 덮으면 덮지 않는 가장 가까운 데로 비킨다 → tagAt */
const betBox = Array.from({ length: 11 }, () => ({ x0: 0, y0: 0, x1: 0, y1: 0 })), tagAt = { x: 0, y: 0 };
let bets = 0, turnT = 0;
function pileBox(g, b) {
  if (!g || !(g.userData.amount > 0)) return false;
  const c = P3D.camera; tableAt2.copy(g.position).setY(P3D.TOP); const r = Math.max(6, Chips.footprint(g) * innerHeight / (2 * Math.tan(c.fov * Math.PI / 360)) / c.position.distanceTo(tableAt2)); if (!View.project(tableAt2, q).visible) return false;
  b.x0 = q.x - r; b.x1 = q.x + r; b.y1 = q.y + r * 0.6; b.y0 = Math.min(q.y - r * 0.6, View.project(Chips.topOf(g, undefined, tableAt2), q).y - r * 0.5); return true;
}
/* 팟도 걸린 칩처럼 비켜 간다. 판이 끝나는 동안에는 쌓인 채 멈춰 있을 때만 본다: 밀려 가는 팟을 따라 표가 튀지 않게(양옆에는 딜러의 손이 있어 조금 넓게 잡는다) */
const potBox = { x0: 0, y0: 0, x1: 0, y1: 0, name: 'pot' }, potAt = { x: 0, z: 0, t: 0 };
function findBets(calm) {
  bets = 0; const now = performance.now(); if (G.turn >= 0) turnT = now;
  for (const p of G.players) {                                  // 딜러가 끌어가는 베팅은 빼고 놓여 있는 것만: 지나가는 칩에 밀려 표가 오르내리지 않게
    const g = p.betGroup; if (!g) continue;
    const a = p.betAt || (p.betAt = { x: 0, z: 0, t: 0 }); if (Math.abs(g.position.x - a.x) + Math.abs(g.position.z - a.z) > 1e-3) { a.x = g.position.x; a.z = g.position.z; a.t = now; }
    if ((G.turn < 0 ? a.t <= turnT || now - a.t > 2500 : now - a.t > 200) && pileBox(g, betBox[bets])) bets++;      // 모으는 동안 손이 잠깐 멈춘 것은 놓인 것이 아니다
  }
  const g = Dealer.potGroup; if (!g) return;
  if (Math.abs(g.position.x - potAt.x) + Math.abs(g.position.z - potAt.z) > 1e-3) { potAt.x = g.position.x; potAt.z = g.position.z; potAt.t = now; }
  if (!calm) { if (pileBox(g, betBox[bets])) bets++; } else if (now - potAt.t > 250 && pileBox(g, potBox)) { potBox.x0 -= 22; potBox.x1 += 22; obs.push(potBox); }
}
/* 내가 딴 칩이 아직 쌓이지 않고 내 앞에 모여 있는 동안에는 이름표가 덮지 않는다(이긴 판에서 가장 보고 싶은 것이다). 자리는 0.15초마다 한 번만 센다 */
const winAt = { x: 0, z: 0, r: 0, t: -1e9 };
function findWin() {
  const g = human().stackGroup, now = performance.now(); if (!g) return;
  if (now - winAt.t > 150) {
    winAt.t = now; winAt.r = 0;
    if (Chips.loose(g)) {
      const cs = Chips.columnsOf(g).filter(c => c.loose); let x = 0, z = 0; for (const c of cs) { x += c.x / cs.length; z += c.z / cs.length; }
      winAt.x = x; winAt.z = z; for (const c of cs) winAt.r = Math.max(winAt.r, Math.hypot(c.x - x, c.z - z) + Chips.R);
    }
  }
  if (winAt.r) block(handAt.set(winAt.x, P3D.TOP, winAt.z), AX, AZ, winAt.r, winAt.r, 'win');
}
const onBets = (x, y, w, h) => { let n = 0; for (let i = 0; i < bets; i++) { const b = betBox[i]; if (x < b.x1 && b.x0 < x + w && y < b.y1 && b.y0 < y + h) n++; } return n; };
function offBets(p, x, y, w, h, top, bottom) {
  tagAt.x = x; tagAt.y = y; const n0 = onBets(x, y, w, h); if (!n0) return;
  let bc = n0 * 90;
  for (let i = 0; i < bets; i++) {
    const b = betBox[i];
    for (let j = 0; j < 4; j++) {
      const nx = j === 0 ? b.x0 - w - 2 : j === 1 ? b.x1 + 2 : x, ny = j === 2 ? b.y0 - h - 2 : j === 3 ? b.y1 + 2 : y;
      if (nx < 6 || nx > innerWidth - 6 - w || ny < top || ny > bottom - h) continue;
      const c = Math.hypot(nx - x, ny - y) + 90 * onBets(nx, ny, w, h) - (p.vx !== undefined && Math.abs(nx - p.vx) + Math.abs(ny - p.vy) < 14 ? 10 : 0);
      if (c < bc) { bc = c; tagAt.x = nx; tagAt.y = ny; }
    }
  }
}
/* 화면의 네모가 바닥 카드·깐 패·쌓인 팟을 덮는 정도, 금액표도(딜러 말풍선이 자리를 고를 때 dealer.js 가 묻는다) */
G.onCards = (x, y, w, h) => { let c = 0; for (const b of obs) if (b.name !== undefined && over(b, x, y, w, h)) c += b.name === 'board' ? 900 : b.name === 'pot' ? 60 : 200; for (let i = 0; i < amtN; i++) { const a = amtBox[i]; if (Math.abs(a.x - x - w / 2) < a.hw + w / 2 && Math.abs(a.y - y - h / 2) < 11 + h / 2) c += 150; } return c; };
/* 사람들의 말풍선(mood.js)이 자리를 고를 때: 위의 것에 더해 걸린 칩·내 칩과 카드·단추·이름표(말하는 p 의 것은 빼고)와 위아래 조작부까지. 0 이면 빈 데다 */
G.crowded = (x, y, w, h, p) => {
  const n = obs.length; if (Dealer.boardOn && !G.boardCards.length) block(MIDDLE, AX, AZ, BOARD_X, BOARD_Z, 'board');      // 걷기 시작했어도 아직 깔려 있는 바닥 카드
  let c = G.onCards(x, y, w, h) + 150 * onBets(x, y, w, h); if (y < L.top + 3 || y + h > innerHeight - L.hud - 3) c += 900;
  for (const b of obs) if (b.name === undefined && over(b, x, y, w, h)) c += 200;
  if (myCards && over(myCards, x, y, w, h)) c += 400;
  for (const f of G.players) if (f !== p && f.tag && !f.tag.hidden && f.tagF && x < f.drawX + f.tagW + 4 && f.drawX - 4 < x + w && y < f.drawY + f.tagH + 4 && f.drawY - 4 < y + h) c += 500;
  obs.length = n; return c;
};
/* 머리 곁·깐 패 곁의 이름표가 위로 더 비킬 데가 없어 바닥 카드나 남의 패를 덮게 되면(9인 옆자리의 올인·쇼다운) 가장 가까운 빈 데로 → tagAt */
/* 바로 앉은 딜러의 얼굴이 화면에서 차지하는 네모(숙일 때마다 표가 따라 움직이지 않게 늘 같은 자리로 친다) */
const faceBox = { on: false, x0: 0, y0: 0, x1: 0, y1: 0 };
function findFace() {
  const c = P3D.camera; tableAt2.set(0, 1.24, P3D.spots.dealerBody.z + 0.06); const r = 0.1 * innerHeight / (2 * Math.tan(c.fov * Math.PI / 360)) / c.position.distanceTo(tableAt2), v = View.project(tableAt2, q); faceBox.on = v.visible;
  faceBox.x0 = q.x - r * 0.85; faceBox.x1 = q.x + r * 0.85; faceBox.y0 = q.y - r * 1.15; faceBox.y1 = q.y + r * 1.15;
}
/* 딜러가 몸을 기울이거나 고개를 돌려 얼굴이 이름표 밑으로 들어오면 그동안만 이름표가 비친다. 자리를 옮기면 이름표가 딜러를 따라 흔들린다 */
const faceNow = { on: false, x0: 0, y0: 0, x1: 0, y1: 0 };
function seeDealer() {
  faceNow.on = false; const f = Dealer.figure; if (!f) return; const h = f.headPos(), v = View.project(h, q); if (!v.visible) return;
  const c = P3D.camera, k = innerHeight / (2 * Math.tan(c.fov * Math.PI / 360)) / c.position.distanceTo(h);
  faceNow.on = v.x > 0.03 * k && v.x < innerWidth - 0.03 * k; faceNow.x0 = v.x - 0.08 * k; faceNow.x1 = v.x + 0.08 * k; faceNow.y0 = v.y - 0.09 * k; faceNow.y1 = v.y + 0.125 * k;
}
function veil(p, now) {                            // 스쳐 지나가는 얼굴에는 깜박이지 않게 0.2초 넘게 겹쳐 있을 때만
  const f = faceNow, seen = f.on && p.tagF && !p.lane && p.drawX !== undefined, u = seen ? Math.min(f.x1, p.drawX + p.tagW) - Math.max(f.x0, p.drawX) : 0, v = seen ? Math.min(f.y1, p.drawY + p.tagH) - Math.max(f.y0, p.drawY) : 0, m = p.veil ? 0 : 5, on = u > m && v > m;
  if (on === p.veil) p.veilT = now; else if (now - p.veilT > 200) { p.veil = on; p.veilT = now; p.tag.classList.toggle('under', on); }
}
const NEAR = []; for (let a = -34; a <= 34; a++) for (let b = -6; b <= 34; b++) NEAR.push([a * 9, b * 9, Math.hypot(a, b) * 9]); NEAR.sort((a, b) => a[2] - b[2]);
function offCards(p, i, x, y, w, h, top, bottom) {
  tagAt.x = x; tagAt.y = y; const W = innerWidth;
  const face = (a, b) => faceBox.on && a < faceBox.x1 && faceBox.x0 < a + w && b < faceBox.y1 && faceBox.y0 < b + h ? 90 : 0;      // 딜러 얼굴은 가까운 데 자리가 있으면 비켜 준다
  const own = (o, a, b) => o.name !== undefined && over(o, a, b, w, h, o.name === i ? 6 : 0);      // 제가 깐 패도 덮지 않는다: 옆자리에서는 '몸 쪽으로 한 뼘'이 화면에서는 카드 아래라, 그 위에 앉으면 패를 통째로 가렸다
  const bad = (a, b) => {                                        // 남의 깐 패는 그 사람 이름표에도 나온다: 그것 때문에 멀리 가지는 않는다
    let c = 90 * onBets(a, b, w, h) + face(a, b); for (const o of obs) if (own(o, a, b)) c += o.name === 'board' ? 900 : o.name === 'pot' ? 110 : o.name === i ? 140 : 55;
    for (const g of freeTags) if (tagHit(g, a, b, w, h)) c += 500; return c;
  };
  if (!face(x, y) && !obs.some(o => own(o, x, y))) { p.offX = undefined; return; }
  let bc = bad(x, y);
  if (p.offX !== undefined && p.offX <= W - 6 - w && p.offY >= top && p.offY <= bottom - h) { const c = Math.hypot(p.offX - x, p.offY - y) - 30 + bad(p.offX, p.offY); if (c < bc) { bc = c; tagAt.x = p.offX; tagAt.y = p.offY; } }      // 비켜 앉은 자리가 아직 괜찮으면 거기 그대로
  for (const n of NEAR) {
    if (n[2] >= bc) break; const a = x + n[0], b = y + n[1]; if (a < 6 || a > W - 6 - w || b < top || b > bottom - h) continue;
    const c = n[2] + bad(a, b); if (c < bc) { bc = c; tagAt.x = a; tagAt.y = b; }
  }
  p.offX = tagAt.x; p.offY = tagAt.y;
}
/* 가장자리 이름표가 걸린 칩을 덮으면 위아래로 조금(다른 이름표와 닿지 않는 만큼만) 비킨다 */
function nudge(p, list, shut, top, bottom) {
  const x = p.dockX, y = p.wantY, w = p.tagW, h = p.tagH, n0 = onBets(x, y, w, h); if (!n0) return;
  let bc = n0 * 60;
  for (let i = 0; i < bets; i++) for (let j = 0; j < 2; j++) {
    const ny = j ? betBox[i].y1 + 2 : betBox[i].y0 - h - 2; if (ny < top || ny > bottom - h || Math.abs(ny - y) > 56) continue;
    if (list.some(o => o !== p && !o.idle && ny < o.wantY + o.tagH + 3 && o.wantY < ny + h + 3) || shut(p, ny)) continue;
    const c = Math.abs(ny - y) + 60 * onBets(x, ny, w, h) - (p.vy !== undefined && Math.abs(ny - p.vy) < 12 ? 8 : 0); if (c < bc) { bc = c; p.wantY = ny; }
  }
}
/* 금액 상자가 열려 고개를 숙이고 닫혀 드는 동안 테이블이 화면에서 오르내린 만큼(px). 가장자리 이름표도 그만큼 같이 움직인다:
 * 표는 서 있고 베팅 숫자만 지나가며 글자를 덮거나, 표가 뒤늦게 뚝 내려갔다 돌아왔다. 돌려주는 값 = 지금 움직이는 중인가 */
const ride = { p: NaN, rest: NaN, y: 0, h: 0, H: 0, n: 0, on: false };      // on = 상자가 열려 있다, n = 몇 번째로 연 것인가
function rideOn(ms) {
  const fp = View.frame.pitch, t = Math.tan(View.frame.fov * Math.PI / 360), e = Math.atan2(P3D.TOP - View.sit.y, Math.hypot(View.sit.x, View.sit.z)), at = p => innerHeight / 2 * (1 - Math.tan(e - p) / t);
  if (!(View.insets.base && ride.rest === ride.rest) && ride.rest !== fp) { ride.p += fp - ride.rest; ride.rest = fp; }      // 평소 시선 자체가 바뀐 것(화면 크기·의자)은 세지 않는다
  if (ride.on !== !!View.insets.base) { ride.on = !ride.on; if (ride.on) ride.n++; }
  if (ride.p !== ride.p) ride.p = fp; const k = P3D.reduced ? 1 : 1 - Math.exp(-ms / 45); ride.p += (fp - ride.p) * k;
  if (ride.H !== innerHeight) { ride.H = innerHeight; ride.h = L.hud; } ride.h += (L.hud - ride.h) * k;                        // 이름표가 내려올 수 있는 끝도 같은 빠르기로
  const y = at(ride.p) - at(ride.rest), d = y - ride.y; ride.y = y; return Math.abs(d) > 0.05;
}
/* 이름표가 앉은 높이를 적는다. 상자가 열린 동안 정한 것은 따로 적어(openR) 닫으면 열기 전 자리로 돌아간다 */
const restAt = (p, y) => { if (ride.on) { p.openN = ride.n; p.openR = y - ride.y; } else p.restY = y - ride.y; };
/* 판이 도는 동안에도 가장자리 이름표는 앉은 자리(restY = 고개를 들고 있을 때의 높이)를 지킨다: 차례를 따라 시선이 조금 돌 때마다 오르내리지 않는다.
 * 표끼리 닿으면 바로 조금만 벌리고, 머리 곁 이름표와 0.15초 · 보드나 칩이나 버튼과 0.9초 넘게 겹쳐 있으면 false(처음부터 다시 놓는다) */
function sit(L, s, top, bottom, riding) {
  const now = performance.now(); let touch = false, late = false;
  for (let i = 0; i < L.length; i++) {
    const p = L[i]; if (p.dockS !== s || p.restY === undefined) { const y = seenY(p, s); p.restY = y !== y || Math.abs(ride.y) > 8 ? p.homeY : y - ride.y; p.openN = -1; if (ride.on && y === y) restAt(p, y); p.okT = p.apartT = now; p.sitY = undefined; }
    if (ride.on && p.openN !== ride.n) { p.openN = ride.n; p.openR = p.restY; }
    p.w0 = p.wantY = clamp(Math.round((ride.on ? p.openR : p.restY) + ride.y), top, Math.max(top, bottom - p.tagH)); if (riding && p.sitY !== undefined && p.vy !== undefined) p.vy += p.w0 - p.sitY; p.sitY = p.w0;
    const f = freeTags.find(f => tagHit(f, p.dockX, p.wantY, p.tagW, p.tagH)), up = f && f.tagY - p.tagH - 3, dn = f && f.tagY + f.tagH + 3;
    if (f) p.wantY = up >= (i ? L[i - 1].wantY + L[i - 1].tagH + 3 : top) && p.wantY - up < dn - p.wantY ? up : Math.min(dn, Math.max(top, bottom - p.tagH));      // 머리 곁 이름표가 다가오면 바로 비켜 준다(가면 제자리로)
    if (i && p.wantY < L[i - 1].wantY + L[i - 1].tagH + 1) touch = true;
    if (!freeTags.some(f => tagHit(f, p.dockX, p.wantY, p.tagW, p.tagH))) p.apartT = now; else if (now - p.apartT > 150) late = true;
    if (covering(p) < 0.08 && !onBets(p.dockX, p.wantY, p.tagW, p.tagH)) p.okT = now; else if (now - p.okT > 900) late = true;
  }
  if (late) return false;
  if (touch) { crowd(L, top, bottom, true); if (Math.abs(ride.p - View.frame.pitch) < 0.002) for (const p of L) restAt(p, p.wantY); }
  return true;
}
/* 시선이 카드로 다가가는 동안에는 칩과 카드가 가장자리를 훑고 지나가며 이름표 자리를 잠깐씩 막는다. 새 자리가 0.12초 동안 그대로일 때 한 번에 옮긴다: 그때마다 90px 씩 내려갔다 돌아왔다 */
const dockT = [{ t: 0, t0: 0, key: '', at: 0 }, { t: 0, t0: 0, key: '', at: 0 }];      // key = 판·화면, at = 그것이 바뀐 때
function settled(list, s) {
  const D = dockT[s], now = performance.now(); let far = false, moved = false;
  for (const p of list) {
    if (p.idle) continue; if (p.dockS !== s) { D.t0 = 0; return true; }
    if (Math.abs(p.wantY - p.tagY) > 20) far = true; if (p.wasY === undefined || Math.abs(p.wantY - p.wasY) > 4) moved = true; p.wasY = p.wantY;
  }
  if (!far) { D.t0 = 0; return true; }
  if (!D.t0) D.t0 = D.t = now; if (moved) D.t = now;
  if (now - D.t < 120 && now - D.t0 < 650) return false; D.t0 = 0; return true;
}
/* 올인 쇼다운: 보드 옆에 줄 맞춘 패마다 이름·승률·족보를 그 패에 붙여 적는다. 패 바로 밑(세로 화면은 줄 사이를 그만큼 띄워 놓았다), 안 되면 위나 옆: 카드를 하나도 덮지 않는 데로.
 * 돌려주는 값 = 새로 붙거나 떨어진 이름표가 있다(크기를 다시 재야 한다) */
const inLane = p => {                                             // 그 사람의 패가 보드 옆 제자리에 놓여 있는 동안: 날아와 앉을 때 이름표가 따라오고, 딜러가 걷어 가면 떨어진다
  if (p.mucked || !P3D.laneOf(p.seat)) return false;
  if (p.meshes.length && !(p.laid && p.laid[0] === p.meshes[0] && p.laid[1] === p.meshes[1])) p.laid = p.meshes.slice();      // 딜러가 걷기 시작하면 p.meshes 는 바로 비지만 카드는 손이 닿을 때까지 그 자리에 있다
  for (let i = 0; p.laid && i < p.laid.length; i++) { const m = p.laid[i], c = P3D.showPose(p.seat, i); if (alive(m) && m.parent === P3D.scene && Math.hypot(m.position.x - c.x, m.position.z - c.z) < 0.08) return true; }
  return false;
};
/* 화면의 네모(x, y, w, h)를 o 가 덮는 넓이의 몫(0~1). 카드는 옆자리에서 비스듬히 보여도 네 귀로 잰다. m = 이만큼 물리는 것은 셈하지 않는다 */
const cutA = new Float32Array(32), cutB = new Float32Array(32);
function share(o, x, y, w, h, m) {
  const x0 = x + m, y0 = y + m, x1 = x + w - m, y1 = y + h - m, a = Math.min(o.x1, x1) - Math.max(o.x0, x0), b = Math.min(o.y1, y1) - Math.max(o.y0, y0); if (a <= 0 || b <= 0) return 0;
  if (!o.q) return a * b / (w * h);
  let n = 4, p = cutA, r = cutB, s = 0; for (let i = 0; i < 8; i++) p[i] = o.q[i];
  for (let e = 0; e < 4; e++) {
    let k = 0; const ax = e & 1, lim = e === 0 ? x0 : e === 1 ? y0 : e === 2 ? x1 : y1, sg = e < 2 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, u = (p[i * 2 + ax] - lim) * sg, v = (p[j * 2 + ax] - lim) * sg;
      if (u >= 0) { r[k * 2] = p[i * 2]; r[k * 2 + 1] = p[i * 2 + 1]; k++; }
      if (u * v < 0) { const t = u / (u - v); r[k * 2] = p[i * 2] + (p[j * 2] - p[i * 2]) * t; r[k * 2 + 1] = p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * t; k++; }
    }
    const t = p; p = r; r = t; n = k; if (n < 3) return 0;
  }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; s += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
  return Math.abs(s) / 2 / (w * h);
}
/* 그 자리에 앉으면 무엇을 얼마나 가리나(0 = 빈 데). 스치는 것은 싸고, 카드를 덮는 것은 덮는 넓이만큼 비싸다 */
const tb4 = { x0: 0, y0: 0, x1: 0, y1: 0 };
function laneHit(p, x, y, w, h) {
  let c = 0;
  for (const o of obs) { const a = share(o, x, y, w, h, o.name === 'board' ? 4 : 1); if (a > 0.02) c += 6 + a * (o.name === 'board' ? 1400 : o.name === p.seat ? 500 : o.name >= 0 ? 900 : o.name === undefined ? 160 : 220); }
  for (const f of freeTags) { tb4.x0 = f.tagX; tb4.y0 = f.tagY; tb4.x1 = f.tagX + f.tagW; tb4.y1 = f.tagY + f.tagH; const a = share(tb4, x, y, w, h, -2); if (a) c += 40 + a * 900; }
  const t = G.toastBox; if (t) { tb4.x0 = t.l; tb4.y0 = t.t; tb4.x1 = t.r; tb4.y1 = t.b; const a = share(tb4, x, y, w, h, 0); if (a > 0.02) c += 40 + a * 500; }
  return c;
}
/* 패 b 에 붙는 자리 i: 0 밑, 1 위, 2 왼쪽, 3 오른쪽, 4 = 패 가운데에서 (dx, dy)·패 너비만큼 떨어진 빈 데 → tagAt(화면 안으로 끌어온 자리). 돌려주는 값 = 그 자리의 값(0 에 가까울수록 좋다) */
function laneSpot(p, b, i, dx, dy, w, h, top, bottom, rw, rh) {
  const W = innerWidth, port = W < innerHeight, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, u = b.x1 - b.x0, side = P3D.laneOf(p.seat).side ? Math.sign(lv.mx - cx) : 0;
  const mid = w => side && w > u + 4 && i < 2 ? side > 0 ? b.x1 + 2 - w : b.x0 - 2 : cx - w / 2 + (i === 4 ? dx * u : 0);      // 패보다 넓은 글자는 보드 쪽이 아니라 바깥으로 넘친다
  const x0 = i === 2 ? b.x0 - w - 4 : i === 3 ? b.x1 + 4 : mid(w), y0 = i === 0 ? b.y1 + 2 : i === 1 ? b.y0 - h - 2 : cy - h / 2 + (i === 4 ? dy * u : 0);
  tagAt.x = clamp(x0, 4, Math.max(4, W - 4 - w)); tagAt.y = clamp(y0, top, Math.max(top, bottom - h));
  if (!rw) return 0;                                              // 놓기만 할 때
  /* 값은 글자가 가장 길 때의 크기(rw × rh)로 잰다: 승률이 100% 가 되거나 딴 금액이 붙어도 자리를 옮기지 않게 */
  const kx = i === 2 ? b.x0 - rw - 4 : i === 3 ? b.x1 + 4 : mid(rw), ky = i === 0 ? y0 : i === 1 ? b.y0 - rh - 2 : cy - rh / 2 + (i === 4 ? dy * u : 0), X = clamp(kx, 4, Math.max(4, W - 4 - rw)), Y = clamp(ky, top, Math.max(top, bottom - rh)), out = lv.mx - cx;
  const base = i === 0 ? port ? 0 : 9 : i === 1 ? 12 : i === 4 ? 36 + Math.hypot(dx, dy) * u * 0.6 : (port ? 16 : 0) + (Math.abs(out) < 24 ? 4 : (i === 2) === (out > 0) ? 0 : 8);
  return base + Math.hypot(X - kx, (Y - ky) * 2) * 0.5 + laneHit(p, X, Y, rw, rh);
}
const lv = { x: 0, y: 0, mx: 0, t: 0, rest: false }, lp = { i: 0, x: 0, y: 0, c: 0 };      // lv = 화면에서 보드가 있는 데와 그것이 마지막으로 움직인 때, lp = 고른 자리
function pickLane(p, b, top, bottom, rw, rh) {
  lp.c = 1e9; for (let i = 0; i < 4; i++) { const c = laneSpot(p, b, i, 0, 0, rw, rh, top, bottom, rw, rh); if (c < lp.c) { lp.c = c; lp.i = i; lp.x = lp.y = 0; } }
  if (lp.c > 70 && !p.isHuman) { const u = b.x1 - b.x0; for (const n of NEAR) { if (36 + n[2] * 0.6 >= lp.c) break; const c = laneSpot(p, b, 4, n[0] / u, n[1] / u, rw, rh, top, bottom, rw, rh); if (c < lp.c) { lp.c = c; lp.i = 4; lp.x = n[0] / u; lp.y = n[1] / u; } } }      // 네 자리가 다 막혔으면 조금 떨어진 빈 펠트로
}
/* 이름표가 자리를 옮길 때는 카드 위를 쓸고 가지 않는다: 그 자리에서 꺼진 뒤 새 자리에서 켜진다. 다 꺼졌으면 true */
function faded(p, now) {
  if (P3D.reduced || p.tag.hidden || !p.tagF && !p.fadeT) { p.fadeT = 0; return true; }
  if (!p.fadeT) { p.fadeT = now; p.tagF = 0; p.tag.style.opacity = '0'; }
  if (now - p.fadeT < 190) return false; p.fadeT = 0; return true;
}
function laneTags(top, bottom) {
  let turned = false; const now = performance.now(), W = innerWidth, L = [], mid = obs.find(o => o.name === 'board');
  if (mid) { if (Math.abs(mid.x0 - lv.x) + Math.abs(mid.y0 - lv.y) > 0.6) lv.t = now; lv.x = mid.x0; lv.y = mid.y0; lv.mx = (mid.x0 + mid.x1) / 2; }
  const rest = now - lv.t > 180, just = rest && !lv.rest; lv.rest = rest;
  for (const p of G.players) {
    if (!p.tag) continue; const laid = inLane(p); if (laid && !p.inL) p.seeT = 0; p.inL = laid; let l = laid;
    if (laid) {                                                   // 패가 화면 밖이거나 보드를 크게 보는 동안에는 여느 때처럼 가장자리 이름표가 카드와 승률을 보여 준다
      const b = obs.find(o => o.name === p.seat); let see = 0;
      if (b && !G.boardLook) { const bw = b.x1 - b.x0, bh = b.y1 - b.y0; see = share(b, 0, 0, W, innerHeight, 0) * W * innerHeight / Math.max(1, share(b, b.x0, b.y0, bw, bh, 0) * bw * bh); }
      if (p.lane ? see >= 0.5 : see <= 0.8) p.seeT = now;
      l = p.lane ? now - p.seeT < (G.boardLook ? 60 : 400) : see > 0.8 && now - p.seeT > 250;
    }
    if (l !== !!p.lane) {
      if (!faded(p, now)) continue;
      p.lane = l; p.laneAt = -1; p.laneHid = false; p.laneTo = null; p.dockS = -1; p.tag.hidden = p.isHuman && !l; p.tagF = 0; p.tag.style.opacity = '0'; turned = true;
    } else if (p.fadeT && !p.laneTo) p.fadeT = 0;                // 옮기려다 만 것
    if (l && laid) L.push(p);
  }
  if (turned || !L.length) return turned;
  L.sort((a, b) => P3D.laneOf(a.seat).z - P3D.laneOf(b.seat).z);
  for (const p of L) {
    const b = obs.find(o => o.name === p.seat); if (!b) { putTag(p, p.tagX || 0, p.tagY || top, 0); continue; }
    const one = P3D.laneOf(p.seat).rows > 2, w = p.tagW, h = p.tagH, rw = Math.max(w, one ? 78 : 92), rh = one ? h : Math.max(h, 36);
    if (p.laneTo && faded(p, now)) { const n = p.laneTo; p.laneTo = null; p.laneAt = n.i; p.laneX = n.x; p.laneY = n.y; }
    if (p.laneAt < 0) { pickLane(p, b, top, bottom, rw, rh); p.laneAt = lp.i; p.laneX = lp.x; p.laneY = lp.y; p.badT = 0; }
    else if (!p.laneTo) {
      const c = laneSpot(p, b, p.laneAt, p.laneX, p.laneY, w, h, top, bottom, rw, rh); if (c < 70) p.badT = 0; else if (!p.badT) p.badT = now;
      if (just || p.badT && rest && now - p.badT > 350) {        // 화면이 막 멈췄거나 무엇을 덮은 채로 있으면 다시 고른다
        pickLane(p, b, top, bottom, rw, rh); if (p.badT) p.badT = now;
        if (c - lp.c > (just ? 14 : 40)) p.laneTo = { i: lp.i, x: lp.x, y: lp.y };
      }
    }
    if (p.laneTo) { faded(p, now); continue; }
    laneSpot(p, b, p.laneAt, p.laneX, p.laneY, w, h, top, bottom);
    if (p.isHuman) { const c = laneHit(p, tagAt.x, tagAt.y, w, h); if (c > 70) p.laneHid = true; else if (c < 30) p.laneHid = false; }      // 내 승률과 족보는 아래 내 자리에도 있다: 카드를 덮느니 끈다
    putTag(p, tagAt.x, tagAt.y, p.laneHid ? 0 : 1); if (!p.laneHid) freeTags.push(p);
  }
  return false;
}
function placeTags(ms) {
  const riding = rideOn(ms), turned = View.overridden ? 0 : View.cur.yaw - View.free.yaw, W = innerWidth, Hh = innerHeight, top = L.top + 2, bottom = Math.round(Hh - ride.h) - 4, sqBox = Squeeze.active ? Squeeze.box() : null, half = View.half();
  if (tableView) closing = G.hand; const wrap = !!G.hand && closing === G.hand, calm = wrap || !!G.hand && decided;      // wrap = 패를 깐 판이 다음 판까지 정리되는 동안
  docks[0].length = 0; docks[1].length = 0; freeTags.length = 0; obs.length = nq = 0; findBets(calm);
  if (tableView || G.boardCards.length) block(MIDDLE, AX, AZ, BOARD_X, BOARD_Z, 'board');
  const s0 = seats[0]; if (human().chips > 0 || Chips.count(human().stackGroup)) block(handAt.copy(s0.stack), s0.pf.t, s0.pf.n, 0.0206 * s0.cols, 0.062);      // 다 밀어 넣었으면 그 자리는 비었다
  findWin(); findFace();
  if (G.hand && Dealer.buttonSpot) block(handAt.set(Dealer.buttonSpot.x, P3D.TOP, Dealer.buttonSpot.z), AX, AZ, 0.02, 0.02);
  { const k = window.Phone && Phone.spot; if (k) block(handAt.set(k.x, P3D.TOP, k.z), tagU.set(Math.cos(k.h), 0, -Math.sin(k.h)), tagV.set(Math.sin(k.h), 0, Math.cos(k.h)), 0.036, 0.075); }      // 테이블에 놓인 내 폰
  if (wrap) for (let i = 0; i < G.players.length; i++) {                     // 깐 패
    const p = G.players[i]; if (p.mucked || !(p.inL || !cleared && (P3D.laneOf(i) || (i ? p.shown : p.meshes.length === 2 && p.tabled)))) continue;
    const a = Actors.shownPose(i, 0), b = Actors.shownPose(i, 1); handAt.set((a.x + b.x) / 2, P3D.TOP, (a.z + b.z) / 2);
    const w = Math.hypot(a.x - b.x, a.z - b.z) / 2 + Cards.W * a.s / 2, h = Cards.H * a.s / 2; tagU.set(Math.cos(a.ry), 0, -Math.sin(a.ry)); tagV.set(Math.sin(a.ry), 0, Math.cos(a.ry));
    block(handAt, tagU, tagV, w, h, i); if (i && obs.length && obs[obs.length - 1].name === i) obs[obs.length - 1].k = 0.35;      // 남의 패는 이름표에도 나온다
  }
  if (!ui.viewBtn.hidden) { const r = ui.viewBtn.getBoundingClientRect(); if (r.width) obs.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }); }
  if (sqBox && sqBox.turn) obs.push(sqBox.turn);                             // 쪼는 동안의 돌리기 단추
  if (laneTags(top, bottom)) updateHUD();
  for (let i = 1; i < G.players.length; i++) {
    const p = G.players[i], t = p.tag;
    if (!t || t.hidden || p.lane) continue;
    /* 패를 깐 동안(올인 런아웃·쇼다운)에는 이름표가 깐 패 바로 뒤에 앉는다 — 카드·족보·승률을 그 패 곁에서 읽는다. 접은 사람의 이름표는 그동안 비켜 준다 */
    const atCards = tableView && !!p.shown && !p.mucked, idle = wrap && p.folded && p.inHand && !p.won && (tableView || p.actKind === 'fold');
    const pos = atCards ? p.showAt : p.figure ? p.figure.labelPos() : seats[p.seat].eye;
    View.project(pos, q);
    const ang = View.angle(pos), side = !q.visible || q.x < 12 || q.x > W - 12 ? ang < 0 ? -1 : 1 : 0;
    p.away = Math.abs(side && atCards && p.figure ? View.angle(p.figure.labelPos()) : ang);      // 가장자리에서는 늘 앉은 차례대로: 패를 깐다고 위아래가 바뀌지 않게
    if (side !== p.dock) {
      p.dock = side; t._c = undefined;
      t.classList.toggle('dock', !!side); t.classList.toggle('l', side < 0); t.classList.toggle('r', side > 0);
      p.tagW = t.offsetWidth; p.tagH = t.offsetHeight;
    }
    const w = p.tagW, h = p.tagH;
    if (side) {
      p.dockX = side < 0 ? 9 : W - 9 - w; p.idle = idle;
      p.homeY = top + Math.max(0, Hh - (View.insets.base || L.hud) - 4 - h - top) * clamp((p.away + turned * side - half) / (1.75 - half), 0, 1); p.w0 = p.wantY = clamp(p.homeY + ride.y, top, Math.max(top, bottom - h));      // 차례를 따라 잠깐 돌아간 만큼은 빼고 잰다
      docks[side < 0 ? 0 : 1].push(p);
      continue;
    }
    p.dockS = -1;
    const hx = q.x, hy = q.y; let y = hy - h - (atCards ? 2 : 8), low = false;
    if (y < top) {
      y = top;
      if (!atCards) { low = true; const cx = q.x; View.project(tableAt2.copy(pos).setY(pos.y - CHIN), q2); if (q2.visible) y = Math.max(top, q2.y); q.x = cx; }
    }
    if (p.lowTag !== low) { p.lowTag = low; t.classList.toggle('low', low); }
    let x = clamp(q.x - w / 2, 6, W - 6 - w);
    for (const b of obs) if (b.name !== undefined && b.name !== i && over(b, x, y, w, h)) y = Math.max(top, b.y0 - 5 - h);
    const tb = G.toastBox; if (tb && x < tb.r + 3 && tb.l - 3 < x + w && y < tb.b + 4 && tb.t - 3 < y + h) y = tb.b + 4;      // 가운데 알림이 떠 있는 동안에는 그 밑으로
    y = Math.min(y, bottom - h);
    if (!atCards && !idle) { offBets(p, x, y, w, h, top, bottom); x = tagAt.x; y = tagAt.y; }
    if (!idle) { offCards(p, i, x, y, w, h, top, bottom); x = tagAt.x; y = tagAt.y; }
    /* 사람이 많으면 이름표끼리도 만난다: 가까운 쪽(위·아래·옆)으로 비킨다 */
    let tied = false; if (freeTags.length) for (let it = 0; it < 6; it++) {
      const f = freeTags.find(f => tagHit(f, x, y, w, h)); if (!f) break;
      let bx = x, by = y, bc = 1e9;
      for (const [nx, ny] of [[f.tagX - w - 4, y], [f.tagX + f.tagW + 4, y], [x, f.tagY - h - 4], [x, f.tagY + f.tagH + 4]]) {
        if (nx < 4 || nx > W - 4 - w || ny < top || ny > bottom - h) continue;
        let c = Math.hypot(nx - hx + w / 2, ny - hy + h + 6) + 90 * onBets(nx, ny, w, h); for (const g of freeTags) if (tagHit(g, nx, ny, w, h)) c += 400;
        if (c < bc) { bc = c; bx = nx; by = ny; }
      }
      if (bc > 1e8) break; x = bx; y = by; tied = true;
    }
    /* 이름표끼리 비키다가 바닥 카드나 깐 패 위로 내려앉았으면 둘 다 비킬 수 있는 가까운 데로: 플랍을 뒤집는 순간 그 위를 덮고 있었다 */
    if (tied && !idle && obs.some(o => o.name !== undefined && over(o, x, y, w, h, o.name === i ? 6 : 0))) { p.offX = p.tieX; p.offY = p.tieY; offCards(p, i, x, y, w, h, top, bottom); p.tieX = p.offX; p.tieY = p.offY; p.offX = undefined; x = tagAt.x; y = tagAt.y; } else p.tieX = undefined;
    putTag(p, x, y, idle ? 0 : 1);
    if (!idle) freeTags.push(p);
  }
  for (let s = 0; s < 2; s++) {
    const list = docks[s];
    if (!list.length) continue;
    if (list.length > 1) list.sort(byAway);
    const D = dockT[s], key = G.handNo + ' ' + W + 'x' + Hh + ' ' + P3D.place, row = list.filter(p => !p.idle), now = performance.now(), anew = D.key !== key; let go = true;
    if (anew) { D.key = key; D.at = now; }                     // 새 판이 시작되고 0.6초 동안은 칩과 버튼이 자리를 잡는 대로 다시 놓는다
    if (calm) hold(row, s, top, bottom); else if (now - D.at < 600 || !sit(row, s, top, bottom, riding)) {
    /* 위에서부터 차례로 놓고, 가리면 안 되는 것과 만나면 그 아래로 내린다. 아래로 넘치면 밑에서부터 다시 쌓는다 */
    const shut = (p, y) => { for (const b of obs) if (over(b, p.dockX, y, p.tagW, p.tagH, b.q && p.dockS === s && Math.abs(y - p.tagY) < 10 ? 14 : 0)) return [b.y0, b.y1]; for (const f of freeTags) if (tagHit(f, p.dockX, y, p.tagW, p.tagH)) return [f.tagY, f.tagY + f.tagH + 3]; return null; };
    let y = top;
    for (const p of list) {
      if (p.idle) { p.wantY = Math.max(y, p.wantY); continue; }
      y = Math.max(y, p.wantY);
      for (let it = 0, b; it < 6 && (b = shut(p, y)); it++) y = b[1] + 6;
      p.wantY = y; y += p.tagH + 5;
    }
    if (y - 5 > bottom) {
      let yb = bottom;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i]; if (p.idle) continue;
        let yy = Math.min(p.wantY, yb - p.tagH);
        for (let it = 0, b; it < 6 && (b = shut(p, yy)); it++) yy = b[0] - 6 - p.tagH;
        p.wantY = Math.max(top, yy); yb = p.wantY - 5;
      }
    }
    if (list.length > 1) crowd(list, top, bottom);      // 둘뿐이어도: 낮은 화면에서 쪼는 동안 칩과 돌리기 단추를 피하다 한자리에 포개졌다
    if (bets) for (const p of list) if (!p.idle) nudge(p, list, shut, top, bottom);
    go = anew || settled(list, s);
    if (go) for (const p of row) { restAt(p, p.wantY); if (p.restY === undefined) p.restY = p.homeY; p.okT = p.apartT = now; p.sitY = undefined; } else for (const p of row) p.wantY = p.tagY;
    }
    if (calm) for (const p of row) { restAt(p, p.wantY); p.okT = p.apartT = now; }
    for (const p of list) p.dockS = p.idle ? -1 : s;
    /* 낮은 가로 화면의 9인처럼 가장자리가 꽉 차 머리 곁 이름표와 포개지면, 머리 곁 것이 안쪽으로 비켜 이름을 살린다 */
    for (const f of freeTags) {
      const m = f.aside ? 12 : 0; let hit = null; f.aside = false;
      for (const p of list) if (!p.idle && f.tagX < p.dockX + p.tagW + m && p.dockX < f.tagX + f.tagW + m && f.tagY < p.wantY + p.tagH + m && p.wantY < f.tagY + f.tagH + m) hit = p;
      const nx = !hit ? 0 : s ? hit.dockX - 5 - f.tagW : hit.dockX + hit.tagW + 5; if (!hit || nx < 4 || nx > W - 4 - f.tagW) continue;
      let ok = true; for (const g of freeTags) if (g !== f && tagHit(g, nx, f.tagY, f.tagW, f.tagH)) ok = false;
      for (const b of obs) if ((b.name === 'board' || b.name === 'pot') && over(b, nx, f.tagY, f.tagW, f.tagH)) ok = false;
      if (ok) { f.aside = true; putTag(f, nx, f.tagY, f.tagF === undefined ? 1 : f.tagF); }
    }
    for (const p of list) putTag(p, p.dockX, p.wantY, p.idle || sqBox && p.dockX < sqBox.x1 && sqBox.x0 < p.dockX + p.tagW && p.wantY < sqBox.y1 && sqBox.y0 < p.wantY + p.tagH ? 0 : 1);      // 쪼는 카드의 숫자를 덮는 이름표는 잠깐 지운다
  }
  slideTags(ms); seeDealer(); { const now = performance.now(); for (const p of G.players) if (p.tag && !p.tag.hidden) veil(p, now); }
}
const tagU = new THREE.Vector3(), tagV = new THREE.Vector3();
let closing = null;                                            // 패를 깐 판(다음 판이 시작되면 저절로 풀린다)
/* 테이블 위 금액표: 각자의 베팅 더미와 팟 옆에 금액을 띄운다(칩 색만으로는 얼마인지 알기 어렵다) */
const amts = [], amtV = new THREE.Vector3(), amtQ = { x: 0, y: 0, z: 0 }, felt = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }));
/* 팟 금액표가 바닥 카드 자리와 닿으면 닿지 않는 데까지 올린다(팟이 아주 크면 칩 위에 얹힌다) */
function clearBoard(x, y, hw, h) {
  const X = 2 * P3D.BOARD_GAP + P3D.BOARD_SCALE * Cards.W / 2, Z = P3D.BOARD_SCALE * Cards.H / 2; let up = 0;
  if (winFive) for (const m of G.boardCards) if (alive(m) && Math.abs(m.position.x) < 0.24) up = Math.max(up, Math.min(0.06, -m.position.z));      // 승부가 나면 안 쓰인 카드는 딜러 쪽으로 밀려나 있다
  for (let i = 0; i < 4; i++) { amtV.set(i === 0 || i === 3 ? -X : X, P3D.TOP, i < 2 ? -Z - up : Z); if (!View.project(amtV, felt[i]).visible) return y; }
  const inn = (px, py) => { let s = 0; for (let i = 0; i < 4; i++) { const a = felt[i], b = felt[(i + 1) % 4], c = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x); if (!s) s = Math.sign(c); else if (c * s < 0) return false; } return true; };
  for (let k = 0; k < 24; k++) { let hit = false; for (let i = -2; i <= 2 && !hit; i++) hit = inn(x + i * hw / 2, y + h) || inn(x + i * hw / 2, y - h); if (!hit) return y; y -= 2; }
  return y;
}
/* 걸린 칩이 몰려 있는 데(더미 원점에서 잰 x·z)와 그 둘레 r. 블라인드 칩 몇 개 옆으로 큰 더미를 밀어 넣으면 원점과 멀리 떨어진다: 금액표는 큰 더미 곁에 붙는다 */
function heapOf(g) {
  const n = Chips.count(g), h = g.userData.heap || (g.userData.heap = { n: -1, r0: -1, x: 0, z: 0, r: 0 }), r0 = Chips.footprint(g);
  if (h.n === n && h.r0 === r0 && !h.air) return h;
  h.n = n; h.r0 = h.r = r0; h.x = h.z = 0; h.air = Chips.busy(g); if (h.air || r0 < 0.07 || n < 12) return h;      // air = 던진 칩이 아직 날아오는 중: 다 멎으면 다시 잰다
  const L = Chips.columnsOf(g); let m = 0, x = 0, z = 0; for (const c of L) { m += c.n; x += c.x * c.n; z += c.z * c.n; }
  if (!m) return h; x /= m; z /= m;
  const D = L.map(c => ({ d: Math.hypot(c.x - x, c.z - z), n: c.n })).sort((a, b) => a.d - b.d); let k = 0, r = 0; for (const c of D) { if (k >= m * 0.94) break; k += c.n; r = c.d; }      // 외따로 놓인 몇 개는 둘레에 넣지 않는다
  h.x = x - g.position.x; h.z = z - g.position.z; h.r = Math.min(r0, r + Chips.R); return h;
}
/* 베팅 금액표가 그 더미를 덮으면(옆자리는 비켜 선 방향이 화면에서 눌려 보인다) 같은 방향으로 안 덮는 데까지 더 민다 → chipQ */
const chipQ = { x: 0, y: 0, z: 0 };
function offChips(g, h, x, y, hw) {
  const c = P3D.camera, y0 = View.project(Chips.topOf(g, undefined, amtV), chipQ).y; View.project(amtV.set(g.position.x + h.x, P3D.TOP, g.position.z + h.z), chipQ);      // 가로 폭은 더미의 가운데에서 잰다(가장 높은 기둥은 한쪽 끝에 있을 수 있다)
  const cx = chipQ.x, y1 = chipQ.y, cy = (y0 + y1) / 2, w = h.r * innerHeight / (2 * Math.tan(c.fov * Math.PI / 360) * c.position.distanceTo(amtV)), dx = x - cx, dy = y - cy;
  let k = 1; while (k < 2.6 && Math.abs(dx * k) < hw + w && cy + dy * k + 10 > y0 - w / 2 && cy + dy * k - 10 < y1 + w / 2) k += 0.06;
  chipQ.x = cx + dx * k; chipQ.y = cy + dy * k;
}
const amtBox = Array.from({ length: 10 }, () => ({ x: 0, y: 0, hw: 0 }));
let amtN = 0;
const onAmts = (x, y, hw) => { for (let i = 0; i < amtN; i++) { const b = amtBox[i]; if (Math.abs(b.x - x) < b.hw + hw + 2 && Math.abs(b.y - y) < 21) return true; } return false; };
/* 딜러의 손이 팟 금액표 위를 지나는 동안에는 표가 비치고(→ true), 그 곁에 쉬고 있으면 표가 손을 비켜 앉는다: 내 차례에는 팟이 늘 읽혀야 한다 */
const palms = [], handRest = { L: { x: 0, z: 0, t: 0 }, R: { x: 0, z: 0, t: 0 } };
function watchHands() {
  const now = performance.now(), c = P3D.camera; let near = false; palms.length = 0;
  for (const h of ['L', 'R']) {
    const r = handRest[h]; Dealer.figure.wrist(h, handAt); if (Math.hypot(handAt.x - r.x, handAt.z - r.z) > 0.015) { r.x = handAt.x; r.z = handAt.z; r.t = now; }
    if (Math.hypot(handAt.x - amtV.x, handAt.z - amtV.z) > 0.2) continue;
    if (now - r.t < 260) { near = near || Math.hypot(handAt.x - amtV.x, handAt.z - amtV.z) < 0.13; continue; }
    const v = Dealer.figure.handPos(h), k = 0.07 * innerHeight / (2 * Math.tan(c.fov * Math.PI / 360) * c.position.distanceTo(v)), s = View.project(v, chipQ); if (s.visible) palms.push({ x: s.x, y: s.y, r: k });
  }
  return near;
}
/* (x, y) 의 표가 쉬는 손을 덮으면 덮지 않는 가장 가까운 데로 → chipQ */
function offHands(x, y, hw, h) {
  const hit = (a, b) => palms.some(p => { const dx = Math.max(0, Math.abs(a - p.x) - hw), dy = Math.max(0, Math.abs(b - p.y) - h); return dx * dx + dy * dy < p.r * p.r; });
  let bx = x, by = y, bc = 1e9;
  if (hit(x, y)) for (const p of palms) for (const [a, b] of [[p.x + p.r + hw + 3, y], [p.x - p.r - hw - 3, y], [x, p.y + p.r + h + 3], [x, p.y - p.r - h - 3], [p.x + p.r + hw + 3, p.y], [p.x - p.r - hw - 3, p.y]]) {
    const c = Math.hypot(a - x, b - y); if (c >= bc || a < hw + 5 || a > innerWidth - hw - 5 || b < L.top + h || b > innerHeight - L.hud - h || hit(a, b) || clearBoard(a, b, hw, h) !== b || onAmts(a, b, hw)) continue; bc = c; bx = a; by = b;
  }
  chipQ.x = bx; chipQ.y = by;
}
/* 금액표가 이름표·다른 금액표·아래 조작부와 겹치면 더미(cx, cy) 둘레에서 안 겹치는 가장 가까운 자리로 → chipQ.
 * 지난번에 고른 자리(더미에서 잰 el._dx · _dy)가 아직 괜찮으면 거기를 먼저 친다: 시선이 조금 돌 때마다 이쪽저쪽으로 튀지 않게 */
const onTag = (f, x, y, hw) => x - hw < f.tagX + f.tagW + 3 && f.tagX - 3 < x + hw && y - 11 < f.tagY + f.tagH + 2 && f.tagY - 2 < y + 11;
const underHud = (x, y, hw) => y + 11 > innerHeight - (L.gap && x - hw > L.gl && x + hw < L.gr ? 30 : L.hud);
function amtHits(x, y, hw) {
  let n = 0; for (const f of freeTags) if (onTag(f, x, y, hw)) n++;
  for (const d of docks) for (const f of d) if (!f.idle && onTag(f, x, y, hw)) n++;
  return n + (onAmts(x, y, hw) ? 1 : 0) + (underHud(x, y, hw) ? 1 : 0) + (myCards && over(myCards, x - hw, y - 11, 2 * hw, 22, 4) ? 1 : 0);
}
/* 테이블에 놓여 있는 내 카드 두 장이 화면에서 차지하는 네모: 옆 사람의 금액표가 그 귀퉁이를 덮고 앉지 않게 한다 */
let myCards = null;
function findMine() {
  myCards = null; const p = human(), a = p.meshes[0], b = p.meshes[1]; if (p.folded || p.mucked || !a || !b || a.position.y > P3D.TOP + 0.02 || b.position.y > P3D.TOP + 0.02) return;
  const x = b.position.x - a.position.x, z = b.position.z - a.position.z, d = Math.hypot(x, z), s = a.scale.x, n = obs.length; if (d < 0.01 || d > 0.15) return;
  block(handAt.set((a.position.x + b.position.x) / 2, P3D.TOP, (a.position.z + b.position.z) / 2), tagU.set(x / d, 0, z / d), tagV.set(-z / d, 0, x / d), (d + Cards.W * s) / 2, Cards.H * s / 2, 0); if (obs.length > n) myCards = obs.pop();
}
function freeAmt(el, cx, cy, ax, ay, hw, pot) {      // pot = 팟 금액표: 바닥 카드도 덮지 않는다.  → 빈자리를 찾았나
  chipQ.x = ax; chipQ.y = ay; const n0 = amtHits(ax, ay, el._dx === undefined ? hw : hw + 6); if (!n0) { el._dx = undefined; return true; }
  let bc = 200 * n0 + Math.hypot(ax - cx, ay - cy);
  const see = (x, y) => {
    if (x < hw + 5 || x > innerWidth - hw - 5 || y < L.top + 12 || pot && clearBoard(x, y, hw, innerHeight > 500 ? 13 : 10) !== y) return;
    const c = Math.hypot(x - cx, y - cy) + 200 * amtHits(x, y, hw) - (el._dx !== undefined && Math.abs(x - cx - el._dx) + Math.abs(y - cy - el._dy) < 16 ? 14 : 0);
    if (c < bc) { bc = c; chipQ.x = x; chipQ.y = y; }
  };
  const mx = 2 * cx - ax, my = 2 * cy - ay;
  if (el._dx !== undefined) see(cx + el._dx, cy + el._dy);
  see(mx, ay); see(ax, my); see(mx, my); see(cx, cy - 24); see(cx, cy + 24); see(ax, ay - 22); see(ax, ay + 22);
  const round = f => { for (const x of [ax, cx]) { see(x, f.tagY - 14); see(x, f.tagY + f.tagH + 14); } for (const y of [ay, cy]) { see(f.tagX - 4 - hw, y); see(f.tagX + f.tagW + 4 + hw, y); } see(f.tagX + hw, f.tagY - 14); see(f.tagX + hw, f.tagY + f.tagH + 14); see(f.tagX + f.tagW - hw, f.tagY - 14); see(f.tagX + f.tagW - hw, f.tagY + f.tagH + 14); };
  for (const f of freeTags) if (onTag(f, ax, ay, hw)) round(f);
  for (const d of docks) for (const f of d) if (!f.idle && onTag(f, ax, ay, hw)) round(f);
  if (bc >= 200) for (let r = 18; r <= 78; r += 12) for (let a = 0; a < 12; a++) see(cx + r * Math.cos(a * 0.5236) * 1.3, cy + r * Math.sin(a * 0.5236));      // 이름표가 빽빽한 옆자리: 둘레를 넓혀 가며 빈 데를 찾는다
  el._dx = chipQ.x - cx; el._dy = chipQ.y - cy; return bc < 180;
}
/* 올인 쇼다운에서 건 칩이 서로 다를 때: 가장 적게 건 사람의 몫까지가 메인 팟, 그 위로 더 건 칩은 사이드 팟이다. 그 사람 더미의 금액표에 갈라 적는다 */
function sideOf(p) { const L = G.hand.live(); if (L.length < 3) return 0; let lo = Infinity; for (const q of L) lo = Math.min(lo, q.total); return Math.max(0, Math.min(p.total - lo, p.held)); }
function placeAmts(ms) {
  amtN = 0; const now0 = performance.now();
  const hide = Squeeze.active || !G.hand; if (!hide) findMine();
  const n = G.players.length + 1;
  for (let i = 0; i < n; i++) {
    let el = amts[i];
    if (!el) { el = amts[i] = document.createElement('div'); el.className = 'amtTag' + (i === n - 1 ? ' pot' : ''); el.hidden = true; el._t = ''; (document.getElementById('hudTags') || document.body).appendChild(el); }
    const p = G.players[i], g = p ? p.betGroup : Dealer.potGroup;
    const v = hide || !g || g.userData.cut ? 0 : (g.userData.amount || 0) - Math.max(0, Chips.pending(g)) - (g.userData.air || 0);      // 손에 들려 오거나 던져져 날아오는 칩(air)은 놓인 다음에 센다. cut = 밀어 주려고 반으로 가른 팟(반쪽 금액을 적지 않는다)
    if (v <= 0) { if (!el.hidden) el.hidden = true; continue; }
    const heap = p ? heapOf(g) : null; amtV.copy(g.position); amtV.y = P3D.TOP + (p ? 0.03 : 0.004); if (heap) { amtV.x += heap.x; amtV.z += heap.z; }
    const at = View.project(amtV, amtQ), seen = at.visible && at.x > -8 && at.x < innerWidth + 8, off = p ? Math.max(0.075, heap.r + 0.032) : Chips.footprint(g) + 0.012;      // 더미가 커지면 그만큼 비켜 선다
    if (p) { const s = seats[p.seat], d = p.seat === 0 ? -off : off; amtV.x += s.tan.x * d; amtV.z += s.tan.z * d; } else if (P3D.place) { amtV.x -= Math.sin(View.base) * off; amtV.z += Math.cos(View.base) * off; } else amtV.z += off;
    const q = View.project(amtV, amtQ), sd = p && p.held > 0 && !p.folded ? sideOf(p) : 0, t = (p ? '' : '팟 ') + (p && p.dead > 0 && v === p.dead ? '앤티 ' + fmt(v) : sd > 0 && sd < v ? fmt(v - sd) + ' + 사이드 ' + fmt(sd) : fmt(v)), hw = 9 + t.length * 4.2;      // 빅 블라인드 앤티는 블라인드와 갈라 적는다(20 + 20)
    const off0 = p ? 0 : Math.hypot(g.position.x - P3D.spots.pot.x, g.position.z - P3D.spots.pot.z);      // 이긴 사람에게 밀려 가는 팟: 금액은 그 사람 이름표(+)에 있으니 표는 두고 간다
    if (!seen || !q.visible || q.y < 40 || q.y > innerHeight - 40 || off0 > 0.14) { if (!el.hidden) el.hidden = true; continue; }
    /* 딜러가 끌어가는 베팅에는 금액을 달지 않는다: 몇 개가 한데 겹쳐 지나간다 */
    if (p) { const r = el._r || (el._r = { x: 0, z: 0, n: 0, lx: 0, lz: 0 }), gx = g.position.x, gz = g.position.z; if (Math.abs(gx - r.lx) + Math.abs(gz - r.lz) > 4e-4) { r.lx = gx; r.lz = gz; r.n = 0; } else r.n++; if (el._t !== t || r.n > 20) { r.x = gx; r.z = gz; } if (Math.hypot(gx - r.x, gz - r.z) > 0.015) { if (!el.hidden) el.hidden = true; continue; } }
    if (el._t !== t) { el._t = t; el.textContent = t; }
    if (!p) {                                                      // 딜러가 바닥을 까느라 손이 여러 번 지나가는 동안에는 한 번만 비쳤다가 돌아온다(내 차례에는 바로)
      const now = performance.now(), by = watchHands(); if (by) { if (now - (el._h || 0) > 900) el._h0 = now; el._h = now; }
      const near = by || off0 > 0.04 || G.turn !== 0 && now - (el._h || 0) < 900 && el._h - el._h0 > 60; if (el._n !== near) { el._n = near; el.classList.toggle('under', near); }
    }
    /* 화면 끝에서는 안으로 당기고, 더미를 덮지 않게 민 다음, 이름표나 다른 금액표와 겹치면 가까운 빈자리로 비킨다(freeAmt) */
    let ax = clamp(q.x, hw + 5, innerWidth - hw - 5), ay = q.y; if (!p) { const h = innerHeight > 500 ? 13 : 10; ay = clearBoard(ax, ay + h, hw, h); if (palms.length) { offHands(ax, ay, hw, h); ax = chipQ.x; ay = chipQ.y; } } else { offChips(g, heap, ax, ay, hw); ax = clamp(chipQ.x, hw + 5, innerWidth - hw - 5); ay = chipQ.y; }
    amtV.copy(g.position).setY(P3D.TOP); if (heap) { amtV.x += heap.x; amtV.z += heap.z; } const at0 = View.project(amtV, amtQ), cx = at0.x, cy = at0.y;
    if (p && underHud(cx, cy - 14, 0)) { if (!el.hidden) el.hidden = true; continue; }      // 더미가 조작부 밑이면 금액도 접는다
    /* 이름표가 더미까지 덮어 숫자 놓을 데가 없으면 남의 이름을 가리느니 접어 둔다(금액은 제 이름표의 행동 줄에 있다) */
    if (!freeAmt(el, cx, cy, ax, ay, hw, !p) && p) el._no = now0; ax = chipQ.x; ay = chipQ.y; if (now0 - (el._no || -1e9) < 250) { if (!el.hidden) el.hidden = true; continue; }
    const box = amtBox[amtN++]; box.x = ax; box.y = ay; box.hw = hw;
    { const k = el.hidden || el._ox === undefined || P3D.reduced ? 1 : 1 - Math.exp(-ms / 70); el._ox = k === 1 ? ax - cx : el._ox + (ax - cx - el._ox) * k; el._oy = k === 1 ? ay - cy : el._oy + (ay - cy - el._oy) * k; ax = cx + el._ox; ay = cy + el._oy; }      // 자리를 바꿀 때는 더미 곁에서 미끄러진다(화면이 움직일 때는 더미와 같이 움직인다: 늦게 따라오며 바닥 카드 위를 지나가지 않게)
    el.style.transform = 'translate(' + Math.round(ax) + 'px,' + Math.round(ay) + 'px) translate(-50%,-50%)';
    if (el.hidden) el.hidden = false;
  }
}
/* 테이블 위에서 실제로 앞면이 보이게 펼쳐진 공용 카드까지만: 위 카드 줄·족보·이름표가 딜러보다 먼저 알려 주지 않게 한다 */
const seenBoard = () => { const B = G.hand ? G.hand.board : []; return cleared ? B : B.slice(0, Math.min(G.openN, G.boardCards.length)); };
const faceV = new THREE.Vector3(), OPEN_MS = 90;           // 놓인 것을 눈으로 본 바로 다음에
let openT = 0;
function laid(i) {                                          // i 번째 카드가 제자리에 앞면으로 놓였고, 아직 안 펼친 카드가 그 위를 덮고 있지 않은가
  const at = k => { const c = G.boardCards[k], q = P3D.boardPose(k); return c && Math.hypot(c.position.x - q.x, c.position.z - q.z) < 0.03 && c.position.y < P3D.TOP + 0.012 && faceV.set(0, 0, 1).applyQuaternion(c.quaternion).y > 0.97; };
  if (!at(i)) return false;
  const q = P3D.boardPose(i);
  for (let k = i + 1; k < G.boardCards.length; k++) { const c = G.boardCards[k]; if (!at(k) && Math.hypot(c.position.x - q.x, c.position.z - q.z) < 0.06) return false; }
  return true;
}
function watchOpen(dt) {
  if (G.openN > G.boardCards.length) { G.openN = G.boardCards.length; openT = 0; }
  if (G.openN === G.boardCards.length) return false;
  if (!laid(G.openN)) { openT = 0; return false; }
  if ((openT += dt) < OPEN_MS * Math.min(1, P3D.speed)) return false;
  openT = OPEN_MS * 0.4; G.openN++; if (nextOdds && G.runout && G.openN >= G.hand.board.length) { G.odds = nextOdds; nextOdds = null; } return true;
}
function frame(dt, now) {
  const gap = now - (frame.last || now), real = Math.min(1000, gap); frame.last = now;
  /* 새 카드가 나오면 잠깐 숙여 보고, 앞면으로 다 놓이면 위쪽 바닥 카드 줄을 채운다 */
  const bn = G.boardCards.length;
  if (bn !== boardSeen) { const add = bn - boardSeen; boardSeen = bn; if (add > 0) leanBeat(add); else if (!bn && G.boardLook) lookBoard(false); updateHUD(); }
  if (watchOpen(dt) || btnOn !== buttonOn()) updateHUD();
  const off = !View.overridden && View.offCenter();
  if (ui.viewBtn.hidden === off) ui.viewBtn.hidden = !off;
  placeTags(real); placeAmts(real);
  /* 자동으로 다음 판: 시트·대화 상자가 열려 있거나 카드를 쪼는 동안에는 멈춘다.
   * 프레임이 느린 기기에서도 약속한 시간에 넘어가도록 실제 시각으로 센다(core 의 dt 는 100ms 에서 잘린다) */
  if (blind.t0 && !Lounge.here && !Net.on && (gap > 2000 || document.body.dataset.sheet || Auto.waits || SeatCard.pending)) blind.t0 += gap;      // 다른 앱에 가 있거나 화면이 꺼진 동안, 설정·대화 상자를 열어 둔 동안, '다음 판' 단추를 기다리는 동안, 싯카드를 아직 안 냈을 때 혼자 치는 테이블의 블라인드 시계는 멈춰 있는다
  if (offer) {                                       // 오픈할지 고르는 시간: 설정을 열었거나 내 카드를 들여다보는 동안에는 멈춘다
    if (Net.on || !document.body.dataset.sheet && !Squeeze.active) offer.t += real;
    const k = Math.min(1, offer.t / offer.ms);
    ui.muck.children[1].style.transform = 'scaleX(' + (1 - k).toFixed(3) + ')';          // 시간이 다 되면 먹으로 간다
    if (k >= 1 || G.auto) offer.done(false);
  }
  if (nextT >= 0 && G.waitNext && !Auto.waits) {
    if (Net.on || !document.body.dataset.sheet && !Squeeze.active) nextT += real;
    const k = Math.min(1, nextT / ((offered ? Math.min(1400, G.opts.autoNextMs) : G.opts.autoNextMs) * clamp(P3D.speed * 1.5, 0.002, 1)));   // 2배속이면 조금 짧게, 시험용 초고속이면 거의 바로
    if (k >= 1) G.waitNext();
  }
}
/* 앉은 기본 시선(View.frame)에서 본 화면 좌표 — 카메라가 움직이는 중이어도 배치 계산은 흔들리지 않게 실제 카메라 대신 식으로 푼다 */
function seatPx(x, y, z, out) {
  const cp = View.sit, p = View.frame.pitch, t = Math.tan(View.frame.fov * Math.PI / 360);
  const cb = Math.cos(View.base), sb = Math.sin(View.base), ex = x - cp.x, ez = z - cp.z, dx = ex * cb + ez * sb, dy = y - cp.y, dz = ez * cb - ex * sb, zf = dy * Math.sin(p) - dz * Math.cos(p), yu = dy * Math.cos(p) + dz * Math.sin(p);
  out.x = (0.5 + dx / zf / t / (innerWidth / innerHeight) / 2) * innerWidth - View.insets.dx; out.y = (0.5 - yu / zf / t / 2) * innerHeight;
  return out;
}
function layout() {
  L.compact = ui.mqCompact.matches; L.short = ui.mqShort.matches; L.port = ui.mqPort.matches;
  /* 베팅 금액 상자의 자리: 넓은 화면은 행동 단추 줄 안(제자리), 가로로 눕힌 휴대폰은 행동 단추 위에 뜨고(CSS),
   * 그 밖의 좁은 화면(세로 휴대폰·태블릿)은 #hud 의 한 줄이 된다(body.stack) */
  const box = ui.box, stack = L.compact && !L.short;
  if (stack !== (box.parentNode === ui.hud)) {
    if (stack) ui.hud.insertBefore(box, ui.actions); else ui.actions.insertBefore(box, ui.raise);
    document.body.classList.toggle('stack', stack);
  }
  L.stack = stack;
  const b0 = P3D.spots.board(0), b4 = P3D.spots.board(4), x0 = seatPx(b0.x, b0.y, b0.z, sp).x;
  ui.strip.style.flexDirection = x0 < seatPx(b4.x, b4.y, b4.z, sp).x ? 'row' : 'row-reverse';      // 테이블 위에 깔린 순서와 같게(딜러 옆에 앉으면 좌우가 뒤집힌다)
  L.top = ui.top.offsetHeight; L.hud = ui.hud.offsetHeight;
  const open = stack && !box.hidden;
  const base = L.hud - (open ? Math.max(0, Math.round(ui.actions.getBoundingClientRect().top - box.getBoundingClientRect().top)) : 0);   // 금액 상자를 뺀 평소 높이
  const rs = document.documentElement.style;
  if (ui._top !== L.top) { ui._top = L.top; rs.setProperty('--topH', L.top + 'px'); }
  if (ui._hud !== base) { ui._hud = base; rs.setProperty('--hudH', base + 'px'); }
  /* 가로로 눕힌 휴대폰: 왼쪽(내 정보)과 오른쪽(행동 단추) 사이가 넉넉히 비면 내 카드·칩을 그 사이로 내려 보여 주고
   * 그만큼 장면을 크게 잡는다. 단추가 가장 많을 때(폴드·콜·레이즈)의 폭을 기준으로 삼아 차례마다 구도가 바뀌지 않게 한다 */
  let gap = false, dx = 0;
  if (L.short && !document.body.classList.contains('bj')) {
    const l = ui.myInfo.getBoundingClientRect().right + 6, l1 = ui.myCards.getBoundingClientRect().right + 164, r = ui.actions.getBoundingClientRect().right - Math.max(266, ui.actions.offsetWidth) - 6;      // l1 = 내 정보가 가장 길 때의 끝(글자에 따라 구도가 바뀌지 않게), r 은 노치 쪽 여백까지 뺀 단추의 왼쪽 끝
    dx = innerWidth / 2 - (l1 + r) / 2; gap = r - l1 >= 150 && Math.abs(dx) < 40; if (!gap) dx = 0;      // 장면은 그 사이 한가운데에
    if (gap) { rs.setProperty('--gl', Math.round(l) + 'px'); rs.setProperty('--gr', Math.round(r) + 'px'); }
    noteRoom();
  }
  L.gl = parseFloat(rs.getPropertyValue('--gl')) || 0; L.gr = parseFloat(rs.getPropertyValue('--gr')) || innerWidth;
  if (L.gap !== gap) { L.gap = gap; document.body.classList.toggle('gap', gap); (gap ? ui.chips : ui.myInfo).parentNode.append(ui.gain); }      // 가운데가 트이면 이번 판 결과는 내 칩 숫자 바로 밑줄에: 바깥으로 나가면 이웃의 칩 위에 얹힌다
  /* 위쪽 여백: 넓은 화면은 머리 위 이름표 자리까지, 세로 화면은 옆 사람들이 화면 밖이라(이름표는 가장자리에 붙는다) 딜러 말풍선 자리만
   * (작은 휴대폰은 그것도 줄여 보드를 키운다), 가로로 눕힌 휴대폰은 이름표가 상단 줄 바로 아래 붙는다.
   * 아래쪽: 금액 상자가 열려 HUD 가 커지면(stack) 평소 높이를 base 로 함께 알려 준다 — 시야는 그대로 두고 고개를 숙여 내 카드를 상자 위로 올린다 */
  /* 세로 화면: 딜러가 왼쪽 앞에 있는 자리면 바닥 카드 줄을 오른쪽 끝에, 오른쪽 앞이면 왼쪽 끝에 붙여 딜러의 얼굴을 비켜 준다. 맞은편이면 정수리가 그 줄 바로 밑에 오게 한다 */
  const tall = innerWidth < innerHeight * 0.8, dw = tall ? View.dealerYaw : 0, side = Math.abs(dw) > 0.1 && Math.abs(dw) < 0.6 ? Math.sign(dw) : 0;
  if (L.side !== side) { L.side = side; document.body.classList.toggle('dl', side < 0); document.body.classList.toggle('dr', side > 0); }
  View.setInsets(L.top + (L.port ? (innerHeight < 700 ? 14 : 46) : L.short ? 26 : 84), gap ? 10 : L.hud, open ? base : 0, dx, !tall ? 0 : side ? 6 : L.top - 6);
  if (L.short) {
    /* 금액 상자(행동 단추 위에 뜸)가 보드 오른쪽 끝을 넘지 않는 폭 */
    if (P3D.place) sp.x = innerWidth * 0.66; else seatPx(0.31, P3D.TOP, 0.085, sp);
    rs.setProperty('--pw', clamp(Math.floor(innerWidth - 10 - sp.x - 10), 172, 252) + 'px');
  }
  for (const p of G.players) if (p.tag && !p.tag.hidden) { p.tagW = p.tag.offsetWidth; p.tagH = p.tag.offsetHeight; }
  if (G.boardLook) lookBoard(true, 300);
}

/* ───────────── 보드 가까이 보기 · 숙여 보기 ───────────── */
/* HUD 를 뺀 빈 영역에서 위에서 frac 만큼 내려온 높이의 NDC y (View.lean 의 at) */
function freeNdc(frac) { const h = innerHeight; return 1 - 2 * (L.top + (h - L.top - L.hud) * frac) / h; }
function syncLook() {
  document.body.classList.toggle('blook', G.boardLook);
  ui.boardBtn.setAttribute('aria-pressed', G.boardLook);
  ui.boardBtn._a = undefined;
}
/* 3D 보드를 가까이: 자리에서 일어나듯 몸을 들어 탁자 위로 숙인다 — 눈이 높아지고 가까워져 카드가 덜 누워 보인다(앉은 눈 28° → 45°).
 * 넓은 화면은 시야도 좁혀 보드가 화면 폭의 절반쯤, 세로 화면은 폭을 거의 채운다. 내 카드는 HUD 위에 그대로 보이게 구도를 잡는다 */
function lookBoard(on, ms) {
  on = on === undefined ? !G.boardLook : !!on;
  if (on && (!G.boardCards.length || Squeeze.active || View.overridden)) on = false;
  if (on) {
    const h = innerHeight, w = sm((innerWidth / h - 0.6) / 0.9);
    G.boardLook = true;
    keepAt.copy(seats[0].cards).addScaledVector(seats[0].normal, 0.07);
    View.lean(BOARD_C, { dist: 0.32, rise: 0.14, span: 2 * BOARD_X + 0.06, fill: 0.96 - 0.4 * w, fovMin: 34, fovMax: 90, at: freeNdc(0.45), ms: ms || 600,
      keep: { p: keepAt, y: 1 - 2 * (h - (L.gap ? 10 : L.hud) - 6) / h, max: freeNdc(0.2) } });
  } else if (G.boardLook) { G.boardLook = false; if (!reframe()) View.lean(null, { ms: ms || 450 }); }
  syncLook(); updateHUD();
}
/* 화면의 그 점이 3D 보드 위(손가락 크기만큼 넉넉하게)인지 */
function overBoard(cx, cy) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < 4; i++) {
    tableAt.set(i & 1 ? BOARD_X : -BOARD_X, P3D.TOP, i & 2 ? BOARD_Z : -BOARD_Z);
    View.project(tableAt, sp);
    if (!sp.visible) return false;
    x0 = Math.min(x0, sp.x); x1 = Math.max(x1, sp.x); y0 = Math.min(y0, sp.y); y1 = Math.max(y1, sp.y);
  }
  const padY = Math.max(8, (44 - (y1 - y0)) / 2);
  return cx >= x0 - 10 && cx <= x1 + 10 && cy >= y0 - padY && cy <= y1 + padY;
}
/* 플랍·턴·리버가 놓일 때 한 박자 숙여 봤다가 돌아온다(설정, 동작 줄이기에서는 안 함, 사용자가 둘러보는 중이면 안 함) */
function leanBeat(n) {
  if (!G.opts.lean || G.runout || G.boardLook || Squeeze.active || handOver) return;
  const w = sm((innerWidth / innerHeight - 0.6) / 0.9);            // 세로 화면은 보드가 이미 폭을 채우므로 덜 좁힌다
  View.lean(BOARD_C, { soft: true, amp: 0.2, dist: 0.11, zoom: 2 + 5 * w, near: 0.1, at: freeNdc(0.42), ms: 900, hold: n >= 3 ? 1900 : 1500 });
}
/* 쇼다운·올인 런아웃: 보드와 깔린 패들이 함께 담기게 다가간다(세로 화면은 다 담지 못한다 — 옆 사람 패는 가장자리 이름표에 보인다) */
let framed = null;                                       // 지금 화면에 담고 있는 사람들
function frameTable(ps, anew) {
  const again = tableView && View.leaning && !anew; tableView = true; framed = ps;
  if (again || !G.opts.lean || G.boardLook) return;      // 한 번 잡은 구도는 그 판이 끝날 때까지 그대로
  const h = innerHeight, w = sm((innerWidth / h - 0.6) / 0.9);
  /* (r, f) = 탁자 가운데에서 내 오른쪽 / 내 쪽으로 잰 자리(보는 방향 기준) */
  const cb = Math.cos(View.base), sb = Math.sin(View.base), R = (x, z) => x * cb + z * sb, F = (x, z) => z * cb - x * sb;
  let lo = 9, hi = -9, z0 = 9, z1 = -9;
  const put = (x, z, m) => { const r = R(x, z), f = F(x, z); lo = Math.min(lo, r - m); hi = Math.max(hi, r + m); z0 = Math.min(z0, f); z1 = Math.max(z1, f); };
  const fit = ps.length && P3D.laneOf(ps[0].seat) ? [] : null;      // 올인 쇼다운: 보드와 그 둘레의 패가 화면에 꼭 차게
  for (const x of [-BOARD_X, BOARD_X]) for (const z of [-BOARD_Z, BOARD_Z]) { put(x, z, 0.02); if (fit) fit.push(P3D.V(x, P3D.TOP, z)); }
  for (const p of ps) for (let i = 0; i < 2; i++) { const q = P3D.showPose(p.seat, i); put(q.x, q.z, 0.07); if (fit) for (const u of [-1, 1]) for (const v of [-1, 1]) fit.push(P3D.V(q.x + u * Cards.W * q.s / 2, P3D.TOP, q.z + v * Cards.H * q.s / 2)); }
  const at = clamp((z0 + z1) / 2, -0.1, 0.1), kp = Math.max(z1 + (fit ? 0.125 : 0.075), 0.17);
  tableAt.set(-sb * at, P3D.TOP, cb * at); keepAt.set(-sb * kp, P3D.TOP, cb * kp);
  /* 넓은 화면: 조금 다가가 깔린 패 전부가 담기는 시야. 세로 화면: 다 담을 수 없으니 일어서듯 높이 올라가 보드와 가운데 패들을 크게(양옆 패는 가장자리 이름표로) */
  View.lean(tableAt, { soft: true, amp: 0.5, dist: 0.12 + 0.2 * (1 - w), rise: 0.14 * (1 - w) - 0.02 * w, span: Math.min(2 * Math.max(-lo, hi), 0.74 + 1.2 * w), fill: 0.92, fit, fitY: [1 - 2 * (h - (L.gap ? 10 : L.hud) - 44) / h, 1 - 2 * (L.top + 40) / h], fovMin: 40, fovMax: Math.max(View.frame.fov + 6, 76),
    at: freeNdc(L.short ? 0.58 : 0.46), ms: 1200, keep: { p: keepAt, y: 1 - 2 * (h - (L.gap ? 10 : L.hud) - 6) / h, max: freeNdc(0.22) } });
}
/* 화면을 돌리거나 크게 보던 보드에서 돌아오거나 정면 보기를 누르면 패를 깐 판의 구도를 다시 잡는다 */
const reframe = () => !!(tableView && framed && framed.length && P3D.laneOf(framed[0].seat)) && (frameTable(framed, true), true);
function unframe() { tableView = false; framed = null; if (!G.boardLook && View.leaning) View.lean(null, { ms: 1100 }); }

/* ───────────── 승률(올인 런아웃) ─────────────
 * 공개된 패들만으로 계산한다(폴드한 패는 모르는 카드로 남는다). 남은 카드가 두 장 이하면 모든 경우를 세고, 그보다 많으면(프리플랍 올인) 표본 추출.
 * 비기면 그 몫만큼 나눠 센다. 백분율은 합이 100 이 되게 맞춘다.
 * side = {좌석: %}: 메인 팟은 칩이 적은 사람에게 져도 남은 사람끼리의 사이드 팟은 딸 수 있다 — 그 사람이 낀 사이드 팟들을 합친 돈에서 제 몫 */
function calcOdds(ps, board) {
  const n = ps.length, need = 5 - board.length, used = new Uint8Array(52), rest = [], b0 = 2 + board.length;
  const hs = ps.map(p => { const a = p.cards.concat(board); while (a.length < 7) a.push(0); return a; });
  for (const h of hs) for (let i = 0; i < b0; i++) used[h[i]] = 1;
  for (let c = 0; c < 52; c++) if (!used[c]) rest.push(c);
  const w = new Float64Array(n), sc = new Float64Array(n), sides = (G.hand ? G.hand.pots().pots.slice(1) : []).map(k => ({ e: k.eligible.map(s => ps.findIndex(p => p.seat === s)).filter(i => i >= 0), n: k.amount, w: new Float64Array(n) })).filter(k => k.e.length > 1);
  let total = 0, exact = true;
  const tally = () => {
    let best = -1, k = 0;
    for (let i = 0; i < n; i++) { const s = sc[i] = Engine.evalHand(hs[i]); if (s > best) { best = s; k = 1; } else if (s === best) k++; }
    for (let i = 0; i < n; i++) if (sc[i] === best) w[i] += 1 / k;
    for (const s of sides) { best = -1; for (const i of s.e) if (sc[i] > best) { best = sc[i]; k = 1; } else if (sc[i] === best) k++; for (const i of s.e) if (sc[i] === best) s.w[i] += 1 / k; }
    total++;
  };
  const put = (k, c) => { for (let i = 0; i < n; i++) hs[i][b0 + k] = c; };
  const m = rest.length;
  if (need <= 0) tally();
  else if (need === 1) for (let a = 0; a < m; a++) { put(0, rest[a]); tally(); }
  else if (need === 2) for (let a = 0; a < m; a++) { put(0, rest[a]); for (let b = a + 1; b < m; b++) { put(1, rest[b]); tally(); } }
  else {
    exact = false;
    let seed = 2166136261; for (const h of hs) for (let i = 0; i < b0; i++) seed = Math.imul(seed ^ (h[i] + 1), 16777619) >>> 0;
    const rnd = k => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * k); };
    for (let it = 0; it < 12000; it++) {
      for (let k = 0; k < need; k++) { const j = k + rnd(m - k), t = rest[k]; rest[k] = rest[j]; rest[j] = t; put(k, rest[k]); }
      tally();
    }
  }
  const eq = {}, pct = {}, fr = [], side = {};
  ps.forEach((p, i) => { let a = 0, b = 0; for (const s of sides) if (s.e.includes(i)) { a += s.n * s.w[i] / total; b += s.n; } if (b) side[p.seat] = Math.round(a / b * 100); });
  let sum = 0;
  ps.forEach((p, i) => { const e = w[i] / total; eq[p.seat] = e; pct[p.seat] = Math.floor(e * 100); sum += pct[p.seat]; fr.push([e * 100 - pct[p.seat], p.seat]); });
  fr.sort((a, b) => b[0] - a[0]);
  for (let i = 0; sum < 100 && i < fr.length; i++, sum++) pct[fr[i][1]]++;
  return { pct, eq, exact, side };
}

/* ───────────── 내 차례: 베팅 금액 ─────────────
 * 홀덤 앱들의 방식: 상황에 따라 뜻이 바뀌는 바로 고르기 단추(금액을 함께 보여 준다) + 양 끝의 최소·올인, 블라인드 단위로 움직이는 슬라이더,
 * 한 블라인드씩 올리고 내리는 단추, 숫자를 눌러 직접 입력.
 *   아직 아무도 올리지 않은 프리플랍  2.5 · 3 · 4 · 5BB. 한 명이 콜하고 들어왔으면 3 · 3.5 · 4 · 5BB, 둘 이상이면 보통 크기(3BB + 한 명마다 1BB)의 3/4 · 1 · 1⅓ · 1¾배
 *   앞에 베팅·레이즈가 있을 때        내가 마주한 금액의 2.5배 · 3배 · 4배, 풀(팟 크기 레이즈)
 *   플랍 이후 첫 베팅                 팟의 1/3 · 하프(1/2) · 2/3 · 풀(팟) (+ 자리가 되면 1.5배)
 * 팟 기준 레이즈는 표준식: 먼저 콜한 것으로 치고 (그 콜을 더한 팟) × 비율만큼 더 올린다. 금액은 칩 단위(Hand.chip)에 맞추고 Hand.legal 범위를 벗어나면 못 누른다. */
function buildRaise(H, Lg) {
  const cur = H.currentBet, unit = H.chip || 5, pre = H.street === 0;
  const c = { minTo: Lg.minTo, maxTo: Lg.maxTo, cur, unit, pre, pot: H.pot() + Lg.toCall, kind: pre && cur <= BB ? 'open' : cur > 0 ? 'raise' : 'bet',
    val: Lg.minTo, base: Math.floor(Lg.minTo / BB), n: 1, list: [], typing: false, raw: '' };
  c.n = Math.max(0, Math.ceil(c.maxTo / BB) - 1 - c.base) + 1;          // 슬라이더 칸: 최소 → 그 위 BB 의 배수들 → 올인
  /* 최소·올인이나 앞 단추와 같은 금액은 다시 넣지 않는다(두 단추가 함께 켜져 보인다) */
  const add = (key, label, to) => { to = Math.round(to / unit) * unit; if (to !== c.maxTo && !c.list.some(x => x.to === to)) c.list.push({ key, label, to, ok: to >= c.minTo && to <= c.maxTo }); };
  c.list.push({ key: 'min', label: '최소', to: c.minTo, ok: true });
  if (c.kind === 'open') {
    const limp = H.history.filter(h => h.street === 0 && h.type === 'call').length;
    /* 여럿이 콜만 하고 들어왔으면 +1BB 씩만 더해서는 네 크기가 거의 같아진다(여덟 명: 10 · 10.5 · 11 · 12BB) → 비율로 벌린다 */
    const base = 3 + limp;
    for (const k of limp > 1 ? [0.75, 1, 1.35, 1.75].map(f => Math.round(base * f)) : limp ? [3, 3.5, 4, 5] : [2.5, 3, 4, 5]) add('s', k + 'BB', k * BB);
  } else if (c.kind === 'raise') {
    for (const k of [2.5, 3, 4]) add('s', k + '배', cur * k);
    add('s', '풀', cur + c.pot);
  } else {
    add('s', '1/3', c.pot / 3); add('s', '하프', c.pot / 2); add('s', '2/3', c.pot * 2 / 3); add('s', '풀', c.pot);
    if (!L.short && (!L.compact || innerWidth >= 368)) add('s', '1.5배', c.pot * 1.5);       // 자리가 될 때만
  }
  c.list.push({ key: 'max', label: '올인', to: c.maxTo, ok: true });
  return c;
}
const posToAmt = (c, pos) => pos <= 0 ? c.minTo : pos >= c.n ? c.maxTo : (c.base + pos) * BB;
function amtToPos(c, v) {
  if (v <= c.minTo) return 0;
  if (v >= c.maxTo) return c.n;
  return c.n < 2 ? (v - c.minTo < c.maxTo - v ? 0 : 1) : clamp(Math.round(v / BB) - c.base, 1, c.n - 1);
}
function snapAmt(c, v) {
  if (!(v > c.minTo)) return c.minTo;
  if (v >= c.maxTo - c.unit / 2) return c.maxTo;
  return clamp(Math.round(v / c.unit) * c.unit, c.minTo, c.maxTo);
}
/* 금액의 뜻: 프리플랍은 블라인드 배수, 플랍 이후는 팟 대비. 앞 베팅이 있으면 그 몇 배인지도 */
function meaning(c, v) {
  if (v >= c.maxTo) return bbStr(v);
  const mult = c.kind === 'raise' ? Math.round(v / c.cur * 10) / 10 + '배' : '';
  if (c.pre) return bbStr(v) + (mult ? ' · ' + mult : '');
  return (mult ? mult + ' · ' : '') + '팟의 ' + Math.round((v - c.cur) / Math.max(1, c.pot) * 100) + '%';
}
function typedVal(c) { const n = parseInt(c.raw, 10); return isNaN(n) ? c.val : snapAmt(c, n); }
function setRaise(v, from) {
  const c = turnCtx && turnCtx.raise; if (!c) return;
  c.val = snapAmt(c, v);
  if (from !== 'range') ui.range.value = amtToPos(c, c.val);
  if (!c.typing) ui.amt.value = fmt(c.val);
  ui.range.setAttribute('aria-valuetext', fmt(c.val) + (c.val >= c.maxTo ? ' (올인)' : ' · ' + meaning(c, c.val)));
  syncRaise();
}
function syncRaise() {
  const c = turnCtx && turnCtx.raise; if (!c) return;
  const ask = L.compact && !turnCtx.open && c.maxTo > c.minTo;          // 좁은 화면: 먼저 금액 상자를 연다
  const v = c.typing ? typedVal(c) : c.val;
  const word = v >= c.maxTo ? '올인' : c.cur === 0 ? '벳' : '레이즈';
  setText(ui.raiseMain, ask ? (c.cur === 0 ? '벳' : '레이즈') : word + ' ' + fmt(v));
  setText(ui.raiseSub, ask ? '금액 고르기' : meaning(c, v));
  ui.raise.classList.toggle('ask', ask);
  ui.dec.disabled = v <= c.minTo; ui.inc.disabled = v >= c.maxTo;
  const bs = ui.presets.children;
  for (let i = 0; i < bs.length; i++) bs[i].classList.toggle('on', c.list[i].ok && c.list[i].to === v);
}
function buildPresets(c) {
  ui.presets.innerHTML = c.list.map((it, i) => '<button type="button" data-i="' + i + '"' + (it.key !== 's' ? ' class="end"' : '') + (it.ok ? '' : ' disabled') +
    ' aria-label="' + it.label + ' ' + fmt(it.to) + '"><b>' + it.label + '</b><i>' + fmt(it.to) + '</i></button>').join('');
  ui.range.max = c.n;
  ui.amt.placeholder = fmt(c.minTo) + '~';
  ui.hintAmt.textContent = fmt(c.minTo) + ' ~ ' + fmt(c.maxTo);
}
function pickShort(k) {
  const c = turnCtx && turnCtx.raise; if (!c) return;
  const mid = c.list.filter(it => it.key === 's'), it = mid[k];
  if (!it) return;
  if (L.compact && !turnCtx.open && c.maxTo > c.minTo) openRaise(true);
  if (!it.ok) { toast(it.to > c.maxTo ? it.label + ' ' + fmt(it.to) + ' · 칩 부족' : it.label + ' ' + fmt(it.to) + ' · 최소 ' + fmt(c.minTo)); return; }
  endType(false); setRaise(it.to);
}
/* 숫자 직접 입력. 터치 화면에서는 운영 체제 자판 대신 금액 상자 안의 숫자판을 쓴다(자판이 조작부를 가리지 않게) */
function beginType() {
  const c = turnCtx && turnCtx.raise; if (!c || c.typing) return;
  c.typing = true; c.raw = '';
  ui.amt.value = ''; ui.amt.placeholder = fmt(c.val);
  ui.box.classList.add('typing'); ui.box.classList.toggle('pad', ui.mqCoarse.matches);
  syncActions();
}
function endType(commit) {
  const c = turnCtx && turnCtx.raise;
  ui.box.classList.remove('typing', 'pad');
  if (!c || !c.typing) return;
  c.typing = false;
  const n = parseInt(c.raw, 10); c.raw = '';
  if (commit && !isNaN(n)) {
    const v = snapAmt(c, n);
    if (v !== n) { clampAt = performance.now(); toast(n < c.minTo ? '최소 ' + fmt(c.minTo) : n > c.maxTo ? '최대 ' + fmt(c.maxTo) : fmt(c.unit) + ' 단위'); }
    setRaise(v);
  } else setRaise(c.val);
  syncActions();
}
function typeKey(d) {
  const c = turnCtx && turnCtx.raise; if (!c) return;
  if (!c.typing) beginType();
  if (d === 'ok') { endType(true); return; }
  c.raw = d === 'b' ? c.raw.slice(0, -1) : (c.raw + d).replace(/^0+(?=\d)/, '').slice(0, 7);
  ui.amt.value = c.raw;
  syncRaise();
}
function openRaise(on) {
  if (!turnCtx || !turnCtx.raise) return;
  turnCtx.open = !!on;
  if (on && L.compact && Squeeze.active) Squeeze.exit();         // 금액을 고르는 동안에는 카드를 덮는다(둘이 같은 자리를 쓴다)
  if (!on) endType(false);
  syncActions();
}
function stepRaise(dir) {
  const c = turnCtx && turnCtx.raise; if (!c) return;
  if (L.compact && !turnCtx.open && c.maxTo > c.minTo) openRaise(true);
  if (c.typing) endType(true);
  setRaise(dir > 0 ? Math.min(c.maxTo, (Math.floor(c.val / BB) + 1) * BB) : Math.max(c.minTo, (Math.ceil(c.val / BB) - 1) * BB));
}
function syncActions() {
  const H = G.hand, me = human(), my = !!(G.pending && turnCtx), next = !!G.waitNext;
  const inPlay = !!H && !handOver && me.inHand && me.meshes.length === 2 && !(Net.on && Net.ended);
  /* 미리 고르기는 아직 내 차례가 돌아올 때만: 이미 행동했고 그 뒤로 올린 사람이 없거나, 방금 누른 행동을 하는 중이면 고를 것이 없다 */
  const canPre = inPlay && !my && !me.folded && !me.allIn && !G.revealed && H.canAct().length > 1 && !(me.acted && me.bet === H.currentBet) && (G.turn !== 0 || !!pre);
  if (pre && !canPre && !my) pre = null;
  if (canPre) {
    const t = H.legal(0).toCall;
    if (pre && pre.type === 'call' && pre.amt !== t) pre = null;
    setText(ui.preCallMain, t > 0 ? '콜 ' + fmt(t) : '체크');
    setText(ui.preFoldMain, t > 0 ? '폴드' : '체크/폴드');
    ui.preFold.setAttribute('aria-pressed', !!pre && pre.type === 'cf');
    ui.preCall.setAttribute('aria-pressed', !!pre && pre.type === 'call');
  }
  ui.preFold.hidden = ui.preCall.hidden = !canPre;
  ui.ff.hidden = !(inPlay && me.folded && !next) || Net.on && !Net.idle;      // 친구 테이블에서는 친구들도 모두 접었을 때만
  ui.ff.setAttribute('aria-pressed', ff);
  ui.fold.hidden = ui.call.hidden = !my;
  ui.show.hidden = ui.muck.hidden = !offer; Auto.sync();
  /* 복기 단추는 다음 판 카드가 내 앞에 올 때까지 둔다: 읽을 틈은 넉넉히 주고, 판은 그것 때문에 기다리지 않는다 */
  if (inPlay || my) carry = null;
  const rh = next ? G.handNo ? Review.last : null : carry && !Lounge.here && !Lounge.wanted ? carry : null, rv = !offer && Review.worth(rh);
  if (rv && ui.review._r !== rh) { const h = Review.head(rh); ui.review._r = rh; ui.review.className = 'btn ' + h.c; ui.review.children[1].textContent = h.t; }
  if (rv) setText(ui.review.children[0], handOver ? '이번 판 복기' : '지난 판 복기');
  ui.review.hidden = !rv;
  const c = my ? turnCtx.raise : null;
  ui.raise.hidden = !c;
  const one = !!c && c.maxTo <= c.minTo;                             // 올인밖에 못 하는 경우: 금액 조절이 필요 없다
  const showBox = !!c && !one && (!L.compact || turnCtx.open);
  ui.box.hidden = !showBox;
  if (!showBox) ui.box.classList.remove('typing', 'pad');
  document.body.classList.toggle('raising', showBox && L.compact);
  if (my) {
    const t = turnCtx.legal.toCall;
    ui.fold.disabled = t <= 0;
    setText(ui.callMain, t <= 0 ? '체크' : t >= me.chips ? '올인 콜 ' + fmt(t) : '콜 ' + fmt(t));
    if (c) syncRaise();
  }
  let set = turnCtx && turnCtx.open ? 'o' : ''; for (const b of ui.actions.children) set += b.hidden ? 0 : 1;
  if (set !== actSet) { actSet = set; actT = performance.now(); }
  if (ui._hudH !== ui.hud.offsetHeight) { ui._hudH = ui.hud.offsetHeight; layout(); }
}
/* 단추가 막 바뀐 순간의 손가락은 앞 단추를 두 번 두드린 것이다: 그 자리에 새로 나온 단추(폴드·벳 확정·빨리 넘기기)가 눌리지 않게 넘긴다 */
let actSet = '', actT = 0, carry = null;            // carry = 다음 판이 시작됐어도 단추를 남겨 둘 지난 판의 복기
const bounce = e => { if (e.isTrusted && performance.now() - actT < 300) { e.stopPropagation(); e.preventDefault(); } };
function myTurnCue(on, toCall) {
  document.body.classList.toggle('myturn', on); P3D.emit('myturn', { on, toCall: toCall || 0 });
  if (!on) { if (titleKeep) { document.title = titleKeep; titleKeep = ''; } return; }
  live('내 차례예요. ' + (toCall > 0 ? '콜 ' + fmt(toCall) + '.' : '체크할 수 있어요.'));
  try { if (navigator.vibrate && !P3D.reduced && P3D.speed >= 0.5) navigator.vibrate(25); } catch (e) {}
  if (document.hidden) { titleKeep = document.title; document.title = '● 내 차례 — ' + titleKeep; }
}
G.atStake = () => { const me = human(); return G.seatState() === 'live' && (me.meshes.length > 0 || me.total > 0); };      // 폴드하고 일어나는지 되물을 만한가: 막 섞는 중이라 받은 카드도 낸 칩도 없으면 그냥 일어난다
/* 판 도중에 일어나기(lounge.js): 화면을 잠깐 어둡게 하고 나는 폴드, 남은 판은 상대끼리 순식간에 마친다 */
let quit = false, dealing = false;      // dealing = 판이 돌아가는 동안. 판이 없을 때(딜러가 치우는 중, 직원이 칩을 가져오는 중)는 어둡게 할 것도 없다: 어두워지면 되돌려 줄 판의 끝이 오지 않아 화면이 까맣게 남는다
G.quitting = () => quit;
G.seatState = () => {
  const H = G.hand, me = human();
  if (!H || handOver || !me.inHand || me.folded) return 'free';
  return me.allIn || G.revealed || G.runout || decided || (!G.pending && H.canAct().length <= 1) ? 'locked' : 'live';      // locked = 더 할 행동이 없고 결과만 남았다
};
G.quitHand = () => {
  if (quit || !dealing) return;
  quit = true; ff = false; pre = null;
  document.body.classList.add('away');
  if (G.boardLook) lookBoard(false);
  setTimeout(() => { if (quit) P3D.speed = 0.004; }, 240);
  if (offer) offer.done(false);
  if (G.pending) G.pending({ type: 'fold' });
};
function quitDone() { dealing = false; if (!quit) return; quit = false; P3D.speed = G.opts.speed; document.body.classList.remove('away'); }
function humanAction(p) {
  const H = G.hand;
  if (quit) return Promise.resolve({ type: 'fold' });
  if (G.auto) { const d = Engine.decide(H, p.seat, p.style); return Promise.resolve(d); }
  const Lg = H.legal(p.seat);
  if (pre) {
    /* 미리 골라 둔 행동: 조건이 그대로일 때만 쓴다 */
    const mine = pre;
    let a = null;
    if (mine.type === 'cf') a = { type: Lg.toCall > 0 ? 'fold' : 'check' };
    else if (mine.type === 'call' && mine.amt === Lg.toCall) a = { type: Lg.toCall > 0 ? 'call' : 'check' };
    if (a) return sleep(380).then(() => { pre = null; return G.auto ? Engine.decide(H, p.seat, p.style) : a; });     // 단추는 눌린 채로 잠깐 보인다
    pre = null;
  }
  return new Promise(res => {
    /* 유효 스택: 나와, 아직 판에 남은 상대 가운데 가장 깊은 사람 중 작은 쪽(이번 라운드에 낸 것 포함) */
    let deep = 0;
    for (const q of H.live()) if (q !== p) deep = Math.max(deep, q.chips + q.bet);
    turnCtx = { legal: Lg, raise: null, open: false, eff: Math.min(p.chips + p.bet, deep) };
    if (Lg.canRaise) { turnCtx.raise = buildRaise(H, Lg); buildPresets(turnCtx.raise); }
    const clock = shotClock(Lg);
    G.pending = a => {
      G.pending = null; turnCtx = null; clock();
      ui.box.classList.remove('typing', 'pad');
      if (document.activeElement === ui.amt) ui.amt.blur();
      myTurnCue(false);
      updateHUD();
      res(a);
    };
    Review.prep(H); myTurnCue(true, Lg.toCall);
    if (turnCtx.raise) setRaise(Lg.minTo);
    updateHUD();
  });
}
/* 생각할 시간(TDA 의 클락: 20초 + 딜러가 세는 10초 카운트다운 = 30초). 넘기면 체크할 수 있으면 체크, 아니면 패가 죽는다(폴드).
 * 손의 일이라 실제 시간으로 센다. 혼자 치는 판에서는 화면을 떠나 있는 동안 멈춘다 */
const SHOT = 30, COUNT = 10;
function shotClock(Lg) {
  let left = SHOT, t = 0, el = ui.shot;
  if (!el) { el = ui.shot = document.createElement('div'); el.id = 'shot'; el.hidden = true; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<i></i><b></b>'; ui.hud.appendChild(el); }
  const show = () => {
    const on = left <= 15; if (el.hidden === on) el.hidden = !on;
    if (!on) return;
    el.firstChild.style.transform = 'scaleX(' + Math.max(0, left / 15) + ')'; el.classList.toggle('hot', left <= COUNT);
    setText(el.lastChild, left <= COUNT ? String(Math.max(0, left)) : '');
  };
  const tick = () => {
    if (Net.on || !document.hidden && !document.body.dataset.sheet) {      // 혼자 치는 판: 화면을 떠났거나 설정·기록·도움말을 펴 둔 동안에는 멈춘다
      left--; show();
      if (left === COUNT) live('남은 시간 ' + COUNT + '초.');
      if (left <= COUNT && left > 0) { Dealer.say(String(left), 900); Sfx.play('tick', { gain: 0.5 }); try { if (navigator.vibrate && !P3D.reduced) navigator.vibrate(12); } catch (e) {} }
      if (left <= 0) {
        const a = { type: Lg.toCall > 0 ? 'fold' : 'check' };
        
        if (G.pending) G.pending(a);
        return;
      }
    }
    t = setTimeout(tick, 1000);
  };
  t = setTimeout(tick, 1000);
  return () => { clearTimeout(t); el.hidden = true; el.classList.remove('hot'); };
}
function holdRepeat(btn, fn) {
  /* 누르고 있으면 되풀이(실제 시간 기준 — 손의 조작이므로 게임 속도와 무관) */
  let t1 = 0, t2 = 0;
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  btn.addEventListener('pointerdown', e => { if (e.button) return; stop(); t1 = setTimeout(() => { t2 = setInterval(fn, 70); }, 380); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) btn.addEventListener(ev, stop);
  btn.addEventListener('click', fn);
}
function toggleSqueeze() {
  /* squeeze.js 가 같은 키·누름을 직접 받는 판이어도 두 번 뒤집히지 않게: 한 박자 뒤에도 상태가 그대로일 때만 바꾼다 */
  if (!Squeeze.available() && !Squeeze.active) return;
  const was = Squeeze.active;
  setTimeout(() => { if (Squeeze.active === was && (was || Squeeze.available())) Squeeze.toggle(); }, 0);
}
function bindUI() {
  Object.assign(ui, {
    top: $('top'), hud: $('hud'), actions: $('actions'), hint: $('hint'), center: $('center'), live: $('live'), logList: $('logList'), viewBtn: $('viewBtn'), tools: $('tools'),
    handNo: $('handNo'), street: $('streetName'), strip: $('boardStrip'), boardBtn: $('boardBtn'),
    myCards: $('myCards'), myEq: $('myEq'), myInfo: $('myInfo'), myHand: $('myHand'), chips: $('myChipAmt'), myBB: $('myBB'), myAct: $('myAct'), myPos: $('myPos'), status: $('status'), gain: $('gain'), review: $('reviewBtn'),
    fold: $('foldBtn'), call: $('callBtn'), raise: $('raiseBtn'), box: $('raiseBox'), range: $('raiseRange'), dec: $('raiseDec'), inc: $('raiseInc'),
    amt: $('raiseAmt'), hintAmt: $('amtHint'), presets: $('presets'), keypad: $('keypad'),
    preFold: $('preFold'), preCall: $('preCall'), ff: $('ffBtn'), show: $('showBtn'), muck: $('muckBtn'), overlay: $('overlay'),
    mqCompact: matchMedia('(max-width:1079px),(max-height:500px)'), mqShort: matchMedia('(max-height:500px)'),
    mqPort: matchMedia('(max-width:700px) and (min-height:501px)'), mqCoarse: matchMedia('(pointer:coarse)'),
  });
  ui.mini = [...ui.myCards.children];
  ui.strip.innerHTML = '';
  ui.board = [0, 1, 2, 3, 4].map(() => { const d = document.createElement('span'); d.className = 'mini bd blank'; ui.strip.appendChild(d); return d; });
  ui.callMain = ui.call.firstElementChild; ui.raiseMain = ui.raise.firstElementChild; ui.raiseSub = ui.raise.children[1];
  ui.preFoldMain = ui.preFold.firstElementChild; ui.preCallMain = ui.preCall.firstElementChild;

  ui.actions.addEventListener('click', bounce, true);
  ui.fold.onclick = () => G.pending && !ui.fold.disabled && G.pending({ type: 'fold' });
  ui.call.onclick = () => G.pending && G.pending(G.hand.legal(0).toCall <= 0 ? { type: 'check' } : { type: 'call' });
  ui.raise.onclick = () => {
    const c = turnCtx && turnCtx.raise;
    if (!G.pending || !c) return;
    if (L.compact && !turnCtx.open && c.maxTo > c.minTo) { openRaise(true); return; }
    if (c.typing) endType(true);
    /* 방금 넣은 숫자가 범위에 맞춰 고쳐졌다면 한 번은 걸지 않고 고쳐진 금액을 보여 준다 */
    if (performance.now() - clampAt < 700) { clampAt = 0; return; }
    G.pending({ type: 'raise', to: c.val });
  };
  ui.range.oninput = () => { const c = turnCtx && turnCtx.raise; if (c) { if (c.typing) endType(false); setRaise(posToAmt(c, +ui.range.value), 'range'); } };
  ui.range.addEventListener('keydown', e => {
    const c = turnCtx && turnCtx.raise; if (!c) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowUp') stepRaise(1);
    else if (k === 'ArrowLeft' || k === 'ArrowDown') stepRaise(-1);
    else if (k === 'PageUp') setRaise(c.val + 5 * BB);
    else if (k === 'PageDown') setRaise(c.val - 5 * BB);
    else if (k === 'Home') setRaise(c.minTo);
    else if (k === 'End') setRaise(c.maxTo);
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  holdRepeat(ui.dec, () => stepRaise(-1));
  holdRepeat(ui.inc, () => stepRaise(1));
  ui.presets.onclick = e => {
    const b = e.target.closest ? e.target.closest('button') : null, c = turnCtx && turnCtx.raise;
    if (!b || !c || b.disabled) return;
    const it = c.list[+b.dataset.i];
    if (it) { endType(false); setRaise(it.to); }
  };
  $('raiseClose').onclick = () => { openRaise(false); ui.raise.focus({ preventScroll: true }); };
  /* 금액 직접 입력 */
  const syncMode = () => { ui.amt.inputMode = ui.mqCoarse.matches ? 'none' : 'numeric'; };
  syncMode();
  if (ui.mqCoarse.addEventListener) ui.mqCoarse.addEventListener('change', syncMode);
  ui.amt.addEventListener('focus', beginType);
  ui.amt.addEventListener('click', beginType);
  ui.amt.addEventListener('blur', () => endType(true));
  ui.amt.addEventListener('input', () => {
    const c = turnCtx && turnCtx.raise; if (!c) return;
    if (!c.typing) beginType();
    c.raw = ui.amt.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '').slice(0, 7);
    if (ui.amt.value !== c.raw) ui.amt.value = c.raw;
    syncRaise();
  });
  ui.amt.addEventListener('keydown', e => {
    const k = e.key;
    if (k === 'Enter') { e.preventDefault(); endType(true); ui.raise.focus({ preventScroll: true }); }
    else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); endType(false); ui.raise.focus({ preventScroll: true }); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); stepRaise(k === 'ArrowUp' ? 1 : -1); ui.amt.select(); }
  });
  ui.keypad.addEventListener('pointerdown', e => e.preventDefault());           // 입력 칸의 초점을 빼앗지 않는다
  ui.keypad.onclick = e => { const b = e.target.closest ? e.target.closest('button') : null; if (b) typeKey(b.dataset.d); };

  const setPre = type => {
    if (ui.preFold.hidden) return;
    pre = pre && pre.type === type ? null : type === 'call' ? { type, amt: G.hand.legal(0).toCall } : { type };
    updateHUD();
  };
  ui.preFold.onclick = () => setPre('cf');
  ui.preCall.onclick = () => setPre('call');
  ui.show.onclick = () => { if (offer) offer.done(true); };
  ui.muck.onclick = () => { if (offer) offer.done(false); };
  ui.review.onclick = () => App.open('log', 'review');
  ui.ff.onclick = () => { if (Net.on) return Net.hurry(); ff = !ff; P3D.speed = G.opts.speed * (ff ? 0.3 : 1); updateHUD(); };
  ui.myCards.onclick = toggleSqueeze;
  ui.viewBtn.onclick = () => { if (G.boardLook) lookBoard(false); View.reset(); reframe(); };
  ui.boardBtn.onclick = () => lookBoard();

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = t && t.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && t.type !== 'range')) return;
    if (!ui.overlay.hidden) {                                   // 대화 상자: Tab 이 그 안에서만 돈다
      if (e.key === 'Tab') {
        const bs = [...ui.overlay.querySelectorAll('button:not([hidden])')], i = bs.indexOf(document.activeElement);
        e.preventDefault(); bs[(i + (e.shiftKey ? bs.length - 1 : 1)) % bs.length].focus();
      }
      return;
    }
    if (document.body.dataset.sheet === 'settings') return;     // 설정을 만지는 동안에는 게임 단축키를 받지 않는다
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const arrow = k.indexOf('Arrow') === 0;
    if (e.repeat && !arrow) return;
    if (k === 'o') { if (offer) offer.done(true); }
    else if (k === 'f') { if (offer) offer.done(false); else if (!ui.fold.hidden) ui.fold.click(); else if (!ui.preFold.hidden) ui.preFold.click(); }
    else if (k === 'c') { if (!ui.call.hidden) ui.call.click(); else if (!ui.preCall.hidden) ui.preCall.click(); }
    else if (k === 'r') { if (!ui.raise.hidden) ui.raise.click(); }
    else if (k === 's') toggleSqueeze();
    else if (k === 'b') { if (!Squeeze.active) lookBoard(); }
    else if (k >= '1' && k <= '5') { if (turnCtx && turnCtx.raise && !Squeeze.active) pickShort(+k - 1); }
    else if ((k === ' ' || k === 'Enter') && G.waitNext && tag !== 'BUTTON') { e.preventDefault(); G.waitNext(); }
    else if (k === 'Escape') { if (turnCtx && turnCtx.open && L.compact) openRaise(false); else if (G.boardLook && !Squeeze.active) lookBoard(false); }
    else if (tag === 'INPUT') return;
    else if (k === 'ArrowUp' || k === 'ArrowDown') { if (turnCtx && turnCtx.raise) { e.preventDefault(); stepRaise(k === 'ArrowUp' ? 1 : -1); } }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (!Squeeze.active) { e.preventDefault(); View.nudge(k === 'ArrowLeft' ? -0.1 : 0.1, 0); } }
    else if (k === '0' || k === 'Home') { if (G.boardLook) lookBoard(false); View.reset(); reframe(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && titleKeep) { document.title = titleKeep; titleKeep = ''; } });

  View.onLook = () => { G.looked = true; };
  /* 3D 보드를 누르면 가까이 보고, 다시 누르거나 다른 곳을 누르면 돌아온다. 내 카드를 누르는 것은 squeeze.js 가 직접 받는다(여기서는 건드리지 않는다) */
  View.addTap(e => {
    if (Squeeze.active || View.overridden) return;
    if (G.boardCards.length && overBoard(e.clientX, e.clientY)) lookBoard();
    else if (G.boardLook) lookBoard(false);
  });
  View.onLean = on => { if (!on && G.boardLook) { G.boardLook = false; syncLook(); updateHUD(); } };
  View.hover = (x, y) => { const z = !Squeeze.active && !View.overridden && G.boardCards.length > 0 && overBoard(x, y); if (ui._zoom !== z) { ui._zoom = z; P3D.canvas.classList.toggle('zoomable', z); } };
  Squeeze.onPeek = i => {
    const me = human();
    me.peeked[i] = true; updateHUD();
    if (me.peeked[0] && me.peeked[1]) live('내 카드: ' + me.cards.map(spoken).join(', '));
  };
  Squeeze.onChange = on => {
    if (on) { if (turnCtx && turnCtx.open && L.compact) openRaise(false); if (G.boardLook) lookBoard(false); }
    updateHUD();
  };

  const onMq = () => { layout(); syncActions(); };
  for (const m of [ui.mqCompact, ui.mqShort, ui.mqPort]) { if (m.addEventListener) m.addEventListener('change', onMq); else if (m.addListener) m.addListener(onMq); }
  addEventListener('resize', layout); { let t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(reframe, 160); }); }
  if (window.ResizeObserver) { const ro = new ResizeObserver(layout); ro.observe(ui.top); ro.observe(ui.hud); }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const p of G.players) if (p.tag) p.tag._c = undefined; if (tv) tv.key = ''; layout(); updateHUD(); });
}

/* ───────────── 한 판 ───────────── */
function actionLabel(r) {
  if (r.type === 'fold') return '폴드';
  if (r.type === 'check') return '체크';
  if (r.type === 'call') return r.allIn ? '올인 콜' : '콜 ' + fmt(r.to);
  return (r.allIn ? '올인 ' : r.opened ? '벳 ' : '레이즈 ') + fmt(r.to);
}
/* 방송 자막처럼: 액션이 나오는 순간 그 사람 이름표 위에 굵은 글자가 떴다 사라진다(RAISE 금액 · ALL-IN · CALL · CHECK). 폴드는 이름 자리에 FOLD */
const FOLDMS = 1200;
const TAGW = [['체크', 'CHECK'], ['콜', 'CALL'], ['레이즈', 'RAISE'], ['벳', 'BET'], ['폴드', 'FOLD'], ['먹', 'MUCK']];
function tagWord(s) { for (const [k, e] of TAGW) if (s === k || s.startsWith(k + ' ')) return e + s.slice(k.length); return s; }      // 이름표의 액션은 영어로(기록과 딜러의 말은 그대로)
function popAction(p, r) {
  if (r.type === 'fold') { p.foldAt = performance.now(); setTimeout(updateHUD, FOLDMS + 40); return; }
  return;      // 큰 글자는 띄우지 않는다: 이름 밑 줄에 영어로 적는다(tagWord)
  if (!p.tag || p.isHuman && !p.lane) return;      // 올인은 따로 띄우지 않는다: 이름 밑 줄에 ALL-IN
  const old = p.tag.querySelector('.pop'); if (old) old.remove();
  const el = document.createElement('div'), all = r.allIn && r.type !== 'check';
  el.className = 'pop ' + (all ? 'allin' : r.type);
  const b = document.createElement('b'); b.textContent = all ? 'ALL-IN' : r.type === 'check' ? 'CHECK' : r.type === 'call' ? 'CALL' : r.opened ? 'BET' : 'RAISE'; el.appendChild(b);
  if (r.type !== 'check' && r.to > 0) { const s = document.createElement('span'); s.textContent = fmt(r.to); el.appendChild(s); }
  el.style.setProperty('--fx', ((p.drawX || 0) + (p.tagW || 80) / 2 < innerWidth / 2 ? -1 : 1) * 80 + 'px');
  p.tag.appendChild(el); setTimeout(() => el.remove(), 1500);
}
function noteAction(p, r) {
  popAction(p, r);
  p.actKind = r.allIn && r.type !== 'fold' && r.type !== 'check' ? 'allin' : r.type;
  const text = who(p) + ' ' + p.lastAction + (r.type === 'call' && r.allIn ? ' ' + fmt(r.to) : '');
  logLine(text, p.isHuman ? 'me' : r.type === 'fold' ? 'dimmed' : '');
  if (!p.isHuman) live(text);
}
function lookAt(p, soon) { View.follow(p && !p.isHuman && G.opts.follow ? seats[p.seat].bet : null, soon || !!p && p.isHuman); }      // 얼굴이 아니라 베팅이 놓이는 자리. 내 차례가 되면 머뭇거리지 않고 곧바로 가운데로 돌아온다
/* 손이 어디선가 맴돌거나 막혀도 판은 간다: 이만큼(ms) 기다려도 끝나지 않으면 그 사람의 몸짓을 거두고(쥔 칩은 놓고 남은 칩은 스스로 간다) 이어 간다 */
const LATE = 14000;
async function within(job, p) {
  let on = true; const end = () => { on = false; }; job.then(end, end);
  for (let t = 0; on && t < LATE; t += 200) await Promise.race([job, sleep(200)]);
  if (on) { Actors.still(p); await Promise.race([job, sleep(1500)]); }
}
async function bettingRound() {
  const H = G.hand;
  let seat = H.beginRound();
  while (seat >= 0) {
    const p = G.players[seat];
    G.turn = seat; Actors.turn(p); Dealer.announce('turn', { player: p }); lookAt(p); updateHUD(); P3D.emit('turn', { p, toCall: H.legal(seat).toCall });
    let a;
    if (Net.on) a = await Net.act(p, H, () => humanAction(p));
    else if (p.isHuman) a = await humanAction(p);
    else { a = Engine.decide(H, seat, Engine.tilted(Engine.graded(p.style, gradeOf(p)), p.tilt)); await Actors.think(p, a); }
    if (p.isHuman) { await Squeeze.exit(); if (!G.auto && !quit) Review.note(H, a); }
    const r = H.act(seat, a);
    p.lastAction = actionLabel(r);
    Dealer.announce('action', { player: p, result: r, label: p.lastAction });
    noteAction(p, r);
    updateHUD(); P3D.emit('act', { p, r, label: p.lastAction, pot: H.pot(), street: H.street });
    await within(Actors.act(p, r), p);
    if (r.type === 'fold') Dealer.muck(p);
    refreshChips(p); updateHUD();
    seat = H.toAct;
    if (seat >= 0) await sleep(220);
  }
  G.turn = -1; Actors.turn(null); lookAt(null); updateHUD();
  await giveBack(H.returnExtra());
}
/* 아무도 받아 주지 않은 초과 베팅은 콜이 끝나자마자 낸 사람이 도로 가져간다: 팟에는 실제로 다투는 칩만 남는다 */
async function giveBack(x) {
  if (!x) return;
  const p = G.players[x.seat], lone = G.hand.live().length < 2;
  if (!lone) logLine(who(p) + ' 남는 칩 ' + fmt(x.amount) + ' 돌려받음', 'dimmed');      // 다 접어서 이긴 판이면 따로 적지 않는다
  /* 다 접어서 이긴 판: 낸 칩은 제 앞에 그대로 둔다. 딜러가 나머지 칩을 모아 밀어 주면 그때 함께 가져온다(p.owed = 이미 내 것이지만 아직 베팅 자리에 있는 몫) */
  if (lone) { p.owed = x.amount; updateHUD(); return; }
  if (Actors.takeBack) await within(Actors.takeBack(p, x.amount), p);
  refreshChips(p); updateHUD();
}
/* hold = 올인 쇼다운으로 가는 판: 다투는 사람들이 건 칩은 팟으로 걷지 않고 낸 자리에 그대로 둔다. 승부가 나면 진 사람 칩만 딜러가 걷어 이긴 사람에게 민다(payHeld).
 * p.held = 그렇게 베팅 자리에 남아 있는 칩. 접은 사람이 낸 칩과 앤티는 여느 때처럼 팟으로 */
async function collect(hold) {
  const H = G.hand, bettors = G.players.filter(p => p.bet > 0);
  const lone = H.live().length === 1 && Actors.pullBet ? H.live()[0] : null;      // 다 접어서 이긴 사람: 낸 칩은 제 앞에 둔다
  const keep = hold && Dealer.bury && Actors.pullBet ? bettors.filter(p => !p.folded && !(p.dead > 0)) : lone && lone.bet > 0 && !(lone.dead > 0) ? [lone] : [];
  if (lone && !keep.length && lone.owed > 0 && !(lone.held > 0)) { Chips.setStack(lone.betGroup, 0); lone.owed = 0; refreshChips(lone); }      // 앤티가 섞인 더미(빅 블라인드)는 여느 때처럼 통째로 걷는다
  for (const p of keep) p.held = (p.held || 0) + p.bet;
  const rest = bettors.filter(p => !keep.includes(p)), heldSum = G.players.reduce((a, p) => a + (p.held || 0), 0);
  if (rest.length) await Dealer.collectBets(rest, H.pot() - heldSum);
  H.endRound();
  for (const p of G.players) { if (!p.folded && !p.allIn) { p.lastAction = ''; p.actKind = ''; } p.dead = p.late = 0; if (!(p.held > 0)) Chips.setStack(p.betGroup, 0); }
  pre = null;                  // 새 카드가 깔리면 미리 선택은 푼다(카드를 보고 다시 고르게 — 새 카드 뒤에 저절로 폴드되는 일이 없도록)
  updateHUD();
}
function noteShown(p) {
  const H = G.hand, name = H.board.length >= 3 ? Engine.ranked(Engine.evalHand(p.cards.concat(H.board))) : '';
  logLine(who(p) + ' 공개 ' + p.cards.map(spoken).join(', ') + (name ? ' — ' + name : ''), p.isHuman ? 'me' : '',
    who(p).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';') + ' 공개 ' + cardsHTML(p.cards) + (name ? ' — ' + name : ''));
}
/* ── 계약 자세 지키기(옛 dealer.js / actors.js 대비) ──
 * 연출이 끝났는데 카드가 계약 자세(P3D.boardPose / P3D.showPose 의 자리·크기, 점보 그림)에 있지 않으면 그 자리로 옮겨 놓는다.
 * 새 모듈이 계약대로 놓으면(5 cm·크기 5 % 안) 아무것도 하지 않는다. 여기서 옮긴 카드는 다음 판에 걷기 전에 크기와 그림을 되돌린다. */
const alive = m => !!m && !m.userData.disposed && !!m.parent;
function offPose(m, q) { return Math.hypot(m.position.x - q.x, m.position.z - q.z) > 0.05 || Math.abs(m.scale.x - q.s) > 0.05 * q.s; }
function fixBoard() {
  for (let i = 0; i < G.boardCards.length; i++) {
    const m = G.boardCards[i], q = P3D.boardPose(i);
    if (!alive(m) || !offPose(m, q)) continue;
    P3D.killTweens(m); Cards.setJumbo(m, true);
    m.position.set(q.x, q.y, q.z); m.rotation.set(q.rx, q.ry, 0); m.scale.setScalar(q.s);
    if (moved.indexOf(m) < 0) moved.push(m);
  }
}
function fixShown(p) {
  const jobs = [];
  p.meshes.forEach((m, i) => {
    const q = Actors.shownPose(p.seat, i);
    if (!alive(m) || !offPose(m, q)) return;
    P3D.killTweens(m); Cards.setJumbo(m, true);
    if (moved.indexOf(m) < 0) moved.push(m);
    jobs.push(P3D.tween(m, { x: q.x, y: q.y, z: q.z, rx: q.rx, ry: q.ry, rz: 0, s: q.s }, 420, { arc: 0.05, ease: P3D.easeOut, delay: i * 50 }));
  });
  return jobs.length ? Promise.all(jobs) : null;
}
function unfix() {
  for (const m of moved) if (alive(m)) { Cards.setJumbo(m, false); m.scale.setScalar(1); }
  moved.length = 0;
}
let nextOdds = null;                                           // 딜러가 손을 대기 전에 세어 둔 승률: 카드가 펼쳐지는 순간(watchOpen) 바꾼다
function setOdds(ps) {
  G.odds = ps && ps.length > 1 ? calcOdds(ps, G.hand.board) : null; nextOdds = null;
  updateHUD();
}
/* 한 사람이 패를 깐다: 이름표·기록에 올리고, 몸짓(Actors.showCards)을 기다린다. 내 패는 이때부터 본 것으로 친다 */
async function tableHand(p, opt) {
  if (p.isHuman) p.peeked = [true, true];
  updateHUD();
  await (opt ? Actors.showCards(p, opt) : Actors.showCards(p));
  if (p.isHuman) { p.tabled = true; Dealer.announce('table', { cards: p.cards, allIn: !!P3D.laneOf(p.seat) }); }
  if (!p.isHuman) p.shown = cardsHTML(p.cards);                 // 이름표는 카드가 실제로 뒤집힌 다음에 알려 준다
  noteShown(p);
  updateHUD(); P3D.emit('show', { p });
  const fix = fixShown(p);
  if (fix) await fix;
}
/* 패를 까기 시작하면 테이블 쪽으로 한 번만 조금 다가간다. 까는 사람마다 따라 돌지 않는다(어지럽다) */
async function gazeAt(p, all) { frameTable(all); }
/* 안 보여 줘도 되는 내 패: 잠깐 기다려 주고, 그동안 '테이블링'을 누르면 보여 준다. 그냥 두면 먹으로 간다 → true = 보여 준다 */
function askShow(ms) {
  if (Auto.on('aMuck')) return Promise.resolve(false);      // 오토 '묻지 않고 덮기'
  offered = true;
  if (G.auto || P3D.speed < 0.05) return Promise.resolve(false);
  return new Promise(res => {
    offer = { t: 0, ms, done(v) { if (!offer) return; offer = null; updateHUD(); res(v); } };
    updateHUD();
    live('패를 보여 주려면 테이블링을 누르세요. 안 보여 줘도 되고, 그냥 두면 먹으로 갑니다.');
  });
}
async function muckHand(p) {
  p.lastAction = '먹'; p.actKind = 'muck'; p.mucked = true; updateHUD();
  logLine(who(p) + ' 먹', 'dimmed'); P3D.emit('muck', { p });
  await within(Actors.act(p, { type: 'muck' }), p); Dealer.muck(p); await sleep(250);
}
/* 올인 쇼다운: 다들 잇달아 패를 보드 옆으로 던지고 딜러가 보드 양옆에 반듯이 줄을 맞춘다. 보드와 모두의 패가 한눈에 들어온다 */
async function layOpen(seq, then) {
  P3D.setLanes(seq.map(p => p.seat), innerWidth < innerHeight ? 0.084 : 0.016, Dealer.buttonSpot && { x: Dealer.buttonSpot.x, z: Dealer.buttonSpot.z, r: Chips.BUTTON_R });      // 세로 화면은 줄 사이에 이름·승률·족보가 들어간다
  clearLanes(seq);
  Dealer.announce('allin', { seats: seq.map(p => p.seat) }); P3D.emit('runout', { seats: seq.map(p => p.seat) });
  logLine('올인 쇼다운', 'st'); updateHUD();
  frameTable(seq); await sleep(260); const open = [];
  for (const p of seq) { open.push(tableHand(p, { allIn: true })); if (p !== seq[seq.length - 1]) await sleep(seq.length > 4 ? 210 : 320); }
  await Promise.all(open);
  if (then) then();
  frameTable(seq); if (Dealer.square) await Dealer.square(seq);
  frameTable(seq); await Promise.all(seq.map(fixShown));      // 패를 까기 직전에 화면을 돌려 봤으면 그때는 구도를 못 잡았다
}
/* 올인한 칩은 낸 자리에 그대로 있다: 보드 옆에 패를 깔 칸과 겹치면 보드 아래 줄은 칸을 옆으로 옮기고, 보드 옆 줄은 주인이 칩을 바깥으로 조금 민다 */
function clearLanes(seq) {
  const box = q => { let x0 = 9, x1 = -9, z0 = 9, z1 = -9; for (const c of Chips.columnsOf(q.betGroup)) { x0 = Math.min(x0, c.x - 0.02); x1 = Math.max(x1, c.x + 0.02); z0 = Math.min(z0, c.z - 0.02); z1 = Math.max(z1, c.z + 0.02); } return x1 > x0 ? { x0, x1, z0, z1 } : null; };
  const piles = G.players.filter(q => q.held > 0).map(q => ({ q, b: box(q) })).filter(o => o.b), ls = seq.map(p => P3D.laneOf(p.seat)).filter(Boolean);
  const hit = (l, b, dx) => { const hw = l.hw + 0.012, hh = Cards.H * l.s / 2 + 0.01; return !(b.x1 < l.x + dx - hw || b.x0 > l.x + dx + hw || b.z1 < l.z - hh || b.z0 > l.z + hh); };
  const mid = ls.filter(l => !l.side);
  if (mid.length && piles.some(o => mid.some(l => hit(l, o.b, 0)))) {      // 보드 아래 줄: 줄 전체를 칩이 없는 쪽으로
    const free = dx => !piles.some(o => mid.some(l => hit(l, o.b, dx)));
    let best = 0; for (let d = 0.01; d <= 0.3 && !best; d += 0.01) best = free(-d) ? -d : free(d) ? d : 0;
    for (const l of mid) l.x += best;
  }
  for (const o of piles) for (const l of ls) {
    if (!l.side || !hit(l, o.b, 0)) continue;
    const g = o.q.betGroup, dx = l.side > 0 ? l.x + l.hw + 0.014 - o.b.x0 : l.x - l.hw - 0.014 - o.b.x1, x = g.position.x + dx, z = g.position.z;
    if (!g.userData.home0) g.userData.home0 = g.position.clone();
    const job = Actors.slideBet && Actors.slideBet(o.q, x, z) || P3D.tween(g, { x, z }, 300); if (job && job.catch) job.catch(() => {});
    o.b.x0 += dx; o.b.x1 += dx;
  }
}
/* 올인 런아웃: 다투는 칩은 낸 자리에 그대로 있다. 마지막 공격자부터 시계 방향으로 패를 던져 깔고, 승률을 띄운다 */
async function openRunout() {
  const H = G.hand, ps = H.live(), n = G.players.length;
  if (Net.on) await Net.reveal(ps);
  G.revealed = true; G.runout = true;
  const left = s => (s - H.dealer - 1 + n) % n;
  const first = H.aggressor >= 0 && ps.includes(G.players[H.aggressor]) ? H.aggressor : ps.slice().sort((a, b) => left(a.seat) - left(b.seat))[0].seat;
  const seq = ps.slice().sort((a, b) => (a.seat - first + n) % n - (b.seat - first + n) % n);
  await layOpen(seq, () => setOdds(seq));             // 승률은 다 깔리는 대로: 딜러가 줄을 맞추는 동안 읽는다
  live(seq.map(p => who(p) + (!G.odds.pct[p.seat] && G.odds.side[p.seat] ? ' 사이드 팟 ' + G.odds.side[p.seat] : ' 승률 ' + G.odds.pct[p.seat]) + '퍼센트').join(', '));
  await sleep(450);
  return seq;
}
/* 패 공개(평소 쇼다운): order(좌석 배열) 순서로 한 명씩. 진 패는 보여 주지 않고 덮는다. 덮는 사람들은 앞사람의 카드가 나가면 곧바로 이어서 덮고, 내가 보여 줄지 고르는 동안 다른 사람을 세워 두지 않는다 */
async function revealAll(order, mucks) {
  await Squeeze.exit();
  G.revealed = true;
  const live = G.hand.live();
  Dealer.announce('showdown', { players: live });
  const seq = (order || []).map(s => G.players[s]).filter(p => live.includes(p));
  for (const p of live) if (!seq.includes(p)) seq.push(p);
  const wide = seq.filter(p => !(mucks && mucks.includes(p.seat) && !p.isHuman));
  frameTable(wide);
  /* 뒤에 깔 사람이 있으면 거의 쉬지 않고 이어 간다(멈춘 것처럼 보이지 않게). 넷 넘게 까면 앞사람의 카드가 손을 떠날 즈음 다음 사람이 손을 뻗는다: 아홉이면 20초가 걸렸다 */
  const late = [], open = async p => {
    const end = p === seq[seq.length - 1], j = tableHand(p); await gazeAt(p, wide);
    if (!end && wide.length > 3) { late.push(j); await Promise.race([j, sleep(1300)]); } else { await j; await sleep(!end ? 180 : p.isHuman ? 1200 : 500); }      // 1.2초 = 딜러가 내 패를 부르는 동안
  };
  for (const p of seq) {
    if (mucks && mucks.includes(p.seat)) {           // 이미 진 패: 보여 줄 의무가 없다. 상대는 그냥 덮고, 나는 오픈할지 고른다
      if (p.isHuman) { p.peeked = [true, true]; frameTable(wide); }
      const mine = p.isHuman ? askShow(4000) : null;
      if (mine && !Net.on) { late.push(mine.then(v => v ? open(p) : muckHand(p))); continue; }
      if (!Net.on || !await Net.show(p, mine)) { late.push(muckHand(p)); await sleep(480); continue; }
    }
    await open(p);
  }
  await Promise.all(late);
  frameTable(wide.filter(p => !p.mucked));
  lookAt(null);
  await sleep(450);
}
/* 판이 끝나면 곧바로 패부터 딜러에게 내놓고, 다 걷힌 뒤에야 딴 사람이 제 칩을 정리한다. 다음 판을 기다리는 동안 시작하고, 못 했으면 다음 판 첫머리에서 한다.
 * 결과를 읽는 중이므로 위쪽 바닥 카드 줄과 내 카드 표시는 다음 판까지 남겨 둔다(cleared) */
let cleared = null, gained = null;
function clearTable() {
  return cleared || (cleared = (async () => {
    await Squeeze.exit();
    if (G.boardLook) lookBoard(false);
    unfix();
    await Dealer.cleanup(G.players, G.boardCards); P3D.setLanes(null); if (tableView) unframe();
    Actors.tidy(true);
  })());
}
async function clearSoon() {
  const h = G.handNo, wait = () => G.waitNext && G.handNo === h;
  await sleep(650);
  while (wait() && (Squeeze.active || G.boardLook || document.body.dataset.sheet)) await sleep(120);      // 카드나 보드를 들여다보고 있으면 기다린다
  if (!wait()) return;
  await clearTable();
  if (wait()) await (Net.on ? netFill() : topUps(true));
}
/* fx: 친구 테이블의 참가자일 때 방장이 정한 버튼·블라인드 자리 */
async function playHand(fx) {
  G.handNo++;
  await clearTable(); await topUps(); cleared = null;
  for (const p of G.players) Object.assign(p, { lastAction: '', actKind: '', shown: '', won: false, wonAmt: 0, mucked: false, tabled: false, killed: false, held: 0, meshes: [], peeked: [false, false], dead: 0 });
  if (T.on) await tourneySeat();
  if (fx) blindShow(); else blindTick();
  const H = G.hand = new Engine.Hand(G.players, fx ? { fixed: fx, chip: fx.chip, sb: SB, bb: BB } : { dealer: G.dealer, sb: SB, bb: BB, rng: T.on && T.daily ? dayRng(T.daily, G.handNo) : Net.rng, ante: anteNow() });
  if (Net.on) Net.deal(H);
  if (T.on && !Net.on && tLeft() <= 12) H.icm = { prizes: T.prizes.map((_, i) => G.prize(i + 1)), others: T.field.map(f => f.chips) };      // 상금권이 가까우면 상대들이 큰 승부를 상금으로 따진다(engine.js 의 ICM)
  gained = null; Review.last = null; if (H.players[0].inHand) Review.start(H, G.handNo);
  G.dealer = H.dealer; G.revealed = false; G.runout = false; G.odds = nextOdds = null; winFive = null;
  handOver = false; decided = false; offered = false; pre = null; tableView = false; lookAt(null);
  if (ff) { ff = false; P3D.speed = G.opts.speed; }
  for (const p of G.players) { p.out = !p.inHand; refreshChips(p); }
  updateHUD();
  logLine(G.handNo + '번째 판', 'h');
  live(G.handNo + '번째 판을 시작해요.');
  Dealer.announce('newHand', { handNo: G.handNo, hand: H }); P3D.emit('hand', { no: G.handNo, H });
  await Dealer.newHand(H.dealer);
  if (quit && !Net.on && !T.on) { wipe(); G.handNo--; logLine('일어나서 판 취소', 'dimmed'); return; }      // 받은 카드도 낸 칩도 없이 일어났다: 말없이 블라인드를 내지 않게 판을 열지 않는다
  const posted = H.postBlinds(), ante = posted.find(b => b.kind === 'ante'); let first = null;
  for (const b of posted) {
    if (b === ante) continue;
    const p = G.players[b.seat], a = ante && b.kind === 'bb' ? ante.amount : 0;
    p.lastAction = b.kind === 'sb' ? '스몰 블라인드' : '빅 블라인드'; p.actKind = 'blind';
    logLine(who(p) + ' ' + p.lastAction + ' ' + fmt(b.amount) + (a ? ' · 앤티 ' + fmt(a) : ''), p.isHuman ? 'me' : 'dimmed');
    /* 앤티는 딜러에게: 빅 블라인드는 앤티부터 내놓고(dead), 딜러가 그것을 팟으로 가져간 다음 제 앞에 블라인드를 놓는다. late = 아직 내놓지 않은 블라인드(엔진에서는 이미 빠져 있다) */
    if (a) { p.dead = a; p.late = b.amount; first = { p, b, job: Actors.act(p, { type: 'blind', amount: a, to: a, allIn: false }) }; }
    else Actors.act(p, { type: 'blind', amount: b.amount, to: p.bet, allIn: p.allIn });
  }
  updateHUD();
  if (first) {
    const p = first.p;
    await within(first.job, p);
    if (G.hand === H && p.dead > 0) {
      await Dealer.collectBets([p], ante.amount, true);
      if (G.hand === H && p.late > 0) { p.dead = p.late = 0; Actors.act(p, { type: 'blind', amount: first.b.amount, to: p.bet, allIn: p.allIn }); updateHUD(); }
    }
  }
  updateHUD();
  await sleep(350);
  while (document.body.dataset.sheet === 'log' && !Net.on && !G.auto) await sleep(120);      // 지난 판 복기나 전적을 읽고 있으면 카드를 돌리지 않고 기다린다
  if (!Net.on) for (let i = 0; i < 80 && Actors.covered(0); i++) await sleep(50);      // 큰 팟을 쌓느라 아직 칩이 내 카드 자리에 있으면 조금 기다린다: 칩 위로 카드를 돌리지 않는다
  const dealt = H.dealHole(); if (Net.on) await Net.hole(dealt);
  await Dealer.dealHole(dealt, G.players);
  updateHUD(); P3D.emit('dealt', { H });
  for (const p of H.live()) if (!p.isHuman) Actors.peek(p);
  await sleep(300);
  await bettingRound();
  let shown = null;
  for (const name of ['플랍', '턴', '리버']) {
    /* 베팅이 닫혔는데(둘 이상 남고, 더 걸 수 있는 사람이 하나 이하) 깔 카드가 남았다 → 올인 런아웃 */
    const run = !G.revealed && H.live().length > 1 && H.canAct().length <= 1;
    if (run) await Squeeze.exit();
    await collect(run);
    if (H.live().length <= 1) break;
    if (run) shown = await openRunout();
    if (Net.guest) await Net.street(H);
    const cards = H.dealStreet(); if (Net.host) Net.street(H, cards).catch(() => {});      // 막 방에서 나왔으면 알릴 데가 없다
    if (G.runout && shown) nextOdds = calcOdds(shown, H.board);
    Dealer.announce('street', { name, cards, pot: H.pot() });
    await Dealer.dealBoard(cards, H.board.length - cards.length, G.boardCards, { run: G.runout });      // run = 올인 쇼다운: 두드리지 않고 바로 이어서
    fixBoard(); G.openN = G.boardCards.length;
    logLine(name + ' ' + cards.map(spoken).join(', ') + ' · 팟 ' + fmt(H.pot()), 'st', name + ' ' + cardsHTML(cards) + ' · 팟 ' + fmt(H.pot()));
    live(name + '. ' + cards.map(spoken).join(', ') + '. 팟 ' + fmt(H.pot()));
    if (G.runout && shown) { if (nextOdds) { G.odds = nextOdds; nextOdds = null; updateHUD(); } await sleep([700, 520, 480][H.board.length - 3]); }      // 승률은 카드가 펼쳐질 때 이미 바뀌었다: 손을 거두는 동안에도 읽는다
    updateHUD();
    P3D.emit('street', { name, n: H.board.length, cards, H });
    if (H.canAct().length >= 2) await bettingRound(); else if (!G.runout) await sleep(800);
  }
  await collect(!G.revealed && H.live().length > 1 && H.live().some(p => p.allIn));      // 리버에서 콜된 올인
  await showdown();
}
/* 결과를 기록과 화면 읽기 알림에 남긴다. 화면에서는 딜러의 말과 이름표(딴 금액·족보)가 알려 준다 */
function showResult(res, title) {
  const said = [], rows = [];
  const scoreOf = s => res.scores.find(x => x.seat === s);
  const owners = res.pots.map(p => p.winners.slice().sort().join(','));
  const split = res.contested && res.pots.length > 1 && owners.some(o => o !== owners[0]);
  if (split) {
    res.pots.forEach((pot, k) => {
      const sc = scoreOf(pot.winners[0]), nm = pot.winners.map(s => who(G.players[s])).join('·') + (pot.winners.length > 1 ? ' 나눔' : '');
      const label = (k === 0 ? '메인 팟' : res.pots.length > 2 ? '사이드 팟 ' + k : '사이드 팟') + ' ' + fmt(pot.amount);
      rows.push(label + ' · ' + nm + ' — ' + Engine.ranked(sc.score));
      said.push(label + ', ' + nm + ', ' + sc.name);
    });
    for (const w of res.wins) if (res.pots.filter(p => p.winners.includes(w.seat)).length > 1) logLine(who(G.players[w.seat]) + ' 합계 ' + fmt(w.amount) + ' 가져감', 'win');
  } else {
    for (const w of res.wins) {
      const p = G.players[w.seat], sc = scoreOf(w.seat), hand = res.contested && sc ? Engine.ranked(sc.score) : '';
      rows.push(who(p) + ' 팟 ' + fmt(w.amount) + ' 가져감' + (hand ? ' · ' + hand : ''));
      said.push(who(p) + ' ' + hand + ' 팟 ' + fmt(w.amount));
    }
  }
  for (const r of rows) logLine(r, 'win');
  for (const r of res.refunds) logLine(who(G.players[r.seat]) + ' · 콜 없는 베팅 ' + fmt(r.amount) + ' 돌려받음', 'dimmed');
  live(title + '. ' + said.join('. '));
}
async function showdown() {
  const H = G.hand, res = Net.on ? await Net.result(H) : H.showdown();
  let unused = [];
  if (ff) { ff = false; P3D.speed = G.opts.speed; }          // 결과는 제 속도로 본다
  if (res.contested) {
    if (!G.revealed && res.allIn) { await Squeeze.exit(); G.revealed = true; const l = res.order.map(s => G.players[s]); await layOpen(l.concat(H.live().filter(p => !l.includes(p)))); await sleep(500); }      // 리버에서 콜된 올인: 역시 모두 깐다
    else if (!G.revealed) await revealAll(res.order, res.mucks);
    const five = new Set(res.five), winners = new Set(res.wins.map(w => w.seat));
    /* 보드에서 쓰인 카드: 팟을 나눠 가지면 나눈 사람 모두의 다섯 장을 합쳐 본다 */
    const used = new Set(five);
    for (const s of res.pots[0].winners) { const sc = res.scores.find(x => x.seat === s); if (sc) for (const c of sc.five) used.add(c); }
    unused = H.board.map((c, i) => i).filter(i => !used.has(H.board[i]));
    for (const i of unused) if (G.boardCards[i]) Cards.dim(G.boardCards[i], 0.6);
    for (const p of H.live()) p.meshes.forEach((m, i) => {
      if (!winners.has(p.seat)) Cards.dim(m, 0.45);
      else if (p.seat === res.top && !five.has(p.cards[i])) Cards.dim(m, 0.72);
    });
    winFive = five;
  } else await Squeeze.exit();
  G.odds = null;
  const names = res.wins.map(w => G.players[w.seat]);
  for (const p of names) p.won = true;
  const mineBack = res.wins.concat(res.refunds).reduce((a, w) => a + (w.seat === 0 ? w.amount : 0), 0);
  for (const w of res.wins) { const p = G.players[w.seat]; p.wonAmt = w.amount - p.total; p.side = !!res.pots.length && !res.pots[0].winners.includes(w.seat); }                    // 딴 금액 = 낸 것을 뺀 순이익(내 결과와 같은 뜻). 스몰 블라인드가 빈 판을 모두 접으면 팟 없이 블라인드만 돌려받는다
  if (human().inHand) { const me = human(), sc = res.contested && !me.folded ? res.scores.find(x => x.seat === 0) : null; gained = { d: mineBack - me.total, name: sc && !me.mucked ? sc.name : me.won ? '모두 폴드' : '' }; }
  /* 제목: 한 사람이 다 가져가면 '○○ 승리', 한 팟을 나누면 '○○, △△ 나눠 가짐', 사이드 팟의 주인이 다르면 메인 팟 승자를 앞세운다 */
  const say = p => p.isHuman ? '내가' : p.name;
  const owners = res.pots.map(p => p.winners.slice().sort().join(','));
  const sidePots = res.contested && res.pots.length > 1 && owners.some(o => o !== owners[0]);
  const mainW = sidePots ? res.pots[0].winners.map(s => G.players[s]) : names;
  const title = mainW.map(say).join(', ') + (mainW.length > 1 ? ' 나눠 가짐' : ' 승리');
  decided = true;
  showResult(res, title);
  const lanes = H.live().some(p => P3D.laneOf(p.seat)), home = () => { if (!lanes) { unframe(); lookAt(names[0]); } };      // 올인 쇼다운은 딜러가 패를 다 걷을 때까지 한눈에 보이는 구도 그대로
  if (!unused.length) home();
  /* 다 폴드시켜 이긴 판: 내 패는 안 보여 줘도 된다. 칩을 받는 동안 오픈할 수 있다 */
  const me0 = human(), ask = !res.contested && me0.won && me0.meshes.length === 2 ? askShow(4000) : null;
  const brag = !res.contested && !me0.won && window.Mood ? Mood.brag(H, names[0]) : null;      // 블러프로 이긴 사람은 가끔 제 패를 까 보이며 웃는다(mood.js)
  updateHUD();
  Dealer.announce('win', { res, winners: names, title }); P3D.emit('win', { H, res, winners: names });
  const pay = new Map();
  for (const w of res.wins.concat(res.refunds)) pay.set(w.seat, (pay.get(w.seat) || 0) + w.amount);
  if (unused.length) { await sleep(250); await Dealer.pullUnused(G.boardCards, unused); await sleep(700); home(); }      // 당겨 뺀 보드를 보여 준 뒤에 시점을 돌린다
  else if (brag) { G.revealed = true; await tableHand(names[0], brag); await sleep(200); }      // 칩은 여느 쇼다운처럼 깐 패를 비켜서 온다
  else await sleep(400);
  Actors.tidy(false);
  let beaten = res.contested ? H.live().filter(p => !p.won && !p.mucked) : null;
  let bury = null;
  if (lanes && beaten && beaten.length) { const dead = beaten; bury = Dealer.bury(dead).then(() => { for (const p of dead) p.killed = true; updateHUD(); }); beaten = []; }      // 올인 쇼다운: 딜러가 진 패를 엎는다(이긴 패만 남는다)
  /* 올인 쇼다운: 가운데에 깔린 패를 딜러가 먼저 다 걷고(진 패는 엎은 뒤에) 칩을 준다 — 칩이 카드를 돌아가지 않게 */
  if (lanes) { await bury; bury = null; await sleep(350); await Promise.all(H.live().filter(p => P3D.laneOf(p.seat) && !p.mucked).map(p => Dealer.muck(p))); beaten = []; }
  if (G.players.some(p => p.held > 0)) { await bury; await payHeld(pay, beaten); }      // 딜러가 진 패를 엎은 손으로 칩을 걷는다(같은 손이라 차례로)
  else if (bury) { await bury; await Dealer.award([...pay].map(([seat, amount]) => ({ seat, amount })), G.players, beaten); }
  else await Dealer.award([...pay].map(([seat, amount]) => ({ seat, amount })), G.players, beaten);
  for (const p of G.players) p.owed = p.back = 0;
  lookAt(null, true);                                // 칩이 건너가면 시선은 바로 가운데로
  H.settle(res);
  /* 친구 방 모드. 7-2 게임: 7-2 를 보여 주고 혼자 이기면 패를 받은 모두에게서 2BB 씩 받는다. 윈 더 버튼: 이긴 사람이 다음 판 버튼(방장이 정한다) */
  const mode = Net.on ? Net.mode : '', solo = res.pots.length && res.pots[0].winners.length === 1 ? G.players[res.pots[0].winners[0]] : null;
  if (mode === 's72' && solo && solo.cards.length === 2 && solo.cards.every(c => c >= 0) && solo.cards.map(c => c % 13).sort().join() === '0,5' && (res.contested ? !solo.mucked : solo.tabled)) {
    let got = 0; for (const q of G.players) if (q !== solo && q.inHand) { const n = Math.min(2 * BB, q.chips); q.chips -= n; got += n; }
    solo.chips += got; logLine(who(solo) + ' 7-2 로 이김 · 모두에게서 ' + fmt(2 * BB) + ' · +' + fmt(got), 'win'); toast('7-2! ' + who(solo) + ' +' + fmt(got));
  }
  if (mode === 'wtb' && Net.host && solo && solo.chips > 0) { G.dealer = (solo.seat - 1 + G.players.length) % G.players.length; Engine.Hand.forget(G.players); }
  handOver = true; G.runout = false;
  for (const p of G.players) {
    if (p.inHand) Actors.react(p, p.won ? 'win' : p.chips <= 0 ? 'bust' : 'lose', { big: H.startChips[p.seat] - p.chips >= 12 * BB });
    if (p.inHand && p.chips <= 0) { p.out = true; p.lastAction = lostWord(); p.actKind = 'out'; Actors.setOut(p, true); if (!p.isHuman) logLine(p.name + (T.on ? ' 탈락' : ' 칩을 다 잃음'), 'dimmed'); }
    refreshChips(p);
  }
  const me = human();
  if (me.won && !ask) Actors.takePot(me);                // 내 패부터 내놓고 바로 딴 칩에 손이 간다
  tempers(H); if (me.inHand) { G.stats.hands++; keepScore(H, res, me); }
  P3D.emit('over', { H, res, winners: names, d: me.inHand ? gained.d : null, name: me.inHand ? gained.name : '', contested: res.contested });
  for (const p of H.players) if (p.inHand && p.chips <= 0) P3D.emit('bust', { p });
  if (me.won) { G.stats.won++; G.stats.best = Math.max(G.stats.best, me.chips - H.startChips[0]); }
  updateHUD();
  const top = !res.contested && Net.on && !me0.won ? names[0] : null;       // 다른 사람이 이긴 판: 그 사람이 보여 주기로 했으면 함께 본다
  if (top && top.net === 'peer') {
    if (await Net.show(top, null)) { G.revealed = true; await tableHand(top); await sleep(1600); } else await muckHand(top);
    updateHUD();
  }
  if (ask) {
    const open = Net.on ? await Net.show(me0, ask) : await ask;
    await Squeeze.exit();
    G.revealed = true;
    if (open) {
      lookAt(null);
      await tableHand(me); Actors.takePot(me);
      for (const p of H.players) if (!p.isHuman && p.inHand && p.folded && !p.out && Math.random() < 0.6) Actors.react(p, 'lose');
      await sleep(1600);
    } else { await muckHand(me); Actors.takePot(me); }
    updateHUD();
  }
}
/* 올인 쇼다운의 정산: 건 칩은 각자 앞에 있다(collect 의 hold). 진 사람은 줄 만큼만 다시 내놓고, 딜러가 그것을 이긴 사람에게 바로 밀어 준다.
 * 가운데 팟(앞 거리에서 모인 칩과 접은 사람의 칩)은 여느 때처럼. 받을 사람이 여럿이면(나눠 먹기·사이드 팟) 내놓은 칩을 팟으로 모아 몫대로 나눈다 */
async function payHeld(pay, beaten) {
  const inn = [], out = [], home = []; let C = 0;
  for (const p of G.players) { const h = p.held || 0, w = pay.get(p.seat) || 0; if (w > h) inn.push({ seat: p.seat, amount: w - h }); else if (h > w) out.push({ p, amount: h - w }); if (h > 0 && w > 0) home.push({ p, n: Math.min(h, w) }); C += w - h; }
  try {
    if (G.hand.live().length < 2) {      // 다 접어서 이긴 판: 딜러가 모은 칩을 먼저 밀어 주고, 그다음에 제 앞의 칩과 함께 가져온다
      if (C > 0 && inn.length) await Dealer.award(inn, G.players, beaten);
      await Promise.all(home.map(o => within(Actors.pullBet(o.p), o.p)));
      for (const p of G.players) { p.held = p.owed = 0; Chips.setStack(p.betGroup, 0); }
      return;
    }
    /* 제 몫이 남은 사람(이겼거나, 더 많이 걸어 돌려받는 사람)은 그만큼을 제 앞으로 가져오고, 그사이 딜러는 진 칩만 가운데로 모은다 */
    const back = Promise.all(home.map(o => within(o.n >= o.p.held ? Actors.pullBet(o.p) : Actors.takeBack(o.p, o.n), o.p).then(() => { o.p.held -= o.n; })));
    if (out.some(o => home.some(q => q.p === o.p))) await back;      // 돌려받을 몫부터 덜어 낸 다음에 걷는다
    if (out.length) { C += out.reduce((a, o) => a + o.amount, 0); await Dealer.collectBets(out.map(o => o.p), C); }
    await back;
    for (const p of G.players) if (p.held > 0 || home.some(o => o.p === p)) { p.held = 0; Chips.setStack(p.betGroup, 0); }
    if (C > 0 && inn.length) await Dealer.award(inn, G.players, beaten);
  } finally { for (const p of G.players) p.held = 0; }
}
/* 내 전적과 복기에 이번 판을 남기고, 크게 잃은 상대는 욱하게 한다 */
const TEMPER = { lag: 1, station: 0.8, tag: 0.35, nit: 0.5 };
function keepScore(H, res, me) {
  const d = me.chips - H.startChips[0], mine = H.history.filter(h => h.seat === 0 && h.street === 0), sc = res.contested && !me.folded ? res.scores.find(x => x.seat === 0) : null;
  gained = { d, name: sc ? sc.name : me.won ? '모두 폴드' : '' };
  const rv = Review.end({ d, name: gained.name, board: H.board });
  if (Net.on || G.auto) return;                          // 판 도중에 일어나며 접은 판도 센다(그 판에 건 칩이 손익에서 빠지지 않게)
  Stats.hand({ d, vpip: mine.some(h => h.type === 'call' || h.type === 'raise'), pfr: mine.some(h => h.type === 'raise'), won: me.won, sd: !!sc, name: sc ? sc.name : '', tour: T.on, good: rv.good, dec: rv.dec });
  const was = LADDER.top; for (let i = STAKES.length - 1; i > was; i--) if (worth() >= STAKES[i].need) { canStake(i); break; }
  if (LADDER.top > was && !T.on) toast(STAKES[LADDER.top].name + ' ' + STAKES[LADDER.top].sb + '/' + STAKES[LADDER.top].bb + ' 열림');
  if (!LADDER.grad && LADDER.top === STAKES.length - 1 && worth() >= GRAD) { LADDER.grad = true; ladderSave(); toast('졸업 · 지갑 ' + fmt(GRAD) + ' 돌파'); logLine('이 카지노 졸업 · 상위 카지노 초대장(준비 중)', 'win'); P3D.emit('grad', {}); }
  opened = Math.max(opened, LADDER.top);
}
function tempers(H) {
  for (const p of G.players) {
    if (p.isHuman || !p.inHand) continue;
    if (!Net.on) Stats.met(p);
    const lost = (H.startChips[p.seat] - p.chips), part = lost / Math.max(1, H.startChips[p.seat]);
    if (p.chips <= 0) { p.tilt = 0; continue; }
    p.tilt = Math.max(0, (p.tilt || 0) * 0.8 - (p.won ? 0.15 : 0));
    if ((lost >= 30 * BB && part > 0.15) || (part > 0.45 && lost >= 12 * BB)) { p.tilt = Math.min(1, p.tilt + (TEMPER[p.style.id] || 0.5) * clamp(0.35 + part, 0.5, 1.1)); if (p.tilt >= 0.5) logLine(p.name + ' 욱한 듯', 'dimmed'); }
  }
}
/* 가운데 창 하나를 함께 쓴다. 단추를 누르면 그 값을 돌려준다. o = { title, text, stats:[[이름, 값]], buy:[금액], main:[글, 값], alt:[글, 값] | null, buyText(n) } */
let askOff = null;
function openBox(o, own) {
  return new Promise(res => {
    const main = $('restartBtn'), alt = $('dlgAlt'), box = $('dlgBuy'), st = $('dlgStats'), was = document.body.dataset.sheet, back = document.activeElement;
    $('dlgTitle').textContent = o.title; $('dlgText').textContent = o.text.replace(/(지갑|상금|참가비|바이인|블라인드) (?=\d)/g, '$1\u00a0');      // 낱말과 그 금액이 줄 끝에서 갈리지 않게
    st.textContent = ''; box.textContent = ''; st.hidden = !(o.stats && o.stats.length); box.hidden = !(o.buy && o.buy.length > 1);      // 고를 금액이 하나뿐이면 아래 단추로 충분하다
    for (const [k, v] of o.stats || []) { const d = document.createElement('div'), t = document.createElement('dt'), e = document.createElement('dd'); t.textContent = k; e.textContent = v; d.append(t, e); st.appendChild(d); }
    main.firstElementChild.textContent = o.main[0]; alt.hidden = !o.alt; if (o.alt) alt.firstElementChild.textContent = o.alt[0];
    for (const n of o.buy || []) {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', n === buyAmt); b.textContent = fmt(n);
      b.onclick = () => { buyAmt = n; for (const c of box.children) c.setAttribute('aria-checked', c === b); main.firstElementChild.textContent = o.buyText(n); }; box.appendChild(b);
    }
    let open = true;
    const done = v => {
      if (!open) return; open = false; own(null); ui.overlay.hidden = true;
      if (was && was !== 'dialog' && $(was) && !$(was).hidden) document.body.dataset.sheet = was; else delete document.body.dataset.sheet;      // 창의 단추를 누르는 손에 밑의 설정이 닫혔으면 열린 시트가 없다: 남겨 두면 다음 판으로 넘어가지 않는다
      if (back && back.focus && back !== document.body) try { back.focus({ preventScroll: true }); } catch (e) {}
      res(v);
    };
    own(done);
    main.onclick = () => done(o.main[1]); alt.onclick = () => done(o.alt && o.alt[1]);
    /* cancel 이 있으면 바깥을 누르거나 Esc 로도 닫힌다 */
    ui.overlay.onclick = e => { if (e.target === ui.overlay && 'cancel' in o) done(o.cancel); };
    ui.overlay.onkeydown = e => { if (e.key === 'Escape' && 'cancel' in o) { e.preventDefault(); e.stopPropagation(); done(o.cancel); } };
    ui.overlay.hidden = false; document.body.dataset.sheet = 'dialog';
    main.focus({ preventScroll: true });
    live(o.title + '. ' + o.text);
  });
}
/* 탈락·우승: 결과를 읽을 틈을 준 뒤 장면 위로 조용히 올라오는 카드. 반환 'rebuy' | 'new' | 'cash'. bare = 이 테이블에서 잃은 것이 아니라 다른 데서 빈손으로 와 앉았다 */
/* 지갑이 비었고 오늘 채우기도 썼다: 내일까지 캐시·토너먼트는 쉰다(친구 테이블은 지갑과 상관없이 칠 수 있다). 돈이 생기거나 다른 데로 가기로 하면 풀린다 */
async function lockedOut() {
  const v = await openBox({ title: '오늘은 여기까지', text: '지갑 ' + fmt(Wallet.cash) + ' · 오늘 채우기 끝 · 내일 다시', main: ['친구랑 하기', 'party'], alt: ['확인', 'ok'] }, f => { dlgDone = f; });
  if (v === 'party' && window.Net && Net.panel) Net.panel(true);
  const rich = () => Wallet.canFill || Wallet.options(buyAt(seatFor(stake))).length > 0;
  while (!(rich() || Net.want || Net.on || restartAsked || isTourney() !== T.on || window.Lounge && Lounge.wanted || G.auto)) await sleep(400);
  return rich() ? 'rebuy' : 'new';
}
function endDialog(bust, swap, bare) {
  if (askOff) askOff(false);
  const o = {}, sb = i => STAKES[i].sb + '/' + STAKES[i].bb;
  if (T.on) {
    const place = bust ? T.place : 1, itm = place <= T.paid;
    if (T.daily) { o.title = '오늘의 대회 ' + place + '위' + (place === 1 ? '!' : ''); o.text = '보상 +' + fmt(itm ? G.prize(place) : DAY_JOIN) + ' · 지갑 ' + fmt(Wallet.cash); o.main = ['캐시 게임으로', 'cash']; o.alt = null; return openBox(o, f => { dlgDone = f; }); }
    o.title = !bust ? '토너먼트 우승!' : itm ? T.entrants + '명 중 ' + place + '위!' : T.entrants + '명 중 ' + place + '위로 탈락';
    o.text = (bust ? '블라인드 ' + fmt(SB) + '/' + fmt(BB) + ' · ' : '') + (itm ? '상금 +' + fmt(G.prize(place)) + ' · ' : '') + '지갑 ' + fmt(Wallet.cash);
    const short = Wallet.cash < fee(), dry = short && !Wallet.canFill;
    if (dry && !swap) { o.main = ['캐시 게임으로', 'cash']; o.alt = null; return openBox(o, f => { dlgDone = f; }); }
    const fees = swap ? [] : TIERS.filter((t, i) => i <= LADDER.top && Wallet.cash >= t.fee).map(t => t.fee);      // 열린 대회가 여럿이면 참가비로 고른다
    if (fees.length > 1) { o.buy = fees; buyAmt = fee(); o.buyText = n => '새 토너먼트 · 참가비 ' + fmt(n); return openBox(Object.assign(o, { main: [o.buyText(buyAmt), 'new'], alt: ['캐시 게임으로', 'cash'] }), f => { dlgDone = f; }).then(v => { const i = TIERS.findIndex(t => t.fee === buyAmt); if (i >= 0) G.tier(i); buyAmt = 0; return v; }); }
    o.main = swap ? [window.Lounge && Lounge.wanted ? '일어나기' : '캐시 게임 시작', 'new'] : [short ? '지갑 채우고 새 토너먼트' : '새 토너먼트 · 참가비 ' + fmt(fee()), 'new']; o.alt = swap ? null : [(Wallet.pick(STAKES[0].bb) ? '' : '지갑 채우고 ') + '캐시 게임으로', 'cash'];
  } else {
    const i = seatFor(stake), bb = buyAt(i), list = Wallet.options(bb), lo = Wallet.range(STAKES[0].bb)[0]; buyAmt = swap ? 0 : Wallet.pick(bb);
    o.title = bare ? '칩이 없어요' : '칩을 다 잃었어요';
    if (!swap && !list.length && !Wallet.canFill) return lockedOut();
    o.text = '지갑 ' + fmt(Wallet.cash) + (swap ? '' : !list.length ? (Wallet.cash ? ' · 최소 바이인 ' + fmt(lo) : '') + ' · 채우기 +' + fmt(Wallet.FILL) : i !== stake ? ' · ' + sb(i) + ' 테이블로' : bb !== BB ? ' · 블라인드 처음부터' : '');
    o.buy = swap ? [] : list; o.buyText = n => fmt(n) + '칩 받고 계속';
    o.main = swap ? ['토너먼트 시작', 'new'] : [list.length ? o.buyText(buyAmt) : '지갑 채우고 계속', 'rebuy']; o.alt = swap ? null : ['처음부터 새 게임', 'new'];
  }
  return openBox(o, f => { dlgDone = f; });
}
/* 치던 토너먼트를 그만두게 되는 일(인원 · 게임 방식 · 새 게임)은 되묻는다. 상금권이면 지금 순위의 상금은 받는다. early = 첫 판을 돌리기 전 */
const early = () => T.on && !G.handNo && !G.hand;
async function quitTourney(again) {
  if (askOff || dlgDone) return false;
  const n = tLeft(), prize = n <= T.paid ? G.prize(n) : 0;
  return await openBox({ title: '토너먼트를 그만둘까요?', text: early() ? (again ? '참가비 그대로' : '참가비 ' + fmt(fee()) + ' 환불') : [prize && n + '위 상금 ' + fmt(prize), again ? '참가비 ' + fmt(fee()) + ' 다시 냄' : !prize && '참가비 환불 없음'].filter(Boolean).join(' · '),
    main: ['계속 치기', false], alt: ['그만두기', true], cancel: false }, f => { askOff = f; }) === true;
}
function forfeit() {
  if (!T.on || T.ended) return;
  if (early()) { T.ended = true; T.place = T.entrants; Wallet.refund(T.fee); logLine('토너먼트 참가 취소 · 지갑 ' + fmt(Wallet.cash), 'me'); return; }      // 자리로 걸어오는 중이거나 막 앉았다: 카운터의 '참가 취소' 와 같다
  const n = tLeft(), prize = n <= T.paid ? G.prize(n) : 0; T.ended = true; T.place = n;
  if (prize) Wallet.win(prize);
  logLine('토너먼트 그만둠 · ' + n + '위' + (prize ? ' · 상금 +' + fmt(prize) : ''), prize ? 'win' : 'me');
  if (!G.auto) Stats.tourney(n, T.entrants, prize);
}
/* 창을 읽는 동안 치우기 시작한 테이블을 화면이 어두운 사이에 마저 치우고 새 게임 */
async function afresh(bare) {
  const s = P3D.speed; if (cleared && s > 0.05) { P3D.speed = 0.01; try { await cleared; } finally { P3D.speed = s; } }
  newGame(bare);
}
/* 토너먼트 도중에 카운터나 다른 게임으로 간다(lounge.js 의 메뉴): 되묻고, 그만두면 판 사이에(run) 캐시 테이블로 되돌린 다음 빈손으로 일어난다 */
G.quitTour = async go => { if (T.ended || !await quitTourney()) return; quietly(() => App.set('mode', 'cash')); go(); };
const offTour = G.leavingTour = () => T.on && !T.ended && !isTourney() && !!window.Lounge && !!Lounge.wanted;
/* 그만두기로 했지만 아직 판이 끝나기 전에 마음을 바꿨다(lounge.js 의 '홀덤 — 지금 여기'): 대회를 그대로 이어 간다 */
G.stayTour = () => { if (T.on && !T.ended && !isTourney()) quietly(() => App.set('mode', 'tourney')); };
G.stayCash = () => { if (isTourney() && !T.on) quietly(() => App.set('mode', 'cash')); };
/* bare: 캐시 칩을 사지 않고 빈손으로 둔다 */
let topped = 0; const filledText = (s, n) => '지갑 +' + fmt(n || topped) + ' · ' + s;      // topped = 방금 새 게임을 시작하며 지갑에 채운 돈(말없이 채우지 않게 알림에 함께 적는다)
function newGame(bare) {
  const wasT = T.on, desk = G.ticket; let paid = false; topped = 0; forfeit();
  if (!G.ticket) Wallet.cashOut(human().chips + human().total);
  if (!isTourney() && !T.on) Wallet.fresh();
  if (isTourney() && !G.ticket && !dailyWant && bare !== true && Wallet.cash < fee()) { topped = Wallet.fill(); if (Wallet.cash < fee()) quietly(() => App.set('mode', 'cash')); }      // 참가비가 없고 채울 수도 없다: 캐시로(거기서 '오늘은 여기까지')
  T.on = isTourney(); if (!T.on) { stake = fitStake(); syncStake(); } const n0 = isTourney() ? START_CHIPS : buyIn(); blindReset();
  for (const p of people) if (p) { p.chips = n0; p.tilt = 0; }
  if (bare === true) human().chips = 0;
  else if (!isTourney()) { if (!Wallet.pick(BB)) topped = Wallet.fill(); human().chips = Wallet.buy(Wallet.pick(BB)); }      // 기본 바이인에 모자라면 지갑에 있는 만큼으로 앉는다
  else if (dailyWant) G.ticket = false;
  else if (!G.ticket) { Wallet.enter(fee()); logLine('토너먼트 참가비 ' + fmt(fee()) + ' · 지갑 ' + fmt(Wallet.cash), 'me'); paid = true; }
  G.ticket = false; Actors.renew();
  for (const p of G.players) p.out = p.left = false;
  locals(); for (const p of G.players) Actors.setOut(p, false);
  G.handNo = 0; G.stats.hands = G.stats.won = G.stats.best = 0;
  /* 지난 판의 결과 표시는 지운다(이름·칩이 바뀌는데 지난 패와 손익이 남아 있지 않게). 탁자 위 카드는 다음 판 시작 때 딜러가 걷는다 */
  G.hand = null; decided = false; G.revealed = false; G.runout = false; G.odds = null; winFive = null; handOver = false; pre = null; tableView = false; G.turn = -1;
  for (const p of G.players) Object.assign(p, { lastAction: '', actKind: '', shown: '', won: false, wonAmt: 0, mucked: false, tabled: false, inHand: false });
  if (!desk) toast(''); Dealer.hush();                      // (카운터에서 막 띄운 참가비 알림은 둔다) 딜러가 부르던 지난 판 사람의 이름도 거둔다
  for (const p of G.players) { p._counted = false; p.bet = p.total = 0; p.dead = p.late = 0; refreshChips(p); }
  T.final = false;
  if (isTourney()) { tourneyStart(); if (paid) toast(topped ? filledText('참가비 ' + fmt(fee())) : '참가비 ' + fmt(fee()) + ' · 지갑 ' + fmt(Wallet.cash)); } else { if (wasT) { T.on = true; tourneyStop(); } if ((wasT || topped) && bare !== true && !G.auto) toast(topped ? filledText('칩 ' + fmt(human().chips)) : '칩 ' + fmt(human().chips) + ' · 지갑 ' + fmt(Wallet.cash)); logLine('새 게임', 'h'); }
  try { clockDraw(); } catch (e) {}
  updateHUD(); P3D.emit('table', { why: 'new' });
}
/* 카운터에서 참가비를 낸 토너먼트는 자리로 걸어가기 전에 시작해 둔다: 걸어오며 본 캐시 테이블 사람들의 이름과 칩이 앉은 뒤에 한꺼번에 바뀌지 않게 */
G.begin = () => { if (!G.ticket || !isTourney() || T.on) return false; restartAsked = false; newGame(); return true; };
/* ───────────── 테이블 올리기(캐시) ───────────── */
let opened = 0;
/* 이 손님의 실력: 캐시는 테이블마다, 대회는 그 단계보다 조금 세게. 친구 테이블의 빈자리는 보통. 어느 테이블에나 센 단골(정석파)이 한 명은 있다 */
const gradeOf = p => { if (Net.on) return 0; const g = T.on ? (T.grade || 0) : STAKES[stake].grade; return p.style === Engine.PERSONAS[0] ? Math.max(g, 0.35) : g; };
const worth = () => { const o = Net.solo, p = G.players[0]; return Wallet.cash + (!Wallet.held || !p ? 0 : o ? Wallet.state().live : p.chips + (handOver ? 0 : p.total)); };
/* 앉을 수 있는가: 열린 테이블이면 가장 적은 바이인만큼만 있으면 되고(내려가는 규칙은 없다), 바로 위 테이블은 여는 금액의 절반이 있으면 한 번 앉아 본다 */
const canStake = i => { if (!STAKES[i]) return false; if (!i) return true; const w = worth(); if (w >= STAKES[i].need && i > LADDER.top) { LADDER.top = i; ladderSave(); } return i <= LADDER.top ? w >= Wallet.range(STAKES[i].bb)[0] : i === LADDER.top + 1 && w >= STAKES[i].need / 2; };
G.ladder = LADDER; G.GRAD = GRAD; G.shot = i => !!STAKES[i] && i > LADDER.top;      // shot = 아직 열리지 않았는데 앉아 보는 테이블
const fitStake = () => { let i = G.opts.stake | 0; while (i > 0 && !canStake(i)) i--; return i; };
function syncStake() { if (G.opts.stake !== stake) quietly(() => { G.opts.stake = stake; App.set('stake', stake); }); }
const stakeWant = () => !isTourney() && !T.on && !Net.on && !Net.want && G.opts.stake !== stake;
G.worth = () => worth(); G.canStake = canStake; G.fitStake = fitStake;
/* 고른 테이블로 옮긴다: 상대는 그 테이블의 100BB 로 새로 앉고, 내 칩이 그 테이블의 바이인 범위를 벗어나면 지갑에서 바꿔 온다 */
G.stakeWant = stakeWant; G.moveStake = q => moveStake(q);
async function moveStake(quiet) {
  const me = human(), calm = quiet || G.auto || P3D.speed < 0.05, to = STAKES[G.opts.stake]; await clearTable(); cleared = null;
  if (!quiet) { document.body.classList.add('away'); await sleep(calm ? 0 : 300); }
  stake = G.opts.stake; blindReset(); wipe();
  const [lo, hi] = Wallet.range(BB); let filled = 0;
  if (me.chips < lo || me.chips > hi) { Wallet.cashOut(me.chips); me.chips = 0; if (!Wallet.pick(BB)) filled = Wallet.fill(); me.chips = Wallet.buy(Wallet.pick(BB)); logLine('테이블에 맞춰 ' + fmt(me.chips) + '칩으로 바꿈 · 지갑 ' + fmt(Wallet.cash), 'me'); }
  bought = Wallet.buys;                              // 여기서 바꾼 칩을 다음 판 사이에 '새로 바꿔 온 칩'으로 보고 테이블을 내리지 않게(fitSeat)
  for (const p of people) if (p && !p.isHuman) { p.chips = buyIn(); p.tilt = 0; p.out = false; }
  locals();
  for (const p of G.players) { p.out = p.chips <= 0; if (!p.isHuman) Actors.setOut(p, p.out); refreshChips(p); }
  P3D.emit('table', { why: 'stake' }); logLine(to.sb + '/' + to.bb + ' 테이블로 옮김', 'h'); try { clockDraw(); } catch (e) {} updateHUD();
  if (quiet) return filled;                          // 카운터에서 바꿀 때: 지갑에 채운 돈은 거기서 알려 준다
  await sleep(calm ? 0 : 160); document.body.classList.remove('away'); { const s = to.sb + '/' + to.bb + ' 테이블'; toast(filled ? filledText(s, filled) : s); }
}
/* 인원이나 내 의자를 바꾼다. 판과 판 사이에서만(run) — 화면이 어두운 동안 사람과 칩을 새 배치에 다시 앉힌다 */
const seatWant = () => G.opts.seats !== seats.length || G.opts.chair !== P3D.place;
G.seatWant = seatWant; G.reseat = (q, m) => reseat(q, m);
/* quiet: 카운터에서 자리로 걸어가기 직전 — 화면을 어둡게 하지 않고 시선도 건드리지 않는다 */
async function reseat(quiet, mute) {                       // mute: 알림만 띄우지 않는다
  const n0 = seats.length, k0 = P3D.place, was = G.players, btn = seats[Math.min(G.dealer, n0 - 1)].place, body = document.body;
  await clearTable(); cleared = null; View.follow(null); if (View.leaning) View.lean(null, { ms: 1 });
  const calm = quiet || mute || G.auto || P3D.speed < 0.05; if (!quiet) { body.classList.add('away'); await sleep(260); }
  await new Promise(res => { const c = new MessageChannel(); c.port1.onmessage = res; c.port2.postMessage(0); }); Dealer.hush();      // 바뀐 자리에는 없는 사람의 이름을 딜러가 아직 부르고 있지 않게
  try {
    for (const p of was) { if (p.tag) p.tag.remove(); Chips.dispose(p.stackGroup); Chips.dispose(p.betGroup); p.figure = p.tag = null; }
    for (const el of amts) if (el) el.remove(); amts.length = 0;
    P3D.setSeats(G.opts.seats, G.opts.chair);
    G.hand = null; G.turn = -1; G.boardCards.length = 0; boardSeen = 0; G.revealed = G.runout = false; G.odds = null; winFive = null; handOver = false; decided = false; pre = null; tableView = false;
    setupPlayers();                                          // 배열이 새로 생기므로 Engine 은 버튼을 새로 잡는다
    if (n0 === seats.length) { const i = seats.findIndex(s => s.place === btn); G.dealer = (i + seats.length) % seats.length; }
    if (window.Scene3D && Scene3D.seats) Scene3D.seats(seats.length);
    Actors.reseat(G.players); Dealer.reseat(G.players); if (quiet) { const c = View.cur, k = { pos: c.pos.clone(), yaw: c.yaw + View.base, pitch: c.pitch, fov: c.fov }; View.seat(); c.yaw = k.yaw - View.base; c.pos.copy(k.pos); View.setPose(k, 1); } else View.seat(); layout(); updateHUD();
  } finally { if (!quiet) { await sleep(120); body.classList.remove('away'); } }
  P3D.emit('table', { why: 'seat' });
  if (n0 !== seats.length) { logLine(seats.length + '인 테이블', 'h'); if (!calm) toast(seats.length + '인 테이블'); }
  else if (k0 !== P3D.place && !calm) toast(P3D.seatNo(P3D.place, seats.length) + '번 자리');
}
/* 칩을 새로 바꿔 왔는데 이 테이블의 가장 적은 바이인보다 적다: 블라인드를 처음 단계로 되돌리고, 그래도 모자라면 앉을 수 있는 테이블로 내려간다(옮기는 것은 run) */
let bought = 0;
function fitSeat() {
  const b = Wallet.buys, c = human().chips; if (b === bought || plain() || isTourney() || !c) { bought = b; return; }
  bought = b; if (stakeWant() && canStake(G.opts.stake)) return;      // 다른 테이블을 골라 두었다: 칩은 옮기면서 그 테이블에 맞게 바꾼다(moveStake)
  let i = G.opts.stake; while (i > 0 && c < Wallet.range(STAKES[i].bb)[0]) i--;
  if (i !== G.opts.stake) quietly(() => App.set('stake', i));
  if (i === stake && blind.level && c < Wallet.range(BB)[0]) { blindReset(); logLine('블라인드를 처음부터 · ' + fmt(SB) + ' / ' + fmt(BB), 'st'); toast('블라인드 처음부터'); }
}
/* 앉은 채로 다시 바이인: 고른 금액(buyAmt)을 지갑에서 꺼내 직원이 가져다준다 */
let buyAmt = 0, bySelf = false;
/* 오토 '저절로 리바이': 지갑에 바이인할 돈이 있으면 창을 띄우지 않고 100BB(모자라면 살 수 있는 만큼)를 바꾼다. 없으면 평소처럼 묻는다 */
const selfBuy = () => bySelf = Auto.on('aRebuy') && !G.auto && (buyAmt = Wallet.pick(buyAt(seatFor(stake)))) > 0;
async function rebuy() {
  await clearTable();                                               // 직원이 홀더를 내려놓을 자리에 지난 판의 내 패가 남아 있지 않게
  const me = human(), i = seatFor(stake);
  if (!Wallet.options(buyAt(i)).length) Wallet.fill();
  if (i !== stake) {                                               // 이 테이블에 앉을 돈이 없다: 앉을 수 있는 테이블로 내려간다
    await dark(() => {
      stake = i; syncStake(); blindReset(); wipe(); for (const p of people) if (p && !p.isHuman) { p.chips = buyIn(); p.tilt = 0; }
      locals(); for (const p of G.players) if (!p.isHuman) { p.out = false; Actors.setOut(p, false); refreshChips(p); }
      updateHUD();
    });
    toast(STAKES[i].sb + '/' + STAKES[i].bb + ' 테이블');
  }
  const bb = buyAt(stake), n = Wallet.buy(Wallet.options(bb).includes(buyAmt) ? buyAmt : Wallet.pick(bb)); buyAmt = 0;
  me.chips += n; fitSeat(); me.out = false; me.inHand = false; Actors.setOut(me, false);
  logLine(fmt(n) + '칩 리바이 · 지갑 ' + fmt(Wallet.cash), 'me');
  if (bySelf) { bySelf = false; toast(fmt(n) + '칩 리바이 · 지갑 ' + fmt(Wallet.cash)); }
  topUps(false, true).catch(() => {});                              // 같이 다 잃은 상대가 있으면 딜러는 내 칩이 오는 동안 그쪽부터 채워 준다(run 이 다 끝나기를 기다린다)
  if (window.Counter) await Counter.bring(n); refreshChips(me); updateHUD();      // 숫자는 직원이 홀더를 내려놓는 순간 바뀐다(counter.js bring)
}
/* 누가 막 딴 칩이 이 사람의 칩 자리를 아직 덮고 있나 */
const lid = p => { const s = P3D.seats[p.seat].stack; return G.players.some(q => q !== p && Chips.columnsOf(q.stackGroup).some(c => Math.hypot(c.x - s.x, c.z - s.z) < 0.075)); };
/* 캐시 게임에서 칩을 다 잃은 상대는 다음 판 전에 다시 산다: 딜러가 트레이에서 칩을 꺼내 밀어 준다. 칩이 얼마 안 남은 사람도 가끔 채운다(한 번에 한 사람) */
let ups = null;
function buyers(more, far) {
  if (Net.on ? !handOver || !G.hand : plain() || isTourney() || !handOver && G.hand) return [];
  const foes = G.players.filter(p => !p.isHuman && p.net !== 'none'), out = foes.filter(p => p.out && p.chips <= 0), low = Net.on ? [] : foes.filter(p => !p.out && p.chips < 25 * BB);
  if (more && !out.length && low.length && Math.random() < 0.35) out.push(low.sort((a, b) => a.chips - b.chips)[0]);
  if (far) { const n = G.players.length, d = p => Math.min(p.seat, n - p.seat); out.sort((a, b) => d(b) - d(a)); }      // 내 자리에 홀더가 놓여 있는 동안에는 먼 사람부터
  return out;
}
function topUps(more, far) {
  return ups || (ups = (async () => {
    const one = async p => {                                          // 줄을 서서 차례로 산다(dealer.js sell)
      const add = p.chips > 0, n = Net.on ? Net.BUY - p.chips : Math.ceil((buyIn() - p.chips) / 100) * 100; if (n <= 0) return;
      for (let t = 0; t < 2400 && !G.auto && lid(p); t += 120) await sleep(120);      // 덮은 칩을 치우는 동안 다른 사람부터
      const begin = () => { p.lastAction = (add ? '칩 추가 ' : '리바이 ') + fmt(n); p.actKind = ''; p.out = false; Actors.setOut(p, false); logLine(p.name + ' ' + p.lastAction, 'dimmed'); updateHUD(); };
      if (Dealer.sell && !G.auto) await Dealer.sell(p, n, begin); else begin();
      p.chips += n; refreshChips(p); updateHUD();
    }, jobs = [];
    for (const p of buyers(more, far)) { if (far && window.Lounge && Lounge.wanted) break; const j = one(p); jobs.push(j); if (far) await Promise.race([j, sleep(2200)]); }      // 그사이 내가 일어나기로 했으면 더 팔지 않는다(나머지는 돌아온 다음에)
    await Promise.all(jobs);
  })().finally(() => { ups = null; }));
}
/* ───────────── 친구 테이블(net.js) ───────────── */
function wipe() {
  G.hand = null; decided = false; G.revealed = false; G.runout = false; G.odds = null; winFive = null; handOver = false; pre = null; tableView = false; G.turn = -1; offer = null; G.waitNext = null; nextT = -1; ff = false; P3D.speed = G.opts.speed;
  Actors.turn(null); Actors.renew(); lookAt(null); unframe(); Chips.setStack(Dealer.potGroup, 0); Dealer.hush();
  for (const p of G.players) { Object.assign(p, { lastAction: '', actKind: '', shown: '', won: false, wonAmt: 0, mucked: false, tabled: false, inHand: false, folded: false, allIn: false, bet: 0, total: 0, owed: 0, back: 0 }); refreshChips(p); }
}
G._net = {
  people, NAMES,
  save: () => ({ chips: people.map(p => p ? p.chips : 0), at: G.players.map(p => p.chips), who: G.players.map(p => p.id), dealer: G.dealer, handNo: G.handNo, stats: Object.assign({}, G.stats), game: G.saveState(), seats: seats.length, chair: P3D.place }),
  async load(s) {
    await clearTable(); cleared = null; wipe();
    G.opts.seats = s.seats; G.opts.chair = s.chair; if (seatWant()) await reseat(false, true);
    people.forEach((p, i) => { if (p) { p.chips = s.chips[i]; p.net = p.peer = null; G._net.wear(p, ''); } });
    for (const p of G.players) G._net.seat(p, p.chips, p.name);
    G.dealer = s.dealer; G.handNo = s.handNo; Object.assign(G.stats, s.stats);
    G.opts.blinds = App.settings.blinds; blind.level = blind.base = 0; [SB, BB] = levelAt(0); restoreState(s.game); if (T.on) relook(); else locals(); blindShow(); updateHUD();
  },
  hurry() { if (!ff && G.hand && !handOver) { ff = true; P3D.speed = G.opts.speed * 0.3; } updateHUD(); },      // 방에서 나왔다: 하던 동작만 얼른 마친다(테이블을 비울 때 제 속도로 돌아온다)
  fresh() { for (const p of people) if (p) G._net.wear(p, ''); wipe(); G.handNo = 0; G.stats.hands = G.stats.won = G.stats.best = 0; blindReset(); locals(); logLine('친구 테이블', 'h'); updateHUD(); },
  /* 친구가 꾸민 모습을 그 자리에(code 가 비면 원래 사람으로) */
  wear(p, code) { code = code || ''; if ((p.wear || '') === code || p.isHuman || !Actors.recast) return; p.wear = code; Actors.recast(p, code ? +code[0] : p.look || p.id); },
  seat(p, chips, name) { p.chips = chips; p.bet = p.total = 0; p.dead = p.late = 0; const out = chips <= 0; if (out !== !!p.out || !out) Actors.setOut(p, out); p.out = out; if (p.name !== name) setName(p, name); refreshChips(p); },
  blind(sb, bb, lv, into, bs) { SB = sb; BB = bb; if (Object.keys(STRUCTURES).includes(bs)) G.opts.blinds = bs; blind.level = blind.base = lv; blind.t0 = performance.now() - Math.max(0, Math.min(36e5, into)); blindShow(); },
  blindNow() { const s = G.saveState(); return { lv: blind.level, into: Math.round(s.into), bs: G.opts.blinds }; },
};
/* 친구 테이블에서 칩을 다 잃은 사람은 다음 판 전에 정해진 칩을 그냥 다시 받는다(지갑과 상관없다). 다음 판의 칩은 방장이 정하지만(net.js prep) 같은 값이니,
 * 저마다 제 화면에서 판 사이에 먼저 받아 둔다: 내 칩은 직원이 가져오고, 다른 사람 칩은 딜러가 트레이에서 꺼내 밀어 준다 */
let filling = null;
function netFill() {
  return filling || (filling = (async () => {
    if (!Net.on || Net.ended || !handOver || !G.hand) return;
    const me = human(), rest = topUps(false, me.chips <= 0);
    if (me.chips <= 0) {
      me.chips = Net.BUY; me.out = me.inHand = false; Actors.setOut(me, false); logLine(fmt(Net.BUY) + '칩 다시 받음', 'me');
      await Counter.bring(Net.BUY); refreshChips(me); updateHUD();
    }
    await rest;
  })().finally(() => { filling = null; }));
}
async function netRound() {
  try {
    if (Net.ended) { await Net.restore(); return; }
    if (seatWant()) await reseat();
    await clearTable(); await netFill();
    const fx = await Net.prep();
    await playHand(fx);
    Net.over(); if (Net.ended) return;
    if (Net.host) {
      if (!G.auto) await new Promise(res => { G.waitNext = () => { G.waitNext = null; nextT = -1; res(); }; nextT = 0; updateHUD(); clearSoon(); });
      updateHUD(); await Net.settled();
    } else { await sleep(1300); await clearTable(); }
  } catch (e) {
    if (!e || !e.net) { if (!Net.guest) throw e; console.error(e); }      // 방장이 보낸 것이 어긋나 생긴 오류로 참가자의 판이 아주 멈추지 않게: 이 판만 접는다
    /* 방이 닫혔거나 순서를 놓쳤다: 테이블을 비우고, 이어지는 판부터 다시 맞춘다 */
    Net.lost(); if (offer) offer.done(false);
    await Squeeze.exit(); wipe(); await clearTable(); updateHUD();
  }
}
/* 리엔트리: 레지 마감 전에 떨어졌고 횟수와 참가비가 남아 있으면 묻는다. 다시 들어오면 같은 자리에서 RE_CHIPS 로 이어 친다 */
const canRe = () => regOpen() && T.re < RE_MAX && Wallet.cash >= T.fee;
async function askRe() {
  await sleep(1200); clearTable();
  return await openBox({ title: '리엔트리 할까요?', text: '참가비 ' + fmt(T.fee) + ' · 칩 ' + fmt(RE_CHIPS) + ' · 지갑 ' + fmt(Wallet.cash) + ' · ' + (RE_MAX - T.re) + '번 남음', main: ['리엔트리 · ' + fmt(T.fee), 're'], alt: ['그만하기', 'no'] }, f => { dlgDone = f; }) === 're';
}
function reEnter() {
  const me = human(); if (!Wallet.enter(T.fee)) return;
  T.re++; T.entries++; T.chipsIn += RE_CHIPS; T.place = 0; if (me._counted) { me._counted = false; T.busted = Math.max(0, T.busted - 1); }
  me.chips = RE_CHIPS; me.out = false; me.inHand = false; Actors.setOut(me, false); refreshChips(me); updateHUD(); G.clock();
  logLine('리엔트리 · 참가비 ' + fmt(T.fee) + ' · 총상금 ' + fmt(T.entries * T.fee), 'me'); toast('리엔트리 · 총상금 ' + fmt(T.entries * T.fee));
}
/* 토너먼트가 끝났다: 결과를 보여 주고, 고른 대로 새 대회나 캐시 게임을 시작한다 */
async function tourneyEnd() {
  if (!G.auto && G.hand) clearTable();
  const choice = G.auto ? 'new' : await endDialog(human().out, isTourney() !== T.on);
  if (choice === 'cash') quietly(() => App.set('mode', 'cash'));
  await dark(() => afresh(!isTourney() && !!Lounge.wanted)); restartAsked = false;
}
/* 판 도중 뜻밖의 오류: 그대로 두면 단추도 없이 영영 멈춘다. 낸 칩을 돌려주고 테이블을 비운 뒤 다음 판으로 간다(이미 나눠 준 팟은 그대로: settle 이 total 을 0 으로 해 둔다) */
async function rescue(e) {
  if (window.console) console.error('판을 끝까지 잇지 못함', e);
  for (const p of G.players) { p.chips += p.total; p.total = p.bet = 0; p.dead = p.late = 0; }
  { const H = G.hand; if (H && H.ante && !H.settled) { G.players[H.bbSeat].chips += H.ante; H.ante = 0; } }      // 앤티도 돌려준다
  if (offer) offer.done(false);
  G.pending = null; await Squeeze.exit(); cleared = null; wipe(); handOver = true; await clearTable(); updateHUD(); await sleep(400);
}
async function run() {
  running = true;
  for (;;) {
    if (offTour()) { restartAsked = false; await dark(() => afresh(true)); }
    if (cleared) await cleared;
    if (ups) await ups;
    if (filling) await filling;                                                // 친구 테이블에서 직원이 가져온 칩을 놓는 중이면 다 놓은 다음에 자리를 옮기거나 방을 나간다
    const bare = !!(G.enter || window.Lounge && Lounge.wanted);
    if (G.enter) { const id = G.enter; G.enter = null; if (!T.on && !G.auto) await Lounge.visit(id); }      // 앱을 열면 카운터에서 시작한다
    if (window.Lounge && Lounge.wanted) await Lounge.visit();                  // 판 사이: 일어나 방 안의 다른 게임에 다녀온다
    if (askOff) { await pause(80); continue; }                                 // 토너먼트를 그만둘지 고르는 중
    if (T.on && T.ended) { await tourneyEnd(); continue; }                       // 결과 창에서 새 버전이 올라왔거나 앱을 다시 열었다: 창만 다시 보여 준다(상금은 이미 받았다)
    if (seatWant()) { if (T.on && G.opts.seats !== seats.length) { restartAsked = true; forfeit(); } await reseat(); }      // 대회 인원은 테이블 크기에 맞춰 새로 시작한다
    fitSeat();
    if (stakeWant() && human().chips > 0 && !restartAsked) await moveStake();
    /* 새 게임 요청·게임 방식 바꾸기는 판과 판 사이인 여기에서만 반영한다(첫 판이 시작되기 전에 바꿔도, 다음 판을 기다리는 중에 바꿔도 놓치지 않는다) */
    if (!Net.on && !Net.want && !restartAsked && isTourney() === T.on && human().chips <= 0) {                  // 칩 없이 이어받은 자리(탈락 화면에서 새 버전이 올라온 경우). 친구 테이블의 칩은 지갑과 상관없다(netFill)
      if (T.on) restartAsked = true;
      else if (selfBuy() || await endDialog(true, false, bare) === 'rebuy') await rebuy(); else await dark(newGame);
    }
    if (Net.want) await Net.enter();
    if (Net.on) { await netRound(); continue; }
    if (restartAsked || isTourney() !== T.on) {
      if (G.hand && !G.auto) { clearTable(); await sleep(700); if (!restartAsked && isTourney() === T.on) continue; }      // 지난 판의 카드와 깐 패가 새 사람들 앞에 남지 않게: 딜러가 걷기 시작하고, 화면이 어두운 동안 마저 치운다. 그사이 마음을 바꿨으면 하던 대로
      const said = restartAsked && isTourney() === T.on && G.handNo > 0;
      restartAsked = false; await dark(() => afresh());
      if (said && !topped) toast('새 게임');
    }
    if (window.Lounge && Lounge.wanted) continue;                              // 칩을 받는 사이에 일어나기로 했다: 새 판을 돌리지 않고 바로
    /* 카운터에서 받아 온 싯카드를 딜러에게 보여 주고 시작 칩을 받는다(seatcard.js). 그사이 자리나 게임을 바꾸기로 했으면 위에서 반영한다 */
    if (SeatCard.pending && !await SeatCard.give(() => restartAsked || isTourney() !== T.on || seatWant() || Net.want || askOff || Lounge.wanted)) continue;
    dealing = true; try { await playHand(); } catch (e) { await rescue(e); }
    if (quit) { await clearTable(); if (offTour()) newGame(true); }      // 화면이 어두운 동안 테이블까지 치운다: 밝아지면 바로 칩을 담는다
    quitDone();
    if (T.on) tourneyAfterHand();
    const me = human(), alive = G.players.filter(p => !p.out);
    if (T.on && me.out && !G.auto && canRe() && await askRe()) { await dark(reEnter); continue; }
    if (T.on && (me.out || alive.length === 1 && !T.field.length)) {
      /* 상금과 전적은 여기서 한 번만. 끝났다는 것(ended)도 함께 남겨, 결과 창에서 앱이 다시 열려도 또 받지 않는다 */
      const pl = me.out ? T.place : T.place = 1, prize = pl <= T.paid ? G.prize(pl) : T.daily ? DAY_JOIN : 0; T.ended = true;
      if (T.daily) daySave({ d: T.daily, place: pl, prize });
      if (prize) { Wallet.win(prize); logLine((T.daily ? '오늘의 대회 보상 +' : '토너먼트 상금 +') + fmt(prize), 'win'); }
      if (!G.auto) Stats.tourney(pl, T.entrants, prize); P3D.emit('tour', { place: pl, entrants: T.entrants, prize, daily: T.daily || 0, hands: G.handNo });
      if (G.keep) G.keep();
      if (!G.auto) await sleep(1500);
      await tourneyEnd(); continue;
    }
    if (me.out) {
      let choice = 'new';
      const swap = isTourney();                                // 판 도중에 토너먼트로 바꿔 두었다
      if (!G.auto) {
        await sleep(1500); if (!swap && (Lounge.wanted || Net.want)) continue;      // 친구 테이블로 가는 길이거나, 일어나기로 한 올인에서 졌다(또는 지고 나서 바로 다른 자리를 골랐다): 다시 바이인할지 묻지 않고 빈손으로 그대로 일어난다
        clearTable(); if (!G.auto) choice = !swap && selfBuy() ? 'rebuy' : await endDialog(true, swap);      // 묻는 동안 딜러는 테이블을 치운다: 칩을 받자마자 다음 판이 시작된다
      }
      if (choice === 'rebuy' && !isTourney()) await rebuy(); else await dark(afresh);
      restartAsked = false; continue;
    }
    if (restartAsked || isTourney() !== T.on || seatWant() || stakeWant() || Net.want) continue;
    if (!G.auto && !(window.Lounge && Lounge.wanted)) {
      await new Promise(res => {
        G.waitNext = () => { G.waitNext = null; nextT = -1; res(); };
        nextT = 0;
        updateHUD();
        clearSoon();
      });
      carry = restartAsked || isTourney() !== T.on || seatWant() || stakeWant() || Net.want ? null : Review.last;
      updateHUD();
    }
  }
}

/* 새 버전이 올라올 때(hot reload) 이어 가기 위한 상태: 블라인드 단계와 그 단계에서 흐른 시간, 토너먼트의 다른 테이블 */
/* 이 판에 내놓은 칩: 베팅 + (빅 블라인드라면) 앤티. 판이 끊기면 이만큼을 돌려준다 */
G.staked = p => { const H = G.hand; return p.total + (H && H.ante && !H.settled && G.players[H.bbSeat] === p ? H.ante : 0); };
G.saveState = () => {
  const st = structNow(), per = st.min * 60000, now = Lounge.here ? Lounge.since : performance.now();      // 자리를 비운 동안 시계는 멈춰 있다
  return { blinds: G.opts.blinds, stake, level: blind.level, into: per && blind.t0 ? Math.max(0, Math.min(per, now - blind.t0 - per * (blind.level - (blind.base || 0)))) : 0,
    ticket: !!G.ticket, tourney: T.on ? { field: T.field.map(f => ({ name: f.name, chips: f.chips })), names: G.players.map(p => p.name), seen: [...T.seen || []], looks: G.players.map(p => p.look || p.id), n: seats.length, busted: T.busted, final: !!T.final, entrants: T.entrants, ended: !!T.ended, place: T.place, entries: T.entries, chipsIn: T.chipsIn, re: T.re, tier: T.tier, daily: T.daily || 0, closed: !!T.closed, res: G.players.map(p => p.re | 0), fre: T.field.map(f => f.re | 0) } : null };
};
function restoreState(g) {
  if (!g || typeof g !== 'object') return;
  const lv = Math.floor(+g.level);
  stake = STAKES[g.stake] ? g.stake | 0 : 0; if (!g.tourney && !(g.ticket)) [SB, BB] = levelAt(0);
  if (lv > 0 && lv < 400) { blind.level = blind.base = lv; [SB, BB] = (g.tourney ? ladder : levelAt)(lv); }
  blind.t0 = performance.now() - Math.max(0, +g.into || 0);
  blind.keep = g.blinds;                              // 같은 구조로 설정이 다시 적용될 때는 시계를 처음으로 돌리지 않는다
  G.ticket = !!g.ticket; const t = g.tourney; tSize();
  if (t && Array.isArray(t.field) && Array.isArray(t.names) && t.names.length === G.players.length) {
    const field = t.field.filter(f => f && typeof f.name === 'string' && f.chips > 0).map(f => ({ name: f.name, chips: Math.round(f.chips) }));
    const total = field.reduce((a, f) => a + f.chips, 0) + G.players.reduce((a, p) => a + p.chips, 0);
    const over = !!t.ended || G.players[0].chips <= 0 || total === G.players[0].chips;
    const chipsIn = Math.round(+t.chipsIn) || T.entrants * START_CHIPS;
    if (total !== chipsIn || over && !t.ended) return;      // 맞지 않는 저장분은 버리고 새 토너먼트로
    T.tier = TIERS[t.tier] ? t.tier | 0 : 0; T.fee = TIERS[T.tier].fee; T.grade = TIERS[T.tier].grade; T.free = false; T.chipsIn = chipsIn; T.entries = Math.max(T.entrants, Math.round(+t.entries) || T.entrants); T.re = Math.min(RE_MAX, t.re | 0); T.closed = !!t.closed;
    if (Array.isArray(t.fre)) field.forEach((f, i) => { f.re = t.fre[i] | 0; }); if (Array.isArray(t.res)) G.players.forEach((p, i) => { p.re = t.res[i] | 0; });
    T.bs = STRUCTURES[g.blinds] && g.blinds !== 'fixed' ? g.blinds : 'regular'; T.daily = 0;
    if (t.daily > 0) { T.daily = t.daily | 0; T.free = true; T.fee = 0; T.grade = 0; T.bs = 'turbo'; }
    T.on = true; T.field = field; T.final = !!t.final; T.ended = over; T.place = over ? Math.max(1, Math.min(T.entrants, t.place | 0)) : 0;
    T.busted = Math.max(0, T.entrants - field.length - G.players.filter(p => !p.out).length);
    G.players.forEach((p, i) => { if (i) setName(p, String(t.names[i])); p._counted = p.left = p.out; });
    T.seen = new Set((Array.isArray(t.seen) ? t.seen : []).concat(field.map(f => f.name), G.players.map(p => p.name))); T.itm = tLeft() <= T.paid; T.bubble = tLeft() <= T.paid + 1; T.looks = Array.isArray(t.looks) ? t.looks : null;
  }
}
/* 이어받은 토너먼트: 사람마다 앉아 있던 모습 그대로 */
function relook() {
  if (!T.looks) return; const used = new Set();
  G.players.forEach((p, i) => { const id = T.looks[i] | 0; if (i && id > 0 && id < Actors.CAST.length && !used.has(id)) { used.add(id); dress(p, id); if (p.left && Actors.leave) Actors.leave(p); } }); T.looks = null;
}
G.init = saved => {
  ui.labels = $('labels');
  if (!saved) { stake = G.opts.stake | 0; [SB, BB] = levelAt(0); } else if (saved.game && !saved.game.tourney && STAKES[saved.game.stake]) stake = saved.game.stake | 0;      // 앉아 있던 테이블의 사람들로 시작한다
  setupPlayers(saved);
  if (saved) restoreState(saved.game);
  if (saved && saved.game && saved.game.tourney && !T.on) for (const p of G.players) { p.chips = p.isHuman ? 0 : buyIn(); p.out = p.isHuman; refreshChips(p); }      // 이어받지 못한 토너먼트의 칩은 캐시 칩이 아니다
  Actors.init(G.players);
  relook();
  Squeeze.init();
  bindUI();
  layout();
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (L.short) noteRoom(); }); ro.observe(ui.boardBtn); ro.observe($('stats')); }      // '플랍'과 '프리플랍'은 폭이 다르고, 시계가 나타나면 옆으로 밀린다
  P3D.onFrame(frame);
  opened = [2, 1].find(i => canStake(i)) || 0; bought = saved ? Wallet.buys : 0;
  updateHUD();
};
/* ───────────── 토너먼트(여러 테이블) ─────────────
 * 내 테이블만 실제로 치고, 다른 테이블은 판마다 간단히 흉내 낸다(칩이 오가고, 블라인드가 오를수록 올인이 잦아져 탈락자가 나온다).
 * 내 테이블에 빈자리가 나면 다른 테이블 선수가 옮겨 온다. 남은 사람이 한 테이블에 다 앉을 만큼 줄면 내 테이블이 파이널 테이블 */
const T_MEN = '지호 예준 시우 주원 건우 우진 현우 준서 유준 도현 지훈 선우 연우 정우 승현 태윤 재윤 은우 시윤 로운 하준 민재 성민 한결 지환 승우 재민 동현 시현 태민 준혁 상우'.split(' '), T_WOMEN = new Set('수아 지우 하윤 서윤 채원 지민 다은 은서 소율 예린 수빈 아린 나은 윤서 가은 민서 서아 하린 지안 예나 채은 유진 가온 규리 서현 지윤 예은 수민 소연 유주 채아 하율'.split(' ')), T_NAMES = T_MEN.concat([...T_WOMEN]);
const tSize = () => { T.entrants = seats.length === 9 ? 45 : 30; };                      // 5인 × 6 · 9인 × 5 테이블
/* 참가비와 상금: 모인 참가비를 순위대로 나눈다 */
/* 대회 넷: 그 단계의 캐시 테이블이 열리면 함께 열린다. fee 참가비, grade 손님 실력(같은 단계 캐시보다 조금 세다).
 * 리엔트리: 레지 마감(REG 레벨이 끝날 때)까지 탈락하면 참가비를 다시 내고 RE_CHIPS 로 돌아온다. 한 사람 RE_MAX 번까지, 상대들도 똑같이. 낸 참가비는 모두 상금이 된다 */
const TIERS = [{ name: '일반', fee: 1000, grade: -0.6 }, { name: '중급', fee: 2500, grade: -0.1 }, { name: '고급', fee: 5000, grade: 0.45 }, { name: 'VIP', fee: 10000, grade: 0.9 }];
const REG = 6, RE_MAX = 3, RE_CHIPS = 2500;
let tierWant = (() => { try { return +localStorage.getItem('p3d.tier') || 0; } catch (e) { return 0; } })();
const tierPick = () => Math.max(0, Math.min(tierWant | 0, LADDER.top, TIERS.length - 1));
const fee = () => T.on && !T.ended ? T.fee : TIERS[tierPick()].fee;      // 치고 있는 대회의 참가비, 아니면 다음에 낼 참가비
Object.defineProperty(G, 'FEE', { get: fee }); G.TIERS = TIERS; G.ticket = false;
G.tier = i => { if (i !== undefined && TIERS[i] && i <= LADDER.top) { tierWant = i; try { localStorage.setItem('p3d.tier', String(i)); } catch (e) {} } return tierPick(); };
/* 오늘의 대회: 하루 한 번, 참가비 없음, 리엔트리 없음(프리즈아웃), 빠른 블라인드. 그날은 누구에게나 같은 카드가 나온다(판 번호로 씨를 준다). 순위에 따라 보상 칩 */
const DAYP = [5000, 3000, 2000, 1500, 1000, 800], DAY_JOIN = 300;
const dayKey = () => { const d = new Date(Date.now() + 9 * 3600e3); return d.getUTCFullYear() * 1e4 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };      // 날짜는 한국 시각으로 바뀐다
const dayRng = (day, no) => { let a = (Math.imul(day, 2654435761) ^ Math.imul(no + 1, 40503)) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
let dailyWant = false, dayDone = (() => { try { return JSON.parse(localStorage.getItem('p3d.daily') || 'null') || {}; } catch (e) { return {}; } })();
const daySave = o => { dayDone = o; try { localStorage.setItem('p3d.daily', JSON.stringify(o)); } catch (e) {} };
G.daily = {
  get day() { return dayKey(); }, get done() { return dayDone.d === dayKey(); }, get place() { return dayDone.d === dayKey() ? dayDone.place | 0 : 0; }, get running() { return T.on && !!T.daily && !T.ended; }, prizes: DAYP, join: DAY_JOIN,
  /* → '' | 안 되는 까닭 */
  start() {
    if (G.daily.done) return '오늘은 이미 참가함'; if (window.Net && (Net.on || Net.want)) return '친구 테이블에서 나간 뒤에 가능'; if (T.on && !T.ended || G.ticket) return '토너먼트가 끝난 뒤에 가능';
    dailyWant = true; if (G.opts.mode !== 'tourney') App.set('mode', 'tourney'); else if (dlgDone) dlgDone('new'); else G.requestRestart(); return '';
  },
};
const regOpen = () => T.on && !T.ended && !T.free && blind.level < REG;                                         // ticket = 카운터에서 참가비를 이미 냈다
G.prize = (place, n) => T.on && T.daily ? DAYP[place - 1] || 0 : Math.round((n || T.entries || T.entrants) * (T.on ? T.fee : fee()) * (T.prizes[place - 1] || 0) / 100);
/* 카운터에서 게임 방식을 고른다(판 사이라 알림 없이). 실제로 바뀌는 것은 자리에 앉은 뒤 run() 에서 */
G.choose = m => { if (G.opts.mode !== m) quietly(() => { G.opts.mode = m; App.set('mode', m); }); };
G.sweep = () => clearTable();
const T = { on: false, entrants: 30, entries: 30, chipsIn: 0, re: 0, tier: 0, fee: 1000, grade: 0, field: [], busted: 0, place: 0, paid: 6, prizes: [50, 25, 12, 6, 4, 3] };      // entries = 리엔트리까지 센 참가 횟수(상금은 여기에 참가비를 곱한 것), chipsIn = 나눠 준 칩, re = 내가 다시 들어온 횟수
const isTourney = () => G.opts.mode === 'tourney';
/* 빅 블라인드 앤티: 혼자 치는 토너먼트에서만. 빅 블라인드가 블라인드와 같은 금액을 더 낸다 */
const anteNow = () => T.on && !Net.on ? BB : 0;
/* 블라인드 구조는 판을 치는 도중에 바뀌지 않는다: 캐시 게임은 그 테이블의 블라인드 그대로(고정), 토너먼트는 시작할 때 고른 구조(T.bs), 친구 방은 방을 열 때 정한 것 */
const structNow = () => window.Net && (Net.on || Net.want) ? STRUCTURES[G.opts.blinds] || STRUCTURES.fixed : T.on || isTourney() ? STRUCTURES[T.on && T.bs || (G.opts.blinds === 'fixed' ? 'regular' : G.opts.blinds)] || STRUCTURES.regular : STRUCTURES.fixed;
/* 이름이 바뀌면 다른 사람이다: 같이 친 판 수와 버릇 기록도 그 이름의 것으로(대회에서 돌아오면 전에 친 기록을 되찾는다) */
function setName(p, name) {
  if (!p.isHuman && p.name !== name) { const m = p.met = p.met || {}, k = m[name] || [0]; m[p.name] = [p.seenBy || 0, Engine.renote(p, k[1])]; p.seenBy = k[0]; }
  p.name = name; if (p.tag) { const el = p.tag.querySelector('.nm span'); if (el) el.textContent = name; } }
function tourneyStart() {
  tSize();
  T.ended = false; T.tier = tierPick(); T.fee = TIERS[T.tier].fee; T.grade = TIERS[T.tier].grade; T.free = false;
  T.bs = G.opts.blinds === 'fixed' || !STRUCTURES[G.opts.blinds] ? 'regular' : G.opts.blinds;
  T.on = true; T.busted = 0; T.place = 0; T.re = 0; T.entries = T.entrants; T.chipsIn = T.entrants * START_CHIPS; T.closed = false;
  T.itm = T.bubble = false; T.daily = 0;
  if (dailyWant) { dailyWant = false; T.daily = dayKey(); T.free = true; T.fee = 0; T.grade = 0; T.bs = 'turbo'; daySave({ d: T.daily, place: 0 }); }
  const pool = T_NAMES.slice().sort(() => Math.random() - 0.5), draw = w => pool.splice(pool.findIndex(n => T_WOMEN.has(n) === w), 1)[0];
  for (const p of G.players) if (!p.isHuman) setName(p, draw(woman(p.look || p.id)));
  T.field = []; for (let i = 0; i < T.entrants - G.players.length; i++) T.field.push({ name: pool.pop() || ('선수 ' + (i + 1)), chips: START_CHIPS });
  T.seen = new Set(T.field.map(f => f.name).concat(G.players.map(p => p.name)));      // 이 대회에 나온 이름
  logLine(T.daily ? '오늘의 대회 시작 · ' + T.entrants + '명 · 리엔트리 없음' : TIERS[T.tier].name + ' 토너먼트 시작 · ' + T.entrants + '명 · ' + Math.ceil(T.entrants / seats.length) + '테이블 · 리엔트리 ' + REG + '레벨까지', 'h');
}
function tourneyStop() { if (!T.on) return; T.on = false; T.field = []; locals(); }
const tLeft = () => T.field.length + G.players.filter(p => !p.out).length;
function tStat() {
  /* 순위는 판 시작 때의 칩으로 센다(판 도중에 건 칩 때문에 오르내리지 않게). 판이 끝나면 지금 칩 */
  const H = G.hand, at = p => H && !handOver && H.startChips ? H.startChips[p.seat] : p.chips;
  const me = human(), all = T.field.map(f => f.chips).concat(G.players.filter(p => !p.out && !p.isHuman).map(at));
  const left = all.length + (me.out ? 0 : 1), total = T.chipsIn || T.entrants * START_CHIPS, mine = at(me);
  return { left, rank: me.out ? T.place || left + 1 : 1 + all.filter(c => c > mine).length, avg: left ? Math.round(total / left) : 0, tables: Math.ceil(T.field.length / seats.length) + 1 };
}
/* 떨어진 상대가 다시 들어오는가: 레지 마감 전이고 RE_MAX 번을 다 쓰지 않았으면 절반쯤은 돌아온다 */
const back = [], reBot = o => regOpen() && (o.re | 0) < RE_MAX && Math.random() < 0.5;
/* 다른 테이블들의 한 판: 테이블마다 두 사람이 붙는다. 스택이 블라인드에 비해 얕을수록 올인 승부가 잦다 */
function simField() {
  const f = T.field, out = []; back.length = 0;
  for (let t = Math.ceil(f.length / seats.length); t > 0 && f.length >= 2; t--) {
    const i = Math.floor(Math.random() * f.length); let j = Math.floor(Math.random() * (f.length - 1)); if (j >= i) j++;
    const a = f[i], b = f[j], small = Math.min(a.chips, b.chips), m = small / BB;
    const allin = Math.random() < Math.min(0.6, 0.035 + 1.3 / Math.max(2.5, m));
    const amt = allin ? small : Math.min(small, Math.max(BB, Math.round(BB * (1.5 + Math.random() * 7) / 10) * 10));
    const w = Math.random() < 0.5 ? a : b, l = w === a ? b : a;
    w.chips += amt; l.chips -= amt;
    if (l.chips <= 0) { if (reBot(l)) { l.chips = RE_CHIPS; l.re = (l.re | 0) + 1; T.entries++; T.chipsIn += RE_CHIPS; back.push(l.name); } else { f.splice(f.indexOf(l), 1); out.push(l.name); T.busted++; } }
  }
  return out;
}
/* 판이 끝난 뒤: 다른 테이블 진행, 내 순위. 빈자리는 다음 판이 시작될 때 채운다(tourneySeat) — 결과를 읽는 동안 탈락한 사람의 이름표·패가 남의 이름으로 바뀌지 않게 */
function tourneyAfterHand() {
  for (const p of G.players) if (p.out && !p._counted) {
    p._counted = true;
    if (!p.isHuman && reBot(p)) { T.field.push({ name: p.name, chips: RE_CHIPS, re: (p.re | 0) + 1 }); T.entries++; T.chipsIn += RE_CHIPS; logLine(p.name + ' 리엔트리', 'dimmed'); }      // 다른 테이블에 다시 앉는다
    else T.busted++;
  }
  const gone = simField();
  if (gone.length) logLine('다른 테이블: ' + gone.join(', ') + ' 탈락', 'dimmed');
  if (back.length) logLine('다른 테이블: ' + back.join(', ') + ' 리엔트리', 'dimmed');
  if (T.on && !T.free && !T.closed && blind.level >= REG) { T.closed = true; toast('레지 마감 · ' + T.entries + '엔트리 · 총상금 ' + fmt(T.entries * T.fee)); logLine('레지 마감 · ' + T.entries + '엔트리 · 총상금 ' + fmt(T.entries * T.fee), 'h'); }
  const me = human();
  if (me.out) {
    /* 같은 판에 함께 탈락하면 판 시작 때 칩이 많던 사람이 윗순위 */
    const H = G.hand, ahead = G.players.filter(p => p !== me && p.out && p.inHand && H && H.startChips[p.seat] > H.startChips[0]).length;
    T.place = T.field.length + G.players.filter(p => !p.out).length + ahead + 1; return;
  }
  const n = tLeft();
  if (n <= T.paid && !T.itm && n > 1) { T.itm = true; toast('상금권 · 최소 ' + fmt(G.prize(n))); logLine('상금권 · 남은 ' + n + '명', 'h'); }
  else if (n === T.paid + 1 && !T.bubble) { T.bubble = true; toast('남은 ' + n + '명 · ' + T.paid + '위부터 상금'); }
  else if (gone.length && n > 1) toast('남은 ' + n + '명');
  G.clock();                                                    // 왼쪽 위의 남은 인원도 알림과 함께
}
/* 화면을 잠깐 어둡게 하고 그동안 사람이 오간다(눈앞에서 사라지거나 얼굴이 바뀌지 않게) */
const pause = ms => new Promise(r => setTimeout(r, ms));
async function dark(fn) {
  const b = document.body; if (G.auto || P3D.speed < 0.05 || b.classList.contains('away')) return fn();
  b.classList.add('away'); await pause(260);
  try { await fn(); } finally { await pause(140); b.classList.remove('away'); }
}
/* 모습(look) = Actors.CAST 의 번호. 토너먼트에서 옮겨 온 사람은 지금 테이블에 없는 모습으로 앉고, 이름은 그 모습에 맞는 것으로 */
const woman = id => { const c = Actors.CAST && Actors.CAST[id]; return !!c && c.look.build === 'f'; };
function dress(p, id) {
  if ((p.look || p.id) === id || !Actors.recast) return;
  p.look = id === p.id ? 0 : id; if (Engine.PERSONAS[id - 1]) p.style = Engine.PERSONAS[id - 1]; Actors.recast(p, id);
}
/* 모두 지금 테이블의 사람으로: 앉아 있는 사람은 새로 앉히고, 지금 안 앉은 사람은 적어만 둔다 */
function locals() {
  const t = tableNo();
  for (const p of people) if (p && !p.isHuman) {
    const id = LOOKS[t][p.id]; if (G.players.includes(p)) dress(p, id); else { p.look = id === p.id ? 0 : id; p.style = Engine.PERSONAS[id - 1] || p.style; }
    setName(p, CROWD[t][p.id]);
  }
}
/* 옮겨 온 사람(여자인가 w)에게 줄 모습: 앉아 있는 사람과 겹치지 않는 것 가운데, 되도록 방금 나간 얼굴이 아닌 것. 맞는 게 없으면 그 자리의 모습 그대로 */
function newLook(p, w) {
  const mine = p.look || p.id; if (!Actors.recast || !Actors.CAST) return mine;
  const used = new Set(G.players.filter(q => !q.out).map(q => q.look || q.id)), left = new Set(G.players.map(q => q.look || q.id)), fit = [];
  for (let i = 1; i < Actors.CAST.length; i++) if (!used.has(i) && woman(i) === w) fit.push(i);
  const fresh = fit.filter(i => !left.has(i)), from = fresh.length ? fresh : fit;
  return from.length ? from[Math.floor(Math.random() * from.length)] : mine;
}
/* 새 판 직전(지난 판의 카드를 걷은 뒤): 빈자리에 다른 테이블 선수가 옮겨 온다. 칩은 그대로 들고 온다 */
async function tourneySeat() {
  const gone = G.players.filter(p => p.out && !p.isHuman && !p.left), moved = [];
  if (gone.length) await dark(async () => {
    for (const p of gone) {
      if (!T.field.length) { p.left = true; if (Actors.leave) Actors.leave(p); continue; }
      const any = l => l[Math.floor(Math.random() * l.length)]; let n = any(T.field); const id = newLook(p, T_WOMEN.has(n.name)), w = woman(id);
      if (T_WOMEN.has(n.name) !== w) {                                       // 그 모습에 맞는 이름의 다른 선수가 온다. 없으면 이 대회에 안 나온 이름으로(떨어진 사람이 다시 앉은 것처럼 보이지 않게)
        const fit = T.field.filter(f => T_WOMEN.has(f.name) === w);
        if (fit.length) n = any(fit); else { n.name = T_NAMES.find(k => T_WOMEN.has(k) === w && !T.seen.has(k)) || n.name; T.seen.add(n.name); }
      }
      T.field.splice(T.field.indexOf(n), 1); dress(p, id);
      setName(p, n.name); p.tilt = p.seenBy = 0; p.chips = n.chips; p.re = n.re | 0; p.out = false; p._counted = false;
      Actors.setOut(p, false); refreshChips(p); moved.push(n.name);
    }
    if (gone.some(p => p.left && p.seat === Dealer.buttonSeat)) Dealer.passOver(Engine.Hand.nextButton(G.players, G.dealer));
    updateHUD(); await Actors.neaten();
  });
  if (moved.length) { logLine(moved.join(', ') + ' 다른 테이블에서 옮겨 옴', 'dimmed'); toast((moved.length > 3 ? moved[0] + ' 외 ' + (moved.length - 1) + '명' : moved.join(', ')) + ' 옮겨 옴 · 남은 ' + tLeft() + '명'); }
  if (!T.final && T.field.length === 0 && tLeft() > 1) { T.final = true; toast('파이널 테이블 · 남은 ' + tLeft() + '명'); logLine('파이널 테이블', 'h'); }
}

/* ───────────── 블라인드 시계: 화면 위 작은 시계 + 방 벽의 모니터 ───────────── */
let clockEl = null, tv = null;
function clockInfo() {
  const st = structNow(), nl = levelAt(blind.level + 1);
  const now = Lounge.here && !Net.on ? Lounge.since : performance.now();      // 자리를 비운 동안에는 멈춰 있다(벽 모니터도)
  const left = st.min ? Math.max(0, st.min * 60000 * (blind.level - (blind.base || 0) + 1) - (now - blind.t0)) : -1;
  const mm = left < 0 ? '' : Math.floor(left / 60000) + ':' + String(Math.floor(left % 60000 / 1000)).padStart(2, '0');
  return { st, nl, left, mm };
}
function clockDraw() {
  const c = clockInfo(), ts = T.on ? tStat() : null;
  if (!clockEl) {
    clockEl = document.createElement('button'); clockEl.id = 'clock'; clockEl.type = 'button';
    clockEl.onclick = () => { if (window.Struct) Struct.toggle(); else if (window.App) App.open('settings', 'game'); };
    document.getElementById('stats').prepend(clockEl);
  }
  const an = anteNow(), html = '<b>' + fmt(SB) + ' / ' + fmt(BB) + (an ? '<small> (' + fmt(an) + ')</small>' : '') + '</b><span>' + (c.left >= 0 ? '<em>' + (c.left <= 0 ? '다음 판 업' : c.mm) + '</em>' : '') + (ts ? '<u>' + ts.left + '/' + (T.entries || T.entrants) + ' · ' + ts.rank + '위' + (regOpen() ? ' · 레지 L' + REG : '') + '</u>' : '<i>' + (c.left >= 0 ? 'L' + (blind.level + 1) : '고정') + '</i>') + '</span>';
  if (clockEl._h !== html) { clockEl._h = html; clockEl.innerHTML = html; }
  /* 읽어 주는 이름은 초마다 바뀌지 않게 분 단위로 */
  const al = '블라인드 ' + fmt(SB) + ' / ' + fmt(BB) + (an ? ', 빅 블라인드 앤티 ' + fmt(an) : '') + ', 레벨 ' + (blind.level + 1) + (c.left > 0 ? ', 약 ' + Math.ceil(c.left / 60000) + '분 뒤 ' + fmt(c.nl[0]) + ' / ' + fmt(c.nl[1]) : c.left === 0 ? ', 다음 판부터 오릅니다' : '') + (ts ? ', 남은 ' + ts.left + '명 가운데 ' + ts.rank + '위' : '') + '. 누르면 블라인드 구조를 봅니다';
  if (clockEl._a !== al) { clockEl._a = al; clockEl.setAttribute('aria-label', al); }
  tvDraw(c, ts);
}
function tvDraw(c, ts) {
  if (!tv) {
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 448;
    const tex = new THREE.CanvasTexture(cv); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
    const g = new THREE.Group(), W = 1.62, Hh = 0.945;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W + 0.07, Hh + 0.07, 0.06), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.45, metalness: 0.3 }));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(W, Hh), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    scr.position.z = 0.032; g.add(body, scr);
    g.position.set(3.46, 1.86, -4.8 + 0.1); g.scale.setScalar(0.93); P3D.scene.add(g);      // 자리에서 볼 때 오른쪽 두 사람의 이름표 사이에 들어오는 자리·크기
    tv = { cv, g2: cv.getContext('2d'), tex, key: '' };
    /* 시계 때문에 매초 바뀌므로, 화면에 들어와 있을 때만 다시 그려 올린다(그려지기 직전에 불린다) */
    scr.onBeforeRender = () => { if (tv.args) { const a = tv.args; tv.args = null; tvPaint(a[0], a[1]); } };
  }
  const key = [SB, BB, c.mm, c.left <= 0, blind.level, T.on, ts && ts.left, ts && ts.rank, ts && ts.avg, c.nl[1]].join('|');
  if (key === tv.key) return; tv.key = key;
  tv.args = [c, ts];
}
function tvPaint(c, ts) {
  const g = tv.g2, W = 768, H = 448, F = '"IBM Plex Sans KR", sans-serif';
  /* 토너먼트는 맨 아래에 남은 인원·평균·순위 줄이 하나 더 있다 — 자리에서도 읽히게 큰 글씨로, 위쪽을 조금씩 당겨 자리를 낸다 */
  const y = ts ? { bl: 136, bf: 96, tm: 236, tf: 100, nx: 308 } : { bl: 168, bf: 104, tm: 290, tf: 112, nx: 372 };
  g.fillStyle = '#07090c'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#12301f'; g.fillRect(0, 0, W, 64);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#e9c46a'; g.font = '700 36px ' + F;
  g.fillText(I18n.t((T.on ? '토너먼트' : '캐시 ' + (plain() ? '게임' : STAKES[stake].sb + '/' + STAKES[stake].bb)) + '  ·  LEVEL ' + (blind.level + 1)), W / 2, 34);
  if (!ts) { g.fillStyle = '#9aa3a8'; g.font = '600 26px ' + F; g.fillText('BLINDS', W / 2, 96); }
  const bt = fmt(SB) + ' / ' + fmt(BB);
  g.fillStyle = '#ffffff'; g.font = '700 ' + y.bf + 'px ' + F;
  const bw = g.measureText(bt).width; if (bw > W - 40) g.font = '700 ' + Math.floor(y.bf * (W - 40) / bw) + 'px ' + F;        // 큰 단계(10,000 / 20,000 …)에서도 화면 안에
  g.fillText(I18n.t(bt), W / 2, y.bl);
  if (c.left >= 0) {
    g.fillStyle = c.left <= 60000 ? '#ff6b5e' : '#7fe0a0'; g.font = '700 ' + (c.left <= 0 ? Math.round(y.tf * 0.8) : y.tf) + 'px ' + F; g.fillText(I18n.t(c.left <= 0 ? '다음 판 업' : c.mm), W / 2, y.tm);
    g.fillStyle = '#9aa3a8'; g.font = '600 32px ' + F; g.fillText('NEXT  ' + fmt(c.nl[0]) + ' / ' + fmt(c.nl[1]), W / 2, y.nx);
  } else { g.fillStyle = '#9aa3a8'; g.font = '600 40px ' + F; g.fillText(I18n.t('블라인드 고정'), W / 2, y.tm); }
  if (ts) {
    g.fillStyle = '#12301f'; g.fillRect(0, 344, W, H - 344);
    const cell = (x, k, v) => { g.fillStyle = '#9fb7a6'; g.font = '600 24px ' + F; g.fillText(I18n.t(k), x, 368); g.fillStyle = '#f4ead2'; g.font = '700 46px ' + F; g.fillText(v, x, 412); };
    cell(W * 0.19, regOpen() ? '남은 / 엔트리' : '남은 인원', ts.left + ' / ' + (T.entries || T.entrants)); cell(W * 0.5, '평균 칩', fmt(ts.avg)); cell(W * 0.81, '내 순위', ts.rank + '위');
  }
  tv.tex.needsUpdate = true;
}

/* 블라인드 단계: 판이 시작될 때만 확인한다(판 도중에는 바뀌지 않는다) */
function blindReset() { blind.level = 0; blind.t0 = performance.now(); blind.base = 0; [SB, BB] = levelAt(0); blindShow(); }
function blindShow() {
  const st = structNow(), el = document.getElementById('blindTxt'), nx = document.getElementById('blindNext');
  const nl = levelAt(blind.level + 1);
  if (el) setText(el, st.min ? fmt(nl[0]) + ' / ' + fmt(nl[1]) : fmt(SB) + ' / ' + fmt(BB));
  if (nx) setText(nx, st.min ? '다음 블라인드' : '블라인드 고정');
}
/* 판이 시작될 때: 흐른 시간만큼 단계를 올린다(오래 걸린 판 뒤에는 한 번에 여러 단계도 오른다) */
function blindTick() {
  const st = structNow();
  if (!blind.t0) { blind.t0 = performance.now(); blind.base = blind.level; }
  if (st.min) {
    const want = (blind.base || 0) + Math.floor((performance.now() - blind.t0) / (st.min * 60000));
    if (want > blind.level) {
      blind.level = want; [SB, BB] = levelAt(blind.level);
      try { G.toast('블라인드 업 · 레벨 ' + (blind.level + 1) + ' · ' + fmt(SB) + ' / ' + fmt(BB)); logLine('블라인드 업 · 레벨 ' + (blind.level + 1) + ' · ' + fmt(SB) + ' / ' + fmt(BB), 'st'); } catch (e) {}
    }
  }
  blindShow();
}
/* 블라인드 구조(struct.js 가 그린다): 지금 단계와 앞으로의 단계, 대회면 참가비·인원·상금 */
G.structure = () => {
  const c = clockInfo(), st = c.st, rows = [], from = Math.max(0, blind.level - 2), tour = isTourney() || T.on;
  for (let i = from; i < Math.max(12, blind.level + 9); i++) { const l = levelAt(i); rows.push({ lv: i + 1, sb: l[0], bb: l[1], ante: tour && !Net.on ? l[1] : 0, now: i === blind.level }); if (!st.min) break; }
  const ts = T.on ? tStat() : null;
  return { name: st.name, min: st.min, left: c.left, mm: c.mm, rows, start: plain() ? START_CHIPS : 0, friend: !!(window.Net && Net.on),
    tour: tour ? { fee: fee(), tier: T.on && T.daily ? '오늘의 대회' : TIERS[T.tier].name, daily: !!(T.on && T.daily), entries: T.entries, reg: regOpen() ? REG - blind.level : 0, re: RE_MAX - T.re, entrants: T.entrants, tables: Math.ceil(T.entrants / seats.length), left: ts ? ts.left : 0, rank: ts ? ts.rank : 0, avg: ts ? ts.avg : 0, pool: T.on && T.daily ? DAYP.reduce((a, b) => a + b, 0) : (T.entries || T.entrants) * fee(), prizes: T.prizes.map((p, i) => [i + 1, p, G.prize(i + 1)]) } : null };
};
G.clock = () => { try { blindShow(); clockDraw(); if (window.Struct) Struct.tick(); } catch (e) {} };
setInterval(G.clock, 500);
let asked = false;                                                  // 그만둬도 되는지 이미 물어본 바꾸기
G.setOpt = (k, v) => {
  const was = G.opts[k];
  G.opts[k] = v;
  if (running && T.on && !T.ended && !modeQuiet && !asked && (k === 'mode' && v !== 'tourney' || k === 'seats' && (v === 9 ? 9 : 5) !== seats.length)) {
    G.opts[k] = was; const c0 = P3D.place; if (k === 'seats') G.opts.chair = c0;
    quitTourney(k === 'seats').then(ok => {
      asked = true; try { if (ok) App.set(k, v); else quietly(() => { App.set(k, was); if (k === 'seats') App.set('chair', c0); }); } finally { asked = false; }
    });
    return;
  }
  if (k === 'mode') {
    if (v !== 'tourney') G.opts.mode = 'cash';
    if (running && !modeQuiet && window.Lounge && Lounge.here) {
      const done = Counter.mode(G.opts.mode);
      if (!done && !isTourney() && G.ticket) {                      // 참가비를 내고 자리로 떠나는 중: 대회 칩을 들고 캐시 테이블에 앉지 않게 되돌린다
        Promise.resolve().then(() => quietly(() => App.set('mode', 'tourney'))); toast('자리에 앉은 뒤에 변경');
      } else if (!done && isTourney() !== T.on) toast(T.on ? '캐시 게임 · 자리에 앉으면 시작' : isTourney() ? '토너먼트 · 자리에 앉으면 시작' : '캐시 게임 · 자리에 앉으면 시작');      // T.on = 토너먼트 자리로 걸어가는 중
      try { clockDraw(); } catch (e) {} return;
    }
    /* 실제로 바꾸는 것은 run() 이 판 사이에 한다. 다음 판을 기다리는 중이면 바로 넘어간다 */
    if (running && isTourney() !== T.on && !dlgDone && !modeQuiet) {
      if (G.waitNext) { toast(isTourney() ? '토너먼트 시작' : '캐시 게임 시작'); G.waitNext(); }
      else toast(isTourney() ? '토너먼트 · ' + LATER : '캐시 게임 · ' + LATER);
    } else if (running && !dlgDone && !modeQuiet) { untoast('게임 · ' + LATER); untoast('토너먼트 · ' + LATER); }      // 골랐다가 되돌렸다
    try { clockDraw(); } catch (e) {}
    return;
  }
  if (k === 'seats' || k === 'chair') {
    G.opts.seats = G.opts.seats === 9 ? 9 : 5; G.opts.chair = Math.max(0, Math.min(G.opts.seats - 1, G.opts.chair | 0));
    if (!running || dlgDone) return; if (!seatWant()) { untoast(LATER); return; }      // 골랐다가 되돌렸으면 알림도 거둔다
    const no = P3D.seatNo(G.opts.chair, G.opts.seats) + '번 자리';
    if (window.Lounge && Lounge.here) { if (!Counter.seat()) toast('자리에 앉으면 적용'); }      // 카운터에서는 단추에 바로 적힌다
    else if (G.waitNext) G.waitNext(); else toast((G.opts.seats !== seats.length ? G.opts.seats + '인 테이블' : no) + ' · ' + LATER);
    return;
  }
  if (k === 'blinds' && T.on && !T.ended && !(window.Net && Net.on)) { if (!STRUCTURES[v]) G.opts.blinds = 'regular'; toast('블라인드 구조 · 다음 토너먼트부터'); blind.keep = null; return; }
  if (k === 'blinds') { if (!STRUCTURES[v]) G.opts.blinds = 'fixed'; if (G.opts.blinds !== was && G.opts.blinds !== blind.keep) { blind.t0 = performance.now(); blind.base = blind.level; } blind.keep = null; blindShow(); try { clockDraw(); } catch (e) {} return; }
  if (k === 'stake') {
    G.opts.stake = STAKES[v] ? v | 0 : 0; if (!running || dlgDone || modeQuiet) return; if (!stakeWant()) { untoast(LATER); return; }
    if (window.Lounge && Lounge.here) { Counter.seat(); return; }      // 카운터에서 금액을 고르던 중이면 그 단추도 새 테이블 것으로
    if (G.waitNext) G.waitNext(); else toast(STAKES[G.opts.stake].sb + '/' + STAKES[G.opts.stake].bb + ' 테이블 · ' + LATER); return;
  }
  if (k === 'follow') { View.autoFollow = !!v; View.followMore = v === 2; if (!v) View.follow(null); }
  else if (k === 'speed') ff = false;
  else if (k === 'lean' && !v && View.leaning && !G.boardLook) View.lean(null);
};
G.requestRestart = () => {
  if (Net.on || Net.want) { toast('친구 테이블에서 나간 뒤에 가능'); return; }
  if (T.on && !T.ended && !asked) { quitTourney(true).then(ok => { if (ok) { asked = true; try { G.requestRestart(); } finally { asked = false; } } }); return; }
  restartAsked = true;
  if (window.Lounge && Lounge.here) { Lounge.leave(); return; }
  if (G.waitNext) G.waitNext(); else toast('새 게임 · ' + LATER);
};
G.names = (n, k) => { const t = stakeWant() ? G.opts.stake : tableNo(), draw = isTourney() && !T.on; return chairs(n, k).map(id => draw ? '' : plain() && people[id] ? people[id].name : CROWD[t][id]); };      // 다른 테이블을 골라 두었으면 그 테이블 사람들. 곧 시작할 토너먼트는 누가 앉을지 아직 모른다('')
G.run = run;
G.updateHUD = updateHUD;
G.toast = toast;
G.logLine = logLine;
G.layout = layout;
G.fmt = fmt;
G.lookBoard = lookBoard;
G.calcOdds = calcOdds;
G.setRaise = v => { if (turnCtx && turnCtx.raise) { endType(false); setRaise(v); } };
G.sizing = () => { const c = turnCtx && turnCtx.raise; return c ? { kind: c.kind, minTo: c.minTo, maxTo: c.maxTo, val: c.val, pot: c.pot, open: !!turnCtx.open, typing: c.typing, list: c.list.map(it => ({ key: it.key, label: it.label, to: it.to, ok: it.ok })) } : null; };
})();
