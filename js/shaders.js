// Shaders. O vertex shader da flor calcula a pétala inteira (e o desabrochar) na GPU.

// ---------------------------------------------------------------- pétala ----
const PETAL_FN = /* glsl */ `
uniform float uBloom;
uniform float uTime;
attribute vec4 aP1; // L, W, y0, r0
attribute vec4 aP2; // thetaFechado, thetaAberto, curvaturaFechado, curvaturaAberto
attribute vec4 aP3; // azimute, atraso, camada(0..1), semente

const float PI = 3.14159265;

vec3 petalPoint(float u, float v) {
  float bl = smoothstep(aP3.y, aP3.y + 0.55, uBloom);
  float L  = aP1.x * (1.0 + 0.12 * bl);
  float W  = aP1.y * (0.78 + 0.22 * bl);   // meia-largura angular (rad)
  float th = mix(aP2.x, aP2.y, bl);
  float kp = mix(aP2.z, aP2.w, bl);
  if (abs(kp) < 0.004) kp = 0.004;
  float r0 = aP1.w * (1.0 + 0.8 * bl);

  float a = th + kp * u;
  float r = r0 + L * (cos(th) - cos(a)) / kp;
  float y = aP1.z + L * (sin(a) - sin(th)) / kp;
  r = max(r, 0.008);

  // largura angular: base estreita, ponta redonda (leque bem definido)
  float s = u < 0.72 ? pow(sin(1.5708 * u / 0.72), 0.7)
                     : sqrt(max(1.0 - pow((u - 0.72) / 0.28, 2.0), 0.0));
  float delta = v * W * s;

  // concha: as bordas da pétala dobram para dentro (dá volume e separa uma pétala da outra)
  // (deslocamento na normal da curva da pétala, então funciona também nas que caem para baixo)
  float cup = (1.0 - 0.2 * bl) * 0.15 * L * u * v * v * s;   // beiradas levantadas (concha firme)
  r -= cup * cos(a);
  y += cup * sin(a);

  // ---- movimentos de rosa de verdade ----
  float t  = aP3.z;                                                   // 0 = miolo, 1 = borda
  float bl2 = smoothstep(aP3.y + 0.3, aP3.y + 0.8, uBloom);           // fase final da abertura
  float ph = aP3.w * 6.2831;
  // bordas enrolam para fora perto da ponta (margem "revirada" da pétala de rosa)
  float roll = bl * 0.025 * L * smoothstep(0.6, 1.0, u) * pow(abs(v), 3.0) * s;   // só um toque
  r += roll * cos(a);
  y -= roll * sin(a);
  // a ponta das pétalas de fora vira para trás no fim da abertura
  float tip = 0.0 * bl2;   // (ponta virando para trás desligada: deixava a flor "caída")
  r += tip * cos(a);
  y -= tip * sin(a);
  // ondulação fina da borda (some na ponta para não rasgar)
  y += bl * s * u * u * (0.04 * abs(v) * sin(v * 7.0 + ph) + 0.018 * sin(v * 13.0 + ph * 2.3));
  r += bl * s * 0.018 * u * u * sin(v * 9.0 + ph * 1.3);
  // leve torção em espiral (cada pétala gira um pouco ao abrir)
  delta += bl * 0.035 * u * u * (aP3.w - 0.5);
  // viva: respira e as bordas tremulam de leve, cada pétala no seu ritmo
  y += bl * u * (0.012 * sin(uTime * 0.9 + aP3.x * 2.0) + 0.006 * v * v * sin(uTime * 2.1 + v * 3.0 + ph));
  delta += bl * 0.012 * u * u * sin(uTime * 0.7 + aP3.x * 3.0);

  float ang = aP3.x + delta;
  return vec3(r * cos(ang), y, r * sin(ang));
}
`;

