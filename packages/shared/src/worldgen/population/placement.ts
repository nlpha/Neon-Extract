import {
  circleIntersectsOBB,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  getPolygonAABB,
  minDistToPolygonEdges,
  obbsStrictOverlap,
  pointInConvexPolygon,
  pointInPolygon,
  type AABB2D,
  type OBB2D,
} from '../../geometry.js';
import type {
  CityBlock,
  CompoundGate,
  CoverType,
  MapColliderBlock,
} from '../../mapSchema.js';
import type { Vec2 } from '../../mathTypes.js';
import { HALF_SIZE, pick, randRange, round2, type Rng } from '../primitives.js';

export interface PlacedEntry {
  block: MapColliderBlock;
  aabb: AABB2D;
  obb: OBB2D;
}

export type DensityTier = 'HIGH' | 'MEDIUM' | 'LOW';

export interface CoverTemplate {
  meshId: string;
  coverType: 'MID_COVER' | 'LOW_COVER';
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

export const SERVICE_TRENCH_UTILITY_TEMPLATES: readonly CoverTemplate[] = [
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

export function localBoundsOf(localPoly: readonly Vec2[]): LocalBounds {
  return getPolygonAABB(localPoly);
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
  const obb: OBB2D = {
    cx: x,
    cz: z,
    halfW: width * 0.5,
    halfD: depth * 0.5,
    rotationY,
    cos: Math.cos(rotationY),
    sin: Math.sin(rotationY),
  };
  for (const g of gates) {
    if (circleIntersectsOBB(g.x, g.z, minClearance, obb)) return false;
  }
  return true;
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
  const candOBB = getBlockOBB(cand);
  const candAABB = getBlockAABB(cand);

  for (const existing of placed) {
    const isSeamPartner = seamPartnerIds !== undefined && seamPartnerIds.has(existing.block.id);
    const existingIsWall = existing.block.coverType === 'FULL_WALL';
    const pad = isSeamPartner
      ? 0.04
      : isWall && existingIsWall
        ? wallClearance
        : isWall !== existingIsWall
          ? (coverToWallClearance ?? coverClearance)
          : coverClearance;
    if (
      candAABB.maxX + pad <= existing.aabb.minX ||
      candAABB.minX - pad >= existing.aabb.maxX ||
      candAABB.maxZ + pad <= existing.aabb.minZ ||
      candAABB.minZ - pad >= existing.aabb.maxZ
    ) {
      continue;
    }
    const paddedCand: OBB2D = {
      ...candOBB,
      halfW: candOBB.halfW + pad * 0.5,
      halfD: candOBB.halfD + pad * 0.5,
    };
    const paddedExisting: OBB2D = {
      ...existing.obb,
      halfW: existing.obb.halfW + pad * 0.5,
      halfD: existing.obb.halfD + pad * 0.5,
    };
    if (obbsStrictOverlap(paddedCand, paddedExisting, 1e-3)) {
      return true;
    }
  }
  return false;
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

/** Stateful local-frame block committer replacing 14–16 parameter placement calls. */
export class BlockPlacer {
  constructor(private readonly cfg: BlockPlacerConfig) {}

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

export function orientInscribedRect(
  cx: number,
  cz: number,
  rotY: number,
  width: number,
  depth: number
): InscribedRect {
  if (depth > width) {
    const r = round2(rotY + Math.PI * 0.5);
    return {
      frame: { cx, cz, rotY: r, cos: Math.cos(r), sin: Math.sin(r) },
      spanU: depth,
      spanV: width,
    };
  }
  return {
    frame: { cx, cz, rotY, cos: Math.cos(rotY), sin: Math.sin(rotY) },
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

export function findCompoundCoreRect(
  cb: CityBlock,
  frame: LocalFrame,
  lb: LocalBounds,
  placed: readonly PlacedEntry[],
  edgeMargin: number
): InscribedRect | null {
  const spanX = lb.maxX - lb.minX;
  const spanZ = lb.maxZ - lb.minZ;
  const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
    gridSteps: 8,
    maxW: Math.min(spanX, 175),
    maxD: Math.min(spanZ, 132),
    minDim: 24,
    maxAspect: 4.0,
    gateClearance: 5.5,
    wallClearance: 2.8,
    coverClearance: 1.8,
  });
  if (!fit) return null;
  return orientInscribedRect(fit.x, fit.z, fit.rotationY, fit.width, fit.depth);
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
    const cos = Math.cos(b.rotationY);
    const sin = Math.sin(b.rotationY);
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
      const cand: MapColliderBlock = {
        id: `${blockId}_cov_${coverSeq}`,
        meshId: tmpl.meshId,
        x: round2(b.x + lx * cos + lz * sin),
        z: round2(b.z - lx * sin + lz * cos),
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

export function placeSteppedCitadelAt(
  placer: BlockPlacer,
  subFrame: LocalFrame,
  centerU: number,
  centerV: number,
  effU: number,
  effV: number,
  towerMinH: number,
  towerMaxH: number,
  rng: Rng,
  localBuildings: MapColliderBlock[],
  nextHqId: () => string
): boolean {
  const seam = 0.12;
  const coreSide = Math.min(effU * 0.62, effV * 0.64, 54.0);
  const towerU = round2(Math.max(18.0, Math.min(effU - 8.5, coreSide * randRange(rng, 0.94, 1.1))));
  const towerV = round2(Math.max(16.0, Math.min(effV - 8.5, coreSide * randRange(rng, 0.9, 1.08))));
  const podAV = round2(effV - towerV - seam);
  const shU = round2(effU - towerU - seam);
  if (podAV < 6.0 || shU < 6.0) return false;

  const flipU = rng() < 0.5 ? 1 : -1;
  const flipV = rng() < 0.5 ? 1 : -1;
  const seamIds = new Set<string>();

  const tU = centerU + flipU * (effU * 0.5 - towerU * 0.5);
  const tV = centerV + flipV * (effV * 0.5 - towerV * 0.5);
  const tower = placer.place(subFrame, tU, tV, towerU, towerV, 0, {
    id: nextHqId(),
    meshId: 'demo_hq',
    visualHeight: randRange(rng, towerMinH, towerMaxH),
    coverType: 'FULL_WALL',
  });
  if (!tower) return false;
  localBuildings.push(tower);
  seamIds.add(tower.id);

  const podH = randRange(rng, 28.0, 44.0);
  const podA = placer.place(
    subFrame,
    centerU,
    centerV - flipV * (effV * 0.5 - podAV * 0.5),
    effU,
    podAV,
    0,
    { id: nextHqId(), meshId: 'demo_hq', visualHeight: podH, coverType: 'FULL_WALL' },
    { seamPartnerIds: seamIds }
  );
  if (podA) {
    localBuildings.push(podA);
    seamIds.add(podA.id);
  }

  const sh = placer.place(
    subFrame,
    centerU - flipU * (effU * 0.5 - shU * 0.5),
    tV,
    shU,
    towerV,
    0,
    {
      id: nextHqId(),
      meshId: 'demo_hq',
      visualHeight: randRange(rng, 52.0, 88.0),
      coverType: 'FULL_WALL',
    },
    { seamPartnerIds: seamIds }
  );
  if (sh) {
    localBuildings.push(sh);
    seamIds.add(sh.id);
  }
  return true;
}

/** Places a single row of wall-hugging utility cover along a service trench axis. */
export function placeTrenchUtilityCover(
  placer: BlockPlacer,
  subFrame: LocalFrame,
  opts: {
    axis: 'U' | 'V';
    positions: readonly number[];
    trenchCenter: number;
    trenchWidth: number;
    sideSignStart?: number;
    rng: Rng;
    nextCovId: () => string;
  }
): void {
  const { axis, positions, trenchCenter, trenchWidth, rng, nextCovId } = opts;
  const startSign = opts.sideSignStart ?? 1;
  for (let i = 0; i < positions.length; i++) {
    const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
    if (trenchWidth - tmpl.depth - 0.3 < 2.2) continue;
    const wallSide = (i % 2 === 0 ? 1 : -1) * startSign;
    const hugOffset = wallSide * (trenchWidth * 0.5 - tmpl.depth * 0.5 - 0.3);
    const lu = axis === 'U' ? positions[i] : trenchCenter + hugOffset;
    const lv = axis === 'U' ? trenchCenter + hugOffset : positions[i];
    const rotOffset = axis === 'U' ? 0 : Math.PI * 0.5;
    placer.place(
      subFrame,
      lu,
      lv,
      tmpl.width,
      tmpl.depth,
      rotOffset,
      {
        id: nextCovId(),
        meshId: tmpl.meshId,
        visualHeight: tmpl.visualHeight,
        coverType: tmpl.coverType,
      },
      { wallClearance: 0.25, coverClearance: 1.8, coverToWallClearance: 0.25 }
    );
  }
}

/** Places a grid of shipping containers inside a rectangular yard region. */
export function placeContainerRows(
  placer: BlockPlacer,
  subFrame: LocalFrame,
  opts: {
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    laneW: number;
    longGap: number;
    skipChance: number;
    rng: Rng;
    nextCovId: () => string;
    wallClearance?: number;
    coverClearance?: number;
    coverToWallClearance?: number;
  }
): void {
  const {
    minU,
    maxU,
    minV,
    maxV,
    laneW,
    longGap,
    skipChance,
    rng,
    nextCovId,
    wallClearance = 1.6,
    coverClearance = 1.2,
    coverToWallClearance = 1.6,
  } = opts;
  const rowPitch = 2.4 + laneW;
  for (let rv = minV + 1.4; rv <= maxV - 1.4; rv += rowPitch) {
    let ru = minU + 3.2;
    while (ru <= maxU - 3.2) {
      const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
      if (rng() > skipChance) {
        placer.place(
          subFrame,
          ru,
          rv,
          tmpl.width,
          tmpl.depth,
          0,
          {
            id: nextCovId(),
            meshId: tmpl.meshId,
            visualHeight: tmpl.visualHeight,
            coverType: tmpl.coverType,
          },
          { wallClearance, coverClearance, coverToWallClearance }
        );
      }
      ru += tmpl.width + longGap;
    }
  }
}
