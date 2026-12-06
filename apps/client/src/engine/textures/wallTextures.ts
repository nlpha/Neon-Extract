import * as THREE from 'three';
import {
  createSeededRng,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
} from './textureUtils.js';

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
