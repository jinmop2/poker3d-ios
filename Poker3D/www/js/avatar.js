/* avatar.js — 사람 모형에 입히는 뼈대 메시(얼굴·머리카락·옷).  전역: Avatar
 *
 *   Avatar.has(id)                 CAST[id](js/cast-*.js) 가 실려 있는지
 *   Avatar.shape(id) → {sx, neck, top}   People 이 어깨 너비·목 자리를 맞추는 데 쓰는 치수
 *   av = Avatar.build(id, group)   메시를 만들어 group(사람 모형의 로컬 좌표)에 붙인다
 *   av.pose(s)                     매 프레임: People 이 푼 몸통·머리·팔을 뼈에 옮긴다
 *        s = { torso(Matrix4), headQ, arms:[L, R](S·E·W·Qh), ep, ey, blink, smile, brow, talk }
 *   av.ready → Promise<bool>       그림까지 다 풀리면 true, 실패하면 false(People 이 옛 모형으로 되돌린다)
 *   av.eyeMid(out) / av.tone / av.dispose()
 *
 * 손은 여기에 없다. 카드·칩에 닿는 계산이 모두 people.js 의 손에 맞춰져 있어서 그 손을 그대로 쓰고, 소매 끝을 그 손목에 맞춘다.
 * 메시는 앉아서 두 손을 테이블에 얹은 자세로 구워져 있고(BASE_LEAN), 뼈 행렬은 그 자세에서 지금 자세로 가는 변환이다.
 * 팔은 뼈 길이가 People 의 팔(L1, L2)과 조금 달라서 뼈 방향으로만 늘려 관절이 정확히 겹치게 한다.
 * 자료: MakeHuman(CC0) 기본 메시와 옷을 바탕으로 직접 빚은 얼굴·머리카락.
 */
