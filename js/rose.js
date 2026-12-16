import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Geometria da rosa, em dados (nada de modelo 3D pronto).
//  - FLOR: as pétalas são calculadas na GPU (shader) a partir de parâmetros, por isso
//    o botão consegue desabrochar de verdade, pétala por pétala.
//  - CAULE / FOLHAS / SÉPALAS: formas estáticas amostradas aqui no JS.
// Cada "ponto" da rosa é uma palavra: um quadradinho com a frase de um idioma.
// ---------------------------------------------------------------------------

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ----- pétalas em ESPIRAL (filotaxia), como numa rosa de verdade --------------
// Cada pétala nasce girada 137,5° (ângulo de ouro) em relação à anterior. Assim nenhuma fica
// exatamente em cima da outra: a flor fica cheia, mas organizada. Todos os parâmetros variam
// de forma contínua do miolo (t = 0) até a borda (t = 1):
//  - por dentro: pétalas menores, em concha, fechando o miolo
//  - por fora: maiores, abrindo e caindo para baixo
// thC/kC: ângulo e curvatura com o botão FECHADO. thO/kO: com a flor ABERTA.
const N_PETALS = 60;

function makePetals(rng) {
  const petals = [];
  const GOLD = 2.39996323; // 137,5°
  for (let i = 0; i < N_PETALS; i++) {
    const t = i / (N_PETALS - 1);
    const L = (0.5 + 0.66 * Math.pow(t, 0.9)) * (0.96 + rng() * 0.08);
    const A = (1.05 - 0.48 * t) * (0.95 + rng() * 0.1);          // meia-largura angular (rad)
    const thO = 0.04 + 1.12 * Math.pow(t, 1.1);   // abre, mas sem deitar
    const kO = -0.66 + 1.42 * t;                   // pétalas de fora caem menos
    const thC = 0.34 + 0.2 * t;
    const phi = i * GOLD + (rng() - 0.5) * 0.06;
    petals.push({
      p1: [L, A, -0.16 - 0.17 * t, 0.03 + 0.17 * t],
      p2: [thC, thO, -(thC + 0.95), kO],
      p3: [phi, 0.42 * (1 - t) + rng() * 0.02, t, rng()],
      area: L * L * A,                                           // mesma densidade de frases em toda a flor
    });
  }
  return petals;
}

// largura relativa da pétala ao longo do comprimento (base estreita, ponta redonda)
function petalWidth(u) {
  if (u < 0.72) return Math.pow(Math.sin((Math.PI / 2) * (u / 0.72)), 0.7);
  const t = (u - 0.72) / 0.28;
  return Math.sqrt(Math.max(1 - t * t, 0));
}

// ----- sorteio dos idiomas ----------------------------------------------------
function makeBag(n, languages, rng) {
  const w = languages.map((l) => l.w ?? 1);
  const sum = w.reduce((a, b) => a + b, 0);
  const bag = [];
  languages.forEach((_, i) => {
    const c = Math.max(1, Math.round((n * w[i]) / sum));
    for (let k = 0; k < c; k++) bag.push(i);
  });
  while (bag.length < n) bag.push((rng() * languages.length) | 0);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag.slice(0, n);
}

function quadBase() {
  const p = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = p.index;
  g.setAttribute('position', p.getAttribute('position'));
  return g;
}

const inst = (arr, size) => new THREE.InstancedBufferAttribute(arr, size);

// atributos comuns a toda palavra (uv do atlas, proporção, idioma, aleatórios, posição "espalhada")
function commonArrays(n) {
  return {
    uv: new Float32Array(n * 4),
    asp: new Float32Array(n),
    lang: new Float32Array(n),
    rnd: new Float32Array(n * 4),
    scat: new Float32Array(n * 3),
  };
}
function fillCommon(A, i, langIdx, atlas, rng) {
  const e = atlas.entries[langIdx];
  A.uv.set(e.uv, i * 4);
  A.asp[i] = e.aspect;
  A.lang[i] = langIdx;
  A.rnd[i * 4] = rng();
  A.rnd[i * 4 + 1] = rng();
  A.rnd[i * 4 + 2] = rng();
  A.rnd[i * 4 + 3] = rng();
  A.scat[i * 3] = rng() * 2 - 1;
  A.scat[i * 3 + 1] = rng() * 2 - 1;
  A.scat[i * 3 + 2] = rng() * 2 - 1;
}
function attachCommon(g, A) {
  g.setAttribute('aUV', inst(A.uv, 4));
  g.setAttribute('aAspect', inst(A.asp, 1));
  g.setAttribute('aLang', inst(A.lang, 1));
  g.setAttribute('aRnd', inst(A.rnd, 4));
  g.setAttribute('aScatter', inst(A.scat, 3));
}

