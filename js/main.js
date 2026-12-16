import * as THREE from 'three';
import { LANGUAGES } from './languages.js';
import { CONFIG } from './config.js';
import { buildAtlas } from './atlas.js';
import { buildRose } from './rose.js';
import { bloomWordVS, staticWordVS, wordFS, sheetVS, sheetFS, greenSheetVS, greenSheetFS } from './shaders.js';

// ---------------------------------------------------------------- utilidades --
const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (x) => x * x * (3 - 2 * x);
const smoother = (x) => x * x * x * (x * (x * 6 - 15) + 10);
const fmt = (n) => Math.round(n).toLocaleString('pt-BR');
const TAU = Math.PI * 2;

const params = new URLSearchParams(location.search);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 640;

// ------------------------------------------------------------------ renderer --
const canvas = $('#gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
} catch (e) {
  $('#nogl').hidden = false;
  throw e;
}
let dpr = Math.min(devicePixelRatio || 1, isMobile ? 1.5 : 2);
renderer.setPixelRatio(dpr);
renderer.setClearColor(0x020005, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.03, 80);

// ------------------------------------------------------------- dados da rosa --
const atlas = buildAtlas(LANGUAGES, renderer.capabilities.getMaxAnisotropy());
const total = CONFIG[isMobile ? 'totalMobile' : 'totalDesktop'];
const rose = buildRose({ total, atlas, languages: LANGUAGES });

const U = {
  uTime: { value: 0 },
  uBloom: { value: 0 },
  uAssemble: { value: 0 },
  uSize: { value: isMobile ? 0.05 : 0.042 },
  uLang: { value: -1 },
  uHL: { value: 0 },
  uFocus: { value: new THREE.Vector3(0, 0, 0) },
  uScatter: { value: new THREE.Vector3(3, 2.4, 1.6) },
  uAtlas: { value: atlas.texture },
};

U.uPush = { value: 0 };
U.uWordH = { value: rose.wordH };
U.uThrough = { value: 1 };
const ADD = {
  transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
};
// palavras na frente (na superfície mais próxima da câmera): brilho total
const wordMat = (vertexShader) =>
  new THREE.ShaderMaterial({ uniforms: U, vertexShader, fragmentShader: wordFS, ...ADD, depthFunc: THREE.LessEqualDepth });
// palavras ATRÁS de uma pétala: vistas através do vidro, bem mais apagadas
const throughU = { ...U, uThrough: { value: 0.6 } };    // vidro quase transparente; o de trás um pouco apagado para não poluir
const wordBehindMat = (vertexShader) =>
  new THREE.ShaderMaterial({
    uniforms: throughU, vertexShader, fragmentShader: wordFS, ...ADD, depthFunc: THREE.GreaterDepth,
    blendEquation: THREE.MaxEquation,   // atrás do vidro não soma: vale só a mais brilhante (sem acumular no miolo)
  });

// VIDRO, em dois passes:
// 1) profundidade (invisível): marca onde está a pétala mais próxima, para separar as camadas
// 2) reflexo (somado): quase sem cor própria, só borda, ângulo (fresnel) e brilho especular
const GLASS_OFFSET = { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 };
const sheetDepthMat = new THREE.ShaderMaterial({
  uniforms: U, vertexShader: sheetVS, fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
  side: THREE.DoubleSide, colorWrite: false, depthWrite: true, depthTest: true, ...GLASS_OFFSET,
});
const sheetGlassMat = new THREE.ShaderMaterial({
  uniforms: U, vertexShader: sheetVS, fragmentShader: sheetFS, ...ADD, depthFunc: THREE.LessEqualDepth, ...GLASS_OFFSET,
});

const greenDepthMat = new THREE.ShaderMaterial({
  uniforms: U, vertexShader: greenSheetVS, fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
  side: THREE.DoubleSide, colorWrite: false, depthWrite: true, depthTest: true, ...GLASS_OFFSET,
});
const greenGlassMat = new THREE.ShaderMaterial({
  uniforms: U, vertexShader: greenSheetVS, fragmentShader: greenSheetFS, ...ADD, depthFunc: THREE.LessEqualDepth, ...GLASS_OFFSET,
});

const meshes = [
  [rose.stat.sheet, greenDepthMat, 1],
  [rose.stat.sheet, greenGlassMat, 4],
  [rose.bloom.sheet, sheetDepthMat, 1],
  [rose.bloom.words, wordBehindMat(bloomWordVS), 2],
  [rose.stat.words, wordBehindMat(staticWordVS), 2],
  [rose.bloom.words, wordMat(bloomWordVS), 3],
  [rose.stat.words, wordMat(staticWordVS), 3],
  [rose.bloom.sheet, sheetGlassMat, 4],
].map(([g, m, o]) => {
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = o; scene.add(mesh);
  return mesh;
});

