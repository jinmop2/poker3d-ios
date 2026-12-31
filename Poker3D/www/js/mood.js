/* mood.js — 사람 같은 순간: 이름표 곁의 작은 말풍선, 말에 맞춘 고갯짓, 블러프 자랑.  전역: Mood
 *
 *   설정 mood(사람들 반응)가 꺼져 있으면 아무 일도 하지 않는다. 듣는 것은 모두 소식통(P3D.on)이고, 다른 파일에 걸린 곳은 셋이다.
 *     game.js showdown()   Mood.brag(H, p)   모두 접게 하고 이긴 p 가 블러프였으면 가끔 패를 까 보인다 → tableHand 의 옵션 / null
 *     game.js              Game.crowded(x, y, w, h, p)   말풍선이 그 네모에 놓이면 카드·칩·글자를 얼마나 가리나(0 = 빈 데)
 *     actors.js            Actors.look(p, 볼 곳, ms, 쳐다볼 확률)   말하는 사람은 듣는 쪽을 보고, 남들은 말하는 사람을 본다
 *   Mood.say(p, kind, text[, { move, at }])   p 가 말한다. 말풍선을 띄우고 P3D.emit('speak', { p, kind, text }) 로 알린다(목소리는 voices.js)
 *     kind   nice 나이스 핸드 · good 굿 · wow 와 · sigh 하… · damn 아… · laugh 하하 · bluff 블러프였어요 · rebuy 리바이요 · thanks 감사합니다 · talk 그 밖(목소리 없음)
 *            글의 첫머리는 그 목소리가 하는 말과 같게 쓴다(듣는 말과 읽는 말이 어긋나지 않게)
 *   Mood.hush()                    떠 있는 말풍선과 하려던 말을 거둔다
 *   Mood.count                     지금까지 나온 순간을 센 것(점검용): { hands, lines, brag, nice, beat, loss, gripe, rebuy, talk … }
 *
 * 순간 하나는 말 한두 마디다. 보통 순간은 두 판에 한 번을 넘지 않고 같은 사람이 연달아 하지 않는다(블러프 자랑·리바이·내 오픈에 대한 반응만 예외).
 * 판의 흐름은 늦추지 않는다: 말은 모두 하던 일에 얹히고, 블러프 자랑만 2초쯤 머문다.
 * 친구 테이블의 사람은 말하지 않는다. 거기 앉은 컴퓨터 상대의 말은 모두의 화면에서 같게 판 번호로 뽑는다.
 */
