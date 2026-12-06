import * as THREE from 'three';
import {
  createSeededRng,
  drawCornerBrackets,
  drawPolygonPath,
  finalizePixelTexture,
} from './textureUtils.js';

export interface Phase5StencilSet {
  sector04: THREE.CanvasTexture;
  sector09: THREE.CanvasTexture;
  quarantineBio: THREE.CanvasTexture;
  kuroganeLogo: THREE.CanvasTexture;
  vanguardLogo: THREE.CanvasTexture;
  aegisLogo: THREE.CanvasTexture;
  evacArrow: THREE.CanvasTexture;
  bulkheadWarn: THREE.CanvasTexture;
  highVoltage: THREE.CanvasTexture;
  freightYard: THREE.CanvasTexture;
}

function makeStencilCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  return { canvas, ctx };
}

function applyStencilWear(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
  rate = 0.14
): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rng() < rate) {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }
}

/**
 * 128x64 transparent noir stencil: "SEC-04" with amber accent bar.
 */
export function createStencilSector04(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a40001);

  ctx.fillStyle = 'rgba(186, 198, 210, 0.62)';
  ctx.fillRect(8, 12, 3, 40);
  ctx.fillRect(14, 12, 28, 3);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.64)';
  ctx.fillRect(14, 48, 48, 4);

  ctx.fillStyle = 'rgba(202, 212, 222, 0.72)';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('SEC-04', 18, 32);

  applyStencilWear(ctx, w, h, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent noir stencil: "SEC-09" with registration ticks.
 */
export function createStencilSector09(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a40002);

  ctx.fillStyle = 'rgba(176, 188, 202, 0.54)';
  ctx.fillRect(8, 10, 112, 2);
  ctx.fillRect(8, 52, 112, 2);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.58)';
  ctx.fillRect(8, 14, 4, 36);

  ctx.fillStyle = 'rgba(200, 210, 220, 0.72)';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SEC-09', 68, 33);

  applyStencilWear(ctx, w, h, rng, 0.15);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent noir stencil: "QUARANTINE // BIO" with muted crimson hazard bar.
 */
export function createStencilQuarantineBio(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a40003);

  ctx.fillStyle = 'rgba(239, 68, 68, 0.64)';
  ctx.fillRect(6, 12, 116, 4);
  ctx.fillRect(6, 48, 116, 4);

  // Small warning diamond left
  ctx.beginPath();
  ctx.moveTo(16, 22);
  ctx.lineTo(24, 32);
  ctx.lineTo(16, 42);
  ctx.lineTo(8, 32);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(206, 214, 224, 0.74)';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('QUARANTINE', 30, 27);
  ctx.fillStyle = 'rgba(239, 68, 68, 0.72)';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('// BIO', 30, 40);

  applyStencilWear(ctx, w, h, rng, 0.13);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 transparent noir stencil: "KUROGANE" + angular glyph in muted #38bdf8.
 */