// -------------------------------------------------------------- comum -------
const WORD_COMMON = /* glsl */ `
uniform float uAssemble;
uniform float uSize;
uniform float uLang;
uniform float uHL;
uniform vec3  uScatter;
uniform vec3  uFocus;   // ponto para onde a câmera olha (centro da profundidade)
uniform float uPush;    // só no passe de profundidade: empurra a palavra um pouco para trás
uniform float uThrough; // 1 = na frente; <1 = vista através do vidro
uniform float uWordH;   // altura da letra nas pétalas
attribute vec4 aUV;
attribute float aAspect;
attribute float aLang;
attribute vec4 aRnd;
attribute vec3 aScatter;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;

void emitWord(vec3 P, vec3 right, vec3 n, vec3 col, float inten, float scl) {
  vec3 toCam = normalize(cameraPosition - P);
  float facing = dot(n, toCam);
  // a palavra sempre fica virada para o lado de onde a câmera olha, e legível
  if (facing < 0.0) { n = -n; right = -right; }
  vec3 up = cross(n, right);

  // ---- holográfico: sem superfície nenhuma, o volume vem só da luz das palavras ----
  float lam = 0.5 + 0.5 * dot(n, normalize(vec3(0.35, 0.75, 0.55)));   // luz fixa
  float fr = 1.0 - abs(facing);                                       // borda (fresnel)
  vec3 camDir = normalize(uFocus - cameraPosition);
  float dz = dot(P - uFocus, camDir);                                 // >0 = atrás do centro
  float depthFade = 1.0 - 0.35 * smoothstep(-0.4, 0.9, dz);          // o que está atrás apaga
  float backSide = facing < 0.0 ? 0.75 : 1.0;                          // vendo a pétala pelo verso
  float scan = 0.96 + 0.04 * sin(P.y * 38.0 - uTime * 2.6);           // linhas de varredura
  float side = 0.35 + 0.65 * smoothstep(0.05, 0.3, abs(facing));    // palavra de perfil = quase some (sem "pelos")
  inten *= (0.34 + 0.66 * lam) * side * depthFade * backSide * scan * 1.6;
  // reflexo iridescente: rosa -> violeta/ciano nas bordas e conforme a altura
  vec3 iri = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + fr * 0.6 + P.y * 0.25 + uTime * 0.05));
  col = mix(col, col * 0.6 + iri * vec3(0.55, 0.6, 1.0) * 0.5, fr * 0.2);
  float ang = (aRnd.x - 0.5) * 0.1;   // alinhadas (sem palavras tortas soltas)
  float ca = cos(ang), sa = sin(ang);
  vec3 r2 = ca * right + sa * up;
  vec3 u2 = -sa * right + ca * up;

  // montagem: as palavras chegam voando, de longe, até a rosa
  float a = clamp((uAssemble - aRnd.z * 0.45) / 0.55, 0.0, 1.0);
  float e = a * a * (3.0 - 2.0 * a);
  vec3 S = aScatter * uScatter;
  S.x = mod(S.x + uTime * (0.25 + aRnd.w * 0.6) + uScatter.x, 2.0 * uScatter.x) - uScatter.x;

  // idioma destacado
  float m = 1.0 - step(0.5, abs(aLang - uLang));
  float hl = uHL * m;
  float dim = 1.0 - 0.6 * uHL * (1.0 - m);
  col = mix(col, vec3(1.0, 0.93, 0.72), hl);
  inten *= dim * (1.0 + 2.4 * hl * (0.8 + 0.2 * sin(uTime * 5.0 + aRnd.x * 6.0)));

  float sz = uSize * scl * (1.0 + 0.95 * hl) * (1.0 + (1.0 - e) * 0.45);
  float stretch = 1.0 + (1.0 - e) * 3.0 * step(0.6, aRnd.x);

  vec3 pos = mix(S, P + n * 0.012, e);
  vec3 R = normalize(mix(vec3(1.0, 0.0, 0.0), r2, e));
  vec3 U = normalize(mix(vec3(0.0, 1.0, 0.0), u2, e));
  vec3 world = pos + R * (position.x * sz * aAspect * stretch) + U * (position.y * sz);

  vUv = vec2(mix(aUV.x, aUV.z, position.x + 0.5), mix(aUV.y, aUV.w, position.y + 0.5));
  vColor = col;
  vAlpha = (0.1 + 0.9 * e * e * sqrt(e)) * inten * uThrough;
  world += normalize(world - cameraPosition) * uPush;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

// ------------------------------------------------------- palavras: flor -----
export const bloomWordVS = /* glsl */ `
${PETAL_FN}
${WORD_COMMON}
attribute vec2 aSurf;

