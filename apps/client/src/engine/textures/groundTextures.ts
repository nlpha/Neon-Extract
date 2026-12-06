import * as THREE from 'three';
import {
  createSeededRng,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
} from './textureUtils.js';

/**
 * 128x128 tile-seamless dry asphalt aggregate (#2e3540 base)
 * with zero grid lines.
 */
export function createDryAsphaltTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a5fa17);

  ctx.fillStyle = '#2e3540';
  ctx.fillRect(0, 0, size, size);

  const gritPalette = ['#29303a', '#333b47', '#38414e', '#262d36'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.44) {
        ctx.fillStyle = gritPalette[Math.floor(rng() * gritPalette.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter bump map aligned to createDryAsphaltTexture().
 */
export function createDryAsphaltBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a5fa17);

  ctx.fillStyle = '#7c7c7c';
  ctx.fillRect(0, 0, size, size);

  const gritHeights = ['#6a6a6a', '#747474', '#868686', '#909090'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.44) {
        ctx.fillStyle = gritHeights[Math.floor(rng() * gritHeights.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter dry matte roughness map aligned to createDryAsphaltTexture().
 */
export function createDryAsphaltRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a5fa18);

  ctx.fillStyle = '#ececec';
  ctx.fillRect(0, 0, size, size);

  const matteTones = ['#e0e0e0', '#e6e6e6', '#f0f0f0', '#f6f6f6'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.42) {
        ctx.fillStyle = matteTones[Math.floor(rng() * matteTones.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter cold brutalist sidewalk slab concrete (#4e5968)
 * with expansion joints and subtle aggregate speckling, clearly lighter than #2e3540 asphalt.
 */
export function createSidewalkConcreteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0951de01);

  ctx.fillStyle = '#4e5968';
  ctx.fillRect(0, 0, size, size);

  const specks = ['#475260', '#566272', '#5b6777'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.28) {
        ctx.fillStyle = specks[Math.floor(rng() * specks.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#363f4b';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter bump map aligned to createSidewalkConcreteTexture().
 */
export function createSidewalkConcreteBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0951de02);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.24) {
        ctx.fillStyle = rng() < 0.5 ? '#757575' : '#8b8b8b';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#2c2c2c';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter matte roughness map aligned to createSidewalkConcreteTexture().
 */
export function createSidewalkConcreteRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#e0e0e0';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#f2f2f2';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x128 faded road lane dash decal with chipped dry asphalt wear.
 */
export function createRoadDashTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09d45401);

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(154, 169, 184, 0.34)';
  ctx.fillRect(22, 16, 20, 96);

  // Chip away dry wear pixels so paint looks weathered
  for (let y = 16; y < 112; y++) {
    for (let x = 22; x < 42; x++) {
      if (rng() < 0.24) {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 muted industrial stenciled SEC-09 street decal with flanking hazard ticks.
 */
export function createSec09StencilTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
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

  // Subtle chipped stencil wear
  for (let y = 10; y < 54; y++) {
    for (let x = 6; x < 122; x++) {
      if (rng() < 0.16) {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x32 muted weathered diagonal hazard chevron strip for pad/vault approaches.
 */
export function createChevronStripTexture(hexColor: string): THREE.CanvasTexture {
  const w = 128;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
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

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rng() < 0.14) {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 NearestFilter weathered pedestrian crosswalk decal for avenue intersections.
 */
export function createCrosswalkTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c40550);

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(150, 164, 180, 0.30)';
  for (let x = 10; x < size - 10; x += 24) {
    ctx.fillRect(x, 12, 12, size - 24);
  }

  for (let y = 10; y < size - 10; y++) {
    for (let x = 8; x < size - 8; x++) {
      if (rng() < 0.28) {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 64x64 NearestFilter dark cast-iron street storm drainage grate decal.
 */
export function createDrainGrateTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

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
