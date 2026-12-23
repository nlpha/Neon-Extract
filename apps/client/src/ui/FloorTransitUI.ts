import {
  formatFloorLabel,
  type BuildingLocationInfo,
  type ElevatorDirectoryEntry,
  type ElevatorSnapshot,
} from '@neon-extract/shared';

export interface FloorTransitUIState {
  visible: boolean;
  mode: 'RAID' | 'LOCAL_WALK' | 'SHOWCASE';
  floor: number;
  elevationY: number;
  building: BuildingLocationInfo | null;
  stairClimb?: {
    fromFloor: number;
    toFloor: number;
    t: number; // 0..1
  } | null;
  ridingElevator?: ElevatorSnapshot | null;
  elevatorPanel?: {
    shaftId: string;
    state: ElevatorSnapshot;
    entries: ElevatorDirectoryEntry[];
  } | null;
  /** Shown in LOCAL_WALK / SHOWCASE (RAID displays prompts via HUD to avoid duplication). */
  standalonePrompt?: {
    text: string;
    kind: 'NORMAL' | 'BLOCKED';
  } | null;
}

export class FloorTransitUI {
  private readonly root: HTMLDivElement;
  private readonly badgeEl: HTMLDivElement;
  private readonly badgeZoneEl: HTMLElement;
  private readonly badgeFloorEl: HTMLElement;
  private readonly badgeSubEl: HTMLElement;
  private readonly badgeBarWrapEl: HTMLElement;
  private readonly badgeBarFillEl: HTMLElement;

  private readonly panelEl: HTMLDivElement;
  private readonly panelTitleEl: HTMLElement;
  private readonly panelStatusEl: HTMLElement;
  private readonly panelListEl: HTMLElement;
  private readonly panelDeniedEl: HTMLElement;

  private readonly promptEl: HTMLDivElement;

  private readonly onSelectFloor: (shaftId: string, targetFloor: number) => void;
  private deniedTimeout: number | null = null;
  private lastPanelSig = '';
  private activeShaftId: string | null = null;

  constructor(
    container: HTMLElement,
    onSelectFloor: (shaftId: string, targetFloor: number) => void
  ) {
    this.onSelectFloor = onSelectFloor;
    this.root = document.createElement('div');
    this.root.id = 'ne-floor-transit-ui';
    this.root.className = 'floor-transit-root hidden';
    this.root.innerHTML = `
      <div class="floor-badge" id="ne-floor-badge">
        <div class="floor-badge-left">
          <div class="floor-badge-zone" id="ne-fb-zone">STREET LEVEL</div>
          <div class="floor-badge-sub" id="ne-fb-sub">OUTER SECTOR</div>
        </div>
        <div class="floor-badge-num" id="ne-fb-floor">G/F</div>
        <div class="floor-badge-bar-wrap hidden" id="ne-fb-bar-wrap">
          <div class="floor-badge-bar-fill" id="ne-fb-bar-fill" style="width:0%"></div>
        </div>
      </div>

      <div class="elevator-panel hidden" id="ne-elevator-panel">
        <div class="elev-header">
          <div class="elev-title" id="ne-elev-title">EXPRESS LIFT DIRECTORY</div>
          <div class="elev-status" id="ne-elev-status">CURRENT: G/F</div>
        </div>
        <div class="elev-list" id="ne-elev-list"></div>
        <div class="elev-denied hidden" id="ne-elev-denied">ACCESS DENIED — FLOOR SEALED</div>
      </div>

      <div class="standalone-prompt hidden" id="ne-standalone-prompt"></div>
    `;
    container.appendChild(this.root);

    this.badgeEl = this.root.querySelector('#ne-floor-badge')!;
    this.badgeZoneEl = this.root.querySelector('#ne-fb-zone')!;
    this.badgeFloorEl = this.root.querySelector('#ne-fb-floor')!;
    this.badgeSubEl = this.root.querySelector('#ne-fb-sub')!;
    this.badgeBarWrapEl = this.root.querySelector('#ne-fb-bar-wrap')!;
    this.badgeBarFillEl = this.root.querySelector('#ne-fb-bar-fill')!;

    this.panelEl = this.root.querySelector('#ne-elevator-panel')!;
    this.panelTitleEl = this.root.querySelector('#ne-elev-title')!;
    this.panelStatusEl = this.root.querySelector('#ne-elev-status')!;
    this.panelListEl = this.root.querySelector('#ne-elev-list')!;
    this.panelDeniedEl = this.root.querySelector('#ne-elev-denied')!;

    this.promptEl = this.root.querySelector('#ne-standalone-prompt')!;
  }

