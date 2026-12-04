import {
  EXTRACT_DURATION_SEC,
  EXTRACT_OFF_PAD_DECAY_PER_SEC,
  EXTRACT_PROXIMITY_WARN_M,
  dirToYaw,
  type ExtractionZoneState,
  type MapZone,
  type SoundEventPacket,
} from '@neon-extract/shared';
import type { ExtractedPlayerPayload, PlayerSession, SimState } from './SimTypes.js';

export interface ExtractionStepResult {
  extractionStates: ExtractionZoneState[];
  nextBeaconSoundTimerMs: number;
}

export interface StepExtractionParams {
  sim: SimState;
  extractPads: MapZone[];
  dtSec: number;
  dtMs: number;
  extractBeaconSoundTimerMs: number;
  extractedPlayers: ExtractedPlayerPayload[];
  globalSoundEvents: SoundEventPacket[];
}

export function stepExtractionPads({
  sim,
  extractPads,
  dtSec,
  dtMs,
  extractBeaconSoundTimerMs,
  extractedPlayers,
  globalSoundEvents,
}: StepExtractionParams): ExtractionStepResult {
  const extractionStates: ExtractionZoneState[] = [];
  const onPadPlayerIds = new Set<string>();
  const activeBeaconPads: MapZone[] = [];

  for (const pad of extractPads) {
    const playersOnPad: PlayerSession[] = [];
    for (const p of sim.players.values()) {
      if (!p.alive) continue;
      if (Math.hypot(p.x - pad.x, p.z - pad.z) <= pad.radius) {
        playersOnPad.push(p);
        onPadPlayerIds.add(p.id);
      }
    }

    const contested = playersOnPad.length >= 2;
    for (const p of playersOnPad) {
      p.extractContested = contested;
      if (!contested) {
        p.extractProgress = Math.min(1, p.extractProgress + dtSec / EXTRACT_DURATION_SEC);
      }
      const threatAngles: number[] = [];
      for (const other of sim.players.values()) {
        if (!other.alive || other.id === p.id) continue;
        const d = Math.hypot(other.x - p.x, other.z - p.z);
        if (d <= EXTRACT_PROXIMITY_WARN_M) {
          threatAngles.push(dirToYaw(other.x - p.x, other.z - p.z));
        }
      }
      p.extractThreatAngles = threatAngles;
    }
  }

  for (const p of sim.players.values()) {
    if (!p.alive) continue;
    if (!onPadPlayerIds.has(p.id)) {
      p.extractContested = false;
      p.extractThreatAngles = [];
      if (p.extractProgress > 0) {
        p.extractProgress = Math.max(
          0,
          p.extractProgress - (EXTRACT_OFF_PAD_DECAY_PER_SEC / EXTRACT_DURATION_SEC) * dtSec
        );
      }
    }

    if (p.extractProgress >= 1.0) {
      p.alive = false;
      sim.world.removeRigidBody(p.body);
      extractedPlayers.push({
        playerId: p.id,
        guestId: p.guestId,
        credits: p.credits,
        loadout: structuredClone(p.loadout),
        backpack: p.backpack.map((b) => ({ ...b })),
        neuralCache: p.neuralCache ? { ...p.neuralCache } : null,
      });
    }
  }

  for (const pad of extractPads) {
    let maxProg = 0;
    for (const p of sim.players.values()) {
      if (!p.alive) continue;
      if (p.extractProgress > 0 && Math.hypot(p.x - pad.x, p.z - pad.z) <= pad.radius + 10) {
        maxProg = Math.max(maxProg, p.extractProgress);
      }
    }
    const beaconActive = maxProg > 0;
    if (beaconActive) activeBeaconPads.push(pad);
    extractionStates.push({
      zoneId: pad.id,
      active: true,
      beaconActive,
      maxBeaconProgress: maxProg,
    });
  }

  let nextBeaconSoundTimerMs = extractBeaconSoundTimerMs;
  if (activeBeaconPads.length > 0) {
    nextBeaconSoundTimerMs -= dtMs;
    if (nextBeaconSoundTimerMs <= 0) {
      nextBeaconSoundTimerMs = 2000;
      for (const pad of activeBeaconPads) {
        globalSoundEvents.push({ x: pad.x, z: pad.z, type: 'EXTRACT_BEACON' });
        const nearby = Array.from(sim.drones.values())
          .filter((d) => d.alive && d.state !== 'COMBAT')
          .map((d) => ({ d, distSq: (d.x - pad.x) ** 2 + (d.z - pad.z) ** 2 }))
          .filter((entry) => entry.distSq <= 28 * 28)
          .sort((a, b) => a.distSq - b.distSq)
          .slice(0, 2);
        for (const entry of nearby) {
          entry.d.alertSound(pad.x, pad.z, 28 * 28);
        }
      }
    }
  } else {
    nextBeaconSoundTimerMs = 0;
  }

  return { extractionStates, nextBeaconSoundTimerMs };
}
