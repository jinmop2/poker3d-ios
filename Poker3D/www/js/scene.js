/* scene.js — 방, 테이블, 조명, 최종 화면(후처리)과 렌더 품질.  전역: Scene3D
 *
 *   Scene3D.build()                  장면을 만든다 (한 번). P3D.render 를 후처리 파이프라인으로 바꿔 끼우고 View.onResize 를 차지한다
 *   Scene3D.update(dt, now)          매 프레임 (main.js 가 P3D.onFrame 에 등록해 부른다) — 프레임 시간 측정, 초점 전환, 불꽃·그레인
 *   Scene3D.seats(n)                 인원이 바뀌었다: 품질 자동 조절을 처음부터 다시 잰다
 *   Scene3D.setQuality(q)            'high' | 'medium' | 'low' 로 고정, 'auto' 면 자동 조절로 복귀(기본). 돌려주는 값은 적용된 이름
 *   Scene3D.setFocus(distance|null)  피사계 심도. distance(m) 에 초점, null 이면 끔 (카드를 쪼는 동안 가까이에 초점). 0.2 초쯤 걸려 맞는다
 *
 * 추가 API
 *   Scene3D.setFocus(d, { aperture }) aperture 0~2 (기본 1, 한 번 주면 유지): 배경 흐림의 세기. 초점 거리의 ±20 % 안은 항상 또렷하다
 *   Scene3D.quality                  읽기용 { name, level(0 최고 ~ 5), auto, post, dof, bloom, shadow, pixelRatio, fps(최근 측정) }
 *   Scene3D.look                     후처리 세기 { bloom, vignette, grain, aberration } — 기본 1(aberration 은 0 이고 실행 중에는 못 켠다), 값을 바꾸면 바로 반영(0 = 끔)
 *   Scene3D.lights                   { key(펜던트 스포트, 유일하게 그림자를 만든다), hemi, fill, bar, fire } — 연출용 참조
 *   Scene3D.cupHolders               컵홀더 중심 Vector3[] (테이블 윗면, 반지름 약 4.8 cm). 칩·카드를 새 자리에 놓을 때 피할 곳
 *   Scene3D.info()                   { calls, triangles, textures, geometries, programs, texMB, targetMB, ownTexMB, buildMs } 최근 프레임 통계
 *   Scene3D.dispose()                만든 자원 해제, P3D.render 원상 복구
 *   주소에 ?q=high|medium|low|auto 를 붙이면 그 품질로 시작(스크린샷·시험용). 소프트웨어 렌더러는 자동으로 low 에서 시작한다
 *
 * 품질 단계(자동 조절은 위에서 아래로만 내려간다. 프레임 시간의 중앙값이 45 fps 아래면 한 칸씩):
 *   0 high   후처리(4× MSAA 타깃) + 블룸 + 피사계 심도, 그림자 2048, 픽셀 비율 ≤ 2
 *   1 medium 심도 끔, 픽셀 비율 ≤ 1.5        2  후처리·블룸 끔(일반 렌더 + 비네트·그레인)        3  그림자 1024
 *   4 low    픽셀 비율 ≤ 1                   5  픽셀 비율 0.75
 *   픽셀 비율까지 내려도 그대로면(30 Hz 로 묶인 화면) 처음 단계로 되돌리고 멈춘다.
 *
 * 렌더 규약(모든 모듈 공통): sRGB 출력, ACES 톤 매핑(노출 1.3), 기존(비물리) 조명 단위, scene.environment = 방을 구운 PMREM.
 *   다른 모듈은 renderer.toneMapping / outputEncoding / 그림자 설정을 건드리지 말 것. 조명은 이 파일만 더한다.
 *   후처리 경로도 장면을 화면과 똑같은 톤 매핑·인코딩으로(8 비트 MSAA 타깃에) 그린 뒤 화면 공간에서 다듬는다. 그래서 어떤 재질이든
 *   (반투명·가산 합성 포함) 두 경로에서 같은 색이 나오고, Scene3D.look 을 모두 0 으로 두면 일반 렌더와 같은 그림이다.
 *   블룸과 초점 밖 빛망울은 "광원 표시"가 있는 화소에서만 생긴다: 불투명 재질이 알파를 1 보다 낮게 쓰면 그만큼 빛나는 것으로
 *   친다(0 = 가장 밝은 광원). 표준 재질은 알파 1 을 쓰므로 해당 없음 — 지금은 이 파일의 전구·갓·불꽃만 표시한다.
 *   그림자: 펜던트 스포트 하나만 만든다. 그림자 지도는 테이블과 그 둘레(테이블 높이에서 반경 ≈1.45 m, 바닥 ≈2.3 m)만 덮는다.
 *   그림자를 드리울 물체는 닫힌 메시(뒷면이 있는 상자·원기둥)로 만들면 bias 없이 접지 그림자가 붙는다. 한 겹짜리 평면은
 *   material.shadowSide = THREE.DoubleSide 를 줄 것.
 *   환경맵은 장면을 만들 때 한 번만 굽는다(테이블 위 30 cm 지점에서 본 방. 사람·카드·칩은 들어 있지 않다).
 *
 * 테이블 치수와 좌석·스팟 좌표는 core.js(P3D) 가 정한다. 여기서는 그 좌표에 맞춰 모양만 만든다.
 *   타원 가장자리에서 안쪽으로 잰 거리 d 로: 가죽 레일 d = -9 … +7 cm(꼭대기는 펠트 위 6 cm — People.config 의 railOut·railIn·
 *   railTop 과 같은 값), 나무 레이스트랙 +7 … +17.8 cm(펠트와 같은 높이), 그 안쪽이 펠트. 칩 트레이는 P3D.spots.tray 를 중심으로
 *   35 × 10.4 cm, 펠트 면 아래로 2.6 cm 파여 있다(테두리는 펠트와 같은 높이). 컵홀더는 내 양옆과 빈 의자 앞 네 곳.
 *   좌석 1·4 의 칩 자리(P3D.seats[i].stack)는 테이블 끝 레이스트랙 위에 걸친다(나무 위에 칩을 쌓는 것은 실제로도 흔하다).
 *
 * 구현 메모: 정적 지오메트리는 재질별로 한 메시로 합쳐(드로 콜 약 30) 올리고, 벽등·바·다른 테이블의 빛은 실제 광원이 아니라
 *   방 껍데기에는 라이트맵, 가구에는 정점 속성으로 굽는다(실제 광원은 다섯). 텍스처는 전부 캔버스에서 만든다(약 28 MB).
 */
(function () {
'use strict';
const T = THREE, { scene, camera, renderer, TOP, TA, TB, dent, seats, spots } = P3D;
const V = P3D.V, PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
const lerp = (a, b, t) => a + (b - a) * t;

/* 방 치수(m). 테이블 중심이 원점, 북쪽(-z)이 딜러 뒤 벽 */
const X0 = -5.6, X1 = 5.6, Z0 = -4.8, Z1 = 4.4, RH = 3.2, WAIN = 1.02;
const SF = 1, SC = 2, SN = 3, SS = 4, SW = 5, SE = 6;            // 라이트맵 면 번호: 바닥, 천장, 북·남·서·동 벽

const disposables = [];                                          // dispose() 에서 한꺼번에 해제
const keep = o => { disposables.push(o); return o; };

/* ───────────── 난수·노이즈 (결정적: 매번 같은 방) ───────────── */
function mulberry(seed) {
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const R = mulberry(7411);
const rnd = (a, b) => a + (b - a) * R();
/* 타일처럼 이어지는 값 노이즈. 격자 주기 px × py */
function vnoise(px, py, seed) {
  const r = mulberry(seed), g = new Float32Array(px * py);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = g[y0 * px + x0], b = g[y0 * px + x1], c = g[y1 * px + x0], d = g[y1 * px + x1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
function fbm(n, x, y, oct) { let s = 0, a = 0.5, t = 0; for (let o = 0; o < oct; o++) { s += a * n(x, y); t += a; x *= 2; y *= 2; a *= 0.5; } return s / t; }

/* ───────────── 텍스처 도우미 ───────────── */
const maxAniso = renderer.capabilities.getMaxAnisotropy();
let texBytes = 0;
function mkTex(canvas, o) {
  o = o || {};
  const t = new T.CanvasTexture(canvas);
  t.encoding = o.linear ? T.LinearEncoding : T.sRGBEncoding;
  if (o.repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  if (o.repeatS) t.wrapS = T.RepeatWrapping;
  t.anisotropy = o.aniso === undefined ? Math.min(8, maxAniso) : o.aniso;
  if (o.nomip) { t.generateMipmaps = false; t.minFilter = T.LinearFilter; }
  texBytes += canvas.width * canvas.height * 4 * (o.nomip ? 1 : 1.34);
  return keep(t);
}
function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function drawTex(w, h, draw, o) { const c = cnv(w, h); draw(c.getContext('2d'), w, h, c); return mkTex(c, o); }
function pixTex(w, h, fill, o) {
  const c = cnv(w, h), g = c.getContext('2d'), im = g.createImageData(w, h);
  fill(im.data, w, h); g.putImageData(im, 0, 0);
  return mkTex(c, o);
}
/* 높이 배열 → 접선 공간 노멀(타일). 캔버스 y 는 아래로, 텍스처 v 는 위로 */
function heightToNormal(Hh, w, h, k, d) {
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const l = Hh[y * w + (x + w - 1) % w], r = Hh[y * w + (x + 1) % w], u = Hh[((y + h - 1) % h) * w + x], dn = Hh[((y + 1) % h) * w + x];
    let nx = (l - r) * k, ny = (dn - u) * k; const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
    d[i] = (nx * inv * 0.5 + 0.5) * 255; d[i + 1] = (ny * inv * 0.5 + 0.5) * 255; d[i + 2] = (inv * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
}
const hex = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
/* sRGB 16진 색 → 선형 [r,g,b] (정점 색·조명 굽기용) */
const C = h => { const c = new T.Color(h).convertSRGBToLinear(); return [c.r, c.g, c.b]; };
const mulC = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/* ───────────── 지오메트리 도우미 ───────────── */
const _e = new T.Euler(), _q = new T.Quaternion();
function M4(x, y, z, ry, rx, rz, sx, sy, sz) {
  return new T.Matrix4().compose(V(x, y, z), _q.setFromEuler(_e.set(rx || 0, ry || 0, rz || 0, 'YXZ')), V(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy, sz === undefined ? (sx === undefined ? 1 : sx) : sz));
}
/* 면마다 실제 치수(m)에 비례하는 UV 를 가진 상자. 결(u)은 면의 긴 변을 따른다 */
function box(w, h, d, x, y, z, ry, rx, rz) {
  const g = new T.BoxGeometry(w, h, d), p = g.attributes.position, uv = g.attributes.uv, ax = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]], dim = [w, h, d];
  for (let f = 0; f < 6; f++) {
    let a = ax[f][0], b = ax[f][1]; if (dim[b] > dim[a]) { const t = a; a = b; b = t; }
    for (let k = f * 4; k < f * 4 + 4; k++) uv.setXY(k, p.array[k * 3 + a], p.array[k * 3 + b]);
  }
  if (x !== undefined) g.applyMatrix4(M4(x, y, z, ry, rx, rz));
  return g;
}
function cyl(rt, rb, h, seg, x, y, z, open, rx, rz, ry) {
  const g = new T.CylinderGeometry(rt, rb, h, seg || 16, 1, !!open);
  g.applyMatrix4(M4(x || 0, y || 0, z || 0, ry, rx, rz));
  return g;
}
function lathe(pts, seg, x, y, z, sx, sz) {
  const g = new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), seg || 24);
  g.applyMatrix4(M4(x || 0, y || 0, z || 0, 0, 0, 0, sx || 1, 1, sz || sx || 1));
  return g;
}
/* 단면 점마다 색을 준 회전체(갓 안쪽처럼 위아래로 밝기가 달라지는 빛나는 면). cols[j] = [r,g,b] */
function latheC(pts, cols, seg, x, y, z) {
  const g = lathe(pts, seg, x, y, z), n = pts.length, c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < g.attributes.position.count; i++) { const k = cols[i % n]; c[i * 3] = k[0]; c[i * 3 + 1] = k[1]; c[i * 3 + 2] = k[2]; }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}
function sphere(r, x, y, z, ws, hs, sx, sy, sz) {
  const g = new T.SphereGeometry(r, ws || 14, hs || 10);
  g.applyMatrix4(M4(x, y, z, 0, 0, 0, sx || 1, sy || sx || 1, sz || sx || 1));
  return g;
}
/* 면 뒤집기(안쪽이 보이는 원통 등) */
function flip(g) {
  const n = g.attributes.normal, ix = g.index;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  if (ix) for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, a); }
  return g;
}
function xform(g, m) { g.applyMatrix4(m); return g; }
/* 원점 o 에서 u, v 축으로 펼친 사각형(법선 = u × v). nu × nv 로 나눈다. UV = (거리 × su, 거리 × sv) */
function planeGeo(o, u, v, lu, lv, su, sv, nu, nv, u0, v0) {
  nu = nu || 1; nv = nv || 1; u0 = u0 || 0; v0 = v0 || 0;
  const pos = [], nor = [], uv = [], idx = [], n = new T.Vector3(u[0], u[1], u[2]).cross(new T.Vector3(v[0], v[1], v[2])).normalize();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const a = i / nu * lu, b = j / nv * lv;
    pos.push(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b);
    nor.push(n.x, n.y, n.z); uv.push((u0 + a) * su, (v0 + b) * sv);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); return g;
}
/* 타원(반지름 ax-d, bz-d)을 따라 단면 prof=[[d(안쪽으로 들어간 거리), y], …] 를 돌려 만든 띠. u = 둘레, v = 단면 길이 */
function loft(prof, segs, uRep, ax, bz) {
  ax = ax === undefined ? TA : ax; bz = bz === undefined ? TB : bz;
  const np = prof.length, pos = [], nor = [], uv = [], idx = [], L = [0], cut = ax === TA && bz === TB;      // cut: 우리 테이블 모양이면 딜러 자리를 판다
  for (let k = 1; k < np; k++) L[k] = L[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]);
  for (let i = 0; i <= segs; i++) {
    const th = i / segs * TAU, c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < np; k++) {
      const d = prof[k][0], k0 = Math.max(0, k - 1), k1 = Math.min(np - 1, k + 1), dd = prof[k1][0] - prof[k0][0], dy = prof[k1][1] - prof[k0][1];
      const px = (ax - d) * c, pz = (bz - d) * s, w = cut ? clamp((0.172 - d) / 0.1035, 0, 1) : 0, push = w ? w * dent(px, pz) : 0;
      pos.push(px, prof[k][1], pz + push);
      let nx = -(bz - d) * c * dy, ny = -dd * ((bz - d) * c * c + (ax - d) * s * s), nz = -(ax - d) * s * dy;
      if (push) nx -= nz * w * (dent(px + 0.002, pz) - dent(px - 0.002, pz)) / 0.004;
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      nor.push(nx * inv, ny * inv, nz * inv); uv.push(i / segs * uRep, L[k] / L[np - 1]);
    }
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < np - 1; k++) { const a = i * np + k, b = a + np, c2 = a + 1, d2 = b + 1; idx.push(a, b, c2, b, d2, c2); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); return g;
}

/* ───────────── 배치: 재질 하나에 정적 지오메트리를 모두 합친다(드로 콜 절약) ───────────── */
function Batch() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.s = []; this.count = 0; }
Batch.prototype.add = function (g, col, surf) {
  const Pa = g.attributes.position, Na = g.attributes.normal, Ua = g.attributes.uv, Ca = g.attributes.color, Ia = g.index, b = this.count;
  const r = col ? col[0] : 1, gr = col ? col[1] : 1, bl = col ? col[2] : 1;
  for (let k = 0; k < Pa.count; k++) {
    this.p.push(Pa.getX(k), Pa.getY(k), Pa.getZ(k));
    this.n.push(Na.getX(k), Na.getY(k), Na.getZ(k));
    if (Ua) this.u.push(Ua.getX(k), Ua.getY(k)); else this.u.push(0, 0);
    if (Ca) this.c.push(r * Ca.getX(k), gr * Ca.getY(k), bl * Ca.getZ(k)); else this.c.push(r, gr, bl);
    this.s.push(surf || 0);
  }
  if (Ia) for (let k = 0; k < Ia.count; k++) this.i.push(b + Ia.getX(k)); else for (let k = 0; k < Pa.count; k++) this.i.push(b + k);
  this.count += Pa.count; g.dispose();
  return this;
};
const batches = {};
const bat = name => batches[name] || (batches[name] = new Batch());
const put = (name, g, col, surf) => bat(name).add(g, col, surf);
/* m 으로 옮긴 뒤 넣기 */
const putM = (name, g, m, col, surf) => bat(name).add(g.applyMatrix4(m), col, surf);

/* ───────────── 절차적 텍스처 (전부 캔버스에서 생성) ───────────── */
const TX = {};

