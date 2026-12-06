#!/usr/bin/env node
/**
 * Deterministic CC0 1.0 Kenney.nl GLB Normalizer for Neon Extract (Phase 5 Art Pass).
 *
 * Parses source binary glTF 2.0 (.glb) models from /tmp/kenney_packs/, decodes
 * embedded or companion external colormap PNG textures (pure Node + zlib),
 * classifies each triangle by sampled UV color or source PBR material into the
 * 7 semantic dark-brutalist `noir_*` materials, splits primitives cleanly,
 * strips all textures/images/samplers/COLOR_0/TANGENT attributes, repacks binary
 * buffers compactly, and writes normalized .glb files to
 * apps/client/public/assets/models/.
 *
 * Usage:
 *   node scripts/prepareAssets.mjs [--source-dir /tmp/kenney_packs] [--verify-only]
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'apps/client/public/assets/models');

const DEFAULT_SOURCE_DIR = '/tmp/kenney_packs';
const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

/**
 * Exact 7 semantic dark-brutalist materials matching existing repo assets
 * (sedan.glb, cargo_crate.glb, barrier.glb).
 */
export const NOIR_MATERIALS = [
  {
    name: 'noir_body',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [0.35, 0.4, 0.46, 1],
      metallicFactor: 0.25,
      roughnessFactor: 0.78,
    },
  },
  {
    name: 'noir_dark_steel',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [0.19, 0.22, 0.27, 1],
      metallicFactor: 0.38,
      roughnessFactor: 0.68,
    },
  },
  {
    name: 'noir_alloy_trim',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [0.34, 0.39, 0.45, 1],
      metallicFactor: 0.45,
      roughnessFactor: 0.56,
    },
  },
  {
    name: 'noir_tire',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [0.12, 0.13, 0.16, 1],
      metallicFactor: 0.04,
      roughnessFactor: 0.92,
    },
  },
  {
    name: 'noir_glass',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [0.09, 0.12, 0.16, 1],
      metallicFactor: 0.55,
      roughnessFactor: 0.28,
    },
  },
  {
    name: 'noir_amber_light',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [1, 0.59, 0.2, 1],
      metallicFactor: 0.2,
      roughnessFactor: 0.4,
    },
  },
  {
    name: 'noir_crimson_light',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorFactor: [1, 0.18, 0.3, 1],
      metallicFactor: 0.2,
      roughnessFactor: 0.38,
    },
  },
];

const MAT_BODY = 0;
const MAT_DARK_STEEL = 1;
const MAT_ALLOY_TRIM = 2;
const MAT_TIRE = 3;
const MAT_GLASS = 4;
const MAT_AMBER = 5;
const MAT_CRIMSON = 6;

/**
 * 23 new CC0 1.0 Kenney.nl models for Phase 5 Art Pass.
 * Existing 12 models are never overwritten or deleted.
 */
