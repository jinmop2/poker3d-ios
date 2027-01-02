/* audio.js — 게임의 모든 소리(전부 Web Audio 합성, 외부 파일 없음).  전역: Sfx
 *
 *   Sfx.init()                    첫 사용자 입력 때 AudioContext 를 만들고, 켜져 있으면 방 배경음도 시작한다
 *   Sfx.play(name, opt)           opt = { vol(0~1, 기본 1), pos(Vector3 월드 좌표) 또는 pan(-1~1), delay(ms), rate(0.5~2) }
 *   Sfx.setEnabled(bool) / Sfx.enabled     끄면 배경음·예약된 소리·음성까지 즉시 멎는다
 *   Sfx.ambient(bool)             방 안 배경음(아주 옅은 공조기 바람만) 켜고 끄기
 *   Sfx.clip(buf, opt)            밖에서 받은 소리 조각(voices.js 의 사람 목소리)을 같은 자리·울림·음소거 길로 낸다. opt 는 clip 의 주석
 *
 * 소리 이름 — 모든 소리는 "호출한 순간 = 닿는 순간"이다(움직임이 끝날 때 나야 하면 delay 로 늦춘다).
 *  카드
 *   cardDeal   카드 한 장을 펠트 위로 던짐: 손끝 튕김 → 옅은 바람 → 착지·미끄러짐   opt.ms = 움직임 길이(기본 420), opt.land = 펠트에 닿는 때(ms)
 *   cardFlip   카드 뒤집기: 들림 → '휙' → 펠트에 '탁'                         opt.ms = '탁'까지의 시간(기본 약 95)
 *   cardSlide  카드 밀기(먹으로 걷기·번 카드)                                 opt.ms (기본 380)
 *   fold       내 카드 두 장을 앞으로 툭 밀어 버림                            opt.ms (기본 260)
 *   cardPull   덱에서 한 장을 '쫙' 뽑음                                      opt.ms (기본 90), opt.amt = 세기 0~1
 *   cardWhip   손목을 꺾어 내리꽂는 '휙'                                    opt.ms (기본 190)
 *   cardSlap   펠트에 '착!' 내리꽂음                                         opt.ms = '착'까지(기본 0), opt.amt = 세기 0~1
 *   cardSpread 묶음을 '쫘악' 펼침                                            opt.ms (기본 170), opt.n = 장수
 *   cardSnap   쪼던 카드를 놓아 탁 덮임(잦아드는 잔타 포함)
 *   cardBend   카드를 휘는 잔소리. 끌 때마다 마음껏 불러도 된다(안에서 초당 6~14번으로 솎음)  opt.amt = 휜 정도 0~1
 *   shuffle    리플 셔플 한 번: 리플 → 브리지 → 덱 정리 두드림 (약 1.3초)        opt.ms = 전체 길이
 *   riffle     리플만(양 엄지에서 25장 안팎씩 맞물림)  opt.ms (기본 420)       bridge  브리지만  opt.ms (기본 300)
 *   deckTap    덱 모서리를 펠트에 두드려 가지런히  opt.n = 횟수(기본 1~2)      cut     덱 떼기(두 뭉치 내려놓기)
 *  칩(클레이)
 *   chipFelt   칩 한 개가 펠트에 떨어짐            chipClick  칩이 칩에 부딪힘
 *   chipBet    칩 몇 개를 던져/내려놓음  opt.n = 칩 개수(기본 3~6)
 *   chipStack  칩 더미를 한 번에 내려놓음  opt.n = 칩 개수(기본 6~14)
 *   chipPush   칩 더미를 펠트 위로 밀어 넣음(올인 등)  opt.ms (기본 300)
 *   chipsCollect 베팅을 팟으로 쓸어 모음  opt.ms (기본 420), opt.n = 칩 개수
 *   chipsWin   팟을 승자 앞으로 밀어 줌  opt.ms (기본 650), opt.n = 칩 개수
 *   chipRiffle 칩 두 더미를 손가락으로 맞물리는 손장난  opt.n = 반복 횟수(기본 1), opt.ms = 맞물리는 동안(기본 100~170)
 *  테이블·방
 *   check      패딩된 테이블을 손마디로 두 번 두드림       button   딜러 버튼 내려놓기
 *   turn       내 차례 알림(작은 종을 살짝. Sfx.turnCue = 'tap' 이면 딜러의 손끝 두드림)
 *   dealerTap  딜러가 손끝으로 펠트를 가볍게 톡톡          chair    의자를 물리고 앉음
 *   glass      잔 부딪히는 소리                          win / lose  방 안의 옅은 반응(징글 아님)
 *  모르는 이름은 별칭·접두어(chip…, card…)로 가장 가까운 소리를 내고, 그래도 없으면 조용히 무시한다.
 *
 * 추가 옵션: opt.ms(위 참고. 트윈에 준 ms 와 같은 값 — P3D.speed 는 안에서 곱한다), opt.n, opt.amt,
 *           opt.wet(잔향 배율, 기본 1), opt.lp(저역 통과 Hz — 먼 소리·가려진 소리)
 * 공간: pos 를 주면 듣는 이(P3D.CAM_POS, -z 를 봄. Sfx.followCamera 가 true(기본)면 실제 카메라 위치·고개 방향) 기준으로
 *       좌우 팬·거리 감쇠·거리에 따른 고음 감쇠를 건다. 잔향은 거리와 거의 무관하므로 멀수록 방 울림이 도드라진다.
 *       pos·pan 이 없으면 소리마다 정해 둔 자리(셔플=덱, cardSnap=내 카드 …) 또는 테이블 한가운데로 본다.
 * 시간: delay·ms 는 게임 시간(ms)이며 P3D.speed 를 곱해 쓴다. P3D.speed < 0.5(테스트 빨리 감기)면 아무 소리도 내지 않는다.
 *
 * 그 밖의 공개 API
 *   Sfx.names                     play 할 수 있는 이름 배열
 *   Sfx.volume (get/set 0~1)      전체 음량
 *   Sfx.turnCue = 'bell' | 'tap'  Sfx.followCamera = true | false
 *   Sfx.stats() → {state, voices, nodes, peakNodes, played, ambient}   살아 있는 소리·노드 수(누수 점검용)
 *   Sfx.debugRender(name, opt) → Promise<Float32Array>
 *        같은 그래프를 OfflineAudioContext 로 그린 모노 믹스. 결과 배열에 .sampleRate, .left, .right 가 붙는다.
 *        opt 는 play 와 같고 추가로 seed(난수 고정), secs(그릴 길이), sampleRate, stack(같은 소리를 n번 겹침 — 리미터 시험).
 *        name 'ambience' 는 배경음(바탕 + 험 + 먼 소리)을, 'bed' 는 되풀이되는 바탕 버퍼(left = 말소리, right = 공조기)를 돌려준다.
 *
 * 구조: 짧은 타격음(칩 '딱', 카드 '틱', 노크 …)은 물리 모형(감쇠 모드 + 걸러 낸 잡음)으로 미리 만들어 둔 알갱이를
 *       재생할 때마다 높이·세기·간격을 흩뜨려 한 버퍼에 섞고(노드 1개), 마찰·바람 같은 결은 잡음 + 움직이는 필터로 낸다.
 *       소리 → [고음 선반 → 팬] → 건음 + 잔향(합성 임펄스 응답) → 컴프레서 → 소프트 클립(절대 0.95 를 넘지 않음) → 출력
 */
(function () {
'use strict';
if (window.Sfx && window.Sfx._dispose) { try { window.Sfx._dispose(); } catch (e) {} }   // 핫 리로드: 이전 문맥 정리

const TAU = Math.PI * 2, HALF_PI = Math.PI / 2;
let rnd = Math.random;                                   // debugRender 가 seed 를 받으면 잠시 바꿔 끼운다
const R = (a, b) => a + (b - a) * rnd();
const RI = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const chance = p => rnd() < p;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const gameSpeed = () => { const p = window.P3D; return p && typeof p.speed === 'number' ? p.speed : 1; };
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ═════════ 알갱이: 한 번의 접촉을 물리 모형으로 만든 짧은 파형(Float32Array, 최대값 1) ═════════ */
function biquad(d, sr, type, f, q) {
  const w = TAU * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al, a1 = -2 * cs / a0, a2 = (1 - al) / a0;
  let b0, b1, b2;
  if (type === 'lp') { b1 = (1 - cs) / a0; b0 = b2 = b1 / 2; }
  else if (type === 'hp') { b1 = -(1 + cs) / a0; b0 = b2 = -b1 / 2; }
  else { b0 = al / a0; b1 = 0; b2 = -b0; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) { const x = d[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y; }
}
/* 감쇠하는 진동 모드 하나. drop > 0 이면 두드린 직후 음높이가 내려앉는다(펠트·패딩 위 타격) */
function addMode(d, sr, f, tau, amp, att, drop, dropTau) {
  att = att || 0.00015;
  const w = TAU * f / sr; let ph = rnd() * TAU;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr, e = Math.exp(-t / tau);
    if (e < 2e-4) break;
    d[i] += amp * e * (t < att ? t / att : 1) * Math.sin(ph);
    ph += drop ? w * (1 - drop + drop * Math.exp(-t / dropTau)) : w;
  }
}
/* 걸러 낸 잡음 한 겹. 필터를 거치면 세기가 달라지므로 겹마다 최대값을 amp 로 맞춘 뒤 섞는다 */
function addNoise(d, sr, o) {
  const att = o.att || 0.00015, n = Math.min(d.length, Math.ceil((att + o.tau * 8) * sr) + 16), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / sr; x[i] = (rnd() * 2 - 1) * Math.exp(-t / o.tau) * (t < att ? t / att : 1); }
  if (o.bp) biquad(x, sr, 'bp', o.bp, o.q || 0.8);
  if (o.lp) biquad(x, sr, 'lp', o.lp, 0.7);
  if (o.hp) biquad(x, sr, 'hp', o.hp, 0.7);
  let m = 0; for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > m) m = a; }
  if (m > 0) { const k = o.amp / m; for (let i = 0; i < n; i++) d[i] += x[i] * k; }
}
function finish(d, sr, hp) {
  const n = d.length, f = Math.floor(n * 0.3); let m = 0;
  if (hp) biquad(d, sr, 'hp', hp, 0.7);                   // 걸러 낸 잡음이 남기는 느린 출렁임(들리지 않는 저역)을 뺀다
  for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
  for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); if (a > m) m = a; }
  if (m > 0) for (let i = 0; i < n; i++) d[i] /= m;
  return d;
}
const blank = (sr, secs) => new Float32Array(Math.ceil(secs * sr));

