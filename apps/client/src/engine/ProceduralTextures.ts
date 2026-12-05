import * as THREE from 'three';

/**
 * Deterministic PRNG so procedural industrial textures stay identical across runs.
 */
function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizePixelTexture(
  canvas: HTMLCanvasElement,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.needsUpdate = true;
  return tex;
}

function finalizeLinearPixelTexture(
  canvas: HTMLCanvasElement,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.needsUpdate = true;
  return tex;
}

function finalizeSmoothAtmosphereTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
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
 * 128x128 brutalist poured-concrete formwork panels (#5a6676 base)
 * with recessed form seams (#3d4755), tie-rod dimples (#333c48), and dry dust grain.
 */
export function createConcreteWallTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c04c1e);

  ctx.fillStyle = '#5a6676';
  ctx.fillRect(0, 0, size, size);

  const dustPalette = ['#515d6c', '#637080'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.24) {
        ctx.fillStyle = dustPalette[Math.floor(rng() * dustPalette.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#3d4755';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  ctx.fillStyle = '#333c48';
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 32) {
      ctx.fillRect(px + 6, py + 6, 2, 2);
      ctx.fillRect(px + 24, py + 6, 2, 2);
      ctx.fillRect(px + 6, py + 24, 2, 2);
      ctx.fillRect(px + 24, py + 24, 2, 2);
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 armored concrete & weathered titanium ribs (#5c6a7a body, #9aa9b8 trim) for low cover.
 */
export function createLowCoverTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c00e52);

  ctx.fillStyle = '#5c6a7a';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.18) {
        ctx.fillStyle = r < 0.09 ? '#53606f' : '#657485';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#3f4a58';
  ctx.fillRect(0, 0, size, 2);
  ctx.fillRect(0, size - 2, size, 2);
  ctx.fillRect(15, 4, 2, size - 8);
  ctx.fillRect(47, 4, 2, size - 8);

  // Muted weathered alloy bevels & recessed hardware (#566372)
  ctx.fillStyle = '#566372';
  ctx.fillRect(0, 2, size, 2);
  ctx.fillRect(0, size - 4, size, 2);
  for (let x = 6; x < size; x += 16) {
    ctx.fillRect(x, 6, 2, 2);
    ctx.fillRect(x, size - 8, 2, 2);
  }

  ctx.fillStyle = '#8b99a8';
  ctx.fillRect(24, 28, 4, 1);
  ctx.fillRect(30, 28, 2, 1);
  ctx.fillRect(34, 28, 6, 1);

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

function drawPolygonPath(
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

function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  size: number,
  color: string,
  margin: number,
  arm: number,
  thickness: number
): void {
  ctx.fillStyle = color;
  // Top-left
  ctx.fillRect(margin, margin, arm, thickness);
  ctx.fillRect(margin, margin, thickness, arm);
  // Top-right
  ctx.fillRect(size - margin - arm, margin, arm, thickness);
  ctx.fillRect(size - margin - thickness, margin, thickness, arm);
  // Bottom-left
  ctx.fillRect(margin, size - margin - thickness, arm, thickness);
  ctx.fillRect(margin, size - margin - arm, thickness, arm);
  // Bottom-right
  ctx.fillRect(size - margin - arm, size - margin - thickness, arm, thickness);
  ctx.fillRect(size - margin - thickness, size - margin - arm, thickness, arm);
}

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
 * 128x128 NearestFilter bump map aligned to createConcreteWallTexture().
 */
export function createConcreteWallBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c04c1e);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  const dustHeights = ['#747474', '#8c8c8c'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.24) {
        ctx.fillStyle = dustHeights[Math.floor(rng() * dustHeights.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#202020';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  ctx.fillStyle = '#141414';
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 32) {
      ctx.fillRect(px + 6, py + 6, 2, 2);
      ctx.fillRect(px + 24, py + 6, 2, 2);
      ctx.fillRect(px + 6, py + 24, 2, 2);
      ctx.fillRect(px + 24, py + 24, 2, 2);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter dry matte roughness map aligned to createConcreteWallTexture().
 */
export function createConcreteWallRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c04c1f);

  ctx.fillStyle = '#e2e2e2';
  ctx.fillRect(0, 0, size, size);

  const matteTones = ['#d4d4d4', '#dedede', '#eeeeee'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.28) {
        ctx.fillStyle = matteTones[Math.floor(rng() * matteTones.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#f8f8f8';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bump map aligned to createLowCoverTexture().
 */
export function createLowCoverBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c00e52);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.18) {
        ctx.fillStyle = r < 0.09 ? '#747474' : '#8a8a8a';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Recessed armored grooves
  ctx.fillStyle = '#1c1c1c';
  ctx.fillRect(0, 0, size, 2);
  ctx.fillRect(0, size - 2, size, 2);
  ctx.fillRect(15, 4, 2, size - 8);
  ctx.fillRect(47, 4, 2, size - 8);

  // Raised titanium bevels & rivets
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 2, size, 2);
  ctx.fillRect(0, size - 4, size, 2);
  for (let x = 6; x < size; x += 16) {
    ctx.fillRect(x, 6, 2, 2);
    ctx.fillRect(x, size - 8, 2, 2);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter roughness map distinguishing matte concrete body from titanium bevels/rivets.
 */
export function createLowCoverRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, size, size);

  // Recessed grooves stay high-roughness
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, size, 2);
  ctx.fillRect(0, size - 2, size, 2);
  ctx.fillRect(15, 4, 2, size - 8);
  ctx.fillRect(47, 4, 2, size - 8);

  // Weathered titanium bevels & rivets catch subtle grazing specular light
  ctx.fillStyle = '#8c8c8c';
  ctx.fillRect(0, 2, size, 2);
  ctx.fillRect(0, size - 4, size, 2);
  for (let x = 6; x < size; x += 16) {
    ctx.fillRect(x, 6, 2, 2);
    ctx.fillRect(x, size - 8, 2, 2);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 soft overlapping radial dry-dust wisp texture fading strictly to 0 at edges.
 */
export function createDustWispTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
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

  // Guarantee strict zero alpha along perimeter
  ctx.clearRect(0, 0, size, 2);
  ctx.clearRect(0, size - 2, size, 2);
  ctx.clearRect(0, 0, 2, size);
  ctx.clearRect(size - 2, 0, 2, size);

  return finalizeSmoothAtmosphereTexture(canvas);
}

/**
 * 64x64 NearestFilter corrugated freight-container steel ribs (#4e5a68 base, #323b46 grooves, #6a7888 crests).
 */
export function createCorrugatedMetalTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09c04411);

  ctx.fillStyle = '#4e5a68';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = '#323b46';
    ctx.fillRect(x, 4, 1, size - 8);
    ctx.fillStyle = '#6a7888';
    ctx.fillRect(x + 2, 4, 1, size - 8);
  }

  // Horizontal steel framing bands
  ctx.fillStyle = '#3c4653';
  ctx.fillRect(0, 0, size, 4);
  ctx.fillRect(0, size - 4, size, 4);

  for (let i = 0; i < 160; i++) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    ctx.fillStyle = rng() < 0.5 ? '#434f5d' : '#5e6c7c';
    ctx.fillRect(px, py, 1, 1);
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bump map aligned to createCorrugatedMetalTexture().
 */
export function createCorrugatedMetalBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = '#242424';
    ctx.fillRect(x, 4, 1, size - 8);
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(x + 2, 4, 1, size - 8);
  }

  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, size, 4);
  ctx.fillRect(0, size - 4, size, 4);

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter roughness map aligned to createCorrugatedMetalTexture().
 */
export function createCorrugatedMetalRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = '#efefef';
    ctx.fillRect(x, 4, 1, size - 8);
    ctx.fillStyle = '#9a9a9a';
    ctx.fillRect(x + 2, 4, 1, size - 8);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter armored industrial server/louver cabinet (#3b4554 chassis, #1c222b vents, #7b8a99 frame).
 */
export function createServerRackTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3b4554';
  ctx.fillRect(0, 0, size, size);

  // Muted weathered alloy perimeter frame & center mullion
  ctx.fillStyle = '#525e6c';
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, size - 3, size, 3);
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(size - 3, 0, 3, size);
  ctx.fillRect(31, 3, 2, size - 6);

  // Louvered intake slots
  ctx.fillStyle = '#1c222b';
  for (let y = 7; y < size - 7; y += 5) {
    ctx.fillRect(6, y, 22, 3);
    ctx.fillRect(36, y, 22, 3);
  }

  // Subtle non-blooming diagnostic LED pixels (#38bdf8 / #ff9633)
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(7, 8, 2, 1);
  ctx.fillRect(7, 18, 2, 1);
  ctx.fillStyle = '#ff9633';
  ctx.fillRect(37, 13, 2, 1);

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bump map aligned to createServerRackTexture().
 */
export function createServerRackBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#d0d0d0';
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, size - 3, size, 3);
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(size - 3, 0, 3, size);
  ctx.fillRect(31, 3, 2, size - 6);

  ctx.fillStyle = '#161616';
  for (let y = 7; y < size - 7; y += 5) {
    ctx.fillRect(6, y, 22, 3);
    ctx.fillRect(36, y, 22, 3);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter roughness map aligned to createServerRackTexture().
 */
export function createServerRackRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, size - 3, size, 3);
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(size - 3, 0, 3, size);

  ctx.fillStyle = '#f0f0f0';
  for (let y = 7; y < size - 7; y += 5) {
    ctx.fillRect(6, y, 22, 3);
    ctx.fillRect(36, y, 22, 3);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter dark brutalist tar/gravel roof slab (#3b4450) for recessed rooftops.
 */
export function createRoofDeckTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09400f09);

  ctx.fillStyle = '#3b4450';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.35) {
        ctx.fillStyle = r < 0.17 ? '#323a45' : '#444e5c';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#29303a';
  for (let i = 0; i < size; i += 16) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bump map aligned to createRoofDeckTexture().
 */
export function createRoofDeckBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09400f09);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.35) {
        ctx.fillStyle = r < 0.17 ? '#6c6c6c' : '#949494';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#383838';
  for (let i = 0; i < size; i += 16) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter roughness map aligned to createRoofDeckTexture().
 */
export function createRoofDeckRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09400f0a);

  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.3) {
        ctx.fillStyle = rng() < 0.5 ? '#dedede' : '#f2f2f2';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x64 transparent bone-steel (#b8c4d0) industrial "SEC-09" asymmetric stencil decal
 * (no cartoonish picture-frame box).
 */
export function createWallStencil09Texture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0957e001);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(184, 196, 208, 0.58)';
  ctx.fillRect(8, 12, 3, 40);
  ctx.fillRect(14, 12, 24, 3);
  ctx.fillStyle = 'rgba(255, 150, 51, 0.56)';
  ctx.fillRect(14, 48, 42, 4);

  ctx.fillStyle = 'rgba(196, 206, 218, 0.64)';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('SEC-09', 16, 32);

  for (let y = 8; y < 56; y++) {
    for (let x = 6; x < 120; x++) {
      if (rng() < 0.16) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent industrial "BLDG A-04" wing plate stencil decal.
 */
export function createWallStencilBldgA04Texture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0957e002);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(42, 50, 60, 0.62)';
  ctx.fillRect(6, 12, 114, 38);
  ctx.fillStyle = 'rgba(154, 169, 184, 0.52)';
  ctx.fillRect(6, 12, 114, 2);
  ctx.fillRect(6, 48, 114, 2);

  ctx.fillStyle = 'rgba(202, 212, 222, 0.66)';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('BLDG A-04', 14, 28);

  ctx.fillStyle = 'rgba(154, 169, 184, 0.45)';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('LOGISTICS // BAY', 14, 41);

  for (let y = 10; y < 52; y++) {
    for (let x = 6; x < 122; x++) {
      if (rng() < 0.14) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent desaturated technical "R&D // 04" stencil decal.
 */
export function createWallStencilRd04Texture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0957e003);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(56, 189, 248, 0.48)';
  ctx.fillRect(10, 14, 4, 34);
  ctx.fillRect(10, 14, 18, 2);

  ctx.fillStyle = 'rgba(186, 198, 210, 0.64)';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('R&D // 04', 20, 31);

  ctx.fillStyle = 'rgba(130, 145, 162, 0.45)';
  ctx.fillRect(20, 44, 68, 2);

  for (let y = 12; y < 52; y++) {
    for (let x = 8; x < 122; x++) {
      if (rng() < 0.16) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x64 transparent industrial utility service door & recessed louver bay decal
 * with subtle weathered hazard chevron footer.
 */
export function createWallStencilUtilityBayTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0957e004);

  ctx.clearRect(0, 0, w, h);

  // Recessed armored service hatch & twin intake louver slots
  ctx.fillStyle = 'rgba(20, 25, 32, 0.85)';
  ctx.fillRect(10, 8, 46, 48);
  ctx.fillRect(64, 10, 52, 34);

  ctx.strokeStyle = 'rgba(92, 106, 122, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 8, 46, 48);
  ctx.strokeRect(64, 10, 52, 34);

  // Door handle & seam
  ctx.fillStyle = 'rgba(99, 112, 128, 0.8)';
  ctx.fillRect(46, 30, 3, 7);

  // Louver slats
  ctx.fillStyle = 'rgba(54, 64, 78, 0.85)';
  for (let y = 15; y < 40; y += 5) {
    ctx.fillRect(69, y, 42, 2);
  }

  // Subtle weathered hazard chevron footer below vents
  ctx.fillStyle = 'rgba(201, 125, 50, 0.56)';
  for (let x = 66; x < 112; x += 10) {
    ctx.fillRect(x, 48, 5, 5);
  }

  for (let y = 8; y < 56; y++) {
    for (let x = 10; x < 116; x++) {
      if (rng() < 0.08) ctx.clearRect(x, y, 1, 1);
    }
  }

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

/**
 * 128x128 NearestFilter dark gunmetal bolted armor plates (#303946 base)
 * for brutalist monoliths and steel towers.
 */
export function createDarkSteelCladdingTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09d4257e);

  ctx.fillStyle = '#303946';
  ctx.fillRect(0, 0, size, size);

  // Brushed gunmetal grain
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.28) {
        ctx.fillStyle = r < 0.14 ? '#2b333f' : '#36404e';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Armor plate seams (32x32 grid)
  ctx.fillStyle = '#232a34';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  // Subtle beveled top/left highlights & corner rivets
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 32) {
      ctx.fillStyle = '#404c5d';
      ctx.fillRect(px + 1, py + 1, 30, 1);
      ctx.fillRect(px + 1, py + 1, 1, 30);

      for (const [rx, ry] of [
        [4, 4],
        [26, 4],
        [4, 26],
        [26, 26],
      ]) {
        ctx.fillStyle = '#404c5d';
        ctx.fillRect(px + rx, py + ry, 2, 2);
        ctx.fillStyle = '#1d232b';
        ctx.fillRect(px + rx + 1, py + ry + 1, 1, 1);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to createDarkSteelCladdingTexture().
 */
export function createDarkSteelCladdingBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09d4257f);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        ctx.fillStyle = rng() < 0.5 ? '#787878' : '#888888';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#383838';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  ctx.fillStyle = '#c4c4c4';
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 32) {
      ctx.fillRect(px + 4, py + 4, 2, 2);
      ctx.fillRect(px + 26, py + 4, 2, 2);
      ctx.fillRect(px + 4, py + 26, 2, 2);
      ctx.fillRect(px + 26, py + 26, 2, 2);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear roughness map (~0.68 avg) for dark gunmetal armor plates.
 */
export function createDarkSteelCladdingRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09d42580);

  ctx.fillStyle = '#aeaeae';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.25) {
        ctx.fillStyle = rng() < 0.5 ? '#a2a2a2' : '#bcbcbc';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#d4d4d4';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter pale weathered precast bone-concrete (#7b8590 base)
 * with vertical fluted grooves and aggregate speckle.
 */
export function createPrecastBoneConcreteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09b04e10);

  ctx.fillStyle = '#7b8590';
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical precast fluting
  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = '#656f7b';
    ctx.fillRect(x, 0, 1, size);
    ctx.fillStyle = '#8a949f';
    ctx.fillRect(x + 1, 0, 1, size);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.26) {
        ctx.fillStyle = r < 0.13 ? '#6f7984' : '#8a949f';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Horizontal precast panel joints
  ctx.fillStyle = '#58626e';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(0, y, size, 2);
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to createPrecastBoneConcreteTexture().
 */
export function createPrecastBoneConcreteBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09b04e11);

  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = '#565656';
    ctx.fillRect(x, 0, 1, size);
    ctx.fillStyle = '#9a9a9a';
    ctx.fillRect(x + 1, 0, 1, size);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        ctx.fillStyle = rng() < 0.5 ? '#7c7c7c' : '#949494';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#363636';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(0, y, size, 2);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter matte roughness map (~0.90 avg) for precast bone-concrete.
 */
export function createPrecastBoneConcreteRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09b04e12);

  ctx.fillStyle = '#e4e4e4';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.22) {
        ctx.fillStyle = rng() < 0.5 ? '#dcdcdc' : '#efefef';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter cold desaturated ribbed dark gunmetal cladding (#333c48 base)
 * with recessed dark vent/window bays (#181d25) — strict 90% dry monochrome.
 */
export function createWeatheredRustAlloyTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x095157a0);

  ctx.fillStyle = '#333c48';
  ctx.fillRect(0, 0, size, size);

  // Vertical ribbed gunmetal cladding
  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = '#242b35';
    ctx.fillRect(x, 0, 1, size);
    ctx.fillStyle = '#444f5e';
    ctx.fillRect(x + 2, 0, 1, size);
  }

  // Subtle dry concrete/soot dust speckle (cold slate monochrome)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.18) {
        ctx.fillStyle = r < 0.09 ? '#29303b' : '#3d4756';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Horizontal steel strapping bands + recessed dark vent/window bays
  for (const by of [0, 64]) {
    ctx.fillStyle = '#4a5564';
    ctx.fillRect(0, by, size, 4);
    ctx.fillStyle = '#232a34';
    for (let x = 4; x < size; x += 12) {
      ctx.fillRect(x, by + 1, 2, 2);
    }

    // Recessed dark vent/window bays
    for (const vx of [12, 76]) {
      ctx.fillStyle = '#181d25';
      ctx.fillRect(vx, by + 14, 40, 22);
      ctx.fillStyle = '#485463';
      ctx.fillRect(vx, by + 14, 40, 2);
      ctx.fillStyle = '#252c36';
      for (let sy = by + 19; sy < by + 34; sy += 4) {
        ctx.fillRect(vx + 3, sy, 34, 2);
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to ribbed gunmetal cladding.
 */
export function createWeatheredRustAlloyBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = '#484848';
    ctx.fillRect(x, 0, 1, size);
    ctx.fillStyle = '#acacac';
    ctx.fillRect(x + 2, 0, 1, size);
  }

  for (const by of [0, 64]) {
    ctx.fillStyle = '#c4c4c4';
    ctx.fillRect(0, by, size, 4);
    for (const vx of [12, 76]) {
      ctx.fillStyle = '#202020';
      ctx.fillRect(vx, by + 14, 40, 22);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter roughness map for ribbed dark gunmetal cladding.
 */
export function createWeatheredRustAlloyRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x095157a1);

  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        ctx.fillStyle = rng() < 0.5 ? '#b6b6b6' : '#d2d2d2';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (const by of [0, 64]) {
    ctx.fillStyle = '#9a9a9a';
    ctx.fillRect(0, by, size, 4);
    for (const vx of [12, 76]) {
      ctx.fillStyle = '#ececec';
      ctx.fillRect(vx, by + 14, 40, 22);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter armored industrial backup generator texture (#4a525c steel casing,
 * #1e242c radiator louvers, #38404a service hatches, #c87e34 hazard stripe).
 */
export function createGeneratorTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x096e4e70);

  ctx.fillStyle = '#4a525c';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.16) {
        ctx.fillStyle = rng() < 0.5 ? '#434b54' : '#535c67';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Service doors & recessed borders
  ctx.fillStyle = '#38404a';
  ctx.fillRect(3, 4, 26, size - 14);
  ctx.fillRect(33, 4, 28, size - 14);
  ctx.strokeStyle = '#262c34';
  ctx.lineWidth = 1;
  ctx.strokeRect(3.5, 4.5, 25, size - 15);
  ctx.strokeRect(33.5, 4.5, 27, size - 15);

  // Horizontal radiator louver slats on upper half
  ctx.fillStyle = '#1e242c';
  for (let y = 8; y < 30; y += 4) {
    ctx.fillRect(6, y, 20, 2);
    ctx.fillRect(37, y, 20, 2);
  }

  // Recessed latch handles
  ctx.fillStyle = '#7e8b99';
  ctx.fillRect(24, 34, 2, 6);
  ctx.fillRect(36, 34, 2, 6);

  // Bottom #c87e34 weathered sodium caution band
  ctx.fillStyle = '#c87e34';
  ctx.fillRect(0, size - 7, size, 4);
  ctx.fillStyle = '#232830';
  for (let x = 2; x < size; x += 8) {
    ctx.fillRect(x, size - 7, 3, 4);
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear bump map aligned to createGeneratorTexture().
 */
export function createGeneratorBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#303030';
  for (let y = 8; y < 30; y += 4) {
    ctx.fillRect(6, y, 20, 2);
    ctx.fillRect(37, y, 20, 2);
  }

  ctx.strokeStyle = '#404040';
  ctx.lineWidth = 1;
  ctx.strokeRect(3.5, 4.5, 25, size - 15);
  ctx.strokeRect(33.5, 4.5, 27, size - 15);

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear roughness map aligned to createGeneratorTexture().
 */
export function createGeneratorRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#b4b4b4';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#ececec';
  for (let y = 8; y < 30; y += 4) {
    ctx.fillRect(6, y, 20, 2);
    ctx.fillRect(37, y, 20, 2);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter stacked polymer-cement industrial ballast/sandbags (#50565c base)
 * with woven seams and dry grit speckling for sandbag_wall_low.
 */
export function createBallastBagTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09ba11a5);

  ctx.fillStyle = '#50565c';
  ctx.fillRect(0, 0, size, size);

  // Woven burlap/polymer weave grain
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.32) {
        ctx.fillStyle = r < 0.16 ? '#454a50' : '#5e656c';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Stacked bag courses (staggered brick-like joints)
  const rowH = 16;
  for (let ry = 0; ry < size; ry += rowH) {
    ctx.fillStyle = '#2d3238';
    ctx.fillRect(0, ry, size, 2);
    ctx.fillStyle = '#6a727a';
    ctx.fillRect(0, ry + 2, size, 1);

    const stagger = ((ry / rowH) % 2) * 16;
    for (let rx = stagger; rx < size; rx += 32) {
      ctx.fillStyle = '#2d3238';
      ctx.fillRect(rx, ry, 2, rowH);
      // Stitched end seam
      ctx.fillStyle = '#3a4047';
      ctx.fillRect(rx + 4, ry + 5, 2, 6);
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear bump map aligned to createBallastBagTexture().
 */
export function createBallastBagBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09ba11a6);

  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.25) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#a2a2a2' : '#7e7e7e';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const rowH = 16;
  for (let ry = 0; ry < size; ry += rowH) {
    ctx.fillStyle = '#282828';
    ctx.fillRect(0, ry, size, 2);
    const stagger = ((ry / rowH) % 2) * 16;
    for (let rx = stagger; rx < size; rx += 32) {
      ctx.fillStyle = '#282828';
      ctx.fillRect(rx, ry, 2, rowH);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter matte roughness map (~0.92 avg) for ballast sandbags.
 */
export function createBallastBagRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09ba11a7);

  ctx.fillStyle = '#ebebeb';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.22) {
        ctx.fillStyle = rng() < 0.5 ? '#dedede' : '#f4f4f4';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter dark-steel anti-vehicle roadblock armor (#353d47)
 * with weathered #c97d32 diagonal hazard chevrons along the face.
 */
export function createRoadblockTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0940ad11);

  ctx.fillStyle = '#353d47';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        ctx.fillStyle = rng() < 0.5 ? '#2d343d' : '#404a56';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Diagonal hazard stripe band across upper half
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 10, size, 18);
  ctx.clip();
  ctx.fillStyle = '#20262e';
  ctx.fillRect(0, 10, size, 18);
  ctx.fillStyle = '#c97d32';
  for (let i = -32; i < size + 32; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 10);
    ctx.lineTo(i + 7, 10);
    ctx.lineTo(i - 3, 28);
    ctx.lineTo(i - 10, 28);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Heavy plate border & rivets
  ctx.strokeStyle = '#1e242c';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.fillStyle = '#627080';
  for (const [rx, ry] of [
    [6, 6],
    [size - 8, 6],
    [6, size - 8],
    [size - 8, size - 8],
  ]) {
    ctx.fillRect(rx, ry, 2, 2);
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear bump map aligned to createRoadblockTexture().
 */
export function createRoadblockBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.fillStyle = '#5c5c5c';
  ctx.fillRect(0, 10, size, 1);
  ctx.fillRect(0, 28, size, 1);

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear roughness map (~0.72 avg) for roadblock wedge armor.
 */
export function createRoadblockRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#b8b8b8';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 10, size, 18);

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bolted industrial vehicle armor paneling (#3b4552 base)
 * for armored_sedan, corp_van, and cargo_truck chassis panels.
 */
export function createVehicleArmorTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x097e41c1);

  ctx.fillStyle = '#3b4552';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.18) {
        ctx.fillStyle = rng() < 0.5 ? '#343d48' : '#434f5e';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Armor panel seams & hood louvre vents
  ctx.fillStyle = '#242b34';
  ctx.fillRect(0, 24, size, 2);
  ctx.fillRect(31, 0, 2, size);
  ctx.fillStyle = '#526070';
  ctx.fillRect(0, 26, size, 1);

  ctx.fillStyle = '#1f252d';
  for (let y = 6; y < 20; y += 4) {
    ctx.fillRect(8, y, 16, 2);
  }
  ctx.fillStyle = '#6c7c8e';
  ctx.fillRect(26, 32, 3, 2);
  ctx.fillRect(35, 32, 3, 2);

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear bump map aligned to createVehicleArmorTexture().
 */
export function createVehicleArmorBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#343434';
  ctx.fillRect(0, 24, size, 2);
  ctx.fillRect(31, 0, 2, size);
  for (let y = 6; y < 20; y += 4) {
    ctx.fillRect(8, y, 16, 2);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter linear roughness map (~0.66 avg) for armored vehicle bodies.
 */
export function createVehicleArmorRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#d0d0d0';
  ctx.fillRect(0, 24, size, 2);
  ctx.fillRect(31, 0, 2, size);

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter mid-dark weathered structural alloy (#4c5866–#637080)
 * with brushed grain, panel seams, and corner rivets.
 */
export function createWeatheredAlloyTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a110e1);

  ctx.fillStyle = '#556272';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.28) {
        ctx.fillStyle = r < 0.14 ? '#4c5866' : '#637080';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#36404d';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  ctx.fillStyle = '#687687';
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 32) {
      ctx.fillRect(px + 1, py + 1, 29, 1);
      ctx.fillStyle = '#313a46';
      ctx.fillRect(px + 4, py + 4, 2, 2);
      ctx.fillRect(px + 26, py + 4, 2, 2);
      ctx.fillRect(px + 4, py + 26, 2, 2);
      ctx.fillRect(px + 26, py + 26, 2, 2);
      ctx.fillStyle = '#687687';
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bump map aligned to createWeatheredAlloyTexture().
 */
export function createWeatheredAlloyBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a110e2);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.22) {
        ctx.fillStyle = rng() < 0.5 ? '#767676' : '#8a8a8a';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#2e2e2e';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  ctx.fillStyle = '#bdbdbd';
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 32) {
      ctx.fillRect(px + 4, py + 4, 2, 2);
      ctx.fillRect(px + 26, py + 4, 2, 2);
      ctx.fillRect(px + 4, py + 26, 2, 2);
      ctx.fillRect(px + 26, py + 26, 2, 2);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter roughness map aligned to createWeatheredAlloyTexture().
 */
export function createWeatheredAlloyRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a110e3);

  ctx.fillStyle = '#a4a4a4';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.24) {
        ctx.fillStyle = rng() < 0.5 ? '#969696' : '#b4b4b4';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#d8d8d8';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter machined dark industrial steel pipe/ducting (#45505e base)
 * with welded flange bands & seam rings.
 */
export function createIndustrialPipeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09919e01);

  ctx.fillStyle = '#45505e';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.24) {
        ctx.fillStyle = r < 0.12 ? '#3d4754' : '#4e5b6b';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (const fy of [0, 30]) {
    ctx.fillStyle = '#2d3540';
    ctx.fillRect(0, fy, size, 1);
    ctx.fillStyle = '#5c6978';
    ctx.fillRect(0, fy + 1, size, 3);
    ctx.fillStyle = '#2d3540';
    ctx.fillRect(0, fy + 4, size, 1);
    for (let x = 4; x < size; x += 12) {
      ctx.fillRect(x, fy + 2, 2, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter bump map aligned to createIndustrialPipeTexture().
 */
export function createIndustrialPipeBumpMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (const fy of [0, 30]) {
    ctx.fillStyle = '#2c2c2c';
    ctx.fillRect(0, fy, size, 1);
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(0, fy + 1, size, 3);
    ctx.fillStyle = '#2c2c2c';
    ctx.fillRect(0, fy + 4, size, 1);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 64x64 NearestFilter roughness map aligned to createIndustrialPipeTexture().
 */
export function createIndustrialPipeRoughnessMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#9e9e9e';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, size, 5);
  ctx.fillRect(0, 30, size, 5);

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

// ============================================================================
// PHASE 5: Dark Brutalist Surfaces, Combat/Grime Decals, Big 3,
// External Arms Exporters & Quarantine/Evacuation Signage
// Strictly NearestFilter, mipmaps disabled, crisp at 0.65x render scale.
// Preview artbook: apps/client/public/assets/phase5-texture-preview.html
// ============================================================================

function quantizeStencilAlpha(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  threshold = 96,
  maxAlpha = 235
): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) {
    d[i] = d[i] >= threshold ? Math.min(d[i], maxAlpha) : 0;
  }
  ctx.putImageData(img, 0, 0);
}

function drawKombinatLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.fillStyle = '#c8c2b0';
  ctx.fillRect(cx - 20 * s, cy - 22 * s, 40 * s, 8 * s);
  ctx.fillRect(cx - 20 * s, cy + 14 * s, 40 * s, 8 * s);
  ctx.fillRect(cx - 20 * s, cy - 14 * s, 10 * s, 28 * s);
  ctx.fillStyle = '#a85a32';
  ctx.beginPath();
  ctx.moveTo(cx - 6 * s, cy);
  ctx.lineTo(cx + 12 * s, cy - 12 * s);
  ctx.lineTo(cx + 20 * s, cy - 12 * s);
  ctx.lineTo(cx + 4 * s, cy);
  ctx.lineTo(cx + 20 * s, cy + 12 * s);
  ctx.lineTo(cx + 12 * s, cy + 12 * s);
  ctx.closePath();
  ctx.fill();
}

function drawHeliosLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.fillStyle = '#e5b94c';
  ctx.fillRect(cx - 18 * s, cy - 24 * s, 6 * s, 48 * s);
  ctx.fillRect(cx + 12 * s, cy - 24 * s, 6 * s, 48 * s);
  ctx.fillRect(cx - 10 * s, cy - 16 * s, 20 * s, 5 * s);
  ctx.fillRect(cx - 10 * s, cy + 11 * s, 20 * s, 5 * s);
  ctx.fillStyle = '#e6edf5';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 8 * s);
  ctx.lineTo(cx + 8 * s, cy);
  ctx.lineTo(cx, cy + 8 * s);
  ctx.lineTo(cx - 8 * s, cy);
  ctx.closePath();
  ctx.fill();
}

function drawTianheLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.strokeStyle = '#2dd4a4';
  ctx.lineWidth = Math.max(2, Math.round(3 * s));
  ctx.strokeRect(cx - 16 * s, cy - 16 * s, 32 * s, 32 * s);
  ctx.fillStyle = '#2dd4a4';
  ctx.fillRect(cx - 1.5 * s, cy - 26 * s, 3 * s, 10 * s);
  ctx.fillRect(cx - 1.5 * s, cy + 16 * s, 3 * s, 10 * s);
  ctx.fillRect(cx - 26 * s, cy - 1.5 * s, 10 * s, 3 * s);
  ctx.fillRect(cx + 16 * s, cy - 1.5 * s, 10 * s, 3 * s);
  ctx.fillRect(cx - 4 * s, cy - 4 * s, 8 * s, 8 * s);
}

/**
 * 128x128 NearestFilter tile-seamless weathered brutalist concrete (#4a535f base)
 * with staggered formwork seams, tie-rod rain runoff, and hairline spall cracks.
 */
export function createWeatheredConcreteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05b407a1);

  ctx.fillStyle = '#4a535f';
  ctx.fillRect(0, 0, size, size);

  const aggregate = ['#424a55', '#525c69', '#3c444f', '#5c6673'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.36) {
        ctx.fillStyle = aggregate[Math.floor(rng() * aggregate.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = '#282f39';
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = '#596370';
    ctx.fillRect(0, (y + 2) % size, size, 1);

    for (let x = 0; x < size; x += 2) {
      if (rng() < 0.35) {
        const len = 4 + Math.floor(rng() * 14);
        ctx.fillStyle = rng() < 0.5 ? 'rgba(32, 38, 46, 0.32)' : 'rgba(42, 48, 56, 0.24)';
        ctx.fillRect(x, (y + 2) % size, 2, Math.min(len, 28));
      }
    }

    const offset = ((y / 32) % 2) * 32;
    for (let vx = offset; vx < size; vx += 64) {
      ctx.fillStyle = '#282f39';
      ctx.fillRect(vx, y, 2, 32);
    }

    for (let tx = offset + 12; tx < size; tx += 32) {
      const px = tx % size;
      const py = y + 15;
      ctx.fillStyle = '#20262f';
      ctx.fillRect(px, py, 2, 2);
      ctx.fillStyle = 'rgba(26, 31, 38, 0.38)';
      ctx.fillRect(px, py + 2, 2, 7 + Math.floor(rng() * 6));
    }
  }

  const cracks: Array<[number, number, number, number]> = [
    [18, 6, 14, 1],
    [82, 40, 18, -1],
    [46, 102, 16, 1],
  ];
  for (const [sx, sy, steps, dir] of cracks) {
    let cx = sx;
    let cy = sy;
    for (let i = 0; i < steps; i++) {
      ctx.fillStyle = '#242a33';
      ctx.fillRect(cx & 127, cy & 127, 1, 1);
      ctx.fillStyle = '#636e7b';
      ctx.fillRect((cx + 1) & 127, cy & 127, 1, 1);
      cy += 1;
      if (rng() < 0.45) cx += dir;
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to createWeatheredConcreteTexture().
 */
export function createWeatheredConcreteBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05b407a2);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.32) {
        ctx.fillStyle = rng() < 0.5 ? '#707070' : '#909090';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = '#1c1c1c';
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = '#9e9e9e';
    ctx.fillRect(0, (y + 2) % size, size, 1);
    const offset = ((y / 32) % 2) * 32;
    for (let vx = offset; vx < size; vx += 64) {
      ctx.fillStyle = '#1c1c1c';
      ctx.fillRect(vx, y, 2, 32);
    }
    for (let tx = offset + 12; tx < size; tx += 32) {
      ctx.fillStyle = '#101010';
      ctx.fillRect(tx % size, y + 15, 2, 2);
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter matte roughness map aligned to createWeatheredConcreteTexture().
 */
export function createWeatheredConcreteRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05b407a3);

  ctx.fillStyle = '#e4e4e4';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.28) {
        ctx.fillStyle = rng() < 0.5 ? '#d8d8d8' : '#f0f0f0';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = '#f8f8f8';
    ctx.fillRect(0, y, size, 2);
    for (let x = 0; x < size; x += 2) {
      if (rng() < 0.35) {
        ctx.fillStyle = '#c8c8c8';
        ctx.fillRect(x, (y + 2) % size, 2, 6 + Math.floor(rng() * 10));
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter tile-seamless rusted corrugated steel (8px rib pitch for 0.65x clarity)
 * with localized iron-oxide corrosion along lap seams and troughs.
 */
export function createRustedCorrugatedSteelTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x054057e1);

  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = '#222933';
    ctx.fillRect(x, 0, 2, size);
    ctx.fillStyle = '#2f3844';
    ctx.fillRect(x + 2, 0, 1, size);
    ctx.fillStyle = '#4f5b69';
    ctx.fillRect(x + 3, 0, 2, size);
    ctx.fillStyle = '#5d6a79';
    ctx.fillRect(x + 5, 0, 1, size);
    ctx.fillStyle = '#37414e';
    ctx.fillRect(x + 6, 0, 2, size);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.14) {
        ctx.fillStyle = rng() < 0.5 ? 'rgba(20, 25, 32, 0.25)' : 'rgba(110, 124, 140, 0.16)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (const sy of [0, 64]) {
    ctx.fillStyle = '#191e26';
    ctx.fillRect(0, sy, size, 2);
    ctx.fillStyle = '#667382';
    for (let rx = 4; rx < size; rx += 16) {
      ctx.fillRect(rx, sy + 3, 2, 2);
    }
  }

  const rustPalette = ['#47281d', '#6b3b28', '#8a4a2c'];
  const rustSeeds: Array<[number, number, number, number]> = [
    [12, 4, 22, 18],
    [76, 6, 26, 16],
    [36, 66, 28, 22],
    [104, 68, 20, 24],
    [60, 44, 14, 16],
  ];
  for (const [cx, cy, rw, rh] of rustSeeds) {
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        const nx = (dx - rw * 0.5) / (rw * 0.5);
        const ny = (dy - rh * 0.35) / (rh * 0.65);
        const dist = nx * nx + ny * ny;
        if (dist < 1.0 && rng() < (1.0 - dist) * 0.78) {
          const px = (cx + dx) & 127;
          const py = (cy + dy) & 127;
          ctx.fillStyle = px % 8 < 2 ? '#47281d' : rustPalette[Math.floor(rng() * rustPalette.length)];
          ctx.fillRect(px, py, 1, 1);
        }
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to createRustedCorrugatedSteelTexture().
 */
export function createRustedCorrugatedSteelBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x054057e2);

  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = '#242424';
    ctx.fillRect(x, 0, 2, size);
    ctx.fillStyle = '#686868';
    ctx.fillRect(x + 2, 0, 1, size);
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(x + 3, 0, 2, size);
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(x + 5, 0, 1, size);
    ctx.fillStyle = '#787878';
    ctx.fillRect(x + 6, 0, 2, size);
  }

  for (const sy of [0, 64]) {
    ctx.fillStyle = '#181818';
    ctx.fillRect(0, sy, size, 2);
    ctx.fillStyle = '#f0f0f0';
    for (let rx = 4; rx < size; rx += 16) {
      ctx.fillRect(rx, sy + 3, 2, 2);
    }
  }

  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = rng() < 0.5 ? '#505050' : '#a0a0a0';
    ctx.fillRect(Math.floor(rng() * size), Math.floor(rng() * size), 1, 1);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter roughness map aligned to createRustedCorrugatedSteelTexture().
 */
export function createRustedCorrugatedSteelRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x054057e1);

  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(x, 0, 2, size);
    ctx.fillStyle = '#bcbcbc';
    ctx.fillRect(x + 2, 0, 1, size);
    ctx.fillStyle = '#969696';
    ctx.fillRect(x + 3, 0, 3, size);
    ctx.fillStyle = '#b4b4b4';
    ctx.fillRect(x + 6, 0, 2, size);
  }

  const rustSeeds: Array<[number, number, number, number]> = [
    [12, 4, 22, 18],
    [76, 6, 26, 16],
    [36, 66, 28, 22],
    [104, 68, 20, 24],
    [60, 44, 14, 16],
  ];
  for (const [cx, cy, rw, rh] of rustSeeds) {
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        const nx = (dx - rw * 0.5) / (rw * 0.5);
        const ny = (dy - rh * 0.35) / (rh * 0.65);
        const dist = nx * nx + ny * ny;
        if (dist < 1.0 && rng() < (1.0 - dist) * 0.8) {
          ctx.fillStyle = '#f0f0f0';
          ctx.fillRect((cx + dx) & 127, (cy + dy) & 127, 1, 1);
        }
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter tile-seamless cracked convoy tarmac (#29303a base)
 * with stress fissures and tar repair seams.
 */
export function createCrackedTarmacTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x057a44ac);

  ctx.fillStyle = '#29303a';
  ctx.fillRect(0, 0, size, size);

  const grit = ['#232932', '#303844', '#363f4c', '#1f252e'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.46) {
        ctx.fillStyle = grit[Math.floor(rng() * grit.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#1d222a';
  ctx.fillRect(14, 52, 44, 24);
  ctx.fillStyle = '#333c48';
  ctx.fillRect(14, 52, 44, 1);

  const paths: Array<[number, number, number, number, number]> = [
    [0, 20, 48, 1, 0.3],
    [48, 28, 56, 1, -0.25],
    [72, 0, 64, 0, 0.35],
    [22, 86, 52, 1, 0.2],
    [96, 64, 52, 0, -0.3],
  ];
  for (const [sx, sy, len, horiz, drift] of paths) {
    let cx = sx;
    let cy = sy;
    for (let i = 0; i < len; i++) {
      ctx.fillStyle = '#14181f';
      ctx.fillRect(cx & 127, cy & 127, 2, 1);
      ctx.fillStyle = '#3e4754';
      ctx.fillRect((cx + 1) & 127, (cy + 1) & 127, 1, 1);
      if (horiz) {
        cx += 1;
        if (rng() < Math.abs(drift)) cy += drift > 0 ? 1 : -1;
      } else {
        cy += 1;
        if (rng() < Math.abs(drift)) cx += drift > 0 ? 1 : -1;
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to createCrackedTarmacTexture().
 */
export function createCrackedTarmacBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x057a44ac);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.46) {
        ctx.fillStyle = rng() < 0.5 ? '#6e6e6e' : '#929292';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#686868';
  ctx.fillRect(14, 52, 44, 24);

  const paths: Array<[number, number, number, number, number]> = [
    [0, 20, 48, 1, 0.3],
    [48, 28, 56, 1, -0.25],
    [72, 0, 64, 0, 0.35],
    [22, 86, 52, 1, 0.2],
    [96, 64, 52, 0, -0.3],
  ];
  for (const [sx, sy, len, horiz, drift] of paths) {
    let cx = sx;
    let cy = sy;
    for (let i = 0; i < len; i++) {
      ctx.fillStyle = '#181818';
      ctx.fillRect(cx & 127, cy & 127, 2, 1);
      if (horiz) {
        cx += 1;
        if (rng() < Math.abs(drift)) cy += drift > 0 ? 1 : -1;
      } else {
        cy += 1;
        if (rng() < Math.abs(drift)) cx += drift > 0 ? 1 : -1;
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter roughness map aligned to createCrackedTarmacTexture().
 */
export function createCrackedTarmacRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x057a44ad);

  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.3) {
        ctx.fillStyle = rng() < 0.5 ? '#dcdcdc' : '#f4f4f4';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(14, 52, 44, 24);

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter tile-seamless industrial steel deck grating (8px pitch)
 * over recessed dark void (#12161c) for catwalks, trenches, and platforms.
 */
export function createSteelDeckGratingTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0564a7e1);

  ctx.fillStyle = '#12161c';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#384350';
  for (let i = 0; i < size; i += 64) {
    ctx.fillRect(0, i, size, 5);
    ctx.fillRect(i, 0, 5, size);
    ctx.fillStyle = '#505e6e';
    ctx.fillRect(0, i + 1, size, 1);
    ctx.fillRect(i + 1, 0, 1, size);
    ctx.fillStyle = '#384350';
  }

  for (let y = 8; y < size; y += 8) {
    if (y % 64 < 6) continue;
    ctx.fillStyle = '#2d3642';
    ctx.fillRect(0, y, size, 3);
    ctx.fillStyle = '#475362';
    ctx.fillRect(0, y, size, 1);
  }

  for (let x = 16; x < size; x += 16) {
    if (x % 64 < 6) continue;
    ctx.fillStyle = '#343e4a';
    ctx.fillRect(x, 0, 2, size);
  }

  ctx.fillStyle = '#687686';
  for (let by = 0; by < size; by += 64) {
    for (let bx = 0; bx < size; bx += 64) {
      ctx.fillRect(bx + 2, by + 2, 2, 2);
      ctx.fillRect(bx + 32, by + 2, 2, 2);
      ctx.fillRect(bx + 2, by + 32, 2, 2);
    }
  }

  for (let i = 0; i < 240; i++) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    if (py % 8 < 3 || px % 64 < 5) {
      ctx.fillStyle = rng() < 0.5 ? '#232a33' : '#586676';
      ctx.fillRect(px, py, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter linear bump map aligned to createSteelDeckGratingTexture().
 */
export function createSteelDeckGratingBumpMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, size, size);
  for (let y = 8; y < size; y += 8) {
    ctx.fillStyle = '#a8a8a8';
    ctx.fillRect(0, y, size, 3);
  }
  for (let x = 16; x < size; x += 16) {
    ctx.fillStyle = '#b8b8b8';
    ctx.fillRect(x, 0, 2, size);
  }
  ctx.fillStyle = '#dcdcdc';
  for (let i = 0; i < size; i += 64) {
    ctx.fillRect(0, i, size, 5);
    ctx.fillRect(i, 0, 5, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter roughness map aligned to createSteelDeckGratingTexture().
 */
export function createSteelDeckGratingRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f6f6f6';
  ctx.fillRect(0, 0, size, size);
  for (let y = 8; y < size; y += 8) {
    ctx.fillStyle = '#9c9c9c';
    ctx.fillRect(0, y, size, 3);
  }
  ctx.fillStyle = '#888888';
  for (let i = 0; i < size; i += 64) {
    ctx.fillRect(0, i, size, 5);
    ctx.fillRect(i, 0, 5, size);
  }

  return finalizeLinearPixelTexture(canvas, THREE.RepeatWrapping);
}

/**
 * 128x128 NearestFilter transparent engine-oil floor spill decal (#0e1217 core)
 * with restrained petrol-iridescent sheen arcs and satellite droplets.
 */
export function createOilSlickDecalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0501151c);

  ctx.clearRect(0, 0, size, size);

  const lobes: Array<[number, number, number, number]> = [
    [60, 62, 34, 24],
    [42, 54, 22, 16],
    [82, 68, 24, 18],
    [56, 80, 20, 14],
    [74, 48, 16, 12],
  ];

  for (let y = 8; y < size - 8; y++) {
    for (let x = 8; x < size - 8; x++) {
      let field = 0;
      for (const [lx, ly, rx, ry] of lobes) {
        const dx = (x - lx) / rx;
        const dy = (y - ly) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.2) field += Math.max(0, 1 - d2);
      }
      if (field > 0.42) {
        ctx.fillStyle = field > 0.78 ? 'rgba(14, 18, 23, 0.88)' : 'rgba(22, 28, 36, 0.72)';
        ctx.fillRect(x, y, 1, 1);
      } else if (field > 0.34 && rng() < 0.45) {
        ctx.fillStyle = 'rgba(24, 30, 38, 0.46)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = 'rgba(38, 62, 76, 0.34)';
  ctx.fillRect(46, 54, 18, 2);
  ctx.fillRect(50, 56, 14, 2);
  ctx.fillRect(72, 66, 14, 2);
  ctx.fillStyle = 'rgba(54, 42, 72, 0.30)';
  ctx.fillRect(48, 58, 12, 2);
  ctx.fillRect(68, 68, 12, 2);

  for (const [dx, dy, r] of [
    [22, 46, 4],
    [98, 44, 3],
    [104, 82, 5],
    [34, 96, 4],
    [84, 98, 3],
  ]) {
    ctx.fillStyle = 'rgba(14, 18, 23, 0.82)';
    ctx.fillRect(dx - r, dy - r + 1, r * 2, r * 2 - 2);
    ctx.fillRect(dx - r + 1, dy - r, r * 2 - 2, r * 2);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 NearestFilter linear roughness map aligned to createOilSlickDecalTexture().
 */
export function createOilSlickDecalRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ececec';
  ctx.fillRect(0, 0, size, size);

  const lobes: Array<[number, number, number, number]> = [
    [60, 62, 34, 24],
    [42, 54, 22, 16],
    [82, 68, 24, 18],
    [56, 80, 20, 14],
    [74, 48, 16, 12],
  ];

  for (let y = 8; y < size - 8; y++) {
    for (let x = 8; x < size - 8; x++) {
      let field = 0;
      for (const [lx, ly, rx, ry] of lobes) {
        const dx = (x - lx) / rx;
        const dy = (y - ly) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.2) field += Math.max(0, 1 - d2);
      }
      if (field > 0.42) {
        ctx.fillStyle = field > 0.78 ? '#282828' : '#4a4a4a';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  return finalizeLinearPixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 NearestFilter transparent directional soot, scuff & drainage grime floor decal.
 */
export function createGrimeStreakDecalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x056414e1);

  ctx.clearRect(0, 0, size, size);

  for (let x = 6; x < size - 6; x++) {
    const edgeFade = Math.min(1, Math.min(x - 6, size - 6 - x) / 18);
    const streakReach = 24 + Math.floor(rng() * 84 * edgeFade);
    const isRustWater = rng() < 0.16;

    for (let y = 4; y < streakReach; y++) {
      const t = (y - 4) / Math.max(1, streakReach - 4);
      if (rng() < (1 - t) * 0.78 * edgeFade) {
        if (isRustWater && t > 0.25) {
          ctx.fillStyle = 'rgba(61, 43, 36, 0.42)';
        } else if (t < 0.35) {
          ctx.fillStyle = 'rgba(18, 22, 28, 0.66)';
        } else {
          ctx.fillStyle = 'rgba(30, 35, 42, 0.44)';
        }
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = 'rgba(20, 25, 32, 0.38)';
    ctx.fillRect(12 + Math.floor(rng() * (size - 24)), 12 + Math.floor(rng() * (size - 28)), 2, 1);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 NearestFilter transparent charred ordnance/grenade scorch blast floor decal.
 */
export function createScorchBlastDecalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05b1a571);
  const cx = 64;
  const cy = 64;

  ctx.clearRect(0, 0, size, size);

  for (let y = 4; y < size - 4; y++) {
    for (let x = 4; x < size - 4; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const ang = Math.atan2(dy, dx);
      const rNorm = dist / (46 + Math.sin(ang * 9) * 5 + Math.cos(ang * 15) * 3);
      if (rNorm < 1.0 && rng() < (1 - rNorm) * 0.92) {
        if (rNorm < 0.32) ctx.fillStyle = 'rgba(12, 15, 19, 0.90)';
        else if (rNorm < 0.62) ctx.fillStyle = 'rgba(22, 26, 32, 0.74)';
        else ctx.fillStyle = 'rgba(42, 47, 54, 0.46)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (let i = 0; i < 90; i++) {
    const a = rng() * Math.PI * 2;
    const d = 10 + rng() * 22;
    ctx.fillStyle = 'rgba(92, 100, 110, 0.45)';
    ctx.fillRect(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), 1, 1);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 128x128 NearestFilter transparent twin heavy-convoy tire skid floor decal.
 */
export function createTireSkidDecalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05714e51);

  ctx.clearRect(0, 0, size, size);

  for (const trackX of [28, 82]) {
    for (let y = 6; y < size - 6; y++) {
      const fade = Math.min(1, Math.min(y - 6, size - 6 - y) / 26);
      const curve = Math.round(Math.sin(y / 38) * 5);
      for (let dx = 0; dx < 18; dx++) {
        if ((dx < 5 || dx >= 13 || y % 4 < 2) && rng() < 0.62 * fade) {
          ctx.fillStyle = rng() < 0.5 ? 'rgba(14, 18, 23, 0.68)' : 'rgba(22, 27, 34, 0.52)';
          ctx.fillRect(trackX + curve + dx, y, 1, 1);
        }
      }
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Kurogane (Big 3) stencil signage with minimalist Japanese
 * Maru-ni-Mitsu-Hishi kamon emblem in Ice-Cyan (#38bdf8) & bone-white (#e0eaf4).
 */
export function createKuroganeStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05c04061);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(20, 26, 34, 0.88)';
  ctx.beginPath();
  ctx.moveTo(10, 18);
  ctx.lineTo(246, 18);
  ctx.lineTo(246, 92);
  ctx.lineTo(228, 110);
  ctx.lineTo(10, 110);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(10, 18, 236, 4);

  const cx = 48;
  const cy = 66;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + i * ((Math.PI * 2) / 3);
    const tipX = cx + Math.cos(a) * 20;
    const tipY = cy + Math.sin(a) * 20;
    const baseX = cx + Math.cos(a) * 3;
    const baseY = cy + Math.sin(a) * 3;
    const midX = cx + Math.cos(a) * 11.5;
    const midY = cy + Math.sin(a) * 11.5;
    const perpX = -Math.sin(a) * 6.5;
    const perpY = Math.cos(a) * 6.5;
    ctx.fillStyle = i === 0 ? '#e0eaf4' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.lineTo(midX + perpX, midY + perpY);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(midX - perpX, midY - perpY);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#e0eaf4';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('KUROGANE', 88, 66, 146);

  quantizeStencilAlpha(ctx, w, h, 96, 238);
  for (let y = 18; y < 110; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.05) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Vanguard (Big 3) military-industrial stencil signage
 * with twin Crimson-Oxide (#d9483b) chevrons and heavy armored brackets.
 */
export function createVanguardStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x057a4601);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#c4ced8';
  ctx.fillRect(10, 16, 236, 5);
  ctx.fillRect(10, 107, 236, 5);
  ctx.fillRect(10, 16, 6, 26);
  ctx.fillRect(240, 86, 6, 26);

  ctx.fillStyle = '#d9483b';
  for (const ox of [22, 40]) {
    ctx.beginPath();
    ctx.moveTo(ox, 34);
    ctx.lineTo(ox + 12, 34);
    ctx.lineTo(ox + 24, 64);
    ctx.lineTo(ox + 12, 94);
    ctx.lineTo(ox, 94);
    ctx.lineTo(ox + 12, 64);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#dce4ec';
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('VANGUARD', 78, 60, 160);

  ctx.fillStyle = '#d9483b';
  ctx.fillRect(78, 80, 152, 4);

  quantizeStencilAlpha(ctx, w, h, 96, 232);
  for (let y = 16; y < 112; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.09) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Aegis (Big 3 Local Giant) civic & grid infrastructure stencil
 * with Sodium-Amber (#e69138) hazard header and architectural A-slash emblem.
 */
export function createAegisStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05ae6151);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(26, 32, 41, 0.86)';
  ctx.fillRect(10, 18, 236, 92);

  ctx.fillStyle = '#e69138';
  ctx.fillRect(10, 18, 236, 14);
  ctx.fillStyle = '#1a2029';
  for (let x = 18; x < 86; x += 16) {
    ctx.fillRect(x, 18, 8, 14);
  }

  ctx.fillStyle = '#e69138';
  ctx.beginPath();
  ctx.moveTo(24, 96);
  ctx.lineTo(40, 44);
  ctx.lineTo(50, 44);
  ctx.lineTo(34, 96);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(54, 44, 8, 52);

  ctx.fillStyle = '#dce4ec';
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('AEGIS', 78, 62, 154);

  ctx.fillStyle = '#9aa8b6';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('CIVIC GRID', 78, 90, 154);

  quantizeStencilAlpha(ctx, w, h, 96, 234);
  for (let y = 18; y < 110; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.08) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Kombinat (External Arms Exporter) raw shipping-crate stencil decal.
 */
export function createKombinatCrateStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05c0ab11);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#2a3028';
  ctx.fillRect(14, 24, 52, 80);
  ctx.fillStyle = '#7a8450';
  ctx.fillRect(14, 24, 52, 5);
  ctx.fillRect(14, 99, 52, 5);
  drawKombinatLogo(ctx, 40, 64, 0.95);

  ctx.fillStyle = '#c8c2b0';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('KOMBINAT', 78, 52, 162);

  ctx.fillStyle = '#a85a32';
  ctx.fillRect(78, 70, 158, 4);

  ctx.fillStyle = '#b4ae9c';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('STREET ARMS', 78, 88, 162);

  ctx.clearRect(118, 32, 2, 36);
  ctx.clearRect(182, 32, 2, 36);

  quantizeStencilAlpha(ctx, w, h, 96, 226);
  for (let y = 24; y < 104; y++) {
    for (let x = 14; x < 242; x++) {
      if (rng() < 0.12) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter weathered Kombinat industrial street billboard texture.
 */
export function createKombinatBillboardTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05c0ab22);

  ctx.fillStyle = '#1d2229';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rng() < 0.22) {
        ctx.fillStyle = rng() < 0.5 ? '#181c22' : '#242a33';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#12161b';
  ctx.fillRect(128, 4, 2, h - 8);
  ctx.fillStyle = '#2a3028';
  ctx.fillRect(10, 12, 68, 104);
  ctx.fillStyle = '#7a8450';
  ctx.fillRect(10, 12, 68, 6);
  ctx.fillRect(10, 110, 68, 6);
  drawKombinatLogo(ctx, 44, 64, 1.15);

  ctx.fillStyle = '#d6cfc0';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('KOMBINAT', 90, 42, 154);

  ctx.fillStyle = '#b86335';
  ctx.fillRect(90, 62, 148, 4);

  ctx.fillStyle = '#a5aeb8';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('CHEAP. LOUD. YOURS.', 90, 82, 154);

  ctx.fillStyle = '#6c7682';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('NO WARRANTY // EXPORT ONLY', 90, 104, 154);

  ctx.strokeStyle = '#394350';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = '#5c6876';
  for (const [rx, ry] of [
    [6, 6],
    [w - 9, 6],
    [6, h - 9],
    [w - 9, h - 9],
    [126, 6],
    [126, h - 9],
  ]) {
    ctx.fillRect(rx, ry, 3, 3);
  }

  for (let x = 8; x < w - 8; x += 2) {
    if (rng() < 0.26) {
      const len = 6 + Math.floor(rng() * 18);
      ctx.fillStyle = rng() < 0.5 ? 'rgba(107, 59, 40, 0.45)' : 'rgba(71, 40, 29, 0.45)';
      ctx.fillRect(x, h - 4 - len, 2, len);
    }
  }

  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = '#1a1f26';
    ctx.fillRect(8 + Math.floor(rng() * (w - 16)), 8 + Math.floor(rng() * (h - 16)), 1, 1);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Helios Dynamics (External Arms Exporter) crate stencil decal.
 */
export function createHeliosCrateStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x054e1101);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(22, 27, 34, 0.88)';
  ctx.fillRect(10, 18, 236, 92);
  ctx.fillStyle = '#e5b94c';
  ctx.fillRect(10, 18, 236, 4);
  drawHeliosLogo(ctx, 42, 66, 1.0);

  ctx.fillStyle = '#e6edf5';
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('HELIOS', 78, 54, 156);

  ctx.fillStyle = '#e5b94c';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('RAIL & ENERGY', 78, 84, 156);

  quantizeStencilAlpha(ctx, w, h, 92, 236);
  for (let y = 18; y < 110; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.07) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Helios Dynamics industrial street billboard texture.
 */
export function createHeliosBillboardTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x054e1102);

  ctx.fillStyle = '#181d24';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rng() < 0.18) {
        ctx.fillStyle = rng() < 0.5 ? '#14181e' : '#1f252e';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#e5b94c';
  ctx.fillRect(4, 4, w - 8, 5);
  ctx.fillRect(4, h - 9, 84, 5);
  ctx.fillStyle = '#222933';
  ctx.fillRect(12, 18, 66, 92);
  drawHeliosLogo(ctx, 45, 64, 1.2);

  ctx.fillStyle = '#e6edf5';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('HELIOS', 90, 38, 154);

  ctx.fillStyle = '#e5b94c';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('DYNAMICS // RAIL & ENERGY', 90, 58, 154);

  ctx.fillStyle = '#475362';
  ctx.fillRect(90, 70, 152, 2);

  ctx.fillStyle = '#c4ced8';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('MACH 6. ZERO RECOIL.', 90, 86, 154);

  ctx.fillStyle = '#7b8999';
  ctx.font = 'bold 9px monospace';
  ctx.fillText('HIGH-VOLTAGE // EXPORT', 90, 106, 154);

  ctx.strokeStyle = '#36404d';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  for (let i = 0; i < 280; i++) {
    ctx.fillStyle = '#14181e';
    ctx.fillRect(6 + Math.floor(rng() * (w - 12)), 6 + Math.floor(rng() * (h - 12)), 1, 1);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Tianhe Arms (External Arms Exporter) crate stencil decal.
 */
export function createTianheCrateStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0571a401);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(18, 24, 30, 0.88)';
  ctx.fillRect(10, 18, 236, 92);
  drawTianheLogo(ctx, 44, 64, 1.0);

  ctx.fillStyle = '#e0eaf4';
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('TIANHE', 82, 52, 152);

  ctx.fillStyle = '#2dd4a4';
  ctx.fillRect(82, 70, 148, 4);

  ctx.fillStyle = '#9ac8bc';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('SMART ARMS', 82, 88, 152);

  quantizeStencilAlpha(ctx, w, h, 90, 238);
  for (let y = 18; y < 110; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.05) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Tianhe Arms industrial street billboard texture.
 */
export function createTianheBillboardTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0571a402);

  ctx.fillStyle = '#141920';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rng() < 0.14) {
        ctx.fillStyle = rng() < 0.5 ? '#10141a' : '#1b222c';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#1a232b';
  ctx.fillRect(12, 14, 72, 100);
  ctx.fillStyle = '#2dd4a4';
  ctx.fillRect(12, 14, 72, 3);
  drawTianheLogo(ctx, 48, 66, 1.15);

  ctx.fillStyle = '#e6edf5';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('TIANHE', 96, 38, 148);

  ctx.fillStyle = '#2dd4a4';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('ARMS // SMART-WEAPONS', 96, 58, 148);

  ctx.fillStyle = '#2dd4a4';
  ctx.fillRect(96, 70, 144, 2);

  ctx.fillStyle = '#cfd9e3';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('LOCK. FIRE. FORGET.', 96, 87, 148);

  ctx.fillStyle = '#6f8290';
  ctx.font = 'bold 9px monospace';
  ctx.fillText('OPTICAL-LINK // EXPORT', 96, 107, 148);

  ctx.strokeStyle = '#2f3a47';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  for (let i = 0; i < 200; i++) {
    ctx.fillStyle = '#10141a';
    ctx.fillRect(6 + Math.floor(rng() * (w - 12)), 6 + Math.floor(rng() * (h - 12)), 1, 1);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Quarantine Lockdown stencil decal.
 */
export function createQuarantineSealStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0590a401);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#c94038';
  ctx.fillRect(10, 18, 236, 18);
  ctx.fillRect(10, 98, 236, 8);
  ctx.fillStyle = '#181c22';
  for (let x = 18; x < 236; x += 26) {
    ctx.fillRect(x, 18, 12, 18);
  }

  ctx.fillStyle = '#dce4ec';
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('QUARANTINE', 128, 60, 220);

  ctx.fillStyle = '#c94038';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('LOCKDOWN', 128, 84, 220);

  quantizeStencilAlpha(ctx, w, h, 94, 232);
  for (let y = 16; y < 108; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.1) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Shielded Tunnel shelter directional signage decal.
 */
export function createShelterTunnelStencilTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x0554e171);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(20, 27, 32, 0.88)';
  ctx.fillRect(10, 18, 236, 92);
  ctx.fillStyle = '#58a882';
  ctx.fillRect(10, 18, 10, 92);
  ctx.fillRect(32, 54, 26, 12);
  ctx.beginPath();
  ctx.moveTo(58, 40);
  ctx.lineTo(78, 60);
  ctx.lineTo(58, 80);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#dce4ec';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('SHIELDED', 92, 46, 144);
  ctx.fillText('TUNNEL', 92, 74, 144);

  ctx.fillStyle = '#58a882';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('SHELTER', 92, 96, 144);

  quantizeStencilAlpha(ctx, w, h, 92, 234);
  for (let y = 18; y < 110; y++) {
    for (let x = 10; x < 246; x++) {
      if (rng() < 0.08) ctx.clearRect(x, y, 1, 1);
    }
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

/**
 * 256x128 NearestFilter Inner-City Bulkhead warning plaque texture.
 */
export function createBulkheadWarningTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x05b01c01);

  ctx.fillStyle = '#20262e';
  ctx.fillRect(4, 4, w - 8, h - 8);

  for (const hy of [6, h - 20]) {
    ctx.fillStyle = '#e69138';
    ctx.fillRect(6, hy, w - 12, 14);
    ctx.fillStyle = '#1a1f26';
    for (let x = 6; x < w - 6; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, hy + 14);
      ctx.lineTo(x + 10, hy + 14);
      ctx.lineTo(x + 18, hy);
      ctx.lineTo(x + 8, hy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.fillStyle = '#e6edf5';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BULKHEAD', 128, 48, 224);

  ctx.fillStyle = '#e69138';
  ctx.fillRect(36, 65, 184, 3);

  ctx.fillStyle = '#c4ced8';
  ctx.font = 'bold 17px monospace';
  ctx.fillText('INNER CITY SEALED', 128, 86, 224);

  ctx.strokeStyle = '#4f5c6c';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  for (let i = 0; i < 360; i++) {
    ctx.fillStyle = '#181d24';
    ctx.fillRect(6 + Math.floor(rng() * (w - 12)), 6 + Math.floor(rng() * (h - 12)), 1, 1);
  }

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}