/* 나뭇결 캔버스. 결은 u(가로) 방향. vertical 이면 세로결 */
function woodCanvas(w, h, dark, light, seed, o) {
  o = o || {};
  const nA = vnoise(4, 8, seed), nF = vnoise(8, 128, seed + 1), nB = vnoise(2, 16, seed + 2), rings = o.rings || 6, c = cnv(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 4) {
    const u = (o.vertical ? y / h : x / w), v = (o.vertical ? x / w : y / h);
    const band = fbm(nA, u * 4, v * 8, 3), fine = fbm(nF, u * 8, v * 128, 2), wave = fbm(nB, u * 2, v * 16, 2);
    let t = v * rings + (band - 0.5) * 1.5; t -= Math.floor(t);
    const line = Math.pow(1 - Math.abs(2 * t - 1), 7);
    const tone = clamp(0.52 + (band - 0.5) * 0.9 + (wave - 0.5) * 0.5 - line * 0.38 + (fine - 0.5) * 0.55, 0, 1);
    d[k] = dark[0] + (light[0] - dark[0]) * tone; d[k + 1] = dark[1] + (light[1] - dark[1]) * tone; d[k + 2] = dark[2] + (light[2] - dark[2]) * tone; d[k + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}

/* 가죽 낟알 높이(타일). 셀 노이즈 F2-F1 → 자잘한 주름으로 나뉜 돌기 */
function pebbleHeight(w, h, G, seed) {
  const r = mulberry(seed), px = new Float32Array(G * G), py = new Float32Array(G * G), Hh = new Float32Array(w * h), cs = w / G;
  for (let i = 0; i < G * G; i++) { px[i] = r(); py[i] = r(); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = x / cs, gy = y / (h / G), cx = Math.floor(gx), cy = Math.floor(gy);
    let f1 = 9, f2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const ix = ((cx + i) % G + G) % G, iy = ((cy + j) % G + G) % G, dx = cx + i + px[iy * G + ix] - gx, dy = cy + j + py[iy * G + ix] - gy, dd = dx * dx + dy * dy;
      if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
    }
    Hh[y * w + x] = Math.sqrt(clamp((Math.sqrt(f2) - Math.sqrt(f1)) * 1.7, 0, 1));
  }
  return Hh;
}

function makeTextures() {
  /* ── 스피드 클로스 직조: 8 mm 마름모 안에서 능직 방향이 번갈아 바뀐다. 512 px = 6.4 cm ── */
  {
    const W = 512, Hh = new Float32Array(W * W), det = new Uint8ClampedArray(W * W), nz = mulberry(91);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const a = (x + y) / 64, b = (x - y) / 64, fa = a - Math.floor(a), fb = b - Math.floor(b);
      const k = (Math.floor(a) + Math.floor(b)) & 1, edge = Math.min(fa, 1 - fa, fb, 1 - fb) * 64;
      const t = k ? x + y : x - y, tp = k ? x - y : x + y;
      let hh = 0.5 + 0.5 * Math.sin(t * TAU / 4); hh *= 0.72 + 0.28 * Math.sin(tp * TAU / 8);
      const border = 1 - smooth(0.5, 2.5, edge);
      hh = hh * (1 - border * 0.7) + (nz() - 0.5) * 0.25;
      Hh[y * W + x] = hh;
      det[y * W + x] = clamp((0.78 + 0.1 * hh + (k ? 0.012 : -0.012) - border * 0.05 + (nz() - 0.5) * 0.05), 0, 1) * 255;
    }
    TX.weave = pixTex(W, W, d => { for (let i = 0, k = 0; i < W * W; i++, k += 4) { d[k] = d[k + 1] = d[k + 2] = det[i]; d[k + 3] = 255; } }, { repeat: true, linear: true });
    TX.weaveN = pixTex(W, W, d => heightToNormal(Hh, W, W, 1.1, d), { repeat: true, linear: true });
  }

  /* ── 펠트 인쇄: 바탕색, 닳은 자국, 베팅 라인, 가운데 문양. 캔버스 아래쪽이 내 자리(+z) ── */
  TX.felt = drawTex(2048, 1024, (g, w, h) => {
    const sx = w / (2 * TA), sy = h / (2 * TB), r = mulberry(303);
    g.fillStyle = '#1b6b47'; g.fillRect(0, 0, w, h);
    g.setTransform(sx, 0, 0, sy, w / 2, h / 2);                      // 이제 단위는 m, 원점은 테이블 중심
    const blob = (x, z, rx, rz, col, a) => {
      g.save(); g.translate(x, z); g.scale(rx, rz);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, col.replace('A', a)); gr.addColorStop(1, col.replace('A', 0));
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore();
    };
    for (let i = 0; i < 260; i++) blob((r() - 0.5) * 2.8, (r() - 0.5) * 1.7, 0.05 + r() * 0.22, 0.05 + r() * 0.18, r() < 0.5 ? 'rgba(255,255,230,A)' : 'rgba(0,12,8,A)', 0.012 + r() * 0.03);
    /* 손과 카드가 오가는 자리는 보풀이 눌려 살짝 밝고 매끈하다 */
    for (const s of seats) { blob(s.cards.x, s.cards.z, 0.22, 0.16, 'rgba(225,240,215,A)', 0.07); blob(s.bet.x, s.bet.z, 0.14, 0.11, 'rgba(225,240,215,A)', 0.04); }
    blob(spots.pot.x, spots.pot.z - 0.06, 0.42, 0.14, 'rgba(225,240,215,A)', 0.06); blob(0, spots.board(2).z, 0.3, 0.09, 'rgba(225,240,215,A)', 0.05);
    g.lineCap = 'round';
    for (let i = 0; i < 170; i++) {                                   // 칩·카드가 쓸고 간 가는 결
      const x = (r() - 0.5) * 2.4, z = (r() - 0.5) * 1.3, a = Math.atan2(z, x) + (r() - 0.5) * 1.2, l = 0.03 + r() * 0.12;
      g.strokeStyle = 'rgba(235,245,225,' + (0.015 + r() * 0.03) + ')'; g.lineWidth = 0.002 + r() * 0.006;
      g.beginPath(); g.moveTo(x, z); g.lineTo(x + Math.cos(a) * l, z + Math.sin(a) * l); g.stroke();
    }
    /* 가장자리(레이스트랙 턱 밑)는 때가 타서 어둡다 */
    for (let k = 0; k < 7; k++) { g.strokeStyle = 'rgba(0,14,9,' + (0.085 - k * 0.011) + ')'; g.lineWidth = 0.012; g.beginPath(); g.ellipse(0, 0, TA - TRACK_IN - 0.002 - k * 0.011, TB - TRACK_IN - 0.002 - k * 0.011, 0, 0, TAU); g.stroke(); }
    /* 베팅 라인: 홀 카드 자리와 베팅 자리 사이(가장자리에서 BET_LINE m 안쪽)를 지난다 */
    g.strokeStyle = 'rgba(238,231,208,0.5)'; g.lineWidth = 0.004; g.beginPath(); g.ellipse(0, 0, TA - BET_LINE, TB - BET_LINE, 0, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(238,231,208,0.18)'; g.lineWidth = 0.0015; g.beginPath(); g.ellipse(0, 0, TA - BET_LINE - 0.008, TB - BET_LINE - 0.008, 0, 0, TAU); g.stroke();
    /* 가운데 문양: 마름모 안의 스페이드와 양옆 장식선 (펠트보다 조금 밝은 금빛, 인쇄가 살짝 바랜 느낌) */
    g.save(); g.translate(0, ORN_Z); g.scale(ORN_S, ORN_S);
    const ink = a => 'rgba(226,208,150,' + a + ')';
    const rh = (rx, rz) => { g.beginPath(); g.moveTo(0, -rz); g.lineTo(rx, 0); g.lineTo(0, rz); g.lineTo(-rx, 0); g.closePath(); };
    g.lineJoin = 'miter'; g.strokeStyle = ink(0.42); g.lineWidth = 0.0026; rh(0.066, 0.074); g.stroke();
    g.strokeStyle = ink(0.26); g.lineWidth = 0.0012; rh(0.056, 0.063); g.stroke();
    g.save(); g.scale(0.066, 0.066); g.translate(0, -0.03);
    g.beginPath(); g.moveTo(0, -0.5); g.bezierCurveTo(0.08, -0.3, 0.45, -0.05, 0.45, 0.15); g.bezierCurveTo(0.45, 0.36, 0.2, 0.42, 0.05, 0.25);
    g.quadraticCurveTo(0.08, 0.42, 0.18, 0.5); g.lineTo(-0.18, 0.5); g.quadraticCurveTo(-0.08, 0.42, -0.05, 0.25);
    g.bezierCurveTo(-0.2, 0.42, -0.45, 0.36, -0.45, 0.15); g.bezierCurveTo(-0.45, -0.05, -0.08, -0.3, 0, -0.5); g.closePath();
    g.fillStyle = ink(0.3); g.fill(); g.strokeStyle = ink(0.5); g.lineWidth = 0.03; g.stroke(); g.restore();
    for (const sgn of [-1, 1]) {
      g.strokeStyle = ink(0.4); g.lineWidth = 0.002;
      g.beginPath(); g.moveTo(sgn * 0.082, 0); g.lineTo(sgn * 0.135, 0); g.moveTo(sgn * 0.165, 0); g.lineTo(sgn * 0.235, 0); g.stroke();
      g.lineWidth = 0.0011; g.strokeStyle = ink(0.28);
      g.beginPath(); g.moveTo(sgn * 0.09, -0.009); g.lineTo(sgn * 0.125, -0.009); g.moveTo(sgn * 0.09, 0.009); g.lineTo(sgn * 0.125, 0.009); g.stroke();
      g.save(); g.translate(sgn * 0.15, 0); g.fillStyle = ink(0.42); rh(0.011, 0.012); g.fill(); g.restore();
      g.save(); g.translate(sgn * 0.243, 0); g.fillStyle = ink(0.4); rh(0.005, 0.0055); g.fill(); g.restore();
    }
    g.restore();
    /* 인쇄 위에 다시 얇게 얼룩을 얹어 선이 고르게 바래 보이게 */
    for (let i = 0; i < 90; i++) blob((r() - 0.5) * 1.8, (r() - 0.5) * 1.0, 0.03 + r() * 0.08, 0.03 + r() * 0.07, 'rgba(27,107,71,A)', 0.1 + r() * 0.2);
  }, {});

  /* ── 레일 가죽: 낟알 + 두 줄 박음질. u 는 둘레(타일), v 는 단면(안쪽 → 바깥쪽) ── */
  {
    const W = 512, Hh = pebbleHeight(W, W, 92, 17), mott = vnoise(8, 8, 23), col = new Uint8ClampedArray(W * W * 4), seams = [0.335, 0.665];
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let hh = Hh[i], st = 0, groove = 0;
      for (const sv of seams) {
        const ys = sv * W, dy = y - ys;
        groove = Math.max(groove, Math.exp(-dy * dy / 7));
        for (const off of [-8, 8]) {                                  // 솔기 양옆의 땀
          const ph = ((x + (off > 0 ? 8 : 0)) % 16) - 8, ddy = dy - off - ph * 0.12;
          st = Math.max(st, (1 - smooth(3.2, 5.2, Math.abs(ph))) * (1 - smooth(0.9, 2.1, Math.abs(ddy))));
        }
      }
      hh = hh * (1 - groove * 0.5) - groove * 0.9 + st * 1.3; Hh[i] = hh;
      const m = 0.8 + 0.4 * fbm(mott, x / W * 8, y / W * 8, 3), sh = (0.62 + 0.38 * clamp(hh, 0, 1)) * m * (1 - groove * 0.45);
      col[i * 4] = lerp(58 * sh, 184, st); col[i * 4 + 1] = lerp(24 * sh, 156, st); col[i * 4 + 2] = lerp(18 * sh, 112, st); col[i * 4 + 3] = 255;
    }
    TX.rail = pixTex(W, W, d => d.set(col), { repeatS: true });
    TX.railN = pixTex(W, W, d => heightToNormal(Hh, W, W, 1.6, d), { repeatS: true, linear: true });
    const Hl = pebbleHeight(256, 256, 40, 29);
    TX.leatherN = pixTex(256, 256, d => heightToNormal(Hl, 256, 256, 1.3, d), { repeat: true, linear: true });
  }

  /* ── 나무 ── */
  TX.wood = mkTex(woodCanvas(512, 512, [38, 21, 12], [112, 68, 38], 5), { repeat: true });
  /* 레이스트랙: 호두나무 결 위에 황동 상감 두 줄. u = 둘레(타일), v = 폭. orm: G 거칠기, B 금속성 */
  {
    const W = 1024, Hc = 128, c = woodCanvas(W, Hc, [52, 26, 13], [150, 92, 46], 41, { rings: 3 }), g = c.getContext('2d');
    const o = cnv(W, Hc), og = o.getContext('2d');
    og.fillStyle = 'rgb(0,96,0)'; og.fillRect(0, 0, W, Hc);
    for (const yy of [17, 108]) {
      g.fillStyle = 'rgba(20,10,5,0.75)'; g.fillRect(0, yy - 1, W, 6);
      g.fillStyle = '#c8a252'; g.fillRect(0, yy, W, 4);
      og.fillStyle = 'rgb(0,70,255)'; og.fillRect(0, yy, W, 4);
    }
    g.fillStyle = 'rgba(20,10,5,0.55)'; g.fillRect(0, 0, W, 3); g.fillRect(0, Hc - 3, W, 3);
    TX.track = mkTex(c, { repeatS: true }); TX.trackORM = mkTex(o, { repeatS: true, linear: true });
  }

  /* ── 카펫: 와인색 바탕에 금빛 격자와 꽃무늬. 512 px = 1.6 m ── */
  {
    const W = 512, c = cnv(W, W), g = c.getContext('2d'), P = 128;
    g.fillStyle = '#3a0e15'; g.fillRect(0, 0, W, W);
    const each = fn => { for (let j = -1; j <= 4; j++) for (let i = -1; i <= 4; i++) fn(i * P, j * P, (i + j) & 1); };
    g.lineCap = 'butt';
    for (const [lw, col] of [[9, 'rgba(24,6,10,0.7)'], [4, 'rgba(150,116,58,0.75)']]) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
      for (let k = -W; k <= 2 * W; k += P) { g.moveTo(k, 0); g.lineTo(k + W, W); g.moveTo(k, 0); g.lineTo(k - W, W); }
      g.stroke();
    }
    each((x, y) => {                                                  // 교차점의 네잎 장식
      g.fillStyle = '#2a090f'; g.beginPath(); g.arc(x, y, 15, 0, TAU); g.fill();
      g.fillStyle = 'rgba(160,124,62,0.9)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x + Math.cos(k * PI / 2) * 8, y + Math.sin(k * PI / 2) * 8, 5, 0, TAU); g.fill(); }
      g.fillStyle = '#5a1620'; g.beginPath(); g.arc(x, y, 3.2, 0, TAU); g.fill();
    });
    each((x, y) => {                                                  // 마름모 가운데의 꽃
      const cx = x + P / 2, cy = y;
      g.fillStyle = 'rgba(21,58,56,0.95)';
      for (let k = 0; k < 8; k++) { g.save(); g.translate(cx, cy); g.rotate(k * PI / 4); g.beginPath(); g.ellipse(0, -15, 5.5, 13, 0, 0, TAU); g.fill(); g.restore(); }
      g.fillStyle = 'rgba(150,116,58,0.9)'; g.beginPath(); g.arc(cx, cy, 6, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(150,116,58,0.45)'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, 31, 0, TAU); g.stroke();
    });
    const im = g.getImageData(0, 0, W, W), d = im.data, nr = mulberry(55), n1 = vnoise(16, 16, 56);
    for (let y = 0, k = 0; y < W; y++) for (let x = 0; x < W; x++, k += 4) {     // 파일(털) 질감
      const f = (0.8 + nr() * 0.4) * (0.9 + 0.2 * fbm(n1, x / 32, y / 32, 2));
      d[k] *= f; d[k + 1] *= f; d[k + 2] *= f;
    }
    g.putImageData(im, 0, 0);
    TX.carpet = mkTex(c, { repeat: true });
  }

  /* ── 벽지: 짙은 청록 다마스크. 256×512 px = 0.6×1.2 m, 반 칸씩 어긋나게 반복 ── */
  TX.paper = drawTex(256, 512, (g, w, h) => {
    g.fillStyle = '#17352f'; g.fillRect(0, 0, w, h);
    const motif = (cx, cy) => {
      g.save(); g.translate(cx, cy); g.scale(0.92, 0.92);
      const el = (x, y, rx, ry, rot) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, TAU); g.fill(); g.stroke(); };
      g.fillStyle = '#2a5a4c'; g.strokeStyle = 'rgba(150,140,84,0.55)'; g.lineWidth = 1.4;
      for (const s of [-1, 1]) {
        el(s * 30, -58, 11, 33, -s * 0.6); el(s * 47, -6, 15, 43, -s * 1.0); el(s * 40, 46, 12, 35, s * 0.9);
        el(s * 22, 104, 7, 12, s * 0.5); el(s * 66, -44, 5, 5); el(s * 72, 30, 4, 4); el(s * 18, -112, 5, 9, -s * 0.5);
      }
      el(0, 0, 9, 78); el(0, -94, 16, 26); el(0, -126, 6, 12); el(0, 88, 26, 14); el(0, 116, 6, 13);
      g.fillStyle = '#17352f'; g.strokeStyle = 'rgba(0,0,0,0)'; el(0, -94, 6, 13); el(0, 88, 12, 5);
      g.restore();
    };
    motif(128, 128); motif(0, 384); motif(256, 384); motif(128, 640); motif(128, -128);
    g.fillStyle = 'rgba(150,140,84,0.5)';
    for (const [x, y] of [[0, 128], [256, 128], [128, 384]]) { g.save(); g.translate(x, y); g.rotate(PI / 4); g.fillRect(-7, -7, 14, 14); g.restore(); }
    for (let x = 0; x < w; x += 4) { g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(x, 0, 1, h); }
    const im = g.getImageData(0, 0, w, h), d = im.data, nr = mulberry(77);
    for (let k = 0; k < d.length; k += 4) { const f = 0.9 + nr() * 0.2; d[k] *= f; d[k + 1] *= f; d[k + 2] *= f; }
    g.putImageData(im, 0, 0);
  }, { repeat: true });

  /* ── 징두리 판벽: 한 타일 = 판 하나(0.8 × 1.02 m). 몰딩의 음영은 그림으로 ── */
  {
    const W = 512, c = woodCanvas(W, W, [30, 16, 9], [92, 54, 29], 63, { vertical: true, rings: 5 }), g = c.getContext('2d');
    const m = 50, b = 30;
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, 3, W); g.fillRect(W - 2, 0, 2, W);                 // 판 사이 이음
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(m - 3, m - 3, W - 2 * m + 6, W - 2 * m + 6);
    const quad = (pts, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < 8; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); };
    const x0 = m, x1 = W - m, y0 = m, y1 = W - m;
    g.drawImage(woodCanvas(W, W, [34, 18, 10], [104, 62, 33], 64, { vertical: true, rings: 4 }), x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    quad([x0, y0, x1, y0, x1 - b, y0 + b, x0 + b, y0 + b], 'rgba(0,0,0,0.5)');                               // 위 빗면(아래를 봄): 어둡다
    quad([x0, y1, x1, y1, x1 - b, y1 - b, x0 + b, y1 - b], 'rgba(255,214,160,0.16)');                       // 아래 빗면: 밝다
    quad([x0, y0, x0 + b, y0 + b, x0 + b, y1 - b, x0, y1], 'rgba(0,0,0,0.3)');
    quad([x1, y0, x1 - b, y0 + b, x1 - b, y1 - b, x1, y1], 'rgba(255,214,160,0.07)');
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.strokeRect(x0 + b, y0 + b, x1 - x0 - 2 * b, y1 - y0 - 2 * b);
    g.strokeStyle = 'rgba(255,220,170,0.1)'; g.lineWidth = 1.5; g.strokeRect(x0 + b + 3, y0 + b + 3, x1 - x0 - 2 * b - 6, y1 - y0 - 2 * b - 6);
    TX.wain = mkTex(c, { repeat: true });
  }

  /* ── 그림 여덟 점(256 px 칸 4×2) ── */
  TX.pics = drawTex(1024, 512, (g, w, h) => {
    const r = mulberry(909);
    const poly = (pts, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]); g.closePath(); g.fill(); };
    const grad = (x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s)); return gr; };
    const glow = (x, y, rad, col) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); };
    const ridge = (y, amp, col, seed) => { const n = vnoise(16, 1, seed), pts = [[0, 256]]; for (let x = 0; x <= 256; x += 8) pts.push([x, y - amp * fbm(n, x / 24, 0, 3)]); pts.push([256, 256]); poly(pts, col); };
    const scenes = [
      () => {                                                         // 해 질 녘 호수
        g.fillStyle = grad(0, 0, 0, 170, ['#2b3550', '#8a5a48', '#e0a25a']); g.fillRect(0, 0, 256, 256);
        glow(170, 150, 70, 'rgba(255,220,150,0.9)');
        ridge(150, 60, '#3d3a4a', 1); ridge(168, 42, '#2a2a34', 2); ridge(184, 30, '#1c1e22', 3);
        g.fillStyle = grad(0, 180, 0, 256, ['#7a5a48', '#2a2c38']); g.fillRect(0, 186, 256, 70);
        g.fillStyle = 'rgba(255,214,150,0.5)'; for (let i = 0; i < 14; i++) g.fillRect(150 + r() * 40, 190 + i * 4.5, 20 + r() * 30, 1.5);
      },
      () => {                                                         // 폭풍 속의 범선
        g.fillStyle = grad(0, 0, 0, 256, ['#1e2a33', '#4a5a5e', '#26383e', '#101c22']); g.fillRect(0, 0, 256, 256);
        glow(70, 60, 60, 'rgba(230,230,210,0.5)');
        for (let i = 0; i < 9; i++) { g.fillStyle = 'rgba(20,30,36,' + (0.25 + r() * 0.3) + ')'; g.beginPath(); g.ellipse(r() * 256, 20 + r() * 90, 50 + r() * 50, 14 + r() * 14, 0, 0, TAU); g.fill(); }
        for (let i = 0; i < 26; i++) { g.strokeStyle = 'rgba(190,210,205,' + (0.1 + r() * 0.2) + ')'; g.lineWidth = 1.5; const x = r() * 256, y = 170 + r() * 80; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y - 5, x + 30, y); g.stroke(); }
        poly([[96, 170], [168, 170], [158, 186], [104, 186]], '#15100c');
        g.fillStyle = '#15100c'; g.fillRect(118, 86, 3, 86); g.fillRect(142, 96, 3, 76);
        poly([[122, 92], [122, 160], [96, 160]], '#cfc6ac'); poly([[146, 102], [146, 160], [172, 160]], '#b8ae94'); poly([[117, 100], [117, 156], [100, 150]], '#a89e86');
      },
      () => {                                                         // 초상
        g.fillStyle = grad(0, 0, 256, 256, ['#2a1c12', '#0e0906']); g.fillRect(0, 0, 256, 256);
        glow(110, 100, 120, 'rgba(120,80,40,0.35)');
        g.fillStyle = '#16110e'; g.beginPath(); g.ellipse(128, 262, 96, 92, 0, 0, TAU); g.fill();
        poly([[108, 176], [148, 176], [136, 214], [128, 200], [120, 214]], '#d8d0bc');
        g.fillStyle = '#b98a62'; g.beginPath(); g.ellipse(128, 122, 36, 46, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(60,30,14,0.5)'; g.beginPath(); g.ellipse(142, 126, 24, 42, 0, 0, TAU); g.fill();
        g.fillStyle = '#2a1a10'; g.beginPath(); g.ellipse(128, 92, 40, 26, 0, PI, TAU); g.fill(); g.fillRect(88, 90, 12, 40);
        g.fillStyle = '#1a100a'; g.fillRect(112, 118, 9, 3); g.fillRect(134, 118, 9, 3); g.fillRect(120, 146, 16, 2);
      },
      () => {                                                         // 정물
        g.fillStyle = grad(0, 0, 0, 256, ['#1a1410', '#2c2016']); g.fillRect(0, 0, 256, 256);
        g.fillStyle = grad(0, 176, 0, 256, ['#5a3a20', '#2a180c']); g.fillRect(0, 178, 256, 78);
        g.fillStyle = '#1f3a2a'; g.fillRect(70, 86, 34, 96); g.fillRect(80, 50, 14, 40); g.fillStyle = 'rgba(200,220,190,0.35)'; g.fillRect(74, 92, 5, 80);
        g.fillStyle = '#d8ceb0'; g.fillRect(72, 120, 30, 30);
        const fruit = (x, y, rad, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); glow(x - rad * 0.3, y - rad * 0.3, rad * 0.8, 'rgba(255,240,200,0.5)'); };
        fruit(140, 168, 22, '#a8442a'); fruit(176, 172, 19, '#c88a2a'); fruit(158, 150, 17, '#7a8a2e'); fruit(204, 180, 12, '#6a1e2a');
        g.fillStyle = '#b8a070'; g.beginPath(); g.ellipse(168, 192, 62, 9, 0, 0, TAU); g.fill();
      },
      () => {                                                         // 네 무늬 포스터
        g.fillStyle = '#10201a'; g.fillRect(0, 0, 256, 256);
        g.strokeStyle = '#b89650'; g.lineWidth = 3; g.strokeRect(16, 16, 224, 224); g.lineWidth = 1; g.strokeRect(24, 24, 208, 208);
        g.font = '84px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        [['\u2660', 82, 84, '#d8c890'], ['\u2665', 174, 84, '#a8322c'], ['\u2666', 82, 176, '#a8322c'], ['\u2663', 174, 176, '#d8c890']].forEach(s => { g.fillStyle = s[3]; g.fillText(s[0] + '\uFE0E', s[1], s[2]); });
        g.strokeStyle = 'rgba(184,150,80,0.6)'; g.beginPath(); g.moveTo(128, 30); g.lineTo(128, 226); g.moveTo(30, 128); g.lineTo(226, 128); g.stroke();
      },
      () => {                                                         // 가을 숲
        g.fillStyle = grad(0, 0, 0, 256, ['#6a6a50', '#8a6a3a', '#3a2a16']); g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 70; i++) { g.fillStyle = ['rgba(170,90,30,0.55)', 'rgba(190,140,50,0.5)', 'rgba(110,50,24,0.5)', 'rgba(80,90,40,0.4)'][i & 3]; g.beginPath(); g.ellipse(r() * 256, 30 + r() * 130, 14 + r() * 26, 10 + r() * 18, r() * 3, 0, TAU); g.fill(); }
        for (let i = 0; i < 9; i++) { const x = 10 + i * 29 + r() * 12, wd = 4 + r() * 7; g.fillStyle = i & 1 ? '#1e140c' : '#2c1e12'; g.fillRect(x, 20 + r() * 40, wd, 236); }
        g.fillStyle = 'rgba(30,18,8,0.55)'; g.fillRect(0, 214, 256, 42);
      },
      () => {                                                         // 밤의 거리
        g.fillStyle = grad(0, 0, 0, 256, ['#0c1424', '#1c2a44', '#3a3040']); g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 11; i++) {
          const x = i * 24 - 6 + r() * 8, bh = 70 + r() * 110, bw = 22 + r() * 14; g.fillStyle = 'rgb(' + (14 + i % 3 * 6) + ',' + (16 + i % 2 * 6) + ',26)'; g.fillRect(x, 256 - bh, bw, bh);
          for (let k = 0; k < 14; k++) if (r() < 0.45) { g.fillStyle = 'rgba(255,200,110,' + (0.4 + r() * 0.5) + ')'; g.fillRect(x + 3 + (k % 3) * 6, 256 - bh + 8 + ((k / 3) | 0) * 13, 3, 5); }
        }
        glow(128, 250, 120, 'rgba(255,170,80,0.3)');
      },
      () => {                                                         // 초상 2 (옆모습)
        g.fillStyle = grad(0, 0, 256, 0, ['#0f1614', '#243028']); g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#3a1418'; g.beginPath(); g.ellipse(120, 270, 100, 96, 0, 0, TAU); g.fill();
        g.fillStyle = '#c49a74'; g.beginPath(); g.ellipse(124, 120, 34, 44, 0.1, 0, TAU); g.fill();
        g.fillStyle = 'rgba(40,24,14,0.45)'; g.beginPath(); g.ellipse(108, 124, 22, 42, 0, 0, TAU); g.fill();
        g.fillStyle = '#5a3a1c'; g.beginPath(); g.ellipse(118, 96, 42, 30, -0.2, PI * 0.9, TAU * 1.02); g.fill(); g.beginPath(); g.ellipse(92, 130, 14, 44, 0.1, 0, TAU); g.fill();
        g.fillStyle = '#d8c8a0'; g.beginPath(); g.arc(128, 176, 5, 0, TAU); g.fill();
      }];
    scenes.forEach((fn, i) => { g.save(); g.translate((i % 4) * 256, ((i / 4) | 0) * 256); g.beginPath(); g.rect(0, 0, 256, 256); g.clip(); fn(); g.restore(); });
    /* 붓 자국과 누렇게 변한 바니시 */
    const im = g.getImageData(0, 0, w, h), d = im.data;
    for (let i = 0; i < 5200; i++) {
      const x = (r() * w) | 0, y = (r() * h) | 0, k = (y * w + x) * 4, a = r() * PI, l = 3 + r() * 7, j = 0.82 + r() * 0.36;
      g.strokeStyle = 'rgba(' + ((d[k] * j) | 0) + ',' + ((d[k + 1] * j) | 0) + ',' + ((d[k + 2] * j) | 0) + ',0.55)'; g.lineWidth = 1.5 + r() * 2.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    g.fillStyle = 'rgba(70,44,14,0.2)'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      const cx = (i % 4) * 256 + 128, cy = ((i / 4) | 0) * 256 + 128, gr = g.createRadialGradient(cx, cy, 90, cx, cy, 190);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(8,4,0,0.6)'); g.fillStyle = gr; g.fillRect(cx - 128, cy - 128, 256, 256);
    }
  }, {});
}

/* ───────────── 구운 조명 ─────────────
 * 벽등·바·복도 같은 고정 조명은 실제 광원으로 두지 않고(광원 수 = 셰이더 비용) 방 껍데기에는 라이트맵으로,
 * 가구에는 정점 속성(bake)으로 굽는다. 거리 제곱 감쇠라 벽에 맺히는 빛 웅덩이가 자연스럽다. 가림(그림자)은 없다. */
const BAKE = [], AOF = [], AOW = [], BEAMS = { x: [], z: [] };
const WARM = C(0xffc98a), AMBER = C(0xffb060);
function bakeLight(x, y, z, col, I, o) {
  o = o || {};
  BAKE.push({ x, y, z, r: col[0] * I, g: col[1] * I, b: col[2] * I, soft: o.soft || 0.03, range2: (o.range || 4) * (o.range || 4),
    ax: o.axis ? o.axis[0] : 0, ay: o.axis ? o.axis[1] : 1, az: o.axis ? o.axis[2] : 0, lobe: o.lobe || null, shell: o.shell !== false, props: o.props !== false });
}
const LOBE = {
  sconce: c => 0.3 + 0.7 * Math.pow(Math.abs(c), 1.3),                // 갓 위아래로 더 많이
  down: c => c > 0 ? Math.pow(c, 1.4) : 0,
  cos: c => c > 0 ? c : 0,
  wide: c => 0.25 + 0.75 * Math.max(0, c),
};
const _bk = [0, 0, 0];
function bakeAt(px, py, pz, nx, ny, nz, shell) {
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < BAKE.length; i++) {
    const L = BAKE[i]; if (shell ? !L.shell : !L.props) continue;
    const dx = L.x - px, dy = L.y - py, dz = L.z - pz, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= L.range2) continue;
    const d = Math.sqrt(d2) || 1e-4, ndl = (nx * dx + ny * dy + nz * dz) / d * 0.8 + 0.2;
    if (ndl <= 0) continue;
    const w = 1 - d2 / L.range2; let a = w * w / (d2 + L.soft) * ndl;
    if (L.lobe) a *= L.lobe(-(L.ax * dx + L.ay * dy + L.az * dz) / d);
    r += L.r * a; g += L.g * a; b += L.b * a;
  }
  _bk[0] = r; _bk[1] = g; _bk[2] = b; return _bk;
}

