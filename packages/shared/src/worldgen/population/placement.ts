import {
  circleIntersectsOBB,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  minDistToPolygonEdges,
  paddedObbOverlap,
  pointInConvexPolygon,
  pointInPolygon,
  type AABB2D,
  type OBB2D,
} from '../../geometry.js';
import type {
  CompoundGate,
  CoverType,
  MapColliderBlock,
  Vec2,
} from '../../mapSchema.js';
import { HALF_SIZE, pick, randRange, round2, type Rng } from '../primitives.js';

export const SEAM = 0.12;

export interface PlacedEntry {
  block: MapColliderBlock;
  aabb: AABB2D;
  obb: OBB2D;
}

export type DensityTier = 'HIGH' | 'MEDIUM' | 'LOW';

export interface CoverTemplate {
  meshId: string;
  coverType: 'MID_COVER' | 'LOW_COVER' | 'LOW_OBSTACLE';
  width: number;
  depth: number;
  visualHeight: number;
}

export const CONNECTOR_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.8, depth: 2.2, visualHeight: 2.1 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.0, depth: 1.8, visualHeight: 1.95 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.8, depth: 1.4, visualHeight: 1.2 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.1, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.6, depth: 1.1, visualHeight: 1.05 },
];

export const COMPOUND_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.2, depth: 2.4, visualHeight: 2.2 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.2, depth: 2.0, visualHeight: 2.0 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.8, depth: 1.1, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 4.4, depth: 1.5, visualHeight: 1.2 },
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 6.4, depth: 2.6, visualHeight: 2.55 },
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 4.8, depth: 2.2, visualHeight: 2.1 },
];

export const ALLEY_UTILITY_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.8, depth: 1.25, visualHeight: 2.25 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.2, depth: 1.3, visualHeight: 2.45 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.05, visualHeight: 1.15 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.8, depth: 1.1, visualHeight: 1.2 },
];

export const SHIPPING_CONTAINER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 6.0, depth: 2.4, visualHeight: 2.45 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 5.6, depth: 2.35, visualHeight: 2.35 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 6.4, depth: 2.45, visualHeight: 2.55 },
];

export interface LocalFrame {
  cx: number;
  cz: number;
  rotY: number;
  cos: number;
  sin: number;
}

export interface LocalBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface InscribedRect {
  frame: LocalFrame;
  spanU: number;
  spanV: number;
}

export interface CandidatePlacement {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  area: number;
}

export interface BlockSpec {
  id: string;
  meshId: string;
  visualHeight: number;
  coverType: CoverType;
}

export interface PlaceOverrides {
  wallClearance?: number;
  coverClearance?: number;
  gateClearance?: number;
  seamPartnerIds?: ReadonlySet<string>;
  coverToWallClearance?: number;
}

export function dominantEdgeRotationY(poly: readonly Vec2[]): number {
  let bestLenSq = -1;
  let bestDx = 1;
  let bestDz = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq > bestLenSq) {
      bestLenSq = lenSq;
      bestDx = dx;
      bestDz = dz;
    }
  }
  const len = Math.sqrt(Math.max(1e-8, bestLenSq));
  let rotY = Math.atan2(-(bestDz / len), bestDx / len);
  if (rotY > Math.PI * 0.5) rotY -= Math.PI;
  if (rotY < -Math.PI * 0.5) rotY += Math.PI;
  return round2(rotY);
}

export function makeFrame(cx: number, cz: number, rotY: number): LocalFrame {
  return {
    cx,
    cz,
    rotY,
    cos: Math.cos(rotY),
    sin: Math.sin(rotY),
  };
}

export function toWorld(frame: LocalFrame, lx: number, lz: number): Vec2 {
  return {
    x: round2(frame.cx + lx * frame.cos + lz * frame.sin),
    z: round2(frame.cz - lx * frame.sin + lz * frame.cos),
  };
}

export function toLocal(frame: LocalFrame, wx: number, wz: number): Vec2 {
  const dx = wx - frame.cx;
  const dz = wz - frame.cz;
  return {
    x: dx * frame.cos - dz * frame.sin,
    z: dx * frame.sin + dz * frame.cos,
  };
}

