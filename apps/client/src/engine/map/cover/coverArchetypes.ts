import type * as THREE from 'three';
import type { CorpTheme, MapColliderBlock } from '@neon-extract/shared';
import { hashBlockId } from '../MeshGeometryUtils.js';

export interface CoverMaterials {
  concreteMat: THREE.Material;
  crateMat: THREE.Material;
  containerRustMat: THREE.Material;
  generatorMat: THREE.Material;
  louverMat: THREE.Material;
  ballastMat: THREE.Material;
  roadblockMat: THREE.Material;
  hazardMat: THREE.Material;
  vehSlateMat: THREE.Material;
  vehBoneMat: THREE.Material;
  vehOliveMat: THREE.Material;
  vehCorpMat: THREE.Material;
  wreckMat: THREE.Material;
  trimMat: THREE.Material;
  skidMat: THREE.Material;
  windowMat: THREE.Material;
  tireMat: THREE.Material;
  amberGlowMat: THREE.Material;
  crimsonGlowMat: THREE.Material;
  cyanGlowMat: THREE.Material;
}

export interface CoverGeomEmitter {
  /** Axis-aligned box in local oriented frame (X = long axis, Y = up, Z = short axis). */
  pushBox(
    mat: THREE.Material,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    cx: number,
    cz: number,
    rotY: number
  ): void;
  /** Box with local X/Y/Z Euler tilt before placing in block frame. */
  pushTiltedBox(
    mat: THREE.Material,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    rx: number,
    ry: number,
    rz: number,
    cx: number,
    cz: number,
    rotY: number
  ): void;
  /** Cylinder in local oriented frame (default axis along Y; rotate via rx/rz). */
  pushCyl(
    mat: THREE.Material,
    lx: number,
    ly: number,
    lz: number,
    radius: number,
    length: number,
    rx: number,
    rz: number,
    cx: number,
    cz: number,
    rotY: number
  ): void;
  /** Attempt to emit a cached GLB fitted to the block OBB; returns false if unavailable. */
  addGlb(
    block: MapColliderBlock,
    glbId: string,
    opts: {
      bodyMat: THREE.Material;
      isVehicle: boolean;
      flip180?: boolean;
      fitHeight?: number;
      darkMatOverride?: THREE.Material;
    }
  ): boolean;
}

export type CoverArchetypeId =
  // Trains (4)
  | 'train_locomotive'
  | 'train_boxcar'
  | 'train_tanker'
  | 'train_flatbed'
  // Vehicles & Wrecks (10)
  | 'veh_sedan'
  | 'veh_police'
  | 'veh_hatchback'
  | 'veh_van'
  | 'veh_ambulance'
  | 'veh_suv'
  | 'veh_truck'
  | 'veh_semi'
  | 'veh_flatbed'
  | 'veh_wreck'
  | 'veh_jackknifed_hauler'
  // Named Tactical / Utility Cover (5)
  | 'highway_median'
  | 'evac_scanner_booth'
  | 'substation_transformer'
  | 'gantry_container_stack'
  | 'rubble_pile'
  // Low Cover (5)
  | 'low_jersey'
  | 'low_blast_wedge'
  | 'low_sandbag'
  | 'low_pipe_rack'
  | 'low_dumpster'
  // Mid Cover (5)
  | 'mid_container'
  | 'mid_generator'
  | 'mid_server_cabinet'
  | 'mid_supply_crates'
  | 'mid_security_kiosk'
  // Low Obstacles (3)
  | 'obs_planter'
  | 'obs_bollards'
  | 'obs_cable_curb';

export interface CoverArchetypeSpec {
  id: CoverArchetypeId;
  hash: number;
  paintIdx: number;
  flip180: boolean;
}

interface OrientedFrame {
  len: number;
  wid: number;
  h: number;
  cx: number;
  cz: number;
  rotY: number;
}

function getFrame(block: MapColliderBlock, flip180: boolean): OrientedFrame {
  const alongX = block.width >= block.depth;
  const len = Math.max(block.width, block.depth);
  const wid = Math.min(block.width, block.depth);
  const alignRot = alongX ? 0 : Math.PI * 0.5;
  const flipRot = flip180 ? Math.PI : 0;
  return {
    len,
    wid,
    h: block.visualHeight,
    cx: block.x,
    cz: block.z,
    rotY: block.rotationY + alignRot + flipRot,
  };
}

function pickVehicleBodyMat(mats: CoverMaterials, paintIdx: number): THREE.Material {
  switch (paintIdx & 3) {
    case 0:
      return mats.vehSlateMat;
    case 1:
      return mats.vehBoneMat;
    case 2:
      return mats.vehOliveMat;
    default:
      return mats.vehCorpMat;
  }
}

