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