/* 라이트맵 아틀라스(512²): 바닥·천장 256×208, 벽 네 면 512×72 */
const LMS = 512, LM_MAX = 2.2, REG = {};
REG[SF] = [0, 0, 256, 208]; REG[SC] = [256, 0, 256, 208]; REG[SN] = [0, 216, 512, 72]; REG[SS] = [0, 290, 512, 72]; REG[SW] = [0, 364, 512, 72]; REG[SE] = [0, 438, 512, 72];
function surfUV2(s, x, y, z, out, k) {
  const r = REG[s];
  const a = clamp(s === SF || s === SC || s === SN || s === SS ? (x - X0) / (X1 - X0) : (z - Z0) / (Z1 - Z0), 0, 1);
  const b = clamp(s === SF || s === SC ? (z - Z0) / (Z1 - Z0) : y / RH, 0, 1);
  out[k] = (r[0] + 1.5 + a * (r[2] - 3)) / LMS; out[k + 1] = 1 - (r[1] + 1.5 + (1 - b) * (r[3] - 3)) / LMS;
}
function aoAt(s, x, y, z) {
  let a = 1;
  if (s === SF) {
    a *= 0.45 + 0.55 * smooth(0, 0.9, Math.min(x - X0, X1 - x, z - Z0, Z1 - z));
    for (const b of AOF) { const ex = (x - b[0]) / b[2], ez = (z - b[1]) / b[3], e = ex * ex + ez * ez; if (e < 5) a *= 1 - b[4] * Math.exp(-e * 1.5); }
  } else if (s === SC) {
    a *= 0.5 + 0.5 * smooth(0, 0.8, Math.min(x - X0, X1 - x, z - Z0, Z1 - z));
    for (const bx of BEAMS.x) { const d = Math.abs(x - bx) - 0.11; if (d < 0.5) a *= 1 - 0.42 * Math.exp(-Math.max(0, d) / 0.13); }
    for (const bz of BEAMS.z) { const d = Math.abs(z - bz) - 0.11; if (d < 0.5) a *= 1 - 0.42 * Math.exp(-Math.max(0, d) / 0.13); }
  } else {
    const al = s === SN || s === SS ? x : z, lo = s === SN || s === SS ? X0 : Z0, hi = s === SN || s === SS ? X1 : Z1;
    a *= (0.5 + 0.5 * smooth(0, 0.7, Math.min(y, RH - y))) * (0.55 + 0.45 * smooth(0, 1.0, Math.min(al - lo, hi - al)));
    for (const b of AOW) if (b[0] === s) {
      const dx = Math.max(b[1] - al, 0, al - b[2]), dy = Math.max(b[3] - y, 0, y - b[4]);
      a *= 1 - b[5] * (1 - smooth(0, 0.3, Math.hypot(dx, dy)));
    }
  }
  return a;
}
/* 라이트맵과 AO 맵을 계산해 TX.lm / TX.ao 로 만든다 (모든 bakeLight 가 등록된 뒤) */
function bakeShell() {
  const lc = cnv(LMS, LMS), lg = lc.getContext('2d'), lim = lg.createImageData(LMS, LMS), ld = lim.data;
  const ac = cnv(LMS, LMS), ag = ac.getContext('2d'), aim = ag.createImageData(LMS, LMS), ad = aim.data;
  const enc = v => { v = clamp(v / LM_MAX, 0, 1); return (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255; };
  for (const s of [SF, SC, SN, SS, SW, SE]) {
    const r = REG[s];
    for (let j = 0; j < r[3]; j++) for (let i = 0; i < r[2]; i++) {
      const a = clamp((i - 1) / (r[2] - 3), 0, 1), b = clamp(1 - (j - 1) / (r[3] - 3), 0, 1);
      let x, y, z, nx = 0, ny = 0, nz = 0;
      if (s === SF || s === SC) { x = lerp(X0, X1, a); z = lerp(Z0, Z1, b); y = s === SF ? 0 : RH; ny = s === SF ? 1 : -1; }
      else if (s === SN || s === SS) { x = lerp(X0, X1, a); y = b * RH; z = s === SN ? Z0 : Z1; nz = s === SN ? 1 : -1; }
      else { z = lerp(Z0, Z1, a); y = b * RH; x = s === SW ? X0 : X1; nx = s === SW ? 1 : -1; }
      const c = bakeAt(x, y, z, nx, ny, nz, true), k = ((r[1] + j) * LMS + r[0] + i) * 4, ao = aoAt(s, x, y, z);
      ld[k] = enc(c[0]); ld[k + 1] = enc(c[1]); ld[k + 2] = enc(c[2]); ld[k + 3] = 255;       // AO 는 aoMap 이 곱한다
      ad[k] = ad[k + 1] = ad[k + 2] = ao * 255; ad[k + 3] = 255;
    }
  }
  lg.putImageData(lim, 0, 0); ag.putImageData(aim, 0, 0);
  TX.lm = mkTex(lc, { nomip: true, aniso: 1 }); TX.ao = mkTex(ac, { nomip: true, aniso: 1, linear: true });
}

/* ───────────── 벽에 붙는 것들의 좌표 도우미 ─────────────
 * 벽 면 s 에서 al = 벽을 따라가는 세계 좌표(북·남 벽은 x, 서·동 벽은 z), off = 벽에서 방 안쪽으로 나온 거리 */
function wpos(s, al, y, off) { off = off || 0; return s === SN ? V(al, y, Z0 + off) : s === SS ? V(al, y, Z1 - off) : s === SW ? V(X0 + off, y, al) : V(X1 - off, y, al); }
const wyaw = s => s === SN ? 0 : s === SS ? PI : s === SW ? PI / 2 : -PI / 2;        // 로컬 +z 가 방 안쪽을 보게 하는 회전
function wallM(s, al, y, off) { const p = wpos(s, al, y, off); return M4(p.x, p.y, p.z, wyaw(s)); }
function wbox(name, s, a0, a1, y0, y1, depth, off, col, lm) {
  const len = a1 - a0, p = wpos(s, (a0 + a1) / 2, (y0 + y1) / 2, (off || 0) + depth / 2);
  put(name, s === SN || s === SS ? box(len, y1 - y0, depth, p.x, p.y, p.z) : box(depth, y1 - y0, len, p.x, p.y, p.z), col, lm === undefined ? s : lm);
}
/* 벽면 조각(징두리 + 벽지). off 만큼 방 안으로 나온 면(벽난로 굴뚝 가슴)도 같은 함수로 */
function wallPiece(s, a0, a1, y0, y1, off) {
  off = off || 0;
  const part = (name, ya, yb) => {
    if (yb <= ya) return;
    let g;
    if (s === SN) g = planeGeo([a0, ya, Z0 + off], [1, 0, 0], [0, 1, 0], a1 - a0, yb - ya, 1, 1, 1, 1, a0, ya);
    else if (s === SS) g = planeGeo([a1, ya, Z1 - off], [-1, 0, 0], [0, 1, 0], a1 - a0, yb - ya, 1, 1, 1, 1, -a1, ya);
    else if (s === SW) g = planeGeo([X0 + off, ya, a1], [0, 0, -1], [0, 1, 0], a1 - a0, yb - ya, 1, 1, 1, 1, -a1, ya);
    else g = planeGeo([X1 - off, ya, a0], [0, 0, 1], [0, 1, 0], a1 - a0, yb - ya, 1, 1, 1, 1, a0, ya);
    put(name, g, null, s);
  };
  part('wain', y0, Math.min(y1, WAIN)); part('paper', Math.max(y0, WAIN), y1);
}
const WOODC = { dark: C(0x8a7a70), mid: C(0xc8b8a8), red: C(0xd8a890), black: C(0x4a423c) };   // 나무 텍스처에 곱하는 색조
function trims(s, a0, a1, off) {
  wbox('trim', s, a0, a1, 0, 0.15, 0.028, off, WOODC.dark);
  wbox('trim', s, a0, a1, WAIN - 0.02, WAIN + 0.045, 0.045, off, WOODC.mid);
  wbox('trim', s, a0, a1, RH - 0.2, RH, 0.09, off, WOODC.dark);
  wbox('trim', s, a0, a1, RH - 0.3, RH - 0.2, 0.04, off, WOODC.mid);
}

const GOLD = C(0xc9a04a), BRASS = C(0xd0a850), IRON = C(0x2a2a2c), STEEL = C(0xc8c8cc);

/* 천 갓: 전구 높이가 가장 밝고 위아래 테두리로 갈수록 어둡고 붉다(톤 매핑에서 하얗게 뭉개지지 않도록 단면에 색을 준다) */
const SHADE_S = [[0.078, 0], [0.068, 0.032], [0.056, 0.075], [0.042, 0.115]], SHADE_SC = [[1.25, 0.6, 0.2], [3.3, 2.0, 0.85], [2.9, 1.8, 0.75], [1.3, 0.66, 0.24]];
function lampShade(rt, rb, h, x, y, z, k, m) {
  const pts = [[rb, 0], [lerp(rb, rt, 0.3), h * 0.3], [lerp(rb, rt, 0.68), h * 0.68], [rt, h]], g = latheC(pts, SHADE_SC.map(c => mulC(c, k)), 20, x, y - h / 2, z);
  if (m) putM('glow', g, m); else put('glow', g);
}
/* 벽등: 황동 받침 + 작은 천 갓(빛남). 빛은 굽는다 */
function sconce(s, al, y) {
  const m = wallM(s, al, y || 1.95);
  putM('metal', lathe([[0, 0], [0.05, 0], [0.055, 0.006], [0.035, 0.014], [0, 0.016]], 16), M4(0, 0, 0, 0, PI / 2).premultiply(m), BRASS);
  putM('metal', cyl(0.007, 0.007, 0.11, 8, 0, -0.035, 0.06, false, PI / 2 - 0.35), m, BRASS);
  putM('metal', cyl(0.022, 0.012, 0.035, 12, 0, -0.012, 0.115), m, BRASS);
  putM('glow', cyl(0.011, 0.011, 0.07, 8, 0, 0.04, 0.115), m, [0.9, 0.62, 0.3]);
  putM('glow', latheC(SHADE_S, SHADE_SC, 20, 0, 0.025, 0.115), m);
  const p = wpos(s, al, (y || 1.95) + 0.08, 0.14);
  bakeLight(p.x, p.y, p.z, WARM, 0.17, { range: 3.4, lobe: LOBE.sconce, soft: 0.035 });
}
/* 액자 그림 + 그림 조명 */
function picture(s, al, y, w, h, cell) {
  const f = 0.055, m = wallM(s, al, y, 0);
  wbox('metal', s, al - w / 2 - f, al + w / 2 + f, y + h / 2, y + h / 2 + f, 0.04, 0, GOLD); wbox('metal', s, al - w / 2 - f, al + w / 2 + f, y - h / 2 - f, y - h / 2, 0.04, 0, GOLD);
  wbox('metal', s, al - w / 2 - f, al - w / 2, y - h / 2, y + h / 2, 0.04, 0, GOLD); wbox('metal', s, al + w / 2, al + w / 2 + f, y - h / 2, y + h / 2, 0.04, 0, GOLD);
  const cu = (cell % 4) / 4, cv = 1 - ((cell / 4) | 0) / 2 - 0.5, asp = w / h, du = asp >= 1 ? 0.25 : 0.25 * asp, dv = asp >= 1 ? 0.5 / asp : 0.5;
  const u0 = cu + (0.25 - du) / 2, v0 = cv + (0.5 - dv) / 2;
  putM('pics', planeGeo([-w / 2, -h / 2, 0.018], [1, 0, 0], [0, 1, 0], w, h, du / w, dv / h, 2, 2, u0 * w / du, v0 * h / dv), m);
  wbox('metal', s, al - w * 0.3, al + w * 0.3, y + h / 2 + f + 0.07, y + h / 2 + f + 0.095, 0.03, 0.11, BRASS);
  wbox('metal', s, al - 0.008, al + 0.008, y + h / 2 + f + 0.075, y + h / 2 + f + 0.09, 0.11, 0, BRASS);
  wbox('glow', s, al - w * 0.28, al + w * 0.28, y + h / 2 + f + 0.066, y + h / 2 + f + 0.07, 0.022, 0.114, [2.2, 1.6, 0.9]);
  const p = wpos(s, al, y + h / 2 + f + 0.06, 0.13), n = wpos(s, 0, 0, 1).sub(wpos(s, 0, 0, 0));
  bakeLight(p.x, p.y, p.z, WARM, 0.05, { range: 1.7, axis: [-n.x * 0.5, -0.86, -n.z * 0.5], lobe: LOBE.cos, soft: 0.02 });
}
/* 주름 잡힌 커튼 한 폭. 로컬: x = 폭(0 이 바깥쪽 고정단), y = 위, z = 벽에서 나온 쪽. tie 가 있으면 그 높이에서 묶인다 */
function drape(w, h, col, tie, pleats) {
  const nu = 30, nv = 22, pos = [], colr = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const t = j / nv, u = i / nu;
    let ww = w; if (tie) ww = t < tie ? lerp(w, w * 0.3, smooth(0, tie, t)) : lerp(w * 0.3, w * 0.52, smooth(tie, 1, t));
    const ph = u * (pleats || 7) * TAU, amp = 0.028 * (0.5 + 0.5 * ww / w) + 0.01;
    pos.push(u * ww, h * (1 - t), 0.05 + Math.sin(ph) * amp + (tie ? 0.03 * Math.exp(-Math.pow((t - tie) * 6, 2)) : 0));
    const sh = 0.5 + 0.5 * (0.5 + 0.5 * Math.sin(ph));
    colr.push(col[0] * sh, col[1] * sh, col[2] * sh);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(colr, 3)); g.setIndex(idx);
  g.computeVertexNormals(); return g;
}
const VELVET = C(0x7a141c);

function buildShell() {
  put('carpet', planeGeo([X0, 0, Z1], [1, 0, 0], [0, 0, -1], X1 - X0, Z1 - Z0, 1, 1), null, SF);
  put('ceil', planeGeo([X0, RH, Z0], [1, 0, 0], [0, 0, 1], X1 - X0, Z1 - Z0, 1, 1), C(0x5c5042), SC);
  wallPiece(SN, X0, X1, 0, RH); trims(SN, X0, X1);
  wallPiece(SS, X0, X1, 0, RH); trims(SS, X0, -1.07); trims(SS, 1.07, X1);
  wbox('trim', SS, -1.07, 1.07, RH - 0.2, RH, 0.09, 0, WOODC.dark); wbox('trim', SS, -1.07, 1.07, RH - 0.3, RH - 0.2, 0.04, 0, WOODC.mid);
  wallPiece(SE, Z0, Z1, 0, RH); trims(SE, Z0, FZ0); trims(SE, FZ1, Z1);
  /* 서쪽 벽: 복도로 통하는 문틀 */
  wallPiece(SW, Z0, DZ0, 0, RH); wallPiece(SW, DZ1, Z1, 0, RH); wallPiece(SW, DZ0, DZ1, DH, RH);
  trims(SW, Z0, DZ0 - 0.13); trims(SW, DZ1 + 0.13, Z1);
  wbox('trim', SW, DZ0 - 0.13, DZ1 + 0.13, RH - 0.2, RH, 0.09, 0, WOODC.dark); wbox('trim', SW, DZ0 - 0.13, DZ1 + 0.13, RH - 0.3, RH - 0.2, 0.04, 0, WOODC.mid);
  /* 천장 들보(격자 천장) */
  for (const z of [-2.3, 0, 2.3]) { put('trim', box(X1 - X0, 0.17, 0.22, 0, RH - 0.085, z), WOODC.dark, SC); BEAMS.z.push(z); }
  for (const x of [-3.36, -1.12, 1.12, 3.36]) { put('trim', box(0.2, 0.13, Z1 - Z0, x, RH - 0.065, (Z0 + Z1) / 2), WOODC.dark, SC); BEAMS.x.push(x); }
  /* 바닥에 깔리는 큰 빛: 테이블 펠트·카펫에서 튀어 오른 펜던트 빛이 천장과 벽 아래를 은은하게 밝힌다 */
  bakeLight(0, TOP + 0.05, 0, C(0xa8e0b0), 0.5, { range: 7, lobe: LOBE.cos, soft: 0.6, props: false });
  bakeLight(0, 0.05, 0, C(0xff9a70), 0.3, { range: 9, lobe: LOBE.wide, soft: 1.5, props: false });
}

const DZ0 = 0.25, DZ1 = 1.55, DH = 2.3;                            // 서쪽 문
const FZ0 = -0.25, FZ1 = 1.85, FD = 0.32, FB0 = 0.35, FB1 = 1.25, FBH = 0.82;   // 동쪽 벽난로(굴뚝 가슴 z 범위, 깊이, 화구)

function buildDoorway() {
  const xb = X0 - 2.4, za = -0.4, zb = 2.2, hc = 2.62, wallC = C(0x8a7350), dark = C(0x2a1c12);
  /* 문틀 */
  wbox('trim', SW, DZ0 - 0.13, DZ0, 0, DH + 0.13, 0.05, 0, WOODC.mid); wbox('trim', SW, DZ1, DZ1 + 0.13, 0, DH + 0.13, 0.05, 0, WOODC.mid);
  wbox('trim', SW, DZ0, DZ1, DH, DH + 0.13, 0.05, 0, WOODC.mid);
  put('trim', box(0.24, DH, 0.035, X0 - 0.1, DH / 2, DZ0 + 0.0175), WOODC.dark, SW); put('trim', box(0.24, DH, 0.035, X0 - 0.1, DH / 2, DZ1 - 0.0175), WOODC.dark, SW);
  put('trim', box(0.24, 0.035, DZ1 - DZ0, X0 - 0.1, DH - 0.0175, (DZ0 + DZ1) / 2), WOODC.dark, SW);
  /* 복도 */
  put('plain', planeGeo([xb, 0, zb], [1, 0, 0], [0, 0, -1], X0 - xb, zb - za, 1, 1, 6, 6), dark);
  put('plain', planeGeo([xb, hc, za], [1, 0, 0], [0, 0, 1], X0 - xb, zb - za, 1, 1, 4, 4), C(0x4a4030));
  put('plain', planeGeo([xb, 0, zb], [0, 0, -1], [0, 1, 0], zb - za, hc, 1, 1, 8, 8), wallC);
  put('plain', planeGeo([xb, 0, za], [1, 0, 0], [0, 1, 0], X0 - xb, hc, 1, 1, 6, 6), wallC);
  put('plain', planeGeo([X0, 0, zb], [-1, 0, 0], [0, 1, 0], X0 - xb, hc, 1, 1, 6, 6), wallC);
  put('plain', box(0.03, 1.0, zb - za, xb + 0.015, 0.5, (za + zb) / 2), WOODC.black.map(v => v * 0.5));
  /* 복도 안쪽: 콘솔 탁자와 스탠드, 액자 */
  put('wood', box(0.32, 0.04, 0.9, xb + 0.2, 0.8, 0.9), WOODC.mid); for (const dz of [-0.4, 0.4]) put('wood', box(0.04, 0.8, 0.04, xb + 0.3, 0.4, 0.9 + dz), WOODC.dark);
  put('metal', cyl(0.012, 0.05, 0.3, 10, xb + 0.2, 0.97, 0.9), BRASS);
  lampShade(0.07, 0.12, 0.17, xb + 0.2, 1.2, 0.9, 0.9);
  bakeLight(xb + 0.25, 1.2, 0.9, WARM, 0.3, { range: 4.2, soft: 0.05 });
  put('metal', box(0.03, 0.62, 0.5, xb + 0.02, 1.75, 0.9), GOLD); put('plain', box(0.032, 0.5, 0.38, xb + 0.022, 1.75, 0.9), C(0x4a3a2a));
  /* 묶어 둔 벨벳 커튼과 가리개 */
  wbox('cloth', SW, DZ0 - 0.32, DZ1 + 0.32, DH + 0.1, DH + 0.42, 0.13, 0, VELVET.map(v => v * 0.8));
  wbox('metal', SW, DZ0 - 0.34, DZ1 + 0.34, DH + 0.07, DH + 0.1, 0.14, 0, GOLD);
  const L = drape(0.72, DH + 0.12, VELVET, 0.52, 8), Rr = drape(0.72, DH + 0.12, VELVET, 0.52, 8);
  putM('cloth', L, M4(X0 + 0.02, 0, DZ1 + 0.3, PI / 2));           // 로컬 x(폭) → 세계 -z
  putM('cloth', Rr, M4(X0 + 0.02, 0, DZ0 - 0.3, PI / 2, 0, 0, -1, 1, 1));
  for (const z of [DZ1 + 0.2, DZ0 - 0.2]) put('metal', box(0.14, 0.035, 0.26, X0 + 0.085, DH * 0.48 + 0.06, z), GOLD);
  AOW.push([SW, DZ0 - 0.3, DZ0 + 0.02, 0, DH, 0.4], [SW, DZ1 - 0.02, DZ1 + 0.3, 0, DH, 0.4]);
}

function buildFireplace() {
  const xf = X1 - FD, stone = C(0x2c3430), zc = (FB0 + FB1) / 2;
  /* 굴뚝 가슴: 앞면(화구 둘레)과 양옆 */
  wallPiece(SE, FZ0, FB0, 0, RH, FD); wallPiece(SE, FB1, FZ1, 0, RH, FD); wallPiece(SE, FB0, FB1, FBH, RH, FD);
  for (const [z, ux, ox] of [[FZ0, -1, X1], [FZ1, 1, xf]]) for (const [name, ya, yb] of [['wain', 0, WAIN], ['paper', WAIN, RH]])
    put(name, planeGeo([ox, ya, z], [ux, 0, 0], [0, 1, 0], FD, yb - ya, 1, 1, 1, 1, 0, ya), null, SE);
  trims(SE, FZ0, FB0 - 0.18, FD); trims(SE, FB1 + 0.18, FZ1, FD);
  wbox('trim', SE, FB0 - 0.18, FB1 + 0.18, RH - 0.2, RH, 0.09, FD, WOODC.dark); wbox('trim', SE, FB0 - 0.18, FB1 + 0.18, RH - 0.3, RH - 0.2, 0.04, FD, WOODC.mid);
  /* 화구 안쪽 */
  put('plain', flip(box(FD - 0.02, FBH, FB1 - FB0, X1 - FD / 2 - 0.01, FBH / 2, zc)), C(0x1c130e));
  /* 대리석 둘레, 벽난로 선반 */
  wbox('stone', SE, FB0 - 0.18, FB0, 0, FBH + 0.18, 0.03, FD, stone, 0); wbox('stone', SE, FB1, FB1 + 0.18, 0, FBH + 0.18, 0.03, FD, stone, 0);
  wbox('stone', SE, FB0, FB1, FBH, FBH + 0.18, 0.03, FD, stone, 0);
  put('stone', box(0.55, 0.035, 1.6, xf - 0.275, 0.0175, zc), stone);
  wbox('wood', SE, FB0 - 0.32, FB0 - 0.18, 0, 1.12, 0.07, FD, WOODC.mid, 0); wbox('wood', SE, FB1 + 0.18, FB1 + 0.32, 0, 1.12, 0.07, FD, WOODC.mid, 0);
  wbox('wood', SE, FB0 - 0.3, FB1 + 0.3, FBH + 0.18, 1.13, 0.06, FD, WOODC.mid, 0);
  wbox('wood', SE, FB0 - 0.42, FB1 + 0.42, 1.13, 1.2, 0.24, FD, WOODC.mid, 0);
  /* 장작 받침과 장작 */
  for (const dz of [-0.2, 0.2]) { put('metal', box(0.3, 0.02, 0.02, xf + 0.12, 0.09, zc + dz), IRON); put('metal', box(0.02, 0.34, 0.02, xf - 0.03, 0.17, zc + dz), IRON); put('metal', sphere(0.028, xf - 0.03, 0.36, zc + dz, 8, 6), BRASS); }
  put('plain', cyl(0.055, 0.06, 0.62, 8, xf + 0.1, 0.15, zc, false, PI / 2), C(0x22140c)); put('plain', cyl(0.05, 0.05, 0.56, 8, xf + 0.19, 0.16, zc + 0.02, false, PI / 2 - 0.08), C(0x1a100a));
  put('plain', cyl(0.045, 0.05, 0.5, 8, xf + 0.14, 0.25, zc - 0.03, false, PI / 2 + 0.1, 0, 0.25), C(0x2a1a10));
  put('glow', box(0.2, 0.03, 0.5, xf + 0.14, 0.085, zc), [3.2, 0.75, 0.12]);
  bakeLight(xf + 0.12, 0.25, zc, C(0xff7a30), 0.12, { range: 1.6, soft: 0.02, shell: false });
  /* 선반 위: 거울과 시계, 촛대 */
  const my = 1.98, mw = 1.15, mh = 1.0, f = 0.07;
  wbox('metal', SE, zc - mw / 2 - f, zc + mw / 2 + f, my + mh / 2, my + mh / 2 + f, 0.05, FD, GOLD); wbox('metal', SE, zc - mw / 2 - f, zc + mw / 2 + f, my - mh / 2 - f, my - mh / 2, 0.05, FD, GOLD);
  wbox('metal', SE, zc - mw / 2 - f, zc - mw / 2, my - mh / 2, my + mh / 2, 0.05, FD, GOLD); wbox('metal', SE, zc + mw / 2, zc + mw / 2 + f, my - mh / 2, my + mh / 2, 0.05, FD, GOLD);
  put('mirror', planeGeo([xf - 0.02, my - mh / 2, zc - mw / 2], [0, 0, 1], [0, 1, 0], mw, mh, 1, 1));
  put('wood', box(0.1, 0.24, 0.18, xf - 0.1, 1.32, zc), WOODC.dark); put('glow', cyl(0.06, 0.06, 0.005, 20, xf - 0.153, 1.35, zc, false, 0, PI / 2), [0.75, 0.68, 0.5]);
  for (const dz of [-0.55, 0.55]) {
    put('metal', lathe([[0, 0], [0.045, 0], [0.04, 0.012], [0.012, 0.03], [0.014, 0.16], [0.03, 0.18], [0, 0.185]], 12, xf - 0.1, 1.2, zc + dz), BRASS);
    put('glow', cyl(0.011, 0.011, 0.12, 8, xf - 0.1, 1.44, zc + dz), [0.85, 0.8, 0.62]); put('glow', sphere(0.012, xf - 0.1, 1.52, zc + dz, 8, 6, 1, 1.8, 1), [5, 3, 1]);
    bakeLight(xf - 0.12, 1.54, zc + dz, WARM, 0.03, { range: 1.4, soft: 0.01 });
  }
  AOF.push([xf - 0.2, zc, 0.5, 1.0, 0.35]);
}