/* 클레이 칩끼리 '딱': 지름 39mm 원판의 첫 굽힘 모드가 2~3.5kHz, 점토 복합재라 수 ms 안에 죽는다. bright 0~1 */
function gChip(sr, br) {
  const d = blank(sr, 0.034), f1 = R(2250, 3250) * (0.92 + 0.16 * br);
  addMode(d, sr, f1, R(0.0020, 0.0034), 1);
  addMode(d, sr, f1 * R(1.48, 1.82), R(0.0013, 0.0022), R(0.35, 0.6));
  addMode(d, sr, f1 * R(2.3, 2.75), R(0.0008, 0.0014), R(0.1, 0.25) * (0.3 + br));
  addMode(d, sr, R(950, 1500), R(0.002, 0.0036), R(0.22, 0.42));                               // 묵직한 '톡' 몸통
  addNoise(d, sr, { amp: R(0.7, 1.05), att: 0.00012, tau: R(0.0009, 0.002), bp: R(2500, 4400), q: 0.8 });   // 맞닿는 순간의 거친 면
  biquad(d, sr, 'lp', 5000 + 3800 * br, 0.7);
  return finish(d, sr, 600);
}
/* 가벼운 물건이 펠트에 '폭': 패딩이 받아 내는 낮은 울림 + 천에 닿는 짧은 잡음 */
function gThud(sr) {
  const d = blank(sr, 0.11), w = rnd();
  addMode(d, sr, R(175, 230) - 45 * w, R(0.011, 0.017) + 0.007 * w, 1, 0.0012, 0.3, 0.012);
  addMode(d, sr, R(380, 520), R(0.006, 0.01), R(0.25, 0.45), 0.0008);
  addNoise(d, sr, { amp: R(0.45, 0.65), att: 0.0005, tau: R(0.004, 0.008), lp: R(450, 750) });
  addNoise(d, sr, { amp: R(0.12, 0.22), att: 0.0003, tau: 0.003, bp: R(900, 1500), q: 0.7 });
  return finish(d, sr, 60);
}
/* 손마디로 패딩된 테이블을 두드림: 상판 합판의 낮은 모드들, 높은 성분은 패딩이 거의 다 먹는다 */
function gKnock(sr) {
  const d = blank(sr, 0.24);
  addMode(d, sr, R(98, 128), R(0.03, 0.042), 0.32, 0.002, 0.35, 0.018);                       // 폰 스피커에서는 안 들리고 이어폰에서만 쿵쿵대는 대역이라 낮게
  addMode(d, sr, R(205, 255), R(0.02, 0.03), R(0.52, 0.72), 0.0015);                           // 작은 스피커에서도 살아남는 대역
  addMode(d, sr, R(350, 440), R(0.012, 0.018), R(0.35, 0.5), 0.001);
  addMode(d, sr, R(580, 760), R(0.006, 0.01), R(0.12, 0.22), 0.0006);
  addNoise(d, sr, { amp: R(0.3, 0.45), att: 0.0004, tau: R(0.003, 0.006), lp: R(1200, 1800) });   // 살갗과 천
  return finish(d, sr, 45);
}
/* 손끝으로 펠트를 톡: 노크보다 가볍고 조금 높다 */
function gTap(sr) {
  const d = blank(sr, 0.12);
  addMode(d, sr, R(170, 220), R(0.015, 0.022), 0.5, 0.002, 0.2, 0.01);
  addMode(d, sr, R(330, 420), R(0.008, 0.013), R(0.25, 0.4), 0.001);
  addNoise(d, sr, { amp: R(0.32, 0.48), att: 0.0006, tau: R(0.004, 0.007), bp: R(700, 1200), q: 0.6 });
  addNoise(d, sr, { amp: R(0.05, 0.1), att: 0.0002, tau: 0.002, bp: R(2200, 3000), q: 0.7 });       // 손톱 끝
  return finish(d, sr, 60);
}
/* 카드 모서리 '틱'(리플에서 한 장이 떨어짐): 코팅 종이라 울림 없이 넓은 대역의 아주 짧은 잡음 */
function gTick(sr, br) {
  const d = blank(sr, 0.026);
  addNoise(d, sr, { amp: 1, att: 0.00008, tau: R(0.0007, 0.0016), bp: R(2800, 5200) * (0.75 + 0.4 * br), q: R(0.55, 0.85) });
  addNoise(d, sr, { amp: R(0.3, 0.5), att: 0.0002, tau: R(0.002, 0.0035), bp: R(850, 1500), q: 1.2 });    // 종이 몸통
  addNoise(d, sr, { amp: R(0.1, 0.22), att: 0.0004, tau: R(0.004, 0.007), lp: R(300, 450) });           // 더미에 닿는 낮은 기운
  addMode(d, sr, R(1700, 2600), R(0.0007, 0.0012), R(0.12, 0.28));
  biquad(d, sr, 'lp', 8500 + 4500 * br, 0.7);
  return finish(d, sr, 160);
}
/* 카드 한 장이 펠트/다른 카드 위에 '탁' 눕는 소리 */
function gSnap(sr) {
  const d = blank(sr, 0.075);
  addNoise(d, sr, { amp: 1, att: 0.0001, tau: R(0.0022, 0.004), bp: R(2400, 4200), q: 0.55 });
  addNoise(d, sr, { amp: R(0.5, 0.7), att: 0.0003, tau: R(0.005, 0.008), bp: R(700, 1200), q: 0.9 });
  addNoise(d, sr, { amp: R(0.16, 0.26), att: 0.0008, tau: R(0.006, 0.01), lp: R(280, 420) });           // 펠트의 '폭'
  addMode(d, sr, R(1500, 2300), R(0.0012, 0.002), R(0.15, 0.3));
  return finish(d, sr, 110);
}
/* 카드 면 전체가 펠트에 한꺼번에 '착': 모서리가 먼저 닿고 2ms 안팎 뒤에 면이 붙는다. 낮은 울림은 거의 없고 종이 몸통(1~2kHz)이 또렷하다 */
function gClap(sr) {
  const d = blank(sr, 0.06), n = Math.round(R(0.0014, 0.0024) * sr), b = blank(sr, 0.055), e = blank(sr, 0.012);
  addNoise(e, sr, { amp: R(0.35, 0.5), att: 0.0001, tau: R(0.0006, 0.001), bp: R(3600, 4800), q: 0.7 });       // 먼저 닿는 모서리
  addNoise(b, sr, { amp: 1, att: 0.00025, tau: R(0.0026, 0.0036), bp: R(2300, 3100), q: 0.7 });                 // 면이 붙는 순간
  addNoise(b, sr, { amp: R(0.55, 0.7), att: 0.0004, tau: R(0.0055, 0.0075), bp: R(1150, 1500), q: 1.1 });       // 종이 몸통
  addNoise(b, sr, { amp: R(0.16, 0.22), att: 0.0008, tau: R(0.009, 0.013), bp: R(3000, 4200), q: 0.6 });        // 밑에 깔린 공기가 새어 나감
  addMode(b, sr, R(560, 700), R(0.005, 0.007), R(0.2, 0.3), 0.0006);
  for (let i = 0; i < e.length; i++) d[i] += e[i];
  for (let i = 0; i < b.length && i + n < d.length; i++) d[i + n] += b[i];
  biquad(d, sr, 'lp', 9000, 0.7);
  return finish(d, sr, 220);
}
/* 덱(52장 뭉치) 모서리를 펠트에 '톡': 뭉치의 둔한 나무 같은 몸통 + 모서리들의 바삭함 */
function gDeck(sr) {
  const d = blank(sr, 0.12);
  addMode(d, sr, R(170, 220), R(0.012, 0.018), R(0.6, 0.75), 0.0012, 0.25, 0.012);
  addMode(d, sr, R(620, 880), R(0.005, 0.008), R(0.75, 0.95), 0.0004);
  addMode(d, sr, R(1400, 1900), R(0.0025, 0.004), R(0.3, 0.45));
  addNoise(d, sr, { amp: R(0.6, 0.8), att: 0.00015, tau: R(0.002, 0.0035), bp: R(2600, 3800), q: 0.7 });
  addNoise(d, sr, { amp: 0.3, att: 0.0004, tau: 0.006, lp: 500 });
  return finish(d, sr, 60);
}
/* 아크릴 딜러 버튼이 펠트에 놓임: 짧은 '딱'은 펠트에 눌려 금방 죽고 낮은 '툭'이 남는다 */
function gPuck(sr) {
  const d = blank(sr, 0.09);
  addMode(d, sr, R(200, 260), R(0.009, 0.013), R(0.7, 0.85), 0.001, 0.2, 0.01);
  addMode(d, sr, R(1500, 2100), R(0.003, 0.005), R(0.55, 0.75));
  addMode(d, sr, R(3300, 4300), R(0.0012, 0.002), R(0.15, 0.28));
  addNoise(d, sr, { amp: R(0.5, 0.65), att: 0.0002, tau: R(0.002, 0.004), bp: R(1200, 2200), q: 0.7 });
  addNoise(d, sr, { amp: 0.3, att: 0.0005, tau: 0.006, lp: 450 });
  return finish(d, sr, 60);
}
const POOL = {
  chipHi: [10, sr => gChip(sr, R(0.6, 1))], chipLo: [10, sr => gChip(sr, R(0, 0.4))],
  tick: [12, sr => gTick(sr, R(0.55, 1))], tickLo: [8, sr => gTick(sr, R(0, 0.4))],
  snap: [6, gSnap], clap: [8, gClap], thud: [6, gThud], knock: [6, gKnock], tap: [5, gTap], deck: [4, gDeck], puck: [4, gPuck],
};
const POOL_KEYS = Object.keys(POOL), POOLS = {};       // 표본율별 묶음. 라이브·오프라인 문맥이 함께 쓴다
function pool(E, key) {
  let p = E.pools[key];
  if (!p) { const def = POOL[key]; p = E.pools[key] = { list: [], last: -1, gen: def[1] }; for (let i = 0; i < def[0]; i++) p.list.push(def[1](E.sr)); }
  return p;
}
function grain(E, key) {
  const p = pool(E, key); let i = Math.floor(rnd() * p.list.length);
  if (i === p.last) i = (i + 1) % p.list.length;          // 같은 알갱이가 연달아 나오지 않게
  p.last = i; return p.list[i];
}

/* ═════════ 시퀀서: 알갱이 여러 개를 높이·세기·좌우를 달리해 한 스테레오 버퍼에 섞는다 ═════════
 * 리플 셔플처럼 클릭이 100개 넘는 소리도 노드 하나로 끝나고, 간격이 표본 단위로 정확하다. */