// ----- FLOR -------------------------------------------------------------------
// Altura da letra (mundo) e espaçamentos do texto corrido nas pétalas.
export const WORD_H = 0.029;
const GAP = WORD_H * 0.4;     // espaço entre uma frase e a próxima na mesma linha
const LINE = WORD_H * 1.28;   // distância entre linhas vizinhas

function buildBloom(atlas, nextLang, rng) {
  const petals = makePetals(rng);
  const U_ = [], V_ = [], PI_ = [], LG = [];

  petals.forEach((p, pi) => {
    // forma da pétala ABERTA (mesma conta do shader), para medir largura e comprimento reais
    const L1 = p.p1[0] * 1.12, A1 = p.p1[1], r0 = p.p1[3] * 1.8;
    const th = p.p2[1];
    let kp = p.p2[3]; if (Math.abs(kp) < 0.004) kp = 0.004;
    const rAt = (u) => Math.max(r0 + (L1 * (Math.cos(th) - Math.cos(th + kp * u))) / kp, 0.008);
    const widthAt = (u) => 2 * A1 * petalWidth(u) * rAt(u);
    let wMax = 0;
    for (let u = 0; u <= 1; u += 0.02) wMax = Math.max(wMax, widthAt(u));
    const NL = Math.max(2, Math.floor((wMax * 0.94) / LINE));

    for (let j = 0; j < NL; j++) {
      const v = -0.94 + (1.88 * (j + 0.5)) / NL;
      // linhas "filhas" param onde a pétala estreita (base e ponta), as "mães" continuam:
      // assim o espaço entre linhas fica parecido em toda a pétala, sem amontoar.
      let lvl = 0; while (lvl < 4 && ((j + 1) >> lvl) % 2 === 0) lvl++;
      const ok = (u) => ((widthAt(u) * 0.94) / NL) * (1 << lvl) >= LINE * 0.92;
      let ua = 0.04; while (ua < 0.97 && !ok(ua)) ua += 0.01;
      let ub = 0.985; while (ub > ua && !ok(ub)) ub -= 0.01;
      if (ub - ua < 0.08) continue;

      // TEXTO CORRIDO: frase atrás de frase, cada uma com seu comprimento natural
      let cur = ua + rng() * (GAP * 2) / L1;
      for (;;) {
        const lg = nextLang();
        const du = (WORD_H * atlas.entries[lg].aspect) / L1;
        if (cur + du > ub) break;
        U_.push(cur + du / 2); V_.push(v); PI_.push(pi); LG.push(lg);
        cur += du + GAP / L1;
      }
    }
  });

  const count = U_.length;
  const A = commonArrays(count);
  const p1 = new Float32Array(count * 4);
  const p2 = new Float32Array(count * 4);
  const p3 = new Float32Array(count * 4);
  const surf = new Float32Array(count * 2);
  for (let idx = 0; idx < count; idx++) {
    const p = petals[PI_[idx]];
    p1.set(p.p1, idx * 4);
    p2.set(p.p2, idx * 4);
    p3.set(p.p3, idx * 4);
    surf[idx * 2] = U_[idx];
    surf[idx * 2 + 1] = V_[idx];
    fillCommon(A, idx, LG[idx], atlas, rng);
  }

  const words = quadBase();
  attachCommon(words, A);
  words.setAttribute('aP1', inst(p1, 4));
  words.setAttribute('aP2', inst(p2, 4));
  words.setAttribute('aP3', inst(p3, 4));
  words.setAttribute('aSurf', inst(surf, 2));
  words.instanceCount = count;

  // PÉTALAS DE VIDRO: uma malha fina por pétala, com a mesma forma calculada na GPU.
  // Ela quase não aparece (só brilho de borda/ângulo), mas esconde o que está atrás,
  // separando uma pétala da outra como no vídeo.
  const SU = 120, SV = 64;  // malha bem fina (mais pontos perto da ponta): curvas suaves, sem quinas
  const per = (SU + 1) * (SV + 1);
  const nv = petals.length * per;
  const sp1 = new Float32Array(nv * 4), sp2 = new Float32Array(nv * 4), sp3 = new Float32Array(nv * 4);
  const ssurf = new Float32Array(nv * 2);
  const index = [];
  petals.forEach((p, pi) => {
    const base = pi * per;
    for (let i = 0; i <= SU; i++) {
      for (let j = 0; j <= SV; j++) {
        const k = base + i * (SV + 1) + j;
        sp1.set(p.p1, k * 4); sp2.set(p.p2, k * 4); sp3.set(p.p3, k * 4);
        ssurf[k * 2] = 0.005 + 0.995 * (1 - Math.pow(1 - i / SU, 1.6));   // adensa na ponta
        ssurf[k * 2 + 1] = -1 + (2 * j) / SV;
        if (i < SU && j < SV) {
          const a = k, b = k + 1, c = k + SV + 1, d = k + SV + 2;
          index.push(a, c, b, b, c, d);
        }
      }
    }
  });
  const sheet = new THREE.BufferGeometry();
  sheet.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  sheet.setAttribute('aP1', new THREE.BufferAttribute(sp1, 4));
  sheet.setAttribute('aP2', new THREE.BufferAttribute(sp2, 4));
  sheet.setAttribute('aP3', new THREE.BufferAttribute(sp3, 4));
  sheet.setAttribute('aSurf', new THREE.BufferAttribute(ssurf, 2));
  sheet.setIndex(index);

  return { words, sheet, count };
}

