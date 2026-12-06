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
 * 128x128 weathered highway asphalt with subtle longitudinal tire-wear bands,
 * tar-sealed cracks, and aggregate grit.
 */
export function createHighwayAsphaltPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20001);

  a.ctx.fillStyle = '#262c35';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#7e7e7e';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#ececec';
  r.ctx.fillRect(0, 0, size, size);

  // Subtle longitudinal tire-wear bands (slightly darker and smoother)
  for (const [bx, bw] of [
    [22, 22],
    [84, 22],
  ]) {
    a.ctx.fillStyle = '#222830';
    a.ctx.fillRect(bx, 0, bw, size);
    r.ctx.fillStyle = '#c8c8c8';
    r.ctx.fillRect(bx, 0, bw, size);
  }

  // Aggregate grit
  const gritPalette = ['#20252d', '#2b323c', '#323a46', '#1e232b'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.44) {
        const idx = Math.floor(rng() * gritPalette.length);
        a.ctx.fillStyle = gritPalette[idx];
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = idx < 2 ? '#6c6c6c' : '#909090';
        b.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Tar-sealed cracks (wrapping smoothly)
  for (let c = 0; c < 4; c++) {
    let cx = Math.floor(rng() * size);
    let cy = Math.floor(rng() * size);
    const steps = 22 + Math.floor(rng() * 24);
    for (let s = 0; s < steps; s++) {
      a.ctx.fillStyle = '#161a20';
      a.ctx.fillRect(cx, cy, 2, 1);
      b.ctx.fillStyle = '#363636';
      b.ctx.fillRect(cx, cy, 2, 1);
      r.ctx.fillStyle = '#a0a0a0';
      r.ctx.fillRect(cx, cy, 2, 1);
      cy = (cy + 1) % size;
      if (rng() < 0.45) {
        cx = (cx + (rng() < 0.5 ? 1 : size - 1)) % size;
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 dark paved boulevard asphalt with fine uniform aggregate
 * and faint joint seams.
 */
export function createBoulevardAsphaltPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20002);

  a.ctx.fillStyle = '#2b323c';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#808080';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#e8e8e8';
  r.ctx.fillRect(0, 0, size, size);

  const gritPalette = ['#262d36', '#303844', '#353e4b', '#242a33'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.46) {
        const idx = Math.floor(rng() * gritPalette.length);
        a.ctx.fillStyle = gritPalette[idx];
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = idx % 2 === 0 ? '#707070' : '#8e8e8e';
        b.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = idx % 2 === 0 ? '#f2f2f2' : '#dedede';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Faint 64px paving joint seams
  for (const pos of [0, 64]) {
    a.ctx.fillStyle = '#212730';
    a.ctx.fillRect(0, pos, size, 1);
    a.ctx.fillRect(pos, 0, 1, size);
    b.ctx.fillStyle = '#4e4e4e';
    b.ctx.fillRect(0, pos, size, 1);
    b.ctx.fillRect(pos, 0, 1, size);
    r.ctx.fillStyle = '#c4c4c4';
    r.ctx.fillRect(0, pos, size, 1);
    r.ctx.fillRect(pos, 0, 1, size);
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 patched collector/local street asphalt with darker cold-patch repairs
 * and worn aggregate.
 */
export function createLocalAsphaltPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20003);

  a.ctx.fillStyle = '#303742';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#7e7e7e';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#eaeaea';
  r.ctx.fillRect(0, 0, size, size);

  // Worn coarse aggregate
  const grit = ['#29303a', '#363e4a', '#3d4653', '#252c35'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.42) {
        const idx = Math.floor(rng() * grit.length);
        a.ctx.fillStyle = grit[idx];
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = idx < 2 ? '#686868' : '#949494';
        b.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Darker cold-patch asphalt repairs with tar-sealed borders
  const patches = [
    { x: 14, y: 18, w: 34, h: 22 },
    { x: 72, y: 68, w: 40, h: 28 },
    { x: 22, y: 86, w: 26, h: 18 },
  ];
  for (const p of patches) {
    // Tar seam border
    a.ctx.fillStyle = '#171b21';
    a.ctx.fillRect(p.x - 1, p.y - 1, p.w + 2, p.h + 2);
    b.ctx.fillStyle = '#484848';
    b.ctx.fillRect(p.x - 1, p.y - 1, p.w + 2, p.h + 2);
    r.ctx.fillStyle = '#9e9e9e';
    r.ctx.fillRect(p.x - 1, p.y - 1, p.w + 2, p.h + 2);

    // Cold-patch interior
    a.ctx.fillStyle = '#222830';
    a.ctx.fillRect(p.x, p.y, p.w, p.h);
    b.ctx.fillStyle = '#8a8a8a';
    b.ctx.fillRect(p.x, p.y, p.w, p.h);
    r.ctx.fillStyle = '#d4d4d4';
    r.ctx.fillRect(p.x, p.y, p.w, p.h);

    for (let py = p.y; py < p.y + p.h; py++) {
      for (let px = p.x; px < p.x + p.w; px++) {
        if (rng() < 0.36) {
          a.ctx.fillStyle = rng() < 0.5 ? '#1c2128' : '#29303a';
          a.ctx.fillRect(px, py, 1, 1);
        }
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 64x64 pedestrian alley grimy industrial paving tiles with recessed dark drainage grates.
 */
export function createAlleyPaverPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20004);

  a.ctx.fillStyle = '#3a424e';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#848484';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#e0e0e0';
  r.ctx.fillRect(0, 0, size, size);

  // 16x16 industrial paving tiles with slight tone variation
  const tileTones = ['#38404b', '#404854', '#353d48', '#3d4551'];
  for (let ty = 0; ty < size; ty += 16) {
    for (let tx = 0; tx < size; tx += 16) {
      a.ctx.fillStyle = tileTones[((tx / 16) + (ty / 16)) % tileTones.length];
      a.ctx.fillRect(tx, ty, 16, 16);
    }
  }

  // Surface grime & dampness
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.3) {
        const dark = v < 0.16;
        a.ctx.fillStyle = dark ? '#2d343e' : '#464f5c';
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = dark ? '#727272' : '#929292';
        b.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = dark ? '#c4c4c4' : '#ececec';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Recessed grimy tile joints
  for (let i = 0; i < size; i += 16) {
    a.ctx.fillStyle = '#1f242c';
    a.ctx.fillRect(0, i, size, 1);
    a.ctx.fillRect(i, 0, 1, size);
    b.ctx.fillStyle = '#262626';
    b.ctx.fillRect(0, i, size, 1);
    b.ctx.fillRect(i, 0, 1, size);
    r.ctx.fillStyle = '#f6f6f6';
    r.ctx.fillRect(0, i, size, 1);
    r.ctx.fillRect(i, 0, 1, size);
  }

  // Recessed cast-iron drainage grate in tile (16..31, 32..47)
  const gx = 18;
  const gy = 34;
  const gw = 13;
  const gh = 13;
  a.ctx.fillStyle = '#252c35';
  a.ctx.fillRect(gx, gy, gw, gh);
  b.ctx.fillStyle = '#606060';
  b.ctx.fillRect(gx, gy, gw, gh);
  r.ctx.fillStyle = '#929292';
  r.ctx.fillRect(gx, gy, gw, gh);

  // Grate slots
  for (let sx = gx + 2; sx < gx + gw - 1; sx += 3) {
    a.ctx.fillStyle = '#0e1116';
    a.ctx.fillRect(sx, gy + 2, 1, gh - 4);
    b.ctx.fillStyle = '#101010';
    b.ctx.fillRect(sx, gy + 2, 1, gh - 4);
    r.ctx.fillStyle = '#fafafa';
    r.ctx.fillRect(sx, gy + 2, 1, gh - 4);
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 concrete sidewalk slabs with crisp expansion joints,
 * corner grime, and micro-speckling.
 */
export function createSidewalkSlabPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20005);

  a.ctx.fillStyle = '#4b5563';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#828282';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#e2e2e2';
  r.ctx.fillRect(0, 0, size, size);

  // Micro-speckling across concrete slabs
  const specks = ['#434d5a', '#535e6d', '#596474', '#3f4855'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.3) {
        const idx = Math.floor(rng() * specks.length);
        a.ctx.fillStyle = specks[idx];
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = idx % 2 === 0 ? '#747474' : '#909090';
        b.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Crisp 32x32 expansion joints & corner grime
  for (let i = 0; i < size; i += 32) {
    a.ctx.fillStyle = '#2d343f';
    a.ctx.fillRect(0, i, size, 1);
    a.ctx.fillRect(i, 0, 1, size);
    a.ctx.fillStyle = '#5c6776';
    a.ctx.fillRect(0, i + 1, size, 1);
    a.ctx.fillRect(i + 1, 0, 1, size);

    b.ctx.fillStyle = '#242424';
    b.ctx.fillRect(0, i, size, 1);
    b.ctx.fillRect(i, 0, 1, size);
    r.ctx.fillStyle = '#f6f6f6';
    r.ctx.fillRect(0, i, size, 1);
    r.ctx.fillRect(i, 0, 1, size);
  }

  // Corner grime accumulation near joint intersections
  for (let cy = 0; cy < size; cy += 32) {
    for (let cx = 0; cx < size; cx += 32) {
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= 4 && rng() < 0.45) {
            const px = (cx + dx + size) % size;
            const py = (cy + dy + size) % size;
            a.ctx.fillStyle = 'rgba(34, 40, 48, 0.35)';
            a.ctx.fillRect(px, py, 1, 1);
            r.ctx.fillStyle = '#ededed';
            r.ctx.fillRect(px, py, 1, 1);
          }
        }
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 civic plaza geometric interlocking brutalist stone/concrete pavers.
 */
export function createPlazaPavingPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20006);

  // Dark mortar base
  a.ctx.fillStyle = '#282f38';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#262626';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#f4f4f4';
  r.ctx.fillRect(0, 0, size, size);

  // Geometric staggered modular pavers (32x16 and 16x16 alternating courses)
  const paverTones = ['#444d59', '#4d5764', '#3f4854', '#525c6a'];
  for (let row = 0; row < 8; row++) {
    const py = row * 16;
    const isWide = row % 2 === 0;
    const step = isWide ? 32 : 16;
    const offset = isWide ? ((row / 2) % 2) * 16 : 0;

    for (let x = -step; x < size + step; x += step) {
      const px = x + offset;
      const tone = paverTones[Math.abs((row * 3 + Math.floor(x / step)) % paverTones.length)];
      const rx = ((px % size) + size) % size;
      const w = step - 2;
      const h = 14;

      // Draw wrapped paver rect
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const cx = (rx + 1 + dx) % size;
          const cy = py + 1 + dy;
          a.ctx.fillStyle = dy === 0 || dx === 0 ? '#5c6674' : tone;
          a.ctx.fillRect(cx, cy, 1, 1);
          b.ctx.fillStyle = dy === 0 || dx === 0 ? '#a2a2a2' : '#868686';
          b.ctx.fillRect(cx, cy, 1, 1);
          r.ctx.fillStyle = '#dadada';
          r.ctx.fillRect(cx, cy, 1, 1);
        }
      }
    }
  }

  // Subtle stone grain speckle
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        a.ctx.fillStyle = rng() < 0.5 ? 'rgba(30, 35, 42, 0.25)' : 'rgba(110, 122, 138, 0.2)';
        a.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 64x64 crushed dark granite/slag rail ballast gravel with oil stains.
 */
export function createRailBallastPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a20007);

  a.ctx.fillStyle = '#252930';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#606060';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#f2f2f2';
  r.ctx.fillRect(0, 0, size, size);

  // Dense crushed granite/slag gravel stones (1-2px angular facets)
  const stonePalette = ['#1d2127', '#2f343d', '#3b414c', '#484e58', '#383432'];
  const heightPalette = ['#404040', '#707070', '#969696', '#bcbcbc', '#888888'];
  for (let i = 0; i < 1600; i++) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    const idx = Math.floor(rng() * stonePalette.length);
    const w = rng() < 0.45 ? 2 : 1;
    const h = rng() < 0.45 ? 2 : 1;
    a.ctx.fillStyle = stonePalette[idx];
    a.ctx.fillRect(px, py, w, h);
    b.ctx.fillStyle = heightPalette[idx];
    b.ctx.fillRect(px, py, w, h);
  }

  // Dark oil stains along rail center/bed (smoother roughness)
  const stains = [
    { cx: 20, cy: 24, rad: 9 },
    { cx: 46, cy: 44, rad: 8 },
  ];
  for (const s of stains) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - s.cx;
        const dy = y - s.cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < s.rad && rng() < 0.78) {
          a.ctx.fillStyle = 'rgba(14, 17, 22, 0.58)';
          a.ctx.fillRect(x, y, 1, 1);
          r.ctx.fillStyle = '#8a8a8a';
          r.ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}
