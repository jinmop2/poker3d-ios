/* net.js — 친구랑 같은 테이블(멀티플레이).  전역: Net
 *
 * 방장의 화면이 실제 판을 진행한다(Engine.Hand · 컴퓨터 상대). 참가자의 화면은 방장이 보낸 사건을 순서대로 받아 같은 판을 자기 자리에서 다시 연출한다.
 * 사건: H 새 판(자리·칩·버튼)  C 홀 카드(받는 사람 열쇠로 잠근 것)  A 행동  S 바닥 카드  R 올인 공개  W 결과  T 안 보여 줘도 되는 패를 깔지
 * 자리는 의자 번호(P3D.PLACES)로 주고받는다. 화면마다 내가 좌석 0 이므로 seatOf / chairOf 로 바꾼다.
 *
 * 주고받는 길은 '상태 한 장'만 모두에게 보일 수 있으면 된다(chan.set / chan.list / chan.on). 상태 안에 아직 못 받은 사건들을 번호와 함께 싣고,
 * 받은 번호를 돌려받으면 뺀다 — 중간에 놓쳐도 다시 실려 간다. 너무 뒤처졌거나 늦게 들어온 사람은 다음 H 부터 이어 간다.
 *   · claude.ai 페이지: room 기능(같은 페이지를 연 사람끼리)     · 아이폰 앱: 근처 기기(webkit.messageHandlers.near)     · 시험용: ?bc=1 이면 같은 브라우저의 탭끼리
 * 채팅은 사건(o)이 아니라 상태 한 장의 tk 칸에 [번호, 글] 로 12초만 싣는다: 판의 소식을 다 싣고 남은 자리에만 얹으므로 판을 늦추지 않고, 이 칸을 모르는 옛 버전은 그냥 지나친다. 어디에도 적어 두지 않는다.
 * 홀 카드는 nacl.box 로 잠가서 다른 참가자는 볼 수 없다(판을 돌리는 방장의 기기에는 모든 패가 있다). 남이 보낸 값은 모두 검사하고 쓴다.
 *
 *   Net.on / Net.host / Net.guest     친구 테이블에 있는가 / 방장인가 / 참가자인가
 *   Net.panel(on)                     방 만들기·참가 창      Net.code  온라인이면 그 코드
 *   Net.leave(why)                    나가기(방장이 나가면 방이 닫힌다). 혼자 치던 칩과 자리는 그대로 돌아온다
 *   Net.say(글) → 보낸 글 | ''        같이 치는 사람 모두에게 한 줄(120자, 1초에 하나). 받는 쪽은 P3D.on('chat')      Net.mates()  같이 있는 사람들 [{ id, name, old }]
 *   나머지(prep, deal, hole, act, street, reveal, result, show, settled …)는 game.js 의 판 진행이 부른다
 */
