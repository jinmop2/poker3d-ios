/* member.js — 회원 가입 신청서(카지노 계약서 모양의 종이 한 장): 닉네임, 그리고 앱에서는 Apple · Google 로그인(게스트로도 된다).  전역: Member
 *
 *   Member.panel(on)     창을 연다 / 닫는다.  카운터에 서 있는 동안 왼쪽 위의 회원 단추, 그리고 게임 메뉴의 '회원' 에서 연다
 * 닉네임은 친구랑 하기의 '내 이름'과 같은 값이다(localStorage 'p3d.name'). 계정에 두는 것과 로그인 방식은 cloud.js.
 */
(function () {
'use strict';
const $ = id => document.getElementById(id), NM = 'p3d.name', SEEN = 'p3d.member';
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const clean = s => { const v = String(s == null ? '' : s).normalize('NFC').replace(/[^\uac00-\ud7a3A-Za-z0-9]/g, '').trim().slice(0, 8); return v && Words.name(v) ? '손님' : v; };      // 금지어가 든 이름은 '손님'으로
const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const btn = (t, cls, f) => { const b = mk('button', cls, t); b.type = 'button'; b.onclick = f; return b; };
const KIND = { guest: '게스트', apple: 'Apple 계정', google: 'Google 계정' };
const C = () => window.Cloud && Cloud.on ? Cloud : null;
let box = null, pill = null, el = {}, busy = false, note = '', sure = false, sureT = 0;

const name = () => clean(store.get(NM) || '');
async function rename(v) {
  const why = v ? Words.name(v) : ''; if (why) { note = '닉네임: ' + why; v = ''; if (el.msg) el.msg.textContent = note; } else v = clean(v);
  if (v && C() && window.Friends && Friends.claim) { const w = await Friends.claim(v); if (w) { note = '닉네임: ' + w; if (el.msg) el.msg.textContent = note; el.name.value = name() === v ? '' : name(); if (name() === v) store.set(NM, ''); tag(); return false; } }      // 남이 쓰는 닉네임
  store.set(NM, v); el.name.value = v;
  const p = $('partyName'); if (p && p.value !== v) { p.value = v; p.dispatchEvent(new Event('change')); }      // 친구랑 하기 창이 열려 있었다면 거기에도
  if (C()) Cloud.push(); tag(); return true;
}
/* 종이 한 장: 카지노 회원 가입 신청서처럼. 위에서부터 머리글 · 번호 · 조항 · 서명란(닉네임) · 날짜와 도장 · 서명 단추 */
const RULES = ['칩은 놀이용이며 실제 돈과 바꿀 수 없다.', '회원의 닉네임·지갑·전적을 계정에 보관한다.', '탈퇴하면 보관한 것을 모두 지운다.', '딜러에게 친절할 것.'];
const memberNo = uid => { let h = 7; for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0; return String(h % 1000000).padStart(6, '0'); };
const today = () => { const d = new Date(); return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.'; };
function build() {
  box = mk('section', 'paper'); box.id = 'member'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '회원 가입 신청서');
  const x = btn('', 'x', () => panel(false)); x.setAttribute('aria-label', '닫기');
  const hd = mk('header'); el.no = mk('span', 'no'); el.title = mk('h2'); hd.append(mk('small', 'house', 'POKER ROOM · MEMBERS'), el.title, el.no);
  el.rules = mk('ol', 'rules');
  const sign = mk('div', 'sign'), lb = mk('label', '', '닉네임 (서명)'); lb.htmlFor = 'memberName';
  el.name = mk('input'); el.name.id = 'memberName'; el.name.type = 'text'; el.name.maxLength = 8; el.name.autocomplete = 'off'; el.name.placeholder = '한글·영어 8자까지'; el.name.value = name();
  el.name.onchange = () => rename(el.name.value);
  el.name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') el.name.blur(); });
  sign.append(lb, el.name);
  const foot = mk('div', 'foot'); el.date = mk('span', 'date'); el.stamp = mk('span', 'stamp'); el.stamp.setAttribute('aria-hidden', 'true'); foot.append(el.date, el.stamp);
  el.main = mk('div', 'acts'); el.msg = mk('p', 'info'); el.msg.setAttribute('role', 'status');
  /* 언어: 가입 신청서에서 고른다(처음에는 한국어에 표시) */
  el.lang = mk('div', 'lang'); el.lang.setAttribute('role', 'radiogroup'); el.lang.setAttribute('aria-label', '언어');
  for (const k in I18n.LANGS) { const b = mk('button', '', ''); b.type = 'button'; b.dataset.raw = '1'; b.textContent = I18n.LANGS[k]; b.setAttribute('role', 'radio'); b.onclick = () => { I18n.set(k); draw(); }; b.dataset.k = k; el.lang.appendChild(b); }
  box.append(x, hd, el.lang, el.rules, sign, foot, el.main, el.msg); document.body.appendChild(box);
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && e.target !== pill && !pill.contains(e.target) && !$('gameMenu').contains(e.target)) panel(false); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); panel(false); } }, true);
}
function panel(on) {
  if (!box) build();
  box.hidden = on === false; if (box.hidden) return;
  store.set(SEEN, '1'); note = ''; sure = false; el.name.value = name(); el.kind = null; draw();
}
async function go(kind) {
  if (busy) return; busy = true; note = '서명 받는 중'; draw();
  const why = await Cloud.signIn(kind); busy = false; note = why; el.name.value = name(); draw(); tag();
}
/* 도장: 계정 종류가 바뀌는 순간에만 '쾅' 찍힌다 */
function stamp(text, kind) {
  el.stamp.textContent = text; el.stamp.hidden = !text;
  if (el.kind !== null && el.kind !== kind && text) { el.stamp.classList.remove('hit'); void el.stamp.offsetWidth; el.stamp.classList.add('hit'); try { navigator.vibrate && navigator.vibrate(18); } catch (e) { /* 진동 없는 기기 */ } }
  el.kind = kind;
}
function draw() {
  if (!box || box.hidden) return;
  el.main.textContent = ''; el.rules.textContent = ''; el.date.textContent = today();
  for (const b of el.lang.children) b.setAttribute('aria-checked', b.dataset.k === I18n.lang ? 'true' : 'false');
  const c = C(), u = c && c.user, kind = !c ? 'local' : u ? u.kind : 'guest', signed = kind === 'apple' || kind === 'google';
  el.title.textContent = signed ? '회원 약정서' : '회원 가입 신청서';
  el.no.textContent = signed ? 'No. ' + memberNo(u.uid) : 'No. ______';
  for (const i of c ? [0, 1, 2, 3] : [0, 3]) el.rules.appendChild(mk('li', '', RULES[i]));
  stamp(signed ? '가입 승인' : '', kind);
  if (!c) { el.main.appendChild(btn('서명', 'btn ink', async () => { if (await rename(el.name.value)) panel(false); })); el.msg.textContent = note; return; }
  if (!signed) {
    if (c.can('apple')) { const b = btn('\uF8FF Apple로 로그인', 'btn apple', () => go('apple')); b.disabled = busy; el.main.appendChild(b); }
    if (c.can('google')) { const b = btn('Google로 로그인', 'btn google', () => go('google')); b.disabled = busy; el.main.appendChild(b); }
    el.main.appendChild(btn('게스트로 입장', 'btn plain', async () => { if (await rename(el.name.value)) panel(false); }));
    el.msg.textContent = note;
    el.main.appendChild(btn('개인정보 처리방침', 'btn plain', () => { location.href = 'https://poker3d-9172bc.web.app/privacy'; }));      // 앱에서는 사파리로 열린다
  } else {
    el.main.appendChild(mk('p', 'kind', KIND[kind]));
    el.main.appendChild(btn('로그아웃', 'btn plain', async () => { if (busy) return; busy = true; await c.signOut(); busy = false; note = ''; draw(); tag(); }));
    el.main.appendChild(btn(sure ? '한 번 더 누르면 삭제' : '탈퇴 · 계정 삭제', 'btn plain', async () => {
      clearTimeout(sureT); if (!sure) { sure = true; sureT = setTimeout(() => { sure = false; draw(); }, 5000); return draw(); }
      if (busy) return; sure = false; busy = true; note = '지우는 중'; draw(); note = await c.remove() || '탈퇴 처리됨'; busy = false; draw(); tag();
    }));
    el.main.appendChild(btn('개인정보 처리방침', 'btn plain', () => { location.href = 'https://poker3d-9172bc.web.app/privacy'; }));
    el.msg.textContent = sure ? '계정과 보관한 지갑·전적이 지워짐' : note;
  }
}
/* 카운터에 서 있는 동안 왼쪽 위에 뜨는 단추: 닉네임(없으면 '회원')과 계정 종류 */
function tag() {
  if (!pill) return;
  const c = C(), u = c && c.user; pill.textContent = '';
  pill.append(mk('b', '', name() || '회원'), mk('small', '', c ? KIND[u ? u.kind : 'guest'] : '닉네임'));
}
function watch() {
  pill = btn('', '', () => panel(box ? box.hidden : true)); pill.id = 'memberBtn'; pill.hidden = true; pill.setAttribute('aria-label', '회원'); document.body.appendChild(pill); tag();
  if (C()) Cloud.watch(() => { tag(); draw(); });
  let first = !store.get(SEEN) && !!C();                            // 앱을 처음 열었으면 카운터에서 한 번 먼저 보여 준다(게스트로 그냥 닫아도 된다)
  setInterval(() => {
    const at = window.Lounge && Lounge.here === 'cage' && !$('boot') && !document.body.classList.contains('party');
    if (pill.hidden === at) pill.hidden = !at;
    if (!at && box && !box.hidden && document.activeElement !== el.name) panel(false);
    if (at && first && window.Game && Game.players.length) { first = false; panel(true); }
  }, 400);
}
window.Member = { panel, get open() { return !!box && !box.hidden; } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
