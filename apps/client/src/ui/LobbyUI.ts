import {
  getItemDef,
  getItemSellValue,
  type MarketOfferDTO,
  type PlayerProfileDTO,
} from '@neon-extract/shared';
import type { ApiClient } from '../net/ApiClient.js';
import { EquipmentDollWidget } from './EquipmentDollWidget.js';
import {
  GridBackpackWidget,
  getActiveDragPayload,
  setActiveDragPayload,
} from './GridBackpackWidget.js';

type StashTab = 'WEAPON' | 'IMPLANT' | 'VALUABLE';

export class LobbyUI {
  private readonly root: HTMLElement;
  private readonly api: ApiClient;
  private readonly onDeploy: (callsign: string) => Promise<void>;
  private readonly onOpenShowcase?: () => void;

  private overlayEl!: HTMLElement;
  private dollWidget!: EquipmentDollWidget;
  private backpackWidget!: GridBackpackWidget;
  private profile: PlayerProfileDTO | null = null;
  private marketStock: MarketOfferDTO[] = [];
  private marketRotatesAt = 0;
  private activeTab: StashTab = 'WEAPON';
  private errorMsg = '';
  private isDeploying = false;
  private marketRefreshing = false;

  constructor(
    container: HTMLElement,
    api: ApiClient,
    onDeploy: (callsign: string) => Promise<void>,
    onOpenShowcase?: () => void
  ) {
    const wrapper = document.createElement('div');
    wrapper.id = 'ne-lobby-root';
    container.appendChild(wrapper);
    this.root = wrapper;
    this.api = api;
    this.onDeploy = onDeploy;
    this.onOpenShowcase = onOpenShowcase;
    this.buildShell();
  }

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="overlay" id="ne-lobby-overlay">
        <div class="hub-shell">
          <div class="hub-header">
            <div>
              <h1 class="title">NEON EXTRACT</h1>
              <div class="subtitle" id="ne-guest-label">SECTOR 09 // CONNECTING...</div>
            </div>
            <div style="display:flex; align-items:center; gap:14px;">
              <input type="text" id="ne-callsign" value="Runner-09" maxlength="20" style="width:150px;" />
              <div style="text-align:right;">
                <div style="font-size:10px; color:var(--muted);">CREDITS</div>
                <div class="credits-val" id="ne-hub-credits">0 Cr</div>
              </div>
              <button type="button" class="btn-small" id="ne-showcase-btn" style="padding:8px 12px;">ASSET SHOWCASE</button>
              <button type="button" class="btn-primary" id="ne-deploy-btn">DEPLOY</button>
            </div>
          </div>

          <div class="overflow-banner hidden" id="ne-overflow-banner"></div>
          <div class="hub-error" id="ne-hub-error"></div>

          <div class="hub-grid">
            <div class="hub-panel">
              <div class="section-label"><span>Cyberware &amp; Weapons Rig</span><span id="ne-starter-hint" style="color:var(--green); font-size:10px;"></span></div>
              <div id="ne-doll-host"></div>
              <div class="section-label" style="margin-top:4px;"><span>Pre-Raid Backpack (6×5)</span></div>
              <div id="ne-backpack-grid-host"></div>
            </div>

            <div class="hub-panel stash-dropzone" id="ne-stash-dropzone">
              <div class="section-label">
                <span>Stash (32 Slots) &bull; Drop gear here to store</span>
                <button type="button" class="btn-small amber" id="ne-sell-valuables">Sell All Valuables</button>
              </div>
              <div class="tab-row">
                <button type="button" class="tab-btn active" data-tab="WEAPON">Weapons</button>
                <button type="button" class="tab-btn" data-tab="IMPLANT">Implants</button>
                <button type="button" class="tab-btn" data-tab="VALUABLE">Valuables &amp; Meds</button>
              </div>
              <div class="slot-grid" id="ne-stash-grid" style="max-height:520px;"></div>
            </div>