export function obbFitsInsideSimplePolygon(
  x: number,
  z: number,
  width: number,
  depth: number,
  rotationY: number,
  poly: readonly Vec2[],
  isConvex: boolean,
  edgeMargin: number
): boolean {
  const corners = getBlockCorners2D({
    x,
    z,
    width: isConvex ? width + 0.24 : width,
    depth: isConvex ? depth + 0.24 : depth,
    rotationY,
  });

  for (const c of corners) {
    if (
      c.x < -HALF_SIZE + 1.5 ||
      c.x > HALF_SIZE - 1.5 ||
      c.z < -HALF_SIZE + 1.5 ||
      c.z > HALF_SIZE - 1.5
    ) {
      return false;
    }
    if (isConvex) {
      if (!pointInConvexPolygon(c.x, c.z, poly, 1e-3)) return false;
    } else {
      if (!pointInPolygon(c.x, c.z, poly)) return false;
      if (minDistToPolygonEdges(c.x, c.z, poly) < edgeMargin) return false;
    }
  }

  if (!isConvex) {
    if (!pointInPolygon(x, z, poly) || minDistToPolygonEdges(x, z, poly) < edgeMargin) {
      return false;
    }
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (!pointInPolygon(mx, mz, poly) || minDistToPolygonEdges(mx, mz, poly) < edgeMargin) {
        return false;
      }
    }
  }

  return true;
}

export function isClearOfGates(
  x: number,
  z: number,
  width: number,
  depth: number,
  rotationY: number,
  gates: readonly CompoundGate[] | undefined,
  minClearance: number
): boolean {
  if (!gates || gates.length === 0 || minClearance <= 0) return true;
  const obb = getBlockOBB({ x, z, width, depth, rotationY });
  for (const g of gates) {
    if (circleIntersectsOBB(g.x, g.z, minClearance, obb)) return false;
  }
  return true;
}

export function hasPlacedOverlap(
  cand: MapColliderBlock,
  placed: readonly PlacedEntry[],
  resolvePad: (existing: PlacedEntry) => number
): boolean {
  const candOBB = getBlockOBB(cand);
  const candAABB = getBlockAABB(cand);

  for (const existing of placed) {
    const pad = resolvePad(existing);
    if (
      candAABB.maxX + pad <= existing.aabb.minX ||
      candAABB.minX - pad >= existing.aabb.maxX ||
      candAABB.maxZ + pad <= existing.aabb.minZ ||
      candAABB.minZ - pad >= existing.aabb.maxZ
    ) {
      continue;
    }
    if (paddedObbOverlap(candOBB, existing.obb, pad)) {
      return true;
    }
  }
  return false;
}

export function hasOverlap(
  cand: MapColliderBlock,
  placed: readonly PlacedEntry[],
  wallClearance: number,
  coverClearance: number,
  seamPartnerIds?: ReadonlySet<string>,
  coverToWallClearance?: number
): boolean {
  const isWall = cand.coverType === 'FULL_WALL';
  return hasPlacedOverlap(cand, placed, (existing) => {
    const isSeamPartner = seamPartnerIds !== undefined && seamPartnerIds.has(existing.block.id);
    if (isSeamPartner) return 0.04;
    const existingIsWall = existing.block.coverType === 'FULL_WALL';
    if (isWall && existingIsWall) return wallClearance;
    return isWall !== existingIsWall ? (coverToWallClearance ?? coverClearance) : coverClearance;
  });
}

export interface BlockPlacerConfig {
  poly: readonly Vec2[];
  isConvex: boolean;
  edgeMargin: number;
  gates?: readonly CompoundGate[];
  gateClearance: number;
  placed: readonly PlacedEntry[];
  wallClearance: number;
  coverClearance: number;
  minDim: number;
  commitBlock: (block: MapColliderBlock) => void;
}

export type BuildingPlaceFn = (
  lu: number,
  lv: number,
  w: number,
  d: number,
  visualHeight: number,
  seamPartnerIds?: ReadonlySet<string>
) => MapColliderBlock | null;

