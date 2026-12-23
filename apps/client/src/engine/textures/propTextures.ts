import * as THREE from 'three';
import {
  createCanvas2D,
  createSeededRng,
  fillPixelNoise,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
  finalizeSmoothAtmosphereTexture,
  type PixelNoiseSpec,
} from './textureUtils.js';

interface GeneratorSpec {
  base: string;
  noise?: PixelNoiseSpec;
  doorFill?: string;
  doorStroke?: string;
  louver: string;
  latch?: string;
  includeHazardBand?: boolean;
  linear: boolean;
}

function buildGeneratorMap(spec: GeneratorSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  if (spec.doorFill) {
    ctx.fillStyle = spec.doorFill;
    ctx.fillRect(3, 4, 26, size - 14);
    ctx.fillRect(33, 4, 28, size - 14);
  }

  ctx.fillStyle = spec.louver;
  for (let y = 8; y < 30; y += 4) {
    ctx.fillRect(6, y, 20, 2);
    ctx.fillRect(37, y, 20, 2);
  }

  if (spec.doorStroke) {
    ctx.strokeStyle = spec.doorStroke;
    ctx.lineWidth = 1;
    ctx.strokeRect(3.5, 4.5, 25, size - 15);
    ctx.strokeRect(33.5, 4.5, 27, size - 15);
  }

  if (spec.latch) {
    ctx.fillStyle = spec.latch;
    ctx.fillRect(24, 34, 2, 6);
    ctx.fillRect(36, 34, 2, 6);
  }

  if (spec.includeHazardBand) {
    ctx.fillStyle = '#c87e34';
    ctx.fillRect(0, size - 7, size, 4);
    ctx.fillStyle = '#232830';
    for (let x = 2; x < size; x += 8) {
      ctx.fillRect(x, size - 7, 3, 4);
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createGeneratorTexture(): THREE.CanvasTexture {
  return buildGeneratorMap({
    base: '#4a525c',
    noise: { seed: 0x096e4e70, prob: 0.16, palette: ['#434b54', '#535c67'] },
    doorFill: '#38404a',
    doorStroke: '#262c34',
    louver: '#1e242c',
    latch: '#7e8b99',
    includeHazardBand: true,
    linear: false,
  });
}

export function createGeneratorBumpMap(): THREE.CanvasTexture {
  return buildGeneratorMap({
    base: '#888888',
    doorStroke: '#404040',
    louver: '#303030',
    linear: true,
  });
}

export function createGeneratorRoughnessMap(): THREE.CanvasTexture {
  return buildGeneratorMap({
    base: '#b4b4b4',
    louver: '#ececec',
    linear: true,
  });
}

export function createDustWispTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
  const rng = createSeededRng(0x09d05712);

  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 64, y: 64, r: 46, a: 0.52 },
    { x: 46, y: 58, r: 34, a: 0.46 },
    { x: 82, y: 68, r: 32, a: 0.44 },
    { x: 58, y: 78, r: 28, a: 0.42 },
    { x: 74, y: 50, r: 26, a: 0.42 },
  ];

  for (const p of puffs) {
    const jitterX = p.x + (rng() - 0.5) * 4;
    const jitterY = p.y + (rng() - 0.5) * 4;
    const grad = ctx.createRadialGradient(jitterX, jitterY, 2, jitterX, jitterY, p.r);
    grad.addColorStop(0, `rgba(218, 226, 236, ${p.a})`);
    grad.addColorStop(0.55, `rgba(190, 202, 216, ${p.a * 0.45})`);
    grad.addColorStop(1, 'rgba(190, 202, 216, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(jitterX, jitterY, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Guarantee zero alpha along perimeter so quad edges never clip visibly.
  ctx.clearRect(0, 0, size, 2);
  ctx.clearRect(0, size - 2, size, 2);
  ctx.clearRect(0, 0, 2, size);
  ctx.clearRect(size - 2, 0, 2, size);

  return finalizeSmoothAtmosphereTexture(canvas);
}