            <div class="hub-panel">
              <div class="section-label">
                <span>Black Market</span>
                <span id="ne-market-timer" style="color:var(--amber); font-size:10px;">--:--</span>
              </div>
              <div class="slot-list" id="ne-market-list" style="max-height:570px;"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.overlayEl = this.root.querySelector('#ne-lobby-overlay')!;

    this.dollWidget = new EquipmentDollWidget(
      this.root.querySelector('#ne-doll-host') as HTMLElement,
      {
        onEquipDrop: (payload, targetSlot) => {
          if (payload.source === 'stash' || payload.source === 'backpack') {
            void this.runAction(async () => {
              this.profile = await this.api.stashEquip(payload.instanceId, targetSlot);
            });
          }
        },
      }
    );

    const bpHost = this.root.querySelector('#ne-backpack-grid-host') as HTMLElement;
    this.backpackWidget = new GridBackpackWidget(bpHost, {
      cellSizePx: 40,
      onMoveInGrid: (instanceId, gx, gy, rotated) => {
        void this.runAction(async () => {
          this.profile = await this.api.moveBackpackItem(instanceId, gx, gy, rotated);
        });
      },
      onDropExternal: (payload, gx, gy, rotated) => {
        if (payload.source === 'stash' && payload.stashSlot !== undefined) {
          void this.runAction(async () => {
            this.profile = await this.api.moveToBackpack(
              payload.stashSlot!,
              gx,
              gy,
              rotated
            );
          });
        } else if (payload.source === 'loadout' && payload.loadoutSlot) {
          void this.runAction(async () => {
            this.profile = await this.api.stashUnequip(payload.loadoutSlot!, {
              gridX: gx,
              gridY: gy,
              rotated,
            });
          });
        }
      },
      getActionsForItem: (item) => {
        if (item.starterBound) return [];
        const sellVal = getItemSellValue(item);
        return [
          {
            label: `Sell ${sellVal}Cr`,
            variant: 'amber',
            onClick: () => {
              void this.runAction(async () => {
                const res = await this.api.sellItem(item.instanceId);
                this.profile = res.profile;
                this.errorMsg = `Sold for +${res.creditsAdded} Cr.`;
              });
            },
          },
        ];
      },
    });

    // Stash panel dropzone (drag from Backpack or Loadout Rig to store in Stash)
    const stashDz = this.root.querySelector('#ne-stash-dropzone') as HTMLElement;
    stashDz.addEventListener('dragover', (e) => {
      const drag = getActiveDragPayload();
      if (!drag) return;
      if (drag.source === 'backpack' || drag.source === 'loadout') {
        e.preventDefault();
        stashDz.classList.add('drop-active');
      }
    });
    stashDz.addEventListener('dragleave', (e) => {
      if (!stashDz.contains(e.relatedTarget as Node | null)) {
        stashDz.classList.remove('drop-active');
      }
    });
    stashDz.addEventListener('drop', (e) => {
      e.preventDefault();
      stashDz.classList.remove('drop-active');
      const drag = getActiveDragPayload();
      if (!drag) return;
      if (drag.source === 'backpack') {
        void this.runAction(async () => {
          this.profile = await this.api.moveToStash(drag.instanceId);
        });
      } else if (drag.source === 'loadout' && drag.loadoutSlot) {
        void this.runAction(async () => {
          this.profile = await this.api.stashUnequip(drag.loadoutSlot!);
        });
      }
      setActiveDragPayload(null);
    });