// estrelas bem discretas ao fundo
{
  const n = 260;
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = 18 + Math.random() * 14;
    const th = Math.random() * TAU;
    const ph = Math.acos(2 * Math.random() - 1);
    p.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.8 - 1, r * Math.sin(ph) * Math.sin(th)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({
    size: 1.6, sizeAttenuation: false, color: 0x9a7a96, transparent: true, opacity: 0.55, depthWrite: false,
  })));
}

const N = rose.count;
const NL = LANGUAGES.length;
const NLANG = LANGUAGES.filter((l) => !l.variant).length; // idiomas distintos (para os contadores)

// -------------------------------------------------- personalização por link --
const clean = (s, max) => (s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
const who = {
  to: clean(params.get('para'), 40),
  from: clean(params.get('de'), 40),
  msg: clean(params.get('msg'), 180),
};
function renderFinale() {
  $('#quote').textContent = who.msg || CONFIG.quote;
  $('#to').textContent = who.to ? `para ${who.to}` : CONFIG.defaultTo;
  $('#from').textContent = who.from ? `de ${who.from}` : '';
}
renderFinale();

$('#cntMax').textContent = `/ ${fmt(N)}`;
$('#lngMax').textContent = `/ ${NLANG}`;
$('#capN').textContent = fmt(N);
$('#capL').textContent = String(NLANG);

// ---------------------------------------------------------------- câmera ------
// [tempo, azimute, elevação, distância, altura do alvo]
const KEYS = [
  [0.0, 0.00, 0.06, 5.6, 0.15],
  [5.6, 0.45, 0.12, 4.5, 0.10],
  [9.0, 1.25, 0.52, 3.5, 0.10],
  [12.0, 2.05, 0.78, 2.35, 0.00],
  [14.6, 2.95, 0.42, 1.05, -0.05],
  [17.2, 3.95, 0.18, 0.80, -0.10],
  [19.6, 5.00, 0.12, 3.6, -0.70],
  [22.6, TAU, 0.34, 9.4, -1.5],
];
const END_T = KEYS[KEYS.length - 1][0];
const INTRO_T = Math.max(CONFIG.introSeconds, END_T + 0.4);

function sampleCam(t) {
  t = clamp(t, 0, END_T);
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
  const k0 = KEYS[Math.max(i - 1, 0)], k1 = KEYS[i], k2 = KEYS[i + 1], k3 = KEYS[Math.min(i + 2, KEYS.length - 1)];
  const dt = k2[0] - k1[0];
  const s = (t - k1[0]) / dt;
  const out = [];
  for (let c = 1; c <= 4; c++) {
    const f = (k) => (c === 3 ? Math.log(k[c]) : k[c]);
    const m1 = (f(k2) - f(k0)) / Math.max(k2[0] - k0[0], 1e-3) * dt;
    const m2 = (f(k3) - f(k1)) / Math.max(k3[0] - k1[0], 1e-3) * dt;
    const s2 = s * s, s3 = s2 * s;
    let v = (2 * s3 - 3 * s2 + 1) * f(k1) + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * f(k2) + (s3 - s2) * m2;
    if (c === 3) v = Math.exp(v);
    out.push(v);
  }
  return { az: out[0], el: out[1], dist: out[2], ty: out[3] };
}

// idiomas destacados durante o mergulho da câmera
const DIVE_ORDER = ['Português (Brasil)', 'Japonês', 'Alemão', 'Árabe', 'Hindi', 'Russo', 'Suaíli']
  .map((n) => LANGUAGES.findIndex((l) => l.n === n)).filter((i) => i >= 0);
const DIVE_START = 13.0, DIVE_STEP = 1.15;

// ---------------------------------------------------------------- estado ------
const view = { az: 0, el: 0.06, dist: 5.6, ty: 0.15 };
const goal = { az: 0, el: 0.34, dist: 9.4, ty: -1.5 };
let introT = 0;
let mode = 'intro'; // 'intro' | 'free'
let last = performance.now();
let idle = 0;
let distScale = 1; // em tela de retrato a câmera recua para a flor caber na largura

function targetY(dist) { return -1.5 * smooth(clamp((dist - 2.2) / 6.4, 0, 1)); }

function finishIntro(instant) {
  if (mode === 'free') return;
  mode = 'free';
  U.uAssemble.value = 1;
  U.uBloom.value = 1;
  if (instant) { introT = INTRO_T; }
  goal.az = TAU; goal.el = 0.34; goal.dist = 9.4;
  view.az = view.az % TAU;
  if (goal.az - view.az > Math.PI) goal.az -= TAU;
  document.body.classList.add('done');
  $('#btnSkip').hidden = true;
  $('#btnReplay').hidden = false;
  $('#btnEdit').hidden = false;
  showLabel(-1);
}

function replay() {
  introT = 0; mode = 'intro';
  document.body.classList.remove('done');
  $('#btnSkip').hidden = false;
  $('#btnReplay').hidden = true;
  $('#btnEdit').hidden = true;
  clearHL();
}

// ------------------------------------------------------ destaque de idioma ----
let hlTarget = 0;
let hlTimer = 0;
let lastHL = -1;

function showLabel(i) {
  const el = $('#label');
  if (i < 0) { el.classList.remove('on'); return; }
  const l = LANGUAGES[i];
  el.querySelector('.lname').textContent = l.n;
  el.querySelector('.ltext').textContent = l.t;
  el.querySelector('.lrom').textContent = l.r || '';
  el.classList.add('on');
}
function setHL(i, auto = true) {
  U.uLang.value = i;
  hlTarget = 1;
  lastHL = i;
  showLabel(i);
  clearTimeout(hlTimer);
  if (auto) hlTimer = setTimeout(clearHL, 7000);
}
function clearHL() {
  hlTarget = 0;
  clearTimeout(hlTimer);
  showLabel(-1);
}

let voiceOn = true;
function speak(l) {
  if (!voiceOn || !l.c || !('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices();
  const code = l.c.toLowerCase();
  const pre = code.split('-')[0];
  const v = voices.find((x) => x.lang.toLowerCase().replace('_', '-') === code) ||
            voices.find((x) => x.lang.toLowerCase().replace('_', '-').startsWith(pre));
  if (!v) return; // sem voz instalada para esse idioma: fica só o texto
  const u = new SpeechSynthesisUtterance(l.t);
  u.voice = v; u.lang = v.lang; u.rate = 0.85;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function randomLanguage() {
  let i;
  do { i = (Math.random() * NL) | 0; } while (i === lastHL && NL > 1);
  return i;
}

// ---------------------------------------------------------------- controles ---
const pointers = new Map();
let dragMoved = 0, downT = 0, pinchD = 0;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragMoved = 0; downT = performance.now();
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); }
  idle = 0;
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  dragMoved += Math.abs(dx) + Math.abs(dy);
  idle = 0;
  if (mode !== 'free') return;
  if (pointers.size === 1) {
    goal.az -= dx * 0.006;
    goal.el = clamp(goal.el + dy * 0.005, -0.45, 1.35);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchD > 0) goal.dist = clamp(goal.dist * (pinchD / d), 1.2, 11);
    pinchD = d;
  }
});
const up = (e) => {
  const had = pointers.delete(e.pointerId);
  if (!had) return;
  pinchD = 0;
  const quick = performance.now() - downT < 400 && dragMoved < 8;
  if (quick && mode === 'free' && pointers.size === 0) { const i = randomLanguage(); setHL(i); speak(LANGUAGES[i]); $('#hint').style.opacity = 0; }
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => {
  if (mode !== 'free') return;
  e.preventDefault();
  goal.dist = clamp(goal.dist * Math.exp(e.deltaY * 0.0012), 1.2, 11);
  idle = 0;
}, { passive: false });

