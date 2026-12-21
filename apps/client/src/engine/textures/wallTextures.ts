import * as THREE from 'three';
import {
  applyWeatheringErosion,
  createCanvas2D,
  createSeededRng,
  fillPixelNoise,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
  type PixelNoiseSpec,
} from './textureUtils.js';

interface ConcreteWallSpec {
  base: string;
  noise: PixelNoiseSpec;
  seam: string;
  dimple?: string;
  linear: boolean;
}

function buildConcreteWallMap(spec: ConcreteWallSpec): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  fillPixelNoise(ctx, size, spec.noise);

  ctx.fillStyle = spec.seam;
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  if (spec.dimple) {
    ctx.fillStyle = spec.dimple;
    for (let py = 0; py < size; py += 32) {
      for (let px = 0; px < size; px += 32) {
        ctx.fillRect(px + 6, py + 6, 2, 2);
        ctx.fillRect(px + 24, py + 6, 2, 2);
        ctx.fillRect(px + 6, py + 24, 2, 2);
        ctx.fillRect(px + 24, py + 24, 2, 2);
      }
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createConcreteWallTexture(): THREE.CanvasTexture {
  return buildConcreteWallMap({
    base: '#5a6676',
    noise: { seed: 0x09c04c1e, prob: 0.24, palette: ['#515d6c', '#637080'] },
    seam: '#3d4755',
    dimple: '#333c48',
    linear: false,
  });
}

export function createConcreteWallBumpMap(): THREE.CanvasTexture {
  return buildConcreteWallMap({
    base: '#808080',
    noise: { seed: 0x09c04c1e, prob: 0.24, palette: ['#747474', '#8c8c8c'] },
    seam: '#202020',
    dimple: '#141414',
    linear: true,
  });
}

export function createConcreteWallRoughnessMap(): THREE.CanvasTexture {
  return buildConcreteWallMap({
    base: '#e2e2e2',
    noise: { seed: 0x09c04c1f, prob: 0.28, palette: ['#d4d4d4', '#dedede', '#eeeeee'] },
    seam: '#f8f8f8',
    linear: true,
  });
}

interface RoofDeckSpec {
  base: string;
  noise: PixelNoiseSpec;
  seam?: string;
  linear: boolean;
}

function buildRoofDeckMap(spec: RoofDeckSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  fillPixelNoise(ctx, size, spec.noise);

  if (spec.seam) {
    ctx.fillStyle = spec.seam;
    for (let i = 0; i < size; i += 16) {
      ctx.fillRect(0, i, size, 1);
      ctx.fillRect(i, 0, 1, size);
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createRoofDeckTexture(): THREE.CanvasTexture {
  return buildRoofDeckMap({
    base: '#3b4450',
    noise: { seed: 0x09400f09, prob: 0.35, palette: ['#323a45', '#444e5c'] },
    seam: '#29303a',
    linear: false,
  });
}

export function createRoofDeckBumpMap(): THREE.CanvasTexture {
  return buildRoofDeckMap({
    base: '#808080',
    noise: { seed: 0x09400f09, prob: 0.35, palette: ['#6c6c6c', '#949494'] },
    seam: '#383838',
    linear: true,
  });
}

export function createRoofDeckRoughnessMap(): THREE.CanvasTexture {
  return buildRoofDeckMap({
    base: '#e8e8e8',
    noise: { seed: 0x09400f0a, prob: 0.3, palette: ['#dedede', '#f2f2f2'] },
    linear: true,
  });
}

interface DarkSteelCladdingSpec {
  base: string;
  noise: PixelNoiseSpec;
  seam: string;
  bevel?: string;
  rivet?: { fill: string; shadow?: string };
  linear: boolean;
}

const STEEL_RIVET_OFFSETS: readonly [number, number][] = [
  [4, 4],
  [26, 4],
  [4, 26],
  [26, 26],
];

function buildDarkSteelCladdingMap(spec: DarkSteelCladdingSpec): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  fillPixelNoise(ctx, size, spec.noise);

  ctx.fillStyle = spec.seam;
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  if (spec.bevel || spec.rivet) {
    for (let py = 0; py < size; py += 32) {
      for (let px = 0; px < size; px += 32) {
        if (spec.bevel) {
          ctx.fillStyle = spec.bevel;
          ctx.fillRect(px + 1, py + 1, 30, 1);
          ctx.fillRect(px + 1, py + 1, 1, 30);
        }
        if (spec.rivet) {
          for (const [rx, ry] of STEEL_RIVET_OFFSETS) {
            ctx.fillStyle = spec.rivet.fill;
            ctx.fillRect(px + rx, py + ry, 2, 2);
            if (spec.rivet.shadow) {
              ctx.fillStyle = spec.rivet.shadow;
              ctx.fillRect(px + rx + 1, py + ry + 1, 1, 1);
            }
          }
        }
      }
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createDarkSteelCladdingTexture(): THREE.CanvasTexture {
  return buildDarkSteelCladdingMap({
    base: '#303946',
    noise: { seed: 0x09d4257e, prob: 0.28, palette: ['#2b333f', '#36404e'] },
    seam: '#232a34',
    bevel: '#404c5d',
    rivet: { fill: '#404c5d', shadow: '#1d232b' },
    linear: false,
  });
}

export function createDarkSteelCladdingBumpMap(): THREE.CanvasTexture {
  return buildDarkSteelCladdingMap({
    base: '#808080',
    noise: { seed: 0x09d4257f, prob: 0.2, palette: ['#787878', '#888888'] },
    seam: '#383838',
    rivet: { fill: '#c4c4c4' },
    linear: true,
  });
}

export function createDarkSteelCladdingRoughnessMap(): THREE.CanvasTexture {
  return buildDarkSteelCladdingMap({
    base: '#aeaeae',
    noise: { seed: 0x09d42580, prob: 0.25, palette: ['#a2a2a2', '#bcbcbc'] },
    seam: '#d4d4d4',
    linear: true,
  });
}

interface PrecastBoneConcreteSpec {
  base: string;
  noise: PixelNoiseSpec;
  fluting?: readonly [string, string];
  joint?: string;
  linear: boolean;
}

function buildPrecastBoneConcreteMap(spec: PrecastBoneConcreteSpec): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);

  if (spec.fluting) {
    const [dark, light] = spec.fluting;
    for (let x = 0; x < size; x += 8) {
      ctx.fillStyle = dark;
      ctx.fillRect(x, 0, 1, size);
      ctx.fillStyle = light;
      ctx.fillRect(x + 1, 0, 1, size);
    }
  }

  fillPixelNoise(ctx, size, spec.noise);

  if (spec.joint) {
    ctx.fillStyle = spec.joint;
    for (let y = 0; y < size; y += 32) {
      ctx.fillRect(0, y, size, 2);
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createPrecastBoneConcreteTexture(): THREE.CanvasTexture {
  return buildPrecastBoneConcreteMap({
    base: '#7b8590',
    fluting: ['#656f7b', '#8a949f'],
    noise: { seed: 0x09b04e10, prob: 0.26, palette: ['#6f7984', '#8a949f'] },
    joint: '#58626e',
    linear: false,
  });
}

export function createPrecastBoneConcreteBumpMap(): THREE.CanvasTexture {
  return buildPrecastBoneConcreteMap({
    base: '#888888',
    fluting: ['#565656', '#9a9a9a'],
    noise: { seed: 0x09b04e11, prob: 0.2, palette: ['#7c7c7c', '#949494'] },
    joint: '#363636',
    linear: true,
  });
}

export function createPrecastBoneConcreteRoughnessMap(): THREE.CanvasTexture {
  return buildPrecastBoneConcreteMap({
    base: '#e4e4e4',
    noise: { seed: 0x09b04e12, prob: 0.22, palette: ['#dcdcdc', '#efefef'] },
    linear: true,
  });
}

interface WeatheredRustAlloySpec {
  base: string;
  ribs?: readonly [string, string];
  noise?: PixelNoiseSpec;
  strap: string;
  strapRivet?: string;
  ventBg: string;
  ventTrim?: string;
  ventSlat?: string;
  linear: boolean;
}

function buildWeatheredRustAlloyMap(spec: WeatheredRustAlloySpec): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);

  if (spec.ribs) {
    const [dark, light] = spec.ribs;
    for (let x = 0; x < size; x += 4) {
      ctx.fillStyle = dark;
      ctx.fillRect(x, 0, 1, size);
      ctx.fillStyle = light;
      ctx.fillRect(x + 2, 0, 1, size);
    }
  }

  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  for (const by of [0, 64]) {
    ctx.fillStyle = spec.strap;
    ctx.fillRect(0, by, size, 4);
    if (spec.strapRivet) {
      ctx.fillStyle = spec.strapRivet;
      for (let x = 4; x < size; x += 12) {
        ctx.fillRect(x, by + 1, 2, 2);
      }
    }

    for (const vx of [12, 76]) {
      ctx.fillStyle = spec.ventBg;
      ctx.fillRect(vx, by + 14, 40, 22);
      if (spec.ventTrim) {
        ctx.fillStyle = spec.ventTrim;
        ctx.fillRect(vx, by + 14, 40, 2);
      }
      if (spec.ventSlat) {
        ctx.fillStyle = spec.ventSlat;
        for (let sy = by + 19; sy < by + 34; sy += 4) {
          ctx.fillRect(vx + 3, sy, 34, 2);
        }
      }
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createWeatheredRustAlloyTexture(): THREE.CanvasTexture {
  return buildWeatheredRustAlloyMap({
    base: '#333c48',
    ribs: ['#242b35', '#444f5e'],
    noise: { seed: 0x095157a0, prob: 0.18, palette: ['#29303b', '#3d4756'] },
    strap: '#4a5564',
    strapRivet: '#232a34',
    ventBg: '#181d25',
    ventTrim: '#485463',
    ventSlat: '#252c36',
    linear: false,
  });
}

export function createWeatheredRustAlloyBumpMap(): THREE.CanvasTexture {
  return buildWeatheredRustAlloyMap({
    base: '#808080',
    ribs: ['#484848', '#acacac'],
    strap: '#c4c4c4',
    ventBg: '#202020',
    linear: true,
  });
}

export function createWeatheredRustAlloyRoughnessMap(): THREE.CanvasTexture {
  return buildWeatheredRustAlloyMap({
    base: '#c4c4c4',
    noise: { seed: 0x095157a1, prob: 0.2, palette: ['#b6b6b6', '#d2d2d2'] },
    strap: '#9a9a9a',
    ventBg: '#ececec',
    linear: true,
  });
}

interface WeatheredAlloySpec {
  base: string;
  noise: PixelNoiseSpec;
  seam: string;
  bevel?: string;
  rivet?: string;
  linear: boolean;
}

function buildWeatheredAlloyMap(spec: WeatheredAlloySpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  fillPixelNoise(ctx, size, spec.noise);

  ctx.fillStyle = spec.seam;
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  if (spec.bevel || spec.rivet) {
    for (let py = 0; py < size; py += 32) {
      for (let px = 0; px < size; px += 32) {
        if (spec.bevel) {
          ctx.fillStyle = spec.bevel;
          ctx.fillRect(px + 1, py + 1, 29, 1);
        }
        if (spec.rivet) {
          ctx.fillStyle = spec.rivet;
          for (const [rx, ry] of STEEL_RIVET_OFFSETS) {
            ctx.fillRect(px + rx, py + ry, 2, 2);
          }
        }
      }
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createWeatheredAlloyTexture(): THREE.CanvasTexture {
  return buildWeatheredAlloyMap({
    base: '#556272',
    noise: { seed: 0x09a110e1, prob: 0.28, palette: ['#4c5866', '#637080'] },
    seam: '#36404d',
    bevel: '#687687',
    rivet: '#313a46',
    linear: false,
  });
}

export function createWeatheredAlloyBumpMap(): THREE.CanvasTexture {
  return buildWeatheredAlloyMap({
    base: '#808080',
    noise: { seed: 0x09a110e2, prob: 0.22, palette: ['#767676', '#8a8a8a'] },
    seam: '#2e2e2e',
    rivet: '#bdbdbd',
    linear: true,
  });
}

export function createWeatheredAlloyRoughnessMap(): THREE.CanvasTexture {
  return buildWeatheredAlloyMap({
    base: '#a4a4a4',
    noise: { seed: 0x09a110e3, prob: 0.24, palette: ['#969696', '#b4b4b4'] },
    seam: '#d8d8d8',
    linear: true,
  });
}

interface IndustrialPipeSpec {
  base: string;
  noise?: PixelNoiseSpec;
  flangeEdge: string;
  flangeCore: string;
  flangeBolt?: string;
  linear: boolean;
}

function buildIndustrialPipeMap(spec: IndustrialPipeSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  for (const fy of [0, 30]) {
    ctx.fillStyle = spec.flangeEdge;
    ctx.fillRect(0, fy, size, 1);
    ctx.fillStyle = spec.flangeCore;
    ctx.fillRect(0, fy + 1, size, 3);
    ctx.fillStyle = spec.flangeEdge;
    ctx.fillRect(0, fy + 4, size, 1);
    if (spec.flangeBolt) {
      ctx.fillStyle = spec.flangeBolt;
      for (let x = 4; x < size; x += 12) {
        ctx.fillRect(x, fy + 2, 2, 1);
      }
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createIndustrialPipeTexture(): THREE.CanvasTexture {
  return buildIndustrialPipeMap({
    base: '#45505e',
    noise: { seed: 0x09919e01, prob: 0.24, palette: ['#3d4754', '#4e5b6b'] },
    flangeEdge: '#2d3540',
    flangeCore: '#5c6978',
    flangeBolt: '#2d3540',
    linear: false,
  });
}

export function createIndustrialPipeBumpMap(): THREE.CanvasTexture {
  return buildIndustrialPipeMap({
    base: '#808080',
    flangeEdge: '#2c2c2c',
    flangeCore: '#c8c8c8',
    linear: true,
  });
}

export function createIndustrialPipeRoughnessMap(): THREE.CanvasTexture {
  return buildIndustrialPipeMap({
    base: '#9e9e9e',
    flangeEdge: '#c4c4c4',
    flangeCore: '#c4c4c4',
    linear: true,
  });
}

export function createWallStencil09Texture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = createCanvas2D(w, h);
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

  applyWeatheringErosion(ctx, 114, 48, rng, 0.16, 6, 8);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createWallStencilBldgA04Texture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = createCanvas2D(w, h);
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

  applyWeatheringErosion(ctx, 116, 42, rng, 0.14, 6, 10);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createWallStencilRd04Texture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = createCanvas2D(w, h);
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

  applyWeatheringErosion(ctx, 114, 40, rng, 0.16, 8, 12);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}

export function createWallStencilUtilityBayTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const { canvas, ctx } = createCanvas2D(w, h);
  const rng = createSeededRng(0x0957e004);

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(20, 25, 32, 0.85)';
  ctx.fillRect(10, 8, 46, 48);
  ctx.fillRect(64, 10, 52, 34);

  ctx.strokeStyle = 'rgba(92, 106, 122, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 8, 46, 48);
  ctx.strokeRect(64, 10, 52, 34);

  ctx.fillStyle = 'rgba(99, 112, 128, 0.8)';
  ctx.fillRect(46, 30, 3, 7);

  ctx.fillStyle = 'rgba(54, 64, 78, 0.85)';
  for (let y = 15; y < 40; y += 5) {
    ctx.fillRect(69, y, 42, 2);
  }

  ctx.fillStyle = 'rgba(201, 125, 50, 0.56)';
  for (let x = 66; x < 112; x += 10) {
    ctx.fillRect(x, 48, 5, 5);
  }

  applyWeatheringErosion(ctx, 106, 48, rng, 0.08, 10, 8);

  return finalizePixelTexture(canvas, THREE.ClampToEdgeWrapping);
}
