/* lounge.js — 포커 자리에서 일어나 방 안의 다른 게임으로 옮겨 다니기.  전역: Lounge
 *
 *   Lounge.add(st)          게임(자리) 하나를 꽂는다. st 는 아래 꼴
 *   Lounge.init()           메뉴와 함께 쓰는 조작부를 만든다(main.js 가 게임들의 init 뒤에 한 번)
 *   Lounge.request(id)      그 게임으로 가기('holdem' = 포커로 돌아가기). 포커 판 도중이면 두 번 불러야 폴드하고 일어나고, 올인했으면 결과가 나온 뒤 일어난다
 *   Lounge.wanted           포커에서 일어나기로 해 둔 자리의 id — game.js 의 run() 이 판 사이에 보고 visit() 을 부른다
 *   Lounge.visit()          걸어가 놀고 포커 자리로 돌아올 때까지. Promise
 *   Lounge.leave(id)        지금 판이 끝나는 대로 일어난다(id 를 주면 포커를 거치지 않고 그 게임으로 바로)
 *   Lounge.here             지금 가 있는 자리의 id (포커면 null)      Lounge.since   포커 자리에서 일어난 시각(performance.now)
 *   Lounge.spot             새 버전이 올라오면 이어 앉을 자리의 id (포커로 돌아가는 중이면 null) — main.js 가 적어 두었다가 Game.enter 로 넘긴다
 *
 * st = { id, name, sub             메뉴에 보일 이름과 한 줄 설명
 *        route [Vector3 …]         포커 의자 뒤(HUB)에서 그 자리 눈높이까지 걷는 길(마지막 점 = 앉은 눈)
 *        yaw                       앉아서 보는 방향(오른쪽이 +)
 *        light { pos, target }     주광을 옮겨 놓을 곳
 *        turn                      고개를 돌릴 수 있는 한계(rad)
 *        near(x, y, z)             포커 자리에서 누른 바닥/테이블 점이 이 자리인지
 *        show(bool), body          그 자리 사람을 세우고 쉬게 한다, 그 사람의 가슴께(Vector3). 다른 자리에서도 그쪽을 보면 늘 서 있고, 화면 밖에 있는 동안에는 쉰다
 *        prep()                    그 사람을 만들어 세워 둔다. 앱을 열 때 한 번 부른다(처음 그쪽을 볼 때 빈 자리이거나 눈앞에서 툭 나타나지 않게)
 *        enter() leave()           앉은 직후 / 일어나기 직전(정리). Promise 가능
 *        play()                    한 판. 'leave' 를 돌려주면 일어난다
 *        view(look) → {pos,pitch,fov,key}   앉아 있는 동안의 카메라. key 가 달라지면 새 자세로 옮긴다
 *        tall() → [단추 …]         이 자리에서 가장 키가 큰 단추 묶음(조작부 높이를 미리 잡아 두는 데 쓴다)
 *        at()                      칩을 쌓는 자리(counter.js 의 at). 있으면 다시 받은 칩을 직원이 가져다준다
 *        land()                    들고 온 홀더를 내려놓을 곳(at 과 같은 모양). 다 와서 고개를 숙일 때 홀더도 그 위로 간다
 *        back() → bool             아래 왼쪽 단추를 눌렀을 때 먼저 부른다. true 면 일어나지 않는다
 *        frame(dt, now)            앉아 있는 동안 매 프레임
 *        sayPos() }                말하는 사람의 머리 위(People 의 labelPos). 말풍선은 얼굴을 가리지 않게 턱 밑에 붙는다
 *
 * 칩은 포커와 한 지갑이다: Game.players[0].chips 를 그대로 쓰고, 건 돈은 players[0].total 에 둔다(새 버전이 올라오면 main.js 가 돌려준다).
 */
