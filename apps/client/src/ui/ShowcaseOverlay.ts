import {
  ASSET_CATEGORY_LABELS,
  CITYSCAPE_ASSET_SLOTS,
  getAssetReadinessSummary,
  type AssetCategory,
} from '../engine/AssetCatalog.js';
import type { AssetLoader } from '../engine/AssetLoader.js';
import type { CameraController } from '../engine/CameraController.js';
import type { ShowcaseLabel, ShowcaseSceneData } from '../engine/ShowcaseMap.js';

export interface ShowcaseOverlayCallbacks {
  onToggleFov: () => void;
  onExit: () => void;
  onJumpToTarget: (x: number, z: number, altitude: number, preferFreeCam: boolean) => void;
}

const CATEGORY_ORDER: readonly AssetCategory[] = [
  'ENTITIES_ZONES',
  'COVER_PROPS',
  'VEHICLES_RAIL',
  'BOUNDARIES',
  'ROAD_HIERARCHY',
  'UTILITIES',
  'STRUCTURES',
];

export class ShowcaseOverlay {
  private readonly rootEl: HTMLDivElement;
  private readonly metaEl: HTMLElement;
  private readonly readinessEl: HTMLElement;
  private readonly navBarEl: HTMLElement;
  private readonly catalogDrawerEl: HTMLElement;
  private readonly labelsHostEl: HTMLElement;
  private readonly labelsToggleBtn: HTMLButtonElement;
  private readonly catalogToggleBtn: HTMLButtonElement;
  private readonly labelEls: HTMLElement[] = [];

  private readonly assetLoader: AssetLoader;
  private readonly callbacks: ShowcaseOverlayCallbacks;
  private labelsVisible = true;
  private catalogOpen = false;
  private activeData: ShowcaseSceneData | null = null;

  constructor(container: HTMLElement, assetLoader: AssetLoader, callbacks: ShowcaseOverlayCallbacks) {
    this.assetLoader = assetLoader;
    this.callbacks = callbacks;

    this.rootEl = document.createElement('div');
    this.rootEl.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:45;display:none;font-family:monospace;';
    this.rootEl.innerHTML = `
      <div style="position:absolute;top:12px;left:12px;pointer-events:auto;background:rgba(10,14,20,0.92);border:1px solid #3c4a5c;padding:10px 12px;color:#d2dae2;max-width:760px;box-shadow:0 8px 24px rgba(0,0,0,0.45);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-size:13px;font-weight:700;color:#ff9633;letter-spacing:0.04em;">SECTOR 09 // CITYSCAPE ASSET SHOWCASE v2</span>
              <span id="ne-sc-readiness" style="font-size:10px;padding:1px 6px;border:1px solid #b45309;background:rgba(180,83,9,0.22);color:#fbbf24;"></span>
            </div>
            <div id="ne-sc-meta" style="font-size:11px;color:#9aa9b8;margin-top:2px;"></div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" id="ne-sc-toggle-catalog" class="btn-small">CATALOG</button>
            <button type="button" id="ne-sc-toggle-labels" class="btn-small">LABELS: ON</button>
            <button type="button" id="ne-sc-toggle-fov" class="btn-small">FOV [V]</button>
            <button type="button" id="ne-sc-exit" class="btn-small amber">EXIT</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(100,116,139,0.3);flex-wrap:wrap;">
          <span style="font-size:10px;color:#64748b;font-weight:700;">GALLERIES:</span>
          <div id="ne-sc-nav" style="display:flex;gap:4px;flex-wrap:wrap;"></div>
          <span style="font-size:10px;color:#64748b;margin-left:auto;">Click = Fly Overview &bull; Shift+Click = Walk Here</span>
        </div>
      </div>
      <div id="ne-sc-catalog" style="display:none;position:absolute;top:126px;left:12px;bottom:16px;width:360px;overflow-y:auto;pointer-events:auto;background:rgba(10,14,20,0.94);border:1px solid #3c4a5c;padding:10px 12px;color:#d2dae2;box-shadow:0 8px 24px rgba(0,0,0,0.5);"></div>
      <div id="ne-sc-labels"></div>
    `;
    container.appendChild(this.rootEl);

    this.metaEl = this.rootEl.querySelector('#ne-sc-meta') as HTMLElement;
    this.readinessEl = this.rootEl.querySelector('#ne-sc-readiness') as HTMLElement;
    this.navBarEl = this.rootEl.querySelector('#ne-sc-nav') as HTMLElement;
    this.catalogDrawerEl = this.rootEl.querySelector('#ne-sc-catalog') as HTMLElement;
    this.labelsHostEl = this.rootEl.querySelector('#ne-sc-labels') as HTMLElement;
    this.labelsToggleBtn = this.rootEl.querySelector('#ne-sc-toggle-labels') as HTMLButtonElement;
    this.catalogToggleBtn = this.rootEl.querySelector('#ne-sc-toggle-catalog') as HTMLButtonElement;

    this.rootEl.querySelector('#ne-sc-toggle-fov')!.addEventListener('click', () => {
      this.callbacks.onToggleFov();
    });
    this.rootEl.querySelector('#ne-sc-exit')!.addEventListener('click', () => {
      this.callbacks.onExit();
    });
    this.labelsToggleBtn.addEventListener('click', () => {
      this.labelsVisible = !this.labelsVisible;
      this.labelsToggleBtn.textContent = `LABELS: ${this.labelsVisible ? 'ON' : 'OFF'}`;
      this.labelsHostEl.style.display = this.labelsVisible ? 'block' : 'none';
    });
    this.catalogToggleBtn.addEventListener('click', () => {
      this.catalogOpen = !this.catalogOpen;
      this.catalogDrawerEl.style.display = this.catalogOpen ? 'block' : 'none';
      this.catalogToggleBtn.style.borderColor = this.catalogOpen ? '#22d3ee' : '';
      this.catalogToggleBtn.style.color = this.catalogOpen ? '#67e8f9' : '';
    });
  }

