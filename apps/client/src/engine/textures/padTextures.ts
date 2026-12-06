import * as THREE from 'three';
import {
  createSeededRng,
  drawCornerBrackets,
  drawPolygonPath,
  finalizePixelTexture,
} from './textureUtils.js';

/**
 * 256x256 grounded industrial Extraction Pad deck: bolted steel grating,
 * weathered #ff9633 hazard-chevron perimeter, corner brackets, and EXT-09 stencil.
 */
export function createExtractionPadTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09e47001);
  const c = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  // Outer octagonal hazard ring clipped to octagon
  ctx.save();
  drawPolygonPath(ctx, c, c, 114, 8);
  ctx.clip();

  // Weathered #ff9633 diagonal hazard-chevron perimeter
  ctx.fillStyle = '#20262f';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(255, 150, 51, 0.78)';
  for (let i = -size; i < size * 2; i += 20) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 10, 0);
    ctx.lineTo(i + 10 - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Inner heavy steel deck grating core
  ctx.save();
  drawPolygonPath(ctx, c, c, 98, 8);
  ctx.clip();

  ctx.fillStyle = '#222933';
  ctx.fillRect(0, 0, size, size);

  // Grating slots (#141920)
  ctx.fillStyle = '#141920';
  for (let y = 32; y < size - 32; y += 8) {
    for (let x = 32; x < size - 32; x += 16) {
      ctx.fillRect(x, y, 10, 4);
    }
  }

  // Subtle dry wear specks
  for (let i = 0; i < 420; i++) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    ctx.fillStyle = rng() < 0.5 ? '#2b3340' : '#1b2029';
    ctx.fillRect(px, py, 2, 1);
  }

  // Deck cross-seams & bolt studs (#4f5c6c)
  ctx.fillStyle = '#181e26';
  ctx.fillRect(c - 1, 24, 2, size - 48);
  ctx.fillRect(24, c - 1, size - 48, 2);

  ctx.fillStyle = '#4f5c6c';
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2 + Math.PI / 8;
    const bx = Math.round(c + Math.cos(ang) * 84);
    const by = Math.round(c + Math.sin(ang) * 84);
    ctx.fillRect(bx - 2, by - 2, 4, 4);
  }
  ctx.restore();

  // Inner titanium trim border
  ctx.strokeStyle = '#636f7d';
  ctx.lineWidth = 2;
  drawPolygonPath(ctx, c, c, 98, 8);
  ctx.stroke();

  // Corner chevron brackets
  drawCornerBrackets(ctx, size, 'rgba(255, 150, 51, 0.85)', 14, 22, 4);

  // Stenciled EXT-09 marking
  ctx.fillStyle = 'rgba(210, 218, 226, 0.52)';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXT-09', c, c + 64);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x256 grounded industrial Spawn Airlock hatch deck: bolted dark steel plates
 * with muted bone-steel (#b8c4d0) perimeter stencil ring and corner ticks.
 */
export function createAirlockPadTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  ctx.save();
  drawPolygonPath(ctx, c, c, 112, 6);
  ctx.clip();

  ctx.fillStyle = '#252d37';
  ctx.fillRect(0, 0, size, size);

  // Hatch plate seams (#151a22)
  ctx.fillStyle = '#151a22';
  ctx.fillRect(c - 2, 0, 4, size);
  ctx.fillRect(0, c - 2, size, 4);
  for (let y = 36; y < size - 36; y += 36) {
    ctx.fillRect(24, y, size - 48, 2);
  }

  // Rivets (#636f7d)
  ctx.fillStyle = '#636f7d';
  for (let y = 44; y <= size - 44; y += 36) {
    for (let x = 44; x <= size - 44; x += 36) {
      ctx.fillRect(x, y, 3, 3);
    }
  }
  ctx.restore();

  // Muted bone-steel stencil ring
  ctx.strokeStyle = 'rgba(184, 196, 208, 0.55)';
  ctx.lineWidth = 4;
  drawPolygonPath(ctx, c, c, 108, 6);
  ctx.stroke();

  ctx.strokeStyle = '#636f7d';
  ctx.lineWidth = 2;
  drawPolygonPath(ctx, c, c, 86, 6);
  ctx.stroke();

  drawCornerBrackets(ctx, size, 'rgba(184, 196, 208, 0.45)', 18, 16, 3);

  ctx.fillStyle = 'rgba(184, 196, 208, 0.48)';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AL-09', c, c + 48);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x256 grounded R&D Vault deck: dark steel floor grating (#1e252e)
 * with crisp segmented Ice-Teal (#38bdf8) perimeter brackets & VLT-09 stencil.
 */
export function createVaultPadTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  ctx.save();
  drawPolygonPath(ctx, c, c, 110, 8);
  ctx.clip();

  ctx.fillStyle = '#1e252e';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#131820';
  for (let y = 28; y < size - 28; y += 10) {
    for (let x = 28; x < size - 28; x += 14) {
      ctx.fillRect(x, y, 9, 5);
    }
  }

  ctx.fillStyle = '#2d3744';
  ctx.fillRect(c - 1, 20, 2, size - 40);
  ctx.fillRect(20, c - 1, size - 40, 2);
  ctx.restore();

  // Segmented Ice-Teal technical perimeter brackets
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 4;
  ctx.setLineDash([28, 14]);
  drawPolygonPath(ctx, c, c, 108, 8);
  ctx.stroke();
  ctx.setLineDash([]);

  drawCornerBrackets(ctx, size, 'rgba(56, 189, 248, 0.78)', 16, 20, 3);

  ctx.fillStyle = 'rgba(56, 189, 248, 0.65)';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VLT-09', c, c + 58);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x256 muted concrete foundation pad decal for Phase 4.5 reserved mega-building footprints.
 */
export function createReservedPadTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0945b1d0);

  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(46, 54, 65, 0.52)';
  ctx.fillRect(6, 6, size - 12, size - 12);

  for (let i = 0; i < 480; i++) {
    const px = 8 + Math.floor(rng() * (size - 16));
    const py = 8 + Math.floor(rng() * (size - 16));
    ctx.fillStyle = rng() < 0.5 ? 'rgba(66, 77, 92, 0.35)' : 'rgba(34, 40, 49, 0.35)';
    ctx.fillRect(px, py, 2, 2);
  }

  // Dashed expansion perimeter
  ctx.strokeStyle = 'rgba(130, 145, 162, 0.48)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 8]);
  ctx.strokeRect(12, 12, size - 24, size - 24);
  ctx.setLineDash([]);

  drawCornerBrackets(ctx, size, 'rgba(210, 218, 226, 0.52)', 6, 26, 3);

  ctx.fillStyle = 'rgba(210, 218, 226, 0.36)';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SEC-09 // ARCOLOGY PAD', size * 0.5, size * 0.5);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}
