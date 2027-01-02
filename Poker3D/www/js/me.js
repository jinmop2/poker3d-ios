/* me.js — 내 캐릭터: 얼굴 하나를 고르고 살결·머리색·옷 색을 바꾼다. 친구 방에서 서로에게 이 모습으로 보인다.  전역: Me
 *   Me.code()        '얼굴 살결 머리색 옷' 네 자리 숫자(예 '3120'). 안 골랐으면 ''      Me.ok(글)  받은 코드가 맞는 꼴인가
 *   Me.cast(code)    Avatar 가 아는 이름(그 얼굴 + 색)                                   Me.self()  내 손·소매에 쓸 look 조각
 *   Me.set(code)     저장. 폰 앱 '캐릭터'가 부른다 */
const Me = (() => {
'use strict';
const KEY = 'p3d.me', T = THREE;
const SKIN = [null, [1.13, 1.11, 1.09], [0.9, 0.83, 0.77], [0.74, 0.65, 0.58]];
const HAIR = [null, [1, 1, 1], [2.4, 1.6, 1.15], [4.6, 2.9, 1.8], [7.6, 5.7, 3.3], [3.7, 3.7, 4.0], [5.2, 1.6, 1.4]];
const CLOTH = [null, [0.035, 0.035, 0.045, 1], [0.06, 0.12, 0.26, 1.2], [0.30, 0.17, 0.08, 1], [0.30, 0.05, 0.08, 1.2], [0.07, 0.22, 0.14, 1.2], [0.28, 0.21, 0.34, 1.5], [0.55, 0.52, 0.47, 1]];
const SUIT = [0, 0x1b1b1f, 0x27405f, 0x5a4632, 0x6b2230, 0x2f4a3c, 0x5c4a66, 0x8f8a80];
const DOT = { skin: ['', '#f3d3b8', '#c99670', '#9a6a4a'], hair: ['', '#17120f', '#3a2618', '#6b4428', '#c9a566', '#8d8d96', '#7a2a24'], cloth: ['', '#1b1b1f', '#27405f', '#5a4632', '#6b2230', '#2f4a3c', '#5c4a66', '#8f8a80'] };
const ok = c => typeof c === 'string' && /^[1-8][0-3][0-6][0-7]$/.test(c);
let mine = ''; try { const v = localStorage.getItem(KEY); if (ok(v)) mine = v; } catch (e) { /* 저장을 못 쓰는 곳 */ }
const faces = () => (window.Actors && Actors.CAST || []).slice(1, 9);
function cast(code) {
  if (!ok(code)) return ''; const c = faces()[+code[0] - 1]; if (!c || !window.Avatar) return '';
  const k = code.slice(1); if (k === '000') return c.look.cast;
  Avatar.tint(k, { skin: SKIN[+k[0]], hair: HAIR[+k[1]], cloth: CLOTH[+k[2]] }); return c.look.cast + '~' + k;
}
function self() {
  if (!mine) return null; const c = faces()[+mine[0] - 1]; if (!c) return null;
  const m = SKIN[+mine[1]], col = new T.Color(c.look.skin); if (m) col.setRGB(Math.min(1, col.r * Math.pow(m[0], 0.45)), Math.min(1, col.g * Math.pow(m[1], 0.45)), Math.min(1, col.b * Math.pow(m[2], 0.45)));
  return { suit: SUIT[+mine[3]] || c.look.suit, skin: col.getHex() };
}
function set(code) { if (!ok(code) || code === mine) return; mine = code; try { localStorage.setItem(KEY, code); } catch (e) { /* 이번 접속 동안만 */ } if (window.Cloud && Cloud.on && Cloud.push) Cloud.push(); }

/* ── 폰 앱: 위에 지금 모습, 아래에 고르는 줄 ── */
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
let shot = null;
function stage(cv) {
  const { renderer, scene: world } = P3D, W = 300, H = 330, rt = new T.WebGLRenderTarget(W, H), sc = new T.Scene(), cam = new T.PerspectiveCamera(20, W / H, 0.1, 10), px = new Uint8Array(W * H * 4), g2 = cv.getContext('2d'), img = g2.createImageData(W, H);
  rt.texture.encoding = T.sRGBEncoding; cv.width = W; cv.height = H;
  const key = new T.DirectionalLight(0xfff1df, 1.25), rim = new T.DirectionalLight(0xbfd0ff, 0.5); sc.add(new T.HemisphereLight(0xf3e9dc, 0x5a463a, 0.8), key, key.target, rim, rim.target);
  let fig = null, code = '', timer = 0, t = 0;
  const drop = () => { if (fig) { sc.remove(fig.group); fig.dispose(); fig = null; } };
  const draw = () => {
    if (!fig) return; t += 100; fig.update(100, performance.now()); fig.group.updateMatrixWorld(true);
    const h = fig.headPos(), f = new T.Vector3(Math.sin(fig.group.rotation.y), 0, Math.cos(fig.group.rotation.y));
    cam.position.copy(h).addScaledVector(f, 1.55).add(new T.Vector3(0, 0.02, 0)); cam.lookAt(h.x, h.y - 0.085, h.z);
    key.position.copy(cam.position).add(new T.Vector3(f.z * 0.7, 0.9, -f.x * 0.7)); key.target.position.copy(h); rim.position.copy(h).addScaledVector(f, -1).add(new T.Vector3(-f.z, 0.6, f.x)); rim.target.position.copy(h);
    const was = renderer.getRenderTarget(), col = renderer.getClearColor(new T.Color()), al = renderer.getClearAlpha();
    renderer.setRenderTarget(rt); renderer.setClearColor(0x1d1a17, 1); renderer.clear(); renderer.render(sc, cam); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); renderer.setRenderTarget(was); renderer.setClearColor(col, al);
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    g2.putImageData(img, 0, 0);
  };
  return shot = {
    show(c) {
      if (c === code) return; code = c; drop(); const f = faces()[+c[0] - 1], s = P3D.seats[1]; if (!f || !s) return;
      fig = People.create({ role: 'opponent', seat: 1, position: s.body, facing: s.heading + Math.PI, look: Object.assign({}, f.look, { cast: cast(c) }) });
      world.remove(fig.group); sc.add(fig.group); for (let i = 0; i < 20; i++) fig.update(16, performance.now()); draw();
    },
    start() { timer = setInterval(draw, 100); }, stop() { clearInterval(timer); drop(); rt.dispose(); shot = null; },
  };
}
function app() {
  if (!window.Phone) return;
  Phone.css(`.mych{display:flex;flex-direction:column;height:100%;min-height:0}.mych canvas{display:block;width:150px;height:165px;margin:10px auto 4px;border-radius:14px;background:#1d1a17;flex:none}
.mych .opts{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:2px 16px 16px}.mych h4{margin:12px 0 7px;font-size:12.5px;font-weight:600;color:var(--ph-sub)}
.mych .pk{display:flex;flex-wrap:wrap;gap:8px}.mych .pk button{min-width:44px;height:40px;padding:0 10px;border-radius:12px;border:1px solid var(--ph-line);background:var(--ph-card);color:var(--ph-ink);font:inherit;font-size:13.5px}
.mych .pk button.dot{width:40px;min-width:40px;padding:0;border-radius:50%}.mych .pk button i{display:block;width:22px;height:22px;margin:auto;border-radius:50%;border:1px solid rgba(255,255,255,.25)}
.mych .pk button[aria-pressed=true]{border-color:var(--ph-accent);box-shadow:0 0 0 2px var(--ph-accent) inset}`);
  Phone.add({
    id: 'me', name: '캐릭터', tint: '#9a5a48', order: 15,
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.6-3.8 3.4-6 7-6s6.4 2.2 7 6"/></svg>',
    open(el) {
      const w = mk('div', 'mych'), cv = mk('canvas'), opts = mk('div', 'opts'); w.append(cv, opts); el.append(w);
      const st = stage(cv); let cur = (mine || '1000').split('').map(Number);
      const rows = [];
      const pick = (i, v) => { cur[i] = v; const c = cur.join(''); set(c); st.show(c); for (const r of rows) r(); };
      const line = (title, i, n, label) => {
        opts.append(mk('h4', '', title)); const row = mk("div", "pk"), bs = []; opts.append(row);
        for (let v = i ? 0 : 1; v < n; v++) { const b = mk('button'); b.type = 'button'; label(b, v); b.onclick = () => pick(i, v); row.append(b); bs.push([b, v]); }
        rows.push(() => { for (const [b, v] of bs) b.setAttribute('aria-pressed', String(cur[i] === v)); });
      };
      const dot = k => (b, v) => { if (!v) { b.textContent = '원래'; return; } b.className = 'dot'; const d = mk('i'); d.style.background = DOT[k][v]; b.append(d); b.setAttribute('aria-label', String(v)); };
      line('얼굴', 0, 9, (b, v) => { b.textContent = String(v); });
      line('살결', 1, SKIN.length, dot('skin')); line('머리색', 2, HAIR.length, dot('hair')); line('옷', 3, CLOTH.length, dot('cloth'));
      for (const r of rows) r(); st.show(cur.join('')); st.start();
    },
    close() { if (shot) shot.stop(); },
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', app); else setTimeout(app, 0);
return { code: () => mine, ok, cast, self, set };
})();
window.Me = Me;