  public show(data: ShowcaseSceneData, fullBright: boolean): void {
    this.activeData = data;
    this.rebuildNav(data);
    this.rebuildCatalog(data);
    this.rebuildLabels(data.labels);
    this.updateMeta(fullBright);
    this.updateReadinessBadge();
    this.rootEl.style.display = 'block';
  }

  public hide(): void {
    this.activeData = null;
    this.rootEl.style.display = 'none';
    this.labelsHostEl.innerHTML = '';
    this.labelEls.length = 0;
  }

  public updateMeta(fullBright: boolean): void {
    this.metaEl.textContent = `WASD Move \u2022 Q/E or MMB Rotate \u2022 F9 Free-Cam \u2022 F7 Scale Ruler \u2022 Mode: ${
      fullBright ? 'FULL-BRIGHT' : 'FOV CONE (115\u00B0 / 30m)'
    }`;
  }

  private updateReadinessBadge(): void {
    const summary = getAssetReadinessSummary(this.assetLoader);
    if (summary.loadedGlbCount > 0) {
      this.readinessEl.textContent = `GLB: ${summary.loadedGlbCount} / ${summary.glbTargetCount} SLOTS`;
      this.readinessEl.style.borderColor = '#10b981';
      this.readinessEl.style.background = 'rgba(16,185,129,0.2)';
      this.readinessEl.style.color = '#6ee7b7';
    } else {
      this.readinessEl.textContent = `GRAY-BOX BASELINE (0 / ${summary.glbTargetCount} GLB SLOTS)`;
      this.readinessEl.style.borderColor = '#b45309';
      this.readinessEl.style.background = 'rgba(180,83,9,0.22)';
      this.readinessEl.style.color = '#fbbf24';
    }
  }