(function () {
'use strict';
const $ = id => document.getElementById(id), NM = 'p3d.name', SK = 'p3d.key', RM = 'p3d.room', BUY = 2000, LIMIT = 45000, LATE = 20000, MAXC = 2e6;      // MAXC: 한 사람 칩의 한도(남이 보낸 터무니없는 숫자로 칩을 쌓다 멈추지 않게)
const G = () => window.Game;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b, card = v => int(v, 0, 51);
const wash = (s, no, n) => String(s == null ? '' : s).normalize('NFC').replace(no, '').trim().slice(0, n);
const clean = s => { const v = wash(s, /[^\uac00-\ud7a3A-Za-z0-9]/g, 8); return v && !Words.name(v) ? v : '손님'; };      // 금지어가 든 이름은 '손님'으로
/* 채팅 글: 이름과 같이 씻되 문장 부호와 그림 글자는 남긴다(줄바꿈·보이지 않는 글자·방향을 바꾸는 글자는 버린다). 끝에서 그림 글자가 반으로 잘리면 뗀다 */
const TALK = 120, HOLD = 12000, line = s => Words.mask(wash(String(s == null ? '' : s).replace(/\s+/g, ' '), /[^\p{L}\p{N}\p{P}\p{S} \u200d\ufe0f]/gu, TALK).replace(/[\ud800-\udbff]$/, ''));      // 금지어는 가린다(보낼 때도 받을 때도)
/* 같은 이름이 둘이면 뒤에 번호를 붙인다(이름을 안 적으면 모두 '손님'이다) */
const uniq = (name, used) => { let s = name, k = 2; while (used.includes(s)) s = name.slice(0, 7) + k++; return s; };
const b64 = u => btoa(String.fromCharCode.apply(null, u)), un64 = s => Uint8Array.from(atob(String(s)), c => c.charCodeAt(0));
const rid = () => { const a = new Uint8Array(8); crypto.getRandomValues(a); return Array.from(a, x => (x % 36).toString(36)).join(''); };
const rng = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
function abort(why) { const e = new Error('net: ' + why); e.net = why; return e; }

/* 내 열쇠: 다시 들어와도 같은 사람인 것을 알아보게 이 기기에 남긴다 */
let keys = null;
function myKeys() {
  if (keys) return keys;
  try { const s = store.get(SK); if (s) keys = nacl.box.keyPair.fromSecretKey(un64(s)); } catch (e) {}
  if (!keys) { keys = nacl.box.keyPair(); store.set(SK, b64(keys.secretKey)); }
  return keys;
}
/* 이 줄이 정말 그 열쇠의 주인이 쓴 줄인가: 열쇠(pk)는 누구나 베껴 적을 수 있으므로 내 줄 번호(peer)를 넣어 증명한다.
 *   방장  sp = 서명 열쇠, sg = 서명('p3d|번호|pk'). 참가자는 처음 본 방장의 pk·sp 를 적어 두고, 번호가 바뀐 방장은 서명이 맞아야 잇는다
 *   참가자 pf = 방장 앞으로 잠근 상자(내용 = 내 번호). 방장은 pk 로 열어 본다: 그 pk 의 비밀 열쇠 없이는 만들 수 없다 */
const utf = new TextEncoder(), stamp = (peer, pk) => utf.encode('p3d|' + peer + '|' + pk);
let signer = null; const signKeys = () => signer || (signer = nacl.sign.keyPair.fromSeed(nacl.hash(myKeys().secretKey).subarray(0, 32)));
const proofs = new Map();                                  // 한 번 따져 본 줄은 다시 따지지 않는다(서명 확인은 느리다)
const memo = (k, f) => { if (proofs.has(k)) return proofs.get(k); let v = false; try { v = !!f(); } catch (e) {} if (proofs.size > 400) proofs.clear(); proofs.set(k, v); return v; };
const signed = p => typeof p.s.sp === 'string' && typeof p.s.sg === 'string' && p.s.sp.length < 60 && p.s.sg.length < 120 &&
  memo('s' + p.peer + '|' + p.s.pk + '|' + p.s.sp + '|' + p.s.sg, () => nacl.sign.detached.verify(stamp(p.peer, p.s.pk), un64(p.s.sg), un64(p.s.sp)));
const sealed = p => typeof p.s.pf === 'string' && p.s.pf.length < 200 &&
  memo('b' + p.peer + '|' + p.s.pk + '|' + p.s.pf, () => { const [a, b] = p.s.pf.split('.'), u = nacl.box.open(un64(b), un64(a), un64(p.s.pk), myKeys().secretKey); return !!u && new TextDecoder().decode(u) === p.peer; });

/* ───────────── 주고받는 길 ───────────── */
/* 여러 사람에게 한꺼번에 들리는 줄(bus = { send(글), onmsg }) 위에 상태 한 장짜리 방을 만든다 */
function busHub(bus) {
  const me = rid(), rooms = {};
  bus.onmsg = s => {
    let m; try { m = JSON.parse(s); } catch (e) { return; }
    const r = m && rooms[m.c]; if (!r || typeof m.i !== 'string' || m.i === me || !/^[A-Za-z0-9_-]{1,80}$/.test(m.i) || m.i in {}) return;
    if (m.x) { r.peers.delete(m.i); r.fire(); return; }
    const old = r.peers.get(m.i); r.peers.set(m.i, { peer: m.i, s: m.s && typeof m.s === 'object' ? m.s : old ? old.s : {}, at: Date.now() });
    if (m.q || !old) r.push();
    if (!old && !m.s) r.ask();                             // 끊겼다 이어진 사람: 지금 상태를 다시 달라고 한다
    if (m.s || !old) r.fire();
  };
  return name => {
    let st = {}, t = 0, fns = [];
    const send = o => bus.send(JSON.stringify(Object.assign({ c: name, i: me }, o)));
    const r = rooms[name] = { peers: new Map(), ask() { send({ q: 1, s: st }); }, fire() { for (const f of fns) f(); }, push() { if (!t) t = setTimeout(() => { t = 0; send({ s: st }); }, 40); } };
    const beat = setInterval(() => { send({}); const now = Date.now(); for (const [k, p] of r.peers) if (now - p.at > 9000) { r.peers.delete(k); r.fire(); } }, 2500);
    send({ q: 1, s: st });
    return { me: () => me, set(o) { Object.assign(st, o); r.push(); }, list: () => [...r.peers.values()], on(f) { fns.push(f); f(); }, leave() { clearInterval(beat); clearTimeout(t); send({ x: 1 }); fns = []; delete rooms[name]; } };
  };
}
const wrapRoom = r => {
  const offs = [];
  return { me: () => { const p = r.peers().find(p => p.sameTab); return p ? p.peer : null; }, set(o) { r.presence(o).catch(() => {}); },
    list: () => r.peers().filter(p => !p.sameTab && p.kind === 'viewer').map(p => ({ peer: p.peer, s: p.presence || {} })),
    on(f) { offs.push(r.onPeers(f, () => f())); }, leave() { for (const o of offs) o(); if (r.leave) r.leave().catch(() => {}); } };
};
let lobby = null, open = null, tried = null;         // lobby: 방 목록이 오가는 길, open(이름) → 방의 길
/* 온라인(아이폰 앱, cloud.js): 같은 코드를 넣은 사람끼리 방 목록을 본다. 켜면 가까이·페이지의 길(base) 대신 그 코드의 길을 쓰고, 끄면 돌아온다 */
let base = null, net = null;                         // net = 지금 쓰는 온라인 길(Cloud.hub 의 결과)
const cloud = () => window.Cloud && Cloud.on ? Cloud : null;
const fr = () => window.Friends && Friends.on && cloud() ? Friends : null;      // 친구 목록(아이폰 앱의 온라인에서만)
async function online(code) {
  if (S || Net.busy || !cloud()) return false;
  if (net && net.code === code) return true;
  Net.busy = true; note = '연결하는 중'; draw();
  const h = await Cloud.hub(code); Net.busy = false;
  if (!h) { note = '연결 안 됨 · 인터넷 확인'; draw(); return false; }
  if (net) net.close(); net = h; note = '';
  lobby = h('lobby'); open = async n => h(n); Net.way = 'online'; Net.code = code; lobby.on(draw); draw();
  return true;
}
function offline() {
  if (!net || S) return; net.close(); net = null; Net.code = '';
  lobby = base ? base.lobby : null; open = base ? base.open : null; Net.way = base ? base.way : ''; el.key = ''; draw();
}
/* 코드로 들어가기: 그 코드에 열린 방이 하나면 바로 참가한다(조금 기다려 본다) */
async function joinCode(code) {
  if (!await online(code)) return;
  for (let i = 0; i < 14 && net && net.code === code && !S && !Net.busy; i++) {
    const r = lobby.list().map(p => p.s && p.s.host).filter(h => h && /^[a-z0-9]{4,20}$/.test(h.ep));
    if (r.length === 1) return start('guest', r[0].ep);
    if (r.length > 1) return;
    await new Promise(r => setTimeout(r, 400));
  }
}
function connect() {
  if (tried) return tried;
  return tried = (async () => {
    const near = window.webkit && webkit.messageHandlers && webkit.messageHandlers.near;
    let bus = null;
    if (near) { bus = { send: s => near.postMessage({ cmd: 'send', text: s }) }; window.nearMessage = s => bus.onmsg && bus.onmsg(s); near.postMessage({ cmd: 'start', name: myName() }); }
    else if (/[?&]bc=1\b/.test(location.search || '') && window.BroadcastChannel) { const b = new BroadcastChannel('p3d'); bus = { send: s => b.postMessage(s) }; b.onmessage = e => bus.onmsg(e.data); }
    if (bus) { const hub = busHub(bus); lobby = hub('lobby'); open = async n => hub(n); Net.way = near ? 'near' : 'tabs'; }
    else if (window.claude && claude.use) {
      const r = await claude.use('room');
      if (r) { lobby = wrapRoom(r); open = async n => wrapRoom(await r.join(n)); Net.way = 'room'; }
    }
    if (lobby) { base = { lobby, open, way: Net.way }; lobby.on(draw); }
    if (net) { lobby = net('lobby'); open = async n => net(n); Net.way = 'online'; }      // 그사이 온라인으로 들어갔다: 그 길을 그대로 쓴다
    draw(); return !!lobby;
  })().catch(() => false).then(ok => { if (!ok) { tried = null; el.fail = true; draw(); } return ok; });
}

/* ───────────── 방 하나 ───────────── */
let S = null, want = null, solo = null, note = '', dozing = false;      // dozing = 지난 차례를 시간이 다 되도록 그냥 뒀다: 다음 차례는 15초만 기다린다(고르면 풀린다)
/* S = { role, ep, chan, host(방장의 peer), seq, out:[[번호, 사건]], seen:{peer:번호}, box:{peer:[…]}, inbox, last, gap, waits:Set, ended, table, bank, bots } */
const seatOf = c => P3D.seats.findIndex(s => s.place === c), chairOf = s => P3D.seats[s].place, at = c => G().players[seatOf(c)];
/* 듣는 참가자는 16줄까지: 가짜 줄을 수없이 세워도 앉은 사람의 말이 밀려나지 않게 앉은 사람부터 센다 */
const guests = () => {
  const l = S.chan.list().filter(p => p.s && p.s.r === 'g' && typeof p.s.pk === 'string' && p.s.pk.length < 60); if (l.length <= 16) return l;
  const T = S.table || [], rank = p => T.some(t => t.peer === p.peer) ? 0 : T.some(t => t.pk === p.s.pk) && sealed(p) ? 1 : 2;
  return l.map(p => [rank(p), p]).sort((a, b) => a[0] - b[0]).slice(0, 16).map(x => x[1]);
};
function check() { if (!S) throw abort('left'); if (S.ended) throw abort(S.ended); }
/* 상태 한 장은 4 KiB(바이트)까지다. 넘치면 통째로 거절되므로 실을 수 있는 데까지만 싣고 나머지는 받았다는 답이 온 뒤에 싣는다 */
const enc = new TextEncoder(), bytes = o => enc.encode(JSON.stringify(o)).length;
function fit(base, list) { const o = []; let n = bytes(base) + 40; for (const m of list) { n += bytes(m) + 1; if (n > 3900) break; o.push(m); } return o; }
function publish() {
  if (!S || !S.chan) return;
  const base = { v: 1, av: window.Me ? Me.code() : '', nm: myName(), pk: b64(myKeys().publicKey), z: document.hidden ? 1 : 0 };      // z: 화면을 꺼 두었다(판이 멈춰 있다)
  if (S.role === 'host' && S.mode && S.mode !== 'std') base.gm = S.mode;      // gm: 방의 모드
  if (S.role === 'host') base.lb = lobbyOf();                    // lb: 누가 어느 자리를 골랐나, 시작했나
  if (S.hurry) base.f = S.hurry;                                 // f: '빨리 넘기기'를 누른 판
  if (net && fr()) base.fc = Friends.code;                       // fc: 내 친구 코드(온라인 방에서만)
  if (S.role === 'host') {
    const now = Date.now(); let low = S.seq;
    for (const p of guests()) {
      const k = S.track[p.peer] = S.track[p.peer] || { ack: -1, at: now, t0: now }, a = int(p.s.ak, 0, S.seq) ? p.s.ak : -1;
      if (a !== k.ack) { k.ack = a; k.at = now; }
      if (a >= S.seq) k.at = now;
      if (now - k.at < LATE && a >= 0) low = Math.min(low, a);         // 20초 넘게 못 받는 사람은 기다리지 않는다(돌아오면 다음 판부터)
    }
    while (S.out.length && S.out[0][0] <= low) S.out.shift();
    if (S.out.length > 60) S.out.splice(0, S.out.length - 60);
    const me = S.chan.me(); if (me && S.sgFor !== me) { S.sg = b64(nacl.sign.detached(stamp(me, base.pk), signKeys().secretKey)); S.sgFor = me; }      // 내 번호를 아직 모르면(방에 막 들어선 참) 알게 된 뒤에 싣는다
    Object.assign(base, { r: 'h', ak: S.seen, sq: S.seq }); if (S.sg) { base.sp = b64(signKeys().publicKey); base.sg = S.sg; } base.o = fit(base, S.out); chatter(base); S.chan.set(base);      // sq: 마지막 번호. 놓친 사람이 놓친 줄 알게
  } else {
    const h = hostPeer(), a = h && h.s.ak && h.s.ak[S.chan.me()];
    while (S.out.length && S.out[0][0] <= a) S.out.shift();
    const me = S.chan.me(); if (h && me && S.pfFor !== me + h.s.pk) { try { const n = nacl.randomBytes(24); S.pf = b64(n) + '.' + b64(nacl.box(utf.encode(me), n, un64(h.s.pk), myKeys().secretKey)); S.pfFor = me + h.s.pk; } catch (e) {} }
    Object.assign(base, { r: 'g', ak: Math.max(0, S.last) }); if (S.pf) base.pf = S.pf; base.o = fit(base, S.out); chatter(base); S.chan.set(base);
  }
}
/* 채팅: 판의 소식을 다 싣고 남은 자리에 새것부터 얹는다. 자리가 없어 못 실은 글은 잠시 뒤에 다시 싣는다 */
function chatter(base) {
  const now = Date.now(); base.tk = []; S.tk = S.tk.filter(k => !k.at || now - k.at < HOLD).slice(-8);
  let n = bytes(base), left = false;
  for (const k of S.tk.slice().reverse()) { const b = bytes(k.m) + 1; if (n + b > 3900) { left = left || !k.at; continue; } n += b; base.tk.unshift(k.m); k.at = k.at || now; }
  if (left && !S.tkT) { const s = S; s.tkT = setTimeout(() => { s.tkT = 0; if (S === s && !s.ended) publish(); }, 500); }
}
const avOf = id => { const p = S.chan.list().find(p => p.peer === id), a = p && p.s && p.s.av; return window.Me && Me.ok(a) ? a : ''; };
const nick = p => { const t = S.table && S.table.find(t => t.peer === p.peer); return t && t.name || S.nick[p.peer] || clean(p.s.nm); };
const mates = () => S.chan.list().filter(p => p.s && (p.s.r === 'h' || p.s.r === 'g') && typeof p.s.pk === 'string');
/* 남이 보낸 글: 같은 글은 한 번만(번호가 새로 붙어 다시 들어온 사람이어도 열쇠와 번호로 알아본다), 한 사람이 1초에 하나 넘게 보내면(잇달아 여섯 개까지는 봐준다) 버린다 */
function listen() {
  if (want) return; const now = Date.now(), l = mates();
  for (const p of l) for (const m of Array.isArray(p.s.tk) ? p.s.tk.slice(-8) : []) {
    if (!Array.isArray(m) || !int(m[0], 1, 1e11)) continue; const id = p.s.pk.slice(0, 60), k = id + m[0]; if (S.heard.has(k)) continue;
    S.heard.add(k); if (S.heard.size > 600) S.heard = new Set([...S.heard].slice(-300));
    const r = S.pace[p.peer] = S.pace[p.peer] || { n: 6, at: now }; r.n = Math.min(6, r.n + (now - r.at) / 1000); r.at = now; if (r.n < 1) continue; r.n--;
    const x = line(m[1]); if (x) P3D.emit('chat', { id, name: nick(p), text: x });
  }
  const who = l.map(p => p.s.pk + nick(p)).sort().join(); if (who !== S.crowd) { S.crowd = who; P3D.emit('party', { on: true }); if (fr()) Friends.met(l.map(p => ({ c: p.s.fc, n: nick(p) }))); }
}
/* 방장은 처음 본 사람으로 정해 둔다. 연결이 끊겼다 이어져 번호가 바뀌면 같은 열쇠를 가졌고 서명이 맞는 사람으로 잇는다(열쇠만 베껴 적은 줄은 방장이 못 된다).
 * 새로고침한 방장의 옛 번호가 목록에 한동안 남아 있을 수 있다: 같은 열쇠가 둘이면 소식 번호가 앞선 쪽이 지금 방장이다(다시 열 때 1000 을 건너뛴다) */
const seqOf = p => int(p.s.sq, 0, 1e9) ? p.s.sq : 0;
const hostPeer = () => {
  const l = S.chan.list().filter(p => p.s && p.s.r === 'h' && typeof p.s.pk === 'string' && p.s.pk.length < 60);
  const same = p => p.s.pk === S.hostPk && !!S.hostSp && p.s.sp === S.hostSp && signed(p);      // 같은 방장의 새 번호(서명을 모르는 옛 버전 방장은 잇지 않는다)
  let h = l.find(p => p.peer === S.hostId) || (S.hostPk ? l.find(same) : l.find(signed) || l[0]);
  if (h && l.length > 1 && S.hostPk) for (const p of l) if (p !== h && same(p) && seqOf(p) > seqOf(h)) h = p;
  if (h && h.peer !== S.hostId) { S.hostId = h.peer; S.hostPk = h.s.pk; if (S.hostSp === undefined) S.hostSp = signed(h) ? h.s.sp : null; } return h;
};
/* 다 따라온 사람은 지금부터 다시 잰다: 누가 오래 고민하는 동안 소식이 없던 것은 늦은 것이 아니다. 새 판(H)은 늦었던 사람에게도 8초를 준다 */
function send(m) {
  check(); const now = Date.now();
  for (const k in S.track) { const o = S.track[k]; if (o.ack >= S.seq) o.at = now; else if (m.t === 'H') o.at = Math.max(o.at, now - LATE + 8000); }
  S.out.push([++S.seq, m]); publish();
}
/* 화면이 꺼졌거나 끊겨서 소식을 받지 못하는 사람(받으면 곧바로 답이 온다) */
const gone = peer => { const k = S.track[peer]; return !!k && k.ack < S.seq && Date.now() - k.at > LATE + 1000; };
/* 새로고침하고 다시 들어온 사람: 열쇠가 같고 그 열쇠의 주인임을 보인 새 번호. 전 번호가 소식을 받지 않으면 그 자리를 잇는다 */
const twin = (peer, pk) => { const k = S.track[peer]; return k && k.ack >= S.seq ? undefined : guests().find(p => p.peer !== peer && p.s.pk === pk && sealed(p)); };
/* 자리 고르기(방장이 적어 둔다): 친구가 누른 의자. 남이 앉았거나 고른 자리, 방장 자리, 정한 인원을 넘는 것은 받지 않는다. 의자가 아니면 대기로 */
function pickSeat(peer, k) {
  const n = P3D.seats.length, T = S.table;
  if (!int(k, 0, n - 1)) { if (!(T && T.some(t => t.kind === 'peer' && t.peer === peer))) delete S.pick[peer]; return; }
  if (k === P3D.place || Object.keys(S.pick).some(q => q !== peer && S.pick[q] === k) || T && T[k] && T[k].kind === 'peer' && T[k].peer !== peer) return;
  if (!(peer in S.pick) && Object.keys(S.pick).length + 1 >= (S.cap || n)) return;
  S.pick[peer] = k;
}
/* 방의 자리 그림에 쓸 것: { n 의자 수, g 시작했나, h 방장 의자, c 인원, s [[의자, 번호]…] } */
function lobbyOf() {
  if (!S) return null;
  if (S.role === 'host') { const live = guests(); for (const q in S.pick) if (!live.some(p => p.peer === q) || S.pick[q] === P3D.place) delete S.pick[q]; return { n: P3D.seats.length, g: S.go ? 1 : 0, h: P3D.place, c: S.cap || P3D.seats.length, s: Object.entries(S.pick).map(([p, k]) => [k, p]) }; }
  const h = hostPeer(), o = h && h.s.lb; if (!o || (o.n !== 5 && o.n !== 9) || !int(o.h, 0, o.n - 1) || !Array.isArray(o.s) || o.s.length > 9 || !o.s.every(x => Array.isArray(x) && int(x[0], 0, o.n - 1) && typeof x[1] === 'string' && x[1].length < 80)) return null;
  return { n: o.n, g: o.g ? 1 : 0, h: o.h, c: int(o.c, 2, 9) ? o.c : o.n, s: o.s };
}
function receive() {
  if (!S || S.ended) return;
  if (S.role === 'host') {
    let ch = false; const live = guests();
    for (const p of live) for (const e of Array.isArray(p.s.o) ? p.s.o : []) {
      if (!Array.isArray(e) || !int(e[0], 1, 1e9) || !e[1] || e[0] <= (S.seen[p.peer] || 0)) continue;
      S.seen[p.peer] = e[0]; ch = true; const m = e[1];
      if (m.t === 'c') { S.ask[p.peer] = m.k; pickSeat(p.peer, m.k); setTimeout(draw, 0); } else { const q = S.box[p.peer] = S.box[p.peer] || []; q.push(m); if (q.length > 30) q.shift(); }
    }
    for (const k in S.seen) if (!live.some(p => p.peer === k)) delete S.seen[k];
    for (const p of live) if (S.hurry !== G().handNo && p.s.f === G().handNo) { S.hurry = p.s.f; ch = true; }      // 누가 눌렀다: 모두에게 알린다
    if (ch || live.some(p => S.track[p.peer] === undefined || S.track[p.peer].ack !== p.s.ak)) publish();
    if (S.nLive !== live.length) { S.nLive = live.length; advertise(); if (G().waitNext && !want) G().waitNext(); }
  } else {
    if (S.hostId && S.chan.list().some(p => p.peer === S.hostId && p.s && p.s.r === 'x')) return finish('방 닫힘');
    const h = hostPeer();
    if (h) {
      S.hostAt = Date.now(); let ch = false;
      for (const e of Array.isArray(h.s.o) ? h.s.o : []) {
        if (!Array.isArray(e) || !int(e[0], 1, 1e9) || !e[1] || e[0] <= S.last) continue;
        const m = e[1];
        if (e[0] !== S.last + 1 || S.last < 0) S.gap = true;
        S.last = e[0]; ch = true;
        if (m.t === 'H') { if (S.gap) S.inbox.length = 0; S.gap = false; }
        if (!S.gap) S.inbox.push(m);
      }
      if (int(h.s.sq, 0, 1e9) && h.s.sq > S.last && !(Array.isArray(h.s.o) && h.s.o.length)) { S.gap = true; S.last = h.s.sq; ch = true; }      // 방장이 이미 치운 소식은 다시 오지 않는다: 이 판은 놓쳤다
      if (S.last < 0) { S.last = 0; ch = true; }
      if (S.z !== !!h.s.z) { S.z = !!h.s.z; G().updateHUD(); }
      if (h.s.f === G().handNo) S.hurry = h.s.f;
      if (ch) publish(); else if (S.out.length) { const n = S.out.length; const a = h.s.ak && h.s.ak[S.chan.me()]; if (S.out[0][0] <= a) publish(); }
    }
  }
  try { listen(); } catch (e) {}                            // 글이 잘못돼도 판은 그대로 간다
  hasten(); wake(); draw();
}
/* 사람이 모두 접은 판을 누가 '빨리 넘기기' 했으면, 내 화면도 모두가 접은 데까지 온 때부터 서두른다. 한 판에 한 번만(결과는 제 속도로 본다) */
function hasten() { const g = G(); if (S && S.hurry && S.hurry === g.handNo && S.hasted !== g.handNo && g.hand && Net.idle) { S.hasted = g.handNo; g._net.hurry(); } }
function wake() { if (S) for (const w of [...S.waits]) w(); }
/* cond() 이 값을 주면 끝난다. 나가거나 끊기면 거절된다 */
function until(cond, ms) {
  return new Promise((res, rej) => {
    const s = S; let t = 0;
    const end = (f, v) => { s.waits.delete(go); clearTimeout(t); f(v); };
    const go = () => { if (s.ended) return end(rej, abort(s.ended)); let v; try { v = cond(); } catch (e) { return end(rej, e); } if (v !== undefined) end(res, v); };
    s.waits.add(go); if (ms) t = setTimeout(() => end(res, null), ms); go();
  });
}
const next = type => { check(); return until(() => {
  const k = S.inbox.map(m => m.t).lastIndexOf('H');                 // 방장이 벌써 다음 판을 시작했으면 따라잡는다
  if (k > 0 || (k === 0 && type !== 'H')) { S.inbox.splice(0, k); if (type !== 'H') throw abort('late'); }
  if (S.gap && type !== 'H') throw abort('late');                  // 소식을 놓쳤다: 멈춘 화면을 붙들고 있지 않고 다음 판을 기다린다
  while (S.inbox.length) {
    const m = S.inbox[0];
    if (m.t === type) { S.inbox.shift(); return m; }
    if (type !== 'H') throw abort('desync');                     // 순서가 어긋났다: 이 판은 접고 다음 판부터
    S.inbox.shift();
  }
}); };
/* 참가자의 말을 기다린다. 나가 버렸으면 잠깐만 */
const hear = (peer, ok, ms) => { const t0 = Date.now(); let goneAt = 0; return until(() => {
  const q = S.box[peer] || [], i = q.findIndex(ok); if (i >= 0) return q.splice(0, i + 1).pop();
  if (q.some(m => m.t === 'l' && m.h === G().handNo) || gone(peer) || twin(peer, (S.table.find(t => t.peer === peer) || {}).pk)) return null;      // 그 사람이 이 판을 놓쳤다
  if (!guests().some(p => p.peer === peer)) { goneAt = goneAt || Date.now(); if (Date.now() - goneAt > 6000) return null; } else goneAt = 0;
}, ms); };
setInterval(() => {
  if (!S || S.ended) return;
  receive(); if (!S || S.ended) return;
  if (S.role === 'guest' && Date.now() - S.hostAt > (S.z ? 90000 : 20000)) finish('방장 연결 끊김');      // 화면을 끈다고 알리고 간 방장은 조금 더 기다린다
  wake();
}, 1000);
function finish(why) { if (!S || S.ended) return; S.ended = why; store.set(RM, ''); P3D.emit('party', { on: false }); const s = S; wake(); try { if (s.role === 'host') { s.chan.set({ r: 'x', o: [] }); if (lobby) lobby.set({ host: null }); } setTimeout(() => s.chan.leave(), 300); } catch (e) {} const g = G(); g.toast(why !== 'left' ? why : s.role === 'host' ? '방 닫힘' : '방에서 나옴'); g._net.hurry(); if (g.pending) g.pending({ type: 'fold' }); else if (g.waitNext) g.waitNext(); draw(); }
function advertise() { if (S && S.role === 'host' && lobby) lobby.set({ host: { ep: S.ep, nm: myName(), n: P3D.seats.length, c: 1 + guests().length, m: S.mode } }); }

/* ───────────── 판 진행(game.js 가 부른다) ───────────── */
const actOf = a => ({ type: ['fold', 'check', 'call', 'raise'].includes(a && a.type) ? a.type : 'check', to: int(a && a.to, 0, 1e9) ? a.to : 0 });
const pack = p => p.cards.slice(0, 2);
const giveCards = (p, h) => {
  if (!Array.isArray(h) || h.length !== 2 || !h.every(card)) throw abort('desync');
  p.cards = h.slice(); p.meshes.forEach((m, i) => { if (m) Cards.setId(m, h[i]); });
};
const Net = window.Net = {
  way: '', seatOf, BUY,
  get mode() { if (!S) return ''; if (S.role === 'host') return S.mode || 'std'; const h = hostPeer(), m = h && h.s && h.s.gm; return MODES[m] ? String(m) : 'std'; },
  get on() { return !!S && !want; }, get host() { return !!S && !want && S.role === 'host'; }, get guest() { return !!S && !want && S.role === 'guest'; }, get role() { return S ? S.role : ''; }, get want() { return want; }, get ended() { return S ? S.ended : ''; }, get solo() { return solo; }, get paused() { return Net.guest && !!S.z; },
  get rng() { return S ? rng : undefined; },
  /* 판과 판 사이에 친구 테이블로 옮긴다: 혼자 치던 칩·자리·블라인드는 적어 둔다 */
  async enter() {
    want = null; const g = G(), X = g._net; if (!S) return;
    solo = X.save(); X.fresh();
    for (const p of X.people) if (p) p.chips = BUY;
    if (S.role === 'host') {
      const n = P3D.seats.length; const o = S.old, b = o && o.b, tb = o && Array.isArray(o.tb) && o.tb.length === n ? o.tb : []; S.sat = tb;      // tb = 자리마다 상대의 칩, 친구는 열쇠(앉던 자리로 돌아온다)
      S.table = Array.from({ length: n }, (_, i) => ({ kind: 'bot', chips: int(tb[i], 1, 1e9) ? tb[i] : BUY }));
      S.table[P3D.place] = { kind: 'me', chips: o ? o.me : BUY, name: myName() };
      if (o) { g.handNo = o.no; X.blind(b.sb, b.bb, b.lv, b.into, b.bs); } else if (S.bs) X.blind(g.SB, g.BB, 0, 0, S.bs);
      mark(); advertise(); g.toast(o ? '방 다시 열림' : '방 열림');
    } else g.toast('다음 판부터 참가');
    g.updateHUD(); draw(); P3D.emit('party', { on: true });
  },
  /* 새 판 직전. 방장: 들어오고 나간 사람을 자리에 반영. 참가자: 방장의 H 를 받아 자리·칩을 맞추고 Engine.Hand 에 줄 고정값을 돌려준다 */
  async prep() {
    check(); const g = G(), X = g._net;
    while (S.role === 'host' && !S.go) {
      draw(); publish(); await until(() => S.go || S.move !== undefined ? true : undefined); check();
      const k = S.move; delete S.move;      // 시작 전에는 방장도 빈자리로 옮길 수 있다
      if (int(k, 0, P3D.seats.length - 1) && k !== P3D.place && !Object.values(S.pick).includes(k)) { g.opts.chair = k; await g.reseat(false, false); check(); }
    }      // 방장이 '게임 시작'을 누를 때까지 판을 돌리지 않는다
    if (S.role === 'host') {
      const T = S.table, live = guests(), me = P3D.place;
      if (T[me].kind !== 'me') { const o = T.findIndex(t => t.kind === 'me'), k = T[o]; T[o] = T[me]; T[me] = k; }
      for (const t of T) if (t.kind === 'peer') { const p = twin(t.peer, t.pk); if (p) t.peer = p.peer; }
      const people = t => ['나'].concat(T.filter(x => x !== t && (x.kind === 'me' || x.kind === 'peer')).map(x => x.kind === 'me' ? myName() : x.name)), empty = i => i >= 0 && T[i].kind !== 'me' && T[i].kind !== 'peer';
      for (const t of T) if (t.kind === 'peer' && !live.some(p => p.peer === t.peer)) { if (t.ok) S.bank[t.pk] = t.chips; g.logLine(t.name + ' 나감', 'dimmed'); g.toast(t.name + ' 나감'); Object.assign(t, { kind: 'bot', peer: null, name: '', chips: BUY }); }
      for (const p of live) {
        const t = T.find(t => t.peer === p.peer), name = uniq(clean(p.s.nm), people(t));
        if (t) {
          t.name = name; if (!t.ok && sealed(p)) t.ok = true; const k = S.ask[p.peer]; delete S.ask[p.peer];
          if (int(k, 0, T.length - 1) && T[k].kind !== 'me' && T[k].kind !== 'peer') { const i = T.indexOf(t); T[i] = T[k]; T[k] = t; }
          continue;
        }
        let pk; try { pk = un64(p.s.pk); } catch (e) { continue; } if (pk.length !== 32) continue;
        const dup = T.find(t => t.kind === 'peer' && t.pk === p.s.pk);
        if (dup) {                                                                           // 이미 앉아 있는 사람의 다른 창. 다만 앉은 쪽이 열쇠만 베낀 줄이고 이쪽이 주인이면 자리를 돌려준다
          if (!dup.ok && sealed(p)) { Object.assign(dup, { peer: p.peer, ok: true, name }); if (S.bank[p.s.pk] > 0) dup.chips = S.bank[p.s.pk]; }
          continue;
        }
        const sat = S.sat.indexOf(p.s.pk), pick = S.pick[p.peer], free = int(pick, 0, T.length - 1) ? (empty(pick) ? pick : undefined) : empty(sat) ? sat : undefined;      // 고른 자리(다시 연 방이면 앉던 자리). 안 고른 사람은 대기
        if (free === undefined || T.filter(t => t.kind === 'me' || t.kind === 'peer').length >= (S.cap || T.length)) continue;      // 자리가 없거나 정한 인원이 찼다
        /* 맡겨 둔 칩과 앉던 자리는 그 열쇠의 주인임을 보인 사람에게만 돌려준다. 증명이 아직 오는 중이면 한 판 기다린다(증명을 모르는 옛 버전은 새로 받는다) */
        const ok = sealed(p), k = S.track[p.peer];
        if (!ok && S.bank[p.s.pk] > 0 && !(k && Date.now() - k.t0 > 6000)) continue;
        T[free] = { kind: 'peer', peer: p.peer, pk: p.s.pk, key: pk, name, ok, chips: ok && S.bank[p.s.pk] || BUY }; S.pick[p.peer] = free;
        g.logLine(name + ' 참가', 'h'); g.toast(name + ' 참가');
      }
      const alone = T.filter(t => t.kind === 'me' || t.kind === 'peer').length < 2;
      /* 봇은 정한 인원까지만(혼자면 적어도 하나). 내 맞은편에 가까운 자리부터 앉힌다 */
      const hum = T.filter(t => t.kind === 'me' || t.kind === 'peer').length, nb = S.bots || alone ? Math.max(alone ? 1 : 0, Math.min(T.length, S.cap || T.length) - hum) : 0;
      const far = i => Math.abs(((i - me + T.length) % T.length) - T.length / 2), open = T.map((t, i) => i).filter(i => T[i].kind === 'bot' || T[i].kind === 'none').sort((a, b) => far(a) - far(b) || a - b);
      open.forEach((i, j) => { const t = T[i], k = j < nb ? 'bot' : 'none'; if (t.kind !== k) { t.kind = k; t.chips = BUY; } });
      T.forEach((t, c) => {
        const p = at(c); if (t.kind !== 'none' && t.chips <= 0) { t.chips = BUY; if (t.kind !== 'bot' && p.chips <= 0) g.logLine((t.kind === 'me' ? '나' : t.name) + ' ' + g.fmt(BUY) + '칩 다시 받음', 'dimmed'); }
        p.net = t.kind; p.peer = t.peer || null; X.wear(p, t.kind === 'peer' ? avOf(t.peer) : ''); X.seat(p, t.kind === 'none' ? 0 : t.chips, t.kind === 'peer' ? t.name : t.kind === 'me' ? X.NAMES[p.id] : uniq(X.NAMES[p.id], people(t)));
      });
      return null;
    }
    for (;;) {
      const m = await next('H'), T = m.tb, n = m.n;
      if ((n !== 5 && n !== 9) || !Array.isArray(T) || T.length !== n || !T.every(t => Array.isArray(t) && int(t[0], 0, 2) && int(t[2], 0, MAXC)) || ![m.d, m.s, m.b].every(v => int(v, 0, n - 1)) || !int(m.sb, 1, 1e8) || !int(m.bb, 1, 1e8) || !int(m.no, 1, 1e6)) throw abort('desync');
      const me = S.chan.me(), c = T.findIndex(t => t[0] === 1 && t[3] === me);
      if (c < 0) { note = ''; draw(); continue; }
      note = ''; mark(); S.nick = {}; for (const t of T) if (t[0] === 1 && typeof t[3] === 'string') S.nick[t[3]] = clean(t[1]);
      const first = !S.seated; S.seated = true;
      if (n !== P3D.seats.length || c !== P3D.place) { g.opts.seats = n; g.opts.chair = c; await g.reseat(false, first); }
      if (first) { const h = hostPeer(); g.toast((h ? clean(h.s.nm) + '의 방 ' : '') + P3D.seatNo(c, n) + '번 자리'); }
      T.forEach((t, i) => { const p = at(i); p.net = i === c ? 'me' : t[0] === 1 ? 'peer' : t[0] === 2 ? 'none' : 'bot'; X.wear(p, p.net === 'peer' ? avOf(t[3]) : ''); X.seat(p, t[2], i === c ? X.NAMES[p.id] : clean(t[1])); });
      X.blind(m.sb, m.bb, int(m.lv, 0, 400) ? m.lv : 0, +m.into || 0, m.bs); g.handNo = m.no - 1;
      return { dealer: seatOf(m.d), sbSeat: seatOf(m.s), bbSeat: seatOf(m.b), sbDead: !!m.sd, chip: m.ch === 1 ? 1 : 5 };
    }
  },
  deal(H) {
    if (!S.dealt) { S.dealt = true; if (box && !box.hidden) panel(false); }      // 첫 판이 시작되면 창을 치운다: 내 차례와 테이블을 가리지 않게(그 뒤에 직접 연 창은 그대로 둔다)
    if (S.role !== 'host') return;
    const b = G()._net.blindNow(), T = S.table;
    send({ t: 'H', n: T.length, no: G().handNo, sb: H.sb, bb: H.bb, lv: b.lv, into: b.into, bs: b.bs, d: chairOf(H.dealer), s: chairOf(H.sbSeat), b: chairOf(H.bbSeat), sd: H.sbDead, ch: H.chip,
      tb: T.map((t, c) => t.kind === 'me' ? [1, uniq(myName(), ['나']), at(c).chips, S.chan.me()] : t.kind === 'peer' ? [1, t.name, at(c).chips, t.peer] : [t.kind === 'none' ? 2 : 0, at(c).name, at(c).chips]) });
  },
  async hole(dealt) {
    const g = G();
    if (S.role === 'host') {
      const h = {};
      S.table.forEach((t, c) => { if (t.kind !== 'peer' || !at(c).inHand) return; const nonce = nacl.randomBytes(24); h[c] = b64(nonce) + '.' + b64(nacl.box(Uint8Array.from(pack(at(c))), nonce, t.key, myKeys().secretKey)); });
      send({ t: 'C', h }); return;
    }
    const m = await next('C'), h = hostPeer(), me = g.players[0]; let mine = [];
    if (me.inHand) {
      try { const [a, b] = String(m.h[P3D.place]).split('.'), u = nacl.box.open(un64(b), un64(a), un64(h.s.pk), myKeys().secretKey); mine = Array.from(u); } catch (e) {}
      if (mine.length !== 2 || !mine.every(card)) throw abort('desync');
    }
    for (const p of g.players) p.cards = p === me ? mine : [];
    for (const d of dealt) d.card = d.seat === 0 ? mine[d.index] : 0;       // 남의 카드는 무엇인지 모른다(엎어 놓으므로 보이지 않는다)
  },
  /* 남은 사람이 컴퓨터뿐인가(친구들이 모두 접었거나 이 판에 없다): 이때는 누구든 '빨리 넘기기'를 누를 수 있다 */
  get idle() { return !!S && !want && G().players.every(p => (p.net !== 'me' && p.net !== 'peer') || !p.inHand || p.folded); },
  hurry() { if (!S) return; S.hurry = G().handNo; publish(); hasten(); },
  /* 한 사람의 행동. mineFn() = 내 단추를 기다리는 Promise */
  async act(p, H, mineFn) {
    const g = G(), i = H.history.length, c = chairOf(p.seat); hasten();
    let bell = 0, stop = 0;
    const mine = () => {
      const lim = dozing ? 15000 : LIMIT; dozing = false; document.body.style.setProperty('--lim', lim / 1000 + 's');
      
      stop = setTimeout(() => { if (!g.pending) return; dozing = true; const out = H.legal(0).toCall > 0; g.pending({ type: out ? 'fold' : 'check' }); }, lim);
      document.body.classList.add('timed'); return mineFn();      // 화면 아래 금색 줄이 그동안 줄어든다
    };
    const off = () => { clearTimeout(bell); clearTimeout(stop); document.body.classList.remove('timed'); };
    if (S.role === 'host') {
      let a, think = null;
      if (p.net === 'me') { a = await mine(); off(); check(); }
      else if (p.net === 'peer') {
        const m = await hear(p.peer, m => m.t === 'a' && m.h === g.handNo && m.i === i, LIMIT + 20000);      // 소식을 받지 못하는 사람은 hear 가 먼저 포기한다
        a = m ? actOf(m.a) : { type: H.legal(p.seat).toCall > 0 ? 'fold' : 'check' };
      } else { a = Engine.decide(H, p.seat, p.style); think = [Math.round(a.thinkMs || 0), String(a.tell || 'normal')]; }
      const m = { t: 'A', c, i, a: actOf(a) }; if (think) m.k = think;
      send(m); if (think) await Actors.think(p, a);
      return actOf(a);
    }
    const ev = next('A');
    let sent = false;
    if (p.net === 'me') mine().then(a => { off(); if (!sent && S && !S.ended) send({ t: 'a', h: g.handNo, i, a: actOf(a) }); }).catch(() => {});
    let m; try { m = await ev; } finally { if (p.net === 'me') { off(); sent = true; if (g.pending) g.pending({ type: 'check' }); } }
    if (m.c !== c || m.i !== i) throw abort('desync');
    const a = actOf(m.a);
    if (Array.isArray(m.k)) await Actors.think(p, { type: a.type, to: a.to, thinkMs: int(m.k[0], 0, 20000) ? m.k[0] : 900, tell: ['snap', 'normal', 'tank', 'act'].includes(m.k[1]) ? m.k[1] : 'normal' });
    return a;
  },
  /* 바닥 카드: 참가자는 받은 카드를 덱 맨 위에 얹어 두고 H.dealStreet 이 그대로 집게 한다 */
  async street(H, dealtCards) {
    if (S.role === 'host') { send({ t: 'S', c: dealtCards }); return; }
    const m = await next('S'), n = H.street === 0 ? 3 : 1;
    if (!Array.isArray(m.c) || m.c.length !== n || !m.c.every(card)) throw abort('desync');
    for (const c of m.c.slice().reverse()) H.deck.push(c); H.deck.push(0);
  },
  async reveal(ps) {
    if (S.role === 'host') { const h = {}; for (const p of ps) h[chairOf(p.seat)] = pack(p); send({ t: 'R', h }); return; }
    const m = await next('R'); for (const p of ps) giveCards(p, m.h && m.h[chairOf(p.seat)]);
  },
  async result(H) {
    if (S.role === 'host') {
      const r = H.showdown(), h = {}, C = a => a.map(chairOf), W = a => a.map(w => [chairOf(w.seat), w.amount]);
      if (r.contested) for (const s of r.shows) h[chairOf(s)] = pack(G().players[s]);
      send({ t: 'W', k: r.contested, tp: chairOf(r.top), w: W(r.wins), f: W(r.refunds), o: C(r.order), sh: C(r.shows), mk: C(r.mucks), al: !!r.allIn, p: r.pots.map(p => [p.amount, C(p.eligible), C(p.winners)]), h });
      return r;
    }
    const m = await next('W'), g = G(), n = P3D.seats.length, bad = () => { throw abort('desync'); };
    const C = a => Array.isArray(a) && a.every(c => int(c, 0, n - 1)) ? a.map(seatOf) : bad(), W = a => Array.isArray(a) ? a.map(w => Array.isArray(w) && int(w[0], 0, n - 1) && int(w[1], 0, MAXC * 9) ? { seat: seatOf(w[0]), amount: w[1] } : bad()) : bad();
    const r = { contested: !!m.k, top: C([m.tp])[0], five: [], wins: W(m.w), refunds: W(m.f), scores: [], order: C(m.o), shows: C(m.sh), mucks: C(m.mk), allIn: !!m.al, pots: (Array.isArray(m.p) && m.p.length ? m.p : bad()).map(p => Array.isArray(p) ? { amount: int(p[0], 0, MAXC * 9) ? p[0] : bad(), eligible: C(p[1]), winners: C(p[2]) } : bad()) };
    if (r.contested) {
      for (const s of r.shows) { const p = g.players[s]; if (p.cards.length !== 2) giveCards(p, m.h && m.h[chairOf(s)]); const all = p.cards.concat(H.board), sc = Engine.evalHand(all); r.scores.push({ seat: s, score: sc, name: Engine.handName(sc), five: Engine.bestFive(all) }); }
      const t = r.scores.find(x => x.seat === r.top); r.five = t ? t.five : [];
    }
    return r;
  },
  /* 안 보여 줘도 되는 패를 깔지. mine = 내가 고르는 중인 Promise(내 패일 때만) → true = 깐다 */
  async show(p, mine) {
    const no = G().handNo;
    if (p.net === 'bot' || p.net === 'none') return false;
    if (S.role === 'host') {
      let o; if (p.net === 'me') o = await mine; else { const m = await hear(p.peer, m => m.t === 's' && m.h === no, 14000); o = !!(m && m.o); }
      const m = { t: 'T', c: chairOf(p.seat), o: o ? 1 : 0 }; if (o) m.h = pack(p); send(m); return !!o;
    }
    if (p.net === 'me') { const o = await mine; send({ t: 's', h: no, o: o ? 1 : 0 }); }
    const m = await next('T'); if (m.c !== chairOf(p.seat)) throw abort('desync');
    if (m.o && p.net !== 'me') giveCards(p, m.h);
    return !!m.o;
  },
  /* 판이 끝난 뒤. 방장은 칩을 적어 두고, 다음 판 전에 모두 따라올 때까지 잠깐 기다린다 */
  over() {
    if (S.role === 'host') { if (!S.ended) { S.table.forEach((t, c) => { if (t.kind !== 'none') t.chips = at(c).chips; }); mark(); } }
    else if (!S.ended) send({ t: 'd', h: G().handNo });
  },
  lost() { if (S && S.role === 'guest' && !S.ended) { try { send({ t: 'l', h: G().handNo }); } catch (e) {} } },
  async settled() {
    if (S.role !== 'host') return; const no = G().handNo, t0 = Date.now();
    for (const p of G().players) if (p.net === 'peer') { const left = 12000 - (Date.now() - t0); if (left > 0) await hear(p.peer, m => m.t === 'd' && m.h === no, left); }
  },
  /* 나간 뒤: 혼자 치던 자리로 되돌린다 */
  async restore() { const s = solo; S = null; note = ''; if (net) offline(); try { if (s) { await G()._net.load(s); G().toast('내 테이블'); } } finally { solo = null; } draw(); G().updateHUD(); },
  /* 친구 테이블에서는 방장만, 또는 아무도 바꿀 수 없는 설정. true = 막았다 */
  block(k, v) {
    if (!S || want || S.ended) return false;
    if (k === 'chair') { if (S.role === 'host') { const t = S.table && S.table[v]; if (t && t.kind === 'peer') { G().toast('친구 자리'); } else G().setOpt('chair', v); return true; } send({ t: 'c', k: v }); G().toast('자리 이동 · 다음 판'); return true; }
    if (k === 'seats' || k === 'mode') { G().toast('친구 테이블에서 나간 뒤에 가능'); return true; }
    if (k === 'blinds') { G().toast(S.role === 'guest' ? '블라인드는 방장이 정함' : '블라인드는 방을 열 때 정함'); return true; }
    return false;
  },
  /* 한 줄 보내기. 번호 = 보낸 때(초)라 1초에 하나뿐이고 새로고침해도 이어진다 */
  say(s) {
    if (!Net.on || S.ended) return ''; const now = Date.now(), x = line(s); if (!x || now - S.tkAt < 1000) return '';
    S.tkAt = now; S.tkNo = Math.max(Math.floor(now / 1000), S.tkNo + 1); S.tk.push({ m: [S.tkNo, x], at: 0 }); publish();
    const me = S; setTimeout(() => { if (S === me && !me.ended) publish(); }, HOLD + 300);      // 다 읽었을 글은 내린다
    return x;
  },
  mates: () => Net.on && !S.ended ? mates().map(p => ({ id: p.s.pk.slice(0, 60), name: nick(p), old: !Array.isArray(p.s.tk) })) : [],      // old: 채팅을 모르는 옛 버전으로 들어온 사람
  leave(why) { if (S) { if (want) { const s = S; S = null; want = null; store.set(RM, ''); s.chan.leave(); if (lobby) lobby.set({ host: null }); draw(); } else finish(why || 'left'); } },
  /* 톡에서 친구를 부른다: 온라인 방에 있으면 그 방, 없으면 방 설정을 거쳐 새로 연다. 방 코드가 정해지면 f(코드) */
  inviteTo(c, f) {
    const F = fr(); if (!F) return false; if (S && !S.ended && F.rc) { F.invite(c); f(F.rc); return true; } if (S && !S.ended || Net.busy) return false;
    panel(true); setup(async () => { if (await online(Cloud.newCode())) { await start('host', rid()); draw(); if (F.rc) { F.invite(c); f(F.rc); } } }); return true;
  },
  accept(code) { if (!/^\d{6,8}$/.test(code) || Net.busy) return '잠시 뒤에 다시'; if (S && !S.ended) return '지금 방에서 나간 뒤에 가능'; panel(true); joinCode(code); return ''; },
  join(code) { if (/^\d{6,8}$/.test(code) && !S && !Net.busy) { if (el.name && el.name.value) store.set(NM, clean(el.name.value)); joinCode(code); } },
  panel, connect, back, _dbg: { get S() { return S; }, get lobby() { return lobby; } },
};
/* 치는 동안 화면이 저절로 꺼지지 않게(되는 기기에서만) */
let lock = null;
async function awake() { const on = !!S && !S.ended; try { if (on && !lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } else if (!on && lock) { const l = lock; lock = null; await l.release(); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { awake(); if (S && !S.ended) publish(); });
/* 치던 방을 적어 둔다: 다른 앱에 간 사이 페이지가 지워졌거나 새로고침했으면 참가자는 그 방으로 다시 들어가고, 방장은 칩과 블라인드 그대로 다시 연다 */
function mark() {
  const o = { ep: S.ep, at: Date.now() }, g = G(); if (net) o.on = net.code;
  if (S.role === 'host') { const bank = Object.assign({}, S.bank); for (const t of S.table) if (t.kind === 'peer' && t.ok) bank[t.pk] = t.chips; Object.assign(o, { seq: S.seq, me: S.table.find(t => t.kind === 'me').chips, bank, bots: S.bots, cap: S.cap, mode: S.mode, tb: S.table.map(t => t.kind === 'peer' ? t.pk : t.kind === 'bot' ? t.chips : 0), no: g.handNo, b: Object.assign(g._net.blindNow(), { sb: g.SB, bb: g.BB }) }); }
  store.set(RM, JSON.stringify(o));
}
async function back() {
  let o = null; try { o = JSON.parse(store.get(RM) || 'null'); } catch (e) {}
  if (!o || !/^[a-z0-9]{4,20}$/.test(o.ep) || !(Math.abs(Date.now() - o.at) < 6e5)) return;
  store.set(RM, ''); const ok = await connect();
  if (typeof o.on === 'string' && /^[a-z0-9]{4,12}$/.test(o.on)) { if (!await online(o.on)) return; } else if (!ok) return;
  if (o.b && [o.seq, o.me, o.no, o.b.sb, o.b.bb, o.b.lv].every(v => int(v, 0, 1e9)) && o.bank && Object.values(o.bank).every(v => int(v, 0, 1e9))) { if (!S && !Net.busy) start('host', o.ep, o); return; }
  for (let i = 0; i < 24 && !S && !Net.busy; i++) {
    if (lobby.list().some(p => p.s && p.s.host && p.s.host.ep === o.ep)) { G().toast('치던 방으로'); return start('guest', o.ep); }
    await new Promise(r => setTimeout(r, 400));
  }
}
async function start(role, ep, old) {
  const g = G(); if (S || Net.busy) return;
  if (g.tourney.on || g.ticket) { note = '토너먼트 끝난 뒤에 가능'; draw(); return; }
  Net.busy = true; note = '연결하는 중'; draw();
  let chan; try { chan = await open('g' + ep); } catch (e) { note = '연결 안 됨 · 잠시 뒤 다시'; Net.busy = false; draw(); return; }
  S = { role, ep, chan, old, seq: old ? old.seq + 1000 : 0, out: [], seen: {}, track: {}, box: {}, ask: {}, pick: {}, go: !!old, inbox: [], last: -1, gap: true, waits: new Set(), ended: '', table: null, bank: old ? old.bank : {}, bots: old ? !!old.bots : SET.bots, cap: old && int(old.cap, 2, 9) ? old.cap : SET.cap, mode: old ? (MODES[old.mode] ? old.mode : 'std') : SET.mode, bs: old ? '' : SET.blinds, hostAt: Date.now(), nLive: -1, tk: [], tkNo: 0, tkAt: 0, tkT: 0, nick: {}, heard: new Set(), pace: {}, crowd: '' };
  want = role; Net.busy = false; note = ''; if (role === 'guest') mark(); publish(); chan.on(receive);
  if (g.opts.mode === 'tourney') g.choose('cash');
  /* 지금 하던 것을 마무리하고 옮긴다: 다른 게임이면 일어나고, 판 도중이면 폴드하고, 쉬는 중이면 바로 */
  if (Lounge.here) Lounge.leave('holdem'); else if (g.waitNext) g.waitNext(); else if (g.seatState() !== 'locked') g.quitHand();
  draw();
}

/* ───────────── 창 ───────────── */
let box = null, el = {};
function myName() { return clean((el.name && el.name.value) || store.get(NM) || '손님'); }
const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const btn = (t, cls, f) => { const b = mk('button', cls, t); b.type = 'button'; b.onclick = f; return b; };
function build() {
  box = mk('section', 'sheet'); box.id = 'party'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '친구랑 하기');
  const hd = mk('header'), x = btn('', 'x', () => panel(false)); x.setAttribute('aria-label', '닫기'); hd.append(mk('h2', '', '친구랑 하기'), x);
  const body = mk('div', 'body'), row = mk('div', 'row'), lb = mk('label', 'lb', '내 이름'); lb.htmlFor = 'partyName';
  el.name = mk('input'); el.name.id = 'partyName'; el.name.type = 'text'; el.name.maxLength = 8; el.name.autocomplete = 'off'; el.name.placeholder = '한글·영어 8자까지'; el.name.value = store.get(NM) || '';
  el.name.onchange = () => { const why = el.name.value ? Words.name(el.name.value) : ''; if (why) { note = '닉네임: ' + why; el.name.value = ''; setTimeout(draw, 0); } el.name.value = el.name.value ? clean(el.name.value) : ''; const v = el.name.value, go = () => { store.set(NM, el.name.value); if (S) { publish(); advertise(); } if (fr()) Friends.rename(); }; if (v && fr() && Friends.claim) Friends.claim(v).then(w => { if (w && el.name.value === v) { note = '닉네임: ' + w; el.name.value = ''; draw(); note = ''; } go(); }); else go(); };
  if (window.Friends) Friends.change(() => { el.key = ''; draw(); });
  el.name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') el.name.blur(); });
  row.append(lb, el.name); el.main = mk('div'); el.msg = mk('p', 'info'); el.msg.setAttribute('role', 'status');
  body.append(row, el.main, el.msg); box.append(hd, body); document.body.appendChild(box);
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !$('gameMenu').contains(e.target)) panel(false); }, true);
}
function panel(on) { if (!box) build(); box.hidden = on === false; if (fr()) Friends.watch(on !== false); if (on !== false) { el.key = ''; el.fail = false; if (!net) connect(); draw(); } }
/* 카드를 쥐고 있으면 한 번 더 눌러야 폴드하고 옮긴다(다른 게임으로 갈 때와 같다). id = 어느 단추인가 */
let sure = '', sureT = 0;
/* 방 설정: 테이블(5·9인), 인원(사람과 봇을 합친 수), 블라인드 속도, 빈자리 봇. 방을 열 때 한 화면에서 고르고, 다음에도 그대로 */
const MODES = { std: '기본', wtb: '윈 더 버튼', s72: '7-2 게임' }, MODE_NOTE = { wtb: '이긴 사람이 다음 버튼', s72: '7-2 로 이기면 모두에게서 2BB' };
const SET = (() => { let o = null; try { o = JSON.parse(store.get('p3d.roomset') || 'null'); } catch (e) {} o = o && typeof o === 'object' ? o : {};
  const seats = o.seats === 9 ? 9 : 5; return { seats, cap: int(o.cap, 2, seats) ? o.cap : seats, blinds: ['fixed', 'deep', 'regular', 'turbo'].includes(o.blinds) ? o.blinds : 'fixed', bots: o.bots !== false, mode: MODES[o.mode] ? o.mode : 'std' }; })();