(function () {
'use strict';
const T = THREE, V3 = T.Vector3, QT = T.Quaternion, M4 = T.Matrix4;
const HIP = [0, 0.53, -0.152], LEAN = 0.14;
const NAMES = ['torso', 'neck', 'head', 'clavL', 'clavR', 'uaL', 'uaR', 'la1L', 'la1R', 'la2L', 'la2R', 'haL', 'haR', 'eyeL', 'eyeR'];
const I = {}; NAMES.forEach((n, i) => { I[n] = i; });
const T0INV = new M4().compose(new V3().fromArray(HIP), new QT().setFromAxisAngle(new V3(1, 0, 0), LEAN), new V3(1, 1, 1)).invert();
const T0QI = new QT().setFromAxisAngle(new V3(1, 0, 0), -LEAN), ONE = new V3(1, 1, 1), IDENT = new M4();
/* 변형: 실려 있는 사람의 메시를 얼굴·머리 모양과 색만 바꿔 다른 사람으로 쓴다(더 내려받는 것이 없다).
 * from 바탕  skin 살결 배율  hair 머리색 배율  cloth [r,g,b, 밝기 배율] 옷의 어두운 부분을 이 색으로  drop 뺄 부분
 * hairOf 머리카락을 빌려 올 사람(flip = 가르마 반대로)  updo 묶은 꼬리를 떼고 목덜미에 모아 올린 머리로
 * add [사람, 부분, 밀어 올릴 만큼, 제 머리색에 맞추는 배율] 그 사람의 머리 조각을 더한다
 * face { w 얼굴 폭, jaw 턱 폭, len 턱 길이, nose 코 높이, brow 이마·눈 폭 } (0 = 그대로)   bob 어깨 위로 자른 머리(턱 아래 길이의 배율)  glasses 테 색 */
const VARY = {
  taeo: { from: 'minjun', hairOf: 'doyun', flip: true, skin: [1.04, 1, 0.95], hair: [4.6, 2.9, 1.8], cloth: [0.30, 0.17, 0.08, 1], face: { w: 0.045, jaw: 0.07, len: -0.03, nose: -0.0025, brow: 0.01 } },
  yuna: { from: 'jia', skin: [0.98, 0.95, 0.92], hair: [4.2, 2.4, 1.5], cloth: [0.06, 0.12, 0.26, 1.2], face: { w: -0.025, jaw: -0.05, len: 0.035, nose: 0.002, brow: -0.01 }, bow: false, glasses: 0x3a2a20 },
  gangmin: { from: 'doyun', hairOf: 'minjun', skin: [1.2, 1.2, 1.2], hair: [1, 1, 1.1], cloth: [0.05, 0.10, 0.20, 1], face: { w: 0.01, jaw: 0.09, len: 0.07, nose: 0.003, brow: 0.02 }, glasses: 0x101014 },
  /* 카운터 직원 */
  mina: { from: 'jia', hairOf: 'jia', flip: true, skin: [1.0, 0.97, 0.94], hair: [3.7, 2.05, 1.35], cloth: [1, 0.97, 0.90, 0.82], face: { w: 0.03, jaw: 0.02, len: 0.01, nose: -0.0015, brow: 0.012 } },
  /* 블랙잭 딜러 */
  yeji: { from: 'jia', updo: true, skin: [1.03, 1.0, 0.98], hair: [0.7, 0.72, 0.85], cloth: [1, 0.97, 0.90, 0.82], face: { w: -0.02, jaw: -0.03, len: 0.03, nose: 0.0015, brow: -0.006 } },
  sohee: { from: 'seoyeon', hairOf: 'jia', push: 0.0120, skin: [1.05, 1.05, 1.06], hair: [3.4, 1.5, 1.1], cloth: [0.28, 0.21, 0.34, 1.5], face: { w: 0.05, jaw: 0.03, len: -0.05, nose: -0.002, brow: 0.015 } },
};
const made = {}, custom = {};
function cast(id) {
  const all = window.CAST; if (!id || !all) return null;
  /* 내 캐릭터: '얼굴~살결,머리색,옷' — 그 얼굴의 메시는 그대로 쓰고(gid) 색만 바꾼다 */
  if (id.indexOf('~') > 0) {
    if (made[id]) return made[id]; const [f, code] = id.split('~'), C0 = cast(f), w = custom[code]; if (!C0 || !w) return C0;
    const v = Object.assign({ from: f }, C0.v); if (w.skin) v.skin = (v.skin || [1, 1, 1]).map((c, i) => c * w.skin[i]); if (w.hair) v.hair = w.hair; if (w.cloth) v.cloth = w.cloth;
    return made[id] = Object.assign({}, C0, { v, gid: C0.gid || f, tone: w.skin ? C0.tone.map((c, i) => Math.min(1, c * Math.pow(w.skin[i], 0.45))) : C0.tone });
  }
  const v = VARY[id]; if (!v) return all[id] || null;
  if (made[id]) return made[id]; const C = all[v.from]; if (!C) return null;
  const F = v.face, H = C.J.head, eyY = (C.eye[0][1] + C.eye[1][1]) / 2, eyZ = C.eye[0][2], s01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  /* 머리 둘레를 한 장의 매끄러운 변형으로 옮긴다: 얼굴·머리카락·속눈썹·눈이 함께 따라간다. 목(머리뼈 자리) 아래는 그대로 */
  const bend = p => {
    const up = s01((p[1] - H[1] + 0.015) / 0.06), low = s01((eyY - 0.02 - p[1]) / 0.06), front = s01((p[2] - H[2] - 0.02) / 0.06), x = p[0], dy = p[1] - eyY;
    p[0] = x * (1 + up * (F.w + F.jaw * low * front + F.brow * s01(1 - Math.abs(dy) / 0.05)));
    if (dy < -0.02) p[1] += up * front * (dy + 0.02) * F.len * 2;
    const nz = Math.exp(-(x * x) / 0.00018 - (dy + 0.036) * (dy + 0.036) / 0.0005) * s01((p[2] - eyZ) / 0.015); p[2] += up * F.nose * nz; return p;
  };
  /* 빌려 온 머리카락: 눈 높이·머리뼈 자리를 맞춰 옮긴다 */
  let parts = C.parts, tex = C.tex; const mid = c => [(c.eye[0][0] + c.eye[1][0]) / 2, (c.eye[0][1] + c.eye[1][1]) / 2, c.eye[0][2]], m0 = mid(C);
  const lend = (D, q) => { const m = mid(D), k = D.id + '_' + q.tex; tex[k] = D.tex[q.tex]; return Object.assign({}, q, { tex: k, name: D.id + '_' + q.name, cap: q.name === 'haircap', off: [0, 1, 2].map(i => m0[i] - m[i]), flip: v.flip }); };
  if (v.hairOf || v.add) tex = Object.assign({}, tex);
  if (v.hairOf) { const D = all[v.hairOf]; parts = parts.filter(q => q.kind !== 'hair').concat(D.parts.filter(q => q.kind === 'hair').map(q => Object.assign(lend(D, q), { push: q.name === 'haircap' ? 0 : v.push }))); }
  if (v.add) { const D = all[v.add[0]]; parts = parts.concat(D.parts.filter(q => q.name === v.add[1]).map(q => Object.assign(lend(D, q), { push: v.add[2], dye: v.add[3] || q.dye, opt: Object.assign({}, q.opt, { sp: 1 }) }))); }
  /* 딜러 옷의 이름표는 딜러 것이다. 넥타이를 안 매는 사람은 넥타이 조각도 뺀다 */
  parts = parts.filter(q => q.name !== 'nametag' && !(q.name === 'bow' && v.bow === false));
  return made[id] = Object.assign({}, C, { id, v, bend, parts, tex, eyY, headZ: H[2], eye: C.eye.map(e => bend(e.slice())), glint: C.glint.map(e => bend(e.slice())), ears: C.ears.map(e => bend(e.slice())), bow: v.bow === false ? null : C.bow,
    tone: C.tone.map((c, i) => Math.min(1, c * Math.pow(v.skin[i], 0.45))), neckY: H[1] });
}

function bytes(s) { const b = atob(s), n = b.length, a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = b.charCodeAt(i); return a.buffer; }

/* 묶은 꼬리: 높이 y 밑까지 내려온 조각을 통째로 뺀다(이어진 삼각형을 따라 번져 간다) */
function untail(q, p, ix, y) {
  const off = new Uint8Array(q.n); for (let i = 0; i < q.n; i++) off[i] = q.lo[1] + p[i * 3 + 1] * q.sc[1] < y ? 1 : 0;
  for (let more = true; more;) { more = false; for (let i = 0; i < ix.length; i += 3) { const s = off[ix[i]] + off[ix[i + 1]] + off[ix[i + 2]]; if (s && s < 3) { off[ix[i]] = off[ix[i + 1]] = off[ix[i + 2]] = 1; more = true; } } }
  return ix.filter((v, i) => !off[ix[i - i % 3]]);
}

function geometry(q, C) {
  const n = q.n, g = new T.BufferGeometry(), p = new Uint16Array(bytes(q.pos)), nr = new Int8Array(bytes(q.nrm)), u = new Uint16Array(bytes(q.uv));
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = q.lo[k] + p[i * 3 + k] * q.sc[k]; nrm[i * 3 + k] = nr[i * 3 + k] / 127; }
    uv[i * 2] = q.ul[0] + u[i * 2] * q.us[0]; uv[i * 2 + 1] = q.ul[1] + u[i * 2 + 1] * q.us[1];
  }
  if (C && C.bend && q.kind !== 'clothes') {
    const t = [0, 0, 0], cut = C.v.bob, y0 = C.neckY + 0.005;
    for (let i = 0; i < n; i++) { const j = i * 3; t[0] = pos[j]; t[1] = pos[j + 1]; t[2] = pos[j + 2]; if (q.off) { t[0] += q.off[0]; t[1] += q.off[1]; t[2] += q.off[2]; if (q.flip) { t[0] = -t[0]; nrm[j] = -nrm[j]; }
      if (q.push) { const u = Math.max(0, Math.min(1, (C.eyY + 0.125 - t[1]) / 0.090)), h = q.push * u * u * (3 - 2 * u), r = Math.hypot(t[0], t[2] - C.headZ) || 1; t[0] += t[0] / r * h; t[2] += (t[2] - C.headZ) / r * h; } } C.bend(t); if (cut && q.kind === 'hair' && t[1] < y0) t[1] = y0 - (y0 - t[1]) * cut; pos[j] = t[0]; pos[j + 1] = t[1]; pos[j + 2] = t[2]; }
  }
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nrm, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new T.BufferAttribute(new Uint8Array(bytes(q.bi)), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(new Uint8Array(bytes(q.bw)), 4, true));
  let ix = new Uint16Array(bytes(q.idx));
  if (C && C.v && C.v.updo && q.kind === 'hair') ix = untail(q, p, ix, C.neckY - 0.0565);
  if (q.flip) for (let i = 0; i < ix.length; i += 3) { const a = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = a; }      // 뒤집은 메시는 앞뒤 면도 뒤집힌다
  g.setIndex(new T.BufferAttribute(ix, 1));
  if (q.mo) {
    g.morphTargetsRelative = true;
    g.morphAttributes.position = ['blink', 'smile', 'brow'].concat(q.mo.talk ? 'talk' : []).map(k => {
      const m = q.mo[k], a = new Float32Array(n * 3); if (m) { const ix = new Uint16Array(bytes(m.i)), d = new Int16Array(bytes(m.d)); for (let i = 0; i < ix.length; i++) for (let c = 0; c < 3; c++) a[ix[i] * 3 + c] = d[i * 3 + c] * m.s; }
      const at = new T.BufferAttribute(a, 3); at.name = k; return at;
    });
    /* 웃을 때 법선이 도는 몫(sn): 뺨이 솟으면 빛도 따라 돈다. 나머지 모프는 0 */
    if (q.sn) { const z = new T.BufferAttribute(new Float32Array(n * 3), 3), a = new Float32Array(n * 3), ix = new Uint16Array(bytes(q.sn.i)), d = new Int8Array(bytes(q.sn.d)); for (let i = 0; i < ix.length; i++) for (let c = 0; c < 3; c++) a[ix[i] * 3 + c] = d[i * 3 + c] * q.sn.s; g.morphAttributes.normal = g.morphAttributes.position.map((x, i) => i === 1 ? new T.BufferAttribute(a, 3) : z); }
  }
  g.boundingSphere = new T.Sphere(new V3(0, 0.95, 0.1), 0.95);
  return g;
}

/* 레일·상판에 닿은 몸: 파고든 깊이 p 만큼 옷과 살이 레일 모양대로 눌린다(몸통 뼈를 따르는 점만). 레일은 타원 귀퉁이로 본다.
 * avPa = 레일 바깥 가장자리 z, 좌우로 휜 정도, 윗면 높이, p   avPb = 귀퉁이 타원의 뒤·위 반지름, 가장자리가 좌우로 기운 정도, 지수(= (SOFT+p)/(SOFT-0.001)). 가장 깊은 점이 겉면에, SOFT 만큼 떨어진 점은 제자리에 남는다 */