void main() {
  float u = aSurf.x, v = aSurf.y;
  vec3 P  = petalPoint(u, v);
  float vs = clamp(v, -0.985, 0.985);
  vec3 Pu = petalPoint(min(u + 0.01, 1.0), vs) - petalPoint(max(u - 0.01, 0.0), vs);
  vec3 Pv = petalPoint(u, vs + 0.01) - petalPoint(u, vs - 0.01);
  vec3 n = normalize(cross(Pv, Pu) + vec3(1e-6));
  float blo = smoothstep(aP3.y, aP3.y + 0.55, uBloom);
  float isEdge = step(0.98, abs(v));
  // fechado: palavras dão a volta no botão; abrindo: correm da base à ponta (nervuras).
  // no contorno, seguem a borda.
  vec3 dirU = normalize(Pu + vec3(1e-6));
  vec3 dirV = normalize(Pv + vec3(1e-6, 0.0, 0.0));
  vec3 right = dirU;   // frases em faixas, da base até a ponta

  // da base (escura, profunda) para a ponta (clara); cada pétala com um tom próprio
  vec3 deep  = vec3(0.70, 0.04, 0.30);
  vec3 mid   = vec3(1.00, 0.32, 0.58);
  vec3 light = vec3(1.00, 0.70, 0.85);
  float t = clamp(pow(u, 1.2) * 0.9 + (aRnd.x - 0.5) * 0.12 + (aP3.w - 0.5) * 0.15 - 0.05, 0.0, 1.0);
  vec3 col = t < 0.5 ? mix(deep, mid, t * 2.0) : mix(mid, light, (t - 0.5) * 2.0);
  col = mix(col, vec3(1.0, 0.86, 0.93), isEdge * (0.16 + 0.2 * blo));          // contorno: fio claro, suave
  // verso da pétala (o lado de fora/de baixo): magenta mais escuro, como no vídeo
  float seeInner = dot(n, normalize(cameraPosition - P));
  col = mix(col, vec3(0.62, 0.06, 0.28), step(seeInner, 0.0) * 0.55);
  float inten = 1.65 * (0.65 + 0.3 * aP3.z) * (0.45 + 0.55 * smoothstep(0.0, 0.5, u)) * (0.85 + 0.3 * aP3.w);
  inten *= mix(0.9, 1.0 + 0.3 * blo, isEdge);
  // miolo: muitas pétalas pequenas se encontram no centro; apaga a base delas para não somar luz demais
  inten *= mix(0.35 + 0.65 * smoothstep(0.1, 0.55, u), 1.0, smoothstep(0.15, 0.5, aP3.z));
  // com o botão fechado, as pétalas de dentro quase não aparecem (estão "escondidas")
  inten *= mix(0.12 + 0.88 * smoothstep(0.75, 1.0, aP3.z), 1.0, blo);

  // TEXTO CORRIDO: todas as frases com a mesma altura de letra; o comprimento é o natural da frase
  float scl = uWordH / uSize;
  emitWord(P, right, n, col, inten, scl);
}
`;

// ---------------------------------------------------- palavras: estáticas ----
export const staticWordVS = /* glsl */ `
uniform float uTime;
uniform float uBloom;
${WORD_COMMON}
attribute vec3 aPos;
attribute vec3 aRight;
attribute vec3 aNormal;
attribute vec4 aCol;

