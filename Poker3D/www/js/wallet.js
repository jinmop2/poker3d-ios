/* wallet.js — 지갑: 칩으로 바꾸기 전의 돈.  전역: Wallet
 *
 * 홀덤·블랙잭·슬롯이 같은 칩(Game.players[0].chips)을 쓰고, 그 칩은 모두 이 지갑에서 산 것이다. 놀이용 숫자일 뿐 실제 돈과는 상관없다.
 *   Wallet.cash              지갑에 남은 돈
 *   Wallet.held              지금 가진 칩이 지갑에서 산 칩인가(토너먼트 칩은 아니다)
 *   Wallet.options(bb)       바이인으로 고를 수 있는 금액들(50·100·200BB, 적어도 1,000·2,000·4,000). 지갑에 있는 만큼만
 *   Wallet.pick(bb)          그중 기본(100BB)      Wallet.range(bb) [가장 적은, 가장 많은 바이인]
 *   Wallet.buy(n) → n        지갑에서 n 을 칩으로. 모자라면 0
 *   Wallet.enter(n) → n      토너먼트 참가비를 낸다(칩을 산 것이 아니다). 모자라면 0     Wallet.refund(n) 참가비를 돌려받는다     Wallet.win(n) 상금
 *   Wallet.cashOut(n)        칩 n 을 지갑으로
 *   Wallet.fill() → 채운 돈    빈 지갑을 다시 채운다: 하루에 세 번 FILL(2,000). 오늘 다 썼으면 0      Wallet.canFill 오늘 채울 수 있는가
 *   Wallet.daily = false     하루 한 번 제한을 끈다(검사용)
 *   Wallet.net(chips)        오늘 손익(지금 가진 칩 포함)      Wallet.last  마지막 캐시아웃의 손익(그 칩을 사려고 낸 돈과 견준 것)
 *   Wallet.live = n          지금 테이블에 있는 내 칩(창을 닫았다 열면 지갑으로 돌아온다)
 *   Wallet.adopt(n)          계정에 저장되어 있던 지갑으로 바꾼다
 *   Wallet.load(hot) / Wallet.state()    이어 가기.  저장: localStorage 'p3d.wallet'
 */