$('#btnSkip').addEventListener('click', () => finishIntro(true));
$('#btnReplay').addEventListener('click', replay);
$('#btnVoice').addEventListener('click', (e) => {
  voiceOn = !voiceOn;
  e.currentTarget.setAttribute('aria-pressed', String(voiceOn));
  e.currentTarget.textContent = voiceOn ? '🔊' : '🔇';
  if (!voiceOn && 'speechSynthesis' in window) speechSynthesis.cancel();
});
if (!('speechSynthesis' in window)) $('#btnVoice').hidden = true;

// painel "personalizar"
const sheet = $('#sheet');
const syncUrl = () => {
  const p = new URLSearchParams();
  if (who.to) p.set('para', who.to);
  if (who.from) p.set('de', who.from);
  if (who.msg) p.set('msg', who.msg);
  const q = p.toString();
  return location.origin + location.pathname + (q ? '?' + q : '');
};
const readForm = () => {
  who.to = clean($('#inTo').value, 40);
  who.from = clean($('#inFrom').value, 40);
  who.msg = clean($('#inMsg').value, 180);
};
$('#btnEdit').addEventListener('click', () => {
  $('#inTo').value = who.to; $('#inFrom').value = who.from; $('#inMsg').value = who.msg;
  $('#copyNote').textContent = '';
  sheet.hidden = false;
  $('#inTo').focus();
});
$('#btnClose').addEventListener('click', () => { sheet.hidden = true; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });
$('#sheetForm').addEventListener('submit', (e) => {
  e.preventDefault();
  readForm(); renderFinale();
  history.replaceState(null, '', syncUrl());
  sheet.hidden = true;
});
$('#btnCopy').addEventListener('click', async () => {
  readForm(); renderFinale();
  history.replaceState(null, '', syncUrl());
  const url = syncUrl();
  try {
    await navigator.clipboard.writeText(url);
    $('#copyNote').textContent = 'link copiado ✓';
  } catch {
    $('#copyNote').textContent = url; // se o navegador bloquear, mostra o link para copiar na mão
  }
});