function bottle(x, y, z, kind, col) {
  const s = [[0.038, 0.19, 0.012, 0.1], [0.046, 0.15, 0.016, 0.06], [0.03, 0.25, 0.011, 0.08], [0.042, 0.12, 0.02, 0.1]][kind], r = s[0], h = s[1];
  put('glass', lathe([[0, 0], [r, 0], [r, h], [r * 0.75, h + r * 0.7], [s[2], h + r * 1.1], [s[2], h + r * 1.1 + s[3]], [s[2] * 1.25, h + r * 1.1 + s[3] + 0.006], [0, h + r * 1.1 + s[3] + 0.012]], 10, x, y, z), col);
  if (R() < 0.8) put('glass', cyl(r + 0.0015, r + 0.0015, h * 0.42, 10, x, y + h * 0.45, z, true), R() < 0.3 ? C(0x2a2018) : C(0xd8cca8));
}
const GLASSC = [C(0x12301c), C(0x7a3a0a), C(0x3a1c08), C(0x8a9488), C(0x5a1410), C(0xa86a14), C(0x1a2a30)];

function buildBar() {
  const bw = 1.9, zc = Z0 + 1.78, top = C(0x1c1a1a), woodA = WOODC.mid, woodB = WOODC.dark;
  /* 뒤쪽 진열장 */
  wbox('wood', SN, -bw, bw, 0, 0.98, 0.5, 0, woodA, 0); wbox('stone', SN, -bw - 0.04, bw + 0.04, 0.98, 1.02, 0.54, 0, top, 0);
  for (let i = -3; i <= 3; i++) wbox('wood', SN, i * 0.62 - 0.02, i * 0.62 + 0.02, 0.06, 0.94, 0.012, 0.5, woodB, 0);
  wbox('wood', SN, -bw, bw, 0, 0.08, 0.02, 0.5, woodB, 0);
  for (const sx of [-1, 1]) wbox('wood', SN, sx > 0 ? bw - 0.13 : -bw, sx > 0 ? bw : -bw + 0.13, 1.02, 2.62, 0.34, 0, woodA, 0);
  for (const x of [-0.6, 0.6]) wbox('wood', SN, x - 0.03, x + 0.03, 1.02, 2.62, 0.3, 0, woodA, 0);
  wbox('wood', SN, -bw - 0.08, bw + 0.08, 2.62, 2.8, 0.42, 0, woodA, 0); wbox('wood', SN, -bw - 0.03, bw + 0.03, 2.56, 2.62, 0.37, 0, woodB, 0);
  {                                                                // 은은한 호박색 뒷조명: 선반마다 아래에서 위로 스러진다
    const ys = [1.04, 1.5, 1.522, 1.97, 1.992, 2.56], g = planeGeo([-bw + 0.13, 1.04, Z0 + 0.035], [1, 0, 0], [0, 1, 0], 2 * bw - 0.26, 1.52, 1, 1, 1, 15);
    const P = g.attributes.position, c = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i); let t = 0;
      for (let k = 0; k < 6; k += 2) if (y >= ys[k] - 1e-4 && y <= ys[k + 1] + 0.03) t = clamp((y - ys[k]) / (ys[k + 1] - ys[k]), 0, 1);
      const v = 0.2 + 0.8 * Math.pow(1 - t, 1.6);
      c[i * 3] = 0.34 * v; c[i * 3 + 1] = 0.15 * v; c[i * 3 + 2] = 0.04 * v;
    }
    g.setAttribute('color', new T.BufferAttribute(c, 3)); put('glow', g);
  }
  for (const y of [1.5, 1.97]) wbox('wood', SN, -bw + 0.13, bw - 0.13, y, y + 0.022, 0.27, 0.03, woodB, 0);
  for (const y of [1.02, 1.522, 1.992]) for (let bay = -1; bay <= 1; bay++) {
    let x = bay * 1.2 - 0.47;
    while (x < bay * 1.2 + 0.48) { bottle(x + rnd(-0.01, 0.01), y, Z0 + rnd(0.13, 0.2), (R() * 4) | 0, GLASSC[(R() * GLASSC.length) | 0]); x += rnd(0.105, 0.15); }
  }
  bakeLight(0, 1.8, Z0 + 0.45, AMBER, 0.5, { range: 5, soft: 0.4, axis: [0, 0, 1], lobe: LOBE.wide });
  AOW.push([SN, -bw, bw, 0, 2.8, 0.55]); AOF.push([0, Z0 + 0.3, 2.1, 0.6, 0.5]);
  /* 앞쪽 카운터 */
  put('wood', box(3.3, 1.04, 0.5, 0, 0.52, zc), woodA);
  for (let i = -3; i <= 3; i++) put('wood', box(0.05, 0.9, 0.014, i * 0.5, 0.55, zc + 0.257), woodB);
  put('wood', box(3.3, 0.1, 0.014, 0, 0.05, zc + 0.257), woodB); put('wood', box(3.3, 0.07, 0.02, 0, 0.99, zc + 0.26), woodB);
  put('stone', box(3.5, 0.05, 0.68, 0, 1.065, zc + 0.02), top);
  put('metal', cyl(0.022, 0.022, 3.3, 12, 0, 0.2, zc + 0.37, false, 0, PI / 2), BRASS);
  for (const x of [-1.5, -0.5, 0.5, 1.5]) put('metal', cyl(0.012, 0.012, 0.13, 8, x, 0.2, zc + 0.31, false, PI / 2), BRASS);
  for (const x of [-1.25, -0.42, 0.42, 1.25]) {                     // 스툴
    const z = zc + 0.66;
    put('leather', cyl(0.19, 0.17, 0.08, 20, x, 0.78, z), C(0x5a1a14)); put('metal', cyl(0.03, 0.03, 0.72, 10, x, 0.38, z), BRASS);
    put('metal', lathe([[0, 0], [0.22, 0], [0.2, 0.018], [0.05, 0.04], [0, 0.04]], 20, x, 0, z), BRASS);
    put('metal', new T.TorusGeometry(0.15, 0.012, 6, 20).applyMatrix4(M4(x, 0.3, z, 0, PI / 2)), BRASS);
    AOF.push([x, z, 0.3, 0.3, 0.35]);
  }
  AOF.push([0, zc, 2.0, 0.55, 0.6]);
  /* 카운터 위: 잔, 병, 얼음 통, 초록 갓 스탠드 */
  for (let i = 0; i < 9; i++) { const x = -0.2 + (i % 5) * 0.085 + ((i / 5) | 0) * 0.04, z = zc - 0.12 + ((i / 5) | 0) * 0.09; put('clear', cyl(0.034, 0.028, 0.085, 12, x, 1.133, z, true), [1, 1, 1]); put('clear', cyl(0.027, 0.027, 0.006, 12, x, 1.094, z), [1, 1, 1]); }
  bottle(0.62, 1.09, zc - 0.05, 0, GLASSC[0]); bottle(0.75, 1.09, zc + 0.03, 1, GLASSC[1]); bottle(-0.7, 1.09, zc - 0.02, 2, GLASSC[5]);
  put('metal', lathe([[0, 0], [0.075, 0], [0.095, 0.17], [0.1, 0.175], [0.09, 0.18]], 16, -1.05, 1.09, zc), STEEL);
  put('metal', lathe([[0, 0], [0.07, 0], [0.065, 0.012], [0.012, 0.025], [0.01, 0.24]], 12, 1.35, 1.09, zc), BRASS);
  put('glow', cyl(0.035, 0.035, 0.2, 12, 1.35, 1.34, zc + 0.02, true, 0, PI / 2).scale(1, 1, 1), [0.25, 1.5, 0.5]);
  bakeLight(1.35, 1.28, zc + 0.03, C(0xd8ffc0), 0.035, { range: 1.3, axis: [0, -1, 0], lobe: LOBE.wide, soft: 0.01 });
  /* 카운터 위 작은 펜던트 셋 */
  for (const x of [-1.1, 0, 1.1]) {
    put('metal', cyl(0.004, 0.004, RH - 2.2, 6, x, (RH + 2.2) / 2, zc), IRON); put('metal', cyl(0.03, 0.045, 0.05, 12, x, 2.2, zc), BRASS);
    put('glow', sphere(0.075, x, 2.11, zc, 14, 10), [3.6, 2.5, 1.2]);
    bakeLight(x, 2.08, zc, WARM, 0.36, { range: 4.2, soft: 0.05, lobe: LOBE.wide, axis: [0, -1, 0] });
  }
}

function buildWallDecor() {
  /* 북쪽: 바 양옆 */
  sconce(SN, -2.4); sconce(SN, 2.4); sconce(SN, -4.75); sconce(SN, 4.75);
  picture(SN, -3.55, 1.82, 1.15, 0.85, 0); picture(SN, 3.55, 1.82, 1.15, 0.85, 1);
  /* 서쪽: 문 양옆 */
  sconce(SW, -2.15); sconce(SW, 2.45); sconce(SW, -0.35, 2.0);
  picture(SW, -3.5, 1.8, 0.75, 1.0, 2); picture(SW, -1.25, 1.8, 0.95, 0.72, 5); picture(SW, 3.45, 1.8, 0.8, 0.8, 4);
  /* 동쪽: 벽난로 양옆 */
  sconce(SE, -1.0); sconce(SE, 2.6); sconce(SE, -3.9);
  picture(SE, -2.45, 1.82, 1.2, 0.85, 6); picture(SE, 3.55, 1.8, 0.78, 1.0, 7);
  /* 남쪽: 닫힌 양문, 그림 */
  sconce(SS, -1.76, 1.72); sconce(SS, 1.55); sconce(SS, -4.6);
  picture(SS, -3.1, 1.8, 1.1, 0.8, 3);
  for (const sx of [-1, 1]) {
    wbox('wood', SS, sx > 0 ? 0.005 : -0.93, sx > 0 ? 0.93 : -0.005, 0, 2.32, 0.045, 0, WOODC.red, SS);
    for (const [ya, yb] of [[0.2, 1.0], [1.14, 2.14]]) wbox('wood', SS, sx * 0.47 - 0.3, sx * 0.47 + 0.3, ya, yb, 0.012, 0.045, WOODC.dark, SS);
    wbox('metal', SS, sx * 0.09 - 0.012, sx * 0.09 + 0.012, 1.0, 1.24, 0.05, 0.045, BRASS);
    wbox('trim', SS, sx > 0 ? 0.93 : -1.07, sx > 0 ? 1.07 : -0.93, 0, 2.46, 0.06, 0, WOODC.mid);
  }
  wbox('trim', SS, -1.07, 1.07, 2.32, 2.46, 0.06, 0, WOODC.mid);
  AOW.push([SS, -1.0, 1.0, 0, 2.4, 0.25]);
  /* 문 옆 슬롯머신 두 대(slots.js) 의 그늘과 간판 빛 */
  AOW.push([SS, 1.82, 3.18, 0, 1.76, 0.55]); AOF.push([2.5, 4.08, 0.85, 0.38, 0.55]);
  for (const x of [2.14, 2.86]) bakeLight(x, 1.55, 3.7, WARM, 0.1, { range: 2.2, axis: [0, -0.2, -1], lobe: LOBE.wide, soft: 0.04 });
}

/* ───────────── 테이블 ─────────────
 * 단면(타원 가장자리에서 안쪽으로 잰 거리 d): 레일 -0.09 … +0.07(꼭대기는 가장자리 바로 위, 펠트보다 6 cm 높다 — People.config 와
 * 같은 값이어야 팔이 레일에 제대로 얹힌다), 레이스트랙 +0.0685 … +0.178, 그 안쪽이 펠트 */
const RAIL_IN = 0.07, RAIL_OUT = 0.09, RAIL_TOP = 0.06;
const TRACK_OUT = RAIL_IN - 0.0015, TRACK_IN = 0.178, FELT_A = TA - TRACK_IN, FELT_B = TB - TRACK_IN, CUP_D = 0.123, CUP_R = 0.0395;
/* 펠트 인쇄의 자리: 베팅 라인은 홀 카드와 베팅 칩 사이, 가운데 문양은 보드와 내 베팅 자리 사이의 빈 곳 */
const BET_LINE = P3D.LINE;
const ORN_NEAR = spots.board(2).z + 0.05, ORN_FAR = seats[0].bet.z - 0.075;
const ORN_Z = (ORN_NEAR + ORN_FAR) / 2, ORN_S = clamp((ORN_FAR - ORN_NEAR) * 0.42 / 0.074, 0.35, 1);
const TRAY = { x: spots.tray.x, z: spots.tray.z, hx: 0.176, hz: 0.052, depth: 0.026 };
const cupHolders = [], CUP_ANGLES = [3, 46, 134, 177];
const FELTC = C(0x1b6b47), RAILC = C(0x3a1812);

function railProfile() {
  const p = [[RAIL_IN, TOP - 0.004]];
  for (let j = 0; j <= 20; j++) { const ph = j / 20 * PI, c = Math.cos(ph); p.push([c * (c > 0 ? RAIL_IN : RAIL_OUT), TOP + 0.0006 + (RAIL_TOP - 0.0006) * Math.pow(Math.sin(ph), 0.62)]); }
  p.push([-(RAIL_OUT + 0.002), TOP - 0.03], [-(RAIL_OUT - 0.012), TOP - 0.062]);
  return p;
}
const PED_X = TA * 0.52;
const PEDESTAL = [[0, 0], [0.33, 0], [0.34, 0.025], [0.3, 0.05], [0.13, 0.1], [0.085, 0.16], [0.11, 0.27], [0.125, 0.34], [0.09, 0.44], [0.07, 0.52], [0.1, 0.6], [0.19, 0.66], [0.2, 0.7]];
function feltDisc(seg) {
  const g = new T.CircleGeometry(1, seg); g.rotateX(-PI / 2); g.scale(FELT_A, 1, FELT_B); g.translate(0, TOP, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (2 * TA), 0.5 - p.getZ(i) / (2 * TB));
  return g;
}
/* 랙에 세워 꽂힌 칩 한 닢(축 = z). 옆면은 8 등분 줄무늬를 정점 색으로 */
function chipOnEdge(x, y, z, th, col, ph) {
  const rr = 0.0195, seg = 16, pos = [], nor = [], colr = [], ivory = [0.78, 0.74, 0.62];
  for (let i = 0; i < seg; i++) {
    const a0 = ph + i / seg * TAU, a1 = ph + (i + 1) / seg * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1), cc = i & 1 ? ivory : col;
    const q = [[c0, s0, 0], [c1, s1, 0], [c1, s1, 1], [c0, s0, 0], [c1, s1, 1], [c0, s0, 1]];
    for (const v of q) { pos.push(x + v[0] * rr, y + v[1] * rr, z + (v[2] - 0.5) * th); nor.push(v[0], v[1], 0); colr.push(cc[0], cc[1], cc[2]); }
    for (const zz of [1, 0]) {                                      // 앞뒤 마구리
      const tri = zz ? [[0, 0], [c0, s0], [c1, s1]] : [[0, 0], [c1, s1], [c0, s0]];
      for (const v of tri) { pos.push(x + v[0] * rr, y + v[1] * rr, z + (zz - 0.5) * th); nor.push(0, 0, zz ? 1 : -1); colr.push(col[0], col[1], col[2]); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(colr, 3));
  return g;
}

function buildMainTable() {
  put('tFelt', feltDisc(128));
  put('tTrack', loft([[TRACK_IN, TOP + 0.0006], [TRACK_OUT - 0.004, TOP + 0.0006]], 256, 8));
  put('tMetal', loft([[TRACK_IN + 0.0024, TOP + 0.0001], [TRACK_IN + 0.0014, TOP + 0.0015], [TRACK_IN - 0.0002, TOP + 0.0019], [TRACK_IN - 0.0016, TOP + 0.0007]], 256, 1), mulC(BRASS, 0.8));
  put('tRail', loft(railProfile(), 256, 36));
  put('tWood', loft([[-(RAIL_OUT - 0.014), TOP - 0.06], [-(RAIL_OUT - 0.018), TOP - 0.14], [-0.02, TOP - 0.15]], 96, 10), WOODC.mid);
  {
    const g = new T.CylinderGeometry(1, 1, 0.02, 144).applyMatrix4(M4(0, TOP - 0.068, 0, 0, 0, 0, TA + RAIL_OUT - 0.016, 1, TB + RAIL_OUT - 0.016)), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < -0.2) p.setZ(i, p.getZ(i) + dent(p.getX(i), p.getZ(i)));
    put('tWood', g, WOODC.dark);
  }
  for (const sx of [-PED_X, PED_X]) put('tWood', lathe(PEDESTAL, 28, sx, 0, 0), WOODC.mid);
  put('tWood', box(2 * PED_X - 0.2, 0.07, 0.1, 0, 0.14, 0), WOODC.dark);
  AOF.push([0, 0, TA + 0.5, TB + 0.5, 0.75]);

  /* 컵홀더: 레이스트랙에 매립. 의자 정면과 딜러 쪽은 비우고 옆 사람과의 사이에만 둔다 → 5인·9인 어느 의자의 카드·베팅·칩·버튼·깐 패
     자리와도, 쉬는 손과도 1 cm 넘게 떨어지고, 내 카드를 쪼는 화면에도 걸리지 않는다(내 쉬는 손은 people.js 가 이 자리를 피해 얹는다) */
  for (const deg of CUP_ANGLES) {
    const a = deg * PI / 180, p = V((TA - CUP_D) * Math.cos(a), TOP, (TB - CUP_D) * Math.sin(a));
    cupHolders.push(p);
    put('tMetal', new T.RingGeometry(CUP_R - 0.0005, CUP_R + 0.0075, 40).applyMatrix4(M4(p.x, TOP + 0.001, p.z, 0, -PI / 2)), STEEL);
    /* 안쪽: 새틴 스테인리스. 금속 반사 대신 위가 밝고 바닥이 어두운 색으로 깊이를 준다(등 바로 아래라 반사할 것이 없다) */
    const wall = flip(cyl(CUP_R, CUP_R - 0.004, 0.06, 40, p.x, TOP - 0.03, p.z, true)), P = wall.attributes.position, c = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { const t = clamp((P.getY(i) - (TOP - 0.06)) / 0.06, 0, 1), v = 0.035 + 0.2 * t * t * t; c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v * 1.04; }
    wall.setAttribute('color', new T.BufferAttribute(c, 3));
    put('tChips', wall);
    put('tChips', new T.CircleGeometry(CUP_R - 0.004, 24).applyMatrix4(M4(p.x, TOP - 0.06, p.z, 0, -PI / 2)), [0.03, 0.03, 0.032]);
  }

  /* 딜러 칩 트레이: 펠트·레이스트랙을 파고 들어간 랙 */
  const { x: tx, z: tz, hx, hz, depth } = TRAY, alu = C(0x30302f), yf = TOP - depth;
  for (const sg of [-1, 1]) {
    /* 테두리는 펠트와 거의 같은 높이(0.8 mm): 바로 앞 번 카드·덱이 살짝 걸쳐도 뚫고 올라오지 않는다 */
    put('tMetal', box(2 * hx + 0.012, 0.003, 0.006, tx, TOP - 0.0007, tz + sg * (hz + 0.002)), mulC(STEEL, 0.75));
    put('tMetal', box(0.006, 0.003, 2 * hz, tx + sg * (hx + 0.002), TOP - 0.0007, tz), mulC(STEEL, 0.75));
    put('tMetal', box(2 * hx, depth, 0.002, tx, TOP - depth / 2, tz + sg * (hz - 0.001)), alu);                          // 안벽
    put('tMetal', box(0.002, depth, 2 * hz, tx + sg * (hx - 0.001), TOP - depth / 2, tz), alu);
  }
  put('tMetal', box(2 * hx, 0.002, 2 * hz, tx, yf, tz), mulC(alu, 0.7));
  const rows = 8, pitch = 2 * hx / rows, den = (window.Chips && Chips.DENOMS) || [[5, '#b3262b'], [25, '#1f7a4d'], [100, '#2a2622'], [500, '#5b3a8c'], [1000, '#c9a13a']];
  const rowDen = [0, 0, 1, 1, 2, 2, 3, 4];
  for (let i = 1; i < rows; i++) put('tMetal', box(0.0018, 0.011, 2 * hz - 0.004, tx - hx + i * pitch, yf + 0.0065, tz), alu);
  for (let i = 0; i < rows; i++) {
    const col = C(den[Math.min(rowDen[i], den.length - 1)][1]), n = [27, 20, 27, 15, 23, 27, 11, 6][i], cx = tx - hx + (i + 0.5) * pitch;
    for (let k = 0; k < n; k++) put('tChips', chipOnEdge(cx + rnd(-0.0006, 0.0006), yf + 0.0012 + 0.0195, tz - hz + 0.004 + (k + 0.5) * 0.00345, 0.0033, col, R() * TAU));
  }
}

/* ───────────── 펜던트(당구등 모양: 황동 봉에 갓 셋) ───────────── */
const SHADE = [[0.215, 0], [0.207, 0.035], [0.175, 0.105], [0.12, 0.185], [0.062, 0.245], [0.04, 0.275], [0.036, 0.3]];
/* 갓 안쪽(흰 법랑)의 밝기: 전구 둘레가 가장 밝고 테두리로 갈수록 떨어진다 */
const SHADE_IN = [[0.3, 0.2, 0.1], [0.46, 0.33, 0.17], [1.1, 0.82, 0.46], [2.5, 1.9, 1.1], [2.3, 1.7, 0.95], [1.4, 1.0, 0.5], [0.9, 0.6, 0.3]];
function pendant(m, k, beamY) {
  const yb = 2.47;
  for (const x of [-0.5, 0.5]) { putM('metal', cyl(0.008, 0.008, beamY - yb, 8, x, (beamY + yb) / 2, 0), m, BRASS); putM('metal', cyl(0.05, 0.05, 0.02, 16, x, beamY - 0.01, 0), m, BRASS); }
  putM('metal', cyl(0.014, 0.014, 1.38, 12, 0, yb, 0, false, 0, PI / 2), m, BRASS);
  for (const x of [-0.69, 0.69]) putM('metal', sphere(0.026, x, yb, 0, 10, 8), m, BRASS);
  for (const x of [-0.5, 0, 0.5]) {
    putM('metal', cyl(0.007, 0.007, yb - 2.34, 6, x, (yb + 2.34) / 2, 0), m, BRASS);
    putM('metal', cyl(0.03, 0.042, 0.055, 14, x, 2.335, 0), m, BRASS);
    putM('enamel', lathe(SHADE, 32, x, 2.04, 0), m);
    putM('glow', flip(latheC(SHADE.map(p => [p[0] - 0.004, p[1]]), SHADE_IN.map(c => mulC(c, k)), 32, x, 2.04, 0)), m);
    putM('metal', new T.TorusGeometry(0.215, 0.005, 6, 40).applyMatrix4(M4(x, 2.04, 0, 0, PI / 2)), m, BRASS);
    putM('glow', sphere(0.036, x, 2.14, 0, 14, 10), m, [11 * k, 8 * k, 4.4 * k]);
  }
}

