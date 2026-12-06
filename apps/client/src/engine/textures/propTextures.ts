import * as THREE from 'three';
import {
  createSeededRng,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
  finalizeSmoothAtmosphereTexture,
} from './textureUtils.js';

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