(function () {
'use strict';
const T = THREE, { TOP, V, sleep } = P3D, PI = Math.PI;
const $ = id => document.getElementById(id), fmt = n => Game.fmt(n), me = () => Game.players[0];
const HUB = V(0, 1.6, 1.62), AISLE = V(0, 1.6, 1.84), HOME = { id: 'holdem', name: '홀덤', sub: '', get yaw() { return View.base; }, get route() { return seatRoute(); }, light: { pos: V(0, 2.14, 0), target: V(0, TOP, 0) }, show: b => { Dealer.figure.group.visible = b; } };
/* 의자 뒤 통로에서 내 의자까지: 가운데 의자면 곧장(HUB), 옆자리면 앉아 있는 사람들의 등받이에서 35 cm 넘게 떨어져 테이블을 끼고 돈다 */
function seatRoute() {
  const s = P3D.seats[0], out = [], d = norm((s.angle - 90) * PI / 180), n = Math.floor(Math.abs(d) / 0.42);
  for (let i = 1; i <= n; i++) { const a = PI / 2 + d * i / (n + 0.35); out.push(V(Math.cos(a) * (P3D.TA + 1.2), 1.6, Math.sin(a) * (P3D.TB + 1.21))); }
  out.push(View.sit); return out;                // 앉아서 보는 눈(의자의 눈보다 조금 앞·위) — 도착하자마자 평소 앉은 시선이 된다
}
/* 두 자리 사이에 지나는 점들. 같은 쪽에 있는 두 곳이면 가운데 통로까지 갔다가 되돌아오지 않고 가까운 데서 바로 빠진다 */
function way(from, to) {
  if (to === HOME) return way(to, from).reverse();
  const A = from.route, B = to.route, P = A.slice(0, -1), Q = B.slice(0, -1), b = B[B.length - 1], home = from === HOME; let k = home ? 0 : 1;
  if (A[A.length - 1].x * b.x < 0.01) return [...P.reverse(), home && !P.length ? HUB : AISLE, ...Q];
  if (home) for (let i = 1; i < P.length; i++) if (P[i].distanceTo(b) < P[k].distanceTo(b)) k = i;
  return [...P.slice(k).reverse(), ...Q.slice(1)];
}
const stations = [HOME], byId = id => stations.find(s => s.id === id);
let el = {}, keys = {}, choose = null, wanted = null, here = null, leaving = false, moving = false, since = 0, next = null, seated = false, aimed = '', look = 0, lookAt = 0, turning = false, facing = 0, sayT = 0, armed = null, armT = 0, late = 0, had = true, home = false, dock = null;

/* ───────────── 조작부 ───────────── */
/* 조작부는 한 번 커진 만큼 자리를 비워 둔다(자리마다, 화면 크기마다). 단추가 바뀔 때마다 높이가 변하면 단추가 손가락 밑에서 달아나고 카메라까지 다시 맞춰진다 */
const tallest = {};
function reserve() {
  const box = el.acts.parentNode, id = (here || 'x') + innerWidth + 'x' + innerHeight; box.style.minHeight = el.acts.style.minHeight = '';
  /* 카운터에서는 묻는 글이 단추 바로 위에 붙어 다니게 칸 전체의 높이를 비워 둔다(테이블 셋을 고르고 나면 단추 줄이 하나 줄어 글과 단추 사이가 뜬다) */
  const n = here === 'cage' && el.acts.offsetTop > el.note.offsetTop + 8 ? box : el.acts;
  const h = Math.max(tallest[id] || 0, n.offsetHeight); tallest[id] = h; n.style.minHeight = h ? h + 'px' : '';
}
function buttons(list) {
  keys = {};
  el.acts.textContent = '';
  for (const b of list) {
    const n = document.createElement('button'); n.type = 'button'; n.className = 'btn ' + (b.cls || ''); n.disabled = !!b.off;
    if (b.on !== undefined) n.setAttribute('aria-pressed', !!b.on);
    const s = document.createElement('span'); s.textContent = b.t; n.appendChild(s);
    if (b.sub) { const x = document.createElement('small'); x.textContent = b.sub; n.appendChild(x); }
    if (b.key) { const k = document.createElement('kbd'); k.textContent = b.key; n.appendChild(k); keys[b.key.toLowerCase()] = n; }
    if (b.enter) keys.enter = keys[' '] = n;
    n.onclick = () => { lookAt = 0; b.go(); }; el.acts.appendChild(n);
  }
  reserve();
}
/* 고를 때까지 기다린다. 안에서 Lounge.pick(v) 로 끝낸다(일어나기를 누르면 'leave'). 묻기 전에(직원이 칩을 가져오는 동안) 이미 일어나기를 눌렀으면 묻지 않는다 */
const bye = () => leaving && !Lounge.busy;
const wait = list => new Promise(res => { if (bye()) return res('leave'); choose = v => { choose = null; buttons([]); res(v); }; if (list) buttons(list); });
/* 목록에 있는 답(과 'leave')만 받는다. hold(ms): 앞 단추를 연달아 두드리던 손가락에 곧바로 눌리지 않게, 두드리기를 멈추고 그만큼 지날 때까지 잠가 둔다 */
const ask = (list, hold) => {
  if (bye()) return Promise.resolve('leave');
  const all = list.map(b => Object.assign({ go: () => choose && choose(b.v) }, b)), p = wait(hold ? all.map(b => Object.assign({}, b, { off: true })) : all), end = choose, mine = choose = v => { if (v === 'leave' || list.some(b => b.v === v)) end(v); };
  if (hold) {
    let t = 0; const open = () => { removeEventListener('pointerdown', again, true); if (choose === mine) buttons(all); }, again = () => { clearTimeout(t); t = setTimeout(open, hold); };
    addEventListener('pointerdown', again, true); again();
  }
  return p;
};
function hud(bet) {
  if (bet !== undefined) hud.bet = bet;
  el.chips.textContent = fmt(me().chips - late); const st = byId(here) || HOME;
  el.betL.textContent = st.bet || '베팅'; el.bet.textContent = fmt(st.money ? st.money() : me().total || hud.bet || 0);
  const bt = moving ? '' : leaving ? fetching ? '일어나는 중' : st.leaveText ? next ? '자리를 옮기는 중' : st.leaveText : Lounge.busy ? '이 판 뒤에 일어남' : '일어나는 중' : st.backText ? st.backText() : Game.played ? '포커로 돌아가기' : '포커로 가기';
  el.bet.parentNode.hidden = moving && !st.money;                 // 걷는 동안에는 지난 자리의 베팅과 단추를 치운다
  el.back.disabled = leaving; el.back.hidden = !bt; el.back.firstElementChild.textContent = bt;
}
/* 직원이 들고 오는 칩 n 은 홀더가 놓일 때까지 숫자에 넣지 않는다(0 = 놓였다) */
const lag = n => { late = n; hud(); };
/* 칩을 들고 걷는 동안에는 두 손이 금액 글자 위로 지나간다: 잠깐 감춘다. 포커 자리에 홀더를 내려놓으면 조작부를 포커 것으로 바꾼다 */
const quiet = b => { el.money.style.opacity = b ? 0 : ''; if (!b && dock) dock(); };
const note = (t, c) => { el.note.textContent = t; el.note.className = c || ''; };
function say(text, ms) {
  el.say.textContent = text; el.say.hidden = false; const b = $('tools').getBoundingClientRect(); sayTop.x = b.left; sayTop.y = b.top; sayAt(); clearTimeout(sayT);
  sayT = setTimeout(() => { el.say.hidden = true; }, ms || 1900);
  $('live').textContent = text;
}
const hush = () => { el.say.hidden = true; };
const pt = { x: 0, y: 0, visible: false };
/* 말풍선을 말하는 사람의 턱 밑에. 뜨는 순간부터 매 프레임. 첫 화면이 그려지기 전에는 그 사람의 몸 자리가 아직 정해지지 않아 감춰 둔다(안 그러면 엉뚱한 데서 날아온다) */
let seenOnce = false; const sayTop = { x: 0, y: 0 };      // 위쪽 단추 묶음의 왼쪽 위 모서리
function sayAt() {
  el.say.style.visibility = seenOnce ? '' : 'hidden';
  const st = byId(here); let x = innerWidth / 2, y = 0, hw = el.say.offsetWidth / 2 + 8;
  if (st && st.sayPos) { const v = st.sayPos(); v.y -= 0.3; const p = View.project(v, pt); x = Math.max(hw, Math.min(innerWidth - hw, p.x)); y = p.y; }
  y = Math.max(y, x + hw < sayTop.x ? sayTop.y : $('top').offsetHeight + 8);      // 가로 화면에서는 얼굴이 화면 위로 벗어난다: 단추에 걸리지 않으면 맨 위에 두어 딜러 카드를 덮지 않는다
  el.say.style.transform = 'translate(-50%,0) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
}
/* 말하는 사람이 몸을 숙이거나 기울여도 말풍선은 턱 밑을 따라간다(고개만 까딱일 때 떨리지 않게 늦추어). fig = 그 사람을 주는 함수 */
const chin = fig => { let t0 = 0; const at = new THREE.Vector3(), v = new THREE.Vector3(); return () => { const t = performance.now(); const h = fig().headPos(); at.lerp(h, t - t0 > 100 || at.distanceTo(h) > 0.3 ? 1 : 1 - Math.exp((t0 - t) / 110)); t0 = t; v.copy(at).y += 0.18; return v; }; };
function pin(n, v, dy) { if (n.hidden) return; View.project(v, pt); n.style.transform = 'translate(-50%,-50%) translate(' + pt.x.toFixed(1) + 'px,' + (pt.y + (dy || 0)).toFixed(1) + 'px)'; }
const tag = c => { const n = document.createElement('div'); n.className = c; n.hidden = true; $('bjLabels').appendChild(n); return n; };
/* 칩이 min 보다 적으면 다시 받을지 묻는다. false = 일어난다 */
let fetching = false;                                 // 직원이 칩을 가져오는 중(치는 판은 없다)
async function broke(min) {
  const p = me(); let filled = 0;
  while (p.chips < min) {
    const o = Wallet.options(Game.wantBB), d = Wallet.pick(Game.wantBB);
    if (filled) note('지갑 +' + fmt(filled), 'up');
    else if (!o.length && !p.chips && Wallet.cash > 0) note('최소 바이인 ' + fmt(Wallet.range(Game.wantBB)[0]) + ' · 지갑 ' + fmt(Wallet.cash), had ? 'down' : 'mine');      // 지갑에 돈이 있는데 왜 채우라는지
    else note((p.chips ? '남은 칩 ' + fmt(p.chips) + ' · 한 판에 ' + fmt(min) + '부터' : had ? '칩을 다 잃었어요' : '칩 없음') + ' · 지갑 ' + fmt(Wallet.cash), had ? 'down' : 'mine');
    const n = await ask(o.length ? o.map(v => ({ t: fmt(v) + '칩 받기', cls: v === d ? 'next' : 'chip', enter: v === d, v })).sort((a, b) => (a.v === d) - (b.v === d)) : [Wallet.canFill ? { t: '지갑 채우기', sub: '+' + fmt(refill()), cls: 'next', enter: true, v: 'fill' } : { t: '내일 다시 채워져요', cls: 'chip', off: true, v: 'none' }], 700);
    if (n === 'leave') return false;
    if (n === 'fill') { filled = Wallet.fill(); if (filled) Sfx.play('chipsWin'); continue; }
    if (n === 'none') continue;
    filled = 0; had = true; p.chips += Wallet.buy(n); Game.logLine(fmt(n) + '칩 바이인 · 지갑 ' + fmt(Wallet.cash), 'me'); note(''); hud();
    const st = byId(here); if (st && st.at) { Lounge.busy = fetching = true; await Counter.bring(n, st.at()); Lounge.busy = fetching = false; } else note('칩 ' + fmt(n), 'mine');
  }
  return true;
}
/* 지갑을 채우면 늘어나는 돈 */
const refill = () => Wallet.FILL;

/* ───────────── 메뉴 ───────────── */
/* 참가비를 내고 토너먼트 자리로 떠나는 중(카운터에서 홀더를 드는 동안부터): 이제는 다 앉은 뒤에 고른다 — 대회 칩을 들고 다른 게임에 앉지 않게 */
const entering = () => !!Game.ticket && (home || leaving && !next);
const menuOpen = () => !el.menu.hidden, at = id => (home ? 'holdem' : here || 'holdem') === id;
function menu(on) {
  if (on === undefined) on = !menuOpen();
  el.menu.hidden = !on; el.go.setAttribute('aria-expanded', on);
  if (on) { drawMenu(); const c = el.menu.querySelector('[aria-current]') || el.menu.firstElementChild; if (c) c.focus({ preventScroll: true }); }
}
function drawMenu() {
  el.menu.textContent = '';
  const tour = Game.tourney.on || entering(), walk = tour && !!here;           // walk = 토너먼트를 시작하고 자리로 걸어가는 중
  for (const st of stations) {
    const n = document.createElement('button'), a = document.createElement('b'), s = document.createElement('small'), cur = at(st.id);
    n.type = 'button'; n.dataset.id = st.id; a.textContent = st.name;
    s.textContent = cur ? '지금 여기' : armed === st.id ? '한 번 더 누르면 폴드' : (wanted || next) === st.id ? home ? '도착하면 이동' : '이번 판 끝나고' : st.sub;
    if (cur) n.setAttribute('aria-current', 'true');
    n.classList.toggle('armed', armed === st.id);
    n.disabled = walk && st !== HOME; n.append(a, s);
    n.onclick = () => { if (at(st.id) && !wanted && !next) return menu(false); request(st.id); if (armed) drawMenu(); else menu(false); };
    el.menu.appendChild(n);
  }
  {                                                             // 친구와 같은 테이블(net.js)
    const n = document.createElement('button'), a = document.createElement('b'), s = document.createElement('small');
    n.type = 'button'; n.dataset.id = 'party'; a.textContent = '친구랑 하기'; s.textContent = Net.on || Net.want ? (Net.role === 'host' ? '내가 연 방' : '친구 방') : tour ? '토너먼트 끝난 뒤에 가능' : ''; n.disabled = tour;
    n.append(a, s); n.onclick = () => { menu(false); Net.panel(); }; el.menu.appendChild(n);
  }
  if (window.Member) {                                          // 닉네임 · 로그인(member.js)
    const n = document.createElement('button'), a = document.createElement('b'), s = document.createElement('small'), u = window.Cloud && Cloud.on ? Cloud.user : null;
    n.type = 'button'; n.dataset.id = 'member'; a.textContent = '회원'; s.textContent = window.Cloud && Cloud.on ? (u && u.kind === 'apple' ? 'Apple 계정' : u && u.kind === 'google' ? 'Google 계정' : '게스트') : '닉네임';
    n.append(a, s); n.onclick = () => { menu(false); Member.panel(true); }; el.menu.appendChild(n);
  }
  if (!here) {                                                  // 포커 자리에 있을 때만: 설정의 '내 자리' 그림으로
    const n = document.createElement('button'), a = document.createElement('b'), s = document.createElement('small');
    n.type = 'button'; n.dataset.id = 'seat'; a.textContent = '자리 고르기'; s.textContent = P3D.seats.length + '인 · ' + P3D.seatNo(P3D.place, P3D.seats.length) + '번 자리';
    n.append(a, s); n.onclick = () => { menu(false); App.open('settings', 'seatMap'); }; el.menu.appendChild(n);
  }
  if (tour) { const p = document.createElement('p'); p.textContent = walk ? '자리에 앉은 뒤에 가능' : '일어나면 토너먼트 포기'; el.menu.appendChild(p); }
}
function arm(id) {
  clearTimeout(armT); armed = id; armT = id ? setTimeout(() => arm(null), 4000) : 0;
  el.go.classList.toggle('armed', !!id); if (menuOpen()) drawMenu();
}
function want(id) { wanted = id; el.go.setAttribute('aria-pressed', !!id); }

/* 일어나려다 마음을 바꿨다: 그만두기로 한 토너먼트도 이어서 친다 */
function stay() { want(null); Game.stayTour(); Game.toast('계속 앉기'); }
function request(id, sure) {
  id = id || 'holdem'; if (id === 'holdem' && wanted && !here && Game.seatState() === 'free' && !Game.quitting()) return stay();      // 딜러가 치우는 동안 마음을 바꿨다
  if (here) return id === here && !home ? undefined : leave(id);
  const st0 = Game.seatState(); if (id === 'holdem') { if (wanted && st0 === 'locked') stay(); return; }
  if (!byId(id)) return;
  if (wanted === id && st0 === 'locked' && Game.tourney.on) return stay();
  if (Game.tourney.on && !sure && !Game.leavingTour()) { Game.quitTour(() => request(id, true)); return; }      // 되묻고, 그만두면 대회 칩은 두고 빈손으로 간다
  if (Net.on || Net.want) { Game.toast('친구 테이블에서 나간 뒤에 가능'); return; }
  if (Game.quitting()) return;
  if (!sure) Game.stayCash();                                   // 다음 판부터 토너먼트로 바꾸기로 해 두었으면 그만둔다
  const st = Game.waitNext ? 'free' : Game.seatState();
  if (st === 'live' && Game.atStake() && armed !== id && !sure) {                          // 카드를 쥐고 있으면 한 번 더 눌러야 폴드하고 일어난다
    arm(id); if (!menuOpen()) Game.toast('한 번 더 누르면 폴드'); return;      // 메뉴에는 그 줄에 이미 써 있다
  }
  arm(null); Game.toast('');
  want(st === 'locked' && wanted === id ? null : id);
  if (st === 'locked') Game.toast(!wanted ? '계속 앉기' : '이번 판 끝나고 일어나기');
  else if (Game.waitNext) Game.waitNext();
  else { Game.quitHand(); if (!Game.quitting()) Game.toast('일어나는 중'); }      // 판이 없을 때(딜러가 치우거나 직원이 칩을 가져오는 중)는 그 일이 끝나는 대로 일어난다
}
function leave(id) {
  if (!here) return;
  if (home || entering()) {                                     // 포커 자리로 걸어가는 중에 마음을 바꿨다
    const no = Game.ticket || Game.tourney.on, go = id && id !== 'holdem'; want(go && !no ? id : null);
    if (go) Game.toast(no ? '자리에 앉은 뒤에 가능' : '도착하면 이동'); return;
  }
  next = id && id !== 'holdem' && id !== here ? id : null;
  if (leaving) return;
  leaving = true; hud(); if (choose && !Lounge.busy) choose('leave');
}

/* ───────────── 걸어가기 ───────────── */
const norm = a => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a, b, t) => a + (b - a) * t, ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
/* 고개는 걷는 내내 고르게 돈다(처음과 끝만 부드럽게): 가운데서 한 번에 휙 돌면 어지럽다. 반 바퀴에 3.2초 = 1초에 80도쯤 */
const swing = t => { const x = Math.max(0, Math.min(1, (t - 0.03) / 0.9)), k = 0.24, v = 1 / (1 - k); return x < k ? v * x * x / (2 * k) : x > 1 - k ? 1 - v * (1 - x) * (1 - x) / (2 * k) : v * (x - k / 2); };
async function walk(from, to) {
  /* 지금 눈이 있는 곳에서 출발해 도착하는 자리에서 볼 눈까지(둘 다 길의 끝점과 조금 다르다: 화면 크기에 맞춰 물러나 앉는다) */
  const goal = () => to.view ? to.view(0) : View.frame, pts = [View.cur.pos.clone()];
  for (const p of way(from, to)) pts.push(p.clone());
  pts.push((goal().pos || to.route[to.route.length - 1]).clone());
  const path = new T.CatmullRomCurve3(pts, false, 'centripetal'), len = path.getLength(), key = Scene3D.lights.key, I = 1.5;
  let turn = norm(to.yaw - facing);
  if (Math.abs(turn) > 3) { const d = path.getPointAt(0.5).sub(pts[0]); turn = Math.abs(turn) * (d.x * Math.cos(facing) + d.z * Math.sin(facing) < 0 ? -1 : 1); }      // 반 바퀴 돌 때는 걸어가는 쪽으로 돈다: 반대로 돌면 뒷걸음질이 된다
  const y0 = to.yaw - turn; View.cur.yaw += y0 - facing; View.setPose({ pos: View.cur.pos, yaw: y0, pitch: View.cur.pitch, fov: View.cur.fov }, 1); facing = to.yaw;      // 여러 자리를 돌아도 한 바퀴씩 쌓이지 않게
  const f0 = { p: View.cur.pitch, f: View.cur.fov }, WALK = -0.3;      // 걷는 동안은 고개를 들어 앞을 보고(바닥이 아니라), 도착하는 자리에서 볼 자세 그대로 멈춘다
  const land = !Counter.carrying ? null : to === HOME ? Counter.seatAt() : to.land ? to.land() : null;      // 든 홀더를 내려놓을 곳
  let swapped = false; if (from.id !== 'cage') Sfx.play('chair');      // 카운터 앞에는 서 있다: 의자가 없다
  document.body.classList.add('walk');      // 걷는 동안은 누를 것이 없다: 아래의 어두운 바탕을 걷어 손에 든 칩과 방이 보이게(index.html)
  await P3D.animate(Math.max(2300, Math.min(4200, Math.max(len * 760, Math.abs(turn) * 920))), (s, t) => {
    const u = swing(t), p = path.getPointAt(Math.min(1, s));
    const f1 = goal(), end = ease((s - 0.62) / 0.36); if (f1.pos) p.lerp(f1.pos, end);
    p.y += Math.sin(s * PI * 7) * 0.012 * Math.sin(PI * s);
    Counter.sway(1 - ease((s - 0.02) / 0.3), end, land, f1.pos || to.route[to.route.length - 1], to.yaw);
    View.setPose({ pos: p, yaw: y0 + turn * u, pitch: mix(mix(f0.p, WALK, ease(t / 0.45)), f1.pitch, end), fov: mix(f0.f, f1.fov, s) }, 1);
    const dip = Math.min(1, Math.abs(t - 0.5) / 0.22); key.intensity = I * (0.12 + 0.88 * dip);
    if (!swapped && t >= 0.5) {
      swapped = true; key.position.copy(to.light.pos); key.target.position.copy(to.light.target); key.target.updateMatrixWorld();
    }
  }, { ease });
  document.body.classList.remove('walk');
  to.show(true); key.intensity = I; if (to.id !== 'cage') Sfx.play('chair');
}
/* 포커 테이블의 사람들: 다른 자리에 앉아 있는 동안에는 등 뒤라 쉬게 한다 */
const figures = v => { HOME.show(v); for (const p of Game.players) if (p.figure) p.figure.group.visible = v && p.figure._bjWas !== false; };
/* 자리를 비운 동안: 숨겨 둔 테이블 사람들과 아직 본 적 없는 방 안의 것들을 조금씩 미리 GPU 에 올려 둔다(scene.js) — 걸어 돌아올 때 끊기지 않게 */
let preT = 0;
const preload = () => { if (!Scene3D.prewarm) return; Scene3D.prewarm([Dealer.figure.group].concat(Game.players.map(p => p.figure && p.figure.group), [Actors.self && Actors.self.group])); Scene3D.prewarm(P3D.scene); };
function aim() {
  const st = byId(here), v = st.view(look), k = v.key;
  if (k === aimed) return;
  const quick = aimed && aimed.split('|')[0] !== k.split('|')[0]; aimed = k;       // 고개만 돌릴 때는 바로, 구도가 바뀔 때는 천천히
  View.setPose({ pos: v.pos, yaw: facing + look, pitch: v.pitch, fov: v.fov }, quick ? 120 : 1000);
}
/* 카운터 직원과 블랙잭 딜러는 늘 제자리에 서 있다: 옆을 지나가거나 고개를 돌려 건너다볼 때 빈 카운터·테이블이 보이지 않게. 화면 밖에 있는 동안에는 쉬게 해서 느려지지 않는다 */
const seen = new T.Frustum(), eyeM = new T.Matrix4(), ball = new T.Sphere();
const inView = (p, r) => { const c = P3D.camera; seen.setFromProjectionMatrix(eyeM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)); ball.center.copy(p); ball.radius = r; return seen.intersectsSphere(ball); };
function posts() { for (const st of stations) if (st !== HOME && st.body && (st.id !== here || moving)) st.show(inView(st.body, 0.9)); }
function frame(dt, now) {
  posts();
  if (!here) return;
  const st = byId(here); seenOnce = true;
  if ((preT -= dt) < 0) { preT = 900; if (!Scene3D.preLeft) preload(); }      // 사람 모델은 그림이 풀리는 대로 뒤늦게 붙는다: 자리를 비운 동안 가끔 다시 훑는다
  if (st.frame) st.frame(dt, now);
  if (!el.say.hidden) sayAt();
  /* 돌려 본 고개는 손을 떼고 조금 있으면, 단추를 누르면 바로 정면으로 돌아온다 */
  if (look && !turning && performance.now() - lookAt > 1300) look = Math.abs(look) < 0.004 ? 0 : look * Math.exp(-dt / 190);
  if (seated) aim();
}