const BL = { fixed: '고정', deep: '천천히', regular: '보통', turbo: '빠르게' };
const setLine = o => (o.mode !== 'std' ? MODES[o.mode] + ' · ' : '') + o.cap + '명 · ' + o.seats + '인 테이블 · 10/20 ' + BL[o.blinds] + (o.bots ? ' · 봇 채움' : '');
function setupRows(go) {
  const seg = (name, list, cur, pick) => { el.main.appendChild(mk('h3', 'sub', name)); const r = mk('div', 'seg'); r.setAttribute('role', 'radiogroup'); r.setAttribute('aria-label', name);
    for (const [v, t] of list) { const b = btn(t, '', () => { pick(v); if (SET.cap > SET.seats) SET.cap = SET.seats; store.set('p3d.roomset', JSON.stringify(SET)); el.key = ''; draw(); }); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', v === cur); r.appendChild(b); } el.main.appendChild(r); };
  seg('모드', Object.entries(MODES), SET.mode, v => { SET.mode = v; });
  seg('테이블', [[5, '5인'], [9, '9인']], SET.seats, v => { if (SET.cap === SET.seats) SET.cap = v; SET.seats = v; });
  seg('인원', Array.from({ length: SET.seats - 1 }, (_, i) => [i + 2, String(i + 2)]), SET.cap, v => { SET.cap = v; });
  seg('블라인드 10/20', Object.entries(BL), SET.blinds, v => { SET.blinds = v; });
  seg('빈자리', [[true, '봇으로 채우기'], [false, '비워 두기']], SET.bots, v => { SET.bots = v; });
  const r = mk('div', 'row'); r.append(btn('뒤로', 'btn', () => { el.setup = null; el.key = ''; draw(); }), btn('방 열기', 'btn next', () => { const f = el.setup; el.setup = null; el.key = ''; G().setOpt('seats', SET.seats); f(); })); el.main.appendChild(r);
  el.msg.textContent = MODE_NOTE[SET.mode] || setLine(SET) + ' · 시작 2,000칩';
}
const setup = f => { el.setup = f; el.key = ''; draw(); };
function move(id, f) {
  clearTimeout(sureT); if (!Lounge.here && !G().waitNext && G().atStake() && sure !== id) { sure = id; sureT = setTimeout(() => { sure = ''; draw(); }, 5000); return draw(); }
  sure = ''; if (el.name.value) store.set(NM, clean(el.name.value)); f();
}
function draw() {
  const on = !!S && !S.ended; if (document.body.classList.contains('party') !== on) { document.body.classList.toggle('party', on); awake(); }
  if (fr()) Friends.room(on && net ? net.code : '');
  if (!box || box.hidden) return;
  const rooms = lobby ? lobby.list().map(p => p.s && p.s.host).filter(h => h && /^[a-z0-9]{4,20}$/.test(h.ep) && int(h.n, 2, 9) && int(h.c, 1, 9)) : [];
  const who = S && S.role === 'host' ? guests().map(p => clean(p.s.nm)) : [], h = S && S.role === 'guest' ? hostPeer() : null, crowd = S && !S.ended && fr() ? mates().map(p => p.s.fc).join() : '';
  const key = JSON.stringify([!!el.setup, !!lobby, !!tried, el.fail, S && S.role, S && S.ended, want, S && S.bots, rooms, who, h && h.s.nm, note, Net.busy, sure, net && net.code, !!cloud(), fr() && Friends.rev, el.edit, crowd, S && !S.ended && [lobbyOf(), mates().map(p => [p.peer, p.s.nm])]]); if (key === el.key) return;
  if ((el.code && document.activeElement === el.code) || (el.fcode && document.activeElement === el.fcode)) return;      // 코드를 적는 중에는 다시 그리지 않는다(자판이 내려간다)
  el.key = key;
  el.main.textContent = '';
  if (el.setup && !S) return setupRows();
  const line = (t, s, b) => { const r = mk('div', 'row'), l = mk('span', 'lb', t); if (s) l.appendChild(mk('small', '', s)); r.appendChild(l); if (b) r.appendChild(b); el.main.appendChild(r); };
  if (S && !S.ended) {
    if (S.role === 'host') {
      line('내가 연 방', who.length ? '함께: ' + who.join(', ') : '친구 없음'); seatRows();
      if (!S.go) el.main.appendChild(btn('게임 시작', 'btn next', () => { S.go = true; wake(); publish(); draw(); }));
      if (net) codeLine(btn('보내기', 'btn', () => Cloud.share('3D Poker · 방 코드 ' + net.code + (fr() ? ' · 내 친구 코드 ' + Friends.show(Friends.code) : ''))));
      const sw = btn('', 'sw', () => { S.bots = !S.bots; draw(); }); sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', S.bots); sw.setAttribute('aria-label', '빈자리를 봇으로 채우기');
      line('빈자리를 봇으로 채우기', who.length ? '다음 판부터' : '', sw);
    } else { line(h ? clean(h.s.nm) + '의 방' : '연결하는 중', want ? '이번 판 끝나고' : ''); seatRows(); }
    /* 방을 닫으면 함께 치던 친구의 판도 끝난다: 친구가 있으면 한 번 더 묻는다 */
    el.main.appendChild(btn(S.role !== 'host' ? '방에서 나가기' : sure === 'bye' ? '한 번 더 누르면 닫힘' : '방 닫기', 'btn', () => {
      clearTimeout(sureT); if (who.length && sure !== 'bye') { sure = 'bye'; sureT = setTimeout(() => { sure = ''; draw(); }, 5000); return draw(); }
      sure = ''; Net.leave(); panel(false);
    }));
    if (net) friendRows(true);
    el.msg.textContent = sure === 'bye' ? '친구 판도 함께 끝남' : note || lobbyNote() || (Net.mode !== 'std' ? MODES[Net.mode] + ' · ' + MODE_NOTE[Net.mode] + ' · ' : '') + (S.role === 'host' ? (S.cap || P3D.seats.length) + '명 · ' : '') + '시작 2,000칩 · 차례 45초 · 내 칩은 그대로';
    return;
  }
  if (!lobby && cloud()) { onlineRows(); friendRows(false); el.msg.textContent = note || '코드를 친구에게 알려 주기'; return; }
  if (!lobby) {
    const no = () => { if (!lobby) el.msg.textContent = '연결 안 됨 · claude.ai 로그인 필요'; };
    el.msg.textContent = '연결하는 중'; clearTimeout(el.t); if (el.fail) no(); else el.t = setTimeout(no, 15000);
    return;
  }
  const app = !net && !!cloud();                            // 아이폰 앱: 온라인과 친구를 먼저, 가까이(인터넷 없이)는 그 아래
  if (app) { onlineRows(); friendRows(false); el.main.appendChild(mk('h3', 'sub', '가까이 · 인터넷 없이')); }
  for (const r of rooms) line(clean(r.nm) + '의 방', r.c + '명 · ' + r.n + '인 테이블', btn(sure === r.ep ? '폴드하고 참가' : '참가', 'btn next', () => move(r.ep, () => start('guest', r.ep))));
  if (net) codeLine(btn('나가기', 'btn', offline));
  if (!rooms.length) line(net ? '이 코드에 열린 방 없음' : app ? '가까이에 열린 방 없음' : '열린 방 없음');
  el.main.appendChild(btn(sure === 'new' ? '폴드하고 방 만들기' : app ? '가까이 방 만들기' : '방 만들기', rooms.length || app ? 'btn' : 'btn next', () => move('new', () => setup(() => start('host', rid())))));
  if (net && cloud()) friendRows(false);
  el.msg.textContent = sure ? '한 번 더 누르면 폴드' : note || (net ? '친구에게 코드 알려 주기' : app ? '멀리 있는 친구는 온라인 방 · 옆에 있으면 가까이' : Net.way === 'near' ? '가까이: 와이파이 또는 블루투스 켜기' : '친구에게 이 페이지 공유');
}
/* 방 안의 자리 그림: 위에서 본 테이블. 친구는 빈자리를 눌러 앉고(제 자리를 다시 누르면 대기), 안 누른 사람은 대기 줄에 뜬다 */
function seatRows() {
  const L = lobbyOf(); if (!L) return;
  const me = S.chan.me(), host = S.role === 'host', hp = host ? null : hostPeer(), nameOf = {}; for (const p of mates()) nameOf[p.peer] = clean(p.s.nm);
  const by = {}; for (const [k, p] of L.s) by[k] = p; const mine = host ? L.h : (L.s.find(x => x[1] === me) || [-1])[0];
  const m = mk('div', 'seatmap'); m.setAttribute('role', 'group'); m.setAttribute('aria-label', '자리'); m.append(mk('div', 'felt'), mk('span', 'dl', '딜러'));
  P3D.PLACES[L.n].forEach((pl, k) => {
    const a = pl.angle * Math.PI / 180, who = k === L.h ? (host ? '나' : hp ? clean(hp.s.nm) : '방장') : by[k] ? (by[k] === me ? '나' : nameOf[by[k]] || '친구') : '', b = mk('button'), t = mk('span', '', who || '앉기'), no = mk('small', '', String(P3D.seatNo(k, L.n)));
    b.type = 'button'; if (who && who !== '나' && who !== '방장' && who !== '친구') t.dataset.raw = '1'; b.append(t, no); b.setAttribute('aria-pressed', k === mine); b.classList.toggle('free', !who);
    b.disabled = host ? !!who || !!L.g : (!!who && k !== mine); b.style.left = (50 + Math.cos(a) * 41) + '%'; b.style.top = (50 + Math.sin(a) * 38) + '%';
    b.onclick = () => { if (host) { S.move = k; wake(); return; } try { send({ t: 'c', k: k === mine ? -1 : k }); } catch (e) {} };
    m.appendChild(b);
  });
  el.main.appendChild(m);
  const wait = mates().filter(p => p.s.r === 'g' && !L.s.some(x => x[1] === p.peer)).map(p => p.peer === me ? '나' : clean(p.s.nm));
  if (wait.length) { const r = mk('div', 'row'), l = mk('span', 'lb', '대기'), v = mk('small', '', wait.join(', ')); v.dataset.raw = '1'; l.appendChild(v); r.appendChild(l); el.main.appendChild(r); }
}
function lobbyNote() {
  const L = S && !S.ended ? lobbyOf() : null; if (!L) return '';
  if (S.role === 'host') return L.g ? '' : '친구가 자리를 고르면 게임 시작';
  const sat = L.s.some(x => x[1] === S.chan.me()); return !sat ? '자리를 눌러 앉기 · 안 누르면 대기' : L.g ? '' : '방장이 시작하면 게임 시작';
}
/* 친구: 온 초대 → 친구 목록(접속 · 방 · 초대/참가) → 나를 추가한 사람 · 같이 친 사람 → 내 코드와 코드로 추가. inRoom = 내가 온라인 방에 있다 */
function friendRows(inRoom) {
  const F = fr(); if (!F) return;
  const row = (t, s, b, cls) => { const r = mk('div', 'row' + (cls ? ' ' + cls : '')), l = mk('span', 'lb', t); if (s) l.appendChild(mk('small', '', s)); r.appendChild(l); if (b) r.appendChild(b); el.main.appendChild(r); return r; };
  const hostNew = async c => { if (await online(Cloud.newCode())) { await start('host', rid()); draw(); F.invite(c); } };
  if (!inRoom) for (const i of F.invites) row(i.n + '의 초대', '', btn(sure === 'v' + i.rc ? '폴드하고 참가' : '참가', 'btn next', () => move('v' + i.rc, () => joinCode(i.rc))), 'fr');
  const l = F.list, here = new Set(inRoom ? mates().map(p => p.s.fc) : []);      // 지금 같은 방에 있는 친구
  if (l.length) el.main.appendChild(mk('h3', 'sub', '친구'));
  for (const f of l) {
    let b = null;
    if (el.edit) b = btn('삭제', 'btn', () => F.remove(f.c));
    else if (inRoom) b = here.has(f.c) || f.rc === net.code ? null : f.on ? btn(f.sent ? '초대함' : '초대', 'btn', () => F.invite(f.c)) : null;
    else if (f.rc) b = btn(sure === 'j' + f.c ? '폴드하고 참가' : '참가', 'btn next', () => move('j' + f.c, () => joinCode(f.rc)));
    else if (f.on) b = btn(sure === 'i' + f.c ? '폴드하고 초대' : '초대', 'btn', () => move('i' + f.c, () => setup(() => hostNew(f.c))));
    row(f.n, inRoom && (here.has(f.c) || f.rc === net.code) ? '같은 방' : f.rc ? '방에 있음' : f.on ? '접속 중' : '꺼짐', b, 'fr' + (f.on ? ' on' : ''));
  }
  for (const a of F.asks) row(a.n, '나를 친구로 추가함', btn('추가', 'btn', () => F.add(a.c, a.n)), 'fr');
  for (const a of F.recent) row(a.n, '같이 친 사람', btn('친구 추가', 'btn', () => F.add(a.c, a.n)), 'fr');
  if (inRoom && !el.more) { el.main.appendChild(btn('친구 추가 · 내 코드', 'btn', () => { el.more = true; el.key = ''; draw(); })); return; }
  el.main.appendChild(mk('h3', 'sub', '친구 추가'));
  row('내 코드 ', '', btn('보내기', 'btn', () => Cloud.share('3D Poker · 내 친구 코드 ' + F.show(F.code))), 'code fc').firstChild.appendChild(mk('b', '', F.show(F.code)));
  if (!el.fcode) {
    el.fcode = mk('input', 'code'); el.fcode.type = 'text'; el.fcode.maxLength = 40; el.fcode.autocomplete = 'off'; el.fcode.autocapitalize = 'off'; el.fcode.spellcheck = false; el.fcode.placeholder = '닉네임 또는 친구 코드'; el.fcode.setAttribute('aria-label', '닉네임 또는 친구 코드');
    el.fcode.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') el.fcode.blur(); });
  }
  const r = mk('div', 'row'); r.append(el.fcode, btn('친구 추가', 'btn', async () => { const t = el.fcode.value.trim(); let c = t ? await F.find(t) : '', nm = c ? t : ''; if (!c) c = F.parse(t); if (!c && t) { note = '그런 닉네임 없음'; el.key = ''; draw(); note = ''; return; } const why = F.add(c, nm || undefined); note = why || '친구 추가됨'; if (!why) el.fcode.value = ''; el.key = ''; draw(); note = ''; }));
  el.main.appendChild(r);
  if (l.length) el.main.appendChild(btn(el.edit ? '관리 끝' : '친구 관리', 'btn', () => { el.edit = !el.edit; el.key = ''; draw(); }));
}
/* 온라인: 지금 코드 한 줄, 그리고 아직 온라인이 아닐 때의 '코드로 참가 · 온라인 방 만들기' */
function codeLine(b) { const r = mk('div', 'row code'), l = mk('span', 'lb', '온라인 코드 '); l.appendChild(mk('b', '', net.code)); r.appendChild(l); if (b) r.appendChild(b); el.main.appendChild(r); }
function onlineRows() {
  if (!el.code) {
    el.code = mk('input', 'code'); el.code.type = 'text'; el.code.inputMode = 'numeric'; el.code.maxLength = 8; el.code.autocomplete = 'off'; el.code.placeholder = '코드 8자리'; el.code.setAttribute('aria-label', '온라인 코드');
    el.code.oninput = () => { el.code.value = el.code.value.replace(/\D/g, '').slice(0, 8); };
    el.code.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') el.code.blur(); });
  }
  const r = mk('div', 'row'); r.append(el.code, btn(sure === 'code' ? '폴드하고 참가' : '코드로 참가', 'btn', () => { const c = el.code.value; if (!/^\d{6,8}$/.test(c)) { note = '코드 8자리'; el.key = ''; return draw(); } move('code', () => joinCode(c)); }));
  el.main.appendChild(btn(sure === 'onew' ? '폴드하고 방 만들기' : '온라인 방 만들기', 'btn next', () => move('onew', () => setup(async () => { if (await online(Cloud.newCode())) start('host', rid()); }))));
  el.main.appendChild(r);
}
})();