export const PHASE5_ASSET_RECIPES = [
  // Rail & Freight (5)
  {
    id: 'train_locomotive',
    pack: 'Train Kit',
    version: '1.1',
    url: 'https://kenney.nl/assets/train-kit',
    source: 'train-kit/Models/GLB format/train-diesel-a.glb',
    origFile: 'train-diesel-a.glb',
  },
  {
    id: 'train_boxcar',
    pack: 'Train Kit',
    version: '1.1',
    url: 'https://kenney.nl/assets/train-kit',
    source: 'train-kit/Models/GLB format/train-carriage-box.glb',
    origFile: 'train-carriage-box.glb',
  },
  {
    id: 'train_tanker',
    pack: 'Train Kit',
    version: '1.1',
    url: 'https://kenney.nl/assets/train-kit',
    source: 'train-kit/Models/GLB format/train-carriage-tank-large.glb',
    origFile: 'train-carriage-tank-large.glb',
  },
  {
    id: 'train_flatbed',
    pack: 'Train Kit',
    version: '1.1',
    url: 'https://kenney.nl/assets/train-kit',
    source: 'train-kit/Models/GLB format/train-carriage-flatbed.glb',
    origFile: 'train-carriage-flatbed.glb',
  },
  {
    id: 'rail_buffer',
    pack: 'Train Kit',
    version: '1.1',
    url: 'https://kenney.nl/assets/train-kit',
    source: 'train-kit/Models/GLB format/track-detailed.glb',
    origFile: 'track-detailed.glb',
  },

  // Vehicles (7)
  {
    id: 'police_cruiser',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/police.glb',
    origFile: 'police.glb',
  },
  {
    id: 'ambulance_van',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/ambulance.glb',
    origFile: 'ambulance.glb',
  },
  {
    id: 'hatchback',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/hatchback-sports.glb',
    origFile: 'hatchback-sports.glb',
  },
  {
    id: 'suv_armored',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/suv-luxury.glb',
    origFile: 'suv-luxury.glb',
  },
  {
    id: 'semi_hauler',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/truck.glb',
    origFile: 'truck.glb',
  },
  {
    id: 'truck_flatbed',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/truck-flat.glb',
    origFile: 'truck-flat.glb',
  },
  {
    id: 'wreck_chassis',
    pack: 'Car Kit',
    version: '3.1',
    url: 'https://kenney.nl/assets/car-kit',
    source: 'car-kit/Models/GLB format/delivery.glb',
    origFile: 'delivery.glb',
    wreckMode: true,
  },

  // Street, Utility & Rooftop Greebles (11)
  {
    id: 'jersey_barrier',
    pack: 'Retro Urban Kit',
    version: '2.0',
    url: 'https://kenney.nl/assets/retro-urban-kit',
    source: 'retro-urban-kit/Models/GLB format/detail-barrier-strong-type-a.glb',
    origFile: 'detail-barrier-strong-type-a.glb',
  },
  {
    id: 'bollard_post',
    pack: 'Retro Urban Kit',
    version: '2.0',
    url: 'https://kenney.nl/assets/retro-urban-kit',
    source: 'retro-urban-kit/Models/GLB format/detail-block.glb',
    origFile: 'detail-block.glb',
  },
  {
    id: 'dumpster',
    pack: 'City Kit Roads',
    version: '2.2',
    url: 'https://kenney.nl/assets/city-kit-roads',
    source: 'city-kit-roads/Models/GLB format/dumpster.glb',
    origFile: 'dumpster.glb',
  },
  {
    id: 'container_b',
    pack: 'City Kit Industrial',
    version: '2.0',
    url: 'https://kenney.nl/assets/city-kit-industrial',
    source: 'city-kit-industrial/Models/GLB format/shipping-container-b.glb',
    origFile: 'shipping-container-b.glb',
  },
  {
    id: 'transformer_unit',
    pack: 'Factory / Conveyor Kit',
    version: '3.0',
    url: 'https://kenney.nl/assets/conveyor-kit',
    source: 'conveyor-kit/Models/GLB format/machine-window.glb',
    origFile: 'machine-window.glb',
  },
  {
    id: 'cooling_tank',
    pack: 'City Kit Industrial',
    version: '2.0',
    url: 'https://kenney.nl/assets/city-kit-industrial',
    source: 'city-kit-industrial/Models/GLB format/detail-tank.glb',
    origFile: 'detail-tank.glb',
  },
  {
    id: 'radar_dish',
    pack: 'Space Kit',
    version: '2.0',
    url: 'https://kenney.nl/assets/space-kit',
    source: 'space-kit/Models/GLTF format/satelliteDish_large.glb',
    origFile: 'satelliteDish_large.glb',
  },
  {
    id: 'smokestack',
    pack: 'City Kit Industrial',
    version: '2.0',
    url: 'https://kenney.nl/assets/city-kit-industrial',
    source: 'city-kit-industrial/Models/GLB format/chimney-large.glb',
    origFile: 'chimney-large.glb',
  },
  {
    id: 'roof_crane',
    pack: 'Factory / Conveyor Kit',
    version: '3.0',
    url: 'https://kenney.nl/assets/conveyor-kit',
    source: 'conveyor-kit/Models/GLB format/crane.glb',
    origFile: 'crane.glb',
  },
  {
    id: 'security_booth',
    pack: 'Factory / Conveyor Kit',
    version: '3.0',
    url: 'https://kenney.nl/assets/conveyor-kit',
    source: 'conveyor-kit/Models/GLB format/structure-window.glb',
    origFile: 'structure-window.glb',
  },
  {
    id: 'floodlight',
    pack: 'City Kit Roads',
    version: '2.2',
    url: 'https://kenney.nl/assets/city-kit-roads',
    source: 'city-kit-roads/Models/GLB format/light-curved-double.glb',
    origFile: 'light-curved-double.glb',
  },
];

