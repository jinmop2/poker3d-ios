/* chat.js — 친구끼리 쪽지(아이폰 앱의 온라인에서만).  전역: Chat.  화면은 톡 앱(talk.js)의 친구 방이 맡는다.
 * 서버: fc/<친구 코드> = 계정(그 코드의 주인) · m/<받는 코드>/<번호> = { f 보낸 코드, n 이름, x 글, at }. 받는 사람만 읽고, 읽으면 지운다(서버에 남기지 않는다).
 * 친구 목록에 있는 사람의 글만 받는다. 차단한 사람의 글은 버린다.
 *   Chat.send(코드, 글) → Promise<bool>      Chat.on(f)  받은 글 { f, n, x, t }      Chat.poll()
 *   Chat.block(코드) / Chat.blocked(코드)      Chat.report(코드, 까닭) → Promise<bool> */
const Chat = (() => {
'use strict';
const C = () => window.Cloud && Cloud.on && window.Friends && Friends.on ? Cloud : null;
const clean = s => { const v = String(s == null ? '' : s).normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 8); return v && Words.name(v) ? '손님' : v || '손님'; };      // 금지어가 든 이름은 '손님'으로
const INV = /^\[\[초대:(\d{6,8})\]\]$/;
const text = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300), say = s => Words.mask(text(s));
const rid = () => { const a = new Uint8Array(10); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
const myName = () => { try { return clean(localStorage.getItem('p3d.name')); } catch (e) { return '손님'; } };
const flow = new Map(), LIM = 20, ok1 = k => { const t = Date.now(), l = (flow.get(k) || []).filter(x => t - x < 60000); if (l.length >= LIM) { flow.set(k, l); return false; } l.push(t); flow.set(k, l); return true; };      // 한 사람이 1분에 스무 개까지
const fns = [], seen = new Set(); let claimed = '', busy = false, again = false, blocks = null, stop = null, heard = '';
const bl = () => blocks || (blocks = new Set((() => { try { return Phone.store('block') || []; } catch (e) { return []; } })()));
async function claim() {
  const c = C(); if (!c) return false; await c.guest(); const u = c.user, code = Friends.code; if (!u || !code) return false;
  if (claimed === u.uid + code) return true;
  const r = await c.db('PUT', 'fc/' + code, u.uid); if (r.ok) claimed = u.uid + code;
  if (r.ok && heard !== claimed) { heard = claimed; if (stop) stop(); stop = c.listen('m/' + code, () => poll()); }      // 내 함에 글이 들어오면 바로 안다
  return r.ok;
}
async function send(code, x) {
  x = INV.test(x) ? x : say(x); const c = C(); if (!c || !x || !/^[a-z0-9]{8}$/.test(code) || !ok1('>' + code) || !await claim()) return false;
  return (await c.db('PUT', 'm/' + code + '/' + rid(), { f: Friends.code, n: myName(), x, at: c.NOW })).ok;
}
async function poll() {
  const c = C(); if (!c || document.hidden) return; if (busy) { again = true; return; } busy = true;
  try {
    if (!await claim()) return; const r = await c.db('GET', 'm/' + Friends.code, undefined, 'orderBy=%22%24key%22&limitToFirst=100'); if (!r.ok || !r.json || typeof r.json !== 'object') return;
    const l = Object.entries(r.json).filter(([k, v]) => v && typeof v.x === 'string' && typeof v.f === 'string').sort((a, b) => (a[1].at || 0) - (b[1].at || 0)), friends = new Set(Friends.list.map(f => f.c));
    for (const [k, v] of l) {
      if (/^[a-z0-9]{6,24}$/.test(k)) c.db('DELETE', 'm/' + Friends.code + '/' + k);
      if (seen.has(k)) continue; seen.add(k); if (seen.size > 400) seen.clear();      // 지우는 사이에 다시 읽혀도 한 번만
      if (!friends.has(v.f) || bl().has(v.f) || !ok1(v.f)) continue;
      const m = { f: v.f, n: clean(v.n), x: INV.test(text(v.x)) ? text(v.x) : say(v.x), t: +v.at || Date.now() }, iv = INV.exec(m.x); if (iv) { m.inv = iv[1]; m.x = '방으로 초대했어요'; } if (m.x) for (const f of fns) try { f(m); } catch (e) { /* 받는 쪽의 일 */ }
    }
    if (l.length >= 100) again = true;      // 함이 꽉 찼으면 남은 것도 마저 비운다
  } finally { busy = false; if (again) { again = false; setTimeout(poll, 400); } }
}
function block(code) { bl().add(code); try { Phone.store('block', [...bl()].slice(-200)); } catch (e) {} if (window.Friends) Friends.remove(code); }
async function report(code, why) {
  const c = C(); if (!c || !c.user) return false;
  return (await c.db('PUT', 'rep/' + c.user.uid + '/' + rid(), (String(code).slice(0, 8) + ' ' + text(why)).slice(0, 700))).ok;
}
setInterval(() => { if (C() && Friends.list.length) poll(); }, 45000);      // 줄기가 끊겼을 때를 위한 것 /* 켜지면 내 함을 듣기 시작한다(계정과 친구 코드가 준비될 때까지 몇 번 다시 해 본다) */
(function start(n) { setTimeout(async () => { let ok = false; try { ok = !!C() && await claim(); } catch (e) {} if (ok) poll(); else if (n < 40) start(n + 1); }, n < 5 ? 2500 : 8000); })(0);
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
return { send, poll, invite: (code, rc) => send(code, '[[초대:' + rc + ']]'), block, blocked: c => bl().has(c), report, on(f) { fns.push(f); }, get on_() { return !!C(); } };
})();
window.Chat = Chat;
