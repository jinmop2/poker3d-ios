/* struct.js — 블라인드 구조 창: 왼쪽 위 블라인드 시계를 누르면 뜬다. 지금 단계와 앞으로의 단계, 대회면 참가비·인원·상금.  전역: Struct
 *   Struct.toggle() / Struct.open() / Struct.close()   Struct.tick() = 열려 있으면 남은 시간과 지금 단계를 새로 그린다(game.js 의 시계가 부른다) */
const Struct = (() => {
'use strict';
const $ = id => document.getElementById(id), fmt = n => Math.round(n).toLocaleString('ko-KR');
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
let box = null, el = {}, key = '';
function build() {
  box = mk('section', 'sheet'); box.id = 'struct'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '블라인드 구조');
  const hd = mk('header'), x = mk('button', 'x'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.onclick = close;
  el.title = mk('h2'); hd.append(el.title, x);
  el.body = mk('div', 'body'); el.facts = mk('dl', 'facts'); el.table = mk('table'); el.prize = mk('div', 'prize');
  el.body.append(el.facts, el.table, el.prize); box.append(hd, el.body); document.body.appendChild(box);
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !e.target.closest('#clock')) close(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); close(); } }, true);
}
const fact = (k, v) => { const d = mk('div'); d.append(mk('dt', '', k), mk('dd', '', v)); return d; };
function draw() {
  const s = Game.structure(), t = s.tour;
  const k = JSON.stringify([s.name, s.rows, s.left < 0 ? '' : s.mm, t && [t.left, t.rank, t.avg, t.entrants]]);
  if (k === key) return; key = k;
  el.title.textContent = t ? '대회 스트럭처' : '블라인드 구조';
  el.facts.textContent = '';
  if (t) {
    el.facts.append(fact('참가비', fmt(t.fee)), fact('시작 칩', fmt(s.start)), fact('참가', t.entrants + '명 · ' + t.tables + '테이블'), fact('엔트리', (t.entries || t.entrants) + (t.reg ? ' · 레지 마감까지 ' + t.reg + '레벨' : ' · 레지 마감')), fact('리엔트리', t.reg ? t.re + '번 남음' : '끝'));
    if (t.left) el.facts.append(fact('남은 인원', t.left + '명'), fact('내 순위', t.rank + '위'), fact('평균 칩', fmt(t.avg)));
  } else if (s.start) el.facts.append(fact('시작 칩', fmt(s.start)));
  el.facts.append(fact('레벨', s.min ? s.name + ' · ' + s.min + '분' : '블라인드 고정'));
  if (s.left >= 0) el.facts.append(fact('다음 레벨까지', s.left <= 0 ? '다음 판 업' : s.mm));
  el.table.textContent = '';
  const ante = s.rows.some(r => r.ante), head = mk('tr');
  for (const h of ['레벨', '블라인드'].concat(ante ? ['BB 앤티'] : [])) head.appendChild(mk('th', '', h));
  el.table.appendChild(head);
  for (const r of s.rows) {
    const tr = mk('tr', r.now ? 'now' : '');
    tr.append(mk('td', '', String(r.lv)), mk('td', '', fmt(r.sb) + ' / ' + fmt(r.bb)));
    if (ante) tr.appendChild(mk('td', '', r.ante ? fmt(r.ante) : '—'));
    el.table.appendChild(tr);
  }
  el.prize.textContent = ''; el.prize.hidden = !t;
  if (t) {
    el.prize.appendChild(mk('h3', '', '상금 · 총 ' + fmt(t.pool)));
    const ol = mk('ol');
    for (const p of t.prizes) { const li = mk('li'); li.append(mk('span', '', p[0] + '위'), mk('b', '', fmt(p[2])), mk('small', '', p[1] + '%')); ol.appendChild(li); }
    el.prize.appendChild(ol);
  }
}
function open() {
  if (!box) build();
  if (window.App) for (const n of ['settings', 'log', 'coach']) App.close(n);
  key = ''; draw(); box.hidden = false; $('clock') && $('clock').setAttribute('aria-expanded', 'true');
  const now = el.table.querySelector('.now'); if (now) now.scrollIntoView({ block: 'center' });
}
function close() { if (box && !box.hidden) { box.hidden = true; $('clock') && $('clock').setAttribute('aria-expanded', 'false'); } }
return { open, close, toggle() { if (box && !box.hidden) close(); else open(); }, tick() { if (box && !box.hidden) draw(); } };
})();
window.Struct = Struct;
