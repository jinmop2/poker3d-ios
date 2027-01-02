/* cloud.js — 계정과 온라인 방(아이폰 앱에서만 켜진다).  전역: Cloud
 *
 * 앱이 Firebase 설정(window.P3D_FB = { apiKey, db, … }: 앱에 넣은 GoogleService-Info.plist 에서 읽은 값)을 주면 켜지고, 없으면(claude.ai 페이지 등)
 * Cloud.on 이 false 이고 바깥으로 아무것도 보내지 않는다. SDK 없이 REST 만 쓴다(로그인 = Identity Toolkit, 자료 = Realtime Database).
 *
 * 계정: 게스트(익명 계정) · Apple · Google. Apple/Google 버튼은 앱의 로그인 창(webkit.messageHandlers.auth)이 준 id_token 을 Firebase 계정으로 바꾼다.
 *   게스트로 있다가 로그인하면 그 계정에 이어 붙고, 이미 있는 계정이면 그 계정으로 바뀐다. 서버에 두는 것은 닉네임·지갑·전적뿐(메일·이름은 받지 않는다).
 *   Cloud.user → null | { uid, kind: 'guest' | 'apple' | 'google' }      Cloud.signIn(kind) → '' | 오류 글      Cloud.signOut()      Cloud.remove() → 계정과 자료 삭제
 *   Cloud.push() 지금 지갑·전적·닉네임을 계정에 적는다(로그인한 계정만). 다른 기기에서 친 것이 더 새것이면 그것을 받아 온다(아래 '여러 기기')
 *   Cloud.watch(f)  계정 상태가 바뀔 때마다 f()
 *   Cloud.post(code, chan, o|null) 남의 길에 한 줄 적기·지우기      Cloud.peek(code, chan) → [{ peer, s }] | null 한 번 읽기      Cloud.share(글) 공유 창(friends.js 가 쓴다)
 *
 * 온라인 방: Cloud.hub(코드) → 길(name → { me, set, list, on, leave }) | null.  net.js 의 '상태 한 장' 길과 같은 모양이다.
 *   /r/{코드}/{길}/{내 계정_기기} = { s: 상태(JSON 글), at: 서버 시각 }. 한 줄기(EventSource)로 코드 아래 전부를 듣고, 안 되면 1.2초마다 읽는다.
 *   4초마다 at 을 새로 적어 살아 있음을 알리고, 13초 넘게 조용한 사람은 목록에서 뺀다. 나갈 때 내 줄을 지운다(남은 찌꺼기는 10분 뒤 누구나 지울 수 있다).
 */