function Seq(E) { this.E = E; this.cap = Math.ceil(E.sr * 4.5); this.L = new Float32Array(this.cap); this.R = new Float32Array(this.cap); this.hi = 0; this.V = null; }
Seq.prototype.begin = function (V) {
  if (this.hi) { this.L.fill(0, 0, this.hi); this.R.fill(0, 0, this.hi); }
  this.hi = 0; this.V = V; return this;
};
Seq.prototype.add = function (key, t, gain, rate, pan) {
  const V = this.V, src = grain(this.E, key), L = this.L, Rr = this.R;
  rate = (rate || 1) * V.rate;
  let i0 = Math.round(t * V.tk * this.E.sr); if (i0 < 0) i0 = 0;
  let len = Math.floor((src.length - 1) / rate); if (i0 + len > this.cap) len = this.cap - i0;
  if (len <= 0) return;
  const a = ((pan || 0) + 1) * Math.PI / 4, gl = gain * Math.cos(a) * Math.SQRT2, gr = gain * Math.sin(a) * Math.SQRT2;
  for (let i = 0, p = 0; i < len; i++, p += rate) { const k = p | 0, s = src[k] + (src[k + 1] - src[k]) * (p - k); L[i0 + i] += s * gl; Rr[i0 + i] += s * gr; }
  if (i0 + len > this.hi) this.hi = i0 + len;
};
Seq.prototype.flush = function () {
  const n = this.hi, V = this.V;
  this.V = null;                                         // 끝난 소리의 노드를 붙잡고 있지 않게
  if (!n) return;
  const c = V.ctx, buf = c.createBuffer(2, n, this.E.sr), s = c.createBufferSource();
  buf.getChannelData(0).set(this.L.subarray(0, n)); buf.getChannelData(1).set(this.R.subarray(0, n));
  s.buffer = buf; s.connect(V.in); s.start(V.t);
  V.own(s, V.t + n / this.E.sr, 1);
};

/* ═════════ 엔진: 한 AudioContext 위의 공용 버퍼와 마스터 체인(라이브·오프라인이 같은 코드를 쓴다) ═════════ */
const REF = 0.6, ROLL = 0.55;                           // 거리 감쇠: REF m 안쪽은 그대로, 그 뒤로 완만한 역거리
const COMP_THR = -5, COMP_RATIO = 4, WET = 0.3, MAX_VOICES = 32;
/* 소프트 클립: 0.5 까지는 그대로, 그 위는 tanh 로 눌러 입력이 아무리 커도 0.95 를 넘지 않는다(입력축은 ±2) */
const CLIP = (() => { const n = 4097, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * 2, a = Math.abs(x); c[i] = (x < 0 ? -1 : 1) * (a <= 0.5 ? a : 0.5 + 0.45 * Math.tanh((a - 0.5) / 0.45)); } return c; })();

function noiseBuf(ctx, secs, felt) {
  const sr = ctx.sampleRate, n = Math.ceil(secs * sr), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  if (!felt) { for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1; return buf; }
  /* 마찰용 잡음: 섬유 결을 지나며 세기가 잘게 출렁인다(30Hz 안팎의 느린 무작위 포락선을 곱해 둔다) */
  let m = 0; const k = 1 - Math.exp(-TAU * 32 / sr);
  for (let i = 0; i < n; i++) { m += k * ((rnd() * 2 - 1) - m); d[i] = (rnd() * 2 - 1) * clamp(0.62 + m * 9, 0.15, 1.2); }
  return buf;
}
/* 방 임펄스 응답: 지수 감쇠 잡음 + 초기 반사 몇 개. 고음일수록 카펫·커튼·사람이 빨리 먹으므로 갈수록 어두워진다 */
function roomIR(ctx, secs, tau, pre) {
  const sr = ctx.sampleRate, n = Math.ceil(secs * sr), buf = ctx.createBuffer(2, n, sr), p0 = Math.floor(pre * sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch); let lp = 0, e = 0;
    for (let i = p0; i < n; i++) {
      const t = (i - p0) / sr, a = 0.75 * Math.exp(-t / (tau * 1.2)) + 0.1;
      lp += a * ((rnd() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t / tau) * Math.min(1, t / 0.004);
    }
    for (const r of [[0.0052, 0.9], [0.0108, -0.7], [0.0171, 0.6], [0.0254, -0.45], [0.0363, 0.3]]) {
      const i = Math.floor((r[0] * R(0.9, 1.1) + ch * 0.0009) * sr); if (i < n) d[i] += r[1] * 2.5;
    }
    const f = Math.floor(n * 0.15); for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
    for (let i = 0; i < n; i++) e += d[i] * d[i];
    const k = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) d[i] *= k;      // 에너지 1 로 맞춰 잔향 양을 WET 로만 정한다
  }
  return buf;
}
/* 무거운 준비물을 한 단계씩: 0 방 울림, 1·2 잡음 버퍼, 그 뒤는 알갱이 묶음. 라이브에서는 0.2초에 하나씩 */
function warmStep(E, i) {
  if (i === 0) E.rev.buffer = roomIR(E.ctx, 0.62, 0.075, 0.004);                 // RT60 약 0.5초: 카펫 깔린 작은 카드룸
  else if (i === 1) noiseOf(E, false); else if (i === 2) noiseOf(E, true);
  else if (i - 3 < POOL_KEYS.length) pool(E, POOL_KEYS[i - 3]);
  else return false;
  return true;
}
function noiseOf(E, felt) { return felt ? E.felt || (E.felt = noiseBuf(E.ctx, 2, true)) : E.noise || (E.noise = noiseBuf(E.ctx, 1.5, false)); }
function makeEngine(ctx, isLive, seeded) {
  const sr = ctx.sampleRate;
  const E = { ctx, sr, live: isLive, voices: [], nodes: 0, peak: 0, played: 0, next: {}, last: {}, warm: 0, amb: null,
    pools: seeded ? {} : (POOLS[sr] || (POOLS[sr] = {})) };
  E.noise = E.felt = null;                               // 처음 쓸 때(또는 한가할 때 미리) 만든다 → 첫 입력의 멈칫을 줄인다
  const comp = ctx.createDynamicsCompressor(), mk = ctx.createGain(), sh = ctx.createWaveShaper();
  E.dry = ctx.createGain(); E.rev = ctx.createConvolver(); E.wet = ctx.createGain(); E.pre = ctx.createGain(); E.out = ctx.createGain();
  E.rev.normalize = false;
  if (!isLive) warmStep(E, 0);
  E.wet.gain.value = WET;
  /* 여러 소리가 겹쳐 0.56 을 넘을 때만 누르는 컴프레서(무릎 0 → 자동 보정 이득이 식으로 정해져 정확히 되돌릴 수 있다) */
  comp.threshold.value = COMP_THR; comp.knee.value = 0; comp.ratio.value = COMP_RATIO; comp.attack.value = 0.004; comp.release.value = 0.15;
  mk.gain.value = Math.pow(10, 0.6 * COMP_THR * (1 - 1 / COMP_RATIO) / 20);
  E.pre.gain.value = 0.5; sh.curve = CLIP;
  const rhp = ctx.createBiquadFilter(); rhp.type = 'highpass'; rhp.frequency.value = 170; rhp.Q.value = 0.6;     // 낮은 타격음의 울림이 웅웅대지 않게
  E.dry.connect(comp); E.rev.connect(rhp); rhp.connect(E.wet); E.wet.connect(comp); comp.connect(mk); mk.connect(E.pre);
  E.pre.connect(sh); sh.connect(E.out); E.out.connect(ctx.destination);
  E.seq = new Seq(E);
  return E;
}

/* ═════════ 소리 한 번(Voice) ═════════ */
function Voice(E, t, p) {
  const c = E.ctx, g = c.createGain(), sh = c.createBiquadFilter(), sd = c.createGain();
  this.E = E; this.ctx = c; this.t = t; this.end = t; this.n = 0; this.srcs = []; this.rate = 1; this.tk = 1; this.ts = 1;
  this.in = g; g.gain.value = p.dry;
  sh.type = 'highshelf'; sh.frequency.value = 3200; sh.gain.value = p.shelf; g.connect(sh);
  let tail = sh; this.nodes = [g, sh, sd];
  if (p.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = p.lp; f.Q.value = 0.6; tail.connect(f); tail = f; this.nodes.push(f); }
  if (c.createStereoPanner) { const pn = c.createStereoPanner(); pn.pan.value = p.pan; tail.connect(pn); tail = pn; this.nodes.push(pn); }
  tail.connect(E.dry);
  sd.gain.value = p.dry > 1e-5 ? p.wet / p.dry : 0; tail.connect(sd); sd.connect(E.rev);
  this.n = this.nodes.length;
}
Voice.prototype.own = function (src, end, count) { this.srcs.push(src); if (end > this.end) this.end = end; this.n += count; };
function release(E, V, stop) {
  if (stop) for (const s of V.srcs) { try { s.stop(); } catch (e) {} }
  for (const n of V.nodes) { try { n.disconnect(); } catch (e) {} }
  E.nodes -= V.n;
}
function sweep(E, now) {
  const vs = E.voices;
  for (let i = vs.length - 1; i >= 0; i--) if (vs[i].end + 0.15 < now) { release(E, vs[i], false); vs.splice(i, 1); }
}
function killAll(E) { for (const V of E.voices) release(E, V, true); E.voices.length = 0; }

/* 듣는 이와의 위치 관계 → 팬·거리 감쇠·잔향 비·고음 감쇠 */
const LIS = { x: 0, y: 1.22, z: 1.27, yaw: 0 }, SP = { pan: 0, dry: 1, wet: 1, shelf: 0 };
let follow = true;
function spot(k) {
  const P = window.P3D; if (!P || !P.spots) return null;
  return k === 'mine' ? P.seats[0].cards : k === 'bell' ? P.spots.tray : P.spots[k] || null;
}
function spatial(o, s) {
  const pos = o.pos || (o.pan === undefined && s.at ? spot(s.at) : null);
  SP.pan = clamp(o.pan || 0, -1, 1); SP.dry = 0.6; SP.wet = 1; SP.shelf = 0;       // 자리를 모르면 테이블 한가운데쯤
  if (!pos) return SP;
  const P = window.P3D;
  if (P && P.CAM_POS) {
    const cam = follow && P.camera && P.camera.position.lengthSq() > 0.01 ? P.camera : null, p = cam ? cam.position : P.CAM_POS;
    LIS.x = p.x; LIS.y = p.y; LIS.z = p.z; LIS.yaw = cam ? -cam.rotation.y : 0;
  }
  const dx = pos.x - LIS.x, dy = (pos.y === undefined ? 0.79 : pos.y) - LIS.y, dz = pos.z - LIS.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-3;      // 높이가 없는 자리는 펠트 위로 본다(그냥 빼면 거리가 0 이 되어 귀 옆에서 나는 소리가 된다)
  const sn = Math.sin(LIS.yaw), cs = Math.cos(LIS.yaw), right = dx * cs + dz * sn, fwd = dx * sn - dz * cs, hd = Math.sqrt(right * right + fwd * fwd) || 1e-3;
  SP.pan = clamp(right / hd * 0.85 * clamp(hd / 0.45, 0, 1), -0.9, 0.9);           // 코앞의 소리는 한쪽으로 쏠리지 않는다
  SP.dry = REF / (REF + ROLL * Math.max(0, d - REF));
  SP.wet = clamp(1.1 - 0.06 * d, 0.45, 1.1);
  SP.shelf = -clamp((d - 1) * 1.6, 0, 7) - (fwd < 0 ? 3 * -fwd / hd : 0);          // 멀수록, 등 뒤일수록 고음이 죽는다
  return SP;
}

