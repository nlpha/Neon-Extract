import {
  getItemDef,
  isItemValidForSlot,
  type EquippedLoadout,
  type InventoryItemInstance,
  type LoadoutSlotKey,
} from '@neon-extract/shared';
import {
  getActiveDragPayload,
  setActiveDragPayload,
  type ActiveDragPayload,
} from './GridBackpackWidget.js';

interface DollSlotLayout {
  key: LoadoutSlotKey;
  label: string;
  area: string;
}

const DOLL_SLOTS: DollSlotLayout[] = [
  { key: 'optics', label: 'OPTICS', area: 'optics' },
  { key: 'neural', label: 'NEURAL OS', area: 'neural' },
  { key: 'subdermal', label: 'SUBDERMAL', area: 'subdermal' },
  { key: 'arms', label: 'ARMS', area: 'arms' },
  { key: 'legs', label: 'LEGS', area: 'legs' },
  { key: 'weapon0', label: 'PRIMARY', area: 'weapon0' },
  { key: 'weapon1', label: 'SECONDARY', area: 'weapon1' },
];

export interface EquipmentDollOptions {
  onEquipDrop: (payload: ActiveDragPayload, targetSlot: LoadoutSlotKey) => void;
}

export class EquipmentDollWidget {
  private readonly root: HTMLElement;
  private readonly opts: EquipmentDollOptions;
  private loadout: EquippedLoadout | null = null;
  private slotEls = new Map<LoadoutSlotKey, HTMLElement>();

  constructor(container: HTMLElement, opts: EquipmentDollOptions) {
    this.root = container;
    this.opts = opts;
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="doll-container">
        <svg class="doll-svg" viewBox="0 0 120 200" aria-hidden="true">
          <!-- Cyberpunk Proxy Anatomical Silhouette -->
          <circle cx="60" cy="24" r="14" class="doll-part" />
          <line x1="60" y1="38" x2="60" y2="46" class="doll-spine" />
          <polygon points="36,48 84,48 76,104 44,104" class="doll-part" />
          <line x1="60" y1="48" x2="60" y2="104" class="doll-spine" />
          <polygon points="24,52 34,52 30,104 20,104" class="doll-part" />
          <polygon points="86,52 96,52 100,104 90,104" class="doll-part" />
          <polygon points="44,108 58,108 54,182 40,182" class="doll-part" />
          <polygon points="62,108 76,108 80,182 66,182" class="doll-part" />
          <!-- Neural & Visor accents -->
          <rect x="50" y="20" width="20" height="5" rx="2" class="doll-visor" />
          <circle cx="60" cy="68" r="5" class="doll-core" />
        </svg>
        <div class="doll-slots-grid">
          ${DOLL_SLOTS.map(
            (s) =>
              `<div class="doll-slot" data-doll-slot="${s.key}" style="grid-area:${s.area};"></div>`
          ).join('')}
        </div>
      </div>
    `;

    for (const s of DOLL_SLOTS) {
      const el = this.root.querySelector(`[data-doll-slot="${s.key}"]`) as HTMLElement;
      this.slotEls.set(s.key, el);

      el.addEventListener('dragover', (e) => {
        const drag = getActiveDragPayload();
        if (!drag) return;
        e.preventDefault();
        const valid =
          !drag.creditsAmount &&
          drag.source !== 'loadout' &&
          isItemValidForSlot(drag.itemId, s.key);
        el.classList.toggle('valid-drop', valid);
        el.classList.toggle('invalid-drop', !valid);
      });

      el.addEventListener('dragleave', () => {
        el.classList.remove('valid-drop', 'invalid-drop');
      });

      el.addEventListener('drop', (e) => {
        e.preventDefault();
        el.classList.remove('valid-drop', 'invalid-drop');
        const drag = getActiveDragPayload();
        if (!drag || drag.creditsAmount || drag.source === 'loadout') return;
        if (!isItemValidForSlot(drag.itemId, s.key)) return;
        this.opts.onEquipDrop(drag, s.key);
        setActiveDragPayload(null);
      });
    }
  }

  private getItem(slot: LoadoutSlotKey): InventoryItemInstance | null {
    if (!this.loadout) return null;
    if (slot === 'weapon0') return this.loadout.weapons[0];
    if (slot === 'weapon1') return this.loadout.weapons[1];
    return this.loadout.implants[slot];
  }

  public setLoadout(loadout: EquippedLoadout): void {
    this.loadout = loadout;

    for (const s of DOLL_SLOTS) {
      const el = this.slotEls.get(s.key)!;
      const item = this.getItem(s.key);
      el.className = 'doll-slot';
      if (!item) {
        el.draggable = false;
        el.ondragstart = null;
        el.innerHTML = `
          <div class="doll-slot-lbl">${s.label}</div>
          <div class="doll-slot-empty">Empty</div>
        `;
      } else {
        const def = getItemDef(item.itemId);
        el.classList.add('armed', `tier-${item.tier}`);
        el.draggable = true;
        el.title = `${def?.name ?? item.itemId} [T${item.tier}] — Drag to Backpack or Stash to unequip`;
        el.innerHTML = `
          <div class="doll-slot-lbl">${s.label}</div>
          <div class="doll-slot-item">${def?.name ?? item.itemId}</div>
          <div class="doll-slot-meta">T${item.tier}${item.starterBound ? ' • Starter' : ''}</div>
        `;
        el.ondragstart = (e) => {
          (e as DragEvent).dataTransfer?.setData('text/plain', item.instanceId);
          setActiveDragPayload({
            source: 'loadout',
            itemId: item.itemId,
            instanceId: item.instanceId,
            tier: item.tier,
            quantity: item.quantity,
            starterBound: item.starterBound,
            rotated: false,
            loadoutSlot: s.key,
          });
        };
      }
    }
  }
}