/* ───────────── 가구 ───────────── */
function chair(m, col) {
  for (const [x, z] of [[-0.2, 0.19], [0.2, 0.19], [-0.2, -0.2], [0.2, -0.2]]) putM('wood', box(0.045, 0.45, 0.045, x, 0.225, z), m, WOODC.dark);
  putM('wood', box(0.5, 0.05, 0.48, 0, 0.44, 0), m, WOODC.dark);
  putM('leather', box(0.48, 0.09, 0.46, 0, 0.505, 0.005), m, col);
  for (const x of [-0.225, 0.225]) putM('wood', box(0.045, 0.66, 0.045, x, 0.77, -0.245, 0, -0.12), m, WOODC.dark);
  putM('leather', box(0.41, 0.46, 0.06, 0, 0.83, -0.24, 0, -0.12), m, col);
  putM('wood', box(0.5, 0.07, 0.06, 0, 1.1, -0.285, 0, -0.12), m, WOODC.dark);
}
function armchair(m, col) {
  const c2 = mulC(col, 1.15);
  for (const [x, z] of [[-0.36, 0.34], [0.36, 0.34], [-0.36, -0.34], [0.36, -0.34]]) putM('wood', box(0.07, 0.1, 0.07, x, 0.05, z), m, WOODC.black);
  putM('leather', box(0.86, 0.28, 0.8, 0, 0.24, 0), m, col);
  putM('leather', box(0.56, 0.15, 0.6, 0, 0.45, 0.07), m, c2);
  putM('leather', box(0.86, 0.6, 0.2, 0, 0.68, -0.32, 0, -0.1), m, col);
  putM('leather', cyl(0.11, 0.11, 0.86, 12, 0, 0.99, -0.36, false, 0, PI / 2), m, col);
  for (const x of [-0.36, 0.36]) { putM('leather', box(0.15, 0.34, 0.74, x, 0.53, 0.02), m, col); putM('leather', cyl(0.095, 0.095, 0.74, 12, x, 0.71, 0.02, false, PI / 2), m, col); }
}
function sideTable(x, z, lampK) {
  put('wood', lathe([[0, 0], [0.2, 0], [0.2, 0.02], [0.05, 0.05], [0.035, 0.3], [0.05, 0.52], [0.3, 0.55], [0.3, 0.58], [0, 0.58]], 20, x, 0, z), WOODC.mid);
  AOF.push([x, z, 0.4, 0.4, 0.4]);
  if (!lampK) return;
  put('metal', lathe([[0, 0], [0.075, 0], [0.07, 0.015], [0.02, 0.04], [0.035, 0.12], [0.015, 0.2], [0.012, 0.36]], 14, x, 0.58, z), BRASS);
  lampShade(0.1, 0.17, 0.2, x, 1.0, z, 0.88 * lampK);
  bakeLight(x, 1.02, z, WARM, 0.42 * lampK, { range: 4.4, soft: 0.06, lobe: LOBE.sconce });
}
/* 다른 테이블(빈 자리): 같은 모양을 낮은 해상도로, 조명은 굽는다 */
function farTable(cx, cz, ry, k) {
  const m = M4(cx, 0, cz, ry);
  putM('cloth', feltDisc(48), m, FELTC);
  putM('wood', loft([[TRACK_IN, TOP + 0.0006], [TRACK_OUT - 0.004, TOP + 0.0006]], 56, 8), m, WOODC.red);
  putM('leather', loft(railProfile(), 56, 14), m, RAILC);
  putM('wood', loft([[-(RAIL_OUT - 0.014), TOP - 0.06], [-(RAIL_OUT - 0.018), TOP - 0.14], [-0.02, TOP - 0.15]], 40, 10), m, WOODC.mid);
  for (const sx of [-PED_X, PED_X]) putM('wood', lathe(PEDESTAL, 14, sx, 0, 0), m, WOODC.mid);
  for (const deg of [35, 90, 145, 215, 270, 325]) {
    const a = deg * PI / 180, px = Math.cos(a) * (TA + 0.2), pz = Math.sin(a) * (TB + 0.2);
    chairAt(m, px, pz, Math.atan2(-px, -pz) + rnd(-0.15, 0.15));
  }
  pendant(M4(cx, 0, cz, ry), k, RH);
  const cs = Math.abs(Math.cos(ry)), sn = Math.abs(Math.sin(ry));
  bakeLight(cx, 2.02, cz, WARM, 1.1 * k, { range: 5.2, soft: 0.12, axis: [0, -1, 0], lobe: LOBE.down });
  bakeLight(cx, 2.3, cz, WARM, 0.25 * k, { range: 3, soft: 0.2, lobe: LOBE.cos, props: false });        // 갓 위로 새는 빛(천장)
  AOF.push([cx, cz, (TA + 0.4) * cs + (TB + 0.4) * sn, (TA + 0.4) * sn + (TB + 0.4) * cs, 0.7]);
}
/* 블랙잭 테이블(왼쪽 옆): 딜러 쪽이 곧고 손님 쪽이 둥근 D 자. 로컬 좌표는 우리 테이블과 같다(+z 손님 쪽). 펠트와 그 위 물건은 blackjack.js */
const BJ = { x: -3.6, z: 2.45, ry: PI / 2 };
function bjEdge(o) {                                                // o 만큼 안쪽으로 들인 둥근 가장자리의 점들 [x, z]
  const p = [[1.05 - o, -0.56 + o]];
  for (let i = 0; i <= 48; i++) { const t = i / 48 * PI; p.push([(1.05 - o) * Math.cos(t), -0.36 + (0.97 - o) * Math.sin(t)]); }
  p.push([-1.05 + o, -0.56 + o]);
  return p;
}
function bjShape(o) { const s = new T.Shape(); bjEdge(o).forEach(([x, z], i) => { if (i) s.lineTo(x, -z); else s.moveTo(x, -z); }); s.closePath(); return s; }
function bjTable(cx, cz, ry, k) {
  const m = M4(cx, 0, cz, ry);
  const top = new T.ExtrudeGeometry(bjShape(-0.03), { depth: 0.075, bevelEnabled: false }); top.rotateX(-PI / 2); top.translate(0, TOP - 0.077, 0);
  put('tWood', top.applyMatrix4(m), WOODC.dark);
  const rail = new T.TubeGeometry(new T.CatmullRomCurve3(bjEdge(-0.02).map(p => V(p[0], 0, p[1]))), 120, 0.052, 14);
  rail.scale(1, 0.8, 1); rail.translate(0, TOP + 0.008, 0);
  putM('leather', rail, m, RAILC);
  for (const sx of [-0.5, 0.5]) put('tWood', lathe(PEDESTAL, 20, sx, 0, -0.05).applyMatrix4(m), WOODC.mid);
  for (const deg of [22, 57, 123, 158]) { const a = deg * PI / 180, px = Math.cos(a) * 1.38, pz = -0.36 + Math.sin(a) * 1.32; chairAt(m, px, pz, Math.atan2(-px, -pz - 0.3)); }
  pendant(M4(cx, 0, cz, ry), k, RH);
  bakeLight(cx, 2.02, cz, WARM, 1.1 * k, { range: 5.2, soft: 0.12, axis: [0, -1, 0], lobe: LOBE.down });
  bakeLight(cx, 2.3, cz, WARM, 0.25 * k, { range: 3, soft: 0.2, lobe: LOBE.cos, props: false });
  AOF.push([cx, cz, 0.95, 1.4, 0.7]);
}
/* 카운터(문 왼쪽 벽 앞): 앞판과 윗면, 황동 기둥에 걸린 간판 틀. 로컬 좌표는 테이블들과 같다(+z 손님 쪽). 간판 글씨·칩·직원은 counter.js */
const CAGE = { x: -1.76, z: 3.2, ry: PI };
function cage() {
  const m = M4(CAGE.x, 0, CAGE.z, CAGE.ry), b = (n, sx, sy, sz, x, y, z, c) => putM(n, box(sx, sy, sz, x, y, z), m, c);
  b('wood', 1.2, TOP - 0.05, 0.05, 0, (TOP - 0.05) / 2, 0.34, WOODC.mid);
  for (const x of [-0.58, 0.58]) b('wood', 0.05, TOP - 0.05, 0.78, x, (TOP - 0.05) / 2, -0.06, WOODC.mid);
  for (const x of [-0.4, 0, 0.4]) { b('wood', 0.33, 0.5, 0.014, x, 0.4, 0.371, WOODC.dark); b('metal', 0.29, 0.006, 0.004, x, 0.63, 0.38, BRASS); }
  b('wood', 1.24, 0.09, 0.07, 0, 0.045, 0.345, WOODC.dark);
  b('tWood', 1.28, 0.048, 0.9, 0, TOP - 0.026, -0.04, WOODC.dark); b('metal', 1.28, 0.012, 0.008, 0, TOP - 0.026, 0.413, BRASS);
  for (const x of [-0.59, 0.59]) { putM('metal', cyl(0.014, 0.014, 1.2, 12, x, TOP + 0.6, 0.02), m, BRASS); putM('metal', cyl(0.028, 0.034, 0.02, 14, x, TOP + 0.008, 0.02), m, BRASS); putM('metal', sphere(0.024, x, 2.15, 0.02, 12, 8), m, BRASS); }
  b('wood', 1.24, 0.24, 0.05, 0, 2.03, 0.02, WOODC.dark);
  for (const x of [-0.45, 0.45]) { putM('glow', sphere(0.028, x, 1.885, 0.02, 12, 8), m, [6, 4.4, 2.3]); putM('metal', cyl(0.016, 0.024, 0.03, 10, x, 1.912, 0.02), m, BRASS); }
  bakeLight(CAGE.x, 1.86, CAGE.z - 0.05, WARM, 0.55, { range: 3.6, soft: 0.06, axis: [0, -1, 0], lobe: LOBE.wide });
  AOF.push([CAGE.x, CAGE.z + 0.05, 0.72, 0.55, 0.65]);
}
const CHAIRC = C(0x4a1814);
function chairAt(parent, x, z, ry) { chair(M4(x, 0, z, ry).premultiply(parent), CHAIRC); }

function buildFurniture() {
  /* 다른 테이블 둘 */
  farTable(3.95, -2.55, PI / 2, 0.5); bjTable(BJ.x, BJ.z, BJ.ry, 0.38); cage();
  /* 북서쪽 구석: 안락의자와 스탠드 */
  const club = C(0x5a2016);
  armchair(M4(-4.75, 0, -2.85, PI / 2 + 0.25), club); armchair(M4(-3.55, 0, -4.1, 0.15), club); sideTable(-4.8, -4.05, 1);
  AOF.push([-4.75, -2.85, 0.75, 0.75, 0.6], [-3.55, -4.1, 0.75, 0.75, 0.6]);
  /* 벽난로 앞 */
  const green = C(0x1c3a2a);
  armchair(M4(3.95, 0, -0.45, 0.85), green); armchair(M4(3.95, 0, 2.05, PI - 0.85), green); sideTable(3.45, 0.8, 0);
  AOF.push([3.95, -0.45, 0.75, 0.75, 0.6], [3.95, 2.05, 0.75, 0.75, 0.6]);
  put('clear', cyl(0.034, 0.028, 0.085, 12, 3.4, 0.625, 0.86, true), [1, 1, 1]); bottle(3.52, 0.58, 0.74, 3, GLASSC[1]);
  /* 남쪽 벽 책장 */
  const b0 = 3.3, b1 = 5.3, bh = 2.5, bd = 0.36;
  wbox('wood', SS, b0, b0 + 0.05, 0, bh, bd, 0, WOODC.mid, 0); wbox('wood', SS, b1 - 0.05, b1, 0, bh, bd, 0, WOODC.mid, 0);
  wbox('wood', SS, (b0 + b1) / 2 - 0.025, (b0 + b1) / 2 + 0.025, 0, bh, bd, 0, WOODC.mid, 0);
  wbox('wood', SS, b0 - 0.05, b1 + 0.05, bh, bh + 0.12, bd + 0.05, 0, WOODC.mid, 0); wbox('wood', SS, b0, b1, 0, 0.12, bd, 0, WOODC.dark, 0);
  wbox('plain', SS, b0, b1, 0, bh, 0.02, 0, C(0x1a100a));
  const bookC = [0x5a1a1a, 0x1e3a2c, 0x1c2a4a, 0x4a3018, 0x7a6a48, 0x2a2a2a, 0x6a2a14, 0x3a4a3a].map(C);
  for (let sh = 0; sh < 6; sh++) {
    const y = 0.12 + sh * 0.395;
    if (sh) wbox('wood', SS, b0, b1, y - 0.025, y, bd - 0.02, 0, WOODC.dark, 0);
    for (const [xa, xb] of [[b0 + 0.06, (b0 + b1) / 2 - 0.035], [(b0 + b1) / 2 + 0.035, b1 - 0.06]]) {
      let x = xa;
      while (x < xb - 0.06) {
        const w = rnd(0.024, 0.055), hh = rnd(0.21, 0.33), dd = rnd(0.16, 0.22);
        if (R() < 0.08) { x += rnd(0.05, 0.14); continue; }
        wbox('plain', SS, x, x + w, y, y + hh, dd, 0.06 + rnd(0, 0.03), bookC[(R() * bookC.length) | 0]);
        x += w + 0.002;
      }
    }
  }
  AOW.push([SS, b0, b1, 0, bh, 0.5]); AOF.push([(b0 + b1) / 2, Z1 - 0.2, 1.2, 0.5, 0.5]);
  /* 남서쪽 구석: 콘솔(블랙잭 테이블 끝 의자에 닿지 않게) */
  wbox('wood', SS, -5.1, -4.0, 0.78, 0.83, 0.4, 0, WOODC.mid, 0); for (const x of [-5.02, -4.08]) for (const o of [0.04, 0.32]) wbox('wood', SS, x - 0.025, x + 0.025, 0, 0.78, 0.05, o, WOODC.dark, 0);
  AOF.push([-4.55, Z1 - 0.2, 0.75, 0.4, 0.4]);
}

/* ───────────── 우리 테이블 위 펜던트 ─────────────
 * 가운데 들보(z = 0)에 매단다. 실제 빛은 buildLights 의 스포트 하나가 낸다 */
function buildMainPendant() {
  pendant(M4(0, 0, 0), 1, RH - 0.17);
  bakeLight(0, 2.32, 0, WARM, 0.2, { range: 3.2, soft: 0.25, lobe: LOBE.cos, props: false });       // 갓 위로 새는 빛(천장·들보)
}

/* ───────────── 재질과 메시 만들기 ───────────── */
const MAT = {}, MESH = {}, L = {};
const GLOW_FLAG = { value: 1 };                                   // 0 이면 광원 표시를 쓰지 않는다(환경맵을 굽는 RGBE 타깃에서는 알파가 지수라서)
/* 정점 속성 bake(구운 조명 × 표면색)를 방사광으로 더한다 */
/* 보조광(방향광)의 거울 반사를 뺀다: 걸어가며 낮게 비스듬히 보는 의자 등받이 윗면·몰딩이 하얗게 뜬다 */
const noSheen = f => f.replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin.replace(/(getDirectionalDirectLightIrradiance\([\s\S]*?)(RE_Direct\( directLight, geometry, material, reflectedLight \);)/, '$1{ vec3 sp0 = reflectedLight.directSpecular; $2 reflectedLight.directSpecular = sp0; }'));
const dull = mat => { mat.onBeforeCompile = sh => { sh.fragmentShader = noSheen(sh.fragmentShader); }; return mat; };
function bakePatch(mat, sheen) {
  if (sheen === false) mat.customProgramCacheKey = () => 'bake0';
  mat.onBeforeCompile = sh => {
    if (sheen === false) sh.fragmentShader = noSheen(sh.fragmentShader);
    sh.vertexShader = 'attribute vec3 bake;\nvarying vec3 vBake;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvBake = bake;');
    sh.fragmentShader = 'varying vec3 vBake;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vBake * diffuseColor.rgb;');
  };
  return keep(mat);
}
/* 세계 좌표로 트레이 자리(와 컵홀더 구멍)를 파낸다. 펠트는 직조 디테일을 따로 타일링한다 */
function holePatch(mat, o) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTray = { value: new T.Vector4(TRAY.x, TRAY.z, TRAY.hx, TRAY.hz) };
    sh.uniforms.uCups = { value: cupHolders.map(p => new T.Vector2(p.x, p.z)) };
    sh.uniforms.tWeave = { value: TX.weave }; sh.uniforms.uWeave = { value: new T.Vector2(2 * TA / 0.064, 2 * TB / 0.064) };
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    let f = 'varying vec3 vWp;\nuniform vec4 uTray;\nuniform vec2 uCups[' + cupHolders.length + '];\nuniform sampler2D tWeave;\nuniform vec2 uWeave;\n' + sh.fragmentShader;
    f = f.replace('#include <map_fragment>',
      (o.cups ? 'for (int i = 0; i < ' + cupHolders.length + '; i++) { vec2 dc = vWp.xz - uCups[i]; if (dot(dc, dc) < ' + (CUP_R * CUP_R).toFixed(6) + ') discard; }\n' : '') +
      'vec2 dT = abs(vWp.xz - uTray.xy) - uTray.zw;\n\tif (max(dT.x, dT.y) < 0.0) discard;\n\t#include <map_fragment>\n' +
      (o.weave ? '\tdiffuseColor.rgb *= texture2D(tWeave, vUv * uWeave).rgb * 1.22;\n' : ''));
    if (o.weave) f = f.replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replace(/texture2D\( normalMap, vUv \)/g, 'texture2D( normalMap, vUv * uWeave )'));
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'hole' + (o.cups ? 1 : 0) + (o.weave ? 1 : 0);
  return keep(mat);
}
Batch.prototype.mesh = function (name, mat, o) {
  o = o || {};
  const g = keep(new T.BufferGeometry()), n = this.count;
  g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2));
  if (mat.vertexColors) g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
  if (o.lightmap) {
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) surfUV2(this.s[i] || SF, this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], a, i * 2);
    g.setAttribute('uv2', new T.BufferAttribute(a, 2));
  }
  if (o.bake) {
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const c = bakeAt(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], this.n[i * 3], this.n[i * 3 + 1], this.n[i * 3 + 2], false); a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
    g.setAttribute('bake', new T.BufferAttribute(a, 3));
  }
  g.setIndex(this.i);
  const m = new T.Mesh(g, mat);
  m.name = 'scene:' + name; m.matrixAutoUpdate = false; m.receiveShadow = !!o.receive; m.castShadow = !!o.cast;
  if (o.order) m.renderOrder = o.order;
  scene.add(m); MESH[name] = m;
  this.p = this.n = this.u = this.c = this.i = this.s = null;
  return m;
};

function buildMeshes() {
  const S = (p, k) => keep(new (k || T.MeshStandardMaterial)(p));
  TX.wood.repeat.set(1.15, 2.3); TX.carpet.repeat.set(1 / 1.6, 1 / 1.6); TX.paper.repeat.set(1 / 0.6, 1 / 1.2); TX.wain.repeat.set(1 / 0.8, 1 / WAIN); TX.leatherN.repeat.set(9, 9);
  const lm = { lightMap: TX.lm, lightMapIntensity: LM_MAX, aoMap: TX.ao };
  /* 방 껍데기(라이트맵) */
  MAT.carpet = S(Object.assign({ map: TX.carpet, roughness: 1, envMapIntensity: 0.25 }, lm));
  MAT.paper = S(Object.assign({ map: TX.paper, roughness: 0.92, envMapIntensity: 0.2 }, lm));
  MAT.wain = dull(S(Object.assign({ map: TX.wain, roughness: 0.5, envMapIntensity: 0.35 }, lm)));
  MAT.ceil = S(Object.assign({ vertexColors: true, roughness: 1, envMapIntensity: 0.2 }, lm));
  MAT.trim = dull(S(Object.assign({ map: TX.wood, vertexColors: true, roughness: 0.45, envMapIntensity: 0.4 }, lm)));
  /* 가구(정점에 구운 조명) */
  MAT.wood = bakePatch(new T.MeshStandardMaterial({ map: TX.wood, vertexColors: true, roughness: 0.42, envMapIntensity: 0.6 }), false);
  MAT.plain = bakePatch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.4 }));
  MAT.leather = bakePatch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, normalMap: TX.leatherN, normalScale: new T.Vector2(0.5, 0.5), envMapIntensity: 0.8 }), false);
  MAT.cloth = bakePatch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: T.DoubleSide, envMapIntensity: 0.3 }));
  MAT.metal = bakePatch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 1 }));
  MAT.stone = bakePatch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, envMapIntensity: 1.1 }));
  MAT.glass = bakePatch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, envMapIntensity: 1.6 }));
  MAT.pics = bakePatch(new T.MeshStandardMaterial({ map: TX.pics, roughness: 0.55, envMapIntensity: 0.3 }));
  MAT.enamel = bakePatch(new T.MeshStandardMaterial({ color: 0x0f3a24, roughness: 0.2, emissive: 0x0b3a1c, emissiveIntensity: 0.5, envMapIntensity: 1 }));
  MAT.mirror = S({ color: 0xc8c4b8, roughness: 0.05, metalness: 1, envMapIntensity: 1.1 });
  MAT.clear = S({ color: 0xffffff, transparent: true, opacity: 0.2, roughness: 0.04, depthWrite: false, envMapIntensity: 2.2, side: T.DoubleSide });
  /* 빛나는 면: 정점 색이 곧 밝기(1 을 넘으면 톤 매핑에서 하얗게 탄다). 밝기에 따라 광원 표시(알파)를 남겨 블룸이 번지게 한다 */
  MAT.glow = keep(new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false }));
  MAT.glow.onBeforeCompile = sh => {
    sh.uniforms.uFlag = GLOW_FLAG;
    sh.fragmentShader = 'uniform float uFlag;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n\tgl_FragColor.a = mix(gl_FragColor.a, 1.0 - clamp((max(vColor.r, max(vColor.g, vColor.b)) - 1.4) * 0.26, 0.0, 1.0), uFlag);');
  };
  MAT.glow.customProgramCacheKey = () => 'scene-glow';
  /* 테이블(실제 광원 + 그림자) */
  MAT.tFelt = holePatch(new T.MeshStandardMaterial({ map: TX.felt, normalMap: TX.weaveN, normalScale: new T.Vector2(0.55, 0.55), roughness: 0.94, envMapIntensity: 0.35 }), { weave: true });
  MAT.tTrack = holePatch(new T.MeshStandardMaterial({ map: TX.track, roughnessMap: TX.trackORM, metalnessMap: TX.trackORM, roughness: 1.15, metalness: 1, envMapIntensity: 0.9 }), { cups: true });      // 광택이 세면 내 앞 나무에 등이 하얗게 번져 비친다
  MAT.tRail = S({ map: TX.rail, normalMap: TX.railN, normalScale: new T.Vector2(0.8, 0.8), roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.42, envMapIntensity: 0.9 }, T.MeshPhysicalMaterial);
  MAT.tMetal = S({ vertexColors: true, roughness: 0.28, metalness: 1 });
  MAT.tWood = S({ map: TX.wood, vertexColors: true, roughness: 0.5, envMapIntensity: 0.45 });
  MAT.tChips = S({ vertexColors: true, roughness: 0.48 });

  const sh = { lightmap: true };
  bat('carpet').mesh('carpet', MAT.carpet, { lightmap: true, receive: true });
  for (const n of ['paper', 'wain', 'ceil', 'trim']) bat(n).mesh(n, MAT[n], sh);
  for (const n of ['wood', 'plain', 'leather', 'cloth', 'metal', 'stone', 'glass', 'pics', 'enamel']) if (batches[n]) bat(n).mesh(n, MAT[n], { bake: true });
  bat('mirror').mesh('mirror', MAT.mirror); bat('glow').mesh('glow', MAT.glow); bat('clear').mesh('clear', MAT.clear, { order: 5 });
  bat('tFelt').mesh('tFelt', MAT.tFelt, { receive: true });
  bat('tTrack').mesh('tTrack', MAT.tTrack, { receive: true });
  bat('tRail').mesh('tRail', MAT.tRail, { receive: true });
  bat('tMetal').mesh('tMetal', MAT.tMetal, { receive: true });
  bat('tWood').mesh('tWood', MAT.tWood, { receive: true, cast: true });
  bat('tChips').mesh('tChips', MAT.tChips, { receive: true });
  /* 사람·테이블을 먼저, 방은 나중에 그린다: 가려질 벽과 가구를 헛되이 칠하지 않게 */
  for (const n of ['carpet', 'paper', 'wain', 'ceil', 'trim', 'wood', 'plain', 'leather', 'cloth', 'metal', 'stone', 'glass', 'pics', 'enamel', 'mirror', 'glow']) if (MESH[n]) MESH[n].renderOrder = 1;
}

