import * as THREE from 'three';
import {
  createCanvas2D,
  createSeededRng,
  fillPixelNoise,
  finalizeLinearPixelTexture,
  finalizePixelTexture,
  finalizeSmoothAtmosphereTexture,
  type PixelNoiseSpec,
} from './textureUtils.js';

interface LowCoverSpec {
  base: string;
  noise?: PixelNoiseSpec;
  groove: string;
  bevel: string;
  marking?: string;
  linear: boolean;
}

function buildLowCoverMap(spec: LowCoverSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  ctx.fillStyle = spec.groove;
  ctx.fillRect(0, 0, size, 2);
  ctx.fillRect(0, size - 2, size, 2);
  ctx.fillRect(15, 4, 2, size - 8);
  ctx.fillRect(47, 4, 2, size - 8);

  ctx.fillStyle = spec.bevel;
  ctx.fillRect(0, 2, size, 2);
  ctx.fillRect(0, size - 4, size, 2);
  for (let x = 6; x < size; x += 16) {
    ctx.fillRect(x, 6, 2, 2);
    ctx.fillRect(x, size - 8, 2, 2);
  }

  if (spec.marking) {
    ctx.fillStyle = spec.marking;
    ctx.fillRect(24, 28, 4, 1);
    ctx.fillRect(30, 28, 2, 1);
    ctx.fillRect(34, 28, 6, 1);
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createLowCoverTexture(): THREE.CanvasTexture {
  return buildLowCoverMap({
    base: '#5c6a7a',
    noise: { seed: 0x09c00e52, prob: 0.18, palette: ['#53606f', '#657485'] },
    groove: '#3f4a58',
    bevel: '#566372',
    marking: '#8b99a8',
    linear: false,
  });
}

export function createLowCoverBumpMap(): THREE.CanvasTexture {
  return buildLowCoverMap({
    base: '#808080',
    noise: { seed: 0x09c00e52, prob: 0.18, palette: ['#747474', '#8a8a8a'] },
    groove: '#1c1c1c',
    bevel: '#c8c8c8',
    linear: true,
  });
}

export function createLowCoverRoughnessMap(): THREE.CanvasTexture {
  return buildLowCoverMap({
    base: '#d8d8d8',
    groove: '#f2f2f2',
    bevel: '#8c8c8c',
    linear: true,
  });
}

interface CorrugatedMetalSpec {
  base: string;
  groove: string;
  crest: string;
  frame?: string;
  speckle?: { seed: number; count: number; palette: readonly [string, string] };
  linear: boolean;
}

function buildCorrugatedMetalMap(spec: CorrugatedMetalSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = spec.groove;
    ctx.fillRect(x, 4, 1, size - 8);
    ctx.fillStyle = spec.crest;
    ctx.fillRect(x + 2, 4, 1, size - 8);
  }

  if (spec.frame) {
    ctx.fillStyle = spec.frame;
    ctx.fillRect(0, 0, size, 4);
    ctx.fillRect(0, size - 4, size, 4);
  }

  if (spec.speckle) {
    const rng = createSeededRng(spec.speckle.seed);
    const [a, b] = spec.speckle.palette;
    for (let i = 0; i < spec.speckle.count; i++) {
      const px = Math.floor(rng() * size);
      const py = Math.floor(rng() * size);
      ctx.fillStyle = rng() < 0.5 ? a : b;
      ctx.fillRect(px, py, 1, 1);
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createCorrugatedMetalTexture(): THREE.CanvasTexture {
  return buildCorrugatedMetalMap({
    base: '#4e5a68',
    groove: '#323b46',
    crest: '#6a7888',
    frame: '#3c4653',
    speckle: { seed: 0x09c04411, count: 160, palette: ['#434f5d', '#5e6c7c'] },
    linear: false,
  });
}

export function createCorrugatedMetalBumpMap(): THREE.CanvasTexture {
  return buildCorrugatedMetalMap({
    base: '#808080',
    groove: '#242424',
    crest: '#d4d4d4',
    frame: '#a8a8a8',
    linear: true,
  });
}

export function createCorrugatedMetalRoughnessMap(): THREE.CanvasTexture {
  return buildCorrugatedMetalMap({
    base: '#c8c8c8',
    groove: '#efefef',
    crest: '#9a9a9a',
    linear: true,
  });
}

interface ServerRackSpec {
  base: string;
  frame: string;
  includeMullion: boolean;
  louver: string;
  includeLeds?: boolean;
  linear: boolean;
}

function buildServerRackMap(spec: ServerRackSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = spec.frame;
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, size - 3, size, 3);
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(size - 3, 0, 3, size);
  if (spec.includeMullion) {
    ctx.fillRect(31, 3, 2, size - 6);
  }

  ctx.fillStyle = spec.louver;
  for (let y = 7; y < size - 7; y += 5) {
    ctx.fillRect(6, y, 22, 3);
    ctx.fillRect(36, y, 22, 3);
  }

  if (spec.includeLeds) {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(7, 8, 2, 1);
    ctx.fillRect(7, 18, 2, 1);
    ctx.fillStyle = '#ff9633';
    ctx.fillRect(37, 13, 2, 1);
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createServerRackTexture(): THREE.CanvasTexture {
  return buildServerRackMap({
    base: '#3b4554',
    frame: '#525e6c',
    includeMullion: true,
    louver: '#1c222b',
    includeLeds: true,
    linear: false,
  });
}

export function createServerRackBumpMap(): THREE.CanvasTexture {
  return buildServerRackMap({
    base: '#888888',
    frame: '#d0d0d0',
    includeMullion: true,
    louver: '#161616',
    linear: true,
  });
}

export function createServerRackRoughnessMap(): THREE.CanvasTexture {
  return buildServerRackMap({
    base: '#c4c4c4',
    frame: '#888888',
    includeMullion: false,
    louver: '#f0f0f0',
    linear: true,
  });
}

interface GeneratorSpec {
  base: string;
  noise?: PixelNoiseSpec;
  doorFill?: string;
  doorStroke?: string;
  louver: string;
  latch?: string;
  includeHazardBand?: boolean;
  linear: boolean;
}

function buildGeneratorMap(spec: GeneratorSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  if (spec.doorFill) {
    ctx.fillStyle = spec.doorFill;
    ctx.fillRect(3, 4, 26, size - 14);
    ctx.fillRect(33, 4, 28, size - 14);
  }

  ctx.fillStyle = spec.louver;
  for (let y = 8; y < 30; y += 4) {
    ctx.fillRect(6, y, 20, 2);
    ctx.fillRect(37, y, 20, 2);
  }

  if (spec.doorStroke) {
    ctx.strokeStyle = spec.doorStroke;
    ctx.lineWidth = 1;
    ctx.strokeRect(3.5, 4.5, 25, size - 15);
    ctx.strokeRect(33.5, 4.5, 27, size - 15);
  }

  if (spec.latch) {
    ctx.fillStyle = spec.latch;
    ctx.fillRect(24, 34, 2, 6);
    ctx.fillRect(36, 34, 2, 6);
  }

  if (spec.includeHazardBand) {
    ctx.fillStyle = '#c87e34';
    ctx.fillRect(0, size - 7, size, 4);
    ctx.fillStyle = '#232830';
    for (let x = 2; x < size; x += 8) {
      ctx.fillRect(x, size - 7, 3, 4);
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createGeneratorTexture(): THREE.CanvasTexture {
  return buildGeneratorMap({
    base: '#4a525c',
    noise: { seed: 0x096e4e70, prob: 0.16, palette: ['#434b54', '#535c67'] },
    doorFill: '#38404a',
    doorStroke: '#262c34',
    louver: '#1e242c',
    latch: '#7e8b99',
    includeHazardBand: true,
    linear: false,
  });
}

export function createGeneratorBumpMap(): THREE.CanvasTexture {
  return buildGeneratorMap({
    base: '#888888',
    doorStroke: '#404040',
    louver: '#303030',
    linear: true,
  });
}

export function createGeneratorRoughnessMap(): THREE.CanvasTexture {
  return buildGeneratorMap({
    base: '#b4b4b4',
    louver: '#ececec',
    linear: true,
  });
}

interface BallastBagSpec {
  base: string;
  noise: PixelNoiseSpec;
  seam?: string;
  seamHighlight?: string;
  stitch?: string;
  linear: boolean;
}

function buildBallastBagMap(spec: BallastBagSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  fillPixelNoise(ctx, size, spec.noise);

  if (spec.seam) {
    const rowH = 16;
    for (let ry = 0; ry < size; ry += rowH) {
      ctx.fillStyle = spec.seam;
      ctx.fillRect(0, ry, size, 2);
      if (spec.seamHighlight) {
        ctx.fillStyle = spec.seamHighlight;
        ctx.fillRect(0, ry + 2, size, 1);
      }

      const stagger = ((ry / rowH) % 2) * 16;
      for (let rx = stagger; rx < size; rx += 32) {
        ctx.fillStyle = spec.seam;
        ctx.fillRect(rx, ry, 2, rowH);
        if (spec.stitch) {
          ctx.fillStyle = spec.stitch;
          ctx.fillRect(rx + 4, ry + 5, 2, 6);
        }
      }
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createBallastBagTexture(): THREE.CanvasTexture {
  return buildBallastBagMap({
    base: '#50565c',
    noise: { seed: 0x09ba11a5, prob: 0.32, palette: ['#454a50', '#5e656c'] },
    seam: '#2d3238',
    seamHighlight: '#6a727a',
    stitch: '#3a4047',
    linear: false,
  });
}

export function createBallastBagBumpMap(): THREE.CanvasTexture {
  return buildBallastBagMap({
    base: '#909090',
    noise: { seed: 0x09ba11a6, prob: 0.25, palette: ['#a2a2a2', '#7e7e7e'], checkerboard: true },
    seam: '#282828',
    linear: true,
  });
}

export function createBallastBagRoughnessMap(): THREE.CanvasTexture {
  return buildBallastBagMap({
    base: '#ebebeb',
    noise: { seed: 0x09ba11a7, prob: 0.22, palette: ['#dedede', '#f4f4f4'] },
    linear: true,
  });
}

interface RoadblockSpec {
  base: string;
  noise?: PixelNoiseSpec;
  chevrons?: boolean;
  bandFill?: string;
  bandLines?: string;
  border?: string;
  rivets?: string;
  linear: boolean;
}

function buildRoadblockMap(spec: RoadblockSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  if (spec.chevrons) {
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
  } else if (spec.bandFill) {
    ctx.fillStyle = spec.bandFill;
    ctx.fillRect(0, 10, size, 18);
  }

  if (spec.border) {
    ctx.strokeStyle = spec.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, size - 4, size - 4);
  }

  if (spec.bandLines) {
    ctx.fillStyle = spec.bandLines;
    ctx.fillRect(0, 10, size, 1);
    ctx.fillRect(0, 28, size, 1);
  }

  if (spec.rivets) {
    ctx.fillStyle = spec.rivets;
    for (const [rx, ry] of [
      [6, 6],
      [size - 8, 6],
      [6, size - 8],
      [size - 8, size - 8],
    ]) {
      ctx.fillRect(rx, ry, 2, 2);
    }
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createRoadblockTexture(): THREE.CanvasTexture {
  return buildRoadblockMap({
    base: '#353d47',
    noise: { seed: 0x0940ad11, prob: 0.2, palette: ['#2d343d', '#404a56'] },
    chevrons: true,
    border: '#1e242c',
    rivets: '#627080',
    linear: false,
  });
}

export function createRoadblockBumpMap(): THREE.CanvasTexture {
  return buildRoadblockMap({
    base: '#808080',
    border: '#383838',
    bandLines: '#5c5c5c',
    linear: true,
  });
}

export function createRoadblockRoughnessMap(): THREE.CanvasTexture {
  return buildRoadblockMap({
    base: '#b8b8b8',
    bandFill: '#d4d4d4',
    linear: true,
  });
}

interface VehicleArmorSpec {
  base: string;
  noise?: PixelNoiseSpec;
  seam: string;
  seamHighlight?: string;
  louver?: string;
  handle?: string;
  linear: boolean;
}

function buildVehicleArmorMap(spec: VehicleArmorSpec): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas2D(size, size);

  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, size, size);
  if (spec.noise) fillPixelNoise(ctx, size, spec.noise);

  ctx.fillStyle = spec.seam;
  ctx.fillRect(0, 24, size, 2);
  ctx.fillRect(31, 0, 2, size);

  if (spec.seamHighlight) {
    ctx.fillStyle = spec.seamHighlight;
    ctx.fillRect(0, 26, size, 1);
  }

  if (spec.louver) {
    ctx.fillStyle = spec.louver;
    for (let y = 6; y < 20; y += 4) {
      ctx.fillRect(8, y, 16, 2);
    }
  }

  if (spec.handle) {
    ctx.fillStyle = spec.handle;
    ctx.fillRect(26, 32, 3, 2);
    ctx.fillRect(35, 32, 3, 2);
  }

  return spec.linear ? finalizeLinearPixelTexture(canvas) : finalizePixelTexture(canvas);
}

export function createVehicleArmorTexture(): THREE.CanvasTexture {
  return buildVehicleArmorMap({
    base: '#3b4552',
    noise: { seed: 0x097e41c1, prob: 0.18, palette: ['#343d48', '#434f5e'] },
    seam: '#242b34',
    seamHighlight: '#526070',
    louver: '#1f252d',
    handle: '#6c7c8e',
    linear: false,
  });
}

export function createVehicleArmorBumpMap(): THREE.CanvasTexture {
  return buildVehicleArmorMap({
    base: '#808080',
    seam: '#343434',
    louver: '#343434',
    linear: true,
  });
}

export function createVehicleArmorRoughnessMap(): THREE.CanvasTexture {
  return buildVehicleArmorMap({
    base: '#a8a8a8',
    seam: '#d0d0d0',
    linear: true,
  });
}

export function createDustWispTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas2D(size, size);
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

  // Guarantee zero alpha along perimeter so quad edges never clip visibly.
  ctx.clearRect(0, 0, size, 2);
  ctx.clearRect(0, size - 2, size, 2);
  ctx.clearRect(0, 0, 2, size);
  ctx.clearRect(size - 2, 0, 2, size);

  return finalizeSmoothAtmosphereTexture(canvas);
}
