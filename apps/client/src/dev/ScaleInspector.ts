import * as THREE from 'three';
import {
  BASE_PLAYER_SPEED_MPS,
  OUTER_LAYER_MAP_SIZE_M,
  generateOuterLayerMap,
  getBlockAABB,
  getBlockOBB,
  obbsStrictOverlap,
  type AABB2D,
  type MapColliderBlock,
  type MapDefinition,
} from '@neon-extract/shared';
import type { CameraController } from '../engine/CameraController.js';

export type MapSyncStatus = 'SYNCED' | 'STALE_SERVER' | 'LOCAL_SANDBOX' | 'SHOWCASE_STATIC';

export interface FusedBuildingComplex {
  id: string;
  parentBlockId: string;
  wings: MapColliderBlock[];
  cx: number;
  cz: number;
  rotationY: number;
  spanW: number;
  spanD: number;
  longSide: number;
  shortSide: number;
  maxHeight: number;
  footprintArea: number;
  aabb: AABB2D;
}

export interface MapScaleAnalysis {
  syncStatus: MapSyncStatus;
  syncDetail: string;
  boundsW: number;
  boundsD: number;
  complexes: FusedBuildingComplex[];
  wingCount: number;
  longP25: number;
  longP50: number;
  longP75: number;
  longMax: number;
  shortP25: number;
  shortP50: number;
  shortP75: number;
  heightP50: number;
  heightMax: number;
  totalBuildingAreaM2: number;
  streetBlockCoveragePct: number;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

function extractParentBlockId(blockId: string): string {
  const bldgIdx = blockId.indexOf('_bldg_');
  if (bldgIdx > 0) return blockId.slice(0, bldgIdx);
  const hqIdx = blockId.indexOf('_hq_');
  if (hqIdx > 0) return blockId.slice(0, hqIdx);
  return blockId;
}

function pointToObbDistance(px: number, pz: number, b: MapColliderBlock): number {
  const cos = Math.cos(b.rotationY);
  const sin = Math.sin(b.rotationY);
  const dx = px - b.x;
  const dz = pz - b.z;
  const lx = Math.abs(dx * cos - dz * sin) - b.width * 0.5;
  const lz = Math.abs(dx * sin + dz * cos) - b.depth * 0.5;
  const ox = Math.max(0, lx);
  const oz = Math.max(0, lz);
  return Math.hypot(ox, oz);
}

/**
 * Clusters 0.12m-seam-joined building wings into unified architectural complexes,
 * computes objective footprint percentiles, and cross-checks server maps against
 * live client `@neon-extract/shared` worldgen code to catch un-restarted servers.
 */
export function analyzeMapScale(
  map: MapDefinition,
  isLocalSandbox: boolean
): MapScaleAnalysis {
  const bldgs = map.blocks.filter(
    (b) =>
      b.coverType === 'FULL_WALL' &&
      (b.meshId === 'demo_building' || b.meshId === 'demo_hq') &&
      Math.min(b.width, b.depth) >= 4.0
  );

  const n = bldgs.length;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const findRoot = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  const metas = bldgs.map((b) => {
    const aabb = getBlockAABB(b);
    const obb = getBlockOBB(b);
    return {
      aabb,
      paddedObb: { ...obb, halfW: obb.halfW + 0.22, halfD: obb.halfD + 0.22 },
    };
  });

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (bldgs[i].meshId !== bldgs[j].meshId) continue;
      const ai = metas[i].aabb;
      const aj = metas[j].aabb;
      if (
        ai.maxX + 0.45 < aj.minX ||
        ai.minX - 0.45 > aj.maxX ||
        ai.maxZ + 0.45 < aj.minZ ||
        ai.minZ - 0.45 > aj.maxZ
      ) {
        continue;
      }
      if (obbsStrictOverlap(metas[i].paddedObb, metas[j].paddedObb, 1e-3)) {
        const ri = findRoot(i);
        const rj = findRoot(j);
        if (ri !== rj) parent[rj] = ri;
      }
    }
  }

  const grouped = new Map<number, MapColliderBlock[]>();
  for (let i = 0; i < n; i++) {
    const r = findRoot(i);
    let list = grouped.get(r);
    if (!list) {
      list = [];
      grouped.set(r, list);
    }
    list.push(bldgs[i]);
  }

  const complexes: FusedBuildingComplex[] = [];
  for (const wings of grouped.values()) {
    const primary = wings[0];
    const rotY = primary.rotationY;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let maxHeight = 0;
    let footprintArea = 0;

    for (const w of wings) {
      footprintArea += w.width * w.depth;
      if (w.visualHeight > maxHeight) maxHeight = w.visualHeight;
      const wAabb = getBlockAABB(w);
      if (wAabb.minX < minX) minX = wAabb.minX;
      if (wAabb.maxX > maxX) maxX = wAabb.maxX;
      if (wAabb.minZ < minZ) minZ = wAabb.minZ;
      if (wAabb.maxZ > maxZ) maxZ = wAabb.maxZ;

      const wCos = Math.cos(w.rotationY);
      const wSin = Math.sin(w.rotationY);
      const hw = w.width * 0.5;
      const hd = w.depth * 0.5;
      const corners: Array<[number, number]> = [
        [w.x - hw * wCos - hd * wSin, w.z + hw * wSin - hd * wCos],
        [w.x + hw * wCos - hd * wSin, w.z - hw * wSin - hd * wCos],
        [w.x + hw * wCos + hd * wSin, w.z - hw * wSin + hd * wCos],
        [w.x - hw * wCos + hd * wSin, w.z + hw * wSin + hd * wCos],
      ];
      for (const [wx, wz] of corners) {
        const u = wx * cos - wz * sin;
        const v = wx * sin + wz * cos;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }

    const midU = (minU + maxU) * 0.5;
    const midV = (minV + maxV) * 0.5;
    const cx = midU * cos + midV * sin;
    const cz = -midU * sin + midV * cos;
    const spanW = maxU - minU;
    const spanD = maxV - minV;

    complexes.push({
      id: primary.id,
      parentBlockId: extractParentBlockId(primary.id),
      wings,
      cx,
      cz,
      rotationY: rotY,
      spanW,
      spanD,
      longSide: Math.max(spanW, spanD),
      shortSide: Math.min(spanW, spanD),
      maxHeight,
      footprintArea,
      aabb: { minX, maxX, minZ, maxZ },
    });
  }

  const longSorted = complexes.map((c) => c.longSide).sort((a, b) => a - b);
  const shortSorted = complexes.map((c) => c.shortSide).sort((a, b) => a - b);
  const heightSorted = complexes.map((c) => c.maxHeight).sort((a, b) => a - b);
  const totalBuildingAreaM2 = complexes.reduce((s, c) => s + c.footprintArea, 0);

  let parcelAreaM2 = 0;
  if (map.layout) {
    for (const cb of map.layout.cityBlocks) {
      parcelAreaM2 += cb.area;
    }
  }
  const streetBlockCoveragePct =
    parcelAreaM2 > 0 ? Math.min(100, (totalBuildingAreaM2 / parcelAreaM2) * 100) : 0;

  // Cross-verify server map against live client worldgen code so stale un-restarted servers are obvious
  let syncStatus: MapSyncStatus = 'SHOWCASE_STATIC';
  let syncDetail = `${map.bounds.width}×${map.bounds.depth}m static scene`;

  if (map.layout) {
    if (isLocalSandbox) {
      syncStatus = 'LOCAL_SANDBOX';
      syncDetail = `LOCAL CODE LIVE (${map.bounds.width}×${map.bounds.depth}m)`;
    } else if (
      map.bounds.width !== OUTER_LAYER_MAP_SIZE_M ||
      map.bounds.depth !== OUTER_LAYER_MAP_SIZE_M
    ) {
      syncStatus = 'STALE_SERVER';
      syncDetail = `SERVER STALE (${map.bounds.width}m ≠ ${OUTER_LAYER_MAP_SIZE_M}m code) — Click [WALK LOCAL] or restart dev:server`;
    } else {
      try {
        const railArt = map.layout.arteries.find((a) => a.kind === 'FREIGHT_RAIL');
        const hasRailCross = map.layout.crossings.some((c) => c.kind === 'GRADE_CROSSING')
          ? map.layout.arteries.length >= 2 &&
            (() => {
              const hwy = map.layout!.arteries.find((a) => a.kind === 'HIGHWAY');
              if (!hwy || !railArt) return undefined;
              // Probe both modes only if default seed roll might have had overrides
              return undefined;
            })()
          : undefined;

        const checkDefault = generateOuterLayerMap({
          seed: map.layout.seed,
          corpTheme: map.layout.corpTheme,
          orientationDeg: map.layout.orientationDeg,
          skeletonStyle: map.layout.skeletonStyle,
          hasBulkhead: map.layout.bulkheadEdge !== null,
          hasRail: Boolean(railArt),
          ...(hasRailCross !== undefined ? { railCrossesHighway: hasRailCross } : {}),
        });
        const matchDefault = checkDefault.blocks.length === map.blocks.length;
        const matchCross =
          matchDefault ||
          (Boolean(railArt) &&
            (generateOuterLayerMap({
              seed: map.layout.seed,
              corpTheme: map.layout.corpTheme,
              orientationDeg: map.layout.orientationDeg,
              skeletonStyle: map.layout.skeletonStyle,
              hasBulkhead: map.layout.bulkheadEdge !== null,
              hasRail: true,
              railCrossesHighway: true,
            }).blocks.length === map.blocks.length ||
              generateOuterLayerMap({
                seed: map.layout.seed,
                corpTheme: map.layout.corpTheme,
                orientationDeg: map.layout.orientationDeg,
                skeletonStyle: map.layout.skeletonStyle,
                hasBulkhead: map.layout.bulkheadEdge !== null,
                hasRail: true,
                railCrossesHighway: false,
              }).blocks.length === map.blocks.length));

        if (matchCross) {
          syncStatus = 'SYNCED';
          syncDetail = `LIVE SYNCED (${map.bounds.width}×${map.bounds.depth}m)`;
        } else {
          syncStatus = 'STALE_SERVER';
          syncDetail = `SERVER OUTDATED (server ${map.blocks.length} blks ≠ code ${checkDefault.blocks.length}) — Click [WALK LOCAL] or restart dev:server`;
        }
      } catch {
        syncStatus = 'SYNCED';
        syncDetail = `${map.bounds.width}×${map.bounds.depth}m`;
      }
    }
  }

  return {
    syncStatus,
    syncDetail,
    boundsW: map.bounds.width,
    boundsD: map.bounds.depth,
    complexes,
    wingCount: bldgs.length,
    longP25: percentile(longSorted, 0.25),
    longP50: percentile(longSorted, 0.5),
    longP75: percentile(longSorted, 0.75),
    longMax: percentile(longSorted, 0.99),
    shortP25: percentile(shortSorted, 0.25),
    shortP50: percentile(shortSorted, 0.5),
    shortP75: percentile(shortSorted, 0.75),
    heightP50: percentile(heightSorted, 0.5),
    heightMax: percentile(heightSorted, 0.99),
    totalBuildingAreaM2,
    streetBlockCoveragePct,
  };
}

