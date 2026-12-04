import {
  getItemDef,
  isWeaponItem,
  type ClientActionPacket,
  type ContainerSyncPacket,
  type InventoryItemInstance,
  type InventorySyncPacket,
} from '@neon-extract/shared';
import { EquipmentDollWidget } from './EquipmentDollWidget.js';
import {
  GridBackpackWidget,
  getActiveDragPayload,
  setActiveDragPayload,
  type GridItemAction,
} from './GridBackpackWidget.js';

export class RaidModals {
  private readonly invModalEl: HTMLElement;
  private readonly contModalEl: HTMLElement;
  private readonly onAction: (pkt: ClientActionPacket) => void;

  private invDollWidget: EquipmentDollWidget | null = null;
  private invGridWidget: GridBackpackWidget | null = null;
  private contGridWidget: GridBackpackWidget | null = null;

  public inventoryOpen = false;
  public containerOpen = false;

  private currentInv: InventorySyncPacket | null = null;
  private currentContainer: ContainerSyncPacket | null = null;

  constructor(
    invModalEl: HTMLElement,
    contModalEl: HTMLElement,
    onAction: (pkt: ClientActionPacket) => void
  ) {
    this.invModalEl = invModalEl;
    this.contModalEl = contModalEl;
    this.onAction = onAction;
  }

  public get openContainerId(): string | null {
    return this.currentContainer?.containerId ?? null;
  }

  public getInventory(): InventorySyncPacket | null {
    return this.currentInv;
  }

  public reset(): void {
    this.inventoryOpen = false;
    this.containerOpen = false;
    this.currentContainer = null;
    this.invModalEl.classList.add('hidden');
    this.contModalEl.classList.add('hidden');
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
}