(function () {
'use strict';
const CF = window.P3D_FB && typeof window.P3D_FB.apiKey === 'string' && typeof window.P3D_FB.db === 'string' && window.P3D_FB.apiKey && window.P3D_FB.db ? window.P3D_FB : null;
const AK = 'p3d.acct', NM = 'p3d.name';
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const AUTH = CF && (CF.auth || 'https://identitytoolkit.googleapis.com') + '/v1/accounts:', TOKEN = CF && (CF.token || 'https://securetoken.googleapis.com') + '/v1/token', KEYQ = CF && '?key=' + encodeURIComponent(CF.apiKey);
const DB = CF && CF.db.replace(/\/+$/, '');
const dbUrl = (path, tok) => DB + '/' + path + '.json?' + (CF.ns ? 'ns=' + encodeURIComponent(CF.ns) + '&' : '') + 'auth=' + encodeURIComponent(tok);
const NOW = { '.sv': 'timestamp' };

/* ───────────── 앱에 부탁하기(로그인 창, 그리고 페이지에서 바로 못 보낼 때의 요청) ───────────── */
const native = name => window.webkit && webkit.messageHandlers && webkit.messageHandlers[name];
let askNo = Math.floor(Date.now() / 1000) % 1e6 * 1000; const asks = new Map();      // 페이지를 다시 연 뒤에 늦게 온 답이 새 부탁과 번호가 겹치지 않게
window.nativeReply = (id, res) => { const f = asks.get(id); if (f) { asks.delete(id); f(res && typeof res === 'object' ? res : {}); } };
const ask = (name, msg, ms) => new Promise(done => {
  const h = native(name); if (!h) return done({ error: 'none' });
  const id = ++askNo; asks.set(id, done); setTimeout(() => window.nativeReply(id, { error: 'timeout' }), ms);
  try { h.postMessage(Object.assign({ id }, msg)); } catch (e) { window.nativeReply(id, { error: 'none' }); }
});
/* 요청은 두 길로 보낼 수 있다: 앱이 대신 보내기(http 다리)와 페이지가 직접(fetch). 되는 쪽을 기억해 두고, 안 되면 다른 쪽으로 한 번 더 보낸다 */
let way = native('http') ? 'app' : 'web';
async function send(w, method, url, text, type) {
  if (w === 'app') { const r = await ask('http', { method, url, body: text, type }, 15000); let j = null; try { j = JSON.parse(r.text); } catch (e) { /* 빈 답 */ } return { ok: r.status >= 200 && r.status < 300, status: r.status | 0, json: j }; }
  try {
    const r = await fetch(url, { method, body: text || undefined, headers: text ? { 'content-type': type } : undefined, keepalive: method === 'DELETE' });
    let j = null; try { j = await r.json(); } catch (e) { /* 빈 답 */ }
    return { ok: r.ok, status: r.status, json: j };
  } catch (e) { return { ok: false, status: 0, json: null }; }
}
async function req(method, url, body, form) {
  const text = body === undefined ? '' : form ? body : JSON.stringify(body), type = form ? 'application/x-www-form-urlencoded' : 'application/json';
  let r = await send(way, method, url, text, type); if (r.status > 0 || !native('http')) return r;
  const other = way === 'app' ? 'web' : 'app'; r = await send(other, method, url, text, type); if (r.status > 0) way = other;
  return r;
}
const errOf = r => (r.json && r.json.error && String(r.json.error.message || r.json.error)) || '';

/* ───────────── 계정 ───────────── */
let A = null, saved = null; const fns = [];
try { const o = JSON.parse(store.get(AK) || 'null'); if (o && typeof o.uid === 'string' && typeof o.rt === 'string' && ['guest', 'apple', 'google'].includes(o.kind)) A = { uid: o.uid, rt: o.rt, kind: o.kind, it: '', exp: 0 }; } catch (e) { /* 처음 */ }
const keep = () => { store.set(AK, A ? JSON.stringify({ uid: A.uid, rt: A.rt, kind: A.kind }) : ''); for (const f of fns.slice()) try { f(); } catch (e) { /* 그리는 쪽의 일 */ } };
const take = (j, kind) => { A = { uid: j.localId || j.user_id, rt: j.refreshToken || j.refresh_token, kind, it: j.idToken || j.id_token, exp: Date.now() + (+(j.expiresIn || j.expires_in) || 3600) * 1000 }; };
let fresh = null;
function token() {
  if (!A) return Promise.resolve('');
  if (A.it && Date.now() < A.exp - 120000) return Promise.resolve(A.it);
  if (fresh) return fresh;
  const who = A;
  return fresh = req('POST', TOKEN + KEYQ, 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(who.rt), true).then(r => {
    fresh = null; if (A !== who) return A ? token() : '';
    if (r.ok && r.json && r.json.id_token) { A.it = r.json.id_token; A.exp = Date.now() + (+r.json.expires_in || 3600) * 1000; if (r.json.refresh_token) A.rt = r.json.refresh_token; return A.it; }
    if (r.status === 400 || r.status === 403) { A = null; saved = null; keep(); }      // 지워졌거나 막힌 계정
    return '';
  });
}
let joining = null;                                                  // 게스트 가입은 한 번에 하나만: 둘이 겹치면 계정이 둘 생겨 먼저 연 길에 못 적는다
async function guest() {
  if (A) return !!(await token());
  return joining || (joining = (async () => {
    const r = await req('POST', AUTH + 'signUp' + KEYQ, { returnSecureToken: true });
    if (A) return !!(await token());                                 // 그사이 로그인했다
    if (!r.ok || !r.json || !r.json.idToken) return false;
    take(r.json, 'guest'); keep(); return true;
  })().finally(() => { joining = null; }));
}
const rand = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, b => (b % 36).toString(36)).join(''); };
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const WHY = { cancel: '', none: '이 기기에서는 안 됨', timeout: '응답 없음 · 다시 시도', config: '앱 설정 필요' };
async function signIn(kind) {
  if (!CF || (kind !== 'apple' && kind !== 'google')) return '이 기기에서는 안 됨';
  const nonce = rand(24); let hash = ''; try { hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))); } catch (e) { /* 아주 옛 기기 */ }
  const got = await ask('auth', { kind, nonce: hash, client: CF.clientId || '' }, 180000);
  if (!got.token) return got.error in WHY ? WHY[got.error] : '로그인 안 됨';
  const post = 'id_token=' + encodeURIComponent(got.token) + '&providerId=' + (kind === 'apple' ? 'apple.com' : 'google.com') + (kind === 'apple' && hash ? '&nonce=' + nonce : '');
  const body = { postBody: post, requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: true };
  const was = A && A.kind === 'guest' ? A : null, mine = was ? await token() : '';
  let r = await req('POST', AUTH + 'signInWithIdp' + KEYQ, mine ? Object.assign({ idToken: mine }, body) : body);
  if (mine && (!r.ok || !r.json || !r.json.idToken)) {               // 이미 가입한 계정이다: 게스트에 붙이지 않고 그 계정으로 들어간다
    r = await req('POST', AUTH + 'signInWithIdp' + KEYQ, body);
    if (r.ok && r.json && r.json.idToken) req('POST', AUTH + 'delete' + KEYQ, { idToken: mine });      // 쓰던 게스트 계정은 지운다
  }
  if (!r.ok || !r.json || !r.json.idToken) return r.status ? '로그인 안 됨' : '인터넷 연결 확인';
  take(r.json, kind); saved = null; keep();
  await pull(); if (!pending) push(); keep();
  return '';
}
async function signOut() { await push(); A = null; saved = null; pending = null; wrote = ''; keep(); }      // 나가기 전에 지금 것을 적어 둔다
async function remove() {
  const t = await token(); if (!t) return '인터넷 연결 확인';
  if (A.kind === 'apple') {      // 애플 쪽의 '이 앱에 로그인' 연결도 끊는다(애플 심사 규정). 한 번 더 확인 창이 뜬다
    const got = await ask('auth', { kind: 'apple', nonce: '', client: '' }, 180000); if (!got.token) return got.error === 'cancel' ? '취소' : '애플 확인 안 됨';
    if (got.code) await req('POST', (CF.auth || 'https://identitytoolkit.googleapis.com') + '/v2/accounts:revokeToken' + KEYQ, { providerId: 'apple.com', tokenType: 'CODE', token: got.code, idToken: t });
  }
  await req('DELETE', dbUrl('u/' + A.uid, t));
  await req('DELETE', dbUrl('rank/' + A.uid, t)); { const fc = store.get('p3d.fc'); if (/^[a-z0-9]{8}$/.test(fc || '')) await req('DELETE', dbUrl('fc/' + fc, t)); } { const nk = store.get('p3d.nm'); if (/^[a-z0-9]{3,24}$/.test(nk || '')) { await req('DELETE', dbUrl('nm/' + nk, t)); store.set('p3d.nm', ''); } }      // 순위 줄과 친구 코드의 주인 표시도 지운다
  const r = await req('POST', AUTH + 'delete' + KEYQ, { idToken: t });
  if (!r.ok && /CREDENTIAL_TOO_OLD|TOKEN_EXPIRED/.test(errOf(r))) return '다시 로그인한 뒤 삭제';
  if (!r.ok) return r.status ? '삭제 안 됨' : '인터넷 연결 확인';
  A = null; saved = null; pending = null; wrote = ''; keep(); return '';
}

