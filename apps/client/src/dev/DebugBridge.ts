import type { MapDefinition } from '@neon-extract/shared';
import type { DevRegenerateOptions } from './DevTools.js';

export interface NeonDebugCameraOptions {
  x?: number;
  z?: number;
  height?: number;
  yawDeg?: number;
  freeCam?: boolean;
}

export interface NeonDebugErrorEntry {
  timeMs: number;
  kind: 'error' | 'unhandledrejection' | 'console.error';
  message: string;
}

export interface NeonDebugTelemetry {
  mode: string;
  fps: number;
  tick: number | null;
  map: {
    id: string;
    seed: string | null;
    corpTheme: string | null;
    skeletonStyle: string | null;
    bulkheadEdge: string | null;
    blocks: number;
    enterables: number;
    doors: number;
    transits: number;
    lootSpawns: number;
  };
  player: { x: number; z: number; floor: number; elevationY: number } | null;
  camera: { x: number; z: number; y: number; yawDeg: number; freeCam: boolean; devZoom: number };
  flags: { localWalk: boolean; fullBright: boolean; hudVisible: boolean; minimapVisible: boolean };
  render: {
    drawCalls: number;
    triangles: number;
    lines: number;
    points: number;
    geometries: number;
    textures: number;
  };
  errors: NeonDebugErrorEntry[];
}

export interface NeonDebugLandmarks {
  enterableBuildings: Array<{
    id: string;
    role: string;
    x: number;
    z: number;
    width: number;
    depth: number;
    floors: Array<{
      floor: number;
      variant?: string;
      elevationY: number;
      rooms: Array<{ id: string; kind: string; x: number; z: number }>;
    }>;
    transits: Array<{ id: string; kind: string; x: number; z: number; floors: number[] }>;
  }>;
  walkableSkybridges: Array<{
    id: string;
    floor: number;
    elevationY: number;
    x: number;
    z: number;
    fromBuildingId: string;
    toBuildingId: string;
  }>;
  zones: Array<{ id: string; type: string; x: number; z: number; floor: number }>;
  objectiveAnchors: Array<{ id: string; kind: string; x: number; z: number; floor: number }>;
  utilities: Array<{ id: string; kind: string; x: number; z: number; pitRadius: number; depthY: number }>;
  plazas: Array<{ id: string; x: number; z: number; radius: number }>;
  evacCheckpoint: { id: string; x: number; z: number; edge: string } | null;
  showcaseLabels: Array<{ text: string; assetId?: string; x: number; y: number; z: number }>;
}

export interface NeonDebugBridge {
  version: number;
  help(): string[];
  getTelemetry(): NeonDebugTelemetry;
  clearErrors(): void;
  listLandmarks(): NeonDebugLandmarks;
  setMap(opts: DevRegenerateOptions): Promise<NeonDebugTelemetry>;
  setCamera(opts: NeonDebugCameraOptions): NeonDebugTelemetry;
  teleport(x: number, z: number, floor?: number): Promise<NeonDebugTelemetry>;
  setLocalWalk(enabled: boolean): Promise<NeonDebugTelemetry>;
  setFullBright(enabled: boolean): NeonDebugTelemetry;
  setShowcase(enabled: boolean): Promise<NeonDebugTelemetry>;
  setHudVisible(visible: boolean): NeonDebugTelemetry;
  setMinimapVisible(visible: boolean): NeonDebugTelemetry;
  toggleDoorNearPlayer(): boolean;
  setAllDoorsOpen(open: boolean): number;
  waitFrames(count?: number): Promise<NeonDebugTelemetry>;
}

export interface DebugBridgeHost {
  getActiveMap(): MapDefinition;
  getShowcaseLabels(): Array<{ text: string; assetId?: string; x: number; y: number; z: number }>;
  getTelemetryBase(): Omit<NeonDebugTelemetry, 'errors'>;
  regenerateMap(opts: DevRegenerateOptions): Promise<void>;
  setCamera(opts: NeonDebugCameraOptions): void;
  teleport(x: number, z: number, floor?: number): Promise<void>;
  setLocalWalk(enabled: boolean): Promise<void>;
  setFullBright(enabled: boolean): void;
  setShowcase(enabled: boolean): Promise<void>;
  setHudVisible(visible: boolean): void;
  setMinimapVisible(visible: boolean): void;
  toggleDoorNearPlayer(): boolean;
  setAllDoorsOpen(open: boolean): number;
}

declare global {
  interface Window {
    __neonDebug?: NeonDebugBridge;
  }
}

const MAX_CAPTURED_ERRORS = 50;

