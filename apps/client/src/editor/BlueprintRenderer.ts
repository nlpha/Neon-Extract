import { getBlockCorners2D, type MapDefinition } from '@neon-extract/shared';
import type { EditorSelection, EditorValidationItem } from './EditorUI.js';

export interface BlueprintRectPreview {
  startX: number;
  startZ: number;
  curX: number;
  curZ: number;
}

export interface BlueprintRenderState {
  map: MapDefinition;
  camX: number;
  camZ: number;
  bpZoom: number;
  validationItems: EditorValidationItem[];
  selection: EditorSelection | null;
  selectionCorners: Array<{ x: number; z: number }>;
  cornerHandles: Array<{ wx: number; wz: number; idx: number }>;
  rectPaintPreview: BlueprintRectPreview | null;
}

export class BlueprintRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(appEl: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'ed-blueprint-canvas';
    appEl.appendChild(this.canvas);
    const bp2d = this.canvas.getContext('2d');
    if (!bp2d) throw new Error('Failed to acquire 2D blueprint context');
    this.ctx = bp2d;
  }

  public setVisible(visible: boolean): void {
    this.canvas.style.display = visible ? 'block' : 'none';
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  }

  public draw(state: BlueprintRenderState): void {
    const {
      map,
      camX,
      camZ,
      bpZoom,
      validationItems,
      selection,
      selectionCorners,
      cornerHandles,
      rectPaintPreview,
    } = state;

    const ctx = this.ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scale = bpZoom * dpr;
    const cx = w * 0.5;
    const cy = h * 0.5;

    const toPx = (wx: number, wz: number): [number, number] => [
      cx + (wx - camX) * scale,
      cy + (wz - camZ) * scale,
    ];

    ctx.fillStyle = '#090d13';
    ctx.fillRect(0, 0, w, h);

    // Map bounds
    const hw = map.bounds.width * 0.5;
    const hd = map.bounds.depth * 0.5;
    const [bx0, bz0] = toPx(-hw, -hd);
    const [bx1, bz1] = toPx(hw, hd);

    // 10m grid lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -hw; x <= hw; x += 10) {
      const [px] = toPx(x, 0);
      ctx.moveTo(px, bz0);
      ctx.lineTo(px, bz1);
    }
    for (let z = -hd; z <= hd; z += 10) {
      const [, pz] = toPx(0, z);
      ctx.moveTo(bx0, pz);
      ctx.lineTo(bx1, pz);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 150, 51, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx0, bz0, bx1 - bx0, bz1 - bz0);

    // Districts
    const tierColors = [
      '',
      'rgba(148,163,184,0.10)',
      'rgba(56,189,248,0.12)',
      'rgba(255,150,51,0.14)',
      'rgba(255,46,76,0.16)',
    ];
    const tierStrokes = ['', '#64748b', '#38bdf8', '#ff9633', '#ff2e4c'];
    for (const d of map.districts ?? []) {
      const [x0, z0] = toPx(d.bounds.minX, d.bounds.minZ);
      const [x1, z1] = toPx(d.bounds.maxX, d.bounds.maxZ);
      ctx.fillStyle = tierColors[d.dangerTier] ?? tierColors[1];
      ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
      ctx.strokeStyle = tierStrokes[d.dangerTier] ?? '#64748b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
      ctx.setLineDash([]);
      ctx.fillStyle = tierStrokes[d.dangerTier];
      ctx.font = `${Math.round(11 * dpr)}px Consolas, monospace`;
      ctx.fillText(`${d.name} [T${d.dangerTier}]`, x0 + 6, z0 + 14 * dpr);
    }

    // Reserved Mega Building Pads
    for (const p of map.reservedMegaBuildings ?? []) {
      const [x0, z0] = toPx(p.x - p.width * 0.5, p.z - p.depth * 0.5);
      const pw = p.width * scale;
      const pd = p.depth * scale;
      ctx.fillStyle = 'rgba(255, 150, 51, 0.14)';
      ctx.fillRect(x0, z0, pw, pd);
      ctx.strokeStyle = '#ff9633';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, z0, pw, pd);
      ctx.fillStyle = '#ffd1a1';
      ctx.font = `${Math.round(10 * dpr)}px Consolas, monospace`;
      ctx.fillText(`PAD: ${p.buildingId} (${p.entrySides.join(',')})`, x0 + 4, z0 + 13 * dpr);
    }

    // Blocks (FULL_WALL + rotated OBB covers)
    for (const b of map.blocks) {
      const corners = getBlockCorners2D(b);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const [px, pz] = toPx(corners[i].x, corners[i].z);
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.closePath();

      if (b.coverType === 'FULL_WALL') {
        ctx.fillStyle = 'rgba(71, 85, 105, 0.85)';
        ctx.strokeStyle = '#cbd5e1';
      } else if (b.coverType === 'MID_COVER') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.strokeStyle = '#38bdf8';
      } else if (b.coverType === 'LOW_COVER') {
        ctx.fillStyle = 'rgba(255, 150, 51, 0.42)';
        ctx.strokeStyle = '#ff9633';
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.strokeStyle = '#94a3b8';
      }
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();

      // Orientation tick on non-wall blocks
      if (b.coverType !== 'FULL_WALL') {
        const [ocx, ocz] = toPx(b.x, b.z);
        const [ofx, ofz] = toPx(
          b.x + Math.cos(b.rotationY) * (b.width * 0.45),
          b.z - Math.sin(b.rotationY) * (b.width * 0.45)
        );
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(ocx, ocz);
        ctx.lineTo(ofx, ofz);
        ctx.stroke();
      }
    }

    // Zones
    for (const z of map.zones) {
      const [zx, zz] = toPx(z.x, z.z);
      const rPx = z.radius * scale;
      ctx.beginPath();
      ctx.arc(zx, zz, rPx, 0, Math.PI * 2);
      ctx.fillStyle =
        z.type === 'SPAWN_AIRLOCK'
          ? 'rgba(34, 197, 94, 0.25)'
          : z.type === 'EXTRACTION_PAD'
            ? 'rgba(255, 150, 51, 0.28)'
            : 'rgba(56, 189, 248, 0.28)';
      ctx.strokeStyle =
        z.type === 'SPAWN_AIRLOCK'
          ? '#22c55e'
          : z.type === 'EXTRACTION_PAD'
            ? '#ff9633'
            : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `${Math.round(10 * dpr)}px Consolas, monospace`;
      ctx.fillText(z.id, zx + rPx + 4, zz + 4);
    }

    // Loot spawns
    for (const ls of map.lootSpawns) {
      const [lx, lz] = toPx(ls.x, ls.z);
      ctx.beginPath();
      ctx.arc(lx, lz, Math.max(3, 0.6 * scale), 0, Math.PI * 2);
      ctx.fillStyle = ls.tier === 3 ? '#ff2e4c' : ls.tier === 2 ? '#ff9633' : '#38bdf8';
      ctx.fill();
    }

    // Red validation markers
    for (const item of validationItems) {
      if (item.x === undefined || item.z === undefined) continue;
      const [ex, ez] = toPx(item.x, item.z);
      ctx.strokeStyle = '#ff2e4c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ex, ez, 14 * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Active selection + corner handles
    if (selection && selectionCorners.length === 4) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const [px, pz] = toPx(selectionCorners[i].x, selectionCorners[i].z);
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.closePath();
      ctx.stroke();
      for (const hPt of cornerHandles) {
        const [hx, hz] = toPx(hPt.wx, hPt.wz);
        ctx.fillStyle = '#ff9633';
        ctx.fillRect(hx - 4 * dpr, hz - 4 * dpr, 8 * dpr, 8 * dpr);
      }
    }

    // Rect drag preview
    if (rectPaintPreview) {
      const minX = Math.min(rectPaintPreview.startX, rectPaintPreview.curX);
      const maxX = Math.max(rectPaintPreview.startX, rectPaintPreview.curX);
      const minZ = Math.min(rectPaintPreview.startZ, rectPaintPreview.curZ);
      const maxZ = Math.max(rectPaintPreview.startZ, rectPaintPreview.curZ);
      const [rx0, rz0] = toPx(minX, minZ);
      const [rx1, rz1] = toPx(maxX, maxZ);
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 2;
      ctx.fillRect(rx0, rz0, rx1 - rx0, rz1 - rz0);
      ctx.strokeRect(rx0, rz0, rx1 - rx0, rz1 - rz0);
    }
  }
}