    this.root.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.root.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeTab = (btn.getAttribute('data-tab') as StashTab) || 'WEAPON';
        this.renderProfile();
      });
    });

    this.root.querySelector('#ne-sell-valuables')!.addEventListener('click', () => {
      void this.runAction(async () => {
        const res = await this.api.sellValuables();
        this.profile = res.profile;
        this.errorMsg = res.creditsAdded > 0 ? `Sold valuables for +${res.creditsAdded} Cr.` : '';
      });
    });

    this.root.querySelector('#ne-showcase-btn')!.addEventListener('click', () => {
      this.onOpenShowcase?.();
    });

    this.root.querySelector('#ne-deploy-btn')!.addEventListener('click', () => {
      if (this.isDeploying) return;
      this.isDeploying = true;
      const input = this.root.querySelector('#ne-callsign') as HTMLInputElement;
      void this.runAction(async () => {
        try {
          await this.onDeploy(input.value || 'Runner-09');
        } finally {
          this.isDeploying = false;
        }
      });
    });

    window.setInterval(() => {
      if (!this.overlayEl.classList.contains('hidden')) {
        this.updateMarketTimer();
      }
    }, 1000);
  }

  public show(): void {
    this.overlayEl.classList.remove('hidden');
  }

  public hide(): void {
    this.overlayEl.classList.add('hidden');
  }

  public async refresh(): Promise<void> {
    const [profile, market] = await Promise.all([
      this.api.getProfile().catch(() => this.api.ensureGuestAuth()),
      this.api.getMarket(),
    ]);
    this.profile = profile;
    this.marketStock = market.stock;
    this.marketRotatesAt = market.rotatesAtUnixMs;
    this.errorMsg = '';
    this.renderProfile();
    this.renderMarket();
  }

  private async runAction(fn: () => Promise<void>): Promise<void> {
    try {
      this.errorMsg = '';
      await fn();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    }
    this.renderProfile();
  }

  private renderProfile(): void {
    const errEl = this.root.querySelector('#ne-hub-error')!;
    errEl.textContent = this.errorMsg;

    const p = this.profile;
    if (!p) return;

    this.root.querySelector('#ne-guest-label')!.textContent = `SECTOR 09 // ${p.guestId}`;
    this.root.querySelector('#ne-hub-credits')!.textContent = `${p.credits} Cr`;

    const deployBtn = this.root.querySelector('#ne-deploy-btn') as HTMLButtonElement;
    deployBtn.disabled = p.stashOverflow.length > 0;

    const emptyLoadout =
      !p.loadout.weapons[0] &&
      !p.loadout.weapons[1] &&
      Object.values(p.loadout.implants).every((x) => !x);
    this.root.querySelector('#ne-starter-hint')!.textContent = emptyLoadout
      ? 'Empty -> Free Starter Kit'
      : 'Rig Armed';

    // Overflow banner
    const overflowEl = this.root.querySelector('#ne-overflow-banner')!;
    if (p.stashOverflow.length > 0) {
      overflowEl.classList.remove('hidden');
      overflowEl.innerHTML = `
        <div style="font-size:12px; font-weight:700; color:var(--magenta);">
          EXTRACTION OVERFLOW (${p.stashOverflow.length}) — Resolve before deploying:
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:8px;">
          ${p.stashOverflow
            .map((item) => {
              const def = getItemDef(item.itemId);
              const val = getItemSellValue(item);
              return `
                <div class="item-card tier-${item.tier}" style="min-width:190px;">
                  <div class="item-title">${def?.name ?? item.itemId} [T${item.tier}]</div>
                  <div class="item-actions">
                    <button type="button" class="btn-small" data-ov-act="MOVE_TO_STASH" data-id="${item.instanceId}">To Stash</button>
                    <button type="button" class="btn-small amber" data-ov-act="SELL" data-id="${item.instanceId}">Sell ${val}Cr</button>
                    <button type="button" class="btn-small warn" data-ov-act="DISCARD" data-id="${item.instanceId}">Discard</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
      overflowEl.querySelectorAll('[data-ov-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-id')!;
          const act = btn.getAttribute('data-ov-act') as 'MOVE_TO_STASH' | 'SELL' | 'DISCARD';
          void this.runAction(async () => {
            this.profile = await this.api.resolveOverflow(id, act);
          });
        });
      });
    } else {
      overflowEl.classList.add('hidden');
      overflowEl.innerHTML = '';
    }

    // Body Rig + 6x5 Grid Pre-Raid Backpack
    this.dollWidget.setLoadout(p.loadout);
    this.backpackWidget.setItems(p.raidBackpack);

    // 32-Slot Stash (drag-only moving/equipping; Sell button retained)
    const stashEl = this.root.querySelector('#ne-stash-grid')!;
    const cards: string[] = [];
    p.stash.forEach((item, idx) => {
      if (!item) return;
      const def = getItemDef(item.itemId);
      const cat = def?.category ?? 'VALUABLE';
      const matches =
        this.activeTab === 'VALUABLE'
          ? cat === 'VALUABLE' || cat === 'CONSUMABLE'
          : cat === this.activeTab;
      if (!matches) return;

      const sellVal = getItemSellValue(item);
      const sizeTxt = `${def?.gridW ?? 1}×${def?.gridH ?? 1}`;

      cards.push(`
        <div class="item-card tier-${item.tier}" style="cursor:grab;" draggable="true" data-stash-slot="${idx}">
          <div class="item-title">${def?.name ?? item.itemId} [T${item.tier}]${item.quantity > 1 ? ` ×${item.quantity}` : ''}</div>
          <div class="item-meta">Size ${sizeTxt} &bull; Drag to Rig/Pack</div>
          <div class="item-actions">
            ${
              !item.starterBound
                ? `<button type="button" class="btn-small amber" data-sell-id="${item.instanceId}">Sell ${sellVal}Cr</button>`
                : ''
            }
          </div>
        </div>
      `);
    });

    const freeSlots = p.stash.filter((x) => x === null).length;
    stashEl.innerHTML =
      cards.length > 0
        ? cards.join('')
        : `<div class="item-card empty" style="grid-column:span 4;">No items in this tab (${freeSlots}/32 slots free)</div>`;

    stashEl.querySelectorAll('[data-stash-slot]').forEach((card) => {
      const idx = Number(card.getAttribute('data-stash-slot'));
      const item = p.stash[idx];
      if (!item) return;
      card.addEventListener('dragstart', (e) => {
        (e as DragEvent).dataTransfer?.setData('text/plain', item.instanceId);
        setActiveDragPayload({
          source: 'stash',
          itemId: item.itemId,
          instanceId: item.instanceId,
          tier: item.tier,
          quantity: item.quantity,
          starterBound: item.starterBound,
          rotated: false,
          stashSlot: idx,
        });
      });
    });

    stashEl.querySelectorAll('[data-sell-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-sell-id')!;
        void this.runAction(async () => {
          const res = await this.api.sellItem(id);
          this.profile = res.profile;
          this.errorMsg = `Sold for +${res.creditsAdded} Cr.`;
        });
      });
    });
  }

  private updateMarketTimer(): void {
    const el = this.root.querySelector('#ne-market-timer');
    if (!el || !this.marketRotatesAt) return;
    const remSec = Math.max(0, Math.floor((this.marketRotatesAt - Date.now()) / 1000));
    const m = Math.floor(remSec / 60);
    const s = remSec % 60;
    el.textContent = `Rotates ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

    if (remSec <= 0 && !this.marketRefreshing) {
      this.marketRefreshing = true;
      void this.api
        .getMarket()
        .then((market) => {
          this.marketStock = market.stock;
          this.marketRotatesAt = market.rotatesAtUnixMs;
          this.renderMarket();
        })
        .catch(() => {})
        .finally(() => {
          this.marketRefreshing = false;
        });
    }
  }

  private renderMarket(): void {
    this.updateMarketTimer();
    const mktEl = this.root.querySelector('#ne-market-list')!;
    mktEl.innerHTML = this.marketStock
      .map((o) => {
        const def = getItemDef(o.itemId);
        return `
          <div class="item-card tier-${o.tier}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <div>
                <div class="item-title">${def?.name ?? o.itemId} [T${o.tier}]${o.isRotatingStock ? ' ★' : ''}</div>
                <div class="item-meta">${def?.gridW ?? 1}×${def?.gridH ?? 1} &bull; ${def?.description ?? ''}</div>
              </div>
              <button type="button" class="btn-small amber" data-buy="${o.offerId}">${o.priceCr} Cr</button>
            </div>
          </div>
        `;
      })
      .join('');

    mktEl.querySelectorAll('[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const offerId = btn.getAttribute('data-buy')!;
        void this.runAction(async () => {
          this.profile = await this.api.marketBuy(offerId, 1);
        });
      });
    });
  }
}
