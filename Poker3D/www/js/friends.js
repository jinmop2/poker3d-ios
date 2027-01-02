/* friends.js — 친구 목록과 초대(아이폰 앱의 온라인에서만 켜진다).  전역: Friends
 *   사람마다 친구 코드(8자, 이 기기나 계정에 남는다)가 있고, 그 코드의 길(r/<코드>/home)이 그 사람의 문 앞이다.
 *     내 문 앞에는 내 줄 { k:'me', nm, rc: 지금 있는 온라인 방 코드 } 을 걸어 둔다 → 내 코드를 아는 친구가 한 번씩 읽어 '접속 중 · 방에 있음'을 안다.
 *     친구의 문 앞에 { k:'inv', nm, fc: 내 코드, rc } 를 걸면 초대, { k:'add', nm, fc } 를 걸면 '친구로 추가했다'는 알림이다(잠깐 걸었다 뗀다).
 *   Friends.on  켜져 있나      Friends.code 내 코드('' = 아직 없음)      Friends.show(코드) → 'ABCD-2345'      Friends.parse(글) → 코드 | ''
 *   Friends.list → [{ c, n, on, rc, sent }]      Friends.invites → [{ n, fc, rc }]      Friends.asks → [{ n, c }]      Friends.recent → [{ n, c }] 같이 친 사람 중 친구가 아닌 사람
 *   Friends.add(코드, 이름) → '' | 안 되는 까닭      Friends.remove(코드)      Friends.invite(코드) 지금 방으로 부른다      Friends.met([{ c, n }]) 같이 친 사람을 알려 준다
 *   Friends.room(코드 | '') 내가 있는 온라인 방      Friends.watch(켬) 목록을 보고 있는 동안 친구들의 상태를 읽는다      Friends.change(f) 바뀔 때마다 f()
 *   Friends.state() / Friends.adopt(o)  계정에 두고 받아 오기(cloud.js)
 */
