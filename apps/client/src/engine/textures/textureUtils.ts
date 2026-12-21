import * as THREE from 'three';

// Deterministic PRNG so procedural industrial textures stay identical across runs.
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCanvas2D(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

export function finalizePixelTexture(
  canvas: HTMLCanvasElement,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = colorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.needsUpdate = true;
  return tex;
}

export function finalizeLinearPixelTexture(
  canvas: HTMLCanvasElement,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  return finalizePixelTexture(canvas, wrap, THREE.NoColorSpace);
}

export function finalizeSmoothAtmosphereTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function applyWeatheringErosion(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: () => number,
  prob: number,
  x0 = 0,
  y0 = 0
): void {
  const xEnd = x0 + width;
  const yEnd = y0 + height;
  for (let y = y0; y < yEnd; y++) {
    for (let x = x0; x < xEnd; x++) {
      if (rng() < prob) {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }
}

export interface PixelNoiseSpec {
  seed: number;
  prob: number;
  palette: readonly string[];
  checkerboard?: boolean;
}

export function fillPixelNoise(
  ctx: CanvasRenderingContext2D,
  size: number,
  spec: PixelNoiseSpec
): void {
  const rng = createSeededRng(spec.seed);
  const { prob, palette, checkerboard } = spec;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < prob) {
        ctx.fillStyle = checkerboard
          ? palette[(x + y) & 1]
          : palette[Math.floor(rng() * palette.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

export function drawPolygonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
    const px = cx + Math.cos(a) * radius;
    const py = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  size: number,
  color: string,
  margin: number,
  arm: number,
  thickness: number
): void {
  ctx.fillStyle = color;
  ctx.fillRect(margin, margin, arm, thickness);
  ctx.fillRect(margin, margin, thickness, arm);
  ctx.fillRect(size - margin - arm, margin, arm, thickness);
  ctx.fillRect(size - margin - thickness, margin, thickness, arm);
  ctx.fillRect(margin, size - margin - thickness, arm, thickness);
  ctx.fillRect(margin, size - margin - arm, thickness, arm);
  ctx.fillRect(size - margin - arm, size - margin - thickness, arm, thickness);
  ctx.fillRect(size - margin - thickness, size - margin - arm, thickness, arm);
}