/* ═════════ 결(texture) 재료: 잡음 + 움직이는 필터, 감쇠 사인 ═════════ */
function envCurve(shape, a, pk) {
  const n = 32, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1); let v;
    if (shape === 'decay') v = u < 0.07 ? u / 0.07 : Math.pow(1 - (u - 0.07) / 0.93, 2.3);       // 던져진 것이 마찰로 느려짐
    else v = u < pk ? Math.pow(Math.sin(HALF_PI * u / pk), 1.3) : Math.pow(Math.cos(HALF_PI * (u - pk) / (1 - pk)), 1.6);   // 밀었다 멈춤
    c[i] = v * a;
  }
  c[0] = 0; c[n - 1] = 0; return c;
}
/* 마찰·바람: 잡음 → (HP) → BP(중심이 속도를 따라 움직임) → 포락선.  rel·d 는 소리 시작 기준 초 */
function swish(V, rel, d, o) {
  d *= V.tk; if (d < 0.004) return;
  const c = V.ctx, t = V.t + rel * V.tk, s = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain(), f = o.f, pk = o.peak || 0.38;
  s.buffer = noiseOf(V.E, !o.plain); s.loop = true; s.playbackRate.value = R(0.85, 1.15);
  bp.type = 'bandpass'; bp.Q.value = o.q || 0.7;
  bp.frequency.setValueAtTime(f[0] * V.rate, t);
  if (f.length === 3) { bp.frequency.exponentialRampToValueAtTime(f[1] * V.rate, t + d * pk); bp.frequency.exponentialRampToValueAtTime(f[2] * V.rate, t + d); }
  else if (f.length === 2) bp.frequency.exponentialRampToValueAtTime(f[1] * V.rate, t + d);
  g.gain.value = 0; g.gain.setValueCurveAtTime(envCurve(o.shape, o.gain, pk), t, d);
  let head = s, n = 3;
  if (o.hp) { const h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = o.hp; h.Q.value = 0.6; s.connect(h); head = h; n++; }
  if (o.lp) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = o.lp; l.Q.value = 0.6; head.connect(l); head = l; n++; }      // '쉬' 하는 높은 잡음을 덜어 낸다
  head.connect(bp); bp.connect(g); g.connect(V.in);
  s.start(t, rnd() * 1.4); s.stop(t + d + 0.02);
  V.own(s, t + d + 0.02, n);
}
/* 울리는 모드 하나(종·유리) */
function ping(V, rel, f, tau, gain) {
  const c = V.ctx, t = V.t + rel * V.tk, o = c.createOscillator(), g = c.createGain(), e = t + 0.0015 + tau * 6.5;
  o.frequency.value = f * V.rate;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.0015); g.gain.setTargetAtTime(0, t + 0.0015, tau);
  o.connect(g); g.connect(V.in); o.start(t); o.stop(e);
  V.own(o, e, 2);
}
/* ═════════ 소리 정의 ═════════
 * def(name, {g: 기준 음량, wet: 잔향 보냄, at: 자리를 안 줬을 때의 기본 자리, limit: [최소, 최대] 재호출 간격(초)}, fn(V, q, o))
 * fn 안의 시간은 모두 소리 시작 기준 초. q.add(알갱이, 시각, 세기, 높이, 좌우) / swish / ping 으로 쌓는다. */
const S = {}, NAMES = [], NOOPT = Object.freeze({});
function def(name, p, fn) { p.fn = fn; S[name] = p; NAMES.push(name); }
const dur = (V, o, d) => (typeof o.ms === 'number' && o.ms > 0 ? o.ms : d) / 1000 * V.ts;

/* ── 카드 ── */
def('cardDeal', { g: 0.7, wet: 0.5 }, (V, q, o) => {
  const d = dur(V, o, 420), skim = chance(0.7), at = o.land > 0 ? o.land / 1000 * V.ts : 0, land = at || d * (skim ? R(0.08, 0.2) : R(0.28, 0.4)), run = at ? Math.max(d - at, 0.11 * V.ts) : d - land;     // 대개는 낮게 던져 거의 처음부터 펠트를 스친다. 닿는 때(opt.land)를 알면 그때 닿고 짧게 미끄러진다
  q.add('tick', 0, R(0.3, 0.45), R(1.0, 1.3));                                            // 손끝에서 튕겨 나가는 순간
  swish(V, 0, 0.03, { f: [R(4500, 6000), 2800], q: 0.6, gain: R(0.18, 0.28), shape: 'decay' });
  swish(V, 0.012, land, { f: [800, R(1500, 1900), 1100], q: 1.1, gain: R(0.06, 0.1), plain: true, peak: 0.5 });               // 공중: 옅은 바람
  q.add('snap', land, at ? R(0.26, 0.36) : R(0.1, 0.2), R(0.8, 1.05));                    // 펠트에 내려앉음
  swish(V, land, run, { f: [R(3800, 4800), R(1500, 2000)], q: 0.72, gain: R(0.34, 0.48) * (at ? 1.25 : 1), shape: 'decay', hp: 700 });      // 미끄러지며 멈춤
  if (chance(0.4)) q.add('tickLo', land + run * R(0.86, 0.97), R(0.05, 0.11), R(0.8, 1.1));        // 먼저 온 카드에 닿아 섬
});
def('cardFlip', { g: 0.55, wet: 0.4 }, (V, q, o) => {
  const hit = dur(V, o, R(82, 108)), w = Math.min(hit, 0.085);
  q.add('tick', Math.max(0, hit - w), R(0.12, 0.2), R(1, 1.25));                          // 손끝에서 모서리가 떨어짐
  swish(V, hit - w * 0.7, w * 0.68, { f: [R(700, 900), R(1500, 1900)], q: 0.9, gain: R(0.12, 0.17), plain: true, peak: 0.8, lp: 4500 });   // 뒤집히는 바람
  q.add('clap', hit, R(0.85, 1), R(1.0, 1.2));                                            // '착'
  q.add('thud', hit + 0.002, R(0.08, 0.13), R(1.5, 1.8));
  if (chance(0.35)) q.add('tick', hit + R(0.018, 0.034), R(0.08, 0.15), R(0.9, 1.2));     // 한쪽 끝이 한 번 더 닿음
});
def('cardSlide', { g: 1, wet: 0.45 }, (V, q, o) => {
  const d = dur(V, o, 380);
  if (chance(0.6)) q.add('tickLo', 0, R(0.07, 0.14), R(0.9, 1.2));                         // 손가락이 카드를 누름
  swish(V, 0, d, { f: [R(1800, 2300), R(3400, 4400), R(1500, 1900)], q: 0.7, gain: R(0.3, 0.4), peak: R(0.3, 0.45), hp: 600 });
  if (chance(0.5)) swish(V, R(0.02, 0.05), d * R(0.75, 0.92), { f: [R(1600, 2100), R(2900, 3700), R(1400, 1800)], q: 0.8, gain: R(0.14, 0.22), peak: R(0.3, 0.5) });   // 두 번째 장
  if (chance(0.55)) q.add('tickLo', d * R(0.88, 0.98), R(0.06, 0.13), R(0.75, 1));         // 먹 더미에 얹힘
});
def('fold', { g: 1, wet: 0.45 }, (V, q, o) => {
  const d = dur(V, o, 260);
  q.add('tick', 0, R(0.16, 0.28), R(0.85, 1.1));                                           // 손끝으로 튕김
  swish(V, 0, d, { f: [R(3600, 4600), R(1500, 2000)], q: 0.7, gain: R(0.3, 0.4), shape: 'decay', hp: 600 });
  swish(V, R(0.018, 0.04), d * R(0.8, 1.05), { f: [R(3000, 4000), R(1400, 1800)], q: 0.8, gain: R(0.18, 0.28), shape: 'decay' });
});
def('cardPull', { g: 0.95, wet: 0.35 }, (V, q, o) => {
  const d = dur(V, o, 90), k = typeof o.amt === 'number' ? clamp(o.amt, 0, 1) : 0.7;
  swish(V, 0, d, { f: [R(1500, 1900), R(3000, 3700), R(3900, 4500)], q: 0.9, gain: R(0.3, 0.37) * (0.6 + 0.4 * k), peak: 0.85, hp: 900, lp: 6500 });   // 코팅끼리 비벼지며 점점 빨라진다
  for (let i = 0; i < 4; i++) q.add('tick', d * (0.35 + 0.16 * i) * R(0.95, 1.05), R(0.07, 0.13) * (1 + i * 0.4), R(1.0, 1.25));
  q.add('clap', Math.max(0, d - 0.002), (0.3 + 0.35 * k) * R(0.9, 1.05), R(1.35, 1.55));    // 덱 모서리를 떠나며 튕긴다
});
def('cardWhip', { g: 0.8, wet: 0.25 }, (V, q, o) => {
  const d = dur(V, o, 190), w = Math.min(d, 0.17);                                          // 길게 움직여도 바람 소리는 손목이 빨라지는 끝에서만
  swish(V, d - w, w, { f: [R(420, 520), R(1100, 1400), R(1500, 1800)], q: 0.9, gain: R(0.2, 0.26), plain: true, peak: 0.84, lp: 3800 });
});
def('cardSlap', { g: 0.95, wet: 0.3 }, (V, q, o) => {
  const h = dur(V, o, 0.001), k = typeof o.amt === 'number' ? clamp(o.amt, 0, 1) : 0.7;
  q.add('clap', h, 0.6 + 0.6 * k, R(0.97, 1.05) - 0.07 * k);                               // 세게 놓을수록 크고 살짝 낮다
  if (k > 0.5) q.add('snap', h, 0.5 * (k - 0.4), R(1.12, 1.26));                           // 세게 내리치면 휘었던 카드가 펴지는 또렷한 '탁'이 얹힌다
  q.add('thud', h + 0.0022, 0.08 + 0.26 * k * k, R(1.2, 1.4));                             // 펠트 밑 패딩: 세게 내리꽂을 때만 묵직하게
  if (chance(0.5)) q.add('tick', h + R(0.016, 0.028), R(0.05, 0.1) * (0.5 + k), R(0.9, 1.15));   // 들려 있던 모서리가 마저 눕는다
});
def('cardSpread', { g: 0.95, wet: 0.35 }, (V, q, o) => {
  const d = dur(V, o, 170), n = o.n || 3;
  swish(V, 0, d, { f: [R(1500, 1900), R(2900, 3500), R(2100, 2500)], q: 0.9, gain: R(0.24, 0.3), peak: 0.5, hp: 700, lp: 6000 });      // 펠트를 훑는 결: 카드 놓는 소리를 가리지 않게 얕게
  for (let i = 1; i < n; i++) { const t = d * (0.18 + 0.72 * i / n); q.add('clap', t, R(0.25, 0.35), R(1.15, 1.3)); }
  q.add('tick', d, R(0.16, 0.24), R(0.9, 1.1));
});
def('cardSnap', { g: 0.34, wet: 0.35, at: 'mine' }, (V, q) => {
  q.add('snap', 0, 1, R(1.05, 1.3)); q.add('tick', 0.0004, R(0.5, 0.7), R(1.1, 1.4)); q.add('thud', 0.001, R(0.15, 0.25), R(1.5, 2));
  /* 휘었던 모서리가 펴지며 바닥에서 잘게 튄다: 간격이 줄어드는 잔타 */
  let gap = R(0.011, 0.016), t = gap, a = R(0.25, 0.4);
  for (let i = RI(2, 4); i > 0; i--) { q.add('tick', t, a, R(0.9, 1.2)); gap *= R(0.55, 0.7); t += gap; a *= R(0.4, 0.55); }
});
def('cardBend', { g: 0.6, wet: 0.25, at: 'mine', limit: [0.07, 0.16] }, (V, q, o) => {
  const k = clamp(typeof o.amt === 'number' ? o.amt : R(0.3, 0.8), 0, 1);                  // 많이 휠수록 팽팽해져 높고 또렷
  {                                                                                        // 코팅이 튀는 한두 번의 '틱'
    let t = 0;
    for (let i = RI(1, 3); i > 0; i--) { q.add(chance(0.5) ? 'tick' : 'tickLo', t, R(0.07, 0.15), R(0.75, 1) + 0.5 * k); t += R(0.018, 0.07); }
  }
});
/* 리플: 양 엄지에서 번갈아 떨어지는 모서리. 끝으로 갈수록 빨라지고 세지며 높아진다 */
function riffle(q, t0, D) {
  for (let side = 0; side < 2; side++) {
    const n = RI(22, 28), pan = side ? 0.24 : -0.24, r0 = R(0.92, 1.08), off = R(0, D / n);
    for (let i = 0; i < n; i++) {
      const u = (i + rnd() * 0.7) / n;
      q.add(chance(0.75) ? 'tick' : 'tickLo', t0 + off + D * Math.pow(u, 0.82), (0.45 + 0.55 * u) * R(0.55, 1.1), r0 * (0.88 + 0.3 * u) * R(0.94, 1.06), pan + R(-0.08, 0.08));
    }
  }
  return t0 + D;
}
/* 브리지: 휜 두 묶음이 한꺼번에 쏟아져 내리는 부드러운 '촤르르' */
function bridge(V, q, t0, D) {
  const n = RI(46, 54);
  for (let i = 0; i < n; i++) {
    const u = (i + R(-0.25, 0.25)) / n;
    q.add('tickLo', t0 + D * u, (0.25 + 0.75 * Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), 0.8))) * R(0.22, 0.36), R(0.72, 0.95), R(-0.15, 0.15));
  }
  swish(V, t0, D, { f: [1800, 3200, 2200], q: 0.6, gain: 0.09, peak: 0.5 });               // 카드 사이로 빠지는 공기
  q.add('snap', t0 + D + R(0.005, 0.02), R(0.2, 0.3), R(0.7, 0.85));                       // 덱이 납작하게 내려앉음
  return t0 + D + 0.02;
}
function deckTaps(q, t, n, a) {
  for (let i = 0; i < n; i++) { q.add('deck', t, a, R(0.92, 1.1)); t += R(0.13, 0.19); a *= R(0.7, 0.95); }
  return t;
}
def('shuffle', { g: 0.5, wet: 0.5, at: 'deck' }, (V, q, o) => {
  const k = dur(V, o, 1300) / 1.3; let t = 0;
  q.add('snap', 0, R(0.14, 0.22), R(0.65, 0.8), -0.25); q.add('snap', R(0.03, 0.06) * k, R(0.14, 0.22), R(0.65, 0.8), 0.25);   // 반으로 갈라 내려놓음
  t = riffle(q, R(0.11, 0.16) * k, R(0.36, 0.46) * k);
  t = bridge(V, q, t + R(0.07, 0.12) * k, R(0.26, 0.34) * k);
  t += R(0.07, 0.12) * k;
  swish(V, t - 0.07 * k, 0.07 * k, { f: [2200, 3600], q: 0.7, gain: 0.12, peak: 0.6 });   // 두 손으로 밀어 모음
  deckTaps(q, t, chance(0.6) ? 2 : 1, R(0.7, 0.9));
});
def('riffle', { g: 0.5, wet: 0.5, at: 'deck' }, (V, q, o) => { riffle(q, 0, dur(V, o, R(380, 460))); });
def('bridge', { g: 0.5, wet: 0.5, at: 'deck' }, (V, q, o) => { bridge(V, q, 0, dur(V, o, R(270, 330))); });
def('deckTap', { g: 0.5, wet: 0.45, at: 'deck' }, (V, q, o) => { deckTaps(q, 0, o.n || (chance(0.6) ? 2 : 1), R(0.8, 1)); });
def('cut', { g: 0.5, wet: 0.45, at: 'deck' }, (V, q, o) => {
  const t1 = dur(V, o, R(200, 260)), t2 = t1 + dur(V, o, R(240, 320));
  swish(V, 0, 0.06, { f: [R(2300, 2800), 4000], q: 0.8, gain: R(0.2, 0.3), shape: 'decay' });        // 윗부분을 들며 모서리가 스침
  q.add('snap', t1, R(0.4, 0.55), R(0.6, 0.75)); q.add('thud', t1, R(0.3, 0.42), R(1.1, 1.4));       // 옆에 내려놓고
  q.add('snap', t2, R(0.5, 0.65), R(0.6, 0.75)); q.add('thud', t2, R(0.35, 0.48), R(1, 1.3));        // 나머지를 그 위에
  q.add('tickLo', t2 + R(0.01, 0.02), R(0.1, 0.18), 0.8);
});