// ---------------------------------------------------------------------------
// Minimal Pure-Node PNG Decoder (supports 8-bit Gray, RGB, Indexed, GrayA, RGBA)
// ---------------------------------------------------------------------------

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) return null;
  }

  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let palette = null;
  const idatChunks = [];

  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'PLTE') {
      palette = buf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4; // skip CRC
  }

  if (width === 0 || height === 0 || bitDepth !== 8) {
    return null;
  }

  const channelsMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = channelsMap[colorType];
  if (!bpp) return null;

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const currRow = new Uint8Array(stride);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[inPos++];
    for (let x = 0; x < stride; x++) {
      const byte = raw[inPos++];
      const left = x >= bpp ? currRow[x - bpp] : 0;
      const up = prevRow[x];
      const upLeft = x >= bpp ? prevRow[x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + left) & 0xff;
      else if (filter === 2) val = (byte + up) & 0xff;
      else if (filter === 3) val = (byte + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paethPredictor(left, up, upLeft)) & 0xff;
      currRow[x] = val;
    }

    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (colorType === 6) {
        const src = x * 4;
        pixels[dst] = currRow[src];
        pixels[dst + 1] = currRow[src + 1];
        pixels[dst + 2] = currRow[src + 2];
        pixels[dst + 3] = currRow[src + 3];
      } else if (colorType === 2) {
        const src = x * 3;
        pixels[dst] = currRow[src];
        pixels[dst + 1] = currRow[src + 1];
        pixels[dst + 2] = currRow[src + 2];
        pixels[dst + 3] = 255;
      } else if (colorType === 3 && palette) {
        const idx = currRow[x] * 3;
        pixels[dst] = palette[idx] ?? 128;
        pixels[dst + 1] = palette[idx + 1] ?? 128;
        pixels[dst + 2] = palette[idx + 2] ?? 128;
        pixels[dst + 3] = 255;
      } else if (colorType === 4) {
        const g = currRow[x * 2];
        pixels[dst] = g;
        pixels[dst + 1] = g;
        pixels[dst + 2] = g;
        pixels[dst + 3] = currRow[x * 2 + 1];
      } else {
        const g = currRow[x];
        pixels[dst] = g;
        pixels[dst + 1] = g;
        pixels[dst + 2] = g;
        pixels[dst + 3] = 255;
      }
    }
    prevRow.set(currRow);
  }

  return {
    width,
    height,
    sample(u, v) {
      const wu = ((u % 1) + 1) % 1;
      const wv = ((v % 1) + 1) % 1;
      const px = Math.min(width - 1, Math.max(0, Math.floor(wu * width)));
      const py = Math.min(height - 1, Math.max(0, Math.floor(wv * height)));
      const idx = (py * width + px) * 4;
      return [pixels[idx] / 255, pixels[idx + 1] / 255, pixels[idx + 2] / 255];
    },
  };
}

// ---------------------------------------------------------------------------
// Color & Material Classification -> Semantic noir_* Material Index
// ---------------------------------------------------------------------------

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
}

function classifyColor(r, g, b, meshName, matName, wreckMode) {
  const [h, s, v] = rgbToHsv(r, g, b);
  const lowerMesh = (meshName || '').toLowerCase();
  const lowerMat = (matName || '').toLowerCase();

  if (wreckMode) {
    if (lowerMesh.includes('wheel') || lowerMesh.includes('tire') || v < 0.24) {
      return MAT_TIRE;
    }
    if (v > 0.72 && s < 0.22) {
      return MAT_ALLOY_TRIM;
    }
    return MAT_DARK_STEEL;
  }

  // Wheel / tire meshes
  if (lowerMesh.includes('wheel') || lowerMesh.includes('tire')) {
    return v < 0.45 ? MAT_TIRE : MAT_ALLOY_TRIM;
  }

  // Amber / yellow / orange headlights, beacons, hazard stripes
  if (s > 0.42 && v > 0.52 && h >= 20 && h <= 65) {
    return MAT_AMBER;
  }

  // Crimson / red taillights, brake lights, emergency accents
  if (s > 0.48 && v > 0.42 && (h <= 16 || h >= 338)) {
    return MAT_CRIMSON;
  }

  // Cyan / light-blue glass & windshields
  if (s > 0.2 && v > 0.35 && h >= 175 && h <= 232) {
    return MAT_GLASS;
  }

  // Very dark rubber / tire / deep recess
  if (v < 0.26 && s < 0.35) {
    return MAT_TIRE;
  }

  // Dark steel / chassis / machinery
  if (v < 0.48 && s < 0.3) {
    return MAT_DARK_STEEL;
  }

  // Bright silver / chrome / light alloy trim
  if (v >= 0.72 && s < 0.18) {
    return MAT_ALLOY_TRIM;
  }

  // Material-name hints for non-colormap packs (Retro Urban / Space Kit)
  if (lowerMat.includes('glass') || lowerMat.includes('window')) return MAT_GLASS;
  if (lowerMat.includes('metal') && lowerMat.includes('dark')) return MAT_DARK_STEEL;
  if (lowerMat === 'dark') return MAT_DARK_STEEL;
  if (lowerMat.includes('metal') || lowerMat.includes('trim')) return MAT_ALLOY_TRIM;
  if (lowerMat.includes('concrete') || lowerMat.includes('wall') || lowerMat.includes('roof')) {
    return v < 0.5 ? MAT_DARK_STEEL : MAT_BODY;
  }

  return MAT_BODY;
}

