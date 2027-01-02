/* main.js — 시작 순서와 게임 바깥 껍데기(설정, 처음 안내, 진행 기록 서랍).  전역: App
 *
 *   App.settings              지금 설정 { sound, volume(0~1), quality('auto'|'high'|'medium'|'low'), speed(1|1.5|2),
 *                                         follow, lean(바닥 카드가 깔릴 때 숙여 보기), reduced(true|false|null = 기기 설정을 따름) }
 *   App.set(key, value)       설정을 바꾸고 바로 적용·저장한다
 *        sound → Sfx.setEnabled   volume → Sfx.volume
 *        quality → Scene3D.setQuality   speed → P3D.speed = 1 / speed   reduced → P3D.reduced + body.reduced(CSS)
 *        follow, lean → Game.setOpt
 *        seats(5|9), chair(내 의자) → Game.setOpt — 판과 판 사이에 바뀐다
 *        stake(0|1|2)     → Game.setOpt — 10/20 · 25/50 · 50/100 테이블. 판과 판 사이에 옮긴다
 *   App.open(name[, 보여 줄 줄의 id · 탭 이름]) / App.close(name) / App.toggle(name)     name = 'settings' | 'log' | 'coach'
 *
 * 저장: localStorage 'p3d.settings', 'p3d.coach', 'p3d.table'(모두 try/catch — 샌드박스에서는 막혀 있을 수 있다)와
 *       'p3d.table' = 치던 테이블. 폰이 다른 앱에 가 있는 페이지를 지웠다가 다시 열어도 그 자리에서 이어 간다(resume)
 *       window.claude.hot.snapshot(새 버전이 올라와도 칩·판 수·설정·통계 유지. 진행 중인 판의 베팅은 돌려준다).
 * 도움말(#coach)은 저절로 뜨지 않고 '?' 단추로 본다. 지금 있는 자리(홀덤·블랙잭·슬롯머신·카운터)의 탭이 먼저 열린다.
 */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const KEY = 'p3d.settings', COACH_KEY = 'p3d.coach', TABLE_KEY = 'p3d.table';
const QUALITIES = ['auto', 'high', 'medium', 'low'], SPEEDS = [1, 1.5, 2];
const DEF = { sound: true, volume: 0.9, music: true, musicVol: 0.6, quality: 'auto', speed: 1, follow: 1, lean: true, blinds: 'regular', mode: 'cash', seats: 5, chair: 0, stake: 0, counter: true, reduced: null,
  /* 오토: 손으로 하는 일을 하나씩 맡긴다(판단은 맡기지 않는다). aPeek 받은 카드 바로 보기 · aCard 싯카드 내기 · aMuck 묻지 않고 덮기 · aNext 다음 판 저절로 · aRebuy 다 잃으면 다시 바이인 */
  aPeek: false, aCard: false, aMuck: false, aNext: true, aRebuy: false,
  mood: true, calls: true, dealer: true, toss: true };      // mood 사람들 반응(나이스 핸드·한숨·블러프 자랑) · calls 콜·레이즈를 목소리로 · dealer 딜러의 말을 목소리로 · toss 내 칩을 위로 튕겨 던지기
const LOOKS = [0, 1, 2];                       // follow: 0 고정 · 1 살짝 · 2 많이
const S = Object.assign({}, DEF);
const SHEETS = { settings: 'setBtn', log: 'logBtn', coach: 'helpBtn' };
let coachSeen = false, systemReduced = false;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};

function loadSettings(hotData) {
  let saved = null;
  try { saved = JSON.parse(store.get(KEY) || 'null'); } catch (e) {}
  if (!saved && hotData && hotData.settings) saved = hotData.settings;
  if (saved && typeof saved === 'object') {
    if (typeof saved.follow === 'boolean') saved.follow = saved.follow ? 1 : 0;      // 예전에는 켜기·끄기뿐이었다
    for (const k in DEF) if (typeof saved[k] === typeof DEF[k] || (k === 'reduced' && (saved[k] === null || typeof saved[k] === 'boolean'))) S[k] = saved[k];
  }
  if (QUALITIES.indexOf(S.quality) < 0) S.quality = 'auto';
  if (SPEEDS.indexOf(S.speed) < 0) S.speed = 1;
  if (LOOKS.indexOf(S.follow) < 0) S.follow = 1;
  if (S.seats !== 9) S.seats = 5;
  if (S.stake !== 1 && S.stake !== 2) S.stake = 0;
  S.chair = Math.max(0, Math.min(S.seats - 1, S.chair | 0));
  S.volume = Math.max(0, Math.min(1, +S.volume || 0)); S.musicVol = Math.max(0, Math.min(1, +S.musicVol || 0));
  coachSeen = store.get(COACH_KEY) === '1' || !!(hotData && hotData.coachSeen);
}
function save() { store.set(KEY, JSON.stringify(S)); }