/* ── 칩 ── */
/* 칩 한 개가 내려앉는다. 칩 위면 밝은 '딱', 펠트 위면 '폭'에 묻힌 둔한 클릭. 가장자리로 떨어지면 잦아드는 간격으로 몇 번 더 닿는다 */
function chipLand(q, t, a, onChip, pan, wob) {
  if (onChip) { q.add('chipHi', t, a, R(0.92, 1.1), pan); if (chance(0.5)) q.add('chipLo', t + R(0.006, 0.016), a * R(0.25, 0.5), R(0.95, 1.12), pan); }
  else { q.add('thud', t, a * R(0.36, 0.52), R(1.5, 2), pan); q.add('chipLo', t + 0.0004, a * R(0.55, 0.8), R(0.8, 0.95), pan); }
  if (!chance(wob === undefined ? (onChip ? 0.45 : 0.3) : wob)) return;
  let gap = R(0.022, 0.05), tt = t + gap, aa = a * R(0.3, 0.5);
  for (let i = RI(1, 4); i > 0; i--) { q.add(onChip ? 'chipHi' : 'chipLo', tt, aa, R(0.95, 1.15), pan); gap *= R(0.55, 0.75); tt += gap; aa *= R(0.5, 0.7); }
}
/* 끌려가는 칩들이 서로 부딪히는 잔소리: 밀도와 세기가 손의 속도(종 모양)를 따른다 */
function clatter(q, t0, D, n, a) {
  for (let i = 0; i < n; i++) {
    const u = (rnd() + rnd() + rnd()) / 3, v = Math.sin(Math.PI * u);
    q.add(chance(0.65) ? 'chipLo' : 'chipHi', t0 + D * u, a * (0.35 + 0.65 * v) * R(0.4, 1), R(0.9, 1.12), R(-0.3, 0.3));
  }
}
function drag(V, d, a) {                                                                  // 칩 바닥이 펠트를 쓸고 가는 소리 + 낮은 울림
  swish(V, 0, d, { f: [R(900, 1200), R(1700, 2300), R(900, 1200)], q: 0.6, gain: a, peak: R(0.4, 0.55) });
  swish(V, 0, d, { f: [280, R(450, 560), 260], q: 0.8, gain: a * 0.6, peak: 0.5 });
}
def('chipFelt', { g: 0.5, wet: 0.4 }, (V, q) => { chipLand(q, 0, 1, false, 0, 0.45); });
def('chipClick', { g: 0.42, wet: 0.4 }, (V, q) => { chipLand(q, 0, 1, true, 0, 0.25); });
def('chipBet', { g: 0.5, wet: 0.45 }, (V, q, o) => {
  const n = clamp(Math.round(o.n || RI(3, 6)), 1, 14);
  if (n >= 3 && chance(0.35)) {                                                           // 작은 더미째 내려놓고 손가락으로 펴 보인다
    q.add('thud', 0, R(0.3, 0.45), R(1.2, 1.5));
    let t = 0.001; for (let i = Math.min(n, 4); i > 0; i--) { q.add('chipLo', t, R(0.5, 0.85), R(0.9, 1.05), R(-0.1, 0.1)); t += R(0.004, 0.009); }
    t = R(0.09, 0.14); for (let i = RI(2, 4); i > 0; i--) { q.add('chipHi', t, R(0.3, 0.5), R(0.98, 1.1), R(-0.15, 0.15)); t += R(0.05, 0.085); }
  } else {                                                                                // 던져 넣는다: 칩마다 따로 떨어져 튄다
    const step = (R(0.1, 0.2) + 0.02 * n) / n; let t = 0;
    for (let i = 0; i < n; i++) { chipLand(q, t, R(0.55, 1), i > 0 && chance(0.5 + 0.1 * i), R(-0.2, 0.2)); t += step * R(0.4, 1.6); }
  }
});
def('chipStack', { g: 0.55, wet: 0.45 }, (V, q, o) => {
  const n = clamp(Math.round(o.n || RI(6, 14)), 2, 40), w = clamp(n / 20, 0.2, 1);
  q.add('thud', 0, 0.3 + 0.2 * w, R(1.15, 1.4) - 0.25 * w);                               // 더미가 펠트를 누르는 '툭'
  /* 더미 안의 칩들이 서로 부딪히며 한 번에 '차륵' 가라앉는다 */
  let t = R(0.0005, 0.002), gap = R(0.003, 0.007), a = R(0.75, 1);
  for (let i = clamp(Math.round(n * 0.55), 3, 14); i > 0; i--) { q.add(chance(0.6) ? 'chipLo' : 'chipHi', t, a * R(0.6, 1), R(0.9, 1.08), R(-0.1, 0.1)); t += gap; gap *= R(1.1, 1.5) - 0.12 * w; a *= R(0.72, 0.9) + 0.06 * w; }      // 많을수록 길게 '차르륵'
  if (chance(0.6)) {                                                                      // 손가락으로 더미를 바로잡는 가벼운 클릭
    t += R(0.12, 0.2); q.add('chipHi', t, R(0.2, 0.35), R(1, 1.12));
    if (chance(0.5)) q.add('chipHi', t + R(0.06, 0.1), R(0.15, 0.28), R(1, 1.12));
  }
});
def('chipPush', { g: 0.5, wet: 0.45 }, (V, q, o) => {
  const d = dur(V, o, 300);
  q.add('chipLo', 0, R(0.25, 0.4), R(0.9, 1.05));                                         // 손이 더미를 감싸 쥠
  drag(V, d, R(0.55, 0.75));
  clatter(q, 0.02, d * 0.8, RI(3, 6), 0.4);
  let t = d * R(0.9, 0.98); for (let i = RI(3, 5); i > 0; i--) { q.add(chance(0.5) ? 'chipHi' : 'chipLo', t, R(0.4, 0.8), R(0.92, 1.1), R(-0.15, 0.15)); t += R(0.005, 0.016); }   // 멈추며 더미가 덜컹
});
def('chipsCollect', { g: 0.5, wet: 0.5, at: 'pot' }, (V, q, o) => {
  const d = dur(V, o, 420), n = clamp(Math.round(o.n || RI(8, 16)), 3, 40);
  q.add('chipLo', 0, R(0.3, 0.45), R(0.9, 1.05));                                         // 손이 칩에 닿음
  drag(V, d, R(0.55, 0.75));
  clatter(q, 0.02, d * 0.85, n, 0.6);
  let t = d * R(0.86, 0.94); for (let i = RI(4, 7); i > 0; i--) { q.add(chance(0.5) ? 'chipHi' : 'chipLo', t, R(0.5, 0.95), R(0.9, 1.1), R(-0.2, 0.2)); t += R(0.004, 0.014); }   // 팟 더미에 밀려 들어가 한꺼번에 부딪힘
  for (let i = RI(1, 3); i > 0; i--) { t += R(0.03, 0.09); q.add('chipLo', t, R(0.15, 0.3), R(0.95, 1.1), R(-0.2, 0.2)); }      // 뒤늦게 자리 잡는 칩
});
def('chipsWin', { g: 0.55, wet: 0.5, at: 'pot' }, (V, q, o) => {
  const d = dur(V, o, 650), n = clamp(Math.round(o.n || RI(18, 30)), 4, 60);
  q.add('chipLo', 0, R(0.3, 0.45), R(0.88, 1)); q.add('chipHi', R(0.01, 0.03), R(0.2, 0.35), R(0.95, 1.08));                    // 두 손으로 팟을 모아 쥠
  drag(V, d, R(0.65, 0.85));
  clatter(q, 0.03, d * 0.9, n, 0.7);
  let t = d * R(0.9, 0.97), a = R(0.6, 0.9);
  for (let i = RI(6, 10); i > 0; i--) { q.add(chance(0.5) ? 'chipHi' : 'chipLo', t, a * R(0.5, 1), R(0.9, 1.1), R(-0.25, 0.25)); t += R(0.008, 0.035); a *= R(0.78, 0.95); }   // 밀려온 더미가 무너지며 잦아듦
});
def('chipRiffle', { g: 0.36, wet: 0.4 }, (V, q, o) => {
  let t = 0;
  for (let r = clamp(Math.round(o.n || 1), 1, 6); r > 0; r--) {
    const m = RI(8, 10), D = o.ms > 0 ? o.ms / 1000 * V.ts : R(0.1, 0.17);                 // 4~5개짜리 두 더미가 한 개씩 맞물린다
    for (let i = 0; i < m; i++) { const u = i / (m - 1); q.add(i % 2 ? 'chipHi' : 'chipLo', t + D * Math.pow(u, 0.85) + R(-0.003, 0.003), R(0.5, 0.8) * (0.7 + 0.3 * u), R(0.98, 1.1) + 0.05 * u, i % 2 ? 0.06 : -0.06); }
    t += D + R(0.03, 0.06); q.add('chipHi', t, R(0.75, 1), R(0.92, 1)); q.add('thud', t, R(0.2, 0.32), R(1.3, 1.6));          // 합쳐진 더미를 꾹 눌러 정리
    t += R(0.16, 0.26); q.add('chipLo', t, R(0.25, 0.4), R(1, 1.1));                      // 다시 둘로 가르는 클릭
    t += R(0.12, 0.25);
  }
});