function classifyNamedMaterial(mat, meshName, wreckMode) {
  const matName = mat?.name || '';
  const lower = matName.toLowerCase();
  const base = mat?.pbrMetallicRoughness?.baseColorFactor || [0.5, 0.5, 0.5, 1];
  const r = Math.pow(Math.min(1, Math.max(0, base[0])), 1 / 2.2);
  const g = Math.pow(Math.min(1, Math.max(0, base[1])), 1 / 2.2);
  const b = Math.pow(Math.min(1, Math.max(0, base[2])), 1 / 2.2);

  if (wreckMode) {
    return classifyColor(r, g, b, meshName, matName, true);
  }
  if (lower.includes('glass') || lower.includes('window')) return MAT_GLASS;
  if (lower.includes('red') || lower.includes('crimson')) return MAT_CRIMSON;
  if (lower.includes('amber') || lower.includes('yellow') || lower.includes('orange')) return MAT_AMBER;
  if (lower.includes('tire') || lower.includes('rubber')) return MAT_TIRE;
  if (lower === 'dark' || lower.includes('metaldark') || lower.includes('dark')) return MAT_DARK_STEEL;
  if (lower === 'metal' || lower.includes('alloy') || lower.includes('chrome')) return MAT_ALLOY_TRIM;

  return classifyColor(r, g, b, meshName, matName, false);
}

// ---------------------------------------------------------------------------
// Binary glTF 2.0 Parser & Repacker
// ---------------------------------------------------------------------------

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`File too small: ${filePath}`);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  if (magic !== GLB_MAGIC || version !== 2) {
    throw new Error(`Invalid GLB header in ${filePath}`);
  }

  let offset = 12;
  let json = null;
  let bin = Buffer.alloc(0);

  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const chunkData = buf.subarray(offset + 8, offset + 8 + chunkLen);
    if (chunkType === CHUNK_JSON) {
      json = JSON.parse(chunkData.toString('utf8'));
    } else if (chunkType === CHUNK_BIN) {
      bin = chunkData;
    }
    offset += 8 + chunkLen;
  }

  if (!json) throw new Error(`Missing JSON chunk in ${filePath}`);
  return { json, bin };
}

const COMP_BYTE_SIZE = {
  5120: 1, // BYTE
  5121: 1, // UNSIGNED_BYTE
  5122: 2, // SHORT
  5123: 2, // UNSIGNED_SHORT
  5125: 4, // UNSIGNED_INT
  5126: 4, // FLOAT
};

const TYPE_NUM_COMPS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

function readAccessorValues(json, bin, accessorIdx) {
  const acc = json.accessors[accessorIdx];
  const bv = json.bufferViews[acc.bufferView];
  const numComps = TYPE_NUM_COMPS[acc.type];
  const compSize = COMP_BYTE_SIZE[acc.componentType];
  const elemBytes = numComps * compSize;
  const stride = bv.byteStride || elemBytes;
  const baseOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const total = acc.count * numComps;

  let out;
  if (acc.componentType === 5126) out = new Float32Array(total);
  else if (acc.componentType === 5125) out = new Uint32Array(total);
  else if (acc.componentType === 5123) out = new Uint16Array(total);
  else if (acc.componentType === 5121) out = new Uint8Array(total);
  else throw new Error(`Unsupported componentType ${acc.componentType}`);

  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < acc.count; i++) {
    const rowOff = baseOffset + i * stride;
    for (let c = 0; c < numComps; c++) {
      const off = rowOff + c * compSize;
      const idx = i * numComps + c;
      if (acc.componentType === 5126) out[idx] = dv.getFloat32(off, true);
      else if (acc.componentType === 5125) out[idx] = dv.getUint32(off, true);
      else if (acc.componentType === 5123) out[idx] = dv.getUint16(off, true);
      else if (acc.componentType === 5121) out[idx] = dv.getUint8(off);
    }
  }
  return { data: out, acc };
}

