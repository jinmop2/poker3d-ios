/* music.js — 방에 흐르는 배경 음악.  전역: Music
 *
 *   Music.enabled / Music.volume(0~1)      설정(App)이 넣는다
 *   Music.next()                           다음 곡으로 부드럽게 넘긴다
 *   Music.now → {title, by} | null         지금 흐르는 곡
 *   Music.skipping / Music.failed          다음 곡으로 넘기는 중 / 곡을 받지 못해 쉬는 중(설정 화면이 읽는다)
 *
 * 곡은 music/ 폴더의 mp3 다(TRACKS). 한 번에 한 곡만 받아 두고, 끝나기 전에 다음 곡과 겹쳐 넘긴다(FADE).
 * 소리는 Sfx 의 출력 앞에 물린다 → 전체 음량·음소거가 그대로 먹고, 아이폰에서도 음량이 조절된다(audio.volume 은 아이폰에서 안 먹는다).
 * 아이폰은 손으로 누른 순간에 한 번이라도 틀어 본 재생기만 나중에 저절로 틀 수 있다 → 재생기 둘을 첫 터치에 소리 없이 깨워 두고 곡마다 번갈아 쓴다.
 * 올인으로 남은 카드를 깔 때는 음악을 낮추고 먹먹하게 해 긴장을 준다.
 */