/* ───────────── 계정에 두는 것: 닉네임 · 지갑(칩 포함) · 전적 ───────────── */
const worth = () => { try { const w = JSON.parse(store.get('p3d.wallet') || 'null'); return w ? Math.max(0, Math.round((+w.cash || 0) + (+w.live || 0))) : -1; } catch (e) { return -1; } };
/* 여러 기기: 계정의 자료가 이 기기가 마지막으로 맞춘 것보다 새것이면(다른 기기에서 쳤다) 그것을 받아 오고, 아니면 이 기기의 것을 적는다.
 * 받아 올 것이 있는데 칩을 들고 있으면(판 도중) 칩을 지갑으로 바꿀 때까지 미루고, 그동안은 적지 않는다(새것을 덮어쓰지 않게) */
const SK = 'p3d.sync', synced = () => { try { const o = JSON.parse(store.get(SK) || 'null'); return o && A && o.uid === A.uid ? +o.at || 0 : 0; } catch (e) { return 0; } };
let wrote = '', pending = null;
async function push() {
  if (!A || A.kind === 'guest' || pending) return;
  const cash = worth(); if (cash < 0) return;
  let stats = null; try { stats = window.Stats ? Stats.state() : null; } catch (e) { /* 전적 없이 */ }
  let fr; try { fr = window.Friends ? Friends.state() : undefined; } catch (e) { /* 친구 없이 */ }
  const n = (store.get(NM) || '').slice(0, 16), d = JSON.stringify({ cash, stats, fr, me: window.Me ? Me.code() : '' }); if (d.length > 19000 || n + d === wrote) return;
  const who = A, t = await token(); if (!t || A !== who || pending) return;
  const r = await req('PUT', dbUrl('u/' + who.uid, t), { n, d, at: NOW });
  if (r.ok && A === who) { wrote = n + d; if (r.json && typeof r.json.at === 'number') store.set(SK, JSON.stringify({ uid: who.uid, at: r.json.at })); }
}
async function pull() {
  saved = null; pending = null; const who = A; if (!who || who.kind === 'guest') return;
  const t = await token(); if (!t) return;
  const r = await req('GET', dbUrl('u/' + who.uid, t)); if (!r.ok || !r.json || A !== who) return;
  try { const o = JSON.parse(r.json.d); if (Number.isFinite(+o.cash) && +o.cash >= 0) saved = { cash: Math.round(+o.cash), stats: o.stats || null, fr: o.fr || null, me: o.me || '', n: typeof r.json.n === 'string' ? r.json.n : '', at: +r.json.at || 0 }; } catch (e) { /* 망가진 자료는 없는 셈 */ }
  if (saved && saved.at > synced()) { pending = saved; adopt(); }
}
function adopt() {
  const g = window.Game; if (!pending || !A || !window.Wallet || !g || !g.players || !g.players.length) return false;      // 아직 게임을 차리는 중
  if (Wallet.held && g.players[0].chips > 0) return false;
  const p = pending; pending = null;
  Wallet.adopt(p.cash);
  if (p.me && window.Me && !Me.code()) Me.set(p.me);
  if (p.stats) { store.set('p3d.stats', JSON.stringify(p.stats)); try { Stats.load(); } catch (e) { /* 전적은 그대로 */ } }
  if (p.n && !store.get(NM)) store.set(NM, p.n);
  if (p.fr && window.Friends) { try { Friends.adopt(p.fr); } catch (e) { /* 친구는 그대로 */ } }
  store.set(SK, JSON.stringify({ uid: A.uid, at: p.at })); wrote = ''; keep();
  try { g.toast('계정 지갑 ' + g.fmt(p.cash)); } catch (e) { /* 알림 없이 */ }
  return true;
}
if (CF) {
  setInterval(() => { if (pending) adopt(); }, 4000);
  setInterval(() => { if (!document.hidden) push(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) push(); });
}

