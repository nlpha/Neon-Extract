import * as THREE from 'three';
import {
  createSeededRng,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
} from './textureUtils.js';
import type { PbrTextureSet } from './phase5WallTextures.js';

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizePbrSet(
  albedo: HTMLCanvasElement,
  bump: HTMLCanvasElement,
  roughness: HTMLCanvasElement
): PbrTextureSet {
  return {
    map: finalizePixelTexture(albedo, THREE.RepeatWrapping),
    bumpMap: finalizeLinearPixelTexture(bump, THREE.RepeatWrapping),
    roughnessMap: finalizeLinearPixelTexture(roughness, THREE.RepeatWrapping),
  };
}

/**
 * 64x64 rusted shipping container vertical ribs with dark oxidized teal/slate paint
 * and chipped rust edges.
 */
export function createContainerRustPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a30001);

  // Vertical corrugated container ribs in oxidized dark teal/slate
  for (let x = 0; x < size; x += 4) {
    a.ctx.fillStyle = '#1e2e36';
    a.ctx.fillRect(x, 4, 1, size - 8);
    a.ctx.fillStyle = '#2b4049';
    a.ctx.fillRect(x + 1, 4, 1, size - 8);
    a.ctx.fillStyle = '#38515c';
    a.ctx.fillRect(x + 2, 4, 1, size - 8);
    a.ctx.fillStyle = '#273a43';
    a.ctx.fillRect(x + 3, 4, 1, size - 8);

    b.ctx.fillStyle = '#242424';
    b.ctx.fillRect(x, 4, 1, size - 8);
    b.ctx.fillStyle = '#7e7e7e';
    b.ctx.fillRect(x + 1, 4, 1, size - 8);
    b.ctx.fillStyle = '#d4d4d4';
    b.ctx.fillRect(x + 2, 4, 1, size - 8);
    b.ctx.fillStyle = '#7a7a7a';
    b.ctx.fillRect(x + 3, 4, 1, size - 8);

    r.ctx.fillStyle = '#d4d4d4';
    r.ctx.fillRect(x, 4, 1, size - 8);
    r.ctx.fillStyle = '#aeaeae';
    r.ctx.fillRect(x + 1, 4, 1, size - 8);
    r.ctx.fillStyle = '#929292';
    r.ctx.fillRect(x + 2, 4, 1, size - 8);
    r.ctx.fillStyle = '#b4b4b4';
    r.ctx.fillRect(x + 3, 4, 1, size - 8);
  }

  // Top & bottom structural box rails
  a.ctx.fillStyle = '#24353d';
  a.ctx.fillRect(0, 0, size, 4);
  a.ctx.fillRect(0, size - 4, size, 4);
  b.ctx.fillStyle = '#b8b8b8';
  b.ctx.fillRect(0, 0, size, 4);
  b.ctx.fillRect(0, size - 4, size, 4);
  r.ctx.fillStyle = '#a4a4a4';
  r.ctx.fillRect(0, 0, size, 4);
  r.ctx.fillRect(0, size - 4, size, 4);

  // Chipped rust edges along rails and scattered oxidation streaks
  const rustPalette = ['#6b3c28', '#824a30', '#4f2c1e'];
  for (let x = 0; x < size; x++) {
    if (rng() < 0.42) {
      const topLen = 2 + Math.floor(rng() * 5);
      for (let y = 0; y < topLen; y++) {
        if (rng() < 0.72) {
          a.ctx.fillStyle = rustPalette[Math.floor(rng() * rustPalette.length)];
          a.ctx.fillRect(x, y, 1, 1);
          r.ctx.fillStyle = '#f2f2f2';
          r.ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    if (rng() < 0.5) {
      const botLen = 2 + Math.floor(rng() * 7);
      for (let y = size - botLen; y < size; y++) {
        if (rng() < 0.75) {
          a.ctx.fillStyle = rustPalette[Math.floor(rng() * rustPalette.length)];
          a.ctx.fillRect(x, y, 1, 1);
          r.ctx.fillStyle = '#f2f2f2';
          r.ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }

  // Mid-panel rust chips
  for (let i = 0; i < 14; i++) {
    const cx = Math.floor(rng() * size);
    const cy = 8 + Math.floor(rng() * (size - 16));
    const h = 3 + Math.floor(rng() * 7);
    for (let k = 0; k < h; k++) {
      if (rng() < 0.7) {
        a.ctx.fillStyle = rustPalette[Math.floor(rng() * rustPalette.length)];
        a.ctx.fillRect(cx, cy + k, 1 + (rng() < 0.35 ? 1 : 0), 1);
        r.ctx.fillStyle = '#f0f0f0';
        r.ctx.fillRect(cx, cy + k, 1, 1);
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 64x64 distressed dark vehicle paint/armor with scratches,
 * dust streaks, and panel lines.
 */
export function createVehicleDistressedPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a30002);

  a.ctx.fillStyle = '#323a46';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#808080';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#9c9c9c';
  r.ctx.fillRect(0, 0, size, size);

  // Subtle distressed paint mottling
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.22) {
        const dark = rng() < 0.5;
        a.ctx.fillStyle = dark ? '#2a313c' : '#3a4350';
        a.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = dark ? '#a8a8a8' : '#909090';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Armor panel lines
  a.ctx.fillStyle = '#1b2028';
  a.ctx.fillRect(0, 22, size, 2);
  a.ctx.fillRect(31, 0, 2, size);
  a.ctx.fillStyle = '#475261';
  a.ctx.fillRect(0, 24, size, 1);
  b.ctx.fillStyle = '#242424';
  b.ctx.fillRect(0, 22, size, 2);
  b.ctx.fillRect(31, 0, 2, size);
  r.ctx.fillStyle = '#d8d8d8';
  r.ctx.fillRect(0, 22, size, 2);
  r.ctx.fillRect(31, 0, 2, size);

  // Lower dust & road-grime streaks
  for (let y = 44; y < size; y++) {
    const density = (y - 44) / 20;
    for (let x = 0; x < size; x++) {
      if (rng() < density * 0.65) {
        a.ctx.fillStyle = '#45484d';
        a.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = '#e6e6e6';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Bare-metal scratches
  for (let i = 0; i < 16; i++) {
    const sx = Math.floor(rng() * (size - 8));
    const sy = Math.floor(rng() * (size - 4));
    const len = 3 + Math.floor(rng() * 8);
    const slope = rng() < 0.4 ? 1 : 0;
    for (let k = 0; k < len; k++) {
      a.ctx.fillStyle = '#677484';
      a.ctx.fillRect(sx + k, sy + Math.floor(k * slope * 0.4), 1, 1);
      b.ctx.fillStyle = '#5c5c5c';
      b.ctx.fillRect(sx + k, sy + Math.floor(k * slope * 0.4), 1, 1);
      r.ctx.fillStyle = '#686868';
      r.ctx.fillRect(sx + k, sy + Math.floor(k * slope * 0.4), 1, 1);
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 64x64 weathered dark-amber/charcoal industrial hazard chevron stripes (tile-seamless).
 */
export function createHazardChevronPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a30003);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 16px diagonal period wraps seamlessly across 64x64
      const phase = (x + y) & 15;
      const isAmber = phase < 8;
      const chip = rng();

      if (chip < 0.08) {
        // Chipped paint exposing bare dark steel
        a.ctx.fillStyle = '#38404b';
        b.ctx.fillStyle = '#606060';
        r.ctx.fillStyle = '#808080';
      } else if (isAmber) {
        a.ctx.fillStyle = chip < 0.24 ? '#ab7014' : '#c98618';
        b.ctx.fillStyle = '#888888';
        r.ctx.fillStyle = chip < 0.24 ? '#d8d8d8' : '#c2c2c2';
      } else {
        a.ctx.fillStyle = chip < 0.24 ? '#171b21' : '#20262e';
        b.ctx.fillStyle = '#7c7c7c';
        r.ctx.fillStyle = '#d4d4d4';
      }
      a.ctx.fillRect(x, y, 1, 1);
      b.ctx.fillRect(x, y, 1, 1);
      r.ctx.fillRect(x, y, 1, 1);
    }
  }

  // Subtle horizontal grime/scuff bands
  for (let i = 0; i < 10; i++) {
    const gy = Math.floor(rng() * size);
    const gx = Math.floor(rng() * size);
    const len = 8 + Math.floor(rng() * 18);
    a.ctx.fillStyle = 'rgba(22, 26, 32, 0.36)';
    for (let k = 0; k < len; k++) {
      a.ctx.fillRect((gx + k) % size, gy, 1, 1);
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}