/** Stateful local-frame block committer replacing 14–16 parameter placement calls. */
export class BlockPlacer {
  constructor(private readonly cfg: BlockPlacerConfig) {}

  public createBuildingPlacer(
    subFrame: LocalFrame,
    idPrefix: string,
    localBuildings: MapColliderBlock[],
    meshId = 'demo_building'
  ): BuildingPlaceFn {
    let seq = 1;
    return (lu, lv, w, d, visualHeight, seamPartnerIds) => {
      const blk = this.place(
        subFrame,
        lu,
        lv,
        w,
        d,
        0,
        { id: `${idPrefix}${seq}`, meshId, visualHeight, coverType: 'FULL_WALL' },
        seamPartnerIds ? { seamPartnerIds } : undefined
      );
      if (blk) {
        seq++;
        localBuildings.push(blk);
      }
      return blk;
    };
  }

  public place(
    subFrame: LocalFrame,
    lu: number,
    lv: number,
    width: number,
    depth: number,
    rotOffset: number,
    spec: BlockSpec,
    overrides?: PlaceOverrides
  ): MapColliderBlock | null {
    const w = round2(width);
    const d = round2(depth);
    if (w < this.cfg.minDim || d < this.cfg.minDim) return null;
    const wp = toWorld(subFrame, lu, lv);
    const rotY = round2(subFrame.rotY + rotOffset);
    const cand: MapColliderBlock = {
      id: spec.id,
      meshId: spec.meshId,
      x: wp.x,
      z: wp.z,
      width: w,
      depth: d,
      visualHeight: round2(spec.visualHeight),
      rotationY: rotY,
      coverType: spec.coverType,
    };
    if (
      !obbFitsInsideSimplePolygon(
        cand.x,
        cand.z,
        cand.width,
        cand.depth,
        cand.rotationY,
        this.cfg.poly,
        this.cfg.isConvex,
        this.cfg.edgeMargin
      )
    ) {
      return null;
    }
    const gateClear = overrides?.gateClearance ?? this.cfg.gateClearance;
    if (!isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, this.cfg.gates, gateClear)) {
      return null;
    }
    if (
      hasOverlap(
        cand,
        this.cfg.placed,
        overrides?.wallClearance ?? this.cfg.wallClearance,
        overrides?.coverClearance ?? this.cfg.coverClearance,
        overrides?.seamPartnerIds,
        overrides?.coverToWallClearance
      )
    ) {
      return null;
    }
    this.cfg.commitBlock(cand);
    return cand;
  }
}

/**
 * Resolves a block layout variant directly from `requested` when it belongs to `thresholds`,
 * otherwise rolls against ascending `[cumulativeCutoff, variant]` thresholds (always consuming 1 rng() call).
 */
export function selectLayoutVariant<T extends string>(
  requested: string | undefined,
  thresholds: ReadonlyArray<readonly [number, T]>,
  rng: Rng
): T {
  const rawRoll = rng();
  if (requested !== undefined) {
    for (const [, variant] of thresholds) {
      if (variant === requested) return variant;
    }
  }
  for (const [cutoff, variant] of thresholds) {
    if (rawRoll < cutoff) return variant;
  }
  return thresholds[thresholds.length - 1][1];
}

export interface ContainerYardOptions {
  minSpan?: number;
  laneRange: readonly [number, number];
  maxRows: number;
  maxCols: number;
  colStep: number;
  colSpanPad: number;
  skipChance: number;
  skipOnlyIfCellsAbove?: number;
  placeContainer: (lu: number, lv: number, rotOffset: number) => void;
  cornerPiers?: {
    inset: number;
    minAlongOffset: number;
    minAcrossOffset: number;
    placePier: (lu: number, lv: number) => void;
  };
}