/* ───────────── 조명 ─────────────
 * 실제 광원은 다섯: 반구(바탕), 펜던트 스포트(주광·그림자), 찬 보조광, 바 쪽 역광, 벽난로 불빛. 나머지는 모두 구운 빛. */
function buildLights() {
  L.hemi = new T.HemisphereLight(0xd2c6b4, 0x6a4a36, 0.5);
  /* 주광: 갓 안에서 아래로. 원뿔은 넓게(얼굴까지 닿도록) 잡되 그림자 지도는 focus 로 테이블 둘레에만 집중시킨다 */
  L.key = new T.SpotLight(0xffe0b6, 1.5, 7.5, 1.5, 0.82, 1.3);
  L.key.position.set(0, 2.14, 0); L.key.target.position.set(0, TOP, 0);
  L.key.castShadow = true; L.key.shadow.mapSize.set(2048, 2048);
  L.key.shadow.camera.near = 0.35; L.key.shadow.focus = 0.545;
  L.key.shadow.bias = -0.00006; L.key.shadow.normalBias = 0.0012;
  L.fill = new T.DirectionalLight(0x93a8cc, 0.22); L.fill.position.set(-2.5, 3.2, 5.5);
  L.bar = new T.PointLight(0xffb468, 0.16, 8.5, 1.6); L.bar.position.set(0, 2.2, Z0 + 2.3);
  L.fire = new T.PointLight(0xff8a40, 0.55, 9, 1.5); L.fire.position.set(X1 - 0.9, 0.6, 0.8);
  L.fire.userData.base = 0.55;
  scene.add(L.hemi, L.key, L.key.target, L.fill, L.bar, L.fire);
}

/* 펜던트 빛기둥의 옅은 연무와 벽난로 불꽃. 둘 다 화면 공간 값을 그대로 더한다(톤 매핑·인코딩 없음) → 일반 경로와 후처리
 * 경로에서 똑같이 보인다. 알파: 연무는 건드리지 않고, 불꽃은 광원 표시(알파를 낮춤)를 남긴다 */
const FX_VERT = 'varying vec2 vUv; varying vec3 vN; varying vec3 vP;\nvoid main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }';
const FX_ADD = { transparent: true, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor };
function buildFx() {
  MAT.haze = keep(new T.ShaderMaterial(Object.assign({
    uniforms: { color: { value: new T.Color(1.0, 0.84, 0.62) }, k: { value: 0.04 } },
    vertexShader: FX_VERT,
    fragmentShader: 'uniform vec3 color; uniform float k; varying vec2 vUv; varying vec3 vN; varying vec3 vP;\nvoid main(){\n float f = abs(dot(normalize(vN), normalize(-vP)));\n float g = smoothstep(0.0, 0.3, vUv.y) * (0.25 + 0.75 * vUv.y * vUv.y) * smoothstep(1.0, 0.92, vUv.y);\n float nearFade = smoothstep(0.25, 0.9, length(vP));\n gl_FragColor = vec4(color * (k * pow(f, 1.7) * g * nearFade), 0.0);\n}',
  }, FX_ADD, { blendDstAlpha: T.OneFactor })));
  const hz = new T.Group(); hz.name = 'scene:haze';
  for (const [rt, rb, sx] of [[0.2, 0.95, 1.55], [0.12, 0.62, 1.7]]) {
    const m = new T.Mesh(keep(new T.CylinderGeometry(rt, rb, 1.24, 48, 1, true)), MAT.haze);
    m.position.set(0, 2.04 - 0.62, 0); m.scale.set(sx, 1, 1); m.renderOrder = 8; hz.add(m);
  }
  scene.add(hz); MESH.haze = hz;

  MAT.flame = keep(new T.ShaderMaterial(Object.assign({
    uniforms: { t: { value: 0 } },
    vertexShader: FX_VERT,
    fragmentShader: 'uniform float t; varying vec2 vUv;\nfloat h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }\nvoid main(){\n vec2 p = vUv;\n float w = n(vec2(p.x * 5.0, p.y * 3.0 - t * 1.7)) * 0.6 + n(vec2(p.x * 11.0 + 3.0, p.y * 6.0 - t * 3.0)) * 0.4;\n float shape = (1.0 - p.y) * (1.0 - pow(abs(p.x * 2.0 - 1.0), 2.2));\n float f = smoothstep(0.3, 0.8, shape * 0.8 + w * 0.55 - p.y * 0.4);\n gl_FragColor = vec4(mix(vec3(0.62, 0.13, 0.015), vec3(0.8, 0.52, 0.2), f) * f, f * 0.45);\n}',
  }, FX_ADD, { blendDstAlpha: T.OneMinusSrcAlphaFactor })));
  const fl = new T.Group(); fl.name = 'scene:flame';
  const fg = keep(new T.PlaneGeometry(0.62, 0.52));
  for (const ry of [PI / 2, PI / 2 + 0.5, PI / 2 - 0.5]) { const m = new T.Mesh(fg, MAT.flame); m.position.set(X1 - FD + 0.14, 0.36, (FB0 + FB1) / 2); m.rotation.y = ry; m.renderOrder = 7; fl.add(m); }
  scene.add(fl); MESH.flame = fl;
}

/* ───────────── 픽셀 비용 줄이기 ─────────────
 * 화면을 채우는 값의 대부분이 두 군데서 나온다: 환경맵 읽기(픽셀마다 16 번)와 그림자 지도 읽기(16 번). three 의 셰이더 조각을 같은
 * 결과가 나오는 더 가벼운 식으로 바꿔 둔다(재질이 컴파일되기 전에 한 번). */
function shadowShader() {
  const C = T.ShaderChunk; if (C.p3dShadow) return; C.p3dShadow = '1';
  /* 빛을 등진 면은 어차피 그 빛을 받지 않으므로 그림자를 읽지 않는다 */
  C.lights_fragment_begin = C.lights_fragment_begin.replace('directLight.color *= all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( spotShadowMap',
    '#ifdef CLEARCOAT\n#define P3D_FACING true\n#else\n#define P3D_FACING ( dot( geometry.normal, directLight.direction ) > 0.0 )\n#endif\n\t\tdirectLight.color *= ( directLight.visible && receiveShadow && P3D_FACING ) ? getShadow( spotShadowMap');
  /* 네 귀퉁이와 가운데가 모두 밝거나 모두 그늘이면 경계가 아니다 → 나머지는 읽지 않는다 */
  const k = 'uv -= f * texelSize;\n\t\t\tshadow = (';
  if (C.shadowmap_pars_fragment.indexOf(k) > 0) C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(k, 'uv -= f * texelSize;\n' +
    'float p3dS = texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ) + texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ) + texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ) + texture2DCompare( shadowMap, uv + 2.0 * texelSize, shadowCoord.z ) + texture2DCompare( shadowMap, uv, shadowCoord.z );\n' +
    'if ( p3dS < 0.5 ) shadow = 0.0; else if ( p3dS > 4.5 ) shadow = 1.0; else shadow = (');
}
/* 그림자 지도에 그리는 카드: 펠트에 붙은 카드는 그림자가 제 두께(0.3 mm) 안이라 보이지 않으니 빼고, 들린 카드는 앞·뒤 두 번 대신 한 번에 그린다 */
function shadowCards() {
  const sm = renderer.shadowMap, draw = sm.render, low = [], one = [], was = []; if (sm.p3d) return; sm.p3d = true;
  sm.render = function (...a) {
    low.length = one.length = was.length = 0;
    if (sm.needsUpdate && window.Cards) for (const m of Cards.live) {
      if (!m.castShadow) continue; const e = m.matrixWorld.elements;
      if (m.userData.face && e[13] < TOP + 0.004 && e[5] * e[5] > 0.999 * (e[4] * e[4] + e[5] * e[5] + e[6] * e[6]) && !m.userData.bendGeo) { m.castShadow = false; low.push(m); }
      else if (Array.isArray(m.material)) { one.push(m); was.push(m.material); m.material = m.material[0]; }
    }
    try { return draw.apply(this, a); } finally { for (const m of low) m.castShadow = true; for (let i = 0; i < one.length; i++) one[i].material = was[i]; }
  };
}
/* 바탕 환경광(가장 흐린 환경맵)은 아주 매끄러워서 3 차 구면 조화식 하나로 거의 똑같이 나온다. 구운 환경맵을 방향별로 읽어 계수를 맞추고
 * 상수로 셰이더에 써 넣는다. 아주 거친 표면(펠트·천·머리카락)의 반사도 같은 식을 쓴다 */
function leanShaders(env, saved) {
  const C = T.ShaderChunk, W = 64, H = 32, K = 16; if (C.p3dSH) return;
  let rt = null, mat = null;
  try {
    let co = saved || null;
    if (!co) {
    rt = new T.WebGLRenderTarget(W, H, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: false, generateMipmaps: false });
    mat = new T.ShaderMaterial({ uniforms: { envMap: { value: env } }, defines: { ENVMAP_TYPE_CUBE_UV: 1 }, toneMapped: false, depthTest: false, depthWrite: false, vertexShader: VS,
      fragmentShader: '#include <common>\nuniform sampler2D envMap; varying vec2 vUv;\nvec4 envMapTexelToLinear( vec4 v ){ return RGBEToLinear( v ); }\n#include <cube_uv_reflection_fragment>\n' +
        'void main(){ float t = vUv.y * PI, p = vUv.x * PI2; vec3 c = textureCubeUV( envMap, vec3( sin( t ) * cos( p ), cos( t ), sin( t ) * sin( p ) ), 1.0 ).rgb; gl_FragColor = vec4( sqrt( c / ( 1.0 + c ) ), 1.0 ); }' });
    const px = new Uint8Array(W * H * 4); pass(mat, rt); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); renderer.setRenderTarget(null);
    const A = [], B = []; for (let i = 0; i < K; i++) { A.push(new Float64Array(K)); B.push([0, 0, 0]); }
    const basis = (x, y, z) => [1, x, y, z, x * y, y * z, x * z, 3 * z * z - 1, x * x - y * y, x * y * z, x * (5 * z * z - 1), y * (5 * z * z - 1), z * (5 * z * z - 3), z * (x * x - y * y), x * (x * x - 3 * y * y), y * (3 * x * x - y * y)], S = []; let sum = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const t = (j + 0.5) / H * PI, p = (i + 0.5) / W * 2 * PI, w = Math.sin(t), b = basis(w * Math.cos(p), Math.cos(t), w * Math.sin(p)), o = (j * W + i) * 4, c = [0, 1, 2].map(k => { const s = px[o + k] / 255, q = Math.min(0.995, s * s); return q / (1 - q); });
      S.push([b, c]); sum += c[0] + c[1] + c[2];
      for (let r = 0; r < K; r++) { for (let q = 0; q < K; q++) A[r][q] += w * b[r] * b[q]; for (let k = 0; k < 3; k++) B[r][k] += w * b[r] * c[k]; }
    }
    for (let i = 0; i < K; i++) { const d = A[i][i]; for (let r = 0; r < K; r++) if (r !== i) { const f = A[r][i] / d; for (let q = i; q < K; q++) A[r][q] -= f * A[i][q]; for (let k = 0; k < 3; k++) B[r][k] -= f * B[i][k]; } }
    co = B.map((b, i) => b.map(v => v / A[i][i])); let err = 0;
    for (const [b, c] of S) for (let k = 0; k < 3; k++) { let v = 0; for (let i = 0; i < K; i++) v += co[i][k] * b[i]; err += Math.abs(v - c[k]); }
    leanShaders.err = err / sum;
    if (!(sum > 0) || !(leanShaders.err < 0.12) || co.some(c => c.some(v => !isFinite(v)))) return;      // 읽기가 막힌 기기 등: 원래 방식 그대로
    }
    if (co.length !== K || co.some(c => c.length !== 3 || c.some(v => !isFinite(v)))) return;
    leanShaders.co = co;
    const v3 = c => 'vec3(' + c.map(v => v.toFixed(6)).join(',') + ')', X = ['', ' * n.x', ' * n.y', ' * n.z', ' * n.x * n.y', ' * n.y * n.z', ' * n.x * n.z', ' * ( 3.0 * n.z * n.z - 1.0 )', ' * ( q.x - q.y )', ' * n.x * n.y * n.z', ' * n.x * ( 5.0 * q.z - 1.0 )', ' * n.y * ( 5.0 * q.z - 1.0 )', ' * n.z * ( 5.0 * q.z - 3.0 )', ' * n.z * ( q.x - q.y )', ' * n.x * ( q.x - 3.0 * q.y )', ' * n.y * ( 3.0 * q.x - q.y )'];
    let s = C.envmap_physical_pars_fragment;
    const fn = 'vec3 p3dSH( const in vec3 n ) { vec3 q = n * n; return max( vec3( 0.0 ), ' + co.map((c, i) => v3(c) + X[i]).join(' + ') + ' ); }\n';
    s = s.replace('vec3 getLightProbeIndirectIrradiance(', fn + '\tvec3 getLightProbeIndirectIrradiance(')
      .replace('vec4 envMapColor = textureCubeUV( envMap, worldNormal, 1.0 );', 'vec4 envMapColor = vec4( p3dSH( worldNormal ), 1.0 );')
      .replace('vec4 envMapColor = textureCubeUV( envMap, reflectVec, roughness );', 'vec4 envMapColor; if ( roughness > 0.69 ) envMapColor = vec4( p3dSH( reflectVec ), 1.0 ); else envMapColor = textureCubeUV( envMap, reflectVec, roughness );');
    C.envmap_physical_pars_fragment = s; C.p3dSH = '1';
  } catch (e) { if (window.console) console.warn('[Scene3D] 환경광 간소화를 건너뜁니다:', e && e.message); }
  finally { if (rt) rt.dispose(); if (mat) mat.dispose(); renderer.setRenderTarget(null); }
}

/* 방 전체를 테이블 위 한 점에서 구워 환경맵으로: 칩·카드·가죽이 같은 방을 비춘다.
 * r128 의 PMREM 은 RGBE(8 비트) 타깃에 그리므로 섞어 그리는(가산·반투명) 재질이 하나라도 있으면 지수가 망가져 환경맵 전체가
 * 무한대/NaN 이 된다 → 굽는 동안 그런 것과 다른 모듈의 물체는 모두 숨긴다. */
let envRT = null;
/* 굽는 데는 방을 여섯 방향으로 그리고(굽는 동안만 쓰는 셰이더 스무 개쯤을 새로 만든다) 흐리게 뭉개는 일이 든다 — 앱을 여는 시간의 큰 몫이다.
 * 방은 늘 같으니 한 번 구운 것(768² RGBE 바이트 그대로)과 환경광 계수를 IndexedDB 에 두었다가 다음부터는 그것을 그대로 올린다.
 * sig = 방의 생김새(도형 수·자리·색·불빛)를 훑은 값: 방을 고치면 달라져 다시 굽는다. 그림(나뭇결 등)만 바꾼 것은 sig 에 안 잡히니
 * 그럴 때는 ENV_VER 를 올린다. 그래도 놓친 것은 이레 뒤에 다시 구워 바로잡힌다. 저장이 막힌 환경에서는 전처럼 매번 굽는다 */
const ENV_VER = 1, ENV_DB = 'p3d-cache';
let envSaved = null, envUsed = null;
/* 저장소가 막혀 있거나 읽는 데 대답이 없는 환경이면(0.4초를 기다리고도) 하루 동안은 묻지 않는다: 열 때마다 기다리지 않게.
 * 쓰기는 기다리는 사람이 없으니 늦어도 탓하지 않는다(굽고 난 직후라 화면을 준비하느라 한참 바쁘다) */
const IDB_OFF = 'p3d.noIdb', idbOff = () => { try { return Date.now() - (+localStorage.getItem(IDB_OFF) || 0) < 864e5; } catch (e) { return false; } };
function idb(mode, fn) {
  return new Promise(res => {
    let done = false; const end = (v, bad) => { if (done) return; done = true; if (bad) try { localStorage.setItem(IDB_OFF, String(Date.now())); } catch (e) { /* 적어 둘 데도 없다 */ } res(v); };
    if (idbOff()) return end(null);
    if (mode === 'readonly') setTimeout(() => end(null, true), 400);
    try {
      const rq = indexedDB.open(ENV_DB, 1); rq.onupgradeneeded = () => rq.result.createObjectStore('kv'); rq.onerror = rq.onblocked = () => end(null, true);
      rq.onsuccess = () => { try { const db = rq.result, tx = db.transaction('kv', mode), r = fn(tx.objectStore('kv')); tx.oncomplete = () => { end(r && r.result); db.close(); }; tx.onerror = tx.onabort = () => { end(null, mode === 'readonly'); db.close(); }; } catch (e) { end(null, true); } };
    } catch (e) { end(null, true); }
  });
}
function preload() { return idb('readonly', st => st.get('env')).then(v => { if (v && v.px && v.px.length === v.w * v.h * 4 && v.w > 0 && Date.now() - v.at < 7 * 864e5) envSaved = v; }); }
function envSig() {
  let h = 2166136261; const add = v => { h = Math.imul(h ^ (v | 0), 16777619); }, f = v => add(Math.round(v * 1000));
  add(ENV_VER); add(renderer.capabilities.isWebGL2 ? 2 : 1); add(renderer.capabilities.maxTextureSize);
  for (const o of scene.children) {
    if (o.isLight) { add(o.color.getHex()); f(o.intensity); f(o.position.x); f(o.position.y); f(o.position.z); continue; }
    if (!o.visible || !(o.name && o.name.indexOf('scene:') === 0)) continue;
    o.traverse(m => {
      if (!m.isMesh) return; const g = m.geometry, e = m.matrixWorld.elements; add(g && g.attributes.position ? g.attributes.position.count : 0); f(e[12]); f(e[13]); f(e[14]); f(e[0]); f(e[5]);
      for (const mt of [].concat(m.material || [])) { if (mt.color) add(mt.color.getHex()); if (mt.emissive) add(mt.emissive.getHex()); f(mt.roughness || 0); f(mt.metalness || 0); add(mt.map ? 1 : 0); }
    });
  }
  return h >>> 0;
}
function envFrom(c) {
  try {
    const t = new T.DataTexture(c.px, c.w, c.h, T.RGBEFormat, T.UnsignedByteType, T.CubeUVReflectionMapping, T.ClampToEdgeWrapping, T.ClampToEdgeWrapping, T.NearestFilter, T.NearestFilter, 1, T.RGBEEncoding);
    t.generateMipmaps = false; t.flipY = false; t.name = 'PMREM.cubeUv'; t.needsUpdate = true;
    envRT = { texture: t, dispose() { t.dispose(); } }; envUsed = c;
    scene.environment = t; if (c.co) leanShaders(null, c.co);
    scene.background = new T.Color(0x070504);
    return true;
  } catch (e) { return false; }
}
function bakeEnvironment(again) {
  shadowShader(); shadowCards();
  if (again && envUsed && envFrom(envUsed)) return;                 // 되살린 문맥: 갖고 있는 바이트를 다시 올리기만 한다
  scene.updateMatrixWorld(true);
  const sig = envSig(); if (envSaved && envSaved.sig === sig && envFrom(envSaved)) return;
  const pm = new T.PMREMGenerator(renderer), hidden = [];
  for (const o of scene.children) {
    const mine = o.name && o.name.indexOf('scene:') === 0, blended = o === MESH.haze || o === MESH.flame || o === MESH.clear || o === overlay;
    if (o.visible && !o.isLight && (!mine || blended)) { o.visible = false; hidden.push(o); }
  }
  scene.background = null;
  /* 굽는 점 바로 아래가 온통 펠트라, 그대로 두면 아래를 향한 면(레일 바깥쪽, 턱, 의자)이 전부 초록으로 물든다
   * → 굽는 동안만 펠트의 초록을 빼서(보색을 곱해) 어둡고 따뜻한 회색으로 둔다 */
  MAT.tFelt.color.setRGB(1.0, 0.2, 0.4); GLOW_FLAG.value = 0;
  scene.position.set(0, -(TOP + 0.3), 0); scene.updateMatrixWorld(true);
  const rt = pm.fromScene(scene, 0.03, 0.05, 30); envRT = rt;      // 되살린 뒤에 다시 구울 때 옛것은 옛 문맥과 함께 사라졌다
  scene.position.set(0, 0, 0); scene.updateMatrixWorld(true);
  MAT.tFelt.color.setScalar(1); GLOW_FLAG.value = 1;
  for (const o of hidden) o.visible = true;
  scene.environment = rt.texture;
  leanShaders(rt.texture);
  scene.background = new T.Color(0x070504);
  pm.dispose();
  try {                                                             // 다음에 열 때 쓰게 적어 둔다
    const px = new Uint8Array(rt.width * rt.height * 4); renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px); renderer.setRenderTarget(null);
    let lit = 0; for (let i = 0; i < px.length; i += 4099) lit += px[i];
    if (lit > 0) { envUsed = { sig, w: rt.width, h: rt.height, px, co: leanShaders.co || null, at: Date.now() }; if (!again) idb('readwrite', st => st.put(envUsed, 'env')); }
  } catch (e) { /* 읽기가 막힌 기기: 다음에도 굽는다 */ }
}

/* ───────────── 후처리 ─────────────
 * 장면을 일반 경로와 똑같이(재질이 ACES·sRGB 를 직접 적용) 8 비트 MSAA 타깃에 그린 뒤, 그 화면 공간 그림을 다듬는다:
 *   [피사계 심도] → [블룸] → 합성(색수차 · 블룸 더하기 · 비네트 · 필름 그레인) → 화면.
 * 선형 HDR 로 그렸다가 마지막에 톤 매핑하는 방식은 쓰지 않는다: 그러면 다른 모듈의 반투명·가산 재질(칩 접촉 그림자, 안경알,
 * 차례 표시 고리 …)이 일반 경로와 다른 공간에서 섞여 농도가 달라진다. 지금 방식은 효과를 모두 0 으로 두면 일반 경로와
 * 픽셀까지 같고, 부동소수 타깃 없이도 돈다(있으면 블룸·심도 버퍼에만 써서 띠가 지지 않게 한다).
 * 빛나는 물체는 알파 채널로 표시한다(1 = 보통 물체, 0 = 가장 밝은 광원). 블룸과 초점 밖 빛망울은 그 표시에서만 생긴다.
 * WebGL2 가 아니면(MSAA 타깃 없음) post.ok = false 로 두고 일반 렌더로 간다. */
const post = { ok: false, depth: true, hf: false, w: 0, h: 0, scene: null, full: null, dofA: null, dofB: null, bd: [], bu: [], mats: {} };
const LOOK = { bloom: 1, vignette: 1, grain: 1, aberration: 0 };      // 렌즈 색 번짐은 끈다: 눈·눈썹과 카드 글자 둘레에 노란·파란 테가 남아 흐려 보인다
const dof = { target: null, dist: 0.3, amt: 0, aperture: 1 };
const BLOOM_LEVELS = 5, VIG = 0.36, GRAIN = 0.022, CA = 0.0034, BLOOM_K = 0.5;
let fsMesh = null, fsCam = null, overlay = null, grainSeed = 0;