  public hide(): void {
    this.root.classList.add('hidden');
    this.panelEl.classList.add('hidden');
    this.promptEl.classList.add('hidden');
    this.activeShaftId = null;
    this.lastPanelSig = '';
  }

  public showDenied(message = 'ACCESS DENIED — FLOOR SEALED BY CORP LOCKDOWN'): void {
    this.panelDeniedEl.textContent = message;
    this.panelDeniedEl.classList.remove('hidden');
    this.panelDeniedEl.classList.remove('shake');
    void this.panelDeniedEl.offsetWidth;
    this.panelDeniedEl.classList.add('shake');
    if (this.deniedTimeout !== null) window.clearTimeout(this.deniedTimeout);
    this.deniedTimeout = window.setTimeout(() => {
      this.panelDeniedEl.classList.add('hidden');
    }, 2200);
  }

  public update(state: FloorTransitUIState): void {
    if (!state.visible) {
      this.hide();
      return;
    }
    this.root.classList.remove('hidden');
    this.badgeEl.classList.toggle('mode-raid', state.mode === 'RAID');

    // 1. Always-visible Floor Indicator Badge
    const riding = state.ridingElevator ?? null;
    if (riding && riding.phase !== 'IDLE_OPEN') {
      const dirArrow =
        riding.targetFloor > riding.fromFloor
          ? '▲'
          : riding.targetFloor < riding.fromFloor
            ? '▼'
            : '•';
      const phaseTxt =
        riding.phase === 'CLOSING'
          ? `DOORS CLOSING → ${formatFloorLabel(riding.targetFloor)}`
          : riding.phase === 'OPENING'
            ? `ARRIVED • DOORS OPENING`
            : `${dirArrow} EN ROUTE TO ${formatFloorLabel(riding.targetFloor)}`;
      this.badgeZoneEl.textContent = state.building?.label ?? 'EXPRESS LIFT';
      this.badgeSubEl.textContent = phaseTxt;
      this.badgeFloorEl.textContent = `${dirArrow} ${formatFloorLabel(riding.currentFloor)}`;
      this.badgeEl.dataset.tier = 'transit';

      const y0 = riding.fromFloor * 3.8;
      const y1 = riding.targetFloor * 3.8;
      const span = Math.abs(y1 - y0);
      const frac = span > 0.1 ? Math.max(0, Math.min(1, Math.abs(riding.y - y0) / span)) : 1;
      this.badgeBarWrapEl.classList.remove('hidden');
      this.badgeBarFillEl.style.width = `${Math.round(frac * 100)}%`;
    } else if (state.stairClimb) {
      const { fromFloor, toFloor, t } = state.stairClimb;
      this.badgeZoneEl.textContent = state.building?.label ?? 'INTERIOR STAIRWELL';
      this.badgeSubEl.textContent = `STAIRS • ${formatFloorLabel(fromFloor)} ↔ ${formatFloorLabel(toFloor)}`;
      this.badgeFloorEl.textContent = formatFloorLabel(state.floor);
      this.badgeEl.dataset.tier = 'stairs';
      this.badgeBarWrapEl.classList.remove('hidden');
      this.badgeBarFillEl.style.width = `${Math.round(t * 100)}%`;
    } else {
      const floorLabel = formatFloorLabel(state.floor);
      this.badgeFloorEl.textContent = floorLabel;
      this.badgeBarWrapEl.classList.add('hidden');
      if (state.building) {
        this.badgeZoneEl.textContent = state.building.label;
        const sub =
          state.floor === 0
            ? 'GROUND FLOOR • LOBBY'
            : state.floor === 1
              ? '1ST FLOOR • PODIUM'
              : state.building.hasSkybridgeOnFloor
                ? 'HIGH FLOOR • SKYBRIDGE ACCESS'
                : 'HIGH-ALTITUDE SUITE';
        this.badgeSubEl.textContent = sub;
        this.badgeEl.dataset.tier =
          state.floor >= 14 ? 'high' : state.floor >= 1 ? 'mid' : 'ground';
      } else {
        this.badgeZoneEl.textContent = 'EXTERIOR';
        this.badgeSubEl.textContent = state.floor > 0 ? 'ELEVATED SKYBRIDGE' : 'STREET LEVEL';
        this.badgeEl.dataset.tier = state.floor > 0 ? 'high' : 'exterior';
      }
    }

    // 2. Interactive Elevator Floor Directory Panel
    const ep = state.elevatorPanel ?? null;
    if (ep) {
      this.panelEl.classList.remove('hidden');
      const s = ep.state;
      const dirArrow =
        s.targetFloor > s.fromFloor ? '▲' : s.targetFloor < s.fromFloor ? '▼' : '●';
      const statusText =
        s.phase === 'IDLE_OPEN'
          ? `DOCKED AT ${formatFloorLabel(s.currentFloor)} • SELECT FLOOR`
          : s.phase === 'CLOSING'
            ? `CLOSING DOORS → ${formatFloorLabel(s.targetFloor)}`
            : s.phase === 'OPENING'
              ? `ARRIVED ${formatFloorLabel(s.targetFloor)} • OPENING`
              : `${dirArrow} MOVING • ${formatFloorLabel(s.currentFloor)} → ${formatFloorLabel(s.targetFloor)}`;
      this.panelTitleEl.textContent = 'EXPRESS LIFT DIRECTORY';
      this.panelStatusEl.textContent = statusText;
      this.panelEl.classList.toggle('is-moving', s.phase !== 'IDLE_OPEN');

      const sig = `${ep.shaftId}|${s.phase}|${s.currentFloor}|${s.targetFloor}|${ep.entries
        .map((e) => `${e.id}:${e.isCurrent ? 1 : 0}:${e.hotkey ?? ''}`)
        .join(',')}`;
      if (sig !== this.lastPanelSig || this.activeShaftId !== ep.shaftId) {
        this.lastPanelSig = sig;
        this.activeShaftId = ep.shaftId;
        this.renderElevatorEntries(ep.shaftId, s, ep.entries);
      }
    } else {
      this.panelEl.classList.add('hidden');
      this.activeShaftId = null;
      this.lastPanelSig = '';
    }

    // 3. Standalone Context / Blocked Prompt (LOCAL_WALK & SHOWCASE)
    const sp = state.standalonePrompt ?? null;
    if (sp && state.mode !== 'RAID') {
      this.promptEl.classList.remove('hidden');
      this.promptEl.textContent = sp.text;
      this.promptEl.classList.toggle('blocked', sp.kind === 'BLOCKED');
    } else {
      this.promptEl.classList.add('hidden');
    }
  }

