import type { SoundEventPacket } from '@neon-extract/shared';

export class SpatialAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.45;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public updateListener(playerX: number, playerZ: number, cameraYaw: number): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const now = this.ctx.currentTime;
    const fx = -Math.sin(cameraYaw);
    const fz = -Math.cos(cameraYaw);

    if (l.positionX) {
      l.positionX.setValueAtTime(playerX, now);
      l.positionY.setValueAtTime(2.5, now);
      l.positionZ.setValueAtTime(playerZ, now);
      l.forwardX.setValueAtTime(fx, now);
      l.forwardY.setValueAtTime(0, now);
      l.forwardZ.setValueAtTime(fz, now);
      l.upX.setValueAtTime(0, now);
      l.upY.setValueAtTime(1, now);
      l.upZ.setValueAtTime(0, now);
    } else {
      l.setPosition(playerX, 2.5, playerZ);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  private createSpatialPanner(x: number, z: number, refDist = 4, maxDist = 48): PannerNode | null {
    if (!this.ctx || !this.masterGain) return null;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.25;
    panner.positionX.value = x;
    panner.positionY.value = 1.0;
    panner.positionZ.value = z;
    panner.connect(this.masterGain);
    return panner;
  }

  private attachCleanup(
    osc: OscillatorNode,
    gain: GainNode,
    panner?: PannerNode
  ): void {
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      panner?.disconnect();
    };
  }

  public playSoundEvent(ev: SoundEventPacket): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (ev.type === 'GUNSHOT') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 5, 50);
      if (!panner) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const isDrone = ev.weaponId === 'drone_pulse';
      const isSmg = ev.weaponId === 'vx9_smg';

      osc.type = isDrone ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(isDrone ? 520 : isSmg ? 280 : 210, now);
      osc.frequency.exponentialRampToValueAtTime(isDrone ? 140 : 55, now + 0.09);

      gain.gain.setValueAtTime(isDrone ? 0.25 : 0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      osc.connect(gain);
      gain.connect(panner);
      this.attachCleanup(osc, gain, panner);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (ev.type === 'FOOTSTEP') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 2, 16);
      if (!panner) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(45, now + 0.04);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(panner);
      this.attachCleanup(osc, gain, panner);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (ev.type === 'RELOAD') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 2, 14);
      if (!panner) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.setValueAtTime(920, now + 0.05);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(panner);
      this.attachCleanup(osc, gain, panner);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (ev.type === 'OS_PULSE') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 4, 28);
      if (!panner) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(960, now + 0.25);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(panner);
      this.attachCleanup(osc, gain, panner);
      osc.start(now);
      osc.stop(now + 0.31);
    } else if (ev.type === 'EXTRACT_BEACON') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 12, 120);
      if (!panner) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(660, now + 0.12);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(panner);
      this.attachCleanup(osc, gain, panner);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (ev.type === 'VAULT_RESTOCK') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.1);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      this.attachCleanup(osc, gain);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  }

  public playHitConfirm(isShield: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isShield ? 1100 : 1450, now);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterGain);
    this.attachCleanup(osc, gain);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}