// ----- PARTES ESTÁTICAS (caule, folhas, sépalas) -----------------------------
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const stemC = (s) => V3(0.14 * Math.sin(2.4 * s), -0.34 - 4.1 * s, 0.1 * Math.sin(1.9 * s + 0.8));
const stemR = (s) => 0.052 + 0.012 * (1 - s) + 0.1 * Math.exp(-Math.pow(s / 0.028, 2));

function stemSurface(s, a) {
  const e = 0.002;
  const T = stemC(Math.min(s + e, 1)).sub(stemC(Math.max(s - e, 0))).normalize();
  const N1 = V3().crossVectors(T, V3(0, 0, 1)).normalize();
  const N2 = V3().crossVectors(T, N1);
  return stemC(s)
    .addScaledVector(N1, Math.cos(a) * stemR(s))
    .addScaledVector(N2, Math.sin(a) * stemR(s));
}

function leafletSurface(origin, dir, length, width, pitch, droop, fold) {
  // (widthWorld: largura total da folha em cada ponto, usada para espaçar as linhas de texto)
  const side = V3(-dir.z, 0, dir.x);
  const wAt = (u) =>
    width * Math.pow(Math.max(Math.sin(Math.PI * Math.pow(u, 0.8)), 0), 0.75) * (1 + 0.05 * Math.sin(u * 42));
  const fn = (u, v) => {
    const p = origin.clone().addScaledVector(dir, length * u);
    p.y += length * (pitch * u - droop * u * u);
    const w = wAt(u);
    p.addScaledVector(side, v * w);
    p.y += fold * Math.abs(v) * w;
    return p;
  };
  return { fn, widthWorld: (u) => 2 * wAt(u), density: (u) => Math.sqrt(Math.max(Math.sin(Math.PI * Math.pow(u, 0.8)), 0)) };
}