/* 설정 하나를 실제 모듈에 반영. 다른 모듈의 사정으로 실패해도 게임은 계속되어야 한다 */
function apply(k) {
  const v = S[k];
  try {
    if (k === 'sound') Sfx.setEnabled(v);
    else if (k === 'volume') Sfx.volume = v;
    else if (k === 'music') { Music.enabled = v; }
    else if (k === 'musicVol') Music.volume = v;
    else if (k === 'quality') { if (window.Scene3D && Scene3D.setQuality) Scene3D.setQuality(v); }
    else if (k === 'speed') { P3D.speed = 1 / v; Game.setOpt('speed', 1 / v); }
    else if (k === 'reduced') { P3D.reduced = v === null ? systemReduced : v; document.body.classList.toggle('reduced', P3D.reduced); }
    else if (k === 'follow' || k === 'lean' || k === 'blinds' || k === 'mode' || k === 'seats' || k === 'chair' || k === 'stake') Game.setOpt(k, v);
  } catch (e) { if (window.console) console.warn('설정 적용 실패: ' + k, e); }
}
function syncControls() {
  const sw = (id, on) => $(id).setAttribute('aria-checked', !!on);
  sw('setSound', S.sound); sw('setLean', S.lean && !P3D.reduced); sw('setReduced', P3D.reduced); sw('setCounter', S.counter);
  for (const b of document.querySelectorAll('[data-flip]')) b.setAttribute('aria-checked', !!S[b.dataset.flip]);      // 이름만 적어 둔 스위치(data-flip="설정 이름")
  for (const b of $('setFollow').children) b.disabled = !!P3D.reduced;
  $('setLean').disabled = !!P3D.reduced;      // 동작 줄이기에서는 둘 다 쉰다(view.js)
  /* 블라인드 구조는 토너먼트를 시작하기 전에만 고른다(캐시는 테이블 블라인드 그대로, 친구 방은 방을 열 때) */
  { const T = Game.tourney, run = T && T.on && !T.ended; $('rowBlinds').hidden = Net.on || S.mode !== 'tourney'; for (const b of $('setBlinds').children) b.disabled = run || b.dataset.v === 'fixed'; }
  sw('setMusic', S.music); $('setMusic').disabled = !S.sound; $('setMusicVol').value = Math.round(S.musicVol * 100); $('setMusicVol').disabled = $('musicNext').disabled = !S.sound || !S.music;
  nowPlaying();
  $('setVol').value = Math.round(S.volume * 100); $('setVol').disabled = !S.sound;
  const seg = (id, val) => { for (const b of $(id).children) { const on = b.dataset.v === String(val); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; } };
  seg('setQuality', S.quality); seg('setSpeed', S.speed); seg('setFollow', P3D.reduced ? 0 : S.follow); seg('setBlinds', S.mode === 'tourney' && S.blinds === 'fixed' ? 'regular' : S.blinds); seg('setMode', S.mode); seg('setSeats', S.seats); $('rowSeats').hidden = Net.on; drawSeats(); drawStakes();      // 친구 테이블의 인원은 방장이 연 대로
  const m = $('muteBtn'); m.setAttribute('aria-pressed', !S.sound); m.setAttribute('aria-label', S.sound ? '소리 끄기' : '소리 켜기');
}
/* 지금 흐르는 곡. 곡은 혼자서도 바뀌고 '다음 곡'은 받아 오는 데 시간이 걸리므로, 설정이 열려 있는 동안 0.3초마다 맞춘다 */
function nowPlaying() {
  const n = Music.now, t = !S.sound || !S.music ? '' : Music.skipping ? n ? '다음 곡으로 넘기는 중' : '곡을 받는 중' : n ? '♪ ' + n.title + ' · ' + n.by : Music.failed ? '음악 연결 안 됨' : '';
  if ($('musicNow').textContent !== t) $('musicNow').textContent = t;
}
/* 테이블(블라인드) 고르기: 지갑과 칩을 합친 돈이 넉넉해야 큰 테이블에 앉는다 */
function drawStakes() {
  const box = $('setStake'), t = S.mode === 'tourney';
  if (!box.childNodes.length) Game.STAKES.forEach((s, i) => {
    const b = document.createElement('button'), a = document.createElement('b'), c = document.createElement('small'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.v = i;
    a.textContent = s.sb + '/' + s.bb; c.textContent = s.name; b.append(a, c); box.appendChild(b);
  });
  $('rowStake').hidden = t || Net.on;
  for (const b of box.children) { const i = +b.dataset.v, on = i === S.stake; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; b.disabled = !on && !Game.canStake(i); b.lastChild.textContent = !Game.shot(i) ? Game.STAKES[i].name : Game.canStake(i) ? '도전' : Game.fmt(Game.STAKES[i].need) + '부터'; }
  $('stakeNote').textContent = '지갑 + 칩 ' + Game.fmt(Game.worth());
}
/* 자리 고르기 그림: 위에서 본 테이블. 누르면 그 자리 사람과 자리를 바꾼다 */
function drawSeats() {
  const seats = Net.on ? P3D.seats.length : S.seats, chair = Net.on ? P3D.place : S.chair;                 // 친구 테이블에서는 설정이 아니라 지금 앉은 대로
  const box = $('seatMap'), names = Game.names(seats, chair).map(n => n || '상대'), key = seats + '|' + chair + '|' + names.join(); if (box._k === key || !Game.players.length) return; box._k = key;      // 고른 테이블이 바뀌면 앉는 사람도 바뀐다
  const had = box.contains(document.activeElement);
  for (const b of [...box.querySelectorAll('button')]) b.remove();
  P3D.PLACES[seats].forEach((p, k) => {
    const b = document.createElement('button'), a = p.angle * Math.PI / 180, me = k === chair;
    b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', me); b.tabIndex = me ? 0 : -1; b.textContent = me ? '나' : names[k]; const no = document.createElement('small'); no.textContent = P3D.seatNo(k, seats); b.appendChild(no);
    b.setAttribute('aria-label', P3D.seatNo(k, seats) + '번 자리, ' + (me ? '지금 내 자리' : names[k] + ' 자리'));
    b.style.left = (50 + Math.cos(a) * 41) + '%'; b.style.top = (50 + Math.sin(a) * 38) + '%';
    b.onclick = () => { set('chair', k); if (seatOnly) setTimeout(() => { if (seatOnly) close('settings'); }, 420); }; box.appendChild(b); if (me && had) b.focus({ preventScroll: true });
  });
}
function set(k, v) {
  if (!(k in DEF) || Net.block(k, v)) return;
  if (k === 'stake' && v !== S.stake && !Game.canStake(v)) return;
  if (k === 'seats' && v !== S.seats && S.chair) { S.chair = 0; Game.opts.chair = 0; }        // 배치가 달라지므로 가운데부터 다시 고른다
  S[k] = v;
  apply(k); save(); syncControls(); P3D.emit('set', { k, v });
}

/* ── 서랍·시트 ── 모두 같은 자리(오른쪽 위)라 하나만 열린다 */
function isOpen(name) { return !$(name).hidden; }
function close(name, keepFocus) {
  const el = $(name); if (el.hidden) return false;
  const had = el.contains(document.activeElement);
  el.hidden = true;
  const btn = $(SHEETS[name]); btn.setAttribute('aria-expanded', 'false');
  if (document.body.dataset.sheet === name) delete document.body.dataset.sheet;
  if (name === 'coach' && !coachSeen) { coachSeen = true; store.set(COACH_KEY, '1'); }
  if (had && !keepFocus) btn.focus({ preventScroll: true });
  return true;
}
/* 시트 안의 탭. 설정: game · auto · view · sound / 기록: flow · review · stats / 도움말: holdem · bj · slots · cage */
const TABS = { settings: 'game', log: 'flow', coach: 'holdem' };
function tab(name, k) {
  const el = $(name); TABS[name] = k; el.dataset.tab = k;
  for (const b of el.querySelectorAll('[role=tab]')) { const on = b.dataset.tab === k; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('pane-' + b.dataset.tab).hidden = !on; }
  if (name !== 'log' || el.hidden) return;
  /* 복기와 전적을 읽는 동안에는 다음 판으로 저절로 넘어가지 않는다 */
  if (k === 'flow') { if (document.body.dataset.sheet === 'log') delete document.body.dataset.sheet; const l = $('logList'); l.scrollTop = l.scrollHeight; }
  else { document.body.dataset.sheet = 'log'; (k === 'review' ? Review : Stats).draw($('pane-' + k)); $('pane-' + k).scrollTop = 0; }
}
let seatOnly = false;                                 // 자리만 고르러 연 설정: 테이블·인원·자리 세 줄만 한 화면에 보이고, 자리를 고르면 닫힌다
/* at: 설정 = 보여 줄 줄의 id('seatMap' 등) 또는 탭 이름, 기록·도움말 = 탭 이름 */
function open(name, at) {
  if (window.Phone && Phone.isOpen && !Phone.lending) Phone.close(true);      // 폰이 빌려 간 화면(설정·기록)부터 제자리로
  const el = $(name), was = el.hidden;
  if (!was && !at) return;
  for (const n in SHEETS) if (n !== name) close(n, true);
  el.hidden = false;
  $(SHEETS[name]).setAttribute('aria-expanded', 'true');
  if (name === 'settings') {
    seatOnly = at === 'seatMap'; document.body.dataset.sheet = 'settings'; syncControls(); const row = at && $(at) && $(at).closest('.row');
    el.classList.toggle('pick', seatOnly); el.querySelector('h2').textContent = !seatOnly ? '설정' : $('rowStake').hidden ? '자리 고르기' : '자리 · 테이블';
    tab(name, row ? row.closest('[role=tabpanel]').id.slice(5) : at || TABS[name]);
    if (row) { if (seatOnly) $('pane-game').scrollTop = 0; else row.scrollIntoView({ block: 'center' }); const f = $(at).querySelector('[tabindex="0"]'); if (f) f.focus({ preventScroll: true }); } else { $('pane-' + TABS[name]).scrollTop = 0; $('tab-' + TABS[name]).focus({ preventScroll: true }); }
  } else if (name === 'log') { if (at === 'review') Review.latest(); tab(name, at || TABS[name]); }
  else { document.body.dataset.sheet = name; tab(name, at || Lounge.here || 'holdem'); $('pane-' + TABS[name]).scrollTop = 0; $('tab-' + TABS[name]).focus({ preventScroll: true }); }      // 읽는 동안 다음 판으로 넘어가지 않는다
}
function toggle(name) { if (isOpen(name)) close(name); else open(name); }

function bindShell() {
  for (const name in TABS) {
    const bs = [...$(name).querySelectorAll('[role=tab]')];
    bs.forEach((b, i) => {
      b.onclick = () => { if (b.dataset.tab === 'review') Review.latest(); tab(name, b.dataset.tab); };
      b.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); const n = bs[(i + d + bs.length) % bs.length]; n.click(); n.focus(); });
    });
  }
  for (const name in SHEETS) $(SHEETS[name]).onclick = () => toggle(name);
  $('bjGo').addEventListener('click', () => close('log', true));      // 게임 메뉴·친구 창도 같은 자리라 기록 위에 겹친다
  document.addEventListener('click', e => {
    const b = e.target.closest ? e.target.closest('[data-close]') : null;
    if (b) close(b.dataset.close);
  });
  /* 설정과 도움말은 바깥을 누르면 닫힌다(기록은 열어 둔 채 게임을 할 수 있다). 창을 닫으려고 누른 그 한 번이 뒤에 있던
     폴드 단추나 내 카드까지 누르지 않게 삼킨다 — 게임 메뉴와 친구 창도 같다. 위쪽 도구 단추는 바로 듣는다 */
  let eat = 0;
  addEventListener('pointerdown', e => {                       // 다른 창들이 스스로 닫히기 전에 먼저 본다
    const t = e.target, out = n => { const p = $(n); return p && !p.hidden && !p.contains(t) && !p.closest('#phone'); };      // 폰 안에 들어가 있는 설정은 바깥을 눌러 닫지 않는다
    eat = !$('top').contains(t) && !$('overlay').contains(t) && ['settings', 'coach', 'gameMenu', 'party'].some(out) ? performance.now() : 0;
  }, true);
  document.addEventListener('pointerdown', e => {
    for (const n of ['settings', 'coach']) if (isOpen(n) && !$(n).contains(e.target) && !$(SHEETS[n]).contains(e.target) && !$(n).closest('#phone')) close(n, true);
    if (eat) e.stopPropagation();
  }, true);
  addEventListener('click', e => { if (eat && performance.now() - eat < 1000) { e.preventDefault(); e.stopPropagation(); } eat = 0; }, true);

  const flip = (id, key) => { $(id).onclick = () => set(key, key === 'reduced' ? !P3D.reduced : !S[key]); };
  flip('setSound', 'sound'); flip('setMusic', 'music'); for (const b of document.querySelectorAll('[data-flip]')) b.onclick = () => set(b.dataset.flip, !S[b.dataset.flip]); flip('setLean', 'lean'); flip('setReduced', 'reduced'); flip('setCounter', 'counter');
  $('muteBtn').onclick = () => { set('sound', !S.sound); Game.toast(S.sound ? '소리 켬' : '소리 끔'); };
  $('setMusicVol').oninput = e => set('musicVol', +e.target.value / 100);
  $('musicNext').onclick = () => { Music.next(); nowPlaying(); };
  setInterval(() => { if (isOpen('settings')) nowPlaying(); }, 300);
  $('setVol').oninput = e => set('volume', +e.target.value / 100);
  const seg = (id, key, conv) => {
    const g = $(id);
    g.onclick = e => { const b = e.target.closest ? e.target.closest('button') : null; if (b) set(key, conv(b.dataset.v)); };
    g.addEventListener('keydown', e => {                     // 라디오 묶음: 화살표로 옮긴다
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const bs = [...g.children].filter(b => !b.disabled), i = bs.indexOf(document.activeElement), n = bs[(i + d + bs.length) % bs.length];
      set(key, conv(n.dataset.v)); n.focus();
    });
  };
  seg('setQuality', 'quality', String); seg('setSpeed', 'speed', Number); seg('setFollow', 'follow', Number); seg('setBlinds', 'blinds', String); seg('setMode', 'mode', String); seg('setSeats', 'seats', Number); seg('setStake', 'stake', Number);
  $('seatMap').addEventListener('keydown', e => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0; if (!d) return;
    e.preventDefault(); e.stopPropagation(); set('chair', (S.chair + d + S.seats) % S.seats);
  });
  $('setCoach').onclick = () => open('coach');
  /* 새 게임: 치던 칩을 거두는 일이라 한 번 더 묻는다(토너먼트를 접는 일은 game.js 가 창으로 묻는다) */
  let sure = 0; const rs = $('setRestart'), rt = rs.textContent, unsure = () => { clearTimeout(sure); sure = 0; rs.textContent = rt; };
  rs.onclick = () => {
    if (sure || Game.tourney.on) { unsure(); close('settings'); Game.requestRestart(); return; }
    rs.textContent = '한 번 더 누르면 새로 시작'; sure = setTimeout(unsure, 4000);
  };

  /* 초점 테두리는 자판으로 다닐 때만: 창이 뜨며 단추에 저절로 초점이 갈 때 흰 테두리가 번쩍이지 않게 */
  addEventListener('keydown', () => document.body.classList.add('keys'), true); addEventListener('pointerdown', () => document.body.classList.remove('keys'), true);
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target, tag = t && t.tagName;
    if (e.key === 'Escape') { if (close('settings') || close('coach') || close('log')) e.preventDefault(); return; }
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && t.type !== 'range') || !$('overlay').hidden) return;
    const k = e.key.toLowerCase();
    if (k === 'l') toggle('log');
    else if (k === '?' || k === 'h') toggle('coach');
    else if (k === 'm') $('muteBtn').click();
  });
  /* 친구 창도 Esc 로 닫는다(이름을 적는 중에도) */
  addEventListener('keydown', e => { const p = $('party'); if (e.key !== 'Escape' || !p || p.hidden) return; e.preventDefault(); e.stopPropagation(); Net.panel(false); $('bjGo').focus({ preventScroll: true }); }, true);
  /* 카드를 쪼기 시작했으면 도움말은 비켜 준다 */
  document.body.classList.toggle('new', !store.get('p3d.sqzN'));      // 아직 한 번도 쪼아 보지 않았다
  P3D.onFrame(() => { if (!Squeeze.active) return; if (isOpen('coach')) close('coach', true); document.body.classList.remove('new'); });

  if (window.matchMedia) {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    systemReduced = mq.matches;
    const on = () => { systemReduced = mq.matches; if (S.reduced === null) { apply('reduced'); syncControls(); } };
    if (mq.addEventListener) mq.addEventListener('change', on); else if (mq.addListener) mq.addListener(on);
  }
}