/* ── 테이블·방 ── */
def('check', { g: 0.66, wet: 0.3 }, (V, q) => {
  const r = R(0.94, 1.06);
  q.add('knock', 0, R(0.85, 1), r); q.add('knock', R(0.125, 0.165) * V.ts, R(0.6, 0.85), r * R(0.97, 1.04));
});
def('button', { g: 0.55, wet: 0.4 }, (V, q) => {
  q.add('puck', 0, 1, R(0.95, 1.1));
  if (chance(0.55)) q.add('puck', R(0.03, 0.055), R(0.25, 0.4), R(1.02, 1.15));           // 비스듬히 놓여 한 번 더 닿음
});
function tapTap(V, q, a) {                                                                // 두 손가락이 살짝 어긋나게 톡, 톡
  const r = R(0.95, 1.08); let t = 0;
  for (let i = 0; i < 2; i++) { q.add('tap', t, a * R(0.85, 1), r); q.add('tap', t + R(0.012, 0.026), a * R(0.5, 0.75), r * R(1.02, 1.1)); t += R(0.16, 0.2) * V.ts; a *= R(0.75, 0.9); }
}
def('dealerTap', { g: 0.48, wet: 0.4 }, (V, q) => { tapTap(V, q, 1); });
let turnCue = 'bell';
def('turn', { g: 0.75, wet: 0.6, at: 'bell' }, (V, q) => {
  if (turnCue === 'tap') { tapTap(V, q, 1.1); return; }
  /* 작은 황동 종을 살짝: 비조화 배음, 모드마다 가까운 두 진동수의 맥놀이, 높은 배음일수록 빨리 죽는다 */
  const f0 = R(1150, 1290);
  for (const m of [[1, 0.27, 0.2], [2.71, 0.17, 0.09], [5.15, 0.08, 0.04], [8.3, 0.04, 0.016]]) {
    const f = f0 * m[0] * R(0.995, 1.005);
    ping(V, 0, f, m[1] * R(0.85, 1.15), m[2] * 0.62); ping(V, 0, f * R(1.003, 1.007), m[1] * R(0.8, 1.1), m[2] * 0.38);
  }
  q.add('tickLo', 0, R(0.05, 0.08), R(1.2, 1.5));                                         // 채가 닿는 둔한 '틱'
});
def('chair', { g: 0.5, wet: 0.4 }, (V, q) => {                                            // 의자를 물리고 앉는 천 스치는 소리와 푹신한 '툭'(삐걱거림은 뺐다)
  swish(V, 0, R(0.2, 0.28), { f: [R(500, 650), R(900, 1100), R(450, 600)], q: 0.8, gain: R(0.1, 0.14), plain: true, lp: 2200 });
  q.add('thud', R(0.2, 0.26), R(0.4, 0.5), R(0.75, 0.9));
});
function clink(V, t, a) {                                                                 // 유리: 길게 남는 높은 모드 몇 개
  const f0 = R(2050, 2900);
  for (const m of [[1, 0.16, 1], [2.32, 0.08, 0.45], [4.25, 0.035, 0.2]]) ping(V, t, f0 * m[0] * R(0.99, 1.01), m[1] * R(0.8, 1.2), a * m[2]);
}
def('glass', { g: 0.65, wet: 0.5 }, (V, q) => {
  clink(V, 0, R(0.09, 0.13)); q.add('chipHi', 0, R(0.04, 0.07), R(1.3, 1.5));
  if (chance(0.6)) clink(V, R(0.06, 0.14), R(0.04, 0.08));
});
/* 승패는 징글이 아니라 방의 반응: 누군가 '나이스 핸드' 하며 테이블을 가볍게 두드린다 */
def('win', { g: 0.5, wet: 0.8 }, (V, q) => {
  let t = R(0.15, 0.4);
  for (let i = RI(1, 2); i > 0; i--) { const pan = R(-0.6, 0.6), r = R(1, 1.15); q.add('knock', t, R(0.3, 0.45), r, pan); q.add('knock', t + R(0.12, 0.16), R(0.22, 0.34), r, pan); t += R(0.3, 0.6); }
});
def('lose', { g: 0.5, wet: 0.4 }, (V, q) => { q.add('tap', R(0.2, 0.4), R(0.12, 0.18), R(0.85, 1), R(-0.4, 0.4)); });      // 테이블에 손을 얹는 정도

/* ── 슬롯머신 ── 옛 기계의 묵직하고 낮은 소리만 쓴다(전자음·팡파르 없음) */
def('slotLever', { g: 0.6, wet: 0.35 }, (V, q, o) => {
  const d = dur(V, o, 230);
  swish(V, 0, d, { f: [R(320, 380), R(520, 620)], q: 0.9, gain: R(0.1, 0.14), peak: 0.7, lp: 1800 });
  for (let i = 0; i < 6; i++) q.add('tickLo', d * (i + 0.5) / 6.5, R(0.1, 0.16), R(0.75, 0.88));
  q.add('puck', d, R(0.5, 0.65), R(0.62, 0.7)); q.add('thud', d + 0.004, R(0.3, 0.4), R(0.9, 1));
});
def('slotReel', { g: 0.45, wet: 0.3 }, (V, q, o) => {                                      // 릴이 도는 나직한 바람과 톱니
  const d = dur(V, o, 1900);
  swish(V, 0, d, { f: [260, R(420, 480), R(400, 460), 300], q: 0.7, gain: 0.13, peak: 0.2, lp: 1500 });
  for (let t = 0.08, i = 0; t < d; t += 0.062, i++) q.add('tickLo', t, 0.055 * (1 - 0.55 * t / d) * R(0.8, 1.2), R(0.7, 0.8));
});
def('slotStop', { g: 0.6, wet: 0.35 }, (V, q) => { q.add('puck', 0, R(0.55, 0.7), R(0.68, 0.76)); q.add('thud', 0.003, R(0.35, 0.45), R(1, 1.15)); q.add('tickLo', R(0.05, 0.07), R(0.12, 0.18), R(0.8, 0.95)); });
def('coin', { g: 0.34, wet: 0.4, limit: [0.03, 0.05] }, (V, q) => {
  const f = R(2300, 3000); ping(V, 0, f, R(0.05, 0.08), 0.05); ping(V, 0, f * R(1.5, 1.6), 0.035, 0.022); q.add('chipHi', 0, R(0.3, 0.5), R(1.15, 1.35));
});
def('slotBell', { g: 0.5, wet: 0.6 }, (V, q) => {                                          // 기계 속 작은 종을 세 번
  const f0 = R(1020, 1080);
  for (let i = 0; i < 3; i++) for (const m of [[1, 0.24, 0.13], [2.71, 0.13, 0.045], [5.15, 0.06, 0.015]]) ping(V, i * 0.2 * V.ts, f0 * m[0] * R(0.997, 1.003), m[1], m[2]);
});

