import type { DevTools } from '../dev/DevTools.js';
import type { CameraController } from '../engine/CameraController.js';
import type { NetClient } from '../net/NetClient.js';
import type { HUD } from '../ui/HUD.js';

export interface InputControllerContext {
  camCtrl: CameraController;
  hud: HUD;
  net: NetClient;
  devTools?: DevTools | null;
  isActiveRaid: () => boolean;
  isShowcaseMode: () => boolean;
  getPlayerPosition: () => { x: number; z: number };
  onInteractDoorOrWorld: (secondary?: boolean) => boolean;
  onToggleShowcaseFov: () => void;
  onExitShowcase: () => void;
}

export class InputController {
  private readonly ctx: InputControllerContext;
  private readonly keys = new Set<string>();
  private mouseX = window.innerWidth * 0.5;
  private mouseY = window.innerHeight * 0.5;
  private middleDragging = false;
  private lastDragX = 0;

  constructor(ctx: InputControllerContext) {
    this.ctx = ctx;
  }

  public reset(): void {
    this.keys.clear();
    this.middleDragging = false;
  }

  public getHeldKeys(): ReadonlySet<string> {
    return this.keys;
  }

  public applyCameraRotation(dtSec: number): void {
    if (this.keys.has('KeyQ')) this.ctx.camCtrl.rotateYaw(2.1 * dtSec);
    if (this.keys.has('KeyE')) this.ctx.camCtrl.rotateYaw(-2.1 * dtSec);
  }

  public getMovementVector(): { moveX: number; moveZ: number } {
    const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const right = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    return this.ctx.camCtrl.transformWASD(forward, right);
  }

  public getAimCursor(): { x: number; z: number } {
    return this.ctx.camCtrl.screenToAimPlane(
      this.mouseX,
      this.mouseY,
      window.innerWidth,
      window.innerHeight
    );
  }

  public bind(): void {
    const { camCtrl, hud, net, devTools } = this.ctx;

    window.addEventListener('keydown', (e) => {
      if (devTools) {
        const wasFreeCam = devTools.freeCamActive;
        if (devTools.handleKeyDown(e)) {
          if (!wasFreeCam && devTools.freeCamActive) {
            net.latched.firingHeld = false;
          }
          return;
        }
        if (devTools.freeCamActive) {
          this.keys.add(e.code);
          return;
        }
      }
      if (this.ctx.isShowcaseMode()) {
        this.keys.add(e.code);
        if (e.code === 'KeyV') {
          this.ctx.onToggleShowcaseFov();
        } else if (e.code === 'KeyF') {
          this.ctx.onInteractDoorOrWorld(false);
        } else if (e.code === 'KeyG') {
          this.ctx.onInteractDoorOrWorld(true);
        } else if (e.code === 'Escape') {
          this.ctx.onExitShowcase();
        }
        return;
      }
      if (!this.ctx.isActiveRaid()) return;
      const code = e.code;
      this.keys.add(code);

      if (code === 'Tab') {
        e.preventDefault();
        hud.toggleInventory();
        return;
      }

      if (code === 'Escape') {
        if (hud.inventoryOpen) hud.toggleInventory();
        else if (hud.containerOpen) hud.closeContainer();
        else net.latched.cancelLatched = true;
        return;
      }

      if (code === 'Space') {
        e.preventDefault();
        net.latched.useOSLatched = true;
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        net.latched.useLegsLatched = true;
      } else if (code === 'KeyR') {
        if (!hud.inventoryOpen && !hud.containerOpen) {
          net.latched.reloadingLatched = true;
        }
      } else if (code === 'Digit1') {
        net.latched.activeWeaponSlot = 0;
      } else if (code === 'Digit2') {
        net.latched.activeWeaponSlot = 1;
      } else if (code === 'Digit3') {
        net.sendAction({ type: 'ACTION', action: 'USE_CONSUMABLE', consumableKind: 'MED_STIM' });
      } else if (code === 'Digit4') {
        net.sendAction({ type: 'ACTION', action: 'USE_CONSUMABLE', consumableKind: 'SHIELD_CELL' });
      } else if (code === 'KeyG') {
        this.ctx.onInteractDoorOrWorld(true);
      } else if (code === 'KeyF') {
        if (hud.containerOpen) {
          hud.closeContainer();
          return;
        }
        if (this.ctx.onInteractDoorOrWorld(false)) {
          return;
        }
        const playerPos = this.ctx.getPlayerPosition();
        const { entities } = net.getInterpolatedEntities();
        const nearContainer = entities.find(
          (ent) =>
            ent.kind === 'LOOT_CONTAINER' &&
            Math.hypot(ent.x - playerPos.x, ent.z - playerPos.z) <= 3.5
        );
        if (nearContainer) {
          net.sendAction({
            type: 'ACTION',
            action: 'OPEN_CONTAINER',
            targetEntityId: nearContainer.id,
          });
        } else {
          net.sendAction({ type: 'ACTION', action: 'INTERACT_LOOT' });
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (this.middleDragging) {
        const dx = e.clientX - this.lastDragX;
        this.lastDragX = e.clientX;
        camCtrl.rotateYaw(-dx * 0.006);
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (devTools?.freeCamActive) {
        if (e.button === 1) {
          e.preventDefault();
          this.middleDragging = true;
          this.lastDragX = e.clientX;
        }
        return;
      }
      if (this.ctx.isShowcaseMode()) {
        if (e.button === 1) {
          e.preventDefault();
          this.middleDragging = true;
          this.lastDragX = e.clientX;
        }
        return;
      }
      if (!this.ctx.isActiveRaid()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest('.raid-modal') || target.closest('.elevator-panel'))) return;

      if (e.button === 0) {
        net.latched.firingHeld = true;
        net.latched.firingLatched = true;
      } else if (e.button === 1) {
        e.preventDefault();
        this.middleDragging = true;
        this.lastDragX = e.clientX;
      } else if (e.button === 2) {
        net.latched.useOSLatched = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) net.latched.firingHeld = false;
      else if (e.button === 1) this.middleDragging = false;
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (devTools?.handleWheel(e)) return;
        if (!this.ctx.isActiveRaid() || hud.inventoryOpen || hud.containerOpen) return;
        if (Math.abs(e.deltaY) > 0) {
          net.latched.activeWeaponSlot = net.latched.activeWeaponSlot === 0 ? 1 : 0;
        }
      },
      { passive: false }
    );

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('blur', () => {
      this.keys.clear();
      net.latched.firingHeld = false;
      this.middleDragging = false;
    });
  }
}