// ----------------------------------------------------------------- tamanho ----
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  distScale = camera.aspect < 1 ? clamp(1.02 / camera.aspect, 1, 2.3) : 1;
  const vw = 2 * 5.6 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  U.uScatter.value.set(clamp(vw * 0.55, 1.3, 4.4), 2.5, 1.6);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ loop ------
let frames = 0, accT = 0, startedAt = performance.now();
const freeze = params.has('freeze');
let framesLeft = freeze ? 3 : Infinity;

function applyCamera() {
  const ty = mode === 'intro' ? view.ty : targetY(view.dist);
  const cosE = Math.cos(view.el);
  const d = view.dist;
  camera.position.set(
    Math.sin(view.az) * cosE * d,
    ty + Math.sin(view.el) * d,
    Math.cos(view.az) * cosE * d,
  );
  camera.lookAt(0, ty, 0);
  U.uFocus.value.set(0, ty, 0);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  U.uTime.value += dt;

  if (mode === 'intro') {
    introT += dt;
    const t = introT;
    U.uAssemble.value = clamp(t / 5.6, 0, 1);
    U.uBloom.value = smoother(clamp((t - 5.2) / 7.8, 0, 1));
    Object.assign(view, sampleCam(t));
    // em retrato, a câmera recua quando a flor abre (ela é mais larga que a tela); no fim volta a 1
    view.dist *= 1 + (distScale - 1) * smooth(clamp((t - 5) / 4.5, 0, 1)) * (1 - smooth(clamp((t - 19) / 3, 0, 1)));

    // contadores
    const a = U.uAssemble.value;
    $('#cnt').textContent = fmt(N * Math.pow(a, 1.15));
    $('#lng').textContent = String(Math.min(NLANG, Math.floor(NLANG * clamp(a * 1.2, 0, 1))));

    // idiomas destacados no mergulho
    if (t > DIVE_START && t < DIVE_START + DIVE_ORDER.length * DIVE_STEP) {
      const k = Math.floor((t - DIVE_START) / DIVE_STEP);
      if (DIVE_ORDER[k] !== lastHL || hlTarget === 0) setHL(DIVE_ORDER[k], false);
    } else if (t >= DIVE_START + DIVE_ORDER.length * DIVE_STEP && hlTarget === 1 && t < END_T) {
      clearHL();
    }
    if (t >= INTRO_T - 0.4) finishIntro(false);
  } else {
    idle += dt;
    if (idle > 2.5 && !reduceMotion && pointers.size === 0) goal.az += dt * 0.07;
    const k = 1 - Math.exp(-dt * 7);
    view.az += (goal.az - view.az) * k;
    view.el += (goal.el - view.el) * k;
    view.dist = Math.exp(Math.log(view.dist) + (Math.log(goal.dist) - Math.log(view.dist)) * k);
    $('#cnt').textContent = fmt(N);
    $('#lng').textContent = String(NLANG);
  }

  // destaque suave
  U.uHL.value += (hlTarget - U.uHL.value) * (1 - Math.exp(-dt * 6));

  applyCamera();
  renderer.render(scene, camera);

  // qualidade adaptativa: se o aparelho está sofrendo, baixa a resolução um pouco
  frames++; accT += dt;
  if (accT > 2) {
    const fps = frames / accT;
    if (fps < 34 && dpr > 1) { dpr = Math.max(1, dpr * 0.8); renderer.setPixelRatio(dpr); resize(); }
    frames = 0; accT = 0;
  }
}

function loop(now) {
  if (framesLeft-- > 0) { frame(now); requestAnimationFrame(loop); }
}

// começo: normal, ou pulado (preferência de menos movimento / ?t=segundos para testes)
const startT = parseFloat(params.get('t') || '0');
if (reduceMotion) {
  introT = INTRO_T; U.uAssemble.value = 1; U.uBloom.value = 1;
  Object.assign(view, sampleCam(END_T));
  finishIntro(true);
} else if (startT > 0) {
  introT = startT;
}
if (params.has('hl')) setHL(parseInt(params.get('hl'), 10) || 0, false);

// expõe um gancho simples para testes automatizados
window.__rosa = { N, NL, get mode() { return mode; }, get t() { return introT; } };

requestAnimationFrame((t) => { last = t; requestAnimationFrame(loop); });