const ALIAS = { chip: 'chipClick', chipDrop: 'chipFelt', chipToss: 'chipBet', chipSlide: 'chipPush', chipsPush: 'chipPush', allIn: 'chipPush', chipsSweep: 'chipsCollect',
  knock: 'check', tap: 'dealerTap', bell: 'turn', creak: 'chair', chairCreak: 'chair', glassClink: 'glass', clink: 'glass',
  cardPeel: 'cardBend', peel: 'cardBend', cardCreak: 'cardBend', cardMuck: 'cardSlide', muck: 'cardSlide', burn: 'cardSlide', cardBurn: 'cardSlide', cardPlace: 'cardFlip',
  deal: 'cardDeal', flip: 'cardFlip', snap: 'cardSnap', deckSquare: 'deckTap', square: 'deckTap', deckCut: 'cut', dealerButton: 'button' };
function resolve(name) {
  if (S[name]) return name;
  if (ALIAS[name]) return ALIAS[name];
  if (typeof name !== 'string') return null;
  return /^chips/.test(name) ? 'chipsCollect' : /^chip/.test(name) ? 'chipClick' : /^card/.test(name) ? 'cardSlide' : /^deck|^shuffle/.test(name) ? 'deckTap' : null;
}

/* 소리 하나를 시각 now 기준으로 엔진에 건다(라이브·오프라인 공용) */
function launch(E, name, o, now) {
  const s = S[name], sp = gameSpeed(), ts = clamp(sp, 0.5, 2);
  let t = now + (o.delay > 0 ? o.delay / 1000 * (E.live ? sp : 1) : 0);
  if (s.limit) { if (t < (E.next[name] || 0)) return null; E.next[name] = t + R(s.limit[0], s.limit[1]); }
  else { const l = E.last[name]; if (l !== undefined && Math.abs(t - l) < 0.012) t = l + R(0.025, 0.07); E.last[name] = t; }   // 같은 순간에 겹친 같은 소리는 사람 손처럼 살짝 어긋나게
  if (E.live && E.voices.length >= MAX_VOICES) { sweep(E, now); if (E.voices.length >= MAX_VOICES) return null; }
  const P = spatial(o, s), vol = clamp(o.vol === undefined ? 1 : +o.vol || 0, 0, 2), wetK = o.wet === undefined ? 1 : clamp(+o.wet || 0, 0, 3);
  /* StereoPanner 는 스테레오 입력을 한쪽으로 몰 때 다른 채널을 더하므로, 치우칠수록 커지는 만큼을 미리 덜어 낸다 */
  const dry = s.g * vol * P.dry / Math.sqrt(1 + Math.sin(Math.abs(P.pan) * HALF_PI));
  const V = new Voice(E, t, { dry, wet: s.g * vol * s.wet * P.wet * wetK, pan: P.pan, shelf: P.shelf + R(-1.5, 1.5), lp: o.lp });
  V.rate = clamp(+o.rate || 1, 0.5, 2) * R(0.975, 1.025); V.tk = 1 / V.rate;
  V.ts = E.live ? ts * (window.P3D && window.P3D.reduced ? 0.6 : 1) : 1;                  // 동작 줄이기: 움직임이 순간이라 긴 마찰음도 짧게
  const q = E.seq.begin(V);
  s.fn(V, q, o);
  q.flush();
  V.name = name; E.voices.push(V); E.nodes += V.n; E.played++;
  if (E.nodes > E.peak) E.peak = E.nodes;
  return V;
}

/* 밖에서 받은 소리 조각(AudioBuffer)을 엔진에 건다.  o = { at 조각의 시작·dur 길이(버퍼의 초), vol, pos 또는 pan, wet, lp, rate, delay(실제 ms) } */
function launchClip(E, buf, o, now) {
  if (E.live && E.voices.length >= MAX_VOICES) { sweep(E, now); if (E.voices.length >= MAX_VOICES) return null; }
  const c = E.ctx, P = spatial(o, NOOPT), k = o.vol === undefined ? 1 : +o.vol || 0, rate = o.rate || 1, d = o.dur / rate, t = now + Math.max(0, o.delay || 0) / 1000 + 0.005;
  const V = new Voice(E, t, { dry: k * P.dry / Math.sqrt(1 + Math.sin(Math.abs(P.pan) * HALF_PI)), wet: k * P.wet * (o.wet || 0), pan: P.pan, shelf: P.shelf, lp: o.lp });
  const s = c.createBufferSource(), g = c.createGain(), u = g.gain;
  s.buffer = buf; s.playbackRate.value = rate; s.connect(g); g.connect(V.in);
  u.setValueAtTime(0, t); u.linearRampToValueAtTime(1, t + 0.006); u.setValueAtTime(1, t + d - 0.02); u.linearRampToValueAtTime(0, t + d);
  s.start(t, o.at || 0); s.stop(t + d + 0.01);
  V.own(s, t + d + 0.01, 2); V.name = 'clip'; E.voices.push(V); E.nodes += V.n; E.played++;
  if (E.nodes > E.peak) E.peak = E.nodes;
  return V;
}

/* ═════════ 배경음 ═════════
 * 바탕(공조기 바람 + 먼 말소리)은 한 번만 OfflineAudioContext 로 12초를 그려 이음매 없이 도는 버퍼로 만든다(실행 중 비용 ≈ 0).
 * 그 위에 60Hz 전원 험과, 몇 초~십몇 초마다 한 번씩 먼 테이블의 칩·잔·의자 소리를 얹어 되풀이가 느껴지지 않게 한다. */