function start(saved) {
  saved = saved || {};
  loadSettings(saved);
  P3D.setSeats(S.seats, S.chair); Game.opts.seats = S.seats; Game.opts.chair = S.chair;
  Scene3D.build();
  painted(() => { Boot.to(0.88, 0.1, 4); painted(() => seat(saved)); });      // 긴 일 바로 뒤에는 한 장을 그린 다음에 줄의 목표를 바꾼다(바로 바꾸면 줄이 뒤로 튄다)
}
function seat(saved) {
  Sfx.init();
  View.init(); View.seat();
  Dealer.init();
  const kept = saved.chips ? (saved.who ? saved.who.indexOf(0) : 0) : -1, sit = /[?&]seat=1\b/.test(location.search || '');
  Wallet.load(saved.wallet, kept >= 0 && S.mode !== 'tourney' ? saved.chips[kept] : undefined); if (saved.stale) Wallet.refund(saved.stale); const had = Wallet.cash; let filled = 0;
  Stats.load(saved.life);
  Game.opts.stake = S.stake; Game.opts.mode = S.mode; if (kept < 0) { S.stake = Game.fitStake(); save(); }
  Game.init(saved.chips ? saved : null);
  /* 처음 여는 것이면 카운터에서 칩부터 바꾼다. 카운터를 끄면 바로 앉는다 */
  if (kept < 0) { const me = Game.players[0]; if (S.counter && !sit) { me.chips = 0; Chips.setStack(me.stackGroup, 0); Game.enter = 'cage'; } else if (S.mode !== 'tourney') { if (!Wallet.pick(Game.BB)) filled = Wallet.fill(); me.chips = Wallet.buy(Wallet.pick(Game.BB)); Chips.setStack(me.stackGroup, me.chips); } }
  else if (!sit && ['cage', 'bj', 'slots'].includes(saved.here)) Game.enter = saved.here;      // 다른 자리에 가 있던 중이면 그 자리에서 잇는다
  Lounge.init();
  P3D.onFrame((dt, now) => Scene3D.update(dt, now));
  bindShell();
  for (const k in DEF) if (S[k] !== DEF[k]) apply(k);          // 기본값은 각 모듈이 이미 그 상태다
  document.body.classList.toggle('reduced', P3D.reduced);
  syncControls();
  /* 새 버전이 올라와도 칩과 판 수는 유지 (진행 중인 판의 베팅은 돌려줌) */
  const hot = window.claude && window.claude.hot, table = () => {
    const o = Net.solo;                                        // 친구 테이블에 있으면 혼자 치던 자리를 남긴다
    return Object.assign(o ? { chips: o.at, who: o.who, dealer: o.dealer, handNo: o.handNo, stats: o.stats, game: o.game }
      : { chips: Game.players.map(p => p.chips + Game.staked(p)), who: Game.players.map(p => p.id), dealer: Game.dealer, handNo: Game.played, stats: Game.stats, game: Game.saveState(), here: Lounge.spot || undefined, back: Game.staked(Game.players[0]) || 0 }, { wallet: Wallet.state() });
  };
  if (hot && hot.snapshot) hot.snapshot(() => Object.assign(table(), { settings: S, life: Stats.state(), coachSeen }));
  /* 내 칩이 테이블에 있는 동안 2초마다, 그리고 페이지를 떠날 때 적어 둔다 */
  const keep = () => {
    if (!Net.solo) { const p = Game.players[0]; Wallet.live = p.chips + Game.staked(p); }
    const t = table(), i = t.who.indexOf(0); store.set(TABLE_KEY, t.chips[i] > 0 ? JSON.stringify(Object.assign(t, { at: Date.now() })) : '');
  };
  Game.keep = keep; setInterval(keep, 2000); addEventListener('pagehide', keep); document.addEventListener('visibilitychange', keep);
  P3D.start();
  const news = kept >= 0 && saved.back > 0 ? '끊긴 판 무효 · 칩 +' + Game.fmt(Math.round(saved.back))      // 판 도중에 앱이 꺼졌거나 새 버전이 올라왔다
    : saved.stale ? '지난 토너먼트 참가비 환불 +' + Game.fmt(saved.stale) : saved.stale === 0 ? '지난 토너먼트 종료'
    : kept < 0 && Wallet.returned > 0 ? '지난번 칩 지갑으로 +' + Game.fmt(Wallet.returned) : '', cage = Game.enter === 'cage';
  Game.run();
  if (news) if (cage) Counter.tell(news); else Game.toast(news);      // 카운터에서는 직원의 얼굴 위가 아니라 단추 위의 안내 줄에
  if (filled) Game.toast('지갑 +' + Game.fmt(filled));
  Net.back();
  Scene3D.warm();                                              // 게임 중 끊기지 않게 셰이더를 미리 만든다
  requestAnimationFrame(() => { for (const i of ['boot', 'fail']) { const e = $(i); if (e) e.remove(); } });      // 첫 장면을 그린 바로 뒤에 '준비하고 있어요'를 치운다
}