/* ───────────── 온라인 방 ───────────── */
let skew = 0, noteId = '';                                          // skew: 서버 시각 − 내 시각(줄기를 한 번 열면 안다)
/* 친구: 남의 길에 줄기를 열지 않고 한 줄만 적거나(o = null 이면 지운다) 한 번 읽는다. 적은 줄은 13초쯤 살아 있으므로 더 두려면 다시 적는다 */
async function post(code, chan, o) {
  if (!CF || !/^[a-z0-9]{6,12}$/.test(code) || !/^[a-z]{1,12}$/.test(chan) || !await guest()) return false;
  const t = await token(); if (!t) return false; if (!noteId.startsWith(A.uid + '_')) noteId = A.uid + '_' + rand(4);
  const u = dbUrl('r/' + code + '/' + chan + '/' + noteId, t), r = o ? await req('PUT', u, { s: JSON.stringify(o), at: NOW }) : await req('DELETE', u);
  return r.ok;
}
/* 한 길을 줄기(EventSource)로 듣는다: 무엇이든 바뀌면 f(). → 끄는 함수. 줄기가 안 되는 곳에서는 아무것도 하지 않는다(부르는 쪽이 가끔 읽는다) */
function listen(path, f) {
  let es = null, T = 0, closed = false, fails = 0;
  const open = async () => {
    clearTimeout(T); if (closed || !window.EventSource) return; const t = await token(); if (closed) return; if (!t) { T = setTimeout(open, 8000); return; }
    const again = () => { if (es) { es.close(); es = null; } if (!closed) T = setTimeout(open, Math.min(30000, 1500 * ++fails)); };
    try { es = new EventSource(dbUrl(path, t)); const got = e => { fails = 0; try { const d = JSON.parse(e.data); if (d && d.data != null) f(); } catch (x) {} }; es.addEventListener('put', got); es.addEventListener('patch', got); es.addEventListener('auth_revoked', again); es.addEventListener('cancel', again); es.onerror = again; } catch (e) { again(); }
  };
  open(); return () => { closed = true; clearTimeout(T); if (es) es.close(); es = null; };
}
async function peek(code, chan) {
  if (!CF || !/^[a-z0-9]{6,12}$/.test(code) || !/^[a-z]{1,12}$/.test(chan) || !await guest()) return null;
  const t = await token(), r = t ? await req('GET', dbUrl('r/' + code + '/' + chan, t)) : null; if (!r || !r.ok) return null;
  const out = [], m = r.json && typeof r.json === 'object' ? r.json : {};
  for (const p in m) { const v = m[p]; if (!v || typeof v.s !== 'string' || typeof v.at !== 'number' || Date.now() + skew - v.at > 15000) continue; try { const o = JSON.parse(v.s); if (o && typeof o === 'object') out.push({ peer: p, s: o }); } catch (e) { /* 망가진 줄 */ } }
  return out;
}
/* 자료 한 곳을 읽고 쓴다(순위·쪽지·신고: rank.js, chat). q = 'orderBy="b"&limitToLast=50' 같은 질의. → { ok, json } */
async function db(method, path, body, q) {
  if (!CF || !/^[a-z0-9_\/-]{1,120}$/i.test(path) || !await guest()) return { ok: false, json: null };
  const t = await token(); if (!t) return { ok: false, json: null };
  const r = await req(method, dbUrl(path, t) + (q ? '&' + q : ''), body); return { ok: r.ok, json: r.json };
}
/* 글 한 줄을 다른 앱으로 보낸다(공유 창). 공유 창이 없으면 복사한다. true = 창을 띄웠다 */
function share(text) {
  const h = native('share'); text = String(text).slice(0, 300);
  if (h) { h.postMessage(text); return true; }
  if (navigator.share) { navigator.share({ text }).catch(() => {}); return true; }
  try { navigator.clipboard.writeText(text); } catch (e) { /* 복사도 안 되는 곳 */ }
  return false;
}
async function hub(code) {
  if (!CF || !/^[a-z0-9]{4,12}$/.test(code) || !await guest()) return null;
  const base = 'r/' + code, chans = {}; let me = A.uid + '_' + rand(4), tree = {}, es = null, off = null, closed = false, opened = false, fails = 0, pollT = 0, retryT = 0, swept = false;
  /* 길을 연 뒤에 로그인·로그아웃하면 계정이 바뀐다: 내 줄의 이름은 계정 번호로 시작해야 적을 수 있으므로 새 계정의 이름으로 갈아탄다(옛 줄은 곧 사라진다) */
  const rekey = () => { if (A && !me.startsWith(A.uid + '_')) { me = A.uid + '_' + rand(4); for (const k in chans) chans[k].at = 0; } };
  const fire = () => { for (const k in chans) for (const f of chans[k].fns.slice()) try { f(); } catch (e) { /* 받는 쪽의 일 */ } };
  const live = v => v && typeof v.s === 'string' && (off === null || typeof v.at !== 'number' || Date.now() + off - v.at < 13000);
  const put = (path, data, merge) => {
    const seg = path.split('/').filter(Boolean);
    if (!seg.length) { if (merge && data && typeof data === 'object') Object.assign(tree, data); else tree = data && typeof data === 'object' ? data : {}; return; }
    let o = tree; for (let i = 0; i < seg.length - 1; i++) { if (!o[seg[i]] || typeof o[seg[i]] !== 'object') o[seg[i]] = {}; o = o[seg[i]]; }
    const k = seg[seg.length - 1];
    if (data === null || data === undefined) delete o[k]; else if (merge && o[k] && typeof o[k] === 'object' && typeof data === 'object') Object.assign(o[k], data); else o[k] = data;
  };
  const clock = () => {                                              // 내 줄이 서버 시각을 달고 돌아오면 내 시계와의 차이를 안다
    for (const k in chans) { const v = tree[k] && tree[k][me]; if (v && typeof v.at === 'number' && v.at !== chans[k].at) { chans[k].at = v.at; if (off === null || Math.abs(v.at - Date.now() - off) > 3000) skew = off = v.at - Date.now(); } }
    if (off !== null && !swept) { swept = true; sweep(); }
  };
  async function sweep() {                                           // 오래전에 꺼진 사람의 찌꺼기를 치운다
    const t = await token(); if (!t) return;
    for (const c in tree) for (const p in tree[c] || {}) { const v = tree[c][p]; if (p !== me && v && typeof v.at === 'number' && Date.now() + off - v.at > 660000) req('DELETE', dbUrl(base + '/' + c + '/' + p, t)); }
  }
  const got = (type, e) => { let d = null; try { d = JSON.parse(e.data); } catch (x) { return; } if (!d || typeof d.path !== 'string') return; opened = true; fails = 0; put(d.path, d.data, type === 'patch'); clock(); fire(); };
  async function listen() {
    clearTimeout(retryT); if (closed) return;
    const t = await token(); if (closed) return;
    if (!t || !window.EventSource || fails >= 2 && !opened) return poll();
    try {
      es = new EventSource(dbUrl(base, t));
      es.addEventListener('put', e => got('put', e)); es.addEventListener('patch', e => got('patch', e));
      const again = () => { if (es) { es.close(); es = null; } if (!closed) retryT = setTimeout(listen, 1200); };
      es.addEventListener('auth_revoked', again); es.addEventListener('cancel', again);
      es.onerror = () => { if (!opened) fails++; again(); };
    } catch (e) { fails = 2; poll(); }
  }
  async function poll() {                                            // 줄기가 안 열리는 곳: 주기적으로 통째로 읽는다
    clearTimeout(pollT); if (closed) return;
    const t = await token(), r = t ? await req('GET', dbUrl(base, t)) : null;
    if (r && r.ok) { tree = r.json && typeof r.json === 'object' ? r.json : {}; clock(); fire(); }
    if (!closed) pollT = setTimeout(poll, 1200);
  }
  listen();
  const tick = setInterval(() => { if (!closed) fire(); }, 3000);     // 조용해진 사람을 목록에서 빼게
  const h = name => {
    if (chans[name]) return chans[name].api;
    const c = chans[name] = { fns: [], at: 0, st: {}, t: 0, busy: false, dirty: false, last: 0, gone: false, api: null };
    const write = async () => {
      if (c.gone) return; if (c.busy) { c.dirty = true; return; }
      rekey(); c.busy = true; c.dirty = false; c.last = Date.now();
      const t = await token(); if (t && !c.gone) await req('PUT', dbUrl(base + '/' + name + '/' + me, t), { s: JSON.stringify(c.st), at: NOW });
      c.busy = false; if (c.dirty) write();
    };
    c.beat = setInterval(async () => { if (c.gone || c.left || c.busy || !c.last || Date.now() - c.last < 3800) return; const m0 = me; rekey(); if (me !== m0) return write(); c.last = Date.now(); const t = await token(); if (t && !c.gone) req('PATCH', dbUrl(base + '/' + name + '/' + me, t), { at: NOW }); }, 1000);
    c.api = {
      me: () => { rekey(); return me; },
      set(o) { Object.assign(c.st, o); if (!c.t) c.t = setTimeout(() => { c.t = 0; write(); }, 60); },
      list() {
        const out = [], m = tree[name] || {};
        for (const p in m) { const v = m[p]; if (p === me || !live(v)) continue; if (v._s !== v.s) { v._s = v.s; try { v._o = JSON.parse(v.s); } catch (e) { v._o = null; } } if (v._o && typeof v._o === 'object') out.push({ peer: p, s: v._o }); }
        return out;
      },
      on(f) { c.fns.push(f); f(); },
      async leave() {                                               // 마지막으로 적으려던 것(방 닫음 등)은 보내고, 잠깐 뒤에 내 줄을 지운다
        if (c.left) return; c.left = true; c.fns = []; clearInterval(c.beat); delete chans[name];
        if (c.t) { clearTimeout(c.t); c.t = 0; write(); }
        for (let i = 0; i < 60 && (c.busy || c.dirty); i++) await new Promise(r => setTimeout(r, 50));
        await new Promise(r => setTimeout(r, 400)); c.gone = true;
        const t = await token(); if (t) req('DELETE', dbUrl(base + '/' + name + '/' + me, t));
      },
    };
    return c.api;
  };
  h.close = () => { for (const k of Object.keys(chans)) chans[k].api.leave(); closed = true; clearInterval(tick); clearTimeout(pollT); clearTimeout(retryT); if (es) { es.close(); es = null; } };
  h.code = code;
  return h;
}

window.Cloud = {
  on: !!CF, can: kind => !!CF && !!native('auth') && (kind !== 'google' || !!CF.clientId),
  get user() { return A ? { uid: A.uid, kind: A.kind } : null; }, get saved() { return saved; },
  guest, signIn, signOut, remove, push, pull, hub, worth, post, peek, share, db, listen, NOW,
  watch(f) { fns.push(f); },
  newCode() { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(10000000 + a[0] % 90000000); },      // 8자리: 아무 번호나 넣어 남의 방을 찾기 어렵게
};
if (CF && A && A.kind !== 'guest') pull().then(keep);
})();