(function () {
'use strict';
const KEY = 'p3d.wallet', START = 10000, FILL = 2000, FREE = 3, ADS = 5;      // 하루에 그냥 채우기 FREE 번, 그 뒤 광고를 보고 ADS 번
const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
const S = { cash: START, inn: 0, out: 0, filled: 0, buys: 0, fee: 0, fees: 0, prize: 0, held: false, live: 0, at: 0, t0: Date.now(), day: '' };      // at = 마지막으로 칩을 다 바꾼 때까지 산 돈. inn·out 에는 대회 참가비(fee, fees 번)와 상금(prize)도 들어 있다
/* S.day = '날짜#그냥 채운 횟수#광고로 채운 횟수'(예전 저장분은 날짜만: 한 번 채운 것으로 친다) */
const used = () => { const a = String(S.day).split('#'); return a[0] !== today() ? [0, 0] : [a.length > 1 ? +a[1] || 0 : 1, +a[2] || 0]; }, mark = (n, a) => { S.day = today() + '#' + n + '#' + a; };
const num = v => Number.isFinite(+v) && +v >= 0 ? Math.round(+v) : 0;
let wrote = '';
function save() { const s = JSON.stringify({ cash: S.cash, live: S.held ? S.live : 0, day: S.day }); if (s === wrote) return; wrote = s; try { localStorage.setItem(KEY, s); } catch (e) {} }
const unit = bb => Math.max(1000, Math.ceil(50 * (bb || 20) / 500) * 500);
const Wallet = window.Wallet = {
  START, FILL, daily: !window.__nodaily, last: 0, returned: 0, get canFill() { return !Wallet.daily || used()[0] < FREE; }, get fillsLeft() { return Wallet.daily ? FREE - used()[0] : 99; },
  /* 광고: 그냥 채우기를 다 쓴 뒤, 광고를 보여 줄 수 있는 곳(아이폰 앱이 P3D_AD 를 준다)에서만 */
  get adsLeft() { return ADS - used()[1]; }, get canAd() { return Wallet.daily && typeof window.P3D_AD === 'function' && used()[0] >= FREE && used()[1] < ADS; },
  adFill() { const [n, a] = used(); if (a >= ADS) return 0; mark(n, a + 1); S.cash += FILL; S.filled += FILL; save(); return FILL; },                       // returned = 오래 자리를 비워 지갑으로 돌아온 칩(이번에 켤 때)
  get cash() { return S.cash; }, get held() { return S.held; }, get inn() { return S.inn; }, get out() { return S.out; }, get buys() { return S.buys; }, get fee() { return S.fee; }, get fees() { return S.fees; }, get prize() { return S.prize; }, get filled() { return S.filled; }, get since() { return S.t0; },
  options(bb) { const u = unit(bb); return [u, 2 * u, 4 * u].filter(n => n <= S.cash); },
  pick(bb) { const o = Wallet.options(bb); return o[Math.min(1, o.length - 1)] || 0; },
  range(bb) { const u = unit(bb); return [u, 4 * u]; },
  buy(n) { n = num(n); if (!n || n > S.cash) return 0; S.cash -= n; S.inn += n; S.buys++; S.held = true; S.live += n; save(); return n; },
  enter(n) { n = num(n); if (!n || n > S.cash) return 0; S.cash -= n; S.inn += n; S.at += n; S.fee += n; S.fees++; S.held = false; S.live = 0; save(); return n; },
  refund(n) { n = num(n); S.cash += n; S.inn = Math.max(0, S.inn - n); S.at = Math.max(0, S.at - n); S.fee = Math.max(0, S.fee - n); S.fees = Math.max(0, S.fees - 1); save(); },
  win(n) { n = num(n); S.cash += n; S.out += n; S.prize += n; save(); return n; },
  adopt(n) { S.cash = num(n); S.inn = S.out = S.filled = S.buys = S.fee = S.fees = S.prize = S.at = 0; S.t0 = Date.now(); save(); },      // 계정에 저장된 지갑으로 바꾼다(cloud.js). 오늘 손익은 여기서부터 다시 센다
  cashOut(n) { n = num(n); if (S.held) { S.cash += n; S.out += n; Wallet.last = n - S.inn + S.at; S.at = S.inn; } S.held = false; S.live = 0; save(); },
  fill() { if (!Wallet.canFill) return 0; { const [n, a] = used(); mark(n + 1, a); } S.cash += FILL; S.filled += FILL; save(); return FILL; },
  net(chips) { return S.out + (S.held ? num(chips) : 0) - S.inn; },
  fresh() { S.at = S.inn = S.out = S.buys = S.filled = S.fee = S.fees = S.prize = 0; S.t0 = Date.now(); },
  set live(n) { if (!S.held) return; S.live = num(n); save(); },
  state() { return Object.assign({}, S); },
  /* hot = 새 버전이 올라와 이어받은 상태(칩이 그대로 있다). chips = 그 칩(지갑이 없던 때의 저장분이면 2,000 을 산 것으로 친다) */
  load(hot, chips) {
    let old = null; try { old = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (hot && typeof hot === 'object') { for (const k of ['cash', 'inn', 'out', 'filled', 'buys', 'fee', 'fees', 'prize', 'live', 'at']) S[k] = num(hot[k]); S.held = !!hot.held; S.t0 = num(hot.t0) || Date.now(); S.day = typeof hot.day === 'string' ? hot.day : ''; return; }
    if (old && typeof old === 'object') { if (typeof old.day === 'string') S.day = old.day; Wallet.returned = chips === undefined ? num(old.live) : 0; S.cash = num(old.cash) + Wallet.returned; }
    if (chips !== undefined) { S.held = true; S.inn = 2000; S.buys = 1; S.live = num(chips); }
    save();
  },
};
})();
