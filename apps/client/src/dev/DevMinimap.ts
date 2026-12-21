import {
  CORP_ACCENT_HEX,
  type MapDefinition,
  type StreetBlockLayout,
} from '@neon-extract/shared';
import type { FusedBuildingComplex } from './ScaleInspector.js';

export const MINIMAP_RES = 640;

const BLOCK_LAYOUT_BADGE: Record<StreetBlockLayout, { tag: string; color: string }> = {
  TOWER_BLOCK: { tag: 'TWR', color: '#60a5fa' },
  ALLEY_BLOCK: { tag: 'ALY', color: '#c084fc' },
  WAREHOUSE_YARD: { tag: 'WRH', color: '#fbbf24' },
  AUTO_FILL: { tag: 'AUT', color: '#94a3b8' },
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

interface MinimapTransform {
  hw: number;
  hd: number;
  scale: number;
  sx: (x: number) => number;
  sz: (z: number) => number;
}

function createMinimapTransform(mapDef: MapDefinition): MinimapTransform {
  const hw = mapDef.bounds.width * 0.5;
  const hd = mapDef.bounds.depth * 0.5;
  const scale = MINIMAP_RES / Math.max(mapDef.bounds.width, mapDef.bounds.depth);
  return {
    hw,
    hd,
    scale,
    sx: (x: number) => ((x + hw) / mapDef.bounds.width) * MINIMAP_RES,
    sz: (z: number) => ((z + hd) / mapDef.bounds.depth) * MINIMAP_RES,
  };
}

function tracePoly(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<{ x: number; z: number }>,
  t: MinimapTransform,
  close = true
): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(t.sx(pts[i].x), t.sz(pts[i].z));
    else ctx.lineTo(t.sx(pts[i].x), t.sz(pts[i].z));
  }
  if (close) ctx.closePath();
}

export interface MinimapOverlayState {
  camX: number;
  camZ: number;
  camYaw: number;
  playerPos: { x: number; z: number } | null;
  playerFloor?: number;
  scaleRulerActive: boolean;
  nearestComplex: FusedBuildingComplex | null;
  doorOpenStates?: readonly boolean[];
}