const BED_SR = 22050, BED_N = 12, BED_X = 1.5;
let bedP = null;
function buildBed(oc) {
  const sr = oc.sampleRate, mg = oc.createChannelMerger(2), nb = oc.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;
  mg.connect(oc.destination);
  const noise = rate => { const s = oc.createBufferSource(); s.buffer = nb; s.loop = true; s.playbackRate.value = rate; s.start(0, rnd() * 1.5); return s; };
  const gain = v => { const g = oc.createGain(); g.gain.value = v; return g; };
  const filt = (type, f, q) => { const b = oc.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const SN = 2048, sb = oc.createBuffer(1, SN, sr), sd = sb.getChannelData(0);
  for (let i = 0; i < SN; i++) sd[i] = Math.sin(TAU * i / SN);
  const lfo = (f, depth, dst) => {                                                        // 느린 사인. 한 주기 버퍼를 아무 데서나 돌려 위상을 흩뜨린다
    const o = oc.createBufferSource(), g = gain(depth);
    o.buffer = sb; o.loop = true; o.playbackRate.value = f * SN / sr; o.connect(g); g.connect(dst); o.start(0, rnd() * SN / sr);
  };
  /* 채널 1 — 공조기: 낮게 깔리는 바람 소리와 통풍구의 숨소리 */
  const air = gain(1), r1 = filt('lowpass', 130, 0.7), r2 = filt('lowpass', 210, 0.6), hiss = filt('bandpass', 480, 0.35), hg = gain(0.035);
  noise(1).connect(r1); r1.connect(r2); r2.connect(air);
  noise(0.83).connect(hiss); hiss.connect(hg); hg.connect(air); lfo(1 / BED_N, 0.012, hg.gain);
  air.connect(mg, 0, 1);
  /* 채널 0 은 비워 둔다(합성한 말소리는 사람 소리처럼 들리지 않고 기괴해서 뺐다) */
}
function bed() {
  if (bedP) return bedP;
  bedP = new Promise((res, rej) => {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const oc = new OAC(2, Math.ceil((BED_N + BED_X) * BED_SR), BED_SR);
    buildBed(oc);
    const done = buf => {
      const n = BED_N * BED_SR, x = Math.floor(BED_X * BED_SR);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch); let e = 0;
        for (let i = 0; i < x; i++) { const a = i / x * HALF_PI; d[i] = d[i] * Math.sin(a) + d[n + i] * Math.cos(a); }   // 끝을 처음에 겹쳐 녹여 이음매를 없앤다
        for (let i = 0; i < n; i++) e += d[i] * d[i];
        const k = 0.1 / (Math.sqrt(e / n) || 1);                                              // 두 채널 모두 RMS 0.1 로 맞추고,
        for (let i = 0; i < n; i++) { const v = d[i] * k, a = Math.abs(v); d[i] = a <= 0.25 ? v : (v < 0 ? -1 : 1) * (0.25 + 0.2 * Math.tanh((a - 0.25) / 0.2)); }   // 불쑥 튀는 한마디는 눌러 둔다(먼 소리답게)
      }
      res(buf);
    };
    oc.oncomplete = e => done(e.renderedBuffer);
    const p = oc.startRendering(); if (p && p.then) { oc.oncomplete = null; p.then(done, rej); }
  });
  bedP.catch(() => { bedP = null; });
  return bedP;
}
const AMB_MUR = 0, AMB_AIR = 0.06;
function ambStart(E, instant) {
  if (E.amb) return Promise.resolve();
  const c = E.ctx, t = c.currentTime, A = E.amb = { g: c.createGain(), mg: c.createGain(), ag: c.createGain(), srcs: [], nodes: [], next: t + R(3, 7), n: 3 };
  A.g.gain.value = instant ? 1 : 0; if (!instant) A.g.gain.setTargetAtTime(1, t, 0.7);
  A.mg.gain.value = AMB_MUR; A.ag.gain.value = AMB_AIR; A.mg.connect(A.g); A.ag.connect(A.g); A.g.connect(E.pre);        // 컴프레서를 거치지 않아 칩 소리에 출렁이지 않는다
  A.nodes.push(A.g, A.mg, A.ag);
  E.nodes += A.n;
  return bed().then(buf => {
    if (E.amb !== A) return;
    const n0 = A.n;
    for (let k = 0; k < 2; k++) {                                                         // 같은 바탕을 어긋난 자리·빠르기로 두 번 틀어 되풀이 주기를 몇 분으로 늘린다
      const s = c.createBufferSource(), sp = c.createChannelSplitter(2);
      s.buffer = buf; s.loop = true; s.loopStart = 0; s.loopEnd = BED_N; s.playbackRate.value = k ? 0.94 : 1; s.connect(sp);
      A.nodes.push(sp); A.srcs.push(s); A.n += 2;
      [[0, A.mg, k ? 0.45 : -0.45], [1, A.ag, k ? -0.8 : 0.8]].forEach(r => {
        if (!c.createStereoPanner) { sp.connect(r[1], r[0]); return; }
        const pn = c.createStereoPanner(); pn.pan.value = r[2]; sp.connect(pn, r[0]); pn.connect(r[1]); A.nodes.push(pn); A.n++;
      });
      s.start(c.currentTime, k ? BED_N * 0.47 : 0);
    }
    E.nodes += A.n - n0; if (E.nodes > E.peak) E.peak = E.nodes;
  }, () => {});                                                                           // 바탕을 못 만들면 험과 먼 소리만으로
}
function ambStop(E, fast) {
  const A = E.amb; if (!A) return;
  E.amb = null;
  const c = E.ctx, t = c.currentTime, tail = fast ? 0.06 : 1.4;
  A.g.gain.cancelScheduledValues(t); A.g.gain.setTargetAtTime(0, t, fast ? 0.01 : 0.28);
  for (const s of A.srcs) { try { s.stop(t + tail); } catch (e) {} }
  E.voices.push({ end: t + tail, n: A.n, srcs: [], nodes: A.nodes });                     // 꼬리가 끝나면 sweep 이 떼어 낸다
}
/* ═════════ 라이브 문맥의 생애 ═════════ */
let live = null, enabled = true, ambWanted = true, volume = 0.9, muteAt = -1, acc = 0, inited = false, poll = 0;
let still = 0, seenT = -1;                                // 시계가 그대로인 채 지나간 살림 횟수: 아이폰은 전화·잠금 뒤에 '도는 중'이라면서 시계가 멎어 있을 때가 있다
const AC = window.AudioContext || window.webkitAudioContext;
function wake() {                                        // 사용자 입력 안에서 불린다: 문맥을 만들거나 깨운다
  if (!enabled || !AC) return;
  try {
    if (!live) {
      const c = new AC({ latencyHint: 'interactive' });
      live = makeEngine(c, true, false);
      live.out.gain.value = volume;
      c.onstatechange = () => { if (!live) return; if (c.state === 'running') housekeep(); else killAll(live); };      // 전화가 와서 끊긴 소리의 나머지가 돌아온 뒤에 나지 않게
    }
    const c = live.ctx;
    if (c.state !== 'running' && !document.hidden) { const p = c.resume(); if (p && p.catch) p.catch(() => {}); }
    else if (still >= 5) { still = 0; const p = c.suspend(); if (p && p.then) p.then(() => enabled && !document.hidden && c.resume()).catch(() => {}); }      // 시계가 1초 넘게 멎어 있다: 재웠다 깨운다
  } catch (e) {}
}
/* 0.2초마다: 끝난 소리 정리, 배경음 관리, 알갱이 묶음 미리 만들기·조금씩 갈아 끼우기 */
function housekeep() {
  const E = live; if (!E) return;
  const c = E.ctx, now = c.currentTime;
  sweep(E, now);
  if (c.state !== 'running') { still = 0; return; }
  if (now !== seenT) { seenT = now; still = 0; } else if (++still === 5) killAll(E);
  if (!enabled) { if (now > muteAt + 0.06) { try { c.suspend(); } catch (e) {} } return; }      // 꺼 두면 오디오 스레드도 쉰다
  const quiet = gameSpeed() < 0.5, want = ambWanted && !quiet;
  if (want && !E.amb) { if (E.warm) ambStart(E, false); }      // warm: 0 = 막 만든 문맥, -1 = 준비 끝(소리를 껐다 켰을 때도 여기로 온다)
  else if (!want && E.amb) ambStop(E, quiet);
  if (E.warm >= 0) { if (warmStep(E, E.warm)) E.warm++; else E.warm = -1; }
  else if (chance(0.12)) { const p = E.pools[POOL_KEYS[RI(0, POOL_KEYS.length - 1)]]; if (p) p.list[RI(0, p.list.length - 1)] = p.gen(E.sr); }   // 알갱이도 조금씩 새것으로: 되풀이가 굳지 않는다
}
function frame(dt) { acc += dt; if (acc >= 200) { acc = 0; housekeep(); } }
function onVis() {
  const E = live; if (!E) return;
  try {
    if (document.hidden) { killAll(E); E.ctx.suspend(); }                                  // 숨은 탭에서는 멈춘다. 예약해 둔 소리가 돌아왔을 때 뒤늦게 나지 않게 지운다
    else if (enabled) { const p = E.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
  } catch (e) {}
}
const GESTURES = ['pointerdown', 'pointerup', 'mousedown', 'touchend', 'keydown', 'click', 'p3dwake'];      // p3dwake: 아이폰 앱은 손길 없이도 소리를 낼 수 있어 main.js 가 켜자마자 보낸다

const Sfx = window.Sfx = {
  names: NAMES,
  get enabled() { return enabled; },
  get volume() { return volume; },
  set volume(v) { volume = clamp(+v || 0, 0, 1); if (live && enabled) live.out.gain.setTargetAtTime(volume, live.ctx.currentTime, 0.02); },
  get turnCue() { return turnCue; },
  set turnCue(v) { turnCue = v === 'tap' ? 'tap' : 'bell'; },
  get followCamera() { return follow; },
  set followCamera(v) { follow = !!v; },
  init() {
    if (inited) return; inited = true;
    for (const g of GESTURES) addEventListener(g, wake, { capture: true, passive: true });     // 계속 둔다: 멈췄던 문맥을 다음 입력에서 다시 깨운다
    document.addEventListener('visibilitychange', onVis);
    if (window.P3D && P3D.onFrame) P3D.onFrame(frame); else poll = setInterval(housekeep, 200);
  },
  setEnabled(b) {
    b = !!b; if (b === enabled) return;
    enabled = b;
    const E = live;
    if (!b) {
      if (E) {
        const t = E.ctx.currentTime, g = E.out.gain;
        g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 0.012);      // 틱 소리 없이 12ms 안에 무음
        muteAt = t; killAll(E); ambStop(E, true);
      }
    } else {
      wake();
      if (live) { const t = live.ctx.currentTime, g = live.out.gain; g.cancelScheduledValues(t); g.setValueAtTime(0, t); g.linearRampToValueAtTime(volume, t + 0.03); }
    }
  },
  play(name, opt) {
    const E = live;
    if (!enabled || !E || E.ctx.state !== 'running' || still >= 5 || gameSpeed() < 0.5) return;          // 멈춘 문맥에 예약하면 깨어날 때 한꺼번에 쏟아진다
    const key = resolve(name); if (!key) return;
    try { launch(E, key, opt || NOOPT, E.ctx.currentTime); } catch (e) {}
  },
  /* 길게 이어지는 소리를 도중에 거둔다(name 은 play 와 같다) */
  cut(name, secs) {
    const E = live; if (!E) return; const key = name === 'clip' ? name : resolve(name), t = E.ctx.currentTime;
    for (const V of E.voices) if (V.name === key && V.end > t) { try { V.nodes[0].gain.setTargetAtTime(0, t, (secs || 0.1) / 3); } catch (e) {} V.end = Math.min(V.end, t + (secs || 0.1) * 2); }
  },
  bus() { return live && enabled ? { ctx: live.ctx, out: live.out } : null; },              // 배경 음악(music.js)이 물리는 자리: 전체 음량·음소거 앞
  /* 조각 하나를 낸다 → 끝나는 때까지 남은 초(못 내면 0). */
  clip(buf, o) {
    const E = live;
    if (!buf || !enabled || !E || E.ctx.state !== 'running' || still >= 5 || gameSpeed() < 0.5) return 0;
    try { const V = launchClip(E, buf, o, E.ctx.currentTime); if (!V) return 0; return V.end - E.ctx.currentTime; } catch (e) { return 0; }
  },
  ambient(b) {
    ambWanted = !!b;
    const E = live; if (!E || E.ctx.state !== 'running' || !enabled) return;
    if (ambWanted && gameSpeed() >= 0.5) ambStart(E, false); else ambStop(E, false);
  },
  stats() {
    const E = live;
    return E ? { state: E.ctx.state, voices: E.voices.length, nodes: E.nodes, peakNodes: E.peak, played: E.played, ambient: !!E.amb, sampleRate: E.sr, time: E.ctx.currentTime }
      : { state: 'none', voices: 0, nodes: 0, peakNodes: 0, played: 0, ambient: false, sampleRate: 0, time: 0 };
  },
  debugRender(name, opt) {
    opt = opt || {};
    return new Promise((res, rej) => {
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) { rej(new Error('OfflineAudioContext 를 쓸 수 없습니다')); return; }
      if (name === 'bed') { bed().then(b => { const o = b.getChannelData(0).slice(0, BED_N * BED_SR); o.sampleRate = BED_SR; o.left = o; o.right = b.getChannelData(1).slice(0, BED_N * BED_SR); o.start = 0; res(o); }, rej); return; }
      const amb = name === 'ambience', buf = name && name.getChannelData ? name : null, key = amb || buf ? name : resolve(name);      // 이름 대신 AudioBuffer 를 주면 clip 으로 그린다
      if (!key) { rej(new Error('모르는 소리 이름: ' + name)); return; }
      /* 컴프레서는 막 만들어졌을 때 0.2초쯤 이득이 덜 열려 있다. 실제 게임에서는 늘 돌고 있으므로, 그만큼 비워 두고 그린 뒤 잘라 낸다 */
      const sr = opt.sampleRate || (live ? live.sr : 48000), secs = opt.secs || (amb ? 10 : 4.5), LEAD = 0.4, T0 = 0.02;
      const oc = new OAC(2, Math.ceil((secs + LEAD) * sr), sr), keep = rnd;
      let ready;
      if (opt.seed !== undefined) rnd = mulberry(opt.seed);
      try {
        const E = makeEngine(oc, false, opt.seed !== undefined);
        if (amb) { ready = ambStart(E, true); }
        else { for (let i = Math.max(1, opt.stack | 0); i > 0; i--) if (buf) launchClip(E, buf, opt, LEAD + T0); else launch(E, key, opt, LEAD + T0); ready = Promise.resolve(); }      // stack: 같은 소리를 겹쳐 리미터 시험
      } catch (e) { rnd = keep; rej(e); return; }
      rnd = keep;
      ready.then(() => new Promise((ok, no) => { oc.oncomplete = e => ok(e.renderedBuffer); const p = oc.startRendering(); if (p && p.then) { oc.oncomplete = null; p.then(ok, no); } })).then(buf => {
        const i0 = Math.round(LEAD * sr), L = buf.getChannelData(0).subarray(i0), Rr = buf.getChannelData(1).subarray(i0); let n = L.length;
        if (!amb) { while (n > 1 && Math.abs(L[n - 1]) < 2e-5 && Math.abs(Rr[n - 1]) < 2e-5) n--; n = Math.min(L.length, n + Math.ceil(sr * 0.005)); }   // 뒤의 무음은 잘라 낸다
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) out[i] = (L[i] + Rr[i]) * 0.5;
        out.sampleRate = sr; out.left = L.slice(0, n); out.right = Rr.slice(0, n); out.start = T0;
        res(out);
      }).catch(rej);
    });
  },
  _dispose() {
    for (const g of GESTURES) removeEventListener(g, wake, { capture: true });
    document.removeEventListener('visibilitychange', onVis);
    if (poll) clearInterval(poll);
    enabled = false;
    if (live) { try { live.ctx.close(); } catch (e) {} live = null; }
  },
};
})();
