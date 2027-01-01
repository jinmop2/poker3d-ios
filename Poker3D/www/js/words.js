/* words.js — 금지어: 채팅 글은 가리고(***), 닉네임은 받지 않는다.  전역: Words
 *   Words.mask(글) → 금지어를 * 로 가린 글      Words.bad(글) → 금지어가 있나
 *   Words.name(이름) → '' | 안 되는 까닭(욕설 · 운영자를 사칭하는 이름)
 * 글자 사이에 빈칸·기호·숫자를 끼워 넣은 것(씨1발, f.u.c.k)도 잡는다. 남이 보낸 글과 이름에도 똑같이 쓴다(보낸 쪽 앱을 고쳐도 내 화면에서는 가려진다) */
const Words = (() => {
'use strict';
/* 채팅과 이름에 다 쓰는 것 */
const BAD = ('씨발 시발 씨바 씨빨 시빨 쓰발 씨팔 시팔 씹 ㅅㅂ ㅆㅂ 병신 ㅂㅅ 븅신 빙신 지랄 ㅈㄹ 좆 좃 존나 ㅈㄴ 개새끼 개새 개색 새끼 쌔끼 ㅅㄲ 개년 미친놈 미친년 씹새 썅 쌍놈 쌍년 염병 엠창 느금 니애미 니미 니엄 애미 애비 창녀 창년 걸레년 화냥 꺼져 닥쳐 뒤져 뒈져 죽어라 보빨 후장 육변기 강간 성폭 ' +
  'fuck fuk shit bitch asshole cunt nigger nigga faggot whore slut rape retard motherf').split(' ').filter(Boolean);
/* 이름에만(글에서는 흔한 말과 겹친다: 해 보지, 자지 않고 …) */
const NAME = '보지 자지 섹스 sex porn 야동 딸딸 음경 성기 페니스 dick pussy cock penis vagina anal 자살 살인 히틀러 hitler nazi 일베 메갈 김치녀 한남 짱깨 쪽바리 깜둥'.split(' ');
/* 운영자인 척하는 이름 */
const STAFF = '운영자 운영진 운영팀 관리자 관리팀 매니저 어드민 고객센터 공식 admin administrator official staff moderator support system gm dealer 딜러'.split(' ');
const GAP = '[^\\p{L}]{0,2}', esc = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rx = new RegExp(BAD.map(w => [...w].map(esc).join(GAP)).sort((a, b) => b.length - a.length).join('|'), 'giu');
const squash = s => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/[0-9]/g, '');
const mask = s => String(s == null ? '' : s).replace(rx, m => '*'.repeat([...m].length));
const bad = s => { rx.lastIndex = 0; return rx.test(String(s == null ? '' : s)); };
function name(s) {
  const q = squash(s); if (!q) return '';
  if (bad(s) || BAD.some(w => q.includes(w)) || NAME.some(w => q.includes(w))) return '쓸 수 없는 말이 들어 있음';
  if (STAFF.some(w => w === 'gm' ? q === 'gm' : q.includes(w))) return '운영자로 보이는 이름은 쓸 수 없음';
  return '';
}
return { mask, bad, name };
})();
window.Words = Words;