const VS = 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/* 착란원 반지름(화면 높이 대비). 초점 거리의 ±20 % 안은 0 */
const G_COC = 'uniform sampler2D tDepth; uniform float near, far, focus, cocMax;\nfloat cocAt(vec2 uv){ float d = texture2D(tDepth, uv).x; float z = near * far / (far - d * (far - near)); return clamp((abs(1.0 - focus / z) - 0.2) / 0.8, 0.0, 1.0) * cocMax; }\n';
const G_HASH = 'float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\n';
/* 비네트는 두 경로가 같은 식(화면 공간에서 곱하기). 그레인은 후처리에서는 밝기에 따라 더하고(밝은 곳은 덜), 일반 경로에서는 곱한다 */
const G_FILM = 'uniform float vig, grain, seed, gscale;\n' + G_HASH + 'float vignette(vec2 uv){ vec2 p = uv - 0.5; return pow(1.0 - vig * smoothstep(0.12, 1.05, dot(p, p) * 2.0), 0.6); }\nfloat noise(){ vec2 q = floor(gl_FragCoord.xy / gscale); return hash(q + seed) + hash(q + seed + 17.3) - 1.0; }\n';
const FRAG = {
  flat: 'void main(){ gl_FragColor = vec4(1.0); }',
  zread: 'uniform highp sampler2D tSrc; varying vec2 vUv;\nvoid main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).x, 0.0, 0.0, 1.0); }',
  copy: 'uniform sampler2D tSrc; varying vec2 vUv;\nvoid main(){ gl_FragColor = texture2D(tSrc, vUv); }',
  /* 블룸: 광원 표시(1 - 알파)가 있는 곳만 골라 반 해상도로. 화면 공간 색을 제곱해 대략 선형으로 바꿔 흐린다 */
  pre: 'uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;\nvec3 s(vec2 o){ vec4 c = texture2D(tSrc, vUv + o * texel); return c.rgb * c.rgb * (1.0 - c.a); }\nvoid main(){ gl_FragColor = vec4((s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) * 0.25, 1.0); }',
  down: 'uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;\nvoid main(){\n vec3 c = texture2D(tSrc, vUv).rgb * 4.0;\n c += texture2D(tSrc, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, 1.0)).rgb;\n gl_FragColor = vec4(c * 0.125, 1.0);\n}',
  up: 'uniform sampler2D tSrc, tAdd; uniform vec2 texel; uniform float w; varying vec2 vUv;\nvoid main(){\n vec2 h = texel * 0.5;\n vec3 c = texture2D(tSrc, vUv + vec2(-h.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(h.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, h.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, -h.y * 2.0)).rgb;\n c += (texture2D(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture2D(tSrc, vUv + vec2(h.x, h.y)).rgb + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv + vec2(-h.x, -h.y)).rgb) * 2.0;\n gl_FragColor = vec4(texture2D(tAdd, vUv).rgb + c * (w / 12.0), 1.0);\n}',
  /* 피사계 심도: 반 해상도로 줄이며 색은 대략 선형(광원은 더 밝게 → 빛망울)으로, 착란원은 알파(× 32)에 */
  dofPre: 'uniform sampler2D tSrc; uniform vec2 texel; uniform float boost; varying vec2 vUv;\n' + G_COC + 'vec3 s(vec2 uv){ vec4 c = texture2D(tSrc, uv); return c.rgb * c.rgb * (1.0 + (1.0 - c.a) * boost); }\nvoid main(){\n vec2 o = texel * 0.5;\n vec2 a = vUv + vec2(-o.x, -o.y), b = vUv + vec2(o.x, -o.y), c = vUv + vec2(-o.x, o.y), d = vUv + vec2(o.x, o.y);\n gl_FragColor = vec4((s(a) + s(b) + s(c) + s(d)) * 0.25, min(min(cocAt(a), cocAt(b)), min(cocAt(c), cocAt(d))) * 32.0);\n}',
  /* 원판 모으기: 자기 착란원이 내게 닿는 표본만 더한다(또렷한 앞쪽 물체가 흐린 배경으로 번지지 않게) */
  dofGather: 'uniform sampler2D tSrc; uniform vec2 asp; uniform float pix; varying vec2 vUv;\nfloat ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\nvoid main(){\n vec4 c0 = texture2D(tSrc, vUv); float r0 = c0.a / 32.0;\n if (r0 < pix * 0.5) { gl_FragColor = c0; return; }\n float rot = ign(gl_FragCoord.xy) * 6.2831853;\n vec3 acc = c0.rgb; float ws = 1.0;\n for (int i = 1; i <= 22; i++) {\n  float fi = float(i), rr = sqrt(fi / 22.0) * r0, a = fi * 2.3999632 + rot;\n  vec4 s = texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * rr * asp);\n  float w = clamp((s.a / 32.0 - rr) / pix + 1.0, 0.0, 1.0);\n  acc += s.rgb * w; ws += w;\n }\n gl_FragColor = vec4(acc / ws, c0.a);\n}',
  dofFill: 'uniform sampler2D tSrc; uniform vec2 texel; uniform float pix; varying vec2 vUv;\nvoid main(){\n vec4 c = texture2D(tSrc, vUv); vec2 o = texel * (0.5 + clamp(c.a / 32.0 / (pix * 2.0), 0.0, 1.0));\n vec3 acc = c.rgb * 2.0; float ws = 2.0;\n for (int i = 0; i < 4; i++) {\n  vec2 d = vec2(i == 0 || i == 2 ? -o.x : o.x, i < 2 ? -o.y : o.y);\n  vec4 s = texture2D(tSrc, vUv + d); float w = clamp(s.a / (c.a + 1e-5), 0.0, 1.0);\n  acc += s.rgb * w; ws += w;\n }\n gl_FragColor = vec4(acc / ws, c.a);\n}',
  dofMix: 'uniform sampler2D tSrc, tBlur; uniform float resY; varying vec2 vUv;\n' + G_COC + 'void main(){\n vec4 sharp = texture2D(tSrc, vUv); vec4 b = texture2D(tBlur, vUv);\n float c = min(cocAt(vUv), b.a / 32.0 * 1.5 + 0.8 / resY) * resY;\n gl_FragColor = vec4(mix(sharp.rgb, sqrt(clamp(b.rgb, 0.0, 1.0)), smoothstep(0.6, 2.2, c)), sharp.a);\n}',
  /* 합성(전부 화면 공간): 색수차 → 블룸을 스크린 합성으로 얹기 → 비네트·그레인 */
  out: 'uniform sampler2D tSrc, tBloom; uniform float bloomK, ca; varying vec2 vUv;\n' + G_FILM +
    'void main(){\n vec2 p = vUv - 0.5;\n#ifdef USE_CA\n vec2 o = p * (dot(p, p) * 2.0 * ca);\n vec3 col = vec3(texture2D(tSrc, vUv + o).r, texture2D(tSrc, vUv).g, texture2D(tSrc, vUv - o).b);\n#else\n vec3 col = texture2D(tSrc, vUv).rgb;\n#endif\n#ifdef USE_BLOOM\n vec3 b = min(sqrt(texture2D(tBloom, vUv).rgb) * bloomK, vec3(1.0));\n col += b * (1.0 - col);\n#endif\n col *= vignette(vUv);\n float l = dot(col, vec3(0.299, 0.587, 0.114));\n gl_FragColor = vec4(col + noise() * grain * (0.3 + 0.7 * smoothstep(0.0, 0.25, l)) * (1.0 - 0.75 * l), 1.0);\n}',
};
function SM(name, uniforms, defines) {
  const u = {}; for (const k of uniforms) u[k] = { value: k === 'texel' || k === 'asp' ? new T.Vector2() : k[0] === 't' && k !== 'thr' ? null : 0 };
  return (post.mats[name] = keep(new T.ShaderMaterial({ vertexShader: VS, fragmentShader: FRAG[name.replace(/\d+$/, '')], uniforms: u, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false, fog: false })));
}
/* 보조 타깃(블룸·심도). 반정밀 부동소수를 쓸 수 있으면 그것으로(어두운 방에서 8 비트 블룸은 띠가 진다) */
function RT(w, h, bytes) {
  return new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: bytes || !post.hf ? T.UnsignedByteType : T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
}
function freeDof() { for (const k of ['full', 'dofA', 'dofB']) if (post[k]) { post[k].dispose(); post[k] = null; } }
function freeTargets() {
  if (post.scene) { if (post.scene.depthTexture) post.scene.depthTexture.dispose(); post.scene.dispose(); post.scene = null; }
  freeDof();
  for (const t of post.bd.concat(post.bu)) t.dispose();
  post.bd.length = post.bu.length = 0; post.w = post.h = 0;
}
function makeTargets(w, h) {
  freeTargets(); post.w = w; post.h = h;
  /* 장면 타깃: 화면과 같은 인코딩(sRGB 값을 그대로 담는 RGBA8) + 4× MSAA. 깊이는 24 비트 텍스처로(피사계 심도용) */
  post.scene = new T.WebGLMultisampleRenderTarget(w, h, { type: T.UnsignedByteType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: true, stencilBuffer: false, generateMipmaps: false, encoding: T.sRGBEncoding });
  post.scene.samples = 4;
  if (post.depth) post.scene.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType);
  let bw = w >> 1, bh = h >> 1;
  for (let i = 0; i < BLOOM_LEVELS; i++) { post.bd.push(RT(bw, bh)); if (i < BLOOM_LEVELS - 1) post.bu.push(RT(bw, bh)); bw >>= 1; bh >>= 1; }
}
function pass(mat, target) { fsMesh.material = mat; renderer.setRenderTarget(target); renderer.render(fsMesh, fsCam); }

function initPost() {
  const gl = renderer.getContext(), caps = renderer.capabilities;
  const g = keep(new T.BufferGeometry());
  g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  fsMesh = new T.Mesh(g, null); fsMesh.frustumCulled = false; fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /* 일반 경로용 비네트·그레인: 화면을 덮는 곱셈 합성 삼각형 하나(후처리 경로에서는 숨긴다) */
  overlay = new T.Mesh(g, keep(new T.ShaderMaterial({
    uniforms: { vig: { value: 0 }, grain: { value: 0 }, seed: { value: 0 }, gscale: { value: 1 } }, vertexShader: VS,
    fragmentShader: 'varying vec2 vUv;\n' + G_FILM + 'void main(){ gl_FragColor = vec4(vec3(vignette(vUv) * (1.0 + noise() * grain * 1.6)), 1.0); }',
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.ZeroFactor, blendDst: T.SrcColorFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
  })));
  overlay.frustumCulled = false; overlay.renderOrder = 1e5; overlay.name = 'scene:overlay'; overlay.visible = false; overlay.raycast = () => {};
  scene.add(overlay);
  renderer.info.autoReset = false;                                  // 여러 패스를 한 프레임으로 센다(render() 에서 직접 reset)
  if (!caps.isWebGL2 || typeof T.WebGLMultisampleRenderTarget !== 'function') return;
  try {
    post.hf = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    SM('copy', ['tSrc']); SM('pre', ['tSrc', 'texel']); SM('down', ['tSrc', 'texel']); SM('up', ['tSrc', 'tAdd', 'texel', 'w']);
    SM('dofPre', ['tSrc', 'tDepth', 'texel', 'near', 'far', 'focus', 'cocMax', 'boost']); SM('dofGather', ['tSrc', 'asp', 'pix']); SM('dofFill', ['tSrc', 'texel', 'pix']);
    SM('dofMix', ['tSrc', 'tBlur', 'tDepth', 'near', 'far', 'focus', 'cocMax', 'resY']);
    const ou = ['tSrc', 'tBloom', 'bloomK', 'ca', 'vig', 'grain', 'seed', 'gscale'];
    const lens = LOOK.aberration ? { USE_CA: 1 } : {}; SM('out0', ou, lens); SM('out1', ou, Object.assign({ USE_BLOOM: 1 }, lens)); SM('out2', ou);      // 꺼 두었으면 화소마다 세 번 읽지 않는다
    /* 실제로 작은 타깃에 그려 보고 판단한다(확장이 있어도 부동소수 타깃에 못 그리는 기기가 있다) */
    for (let attempt = 0; attempt < 2; attempt++) {
      while (gl.getError() !== gl.NO_ERROR) { /* 이전 오류 비우기 */ }
      makeTargets(8, 8);
      renderer.setRenderTarget(post.scene);
      let ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (ok) { renderer.setRenderTarget(post.bd[0]); ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; }
      if (ok) { post.mats.copy.uniforms.tSrc.value = TX.ao; pass(post.mats.copy, post.scene); pass(post.mats.copy, post.bd[0]); ok = gl.getError() === gl.NO_ERROR; }
      renderer.setRenderTarget(null);
      if (ok) { post.ok = true; break; }
      if (!post.hf) break;
      post.hf = false;                                              // 8 비트 보조 타깃으로 한 번 더
    }
  } catch (e) { post.ok = false; if (window.console) console.warn('[Scene3D] 후처리를 쓸 수 없어 일반 렌더로 전환합니다:', e && e.message); }
  /* 깊이 읽기 시험은 셰이더 둘을 만들고 그림을 되읽느라 느리다 → 같은 기기·브라우저에서는 두 주 동안 지난 결과를 쓴다 */
  if (post.ok) {
    const ZK = 'p3d.zok'; let key = '', hit = null;
    try { let h = 0; const u = navigator.userAgent + '|' + screen.width + 'x' + screen.height + '|' + (renderer.capabilities.isWebGL2 ? 2 : 1); for (let i = 0; i < u.length; i++) h = (h * 31 + u.charCodeAt(i)) | 0; key = String(h); const o = JSON.parse(localStorage.getItem(ZK) || 'null'); if (o && o.k === key && Date.now() - o.at < 14 * 864e5) hit = !!o.v; } catch (e) { /* 저장이 막힌 환경 */ }
    if (hit !== null) post.zok = hit;
    else { try { post.zok = depthWorks(); try { localStorage.setItem(ZK, JSON.stringify({ k: key, v: post.zok ? 1 : 0, at: Date.now() })); } catch (e) { /* 다음에도 시험한다 */ } } catch (e) { post.zok = false; renderer.setRenderTarget(null); } }
  }
  freeTargets();
}
/* 깊이 텍스처에 아는 값(0.75)을 그려 보고 그대로 읽히는지. 카드를 또렷하게 덧그릴 때 손·칩에 가린 곳을 이 깊이로 가려낸다 */
function depthWorks() {
  if (!post.depth) return false;
  const m = keep(new T.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.5, 1.0); }', fragmentShader: FRAG.flat, depthTest: true, depthWrite: true, depthFunc: T.AlwaysDepth, toneMapped: false, fog: false }));
  SM('zread', ['tSrc']);
  const rt = new T.WebGLRenderTarget(4, 4, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: false }), px = new Uint8Array(4);
  pass(m, post.scene); post.mats.zread.uniforms.tSrc.value = post.scene.depthTexture; pass(post.mats.zread, rt);
  renderer.readRenderTargetPixels(rt, 1, 1, 1, 1, px); renderer.setRenderTarget(null); rt.dispose();
  return Math.abs(px[0] - 191) < 4;
}

/* ───────────── 카드는 늘 또렷하게 ─────────────
 * 화질을 낮추면 장면은 작은 해상도로 그려 화면에 늘려 붙인다. 그 위에 카드만 화면 해상도로 한 번 더 그린다(카드는 화면의 몇 % 뿐이라 싸다).
 * 손·칩·다른 물건에 가린 곳과 그 경계는 장면의 깊이를 읽어 덧그리지 않는다 → 그 자리에는 늘려 붙인 그림이 그대로 남아 이음매가 없다.
 * 비네트·블룸·그레인은 합성 패스와 같은 식을 재질 끝에서 입힌다. 재질마다 Scene3D.sharp(material) 로 등록한다(Cards) */
let blank = null;
const SH = { p3dOn: { value: 0 }, p3dZ: { value: null }, p3dScr: { value: new T.Vector4(1, 1, 1, 1) }, p3dNF: { value: new T.Vector2(0.03, 40) }, p3dFocus: { value: 0 },
  p3dBloom: { value: null }, p3dBloomK: { value: 0 }, vig: { value: 0 }, grain: { value: 0 }, seed: { value: 0 }, gscale: { value: 1 } };
const SH_PARS = 'uniform float p3dOn, p3dFocus, p3dBloomK; uniform highp sampler2D p3dZ; uniform sampler2D p3dBloom; uniform vec4 p3dScr; uniform vec2 p3dNF;\n' + G_FILM.replace(/hash\(/g, 'p3dHash(') +
  'float p3dLin(float d){ return p3dNF.x * p3dNF.y / (p3dNF.y - d * (p3dNF.y - p3dNF.x)); }\n' +
  /* 이 픽셀이 놓인 카드 면이 작은 그림의 그 칸에서 가질 깊이를 기울기로 셈해, 거기 찍힌 깊이가 더 가까우면 무언가가 가린 것이다 */
  'bool p3dHid(vec2 at, vec2 o, float z, vec2 dz, vec2 r, float e){ vec2 c = floor(at) + 0.5 + o; return p3dLin(texture2D(p3dZ, c / p3dScr.zw).x) < p3dLin(z + dot(dz, (c - at) * r) - e) - 0.0026; }\n';
const SH_HEAD = `
  if ( p3dOn > 0.5 ) {
    vec2 r = p3dScr.xy / p3dScr.zw, at = gl_FragCoord.xy / r, dz = vec2( dFdx( gl_FragCoord.z ), dFdy( gl_FragCoord.z ) ); float z = gl_FragCoord.z, e = 0.5 * dot( abs( dz ), r );
    if ( p3dHid( at, vec2( 0.0 ), z, dz, r, e ) || p3dHid( at, vec2( 1.0, 0.0 ), z, dz, r, e ) || p3dHid( at, vec2( -1.0, 0.0 ), z, dz, r, e ) || p3dHid( at, vec2( 0.0, 1.0 ), z, dz, r, e ) || p3dHid( at, vec2( 0.0, -1.0 ), z, dz, r, e ) ) discard;
    if ( p3dFocus > 0.0 && abs( 1.0 - p3dFocus / p3dLin( z ) ) > 0.2 ) discard;
  }`;
const SH_TAIL = `
  if ( p3dOn > 0.5 ) {
    vec2 p3dUv = gl_FragCoord.xy / p3dScr.xy; vec3 c = clamp( gl_FragColor.rgb, 0.0, 1.0 );
    c += min( sqrt( texture2D( p3dBloom, p3dUv ).rgb ) * p3dBloomK, vec3( 1.0 ) ) * ( 1.0 - c ); c *= vignette( p3dUv );
    float l = dot( c, vec3( 0.299, 0.587, 0.114 ) ); gl_FragColor.rgb = c + noise() * grain * ( 0.3 + 0.7 * smoothstep( 0.0, 0.25, l ) ) * ( 1.0 - 0.75 * l );
  }`;
function sharpHook(sh) {
  Object.assign(sh.uniforms, SH);
  sh.fragmentShader = sh.fragmentShader.replace('void main() {', SH_PARS + 'void main() {' + SH_HEAD).replace('#include <dithering_fragment>', '#include <dithering_fragment>' + SH_TAIL);
}
function sharp(m) {
  if (!renderer.capabilities.isWebGL2) return m;
  if (!SH.p3dZ.value) { blank = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, T.RGBAFormat); blank.needsUpdate = true; SH.p3dZ.value = SH.p3dBloom.value = blank; }
  m.onBeforeCompile = sharpHook; return m;
}
const shList = [];
function sharpCards(bloom) {
  shList.length = 0;
  for (const c of Cards.live) { let o = c; while (o && o.visible && o !== scene) o = o.parent; if (o === scene) shList.push(c); }
  if (!shList.length) return;
  for (const k in L) if (L[k].isLight) shList.push(L[k]);
  const kids = scene.children, bg = scene.background, au = scene.autoUpdate, ac = renderer.autoClear;
  SH.p3dOn.value = 1; SH.p3dZ.value = post.scene.depthTexture; SH.p3dScr.value.set(_sz.x, _sz.y, post.w, post.h); SH.p3dNF.value.set(camera.near, camera.far);
  SH.p3dFocus.value = cfg.dof && post.depth && dof.amt > 0.003 ? dof.dist : 0;
  SH.p3dBloom.value = bloom ? post.bu[0].texture : blank; SH.p3dBloomK.value = bloom ? BLOOM_K * LOOK.bloom : 0; setFilm(SH);
  try { scene.children = shList; scene.background = null; scene.autoUpdate = false; renderer.autoClear = false; renderer.setRenderTarget(null); renderer.render(scene, camera); }
  finally { scene.children = kids; scene.background = bg; scene.autoUpdate = au; renderer.autoClear = ac; SH.p3dOn.value = 0; SH.p3dZ.value = SH.p3dBloom.value = blank; }
}

const _sz = new T.Vector2();
function setFilm(u) { u.vig.value = VIG * LOOK.vignette; u.grain.value = GRAIN * LOOK.grain; u.seed.value = grainSeed; u.gscale.value = Math.max(1, Math.round(renderer.getPixelRatio())); }
function setCoc(u, cocMax) { u.tDepth.value = post.scene.depthTexture; u.near.value = camera.near; u.far.value = camera.far; u.focus.value = dof.dist; u.cocMax.value = cocMax; }
function renderPost() {
  renderer.getDrawingBufferSize(_sz);
  const w = Math.round(_sz.x * cfg.scale), h = Math.round(_sz.y * cfg.scale), M = post.mats;
  if (w < 2 || h < 2) return;
  if (w !== post.w || h !== post.h) makeTargets(w, h);
  /* 1. 장면: 화면에 그릴 때와 같은 톤 매핑·인코딩으로 */
  renderer.setRenderTarget(post.scene); renderer.render(scene, camera);
  let src = post.scene.texture;
  /* 2. 피사계 심도 */
  if (cfg.dof && post.depth && dof.amt > 0.003) {
    if (!post.full) { post.full = RT(w, h, true); post.dofA = RT(w >> 1, h >> 1); post.dofB = RT(w >> 1, h >> 1); }
    const hw = post.dofA.width, hh = post.dofA.height, cocMax = dof.amt * dof.aperture * clamp(0.0066 / dof.dist, 0.005, 0.026);
    setCoc(M.dofPre.uniforms, cocMax); setCoc(M.dofMix.uniforms, cocMax);
    M.dofPre.uniforms.tSrc.value = src; M.dofPre.uniforms.texel.value.set(1 / w, 1 / h); M.dofPre.uniforms.boost.value = post.hf ? 5 : 0; pass(M.dofPre, post.dofA);
    M.dofGather.uniforms.tSrc.value = post.dofA.texture; M.dofGather.uniforms.asp.value.set(h / w, 1); M.dofGather.uniforms.pix.value = 1 / hh; pass(M.dofGather, post.dofB);
    M.dofFill.uniforms.tSrc.value = post.dofB.texture; M.dofFill.uniforms.texel.value.set(1 / hw, 1 / hh); M.dofFill.uniforms.pix.value = 1 / hh; pass(M.dofFill, post.dofA);
    M.dofMix.uniforms.tSrc.value = src; M.dofMix.uniforms.tBlur.value = post.dofA.texture; M.dofMix.uniforms.resY.value = h; pass(M.dofMix, post.full);
    src = post.full.texture;
  }
  /* 3. 블룸: 반씩 줄였다가 다시 키우며 더한다. 광원 표시는 또렷한 장면에서 읽는다 */
  const bloom = cfg.bloom && LOOK.bloom > 0;
  if (bloom) {
    M.pre.uniforms.tSrc.value = post.scene.texture; M.pre.uniforms.texel.value.set(1 / w, 1 / h); pass(M.pre, post.bd[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) { const s = post.bd[i - 1]; M.down.uniforms.tSrc.value = s.texture; M.down.uniforms.texel.value.set(1 / s.width, 1 / s.height); pass(M.down, post.bd[i]); }
    let low = post.bd[BLOOM_LEVELS - 1];
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      M.up.uniforms.tSrc.value = low.texture; M.up.uniforms.tAdd.value = post.bd[i].texture; M.up.uniforms.texel.value.set(1 / low.width, 1 / low.height); M.up.uniforms.w.value = 1.0;
      pass(M.up, post.bu[i]); low = post.bu[i];
    }
  }
  /* 4. 합성 */
  const o = M[!cfg.post ? 'out2' : bloom ? 'out1' : 'out0'], u = o.uniforms;
  u.tSrc.value = src; u.tBloom.value = bloom ? post.bu[0].texture : null;
  u.bloomK.value = BLOOM_K * LOOK.bloom; u.ca.value = CA * LOOK.aberration; setFilm(u);
  pass(o, null);
  if (cfg.hd) sharpCards(bloom);
}
let shN = 1e9, shT = 0, stir = 0;
/* 그림자를 드리우는 것(카드·칩·손 …)이 지난 프레임에 움직였는지. 움직이는 동안은 그림자를 프레임마다 다시 그려야 물건과 그림자가 떨어지지 않는다 */
function moving() {
  let hit = !!(window.Squeeze && Squeeze.hands);
  scene.traverseVisible(o => {
    if (!o.castShadow) return;
    const m = o.matrixWorld.elements, p = o.userData.shAt || (o.userData.shAt = new Float32Array(5));
    if (o.isInstancedMesh && !o.frustumCulled && o.count) hit = true;            // 날아가는 칩
    if (Math.abs(m[12] - p[0]) + Math.abs(m[13] - p[1]) + Math.abs(m[14] - p[2]) > 0.0016 || Math.abs(m[0] - p[3]) + Math.abs(m[6] - p[4]) > 0.02) hit = true;
    p[0] = m[12]; p[1] = m[13]; p[2] = m[14]; p[3] = m[0]; p[4] = m[6];
  });
  if (hit) stir = 8;
  return stir > 0 && stir-- > 0;
}
/* ───────────── 미리 올려 두기 ─────────────
 * 다른 자리에 가 있는 동안 숨겨 둔 사람들(포커 테이블의 손님·딜러)과 아직 눈에 들어온 적 없는 가구는, 처음 보이는 프레임에 모델과 그림이 한꺼번에
 * GPU 로 올라가 걸음이 툭툭 끊긴다. 그 전에(카운터에 서 있는 동안) 프레임마다 몇 개씩, 멀리 둔 카메라로 몇 픽셀만 그려서 미리 올려 둔다.
 * 본 장면과 같은 타깃·같은 불빛으로 그리므로 셰이더도 본 장면의 것이 그대로 쓰인다. 그림자 지도는 건드리지 않는다 */