void main() {
  // sépalas/topo do caule ficam escondidos sob a flor aberta quando a câmera está acima
  float hidden = smoothstep(-0.75, -0.35, aPos.y) * step(aPos.y + 0.05, cameraPosition.y) * uBloom;
  // mesma altura de letra das pétalas
  emitWord(aPos, aRight, aNormal, aCol.rgb, 1.7 * aCol.a * (1.0 - 0.88 * hidden), uWordH / uSize);
}
`;

// ----------------------------------------------------- pétala de vidro -----
export const sheetVS = /* glsl */ `
${PETAL_FN}
uniform float uAssemble;
attribute vec2 aSurf;
varying vec3 vN;
varying vec3 vP;
varying vec2 vS;
varying float vBlo;
varying float vSeed;
varying float vLayer;
void main() {
  float u = aSurf.x, v = aSurf.y;
  vec3 P  = petalPoint(u, v);
  vec3 Pu = petalPoint(min(u + 0.01, 1.0), v) - petalPoint(max(u - 0.01, 0.0), v);
  vec3 Pv = petalPoint(u, min(v + 0.02, 1.0)) - petalPoint(u, max(v - 0.02, -1.0));
  vN = normalize(cross(Pv, Pu) + vec3(1e-6));
  vP = P; vS = aSurf; vSeed = aP3.w; vLayer = aP3.z;
  vBlo = smoothstep(aP3.y, aP3.y + 0.55, uBloom);
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
  if (uAssemble < 0.75) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);   // só existe depois da montagem
}
`;

export const sheetFS = /* glsl */ `
uniform float uAssemble;
uniform float uBloom;
varying vec3 vN;
varying vec3 vP;
varying vec2 vS;
varying float vBlo;
varying float vSeed;
varying float vLayer;
void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(cameraPosition - vP);
  float f = dot(n, V);
  float back = step(f, 0.0);
  n *= 1.0 - 2.0 * back;
  f = abs(f);
  float u = vS.x, av = abs(vS.y);

  // luz própria de cada pétala: depende do ângulo dela com a luz e com a câmera
  float lam = 0.5 + 0.5 * dot(n, normalize(vec3(0.35, 0.75, 0.55)));
  float fr  = pow(1.0 - f, 2.2);                              // vidro: acende quando fica de lado
  float ao  = 0.3 + 0.7 * smoothstep(0.0, 0.65, u);           // fundo da pétala (perto do miolo) mais escuro

  vec3 deep = vec3(0.6, 0.05, 0.26), mid = vec3(1.0, 0.36, 0.62), light = vec3(1.0, 0.76, 0.88);
  float t = clamp(u * 0.9 + (vSeed - 0.5) * 0.18, 0.0, 1.0);
  vec3 col = t < 0.5 ? mix(deep, mid, t * 2.0) : mix(mid, light, (t - 0.5) * 2.0);

  // VIDRO: quase nenhuma cor própria. O que aparece é luz refletida:
  vec3 L = normalize(vec3(0.35, 0.75, 0.55));
  float spec = pow(max(dot(n, normalize(L + V)), 0.0), 42.0);          // brilho especular (muda com o ângulo)
  vec3 Rf = reflect(-V, n);
  float env = smoothstep(-0.15, 0.95, Rf.y);                          // reflexo do "céu" acima
  // quase totalmente transparente, mas com um véu na cor da pétala para o vidro não sumir
  float rim  = fr * 0.22 * ao * (0.6 + 0.4 * vBlo);                     // acende quando fica de lado
  float edge = smoothstep(0.83, 0.995, av) * smoothstep(0.04, 0.3, u) * (0.25 + 0.45 * vBlo);
  vec3 tint = mix(mid, light, 0.25);
  vec3 c = tint * 0.05 * ao                                             // véu rosado, bem leve
         + col * (rim + env * 0.03 * ao)
         + mix(tint, vec3(1.0), 0.35) * spec * 0.28 * ao                // brilho rosado, não branco
         + mix(col, vec3(1.0), 0.3) * edge * 0.3;
  c *= 1.0 - 0.4 * back;
  c *= smoothstep(0.75, 1.0, uAssemble);
  gl_FragColor = vec4(c, 1.0);
}
`;

export const wordFS = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float a = texture2D(uAtlas, vUv).a;            // letra nítida
  float glow = texture2D(uAtlas, vUv, 2.6).a;    // mesma letra, borrada = halo
  vec3 core = mix(vColor, vec3(1.0), 0.45 * a);  // miolo mais claro = legível
  vec3 c = core * a + vColor * glow * 0.16;
  gl_FragColor = vec4(c * vAlpha, 1.0);
}
`;


// ------------------------------------------- vidro verde (caule, folhas) ----
export const greenSheetVS = /* glsl */ `
uniform float uAssemble;
attribute vec2 aSurf;
varying vec3 vN;
varying vec3 vP;
varying vec2 vS;
varying float vBlo;
varying float vSeed;
varying float vLayer;
void main() {
  vN = normal; vP = position; vS = aSurf; vBlo = 1.0; vSeed = 0.5; vLayer = 1.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  if (uAssemble < 0.75) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
}
`;
export const greenSheetFS = sheetFS.replace(
  'vec3 deep = vec3(0.6, 0.05, 0.26), mid = vec3(1.0, 0.36, 0.62), light = vec3(1.0, 0.76, 0.88);',
  'vec3 deep = vec3(0.03, 0.32, 0.2), mid = vec3(0.2, 0.8, 0.5), light = vec3(0.6, 1.0, 0.8);'
);