/* 얼마 전까지 치던 테이블: 캐시 게임은 세 시간(그 뒤에는 칩이 지갑에 들어가 있고 카운터에서 시작한다), 토너먼트는 이틀까지 */
function resume() {
  try {
    const t = JSON.parse(store.get(TABLE_KEY) || 'null'), age = t && Date.now() - t.at, me = t && t.who.indexOf(0);
    if (t && age > -864e5 && age < (t.game.tourney || t.game.ticket ? 48 : 3) * 36e5 && t.chips[me] > 0 && t.chips.length === t.who.length && t.chips.every(c => Number.isInteger(c) && c >= 0)) { t.again = true; return t; }
    if (t && t.game && (t.game.ticket || t.game.tourney && !t.game.tourney.ended)) { store.set(TABLE_KEY, ''); return { stale: t.game.ticket || !t.handNo ? Game.FEE : 0 }; }      // 이틀이 지난 대회. 한 판도 안 쳤으면 참가비를 돌려준다
  } catch (e) {}
  return {};
}
window.App = { settings: S, set, open, close, toggle };
/* 로딩 화면(index.html 의 Boot)에 한 단계가 끝났음을 알리고, 그 숫자가 화면에 한 번 그려진 뒤에(숨은 탭에서는 0.12초 뒤) 다음 단계를 잇는다 */
const Boot = window.Boot || { to() {} };
function painted(fn) { let ran = false; const run = () => { if (!ran) { ran = true; fn(); } }; requestAnimationFrame(() => requestAnimationFrame(run)); setTimeout(run, 120); }
/* 시작하기 전에 지난번에 구워 둔 방의 환경맵을 읽어 온다(scene.js 의 preload: 길어야 0.4초, 없거나 막혀 있으면 바로 넘어간다) */
const hot = window.claude && window.claude.hot, begin = d => start(d && d.chips ? d : Object.assign(resume(), d));
const go = d => { let ran = false; const run = () => { if (!ran) { ran = true; Boot.to(0.74, 0.12, 5); painted(() => begin(d)); } }; try { Scene3D.preload().then(run, run); } catch (e) { run(); } };
if (hot && hot.ready) hot.ready(go); else go(hot && hot.data);
})();
/* 아이폰 앱: 화면을 누르기 전에도 소리가 나게 소리 문맥을 먼저 깨운다(웹에서는 브라우저가 막으므로 하지 않는다) */
if (window.webkit && webkit.messageHandlers && webkit.messageHandlers.haptic) { const poke = () => { try { if (window.Sfx && Sfx.init) Sfx.init(); dispatchEvent(new Event('p3dwake')); } catch (e) { /* 소리 없이 */ } }; for (const t of [0, 600, 1500, 3000, 6000]) setTimeout(poke, t); }