export function placeContainerYard(
  minU: number,
  maxU: number,
  minV: number,
  maxV: number,
  rng: Rng,
  opts: ContainerYardOptions
): void {
  const spanU = maxU - minU;
  const spanV = maxV - minV;
  const minSpan = opts.minSpan ?? 8.5;
  if (spanU < minSpan || spanV < minSpan) return;

  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;
  const rowsAlongU = spanU >= spanV;
  const alongSpan = rowsAlongU ? spanU : spanV;
  const acrossSpan = rowsAlongU ? spanV : spanU;

  const laneW = round2(randRange(rng, opts.laneRange[0], opts.laneRange[1]));
  const contD = 2.4;
  const rowPitch = contD + laneW;
  const rowCount = Math.max(1, Math.min(opts.maxRows, Math.floor((acrossSpan + laneW) / rowPitch)));
  const totAcross = rowCount * contD + (rowCount - 1) * laneW;

  const colCount = Math.max(
    1,
    Math.min(opts.maxCols, Math.floor((alongSpan + opts.colSpanPad) / opts.colStep))
  );
  const startAlong = -((colCount - 1) * opts.colStep) * 0.5;
  const allowSkip =
    opts.skipOnlyIfCellsAbove === undefined || rowCount * colCount > opts.skipOnlyIfCellsAbove;

  for (let r = 0; r < rowCount; r++) {
    const acrossOff = -totAcross * 0.5 + contD * 0.5 + r * rowPitch;
    for (let c = 0; c < colCount; c++) {
      if (allowSkip && rng() < opts.skipChance) continue;
      const alongOff = startAlong + c * opts.colStep;
      opts.placeContainer(
        midU + (rowsAlongU ? alongOff : acrossOff),
        midV + (rowsAlongU ? acrossOff : alongOff),
        rowsAlongU ? 0 : Math.PI * 0.5
      );
    }
  }

  if (opts.cornerPiers) {
    const { inset, minAlongOffset, minAcrossOffset, placePier } = opts.cornerPiers;
    const pierAlong = Math.max(minAlongOffset, alongSpan * 0.5 - inset);
    const pierAcross = Math.max(minAcrossOffset, acrossSpan * 0.5 - inset);
    for (const sA of [-1, 1]) {
      for (const sB of [-1, 1]) {
        placePier(
          midU + (rowsAlongU ? sA * pierAlong : sB * pierAcross),
          midV + (rowsAlongU ? sB * pierAcross : sA * pierAlong)
        );
      }
    }
  }
}

export interface SteppedTowerOptions {
  centerU: number;
  centerV: number;
  effU: number;
  effV: number;
  towerU: number;
  towerV: number;
  minWingSpan: number;
  towerHeightRange: readonly [number, number];
  podiumHeightRange: readonly [number, number];
  shoulderHeight: (podiumH: number, rng: Rng) => number;
  placeBuilding: BuildingPlaceFn;
}

export function placeSteppedTowerFootprint(
  rng: Rng,
  opts: SteppedTowerOptions
): boolean {
  const { centerU, centerV, effU, effV, towerU, towerV, minWingSpan, placeBuilding } = opts;
  const podiumAV = round2(effV - towerV - SEAM);
  const shoulderU = round2(effU - towerU - SEAM);
  if (podiumAV < minWingSpan || shoulderU < minWingSpan) return false;

  const flipU = rng() < 0.5 ? 1 : -1;
  const flipV = rng() < 0.5 ? 1 : -1;
  const seamIds = new Set<string>();

  const towerCenterU = centerU + flipU * (effU * 0.5 - towerU * 0.5);
  const towerCenterV = centerV + flipV * (effV * 0.5 - towerV * 0.5);
  const tower = placeBuilding(
    towerCenterU,
    towerCenterV,
    towerU,
    towerV,
    randRange(rng, opts.towerHeightRange[0], opts.towerHeightRange[1])
  );
  if (!tower) return false;
  seamIds.add(tower.id);

  const podiumH = randRange(rng, opts.podiumHeightRange[0], opts.podiumHeightRange[1]);
  const podiumA = placeBuilding(
    centerU,
    centerV - flipV * (effV * 0.5 - podiumAV * 0.5),
    effU,
    podiumAV,
    podiumH,
    seamIds
  );
  if (podiumA) seamIds.add(podiumA.id);

  const shoulderH = opts.shoulderHeight(podiumH, rng);
  const shoulder = placeBuilding(
    centerU - flipU * (effU * 0.5 - shoulderU * 0.5),
    towerCenterV,
    shoulderU,
    towerV,
    shoulderH,
    seamIds
  );
  if (shoulder) seamIds.add(shoulder.id);
  return true;
}

