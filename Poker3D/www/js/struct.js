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
  el.body = mk('div', 'body'); el.clock = mk('div', 'clk'); el.facts = mk('dl', 'facts'); el.table = mk('table'); el.prize = mk('div', 'prize');
  el.body.append(el.clock, el.facts, el.table, el.prize); box.append(hd, el.body); document.body.appendChild(box);
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !e.target.closest('#clock')) close(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); close(); } }, true);
}
const fact = (k, v) => { const d = mk('div'); d.append(mk('dt', '', k), mk('dd', '', v)); return d; };
function draw() {
  const s = Game.structure(), t = s.tour;
  const k = JSON.stringify([s.name, s.rows, s.left < 0 ? '' : s.mm, t && [t.left, t.rank, t.avg, t.entries, t.reg, t.re, t.pool]]);
  if (k === key) return; key = k;
  el.title.textContent = t ? t.tier + (t.daily ? '' : ' 토너먼트') : '블라인드 구조';
  /* 대회 클락: 레벨 · 남은 시간 · 블라인드(앤티) · 다음 레벨 */
  el.clock.textContent = ''; el.clock.hidden = !t;
  if (t) {
    const now = s.rows.find(r => r.now) || s.rows[0], nx = s.rows[s.rows.indexOf(now) + 1];
    el.clock.append(mk('small', '', 'LEVEL ' + now.lv), mk('b', '', s.left < 0 ? '—' : s.left <= 0 ? '다음 판 업' : s.mm),
      mk('strong', '', fmt(now.sb) + ' / ' + fmt(now.bb) + (now.ante ? ' (' + fmt(now.ante) + ')' : '')));
    if (nx) el.clock.append(mk('span', '', '다음 ' + fmt(nx.sb) + ' / ' + fmt(nx.bb) + (nx.ante ? ' (' + fmt(nx.ante) + ')' : '')));
  }
  el.facts.textContent = '';
  if (t) {
    el.facts.append(fact('남은 / 엔트리', (t.left || t.entrants) + ' / ' + (t.entries || t.entrants)), fact('평균 칩', fmt(t.avg || s.start)), fact('총상금', fmt(t.pool)),
      fact('레지 마감', t.daily ? '없음' : t.reg ? t.reg + '레벨 뒤' : '마감'), fact('리엔트리', t.daily ? '없음' : t.reg ? t.re + '번 남음' : '끝'), fact('내 순위', t.left ? t.rank + '위' : '—'),
      fact('참가비', fmt(t.fee)), fact('시작 칩', fmt(s.start)), fact('테이블', t.tables + '개'));
  } else if (s.start) el.facts.append(fact('시작 칩', fmt(s.start)));
  if (!t) el.facts.append(fact('레벨', s.min ? s.name + ' · ' + s.min + '분' : '블라인드 고정'));
  if (!t && s.left >= 0) el.facts.append(fact('다음 레벨까지', s.left <= 0 ? '다음 판 업' : s.mm));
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
  const now = el.table.querySelector('.now'); if (!el.clock.hidden) el.body.scrollTop = 0; else if (now) now.scrollIntoView({ block: 'center' });
}
function close() { if (box && !box.hidden) { box.hidden = true; $('clock') && $('clock').setAttribute('aria-expanded', 'false'); } }
return { open, close, toggle() { if (box && !box.hidden) close(); else open(); }, tick() { if (box && !box.hidden) draw(); } };
})();
window.Struct = Struct;