export function createStencilKuroganeLogo(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeStencilCanvas(size, size);
  const rng = createSeededRng(0x50a40004);

  // Angular diamond/blade corporate glyph
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.68)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 16);
  ctx.lineTo(96, 46);
  ctx.lineTo(64, 76);
  ctx.lineTo(32, 46);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = 'rgba(56, 189, 248, 0.56)';
  ctx.beginPath();
  ctx.moveTo(64, 28);
  ctx.lineTo(82, 46);
  ctx.lineTo(64, 64);
  ctx.lineTo(46, 46);
  ctx.closePath();
  ctx.fill();

  // Horizontal precision slash
  ctx.fillStyle = 'rgba(196, 208, 220, 0.7)';
  ctx.fillRect(20, 45, 88, 2);

  ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('KUROGANE', 64, 98);

  ctx.fillStyle = 'rgba(162, 178, 194, 0.45)';
  ctx.fillRect(24, 110, 80, 2);

  applyStencilWear(ctx, size, size, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 transparent noir stencil: "VANGUARD" + chevron shield in muted #f97316.
 */
export function createStencilVanguardLogo(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeStencilCanvas(size, size);
  const rng = createSeededRng(0x50a40005);

  // Shield silhouette
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.68)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(36, 18);
  ctx.lineTo(92, 18);
  ctx.lineTo(92, 52);
  ctx.lineTo(64, 76);
  ctx.lineTo(36, 52);
  ctx.closePath();
  ctx.stroke();

  // Twin tactical chevrons inside shield
  ctx.fillStyle = 'rgba(249, 115, 22, 0.62)';
  for (const cy of [32, 46]) {
    ctx.beginPath();
    ctx.moveTo(46, cy);
    ctx.lineTo(64, cy + 12);
    ctx.lineTo(82, cy);
    ctx.lineTo(82, cy + 6);
    ctx.lineTo(64, cy + 18);
    ctx.lineTo(46, cy + 6);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(249, 115, 22, 0.72)';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VANGUARD', 64, 98);

  ctx.fillStyle = 'rgba(182, 194, 206, 0.48)';
  ctx.fillRect(22, 110, 84, 3);

  applyStencilWear(ctx, size, size, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 transparent noir stencil: "AEGIS" + civic hex grid in muted #eab308.
 */
export function createStencilAegisLogo(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeStencilCanvas(size, size);
  const rng = createSeededRng(0x50a40006);

  ctx.strokeStyle = 'rgba(234, 179, 8, 0.66)';
  ctx.lineWidth = 3;

  // Civic 3-hex cluster
  const hexes: [number, number][] = [
    [64, 32],
    [48, 56],
    [80, 56],
  ];
  for (const [hx, hy] of hexes) {
    drawPolygonPath(ctx, hx, hy, 15, 6);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(234, 179, 8, 0.34)';
  drawPolygonPath(ctx, 64, 32, 10, 6);
  ctx.fill();

  ctx.fillStyle = 'rgba(234, 179, 8, 0.74)';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AEGIS', 64, 98);

  ctx.fillStyle = 'rgba(182, 194, 206, 0.46)';
  ctx.fillRect(30, 111, 68, 2);

  applyStencilWear(ctx, size, size, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent noir stencil: "EVAC ->" with directional arrow.
 */
export function createStencilEvacArrow(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a40007);

  ctx.fillStyle = 'rgba(245, 158, 11, 0.66)';
  ctx.fillRect(8, 10, 112, 3);
  ctx.fillRect(8, 51, 112, 3);

  ctx.fillStyle = 'rgba(202, 212, 222, 0.74)';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('EVAC', 12, 33);

  // Crisp pixel directional arrow
  ctx.fillStyle = 'rgba(245, 158, 11, 0.74)';
  ctx.fillRect(72, 29, 26, 8);
  ctx.beginPath();
  ctx.moveTo(96, 20);
  ctx.lineTo(116, 33);
  ctx.lineTo(96, 46);
  ctx.closePath();
  ctx.fill();

  applyStencilWear(ctx, w, h, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent noir stencil: "RESTRICTED // BULKHEAD".
 */
export function createStencilBulkheadWarn(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a40008);

  ctx.fillStyle = 'rgba(239, 68, 68, 0.66)';
  ctx.fillRect(6, 10, 116, 5);
  ctx.fillRect(6, 49, 116, 3);

  ctx.fillStyle = 'rgba(239, 68, 68, 0.74)';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RESTRICTED', 64, 27);

  ctx.fillStyle = 'rgba(200, 210, 220, 0.72)';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('// BULKHEAD', 64, 41);

  applyStencilWear(ctx, w, h, rng, 0.13);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent noir stencil: "HIGH VOLTAGE" with pixel lightning glyph.
 */
export function createStencilHighVoltage(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a40009);

  drawCornerBrackets(ctx, 64, 'rgba(245, 158, 11, 0.58)', 4, 10, 2);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.58)';
  ctx.fillRect(114, 4, 10, 2);
  ctx.fillRect(122, 4, 2, 10);
  ctx.fillRect(114, 58, 10, 2);
  ctx.fillRect(122, 50, 2, 10);

  // Lightning bolt
  ctx.fillStyle = 'rgba(245, 158, 11, 0.76)';
  ctx.beginPath();
  ctx.moveTo(24, 14);
  ctx.lineTo(14, 34);
  ctx.lineTo(22, 34);
  ctx.lineTo(17, 50);
  ctx.lineTo(31, 28);
  ctx.lineTo(23, 28);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(245, 158, 11, 0.74)';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('HIGH', 38, 25);
  ctx.fillStyle = 'rgba(202, 212, 222, 0.72)';
  ctx.fillText('VOLTAGE', 38, 41);

  applyStencilWear(ctx, w, h, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent noir stencil: "RAIL-02 // FREIGHT".
 */
export function createStencilFreightYard(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = makeStencilCanvas(w, h);
  const rng = createSeededRng(0x50a4000a);

  // Rail-tie ticks along top & bottom
  ctx.fillStyle = 'rgba(170, 184, 198, 0.54)';
  ctx.fillRect(8, 12, 112, 2);
  ctx.fillRect(8, 50, 112, 2);
  for (let x = 12; x < 116; x += 12) {
    ctx.fillRect(x, 8, 3, 4);
    ctx.fillRect(x, 52, 3, 4);
  }

  ctx.fillStyle = 'rgba(202, 212, 222, 0.74)';
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RAIL-02', 64, 26);

  ctx.fillStyle = 'rgba(245, 158, 11, 0.66)';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('// FREIGHT', 64, 41);

  applyStencilWear(ctx, w, h, rng, 0.14);
  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * Creates all 10 Phase 5 noir stencils as a named dictionary.
 */
export function createPhase5StencilSet(): Phase5StencilSet {
  return {
    sector04: createStencilSector04(),
    sector09: createStencilSector09(),
    quarantineBio: createStencilQuarantineBio(),
    kuroganeLogo: createStencilKuroganeLogo(),
    vanguardLogo: createStencilVanguardLogo(),
    aegisLogo: createStencilAegisLogo(),
    evacArrow: createStencilEvacArrow(),
    bulkheadWarn: createStencilBulkheadWarn(),
    highVoltage: createStencilHighVoltage(),
    freightYard: createStencilFreightYard(),
  };
}

/**
 * Creates all 10 Phase 5 noir stencils as an ordered array.
 */
export function createPhase5Stencils(): THREE.CanvasTexture[] {
  const set = createPhase5StencilSet();
  return [
    set.sector04,
    set.sector09,
    set.quarantineBio,
    set.kuroganeLogo,
    set.vanguardLogo,
    set.aegisLogo,
    set.evacArrow,
    set.bulkheadWarn,
    set.highVoltage,
    set.freightYard,
  ];
}