const SOFT = 0.045;      // 눌림이 번지는 살의 두께
const PRESS = `#include <skinning_vertex>
 if (avPa.w > 0.0) {
  vec2 pi = vec2(transformed.z - avPa.x - (avPb.z + avPa.y * transformed.x) * transformed.x, avPa.z - transformed.y), pv = max(avPb.xy - pi, 0.0); float pl = length(pv);
  vec2 pg = pl > 1e-4 ? pv / pl : pi.x < pi.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0); float ps = pl > 1e-4 ? pl - pl / length(pv / avPb.xy) : -min(pi.x, pi.y);
  if (ps < 0.045) {
   float pu = max(ps + avPa.w, 0.0) / (0.045 + avPa.w), pf = pow(pu, avPb.w), pw = dot(skinWeight, vec4(lessThan(skinIndex, vec4(0.5))) + vec4(lessThan(abs(skinIndex - 3.5), vec4(0.6))));
   transformed.zy += vec2(-pg.x, pg.y) * ((0.001 + 0.044 * pf - ps) * pw);
   vec3 pn = normalize(normalMatrix * vec3(0.0, pg.y, -pg.x)); vNormal = normalize(vNormal + pn * (dot(vNormal, pn) * (1.0 / max(pf / max(pu, 0.001), 0.25) - 1.0) * pw));
  }
 }`;
const pressed = (s, u) => { s.uniforms.avPa = u.a; s.uniforms.avPb = u.b; s.vertexShader = 'uniform vec4 avPa, avPb;\n' + s.vertexShader.replace('#include <skinning_vertex>', PRESS); };

/* 살결: 빛의 경계가 붉고 부드럽게 번지게 한다(손에도 같은 것을 쓴다) */
function skinShade(m, press) {
  if (press) m.customProgramCacheKey = () => 'bodyskin';
  m.onBeforeCompile = s => {
    if (press) pressed(s, press);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>',
      '#include <lights_fragment_end>\n float avF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0); reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.17, 0.105, 0.09) + diffuseColor.rgb * vec3(0.22, 0.10, 0.07) * avF;');
  };
  return m;
}

/* 머리카락은 한 번만 그린다: 가장자리의 투명도를 MSAA 표본 덮기(alpha to coverage)로 바꿔, 반투명 층을 따로 겹쳐 그리지 않아도 끝이 부드럽다 */
const A2C = !!(window.P3D && P3D.renderer.capabilities.isWebGL2);
/* 머리 테두리에 드는 바 불빛: 어두운 머리가 어두운 벽에 묻히지 않게, 바 쪽(−z)·위쪽을 보는 가장자리만. rim = 머리마다의 세기(적혀 있으면 옆 가장자리까지 넓고 덜 붉게) */
const RIM = r => `vec3 avV = normalize(vViewPosition); vec3 avB = normalize((viewMatrix * vec4(0.0, 0.55, -0.83, 0.0)).xyz); float avR = pow(1.0 - saturate(abs(dot(normal, avV))), ${r ? '2.6' : '3.0'}) * smoothstep(${r ? '-0.80' : '-0.35'}, 0.65, dot(normal, avB)); reflectedLight.directSpecular += vec3(1.0, ${r ? '0.79, 0.60' : '0.72, 0.46'}) * avR * ${(0.055 * (r || 1)).toFixed(3)};`;
/* 딜러 머리(opt.gl)의 윤기: 그림에는 결만 있고, 위에서 드는 빛을 받는 고리 하나를 여기서 셈한다. 밝은 가닥과 어두운 가닥에서 고리가 어긋나 띠가 결을 따라 부서진다.
 * g = [고리 각, 너비, 세기, 가닥마다 어긋남, 옆면(빛이 비껴가는 면) 밝기, 1 / 그림 평균 밝기] */
const GLOSS = g => { const f = g.map(x => x.toFixed(3)); return `#include <normal_fragment_maps>
 vec3 avW = inverseTransformDirection(normal, viewMatrix); float avS = clamp(dot(texelColor.rgb, vec3(0.4, 0.4, 0.2)) * ${f[5]} - 1.0, -0.9, 1.2), avT = (acos(clamp(dot(avW, vec3(0.0, 0.87, 0.49)), -1.0, 1.0)) - ${f[0]} + avS * ${f[3]}) / ${f[1]};
 diffuseColor.rgb *= mix(${f[4]}, 1.0, smoothstep(-0.2, 0.7, avW.y)); diffuseColor.rgb += (diffuseColor.rgb * 2.6 + vec3(0.030, 0.019, 0.012) * dot(diffuse, vec3(0.7))) * (${f[2]} * exp(-avT * avT) * clamp(0.75 + 0.6 * avS, 0.1, 1.5));`; };
function hairShade(m, sp, rim, gl) {
  m.onBeforeCompile = s => {
    if (gl) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', GLOSS(gl));
    s.fragmentShader = s.fragmentShader.replace('#include <alphatest_fragment>', 'diffuseColor.a = smoothstep(0.08, 0.72, diffuseColor.a);\n#include <alphatest_fragment>')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + (sp < 1 ? 'reflectedLight.directSpecular *= ' + sp.toFixed(2) + '; reflectedLight.indirectSpecular *= ' + sp.toFixed(2) + ';\n' : '') + RIM(rim));
  };
  m.customProgramCacheKey = () => 'hair' + sp + '_' + (rim || 0) + '_' + (gl || ''); return m;
}

/* 세부 단계 0(높음) 1(중간) 2(낮음): 머리카락 가닥(가로 3 × 세로 rows 점의 띠)의 마디를 솎은 색인으로 갈아 끼운다. 꼭짓점은 그대로 쓴다 */
let detail = 0; const lods = new Set();
function strandLods(g) {
  const ix = g.index.array, n = g.attributes.position.count; let cells = 1;
  /* 첫 가닥의 길이: 색인이 (0,1,4)(1,2,5) 꼴로 이어지다가 새 가닥에서 한 줄을 건너뛴다 */
  const quads = new Set(); for (let i = 0; i < ix.length; i += 3) quads.add((Math.min(ix[i], ix[i + 1], ix[i + 2]) / 3) | 0);
  while (quads.has(cells)) cells++;
  const rows = cells + 1, per = rows * 3; if (rows < 4 || n % per || ix.length !== n / per * cells * 12) return null;
  const make = (keep, wide) => { const o = []; for (let b = 0; b < n; b += per) for (let k = 0; k + 1 < keep.length; k++) { const p = b + keep[k] * 3, q = b + keep[k + 1] * 3; for (let c = 0; c < 2; c += wide) { const x = p + c, y = p + c + wide, z = q + c, w = q + c + wide; o.push(x, y, w, x, w, z); } } return new T.BufferAttribute(new Uint16Array(o), 1); };
  /* 정수리는 많이 굽어 있어 뿌리 쪽 마디는 남기고 끝으로 갈수록 솎는다(고르게 솎으면 가닥이 두피 밑으로 파고든다) */
  const pick = cells >= 10 ? [[0, 1, 2, 3, 4, 6, 8, 10], [0, 1, 2, 4, 6, 10]] : cells === 7 ? [[0, 1, 2, 3, 5, 7], [0, 1, 2, 4, 7]] : null;
  return pick ? [g.index, make(pick[0], 1), make(pick[1], 1)] : null;
}
function setDetail(d) { detail = d; for (const L of lods) { if (L.ix) L.me.geometry.index = L.ix[d]; } }

