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
 * 128x128 tile-seamless dry concrete/asphalt aggregate (#3a4350 base)
 * with subtle dark recessed expansion seams (#262d37) and zero white grid lines.
 */
export function createDryAsphaltTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(0x09a5fa17);

  ctx.fillStyle = '#3a4350';
  ctx.fillRect(0, 0, size, size);

  const gritPalette = ['#343d49', '#3e4856', '#424d5b', '#313a45'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = rng();
      if (r < 0.42) {
        ctx.fillStyle = gritPalette[Math.floor(rng() * gritPalette.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Subtle dark recessed expansion seams (no bright white grid lines)
  for (const offset of [0, 64]) {
    ctx.fillStyle = '#262d37';
    ctx.fillRect(offset, 0, 1, size);
    ctx.fillRect(0, offset, size, 1);

    ctx.fillStyle = '#414c5b';
    ctx.fillRect(offset + 1, 0, 1, size);
    ctx.fillRect(0, offset + 1, size, 1);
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

  ctx.fillStyle = '#9aa9b8';
  ctx.fillRect(0, 2, size, 2);
  ctx.fillRect(0, size - 4, size, 2);
  for (let x = 6; x < size; x += 16) {
    ctx.fillRect(x, 6, 2, 2);
    ctx.fillRect(x, size - 8, 2, 2);
  }

  ctx.fillStyle = '#d2dae2';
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
      if (rng() < 0.42) {
        ctx.fillStyle = gritHeights[Math.floor(rng() * gritHeights.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  for (const offset of [0, 64]) {
    ctx.fillStyle = '#242424';
    ctx.fillRect(offset, 0, 1, size);
    ctx.fillRect(0, offset, size, 1);

    ctx.fillStyle = '#989898';
    ctx.fillRect(offset + 1, 0, 1, size);
    ctx.fillRect(0, offset + 1, size, 1);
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
      if (rng() < 0.4) {
        ctx.fillStyle = matteTones[Math.floor(rng() * matteTones.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  ctx.fillStyle = '#ffffff';
  for (const offset of [0, 64]) {
    ctx.fillRect(offset, 0, 1, size);
    ctx.fillRect(0, offset, size, 1);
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