(() => {
if (window.Music) { try { window.Music.enabled = false; } catch (e) {} }      // 새 버전을 같은 창에서 이어받을 때: 앞 음악이 겹쳐 흐르지 않게
const KM = 'Kevin MacLeod', HZ = 'HoliznaCC0';
const TRACKS = [
  { file: 'music/night-in-venice.mp3', title: 'Night in Venice', by: KM },
  { file: 'music/martini-sunset.mp3', title: 'Martini Sunset', by: KM },
  { file: 'music/bass-meant-jazz.mp3', title: 'Bass Meant Jazz', by: KM },
  { file: 'music/flutey-jazz.mp3', title: 'Flutey Jazz', by: KM },
  { file: 'music/holizna-jazz-2.mp3', title: 'Jazz 2', by: HZ },
  { file: 'music/holizna-jazz-4.mp3', title: 'Jazz 4', by: HZ },
];
const LEVEL = 0.55, FADE = 3.5;
let enabled = true, volume = 0.6, order = [], cur = null, busy = false, bus = null, fails = 0, failAt = 0, duck = -1, acc = 0, skip = false, hold = 0, shut = false;      // hold = 손길로 다시 튼 뒤 문맥이 깨어나기를 기다려 주는 때, shut = 아직 깨우지 못해 막힌 상태(다음 터치를 기다린다)

const speed = () => (window.P3D && P3D.speed) || 1;
function shuffle() {
  const last = order.last; order = TRACKS.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
  if (last === undefined) { order.splice(order.indexOf(0), 1); order.unshift(0); }      // 첫 곡은 색소폰이 있는 Night in Venice
  if (order.length > 1 && order[0] === last) order.push(order.shift());      // 같은 곡이 이어 나오지 않게
}
function makeBus(S) {                                    // 음악 전용 길: 곡 → 음량 → 먹먹하게 하는 필터 → 게임 출력
  const c = S.ctx, g = c.createGain(), lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = 0.4;
  g.gain.value = LEVEL * volume; g.connect(lp); lp.connect(S.out);
  return bus = { c, g, lp };
}
/* 재생기 둘(이어지는 곡끼리 겹쳐 넘기려고) */
const decks = [];
let quiet = '';
function silence() {                                     // 0.1초짜리 빈 소리
  const n = 800, b = new Uint8Array(44 + n).fill(128, 44), d = new DataView(b.buffer), w = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  w(0, 'RIFF'); d.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); w(36, 'data'); d.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
function unlock() {                                      // 터치·클릭·키 입력 안에서 불린다. 음악을 꺼 두었으면 건드리지 않는다(폰에서 듣고 있던 다른 음악이 끊긴다)
  if (!enabled || !(window.Sfx && Sfx.enabled)) return;
  if (cur && cur.el.paused && !cur.el.ended) { hold = performance.now() + 1500; const p = cur.el.play(); if (p && p.catch) p.catch(() => {}); }      // 전화·잠금·다른 앱에서 돌아온 뒤: 아이폰은 손길 안에서만 다시 틀어 준다
  while (decks.length < 2) { const el = new Audio(); el.preload = 'auto'; decks.push({ el, ok: false, on: false, src: null, g: null }); }
  for (const k of decks) {
    if (k.ok || k.on) continue;
    if (!k.el.src) k.el.src = quiet || (quiet = silence());
    const done = ok => { if (ok) { k.ok = true; shut = false; if (!k.on) k.el.pause(); } };
    try { const p = k.el.play(); if (p && p.then) p.then(() => done(true), () => {}); else done(true); } catch (e) {}
  }
}
const GESTURES = ['touchend', 'pointerup', 'click', 'keydown', 'p3dwake'];      // 계속 둔다: 멎은 음악을 다음 손길에서 다시 튼다
for (const g of GESTURES) addEventListener(g, unlock, { capture: true, passive: true });

function drop(t, secs) {
  if (!t || t.dead) return; t.dead = true;
  const c = bus.c; t.g.gain.cancelScheduledValues(c.currentTime); t.g.gain.setTargetAtTime(0, c.currentTime, secs / 4);
  setTimeout(() => { try { t.el.pause(); URL.revokeObjectURL(t.url); } catch (e) {} t.k.on = false; }, secs * 1000 + 200);
}
async function play() {
  const k = decks.find(d => !d.on); if (busy || !TRACKS.length || !bus || !k) return;
  busy = true; skip = false;
  try {
    if (!order.length) shuffle();
    const i = order[0], T = TRACKS[i];
    const r = await fetch(T.file); if (!r.ok) throw new Error('HTTP ' + r.status);
    const url = URL.createObjectURL(await r.blob()), el = k.el;
    if (!k.src) { k.src = bus.c.createMediaElementSource(el); k.g = bus.c.createGain(); k.src.connect(k.g); k.g.connect(bus.g); }
    const g = k.g, t0 = bus.c.currentTime; g.gain.cancelScheduledValues(t0); g.gain.setValueAtTime(0, t0);
    k.on = true; el.src = url;
    try { await el.play(); } catch (e) { k.on = false; URL.revokeObjectURL(url); el.src = quiet || (quiet = silence()); if (e && e.name === 'NotAllowedError') { k.ok = false; shut = true; } throw e; }
    k.ok = true; order.shift(); order.last = i;
    const t = bus.c.currentTime; g.gain.setTargetAtTime(T.gain || 1, t, cur ? FADE / 4 : 0.7);
    drop(cur, FADE); cur = { k, el, g, url, T }; fails = 0;
  } catch (e) { if (!shut) { fails++; failAt = performance.now(); order.shift(); } }
  busy = false;
}
function tick() {                                        // 0.25초마다: 이어 틀기·멈추기·긴장 낮추기
  const S = window.Sfx && Sfx.bus && Sfx.bus();
  if (!S || S.ctx.state !== 'running') { if (cur && !cur.el.paused && (!S || performance.now() > hold)) cur.el.pause(); return; }      // 숨은 탭·음소거
  if (!bus || bus.c !== S.ctx) makeBus(S);
  const want = enabled && speed() >= 0.5;
  if (!want) { if (cur) { drop(cur, 0.6); cur = null; } return; }
  if (cur && cur.el.paused && !cur.el.ended) cur.el.play().catch(() => {});
  const d = window.Game && Game.runout ? 1 : 0;
  if (d !== duck) { duck = d; const t = bus.c.currentTime; bus.lp.frequency.setTargetAtTime(d ? 650 : 20000, t, d ? 0.35 : 0.9); level(); }
  const left = cur ? cur.el.duration - cur.el.currentTime : 0;
  if (fails >= 4 && performance.now() - failAt > 45000) fails = 3;      // 잠깐 끊긴 통신 때문에 끝까지 조용해지지 않게 45초마다 다시 한 번
  if (!busy && !shut && fails < 4 && (skip || !cur || cur.el.ended || left < FADE)) play();      // skip: 두 곡이 겹쳐 흐르는 동안 또 눌렀으면 재생기가 비는 대로
}
function level() { if (bus) bus.g.gain.setTargetAtTime(LEVEL * volume * (duck === 1 ? 0.6 : 1), bus.c.currentTime, 0.25); }

window.Music = {
  tracks: TRACKS,
  get enabled() { return enabled; }, set enabled(b) { enabled = !!b; fails = 0; if (enabled) unlock(); tick(); },
  get volume() { return volume; }, set volume(v) { volume = Math.max(0, Math.min(1, +v || 0)); level(); },
  get now() { return cur ? { title: cur.T.title, by: cur.T.by } : null; },
  next() { fails = 0; if (enabled && bus) { skip = true; play(); } },
  get skipping() { return enabled && (skip || busy); }, get failed() { return enabled && fails > 3; },
  _dbg: { get cur() { return cur; }, get bus() { return bus; }, get fails() { return fails; } },
};
P3D.onFrame(dt => { acc += dt; if (acc >= 250) { acc = 0; tick(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && cur) cur.el.pause(); });
})();
