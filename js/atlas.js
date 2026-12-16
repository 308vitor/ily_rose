import * as THREE from 'three';

// Desenha todas as frases em UMA textura (atlas). Cada frase vira um "adesivo" que a rosa repete
// milhares de vezes. Isso é o que permite ter ~22 mil palavras na tela rodando liso no celular.

const CELL_W = 768;
const CELL_H = 72;
const COLS = 4;
const FONT_SIZE = 44;
const FONT_STACK = '"Noto Serif", Georgia, "Times New Roman", "Noto Sans", system-ui, sans-serif';

export function buildAtlas(languages, maxAnisotropy = 4) {
  const rows = Math.ceil(languages.length / COLS);
  const W = COLS * CELL_W;
  const H = rows * CELL_H;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';

  const entries = [];

  languages.forEach((lang, i) => {
    const cx = (i % COLS) * CELL_W;
    const cy = Math.floor(i / COLS) * CELL_H;

    // mede com o tamanho base e reduz se a frase não couber na célula
    g.font = `700 ${FONT_SIZE}px ${FONT_STACK}`;
    let m = g.measureText(lang.t);
    let asc = m.actualBoundingBoxAscent || FONT_SIZE * 0.8;
    let desc = m.actualBoundingBoxDescent || FONT_SIZE * 0.22;
    const k = Math.min(1, (CELL_W - 28) / m.width, (CELL_H - 12) / (asc + desc));
    const fs = FONT_SIZE * k;
    g.font = `700 ${fs}px ${FONT_STACK}`;
    m = g.measureText(lang.t);
    asc = m.actualBoundingBoxAscent || fs * 0.8;
    desc = m.actualBoundingBoxDescent || fs * 0.22;

    const x = cx + 12;
    const y = cy + CELL_H / 2 + (asc - desc) / 2;
    g.fillText(lang.t, x, y);

    const x0 = cx + 5;
    const x1 = x + m.width + 8;
    entries.push({
      uv: [x0 / W, 1 - (cy + CELL_H) / H, x1 / W, 1 - cy / H], // u0, v0(baixo), u1, v1(cima)
      aspect: (x1 - x0) / CELL_H,
    });
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;

  return { texture, entries, canvas };
}
