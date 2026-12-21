import {
  NEURAL_OS_CHIPS,
  SUBDERMALS,
  WEAPONS,
  findDistrictAt,
  formatFloorLabel,
  type ClientActionPacket,
  type ContainerSyncPacket,
  type InventorySyncPacket,
  type MapDefinition,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { RaidModals } from './RaidModals.js';

export class HUD {
  private readonly root: HTMLElement;
  private readonly onAction: (pkt: ClientActionPacket) => void;
  private readonly onReturnToLobby: () => void;

  private postRaidEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private damageFlashEl!: HTMLElement;

  private telemetryEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private districtPillEl!: HTMLElement;
  private beaconEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private creditsEl!: HTMLElement;
  private shieldTextEl!: HTMLElement;
  private shieldFillEl!: HTMLElement;
  private hpTextEl!: HTMLElement;
  private hpFillEl!: HTMLElement;
  private consumablesEl!: HTMLElement;
  private weaponNameEl!: HTMLElement;
  private ammoEl!: HTMLElement;
  private osStatusEl!: HTMLElement;
  private channelPanelEl!: HTMLElement;
  private channelLabelEl!: HTMLElement;
  private channelFillEl!: HTMLElement;
  private extractPanelEl!: HTMLElement;
  private extractTitleEl!: HTMLElement;
  private extractFillEl!: HTMLElement;
  private threatRingEl!: HTMLElement;
  private padIndEl!: HTMLElement;
  private lootPromptEl!: HTMLElement;

  private modals!: RaidModals;

  private postTitleEl!: HTMLElement;
  private postDetailsEl!: HTMLElement;

  private flashTimeout: number | null = null;
  private toastTimeout: number | null = null;

  private threatPips: HTMLDivElement[] = [];
  private prevTelemetry = '';
  private prevTimer = '';
  private prevBeacon = false;
  private prevCredits = '';
  private prevShieldText = '';
  private prevShieldWidth = '';
  private prevHpText = '';
  private prevHpWidth = '';
  private prevConsumables = '';
  private prevWeaponName = '';
  private prevAmmo = '';
  private prevOsText = '';
  private prevOsColor = '';
  private prevShowChan = false;
  private prevChannelLabel = '';
  private prevChannelWidth = '';
  private prevShowExtract = false;
  private prevExtractContested = false;
  private prevExtractTitle = '';
  private prevExtractWidth = '';
  private prevPadOffscreen = false;
  private prevPadLeft = '';
  private prevPadTop = '';
  private activeMap: MapDefinition | null = null;
  private prevDistrictKey = '';
  private prevLootPrompt: string | null = null;

  public get inventoryOpen(): boolean {
    return this.modals.inventoryOpen;
  }

  public get containerOpen(): boolean {
    return this.modals.containerOpen;
  }

  public get openContainerId(): string | null {
    return this.modals.openContainerId;
  }

  constructor(
    container: HTMLElement,
    onAction: (pkt: ClientActionPacket) => void,
    onReturnToLobby: () => void
  ) {
    const uiRoot = document.createElement('div');
    uiRoot.id = 'ne-hud-root';
    container.appendChild(uiRoot);
    this.root = uiRoot;
    this.onAction = onAction;
    this.onReturnToLobby = onReturnToLobby;
    this.renderShell();
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="damage-flash" id="ne-damage-flash"></div>

      <div class="overlay hidden" id="ne-post-raid">
        <div class="card">
          <h1 class="title" id="ne-post-title">EXTRACTION COMPLETE</h1>
          <p class="subtitle" id="ne-post-details" style="margin-bottom:18px; font-size:14px;"></p>
          <button type="button" class="btn-primary" id="ne-redeploy-btn" style="width:100%;">RETURN TO STASH HUB</button>
        </div>
      </div>

      <div id="hud" class="hidden">
        <div class="hud-top-left" id="ne-telemetry">FPS: -- | TICK: --</div>
        <div class="hud-top-center">
          <div class="sector-timer" id="ne-timer">15:00</div>
          <div class="district-pill hidden" id="ne-district-pill"></div>
          <div class="beacon-alert hidden" id="ne-beacon-alert">EXTRACTION BEACON ACTIVE</div>
          <div class="raid-toast hidden" id="ne-raid-toast"></div>
        </div>
        <div class="hud-top-right">
          <div>RAID CREDITS</div>
          <div class="credits-val" id="ne-credits">0 Cr</div>
        </div>

        <div class="hud-bottom-left">
          <div class="bar-label"><span>SUBDERMAL SHIELD</span><span id="ne-shield-text">0 / 0</span></div>
          <div class="bar-track"><div class="bar-fill-shield" id="ne-shield-fill" style="width:100%"></div></div>
          <div class="bar-label"><span>PROXY INTEGRITY</span><span id="ne-hp-text">100 / 100</span></div>
          <div class="bar-track"><div class="bar-fill-hp" id="ne-hp-fill" style="width:100%"></div></div>
          <div class="consumable-bar" id="ne-consumable-bar">[3] Med-Stim: 0 &bull; [4] Shield Cell: 0</div>
        </div>

        <div class="hud-bottom-right">
          <div class="weapon-name" id="ne-weapon-name">UNARMED</div>
          <div class="ammo-readout" id="ne-ammo">0 / 0</div>
          <div style="font-size:10px; color: var(--muted);">[1/2] Swap &bull; [R] Reload &bull; [TAB] Gear &amp; Cache</div>
          <div class="os-status" id="ne-os-status">[SPACE] OS READY</div>
        </div>

        <div class="channel-panel hidden" id="ne-channel-panel">
          <div id="ne-channel-label">CHANNELING...</div>
          <div class="extract-bar-track" style="height:8px; margin-top:5px;"><div class="extract-bar-fill" id="ne-channel-fill" style="width:0%"></div></div>
        </div>

        <div class="extract-panel hidden" id="ne-extract-panel">
          <div id="ne-extract-title" style="font-weight:700; font-size:13px; letter-spacing:1.5px;">EXTRACTING...</div>
          <div class="extract-bar-track"><div class="extract-bar-fill" id="ne-extract-fill" style="width:0%"></div></div>
        </div>

        <div class="threat-ring" id="ne-threat-ring"></div>
        <div class="pad-indicator hidden" id="ne-pad-ind">EXTRACT PAD</div>
        <div class="loot-prompt hidden" id="ne-loot-prompt">[F] INTERACT</div>

        <div class="raid-modal hidden" id="ne-inv-modal"></div>
        <div class="raid-modal hidden" id="ne-container-modal"></div>
      </div>
    `;

    this.postRaidEl = this.root.querySelector('#ne-post-raid')!;
    this.hudEl = this.root.querySelector('#hud')!;
    this.damageFlashEl = this.root.querySelector('#ne-damage-flash')!;

    this.telemetryEl = this.root.querySelector('#ne-telemetry')!;
    this.timerEl = this.root.querySelector('#ne-timer')!;
    this.districtPillEl = this.root.querySelector('#ne-district-pill')!;
    this.beaconEl = this.root.querySelector('#ne-beacon-alert')!;
    this.toastEl = this.root.querySelector('#ne-raid-toast')!;
    this.creditsEl = this.root.querySelector('#ne-credits')!;
    this.shieldTextEl = this.root.querySelector('#ne-shield-text')!;
    this.shieldFillEl = this.root.querySelector('#ne-shield-fill')!;
    this.hpTextEl = this.root.querySelector('#ne-hp-text')!;
    this.hpFillEl = this.root.querySelector('#ne-hp-fill')!;
    this.consumablesEl = this.root.querySelector('#ne-consumable-bar')!;
    this.weaponNameEl = this.root.querySelector('#ne-weapon-name')!;
    this.ammoEl = this.root.querySelector('#ne-ammo')!;
    this.osStatusEl = this.root.querySelector('#ne-os-status')!;
    this.channelPanelEl = this.root.querySelector('#ne-channel-panel')!;
    this.channelLabelEl = this.root.querySelector('#ne-channel-label')!;
    this.channelFillEl = this.root.querySelector('#ne-channel-fill')!;
    this.extractPanelEl = this.root.querySelector('#ne-extract-panel')!;
    this.extractTitleEl = this.root.querySelector('#ne-extract-title')!;
    this.extractFillEl = this.root.querySelector('#ne-extract-fill')!;
    this.threatRingEl = this.root.querySelector('#ne-threat-ring')!;
    this.padIndEl = this.root.querySelector('#ne-pad-ind')!;
    this.lootPromptEl = this.root.querySelector('#ne-loot-prompt')!;
    this.modals = new RaidModals(
      this.root.querySelector('#ne-inv-modal')!,
      this.root.querySelector('#ne-container-modal')!,
      this.onAction
    );
    this.postTitleEl = this.root.querySelector('#ne-post-title')!;
    this.postDetailsEl = this.root.querySelector('#ne-post-details')!;

    this.root.querySelector('#ne-redeploy-btn')!.addEventListener('click', () => {
      this.postRaidEl.classList.add('hidden');
      this.onReturnToLobby();
    });
  }

  public setMap(map: MapDefinition | null): void {
    this.activeMap = map;
    this.prevDistrictKey = '';
    if (!map?.districts || map.districts.length === 0) {
      this.districtPillEl.classList.add('hidden');
      this.districtPillEl.textContent = '';
    }
  }

  public showRaidHud(): void {
    this.postRaidEl.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
    this.modals.reset();
  }

  public hideRaidHud(): void {
    this.hudEl.classList.add('hidden');
    this.postRaidEl.classList.add('hidden');
    this.modals.reset();
  }

  public showPostRaid(title: string, details: string): void {
    this.hudEl.classList.add('hidden');
    this.modals.reset();
    this.postTitleEl.textContent = title;
    this.postDetailsEl.textContent = details;
    this.postRaidEl.classList.remove('hidden');
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 4500);
  }

  public triggerDamageFlash(): void {
    this.damageFlashEl.classList.add('active');
    if (this.flashTimeout !== null) window.clearTimeout(this.flashTimeout);
    this.flashTimeout = window.setTimeout(() => {
      this.damageFlashEl.classList.remove('active');
    }, 140);
  }

  public toggleInventory(): void {
    this.modals.toggleInventory();
  }

  public closeContainer(): void {
    this.modals.closeContainer();
  }

  public updateInventorySync(inv: InventorySyncPacket): void {
    this.modals.updateInventorySync(inv);
  }

  public updateContainerSync(cont: ContainerSyncPacket): void {
    this.modals.updateContainerSync(cont);
  }

  public update(
    snap: ServerSnapshotPacket,
    fps: number,
    cameraYaw: number,
    padScreenPos: { x: number; y: number; inFront: boolean } | null,
    promptText: string | null
  ): void {
    const curFloor = snap.self.floor ?? 0;
    const floorTag = formatFloorLabel(curFloor);
    const telemetry = `FPS: ${Math.round(fps)} | TICK: ${snap.tick} | LVL: ${floorTag}`;
    if (telemetry !== this.prevTelemetry) {
      this.prevTelemetry = telemetry;
      this.telemetryEl.textContent = telemetry;
    }

    const rem = Math.max(0, Math.ceil(snap.sectorTimeRemainingSec));
    const mins = Math.floor(rem / 60);
    const secs = rem % 60;
    const timerTxt = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    if (timerTxt !== this.prevTimer) {
      this.prevTimer = timerTxt;
      this.timerEl.textContent = timerTxt;
    }

    const dist = this.activeMap ? findDistrictAt(this.activeMap, snap.self.x, snap.self.z) : null;
    const distKey = `${dist ? `${dist.id}:${dist.dangerTier}` : ''}:f${curFloor}`;
    if (distKey !== this.prevDistrictKey) {
      this.prevDistrictKey = distKey;
      if (dist) {
        this.districtPillEl.className = `district-pill tier-${dist.dangerTier}`;
        this.districtPillEl.textContent =
          curFloor > 0 ? `${dist.name} • ${floorTag}` : `${dist.name} • T${dist.dangerTier}`;
      } else if (curFloor > 0) {
        this.districtPillEl.className = `district-pill tier-${curFloor > 1 ? 3 : 2}`;
        this.districtPillEl.textContent = `TOWER INTERIOR • ${floorTag}`;
      } else {
        this.districtPillEl.className = 'district-pill hidden';
        this.districtPillEl.textContent = '';
      }
    }

    const anyBeacon = snap.extractionZones.some((z) => z.beaconActive);
    if (anyBeacon !== this.prevBeacon) {
      this.prevBeacon = anyBeacon;
      this.beaconEl.classList.toggle('hidden', !anyBeacon);
    }

    const creditsTxt = `${snap.self.credits} Cr`;
    if (creditsTxt !== this.prevCredits) {
      this.prevCredits = creditsTxt;
      this.creditsEl.textContent = creditsTxt;
    }

    const currentInv = this.modals.getInventory();
    const sub = currentInv?.loadout.implants.subdermal;
    const maxShield = sub ? (SUBDERMALS[sub.itemId]?.shieldByTier[sub.tier - 1] ?? 50) : 0;
    const shield = Math.round(snap.self.shield);
    const shieldText = `${shield} / ${maxShield}`;
    const shieldWidth = `${maxShield > 0 ? Math.min(100, (shield / maxShield) * 100) : 0}%`;
    if (shieldText !== this.prevShieldText) {
      this.prevShieldText = shieldText;
      this.shieldTextEl.textContent = shieldText;
    }
    if (shieldWidth !== this.prevShieldWidth) {
      this.prevShieldWidth = shieldWidth;
      this.shieldFillEl.style.width = shieldWidth;
    }

    const hp = Math.round(snap.self.hp);
    const hpText = `${hp} / 100`;
    const hpWidth = `${Math.min(100, hp)}%`;
    if (hpText !== this.prevHpText) {
      this.prevHpText = hpText;
      this.hpTextEl.textContent = hpText;
    }
    if (hpWidth !== this.prevHpWidth) {
      this.prevHpWidth = hpWidth;
      this.hpFillEl.style.width = hpWidth;
    }

    let medCount = 0;
    let cellCount = 0;
    if (currentInv) {
      for (const b of currentInv.backpack) {
        if (b?.itemId === 'med_stim') medCount += b.quantity;
        if (b?.itemId === 'shield_cell') cellCount += b.quantity;
      }
    }
    const consumablesTxt = `[3] Med-Stim: ${medCount} • [4] Shield Cell: ${cellCount}`;
    if (consumablesTxt !== this.prevConsumables) {
      this.prevConsumables = consumablesTxt;
      this.consumablesEl.textContent = consumablesTxt;
    }

    const activeItem = currentInv?.loadout.weapons[snap.self.activeWeaponSlot];
    const weaponDef = activeItem ? WEAPONS[activeItem.itemId] : null;
    const weaponName = weaponDef ? `${weaponDef.name} [T${activeItem!.tier}]` : 'UNARMED';
    if (weaponName !== this.prevWeaponName) {
      this.prevWeaponName = weaponName;
      this.weaponNameEl.textContent = weaponName;
    }
    const ammoTxt = snap.self.reloading
      ? 'RELOADING...'
      : weaponDef?.isMelee
        ? 'MELEE'
        : `${snap.self.ammoInMag} / ${snap.self.maxAmmoInMag}`;
    if (ammoTxt !== this.prevAmmo) {
      this.prevAmmo = ammoTxt;
      this.ammoEl.textContent = ammoTxt;
    }

    const osItem = currentInv?.loadout.implants.neural;
    const osName = osItem ? (NEURAL_OS_CHIPS[osItem.itemId]?.name ?? osItem.itemId) : 'No OS';
    const legsItem = currentInv?.loadout.implants.legs;
    const legsTxt = legsItem
      ? snap.self.legsCooldownMs > 0
        ? ` | Dash ${(snap.self.legsCooldownMs / 1000).toFixed(1)}s`
        : ' | [SHIFT] Dash'
      : '';

    let osText: string;
    let osColor: string;
    if (snap.self.statusEffects.includes('SANDEVISTAN')) {
      osText = `${osName}: OVERCLOCK ACTIVE${legsTxt}`;
      osColor = '#00f0ff';
    } else if (snap.self.osCooldownMs > 0) {
      osText = `${osName}: ${(snap.self.osCooldownMs / 1000).toFixed(1)}s${legsTxt}`;
      osColor = '#ff9d00';
    } else {
      osText = `[SPACE] ${osName} READY${legsTxt}`;
      osColor = '#00ff9d';
    }
    if (osText !== this.prevOsText) {
      this.prevOsText = osText;
      this.osStatusEl.textContent = osText;
    }
    if (osColor !== this.prevOsColor) {
      this.prevOsColor = osColor;
      this.osStatusEl.style.color = osColor;
    }

    const showChan = snap.self.channelType !== 'NONE';
    if (showChan !== this.prevShowChan) {
      this.prevShowChan = showChan;
      this.channelPanelEl.classList.toggle('hidden', !showChan);
    }
    if (showChan) {
      const destLabel =
        snap.self.transitTargetFloor !== undefined
          ? formatFloorLabel(snap.self.transitTargetFloor)
          : 'UPPER LEVEL';
      const chanLabel =
        snap.self.channelType === 'FLOOR_TRANSIT'
          ? `TRANSIT TO ${destLabel}...`
          : snap.self.channelType === 'NEURAL_CACHE'
            ? 'SECURING IN NEURAL CACHE...'
            : snap.self.channelType === 'MED_STIM'
              ? 'APPLYING MED-STIM...'
              : 'CHARGING SHIELD CELL...';
      const chanWidth = `${Math.round(snap.self.channelProgress * 100)}%`;
      if (chanLabel !== this.prevChannelLabel) {
        this.prevChannelLabel = chanLabel;
        this.channelLabelEl.textContent = chanLabel;
      }
      if (chanWidth !== this.prevChannelWidth) {
        this.prevChannelWidth = chanWidth;
        this.channelFillEl.style.width = chanWidth;
      }
    }

    const showExtract = snap.self.extractProgress > 0 || snap.self.extractContested;
    if (showExtract !== this.prevShowExtract) {
      this.prevShowExtract = showExtract;
      this.extractPanelEl.classList.toggle('hidden', !showExtract);
    }
    if (snap.self.extractContested !== this.prevExtractContested) {
      this.prevExtractContested = snap.self.extractContested;
      this.extractPanelEl.classList.toggle('contested', snap.self.extractContested);
    }
    if (showExtract) {
      const extractTitle = snap.self.extractContested
        ? 'CONTESTED — EXTRACTION PAUSED'
        : `EXTRACTING (${Math.round(snap.self.extractProgress * 100)}%)`;
      const extractWidth = `${Math.round(snap.self.extractProgress * 100)}%`;
      if (extractTitle !== this.prevExtractTitle) {
        this.prevExtractTitle = extractTitle;
        this.extractTitleEl.textContent = extractTitle;
      }
      if (extractWidth !== this.prevExtractWidth) {
        this.prevExtractWidth = extractWidth;
        this.extractFillEl.style.width = extractWidth;
      }
    }

    const angles = snap.self.extractThreatAngles;
    while (this.threatPips.length < angles.length) {
      const pip = document.createElement('div');
      pip.className = 'threat-pip';
      this.threatRingEl.appendChild(pip);
      this.threatPips.push(pip);
    }
    for (let i = 0; i < this.threatPips.length; i++) {
      const pip = this.threatPips[i];
      if (i < angles.length) {
        const screenAngle = angles[i] + cameraYaw;
        const deg = (screenAngle * 180) / Math.PI + 90;
        pip.style.display = '';
        pip.style.transform = `rotate(${deg}deg) translateY(-96px)`;
      } else {
        pip.style.display = 'none';
      }
    }

    if (padScreenPos) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let sx = padScreenPos.x;
      let sy = padScreenPos.y;
      if (!padScreenPos.inFront) {
        sx = w - sx;
        sy = h - sy;
      }
      const offscreen = sx < 40 || sx > w - 40 || sy < 40 || sy > h - 40 || !padScreenPos.inFront;
      if (offscreen !== this.prevPadOffscreen) {
        this.prevPadOffscreen = offscreen;
        this.padIndEl.classList.toggle('hidden', !offscreen);
      }
      if (offscreen) {
        const padLeft = `${Math.max(55, Math.min(w - 55, sx))}px`;
        const padTop = `${Math.max(55, Math.min(h - 55, sy))}px`;
        if (padLeft !== this.prevPadLeft) {
          this.prevPadLeft = padLeft;
          this.padIndEl.style.left = padLeft;
        }
        if (padTop !== this.prevPadTop) {
          this.prevPadTop = padTop;
          this.padIndEl.style.top = padTop;
        }
      }
    } else if (this.prevPadOffscreen) {
      this.prevPadOffscreen = false;
      this.padIndEl.classList.add('hidden');
    }

    if (promptText !== this.prevLootPrompt) {
      this.prevLootPrompt = promptText;
      this.lootPromptEl.classList.toggle('hidden', !promptText);
      if (promptText) this.lootPromptEl.textContent = promptText;
    }
  }
}