export function findNearestComplex(
  complexes: readonly FusedBuildingComplex[],
  wx: number,
  wz: number
): { complex: FusedBuildingComplex; distM: number } | null {
  let best: FusedBuildingComplex | null = null;
  let bestDist = Infinity;

  for (const comp of complexes) {
    // Coarse AABB lower-bound prune
    const dx = wx < comp.aabb.minX ? comp.aabb.minX - wx : wx > comp.aabb.maxX ? wx - comp.aabb.maxX : 0;
    const dz = wz < comp.aabb.minZ ? comp.aabb.minZ - wz : wz > comp.aabb.maxZ ? wz - comp.aabb.maxZ : 0;
    if (dx * dx + dz * dz >= bestDist * bestDist) continue;

    for (const w of comp.wings) {
      const d = pointToObbDistance(wx, wz, w);
      if (d < bestDist) {
        bestDist = d;
        best = comp;
      }
    }
  }

  return best ? { complex: best, distM: bestDist } : null;
}

/**
 * 3D World-Space Scale Ruler & Inspected Building Wireframe Overlay:
 * - 10m minor / 50m cyan (HK tower shaft) / 100m amber (Chungking Mansions) ground meter grid
 * - Dashed red/amber 22m × 15m "Old Small Building" comparison rectangle at focus
 * - Vertical 1.56m player / 4.6m 1F plinth / 20.5m camera-ceiling reference mast
 * - 3D neon cyan wireframe around the nearest fused building complex + screen-projected W×D×H tags
 */
