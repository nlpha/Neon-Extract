import {
  NEURAL_OS_CHIPS,
  SUBDERMALS,
  WEAPONS,
  getItemDef,
  isWeaponItem,
  type ClientActionPacket,
  type ContainerSyncPacket,
  type InventoryItemInstance,
  type InventorySyncPacket,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { EquipmentDollWidget } from './EquipmentDollWidget.js';
import {
  GridBackpackWidget,
  getActiveDragPayload,
  setActiveDragPayload,
  type GridItemAction,
} from './GridBackpackWidget.js';

export class HUD {
  private readonly root: HTMLElement;
  private readonly onAction: (pkt: ClientActionPacket) => void;
  private readonly onReturnToLobby: () => void;

  private postRaidEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private damageFlashEl!: HTMLElement;

  private telemetryEl!: HTMLElement;
  private timerEl!: HTMLElement;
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

  private invModalEl!: HTMLElement;
  private contModalEl!: HTMLElement;

  private invDollWidget: EquipmentDollWidget | null = null;
  private invGridWidget: GridBackpackWidget | null = null;
  private contGridWidget: GridBackpackWidget | null = null;

  private postTitleEl!: HTMLElement;
  private postDetailsEl!: HTMLElement;

  private flashTimeout: number | null = null;
  private toastTimeout: number | null = null;

  public inventoryOpen = false;
  public containerOpen = false;

  private currentInv: InventorySyncPacket | null = null;
  private currentContainer: ContainerSyncPacket | null = null;

  public get openContainerId(): string | null {
    return this.currentContainer?.containerId ?? null;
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
    this.invModalEl = this.root.querySelector('#ne-inv-modal')!;
    this.contModalEl = this.root.querySelector('#ne-container-modal')!;
    this.postTitleEl = this.root.querySelector('#ne-post-title')!;
    this.postDetailsEl = this.root.querySelector('#ne-post-details')!;

    this.root.querySelector('#ne-redeploy-btn')!.addEventListener('click', () => {
      this.postRaidEl.classList.add('hidden');
      this.onReturnToLobby();
    });
  }

  public showRaidHud(): void {
    this.postRaidEl.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
    this.inventoryOpen = false;
    this.containerOpen = false;
    this.invModalEl.classList.add('hidden');
    this.contModalEl.classList.add('hidden');
  }

  public showPostRaid(title: string, details: string): void {
    this.hudEl.classList.add('hidden');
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
    this.inventoryOpen = !this.inventoryOpen;
    this.invModalEl.classList.toggle('hidden', !this.inventoryOpen);
    if (this.inventoryOpen) this.renderInventoryModal();
  }

  public closeContainer(): void {
    if (!this.containerOpen) return;
    this.containerOpen = false;
    this.currentContainer = null;
    this.contModalEl.classList.add('hidden');
    this.onAction({ type: 'ACTION', action: 'CLOSE_CONTAINER' });
  }

  public updateInventorySync(inv: InventorySyncPacket): void {
    this.currentInv = inv;
    if (this.inventoryOpen) this.renderInventoryModal();
    if (this.containerOpen && this.contGridWidget) {
      this.contGridWidget.setItems(inv.backpack);
    }
  }

  public updateContainerSync(cont: ContainerSyncPacket): void {
    this.currentContainer = cont;
    this.containerOpen = true;
    this.contModalEl.classList.remove('hidden');
    this.renderContainerModal();
  }

  private getRaidItemActions(item: InventoryItemInstance): GridItemAction[] {
    const actions: GridItemAction[] = [];
    if (item.itemId === 'med_stim' || item.itemId === 'shield_cell') {
      actions.push({
        label: 'Use',
        onClick: () => {
          this.onAction({
            type: 'ACTION',
            action: 'USE_CONSUMABLE',
            instanceId: item.instanceId,
          });
        },
      });
    }
    actions.push({
      label: 'Drop',
      variant: 'warn',
      onClick: () => {
        this.onAction({
          type: 'ACTION',
          action: 'DROP_ITEM',
          instanceId: item.instanceId,
        });
      },
    });
    return actions;
  }

  private renderInventoryModal(): void {
    const inv = this.currentInv;
    if (!inv) return;

    const cacheItem = inv.neuralCache;
    const cacheHtml = cacheItem
      ? `
        <div class="item-card tier-${cacheItem.tier}">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div class="item-title">${getItemDef(cacheItem.itemId)?.name ?? cacheItem.itemId} [T${cacheItem.tier}]</div>
              <div class="item-meta">Protected through death</div>
            </div>
            <button type="button" class="btn-small" id="ne-cache-rem">Remove</button>
          </div>
        </div>
      `
      : `<div class="item-card empty"><span>Drop non-weapon item here (2s Channel)</span></div>`;

    if (!this.invGridWidget || !this.invModalEl.querySelector('#ne-inv-grid-host')) {
      this.invGridWidget?.destroy();
      this.invModalEl.innerHTML = `
        <div class="section-label" style="margin-bottom:8px;">
          <span>Proxy Rig, Backpack (6×5) &amp; Neural Cache</span>
          <button type="button" class="btn-small" id="ne-inv-close">[TAB] Close</button>
        </div>
        <div style="display:grid; grid-template-columns: 300px 1fr; gap:14px; align-items:start;">
          <div>
            <div id="ne-inv-doll-host"></div>
            <div class="section-label" style="margin:8px 0 4px 0;"><span>Neural Cache (Safe Pocket)</span></div>
            <div class="cache-dropzone" id="ne-cache-dropzone"></div>
          </div>
          <div id="ne-inv-grid-host"></div>
        </div>
      `;

      this.invModalEl.querySelector('#ne-inv-close')?.addEventListener('click', () => this.toggleInventory());

      this.invDollWidget = new EquipmentDollWidget(
        this.invModalEl.querySelector('#ne-inv-doll-host') as HTMLElement,
        {
          onEquipDrop: (payload, targetSlot) => {
            if (payload.source === 'backpack') {
              this.onAction({
                type: 'ACTION',
                action: 'EQUIP_FROM_BACKPACK',
                instanceId: payload.instanceId,
                targetLoadoutSlot: targetSlot,
              });
            }
          },
        }
      );

      const dz = this.invModalEl.querySelector('#ne-cache-dropzone')!;
      dz.addEventListener('dragover', (e) => {
        const drag = getActiveDragPayload();
        if (drag && drag.source === 'backpack' && !isWeaponItem(drag.itemId)) {
          e.preventDefault();
        }
      });
      dz.addEventListener('drop', (e) => {
        e.preventDefault();
        const drag = getActiveDragPayload();
        if (drag && drag.source === 'backpack' && !isWeaponItem(drag.itemId)) {
          this.onAction({
            type: 'ACTION',
            action: 'MOVE_TO_CACHE',
            instanceId: drag.instanceId,
          });
          setActiveDragPayload(null);
        }
      });

      this.invGridWidget = new GridBackpackWidget(
        this.invModalEl.querySelector('#ne-inv-grid-host') as HTMLElement,
        {
          cellSizePx: 42,
          onMoveInGrid: (instanceId, gridX, gridY, rotated) => {
            this.onAction({
              type: 'ACTION',
              action: 'MOVE_GRID_ITEM',
              instanceId,
              gridX,
              gridY,
              rotated,
            });
          },
          onDropExternal: (payload, gridX, gridY, rotated) => {
            if (payload.source === 'loadout' && payload.loadoutSlot) {
              this.onAction({
                type: 'ACTION',
                action: 'UNEQUIP_TO_BACKPACK',
                targetLoadoutSlot: payload.loadoutSlot,
                gridX,
                gridY,
                rotated,
              });
            }
          },
          getActionsForItem: (item) => this.getRaidItemActions(item),
        }
      );
    }

    const dz = this.invModalEl.querySelector('#ne-cache-dropzone')!;
    dz.innerHTML = cacheHtml;
    dz.querySelector('#ne-cache-rem')?.addEventListener('click', () => {
      this.onAction({ type: 'ACTION', action: 'REMOVE_FROM_CACHE' });
    });

    this.invDollWidget?.setLoadout(inv.loadout);
    this.invGridWidget.setItems(inv.backpack);
  }

  private renderContainerModal(): void {
    const c = this.currentContainer;
    if (!c) return;

    const itemsHtml = c.items
      .map((item, idx) => {
        if (!item) return '';
        const def = getItemDef(item.itemId);
        return `
          <div class="item-card tier-${item.tier}" draggable="true" style="cursor:grab;" data-cont-slot="${idx}">
            <div class="item-title">${def?.name ?? item.itemId} [T${item.tier}]${item.quantity > 1 ? ` ×${item.quantity}` : ''}</div>
            <div class="item-meta">Size ${def?.gridW ?? 1}×${def?.gridH ?? 1} &bull; Drag into Backpack</div>
          </div>
        `;
      })
      .join('');

    if (!this.contGridWidget || !this.contModalEl.querySelector('#ne-cont-grid-host')) {
      this.contGridWidget?.destroy();
      this.contModalEl.innerHTML = `
        <div class="section-label" style="margin-bottom:8px;">
          <span>Loot Container &bull; Drag items into Backpack</span>
          <button type="button" class="btn-small" id="ne-cont-close">[F / ESC] Close</button>
        </div>
        <div style="display:grid; grid-template-columns: 245px 1fr; gap:14px; align-items:start;">
          <div id="ne-cont-left"></div>
          <div>
            <div class="section-label" style="margin-bottom:6px;"><span>Your Backpack (6×5)</span></div>
            <div id="ne-cont-grid-host"></div>
          </div>
        </div>
      `;

      this.contModalEl.querySelector('#ne-cont-close')?.addEventListener('click', () => this.closeContainer());
      this.contGridWidget = new GridBackpackWidget(
        this.contModalEl.querySelector('#ne-cont-grid-host') as HTMLElement,
        {
          cellSizePx: 40,
          onMoveInGrid: (instanceId, gridX, gridY, rotated) => {
            this.onAction({
              type: 'ACTION',
              action: 'MOVE_GRID_ITEM',
              instanceId,
              gridX,
              gridY,
              rotated,
            });
          },
          onDropExternal: (payload, gridX, gridY, rotated) => {
            if (payload.source !== 'container') return;
            if (payload.creditsAmount !== undefined) {
              this.onAction({
                type: 'ACTION',
                action: 'TAKE_FROM_CONTAINER',
                targetEntityId: payload.containerId,
                fromSlot: -1,
              });
            } else if (payload.containerSlot !== undefined) {
              this.onAction({
                type: 'ACTION',
                action: 'TAKE_FROM_CONTAINER',
                targetEntityId: payload.containerId,
                fromSlot: payload.containerSlot,
                gridX,
                gridY,
                rotated,
              });
            }
          },
          getActionsForItem: (item) => this.getRaidItemActions(item),
        }
      );
    }

    const leftEl = this.contModalEl.querySelector('#ne-cont-left')!;
    const credHtml =
      c.credits > 0
        ? `
          <div class="item-card tier-4" id="ne-cont-creds" draggable="true" style="cursor:grab; margin-bottom:6px;">
            <div class="item-title" style="color:var(--amber);">Cred-Stick (${c.credits} Cr)</div>
            <div class="item-meta">Drag into Backpack to bank</div>
          </div>
        `
        : '';

    leftEl.innerHTML = `
      ${credHtml}
      <div class="slot-list" style="max-height:260px;">${itemsHtml || (c.credits > 0 ? '' : '<div class="item-card empty">Container Empty</div>')}</div>
    `;

    const credCard = leftEl.querySelector('#ne-cont-creds');
    if (credCard && c.credits > 0) {
      credCard.addEventListener('dragstart', (e) => {
        (e as DragEvent).dataTransfer?.setData('text/plain', 'credits');
        setActiveDragPayload({
          source: 'container',
          itemId: 'data_shard_encrypted',
          instanceId: 'credits',
          tier: 4,
          quantity: 1,
          starterBound: false,
          rotated: false,
          containerId: c.containerId,
          creditsAmount: c.credits,
        });
      });
    }

    leftEl.querySelectorAll('[data-cont-slot]').forEach((el) => {
      const idx = Number(el.getAttribute('data-cont-slot'));
      const item = c.items[idx];
      if (!item) return;

      el.addEventListener('dragstart', (e) => {
        (e as DragEvent).dataTransfer?.setData('text/plain', item.instanceId);
        setActiveDragPayload({
          source: 'container',
          itemId: item.itemId,
          instanceId: item.instanceId,
          tier: item.tier,
          quantity: item.quantity,
          starterBound: item.starterBound,
          rotated: false,
          containerId: c.containerId,
          containerSlot: idx,
        });
      });
    });

    if (this.currentInv) {
      this.contGridWidget.setItems(this.currentInv.backpack);
    }
  }

  public update(
    snap: ServerSnapshotPacket,
    fps: number,
    cameraYaw: number,
    padScreenPos: { x: number; y: number; inFront: boolean } | null,
    promptText: string | null
  ): void {
    this.telemetryEl.textContent = `FPS: ${Math.round(fps)} | TICK: ${snap.tick}`;

    const rem = Math.max(0, Math.ceil(snap.sectorTimeRemainingSec));
    const mins = Math.floor(rem / 60);
    const secs = rem % 60;
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const anyBeacon = snap.extractionZones.some((z) => z.beaconActive);
    this.beaconEl.classList.toggle('hidden', !anyBeacon);

    this.creditsEl.textContent = `${snap.self.credits} Cr`;

    const sub = this.currentInv?.loadout.implants.subdermal;
    const maxShield = sub ? (SUBDERMALS[sub.itemId]?.shieldByTier[sub.tier - 1] ?? 50) : 0;
    const shield = Math.round(snap.self.shield);
    this.shieldTextEl.textContent = `${shield} / ${maxShield}`;
    this.shieldFillEl.style.width = `${maxShield > 0 ? Math.min(100, (shield / maxShield) * 100) : 0}%`;

    const hp = Math.round(snap.self.hp);
    this.hpTextEl.textContent = `${hp} / 100`;
    this.hpFillEl.style.width = `${Math.min(100, hp)}%`;

    let medCount = 0;
    let cellCount = 0;
    if (this.currentInv) {
      for (const b of this.currentInv.backpack) {
        if (b?.itemId === 'med_stim') medCount += b.quantity;
        if (b?.itemId === 'shield_cell') cellCount += b.quantity;
      }
    }
    this.consumablesEl.textContent = `[3] Med-Stim: ${medCount} • [4] Shield Cell: ${cellCount}`;

    const activeItem = this.currentInv?.loadout.weapons[snap.self.activeWeaponSlot];
    const weaponDef = activeItem ? WEAPONS[activeItem.itemId] : null;
    this.weaponNameEl.textContent = weaponDef
      ? `${weaponDef.name} [T${activeItem!.tier}]`
      : 'UNARMED';
    this.ammoEl.textContent = snap.self.reloading
      ? 'RELOADING...'
      : weaponDef?.isMelee
        ? 'MELEE'
        : `${snap.self.ammoInMag} / ${snap.self.maxAmmoInMag}`;

    const osItem = this.currentInv?.loadout.implants.neural;
    const osName = osItem ? (NEURAL_OS_CHIPS[osItem.itemId]?.name ?? osItem.itemId) : 'No OS';
    const legsItem = this.currentInv?.loadout.implants.legs;
    const legsTxt = legsItem
      ? snap.self.legsCooldownMs > 0
        ? ` | Dash ${(snap.self.legsCooldownMs / 1000).toFixed(1)}s`
        : ' | [SHIFT] Dash'
      : '';

    if (snap.self.statusEffects.includes('SANDEVISTAN')) {
      this.osStatusEl.textContent = `${osName}: OVERCLOCK ACTIVE${legsTxt}`;
      this.osStatusEl.style.color = '#00f0ff';
    } else if (snap.self.osCooldownMs > 0) {
      this.osStatusEl.textContent = `${osName}: ${(snap.self.osCooldownMs / 1000).toFixed(1)}s${legsTxt}`;
      this.osStatusEl.style.color = '#ff9d00';
    } else {
      this.osStatusEl.textContent = `[SPACE] ${osName} READY${legsTxt}`;
      this.osStatusEl.style.color = '#00ff9d';
    }

    const showChan = snap.self.channelType !== 'NONE';
    this.channelPanelEl.classList.toggle('hidden', !showChan);
    if (showChan) {
      this.channelLabelEl.textContent =
        snap.self.channelType === 'NEURAL_CACHE'
          ? 'SECURING IN NEURAL CACHE...'
          : snap.self.channelType === 'MED_STIM'
            ? 'APPLYING MED-STIM...'
            : 'CHARGING SHIELD CELL...';
      this.channelFillEl.style.width = `${Math.round(snap.self.channelProgress * 100)}%`;
    }

    const showExtract = snap.self.extractProgress > 0 || snap.self.extractContested;
    this.extractPanelEl.classList.toggle('hidden', !showExtract);
    this.extractPanelEl.classList.toggle('contested', snap.self.extractContested);
    if (showExtract) {
      this.extractTitleEl.textContent = snap.self.extractContested
        ? 'CONTESTED — EXTRACTION PAUSED'
        : `EXTRACTING (${Math.round(snap.self.extractProgress * 100)}%)`;
      this.extractFillEl.style.width = `${Math.round(snap.self.extractProgress * 100)}%`;
    }

    this.threatRingEl.innerHTML = '';
    for (const worldAngle of snap.self.extractThreatAngles) {
      const screenAngle = worldAngle + cameraYaw;
      const deg = (screenAngle * 180) / Math.PI + 90;
      const pip = document.createElement('div');
      pip.className = 'threat-pip';
      pip.style.transform = `rotate(${deg}deg) translateY(-96px)`;
      this.threatRingEl.appendChild(pip);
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
      this.padIndEl.classList.toggle('hidden', !offscreen);
      if (offscreen) {
        this.padIndEl.style.left = `${Math.max(55, Math.min(w - 55, sx))}px`;
        this.padIndEl.style.top = `${Math.max(55, Math.min(h - 55, sy))}px`;
      }
    } else {
      this.padIndEl.classList.add('hidden');
    }

    this.lootPromptEl.classList.toggle('hidden', !promptText);
    if (promptText) this.lootPromptEl.textContent = promptText;
  }
}