function buildStaticSurfaces() {
  const surfaces = [];

  // caule
  surfaces.push({
    kind: 'stem',
    fn: stemSurface,
    uRange: [0.0, 1.0], vRange: [0, Math.PI * 2],
    widthWorld: (u) => 2 * Math.PI * stemR(u),
    weight: 2200,
    density: () => 1,
    color: (u, v, r) => [0.16 + r * 0.1, 0.9 + r * 0.08, 0.5 + r * 0.15, 0.85],
  });

  // folhas compostas (3 folíolos cada)
  const leaf = (s, psi) => {
    const dirMain = V3(Math.cos(psi), 0, Math.sin(psi));
    const o = stemC(s).addScaledVector(dirMain, 0.07);
    o.y += 0.03;
    const mk = (origin, dir, L, W, pitch, droop, fold, weight) => {
      const sf = leafletSurface(origin, dir, L, W, pitch, droop, fold);
      surfaces.push({
        kind: 'leaf',
        fn: sf.fn, widthWorld: sf.widthWorld,
        uRange: [0.02, 0.99], vRange: [-1, 1],
        weight,
        density: sf.density,
        color: (u, v, r) => {
          const edge = Math.abs(v);
          return [0.12 + edge * 0.35 + r * 0.08, 0.72 + edge * 0.25, 0.4 + edge * 0.3, 0.8];
        },
      });
    };
    const rot = (a) => V3(Math.cos(psi + a), 0, Math.sin(psi + a));
    const mid = o.clone().addScaledVector(dirMain, 0.3);
    mk(o.clone().addScaledVector(dirMain, 0.1), dirMain, 1.1, 0.28, 0.32, 0.8, 0.2, 420);
    mk(mid.clone(), rot(0.95), 0.7, 0.2, 0.3, 0.7, 0.2, 140);
    mk(mid.clone(), rot(-0.95), 0.7, 0.2, 0.3, 0.7, 0.2, 140);
  };
  leaf(0.3, 0.45);
  leaf(0.52, Math.PI + 0.35);

  // sépalas (as folhinhas verdes sob a flor)
  for (let i = 0; i < 5; i++) {
    const psi = (i / 5) * Math.PI * 2 + 0.3;
    const dir = V3(Math.cos(psi), 0, Math.sin(psi));
    const o = V3(0, -0.33, 0).addScaledVector(dir, 0.04);
    const sf = leafletSurface(o, dir, 0.58, 0.075, 0.02, 0.5, 0.15);
    surfaces.push({
      kind: 'sepal',
      fn: sf.fn, widthWorld: sf.widthWorld,
      uRange: [0.02, 0.99], vRange: [-1, 1],
      weight: 52,
      density: sf.density,
      color: (u, v, r) => [0.2 + r * 0.1, 0.95, 0.55 + r * 0.1, 0.8],
    });
  }
  return surfaces;
}

// Cor das palavras verdes (mesma lógica das pétalas: base mais funda, ponta mais clara)
function greenColor(kind, u, rng) {
  const deep = [0.04, 0.42, 0.26], light = [0.55, 1.0, 0.78];
  const t = kind === 'stem' ? 0.35 + 0.35 * (1 - u) : 0.2 + 0.7 * u;
  const tt = Math.min(1, Math.max(0, t + (rng() - 0.5) * 0.12));
  return [0, 1, 2].map((i) => deep[i] + (light[i] - deep[i]) * tt).concat([1.0]);
}