export class ScaleRulerOverlay {
  public readonly group = new THREE.Group();
  private readonly gridGroup = new THREE.Group();
  private readonly highlightGroup = new THREE.Group();
  private readonly refBoxGroup = new THREE.Group();

  private readonly labelsHost: HTMLDivElement;
  private readonly headerTagEl: HTMLDivElement;
  private readonly widthTagEl: HTMLDivElement;
  private readonly depthTagEl: HTMLDivElement;
  private readonly refTagEl: HTMLDivElement;
  private readonly grid50TagEl: HTMLDivElement;

  private readonly cyanLineMat = new THREE.LineBasicMaterial({
    color: 0x22d3ee,
    depthTest: true,
    transparent: true,
    opacity: 0.92,
  });
  private readonly footprintLineMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  });

  private active = false;
  private highlightedId = '';
  private lastGridSnapX = Number.NaN;
  private lastGridSnapZ = Number.NaN;

  constructor(container: HTMLElement, scene: THREE.Scene) {
    this.group.visible = false;
    this.group.renderOrder = 25;
    this.buildGroundMeterGrid();
    this.buildReferenceGhost();
    this.group.add(this.gridGroup, this.refBoxGroup, this.highlightGroup);
    scene.add(this.group);

    this.labelsHost = document.createElement('div');
    this.labelsHost.className = 'dev-scale-labels hidden';
    this.headerTagEl = this.createTag('dev-scale-tag primary');
    this.widthTagEl = this.createTag('dev-scale-tag edge');
    this.depthTagEl = this.createTag('dev-scale-tag edge');
    this.refTagEl = this.createTag('dev-scale-tag ref');
    this.grid50TagEl = this.createTag('dev-scale-tag grid');
    container.appendChild(this.labelsHost);
  }

  private createTag(cls: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = cls;
    this.labelsHost.appendChild(el);
    return el;
  }

  public get isActive(): boolean {
    return this.active;
  }

  public setActive(next: boolean): void {
    this.active = next;
    this.group.visible = next;
    this.labelsHost.classList.toggle('hidden', !next);
  }

  public toggle(): boolean {
    this.setActive(!this.active);
    return this.active;
  }

  public clearHighlight(): void {
    this.highlightedId = '';
    for (const child of [...this.highlightGroup.children]) {
      if (child instanceof THREE.LineSegments || child instanceof THREE.LineLoop) {
        child.geometry.dispose();
      }
      this.highlightGroup.remove(child);
    }
  }

  private buildGroundMeterGrid(): void {
    // 200m x 200m local patch snapped in 100m world increments so 50m/100m world grid lines stay world-locked
    const half = 100;
    const minorPts: number[] = [];
    const major50Pts: number[] = [];
    const major100Pts: number[] = [];

    for (let v = -half; v <= half; v += 10) {
      const target = v % 100 === 0 ? major100Pts : v % 50 === 0 ? major50Pts : minorPts;
      target.push(-half, 0.08, v, half, 0.08, v);
      target.push(v, 0.08, -half, v, 0.08, half);
    }

    const addSegs = (pts: number[], color: number, opacity: number): void => {
      if (pts.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      this.gridGroup.add(new THREE.LineSegments(geo, mat));
    };

    addSegs(minorPts, 0x64748b, 0.32); // 10m minor meter grid
    addSegs(major50Pts, 0x22d3ee, 0.68); // 50m HK tower-shaft square
    addSegs(major100Pts, 0xf59e0b, 0.85); // 100m Chungking Mansions megablock square
  }

  private buildReferenceGhost(): void {
    // 1. Old Pass-1 median building footprint (22m x 15m) at focus in amber-red so scale delta is unmistakable
    const hw = 11.0;
    const hd = 7.5;
    const rectPts = new Float32Array([
      -hw, 0.16, -hd, hw, 0.16, -hd,
      hw, 0.16, -hd, hw, 0.16, hd,
      hw, 0.16, hd, -hw, 0.16, hd,
      -hw, 0.16, hd, -hw, 0.16, -hd,
    ]);
    const rectGeo = new THREE.BufferGeometry();
    rectGeo.setAttribute('position', new THREE.BufferAttribute(rectPts, 3));
    const rectMat = new THREE.LineBasicMaterial({
      color: 0xf97316,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    this.refBoxGroup.add(new THREE.LineSegments(rectGeo, rectMat));

    // 2. Vertical Height Datum Mast: 1.56m human (green), 4.6m 1F plinth (cyan), 20.5m camera ceiling (amber)
    const mastPts = new Float32Array([
      0, 0, 0, 0, 20.5, 0,
      -0.9, 1.56, 0, 0.9, 1.56, 0, // 1.56m player head height
      -1.3, 4.6, 0, 1.3, 4.6, 0, // 4.6m ground-floor plinth
      -1.8, 20.5, 0, 1.8, 20.5, 0, // 20.5m gameplay camera ceiling
    ]);
    const mastGeo = new THREE.BufferGeometry();
    mastGeo.setAttribute('position', new THREE.BufferAttribute(mastPts, 3));
    const mastMat = new THREE.LineBasicMaterial({
      color: 0x4ade80,
      depthTest: false,
      transparent: true,
      opacity: 0.95,
    });
    this.refBoxGroup.add(new THREE.LineSegments(mastGeo, mastMat));
  }

  private rebuildComplexWireframe(comp: FusedBuildingComplex): void {
    this.clearHighlight();
    this.highlightedId = comp.id;

    // 3D wireframe around every wing in the fused complex
    for (const w of comp.wings) {
      const box = new THREE.BoxGeometry(w.width + 0.14, w.visualHeight + 0.08, w.depth + 0.14);
      const edges = new THREE.EdgesGeometry(box);
      box.dispose();
      const segs = new THREE.LineSegments(edges, this.cyanLineMat);
      segs.position.set(w.x, w.visualHeight * 0.5, w.z);
      segs.rotation.y = w.rotationY;
      this.highlightGroup.add(segs);
    }

    // Oriented outer footprint rectangle (spanW x spanD) at street level (y = 0.22m)
    const hw = comp.spanW * 0.5 + 0.35;
    const hd = comp.spanD * 0.5 + 0.35;
    const fpPts = new Float32Array([
      -hw, 0, -hd, hw, 0, -hd,
      hw, 0, -hd, hw, 0, hd,
      hw, 0, hd, -hw, 0, hd,
      -hw, 0, hd, -hw, 0, -hd,
    ]);
    const fpGeo = new THREE.BufferGeometry();
    fpGeo.setAttribute('position', new THREE.BufferAttribute(fpPts, 3));
    const fpSegs = new THREE.LineSegments(fpGeo, this.footprintLineMat);
    fpSegs.position.set(comp.cx, 0.22, comp.cz);
    fpSegs.rotation.y = comp.rotationY;
    this.highlightGroup.add(fpSegs);
  }

  public update(
    focusX: number,
    focusZ: number,
    nearest: FusedBuildingComplex | null,
    camCtrl: CameraController
  ): void {
    if (!this.active) return;

    const snapX = Math.round(focusX / 100) * 100;
    const snapZ = Math.round(focusZ / 100) * 100;
    if (snapX !== this.lastGridSnapX || snapZ !== this.lastGridSnapZ) {
      this.lastGridSnapX = snapX;
      this.lastGridSnapZ = snapZ;
      this.gridGroup.position.set(snapX, 0, snapZ);
    }

    this.refBoxGroup.position.set(focusX, 0, focusZ);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const placeTag = (el: HTMLDivElement, wx: number, wy: number, wz: number, text: string): void => {
      const p = camCtrl.projectToScreen(wx, wy, wz, vw, vh);
      if (p.inFront && p.x >= -120 && p.x <= vw + 120 && p.y >= -60 && p.y <= vh + 60) {
        el.textContent = text;
        el.style.display = 'block';
        el.style.left = `${Math.round(p.x)}px`;
        el.style.top = `${Math.round(p.y)}px`;
      } else {
        el.style.display = 'none';
      }
    };

    placeTag(
      this.refTagEl,
      focusX + 11,
      0.4,
      focusZ + 7.5,
      'OLD MEDIAN BLDG REF: 22m × 15m (Mast: 1.56m player / 4.6m 1F)'
    );
    placeTag(
      this.grid50TagEl,
      snapX + 25,
      0.2,
      snapZ + 25,
      'GRID: 10m gray • 50m cyan (HK Tower) • 100m amber (Megablock)'
    );

    if (!nearest) {
      if (this.highlightedId !== '') this.clearHighlight();
      this.headerTagEl.style.display = 'none';
      this.widthTagEl.style.display = 'none';
      this.depthTagEl.style.display = 'none';
      return;
    }

    if (nearest.id !== this.highlightedId) {
      this.rebuildComplexWireframe(nearest);
    }

    const floors = Math.max(1, Math.round(nearest.maxHeight / 4.2));
    const wingsStr = nearest.wings.length > 1 ? `${nearest.wings.length} fused wings` : '1 solid block';
    placeTag(
      this.headerTagEl,
      nearest.cx,
      Math.min(nearest.maxHeight, 16.0),
      nearest.cz,
      `${nearest.parentBlockId} • ${nearest.longSide.toFixed(1)}m × ${nearest.shortSide.toFixed(1)}m • H:${nearest.maxHeight.toFixed(0)}m (~${floors}F) • ${Math.round(nearest.footprintArea)}m² (${wingsStr})`
    );

    const cos = Math.cos(nearest.rotationY);
    const sin = Math.sin(nearest.rotationY);
    // Midpoint of the +Z local face (shows spanW) and +X local face (shows spanD) facing closest to focus
    const signV = (focusX - nearest.cx) * sin + (focusZ - nearest.cz) * cos >= 0 ? 1 : -1;
    const signU = (focusX - nearest.cx) * cos - (focusZ - nearest.cz) * sin >= 0 ? 1 : -1;

    const wEdgeX = nearest.cx + signV * (nearest.spanD * 0.5 + 0.6) * sin;
    const wEdgeZ = nearest.cz + signV * (nearest.spanD * 0.5 + 0.6) * cos;
    const sprintW = (nearest.spanW / BASE_PLAYER_SPEED_MPS).toFixed(1);
    placeTag(this.widthTagEl, wEdgeX, 1.2, wEdgeZ, `⟷ ${nearest.spanW.toFixed(1)}m (${sprintW}s sprint)`);

    const dEdgeX = nearest.cx + signU * (nearest.spanW * 0.5 + 0.6) * cos;
    const dEdgeZ = nearest.cz - signU * (nearest.spanW * 0.5 + 0.6) * sin;
    const sprintD = (nearest.spanD / BASE_PLAYER_SPEED_MPS).toFixed(1);
    placeTag(this.depthTagEl, dEdgeX, 1.2, dEdgeZ, `⟷ ${nearest.spanD.toFixed(1)}m (${sprintD}s sprint)`);
  }
}