/* 걷지 않고 바로 옮긴다: 화면이 어두워진 사이에 */
async function cut(from, to, dark) {
  const body = document.body, key = Scene3D.lights.key; if (!dark) { body.classList.add('away'); await sleep(240); }
  to.show(true); facing = to.yaw;
  key.position.copy(to.light.pos); key.target.position.copy(to.light.target); key.target.updateMatrixWorld();
  const v = to.view ? to.view(0) : View.frame, e = v.pos || to.route[to.route.length - 1]; View.cur.yaw = to.yaw - View.base; View.cur.pitch = v.pitch; View.cur.fov = v.fov; View.cur.pos.copy(e); View.setPose({ pos: e, yaw: to.yaw, pitch: v.pitch, fov: v.fov }, 1);
  if (!dark) setTimeout(() => body.classList.remove('away'), 160 * P3D.speed);
}
/* begin: 앱을 열었을 때 이 자리에서 시작한다(걸어오지 않고) */
async function visit(begin) {
  let to = byId(begin || wanted);
  if (!to || Game.auto || Game.tourney.on) return want(null);
  const t0 = since = performance.now(), p = me(), B = Game.blind, b0 = B.t0, cl = document.body.classList; let from = HOME; facing = View.base;
  p.total = p.bet = 0; if (begin || Counter.carrying) Chips.setStack(p.stackGroup, 0);      // 빈손이거나, 칩이 이미 손에 든 홀더에 있다
  if (!begin) { await Game.sweep(); Actors.still(p); await Squeeze.exit(); if ((Net.want || !wanted) && !here) { want(null); return Counter.carrying && Counter.setDown(); } to = byId(wanted) || to; }      // 딜러가 치우는 동안 다른 데를 골랐으면 그리로
  want(null); Game.lookBoard(false); View.reset(); View.follow(null);
  if (begin) Actors.self.group.visible = false; Chips.setStack(p.betGroup, 0);
  here = to.id; home = leaving = false; next = null; look = 0; hud.bet = 0; moving = true; buttons([]); note(''); hud(); cl.add('bj');      // 칩을 담는 동안부터 지난 판의 카드·결과는 치운다
  Game.hand = null; for (const q of Game.players) { q.lastAction = q.actKind = q.shown = ''; q.won = q.inHand = q.folded = false; }
  if (!begin) Dealer.attend(true);                            // 딜러가 일어나는 나를 본다
  if (!begin && to.id === 'cage' && !Counter.carrying && p.chips > 0 && !(window.SeatCard && SeatCard.cash)) {      // 카운터로 갈 때는 칩을 들고 가지 않는다: 자리에서 바로 지갑으로 정산
    const n = p.chips; p.chips = 0; Wallet.cashOut(n); Chips.setStack(p.stackGroup, 0); Counter.tell('칩 ' + Game.fmt(n) + ' 지갑에 넣음'); Game.logLine('캐시아웃 ' + Game.fmt(n) + ' · 지갑 ' + Game.fmt(Wallet.cash), 'me'); hud();
  }
  if (!begin && !Counter.carrying && p.chips > 0) await Counter.pickUp();
  while (to) {
    here = to.id; leaving = false; next = null; look = 0; hud.bet = 0; p.total = 0;
    note(''); buttons(to.tall ? to.tall() : []); buttons([]); hud(); Game.layout();      // 가장 큰 단추 묶음을 한 번 재서 그만큼 비워 둔다
    if (to.arrive) to.arrive();
    if (!begin) Game.logLine(to.name + ' 자리로 옮김', 'h');
    moving = true; hud();
    if (begin) await cut(from, to, true); else await walk(from, to);
    moving = false; hud();
    if (from === HOME) { Dealer.attend(false); for (const q of Game.players) if (q.figure) q.figure._bjWas = q.figure.group.visible; }
    figures(false); preload(); begin = null; had = p.chips > 0;
    seated = true; aimed = to.view(0).key;
    if (to.enter) await to.enter();
    while (!leaving) if (await to.play() === 'leave') break;
    leaving = true; buttons([]); hud();
    if (to.leave) await to.leave(next);
    look = 0; hush(); note(''); aim(); seated = false; await sleep(140); figures(true);
    from = to; to = next ? byId(next) : null; home = !to;
    if (to) { if (from.gone) setTimeout(from.gone, 1500 * P3D.speed); }
  }
  if (Game.stakeWant() && p.chips > 0) {                       // 다른 게임에서 테이블을 바꿔 골랐다(카운터에서 골랐으면 떠나기 전에 직원이 이미 바꿔 주었다)
    const [lo, hi] = Wallet.range(Game.wantBB), swap = p.chips < lo || p.chips > hi;
    if (swap) { cl.add('away'); await sleep(240); }
    const fill = await Game.moveStake(true); Chips.setStack(p.stackGroup, 0);
    if (swap) { Counter.refill(); hud(); cl.remove('away'); Game.toast((fill ? '지갑 +' + fmt(fill) + ' · ' : '') + Game.SB + '/' + Game.BB + ' 테이블 · 칩 ' + fmt(p.chips)); await sleep(200); }
  }
  if (Game.seatWant()) { const c = View.cur, e = c.pitch; await Game.reseat(true); c.pitch = e; Actors.self.group.visible = false; Chips.setStack(p.stackGroup, 0); }      // 카운터에서 고른 자리로 바로 간다(고개는 보던 그대로: 새 의자의 시선으로 떨어지지 않게)
  if (Game.begin()) Chips.setStack(p.stackGroup, 0);          // 토너먼트는 걸어가기 전에 시작해 둔다(내 칩은 손에 든 홀더에 있다)
  moving = true; hud(); cl.remove('bj'); Game.layout(); cl.add('bj');      // 앉아서 볼 눈을 포커 조작부에 맞춰 미리 잰다: 다 앉은 뒤에 고개가 까딱하지 않게
  const tick = () => { const now = performance.now(); B.t0 = b0 && B.t0 === b0 ? b0 + now - t0 : now; since = now; };      // 자리를 비운 동안 블라인드 시계는 멈춰 있었다. 처음 앉거나 테이블을 바꿨으면 지금부터 잰다
  dock = () => { dock = null; tick(); cl.remove('bj'); Game.layout(); Game.updateHUD(); Game.clock(); };
  Dealer.attend(true); if (from.fast) await cut(from, HOME); else await walk(from, HOME);
  if (wanted) { dock = null; tick(); if (from.gone) from.gone(); return visit(); }      // 걸어오는 동안 다른 게임을 골랐다: 칩을 풀지 않고 그대로 간다
  if (cl.contains('gap')) dock();      // 가로로 눕힌 휴대폰: 조작부가 홀더 놓을 데를 가리니 내려놓기 전에 바꾼다
  Dealer.attend(true, true);                                   // 앉으면 가볍게 목례하고, 칩을 푸는 동안 나를 본다
  if (from.gone) from.gone(); await Counter.setDown(); if (dock) dock();
  moving = false; Dealer.attend(false);
  Chips.setStack(p.stackGroup, SeatCard.pending ? 0 : p.chips); Actors.self.group.visible = true;      // 싯카드를 들고 왔으면 칩은 딜러가 준다
  p.out = p.chips <= 0; here = null; leaving = home = false; Game.updateHUD();
  View.release(250);
  Game.logLine('포커 테이블에 앉음' + (SeatCard.pending ? '' : ' · 칩 ' + fmt(p.chips)), 'me');
  if (wanted) return visit();
}