function formatErrorArg(arg: unknown): string {
  if (arg instanceof Error) return arg.stack ?? arg.message;
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

/**
 * Installs a dev-only `window.__neonDebug` bridge (gated to `?dev=1` / Vite DEV)
 * so automated browser agents and QA scripts can inspect telemetry, jump to landmarks,
 * switch floors/cameras/seeds, and verify rendering with zero fragile DOM clicking.
 */
export function installNeonDebugBridge(host: DebugBridgeHost): () => void {
  const errors: NeonDebugErrorEntry[] = [];
  const pushError = (kind: NeonDebugErrorEntry['kind'], message: string): void => {
    errors.push({ timeMs: Math.round(performance.now()), kind, message });
    if (errors.length > MAX_CAPTURED_ERRORS) errors.shift();
  };

  const onWindowError = (ev: ErrorEvent): void => {
    pushError('error', ev.message || formatErrorArg(ev.error));
  };
  const onRejection = (ev: PromiseRejectionEvent): void => {
    pushError('unhandledrejection', formatErrorArg(ev.reason));
  };
  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]): void => {
    pushError('console.error', args.map(formatErrorArg).join(' '));
    origConsoleError(...args);
  };

  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onRejection);

  const waitFrames = (count = 2): Promise<NeonDebugTelemetry> =>
    new Promise((resolve) => {
      let rem = Math.max(1, Math.min(60, Math.round(count)));
      const step = (): void => {
        rem--;
        if (rem <= 0) resolve(bridge.getTelemetry());
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

  const bridge: NeonDebugBridge = {
    version: 1,
    help: () => [
      'getTelemetry() -> FPS, drawCalls, triangles, player, camera, map metadata, captured errors',
      'listLandmarks() -> coords for enterable buildings/floors/rooms, transits, walkableSkybridges, zones, utilities, plazas',
      'setMap({ seed, corpTheme, skeletonStyle, hasBulkhead, hasRail, forceLocal }) -> regenerate & swap map',
      'setCamera({ x, z, height, yawDeg, freeCam }) -> position free-cam or rotate yaw',
      'teleport(x, z, floor?) -> enter local walk if needed and move player to (x, z, floor)',
      'setLocalWalk(bool), setFullBright(bool), setShowcase(bool), setHudVisible(bool), setMinimapVisible(bool)',
      'toggleDoorNearPlayer(), setAllDoorsOpen(bool), waitFrames(n=2), clearErrors()',
    ],
    getTelemetry: () => ({
      ...host.getTelemetryBase(),
      errors: [...errors],
    }),
    clearErrors: () => {
      errors.length = 0;
    },
    listLandmarks: () => {
      const map = host.getActiveMap();
      const layout = map.layout;
      return {
        enterableBuildings: (map.enterableBuildings ?? []).map((eb) => ({
          id: eb.id,
          role: eb.role,
          x: eb.x,
          z: eb.z,
          width: eb.width,
          depth: eb.depth,
          floors: eb.floors.map((fl) => ({
            floor: fl.floor,
            ...(fl.variant ? { variant: fl.variant } : {}),
            elevationY: fl.elevationY,
            rooms: fl.rooms.map((rm) => ({ id: rm.id, kind: rm.kind, x: rm.x, z: rm.z })),
          })),
          transits: (eb.transits ?? []).map((tr) => ({
            id: tr.id,
            kind: tr.kind,
            x: tr.x,
            z: tr.z,
            floors: [...tr.floors],
          })),
        })),
        walkableSkybridges: (layout?.skybridges ?? [])
          .filter((sb) => sb.walkable)
          .map((sb) => ({
            id: sb.id,
            floor: sb.floor ?? 0,
            elevationY: sb.elevationY,
            x: sb.x,
            z: sb.z,
            fromBuildingId: sb.fromBuildingId,
            toBuildingId: sb.toBuildingId,
          })),
        zones: map.zones.map((z) => ({
          id: z.id,
          type: z.type,
          x: z.x,
          z: z.z,
          floor: z.floor ?? 0,
        })),
        objectiveAnchors: (layout?.objectiveAnchors ?? []).map((a) => ({
          id: a.id,
          kind: a.kind,
          x: a.x,
          z: a.z,
          floor: a.floor ?? 0,
        })),
        utilities: (layout?.cityUtilities ?? []).map((u) => ({
          id: u.id,
          kind: u.kind,
          x: u.x,
          z: u.z,
          pitRadius: u.pitRadius,
          depthY: u.depthY,
        })),
        plazas: (layout?.plazas ?? []).map((p) => ({
          id: p.id,
          x: p.x,
          z: p.z,
          radius: p.radius,
        })),
        evacCheckpoint: layout?.evacCheckpoint
          ? {
              id: layout.evacCheckpoint.id,
              x: layout.evacCheckpoint.x,
              z: layout.evacCheckpoint.z,
              edge: layout.evacCheckpoint.edge,
            }
          : null,
        showcaseLabels: host.getShowcaseLabels(),
      };
    },
    setMap: async (opts) => {
      await host.regenerateMap(opts);
      return waitFrames(2);
    },
    setCamera: (opts) => {
      host.setCamera(opts);
      return bridge.getTelemetry();
    },
    teleport: async (x, z, floor) => {
      await host.teleport(x, z, floor);
      return waitFrames(2);
    },
    setLocalWalk: async (enabled) => {
      await host.setLocalWalk(enabled);
      return waitFrames(2);
    },
    setFullBright: (enabled) => {
      host.setFullBright(enabled);
      return bridge.getTelemetry();
    },
    setShowcase: async (enabled) => {
      await host.setShowcase(enabled);
      return waitFrames(2);
    },
    setHudVisible: (visible) => {
      host.setHudVisible(visible);
      return bridge.getTelemetry();
    },
    setMinimapVisible: (visible) => {
      host.setMinimapVisible(visible);
      return bridge.getTelemetry();
    },
    toggleDoorNearPlayer: () => host.toggleDoorNearPlayer(),
    setAllDoorsOpen: (open) => host.setAllDoorsOpen(open),
    waitFrames,
  };

  window.__neonDebug = bridge;

  const telemetrySyncTimer = window.setInterval(() => {
    const t = bridge.getTelemetry();
    document.body.dataset.neonTelemetry = JSON.stringify(t);
  }, 400);

  return () => {
    window.clearInterval(telemetrySyncTimer);
    delete document.body.dataset.neonTelemetry;
    window.removeEventListener('error', onWindowError);
    window.removeEventListener('unhandledrejection', onRejection);
    console.error = origConsoleError;
    if (window.__neonDebug === bridge) {
      delete window.__neonDebug;
    }
  };
}