// CAULE, FOLHAS E SÉPALAS com a mesma estética das pétalas:
// texto corrido em linhas (da base até a ponta), mesma altura de letra, e um vidro verde por baixo.
function buildStatic(atlas, nextLang, rng) {
  const surfaces = buildStaticSurfaces();
  const POS = [], RIGHT = [], NOR = [], COL = [], LG = [];
  const e = 0.003;

  surfaces.forEach((sf) => {
    const [u0, u1] = sf.uRange;
    const [v0, v1] = sf.vRange;
    const closed = sf.kind === 'stem';
    let wMax = 0;
    for (let u = u0; u <= u1; u += 0.01) wMax = Math.max(wMax, sf.widthWorld(u));
    const NL = Math.max(2, Math.floor((wMax * (closed ? 1 : 0.9)) / LINE));

    for (let j = 0; j < NL; j++) {
      const v = closed ? v0 + ((v1 - v0) * (j + 0.5)) / NL : -0.9 + (1.8 * (j + 0.5)) / NL;
      let lvl = 0; while (lvl < 4 && ((j + 1) >> lvl) % 2 === 0) lvl++;
      const ok = (u) => closed || ((sf.widthWorld(u) * 0.9) / NL) * (1 << lvl) >= LINE * 0.92;
      // anda pela linha medindo a distância real na superfície e vai escrevendo frase atrás de frase
      let u = u0 + 0.01, walked = rng() * GAP * 2, lg = nextLang(), need = WORD_H * atlas.entries[lg].aspect;
      let startU = null;
      while (u < u1 - 0.005) {
        const du = 0.002;
        if (!ok(u)) { u += du; walked = 0; startU = null; continue; }
        if (startU === null) startU = u;
        walked += sf.fn(Math.min(u + du, u1), v).distanceTo(sf.fn(u, v));
        u += du;
        if (walked >= need) {
          // meio da frase: volta metade do comprimento
          let back = 0, um = u;
          while (back < need / 2 && um > startU) { back += sf.fn(um, v).distanceTo(sf.fn(um - du, v)); um -= du; }
          const P = sf.fn(um, v);
          const Pu = sf.fn(Math.min(um + e, u1), v).sub(sf.fn(Math.max(um - e, u0), v));
          const Pv = sf.fn(um, v + e).sub(sf.fn(um, v - e));
          const n3 = V3().crossVectors(Pu, Pv).normalize();
          Pu.normalize();
          POS.push(P.x, P.y, P.z); RIGHT.push(Pu.x, Pu.y, Pu.z); NOR.push(n3.x, n3.y, n3.z);
          COL.push(...greenColor(sf.kind, um, rng));
          LG.push(lg);
          walked = -GAP; startU = u;
          lg = nextLang(); need = WORD_H * atlas.entries[lg].aspect;
        }
      }
    }
  });

  const n = LG.length;
  const A = commonArrays(n);
  for (let i = 0; i < n; i++) fillCommon(A, i, LG[i], atlas, rng);
  const words = quadBase();
  attachCommon(words, A);
  words.setAttribute('aPos', inst(new Float32Array(POS), 3));
  words.setAttribute('aRight', inst(new Float32Array(RIGHT), 3));
  words.setAttribute('aNormal', inst(new Float32Array(NOR), 3));
  words.setAttribute('aCol', inst(new Float32Array(COL), 4));
  words.instanceCount = n;

  // VIDRO VERDE: a mesma camada transparente das pétalas, cobrindo caule, folhas e sépalas
  const P = [], N3 = [], S2 = [], IDX = [];
  surfaces.forEach((sf) => {
    const [u0, u1] = sf.uRange;
    const [v0, v1] = sf.vRange;
    const closed = sf.kind === 'stem';
    const SU = closed ? 220 : 96, SV = closed ? 48 : 32;
    const base = P.length / 3;
    for (let i = 0; i <= SU; i++) {
      for (let j = 0; j <= SV; j++) {
        const u = u0 + ((u1 - u0) * i) / SU;
        const v = closed ? v0 + ((v1 - v0) * j) / SV : -1 + (2 * j) / SV;
        const q = sf.fn(u, v);
        const Pu = sf.fn(Math.min(u + e, u1), v).sub(sf.fn(Math.max(u - e, u0), v));
        const Pv = sf.fn(u, v + e).sub(sf.fn(u, v - e));
        const n3 = V3().crossVectors(Pu, Pv).normalize();
        P.push(q.x, q.y, q.z); N3.push(n3.x, n3.y, n3.z);
        S2.push((u - u0) / (u1 - u0), closed ? 0 : v);
        if (i < SU && j < SV) {
          const a = base + i * (SV + 1) + j, b = a + 1, c = a + SV + 1, d = c + 1;
          IDX.push(a, c, b, b, c, d);
        }
      }
    }
  });
  const sheet = new THREE.BufferGeometry();
  sheet.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  sheet.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N3), 3));
  sheet.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(S2), 2));
  sheet.setIndex(IDX);

  return { words, sheet, count: n };
}

// ----- API --------------------------------------------------------------------
export function buildRose({ total, atlas, languages, seed = 7 }) {
  const rng = mulberry32(seed);
  const staticScale = total / 22000;
  // sorteio dos idiomas respeitando os pesos (português aparece mais)
  const bag = makeBag(60000, languages, rng);
  let k = 0;
  const nextLang = () => bag[k++ % bag.length];
  // a quantidade de frases da flor sai do que cabe nas pétalas com texto corrido
  const bloom = buildBloom(atlas, nextLang, rng);
  const stat = buildStatic(atlas, nextLang, rng);

  return {
    bloom,
    stat,
    wordH: WORD_H,
    count: bloom.count + stat.count,
  };
}