const externalPngCache = new Map();

function decodeSourceImages(json, bin, sourceFilePath) {
  const decoded = new Map();
  if (!Array.isArray(json.images)) return decoded;
  const baseDir = path.dirname(sourceFilePath);

  for (let i = 0; i < json.images.length; i++) {
    const img = json.images[i];
    if (img.bufferView !== undefined) {
      const bv = json.bufferViews[img.bufferView];
      const slice = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      const png = decodePng(slice);
      if (png) decoded.set(i, png);
    } else if (img.uri && !img.uri.startsWith('data:')) {
      const fullPath = path.resolve(baseDir, img.uri);
      if (externalPngCache.has(fullPath)) {
        const cached = externalPngCache.get(fullPath);
        if (cached) decoded.set(i, cached);
      } else if (fs.existsSync(fullPath)) {
        const png = decodePng(fs.readFileSync(fullPath));
        externalPngCache.set(fullPath, png);
        if (png) decoded.set(i, png);
      }
    }
  }
  return decoded;
}

class BinaryPacker {
  constructor() {
    this.chunks = [];
    this.byteLength = 0;
    this.bufferViews = [];
    this.accessors = [];
  }

  appendTypedArray(typedArray, target) {
    const pad = (4 - (this.byteLength % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.byteLength += pad;
    }
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const bvIdx = this.bufferViews.length;
    const bv = {
      buffer: 0,
      byteOffset: this.byteLength,
      byteLength: raw.byteLength,
    };
    if (target !== undefined) bv.target = target;
    this.bufferViews.push(bv);
    this.chunks.push(raw);
    this.byteLength += raw.byteLength;
    return bvIdx;
  }

  addFloatAccessor(floatArr, type, computeMinMax = false) {
    const numComps = TYPE_NUM_COMPS[type];
    const count = floatArr.length / numComps;
    const bvIdx = this.appendTypedArray(floatArr, 34962); // ARRAY_BUFFER
    const acc = {
      bufferView: bvIdx,
      componentType: 5126,
      count,
      type,
    };
    if (computeMinMax && count > 0) {
      const min = new Array(numComps).fill(Infinity);
      const max = new Array(numComps).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < numComps; c++) {
          const val = floatArr[i * numComps + c];
          if (val < min[c]) min[c] = val;
          if (val > max[c]) max[c] = val;
        }
      }
      acc.min = min;
      acc.max = max;
    }
    const idx = this.accessors.length;
    this.accessors.push(acc);
    return idx;
  }

  addIndexAccessor(indicesList) {
    let maxIdx = 0;
    for (let i = 0; i < indicesList.length; i++) {
      if (indicesList[i] > maxIdx) maxIdx = indicesList[i];
    }
    const useUint32 = maxIdx > 65535;
    const arr = useUint32 ? new Uint32Array(indicesList) : new Uint16Array(indicesList);
    const bvIdx = this.appendTypedArray(arr, 34963); // ELEMENT_ARRAY_BUFFER
    const acc = {
      bufferView: bvIdx,
      componentType: useUint32 ? 5125 : 5123,
      count: arr.length,
      type: 'SCALAR',
    };
    const idx = this.accessors.length;
    this.accessors.push(acc);
    return idx;
  }

  finalizeBuffer() {
    const pad = (4 - (this.byteLength % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.byteLength += pad;
    }
    return Buffer.concat(this.chunks);
  }
}