const Friends = (() => {
'use strict';
const FK = 'p3d.fc', LK = 'p3d.friends', NM = 'p3d.name', ABC = 'abcdefghjkmnpqrstuvwxyz23456789', MAX = 40;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const C = () => window.Cloud && Cloud.on ? Cloud : null;
const ok = c => typeof c === 'string' && c.length === 8 && /[a-z]/.test(c) && [...c].every(x => ABC.includes(x));
const clean = s => { const v = String(s == null ? '' : s).normalize('NFC').replace(/[^\uac00-\ud7a3A-Za-z0-9]/g, '').trim().slice(0, 8); return v && Words.name(v) ? '손님' : v || '손님'; };      // 금지어가 든 이름은 '손님'으로
const show = c => (c.slice(0, 4) + '-' + c.slice(4)).toUpperCase();
/* 받은 글에서 친구 코드를 찾는다(줄표·빈칸·대소문자는 가리지 않는다). 방 코드는 숫자뿐이라 걸리지 않는다 */
function parse(text) {
  for (const m of String(text || '').matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z0-9]{4})[-\s]?([A-Za-z0-9]{4})(?![A-Za-z0-9])/g)) { const c = (m[1] + m[2]).toLowerCase(); if (ok(c)) return c; }
  return '';
}
const myName = () => clean(store.get(NM));
let mine = '', list = [], stat = {}, invites = [], asks = [], recent = [], room = '', fns = [], hub = null, ch = null, opening = null, watching = false, pollT = 0, sent = {}, rev = 0;
const fire = () => { rev++; for (const f of fns.slice()) try { f(); } catch (e) { /* 받는 쪽의 일 */ } };
const has = c => c === mine || list.some(f => f.c === c);
function load() {
  const c = store.get(FK); mine = ok(c) ? c : '';
  try { const l = JSON.parse(store.get(LK) || '[]'); list = (Array.isArray(l) ? l : []).filter(f => f && ok(f.c) && f.c !== mine).slice(0, MAX).map(f => ({ c: f.c, n: clean(f.n) })); } catch (e) { list = []; }
}
const save = () => { store.set(LK, JSON.stringify(list)); const c = C(); if (c) c.push(); };
function code() {
  if (mine) return mine;
  const a = new Uint8Array(8); do { crypto.getRandomValues(a); mine = Array.from(a, x => ABC[x % ABC.length]).join(''); } while (!ok(mine));
  store.set(FK, mine); return mine;
}
/* 내 문 앞을 연다: 내 줄을 걸고, 남이 건 줄(초대 · 친구 추가)을 듣는다 */
const me = () => ({ k: 'me', nm: myName(), rc: room });
function open() {
  const c = C(); if (!c) return Promise.resolve(false);
  return opening || (opening = c.hub(code()).then(h => { if (!h) { opening = null; return false; } hub = h; ch = h('home'); ch.set(me()); ch.on(read); { const n = store.get(NM); if (n) claim(n).then(w => { if (w && store.get(NM) === n) { store.set(NM, ''); fire(); } }); } return true; }, () => { opening = null; return false; }));
}
function read() {
  if (!ch) return; const rows = ch.list(), inv = [], ask = [];
  for (const p of rows) {
    const s = p.s || {}, fc = ok(s.fc) ? s.fc : '';
    if (s.k === 'inv' && typeof s.rc === 'string' && /^\d{6,8}$/.test(s.rc) && s.rc !== room && !inv.some(i => i.rc === s.rc)) inv.push({ n: clean(s.nm), fc, rc: s.rc });
    if (s.k === 'add' && fc && !has(fc) && !ask.some(a => a.c === fc)) ask.push({ n: clean(s.nm), c: fc });
  }
  const key = JSON.stringify([inv, ask]); if (key === read.key) return; read.key = key;
  const fresh = inv.filter(i => !invites.some(o => o.rc === i.rc)); invites = inv.slice(0, 4);
  for (const a of ask) if (!asks.some(o => o.c === a.c)) asks.push(a); asks = asks.filter(a => !has(a.c)).slice(-6);      // 알림은 건 사람이 떼어도 남겨 둔다(이번에 켜 둔 동안)
  if (fresh.length) banner(fresh[0]); else if (!invites.length) banner(null);
  fire();
}
/* 초대가 오면 화면 위에 한 줄: 참가 · 닫기. 건 사람이 떼면(40초쯤) 사라진다 */
let bar = null, shown = '';
function banner(i) {
  if (!i) { if (bar) bar.hidden = true; shown = ''; return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'invite'; bar.setAttribute('role', 'alert'); document.body.appendChild(bar); }
  const t = document.createElement('span'), go = document.createElement('button'), x = document.createElement('button');
  t.textContent = i.n + '의 초대'; go.type = x.type = 'button'; go.className = 'btn next'; go.textContent = '참가'; x.className = 'btn'; x.textContent = '닫기';
  go.onclick = () => { banner(null); if (window.Net && Net.join) Net.join(i.rc); }; x.onclick = () => banner(null);
  bar.textContent = ''; bar.append(t, go, x); bar.hidden = false; shown = i.rc;
  try { if (window.Sfx) Sfx.play('turn'); } catch (e) { /* 소리 없이 */ }
}
/* 친구들의 문 앞을 한 번씩 읽는다(목록을 보는 동안 15초마다) */
let polling = false;
async function poll() {
  const c = C(); if (!c || polling) return; polling = true;
  try {
    await Promise.all(list.slice().map(async f => {
      const rows = await c.peek(f.c, 'home'); if (!rows) return;
      const r = rows.find(p => p.s && p.s.k === 'me'), o = r ? { on: true, rc: typeof r.s.rc === 'string' && /^\d{6,8}$/.test(r.s.rc) ? r.s.rc : '' } : { on: false, rc: '' };
      if (r && r.s.nm && clean(r.s.nm) !== f.n && clean(r.s.nm) !== '손님') { f.n = clean(r.s.nm); store.set(LK, JSON.stringify(list)); }
      stat[f.c] = o;
    }));
  } finally { polling = false; }
  fire();
}
function watch(on) {
  watching = !!on && !!C(); clearInterval(pollT); pollT = 0;
  if (watching) { open(); poll(); pollT = setInterval(() => { if (!document.hidden) poll(); }, 15000); }
}
/* 남의 문 앞에 잠깐 걸어 두는 줄: ms 동안 8초마다 다시 적고, 끝나면 뗀다 */
function hang(c, o, ms) {
  const cl = C(); if (!cl) return; const k = c + o.k; if (sent[k]) clearInterval(sent[k].t);
  const s = sent[k] = { until: Date.now() + ms, t: 0 }, stop = () => { clearInterval(s.t); if (sent[k] === s) delete sent[k]; cl.post(c, 'home', null); fire(); };
  cl.post(c, 'home', o); s.t = setInterval(() => { if (Date.now() > s.until || (o.k === 'inv' && room !== o.rc)) stop(); else cl.post(c, 'home', o); }, 8000);
  fire();
}
/* 닉네임 장부(서버 nm/<열쇠> = { u 계정, fc 친구 코드 }): 한 닉네임은 한 계정만 쓴다. 열쇠 = 소문자로 바꾼 글자마다 36진 세 자리
 * claim(이름) → '' 내 것이 됨(또는 온라인이 아니라 못 물어봄) | 안 되는 까닭.   find(이름) → 그 사람의 친구 코드 | '' */