/* 같은 그림(속눈썹·두피 …)은 사람끼리 나눠 쓴다 */
const shared = new Map();
function texture(k, src) {
  let e = shared.get(src); if (e) return e;
  const im = new Image(), t = new T.Texture(im); t.encoding = /normal/.test(k) ? T.LinearEncoding : T.sRGBEncoding; t.anisotropy = 4;
  e = { t, wait: new Promise(res => { im.onload = () => { t.needsUpdate = true; res(true); }; im.onerror = () => res(false); }) }; im.src = src; shared.set(src, e); return e;
}

/* 옷은 굽은 면이라, 카드에 맞춘 아주 작은 그림자 여유(1.2 mm)로는 제 그림자가 동심원 무늬로 얼룩진다 → 옷만 5 mm */
const ease = s => { s.vertexShader = s.vertexShader.replace('#include <shadowmap_vertex>', T.ShaderChunk.shadowmap_vertex.replace(/spotLightShadows\[ i \]\.shadowNormalBias/g, '0.005')); };
/* 옷 색 바꾸기: 어두운 천만 새 색으로(흰 셔츠 깃 등 밝은 곳은 그대로), 결의 밝고 어두움은 남긴다 */
/* 딜러 옷에만 적힌 값(opt): sp 번들거림 배율, fill 그늘에 되비치는 빛(가슴 밑 조끼가 검은 구멍이 되지 않게), rim 옆으로 돌아간 면이 가라앉는 정도(소매가 둥글고 가늘어 보인다) */
function clothShade(m, c, press, o) {
  const { sp = 1, fill = 0, rim = 0 } = o || {}, own = sp !== 1 || fill || rim;
  m.onBeforeCompile = s => {
    ease(s); pressed(s, press);
    if (own) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
 float avE = 1.0 - ${rim.toFixed(2)} * pow(1.0 - saturate(abs(dot(geometryNormal, normalize(vViewPosition)))), 1.6); reflectedLight.directDiffuse *= avE; reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * avE + diffuseColor.rgb * ${fill.toFixed(3)}; reflectedLight.directSpecular *= ${sp.toFixed(2)}; reflectedLight.indirectSpecular *= ${sp.toFixed(2)};`);
    if (!c) return;
    s.uniforms.vTint = { value: new T.Vector4(c[0], c[1], c[2], c[3]) };
    s.fragmentShader = 'uniform vec4 vTint;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n float vL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(vTint.rgb * (0.35 + vL * 6.0) * 0.55 * vTint.a, diffuseColor.rgb, smoothstep(0.22, 0.45, vL));');
  };
  m.customProgramCacheKey = () => (c ? 'cloth' : 'plaincloth') + (own ? [sp, fill, rim] : ''); return m;
}
function materials(q, tx, v, press) {
  const o = q.opt || {}, k = o.k || 1, morph = !!q.mo, hair = q.kind === 'hair';
  const b = { skinning: true, morphTargets: morph, morphNormals: !!q.sn, map: tx[q.tex], roughness: o.rough || (q.kind === 'body' ? 0.62 : hair ? 0.7 : 0.85),
    color: new T.Color().setScalar((q.kind === 'body' ? 0.60 : hair ? 0.8 : 0.66) * k) };
  if (v && v.skin && q.kind === 'body') b.color.multiply(new T.Color(v.skin[0], v.skin[1], v.skin[2]));
  if (v && v.hair && hair) { const d = q.dye || [1, 1, 1]; b.color.multiply(new T.Color(v.hair[0] / d[0], v.hair[1] / d[1], v.hair[2] / d[2])); }      // dye = 그 머리 그림이 이미 밝은 만큼
  if (q.nmap) b.normalMap = tx[q.nmap];
  const std = x => new T.MeshStandardMaterial(Object.assign({}, b, x));
  if (q.kind === 'eyes') return [std({ roughness: 1, envMapIntensity: 0.12, color: new T.Color(1, 0.97, 0.96), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 0 })];      // 눈알을 눈꺼풀보다 살짝 뒤로: 눈 밑 살에 검은 점이 비치던 것
  if (hair && A2C) return [hairShade(std(Object.assign({ side: T.DoubleSide, alphaTest: 0.12, alphaToCoverage: true }, q.name === 'haircap' || q.cap ? {} : { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -260 })), o.sp || 1, o.rim, o.gl)];   // 가닥을 두피보다 1 mm 남짓 앞에 둔다
  if (hair && o.gl) b.color.multiplyScalar(1.6);      // 윤기를 셈하지 못하는 옛 기기(WebGL1): 그림이 어두운 만큼 밝혀 둔다
  if (hair) return [std({ side: T.DoubleSide, alphaTest: 0.55 }), std({ side: T.DoubleSide, transparent: true, depthWrite: false, alphaTest: 0.02 })];
  if (q.kind === 'eyelashes') return [std({ side: T.DoubleSide, transparent: true, depthWrite: false, alphaTest: 0.02 })];
  if (q.kind === 'clothes') { const m = std({ side: T.DoubleSide, alphaTest: 0.5 }); return [clothShade(m, v && q.name !== 'shirt' && q.name !== 'bow' && v.cloth, press, o)]; }      // 흰 셔츠와 검은 넥타이는 물들이지 않는다
  return [skinShade(std({}), press)];
}

/* 팔 굵기: 어깨에서 손목까지 고르게 가늘어지도록 다시 맞춘다. 본디 메시는 위팔 가운데가 손목보다 가늘거나(여자) 지나치게 굵었다(두꺼운 겉옷).
 * 팔을 따라 평균 반지름을 재고, 목표 굵기(mm, 어깨 → 팔꿈치 → 손목)가 되도록 뼈에서 바깥 방향으로만 늘이거나 줄인다. 주름의 들쭉날쭉함은 절반쯤만 남긴다 */
const GIRTH = {
  f: [50, 46, 43, 41, 39.5, 38, 37, 36, 35, 33.5, 32, 30.5, 29, 28],
  jia: [43, 39.5, 36.3, 34.3, 33, 32.1, 31.3, 30.5, 29.3, 28.3, 27.5, 27, 26, 25.5],
  minjun: [66, 61, 57, 54, 52, 50, 48.5, 47.5, 46, 44.5, 43, 41.5, 40, 38.5],
  doyun: [70, 65, 61, 58, 56, 54, 52.5, 51, 50, 48.5, 47, 46, 45, 43.5],
};
function regirth(g, C, id, skin) {
  const P = g.attributes.position, SI = g.attributes.skinIndex.array, SW = g.attributes.skinWeight.array, NB = 28, R = GIRTH[C.base || (C.v ? C.v.from : id)] || GIRTH.f, n = P.count;
  const v = new V3(), c = new V3(), ax = new V3(), hit = new Uint8Array(n);
  for (let sd = 0; sd < 2; sd++) {
    const k = sd ? 'R' : 'L', J = ['S', 'E', 'W'].map(x => new V3().fromArray(C.J[x + k])), l1 = J[0].distanceTo(J[1]), l2 = J[1].distanceTo(J[2]), L = l1 + l2;
    const on = [], sum = new Float32Array(NB), cnt = new Float32Array(NB);
    for (let i = 0; i < n; i++) {
      let w = 0, W = 0; for (let q = 0; q < 4; q++) { const b = SI[i * 4 + q], x = SW[i * 4 + q]; W += x; if (b >= I.uaL && b <= I.haR && (b - I.uaL) % 2 === sd) w += x; }
      if (!W || w / W < 0.15) continue; w /= W;
      let best = 9, s = 0, cx = 0, cy = 0, cz = 0; v.fromBufferAttribute(P, i);
      for (let e = 0; e < 2; e++) {
        ax.subVectors(J[e + 1], J[e]); const len = ax.length(); ax.divideScalar(len); c.subVectors(v, J[e]);
        const u = Math.max(0, Math.min(e ? len + 0.05 : len, c.dot(ax))); c.copy(J[e]).addScaledVector(ax, u); const d = c.distanceTo(v);
        if (d < best) { best = d; s = (e ? l1 : 0) + u; cx = c.x; cy = c.y; cz = c.z; }
      }
      const t = Math.min(0.9999, s / L); on.push([i, w, t, best, cx, cy, cz]);
      if (w > 0.6) { const b = Math.floor(t * NB); sum[b] += best; cnt[b]++; }
    }
    const mean = new Float32Array(NB); let last = 0;
    for (let b = 0; b < NB; b++) { if (cnt[b] > 2) last = sum[b] / cnt[b]; mean[b] = last; }
    for (let b = NB - 1; b >= 0; b--) if (!mean[b]) mean[b] = mean[b + 1];
    const m2 = mean.map((x, b) => (mean[Math.max(0, b - 1)] + 2 * x + mean[Math.min(NB - 1, b + 1)]) / 4);
    const at = (A, t) => { const x = Math.max(0, Math.min(A.length - 1.001, t * A.length - 0.5)), i = Math.floor(x); return A[i] + (A[i + 1] - A[i]) * (x - i); };
    for (const [i, w, t, r, cx, cy, cz] of on) {
      if (r < 1e-4) continue;
      const m = at(m2, t), goal = at(R, t) / 1000, a = Math.min(1, Math.max(0, (w - 0.15) / 0.6)), mask = a * a * (3 - 2 * a);
      let to = skin ? Math.min(r, goal * 0.8) : goal * Math.pow(Math.max(0.5, Math.min(1.8, r / m)), 0.5);
      const f = 1 + (to / r - 1) * mask;
      P.setXYZ(i, cx + (P.getX(i) - cx) * f, cy + (P.getY(i) - cy) * f, cz + (P.getZ(i) - cz) * f); hit[i] = 1;
    }
  }
  /* 모양이 바뀐 자리의 법선을 다시 낸다(그림 이음매에서 갈라진 점은 같은 자리끼리 합쳐서) */
  const N = g.attributes.normal, ix = g.index.array, key = new Map(), id2 = new Int32Array(n), acc = [];
  for (let i = 0; i < n; i++) { const q = Math.round(P.getX(i) * 2e4) + ',' + Math.round(P.getY(i) * 2e4) + ',' + Math.round(P.getZ(i) * 2e4); let j = key.get(q); if (j === undefined) { j = acc.length; key.set(q, j); acc.push(new V3()); } id2[i] = j; }
  const p0 = new V3(), p1 = new V3(), p2 = new V3();
  for (let i = 0; i < ix.length; i += 3) {
    if (!hit[ix[i]] && !hit[ix[i + 1]] && !hit[ix[i + 2]]) continue;
    p0.fromBufferAttribute(P, ix[i]); p1.fromBufferAttribute(P, ix[i + 1]).sub(p0); p2.fromBufferAttribute(P, ix[i + 2]).sub(p0); p1.cross(p2);
    for (let q = 0; q < 3; q++) acc[id2[ix[i + q]]].add(p1);
  }
  for (let i = 0; i < n; i++) if (hit[i]) { const a = acc[id2[i]]; if (a.lengthSq() < 1e-20) continue; v.copy(a).normalize(); c.fromBufferAttribute(N, i); if (v.dot(c) < -0.2) v.negate(); N.setXYZ(i, v.x, v.y, v.z); }
}

/* 맨살 메시의 손목 끝은 들쭉날쭉하게 잘려 있다. 소매 안쪽에서 끊어 밖으로 비치지 않게 한다(소매 밖은 People 의 손목·손이 맡는다) */
function trimWrists(g, J) {
  const P = g.attributes.position, ix = g.index.array, out = [], ends = ['L', 'R'].map(k => { const W = new V3().fromArray(J['W' + k]), f = W.clone().sub(new V3().fromArray(J['E' + k])).normalize(); return { W, f }; }), v = new V3();
  const cut = new Uint8Array(P.count);
  for (let i = 0; i < P.count; i++) for (const e of ends) { v.fromBufferAttribute(P, i).sub(e.W); if (v.length() < 0.12 && v.dot(e.f) > -0.035) cut[i] = 1; }
  for (let i = 0; i < ix.length; i += 3) if (!cut[ix[i]] && !cut[ix[i + 1]] && !cut[ix[i + 2]]) out.push(ix[i], ix[i + 1], ix[i + 2]);
  g.setIndex(out);
}

const geos = new Map();
/* 형상은 사람마다 한 번만 만들어 둔다(자리를 바꿔 다시 앉을 때 바로 쓴다) */
function form(id, q, C) {
  const key = id + '/' + q.name; let e = geos.get(key); if (e) return e;
  const g = geometry(q, C);
  if (q.kind === 'body') trimWrists(g, C.J);
  if (q.kind === 'body' || q.kind === 'clothes') regirth(g, C, id, q.kind === 'body');
  geos.set(key, e = { g, ix: q.kind === 'hair' && q.name !== 'haircap' && !q.cap ? strandLods(g) : null });
  return e;
}
/* 아직 앉은 적 없는 손님의 형상을 한 조각 만든다. 새 손님이 앉는 순간에 몰아서 만들면 50 ms 쯤 멈칫하므로 판이 도는 동안 조금씩 해 둔다. 더 만들 것이 없으면 false */
function ahead(ids) {
  for (const id of ids) { const C = cast(id); if (C) for (const q of C.parts) if (!geos.has(id + '/' + q.name)) { form(id, q, C); return true; } }
  return false;
}
if (window.P3D && P3D.onFrame) {
  let wait = 8000;
  P3D.onFrame(dt => { if (wait === null || (wait -= dt) > 0) return; const all = window.Actors && Actors.CAST; wait = !all || ahead(all.filter(Boolean).map(c => c.look.cast)) ? 400 : null; });
}
/* 머리에만 붙은 것(머리카락·눈·속눈썹)은 머리를 따라다니는 작은 공으로 화면 안팎을 가린다. 사람 전체를 감싼 공으로 재면 바로 옆에 앉아
 * 팔만 보이는 사람의 머리까지 늘 그린다(9인이면 한 장면에 마흔 번). 점은 나눠 쓰고 겉껍데기만 사람마다 둔다 */
function shell(e, ball, H) {
  if (!e.far) { const p = e.g.attributes.position; let r = 0; for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i) - H[0], p.getY(i) - H[1], p.getZ(i) - H[2])); e.far = r * 1.08 + 0.02; e.spare = []; }
  let g = e.spare.pop();
  if (!g) { g = new T.BufferGeometry(); g.index = e.g.index; g.attributes = e.g.attributes; g.morphAttributes = e.g.morphAttributes; g.morphTargetsRelative = e.g.morphTargetsRelative; }
  g.boundingSphere = ball; ball.radius = Math.max(ball.radius, e.far); return g;
}
/* 눈빛 그림: 가운데가 밝고 가장자리로 부드럽게 꺼지는 점 */
let sparkT = null;
function spark() {
  if (sparkT) return sparkT; const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, '#fff'); g.addColorStop(0.4, '#fff'); g.addColorStop(0.7, '#777'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return sparkT = new T.CanvasTexture(c);
}
/* 귀걸이: 딜러 얼굴을 쓰는 사람은 작은 진주, 나머지는 금고리 */
const PEARL = { jia: 1 }, CALM = { jia: 1 }, LOW = 0.56, kin = (C, id) => C.base || (C.v ? C.v.from : id);      // CALM = 숙인 얼굴을 위에서 볼 때 눈썹과 입꼬리를 풀어 준다(pose)
/* 목 세우기: 구워진 자세는 목이 앞으로 30° 넘게 빠져 있다(거북목). 목뼈만 이만큼 뒤로 세우고 얼굴은 그대로 앞을 보게 둔다 */
const UP = 0.24, upright = C => new QT().setFromAxisAngle(new V3(1, 0, 0), -(C.up === undefined ? UP : C.up));
/* 몸 앞면의 표본(가로 2.4 cm × 세로 2 cm 칸마다 가장 앞에 나온 점, 묶인 자세 그대로의 좌표): 레일에 얼마나 닿았는지 이것만으로 잰다 */
const fronts = new Map();
function front(id, C) {
  let e = fronts.get(id); if (e) return e; const top = new Map(), v = new V3();
  for (const q of C.parts) if (q.kind === 'body' || q.kind === 'clothes') { const g = form(id, q, C).g, P = g.attributes.position, SI = g.attributes.skinIndex.array, SW = g.attributes.skinWeight.array;
    for (let i = 0; i < P.count; i++) {
      let w = 0, W = 0; for (let k = 0; k < 4; k++) { W += SW[i * 4 + k]; if (SI[i * 4 + k] === I.torso) w += SW[i * 4 + k]; } if (w < W * 0.6) continue;
      v.fromBufferAttribute(P, i); const p = v.toArray(); v.applyMatrix4(T0INV); if (v.z < 0.02 || v.y < 0.04 || v.y > 0.54) continue;
      const k = Math.round(v.x / 0.024) * 100 + Math.round(v.y / 0.02), o = top.get(k); if (!o || v.z > o[3]) top.set(k, [p[0], p[1], p[2], v.z]);
    } }
  e = new Float32Array(top.size * 3); let n = 0; for (const o of top.values()) { e[n++] = o[0]; e[n++] = o[1]; e[n++] = o[2]; } fronts.set(id, e); return e;
}
function build(id, group) {
  const C = cast(id), own = [], root = new T.Group(), tx = {}, waits = [], press = { a: { value: new T.Vector4(0, 0, 0, 0) }, b: { value: new T.Vector4(0.088, 0.06, 0, 1) } }; let rail = null;
  for (const k in C.tex) {
    const e = texture(k, C.tex[k]); tx[k] = e.t; waits.push(e.wait);
  }
  const bones = NAMES.map(() => { const b = new T.Bone(); b.matrixAutoUpdate = false; return b; }), skel = new T.Skeleton(bones, NAMES.map(() => new M4()));
  const morphs = [], M = i => bones[i].matrixWorld, skull = new T.Sphere(new V3().fromArray(C.J.head), 0);
  for (const q of C.parts) {
    const e = form(C.gid || id, q, C), top = q.kind === 'hair' || q.kind === 'eyes' || q.kind === 'eyelashes', g = top ? shell(e, skull, C.J.head) : e.g, ix = e.ix;
    if (top) own.push({ dispose() { e.spare.push(g); } });
    materials(q, tx, C.v, press).forEach((mt, i) => {
      own.push(mt);
      const me = new T.SkinnedMesh(g, mt); me.bindMode = 'detached'; me.bind(skel, IDENT);
      me.castShadow = i === 0 && q.kind !== 'eyelashes' && q.kind !== 'eyes' && !q.ns && !ix; me.receiveShadow = true;       // 머리카락 가닥은 그림자를 안 드리운다: 띠라서 어깨에 물감이 흘러내린 것처럼 찍힌다(그늘은 두피 판이 만든다)
      me.renderOrder = q.kind === 'eyelashes' ? 3 : i * 4; me.name = q.name;
      if (q.mo) { me.morphTargetInfluences = q.mo.talk ? [0, 0, 0, 0] : [0, 0, 0]; morphs.push(me.morphTargetInfluences); }
      const L = { me, ix }; lods.add(L); own.push({ dispose() { lods.delete(L); } });
      root.add(me);
    });
  }
  /* 뼈를 그대로 따라다니는 작은 것들: 눈의 반짝임, 귀걸이, 나비넥타이 */
  const rigid = i => { const o = new T.Group(); o.matrixAutoUpdate = false; o.matrix = M(i); root.add(o); return o; };
  const onHead = rigid(I.head), onNeck = rigid(I.torso);
  const keep = x => { own.push(x); return x; };
  /* 눈빛: 가장자리가 부드러운 큰 점 하나와, 맞은편 아래의 옅은 점 하나. 두 눈을 한 번에 그린다 */
  const gg = keep(new T.BufferGeometry()), gp = [], gu = [], gc = [], gi = [];
  for (const p of C.glint) for (const [dx, dy, r, k] of CALM[kin(C, id)] ? [[0, 0, 0.0013, 1], [0.0042, -0.0058, 0.0014, 0.07]] : [[0, 0, 0.0016, 1], [-0.0024, -0.0044, 0.0014, 0.05]]) {
    const n = gp.length / 3; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { gp.push(p[0] + dx + x * r, p[1] + dy + y * r, p[2]); gu.push((x + 1) / 2, (y + 1) / 2); gc.push(k, k, k); } gi.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  gg.setAttribute('position', new T.Float32BufferAttribute(gp, 3)); gg.setAttribute('uv', new T.Float32BufferAttribute(gu, 2)); gg.setAttribute('color', new T.Float32BufferAttribute(gc, 3)); gg.setIndex(gi);
  const glint = new T.Mesh(gg, keep(new T.MeshBasicMaterial({ map: spark(), vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }))); glint.renderOrder = 6; onHead.add(glint);
  /* 눈빛은 눈알이 도는 만큼의 8할을 따라 돈다: 머리에 붙박아 두면 곁눈질할 때 흰자 위로 미끄러진다 */
  const ga = gg.attributes.position, gq = new QT(), gv = new V3(), gz = [9, 9];
  function shine(ep, ey) {
    if (Math.abs(ep - gz[0]) + Math.abs(ey - gz[1]) < 0.004) return; gz[0] = ep; gz[1] = ey; gq.setFromEuler(eul.set(ep * 0.8, ey * 0.8, 0, 'YXZ'));
    for (let i = 0; i < ga.count; i++) { const c = EY[(i / 8) | 0]; gv.fromArray(gp, i * 3).sub(c).applyQuaternion(gq).add(c); ga.setXYZ(i, gv.x, gv.y, gv.z); } ga.needsUpdate = true;
  }
  if (C.ears.length && PEARL[kin(C, id)]) {
    const eg = keep(new T.SphereGeometry(0.0021, 14, 10)), em = keep(new T.MeshStandardMaterial({ color: new T.Color(0xd2b48c).convertSRGBToLinear(), roughness: 0.24, metalness: 0.25 }));      // 4 mm 샴페인빛 진주
    for (const e of C.ears) { const m = new T.Mesh(eg, em); m.position.set(e[0] - Math.sign(e[0]) * 0.0005, e[1] + 0.0035, e[2] + 0.003); onHead.add(m); }
  } else if (C.ears.length) {
    const eg = keep(new T.TorusGeometry(0.0094, 0.0012, 6, 24)), em = keep(new T.MeshStandardMaterial({ color: new T.Color(0xd9a94a).convertSRGBToLinear(), metalness: 1, roughness: 0.25 }));
    for (const e of C.ears) { const m = new T.Mesh(eg, em); m.position.set(e[0], e[1] - 0.0105, e[2]); m.rotation.y = Math.PI / 2 * 0.8 * Math.sign(e[0]); onHead.add(m); }
  }
  if (C.v && C.v.glasses) {
    /* 안경: 눈 앞의 두 테와 다리 */
    const gm2 = keep(new T.MeshStandardMaterial({ color: new T.Color(C.v.glasses).convertSRGBToLinear(), roughness: 0.4, metalness: 0.2 })), rim = keep(new T.TorusGeometry(0.0205, 0.0011, 6, 28)), bar = keep(new T.CylinderGeometry(0.0009, 0.0009, 1, 6));
    const [e0, e1] = C.eye, z = Math.max(e0[2], e1[2]) + 0.0225, y = (e0[1] + e1[1]) / 2 - 0.003;
    const stick = (a, b) => { const m = new T.Mesh(bar, gm2), d = new V3().subVectors(b, a); m.position.copy(a).addScaledVector(d, 0.5); m.scale.y = d.length(); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); onHead.add(m); };
    for (const e of [e0, e1]) { const m = new T.Mesh(rim, gm2), s = Math.sign(e[0]); m.position.set(e[0] * 1.04, y, z); m.scale.y = 0.86; onHead.add(m); stick(new V3(e[0] * 1.04 + s * 0.0205, y + 0.004, z), new V3(s * 0.0745, y + 0.006, z - 0.085)); }
    stick(new V3(e0[0] * 1.04 - Math.sign(e0[0]) * 0.0205, y + 0.003, z), new V3(e1[0] * 1.04 - Math.sign(e1[0]) * 0.0205, y + 0.003, z));
  }
  if (C.bow) {
    const bm = keep(new T.MeshStandardMaterial({ color: new T.Color(0x0c0b0e).convertSRGBToLinear(), roughness: 0.5 })), cg = keep(new T.ConeGeometry(0.0231, 0.0462, 18, 1)), sg = keep(new T.SphereGeometry(0.0094, 12, 9));
    for (const s of [-1, 1]) { const w = new T.Mesh(cg, bm); w.rotation.z = s * Math.PI / 2; w.position.fromArray(C.bow); w.position.x += s * 0.0231; w.scale.set(1, 1, 0.45); w.castShadow = true; onNeck.add(w); }
    const k = new T.Mesh(sg, bm); k.position.fromArray(C.bow); k.position.z += 0.0045; k.scale.set(0.85, 1.1, 0.9); onNeck.add(k);
  }
  setDetail(detail);
  const holder = new T.Group(); holder.add(root); group.add(holder);      // Actors 는 group 의 자식을 감추고 보이므로 root 의 표시 여부는 따로 둔다

  /* ── 자세 ── */
  const v = a => new V3().fromArray(a), J = C.J, N0 = v(J.neck), H0 = v(J.head), EY = C.eye.map(v), EM = EY[0].clone().add(EY[1]).multiplyScalar(0.5);
  const side = ['L', 'R'].map(k => {
    const S0 = v(J['S' + k]), E0 = v(J['E' + k]), W0 = v(J['W' + k]), u0 = E0.clone().sub(S0), f0 = W0.clone().sub(E0), hz = v(C.hd[k]).normalize(), hy = v(C.back[k]); hy.addScaledVector(hz, -hy.dot(hz)).normalize();
    const lu = u0.length(), lf = f0.length(); u0.divideScalar(lu); f0.divideScalar(lf);
    const hx = new V3().crossVectors(hy, hz);
    return { k, S0, E0, W0, u0, f0, lu, lf, n0: new V3().crossVectors(u0, f0).normalize(), hx, qhi: new QT().setFromRotationMatrix(new M4().makeBasis(hx, hy, hz)).invert(), tw: 0, tu: 0 };
  });
  const up = upright(C);
  const D = new M4(), Rt = new QT(), q = new QT(), q2 = new QT(), qu = new QT(), qf = new QT(), a = new V3(), b = new V3(), c = new V3(), u = new V3(), f = new V3(), d = new V3(), m = new M4(), st = new M4();
  /* out = T(to) · R · (축 ax 로 k 배 늘림) · T(−from) */
  const put = (out, to, R, from, ax, k, r) => {
    out.makeRotationFromQuaternion(R);
    if (ax) { r = r || 1; const e = k - r, x = ax.x, y = ax.y, z = ax.z; st.set(r + e * x * x, e * x * y, e * x * z, 0, e * x * y, r + e * y * y, e * y * z, 0, e * x * z, e * y * z, r + e * z * z, 0, 0, 0, 0, 1); out.multiply(st); }
    d.copy(from).applyMatrix4(out); out.elements[12] = to.x - d.x; out.elements[13] = to.y - d.y; out.elements[14] = to.z - d.z; return out;
  };
  const twist = (x, y, ax) => { x.addScaledVector(ax, -x.dot(ax)); y.addScaledVector(ax, -y.dot(ax)); if (x.lengthSq() < 0.02 || y.lengthSq() < 0.02) return null; return Math.atan2(d.crossVectors(x, y).dot(ax), x.dot(y)); };
  const near = (x, last) => x === null ? last : x + Math.round((last - x) / (2 * Math.PI)) * 2 * Math.PI;
  const swing = (from, to, base, out) => out.setFromUnitVectors(a.copy(from).applyQuaternion(base), to).multiply(base);

  /* 앞면 표본이 레일 속으로 들어간 가장 깊은 곳 */
  function touch(M) {
    const e = M.elements, F = front(C.gid || id, C), { z, k, c, top, a, b } = rail; let m = 0;
    for (let i = 0; i < F.length; i += 3) {
      const x = F[i], y = F[i + 1], q = F[i + 2], px = e[0] * x + e[4] * y + e[8] * q + e[12], pe = e[2] * x + e[6] * y + e[10] * q + e[14] - z - (k + c * px) * px; if (pe <= m) continue;      // pe = 바깥 가장자리에서 안쪽으로, pt = 윗면에서 아래로
      const pt = top - e[1] * x - e[5] * y - e[9] * q - e[13]; if (pt <= m) continue;
      const u = Math.max(0, a - pe), w = Math.max(0, b - pt), l = Math.sqrt(u * u + w * w); m = Math.max(m, l > 1e-4 ? l / Math.sqrt(u * u / (a * a) + w * w / (b * b)) - l : Math.min(pt, pe));
    }
    return m;
  }
  function squash() { const { z, k, c, top, a, b } = rail, m = touch(D); press.a.value.set(z, c, top, m); press.b.value.set(a, b, k, (SOFT + m) / (SOFT - 0.001)); }

  function pose(s) {
    D.multiplyMatrices(s.torso, T0INV); M(I.torso).copy(D); if (rail) squash();
    Rt.setFromRotationMatrix(D);
    q.copy(Rt).slerp(s.headQ, 0.5).multiply(up); put(M(I.neck), a.copy(N0).applyMatrix4(D), q, N0);
    put(M(I.head), b.copy(H0).applyMatrix4(M(I.neck)), s.headQ, H0); skull.center.copy(H0).applyMatrix4(M(I.head));
    for (let i = 0; i < 2; i++) {
      q2.setFromEuler(eul.set(s.ep, s.ey, 0, 'YXZ')); q.copy(s.headQ).multiply(q2);
      put(M(I.eyeL + i), b.copy(EY[i]).applyMatrix4(M(I.head)), q, EY[i]);
      const R = side[i], A = s.arms[i];
      M(I.clavL + i).copy(D); b.copy(R.S0).applyMatrix4(D); const e = M(I.clavL + i).elements; e[12] += A.S.x - b.x; e[13] += A.S.y - b.y; e[14] += A.S.z - b.z;
      u.subVectors(A.E, A.S); const lu = u.length(); u.divideScalar(lu); f.subVectors(A.W, A.E); const lf = f.length(); f.divideScalar(lf);
      swing(R.u0, u, Rt, qu);
      /* 팔꿈치가 굽는 면에 위팔을 절반만 맞춘다(어깨 천이 꼬이지 않게) */
      R.tu = near(twist(b.copy(R.n0).applyQuaternion(qu), c.crossVectors(u, f), u), 0); qu.premultiply(q.setFromAxisAngle(u, Math.max(-1.1, Math.min(1.1, R.tu)) * 0.5));
      put(M(I.uaL + i), A.S, qu, R.S0, R.u0, lu / R.lu);
      swing(R.f0, f, qu, qf);
      R.tw = near(twist(b.copy(R.hx).applyQuaternion(qf), c.set(1, 0, 0).applyQuaternion(A.Qh), f), R.tw); if (Math.abs(R.tw) > 4) R.tw -= Math.sign(R.tw) * 2 * Math.PI;
      /* 소매는 손목이 도는 만큼 다 돌지 않는다(그대로 따라 돌면 천이 비틀려 가늘어진다). 손목 끝도 아래팔과 함께 움직인다 */
      const tw = 0.95 * Math.tanh(R.tw * 0.5);
      put(M(I.la1L + i), A.E, q.setFromAxisAngle(f, tw * 0.35).multiply(qf), R.E0, R.f0, lf / R.lf);
      put(M(I.la2L + i), A.E, q.setFromAxisAngle(f, tw * 0.75).multiply(qf), R.E0, R.f0, lf / R.lf);
      M(I.haL + i).copy(M(I.la2L + i));
    }
    /* 눈을 내리깔 때: people.js 는 내리깐 만큼(×1.25) 눈꺼풀을 덮어 카드를 보는 딜러가 조는 것처럼 보인다 → LOW 배까지만 덮어 눈동자가 가늘게 남게 한다. 깜빡임은 그대로 끝까지 감는다 */
    const gd = Math.max(0, s.ep) / 0.75, b0 = 1.25 * gd, b1 = LOW * gd, lid = !CALM[kin(C, id)] ? s.blink : s.blink > b0 ? 1 - (1 - s.blink) * (1 - b1) / (1 - b0) : Math.min(s.blink, b1);
    glint.visible = lid < 0.40; shine(s.ep, s.ey);
    /* 숙인 얼굴을 위에서 보면 눈썹이 코 쪽으로 처져 화난 것처럼 보인다 → 내려다보는 만큼 눈썹 안쪽을 올린다. 입은 위에서 보면 더 휘어 보이므로 미소를 조금 덜어 낸다 */
    const over = lens(s), k = CALM[kin(C, id)] || 0, t = Math.max(0, Math.min(1, (over - 0.17) / 0.44)), calm = k * t * t * (3 - 2 * t);
    for (const w of morphs) { w[0] = lid > 0.9 ? lid * 1.08 : lid; w[1] = s.smile - 0.12 * calm; w[2] = s.brow + 2.2 * calm; if (w.length > 3) w[3] = s.talk || 0; }
    root.updateMatrixWorld(true);
  }
  const eul = new T.Euler();
  /* 넓은 화면각에서는 화면 한가운데서 멀어질수록 얼굴이 바깥쪽으로 늘어나 보인다(폰 세로 화면의 딜러는 위아래로 13 %).
   * 그만큼 목과 머리를 그 방향으로 미리 줄여서, 화면 어디에 있든 바로 마주 본 모양 그대로 보이게 한다. 눈·머리카락·귀걸이도 같은 행렬을 탄다 */
  const Gi = new M4(), cp = new V3(), cf = new V3(), ed = new V3(), sq = new M4(), pn = new V3(), hq = new QT();
  function lens(s) {
    const cam = window.P3D && P3D.camera; if (!cam) return 0;
    Gi.copy(group.matrixWorld).invert(); cp.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(Gi); cf.set(0, 0, -1).transformDirection(cam.matrixWorld).transformDirection(Gi);
    ed.copy(EM).applyMatrix4(M(I.head)).sub(cp).normalize(); const c0 = ed.dot(cf), over = Math.asin(Math.max(-1, Math.min(1, -c.copy(ed).applyQuaternion(hq.copy(s.headQ).invert()).y)));      // over = 얼굴을 위에서 내려다보는 각
    if (c0 < 0.9995) {
      const x = cf.addScaledVector(ed, -c0).normalize().x, y = cf.y, z = cf.z, e = Math.max(0.76, c0) - 1;
      pn.copy(N0).applyMatrix4(D); sq.set(1 + e * x * x, e * x * y, e * x * z, 0, e * x * y, 1 + e * y * y, e * y * z, 0, e * x * z, e * y * z, 1 + e * z * z, 0, 0, 0, 0, 1);
      d.copy(pn).applyMatrix4(sq); sq.elements[12] = pn.x - d.x; sq.elements[13] = pn.y - d.y; sq.elements[14] = pn.z - d.z;
      for (const i of [I.neck, I.head, I.eyeL, I.eyeR]) M(i).premultiply(sq);
      skull.center.copy(H0).applyMatrix4(M(I.head));
    }
    return over;
  }
  return { root, pose, get pressed() { return press.a.value.w; }, press(p) { press.a.value.w = p; press.b.value.w = (SOFT + p) / (SOFT - 0.001); }, set rail(o) { rail = o; if (!o) press.a.value.w = 0; }, depth(torso) { return rail ? touch(D.multiplyMatrices(torso, T0INV)) : 0; }, tone: C.tone, ready: Promise.all(waits).then(r => r.every(Boolean)), bones,
    eyeMid: out => out.copy(EM).applyMatrix4(M(I.head)), dispose() { for (const o of own) o.dispose(); skel.dispose && skel.dispose(); } };
}

window.Avatar = { has: id => !!cast(id), tint(code, w) { custom[code] = w; }, build, ahead, skinShade, setDetail,
  shape(id) { const C = cast(id), n0 = new V3().fromArray(C.J.neck), n = new V3().fromArray(C.J.head).sub(n0).applyQuaternion(upright(C)).add(n0).applyMatrix4(T0INV); const len = (a, b) => new V3().fromArray(C.J[a]).distanceTo(new V3().fromArray(C.J[b])); return { sx: C.J.SL[0], l1: len('SL', 'EL'), l2: len('EL', 'WL'), ny: n.y, nz: n.z, ex: [C.eye[0][0], (C.eye[0][1] + C.eye[1][1]) / 2 - C.J.head[1], C.eye[0][2] - C.J.head[2]], tone: C.tone }; } };
})();
