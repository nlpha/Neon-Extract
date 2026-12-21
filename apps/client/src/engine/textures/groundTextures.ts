import * as THREE from 'three';
import {
  applyWeatheringErosion,
  createCanvas2D,
  createSeededRng,
  fillPixelNoise,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
  type PixelNoiseSpec,
} from './textureUtils.js';

interface DryAsphaltSpec {
  base: string;
  noise: PixelNoiseSpec;
  linear: boolean;
}

function buildDryAsphaltMap(spec: DryAsphaltSpec): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  fillPixelNoise(ctx, size, spec.noise);
  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createDryAsphaltTexture(): THREE.CanvasTexture {
  return buildDryAsphaltMap({
    base: '#2e3540',
    noise: {
      seed: 0x09a5fa17,
      prob: 0.44,
      palette: ['#29303a', '#333b47', '#38414e', '#262d36'],
    },
    linear: false,
  });
}

export function createDryAsphaltBumpMap(): THREE.CanvasTexture {
  return buildDryAsphaltMap({
    base: '#7c7c7c',
    noise: {
      seed: 0x09a5fa17,
      prob: 0.44,
      palette: ['#6a6a6a', '#747474', '#868686', '#909090'],
    },
    linear: true,
  });
}

export function createDryAsphaltRoughnessMap(): THREE.CanvasTexture {
  return buildDryAsphaltMap({
    base: '#ececec',
    noise: {
      seed: 0x09a5fa18,
      prob: 0.42,
      palette: ['#e0e0e0', '#e6e6e6', '#f0f0f0', '#f6f6f6'],
    },
    linear: true,
  });
}

interface SidewalkConcreteSpec {
  base: string;
  seam: string;
  noise?: PixelNoiseSpec;
  linear: boolean;
}

function buildSidewalkConcreteMap(spec: SidewalkConcreteSpec): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  ctx.fillStyle = spec.seam;
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }
  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createSidewalkConcreteTexture(): THREE.CanvasTexture {
  return buildSidewalkConcreteMap({
    base: '#4e5968',
    seam: '#363f4b',
    noise: { seed: 0x0951de01, prob: 0.28, palette: ['#475260', '#566272', '#5b6777'] },
    linear: false,
  });
}

export function createSidewalkConcreteBumpMap(): THREE.CanvasTexture {
  return buildSidewalkConcreteMap({
    base: '#808080',
    seam: '#2c2c2c',
    noise: { seed: 0x0951de02, prob: 0.24, palette: ['#757575', '#8b8b8b'] },
    linear: true,
  });
}

export function createSidewalkConcreteRoughnessMap(): THREE.CanvasTexture {
  return buildSidewalkConcreteMap({
    base: '#e0e0e0',
    seam: '#f2f2f2',
    linear: true,
  });
}

export function createRoadDashTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const { canvas, ctx } = createCanvas2D(w, h);
  const rng = createSeededRng(0x09d45401);

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(154, 169, 184, 0.34)';
  ctx.fillRect(22, 16, 20, 96);
  applyWeatheringErosion(ctx, 20, 96, rng, 0.24, 22, 16);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createSec09StencilTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = createCanvas2D(w, h);
  const rng = createSeededRng(0x095ec090);

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(162, 176, 192, 0.36)';
  ctx.fillRect(8, 12, 112, 3);
  ctx.fillRect(8, 49, 112, 3);
  ctx.fillRect(8, 15, 4, 10);
  ctx.fillRect(116, 15, 4, 10);
  ctx.fillRect(8, 39, 4, 10);
  ctx.fillRect(116, 39, 4, 10);

  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SEC-09', 64, 33);

  applyWeatheringErosion(ctx, 116, 44, rng, 0.16, 6, 10);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createChevronStripTexture(hexColor: string): THREE.CanvasTexture {
  const w = 128;
  const h = 32;
  const { canvas, ctx } = createCanvas2D(w, h);
  const rng = createSeededRng(0x09c4e701);

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = hexColor;
  for (let x = -32; x < w + 32; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 9, h);
    ctx.lineTo(x + 21, 0);
    ctx.lineTo(x + 12, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  applyWeatheringErosion(ctx, w, h, rng, 0.14);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createCrosswalkTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  const rng = createSeededRng(0x09c40550);

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(150, 164, 180, 0.30)';
  for (let x = 10; x < size - 10; x += 24) {
    ctx.fillRect(x, 12, 12, size - 24);
  }

  applyWeatheringErosion(ctx, size - 16, size - 20, rng, 0.28, 8, 10);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createDrainGrateTexture(): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#252c36';
  ctx.fillRect(4, 8, size - 8, size - 16);
  ctx.strokeStyle = '#3b4553';
  ctx.lineWidth = 2;
  ctx.strokeRect(5, 9, size - 10, size - 18);

  ctx.fillStyle = '#0f1319';
  for (let x = 10; x < size - 10; x += 6) {
    ctx.fillRect(x, 14, 3, size - 28);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}