const NK = 'p3d.nm', nkey = n => [...String(n).toLowerCase()].map(x => x.charCodeAt(0).toString(36).padStart(3, '0')).join('');
async function claim(n) {
  const c = C(); n = String(n || '').normalize('NFC').replace(/[^\uac00-\ud7a3A-Za-z0-9]/g, '').slice(0, 8); if (!c || !n) return '';
  try {
    await c.guest(); const u = c.user; if (!u) return '';
    const k = nkey(n), r = await c.db('GET', 'nm/' + k); if (!r.ok) return '';
    if (r.json && r.json.u && r.json.u !== u.uid) return '이미 쓰는 닉네임';
    await c.db('PUT', 'fc/' + code(), u.uid);
    const w = await c.db('PUT', 'nm/' + k, { u: u.uid, fc: code() }); if (!w.ok) { const again = await c.db('GET', 'nm/' + k); return again.ok && again.json && again.json.u !== u.uid ? '이미 쓰는 닉네임' : ''; }
    const old = store.get(NK); if (old && old !== k && /^[a-z0-9]{3,24}$/.test(old)) c.db('DELETE', 'nm/' + old); store.set(NK, k); return '';
  } catch (e) { return ''; }
}
async function find(n) {
  const c = C(); n = String(n || '').normalize('NFC').replace(/[^\uac00-\ud7a3A-Za-z0-9]/g, '').slice(0, 8); if (!c || !n) return '';
  try { const r = await c.db('GET', 'nm/' + nkey(n)); return r.ok && r.json && ok(r.json.fc) ? r.json.fc : ''; } catch (e) { return ''; }
}
function add(c, name) {
  if (!C()) return '온라인에서만 가능'; if (!ok(c)) return '친구 코드 8자'; if (c === code()) return '내 코드'; if (list.some(f => f.c === c)) return '이미 친구';
  if (list.length >= MAX) return '친구는 ' + MAX + '명까지';
  list.unshift({ c, n: clean(name || '친구') }); asks = asks.filter(a => a.c !== c); recent = recent.filter(a => a.c !== c); save();
  open(); hang(c, { k: 'add', nm: myName(), fc: mine }, 20000); poll(); fire(); return '';
}
function remove(c) { list = list.filter(f => f.c !== c); delete stat[c]; save(); fire(); }
function invite(c) { if (!room || !list.some(f => f.c === c)) return false; hang(c, { k: 'inv', nm: myName(), fc: code(), rc: room }, 40000); return true; }
function met(l) {
  let ch2 = false;
  for (const m of Array.isArray(l) ? l : []) if (m && ok(m.c) && !has(m.c) && !recent.some(r => r.c === m.c)) { recent.unshift({ c: m.c, n: clean(m.n) }); ch2 = true; }
  recent = recent.filter(r => !has(r.c)).slice(0, 8); if (ch2) fire();
}
load();
/* 친구가 있으면 켤 때부터 문을 열어 둔다(초대를 받게). 없으면 '친구랑 하기'를 처음 열 때 */
if (C() && list.length) setTimeout(open, 2500);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ch) { ch.set(me()); if (watching) poll(); } });
return {
  get on() { return !!C(); }, get code() { return C() ? code() : ''; }, get rev() { return rev; }, show, parse,
  get list() { return list.map(f => Object.assign({ on: false, rc: '', sent: !!sent[f.c + 'inv'] }, stat[f.c], f)); },
  get invites() { return invites.filter(i => i.rc !== room); }, get asks() { return asks.slice(); }, get recent() { return recent.slice(); },
  add, remove, invite, met, watch, claim, find, change(f) { fns.push(f); }, get rc() { return room; },
  room(c) { c = typeof c === 'string' ? c : ''; if (c === room) return; room = c; if (ch) ch.set(me()); if (shown && shown === room) banner(null); read.key = ''; read(); },
  rename() { if (ch) ch.set(me()); },
  state() { return mine || list.length ? { c: mine, l: list } : undefined; },
  adopt(o) {
    if (!o || typeof o !== 'object') return;
    if (ok(o.c) && o.c !== mine && !hub) { mine = o.c; store.set(FK, mine); }      // 계정의 코드를 쓴다(문을 이미 열었으면 이번에는 그대로)
    for (const f of Array.isArray(o.l) ? o.l : []) if (f && ok(f.c) && !has(f.c) && list.length < MAX) list.push({ c: f.c, n: clean(f.n) });
    store.set(LK, JSON.stringify(list)); fire();
  },
};
})();
window.Friends = Friends;
