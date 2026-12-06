import * as THREE from 'three';
import {
  createSeededRng,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
} from './textureUtils.js';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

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
  roughness: HTMLCanvasElement,
  emissive?: HTMLCanvasElement
): PbrTextureSet {
  const set: PbrTextureSet = {
    map: finalizePixelTexture(albedo, THREE.RepeatWrapping),
    bumpMap: finalizeLinearPixelTexture(bump, THREE.RepeatWrapping),
    roughnessMap: finalizeLinearPixelTexture(roughness, THREE.RepeatWrapping),
  };
  if (emissive) {
    set.emissiveMap = finalizePixelTexture(emissive, THREE.RepeatWrapping);
  }
  return set;
}

/**
 * 128x128 poured board-formed concrete with horizontal plank grain,
 * tie holes, dark seam lines, and subtle rain streaks.
 */
export function createBoardConcretePbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10001);

  const plankHeights = [16, 16, 16, 16, 16, 16, 16, 16];
  const plankTones = ['#4b5460', '#525c69', '#47505c', '#56606d'];

  // Base concrete planks with horizontal wood-form grain
  let yCursor = 0;
  for (let p = 0; p < plankHeights.length; p++) {
    const h = plankHeights[p];
    a.ctx.fillStyle = plankTones[p % plankTones.length];
    a.ctx.fillRect(0, yCursor, size, h);
    b.ctx.fillStyle = '#808080';
    b.ctx.fillRect(0, yCursor, size, h);
    r.ctx.fillStyle = '#e4e4e4';
    r.ctx.fillRect(0, yCursor, size, h);

    // Subtle horizontal grain lines
    for (let gy = yCursor + 2; gy < yCursor + h - 1; gy += 2) {
      if (rng() < 0.65) {
        const dark = rng() < 0.5;
        a.ctx.fillStyle = dark ? '#424b56' : '#5b6572';
        a.ctx.fillRect(0, gy, size, 1);
        b.ctx.fillStyle = dark ? '#737373' : '#8c8c8c';
        b.ctx.fillRect(0, gy, size, 1);
      }
    }

    // Horizontal plank seam
    a.ctx.fillStyle = '#2c333d';
    a.ctx.fillRect(0, yCursor, size, 1);
    a.ctx.fillStyle = '#606a77';
    a.ctx.fillRect(0, yCursor + 1, size, 1);
    b.ctx.fillStyle = '#242424';
    b.ctx.fillRect(0, yCursor, size, 1);
    b.ctx.fillStyle = '#9a9a9a';
    b.ctx.fillRect(0, yCursor + 1, size, 1);
    r.ctx.fillStyle = '#f6f6f6';
    r.ctx.fillRect(0, yCursor, size, 1);

    // Vertical butt joint staggered per plank
    const vx = ((p * 48 + 24) % size);
    a.ctx.fillStyle = '#313843';
    a.ctx.fillRect(vx, yCursor, 1, h);
    b.ctx.fillStyle = '#323232';
    b.ctx.fillRect(vx, yCursor, 1, h);

    yCursor += h;
  }

  // Dry concrete aggregate speckle
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.24) {
        const darker = v < 0.12;
        a.ctx.fillStyle = darker ? '#3e4652' : '#5e6875';
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = darker ? '#6e6e6e' : '#909090';
        b.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = darker ? '#ececec' : '#d8d8d8';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Tie-rod holes + faint vertical rain/grime streaks
  for (let ty = 8; ty < size; ty += 32) {
    for (let tx = 16; tx < size; tx += 32) {
      a.ctx.fillStyle = '#21272f';
      a.ctx.fillRect(tx, ty, 3, 3);
      a.ctx.fillStyle = '#636d7a';
      a.ctx.fillRect(tx, ty + 3, 3, 1);
      b.ctx.fillStyle = '#121212';
      b.ctx.fillRect(tx, ty, 3, 3);
      r.ctx.fillStyle = '#f8f8f8';
      r.ctx.fillRect(tx, ty, 3, 3);

      // Subtle rain streak below tie hole
      const streakLen = 10 + Math.floor(rng() * 14);
      for (let sy = 0; sy < streakLen; sy++) {
        const py = (ty + 4 + sy) % size;
        if (rng() < 0.72) {
          a.ctx.fillStyle = 'rgba(32, 38, 46, 0.35)';
          a.ctx.fillRect(tx + 1, py, 1, 1);
          r.ctx.fillStyle = '#cfcfcf';
          r.ctx.fillRect(tx + 1, py, 1, 1);
        }
      }
    }
  }

  // Ambient vertical smog/rain streaks
  for (let i = 0; i < 14; i++) {
    const sx = Math.floor(rng() * size);
    const sy = Math.floor(rng() * size);
    const len = 14 + Math.floor(rng() * 26);
    a.ctx.fillStyle = 'rgba(30, 35, 42, 0.24)';
    r.ctx.fillStyle = '#d4d4d4';
    for (let k = 0; k < len; k++) {
      const py = (sy + k) % size;
      a.ctx.fillRect(sx, py, 1, 1);
      if (k % 2 === 0) r.ctx.fillRect(sx, py, 1, 1);
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 stained brutalist precast concrete panels with recessed grid joints
 * and subtle rust/grime drips.
 */
export function createPrecastStainedPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10002);

  a.ctx.fillStyle = '#4e5763';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#848484';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#e2e2e2';
  r.ctx.fillRect(0, 0, size, size);

  // Subtle per-panel tone variation (64x32 precast modules)
  const panelShades = ['#4a535f', '#525b68', '#4d5662', '#47505c'];
  let idx = 0;
  for (let py = 0; py < size; py += 32) {
    for (let px = 0; px < size; px += 64) {
      a.ctx.fillStyle = panelShades[idx % panelShades.length];
      a.ctx.fillRect(px, py, 64, 32);
      idx++;
    }
  }

  // Aggregate texture
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.28) {
        const dark = v < 0.14;
        a.ctx.fillStyle = dark ? '#414a56' : '#5c6673';
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = dark ? '#727272' : '#949494';
        b.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = dark ? '#ededed' : '#d6d6d6';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Recessed grid joints + top bevel lip
  for (let y = 0; y < size; y += 32) {
    a.ctx.fillStyle = '#252b34';
    a.ctx.fillRect(0, y, size, 2);
    a.ctx.fillStyle = '#626c7a';
    a.ctx.fillRect(0, y + 2, size, 1);
    b.ctx.fillStyle = '#1e1e1e';
    b.ctx.fillRect(0, y, size, 2);
    b.ctx.fillStyle = '#a4a4a4';
    b.ctx.fillRect(0, y + 2, size, 1);
    r.ctx.fillStyle = '#f8f8f8';
    r.ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 64) {
    a.ctx.fillStyle = '#252b34';
    a.ctx.fillRect(x, 0, 2, size);
    a.ctx.fillStyle = '#5f6976';
    a.ctx.fillRect(x + 2, 0, 1, size);
    b.ctx.fillStyle = '#1e1e1e';
    b.ctx.fillRect(x, 0, 2, size);
    r.ctx.fillStyle = '#f8f8f8';
    r.ctx.fillRect(x, 0, 2, size);
  }

  // Rust & grime drips descending from horizontal panel joints
  for (let y = 0; y < size; y += 32) {
    for (let d = 0; d < 7; d++) {
      const dx = 4 + Math.floor(rng() * (size - 8));
      const len = 6 + Math.floor(rng() * 18);
      const isRust = rng() < 0.35;
      for (let k = 0; k < len; k++) {
        const py = (y + 2 + k) % size;
        if (rng() < 0.78) {
          a.ctx.fillStyle = isRust
            ? 'rgba(92, 62, 46, 0.42)'
            : 'rgba(32, 37, 44, 0.38)';
          a.ctx.fillRect(dx, py, 1 + (k < 4 ? 1 : 0), 1);
          r.ctx.fillStyle = isRust ? '#f0f0f0' : '#d2d2d2';
          r.ctx.fillRect(dx, py, 1, 1);
        }
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 Kurogane sleek dark hex/ribbed anodized steel cladding
 * with precision bevel seams and micro-vent slits.
 */
export function createKuroganeSteelPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10003);

  a.ctx.fillStyle = '#262e38';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#808080';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#929292';
  r.ctx.fillRect(0, 0, size, size);

  // Subtle vertical anodized brushing
  for (let x = 0; x < size; x++) {
    if (rng() < 0.38) {
      const shade = rng() < 0.5 ? '#222932' : '#2c3541';
      a.ctx.fillStyle = shade;
      a.ctx.fillRect(x, 0, 1, size);
      r.ctx.fillStyle = rng() < 0.5 ? '#888888' : '#9e9e9e';
      r.ctx.fillRect(x, 0, 1, size);
    }
  }

  // Sleek interlocking hex-chamfered panel seams (64x32 modules)
  for (let py = 0; py < size; py += 32) {
    const offset = ((py / 32) % 2) * 32;
    // Horizontal seam
    a.ctx.fillStyle = '#141920';
    a.ctx.fillRect(0, py, size, 1);
    a.ctx.fillStyle = '#3a4655';
    a.ctx.fillRect(0, py + 1, size, 1);
    b.ctx.fillStyle = '#242424';
    b.ctx.fillRect(0, py, size, 1);
    b.ctx.fillStyle = '#b4b4b4';
    b.ctx.fillRect(0, py + 1, size, 1);
    r.ctx.fillStyle = '#d4d4d4';
    r.ctx.fillRect(0, py, size, 1);

    for (let px = offset; px < size + 64; px += 64) {
      const sx = px % size;
      // Diagonal hex-chamfer notch at panel joint
      for (let d = 0; d < 8; d++) {
        const x1 = (sx + d) % size;
        const y1 = py + d;
        const y2 = py + 31 - d;
        a.ctx.fillStyle = '#141920';
        a.ctx.fillRect(x1, y1, 1, 1);
        a.ctx.fillRect(x1, y2, 1, 1);
        b.ctx.fillStyle = '#242424';
        b.ctx.fillRect(x1, y1, 1, 1);
        b.ctx.fillRect(x1, y2, 1, 1);
      }
      // Vertical middle seam
      const vx = (sx + 8) % size;
      a.ctx.fillStyle = '#141920';
      a.ctx.fillRect(vx, py + 8, 1, 16);
      a.ctx.fillStyle = '#384452';
      a.ctx.fillRect((vx + 1) % size, py + 8, 1, 16);
      b.ctx.fillStyle = '#242424';
      b.ctx.fillRect(vx, py + 8, 1, 16);

      // Precision micro-vent slits
      const ventX = (sx + 20) % size;
      for (let vy = py + 10; vy <= py + 20; vy += 4) {
        a.ctx.fillStyle = '#12161c';
        a.ctx.fillRect(ventX, vy, 14, 2);
        b.ctx.fillStyle = '#181818';
        b.ctx.fillRect(ventX, vy, 14, 2);
        r.ctx.fillStyle = '#ececec';
        r.ctx.fillRect(ventX, vy, 14, 2);
      }

      // Sparse muted Kurogane #38bdf8 micro-trim pip
      if ((py / 32 + Math.floor(px / 64)) % 3 === 0) {
        const pipX = (sx + 44) % size;
        a.ctx.fillStyle = '#38bdf8';
        a.ctx.fillRect(pipX, py + 15, 6, 2);
        r.ctx.fillStyle = '#686868';
        r.ctx.fillRect(pipX, py + 15, 6, 2);
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 Vanguard bolted military armor plate with heavy corner rivets,
 * beveled weld seams, and gunmetal wear.
 */
export function createVanguardArmorPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10004);

  a.ctx.fillStyle = '#313842';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#808080';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#a8a8a8';
  r.ctx.fillRect(0, 0, size, size);

  // Gunmetal surface wear & micro-scratches
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.22) {
        const dark = v < 0.11;
        a.ctx.fillStyle = dark ? '#2a3039' : '#3a424e';
        a.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = dark ? '#b8b8b8' : '#969696';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // 64x64 heavy bolted armor plates
  for (let py = 0; py < size; py += 64) {
    for (let px = 0; px < size; px += 64) {
      // Recessed weld groove
      a.ctx.fillStyle = '#1b2027';
      a.ctx.fillRect(px, py, 64, 2);
      a.ctx.fillRect(px, py, 2, 64);
      b.ctx.fillStyle = '#202020';
      b.ctx.fillRect(px, py, 64, 2);
      b.ctx.fillRect(px, py, 2, 64);
      r.ctx.fillStyle = '#dedede';
      r.ctx.fillRect(px, py, 64, 2);
      r.ctx.fillRect(px, py, 2, 64);

      // Beveled edge highlight (metallic sheen)
      a.ctx.fillStyle = '#47515f';
      a.ctx.fillRect(px + 2, py + 2, 60, 2);
      a.ctx.fillRect(px + 2, py + 2, 2, 60);
      b.ctx.fillStyle = '#b0b0b0';
      b.ctx.fillRect(px + 2, py + 2, 60, 2);
      b.ctx.fillRect(px + 2, py + 2, 2, 60);
      r.ctx.fillStyle = '#7e7e7e';
      r.ctx.fillRect(px + 2, py + 2, 60, 2);
      r.ctx.fillRect(px + 2, py + 2, 2, 60);

      // Inner shadow bevel on right/bottom
      a.ctx.fillStyle = '#242a32';
      a.ctx.fillRect(px + 2, py + 62, 62, 2);
      a.ctx.fillRect(px + 62, py + 2, 2, 62);
      b.ctx.fillStyle = '#505050';
      b.ctx.fillRect(px + 2, py + 62, 62, 2);
      b.ctx.fillRect(px + 62, py + 2, 2, 62);

      // Heavy corner rivets (3x3 raised hex heads)
      const rivets: [number, number][] = [
        [7, 7],
        [54, 7],
        [7, 54],
        [54, 54],
        [30, 7],
        [30, 54],
      ];
      for (const [rx, ry] of rivets) {
        a.ctx.fillStyle = '#4e5968';
        a.ctx.fillRect(px + rx, py + ry, 3, 3);
        a.ctx.fillStyle = '#1c2128';
        a.ctx.fillRect(px + rx + 2, py + ry + 2, 1, 1);
        b.ctx.fillStyle = '#d4d4d4';
        b.ctx.fillRect(px + rx, py + ry, 3, 3);
        r.ctx.fillStyle = '#767676';
        r.ctx.fillRect(px + rx, py + ry, 3, 3);
      }

      // Subtle Vanguard #f97316 tactical corner tick on alternating plates
      if (((px + py) / 64) % 2 === 0) {
        a.ctx.fillStyle = '#c45b18';
        a.ctx.fillRect(px + 14, py + 52, 10, 3);
        r.ctx.fillStyle = '#c2c2c2';
        r.ctx.fillRect(px + 14, py + 52, 10, 3);
      }
    }
  }

  // Fine horizontal gunmetal edge scratches
  for (let i = 0; i < 18; i++) {
    const sx = Math.floor(rng() * (size - 8));
    const sy = Math.floor(rng() * size);
    const len = 3 + Math.floor(rng() * 7);
    a.ctx.fillStyle = '#55606f';
    a.ctx.fillRect(sx, sy, len, 1);
    r.ctx.fillStyle = '#6c6c6c';
    r.ctx.fillRect(sx, sy, len, 1);
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 Aegis heavy civic concrete with lower weathered yellow/black hazard trim band
 * and utility access panels.
 */
export function createAegisConcretePbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10005);

  a.ctx.fillStyle = '#4e5763';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#828282';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#e2e2e2';
  r.ctx.fillRect(0, 0, size, size);

  // Coarse concrete speckle
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.25) {
        const dark = v < 0.125;
        a.ctx.fillStyle = dark ? '#424b56' : '#5b6572';
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = dark ? '#707070' : '#929292';
        b.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Vertical civic concrete expansion seams
  for (let x = 0; x < size; x += 64) {
    a.ctx.fillStyle = '#293039';
    a.ctx.fillRect(x, 0, 2, size);
    b.ctx.fillStyle = '#222222';
    b.ctx.fillRect(x, 0, 2, size);
    r.ctx.fillStyle = '#f6f6f6';
    r.ctx.fillRect(x, 0, 2, size);
  }

  // Recessed steel utility access panel
  a.ctx.fillStyle = '#333b46';
  a.ctx.fillRect(14, 18, 36, 52);
  a.ctx.fillStyle = '#20262e';
  a.ctx.fillRect(13, 17, 38, 1);
  a.ctx.fillRect(13, 70, 38, 1);
  a.ctx.fillRect(13, 17, 1, 54);
  a.ctx.fillRect(50, 17, 1, 54);
  a.ctx.fillStyle = '#5a6675';
  a.ctx.fillRect(43, 40, 3, 8); // latch
  b.ctx.fillStyle = '#585858';
  b.ctx.fillRect(14, 18, 36, 52);
  b.ctx.fillStyle = '#181818';
  b.ctx.fillRect(13, 17, 38, 1);
  b.ctx.fillRect(13, 70, 38, 1);
  b.ctx.fillRect(13, 17, 1, 54);
  b.ctx.fillRect(50, 17, 1, 54);
  b.ctx.fillStyle = '#c4c4c4';
  b.ctx.fillRect(43, 40, 3, 8);
  r.ctx.fillStyle = '#a2a2a2';
  r.ctx.fillRect(14, 18, 36, 52);

  // Secondary conduit inspection plate on right bay
  a.ctx.fillStyle = '#39424e';
  a.ctx.fillRect(78, 28, 34, 24);
  a.ctx.fillStyle = '#222830';
  a.ctx.fillRect(77, 27, 36, 1);
  a.ctx.fillRect(77, 52, 36, 1);
  b.ctx.fillStyle = '#6c6c6c';
  b.ctx.fillRect(78, 28, 34, 24);
  r.ctx.fillStyle = '#acacac';
  r.ctx.fillRect(78, 28, 34, 24);

  // Lower weathered Aegis yellow (#eab308 muted) / black hazard trim band (y = 104..120)
  const bandY = 104;
  const bandH = 16;
  a.ctx.fillStyle = '#1e2228';
  a.ctx.fillRect(0, bandY - 1, size, bandH + 2);
  r.ctx.fillStyle = '#c6c6c6';
  r.ctx.fillRect(0, bandY, size, bandH);
  b.ctx.fillStyle = '#707070';
  b.ctx.fillRect(0, bandY - 1, size, 1);
  b.ctx.fillRect(0, bandY + bandH, size, 1);

  for (let y = 0; y < bandH; y++) {
    for (let x = 0; x < size; x++) {
      const diag = (x + y) & 15;
      if (diag < 8) {
        if (rng() > 0.14) {
          a.ctx.fillStyle = rng() < 0.3 ? '#b58a0c' : '#cca014';
          a.ctx.fillRect(x, bandY + y, 1, 1);
        }
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 corroded corrugated industrial siding with crisp vertical ribs,
 * rivets, and rust streaks.
 */
export function createCorrugatedSidingPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10006);

  // Crisp 4px vertical corrugation ribs
  for (let x = 0; x < size; x += 4) {
    a.ctx.fillStyle = '#232932';
    a.ctx.fillRect(x, 0, 1, size);
    a.ctx.fillStyle = '#363f4b';
    a.ctx.fillRect(x + 1, 0, 1, size);
    a.ctx.fillStyle = '#4b5664';
    a.ctx.fillRect(x + 2, 0, 1, size);
    a.ctx.fillStyle = '#333c48';
    a.ctx.fillRect(x + 3, 0, 1, size);

    b.ctx.fillStyle = '#282828';
    b.ctx.fillRect(x, 0, 1, size);
    b.ctx.fillStyle = '#808080';
    b.ctx.fillRect(x + 1, 0, 1, size);
    b.ctx.fillStyle = '#d4d4d4';
    b.ctx.fillRect(x + 2, 0, 1, size);
    b.ctx.fillStyle = '#787878';
    b.ctx.fillRect(x + 3, 0, 1, size);

    r.ctx.fillStyle = '#dcdcdc';
    r.ctx.fillRect(x, 0, 1, size);
    r.ctx.fillStyle = '#b4b4b4';
    r.ctx.fillRect(x + 1, 0, 1, size);
    r.ctx.fillStyle = '#929292';
    r.ctx.fillRect(x + 2, 0, 1, size);
    r.ctx.fillStyle = '#b8b8b8';
    r.ctx.fillRect(x + 3, 0, 1, size);
  }

  // Horizontal lap seams & rivets
  for (const sy of [0, 64]) {
    a.ctx.fillStyle = '#1b2028';
    a.ctx.fillRect(0, sy, size, 2);
    b.ctx.fillStyle = '#202020';
    b.ctx.fillRect(0, sy, size, 2);
    for (let rx = 2; rx < size; rx += 12) {
      a.ctx.fillStyle = '#606c7b';
      a.ctx.fillRect(rx, sy + 3, 2, 2);
      b.ctx.fillStyle = '#e0e0e0';
      b.ctx.fillRect(rx, sy + 3, 2, 2);
      r.ctx.fillStyle = '#808080';
      r.ctx.fillRect(rx, sy + 3, 2, 2);
    }
  }

  // Corroded rust streaks creeping from seams & rivets
  const rustPalette = ['#5e3726', '#73422c', '#4a2c20'];
  for (let i = 0; i < 28; i++) {
    const rx = Math.floor(rng() * size);
    const ry = rng() < 0.6 ? (rng() < 0.5 ? 2 : 66) : Math.floor(rng() * size);
    const len = 8 + Math.floor(rng() * 24);
    const width = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < len; k++) {
      const py = (ry + k) % size;
      for (let w = 0; w < width; w++) {
        if (rng() < 0.65) {
          const px = (rx + w) % size;
          a.ctx.fillStyle = rustPalette[Math.floor(rng() * rustPalette.length)];
          a.ctx.fillRect(px, py, 1, 1);
          r.ctx.fillStyle = '#f2f2f2';
          r.ctx.fillRect(px, py, 1, 1);
        }
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 64x64 recessed dark louver/ventilation grille slats with deep dark troughs
 * and metallic lip edges.
 */
export function createLouverVentPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10007);

  a.ctx.fillStyle = '#2d3540';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#909090';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#a8a8a8';
  r.ctx.fillRect(0, 0, size, size);

  // Outer perimeter steel frame & vertical center mullion
  a.ctx.fillStyle = '#404b59';
  a.ctx.fillRect(0, 0, size, 4);
  a.ctx.fillRect(0, size - 4, size, 4);
  a.ctx.fillRect(0, 0, 4, size);
  a.ctx.fillRect(size - 4, 0, 4, size);
  a.ctx.fillRect(30, 4, 4, size - 8);

  b.ctx.fillStyle = '#d0d0d0';
  b.ctx.fillRect(0, 0, size, 4);
  b.ctx.fillRect(0, size - 4, size, 4);
  b.ctx.fillRect(0, 0, 4, size);
  b.ctx.fillRect(size - 4, 0, 4, size);
  b.ctx.fillRect(30, 4, 4, size - 8);

  r.ctx.fillStyle = '#8c8c8c';
  r.ctx.fillRect(0, 0, size, 4);
  r.ctx.fillRect(0, size - 4, size, 4);
  r.ctx.fillRect(0, 0, 4, size);
  r.ctx.fillRect(size - 4, 0, 4, size);
  r.ctx.fillRect(30, 4, 4, size - 8);

  // Louver slats in left (x=4..29) and right (x=34..59) bays
  for (let y = 5; y < size - 6; y += 5) {
    for (const [bx, bw] of [
      [4, 26],
      [34, 26],
    ]) {
      // Deep dark trough
      a.ctx.fillStyle = '#10141a';
      a.ctx.fillRect(bx, y, bw, 2);
      b.ctx.fillStyle = '#121212';
      b.ctx.fillRect(bx, y, bw, 2);
      r.ctx.fillStyle = '#f8f8f8';
      r.ctx.fillRect(bx, y, bw, 2);

      // Sloped louver body
      a.ctx.fillStyle = '#29313c';
      a.ctx.fillRect(bx, y + 2, bw, 2);
      b.ctx.fillStyle = '#787878';
      b.ctx.fillRect(bx, y + 2, bw, 2);
      r.ctx.fillStyle = '#aeaeae';
      r.ctx.fillRect(bx, y + 2, bw, 2);

      // Crisp metallic lip edge
      a.ctx.fillStyle = '#536070';
      a.ctx.fillRect(bx, y + 4, bw, 1);
      b.ctx.fillStyle = '#cccccc';
      b.ctx.fillRect(bx, y + 4, bw, 1);
      r.ctx.fillStyle = '#7e7e7e';
      r.ctx.fillRect(bx, y + 4, bw, 1);
    }
  }

  // Subtle grime speckle on frame
  for (let i = 0; i < 90; i++) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    if (px < 4 || px >= size - 4 || py < 4 || py >= size - 4) {
      a.ctx.fillStyle = rng() < 0.5 ? '#2b333d' : '#4d5968';
      a.ctx.fillRect(px, py, 1, 1);
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 shuttered/lit skyscraper window-slit bands: dark recessed glass
 * horizontal bands between brutalist concrete spandrels + sparse subtle
 * warm-amber & cool-cyan lit micro-windows with dedicated emissiveMap.
 */
export function createSkyscraperWindowPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const e = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10008);

  // Brutalist concrete spandrel base
  a.ctx.fillStyle = '#3c4552';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#989898';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#e4e4e4';
  r.ctx.fillRect(0, 0, size, size);
  e.ctx.fillStyle = '#000000';
  e.ctx.fillRect(0, 0, size, size);

  // Concrete spandrel grit
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        a.ctx.fillStyle = rng() < 0.5 ? '#343c48' : '#454f5e';
        a.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // 4 horizontal window-slit bands (each 32px floor module: 14px spandrel + 18px glass band)
  for (let floor = 0; floor < 4; floor++) {
    const fy = floor * 32;
    const winY = fy + 10;
    const winH = 16;

    // Spandrel shadow lip above & sill below
    a.ctx.fillStyle = '#252c35';
    a.ctx.fillRect(0, winY - 2, size, 2);
    a.ctx.fillStyle = '#505b6a';
    a.ctx.fillRect(0, winY + winH, size, 2);
    b.ctx.fillStyle = '#505050';
    b.ctx.fillRect(0, winY - 2, size, 2);
    b.ctx.fillStyle = '#c0c0c0';
    b.ctx.fillRect(0, winY + winH, size, 2);

    // Recessed dark glass band
    a.ctx.fillStyle = '#131820';
    a.ctx.fillRect(0, winY, size, winH);
    b.ctx.fillStyle = '#222222';
    b.ctx.fillRect(0, winY, size, winH);
    r.ctx.fillStyle = '#525252';
    r.ctx.fillRect(0, winY, size, winH);

    // 8 window panes per band separated by 2px mullions
    for (let col = 0; col < 8; col++) {
      const px = col * 16;
      // Vertical mullion
      a.ctx.fillStyle = '#2a323e';
      a.ctx.fillRect(px, winY, 2, winH);
      b.ctx.fillStyle = '#7e7e7e';
      b.ctx.fillRect(px, winY, 2, winH);
      r.ctx.fillStyle = '#b4b4b4';
      r.ctx.fillRect(px, winY, 2, winH);

      const paneX = px + 2;
      const paneW = 14;
      const roll = rng();

      if (roll < 0.16) {
        // Sparse subtly lit micro-window (warm amber or cool cyan)
        const isAmber = rng() < 0.62;
        const slitY = winY + 3 + Math.floor(rng() * 4);
        const slitH = 4 + Math.floor(rng() * 5);
        const slitX = paneX + 1;
        const slitW = paneW - 2;

        a.ctx.fillStyle = isAmber ? '#c98824' : '#3296bf';
        a.ctx.fillRect(slitX, slitY, slitW, slitH);

        // Restrained emissive intensity so top-down readability stays crisp
        e.ctx.fillStyle = isAmber ? '#9e6818' : '#236e8f';
        e.ctx.fillRect(slitX, slitY, slitW, slitH);
        e.ctx.fillStyle = isAmber ? '#6b450f' : '#184e66';
        e.ctx.fillRect(slitX, slitY, slitW, 1);
      } else if (roll < 0.48) {
        // Shuttered security slats over dark glass
        a.ctx.fillStyle = '#1c222c';
        for (let sy = winY + 2; sy < winY + winH - 1; sy += 3) {
          a.ctx.fillRect(paneX + 1, sy, paneW - 2, 1);
        }
      } else {
        // Subtle dark interior reflection bar
        a.ctx.fillStyle = '#1b232e';
        a.ctx.fillRect(paneX + 2, winY + 2, paneW - 4, 2);
      }
    }
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas, e.canvas);
}

/**
 * 64x64 dark tar/gravel/panel mechanical rooftop with seam tar strips
 * and fine gravel grit.
 */
export function createTarGravelRoofPbr(): PbrTextureSet {
  const size = 64;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a10009);

  a.ctx.fillStyle = '#292f38';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#7e7e7e';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#eaeaea';
  r.ctx.fillRect(0, 0, size, size);

  // Fine crushed rooftop gravel grit
  const gritColors = ['#20252d', '#313842', '#3a424d', '#242931'];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = rng();
      if (v < 0.48) {
        const idx = Math.floor(rng() * gritColors.length);
        a.ctx.fillStyle = gritColors[idx];
        a.ctx.fillRect(x, y, 1, 1);
        b.ctx.fillStyle = idx < 2 ? '#686868' : '#969696';
        b.ctx.fillRect(x, y, 1, 1);
        r.ctx.fillStyle = idx < 2 ? '#f4f4f4' : '#e0e0e0';
        r.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Tar-sealed membrane strips (32px grid)
  for (const pos of [0, 32]) {
    a.ctx.fillStyle = '#191d24';
    a.ctx.fillRect(0, pos, size, 3);
    a.ctx.fillRect(pos, 0, 3, size);
    b.ctx.fillStyle = '#5c5c5c';
    a.ctx.fillRect(0, pos, size, 3);
    b.ctx.fillRect(pos, 0, 3, size);
    r.ctx.fillStyle = '#9a9a9a';
    r.ctx.fillRect(0, pos, size, 3);
    r.ctx.fillRect(pos, 0, 3, size);
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}

/**
 * 128x128 monumental Inner-City bulkhead blast-door steel plates with
 * vertical reinforcement ribs and recessed bolt channels.
 */
export function createBulkheadArmorPbr(): PbrTextureSet {
  const size = 128;
  const a = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rng = createSeededRng(0x50a1000a);

  a.ctx.fillStyle = '#272f39';
  a.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#787878';
  b.ctx.fillRect(0, 0, size, size);
  r.ctx.fillStyle = '#aeaeae';
  r.ctx.fillRect(0, 0, size, size);

  // Heavy industrial steel grain
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rng() < 0.2) {
        a.ctx.fillStyle = rng() < 0.5 ? '#222932' : '#2f3844';
        a.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Monumental vertical reinforcement ribs (every 32px) with recessed bolt channels
  for (let rx = 0; rx < size; rx += 32) {
    // Left recessed bolt channel
    a.ctx.fillStyle = '#171c22';
    a.ctx.fillRect(rx, 0, 4, size);
    b.ctx.fillStyle = '#1e1e1e';
    b.ctx.fillRect(rx, 0, 4, size);
    r.ctx.fillStyle = '#dcdcdc';
    r.ctx.fillRect(rx, 0, 4, size);

    // Raised reinforcement rib column
    a.ctx.fillStyle = '#38424f';
    a.ctx.fillRect(rx + 4, 0, 10, size);
    a.ctx.fillStyle = '#4b5766';
    a.ctx.fillRect(rx + 4, 0, 2, size);
    a.ctx.fillStyle = '#212730';
    a.ctx.fillRect(rx + 12, 0, 2, size);
    b.ctx.fillStyle = '#c8c8c8';
    b.ctx.fillRect(rx + 4, 0, 10, size);
    r.ctx.fillStyle = '#888888';
    r.ctx.fillRect(rx + 4, 0, 10, size);

    // Right recessed bolt channel
    a.ctx.fillStyle = '#171c22';
    a.ctx.fillRect(rx + 14, 0, 4, size);
    b.ctx.fillStyle = '#1e1e1e';
    b.ctx.fillRect(rx + 14, 0, 4, size);
    r.ctx.fillStyle = '#dcdcdc';
    r.ctx.fillRect(rx + 14, 0, 4, size);

    // Heavy recessed bolts inside channels
    for (let by = 8; by < size; by += 16) {
      for (const bx of [rx + 1, rx + 15]) {
        a.ctx.fillStyle = '#4c5766';
        a.ctx.fillRect(bx, by, 2, 2);
        b.ctx.fillStyle = '#a4a4a4';
        b.ctx.fillRect(bx, by, 2, 2);
        r.ctx.fillStyle = '#747474';
        r.ctx.fillRect(bx, by, 2, 2);
      }
    }
  }

  // Horizontal blast-lock seam & structural crossbeam
  a.ctx.fillStyle = '#14181e';
  a.ctx.fillRect(0, 62, size, 4);
  a.ctx.fillStyle = '#45505e';
  a.ctx.fillRect(0, 60, size, 2);
  a.ctx.fillRect(0, 66, size, 2);
  b.ctx.fillStyle = '#141414';
  b.ctx.fillRect(0, 62, size, 4);
  b.ctx.fillStyle = '#d4d4d4';
  b.ctx.fillRect(0, 60, size, 2);
  b.ctx.fillRect(0, 66, size, 2);

  // Sparse muted crimson bulkhead lock indicator ticks
  for (let rx = 21; rx < size; rx += 64) {
    a.ctx.fillStyle = '#b83232';
    a.ctx.fillRect(rx, 54, 6, 3);
  }

  return finalizePbrSet(a.canvas, b.canvas, r.canvas);
}