export function orientInscribedRect(
  cx: number,
  cz: number,
  rotY: number,
  width: number,
  depth: number
): InscribedRect {
  if (depth > width) {
    return {
      frame: makeFrame(cx, cz, round2(rotY + Math.PI * 0.5)),
      spanU: depth,
      spanV: width,
    };
  }
  return {
    frame: makeFrame(cx, cz, rotY),
    spanU: width,
    spanV: depth,
  };
}

export function findBestInscribedBuilding(
  poly: readonly Vec2[],
  isConvex: boolean,
  edgeMargin: number,
  frame: LocalFrame,
  lb: LocalBounds,
  placed: readonly PlacedEntry[],
  gates: readonly CompoundGate[] | undefined,
  opts: {
    gridSteps: number;
    maxW: number;
    maxD: number;
    minDim: number;
    maxAspect?: number;
    gateClearance: number;
    wallClearance: number;
    coverClearance: number;
  }
): CandidatePlacement | null {
  const {
    gridSteps,
    maxW,
    maxD,
    minDim,
    maxAspect = 3.2,
    gateClearance,
    wallClearance,
    coverClearance,
  } = opts;
  const spanX = lb.maxX - lb.minX;
  const spanZ = lb.maxZ - lb.minZ;
  if (spanX < minDim || spanZ < minDim) return null;

  const sizeCandidates: Array<[number, number]> = [];
  const stepFactors = [1.0, 0.88, 0.76, 0.64, 0.52, 0.42, 0.34, 0.26, 0.2];
  const capW = Math.min(maxW, spanX);
  const capD = Math.min(maxD, spanZ);
  for (const wf of stepFactors) {
    const w = round2(capW * wf);
    if (w < minDim) continue;
    for (const df of stepFactors) {
      const d = round2(capD * df);
      if (d < minDim) continue;
      if (Math.max(w, d) / Math.min(w, d) > maxAspect) continue;
      sizeCandidates.push([w, d]);
    }
  }
  sizeCandidates.sort((a, b) => b[0] * b[1] - a[0] * a[1]);

  const samplePoints: Vec2[] = [];
  for (let ix = 0; ix < gridSteps; ix++) {
    const tx = (ix + 0.5) / gridSteps;
    const lx = lb.minX + spanX * tx;
    for (let iz = 0; iz < gridSteps; iz++) {
      const tz = (iz + 0.5) / gridSteps;
      const lz = lb.minZ + spanZ * tz;
      const wp = toWorld(frame, lx, lz);
      const inside = isConvex
        ? pointInConvexPolygon(wp.x, wp.z, poly, 0.35)
        : pointInPolygon(wp.x, wp.z, poly) && minDistToPolygonEdges(wp.x, wp.z, poly) >= edgeMargin;
      if (inside) samplePoints.push(wp);
    }
  }
  if (samplePoints.length === 0) return null;

  let best: CandidatePlacement | null = null;
  const rotY = frame.rotY;

  for (const [w, d] of sizeCandidates) {
    const area = w * d;
    if (best && area <= best.area) break;

    for (const pt of samplePoints) {
      if (!obbFitsInsideSimplePolygon(pt.x, pt.z, w, d, rotY, poly, isConvex, edgeMargin)) continue;
      if (!isClearOfGates(pt.x, pt.z, w, d, rotY, gates, gateClearance)) continue;

      const probe: MapColliderBlock = {
        id: '_probe',
        meshId: 'demo_building',
        x: pt.x,
        z: pt.z,
        width: w,
        depth: d,
        visualHeight: 20,
        rotationY: rotY,
        coverType: 'FULL_WALL',
      };
      if (hasOverlap(probe, placed, wallClearance, coverClearance)) continue;

      best = { x: pt.x, z: pt.z, width: w, depth: d, rotationY: rotY, area };
      break;
    }
  }

  return best;
}

