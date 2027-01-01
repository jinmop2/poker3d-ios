/* rank.js — 폰 앱 '순위': 뱅크롤(지갑 + 테이블 위 칩) 순위. 친구 · 전체 · 주간(이번 주에 불린 칩).  전역: Rank
 * 아이폰 앱의 온라인(Cloud.on)에서만 켜진다. 서버에는 rank/<계정> = { n 닉네임, b 뱅크롤, w 이번 주에 불린 칩, wk 주 번호, fc 친구 코드, at } 한 줄만 둔다.
 *   Rank.push()  내 줄을 새로 적는다(판이 끝날 때, 1분에 한 번까지)      Rank.week  이번 주 번호 */
const Rank = (() => {
'use strict';
const C = () => window.Cloud && Cloud.on ? Cloud : null, fmt = n => Math.round(n).toLocaleString('ko-KR');
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const clean = s => { const v = String(s == null ? '' : s).normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 8); return v && Words.name(v) ? '손님' : v || '손님'; };      // 금지어가 든 이름은 '손님'으로
const week = () => Math.floor((Date.now() / 864e5 + 3) / 7);                 // 월요일(UTC)에 바뀐다
const myName = () => { try { return clean(localStorage.getItem('p3d.name')); } catch (e) { return '손님'; } };
let wkBase = null, last = 0, lastKey = '';
/* 서버는 뱅크롤이 한꺼번에 뛰는 글을 받지 않는다: 여유(k)는 10만까지, 한 시간에 18만씩 찬다. 넘는 몫은 다음 번에 마저 올린다 */
const CAP = 100000, RATE = 0.05, FIRST = 200000; let gate = null;
async function gateOf(c) {
  if (gate && gate.u === c.user.uid) return gate;
  const r = await c.db('GET', 'rank/' + c.user.uid); if (!r.ok) return null; const v = r.json;
  return gate = v && typeof v.b === 'number' ? { u: c.user.uid, b: v.b, k: typeof v.k === 'number' ? v.k : CAP, t: Math.min(Date.now(), (+v.at || 0) + 120000) } : { u: c.user.uid, b: null, k: CAP, t: Date.now() };
}
function mine() {
  const c = C(), b = c ? c.worth() : -1; if (b < 0) return null;
  const wk = week(); if (!wkBase) wkBase = Phone.store('rank') || {};
  if (wkBase.wk !== wk || typeof wkBase.b !== 'number') { wkBase = { wk, b }; Phone.store('rank', wkBase); }
  return { n: myName(), b, w: b - wkBase.b, wk, fc: window.Friends && Friends.on && Friends.code || '' };
}
async function push(force) {
  const c = C(), m = mine(); if (!c || !m || !c.user) return false;
  const key = JSON.stringify(m); if (!force && (key === lastKey || Date.now() - last < 60000)) return false;
  last = Date.now(); const g = await gateOf(c); if (!g) return false; let b = m.b, k;
  if (g.b == null) { b = Math.min(b, FIRST); k = CAP; }
  else { const a = Math.max(0, Math.floor(Math.min(CAP, g.k + Math.max(0, Date.now() - g.t) * RATE)) - 1), up = b - g.b; if (up > a) { b = g.b + a; k = 0; } else k = Math.min(CAP, a - Math.max(0, up)); }
  const r = await c.db('PUT', 'rank/' + c.user.uid, Object.assign({ at: c.NOW }, m, { b, k, w: Math.min(m.w, b) }));
  if (r.ok) { gate = { u: c.user.uid, b, k, t: Date.now() }; lastKey = b === m.b ? key : ''; } else gate = null;      // 안 받아 주면 서버의 줄을 다시 읽고 맞춘다
  return r.ok;
}
const rows = j => Object.entries(j && typeof j === 'object' ? j : {}).map(([u, v]) => v && typeof v === 'object' ? { u, n: clean(v.n), b: +v.b || 0, w: +v.w || 0, wk: v.wk | 0, fc: String(v.fc || '') } : null).filter(Boolean);
const cache = {};
async function load(tab) {
  const c = C(); if (!c) return null; const k = cache[tab]; if (k && Date.now() - k.t < 30000) return k.l;
  await c.guest(); await push(true);
  let l = [];
  if (tab === 'day') l = Object.entries((await c.db('GET', 'day/' + Game.daily.day, undefined, 'orderBy=%22c%22&limitToLast=50')).json || {}).map(([u, v]) => v && typeof v === 'object' ? { u, n: clean(v.n), c: +v.c || 0 } : null).filter(Boolean).sort((a, b) => b.c - a.c);
  else if (tab === 'all') l = rows((await c.db('GET', 'rank', undefined, 'orderBy=%22b%22&limitToLast=50')).json).sort((a, b) => b.b - a.b);
  else if (tab === 'week') { const wk = week(); l = rows((await c.db('GET', 'rank', undefined, 'orderBy=%22w%22&limitToLast=80')).json).filter(r => r.wk === wk).sort((a, b) => b.w - a.w).slice(0, 50); }
  else {
    const fs = window.Friends && Friends.on ? Friends.list : [], got = await Promise.all(fs.map(f => c.db('GET', 'rank', undefined, 'orderBy=%22fc%22&equalTo=%22' + f.c + '%22&limitToFirst=1')));
    got.forEach((r, i) => { const x = rows(r.json)[0]; if (x) { x.n = fs[i].n || x.n; l.push(x); } });
    const m = mine(); if (m && c.user) l.push(Object.assign({ u: c.user.uid }, m)); l.sort((a, b) => b.b - a.b);
  }
  cache[tab] = { t: Date.now(), l }; return l;
}
if (window.Phone) {
  Phone.css(`.rk{flex:1;min-height:0;display:flex;flex-direction:column}.rk .tabs{display:flex;gap:6px;padding:8px 16px 6px}
.rk .tabs button{flex:1;min-height:40px;border:1px solid var(--ph-line);border-radius:20px;background:transparent;color:var(--ph-sub);font:600 14px/1 var(--body);cursor:pointer}
.rk .tabs button[aria-selected="true"]{background:var(--ph-accent);border-color:transparent;color:#1b1512}
.rk ol{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;list-style:none;margin:0;padding:0 16px 14px}
.rk li{display:flex;align-items:baseline;gap:10px;padding:11px 4px;border-top:1px solid var(--ph-line);font-variant-numeric:tabular-nums}.rk li:first-child{border-top:0}
.rk li i{width:2.2em;font-style:normal;color:var(--ph-sub);font-size:13.5px}.rk li b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.rk li span{font-weight:600}.rk li.me{color:var(--ph-accent)}.rk li.me i{color:inherit}.rk .none{padding:26px 4px;color:var(--ph-sub);text-align:center}
.rk li.go{flex-direction:column;align-items:stretch;gap:8px;padding:12px 4px 14px}.rk li.go small{color:var(--ph-sub);font-size:12.5px;text-align:center}`);
  let tab = 'friends', seq = 0;
  Phone.add({
    id: 'rank', name: '순위', tint: '#6a4fa0', order: 40,
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20V10M12 20V4M16 20v-7M4 20h16"/></svg>',
    open(el) {
      const w = mk('div', 'rk'), tabs = mk('div', 'tabs'), ol = mk('ol'), bs = {}; tabs.setAttribute('role', 'tablist'); w.append(tabs, ol); el.append(w);
      const show = async t => {
        tab = t; const my = ++seq; for (const k in bs) bs[k].setAttribute('aria-selected', k === t);
        ol.textContent = ''; ol.append(mk('li', 'none', '불러오는 중'));
        const l = C() ? await load(t) : null, c = C(), me = c && c.user && c.user.uid; if (my !== seq || !ol.isConnected) return;
        ol.textContent = '';
        if (t === 'day') {                                   // 오늘의 대회: 참가 단추(하루 한 번)와 오늘 순위
          const D = Game.daily, li = mk('li', 'go'), b = mk('button', 'ph-btn hot', D.running ? '진행 중' : D.done ? '오늘 ' + (D.place ? D.place + '위' : '참가함') : '참가 · 무료'); b.type = 'button'; b.disabled = D.done || D.running;
          b.onclick = () => { const why = D.start(); if (why) { b.textContent = why; b.disabled = true; } else Phone.close(); };
          li.append(b, mk('small', '', '하루 한 번 · 리엔트리 없음 · 1위 ' + fmt(D.prizes[0]))); ol.append(li);
          if (l) l.forEach((r, i) => { const x = mk('li', r.u === me ? 'me' : ''); x.append(mk('i', '', String(i + 1)), mk('b', '', r.n), mk('span', '', (100 - Math.floor(r.c / 10000)) + '위')); ol.append(x); });
          return;
        }
        if (!l) { ol.append(mk('li', 'none', '연결 안 됨')); return; }
        if (!l.length || t === 'friends' && l.length < 2) ol.append(mk('li', 'none', t === 'friends' ? '친구를 추가하면 여기에 보여요' : '아직 없음'));
        l.forEach((r, i) => { const li = mk('li', r.u === me ? 'me' : ''), v = t === 'week' ? r.w : r.b; li.append(mk('i', '', String(i + 1)), mk('b', '', r.n), mk('span', '', (t === 'week' && v > 0 ? '+' : '') + fmt(v))); ol.append(li); });
        if (t !== 'friends' && me && !l.some(r => r.u === me)) { const m = mine(); if (m) { const li = mk('li', 'me'); li.append(mk('i', '', '–'), mk('b', '', m.n), mk('span', '', (t === 'week' && m.w > 0 ? '+' : '') + fmt(t === 'week' ? m.w : m.b))); ol.append(li); } }
      };
      const on = !!C(); if (!on) tab = 'day'; tabs.hidden = !on;      // 온라인이 아닌 곳에서는 오늘의 대회만
      for (const [k, n] of [['friends', '친구'], ['all', '전체'], ['week', '주간'], ['day', '오늘']]) { const b = bs[k] = mk('button', '', n); b.setAttribute('role', 'tab'); b.onclick = () => show(k); tabs.append(b); }
      show(tab);
    },
  });
}
if (window.P3D && P3D.on) P3D.on('over', () => { push(); });
/* 오늘의 대회 성적: 순위가 높을수록, 같으면 오래 버틴 쪽이 위. 하루에 한 번만 적힌다(서버 규칙) */
async function day(d) {
  const c = C(); if (!c || !d.daily) return; await c.guest(); if (!c.user) return;
  await c.db('PUT', 'day/' + d.daily + '/' + c.user.uid, { n: myName(), c: (100 - Math.min(99, d.place)) * 10000 + Math.min(9999, d.hands | 0), at: c.NOW }); delete cache.day; push(true);
}
if (window.P3D && P3D.on) P3D.on('tour', d => { day(d); });
return { push, load, get week() { return week(); }, _mine: mine };
})();
window.Rank = Rank;
