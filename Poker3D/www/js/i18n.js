/* i18n.js — 화면 글의 언어(한국어가 바탕, 영어·일본어·번체 중국어).  전역: I18n.  목소리는 한국어 그대로다.
 * 게임의 글은 모두 한국어로 적혀 있다. 다른 언어를 고르면 화면에 놓이는 글(글 노드, placeholder, aria-label, title)을 사전으로 바꿔 놓는다.
 * 사전: js/i18n-<언어>.js 가 I18n.add(언어, { 한국어 글: 옮긴 글 }) 로 싣는다(그 언어를 고른 때에만 받는다).
 *   I18n.lang                 'ko' | 'en' | 'ja' | 'zh'          I18n.LANGS  { ko: '한국어', … }
 *   I18n.set(lang)            바꾸고 저장한다. 화면의 글이 그 자리에서 바뀐다
 *   I18n.t(글) → 옮긴 글      캔버스에 그리는 글처럼 DOM 밖에 쓰는 글은 이것으로 옮긴다
 *   I18n.on(f)                언어가 바뀌거나 사전이 실리면 부른다(캔버스 다시 그리기)
 * 남이 쓴 글(톡의 말풍선, 닉네임 입력)은 건드리지 않는다: data-raw 가 붙었거나 SKIP 에 든 곳 안쪽 */
const I18n = (() => {
'use strict';
const LANGS = { ko: '한국어', en: 'English', ja: '日本語', zh: '繁體中文' }, KEY = 'p3d.lang', HAN = /[\uac00-\ud7a3]/, SKIP = '.tk-msgs, [data-raw], script, style, textarea';
const dicts = {}, rules = {}, fns = [], ATTRS = ['placeholder', 'aria-label', 'title'];
let lang = 'ko'; try { const v = localStorage.getItem(KEY); if (v && LANGS[v]) lang = v; } catch (e) { /* 저장 못 하는 곳 */ }
let D = null, RE = null, cache = new Map(), obs = null; const orig = new WeakMap(), put = new WeakMap(), aorig = new WeakMap();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function ready() {
  D = dicts[lang] || null; cache = new Map(); RE = null; if (!D) return;
  /* 조각(숫자·이름과 이어 붙는 글)을 긴 것부터 찾는 식. 한글로 시작하고 끝나는 조각은 다른 한글 낱말 속에서는 바꾸지 않는다(이름·남의 글을 지킨다) */
  const ks = Object.keys(D).filter(k => D[k] && HAN.test(k)).sort((a, b) => b.length - a.length);
  if (ks.length) RE = new RegExp(ks.map(k => (HAN.test(k[0]) ? '(?<![\\uac00-\\ud7a3])' : '') + esc(k) + (HAN.test(k[k.length - 1]) ? '(?![\\uac00-\\ud7a3])' : '')).join('|'), 'g');
}
function t(s) {
  if (!D || typeof s !== 'string' || !HAN.test(s)) return s;
  let v = cache.get(s); if (v !== undefined) return v;
  const a = s.trim(); v = D[s] || (D[a] ? s.replace(a, D[a]) : '');
  if (!v) { v = s; for (const r of rules[lang] || []) v = v.replace(r[0], r[1]); if (RE) v = v.replace(RE, m => D[m]); }      // 차례가 바뀌는 글(3번 자리 → Seat 3)은 규칙으로 먼저
  if (cache.size > 4000) cache.clear(); cache.set(s, v); return v;
}
const skip = n => { const e = n.nodeType === 1 ? n : n.parentElement; return !e || !!e.closest(SKIP); };
function text(n) {
  const now = n.nodeValue; if (put.get(n) !== now) orig.set(n, now);      // 게임이 새 글을 적었다: 그것이 바탕
  const src = orig.get(n), out = lang === 'ko' ? src : t(src); put.set(n, out); if (out !== now) n.nodeValue = out;
}
function attrs(e) {
  let o = aorig.get(e);
  for (const a of ATTRS) { const now = e.getAttribute(a); if (now == null) continue; if (!o) aorig.set(e, o = {}); if (!o[a] || o[a].out !== now) o[a] = { src: now }; const out = lang === 'ko' ? o[a].src : t(o[a].src); o[a].out = out; if (out !== now) e.setAttribute(a, out); }
}
function walk(root) {
  if (root.nodeType === 3) { if (!skip(root)) text(root); return; }
  if (root.nodeType !== 1 || skip(root)) return;
  const w = document.createTreeWalker(root, 5, { acceptNode: n => n.nodeType === 1 && n.matches(SKIP) ? 2 : 1 });
  let n = root; do { if (n.nodeType === 3) text(n); else attrs(n); } while ((n = w.nextNode()));
}
function watch() {
  if (obs || !document.body) return;
  obs = new MutationObserver(l => { if (lang === 'ko' || !D) return; for (const m of l) { if (m.type === 'characterData') { if (!skip(m.target)) text(m.target); } else if (m.type === 'attributes') { if (!skip(m.target)) attrs(m.target); } else for (const n of m.addedNodes) walk(n); } });
  obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
function apply() { ready(); document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : lang; if (document.body) { watch(); walk(document.body); } for (const f of fns.slice()) try { f(lang); } catch (e) { console.error(e); } }
function fetchDict(l) { if (l === 'ko' || dicts[l] || document.querySelector('script[data-i18n="' + l + '"]')) return; const s = document.createElement('script'); s.src = 'js/i18n-' + l + '.js'; s.dataset.i18n = l; document.head.appendChild(s); }
function set(l) { if (!LANGS[l]) return; lang = l; try { localStorage.setItem(KEY, l); } catch (e) { /* 그대로 쓴다 */ } fetchDict(l); apply(); }
function add(l, d, r) { dicts[l] = d; rules[l] = (r || []).map(x => [new RegExp(x[0], 'g'), x[1]]); if (l === lang) apply(); }
fetchDict(lang);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
/* 설정 › 게임 맨 아래의 언어 줄 */
function row() {
  const at = document.querySelector('#pane-game .rows'); if (!at || document.getElementById('rowLang')) return;
  const r = document.createElement('div'), lb = document.createElement('span'), seg = document.createElement('div'); r.className = 'row col'; r.id = 'rowLang'; lb.className = 'lb'; lb.id = 'lLang'; lb.textContent = '언어';
  seg.className = 'seg'; seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-labelledby', 'lLang');
  const mark = () => { for (const b of seg.children) b.setAttribute('aria-checked', b.dataset.k === lang ? 'true' : 'false'); };
  for (const k in LANGS) { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.raw = '1'; b.dataset.k = k; b.textContent = LANGS[k]; b.onclick = () => set(k); seg.appendChild(b); }
  r.append(lb, seg); at.appendChild(r); mark(); fns.push(mark);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', row); else row();
return { LANGS, get lang() { return lang; }, set, add, t, on(f) { fns.push(f); } };
})();
window.I18n = I18n;