function normalizeGlb(sourcePath, outPath, options = {}) {
  const { wreckMode = false } = options;
  const { json, bin } = parseGlb(sourcePath);
  const images = decodeSourceImages(json, bin, sourcePath);

  const meshNodeName = new Map();
  for (const node of json.nodes || []) {
    if (node.mesh !== undefined && node.name) {
      meshNodeName.set(node.mesh, node.name);
    }
  }

  const packer = new BinaryPacker();
  const outMeshes = [];
  const usedMatIndices = new Set();

  for (let mIdx = 0; mIdx < (json.meshes || []).length; mIdx++) {
    const mesh = json.meshes[mIdx];
    const meshName = mesh.name || meshNodeName.get(mIdx) || '';
    const outPrimitives = [];

    for (const prim of mesh.primitives || []) {
      if (prim.attributes?.POSITION === undefined) continue;

      const posData = readAccessorValues(json, bin, prim.attributes.POSITION).data;
      const vertCount = posData.length / 3;
      const normData =
        prim.attributes.NORMAL !== undefined
          ? readAccessorValues(json, bin, prim.attributes.NORMAL).data
          : null;
      const uvData =
        prim.attributes.TEXCOORD_0 !== undefined
          ? readAccessorValues(json, bin, prim.attributes.TEXCOORD_0).data
          : null;

      let indices;
      if (prim.indices !== undefined) {
        indices = readAccessorValues(json, bin, prim.indices).data;
      } else {
        indices = new Uint32Array(vertCount);
        for (let i = 0; i < vertCount; i++) indices[i] = i;
      }

      const srcMat = prim.material !== undefined ? json.materials?.[prim.material] : null;
      let png = null;
      const texInfo = srcMat?.pbrMetallicRoughness?.baseColorTexture;
      if (texInfo !== undefined && json.textures?.[texInfo.index]) {
        const imgIdx = json.textures[texInfo.index].source;
        if (imgIdx !== undefined && images.has(imgIdx)) {
          png = images.get(imgIdx);
        }
      }

      const sharedAttrs = {
        POSITION: packer.addFloatAccessor(posData, 'VEC3', true),
      };
      if (normData) {
        sharedAttrs.NORMAL = packer.addFloatAccessor(normData, 'VEC3', false);
      }
      if (uvData) {
        sharedAttrs.TEXCOORD_0 = packer.addFloatAccessor(uvData, 'VEC2', false);
      }

      const buckets = new Map();
      const triCount = Math.floor(indices.length / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = indices[t * 3];
        const i1 = indices[t * 3 + 1];
        const i2 = indices[t * 3 + 2];

        let matIdx;
        if (png && uvData) {
          const u = (uvData[i0 * 2] + uvData[i1 * 2] + uvData[i2 * 2]) / 3;
          const v = (uvData[i0 * 2 + 1] + uvData[i1 * 2 + 1] + uvData[i2 * 2 + 1]) / 3;
          const [r, g, b] = png.sample(u, v);
          matIdx = classifyColor(r, g, b, meshName, srcMat?.name, wreckMode);
        } else {
          matIdx = classifyNamedMaterial(srcMat, meshName, wreckMode);
        }

        let list = buckets.get(matIdx);
        if (!list) {
          list = [];
          buckets.set(matIdx, list);
        }
        list.push(i0, i1, i2);
      }

      const sortedMatIndices = [...buckets.keys()].sort((a, b) => a - b);
      for (const matIdx of sortedMatIndices) {
        const idxList = buckets.get(matIdx);
        if (!idxList || idxList.length === 0) continue;
        usedMatIndices.add(matIdx);
        outPrimitives.push({
          attributes: { ...sharedAttrs },
          indices: packer.addIndexAccessor(idxList),
          material: matIdx,
        });
      }
    }

    const outMesh = { primitives: outPrimitives };
    if (mesh.name) outMesh.name = mesh.name;
    outMeshes.push(outMesh);
  }

  const binBuf = packer.finalizeBuffer();

  const outNodes = (json.nodes || []).map((n) => {
    const clean = {};
    if (n.name !== undefined) clean.name = n.name;
    if (n.mesh !== undefined) clean.mesh = n.mesh;
    if (n.children !== undefined) clean.children = n.children;
    if (n.translation !== undefined) clean.translation = n.translation;
    if (n.rotation !== undefined) clean.rotation = n.rotation;
    if (n.scale !== undefined) clean.scale = n.scale;
    if (n.matrix !== undefined) clean.matrix = n.matrix;
    return clean;
  });

  const outJson = {
    asset: {
      version: '2.0',
      generator: 'neon-extract-kenney-cc0-prep',
    },
    scene: json.scene ?? 0,
    scenes: json.scenes ?? [{ nodes: [0] }],
    nodes: outNodes,
    materials: NOIR_MATERIALS,
    meshes: outMeshes,
    accessors: packer.accessors,
    bufferViews: packer.bufferViews,
    buffers: [{ byteLength: binBuf.byteLength }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(outJson), 'utf8');
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;

  const totalLength = 12 + 8 + jsonChunk.byteLength + 8 + binBuf.byteLength;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.byteLength, 0);
  jsonHeader.writeUInt32LE(CHUNK_JSON, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.byteLength, 0);
  binHeader.writeUInt32LE(CHUNK_BIN, 4);

  const glb = Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binBuf]);
  fs.writeFileSync(outPath, glb);

  return {
    bytes: glb.byteLength,
    materials: [...usedMatIndices].sort((a, b) => a - b).map((i) => NOIR_MATERIALS[i].name),
  };
}