(function () {
'use strict';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sum = a => a.reduce((x, y) => x + y, 0);
const LIFE = 1600, GAP = 8;                        // 말풍선이 떠 있는 시간(ms), 이름표와의 틈(px, 꼬리 자리)

/* ───────────── 할 말 ─────────────
 * [종류, 글]. 성격(tag 정석파 · station 콜링 스테이션 · lag 승부사 · nit 바위)마다 다르고, all 은 누구나 하는 말 */
const SAY = {
  brag: {
    lag: [['bluff', '블러프였어요, 하하'], ['laugh', '하하, 블러프였어요'], ['bluff', '블러프였어요. 다들 접네요']],
    tag: [['bluff', '블러프였어요'], ['bluff', '블러프였어요, 한 번쯤은요']],
    station: [['bluff', '블러프였어요. 떨려 죽는 줄'], ['laugh', '하하, 아무것도 없었어요']],
    nit: [['bluff', '블러프였어요. 저도 해요']] },
  bragHot: { all: [['bluff', '블러프였어요. 이제 좀 풀리네'], ['laugh', '하하, 이걸 다 접네']] },      // 욱한 사람
  taunt: { all: [['laugh', '하하, 콜하지 그랬어요'], ['talk', '다음엔 콜해 보세요'], ['laugh', '하하, 잘 접으셨어요']] },      // 방금 내가 접었다
  fooled: { lag: [['damn', '아… 콜할걸'], ['damn', '아… 이걸 당하네']], all: [['sigh', '하… 이걸 접었네'], ['wow', '와… 속았네'], ['damn', '아… 콜할걸']] },
  nice: {
    tag: [['nice', '나이스 핸드'], ['good', '굿']], station: [['nice', '나이스 핸드'], ['wow', '와, 좋은 패네']],
    lag: [['good', '굿'], ['nice', '나이스 핸드'], ['wow', '와, 세다']], nit: [['nice', '나이스 핸드'], ['good', '굿']] },
  niceMe: { all: [['nice', '나이스 핸드'], ['good', '굿, 잘 치시네요'], ['nice', '나이스 핸드']], station: [['wow', '와, 오늘 잘 맞으시네']], lag: [['good', '굿. 인정']] },
  cooler: { all: [['wow', '와… 쿨러네요'], ['wow', '와, 이건 못 접죠']] },
  thanks: { all: [['thanks', '감사합니다']], lag: [['thanks', '감사합니다, 하하']] },
  river: { lag: [['damn', '아… 리버 진짜'], ['damn', '아… 리버 뭐예요']], all: [['damn', '아… 리버'], ['sigh', '하… 그게 뜨네'], ['damn', '아… 리버 진짜']] },
  turn: { all: [['damn', '아… 턴 진짜'], ['sigh', '하… 이걸 지네']] },
  beat: { all: [['sigh', '하… 이걸 지네'], ['sigh', '하… 다 이겼는데']] },
  pity: { all: [['wow', '와… 이건 아깝네'], ['talk', '아깝네요'], ['wow', '와… 이게 뒤집히네']] },      // 내가 역전당했다
  lucky: { lag: [['laugh', '하하, 살았네']], all: [['talk', '운이 좋았네요'], ['laugh', '하하, 살았네요']] },
  loss: {
    lag: [['damn', '아… 진짜'], ['sigh', '하… 또 졌네']], station: [['sigh', '하… 못 접겠더라'], ['sigh', '하… 콜이 아니었네']],
    tag: [['sigh', '하… 잘 치셨어요'], ['sigh', '하… 졌네요']], nit: [['sigh', '하…'], ['sigh', '하… 이걸 지네']] },
  junk: { lag: [['damn', '아… 그걸 콜해요?'], ['damn', '아… 그걸로 들어와요?']], all: [['sigh', '하… 그걸 들고 오셨네'], ['damn', '아… 그게 맞네']] },      // 내가 시시한 패로 이겼다
  gripeFold: { lag: [['damn', '아… 카드 왜 이래'], ['talk', '에이, 또 이거야']], station: [['talk', '오늘 뭐가 안 되네'], ['talk', '에이, 또 접네']], tag: [['sigh', '하… 한 판 쉬자']], nit: [['sigh', '하… 오늘 안 되네']] },
  gripeCall: { lag: [['talk', '이건 못 접지']], all: [['talk', '가 봅시다']] },
  gripeRaise: { lag: [['talk', '이번엔 안 접어요'], ['talk', '다 들어와요']], all: [['talk', '이번엔 제가 먹을게요']] },
  rebuy: { all: [['rebuy', '리바이요']] },
  rebuy2: { all: [['rebuy', '리바이요, 저도요']] },
  gone: { lag: [['damn', '아… 여기까지네']], all: [['talk', '먼저 일어날게요'], ['talk', '수고하셨습니다']] },      // 토너먼트 탈락
  ask: { lag: [['talk', '블러프 같은데…'], ['talk', '뭐였어요?']], nit: [['talk', '이번엔 믿을게요']], all: [['talk', '뭐였어요?'], ['talk', '한번 보여 주세요']] },
  fold: { all: [['good', '굿 폴드']] },
  myBluff: { lag: [['damn', '아… 콜할걸']], all: [['wow', '와… 블러프였네'], ['laugh', '하하, 당했네요'], ['damn', '아… 콜할걸']] },
  myBluff2: { all: [['good', '굿 블러프'], ['laugh', '하하, 배짱 좋으시네'], ['talk', '그걸 보여 주시네']] },
  myHand: { all: [['nice', '나이스 핸드'], ['good', '굿. 접길 잘했네']] },
  slow: { lag: [['laugh', '하하, 고민되죠?']], all: [['talk', '천천히 하세요']] },
  /* 조용할 때의 잡담: 내 플레이 이야기 · 오늘 카드 이야기 */
  calls: { lag: [['laugh', '하하, 블러프를 못 하겠네']], all: [['talk', '콜 자주 하시네요'], ['talk', '잘 안 접으시네요']] },
  waits: { all: [['talk', '오래 기다리시네요'], ['talk', '카드가 안 들어오죠?'], ['talk', '많이 참으시네요']] },
  raises: { all: [['talk', '오늘 세게 나오시네요'], ['talk', '또 레이즈예요?']] },
  rich: { all: [['talk', '오늘 잘 되시네요'], ['talk', '칩 많이 따셨네요']] },
  dry: { all: [['talk', '오늘 카드 안 붙네요'], ['talk', '한 판을 못 먹네요'], ['talk', '카드 좀 잘 섞어 주세요'], ['talk', '오늘은 구경만 하네요']] },
  warm: { all: [['talk', '오늘 좀 되네요'], ['laugh', '하하, 오늘 잘 맞네']] },
  scary: { all: [['talk', '오늘 리버가 무섭네요']] },
  idle: { all: [['talk', '시간 잘 가네요'], ['talk', '다들 조용하시네'], ['talk', '딜러님, 좋은 카드 좀요'], ['talk', '오늘 분위기 좋네요'], ['talk', '이 맛에 치죠']] },
  echo: { all: [['talk', '저도요'], ['laugh', '하하, 저도요']] },
};
const used = [];                                   // 요즘 한 말: 같은 말을 되풀이하지 않는다(친구 테이블에서는 화면마다 들은 말이 달라 보지 않는다)
function pick(key, p) {
  const o = SAY[key], id = p.style && p.style.id, own = o[id] || [], L = own.length && (!o.all || roll() < 0.6) ? own : (o.all || []).length ? o.all : own, F = net() ? L : L.filter(l => !used.includes(l[1])), old = l => used.lastIndexOf(l[1]), l = F.length ? F[Math.floor(roll() * F.length) % F.length] : L.reduce((a, b) => old(b) < old(a) ? b : a);      // 다 했던 말이면 가장 오래된 것
  used.push(l[1]); if (used.length > 12) used.shift(); return l;
}

/* ───────────── 언제, 누가 ───────────── */
const on = () => !!(window.App && App.settings.mood), net = () => !!(window.Net && Net.on);
const here = () => on() && !Lounge.here && !Game.quitting() && P3D.speed >= 0.05;      // 포커 자리에 앉아 치고 있다
const seen = () => !document.body.dataset.sheet && !(window.Squeeze && Squeeze.active) && !document.body.classList.contains('away');      // 말풍선이 보일 화면인가(설정·창·쪼기·어두운 화면이 아니다)
let sure = false, seed = 1;                        // sure = 시험: 나올 수 있는 순간은 다 나온다
const roll = () => { if (!net()) return Math.random(); seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 1 >>> 0; return seed / 4294967296; };
const luck = k => k > 0 && (sure || roll() < k);
const deal = salt => { if (net()) seed = Math.imul(Game.handNo + 1, 2654435761) + salt * 40503 >>> 0; };      // 친구 테이블: 어느 화면에서나 같은 사람이 같은 말을 한다
const no = p => net() ? (p.seat + P3D.place) % P3D.seats.length : p.seat;
const folk = p => p.isHuman || p.net === 'peer';      // 사람(나와 친구)
const talks = p => !!p && !p.isHuman && !!p.tag && !p.left && p.net !== 'peer' && p.net !== 'none';
const crew = () => Game.players.filter(p => talks(p) && !(p.out && !p.inHand)).sort((a, b) => no(a) - no(b));
const WORD = { tag: 1, station: 1.3, lag: 1, nit: 0.7 };      // 말수
function choose(L, w) {
  const M = L.filter(p => !again(p)), W = M.map(p => (WORD[p.style.id] || 1) * (w ? w(p) : 1)); let r = roll() * sum(W);
  if (!(sum(W) > 0)) return null;
  for (let i = 0; i < M.length; i++) if ((r -= W[i]) < 0) return M[i]; return M[M.length - 1];
}
let lastNo = -9, lastBy = null, talkNo = -9, bragNo = -9, bragBy = null, slowNo = -20, scareNo = -99;
const count = { hands: 0, lines: 0 };
const lately = [];                                 // 요즘 순간이 있었던 판들
const free = gap => sure || Game.handNo - lastNo >= gap && lately.filter(n => Game.handNo - n < 5).length < 2;      // 보통 순간은 다섯 판에 두 번까지
const again = p => p === lastBy && Game.handNo - lastNo < 6;                   // 바로 앞에 말한 사람이다
function claim(what, p) { if (lately[lately.length - 1] !== Game.handNo) { lately.push(Game.handNo); if (lately.length > 6) lately.shift(); } lastNo = Game.handNo; lastBy = p; count[what] = (count[what] || 0) + 1; }

/* 하려는 말은 줄을 세워 제때 한다. 화면이 가려져 있으면 잠깐 기다렸다가, 그래도 안 되면 그만둔다 */
const queue = []; let clock = 0, real = 0;         // clock = 판의 빠르기에 맞춘 시계(언제 말할까), real = 진짜 시계(말풍선은 빨리 넘겨도 읽을 만큼 떠 있다)
const later = (ms, fn) => { queue.push({ t: clock + ms, fn }); wake(); };
const speak = (ms, p, key, o) => { const l = pick(key, p); later(ms, () => say(p, l[0], l[1], o)); };
const eyeOf = p => p ? P3D.seats[p.seat].eye : null;

/* 말에 맞춘 고갯짓: 팔은 쓰지 않는다(사람마다 하던 손짓은 그대로 간다) */
const MOVE = { nice: 'nod', good: 'nod', thanks: 'nod', laugh: 'win', bluff: 'win', damn: 'shake' };
function say(p, kind, text, o) {
  if (!here() || !talks(p)) return false;
  o = o || {}; show(p, text); count.lines++;
  P3D.emit('speak', { p, kind, text });
  const f = p.figure, m = o.move === undefined ? MOVE[kind] : o.move;
  if (f && m && !p.out && P3D.speed >= 0.3 && !/think|peek|bust/.test(f.state.emote)) f.emote(m, m === 'win' ? { ms: 1900 } : undefined);
  if (window.Actors && Actors.look) Actors.look(p, o.at ? eyeOf(o.at) : null, 1500, 0.45);
  return true;
}

/* ───────────── 블러프였나 ─────────────
 * 쓰레기 = 제 카드로 만든 것이 없다(하이카드, 바닥에 깔린 페어뿐), 또는 바닥에 그보다 높은 카드가 셋은 되는 낮은 페어. 프리플랍이면 시작 패의 아래쪽 절반.
 * 아직 뜰 카드가 있을 때의 좋은 드로우와 바닥보다 높은 에이스·킹 두 장은 쓰레기가 아니다: 에이스 킹을 까 보이며 블러프였다고 하면 이상하다 */
function live(c, b) {
  const a = c[0] % 13, d = c[1] % 13, r = b.map(x => x % 13), all = c.concat(b); if (Math.min(a, d) > Math.max(...r) && Math.max(a, d) >= 11) return true;
  if (c.some(x => all.filter(y => (y / 13 | 0) === (x / 13 | 0)).length >= 4)) return true;                 // 플러시 드로우
  for (let i = 0; i < 9; i++) if ([a, d].some(x => x >= i && x < i + 4) && [0, 1, 2, 3].every(k => a === i + k || d === i + k || r.includes(i + k))) return true;      // 양쪽이 열린 스트레이트 드로우
  return false;
}
function trash(c, b) {
  if (b.length < 3) return Engine.prePct(c[0], c[1]) > 0.5;
  if (b.length < 5 && live(c, b)) return false;
  const s = Engine.evalHand(c.concat(b)), k = Engine.category(s), r = b.map(x => x % 13), a = c[0] % 13, d = c[1] % 13;
  if (k > 2) return b.length > 4 && Engine.evalHand(b) === s;                 // 바닥이 다 만들어 준 패
  if (a !== d && !r.includes(a) && !r.includes(d)) return true;
  const top = a === d ? a : Math.max(r.includes(a) ? a : -1, r.includes(d) ? d : -1);
  return k === 1 && new Set(r.filter(x => x > top)).size >= Math.min(3, b.length - 1);
}
/* p 가 크게 걸어 남은 사람을 모두 접게 했나(프리플랍 스틸도) → { a 마지막 베팅, out 그 베팅에 접은 좌석들 } / null */
function shove(H, p) {
  const L = H.history; let i = L.length - 1; const out = [];
  for (; i >= 0 && L[i].type === 'fold'; i--) out.push(L[i].seat);
  const a = L[i]; if (!a || a.seat !== p.seat || a.type !== 'raise' || !out.length || !(a.allIn || a.frac >= 0.4)) return null;
  return { a, out };
}
const BRAG = { lag: 0.35, tag: 0.14, station: 0.14, nit: 0.07 };
let show4 = null;                                  // 이번 판의 자랑: { p, out }
function brag(H, p) {
  show4 = null; if (!here() || net() || !talks(p) || !p.cards || p.cards.length < 2) return null;
  const s = shove(H, p); if (!s || !trash(p.cards, H.board)) return null;
  const mine = H.history.filter(h => h.seat === 0), dry = Game.handNo - bragNo; if (!sure && dry < 4) return null;
  /* 내가 접은 판이면 더 자주(방금 이 베팅에 접었으면 가장 자주), 플랍까지의 블러프는 덜, 오래 없었으면 점점 더: 쓰레기로 다 접게 하는 판 자체가 60판에 서너 번뿐이다 */
  let k = (BRAG[p.style.id] || 0.12) * (s.a.street >= 2 ? 1 : 0.6) * (s.out.includes(0) ? 1.9 : mine.some(h => h.type === 'call' || h.type === 'raise') ? 1.4 : 1);
  k *= (p.tilt >= 0.5 ? 1.5 : 1) * (1 + Math.min(4, dry / 12)) * (p === bragBy ? 0.6 : 1);
  if (!luck(Math.min(k, 0.9))) return null;
  bragNo = Game.handNo; bragBy = p; claim('brag', p); show4 = { p, out: s.out };
  return { tense: false, style: p.style.id === 'lag' ? 'slam' : 'toss' };
}
function bragged() {
  const { p, out } = show4, mine = out.includes(0), fools = out.map(i => Game.players[i]).filter(q => talks(q) && !q.out); show4 = null;
  speak(60, p, p.tilt >= 0.5 && roll() < 0.6 ? 'bragHot' : 'brag', { at: mine ? Game.players[0] : fools[0] || null });
  if (mine && p.style.id === 'lag' && luck(0.6)) speak(1500, p, 'taunt', { move: null, at: Game.players[0] });
  else if (fools.length && luck(0.6)) speak(1150, choose(fools) || fools[0], 'fooled', { at: p });
}

/* ───────────── 판마다 ───────────── */
let last = null, beatNo = -1, niceNo = -1, wasOdds = null, thinkAt = 0;
const peak = {}, hot = new Map(), dryN = new Map();      // peak = 런아웃에서 승률이 75% 를 넘겼던 좌석 → 그때의 바닥 장수, hot = 욱한 사람과 그 판, dryN = 못 이긴 지 몇 판째(음수 = 잇따라 이긴 판)
const topics = [];                                  // 요즘 잡담거리: 같은 이야기를 잇따라 꺼내지 않는다
const mineLog = [];                                // 내 지난 판들: { call 콜 수, raise 레이즈 수, fold 프리플랍에 접었나 }

P3D.on('hand', () => {
  if (Game.handNo <= lastNo) forget();             // 새 게임: 판 번호가 처음으로 돌아갔다
  wasOdds = last = show4 = null; for (const k in peak) delete peak[k];
  if (on()) count.hands++;
  wake();
});
function forget() { lately.length = 0; lastNo = talkNo = bragNo = -9; slowNo = -20; scareNo = -99; lastBy = bragBy = null; beatNo = niceNo = -1; hot.clear(); dryN.clear(); mineLog.length = topics.length = 0; }
P3D.on('table', () => { forget(); hush(); });
P3D.on('set', ({ k, v }) => { if (k === 'mood' && !v) hush(); });

/* 올인 런아웃의 승률이 바뀔 때마다: 75% 를 넘겼던 사람을 적어 두고, 리버까지 깔려 졌으면 그 카드가 펼쳐진 바로 그때 탄식한다 */
function odds(od) {
  const H = Game.hand, n = H.board.length, L = H.live();
  if (n < 5) { for (const p of L) if (od.pct[p.seat] >= 75) peak[p.seat] = n; return; }
  if (!here()) return;
  const lost = L.filter(p => peak[p.seat] !== undefined && od.pct[p.seat] === 0 && !od.side[p.seat]); if (!lost.length) return;
  deal(1); const p = lost[0], won = L.find(q => od.pct[q.seat] > 50) || null, key = peak[p.seat] === 4 ? 'river' : peak[p.seat] === 3 ? 'turn' : 'beat';
  scareNo = key === 'river' ? Game.handNo : scareNo;
  if (folk(p)) {
    const by = luck(0.75) && choose(crew().filter(q => q !== won)); if (by) { beatNo = Game.handNo; claim('beat', by); speak(900, by, 'pity', { at: p, move: null }); }
    else if (talks(won) && luck(0.7)) { beatNo = Game.handNo; claim('beat', won); speak(1000, won, 'lucky', { at: p }); }
  } else if (talks(p) && luck(0.85)) {
    beatNo = Game.handNo; claim('beat', p); speak(480, p, key, { move: null, at: won });      // 움찔하는 몸짓은 Actors 가 카드를 보고 스스로 한다
    if (talks(won) && luck(0.35)) speak(1900, won, 'lucky', { at: p });
  }
}

/* 패를 견주어 승자가 갈렸다(칩을 밀어 주기 전): 좋은 패면 누군가 "나이스 핸드" */
P3D.on('win', ({ H, res, winners }) => {
  last = res; if (!here() || !res.contested || beatNo === Game.handNo || !free(1)) return;
  const w = winners[0], sc = res.scores.find(s => s.seat === w.seat); if (!sc) return;
  deal(2); const cat = Engine.category(sc.score), pot = sum(res.pots.map(p => p.amount)), BB = Game.BB, me = Game.players[0];
  const beaten = res.scores.filter(s => !winners.some(q => q.seat === s.seat)), cooler = cat >= 3 && pot >= 40 * BB && beaten.some(s => Engine.category(s.score) >= 3);
  let k = cat >= 6 ? 0.95 : cooler ? 0.85 : cat >= 3 ? 0.8 : cat === 2 && pot >= 10 * BB ? 0.55 : pot >= 24 * BB ? 0.4 : 0;
  k *= folk(w) ? 1.3 : net() || me.inHand && !me.folded ? 1 : 0.8;
  if (winners.length > 1 || !luck(k)) return;
  const sore = p => p.inHand && !p.folded && !p.won ? H.startChips[p.seat] - p.chips >= 15 * BB ? 0.15 : 1.6 : 1;      // 크게 잃은 사람은 좀처럼 하지 않는다
  const by = choose(crew().filter(p => !winners.includes(p)), p => sore(p) * (p.tilt >= 0.5 ? 0.2 : 1)); if (!by) return;
  niceNo = Game.handNo; claim('nice', by);
  const big = cat >= 6 && luck(cat > 7 ? 1 : 0.5);
  if (big) later(1200, () => say(by, 'wow', '와… ' + sc.name, { at: w })); else speak(1200, by, cooler && luck(0.7) ? 'cooler' : folk(w) && luck(0.6) ? 'niceMe' : 'nice', { at: w });
  if (talks(w) && luck(0.5)) speak(2250, w, 'thanks', { at: by });
});

P3D.on('over', ({ H, res, winners }) => {
  if (!on()) return;
  learn(H, winners); if (!here()) return;
  const BB = Game.BB, me = Game.players[0], w = winners[0], pot = sum(res.pots.map(p => p.amount)), N = Game.handNo;
  deal(3);
  for (const p of crew()) if (p.tilt >= 0.5 && H.startChips[p.seat] - p.chips >= 12 * BB) hot.set(p, N);      // 다음 판에서 투덜거린다
  if (bragNo === N || !w) return;
  if (res.contested) {
    const lost = crew().filter(p => p.inHand && !p.folded && !p.won && !(beatNo === N && p === lastBy)).map(p => ({ p, d: H.startChips[p.seat] - p.chips })).filter(x => x.d >= 15 * BB || x.d >= 10 * BB && x.d > 0.4 * H.startChips[x.p.seat]).sort((a, b) => b.d - a.d)[0];
    if (!lost || beatNo === N || niceNo !== N && !free(1) || again(lost.p)) return;
    const p = lost.p, junk = w.isHuman && !net() && !me.mucked && Engine.prePct(me.cards[0], me.cards[1]) > 0.42 && winners.length === 1;
    if (!luck((p.style.id === 'lag' ? 0.85 : 0.65) * (niceNo === N ? 0.5 : 1))) return;
    claim('loss', p); speak(640, p, junk && luck(0.75) ? 'junk' : 'loss', { move: null, at: junk ? me : null });      // 고개 떨구기와 테이블 치기는 Actors.react 가 한다: 주먹이 닿을 즈음 말이 나온다
    return;
  }
  const s = shove(H, w);
  if (talks(w) && !net() && s && s.a.street >= 2 && s.out.includes(0) && pot >= 10 * BB && free(1) && !again(w) && luck({ lag: 0.3, tag: 0.1, station: 0.08, nit: 0.05 }[w.style.id])) { claim('fold', w); speak(500, w, 'fold', { at: me }); return; }
  if (!w.isHuman && pot <= 12 * BB && N - talkNo >= (sure ? 1 : 7) && free(2) && !net() && luck(0.3)) chat(N);
});
/* 다 잃었다: 캐시는 리바이, 토너먼트는 탈락 */
let busts = -1;
P3D.on('bust', ({ p }) => {
  if (!here() || !talks(p)) return; const two = busts === Game.handNo; busts = Game.handNo; deal(4 + no(p));
  if (Game.tourney.on ? !luck(0.6) : !luck(0.92)) return;
  const said = lastNo === Game.handNo && lastBy === p; claim(Game.tourney.on ? 'gone' : 'rebuy', p);
  speak((said ? 2300 : 1300) + (two ? 900 : 0), p, Game.tourney.on ? 'gone' : two ? 'rebuy2' : 'rebuy', { move: null });
});
/* 이번 판을 기억해 둔다 */
function learn(H, winners) {
  for (const p of crew()) if (p.inHand) dryN.set(p, winners.includes(p) ? Math.min(0, dryN.get(p) || 0) - 1 : Math.max(0, dryN.get(p) || 0) + 1);
  const me = Game.players[0]; if (!me.inHand || Game.auto) return;
  const L = H.history.filter(h => h.seat === 0);
  mineLog.push({ call: L.filter(h => h.type === 'call').length, raise: L.filter(h => h.type === 'raise').length, fold: L.some(h => !h.street && h.type === 'fold') }); if (mineLog.length > 12) mineLog.shift();
}
/* 조용한 판 뒤의 잡담 한마디 */
function chat(N) {
  const me = Game.players[0], M = mineLog, T = [], n = M.length, part = f => M.filter(f).length / Math.max(1, n); let row = 0; while (row < n && M[n - 1 - row].fold) row++;
  if (row >= 6) T.push(['waits', 4]);
  if (n >= 8 && part(m => m.call) >= 0.5) T.push(['calls', 4]);
  if (n >= 8 && part(m => m.raise) >= 0.5) T.push(['raises', 4]);
  if (me.chips >= 170 * Game.BB && !Game.tourney.on) T.push(['rich', 2]);
  if (N - scareNo <= 6) T.push(['scary', 4]);
  const L = crew().filter(p => !again(p)), dry = L.filter(p => (dryN.get(p) || 0) >= Game.players.length * 1.4), warm = L.filter(p => (dryN.get(p) || 0) <= -2);
  if (dry.length) T.push(['dry', 3]); if (warm.length) T.push(['warm', 2]);
  for (let i = T.length - 1; i >= 0; i--) if (topics.includes(T[i][0])) T.splice(i, 1);
  T.push(['idle', 1]);
  let r = roll() * sum(T.map(t => t[1])), key = 'idle'; for (const [k, v] of T) if ((r -= v) < 0) { key = k; break; }
  const by = choose(key === 'dry' ? dry : key === 'warm' ? warm : L); if (!by) return;
  topics.push(key); if (topics.length > 2) topics.shift();
  const mine = /waits|calls|raises|rich/.test(key); talkNo = N; claim('talk', by); count['talk_' + key] = (count['talk_' + key] || 0) + 1;
  speak(900, by, key, { at: mine ? me : null });
  if (key === 'dry' && luck(0.35)) { const q = choose(L.filter(p => p !== by)); if (q) speak(2100, q, 'echo', { at: by }); }
}

P3D.on('act', ({ p, r, pot, street }) => {
  if (!here()) return; const H = Game.hand, me = Game.players[0], N = Game.handNo;
  /* 욱한 사람이 다음 판 첫 행동에 투덜거린다 */
  if (talks(p) && hot.has(p) && r.type !== 'check') {
    const from = hot.get(p); if (N > from) hot.delete(p);
    if (N === from + 1 && p.tilt >= 0.4 && lastNo < N) { deal(20 + no(p)); if (luck(0.7)) { claim('gripe', p); speak(r.type === 'fold' ? 250 : 450, p, r.type === 'fold' ? 'gripeFold' : r.type === 'call' ? 'gripeCall' : 'gripeRaise', { move: null }); return; } }
  }
  /* 내가 크게 걸어 마지막 사람까지 접었다: "뭐였어요?" */
  const L = H.live(); if (net() || r.type !== 'fold' || !talks(p) || L.length !== 1 || L[0] !== me || Game.auto || App.settings.aMuck || !street || pot < 8 * Game.BB || !free(1) || again(p)) return;
  if (shove(H, me) && luck(0.35)) { claim('ask', p); speak(700, p, 'ask', { at: me }); }
});

/* 패를 깠다: 블러프를 자랑하는 사람이면 웃으며 한마디, 이긴 내가 안 보여 줘도 되는 패를 보여 줬으면 접은 사람들이 한마디 */
P3D.on('show', ({ p }) => {
  if (!here()) return;
  if (show4 && show4.p === p) { bragged(); return; }
  if (!p.isHuman || !last || last.contested || net()) return;
  const H = Game.hand, out = H.history.filter(h => h.type === 'fold').map(h => Game.players[h.seat]).filter(q => talks(q) && !q.out), b = H.board, bad = trash(p.cards, b); if (!out.length) return;
  const good = b.length < 3 ? Engine.prePct(p.cards[0], p.cards[1]) < 0.06 : Engine.category(Engine.evalHand(p.cards.concat(b))) >= 2, big = !!shove(H, p);
  if (!(bad && big ? luck(0.9) : good ? luck(0.55) : false)) return;
  const by = big && luck(0.7) ? out[out.length - 1] : choose(out) || out[0]; claim('shown', by);
  speak(350, by, bad ? 'myBluff' : 'myHand', { at: p });
  if (bad && out.length > 1 && luck(0.4)) speak(1500, out.find(q => q !== by), 'myBluff2', { at: p });
});

/* 내 차례가 길어지면 한 번만 */
P3D.on('myturn', d => { thinkAt = d.on ? performance.now() : 0; if (d.on) wake(); });
function slow(now) {
  if (now - thinkAt < 26000) return; thinkAt = 0;
  if (!here() || !seen() || net() || Game.auto || Game.handNo - slowNo < 15 || !free(1) || !luck(0.6)) return;
  const by = choose(crew().filter(p => !p.folded)) || choose(crew()); if (by) { slowNo = Game.handNo; claim('slow', by); speak(0, by, 'slow', { at: Game.players[0] }); }
}

/* ───────────── 말풍선 ─────────────
 * 이름표 곁에 붙어 함께 움직인다: 가장자리 이름표는 안쪽 옆, 머리 위 이름표는 그 위, 가슴께 이름표는 얼굴을 비켜 옆. 카드·칩·글자를 덮게 되면 위아래로 비키고,
 * 그래도 자리가 없거나 이름표가 숨어 있으면 가까운 빈 데에 이름을 달고 뜬다. 자리는 뜰 때와 0.16초마다만 다시 재고, 화면은 좌표가 바뀔 때만 건드린다 */
const pool = []; let ready = false, sayEl = null;
function build() {
  if (pool.length) return;
  const st = document.createElement('style');
  st.textContent = '.quip{position:absolute;left:0;top:0;z-index:2;will-change:transform;transition:opacity .16s}.quip.bye,body.sqz-on .quip{opacity:0}'
    + '.quip div{position:relative;padding:4px 9px;border-radius:9px;background:var(--ivory);color:#16130f;font:600 12.5px/1.35 var(--body);white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.42)}'
    + '.quip.pop div{animation:quip .17s ease-out}@keyframes quip{from{opacity:0;transform:scale(.8)}}body.reduced .quip.pop div{animation:none}'
    + '.quip i{font-style:normal;font-weight:500;font-size:11px;color:#75644f;margin-right:5px}.quip:not(.far) i{display:none}'
    + '.quip div::after{content:"";position:absolute;border:5px solid transparent}.quip.far div::after{display:none}'
    + '.quip.on-l div{transform-origin:0 50%}.quip.on-l div::after{right:100%;top:var(--t);margin-top:-5px;border-right-color:var(--ivory);border-left:0}'
    + '.quip.on-r div{transform-origin:100% 50%}.quip.on-r div::after{left:100%;top:var(--t);margin-top:-5px;border-left-color:var(--ivory);border-right:0}'
    + '.quip.on-t div{transform-origin:50% 0}.quip.on-t div::after{bottom:100%;left:var(--t);margin-left:-5px;border-bottom-color:var(--ivory);border-top:0}'
    + '.quip.on-b div{transform-origin:50% 100%}.quip.on-b div::after{top:100%;left:var(--t);margin-left:-5px;border-top-color:var(--ivory);border-bottom:0}';
  document.head.appendChild(st);
  for (let i = 0; i < 2; i++) {
    const el = document.createElement('div'), box = document.createElement('div'), who = document.createElement('i'), tx = document.createElement('span'); el.className = 'quip'; el.hidden = true; box.append(who, tx); el.appendChild(box); document.getElementById('labels').appendChild(el);
    pool.push({ el, who, tx, p: null, end: 0, bye: 0, w: 0, h: 0, wn: 0, tail: '', t: 0, far: false, stuck: true, ox: 0, oy: 0, gx: 0, gy: 0, x: NaN, y: NaN, tw: 0, th: 0, dock: 0, chk: 0 });
  }
}
function show(p, text) {
  build();
  const b = pool.find(b => b.p === p) || pool.find(b => !b.p) || (pool[0].end <= pool[1].end ? pool[0] : pool[1]), el = b.el;
  b.p = p; b.who.textContent = p.name; b.tx.textContent = text; b.bye = 0; b.x = b.y = NaN; b.gx = b.gy = 0;
  el.hidden = false; el.className = 'quip far'; b.wn = el.offsetWidth; el.className = 'quip'; b.w = el.offsetWidth; b.h = el.offsetHeight; b.tail = ''; b.far = false;
  b.end = real + (LIFE + Math.max(0, text.length - 9) * 45) * clamp(P3D.speed, 0.7, 1); b.fresh = true; wake();
}
function drop(b) { b.p = null; b.el.hidden = true; }
function hush() { queue.length = 0; for (const b of pool) drop(b); }
P3D.on('voiced', ({ p, ms, lag, env }) => { const b = pool.find(b => b.p === p); if (b) b.end = Math.max(b.end, real + ms + 200); if (p.figure && p.figure.talk) p.figure.talk(env, lag); });      // 소리 내어 하는 말이 끝날 때까지는 떠 있는다(voices.js)

const hasTag = p => !!p.tag && !p.tag.hidden && p.tagF > 0.5 && p.drawX !== undefined;
/* (x, y) 에 놓으면 무엇을 얼마나 가리나. 이름표·카드·칩·금액은 game.js 가 알고, 딜러의 말과 다른 말풍선은 여기서 잰다 */
function cost(b, x, y, w) {
  const h = b.h, p = b.p; if (x < 5 || x + w > innerWidth - 5) return 1e6;
  let c = Game.crowded(x, y, w, h, p); const hit = (l, t, r, d, m) => x < r + m && l - m < x + w && y < d + m && t - m < y + h;
  if (dealer.on) c += hit(dealer.l, dealer.t, dealer.r, dealer.b, 4) ? 500 : hit(dealer.l, dealer.t, dealer.r, dealer.b, 14) ? 16 : 0;      // 딜러의 말은 몸을 따라 움직인다: 조금 떨어져 뜬다
  for (const q of pool) if (q !== b && q.p && !q.fresh && hit(q.x, q.y, q.x + (q.far ? q.wn : q.w), q.y + q.h, 4)) c += 500;
  if (hasTag(p) && hit(p.drawX, p.drawY, p.drawX + p.tagW, p.drawY + p.tagH, 1)) c += 400;
  const tb = Game.toastBox; if (tb && hit(tb.l, tb.t, tb.r, tb.b, 3)) c += 400;
  return c;
}
const dealer = { on: false, l: 0, t: 0, r: 0, b: 0 };
function hearDealer() {
  if (!sayEl) sayEl = document.querySelector('#labels > .say'); dealer.on = !!sayEl && !sayEl.hidden; if (!dealer.on) return;
  const r = sayEl.getBoundingClientRect(); dealer.l = r.left; dealer.t = r.top; dealer.r = r.right; dealer.b = r.bottom;
}
const best = { x: 0, y: 0, c: 0, tail: '' }, v0 = { x: 0, y: 0, visible: false };
/* 얼굴들이 화면에서 차지하는 네모: 말하는 사람이 웃고 탄식하는 얼굴과 딜러의 얼굴은 덮지 않는다(자리를 고를 때만 잰다) */
const faces = [], upright = new THREE.Vector3(); let faceN = 0;
function seeFace(h, f) {
  const v = View.project(h, v0); if (!v.visible) return;
  const c = P3D.camera, k = innerHeight / (2 * Math.tan(c.fov * Math.PI / 360)) / c.position.distanceTo(h), o = faces[faceN] || (faces[faceN] = { l: 0, t: 0, r: 0, b: 0, f: null }); faceN++;
  o.l = v.x - 0.085 * k; o.r = v.x + 0.085 * k; o.t = v.y - 0.09 * k; o.b = v.y + 0.135 * k; o.f = f;      // 두 눈 사이에서 이마와 턱까지, 고개를 끄덕일 만큼 넉넉히
}
function seeFaces() {
  faceN = 0; if (Dealer.figure) { seeFace(Dealer.figure.headPos(), null); seeFace(upright.set(0, 1.26, P3D.spots.dealerBody.z + 0.06), null); }      // 딜러는 자주 숙인다: 바로 앉은 얼굴 자리도 비워 둔다
  for (const p of Game.players) if (p.figure && !p.isHuman && !p.left) seeFace(p.figure.headPos(), p.figure);
}
function onFaces(b, x, y, w) { let c = 0; for (let i = 0; i < faceN; i++) { const o = faces[i]; if (x < o.r && o.l < x + w && y < o.b && o.t < y + b.h) c += o.f === b.p.figure ? 70 : 50; } return c; }
function tryAt(b, x, y, w, c, tail) { if (c >= best.c) return; c += onFaces(b, x, y, w); if (c >= best.c) return; c += cost(b, x, y, w); if (c < best.c) { best.c = c; best.x = x; best.y = y; best.tail = tail; } }
/* 자리를 고른다 → b 에 적는다. 이름표가 있으면 이름표에서 잰 거리(ox, oy), 없으면 화면 좌표 그대로 */
function place(b) {
  const p = b.p, W = innerWidth, tagged = hasTag(p); best.c = 1e5; best.tail = ''; seeFaces();
  let ax, ay, near = false;                        // (ax, ay) = 떨어져 뜰 때 가장 있고 싶은 자리의 가운데
  if (tagged) {
    const X = p.drawX, Y = p.drawY, tw = p.tagW, th = p.tagH, d = p.dock, w = b.w, h = b.h, m = th / 2 + h / 2 - 11; ax = X + tw / 2; ay = Y + th / 2;
    for (const s of d ? [-d] : [1, -1]) for (let k = 0; k <= m; k += 6) for (const u of k ? [-k, k] : [0]) tryAt(b, s > 0 ? X + tw + GAP : X - GAP - w, Y + (th - h) / 2 + u, w, (d ? 0 : 12) + k * 0.7, s > 0 ? 'l' : 'r');
    const lean = d < 0 ? 0 : d > 0 ? tw - w : (tw - w) / 2, far = Math.max(24, tw - 26);
    for (let k = 0; k <= far; k += 8) for (const u of d ? [-d * k] : k ? [-k, k] : [0]) {
      tryAt(b, X + lean + u, Y - GAP - h, w, (d ? 20 : 0) + k * 0.4, 'b'); tryAt(b, X + lean + u, Y + th + GAP, w, (d ? 22 : p.lowTag ? 30 : 60) + k * 0.4, 't');
    }
    near = best.c < 90;
  } else {
    const q = p.figure ? View.project(p.figure.labelPos(), v0) : null, side = p.dock || (q && View.angle(p.figure.labelPos()) < 0 ? -1 : 1);
    if (q && q.visible && q.x > 12 && q.x < W - 12) { ax = q.x; ay = q.y - 20; } else { ax = side < 0 ? 9 + b.wn / 2 : W - 9 - b.wn / 2; ay = (p.homeY || innerHeight * 0.3) + 16; }
  }
  if (!near) {                                     // 가까운 빈 데를 찾아 이름을 달고 뜬다
    const w = b.wn, h = b.h, x0 = clamp(ax - w / 2, 6, W - 6 - w), y0 = ay - h / 2; best.c = 1e5; best.tail = '';
    for (let r = 0; r * 9 < best.c && r < 26; r++) for (const v of r ? [-r, r] : [0]) for (let k = 0; k * 6 + r * 9 < best.c && k < 12; k++) for (const u of k ? [-k, k] : [0]) tryAt(b, clamp(x0 + u * 14, 6, W - 6 - w), y0 + v * 10, w, r * 9 + k * 6, '');
  }
  b.far = !best.tail; b.stuck = tagged; b.cost = best.c; b.ox = tagged ? best.x - p.drawX : best.x; b.oy = tagged ? best.y - p.drawY : best.y;
  b.tw = p.tagW; b.th = p.tagH; b.dock = p.dock;
  if (!b.far) b.t = Math.round(best.tail === 'l' || best.tail === 'r' ? clamp(ay - best.y, 9, b.h - 9) : clamp(ax - best.x, 13, b.w - 13));
}
function dress(b) {                                // 꼬리와 이름
  const c = 'quip' + (b.far ? ' far' : ' on-' + best.tail) + (b.fresh ? ' pop' : ''); if (b.tail !== c) { b.tail = c; b.el.className = c; }
  if (!b.far && b.tt !== b.t) { b.tt = b.t; b.el.style.setProperty('--t', b.t + 'px'); }
}
function draw(b, dt) {
  const p = b.p; if (real > b.end) { if (!b.bye) { b.bye = real; b.el.classList.add('bye'); } else if (real - b.bye > 170) drop(b); if (!b.p) return; }
  if (!talks(p)) return drop(b);
  if (!b.bye) {
    const tagged = hasTag(p), moved = tagged && (b.tw !== p.tagW || b.th !== p.tagH || b.dock !== p.dock);
    if (b.fresh || moved || real > b.chk) {
      const x = b.x, y = b.y; b.chk = real + 160; hearDealer();
      if (b.fresh || moved || tagged !== b.stuck || cost(b, x, y, b.far ? b.wn : b.w) > Math.max(60, b.cost + 40)) {
        const jump = b.fresh || moved; place(b); dress(b); b.fresh = false;      // 이름표가 커지거나 줄면 그 자리에서 함께 바뀌고, 비켜야 할 때는 미끄러져 간다
        b.gx = jump ? 0 : x - (b.stuck ? p.drawX + b.ox : b.ox); b.gy = jump ? 0 : y - (b.stuck ? p.drawY + b.oy : b.oy);
      }
    }
  }
  const k = P3D.reduced ? 0 : Math.exp(-dt / 70); b.gx = Math.abs(b.gx) < 0.5 ? 0 : b.gx * k; b.gy = Math.abs(b.gy) < 0.5 ? 0 : b.gy * k;
  const on = b.stuck && p.drawX !== undefined, x = Math.round((on ? p.drawX : 0) + b.ox + b.gx), y = Math.round((on ? p.drawY : 0) + b.oy + b.gy);
  if (x !== b.x || y !== b.y) { b.x = x; b.y = y; b.el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
}

/* game.js 의 프레임(이름표 자리)보다 뒤에 돌도록 첫 판이 시작될 때 건다. 할 일이 없으면 바로 돌아간다 */
function wake() { if (ready || !window.Game || !Game.players.length) return; ready = true; build(); P3D.onFrame(frame); }
function frame(dt, now) {
  const od = Game.runout ? Game.odds : null; if (od && od !== wasOdds) { wasOdds = od; if (on()) odds(od); }
  if (thinkAt) slow(now);
  if (!queue.length && !pool[0].p && !pool[1].p) return;
  if (!here()) return hush();
  clock += dt / clamp(P3D.speed, 0.15, 1); real += dt;
  const open = seen();
  for (let i = 0; i < queue.length; i++) { const e = queue[i]; if (clock < e.t || !open && clock - e.t < 2200) continue; queue.splice(i--, 1); if (open) e.fn(); }
  for (const b of pool) if (b.p) draw(b, dt);
}

window.Mood = { say, brag, hush, count, _dbg: { trash, shove, pool, queue, SAY, get sure() { return sure; }, set sure(v) { sure = v; }, get last() { return [lastNo, lastBy && lastBy.name]; }, chat: () => chat(Game.handNo), forget } };
})();