const Lounge = window.Lounge = {
  add(st) { stations.push(st); },
  request, leave, visit, menu, busy: false,
  get wanted() { return wanted; }, get here() { return here; }, get late() { return late; }, get spot() { return home || leaving && !next ? null : next || here; }, get since() { return since; }, get leaving() { return leaving; }, get moving() { return moving; }, get stations() { return stations; },
  buttons, wait, ask, hud, label(t) { if (here) { el.back.hidden = false; el.back.disabled = true; el.back.firstElementChild.textContent = t; } }, note, say, hush, chin, pin, tag, broke, lag, quiet, refill, pick: v => { if (choose) choose(v); }, get waiting() { return !!choose; },
  set look(v) { look = v; }, get look() { return look; }, get seated() { return seated; },
  init() {
    const box = document.createElement('div'); box.id = 'bj';
    box.innerHTML = '<div id="bjMe"><div id="bjMoney"><span>칩 <b id="bjChips"></b></span><span><i id="bjBetL">베팅</i> <b id="bjBet"></b></span></div><div id="bjNote" role="status"></div></div><button class="ghost" id="bjBack" type="button"><span></span></button><div id="bjActs" role="group" aria-label="행동"></div>';
    $('hud').appendChild(box);
    const lay = document.createElement('div'); lay.id = 'bjLabels'; lay.setAttribute('aria-hidden', 'true'); document.body.appendChild(lay);
    el = { money: $('bjMoney'), chips: $('bjChips'), bet: $('bjBet'), betL: $('bjBetL'), note: $('bjNote'), acts: $('bjActs'), back: $('bjBack'), go: $('bjGo'), menu: $('gameMenu'), say: tag('say low') };
    el.money.style.transition = 'opacity .2s';
    el.back.onclick = () => { const st = here && byId(here); if (!st || !st.back || leaving || !st.back()) leave(); }; const atCage = () => at('cage') && !home;
    el.go.onclick = () => atCage() ? Net.panel() : request('cage');      // 위쪽 단추는 카운터로 가는 단추 하나다(게임은 카운터에서 바꾼다). 카운터에서는 폰이 없으니 '친구랑 하기'
    setInterval(() => { document.body.classList.toggle('cage', atCage()); const t = atCage() ? '친구랑 하기' : '카운터'; if (el.go.textContent !== t && !/[^\uac00-\ud7a3 ]/.test(t)) { if (el.go.dataset.t !== t) { el.go.dataset.t = t; el.go.textContent = t; } } }, 300);
    for (const st of stations) { if (st.init) st.init(); if (st.prep) st.prep(); }
    addEventListener('resize', () => { if (here) reserve(); });
    P3D.onFrame(frame);
    document.addEventListener('pointerdown', e => { if (menuOpen() && !el.menu.contains(e.target) && !el.go.contains(e.target)) menu(false); }, true);
    /* 고개를 돌려 그 자리를 직접 눌러도 된다 */
    View.addTap(e => {
      if (here || wanted || Squeeze.active || View.overridden) return;
      const r = View.ray(e.clientX, e.clientY);
      for (const st of stations) if (st.near && st.near(r)) { request(st.id); return; }
    });
    /* 다른 자리에서는 포커의 단축키·끌기 대신 이쪽이 먼저 받는다 */
    addEventListener('keydown', e => {
      if (e.key === 'Escape' && menuOpen()) { menu(false); el.go.focus(); e.stopPropagation(); return; }
      if (menuOpen() && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const b = [...el.menu.querySelectorAll('button:not(:disabled)')], i = b.indexOf(document.activeElement);
        b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); e.preventDefault(); e.stopPropagation(); return;
      }
      if (!here || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase(), t = e.target;
      if (k === 'l' || k === 'm' || k === '?' || k === 'escape' || k === 'tab' || (t && t.closest && (t.closest('.sheet') || t.closest('#gameMenu') || t.closest('#phone')))) return;
      e.stopPropagation();
      if ((k === 'enter' || k === ' ') && t && t.tagName === 'BUTTON') return;
      if (keys[k] && !e.repeat && !keys[k].disabled) { e.preventDefault(); keys[k].click(); }
    }, true);
    let drag = null;
    P3D.canvas.addEventListener('pointerdown', e => {
      if (!seated) return;
      drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pull: false }; try { P3D.canvas.setPointerCapture(e.pointerId); } catch (x) {}
    });
    P3D.canvas.addEventListener('pointermove', e => {
      if (!seated || !drag) return;
      const st = byId(here), m = st.turn || 0.75;
      if (st.drag && st.drag(drag, e)) return;
      turning = true; look = Math.max(-m, Math.min(m, look + (e.clientX - drag.x) * 0.0035)); drag.x = e.clientX;
    });
    for (const n of ['pointerup', 'pointercancel']) P3D.canvas.addEventListener(n, e => {
      const d = drag, st = seated && byId(here); drag = null; if (turning) { turning = false; lookAt = performance.now(); }
      if (d && st && st.drop) st.drop(d, n === 'pointerup');
      if (st && d && st.tap && n === 'pointerup' && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 8) st.tap(View.ray(e.clientX, e.clientY));
    });
  },
};
})();