export function resolveCoverArchetype(block: MapColliderBlock): CoverArchetypeSpec {
  const h = hashBlockId(block.id);
  const paintIdx = hashBlockId(`${block.id}:paint`) & 3;
  const flip180 = ((h >>> 3) & 1) === 1;
  const m = block.meshId.toLowerCase();
  const len = Math.max(block.width, block.depth);

  // Explicit Showcase / direct overrides
  if (m === 'train_locomotive') return { id: 'train_locomotive', hash: h, paintIdx, flip180 };
  if (m === 'train_boxcar') return { id: 'train_boxcar', hash: h, paintIdx, flip180 };
  if (m === 'train_tanker') return { id: 'train_tanker', hash: h, paintIdx, flip180 };
  if (m === 'train_flatbed') return { id: 'train_flatbed', hash: h, paintIdx, flip180 };
  if (m === 'derailed_freight_car' || m.startsWith('train_')) {
    const trainTypes: CoverArchetypeId[] = [
      'train_boxcar',
      'train_flatbed',
      'train_tanker',
      'train_locomotive',
    ];
    return { id: trainTypes[h % trainTypes.length], hash: h, paintIdx, flip180 };
  }

  // Explicit vehicle overrides & legacy IDs
  if (m === 'veh_sedan' || m === 'armored_sedan') {
    return { id: 'veh_sedan', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_police' || m === 'veh_cruiser' || m === 'police_cruiser') {
    return { id: 'veh_police', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_hatchback' || m === 'hatchback') {
    return { id: 'veh_hatchback', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_van' || m === 'corp_van') {
    return { id: 'veh_van', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_ambulance' || m === 'ambulance_van') {
    return { id: 'veh_ambulance', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_suv' || m === 'suv_armored') {
    return { id: 'veh_suv', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_truck' || m === 'cargo_truck') {
    return { id: 'veh_truck', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_semi' || m === 'semi_hauler') {
    return { id: 'veh_semi', hash: h, paintIdx, flip180 };
  }
  if (m === 'veh_flatbed' || m === 'truck_flatbed') {
    return { id: 'veh_flatbed', hash: h, paintIdx, flip180 };
  }
  if (m === 'jackknifed_hauler') {
    return { id: 'veh_jackknifed_hauler', hash: h, paintIdx, flip180 };
  }
  if (m === 'highway_convoy_wreck' || m === 'veh_wreck' || m === 'wreck_chassis') {
    return { id: 'veh_wreck', hash: h, paintIdx, flip180 };
  }
  if (m === 'demo_vehicle_mid' || m.startsWith('veh_')) {
    if (len <= 5.0) {
      const shortTypes: CoverArchetypeId[] = ['veh_sedan', 'veh_police', 'veh_hatchback'];
      return { id: shortTypes[h % shortTypes.length], hash: h, paintIdx, flip180 };
    }
    if (len <= 5.8) {
      const medTypes: CoverArchetypeId[] = ['veh_van', 'veh_ambulance', 'veh_suv'];
      return { id: medTypes[h % medTypes.length], hash: h, paintIdx, flip180 };
    }
    const longTypes: CoverArchetypeId[] = ['veh_truck', 'veh_semi', 'veh_flatbed'];
    return { id: longTypes[h % longTypes.length], hash: h, paintIdx, flip180 };
  }

  // Named utility / infrastructure covers
  if (m === 'highway_median_barrier') {
    return { id: 'highway_median', hash: h, paintIdx, flip180: false };
  }
  if (m === 'evac_scanner_booth' || m === 'cover_scanner_booth') {
    return { id: 'evac_scanner_booth', hash: h, paintIdx, flip180 };
  }
  if (m === 'substation_transformer' || m === 'cover_transformer') {
    return { id: 'substation_transformer', hash: h, paintIdx, flip180: false };
  }
  if (m === 'gantry_container_stack' || m === 'cover_container_stack') {
    return { id: 'gantry_container_stack', hash: h, paintIdx, flip180 };
  }
  if (m === 'rail_wall_rubble' || m === 'rubble_pile_edge' || m === 'cover_rubble') {
    return { id: 'rubble_pile', hash: h, paintIdx, flip180 };
  }

  // Legacy & explicit low-cover IDs
  if (m === 'barricade_low' || m === 'cover_low_jersey' || m === 'jersey_barrier') {
    return { id: 'low_jersey', hash: h, paintIdx, flip180: false };
  }
  if (m === 'roadblock_wedge_low' || m === 'cover_low_wedge') {
    return { id: 'low_blast_wedge', hash: h, paintIdx, flip180 };
  }
  if (m === 'sandbag_wall_low' || m === 'cover_low_sandbag') {
    return { id: 'low_sandbag', hash: h, paintIdx, flip180: false };
  }
  if (m === 'pipe_rack_low' || m === 'cover_low_pipes') {
    return { id: 'low_pipe_rack', hash: h, paintIdx, flip180: false };
  }
  if (m === 'cover_low_dumpster' || m === 'dumpster') {
    return { id: 'low_dumpster', hash: h, paintIdx, flip180 };
  }

  // Legacy & explicit mid-cover IDs
  if (m === 'cargo_crate_low' || m === 'cover_mid_container') {
    return { id: 'mid_container', hash: h, paintIdx, flip180 };
  }
  if (m === 'generator_low' || m === 'cover_mid_generator') {
    return { id: 'mid_generator', hash: h, paintIdx, flip180 };
  }
  if (m === 'server_rack_low' || m === 'cover_mid_server') {
    return { id: 'mid_server_cabinet', hash: h, paintIdx, flip180 };
  }
  if (m === 'cover_mid_crates') {
    return { id: 'mid_supply_crates', hash: h, paintIdx, flip180 };
  }
  if (m === 'cover_mid_kiosk') {
    return { id: 'mid_security_kiosk', hash: h, paintIdx, flip180 };
  }

  // Explicit low-obstacle IDs
  if (m === 'obstacle_planter') return { id: 'obs_planter', hash: h, paintIdx, flip180: false };
  if (m === 'obstacle_bollards') return { id: 'obs_bollards', hash: h, paintIdx, flip180: false };
  if (m === 'obstacle_curb') return { id: 'obs_cable_curb', hash: h, paintIdx, flip180: false };

  // Deterministic pools by coverType / demo_* meshId
  if (m === 'demo_obstacle_low' || block.coverType === 'LOW_OBSTACLE') {
    const obsTypes: CoverArchetypeId[] = ['obs_planter', 'obs_bollards', 'obs_cable_curb'];
    return { id: obsTypes[h % obsTypes.length], hash: h, paintIdx, flip180: false };
  }
  if (m === 'demo_cover_low' || block.coverType === 'LOW_COVER') {
    const lowTypes: CoverArchetypeId[] = [
      'low_jersey',
      'low_blast_wedge',
      'low_sandbag',
      'low_pipe_rack',
      'low_dumpster',
    ];
    return { id: lowTypes[h % lowTypes.length], hash: h, paintIdx, flip180 };
  }

  const midTypes: CoverArchetypeId[] = [
    'mid_container',
    'mid_generator',
    'mid_server_cabinet',
    'mid_supply_crates',
    'mid_security_kiosk',
  ];
  return { id: midTypes[h % midTypes.length], hash: h, paintIdx, flip180 };
}

export function emitCoverArchetype(
  block: MapColliderBlock,
  spec: CoverArchetypeSpec,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  corpTheme: CorpTheme
): void {
  const f = getFrame(block, spec.flip180);
  const bodyMat = pickVehicleBodyMat(mats, spec.paintIdx);
  const corpAccentMat =
    corpTheme === 'VANGUARD' ? mats.amberGlowMat : mats.cyanGlowMat;

  switch (spec.id) {
    // --- TRAINS ---
    case 'train_locomotive':
      if (!emit.addGlb(block, 'train_locomotive', { bodyMat: mats.vehSlateMat, isVehicle: false, flip180: spec.flip180 })) {
        buildTrainLocomotive(f, mats, emit, corpAccentMat);
      }
      return;
    case 'train_boxcar':
      if (!emit.addGlb(block, 'train_boxcar', { bodyMat: mats.containerRustMat, isVehicle: false, flip180: spec.flip180 })) {
        buildTrainBoxcar(f, mats, emit, spec.hash);
      }
      return;
    case 'train_tanker':
      if (!emit.addGlb(block, 'train_tanker', { bodyMat: mats.vehBoneMat, isVehicle: false, flip180: spec.flip180 })) {
        buildTrainTanker(f, mats, emit, spec.hash);
      }
      return;
    case 'train_flatbed':
      if (!emit.addGlb(block, 'train_flatbed', { bodyMat: mats.skidMat, isVehicle: false, flip180: spec.flip180 })) {
        buildTrainFlatbed(f, mats, emit, spec.hash);
      }
      return;

    // --- VEHICLES ---
    case 'veh_sedan':
      if (!emit.addGlb(block, 'sedan', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleSedan(f, mats, emit, bodyMat, false);
      }
      return;
    case 'veh_police': {
      const policeBody = (spec.paintIdx & 1) === 0 ? mats.vehSlateMat : mats.vehCorpMat;
      if (emit.addGlb(block, 'police_cruiser', { bodyMat: policeBody, isVehicle: true, flip180: spec.flip180 })) {
        return;
      }
      if (emit.addGlb(block, 'sedan', { bodyMat: policeBody, isVehicle: true, flip180: spec.flip180 })) {
        // Overlay crisp police lightbar & push-bar on top of sedan GLB
        addPoliceLightbar(f, mats, emit, f.h * 0.92);
        return;
      }
      buildVehicleSedan(f, mats, emit, policeBody, true);
      return;
    }
    case 'veh_hatchback':
      if (!emit.addGlb(block, 'hatchback', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleHatchback(f, mats, emit, bodyMat);
      }
      return;
    case 'veh_van':
      if (!emit.addGlb(block, 'van', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleVan(f, mats, emit, bodyMat, false);
      }
      return;
    case 'veh_ambulance':
      if (emit.addGlb(block, 'ambulance_van', { bodyMat: mats.vehBoneMat, isVehicle: true, flip180: spec.flip180 })) {
        return;
      }
      if (emit.addGlb(block, 'van', { bodyMat: mats.vehBoneMat, isVehicle: true, flip180: spec.flip180 })) {
        addAmbulanceRoofBeacon(f, mats, emit, f.h * 0.94);
        return;
      }
      buildVehicleVan(f, mats, emit, mats.vehBoneMat, true);
      return;
    case 'veh_suv':
      if (!emit.addGlb(block, 'suv_armored', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleSuv(f, mats, emit, bodyMat);
      }
      return;
    case 'veh_truck':
      if (!emit.addGlb(block, 'truck', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleCargoTruck(f, mats, emit, bodyMat);
      }
      return;
    case 'veh_semi':
      if (!emit.addGlb(block, 'semi_hauler', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleSemi(f, mats, emit, bodyMat);
      }
      return;
    case 'veh_flatbed':
      if (!emit.addGlb(block, 'truck_flatbed', { bodyMat, isVehicle: true, flip180: spec.flip180 })) {
        buildVehicleFlatbed(f, mats, emit, bodyMat);
      }
      return;
    case 'veh_wreck':
      if (emit.addGlb(block, 'wreck_chassis', { bodyMat: mats.wreckMat, isVehicle: true, flip180: spec.flip180 })) {
        return;
      }
      buildVehicleWreck(f, mats, emit, spec.hash);
      return;
    case 'veh_jackknifed_hauler':
      buildJackknifedHauler(f, mats, emit, spec.hash);
      return;

    // --- NAMED INFRASTRUCTURE & TACTICAL COVER ---
    case 'highway_median':
      buildJerseyBarrier(f, mats, emit, true);
      return;
    case 'evac_scanner_booth':
      if (emit.addGlb(block, 'security_booth', { bodyMat: mats.vehSlateMat, isVehicle: false, flip180: spec.flip180 })) {
        addScannerGantryOverlay(f, mats, emit);
        return;
      }
      buildEvacScannerBooth(f, mats, emit, corpAccentMat);
      return;
    case 'substation_transformer':
      if (!emit.addGlb(block, 'transformer_unit', { bodyMat: mats.generatorMat, isVehicle: false })) {
        buildSubstationTransformer(f, mats, emit);
      }
      return;
    case 'gantry_container_stack':
      buildContainerStack(f, mats, emit, spec.hash);
      return;
    case 'rubble_pile':
      buildRubblePile(f, mats, emit, spec.hash);
      return;

    // --- LOW COVER (5) ---
    case 'low_jersey':
      if (f.len <= 4.5) {
        if (
          emit.addGlb(block, 'jersey_barrier', { bodyMat: mats.concreteMat, isVehicle: false }) ||
          emit.addGlb(block, 'barrier', { bodyMat: mats.concreteMat, isVehicle: false })
        ) {
          return;
        }
      }
      buildJerseyBarrier(f, mats, emit, false);
      return;
    case 'low_blast_wedge':
      if (!emit.addGlb(block, 'roadblock', { bodyMat: mats.roadblockMat, isVehicle: false, flip180: spec.flip180 })) {
        buildBlastWedge(f, mats, emit);
      }
      return;
    case 'low_sandbag':
      buildSandbagWall(f, mats, emit);
      return;
    case 'low_pipe_rack':
      if (!emit.addGlb(block, 'pipe_rack', { bodyMat: mats.skidMat, isVehicle: false })) {
        buildPipeRack(f, mats, emit);
      }
      return;
    case 'low_dumpster':
      if (!emit.addGlb(block, 'dumpster', { bodyMat: mats.vehOliveMat, isVehicle: false, flip180: spec.flip180 })) {
        buildDumpster(f, mats, emit, spec.hash);
      }
      return;

    // --- MID COVER (5) ---
    case 'mid_container': {
      const cMat = (spec.hash & 1) === 0 ? mats.containerRustMat : mats.crateMat;
      if (
        emit.addGlb(block, 'container_b', { bodyMat: cMat, isVehicle: false, flip180: spec.flip180 }) ||
        emit.addGlb(block, 'cargo_crate', { bodyMat: cMat, isVehicle: false, flip180: spec.flip180 })
      ) {
        return;
      }
      buildShippingContainer(f, mats, emit, cMat);
      return;
    }
    case 'mid_generator':
      if (
        !emit.addGlb(block, 'generator', {
          bodyMat: mats.generatorMat,
          isVehicle: false,
          flip180: spec.flip180,
          darkMatOverride: mats.generatorMat,
        })
      ) {
        buildFieldGenerator(f, mats, emit);
      }
      return;
    case 'mid_server_cabinet':
      buildServerCabinet(f, mats, emit, corpAccentMat);
      return;
    case 'mid_supply_crates':
      buildPalletCrates(f, mats, emit, spec.hash);
      return;
    case 'mid_security_kiosk':
      buildSecurityKiosk(f, mats, emit, corpAccentMat);
      return;

    // --- LOW OBSTACLES (3) ---
    case 'obs_planter':
      buildStreetPlanter(f, mats, emit);
      return;
    case 'obs_bollards':
      if (f.len <= 1.2 && emit.addGlb(block, 'bollard_post', { bodyMat: mats.skidMat, isVehicle: false })) {
        return;
      }
      buildBollardCluster(f, mats, emit);
      return;
    case 'obs_cable_curb':
      buildCableTrenchCurb(f, mats, emit);
      return;
  }
}

// ============================================================================
// TRAIN ARCHETYPES (4)
// ============================================================================

function emitRailBogies(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  deckY: number,
  axlesPerBogie: number
): void {
  const wheelR = Math.min(0.32, deckY * 0.52);
  const bogieOffset = f.len * 0.31;
  const bogieLen = axlesPerBogie >= 3 ? Math.min(2.6, f.len * 0.22) : Math.min(1.9, f.len * 0.16);
  const railGaugeHalf = f.wid * 0.38;

  for (const side of [-1, 1]) {
    const bx = side * bogieOffset;
    // Bogie side frames
    for (const sz of [-1, 1]) {
      emit.pushBox(
        mats.skidMat,
        bx,
        wheelR * 1.15,
        sz * (railGaugeHalf + 0.08),
        bogieLen,
        wheelR * 0.85,
        0.16,
        f.cx,
        f.cz,
        f.rotY
      );
    }
    // Bogie cross bolster
    emit.pushBox(
      mats.trimMat,
      bx,
      deckY - 0.12,
      0,
      bogieLen * 0.42,
      0.24,
      f.wid * 0.84,
      f.cx,
      f.cz,
      f.rotY
    );
    // Wheelsets resting firmly on y = 0
    for (let a = 0; a < axlesPerBogie; a++) {
      const t = axlesPerBogie === 1 ? 0 : (a / (axlesPerBogie - 1) - 0.5) * (bogieLen * 0.72);
      emit.pushCyl(
        mats.tireMat,
        bx + t,
        wheelR,
        0,
        wheelR,
        f.wid * 0.82,
        Math.PI * 0.5,
        0,
        f.cx,
        f.cz,
        f.rotY
      );
    }
  }

  // Heavy steel underframe sill
  emit.pushBox(
    mats.skidMat,
    0,
    deckY + 0.12,
    0,
    f.len * 0.98,
    0.24,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
  // End coupler beams
  for (const sx of [-1, 1]) {
    emit.pushBox(
      mats.trimMat,
      sx * (f.len * 0.49),
      deckY + 0.04,
      0,
      0.22,
      0.34,
      f.wid * 0.68,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildTrainLocomotive(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  corpAccentMat: THREE.Material
): void {
  const deckY = Math.min(0.62, f.h * 0.24);
  emitRailBogies(f, mats, emit, deckY, 3);

  const bodyBaseY = deckY + 0.24;
  const bodyH = Math.max(1.2, f.h - bodyBaseY);

  // Front nose hood (+X)
  const noseLen = f.len * 0.14;
  const noseH = bodyH * 0.62;
  const noseX = f.len * 0.5 - noseLen * 0.5 - 0.2;
  emit.pushBox(
    mats.vehSlateMat,
    noseX,
    bodyBaseY + noseH * 0.5,
    0,
    noseLen,
    noseH,
    f.wid * 0.86,
    f.cx,
    f.cz,
    f.rotY
  );
  // Hazard pilot skirt on front nose
  emit.pushBox(
    mats.hazardMat,
    f.len * 0.47,
    deckY * 0.58,
    0,
    0.35,
    deckY * 0.85,
    f.wid * 0.88,
    f.cx,
    f.cz,
    f.rotY
  );
  // Amber headlamp + roof marker
  emit.pushBox(
    mats.amberGlowMat,
    f.len * 0.485,
    bodyBaseY + noseH * 0.72,
    0,
    0.1,
    0.26,
    0.58,
    f.cx,
    f.cz,
    f.rotY
  );

  // Operator cab behind nose
  const cabLen = f.len * 0.22;
  const cabX = noseX - noseLen * 0.5 - cabLen * 0.5;
  emit.pushBox(
    mats.vehSlateMat,
    cabX,
    bodyBaseY + bodyH * 0.5,
    0,
    cabLen,
    bodyH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Cab wraparound windshield & side windows
  emit.pushBox(
    mats.windowMat,
    cabX + cabLen * 0.08,
    bodyBaseY + bodyH * 0.72,
    0,
    cabLen * 0.86,
    bodyH * 0.32,
    f.wid * 0.97,
    f.cx,
    f.cz,
    f.rotY
  );
  // Subtle corp stripe along cab
  emit.pushBox(
    corpAccentMat,
    cabX,
    bodyBaseY + bodyH * 0.44,
    0,
    cabLen * 0.94,
    0.1,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );

  // Long diesel engine hood (-X) with recessed side walkways
  const hoodLen = f.len * 0.56;
  const hoodH = bodyH * 0.86;
  const hoodX = cabX - cabLen * 0.5 - hoodLen * 0.5;
  emit.pushBox(
    mats.vehCorpMat,
    hoodX,
    bodyBaseY + hoodH * 0.5,
    0,
    hoodLen,
    hoodH,
    f.wid * 0.74,
    f.cx,
    f.cz,
    f.rotY
  );
  // Louvered radiator banks along both sides of engine hood
  const louverSegs = 3;
  for (let i = 0; i < louverSegs; i++) {
    const lx = hoodX - hoodLen * 0.34 + (i / (louverSegs - 1)) * (hoodLen * 0.68);
    emit.pushBox(
      mats.louverMat,
      lx,
      bodyBaseY + hoodH * 0.6,
      0,
      hoodLen * 0.24,
      hoodH * 0.52,
      f.wid * 0.78,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Twin roof exhaust stacks
  for (const ox of [-0.14, 0.14]) {
    emit.pushCyl(
      mats.skidMat,
      hoodX + hoodLen * ox,
      bodyBaseY + hoodH + 0.14,
      0,
      0.18,
      0.28,
      0,
      0,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildTrainBoxcar(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const deckY = Math.min(0.6, f.h * 0.23);
  emitRailBogies(f, mats, emit, deckY, 2);

  const bodyBaseY = deckY + 0.24;
  const bodyH = Math.max(1.2, f.h - bodyBaseY - 0.14);
  const bodyMat = (hash & 1) === 0 ? mats.containerRustMat : mats.crateMat;

  // Main boxcar shell
  emit.pushBox(
    bodyMat,
    0,
    bodyBaseY + bodyH * 0.5,
    0,
    f.len * 0.94,
    bodyH,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );

  // Vertical exterior structural ribs
  const ribCount = Math.max(5, Math.min(9, Math.floor(f.len / 2.0)));
  for (let i = 0; i < ribCount; i++) {
    const rx = -f.len * 0.44 + (i / (ribCount - 1)) * (f.len * 0.88);
    if (Math.abs(rx) < f.len * 0.12) continue; // Clear central sliding door
    emit.pushBox(
      mats.trimMat,
      rx,
      bodyBaseY + bodyH * 0.5,
      0,
      0.14,
      bodyH * 0.96,
      f.wid * 0.96,
      f.cx,
      f.cz,
      f.rotY
    );
  }

  // Central sliding freight door & upper/lower rails
  const doorW = Math.min(3.2, f.len * 0.22);
  emit.pushBox(
    mats.roadblockMat,
    0,
    bodyBaseY + bodyH * 0.5,
    0,
    doorW,
    bodyH * 0.9,
    f.wid * 0.97,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.skidMat,
    0,
    bodyBaseY + bodyH * 0.94,
    0,
    doorW * 1.45,
    0.1,
    f.wid * 0.99,
    f.cx,
    f.cz,
    f.rotY
  );

  // Peaked roof cap + central steel roofwalk catwalk
  emit.pushBox(
    mats.trimMat,
    0,
    bodyBaseY + bodyH + 0.05,
    0,
    f.len * 0.95,
    0.1,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.skidMat,
    0,
    bodyBaseY + bodyH + 0.12,
    0,
    f.len * 0.9,
    0.05,
    f.wid * 0.26,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildTrainTanker(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const deckY = Math.min(0.58, f.h * 0.22);
  emitRailBogies(f, mats, emit, deckY, 2);

  const drumRadius = Math.min(f.wid * 0.45, (f.h - deckY - 0.35) * 0.52);
  const drumCenterY = deckY + 0.24 + drumRadius;
  const drumLen = f.len * 0.82;
  const drumMat = (hash & 1) === 0 ? mats.vehBoneMat : mats.containerRustMat;

  // Main cylindrical pressure drum along X
  emit.pushCyl(
    drumMat,
    0,
    drumCenterY,
    0,
    drumRadius,
    drumLen,
    0,
    Math.PI * 0.5,
    f.cx,
    f.cz,
    f.rotY
  );

  // Stepped end domes
  for (const sx of [-1, 1]) {
    emit.pushCyl(
      mats.trimMat,
      sx * (drumLen * 0.5 + 0.22),
      drumCenterY,
      0,
      drumRadius * 0.82,
      0.44,
      0,
      Math.PI * 0.5,
      f.cx,
      f.cz,
      f.rotY
    );
    // Cradle saddle bolster
    emit.pushBox(
      mats.skidMat,
      sx * (drumLen * 0.34),
      deckY + 0.24 + drumRadius * 0.32,
      0,
      0.48,
      drumRadius * 0.64,
      f.wid * 0.86,
      f.cx,
      f.cz,
      f.rotY
    );
  }

  // Central hazard band around pressure vessel
  emit.pushCyl(
    mats.hazardMat,
    0,
    drumCenterY,
    0,
    drumRadius + 0.03,
    Math.min(1.8, drumLen * 0.16),
    0,
    Math.PI * 0.5,
    f.cx,
    f.cz,
    f.rotY
  );

  // Top manway dome & catwalk platform
  const topY = drumCenterY + drumRadius;
  emit.pushCyl(
    mats.skidMat,
    0,
    topY + 0.12,
    0,
    Math.min(0.55, drumRadius * 0.48),
    0.26,
    0,
    0,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.trimMat,
    0,
    topY + 0.04,
    0,
    drumLen * 0.36,
    0.06,
    f.wid * 0.54,
    f.cx,
    f.cz,
    f.rotY
  );
  // Side ladder rails
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.trimMat,
      0,
      deckY + (topY - deckY) * 0.5,
      sz * (drumRadius + 0.06),
      0.56,
      topY - deckY,
      0.08,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildTrainFlatbed(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const deckY = Math.min(0.58, f.h * 0.22);
  emitRailBogies(f, mats, emit, deckY, 2);

  const cargoBaseY = deckY + 0.24;
  const cargoH = Math.max(1.1, f.h - cargoBaseY);
  const count = f.len >= 11.5 ? 2 : 1;
  const gap = 0.55;
  const usableLen = f.len * 0.88;
  const eachLen = count === 2 ? (usableLen - gap) * 0.5 : usableLen;

  for (let i = 0; i < count; i++) {
    const cx = count === 2 ? (i === 0 ? -(eachLen + gap) * 0.5 : (eachLen + gap) * 0.5) : 0;
    const cMat = ((hash + i) & 1) === 0 ? mats.containerRustMat : mats.crateMat;
    emit.pushBox(
      cMat,
      cx,
      cargoBaseY + cargoH * 0.5,
      0,
      eachLen,
      cargoH,
      f.wid * 0.86,
      f.cx,
      f.cz,
      f.rotY
    );
    // Corner castings & twist-lock tie-downs
    for (const sx of [-1, 1]) {
      emit.pushBox(
        mats.trimMat,
        cx + sx * (eachLen * 0.48),
        cargoBaseY + cargoH * 0.5,
        0,
        0.16,
        cargoH + 0.02,
        f.wid * 0.9,
        f.cx,
        f.cz,
        f.rotY
      );
    }
    // Ribs on container sides
    for (const rx of [-0.24, 0, 0.24]) {
      emit.pushBox(
        mats.skidMat,
        cx + eachLen * rx,
        cargoBaseY + cargoH * 0.5,
        0,
        0.12,
        cargoH * 0.9,
        f.wid * 0.89,
        f.cx,
        f.cz,
        f.rotY
      );
    }
  }
}

// ============================================================================
// VEHICLE ARCHETYPES (10)
// ============================================================================

function emitVehicleWheels(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  wheelR: number,
  axleOffsets: readonly number[]
): void {
  const wheelW = Math.min(0.28, f.wid * 0.14);
  const trackHalf = f.wid * 0.46 - wheelW * 0.4;
  for (const ax of axleOffsets) {
    for (const sz of [-1, 1]) {
      emit.pushCyl(
        mats.tireMat,
        ax,
        wheelR,
        sz * trackHalf,
        wheelR,
        wheelW,
        Math.PI * 0.5,
        0,
        f.cx,
        f.cz,
        f.rotY
      );
    }
  }
}

function addPoliceLightbar(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  roofY: number
): void {
  const barW = f.wid * 0.58;
  emit.pushBox(mats.skidMat, 0.05, roofY + 0.05, 0, 0.26, 0.08, barW, f.cx, f.cz, f.rotY);
  emit.pushBox(
    mats.cyanGlowMat,
    0.05,
    roofY + 0.1,
    -barW * 0.26,
    0.22,
    0.09,
    barW * 0.42,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.crimsonGlowMat,
    0.05,
    roofY + 0.1,
    barW * 0.26,
    0.22,
    0.09,
    barW * 0.42,
    f.cx,
    f.cz,
    f.rotY
  );
  // Front push-bar bumper
  emit.pushBox(
    mats.skidMat,
    f.len * 0.48,
    f.h * 0.28,
    0,
    0.16,
    0.34,
    f.wid * 0.68,
    f.cx,
    f.cz,
    f.rotY
  );
}

function addAmbulanceRoofBeacon(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  roofY: number
): void {
  const barW = f.wid * 0.66;
  emit.pushBox(
    mats.crimsonGlowMat,
    f.len * 0.24,
    roofY + 0.06,
    0,
    0.24,
    0.11,
    barW,
    f.cx,
    f.cz,
    f.rotY
  );
  // Subtle crimson emergency side stripe
  emit.pushBox(
    mats.crimsonGlowMat,
    -f.len * 0.1,
    f.h * 0.55,
    0,
    f.len * 0.56,
    0.12,
    f.wid * 0.97,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildVehicleSedan(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material,
  isPolice: boolean
): void {
  const wheelR = Math.min(0.34, f.h * 0.22);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.3, f.len * 0.3]);

  const baseY = wheelR * 0.85;
  const lowerH = (f.h - baseY) * 0.52;
  const cabinH = (f.h - baseY) * 0.46;

  // Lower armored chassis
  emit.pushBox(
    bodyMat,
    0,
    baseY + lowerH * 0.5,
    0,
    f.len * 0.94,
    lowerH,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
  // Cabin greenhouse
  const cabLen = f.len * 0.48;
  emit.pushBox(
    bodyMat,
    -f.len * 0.04,
    baseY + lowerH + cabinH * 0.5,
    0,
    cabLen,
    cabinH,
    f.wid * 0.82,
    f.cx,
    f.cz,
    f.rotY
  );
  // Tinted windows
  emit.pushBox(
    mats.windowMat,
    -f.len * 0.04,
    baseY + lowerH + cabinH * 0.46,
    0,
    cabLen * 0.92,
    cabinH * 0.68,
    f.wid * 0.85,
    f.cx,
    f.cz,
    f.rotY
  );
  // Bumpers + lights (+X front, -X rear)
  emit.pushBox(
    mats.skidMat,
    f.len * 0.47,
    baseY + lowerH * 0.24,
    0,
    0.18,
    lowerH * 0.42,
    f.wid * 0.95,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.skidMat,
    -f.len * 0.47,
    baseY + lowerH * 0.24,
    0,
    0.18,
    lowerH * 0.42,
    f.wid * 0.95,
    f.cx,
    f.cz,
    f.rotY
  );
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.amberGlowMat,
      f.len * 0.47,
      baseY + lowerH * 0.68,
      sz * f.wid * 0.32,
      0.08,
      0.16,
      0.26,
      f.cx,
      f.cz,
      f.rotY
    );
    emit.pushBox(
      mats.crimsonGlowMat,
      -f.len * 0.47,
      baseY + lowerH * 0.68,
      sz * f.wid * 0.32,
      0.08,
      0.16,
      0.28,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  if (isPolice) {
    addPoliceLightbar(f, mats, emit, baseY + lowerH + cabinH);
  }
}

function buildVehicleHatchback(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  const wheelR = Math.min(0.32, f.h * 0.21);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.3, f.len * 0.3]);

  const baseY = wheelR * 0.82;
  const lowerH = (f.h - baseY) * 0.48;
  const cabinH = (f.h - baseY) * 0.5;

  emit.pushBox(
    bodyMat,
    0,
    baseY + lowerH * 0.5,
    0,
    f.len * 0.92,
    lowerH,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
  // Longer 2-box rear hatch cabin
  const cabLen = f.len * 0.62;
  const cabX = -f.len * 0.13;
  emit.pushBox(
    bodyMat,
    cabX,
    baseY + lowerH + cabinH * 0.5,
    0,
    cabLen,
    cabinH,
    f.wid * 0.84,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.windowMat,
    cabX,
    baseY + lowerH + cabinH * 0.48,
    0,
    cabLen * 0.9,
    cabinH * 0.66,
    f.wid * 0.87,
    f.cx,
    f.cz,
    f.rotY
  );
  // Roof cargo rails
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.trimMat,
      cabX,
      baseY + lowerH + cabinH + 0.04,
      sz * f.wid * 0.32,
      cabLen * 0.72,
      0.07,
      0.07,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.amberGlowMat,
      f.len * 0.46,
      baseY + lowerH * 0.64,
      sz * f.wid * 0.31,
      0.08,
      0.15,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
    emit.pushBox(
      mats.crimsonGlowMat,
      -f.len * 0.46,
      baseY + lowerH * 0.64,
      sz * f.wid * 0.31,
      0.08,
      0.16,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildVehicleVan(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material,
  isAmbulance: boolean
): void {
  const wheelR = Math.min(0.36, f.h * 0.2);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.31, f.len * 0.31]);

  const baseY = wheelR * 0.88;
  const bodyH = f.h - baseY - (isAmbulance ? 0.12 : 0.06);

  // Main tall van hull
  emit.pushBox(
    bodyMat,
    -f.len * 0.06,
    baseY + bodyH * 0.5,
    0,
    f.len * 0.82,
    bodyH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Sloped/stepped forward engine nose
  emit.pushBox(
    bodyMat,
    f.len * 0.39,
    baseY + bodyH * 0.3,
    0,
    f.len * 0.16,
    bodyH * 0.6,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  // Front windshield
  emit.pushBox(
    mats.windowMat,
    f.len * 0.29,
    baseY + bodyH * 0.72,
    0,
    f.len * 0.16,
    bodyH * 0.34,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  // Roof HVAC unit / cargo rack
  emit.pushBox(
    mats.trimMat,
    -f.len * 0.12,
    baseY + bodyH + 0.06,
    0,
    f.len * 0.44,
    0.12,
    f.wid * 0.62,
    f.cx,
    f.cz,
    f.rotY
  );
  // Front/rear bumpers & lights
  emit.pushBox(
    mats.skidMat,
    f.len * 0.47,
    baseY + 0.18,
    0,
    0.16,
    0.26,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.amberGlowMat,
      f.len * 0.47,
      baseY + bodyH * 0.42,
      sz * f.wid * 0.34,
      0.08,
      0.16,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
    emit.pushBox(
      mats.crimsonGlowMat,
      -f.len * 0.47,
      baseY + bodyH * 0.44,
      sz * f.wid * 0.36,
      0.08,
      0.28,
      0.18,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  if (isAmbulance) {
    addAmbulanceRoofBeacon(f, mats, emit, baseY + bodyH);
  }
}

function buildVehicleSuv(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  const wheelR = Math.min(0.4, f.h * 0.22);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.31, f.len * 0.31]);

  const baseY = wheelR * 0.95;
  const lowerH = (f.h - baseY) * 0.5;
  const cabinH = (f.h - baseY) * 0.44;

  // High-clearance armored hull
  emit.pushBox(
    bodyMat,
    0,
    baseY + lowerH * 0.5,
    0,
    f.len * 0.94,
    lowerH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Heavy flared wheel fenders
  for (const sx of [-0.31, 0.31]) {
    emit.pushBox(
      mats.skidMat,
      f.len * sx,
      baseY + lowerH * 0.28,
      0,
      wheelR * 2.3,
      lowerH * 0.44,
      f.wid * 0.98,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Boxy tactical SUV cabin
  const cabLen = f.len * 0.6;
  const cabX = -f.len * 0.1;
  emit.pushBox(
    bodyMat,
    cabX,
    baseY + lowerH + cabinH * 0.5,
    0,
    cabLen,
    cabinH,
    f.wid * 0.86,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.windowMat,
    cabX,
    baseY + lowerH + cabinH * 0.48,
    0,
    cabLen * 0.9,
    cabinH * 0.62,
    f.wid * 0.89,
    f.cx,
    f.cz,
    f.rotY
  );
  // Roof utility rack + rear spare tire
  emit.pushBox(
    mats.skidMat,
    cabX,
    baseY + lowerH + cabinH + 0.06,
    0,
    cabLen * 0.84,
    0.1,
    f.wid * 0.72,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushCyl(
    mats.tireMat,
    -f.len * 0.48,
    baseY + lowerH * 0.75,
    0,
    wheelR * 0.86,
    0.22,
    0,
    Math.PI * 0.5,
    f.cx,
    f.cz,
    f.rotY
  );
  // Bullbar & lights
  emit.pushBox(
    mats.trimMat,
    f.len * 0.48,
    baseY + lowerH * 0.46,
    0,
    0.16,
    lowerH * 0.72,
    f.wid * 0.72,
    f.cx,
    f.cz,
    f.rotY
  );
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.amberGlowMat,
      f.len * 0.47,
      baseY + lowerH * 0.72,
      sz * f.wid * 0.34,
      0.08,
      0.16,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildVehicleCargoTruck(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  const wheelR = Math.min(0.42, f.h * 0.19);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.34, -f.len * 0.16, f.len * 0.34]);

  const chassisY = wheelR * 1.1;
  // Steel frame rail
  emit.pushBox(
    mats.skidMat,
    0,
    chassisY + 0.12,
    0,
    f.len * 0.94,
    0.24,
    f.wid * 0.82,
    f.cx,
    f.cz,
    f.rotY
  );

  // Forward cab (+X)
  const cabLen = f.len * 0.28;
  const cabH = (f.h - chassisY) * 0.84;
  const cabX = f.len * 0.5 - cabLen * 0.5 - 0.1;
  emit.pushBox(
    bodyMat,
    cabX,
    chassisY + 0.2 + cabH * 0.5,
    0,
    cabLen,
    cabH,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.windowMat,
    cabX + cabLen * 0.1,
    chassisY + 0.2 + cabH * 0.68,
    0,
    cabLen * 0.84,
    cabH * 0.36,
    f.wid * 0.93,
    f.cx,
    f.cz,
    f.rotY
  );

  // Rear corrugated cargo box (-X)
  const boxLen = f.len * 0.65;
  const boxH = f.h - chassisY - 0.22;
  const boxX = -f.len * 0.5 + boxLen * 0.5 + 0.08;
  emit.pushBox(
    mats.crateMat,
    boxX,
    chassisY + 0.22 + boxH * 0.5,
    0,
    boxLen,
    boxH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  for (const rx of [-0.3, 0, 0.3]) {
    emit.pushBox(
      mats.trimMat,
      boxX + boxLen * rx,
      chassisY + 0.22 + boxH * 0.5,
      0,
      0.12,
      boxH * 0.94,
      f.wid * 0.98,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.amberGlowMat,
      f.len * 0.48,
      chassisY + 0.45,
      sz * f.wid * 0.34,
      0.08,
      0.18,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
    emit.pushBox(
      mats.crimsonGlowMat,
      -f.len * 0.48,
      chassisY + 0.28,
      sz * f.wid * 0.36,
      0.08,
      0.16,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildVehicleSemi(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  const wheelR = Math.min(0.44, f.h * 0.19);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.38, -f.len * 0.22, f.len * 0.35]);

  const chassisY = wheelR * 1.15;
  emit.pushBox(
    mats.skidMat,
    0,
    chassisY + 0.14,
    0,
    f.len * 0.96,
    0.26,
    f.wid * 0.84,
    f.cx,
    f.cz,
    f.rotY
  );

  // Heavy long-nose tractor (+X)
  const noseLen = f.len * 0.14;
  const cabLen = f.len * 0.18;
  const cabH = (f.h - chassisY) * 0.88;
  const noseX = f.len * 0.5 - noseLen * 0.5 - 0.08;
  const cabX = noseX - noseLen * 0.5 - cabLen * 0.5;

  emit.pushBox(
    bodyMat,
    noseX,
    chassisY + 0.2 + cabH * 0.32,
    0,
    noseLen,
    cabH * 0.64,
    f.wid * 0.78,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.louverMat,
    f.len * 0.48,
    chassisY + 0.2 + cabH * 0.32,
    0,
    0.1,
    cabH * 0.54,
    f.wid * 0.66,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    bodyMat,
    cabX,
    chassisY + 0.2 + cabH * 0.5,
    0,
    cabLen,
    cabH,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.windowMat,
    cabX + cabLen * 0.12,
    chassisY + 0.2 + cabH * 0.72,
    0,
    cabLen * 0.78,
    cabH * 0.32,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Twin chrome/alloy exhaust stacks
  for (const sz of [-1, 1]) {
    emit.pushCyl(
      mats.trimMat,
      cabX - cabLen * 0.46,
      chassisY + 0.2 + cabH * 0.58,
      sz * f.wid * 0.45,
      0.08,
      cabH * 0.96,
      0,
      0,
      f.cx,
      f.cz,
      f.rotY
    );
  }

  // Rear heavy freight trailer (-X)
  const trLen = f.len * 0.58;
  const trH = f.h - chassisY - 0.22;
  const trX = -f.len * 0.5 + trLen * 0.5 + 0.08;
  emit.pushBox(
    mats.containerRustMat,
    trX,
    chassisY + 0.22 + trH * 0.5,
    0,
    trLen,
    trH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.hazardMat,
    -f.len * 0.48,
    chassisY + 0.22,
    0,
    0.1,
    0.22,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildVehicleFlatbed(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  const wheelR = Math.min(0.4, f.h * 0.19);
  emitVehicleWheels(f, mats, emit, wheelR, [-f.len * 0.34, -f.len * 0.16, f.len * 0.34]);

  const deckY = wheelR * 1.15;
  // Steel flatbed deck
  emit.pushBox(
    mats.skidMat,
    -f.len * 0.08,
    deckY + 0.12,
    0,
    f.len * 0.8,
    0.22,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );

  // Forward cab (+X)
  const cabLen = f.len * 0.28;
  const cabH = (f.h - deckY) * 0.88;
  const cabX = f.len * 0.5 - cabLen * 0.5 - 0.08;
  emit.pushBox(
    bodyMat,
    cabX,
    deckY + 0.18 + cabH * 0.5,
    0,
    cabLen,
    cabH,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.windowMat,
    cabX + cabLen * 0.1,
    deckY + 0.18 + cabH * 0.68,
    0,
    cabLen * 0.84,
    cabH * 0.36,
    f.wid * 0.93,
    f.cx,
    f.cz,
    f.rotY
  );

  // Strapped industrial cargo (twin pipes + steel crate) on flatbed
  const bedX = -f.len * 0.16;
  const bedLen = f.len * 0.58;
  const cargoH = (f.h - deckY - 0.24) * 0.68;
  emit.pushBox(
    mats.crateMat,
    bedX - bedLen * 0.2,
    deckY + 0.23 + cargoH * 0.5,
    0,
    bedLen * 0.48,
    cargoH,
    f.wid * 0.78,
    f.cx,
    f.cz,
    f.rotY
  );
  for (const sz of [-0.22, 0.22]) {
    emit.pushCyl(
      mats.trimMat,
      bedX + bedLen * 0.22,
      deckY + 0.23 + 0.24,
      sz * f.wid,
      0.22,
      bedLen * 0.44,
      0,
      Math.PI * 0.5,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildVehicleWreck(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const wheelR = Math.min(0.36, f.h * 0.2);
  // Missing one wheel or deflated low stance, resting firmly on y = 0
  const baseY = wheelR * 0.55;
  emitVehicleWheels(f, mats, emit, wheelR * 0.82, [-f.len * 0.3, f.len * 0.28]);

  const lowerH = (f.h - baseY) * 0.54;
  const upperH = (f.h - baseY) * 0.42;

  // Grounded scorched underbody
  emit.pushBox(
    mats.skidMat,
    0,
    baseY * 0.5 + 0.08,
    0,
    f.len * 0.9,
    baseY + 0.16,
    f.wid * 0.86,
    f.cx,
    f.cz,
    f.rotY
  );
  // Distressed main hull with slight tilt
  const rollSign = (hash & 1) === 0 ? 1 : -1;
  emit.pushTiltedBox(
    mats.wreckMat,
    0,
    baseY + lowerH * 0.52,
    0,
    f.len * 0.92,
    lowerH,
    f.wid * 0.92,
    rollSign * 0.045,
    0,
    0.025,
    f.cx,
    f.cz,
    f.rotY
  );
  // Crushed cabin / cargo top
  const cabLen = f.len * ((hash & 2) === 0 ? 0.52 : 0.66);
  emit.pushTiltedBox(
    mats.wreckMat,
    -f.len * 0.06,
    baseY + lowerH + upperH * 0.42,
    0,
    cabLen,
    upperH,
    f.wid * 0.82,
    rollSign * 0.06,
    0.02,
    -0.03,
    f.cx,
    f.cz,
    f.rotY
  );
  // Broken dark window strip
  emit.pushTiltedBox(
    mats.windowMat,
    -f.len * 0.06,
    baseY + lowerH + upperH * 0.42,
    0,
    cabLen * 0.86,
    upperH * 0.56,
    f.wid * 0.85,
    rollSign * 0.06,
    0.02,
    -0.03,
    f.cx,
    f.cz,
    f.rotY
  );
  // Buckled hood panel
  emit.pushTiltedBox(
    mats.containerRustMat,
    f.len * 0.3,
    baseY + lowerH + 0.12,
    0,
    f.len * 0.28,
    0.1,
    f.wid * 0.82,
    0,
    0,
    0.22,
    f.cx,
    f.cz,
    f.rotY
  );
  // Sparse dim crimson taillight accent on ~45% of wrecks
  if (hash % 5 < 2) {
    emit.pushBox(
      mats.crimsonGlowMat,
      -f.len * 0.46,
      baseY + lowerH * 0.62,
      rollSign * f.wid * 0.32,
      0.08,
      0.16,
      0.24,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildJackknifedHauler(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const wheelR = Math.min(0.42, f.h * 0.2);
  const chassisY = wheelR * 0.85;
  const skewSign = (hash & 1) === 0 ? 1 : -1;

  // Rear heavy trailer (~64% length), resting firmly on chassis & wheels
  const trLen = f.len * 0.64;
  const trH = f.h - chassisY - 0.1;
  const trX = -f.len * 0.16;
  emitVehicleWheels(f, mats, emit, wheelR * 0.9, [trX - trLen * 0.34, trX - trLen * 0.16]);
  emit.pushBox(
    mats.skidMat,
    trX,
    chassisY * 0.65,
    0,
    trLen * 0.94,
    chassisY * 1.1,
    f.wid * 0.78,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushTiltedBox(
    mats.containerRustMat,
    trX,
    chassisY + trH * 0.5,
    0,
    trLen,
    trH,
    f.wid * 0.86,
    skewSign * 0.04,
    skewSign * 0.05,
    0,
    f.cx,
    f.cz,
    f.rotY
  );

  // Jackknifed tractor cab at +X end angled sharply inward
  const cabLen = f.len * 0.28;
  const cabH = trH * 0.88;
  const cabX = f.len * 0.34;
  emit.pushBox(
    mats.skidMat,
    cabX,
    chassisY * 0.55,
    0,
    cabLen * 0.84,
    chassisY,
    f.wid * 0.72,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushTiltedBox(
    mats.wreckMat,
    cabX,
    chassisY + cabH * 0.48,
    0,
    cabLen,
    cabH,
    f.wid * 0.78,
    0,
    -skewSign * 0.26,
    0.03,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushTiltedBox(
    mats.windowMat,
    cabX,
    chassisY + cabH * 0.68,
    0,
    cabLen * 0.76,
    cabH * 0.32,
    f.wid * 0.81,
    0,
    -skewSign * 0.26,
    0.03,
    f.cx,
    f.cz,
    f.rotY
  );
  // Sparse dim hazard / crimson tail glow
  emit.pushBox(
    mats.crimsonGlowMat,
    trX - trLen * 0.49,
    chassisY + 0.35,
    skewSign * f.wid * 0.32,
    0.1,
    0.18,
    0.28,
    f.cx,
    f.cz,
    f.rotY
  );
}

// ============================================================================
// NAMED INFRASTRUCTURE & TACTICAL COVER (5)
// ============================================================================

function buildJerseyBarrier(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  isHighwayMedian: boolean
): void {
  const segCount = f.len > 4.6 ? Math.max(2, Math.round(f.len / 3.4)) : 1;
  const gap = segCount > 1 ? 0.14 : 0;
  const segLen = (f.len - gap * (segCount - 1)) / segCount;

  const baseH = f.h * 0.28;
  const midH = f.h * 0.34;
  const topH = f.h - baseH - midH;

  for (let i = 0; i < segCount; i++) {
    const sx = -f.len * 0.5 + segLen * 0.5 + i * (segLen + gap);
    // Wide concrete foot
    emit.pushBox(
      mats.concreteMat,
      sx,
      baseH * 0.5,
      0,
      segLen,
      baseH,
      f.wid * 0.96,
      f.cx,
      f.cz,
      f.rotY
    );
    // Tapered middle tier
    emit.pushBox(
      mats.concreteMat,
      sx,
      baseH + midH * 0.5,
      0,
      segLen * 0.98,
      midH,
      f.wid * 0.68,
      f.cx,
      f.cz,
      f.rotY
    );
    // Narrow upper jersey spine
    emit.pushBox(
      mats.concreteMat,
      sx,
      baseH + midH + topH * 0.5,
      0,
      segLen * 0.96,
      topH,
      f.wid * 0.42,
      f.cx,
      f.cz,
      f.rotY
    );
    // Weathered hazard stripe collar on end segments (or single barrier)
    if (!isHighwayMedian || i === 0 || i === segCount - 1) {
      const stripLen = Math.min(0.65, segLen * 0.24);
      const endSign = segCount === 1 ? 0 : i === 0 ? -1 : 1;
      const stripX = sx + endSign * (segLen * 0.5 - stripLen * 0.55);
      emit.pushBox(
        mats.hazardMat,
        stripX,
        baseH + midH + topH * 0.58,
        0,
        stripLen,
        topH * 0.56,
        f.wid * 0.46,
        f.cx,
        f.cz,
        f.rotY
      );
    }
  }
}

function addScannerGantryOverlay(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const beamH = 0.28;
  emit.pushBox(
    mats.skidMat,
    0,
    f.h - beamH * 0.5,
    0,
    f.len * 0.96,
    beamH,
    f.wid * 0.42,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.amberGlowMat,
    0,
    f.h - beamH * 0.5,
    0,
    f.len * 0.52,
    0.1,
    f.wid * 0.46,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildEvacScannerBooth(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  corpAccentMat: THREE.Material
): void {
  // Security cabin occupies 54% of length; scanner gantry arch spans the rest
  const cabinLen = f.len * 0.54;
  const cabinX = -f.len * 0.5 + cabinLen * 0.5 + 0.08;
  const baseH = 0.16;
  const cabinH = f.h - baseH;

  // Plinth
  emit.pushBox(
    mats.concreteMat,
    cabinX,
    baseH * 0.5,
    0,
    cabinLen,
    baseH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Lower armored booth hull
  emit.pushBox(
    mats.vehSlateMat,
    cabinX,
    baseH + cabinH * 0.28,
    0,
    cabinLen * 0.94,
    cabinH * 0.56,
    f.wid * 0.88,
    f.cx,
    f.cz,
    f.rotY
  );
  // Observation glass band
  emit.pushBox(
    mats.windowMat,
    cabinX,
    baseH + cabinH * 0.72,
    0,
    cabinLen * 0.9,
    cabinH * 0.34,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  // Overhanging armored roof canopy spanning booth + scanner lane
  const roofH = 0.24;
  emit.pushBox(
    mats.skidMat,
    0,
    f.h - roofH * 0.5,
    0,
    f.len * 0.98,
    roofH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  // Far-end scanner gantry pillars
  const farX = f.len * 0.5 - 0.24;
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.skidMat,
      farX,
      (f.h - roofH) * 0.5,
      sz * (f.wid * 0.36),
      0.34,
      f.h - roofH,
      0.34,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Overhead scanner arch hazard trim & status indicator strips
  emit.pushBox(
    mats.hazardMat,
    f.len * 0.22,
    f.h - roofH - 0.1,
    0,
    f.len * 0.42,
    0.18,
    f.wid * 0.84,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.amberGlowMat,
    f.len * 0.22,
    f.h - roofH * 0.5,
    0,
    f.len * 0.36,
    0.09,
    f.wid * 0.99,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    corpAccentMat,
    cabinX,
    f.h - roofH * 0.5,
    0,
    cabinLen * 0.7,
    0.09,
    f.wid * 0.99,
    f.cx,
    f.cz,
    f.rotY
  );
  // Crimson quarantine beacon on roof
  emit.pushBox(
    mats.crimsonGlowMat,
    farX,
    f.h + 0.08,
    0,
    0.26,
    0.16,
    0.26,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildSubstationTransformer(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const padH = 0.22;
  const coreH = Math.max(0.9, f.h - padH - 0.42);
  const insH = 0.42;

  // Concrete foundation pad
  emit.pushBox(
    mats.concreteMat,
    0,
    padH * 0.5,
    0,
    f.len * 0.98,
    padH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  // High-voltage hazard base trim
  emit.pushBox(
    mats.hazardMat,
    0,
    padH + 0.08,
    0,
    f.len * 0.94,
    0.14,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
  // Main heavy transformer tank
  emit.pushBox(
    mats.generatorMat,
    0,
    padH + coreH * 0.5,
    0,
    f.len * 0.88,
    coreH,
    f.wid * 0.68,
    f.cx,
    f.cz,
    f.rotY
  );
  // Dense vertical cooling radiator fin banks along both long sides
  const finCount = Math.max(4, Math.min(9, Math.floor(f.len / 1.05)));
  for (let i = 0; i < finCount; i++) {
    const fx = -f.len * 0.39 + (i / (finCount - 1)) * (f.len * 0.78);
    emit.pushBox(
      mats.louverMat,
      fx,
      padH + coreH * 0.52,
      0,
      0.32,
      coreH * 0.84,
      f.wid * 0.92,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Top ceramic insulator bushings + busbar conduit
  const bushCount = Math.max(3, Math.min(6, Math.floor(f.len / 1.5)));
  for (let i = 0; i < bushCount; i++) {
    const bx = -f.len * 0.36 + (i / (bushCount - 1)) * (f.len * 0.72);
    emit.pushCyl(
      mats.vehBoneMat,
      bx,
      padH + coreH + insH * 0.5,
      0,
      0.16,
      insH,
      0,
      0,
      f.cx,
      f.cz,
      f.rotY
    );
    emit.pushCyl(
      mats.trimMat,
      bx,
      padH + coreH + insH * 0.72,
      0,
      0.22,
      0.08,
      0,
      0,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  emit.pushCyl(
    mats.skidMat,
    0,
    padH + coreH + insH * 0.88,
    0,
    0.07,
    f.len * 0.78,
    0,
    Math.PI * 0.5,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildContainerStack(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const segCount = f.len >= 9.0 ? 2 : 1;
  const gap = segCount === 2 ? 0.25 : 0;
  const eachLen = (f.len * 0.96 - gap * (segCount - 1)) / segCount;

  for (let i = 0; i < segCount; i++) {
    const sx =
      segCount === 2 ? (i === 0 ? -(eachLen + gap) * 0.5 : (eachLen + gap) * 0.5) : 0;
    const cMat = ((hash + i) & 1) === 0 ? mats.containerRustMat : mats.crateMat;
    const subFrame: OrientedFrame = {
      ...f,
      len: eachLen,
    };
    emitContainerUnit(subFrame, sx, 0, f.h, mats, emit, cMat);
  }
}

function emitContainerUnit(
  f: OrientedFrame,
  offsetX: number,
  baseY: number,
  height: number,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  const w = f.wid * 0.94;
  emit.pushBox(
    bodyMat,
    offsetX,
    baseY + height * 0.5,
    0,
    f.len,
    height,
    w,
    f.cx,
    f.cz,
    f.rotY
  );
  // Corner castings & vertical end frames
  for (const sx of [-1, 1]) {
    emit.pushBox(
      mats.trimMat,
      offsetX + sx * (f.len * 0.48),
      baseY + height * 0.5,
      0,
      0.16,
      height,
      w + 0.05,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Corrugated side ribs
  const ribCount = Math.max(3, Math.min(7, Math.floor(f.len / 1.1)));
  for (let r = 0; r < ribCount; r++) {
    const rx = offsetX - f.len * 0.36 + (r / Math.max(1, ribCount - 1)) * (f.len * 0.72);
    emit.pushBox(
      mats.skidMat,
      rx,
      baseY + height * 0.5,
      0,
      0.1,
      height * 0.9,
      w + 0.04,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Top & bottom edge rails
  emit.pushBox(
    mats.trimMat,
    offsetX,
    baseY + height - 0.07,
    0,
    f.len,
    0.14,
    w + 0.04,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.skidMat,
    offsetX,
    baseY + 0.07,
    0,
    f.len,
    0.14,
    w + 0.04,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildRubblePile(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  // Grounded aggregate mound
  const moundH = f.h * 0.42;
  emit.pushBox(
    mats.ballastMat,
    0,
    moundH * 0.5,
    0,
    f.len * 0.94,
    moundH,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );

  // Jagged overlapping broken concrete slabs
  const slabCount = Math.max(3, Math.min(7, Math.floor(f.len / 1.3) + 2));
  for (let i = 0; i < slabCount; i++) {
    const h2 = hashBlockId(`${hash}:slab:${i}`);
    const t = slabCount === 1 ? 0 : i / (slabCount - 1) - 0.5;
    const lx = t * f.len * 0.68;
    const lz = (((h2 & 7) / 7) - 0.5) * f.wid * 0.28;
    const sx = Math.min(f.len * 0.44, 0.9 + ((h2 >>> 3) & 7) * 0.16);
    const sz = f.wid * (0.48 + ((h2 >>> 6) & 3) * 0.1);
    const sy = f.h * (0.48 + (1 - Math.abs(t * 1.4)) * 0.36);
    const rz = (((h2 >>> 8) & 7) / 7 - 0.5) * 0.36;
    const rx = (((h2 >>> 11) & 7) / 7 - 0.5) * 0.24;
    const ry = (((h2 >>> 14) & 7) / 7 - 0.5) * 0.32;
    emit.pushTiltedBox(
      mats.concreteMat,
      lx,
      sy * 0.46,
      lz,
      sx,
      sy,
      sz,
      rx,
      ry,
      rz,
      f.cx,
      f.cz,
      f.rotY
    );
  }

  // Protruding dark steel rebar rods
  const rebarCount = Math.min(5, Math.max(2, Math.floor(f.len / 1.8)));
  for (let i = 0; i < rebarCount; i++) {
    const h2 = hashBlockId(`${hash}:rebar:${i}`);
    const lx = ((i / Math.max(1, rebarCount - 1)) - 0.5) * f.len * 0.6;
    const lz = (((h2 & 3) / 3) - 0.5) * f.wid * 0.35;
    emit.pushTiltedBox(
      mats.skidMat,
      lx,
      f.h * 0.68,
      lz,
      0.06,
      f.h * 0.58,
      0.06,
      (((h2 >>> 2) & 7) / 7 - 0.5) * 0.7,
      0,
      (((h2 >>> 5) & 7) / 7 - 0.5) * 0.7,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

// ============================================================================
// LOW COVER ARCHETYPES (5)
// ============================================================================

function buildBlastWedge(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const skidH = 0.14;
  const midH = (f.h - skidH) * 0.52;
  const topH = f.h - skidH - midH;

  // Heavy steel base plate
  emit.pushBox(
    mats.skidMat,
    0,
    skidH * 0.5,
    0,
    f.len * 0.96,
    skidH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  // Sloped/stepped armored steel blast body
  emit.pushBox(
    mats.roadblockMat,
    0,
    skidH + midH * 0.5,
    0,
    f.len * 0.9,
    midH,
    f.wid * 0.78,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.roadblockMat,
    0,
    skidH + midH + topH * 0.5,
    0,
    f.len * 0.84,
    topH,
    f.wid * 0.52,
    f.cx,
    f.cz,
    f.rotY
  );
  // Reinforcing gusset ribs
  for (const sx of [-0.32, 0, 0.32]) {
    emit.pushBox(
      mats.trimMat,
      f.len * sx,
      skidH + (f.h - skidH) * 0.45,
      0,
      0.14,
      (f.h - skidH) * 0.86,
      f.wid * 0.88,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Hazard stripe along top edge
  emit.pushBox(
    mats.hazardMat,
    0,
    f.h - 0.12,
    0,
    f.len * 0.82,
    0.14,
    f.wid * 0.56,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildSandbagWall(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const skidH = 0.14;
  const remH = Math.max(0.45, f.h - skidH);
  const tierH = remH / 3;

  emit.pushBox(
    mats.skidMat,
    0,
    skidH * 0.5,
    0,
    f.len * 0.96,
    skidH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  // 3 stepped tiers of sandbags / ballast
  for (let t = 0; t < 3; t++) {
    const shrink = t * 0.12;
    emit.pushBox(
      mats.ballastMat,
      0,
      skidH + (t + 0.5) * tierH,
      0,
      Math.max(0.4, f.len * 0.94 - shrink),
      tierH - 0.015,
      Math.max(0.35, f.wid * 0.92 - shrink),
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Corner steel retainer posts
  const ox = f.len * 0.46;
  const oz = f.wid * 0.44;
  const postH = f.h * 0.78;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      emit.pushBox(
        mats.trimMat,
        sx * ox,
        postH * 0.5,
        sz * oz,
        0.12,
        postH,
        0.12,
        f.cx,
        f.cz,
        f.rotY
      );
    }
  }
}

function buildPipeRack(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  // Steel H-cradles at ends & middle
  const cradleXs = f.len > 3.2 ? [-f.len * 0.4, 0, f.len * 0.4] : [-f.len * 0.36, f.len * 0.36];
  for (const cx of cradleXs) {
    emit.pushBox(
      mats.trimMat,
      cx,
      f.h * 0.42,
      0,
      0.18,
      f.h * 0.84,
      f.wid * 0.92,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Twin horizontal industrial pipes
  const pipeR = Math.min(0.24, f.wid * 0.24, f.h * 0.26);
  const pipeY = Math.max(pipeR + 0.16, f.h - pipeR - 0.04);
  for (const sz of [-1, 1]) {
    emit.pushCyl(
      mats.skidMat,
      0,
      pipeY,
      sz * (f.wid * 0.24),
      pipeR,
      f.len * 0.96,
      0,
      Math.PI * 0.5,
      f.cx,
      f.cz,
      f.rotY
    );
    // Flange collars
    for (const fx of [-f.len * 0.28, f.len * 0.28]) {
      emit.pushCyl(
        mats.hazardMat,
        fx,
        pipeY,
        sz * (f.wid * 0.24),
        pipeR + 0.04,
        0.12,
        0,
        Math.PI * 0.5,
        f.cx,
        f.cz,
        f.rotY
      );
    }
  }
}

function buildDumpster(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const bodyMat = (hash & 1) === 0 ? mats.vehOliveMat : mats.containerRustMat;
  const footH = 0.1;
  const bodyH = f.h - footH - 0.12;

  // Steel base runners
  for (const sz of [-1, 1]) {
    emit.pushBox(
      mats.skidMat,
      0,
      footH * 0.5,
      sz * f.wid * 0.36,
      f.len * 0.92,
      footH,
      0.16,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Main dumpster tub
  emit.pushBox(
    bodyMat,
    0,
    footH + bodyH * 0.5,
    0,
    f.len * 0.92,
    bodyH,
    f.wid * 0.88,
    f.cx,
    f.cz,
    f.rotY
  );
  // Reinforced top rim & side fork-lift pockets
  emit.pushBox(
    mats.trimMat,
    0,
    footH + bodyH - 0.05,
    0,
    f.len * 0.96,
    0.1,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  for (const sx of [-0.47, 0.47]) {
    emit.pushBox(
      mats.skidMat,
      f.len * sx,
      footH + bodyH * 0.48,
      0,
      0.12,
      0.24,
      f.wid * 0.56,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Split dark steel lids
  for (const sx of [-0.23, 0.23]) {
    emit.pushBox(
      mats.skidMat,
      f.len * sx,
      footH + bodyH + 0.06,
      0,
      f.len * 0.44,
      0.1,
      f.wid * 0.88,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

// ============================================================================
// MID COVER ARCHETYPES (5)
// ============================================================================

function buildShippingContainer(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  bodyMat: THREE.Material
): void {
  emitContainerUnit(
    { ...f, len: f.len * 0.96 },
    0,
    0,
    f.h,
    mats,
    emit,
    bodyMat
  );
}

function buildFieldGenerator(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const skidH = 0.2;
  const bodyH = f.h - skidH - 0.16;

  // Heavy steel skid base
  emit.pushBox(
    mats.skidMat,
    0,
    skidH * 0.5,
    0,
    f.len * 0.96,
    skidH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Generator housing
  emit.pushBox(
    mats.generatorMat,
    0,
    skidH + bodyH * 0.5,
    0,
    f.len * 0.88,
    bodyH,
    f.wid * 0.86,
    f.cx,
    f.cz,
    f.rotY
  );
  // Side louver intake panels
  emit.pushBox(
    mats.louverMat,
    -f.len * 0.12,
    skidH + bodyH * 0.54,
    0,
    f.len * 0.48,
    bodyH * 0.62,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  // Top exhaust muffler cylinder
  emit.pushCyl(
    mats.trimMat,
    f.len * 0.18,
    skidH + bodyH + 0.1,
    0,
    0.14,
    f.len * 0.42,
    0,
    Math.PI * 0.5,
    f.cx,
    f.cz,
    f.rotY
  );
  // Status amber light & hazard band
  emit.pushBox(
    mats.hazardMat,
    f.len * 0.34,
    skidH + bodyH * 0.25,
    0,
    f.len * 0.22,
    0.16,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.amberGlowMat,
    f.len * 0.38,
    skidH + bodyH * 0.82,
    0,
    0.12,
    0.14,
    f.wid * 0.36,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildServerCabinet(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  corpAccentMat: THREE.Material
): void {
  const baseH = 0.18;
  const cabH = f.h - baseH;

  // Heavy steel plinth
  emit.pushBox(
    mats.skidMat,
    0,
    baseH * 0.5,
    0,
    f.len * 0.94,
    baseH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Armored dark cabinet enclosure
  emit.pushBox(
    mats.generatorMat,
    0,
    baseH + cabH * 0.5,
    0,
    f.len * 0.9,
    cabH,
    f.wid * 0.88,
    f.cx,
    f.cz,
    f.rotY
  );
  // Louvered front/back server rack faces
  emit.pushBox(
    mats.louverMat,
    0,
    baseH + cabH * 0.52,
    0,
    f.len * 0.78,
    cabH * 0.82,
    f.wid * 0.92,
    f.cx,
    f.cz,
    f.rotY
  );
  // Side armored cable conduits
  for (const sx of [-1, 1]) {
    emit.pushBox(
      mats.trimMat,
      sx * (f.len * 0.46),
      baseH + cabH * 0.5,
      0,
      0.12,
      cabH * 0.86,
      f.wid * 0.42,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Subtle corp LED status strip along top fascia
  emit.pushBox(
    corpAccentMat,
    0,
    baseH + cabH * 0.9,
    0,
    f.len * 0.64,
    0.08,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildPalletCrates(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  hash: number
): void {
  const palletH = 0.16;
  const lowerH = (f.h - palletH) * 0.56;
  const upperH = f.h - palletH - lowerH;

  // Steel pallet base
  emit.pushBox(
    mats.skidMat,
    0,
    palletH * 0.5,
    0,
    f.len * 0.96,
    palletH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Lower twin crates
  const cLen = f.len * 0.44;
  for (const sx of [-1, 1]) {
    const lx = sx * (f.len * 0.24);
    const mat = ((hash + (sx > 0 ? 1 : 0)) & 1) === 0 ? mats.crateMat : mats.roadblockMat;
    emit.pushBox(
      mat,
      lx,
      palletH + lowerH * 0.5,
      0,
      cLen,
      lowerH,
      f.wid * 0.88,
      f.cx,
      f.cz,
      f.rotY
    );
    // Strapping bands
    emit.pushBox(
      mats.trimMat,
      lx,
      palletH + lowerH * 0.5,
      0,
      0.1,
      lowerH + 0.02,
      f.wid * 0.92,
      f.cx,
      f.cz,
      f.rotY
    );
  }
  // Upper offset supply crate
  const topOffset = ((hash & 2) === 0 ? -1 : 1) * f.len * 0.1;
  emit.pushBox(
    mats.containerRustMat,
    topOffset,
    palletH + lowerH + upperH * 0.5,
    0,
    f.len * 0.64,
    upperH,
    f.wid * 0.78,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.hazardMat,
    topOffset,
    palletH + lowerH + upperH * 0.5,
    0,
    0.12,
    upperH + 0.02,
    f.wid * 0.82,
    f.cx,
    f.cz,
    f.rotY
  );
}

function buildSecurityKiosk(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter,
  corpAccentMat: THREE.Material
): void {
  const baseH = 0.16;
  const roofH = 0.2;
  const bodyH = f.h - baseH - roofH;

  emit.pushBox(
    mats.concreteMat,
    0,
    baseH * 0.5,
    0,
    f.len * 0.94,
    baseH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    mats.vehSlateMat,
    0,
    baseH + bodyH * 0.5,
    0,
    f.len * 0.88,
    bodyH,
    f.wid * 0.86,
    f.cx,
    f.cz,
    f.rotY
  );
  // Shuttered upper viewport glass
  emit.pushBox(
    mats.windowMat,
    0,
    baseH + bodyH * 0.7,
    0,
    f.len * 0.78,
    bodyH * 0.36,
    f.wid * 0.9,
    f.cx,
    f.cz,
    f.rotY
  );
  // Lower louver vent
  emit.pushBox(
    mats.louverMat,
    0,
    baseH + bodyH * 0.24,
    0,
    f.len * 0.68,
    bodyH * 0.32,
    f.wid * 0.89,
    f.cx,
    f.cz,
    f.rotY
  );
  // Overhanging kiosk roof + beacon
  emit.pushBox(
    mats.skidMat,
    0,
    f.h - roofH * 0.5,
    0,
    f.len * 0.98,
    roofH,
    f.wid * 0.98,
    f.cx,
    f.cz,
    f.rotY
  );
  emit.pushBox(
    corpAccentMat,
    0,
    f.h - roofH * 0.5,
    0,
    f.len * 0.74,
    0.08,
    f.wid * 1.0,
    f.cx,
    f.cz,
    f.rotY
  );
}

// ============================================================================
// LOW OBSTACLE ARCHETYPES (3, ~0.45-0.55m shoot-over height)
// ============================================================================

function buildStreetPlanter(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const rimH = 0.09;
  const basinH = Math.max(0.25, f.h - rimH);

  // Dark concrete planter basin
  emit.pushBox(
    mats.concreteMat,
    0,
    basinH * 0.5,
    0,
    f.len * 0.96,
    basinH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Steel rim collar
  emit.pushBox(
    mats.trimMat,
    0,
    basinH + rimH * 0.5,
    0,
    f.len * 0.98,
    rimH,
    f.wid * 0.96,
    f.cx,
    f.cz,
    f.rotY
  );
  // Recessed dry gravel / industrial grate infill
  emit.pushBox(
    mats.ballastMat,
    0,
    basinH + rimH * 0.35,
    0,
    f.len * 0.84,
    rimH * 0.65,
    f.wid * 0.76,
    f.cx,
    f.cz,
    f.rotY
  );
  // Transverse industrial grate ribs
  const grateCount = Math.max(2, Math.min(5, Math.floor(f.len / 1.1)));
  for (let i = 0; i < grateCount; i++) {
    const gx = -f.len * 0.34 + (i / Math.max(1, grateCount - 1)) * (f.len * 0.68);
    emit.pushBox(
      mats.skidMat,
      gx,
      basinH + rimH * 0.72,
      0,
      0.1,
      0.04,
      f.wid * 0.74,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildBollardCluster(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const curbH = Math.min(0.14, f.h * 0.3);
  const bollardH = Math.max(0.32, f.h - curbH);
  const bollardR = Math.min(0.14, f.wid * 0.24);

  // Low concrete curb strip
  emit.pushBox(
    mats.concreteMat,
    0,
    curbH * 0.5,
    0,
    f.len * 0.96,
    curbH,
    f.wid * 0.86,
    f.cx,
    f.cz,
    f.rotY
  );
  // 3-4 heavy steel bollards with amber reflector collar
  const count = f.len >= 3.6 ? 4 : 3;
  for (let i = 0; i < count; i++) {
    const bx = -f.len * 0.38 + (i / (count - 1)) * (f.len * 0.76);
    emit.pushCyl(
      mats.skidMat,
      bx,
      curbH + bollardH * 0.5,
      0,
      bollardR,
      bollardH,
      0,
      0,
      f.cx,
      f.cz,
      f.rotY
    );
    emit.pushCyl(
      mats.amberGlowMat,
      bx,
      curbH + bollardH * 0.78,
      0,
      bollardR + 0.015,
      0.08,
      0,
      0,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}

function buildCableTrenchCurb(
  f: OrientedFrame,
  mats: CoverMaterials,
  emit: CoverGeomEmitter
): void {
  const baseH = f.h * 0.48;
  const capH = f.h - baseH;

  // Armored beveled base curb
  emit.pushBox(
    mats.skidMat,
    0,
    baseH * 0.5,
    0,
    f.len * 0.96,
    baseH,
    f.wid * 0.94,
    f.cx,
    f.cz,
    f.rotY
  );
  // Ribbed cable-bridge deck plate
  emit.pushBox(
    mats.roadblockMat,
    0,
    baseH + capH * 0.5,
    0,
    f.len * 0.92,
    capH,
    f.wid * 0.7,
    f.cx,
    f.cz,
    f.rotY
  );
  // End hazard chevrons
  for (const sx of [-1, 1]) {
    emit.pushBox(
      mats.hazardMat,
      sx * (f.len * 0.4),
      baseH + capH * 0.52,
      0,
      Math.min(0.45, f.len * 0.14),
      capH * 0.96,
      f.wid * 0.74,
      f.cx,
      f.cz,
      f.rotY
    );
  }
}