  private renderElevatorEntries(
    shaftId: string,
    state: ElevatorSnapshot,
    entries: readonly ElevatorDirectoryEntry[]
  ): void {
    this.panelListEl.innerHTML = '';
    const isMoving = state.phase !== 'IDLE_OPEN';

    for (const entry of entries) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isTarget = isMoving && entry.floor === state.targetFloor;
      btn.className = [
        'elev-row',
        entry.accessible ? 'accessible' : 'locked',
        entry.isCurrent ? 'current' : '',
        isTarget ? 'target' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const badgeHtml = !entry.accessible
        ? '<span class="elev-tag locked">LOCKED</span>'
        : isTarget
          ? '<span class="elev-tag target">EN ROUTE</span>'
          : entry.isCurrent && !isMoving
            ? '<span class="elev-tag current">HERE</span>'
            : entry.hotkey
              ? `<span class="elev-tag hotkey">[${entry.hotkey}]</span>`
              : '<span class="elev-tag go">GO</span>';

      btn.innerHTML = `
        <span class="elev-fl">${entry.accessible ? '' : '🔒 '}${entry.label}</span>
        <span class="elev-sub">${entry.subtitle}</span>
        ${badgeHtml}
      `;

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!entry.accessible || entry.floor === null) {
          this.showDenied(`ACCESS DENIED — ${entry.label} SEALED`);
          return;
        }
        if (isMoving) {
          this.showDenied('LIFT IN MOTION — WAIT FOR ARRIVAL');
          return;
        }
        if (entry.isCurrent) return;
        this.onSelectFloor(shaftId, entry.floor);
      });

      this.panelListEl.appendChild(btn);
    }
  }
}