export function findLargestInscribedRect(
  innerPoly: readonly Vec2[],
  frame: LocalFrame,
  lb: LocalBounds
): InscribedRect | null {
  const fullW = round2(lb.maxX - lb.minX);
  const fullD = round2(lb.maxZ - lb.minZ);
  if (fullW < 12 || fullD < 12) return null;

  const midWorld = toWorld(frame, (lb.minX + lb.maxX) * 0.5, (lb.minZ + lb.maxZ) * 0.5);
  if (obbFitsInsideSimplePolygon(midWorld.x, midWorld.z, fullW, fullD, frame.rotY, innerPoly, true, 0)) {
    return orientInscribedRect(midWorld.x, midWorld.z, frame.rotY, fullW, fullD);
  }

  const fit = findBestInscribedBuilding(innerPoly, true, 0, frame, lb, [], undefined, {
    gridSteps: 7,
    maxW: fullW,
    maxD: fullD,
    minDim: 12,
    maxAspect: 6.0,
    gateClearance: 0,
    wallClearance: 0,
    coverClearance: 0,
  });
  if (!fit) return null;
  return orientInscribedRect(fit.x, fit.z, frame.rotY, fit.width, fit.depth);
}

export function placeBuildingConnectorCover(
  blockId: string,
  localBuildings: readonly MapColliderBlock[],
  poly: readonly Vec2[],
  isConvex: boolean,
  edgeMargin: number,
  gates: readonly CompoundGate[] | undefined,
  templates: readonly CoverTemplate[],
  maxCount: number,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  if (localBuildings.length === 0 || maxCount <= 0) return;

  let coverSeq = 1;
  let placedCount = 0;

  for (let i = 0; i < localBuildings.length && placedCount < maxCount; i++) {
    for (let j = i + 1; j < localBuildings.length && placedCount < maxCount; j++) {
      const a = localBuildings[i];
      const b = localBuildings[j];
      if (Math.hypot(b.x - a.x, b.z - a.z) > 34) continue;

      const tmpl = pick(templates, rng);
      const cand: MapColliderBlock = {
        id: `${blockId}_cov_${coverSeq}`,
        meshId: tmpl.meshId,
        x: round2((a.x + b.x) * 0.5),
        z: round2((a.z + b.z) * 0.5),
        width: tmpl.width,
        depth: tmpl.depth,
        visualHeight: tmpl.visualHeight,
        rotationY: round2(a.rotationY + (rng() < 0.5 ? 0 : Math.PI * 0.5)),
        coverType: tmpl.coverType,
      };
      if (
        obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, poly, isConvex, edgeMargin) &&
        isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, gates, 5.5) &&
        !hasOverlap(cand, placed, 1.8, 1.8)
      ) {
        commitBlock(cand);
        coverSeq++;
        placedCount++;
      }
    }
  }

  for (let i = 0; i < localBuildings.length && placedCount < maxCount; i++) {
    const b = localBuildings[i];
    const bFrame = makeFrame(b.x, b.z, b.rotationY);
    const sideOffsets: Array<[number, number, number]> = [
      [0, b.depth * 0.5 + 2.6, b.rotationY],
      [0, -(b.depth * 0.5 + 2.6), b.rotationY],
      [b.width * 0.5 + 2.6, 0, b.rotationY + Math.PI * 0.5],
      [-(b.width * 0.5 + 2.6), 0, b.rotationY + Math.PI * 0.5],
    ];
    for (const [lx, lz, rot] of sideOffsets) {
      if (placedCount >= maxCount) break;
      if (rng() > 0.55) continue;
      const tmpl = pick(templates, rng);
      const wp = toWorld(bFrame, lx, lz);
      const cand: MapColliderBlock = {
        id: `${blockId}_cov_${coverSeq}`,
        meshId: tmpl.meshId,
        x: wp.x,
        z: wp.z,
        width: tmpl.width,
        depth: tmpl.depth,
        visualHeight: tmpl.visualHeight,
        rotationY: round2(rot),
        coverType: tmpl.coverType,
      };
      if (
        obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, poly, isConvex, edgeMargin) &&
        isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, gates, 5.5) &&
        !hasOverlap(cand, placed, 1.6, 2.0)
      ) {
        commitBlock(cand);
        coverSeq++;
        placedCount++;
      }
    }
  }
}