function verifyGlbFile(filePath, requireNoirNames = false) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`${filePath}: too small`);
  if (buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error(`${filePath}: invalid glTF magic`);
  if (buf.readUInt32LE(4) !== 2) throw new Error(`${filePath}: unsupported glTF version`);
  if (buf.readUInt32LE(8) !== buf.length) throw new Error(`${filePath}: length mismatch`);

  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== CHUNK_JSON) throw new Error(`${filePath}: first chunk is not JSON`);

  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  for (const b of json.buffers || []) {
    if (b.uri) throw new Error(`${filePath}: external buffer URI found (${b.uri})`);
  }
  for (const img of json.images || []) {
    if (img.uri) throw new Error(`${filePath}: external image URI found (${img.uri})`);
  }
  if (requireNoirNames) {
    if (json.images?.length || json.textures?.length || json.samplers?.length) {
      throw new Error(`${filePath}: still contains images/textures/samplers`);
    }
    for (const mat of json.materials || []) {
      if (!mat.name || !mat.name.startsWith('noir_')) {
        throw new Error(`${filePath}: non-noir material "${mat.name}"`);
      }
    }
    for (const mesh of json.meshes || []) {
      for (const prim of mesh.primitives || []) {
        if (prim.attributes?.COLOR_0 !== undefined) {
          throw new Error(`${filePath}: COLOR_0 attribute was not stripped`);
        }
      }
    }
  }
  return { bytes: buf.length, meshes: (json.meshes || []).length };
}

function main() {
  const args = process.argv.slice(2);
  const verifyOnly = args.includes('--verify-only');
  const srcFlagIdx = args.indexOf('--source-dir');
  const sourceDir = srcFlagIdx !== -1 && args[srcFlagIdx + 1] ? args[srcFlagIdx + 1] : DEFAULT_SOURCE_DIR;

  fs.mkdirSync(OUT_DIR, { recursive: true });

  if (!verifyOnly) {
    console.log(`Normalizing ${PHASE5_ASSET_RECIPES.length} CC0 Kenney.nl models into ${OUT_DIR}...`);
    for (const recipe of PHASE5_ASSET_RECIPES) {
      const srcPath = path.join(sourceDir, recipe.source);
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Missing source asset: ${srcPath}`);
      }
      const outPath = path.join(OUT_DIR, `${recipe.id}.glb`);
      const res = normalizeGlb(srcPath, outPath, { wreckMode: Boolean(recipe.wreckMode) });
      verifyGlbFile(outPath, true);
      console.log(
        `  [OK] ${recipe.id.padEnd(18)} ${String(res.bytes).padStart(7)} B | mats: ${res.materials.join(', ')}`
      );
    }
  }

  const allGlbs = fs
    .readdirSync(OUT_DIR)
    .filter((f) => f.endsWith('.glb'))
    .sort();
  let totalBytes = 0;
  const newIds = new Set(PHASE5_ASSET_RECIPES.map((r) => `${r.id}.glb`));
  for (const file of allGlbs) {
    const full = path.join(OUT_DIR, file);
    const info = verifyGlbFile(full, newIds.has(file));
    totalBytes += info.bytes;
  }
  console.log(
    `\nVerified ${allGlbs.length} total GLB models: ${totalBytes.toLocaleString()} bytes (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`
  );
  if (totalBytes >= 8_912_896) {
    throw new Error(`Asset payload ${totalBytes} exceeds 8.5 MB (8,912,896 B) target!`);
  }
}

main();
