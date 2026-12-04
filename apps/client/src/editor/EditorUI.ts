import {
  OCTANT_ROTATIONS,
  type CardinalSide,
  type CoverType,
  type MapDefinition,
  type MapValidationResult,
  type OctantRotationY,
} from '@neon-extract/shared';
import { ASSET_PRESETS, EDITOR_PREFABS } from './EditorPrefabs.js';

export type EditorTool =
  | { kind: 'select' }
  | { kind: 'district_rect' }
  | { kind: 'pad_rect' }
  | { kind: 'zone'; zoneType: 'SPAWN_AIRLOCK' | 'EXTRACTION_PAD' | 'RD_VAULT' }
  | { kind: 'loot'; tier: 1 | 2 | 3 }
  | { kind: 'asset'; meshId: string }
  | { kind: 'prefab'; prefabId: string };

export type EditorSelection =
  | { kind: 'block'; index: number }
  | { kind: 'zone'; index: number }
  | { kind: 'loot'; index: number }
  | { kind: 'district'; index: number }
  | { kind: 'pad'; index: number };

export interface EditorValidationItem {
  message: string;
  x?: number;
  z?: number;
}

export interface EditorUICallbacks {
  onToggleView: () => void;
  onToggleLighting: () => void;
  onToggleSnap: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onValidate: () => void;
  onSave: () => void;
  onPlaytest: () => void;
  onSelectTool: (tool: EditorTool) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRotateSelection: () => void;
  onMutateMap: (fn: (map: MapDefinition) => void, rebuildScene?: boolean) => void;
  onFocusPoint: (x: number, z: number) => void;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export class EditorUI {
  private readonly root: HTMLElement;
  private readonly cb: EditorUICallbacks;

  private readonly topbarEl: HTMLElement;
  private readonly leftEl: HTMLElement;
  private readonly rightEl: HTMLElement;
  private readonly playtestBarEl: HTMLElement;
  private readonly toastEl: HTMLElement;

  private readonly viewBtn: HTMLButtonElement;
  private readonly lightBtn: HTMLButtonElement;
  private readonly snapBtn: HTMLButtonElement;
  private readonly coordsEl: HTMLElement;
  private readonly toolHostEl: HTMLElement;
  private readonly inspectorEl: HTMLElement;
  private readonly validationEl: HTMLElement;
  private toastTimer: number | null = null;

  constructor(container: HTMLElement, cb: EditorUICallbacks) {
    this.cb = cb;
    this.root = document.createElement('div');
    this.root.id = 'ed-root';
    this.root.innerHTML = `
      <div class="ed-topbar" id="ed-topbar">
        <span class="ed-brand">SECTOR 09 // MAP EDITOR</span>
        <button type="button" class="ed-btn active" id="ed-btn-view">VIEW: 3D [TAB]</button>
        <button type="button" class="ed-btn active" id="ed-btn-light">LIGHT: FULL-BRIGHT [V]</button>
        <button type="button" class="ed-btn" id="ed-btn-snap">SNAP: 1.0m</button>
        <div class="ed-sep"></div>
        <button type="button" class="ed-btn" id="ed-btn-undo" title="Ctrl+Z">UNDO</button>
        <button type="button" class="ed-btn" id="ed-btn-redo" title="Ctrl+Y">REDO</button>
        <div class="ed-sep"></div>
        <button type="button" class="ed-btn" id="ed-btn-validate">VALIDATE</button>
        <button type="button" class="ed-btn amber" id="ed-btn-save">SAVE JSON</button>
        <button type="button" class="ed-btn amber" id="ed-btn-playtest">PLAYTEST HERE</button>
        <span class="ed-coords" id="ed-coords">CAM (0.0, 0.0)</span>
      </div>

      <div class="ed-toast hidden" id="ed-toast"></div>

      <div class="ed-sidebar left" id="ed-left">
        <div class="ed-scroll" id="ed-tools-scroll"></div>
      </div>

      <div class="ed-sidebar right" id="ed-right">
        <div class="ed-scroll" id="ed-inspector"></div>
        <div class="ed-validation-box" id="ed-validation"></div>
      </div>

      <div class="ed-playtest-bar hidden" id="ed-playtest-bar">
        <span style="color:#ff9633;font-weight:700;">PLAYTEST MODE</span>
        <span style="font-size:11px;color:#93a4b8;">WASD Move &bull; Q/E Rotate &bull; V Toggle FOV/Full-Bright</span>
        <button type="button" class="ed-btn amber" id="ed-btn-exit-playtest">EXIT PLAYTEST [ESC]</button>
      </div>
    `;
    container.appendChild(this.root);

    this.topbarEl = this.root.querySelector('#ed-topbar')!;
    this.leftEl = this.root.querySelector('#ed-left')!;
    this.rightEl = this.root.querySelector('#ed-right')!;
    this.playtestBarEl = this.root.querySelector('#ed-playtest-bar')!;
    this.toastEl = this.root.querySelector('#ed-toast')!;

    this.viewBtn = this.root.querySelector('#ed-btn-view')!;
    this.lightBtn = this.root.querySelector('#ed-btn-light')!;
    this.snapBtn = this.root.querySelector('#ed-btn-snap')!;
    this.coordsEl = this.root.querySelector('#ed-coords')!;
    this.toolHostEl = this.root.querySelector('#ed-tools-scroll')!;
    this.inspectorEl = this.root.querySelector('#ed-inspector')!;
    this.validationEl = this.root.querySelector('#ed-validation')!;

    this.viewBtn.addEventListener('click', () => this.cb.onToggleView());
    this.lightBtn.addEventListener('click', () => this.cb.onToggleLighting());
    this.snapBtn.addEventListener('click', () => this.cb.onToggleSnap());
    this.root.querySelector('#ed-btn-undo')!.addEventListener('click', () => this.cb.onUndo());
    this.root.querySelector('#ed-btn-redo')!.addEventListener('click', () => this.cb.onRedo());
    this.root.querySelector('#ed-btn-validate')!.addEventListener('click', () => this.cb.onValidate());
    this.root.querySelector('#ed-btn-save')!.addEventListener('click', () => this.cb.onSave());
    this.root.querySelector('#ed-btn-playtest')!.addEventListener('click', () => this.cb.onPlaytest());
    this.root
      .querySelector('#ed-btn-exit-playtest')!
      .addEventListener('click', () => this.cb.onPlaytest());

    this.renderPalette({ kind: 'select' });
  }

  public setPlaytestMode(active: boolean): void {
    this.topbarEl.classList.toggle('ed-hidden', active);
    this.leftEl.classList.toggle('ed-hidden', active);
    this.rightEl.classList.toggle('ed-hidden', active);
    this.playtestBarEl.classList.toggle('hidden', !active);
  }

  public updateToolbar(
    viewMode: '3d' | 'blueprint',
    lighting: 'fullbright' | 'noir',
    snapM: number
  ): void {
    this.viewBtn.textContent = viewMode === '3d' ? 'VIEW: 3D [TAB]' : 'VIEW: BLUEPRINT [TAB]';
    this.viewBtn.classList.toggle('active', viewMode === 'blueprint');
    this.lightBtn.textContent =
      lighting === 'fullbright' ? 'LIGHT: FULL-BRIGHT [V]' : 'LIGHT: NOIR FOV [V]';
    this.lightBtn.classList.toggle('active', lighting === 'noir');
    this.snapBtn.textContent = `SNAP: ${snapM.toFixed(1)}m`;
  }

  public updateCoords(camX: number, camZ: number, cursorX: number, cursorZ: number): void {
    this.coordsEl.textContent = `CAM (${camX.toFixed(1)}, ${camZ.toFixed(1)}) | PTR (${cursorX.toFixed(1)}, ${cursorZ.toFixed(1)})`;
  }

  public showToast(msg: string, isError = false): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.toggle('error', isError);
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 3200);
  }

  public renderPalette(activeTool: EditorTool): void {
    const isSel = (t: EditorTool): boolean => JSON.stringify(t) === JSON.stringify(activeTool);

    const basicTools: Array<{ label: string; tool: EditorTool }> = [
      { label: 'Select / Move', tool: { kind: 'select' } },
      { label: 'District Rect', tool: { kind: 'district_rect' } },
      { label: 'Reserved Pad', tool: { kind: 'pad_rect' } },
      { label: 'Spawn Airlock', tool: { kind: 'zone', zoneType: 'SPAWN_AIRLOCK' } },
      { label: 'Extract Pad', tool: { kind: 'zone', zoneType: 'EXTRACTION_PAD' } },
      { label: 'R&D Vault', tool: { kind: 'zone', zoneType: 'RD_VAULT' } },
      { label: 'Loot T1', tool: { kind: 'loot', tier: 1 } },
      { label: 'Loot T2', tool: { kind: 'loot', tier: 2 } },
      { label: 'Loot T3', tool: { kind: 'loot', tier: 3 } },
    ];

    const renderGroup = (title: string, items: typeof ASSET_PRESETS) => `
      <div>
        <div class="ed-section-title">${title}</div>
        <div class="ed-list">
          ${items
            .map((a) => {
              const t: EditorTool = { kind: 'asset', meshId: a.meshId };
              return `<button type="button" class="ed-item-btn ${isSel(t) ? 'active' : ''}" data-tool='${escapeHtml(JSON.stringify(t))}'>
                <span>${escapeHtml(a.label)}</span>
                <span class="ed-tag">${a.width}x${a.depth}</span>
              </button>`;
            })
            .join('')}
        </div>
      </div>
    `;

    this.toolHostEl.innerHTML = `
      <div>
        <div class="ed-section-title">Tools &amp; Zones</div>
        <div class="ed-tool-grid">
          ${basicTools
            .map(
              (b) =>
                `<button type="button" class="ed-btn ${isSel(b.tool) ? 'active' : ''}" data-tool='${escapeHtml(JSON.stringify(b.tool))}'>${escapeHtml(b.label)}</button>`
            )
            .join('')}
        </div>
      </div>

      <div>
        <div class="ed-section-title">Compound Prefabs</div>
        <div class="ed-list">
          ${EDITOR_PREFABS.map((p) => {
            const t: EditorTool = { kind: 'prefab', prefabId: p.id };
            return `<button type="button" class="ed-item-btn ${isSel(t) ? 'active' : ''}" title="${escapeHtml(p.description)}" data-tool='${escapeHtml(JSON.stringify(t))}'>
              <span>${escapeHtml(p.label)}</span>
              <span class="ed-tag">STAMP</span>
            </button>`;
          }).join('')}
        </div>
      </div>

      ${renderGroup(
        'Buildings (FULL_WALL)',
        ASSET_PRESETS.filter((a) => a.coverType === 'FULL_WALL')
      )}
      ${renderGroup(
        'Mid Cover & Vehicles',
        ASSET_PRESETS.filter((a) => a.coverType === 'MID_COVER')
      )}
      ${renderGroup(
        'Low Cover',
        ASSET_PRESETS.filter((a) => a.coverType === 'LOW_COVER')
      )}
    `;

    this.toolHostEl.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const parsed = JSON.parse(btn.dataset.tool!) as EditorTool;
        this.cb.onSelectTool(parsed);
      });
    });
  }

  public renderInspector(map: MapDefinition, selection: EditorSelection | null): void {
    if (!selection) {
      this.inspectorEl.innerHTML = `
        <div>
          <div class="ed-section-title">Sector Summary</div>
          <div style="font-size:11px;line-height:1.65;color:#aeb8c4;">
            <div>Map: <strong style="color:#fff;">${escapeHtml(map.id)}</strong> (v${map.version})</div>
            <div>Bounds: ${map.bounds.width}m &times; ${map.bounds.depth}m</div>
            <div>Blocks: ${map.blocks.length}</div>
            <div>Zones: ${map.zones.length}</div>
            <div>Loot Spawns: ${map.lootSpawns.length}</div>
            <div>Districts: ${map.districts?.length ?? 0}</div>
            <div>Reserved Pads: ${map.reservedMegaBuildings?.length ?? 0}</div>
          </div>
        </div>
        <div>
          <div class="ed-section-title">Controls</div>
          <div style="font-size:10px;line-height:1.7;color:#8fa0b3;">
            <div><strong style="color:#d2dae2;">WASD + Shift</strong>: Fly / Fast 35 m/s</div>
            <div><strong style="color:#d2dae2;">Q/E or MMB</strong>: Rotate Camera Yaw</div>
            <div><strong style="color:#d2dae2;">Wheel</strong>: Zoom Height / Blueprint</div>
            <div><strong style="color:#d2dae2;">Tab</strong>: 3D &harr; 2D Blueprint</div>
            <div><strong style="color:#d2dae2;">V</strong>: Full-Bright &harr; Noir FOV</div>
            <div><strong style="color:#d2dae2;">Drag</strong>: Move / Corner Resize</div>
            <div><strong style="color:#d2dae2;">R</strong>: Rotate (45&deg; cover, 90&deg; wall)</div>
            <div><strong style="color:#d2dae2;">Ctrl+D / Del</strong>: Duplicate / Delete</div>
            <div><strong style="color:#d2dae2;">Ctrl+Z / Ctrl+Y</strong>: Undo / Redo</div>
          </div>
        </div>
      `;
      return;
    }

    if (selection.kind === 'block') {
      const b = map.blocks[selection.index];
      if (!b) return;
      const deg = Math.round((b.rotationY * 180) / Math.PI);
      const meshOptions = Array.from(
        new Set([...ASSET_PRESETS.map((a) => a.meshId), b.meshId])
      );
      this.inspectorEl.innerHTML = `
        <div>
          <div class="ed-section-title">Block Inspector</div>
          <div class="ed-form-grid">
            <label>ID</label><input class="ed-input" id="ed-f-id" value="${escapeHtml(b.id)}">
            <label>Mesh</label>
            <select class="ed-select" id="ed-f-mesh">
              ${meshOptions.map((m) => `<option value="${escapeHtml(m)}" ${m === b.meshId ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
            </select>
            <label>Cover Type</label>
            <select class="ed-select" id="ed-f-cover">
              ${(['FULL_WALL', 'MID_COVER', 'LOW_COVER', 'DECOR_ONLY'] as CoverType[])
                .map((c) => `<option value="${c}" ${c === b.coverType ? 'selected' : ''}>${c}</option>`)
                .join('')}
            </select>
            <label>Center X</label><input class="ed-input" type="number" step="0.5" id="ed-f-x" value="${b.x}">
            <label>Center Z</label><input class="ed-input" type="number" step="0.5" id="ed-f-z" value="${b.z}">
            <label>Width</label><input class="ed-input" type="number" step="0.5" min="0.5" id="ed-f-w" value="${b.width}">
            <label>Depth</label><input class="ed-input" type="number" step="0.5" min="0.5" id="ed-f-d" value="${b.depth}">
            <label>Height</label><input class="ed-input" type="number" step="0.1" min="0.5" id="ed-f-h" value="${b.visualHeight}">
            <label>Rotation</label>
            <select class="ed-select" id="ed-f-rot">
              ${OCTANT_ROTATIONS.map((r, k) => {
                const label = `${k * 45}°`;
                const disabled = b.coverType === 'FULL_WALL' && k !== 0 && k !== 2 ? 'disabled' : '';
                const sel = Math.abs(b.rotationY - r) < 1e-3 ? 'selected' : '';
                return `<option value="${r}" ${sel} ${disabled}>${label}</option>`;
              }).join('')}
            </select>
          </div>
          <div style="font-size:10px;color:#8fa0b3;margin-top:6px;">Current Angle: ${deg}&deg;</div>
          <div class="ed-row-actions">
            <button type="button" class="ed-btn" id="ed-sel-rot">ROTATE [R]</button>
            <button type="button" class="ed-btn" id="ed-sel-dup">DUPLICATE</button>
            <button type="button" class="ed-btn danger" id="ed-sel-del">DELETE</button>
          </div>
        </div>
      `;

      const idx = selection.index;
      this.bindText('#ed-f-id', (val) => {
        this.cb.onMutateMap((m) => {
          m.blocks[idx].id = val.trim() || m.blocks[idx].id;
        }, false);
      });
      this.bindSelect('#ed-f-mesh', (val) => {
        this.cb.onMutateMap((m) => {
          m.blocks[idx].meshId = val;
        }, true);
      });
      this.bindSelect('#ed-f-cover', (val) => {
        this.cb.onMutateMap((m) => {
          const blk = m.blocks[idx];
          blk.coverType = val as CoverType;
          if (blk.coverType === 'FULL_WALL') {
            blk.rotationY = Math.abs(blk.rotationY - Math.PI / 2) < 0.4 ? (Math.PI / 2 as OctantRotationY) : 0;
            if (blk.visualHeight < 3.0) blk.visualHeight = 10;
          } else if (blk.coverType === 'MID_COVER') {
            blk.visualHeight = Math.max(1.5, Math.min(2.8, blk.visualHeight));
          } else if (blk.coverType === 'LOW_COVER') {
            blk.visualHeight = Math.max(0.85, Math.min(1.35, blk.visualHeight));
          }
        }, true);
      });
      this.bindNumber('#ed-f-x', (v) => this.cb.onMutateMap((m) => (m.blocks[idx].x = v), true));
      this.bindNumber('#ed-f-z', (v) => this.cb.onMutateMap((m) => (m.blocks[idx].z = v), true));
      this.bindNumber('#ed-f-w', (v) =>
        this.cb.onMutateMap((m) => (m.blocks[idx].width = Math.max(0.5, v)), true)
      );
      this.bindNumber('#ed-f-d', (v) =>
        this.cb.onMutateMap((m) => (m.blocks[idx].depth = Math.max(0.5, v)), true)
      );
      this.bindNumber('#ed-f-h', (v) =>
        this.cb.onMutateMap((m) => (m.blocks[idx].visualHeight = Math.max(0.5, v)), true)
      );
      this.bindSelect('#ed-f-rot', (val) => {
        this.cb.onMutateMap((m) => {
          m.blocks[idx].rotationY = Number(val) as OctantRotationY;
        }, true);
      });
      this.inspectorEl.querySelector('#ed-sel-rot')!.addEventListener('click', () => this.cb.onRotateSelection());
      this.inspectorEl.querySelector('#ed-sel-dup')!.addEventListener('click', () => this.cb.onDuplicate());
      this.inspectorEl.querySelector('#ed-sel-del')!.addEventListener('click', () => this.cb.onDelete());
      return;
    }

    if (selection.kind === 'zone') {
      const z = map.zones[selection.index];
      if (!z) return;
      const idx = selection.index;
      this.inspectorEl.innerHTML = `
        <div>
          <div class="ed-section-title">Zone Inspector</div>
          <div class="ed-form-grid">
            <label>ID</label><input class="ed-input" id="ed-f-id" value="${escapeHtml(z.id)}">
            <label>Type</label>
            <select class="ed-select" id="ed-f-ztype">
              ${(['SPAWN_AIRLOCK', 'EXTRACTION_PAD', 'RD_VAULT'] as const)
                .map((t) => `<option value="${t}" ${t === z.type ? 'selected' : ''}>${t}</option>`)
                .join('')}
            </select>
            <label>X</label><input class="ed-input" type="number" step="0.5" id="ed-f-x" value="${z.x}">
            <label>Z</label><input class="ed-input" type="number" step="0.5" id="ed-f-z" value="${z.z}">
            <label>Radius</label><input class="ed-input" type="number" step="0.5" min="1" id="ed-f-r" value="${z.radius}">
          </div>
          <div class="ed-row-actions">
            <button type="button" class="ed-btn" id="ed-sel-dup">DUPLICATE</button>
            <button type="button" class="ed-btn danger" id="ed-sel-del">DELETE</button>
          </div>
        </div>
      `;
      this.bindText('#ed-f-id', (val) => this.cb.onMutateMap((m) => (m.zones[idx].id = val || m.zones[idx].id), false));
      this.bindSelect('#ed-f-ztype', (val) =>
        this.cb.onMutateMap((m) => (m.zones[idx].type = val as typeof z.type), true)
      );
      this.bindNumber('#ed-f-x', (v) => this.cb.onMutateMap((m) => (m.zones[idx].x = v), true));
      this.bindNumber('#ed-f-z', (v) => this.cb.onMutateMap((m) => (m.zones[idx].z = v), true));
      this.bindNumber('#ed-f-r', (v) =>
        this.cb.onMutateMap((m) => (m.zones[idx].radius = Math.max(1, v)), true)
      );
      this.inspectorEl.querySelector('#ed-sel-dup')!.addEventListener('click', () => this.cb.onDuplicate());
      this.inspectorEl.querySelector('#ed-sel-del')!.addEventListener('click', () => this.cb.onDelete());
      return;
    }

    if (selection.kind === 'loot') {
      const ls = map.lootSpawns[selection.index];
      if (!ls) return;
      const idx = selection.index;
      this.inspectorEl.innerHTML = `
        <div>
          <div class="ed-section-title">Loot Spawn #${idx}</div>
          <div class="ed-form-grid">
            <label>X</label><input class="ed-input" type="number" step="0.5" id="ed-f-x" value="${ls.x}">
            <label>Z</label><input class="ed-input" type="number" step="0.5" id="ed-f-z" value="${ls.z}">
            <label>Tier</label>
            <select class="ed-select" id="ed-f-tier">
              ${([1, 2, 3] as const)
                .map((t) => `<option value="${t}" ${t === ls.tier ? 'selected' : ''}>Tier ${t}</option>`)
                .join('')}
            </select>
          </div>
          <div class="ed-row-actions">
            <button type="button" class="ed-btn" id="ed-sel-dup">DUPLICATE</button>
            <button type="button" class="ed-btn danger" id="ed-sel-del">DELETE</button>
          </div>
        </div>
      `;
      this.bindNumber('#ed-f-x', (v) => this.cb.onMutateMap((m) => (m.lootSpawns[idx].x = v), false));
      this.bindNumber('#ed-f-z', (v) => this.cb.onMutateMap((m) => (m.lootSpawns[idx].z = v), false));
      this.bindSelect('#ed-f-tier', (val) =>
        this.cb.onMutateMap((m) => (m.lootSpawns[idx].tier = Number(val) as 1 | 2 | 3), false)
      );
      this.inspectorEl.querySelector('#ed-sel-dup')!.addEventListener('click', () => this.cb.onDuplicate());
      this.inspectorEl.querySelector('#ed-sel-del')!.addEventListener('click', () => this.cb.onDelete());
      return;
    }

    if (selection.kind === 'district' && map.districts) {
      const d = map.districts[selection.index];
      if (!d) return;
      const idx = selection.index;
      this.inspectorEl.innerHTML = `
        <div>
          <div class="ed-section-title">District Inspector</div>
          <div class="ed-form-grid">
            <label>ID</label><input class="ed-input" id="ed-f-id" value="${escapeHtml(d.id)}">
            <label>Name</label><input class="ed-input" id="ed-f-name" value="${escapeHtml(d.name)}">
            <label>Danger</label>
            <select class="ed-select" id="ed-f-dtier">
              ${([1, 2, 3, 4] as const)
                .map((t) => `<option value="${t}" ${t === d.dangerTier ? 'selected' : ''}>Tier ${t}</option>`)
                .join('')}
            </select>
            <label>Min X</label><input class="ed-input" type="number" step="1" id="ed-f-minx" value="${d.bounds.minX}">
            <label>Max X</label><input class="ed-input" type="number" step="1" id="ed-f-maxx" value="${d.bounds.maxX}">
            <label>Min Z</label><input class="ed-input" type="number" step="1" id="ed-f-minz" value="${d.bounds.minZ}">
            <label>Max Z</label><input class="ed-input" type="number" step="1" id="ed-f-maxz" value="${d.bounds.maxZ}">
          </div>
          <div class="ed-row-actions">
            <button type="button" class="ed-btn danger" id="ed-sel-del">DELETE</button>
          </div>
        </div>
      `;
      this.bindText('#ed-f-id', (val) =>
        this.cb.onMutateMap((m) => (m.districts![idx].id = val || m.districts![idx].id), false)
      );
      this.bindText('#ed-f-name', (val) =>
        this.cb.onMutateMap((m) => (m.districts![idx].name = val || m.districts![idx].name), false)
      );
      this.bindSelect('#ed-f-dtier', (val) =>
        this.cb.onMutateMap((m) => (m.districts![idx].dangerTier = Number(val) as 1 | 2 | 3 | 4), false)
      );
      this.bindNumber('#ed-f-minx', (v) =>
        this.cb.onMutateMap((m) => (m.districts![idx].bounds.minX = v), false)
      );
      this.bindNumber('#ed-f-maxx', (v) =>
        this.cb.onMutateMap((m) => (m.districts![idx].bounds.maxX = v), false)
      );
      this.bindNumber('#ed-f-minz', (v) =>
        this.cb.onMutateMap((m) => (m.districts![idx].bounds.minZ = v), false)
      );
      this.bindNumber('#ed-f-maxz', (v) =>
        this.cb.onMutateMap((m) => (m.districts![idx].bounds.maxZ = v), false)
      );
      this.inspectorEl.querySelector('#ed-sel-del')!.addEventListener('click', () => this.cb.onDelete());
      return;
    }

    if (selection.kind === 'pad' && map.reservedMegaBuildings) {
      const p = map.reservedMegaBuildings[selection.index];
      if (!p) return;
      const idx = selection.index;
      this.inspectorEl.innerHTML = `
        <div>
          <div class="ed-section-title">Reserved Pad Inspector</div>
          <div class="ed-form-grid">
            <label>Building ID</label><input class="ed-input" id="ed-f-id" value="${escapeHtml(p.buildingId)}">
            <label>District ID</label><input class="ed-input" id="ed-f-did" value="${escapeHtml(p.districtId)}">
            <label>Center X</label><input class="ed-input" type="number" step="1" id="ed-f-x" value="${p.x}">
            <label>Center Z</label><input class="ed-input" type="number" step="1" id="ed-f-z" value="${p.z}">
            <label>Width</label><input class="ed-input" type="number" step="1" min="4" id="ed-f-w" value="${p.width}">
            <label>Depth</label><input class="ed-input" type="number" step="1" min="4" id="ed-f-d" value="${p.depth}">
            <label>Entries</label>
            <div style="display:flex;gap:8px;font-size:11px;">
              ${(['N', 'S', 'E', 'W'] as CardinalSide[])
                .map(
                  (s) =>
                    `<label style="display:flex;align-items:center;gap:2px;"><input type="checkbox" class="ed-entry-chk" value="${s}" ${p.entrySides.includes(s) ? 'checked' : ''}>${s}</label>`
                )
                .join('')}
            </div>
          </div>
          <div class="ed-row-actions">
            <button type="button" class="ed-btn danger" id="ed-sel-del">DELETE</button>
          </div>
        </div>
      `;
      this.bindText('#ed-f-id', (val) =>
        this.cb.onMutateMap(
          (m) => (m.reservedMegaBuildings![idx].buildingId = val || m.reservedMegaBuildings![idx].buildingId),
          false
        )
      );
      this.bindText('#ed-f-did', (val) =>
        this.cb.onMutateMap((m) => (m.reservedMegaBuildings![idx].districtId = val), false)
      );
      this.bindNumber('#ed-f-x', (v) =>
        this.cb.onMutateMap((m) => (m.reservedMegaBuildings![idx].x = v), true)
      );
      this.bindNumber('#ed-f-z', (v) =>
        this.cb.onMutateMap((m) => (m.reservedMegaBuildings![idx].z = v), true)
      );
      this.bindNumber('#ed-f-w', (v) =>
        this.cb.onMutateMap((m) => (m.reservedMegaBuildings![idx].width = Math.max(4, v)), true)
      );
      this.bindNumber('#ed-f-d', (v) =>
        this.cb.onMutateMap((m) => (m.reservedMegaBuildings![idx].depth = Math.max(4, v)), true)
      );
      this.inspectorEl.querySelectorAll<HTMLInputElement>('.ed-entry-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          const sides: CardinalSide[] = [];
          this.inspectorEl.querySelectorAll<HTMLInputElement>('.ed-entry-chk').forEach((c) => {
            if (c.checked) sides.push(c.value as CardinalSide);
          });
          this.cb.onMutateMap((m) => {
            m.reservedMegaBuildings![idx].entrySides = sides;
          }, false);
        });
      });
      this.inspectorEl.querySelector('#ed-sel-del')!.addEventListener('click', () => this.cb.onDelete());
    }
  }

  public renderValidation(result: MapValidationResult, items: EditorValidationItem[]): void {
    if (result.valid) {
      this.validationEl.innerHTML = `<div class="ed-val-ok">&#10003; VALIDATION PASSED (0 errors)</div>`;
      return;
    }
    this.validationEl.innerHTML = `
      <div class="ed-val-err-hdr">&#9888; ${result.errors.length} VALIDATION ERROR(S)</div>
      ${items
        .map(
          (it, idx) =>
            `<button type="button" class="ed-val-err-item" data-err-idx="${idx}">${escapeHtml(it.message)}</button>`
        )
        .join('')}
    `;
    this.validationEl.querySelectorAll<HTMLButtonElement>('[data-err-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = items[Number(btn.dataset.errIdx)];
        if (item && item.x !== undefined && item.z !== undefined) {
          this.cb.onFocusPoint(item.x, item.z);
        }
      });
    });
  }

  private bindText(selector: string, apply: (val: string) => void): void {
    const el = this.inspectorEl.querySelector<HTMLInputElement>(selector);
    el?.addEventListener('change', () => apply(el.value));
  }

  private bindSelect(selector: string, apply: (val: string) => void): void {
    const el = this.inspectorEl.querySelector<HTMLSelectElement>(selector);
    el?.addEventListener('change', () => apply(el.value));
  }

  private bindNumber(selector: string, apply: (val: number) => void): void {
    const el = this.inspectorEl.querySelector<HTMLInputElement>(selector);
    el?.addEventListener('change', () => {
      const n = Number(el.value);
      if (Number.isFinite(n)) apply(n);
    });
  }
}