  private rebuildNav(data: ShowcaseSceneData): void {
    this.navBarEl.innerHTML = '';
    for (const sec of data.sections) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-small';
      btn.textContent = sec.shortLabel;
      btn.title = `${sec.title} (Click: Fly Cam, Shift+Click: Walk Here)`;
      btn.style.cssText = 'padding:3px 7px;font-size:10px;';
      btn.addEventListener('click', (e) => {
        this.callbacks.onJumpToTarget(sec.x, sec.z, sec.altitude, !e.shiftKey);
      });
      this.navBarEl.appendChild(btn);
    }
  }

  private rebuildCatalog(data: ShowcaseSceneData): void {
    this.catalogDrawerEl.innerHTML = '';

    const header = document.createElement('div');
    header.style.cssText =
      'font-size:11px;color:#94a3b8;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(100,116,139,0.35);';
    header.innerHTML =
      '<strong style="color:#e2e8f0;">PHASE 5 ASSET SLOT REGISTRY</strong><br/>Click any slot to inspect in 3D (Shift+Click to walk). Drop <code>&lt;id&gt;.glb</code> into <code>public/assets/models/</code> &amp; register in <code>CLIENT_ASSET_MANIFEST</code>.';
    this.catalogDrawerEl.appendChild(header);

    for (const cat of CATEGORY_ORDER) {
      const slots = CITYSCAPE_ASSET_SLOTS.filter((s) => s.category === cat);
      if (slots.length === 0) continue;

      const catTitle = document.createElement('div');
      catTitle.style.cssText =
        'font-size:10px;font-weight:700;color:#ff9633;margin:10px 0 4px;letter-spacing:0.05em;text-transform:uppercase;';
      catTitle.textContent = ASSET_CATEGORY_LABELS[cat];
      this.catalogDrawerEl.appendChild(catTitle);

      for (const slot of slots) {
        const hasGlb = this.assetLoader.hasLoaded(slot.id);
        const statusText = hasGlb ? 'GLB' : slot.glbTarget ? 'GRAY-BOX' : 'PROC';
        const statusStyle = hasGlb
          ? 'border:1px solid #10b981;color:#6ee7b7;background:rgba(16,185,129,0.18);'
          : slot.glbTarget
            ? 'border:1px solid #b45309;color:#fbbf24;background:rgba(180,83,9,0.18);'
            : 'border:1px solid #475569;color:#94a3b8;background:rgba(71,85,105,0.22);';

        const row = document.createElement('button');
        row.type = 'button';
        row.style.cssText =
          'display:block;width:100%;text-align:left;background:rgba(20,27,36,0.75);border:1px solid rgba(71,85,105,0.45);padding:6px 8px;margin-bottom:4px;color:#e2e8f0;cursor:pointer;font-family:monospace;';
        row.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="font-size:11px;font-weight:700;color:#f1f5f9;">${slot.label}</span>
            <span style="font-size:9px;padding:1px 5px;${statusStyle}">${statusText}</span>
          </div>
          <div style="font-size:10px;color:#67e8f9;margin-top:2px;">${slot.id} <span style="color:#64748b;">(${slot.role} &bull; ${slot.typicalSize})</span></div>
          <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${slot.notes}</div>
        `;
        const target = data.slotTargets[slot.id];
        if (target) {
          row.addEventListener('click', (e) => {
            this.callbacks.onJumpToTarget(target.x, target.z, target.altitude, !e.shiftKey);
          });
        }
        this.catalogDrawerEl.appendChild(row);
      }
    }
  }

  private rebuildLabels(labels: ShowcaseLabel[]): void {
    this.labelsHostEl.innerHTML = '';
    this.labelEls.length = 0;

    for (const lbl of labels) {
      const el = document.createElement('div');
      if (lbl.isSection) {
        el.textContent = lbl.text;
        el.style.cssText =
          'position:absolute;transform:translate(-50%,-100%);background:rgba(15,23,42,0.9);border:1px solid #ff9633;color:#ffedd5;padding:3px 9px;font-size:11px;font-weight:700;letter-spacing:0.05em;white-space:nowrap;pointer-events:none;';
      } else {
        const hasGlb = lbl.assetId ? this.assetLoader.hasLoaded(lbl.assetId) : false;
        const borderColor = hasGlb ? 'rgba(16,185,129,0.85)' : 'rgba(140,155,170,0.55)';
        const textColor = hasGlb ? '#a7f3d0' : '#d2dae2';
        el.textContent = hasGlb ? `[GLB] ${lbl.text}` : lbl.text;
        el.style.cssText = `position:absolute;transform:translate(-50%,-100%);background:rgba(10,14,20,0.84);border:1px solid ${borderColor};color:${textColor};padding:2px 6px;font-size:10px;white-space:nowrap;pointer-events:none;`;
      }
      this.labelsHostEl.appendChild(el);
      this.labelEls.push(el);
    }
  }

  public projectLabels(camCtrl: CameraController): void {
    if (!this.activeData || !this.labelsVisible) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const labels = this.activeData.labels;
    for (let i = 0; i < labels.length; i++) {
      const lbl = labels[i];
      const el = this.labelEls[i];
      if (!el) continue;
      const proj = camCtrl.projectToScreen(lbl.x, lbl.y, lbl.z, vw, vh);
      if (proj.inFront && proj.x >= -140 && proj.x <= vw + 140 && proj.y >= -60 && proj.y <= vh + 60) {
        el.style.display = 'block';
        el.style.left = `${Math.round(proj.x)}px`;
        el.style.top = `${Math.round(proj.y)}px`;
      } else {
        el.style.display = 'none';
      }
    }
  }
}