export class DevMinimap {
  private readonly baseCanvas: HTMLCanvasElement;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = MINIMAP_RES;
    this.baseCanvas.height = MINIMAP_RES;
  }

  public rebuildBase(mapDef: MapDefinition): void {
    const ctx = this.baseCanvas.getContext('2d');
    if (!ctx) return;
    const S = MINIMAP_RES;
    const t = createMinimapTransform(mapDef);
    const { hw, hd, sx, sz, scale } = t;

    ctx.fillStyle = '#090d15';
    ctx.fillRect(0, 0, S, S);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    ctx.lineWidth = 1;
    for (let g = -hw + 90; g < hw; g += 90) {
      ctx.beginPath();
      ctx.moveTo(sx(g), 0);
      ctx.lineTo(sx(g), S);
      ctx.stroke();
    }
    for (let g = -hd + 90; g < hd; g += 90) {
      ctx.beginPath();
      ctx.moveTo(0, sz(g));
      ctx.lineTo(S, sz(g));
      ctx.stroke();
    }

    const layout = mapDef.layout;
    if (layout) {
      for (const road of layout.localRoads ?? []) {
        ctx.beginPath();
        ctx.moveTo(sx(road.a.x), sz(road.a.z));
        ctx.lineTo(sx(road.b.x), sz(road.b.z));
        ctx.lineCap = 'butt';
        if (road.kind === 'COLLECTOR') {
          ctx.strokeStyle = '#1b2636';
          ctx.lineWidth = Math.max(2, (road.width + 2.4) * scale);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
          ctx.lineWidth = 0.9;
          ctx.setLineDash([4, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (road.kind === 'LOCAL_STREET') {
          ctx.strokeStyle = '#151f2d';
          ctx.lineWidth = Math.max(1.5, (road.width + 1.2) * scale);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.lineWidth = Math.max(1.4, (road.width + 1.0) * scale);
          ctx.stroke();
        }
      }

      for (const blvd of layout.boulevards ?? []) {
        ctx.beginPath();
        ctx.moveTo(sx(blvd.a.x), sz(blvd.a.z));
        ctx.lineTo(sx(blvd.b.x), sz(blvd.b.z));
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(3, blvd.width * scale + 2);
        ctx.lineCap = 'butt';
        ctx.stroke();

        ctx.strokeStyle = '#162030';
        ctx.lineWidth = Math.max(2, blvd.width * scale);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      for (const art of layout.arteries) {
        tracePoly(ctx, art.points, t, false);
        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#475569' : '#64748b';
        ctx.lineWidth = Math.max(4, art.width * scale + 2.5);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'butt';
        ctx.stroke();

        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#253042' : '#2e2625';
        ctx.lineWidth = Math.max(3, art.width * scale);
        ctx.stroke();

        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#f59e0b' : '#cbd5e1';
        ctx.lineWidth = 1.6;
        ctx.setLineDash(art.kind === 'HIGHWAY' ? [8, 6] : [3, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (layout.evacCheckpoint) {
        const cp = layout.evacCheckpoint;
        ctx.save();
        ctx.translate(sx(cp.x), sz(cp.z));
        ctx.rotate(-cp.rotationY);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(-cp.length * 0.5 * scale, -cp.width * 0.5 * scale, cp.length * scale, cp.width * scale);
        ctx.strokeRect(-cp.length * 0.5 * scale, -cp.width * 0.5 * scale, cp.length * scale, cp.width * scale);
        ctx.setLineDash([]);
        ctx.restore();
      }

      for (const u of layout.cityUtilities) {
        if (u.polygon && u.polygon.length >= 3) {
          tracePoly(ctx, u.polygon, t);
          ctx.fillStyle = 'rgba(251, 146, 60, 0.16)';
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
          ctx.lineWidth = 1;
          ctx.fill();
          ctx.stroke();
        }
        const pr = Math.max(4, (u.pitRadius || u.radius * 0.42) * scale);
        ctx.beginPath();
        ctx.arc(sx(u.x), sz(u.z), pr, 0, Math.PI * 2);
        ctx.fillStyle = u.pitRadius > 0 ? '#020617' : 'rgba(251, 146, 60, 0.45)';
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1.6;
        ctx.fill();
        ctx.stroke();
      }

      for (const pl of layout.plazas ?? []) {
        tracePoly(ctx, pl.polygon, t);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx(pl.x), sz(pl.z), Math.max(4, pl.radius * 0.42 * scale), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      const corpCol = CORP_ACCENT_HEX[layout.corpTheme];
      for (const cb of layout.cityBlocks) {
        tracePoly(ctx, cb.polygon, t);
        if (cb.archetype === 'COMPOUND') {
          const isGiant = cb.compoundTier === 'GIANT';
          const isRare = isGiant || (layout.corpTheme === 'AEGIS' && cb.compoundTier === 'LARGE');
          ctx.fillStyle = isRare ? 'rgba(88, 28, 135, 0.48)' : 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = isRare ? '#f472b6' : corpCol;
          ctx.lineWidth = isRare ? 3.2 : 2.0;
          ctx.fill();
          ctx.stroke();

          for (const g of cb.gates ?? []) {
            ctx.beginPath();
            ctx.arc(sx(g.x), sz(g.z), g.kind === 'BREACH' ? 3.4 : 2.8, 0, Math.PI * 2);
            ctx.fillStyle = g.kind === 'BREACH' ? '#fb923c' : '#22d3ee';
            ctx.fill();
          }

          if (isRare) {
            ctx.fillStyle = '#f9a8d4';
            ctx.font = 'bold 14px Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.fillText(isGiant ? 'GIANT' : 'LARGE', sx(cb.centroid.x), sz(cb.centroid.z) + 5);
          }
        } else {
          if (cb.neighborhood === 'DOWNTOWN') {
            ctx.fillStyle = '#182538';
            ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
          } else if (cb.neighborhood === 'RESIDENTIAL') {
            ctx.fillStyle = '#231f30';
            ctx.strokeStyle = 'rgba(167, 139, 250, 0.5)';
          } else {
            ctx.fillStyle = '#1b2633';
            ctx.strokeStyle = 'rgba(100, 116, 139, 0.5)';
          }
          ctx.lineWidth = 1.1;
          ctx.fill();
          ctx.stroke();
        }
      }

      if (layout.bulkheadEdge === 'N') {
        ctx.fillStyle = '#ff2e4c';
        ctx.fillRect(0, 0, S, 7);
      }
    }

    // Enterable Hot-Spot 0F Floorplates
    for (const eb of mapDef.enterableBuildings ?? []) {
      ctx.save();
      ctx.translate(sx(eb.x), sz(eb.z));
      ctx.rotate(-eb.rotationY);
      const ew = Math.max(4, eb.width * scale);
      const ed = Math.max(4, eb.depth * scale);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-ew * 0.5, -ed * 0.5, ew, ed);
      ctx.strokeRect(-ew * 0.5, -ed * 0.5, ew, ed);
      ctx.restore();
    }

    for (const b of mapDef.blocks) {
      if ((b.floor ?? 0) !== 0) continue;
      if (b.meshId === 'pit_void_barrier') continue;
      if (b.coverType === 'FULL_WALL') {
        const isEnterablePart = b.meshId.startsWith('enterable_');
        if (
          !isEnterablePart &&
          (b.meshId.includes('wall') || b.meshId.includes('bulkhead') || b.meshId.includes('barrier'))
        ) {
          continue;
        }
        ctx.save();
        ctx.translate(sx(b.x), sz(b.z));
        ctx.rotate(-b.rotationY);
        const bw = Math.max(isEnterablePart ? 1.1 : 2.5, b.width * scale);
        const bd = Math.max(isEnterablePart ? 1.1 : 2.5, b.depth * scale);
        ctx.fillStyle = isEnterablePart
          ? b.meshId.includes('core')
            ? '#334155'
            : '#cbd5e1'
          : b.visualHeight >= 42
            ? '#94a3b8'
            : b.visualHeight >= 24
              ? '#64748b'
              : '#475569';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = isEnterablePart ? 0.4 : 0.8;
        ctx.fillRect(-bw * 0.5, -bd * 0.5, bw, bd);
        if (!isEnterablePart) ctx.strokeRect(-bw * 0.5, -bd * 0.5, bw, bd);
        ctx.restore();
      } else if (b.coverType === 'MID_COVER' || b.coverType === 'LOW_COVER' || b.coverType === 'LOW_OBSTACLE') {
        ctx.save();
        ctx.translate(sx(b.x), sz(b.z));
        ctx.rotate(-b.rotationY);
        const bw = Math.max(2.0, b.width * scale);
        const bd = Math.max(1.6, b.depth * scale);
        ctx.fillStyle =
          b.coverType === 'MID_COVER'
            ? '#d97706'
            : b.coverType === 'LOW_COVER'
              ? '#9ca3af'
              : '#64748b';
        ctx.fillRect(-bw * 0.5, -bd * 0.5, bw, bd);
        ctx.restore();
      }
    }

    if (layout) {
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
      ctx.lineWidth = 2.0;
      ctx.setLineDash([5, 4]);
      for (const pipe of layout.overheadPipes) {
        if (pipe.points.length < 2) continue;
        tracePoly(ctx, pipe.points, t, false);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const sb of layout.skybridges ?? []) {
        const ux = Math.cos(sb.rotationY) * sb.length * 0.5;
        const uz = -Math.sin(sb.rotationY) * sb.length * 0.5;
        ctx.strokeStyle = sb.walkable ? '#22d3ee' : '#f8fafc';
        ctx.lineWidth = sb.walkable ? 3.4 : 2.6;
        ctx.beginPath();
        ctx.moveTo(sx(sb.x - ux), sz(sb.z - uz));
        ctx.lineTo(sx(sb.x + ux), sz(sb.z + uz));
        ctx.stroke();
      }

      for (const anc of layout.objectiveAnchors) {
        ctx.beginPath();
        ctx.arc(sx(anc.x), sz(anc.z), Math.max(5, anc.radius * scale), 0, Math.PI * 2);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const cb of layout.cityBlocks) {
        if (cb.archetype === 'COMPOUND') {
          const tier = cb.compoundTier ?? 'STANDARD';
          const tierTag = tier === 'GIANT' ? 'GIANT' : tier === 'LARGE' ? 'LARGE' : 'COMP';
          const shortVar = cb.blockLayoutVariant ? `·${cb.blockLayoutVariant.slice(0, 3)}` : '';
          const label = `${tierTag}${shortVar}`;
          const bx = sx(cb.centroid.x);
          const bz = sz(cb.centroid.z);
          const tw = Math.max(46, label.length * 7 + 8);
          const th = 15;
          const borderCol = tier === 'GIANT' ? '#f472b6' : CORP_ACCENT_HEX[layout.corpTheme];
          ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
          ctx.fillRect(bx - tw * 0.5, bz - th * 0.5, tw, th);
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(bx - tw * 0.5, bz - th * 0.5, tw, th);
          ctx.fillStyle = borderCol;
          ctx.fillText(label, bx, bz + 0.5);
          continue;
        }
        if (!cb.blockLayout) continue;
        const badge = BLOCK_LAYOUT_BADGE[cb.blockLayout];
        if (!badge) continue;
        const bx = sx(cb.centroid.x);
        const bz = sz(cb.centroid.z);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
        ctx.fillRect(bx - 14, bz - 7, 28, 14);
        ctx.strokeStyle = badge.color;
        ctx.lineWidth = 1.0;
        ctx.strokeRect(bx - 14, bz - 7, 28, 14);
        ctx.fillStyle = badge.color;
        ctx.fillText(badge.tag, bx, bz + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
    }

    for (const z of mapDef.zones) {
      ctx.beginPath();
      ctx.arc(sx(z.x), sz(z.z), Math.max(4.5, z.radius * scale), 0, Math.PI * 2);
      if (z.type === 'SPAWN_AIRLOCK') {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
        ctx.strokeStyle = '#4ade80';
      } else if (z.type === 'EXTRACTION_PAD') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.strokeStyle = '#facc15';
      } else {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
        ctx.strokeStyle = '#22d3ee';
      }
      ctx.lineWidth = 1.8;
      ctx.fill();
      ctx.stroke();
    }
  }

  public renderOverlay(mapDef: MapDefinition, state: MinimapOverlayState): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(this.baseCanvas, 0, 0);

    const t = createMinimapTransform(mapDef);
    const { sx, sz, scale } = t;

    const activeFloor = state.playerFloor ?? 0;

    // When player is on an upper floor, overlay that floor's walls on top of the base map
    if (activeFloor > 0) {
      for (const b of mapDef.blocks) {
        if ((b.floor ?? 0) !== activeFloor || b.coverType !== 'FULL_WALL') continue;
        ctx.save();
        ctx.translate(sx(b.x), sz(b.z));
        ctx.rotate(-b.rotationY);
        const bw = Math.max(1.2, b.width * scale);
        const bd = Math.max(1.2, b.depth * scale);
        ctx.fillStyle = b.meshId.includes('core') ? '#475569' : '#38bdf8';
        ctx.fillRect(-bw * 0.5, -bd * 0.5, bw, bd);
        ctx.restore();
      }
    }

    // Draw Elevator & Stairwell transit markers serving activeFloor
    const allTransits =
      mapDef.transits ?? (mapDef.enterableBuildings ?? []).flatMap((eb) => eb.transits ?? []);
    for (const tr of allTransits) {
      if (!tr.floors.includes(activeFloor)) continue;
      ctx.beginPath();
      ctx.arc(sx(tr.x), sz(tr.z), 3.0, 0, Math.PI * 2);
      ctx.fillStyle = tr.kind === 'ELEVATOR' ? '#f43f5e' : '#38bdf8';
      ctx.fill();
    }

    const doors = mapDef.doors ?? [];
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i];
      if (door.floor !== activeFloor) continue;
      const isOpen = state.doorOpenStates ? (state.doorOpenStates[i] ?? door.initiallyOpen) : door.initiallyOpen;
      ctx.save();
      ctx.translate(sx(door.x), sz(door.z));
      ctx.rotate(-door.rotationY);
      const dw = Math.max(2.0, door.width * scale);
      const dd = Math.max(1.3, door.depth * scale * 2.2);
      ctx.fillStyle = isOpen ? '#2dd4bf' : '#f59e0b';
      ctx.fillRect(-dw * 0.5, -dd * 0.5, dw, dd);
      ctx.restore();
    }

    if (state.scaleRulerActive && mapDef.bounds.width > 550) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      const oldHalf = 270;
      ctx.strokeRect(sx(-oldHalf), sz(-oldHalf), 540 * scale, 540 * scale);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText('OLD 540×540m', sx(-oldHalf) + 6, sz(-oldHalf) + 14);
      ctx.restore();
    }

    if (state.nearestComplex && state.scaleRulerActive) {
      const nc = state.nearestComplex;
      ctx.save();
      ctx.translate(sx(nc.cx), sz(nc.cz));
      ctx.rotate(-nc.rotationY);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(
        -nc.spanW * 0.5 * scale - 1.5,
        -nc.spanD * 0.5 * scale - 1.5,
        nc.spanW * scale + 3,
        nc.spanD * scale + 3
      );
      ctx.restore();
    }

    if (state.playerPos) {
      ctx.beginPath();
      ctx.arc(sx(state.playerPos.x), sz(state.playerPos.z), 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();
    }

    const cx = clamp(sx(state.camX), 4, MINIMAP_RES - 4);
    const cz = clamp(sz(state.camZ), 4, MINIMAP_RES - 4);
    const lookAng = Math.atan2(-Math.cos(state.camYaw), -Math.sin(state.camYaw));
    ctx.beginPath();
    ctx.moveTo(cx, cz);
    ctx.arc(cx, cz, 26, lookAng - 0.42, lookAng + 0.42);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 150, 51, 0.22)';
    ctx.fill();

    ctx.strokeStyle = '#ff9633';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cz);
    ctx.lineTo(cx + 8, cz);
    ctx.moveTo(cx, cz - 8);
    ctx.lineTo(cx, cz + 8);
    ctx.stroke();
  }
}
