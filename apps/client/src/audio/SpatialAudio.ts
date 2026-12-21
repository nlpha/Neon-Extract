import type { SoundEventPacket } from '@neon-extract/shared';

const MAX_ACTIVE_VOICES = 24;

export class SpatialAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeVoices = 0;
  private lastCoverImpactTime = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.5;
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 0.5);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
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

  private attachNodeCleanup(
    trigger: AudioScheduledSourceNode,
    nodes: AudioNode[],
    countVoice = true
  ): void {
    if (countVoice) this.activeVoices++;
    trigger.onended = () => {
      if (countVoice) {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      }
      for (let i = 0; i < nodes.length; i++) {
        try {
          nodes[i].disconnect();
        } catch {
          // Already disconnected
        }
      }
    };
  }

  private playNoiseBurst(
    dest: AudioNode,
    now: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    peakGain: number,
    durationSec: number,
    extraNodesToCleanup: AudioNode[] = []
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    this.attachNodeCleanup(src, [src, filter, gain, ...extraNodesToCleanup], false);
    const maxOffset = Math.max(0, this.noiseBuffer.duration - durationSec - 0.02);
    src.start(now, Math.random() * maxOffset, durationSec + 0.01);
  }

  public playSoundEvent(ev: SoundEventPacket): void {
    if (!this.ctx || !this.masterGain) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;
    const now = this.ctx.currentTime;

    if (ev.type === 'GUNSHOT') {
      this.playGunshot(ev.x, ev.z, ev.weaponId, now);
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
      this.attachNodeCleanup(osc, [osc, gain, panner]);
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
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(panner);
      this.attachNodeCleanup(osc, [osc, gain, panner]);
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
      this.attachNodeCleanup(osc, [osc, gain, panner]);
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
      this.attachNodeCleanup(osc, [osc, gain, panner]);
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
      this.attachNodeCleanup(osc, [osc, gain]);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (ev.type === 'DOOR_TOGGLE') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 3.5, 22);
      if (!panner) return;
      // Heavy pneumatic blast-door slide + metallic latch thud
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.16);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(panner);
      this.playNoiseBurst(panner, now, 'bandpass', 520, 210, 1.8, 0.18, 0.16);
      this.attachNodeCleanup(osc, [osc, gain, panner]);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (ev.type === 'FLOOR_TRANSIT') {
      const panner = this.createSpatialPanner(ev.x, ev.z, 4.5, 26);
      if (!panner) return;
      // Dual-tone corporate elevator arrival chime + low servo hum
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(880.0, now + 0.11); // A5
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(panner);
      this.playNoiseBurst(panner, now, 'lowpass', 320, 140, 1.2, 0.12, 0.24);
      this.attachNodeCleanup(osc, [osc, gain, panner]);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  private playGunshot(x: number, z: number, weaponId: string | undefined, now: number): void {
    if (!this.ctx) return;
    const panner = this.createSpatialPanner(x, z, 5, 52);
    if (!panner) return;

    const jitter = 0.96 + Math.random() * 0.08;

    if (weaponId === 'mono_blade') {
      this.playNoiseBurst(panner, now, 'bandpass', 900 * jitter, 2500 * jitter, 2.2, 0.24, 0.085, [
        panner,
      ]);
      return;
    }

    if (weaponId === 'helios_rail') {
      // High-voltage capacitor discharge + crisp supersonic crack
      const osc = this.ctx.createOscillator();
      const bodyGain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1450 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(160 * jitter, now + 0.11);
      bodyGain.gain.setValueAtTime(0.28, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(bodyGain);
      bodyGain.connect(panner);

      this.playNoiseBurst(panner, now, 'highpass', 2600, 1200, 1.4, 0.32, 0.08);
      this.attachNodeCleanup(osc, [osc, bodyGain, panner]);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    if (weaponId === 'drone_pulse' || weaponId === 'airlock_turret') {
      const osc = this.ctx.createOscillator();
      const bodyGain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(560 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(145 * jitter, now + 0.085);
      bodyGain.gain.setValueAtTime(0.22, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(bodyGain);
      bodyGain.connect(panner);

      this.playNoiseBurst(panner, now, 'bandpass', 2400 * jitter, 1100, 2.0, 0.18, 0.055);
      this.attachNodeCleanup(osc, [osc, bodyGain, panner]);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (weaponId === 'breacher_shotgun') {
      // Heavy low-end boom + wide-band blast crack
      const osc = this.ctx.createOscillator();
      const bodyGain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(155 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.13);
      bodyGain.gain.setValueAtTime(0.46, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
      osc.connect(bodyGain);
      bodyGain.connect(panner);

      this.playNoiseBurst(panner, now, 'lowpass', 1400 * jitter, 240, 0.9, 0.45, 0.125);
      this.attachNodeCleanup(osc, [osc, bodyGain, panner]);
      osc.start(now);
      osc.stop(now + 0.155);
      return;
    }

    // Ballistic rifles / SMGs / sidearm: layered transient crack + tight low-end body punch
    const isSmg = weaponId === 'vx9_smg';
    const isSidearm = weaponId === 'sidearm_9mm';

    const osc = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    osc.type = 'triangle';
    const startFreq = (isSidearm ? 300 : isSmg ? 270 : 215) * jitter;
    const endFreq = isSidearm ? 78 : isSmg ? 68 : 48;
    const bodyDur = isSidearm ? 0.06 : isSmg ? 0.068 : 0.09;

    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + bodyDur);
    bodyGain.gain.setValueAtTime(isSidearm ? 0.28 : isSmg ? 0.3 : 0.36, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + bodyDur + 0.01);
    osc.connect(bodyGain);
    bodyGain.connect(panner);

    const crackFreq = (isSidearm ? 2200 : isSmg ? 1850 : 1350) * jitter;
    const crackDur = isSidearm ? 0.04 : isSmg ? 0.048 : 0.068;
    const crackGain = isSidearm ? 0.26 : isSmg ? 0.28 : 0.36;
    this.playNoiseBurst(panner, now, 'bandpass', crackFreq, crackFreq * 0.45, 1.2, crackGain, crackDur);

    this.attachNodeCleanup(osc, [osc, bodyGain, panner]);
    osc.start(now);
    osc.stop(now + Math.max(bodyDur, crackDur) + 0.015);
  }

  public playCoverImpact(x: number, z: number, weaponId?: string): void {
    if (!this.ctx || !this.masterGain) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;
    const now = this.ctx.currentTime;
    // Light 18ms throttle so shotgun pellet clusters don't stack identically
    if (now - this.lastCoverImpactTime < 0.018) return;
    this.lastCoverImpactTime = now;

    const panner = this.createSpatialPanner(x, z, 3, 28);
    if (!panner) return;

    const jitter = 0.9 + Math.random() * 0.2;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime((weaponId === 'helios_rail' ? 320 : 195) * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.038);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

    osc.connect(gain);
    gain.connect(panner);

    this.playNoiseBurst(panner, now, 'highpass', 2800 * jitter, 1400, 1.5, 0.16, 0.036);
    this.attachNodeCleanup(osc, [osc, gain, panner]);
    osc.start(now);
    osc.stop(now + 0.048);
  }

  public playHitConfirm(isShield: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;
    const now = this.ctx.currentTime;

    if (isShield) {
      // Crystalline electric Subdermal Shield crack
      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      oscA.type = 'triangle';
      oscB.type = 'sine';
      oscA.frequency.setValueAtTime(1480, now);
      oscA.frequency.exponentialRampToValueAtTime(980, now + 0.055);
      oscB.frequency.setValueAtTime(2240, now);
      oscB.frequency.exponentialRampToValueAtTime(1520, now + 0.045);

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(this.masterGain);

      this.playNoiseBurst(this.masterGain, now, 'highpass', 4200, 2800, 1.8, 0.09, 0.032);
      this.attachNodeCleanup(oscA, [oscA, oscB, gain]);
      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 0.065);
      oscB.stop(now + 0.065);
    } else {
      // Tight HP hit: visceral low-mid thump + crisp tick
      const thump = this.ctx.createOscillator();
      const tick = this.ctx.createOscillator();
      const thumpGain = this.ctx.createGain();
      const tickGain = this.ctx.createGain();

      thump.type = 'sine';
      thump.frequency.setValueAtTime(190, now);
      thump.frequency.exponentialRampToValueAtTime(66, now + 0.05);
      thumpGain.gain.setValueAtTime(0.24, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      tick.type = 'triangle';
      tick.frequency.setValueAtTime(1320, now);
      tick.frequency.exponentialRampToValueAtTime(880, now + 0.025);
      tickGain.gain.setValueAtTime(0.15, now);
      tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

      thump.connect(thumpGain);
      thumpGain.connect(this.masterGain);
      tick.connect(tickGain);
      tickGain.connect(this.masterGain);

      this.attachNodeCleanup(thump, [thump, tick, thumpGain, tickGain]);
      thump.start(now);
      tick.start(now);
      thump.stop(now + 0.06);
      tick.stop(now + 0.035);
    }
  }

  public playDamageTaken(isShield: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (isShield) {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.075);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    }
    osc.connect(gain);
    gain.connect(this.masterGain);
    this.attachNodeCleanup(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.11);
  }
}
