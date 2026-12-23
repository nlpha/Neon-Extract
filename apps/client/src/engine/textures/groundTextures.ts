import * as THREE from 'three';
import {
  createCanvas2D,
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