const PRE = 7, preQ = [], preV = new T.Vector3(); let preCam = null, preWait = 0, preEnd = null;
function prewarm(roots) {
  if (!built) return;
  const walk = (o, top) => {
    if (!top && !o.visible) return;                                  // 일부러 숨겨 둔 것(다른 세부 단계, 쓰지 않는 소품)은 올리지 않는다. 뿌리(자리를 비워 숨긴 사람)만 예외
    if ((o.isMesh || o.isPoints || o.isLine) && !o.userData.pre && !(o.isInstancedMesh && !o.count)) { o.userData.pre = 1; preQ.push(o); }
    for (const c of o.children) walk(c, false);
  };
  for (const r of [].concat(roots || [])) if (r) { if (r === scene) for (const c of r.children) walk(c, true); else walk(r, true); }      // 장면 전체: 맨 위에서 숨겨 둔 것(다른 자리의 사람)도 올린다
}
/* 이 메시를 그리면 셰이더를 새로 만들게 될까: 재질이 아직 쓰인 적 없고, 같은 꼴(종류·그림 유무·뼈대·바꿔 쓴 셰이더)의 재질도 지나간 적이 없을 때.
 * 꼴이 같으면 three 가 만들어 둔 것을 찾아 쓰므로 값싸다 */
const preKinds = new Set();
const preNew = o => {
  let fresh = false;
  for (const m of [].concat(o.material || [])) {
    if (!m || renderer.properties.get(m).program) continue;
    const k = [m.type, m.map ? 1 : 0, m.normalMap ? 1 : 0, m.emissiveMap ? 1 : 0, m.alphaMap ? 1 : 0, m.roughnessMap ? 1 : 0, m.envMap ? 1 : 0, m.lightMap ? 1 : 0, m.aoMap ? 1 : 0, m.vertexColors ? 1 : 0, m.transparent ? 1 : 0, m.alphaTest ? 1 : 0, m.side, m.flatShading ? 1 : 0, m.fog ? 1 : 0,
      o.isSkinnedMesh ? 1 : 0, o.isInstancedMesh ? (o.instanceColor ? 2 : 1) : 0, o.morphTargetInfluences ? 1 : 0, o.receiveShadow ? 1 : 0, m.onBeforeCompile ? String(m.onBeforeCompile).length : 0, m.customProgramCacheKey ? m.customProgramCacheKey() : '', m.fragmentShader ? m.fragmentShader.length : 0, m.defines ? Object.keys(m.defines).join() : ''].join('|');
    if (!preKinds.has(k)) { preKinds.add(k); fresh = true; }
  }
  return fresh;
};
function prewarmStep() {
  const post_ = (cfg.post || cfg.hd) && post.ok; if (post_ && !post.scene) return;
  const batch = []; let fresh = 0, prog = 0;
  while (preQ.length && batch.length < 4 && fresh < 2 && prog < 1) {
    const o = preQ[0]; let wait = false;
    for (const m of [].concat(o.material || [])) for (const k of ['map', 'normalMap', 'emissiveMap', 'alphaMap', 'roughnessMap']) { const t = m && m[k], im = t && t.isTexture && t.image; if (im && im.complete === false) wait = true; }
    if (wait && preWait < 600) { preWait++; preQ.push(preQ.shift()); break; }      // 그림이 아직 풀리는 중: 뒤로 돌리고 다음 프레임에(10초가 지나도 안 오면 그냥 올린다)
    preQ.shift(); if (!o.parent) continue;
    batch.push(o); const g = o.geometry; if (g && !g.userData.pre) { g.userData.pre = 1; fresh++; }      // 새 모델은 한 프레임에 둘까지
    if (preNew(o)) prog++;                                           // 새 셰이더는 한 프레임에 하나(만드는 데 수십 ms 가 든다)
  }
  if (!batch.length) return;
  if (!preCam) { preCam = new T.PerspectiveCamera(12, 1, 2, 400); preCam.layers.set(PRE); }
  for (const k in L) L[k].layers.enable(PRE);
  const sm = renderer.shadowMap, need = sm.needsUpdate, auto = sm.autoUpdate, back = [];
  for (const o of batch) {
    o.layers.enable(PRE); back.push([o, 'frustumCulled', o.frustumCulled]); o.frustumCulled = false;
    for (let a = o.parent; a; a = a.parent) if (!a.visible) { back.push([a, 'visible', false]); a.visible = true; }
  }
  batch[0].getWorldPosition(preV); preCam.position.set(preV.x, preV.y + 20, preV.z + 150); preCam.lookAt(preV);
  try { sm.autoUpdate = false; sm.needsUpdate = false; renderer.setRenderTarget(post_ ? post.scene : null); renderer.render(scene, preCam); }
  finally {
    sm.needsUpdate = need; sm.autoUpdate = auto; renderer.setRenderTarget(null);
    for (const o of batch) o.layers.disable(PRE); for (let i = back.length - 1; i >= 0; i--) back[i][0][back[i][1]] = back[i][2];
  }
  if (!preQ.length && preEnd) { const f = preEnd; preEnd = null; f(); }
}
function render() {
  renderer.info.reset();
  if (preQ.length) try { prewarmStep(); } catch (e) { preQ.length = 0; }
  /* 그림자 지도는 장면에서 가장 무거운 일 가운데 하나다: 움직이는 것이 있으면 프레임마다, 다들 가만히 있으면 every 프레임마다(또는 45 ms) 다시 그린다 */
  const now = performance.now(), sm = renderer.shadowMap; sm.autoUpdate = false;
  if (moving() || ++shN >= (cfg.every || 1) || now - shT > 45) { sm.needsUpdate = true; shN = 0; shT = now; }
  if ((cfg.post || cfg.hd) && post.ok) {
    try { renderPost(); return; }
    catch (e) { post.ok = false; cfg.post = cfg.bloom = cfg.dof = false; applyPixelRatio(); if (window.console) console.warn('[Scene3D] 후처리 오류, 일반 렌더로 전환:', e && e.message); }
  }
  setFilm(overlay.material.uniforms);
  renderer.setRenderTarget(null); renderer.render(scene, camera);
}

/* ───────────── 품질 단계 ─────────────
 * 자동 조절은 위에서 아래로만 내려간다(피사계 심도 → 블룸 → 그림자 해상도 → 픽셀 비율). px = 그릴 픽셀 수 상한,
 * detail = 머리카락 세부(Avatar.setDetail), every = 그림자 지도를 몇 프레임마다 다시 그릴지 */
const LEVELS = [
  { name: 'high',   post: true,  dof: true,  bloom: true,  shadow: 2048, pr: 2,    px: 3.7e6, detail: 0, every: 1 },
  { name: 'medium', post: true,  dof: false, bloom: true,  shadow: 1536, pr: 1.5,  px: 2.2e6, detail: 1, every: 2 },
  { name: 'medium', post: false, dof: false, bloom: false, shadow: 1536, pr: 1.5,  px: 1.6e6, detail: 2, every: 2 },
  { name: 'low',    post: false, dof: false, bloom: false, shadow: 1024, pr: 1.25, px: 1.3e6, detail: 2, every: 3 },
  { name: 'low',    post: false, dof: false, bloom: false, shadow: 1024, pr: 1,    px: 1.0e6, detail: 2, every: 3 },
  { name: 'low',    post: false, dof: false, bloom: false, shadow: 1024, pr: 0.75, px: 0.8e6, detail: 2, every: 3 },
];
const NAMED = { high: 0, medium: 1, low: 4 };
const cfg = { level: 0, name: 'high', auto: true, post: false, dof: false, bloom: false, shadow: 2048, pr: 2, px: 3.7e6, fps: 0, hd: false, scale: 1 };
const perf = { last: 0, warm: 0, n: 0, acc: 0, buf: new Float32Array(96), bad: 0, first: true, fps0: 0, from: 0, done: false };
let built = false, softGL = false, plainRender = null, buildTimes = null;

function applyPixelRatio() {
  const w = window.innerWidth || 1, h = window.innerHeight || 1;
  const pr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, cfg.pr, Math.sqrt(cfg.px / (w * h))));
  /* 화면(캔버스)은 기기 해상도에 가깝게 두고 장면만 pr 로 그린다. 차이가 거의 없으면(일반 모니터) 바로 그리는 편이 싸다 */
  const full = Math.min(window.devicePixelRatio || 1, cfg.level < 4 ? 2.5 : 2, Math.sqrt((cfg.level < 4 ? 2.6e6 : 2.0e6) / (w * h)));
  cfg.hd = !!(post.ok && post.zok) && full > pr * 1.1; cfg.scale = cfg.hd ? pr / full : 1;
  const out = cfg.hd ? full : pr;
  if (Math.abs(renderer.getPixelRatio() - out) > 0.01) renderer.setPixelRatio(out);
  if (overlay) overlay.visible = !cfg.post && !cfg.hd;
  if (!cfg.post && !cfg.hd) freeTargets();
}
function applyLevel(i) {
  i = clamp(i | 0, 0, LEVELS.length - 1);
  const lv = LEVELS[i];
  cfg.level = i; cfg.name = lv.name; cfg.pr = lv.pr; cfg.px = lv.px;
  cfg.post = lv.post && post.ok; cfg.bloom = lv.bloom && cfg.post; cfg.dof = lv.dof && cfg.post && post.depth;
  cfg.shadow = Math.min(lv.shadow, renderer.capabilities.maxTextureSize);
  const sh = L.key && L.key.shadow;
  if (sh && sh.mapSize.x !== cfg.shadow) { sh.mapSize.set(cfg.shadow, cfg.shadow); if (sh.map) { sh.map.dispose(); sh.map = null; } }
  if (!cfg.dof) freeDof();
  if (window.Avatar && Avatar.setDetail) Avatar.setDetail(P3D.seats.length > 5 ? Math.max(1, lv.detail) : lv.detail);      // 사람이 많으면 가장 촘촘한 머리카락은 쓰지 않는다
  cfg.every = lv.every; shN = 1e9;
  applyPixelRatio();
  perf.warm = Math.min(perf.warm, 28); perf.n = 0; perf.acc = 0;      // 바꾼 직후 몇 프레임은 재지 않는다(타깃·셰이더 준비)
}
/* 자동 조절이 지난번에 내려간 단계를 기억해 두었다가 거기서 시작한다: 켤 때마다 사람이 많은 테이블에 앉은 뒤에야 몇 초 버벅이고 내려가지 않게.
 * 그날만 느렸을 수도 있으니(발열·절전) 사흘이 지나면 잊고 처음부터 다시 잰다 */
const AUTO_KEY = 'p3d.autoLv', autoDev = () => [screen.width, screen.height, Math.round((window.devicePixelRatio || 1) * 4)].join('x');
function autoSaved() { try { const o = JSON.parse(localStorage.getItem(AUTO_KEY) || 'null'); return o && o.k === autoDev() && Date.now() - o.at < 3 * 864e5 && o.lv > 0 && o.lv < LEVELS.length ? o.lv | 0 : 0; } catch (e) { return 0; } }
function autoKeep(lv) { try { localStorage.setItem(AUTO_KEY, JSON.stringify({ lv, k: autoDev(), at: Date.now() })); } catch (e) { /* 저장이 막힌 환경 */ } }
function startLevel() {
  if (softGL) return NAMED.low;                                     // 소프트웨어 렌더러: 잴 것도 없이 가볍게
  let lv = 0;                                                       // 폰·태블릿은 후처리(빛 번짐) 없는 중간에서 시작한다: 보기에는 거의 같고 훨씬 가볍다
  if (!post.ok) lv = 2; else try { if (matchMedia('(pointer: coarse)').matches) lv = 2; } catch (e) { /* 알 수 없으면 데스크톱으로 본다 */ }
  return Math.max(lv, autoSaved());
}
function setQuality(q) {
  if (q === 'auto' || q == null) { cfg.auto = true; perf.done = false; perf.first = true; perf.bad = 0; perf.fps0 = 0; perf.warm = 0; applyLevel(startLevel()); }
  else if (NAMED[q] !== undefined) { cfg.auto = false; applyLevel(NAMED[q]); }
  return cfg.name;
}

/* 프레임 시간의 중앙값으로 판단한다(가끔 튀는 프레임에 속지 않게). 약 1.5 초마다 한 번 */
function measure(now) {
  const d = now - perf.last; perf.last = now;
  if (!(d > 0) || d > 3000 || document.hidden) { perf.n = 0; perf.acc = 0; return; }
  if (perf.warm < 40) { perf.warm++; return; }                       // 처음 프레임들은 셰이더 컴파일로 느리다
  if (preQ.length) { perf.n = 0; perf.acc = 0; return; }             // 모델을 미리 올리는 동안의 프레임은 재지 않는다(그 때문에 화질을 내리지 않게)
  if (perf.n < perf.buf.length) perf.buf[perf.n++] = d;
  perf.acc += d;
  if (perf.acc < 1500 && perf.n < perf.buf.length) return;
  if (perf.n < 4) { cfg.fps = 1000 * perf.n / perf.acc; }
  else {
    /* 중앙값만 보면 16 ms 와 33 ms 가 번갈아 나오는 버벅임을 60 fps 로 잘못 읽는다 → 가장 느린 5% 만 뺀 평균도 함께 본다 */
    const s = perf.buf.subarray(0, perf.n).sort(), m = Math.max(1, Math.floor(perf.n * 0.95)); let sum = 0;
    for (let i = 0; i < m; i++) sum += s[i];
    cfg.fps = Math.min(1000 / s[perf.n >> 1], 1000 * m / sum);
  }
  const fps = cfg.fps; perf.n = 0; perf.acc = 0;
  if (!cfg.auto || perf.done) return;
  if (fps >= 54) { perf.bad = 0; perf.first = false; return; }
  /* 처음 내려가는 동안이나 아주 느릴 때는 바로, 그 뒤로는 두 번 연속 느릴 때 내린다(잠깐 바쁜 장면에 품질을 잃지 않게) */
  if (!perf.first && fps >= 24 && ++perf.bad < 2) return;
  perf.bad = 0;
  if (!perf.fps0) { perf.fps0 = fps; perf.from = cfg.level; }
  if (cfg.level >= NAMED.low) {
    /* 픽셀 비율까지 내렸는데도 처음과 같다면 화면 갱신이 30 Hz 로 묶인 기기(절전 모드 등)다 → 처음 단계로 되돌리고 그만둔다 */
    if (fps >= 24 && fps < perf.fps0 * 1.15 && perf.from < NAMED.low) { perf.done = true; applyLevel(perf.from); autoKeep(perf.from); return; }
    if (cfg.level >= LEVELS.length - 1) { perf.done = true; return; }
  }
  let next = cfg.level + 1;
  if (cfg.level === 0 && dof.amt < 0.01 && fps < 30) next = 2;        // 심도가 꺼져 있었다면 그것만 꺼서는 달라지지 않는다
  else if (fps < 18) next = Math.min(LEVELS.length - 1, cfg.level + 2);
  applyLevel(next); autoKeep(next);
}

/* ───────────── 매 프레임 ───────────── */
function update(dt, now) {
  if (!built) return;
  measure(now);
  const instant = P3D.reduced || P3D.speed < 0.05;
  /* 초점: 켜고 끌 때 0.2 초쯤 걸려 스르륵 맞는다 */
  const want = dof.target != null ? 1 : 0, k = instant ? 1 : 1 - Math.exp(-dt / 170);
  dof.amt += (want - dof.amt) * k; if (Math.abs(want - dof.amt) < 0.002) dof.amt = want;
  if (dof.target != null) dof.dist += (dof.target - dof.dist) * k;
  /* 필름 그레인은 프레임마다 다른 무늬, 벽난로 불은 느리게 일렁인다 */
  if (!P3D.reduced) {
    grainSeed = (grainSeed + 7.31) % 251;
    const t = now * 0.001;
    if (MAT.flame) MAT.flame.uniforms.t.value = t % 1000;
    if (L.fire) L.fire.intensity = L.fire.userData.base * (0.86 + 0.07 * Math.sin(t * 9.1) + 0.05 * Math.sin(t * 14.7 + 1.3) + 0.04 * Math.sin(t * 23.3 + 0.6));
  }
}

function setFocus(d, o) {
  if (o && o.aperture !== undefined) dof.aperture = clamp(+o.aperture || 0, 0, 2);
  if (d == null || !(d > 0)) { dof.target = null; return; }
  if (dof.target == null && dof.amt < 0.01) dof.dist = d;             // 꺼져 있다가 켜질 때는 거리를 바로 맞춘다
  dof.target = d;
}

/* 최근 프레임 통계. texMB = 장면에 걸린 텍스처(다른 모듈 것 포함) + 환경맵, targetMB = 그림자 지도와 후처리 타깃 (어림값) */
function info() {
  const r = renderer.info, seen = new Set(); let bytes = 768 * 1024 * 4, tb = 0;
  const tex = t => {
    if (!t || !t.isTexture || seen.has(t.uuid)) return; seen.add(t.uuid);
    const im = t.image; if (!im || !im.width) return;
    bytes += im.width * im.height * 4 * (t.generateMipmaps === false ? 1 : 1.34);
  };
  scene.traverse(o => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) { for (const k in m) { const v = m[k]; if (v && v.isTexture) tex(v); } if (m.uniforms) for (const k in m.uniforms) tex(m.uniforms[k].value); }
  });
  const rt = t => { if (t) tb += t.width * t.height * (t.texture.type === T.HalfFloatType ? 8 : 4) * (t.isWebGLMultisampleRenderTarget ? 5 : 1) + (t.depthBuffer ? t.width * t.height * 4 * (t.isWebGLMultisampleRenderTarget ? 5 : 1) : 0); };
  for (const k of ['scene', 'full', 'dofA', 'dofB']) rt(post[k]);
  for (const t of post.bd.concat(post.bu)) rt(t);
  if (L.key && L.key.shadow.map) tb += cfg.shadow * cfg.shadow * 8;
  const mb = v => Math.round(v / 1048576 * 10) / 10;
  return { calls: r.render.calls, triangles: r.render.triangles, textures: r.memory.textures, geometries: r.memory.geometries, programs: r.programs ? r.programs.length : 0, texMB: mb(bytes), targetMB: mb(tb), ownTexMB: mb(texBytes), buildMs: buildTimes };
}

function build() {
  if (built) return;
  /* 소프트웨어 렌더러인지(헤드리스 테스트·GPU 가 막힌 브라우저) */
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    softGL = /swiftshader|llvmpipe|software|softpipe/i.test(name);
  } catch (e) { softGL = false; }

  const t0 = performance.now(), tm = {}; let tl = t0;
  const lap = k => { const n = performance.now(); tm[k] = Math.round(n - tl); tl = n; };
  makeTextures(); lap('textures');
  buildShell(); buildDoorway(); buildFireplace(); buildBar(); buildWallDecor();
  buildMainTable(); buildMainPendant(); buildFurniture(); lap('geometry');
  bakeShell(); lap('lightmap');
  buildMeshes(); lap('meshes');
  buildLights(); buildFx();
  initPost(); lap('post');
  bakeEnvironment(); lap('env');
  tm.total = Math.round(performance.now() - t0); buildTimes = tm;

  plainRender = P3D.render;
  P3D.render = render;
  if (window.View) View.onResize = applyPixelRatio;
  /* 폰이 뒤에 있던 앱의 그래픽을 거둬 갔다가 돌려준 경우: 그림과 도형은 three 가 다시 올리지만, 구워 둔 환경맵(금속·칩의 비침)은 직접 다시 굽는다 */
  P3D.canvas.addEventListener('webglcontextrestored', () => setTimeout(() => { if (!built) return; shN = 1e9; stir = 8; try { bakeEnvironment(true); } catch (e) { /* 비침만 없이 계속한다 */ } }, 0));
  built = true;
  let q = null;
  try { const m = /[?&]q=(high|medium|low|auto)\b/.exec(location.search || ''); if (m) q = m[1]; } catch (e) { /* 주소를 읽을 수 없는 환경 */ }
  setQuality(q || 'auto');
}

/* 게임 도중 처음 나타나는 물건(은은한 빛, 벽 모니터 …) 때문에 셰이더를 새로 만들다 끊기지 않게, 시작할 때 모두 만들어 둔다 */
function warm() {
  if (!built) return;
  const soon = [];
  try {
    /* 아직 장면에 없지만 곧 나올 것: 칩 더미, 불빛 받은 카드(처음 쪼는 순간), 벽 모니터. 재질은 버리지 않는다(버리면 셰이더도 함께 지워진다) */
    const put = o => { o.position.y = -9; o.receiveShadow = true; scene.add(o); soon.push(o); };
    if (window.Chips) put(Chips.sample());
    if (window.Cards) for (const m of [sharp(new T.MeshStandardMaterial({ map: Cards.backTex, emissiveMap: Cards.backTex, emissive: 0xffffff })), new T.MeshBasicMaterial({ map: Cards.backTex, toneMapped: false })]) put(new T.Mesh(keep(new T.PlaneGeometry(0.01, 0.01)), keep(m)));
    if ((cfg.post || cfg.hd) && post.ok) { renderer.getDrawingBufferSize(_sz); const w = Math.round(_sz.x * cfg.scale), h = Math.round(_sz.y * cfg.scale); if (w > 1 && (post.w !== w || post.h !== h)) makeTargets(w, h); }
    /* 전에는 여기서 장면의 셰이더를 모두 만들고 그림도 모두 올렸다(앱을 여는 시간의 큰 몫). 이제 첫 화면에 보이는 것은 첫 프레임이 만들고,
     * 나머지는 prewarm 이 프레임마다 하나씩 만든다: 화면이 더 일찍 뜨고, 다른 것이 처음 보일 때는 이미 준비되어 있다 */
    prewarm(scene);
    if (cfg.dof && post.ok && post.depth) { const rt = new T.WebGLRenderTarget(4, 4, { depthBuffer: false }); for (const k in post.mats) if (/^dof/.test(k)) pass(post.mats[k], rt); rt.dispose(); }
  } catch (e) { /* 미리 만들지 못해도 게임은 된다 */ }
  const end = () => { for (const o of soon) { scene.remove(o); if (o.isInstancedMesh) o.dispose(); } };
  if (preQ.length) preEnd = end; else end();
  renderer.setRenderTarget(null);
}

function dispose() {
  if (!built) return;
  built = false;
  if (plainRender) P3D.render = plainRender;
  if (window.View && View.onResize === applyPixelRatio) View.onResize = null;
  for (const k in MESH) { const m = MESH[k]; if (m && m.parent) m.parent.remove(m); delete MESH[k]; }
  if (overlay && overlay.parent) overlay.parent.remove(overlay);
  for (const k in L) { const l = L[k]; if (l.parent) l.parent.remove(l); if (l.target && l.target.parent) l.target.parent.remove(l.target); if (l.shadow && l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; } delete L[k]; }
  freeTargets();
  if (scene.environment) scene.environment = null; if (envRT) { envRT.dispose(); envRT = null; }
  for (const d of disposables) if (d && d.dispose) d.dispose();
  disposables.length = 0;
  renderer.info.autoReset = true;
}

window.Scene3D = {
  BJ, CAGE, bjShape,
  build, update, sharp, setQuality, setFocus, info, dispose, warm, prewarm, preload, get preLeft() { return preQ.length; }, get shErr() { return leanShaders.err; },
  seats() { setQuality(cfg.auto ? 'auto' : cfg.name); },
  get quality() { return { name: cfg.name, level: cfg.level, auto: cfg.auto, post: cfg.post, dof: cfg.dof, bloom: cfg.bloom, shadow: cfg.shadow, pixelRatio: renderer.getPixelRatio(), scenePixelRatio: renderer.getPixelRatio() * cfg.scale, sharpCards: cfg.hd, fps: Math.round(cfg.fps * 10) / 10 }; },
  look: LOOK, lights: L, cupHolders,
  _dbg: { post, cfg, perf, dof, MAT, MESH, TX, measure, applyLevel },             // 검증 스크립트용(계약 아님)
};
})();
