import * as THREE from 'three';

export interface SharedShaderUniforms {
  uFovMaskTex: { value: THREE.Texture };
  uFovCenter: { value: THREE.Vector2 };
  uFovHalfSize: { value: number };
  uCameraPos: { value: THREE.Vector3 };
  uPlayerPos: { value: THREE.Vector3 };
  uShadowTint: { value: THREE.Color };
}

export function createSharedShaderUniforms(fovMaskTex: THREE.Texture): SharedShaderUniforms {
  return {
    uFovMaskTex: { value: fovMaskTex },
    uFovCenter: { value: new THREE.Vector2(0, 0) },
    uFovHalfSize: { value: 38.0 },
    uCameraPos: { value: new THREE.Vector3(0, 20.5, 14) },
    uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
    uShadowTint: { value: new THREE.Color(0x141a22) },
  };
}

export interface CyberpunkMaterialOptions {
  color: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  map?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  roughnessMap?: THREE.Texture;
  topSideContrast?: boolean;
  groundVariation?: boolean;
  contactAO?: boolean;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  side?: THREE.Side;
  shadowSide?: THREE.Side;
  fovDimFactor?: number;
  sharedUniforms: SharedShaderUniforms;
}

export type NoirWorldMaterialOptions = CyberpunkMaterialOptions;

const GROUND_NOISE_GLSL = `
float neHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float neValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = neHash21(i);
  float b = neHash21(i + vec2(1.0, 0.0));
  float c = neHash21(i + vec2(0.0, 1.0));
  float d = neHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;

const FOV_SAMPLING_GLSL = `
// Clean Solid Noir World-Space FOV Mask Sampling (uFovHalfSize <= 0 => map-wide full-bright)
float fovVis = 0.0;
if (uFovHalfSize <= 0.0) {
  fovVis = 1.0;
} else {
  vec2 fovUv = (fovSampleXZ - uFovCenter) / (2.0 * uFovHalfSize) + 0.5;
  if (fovUv.x >= 0.0 && fovUv.x <= 1.0 && fovUv.y >= 0.0 && fovUv.y <= 1.0) {
    float edgeDist = max(abs(fovUv.x - 0.5), abs(fovUv.y - 0.5)) * 2.0;
    float edgeFade = 1.0 - smoothstep(0.90, 1.0, edgeDist);
    fovVis = texture2D(uFovMaskTex, vec2(fovUv.x, 1.0 - fovUv.y)).r * edgeFade;
    if (uPlayerPos.y > 1.5) {
      fovVis *= smoothstep(uPlayerPos.y - 2.4, uPlayerPos.y - 0.35, vNeWorldPos.y);
    }
  }
}
float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
vec3 coolDesat = mix(vec3(luma), gl_FragColor.rgb, 0.55) * vec3(0.86, 0.93, 1.04);
vec3 outsideColor = max(uShadowTint * 0.85, coolDesat * uDimFactor + uShadowTint * 0.45);
gl_FragColor.rgb = mix(outsideColor, gl_FragColor.rgb, fovVis);
`;

function patchVertexWorldData(vertexShader: string): string {
  return vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vNeWorldPos;
      varying vec3 vNeWorldNormal;`
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 neWorldPos = vec4(transformed, 1.0);
      vec3 neWorldNormal = objectNormal;
      #ifdef USE_INSTANCING
        neWorldPos = instanceMatrix * neWorldPos;
        neWorldNormal = mat3(instanceMatrix) * neWorldNormal;
      #endif
      neWorldPos = modelMatrix * neWorldPos;
      neWorldNormal = normalize(mat3(modelMatrix) * neWorldNormal);
      vNeWorldPos = neWorldPos.xyz;
      vNeWorldNormal = neWorldNormal;`
    );
}

/**
 * Patches MeshStandardMaterial with:
 * 1. Clean solid dark-slate FOV shadow mask outside the CPU visibility polygon (zero Bayer/dots)
 * 2. Optional world-space slab/grime ground variation & vertical contact AO
 * 3. Optional top-vs-vertical concrete contrast (#5a6676 top / #424d5c vertical)
 * 4. Optional matte translucency for occluded whole-building ghost fades
 */
export function createCyberpunkWorldMaterial(
  opts: CyberpunkMaterialOptions
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color,
    roughness: opts.roughness ?? 0.88,
    metalness: opts.metalness ?? 0.12,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1.0,
    map: opts.map ?? null,
    bumpMap: opts.bumpMap ?? null,
    bumpScale: opts.bumpScale ?? 0.035,
    roughnessMap: opts.roughnessMap ?? null,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    depthWrite: opts.depthWrite ?? true,
    side: opts.side ?? THREE.FrontSide,
  });

  if (opts.shadowSide !== undefined) {
    mat.shadowSide = opts.shadowSide;
  }

  const topSideContrast = opts.topSideContrast ?? false;
  const groundVariation = opts.groundVariation ?? false;
  const contactAO = opts.contactAO ?? false;
  const dimFactor = opts.fovDimFactor ?? 0.36;
  const u = opts.sharedUniforms;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFovMaskTex = u.uFovMaskTex;
    shader.uniforms.uFovCenter = u.uFovCenter;
    shader.uniforms.uFovHalfSize = u.uFovHalfSize;
    shader.uniforms.uPlayerPos = u.uPlayerPos;
    shader.uniforms.uShadowTint = u.uShadowTint;
    shader.uniforms.uDimFactor = { value: dimFactor };

    shader.vertexShader = patchVertexWorldData(shader.vertexShader);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNeWorldPos;
        varying vec3 vNeWorldNormal;
        uniform sampler2D uFovMaskTex;
        uniform vec2 uFovCenter;
        uniform float uFovHalfSize;
        uniform vec3 uPlayerPos;
        uniform vec3 uShadowTint;
        uniform float uDimFactor;
        ${groundVariation ? GROUND_NOISE_GLSL : ''}`
      )
      .replace(
        '#include <dithering_fragment>',
        `
        ${
          groundVariation
            ? `
        float macroGrime = neValueNoise(vNeWorldPos.xz / 18.0) * 0.62 + neValueNoise(vNeWorldPos.xz / 7.0 + 17.3) * 0.38;
        float grimeShade = mix(0.86, 1.08, macroGrime);
        vec3 dustTint = mix(vec3(0.95, 0.97, 1.02), vec3(1.03, 1.00, 0.96), macroGrime);
        gl_FragColor.rgb *= grimeShade * dustTint;
        `
            : ''
        }

        ${
          topSideContrast
            ? `
        float isVertical = 1.0 - smoothstep(0.45, 0.65, abs(normalize(vNeWorldNormal).y));
        gl_FragColor.rgb *= mix(1.0, 0.56, isVertical);
        `
            : ''
        }

        ${
          contactAO
            ? `
        float neRelAoY = vNeWorldPos.y >= uPlayerPos.y - 0.15 ? (vNeWorldPos.y - uPlayerPos.y) : vNeWorldPos.y;
        float ao = mix(0.68, 1.0, smoothstep(0.0, 0.8, neRelAoY));
        gl_FragColor.rgb *= ao;
        `
            : ''
        }

        vec2 fovSampleXZ = vNeWorldPos.xz;
        vec2 toPlayerXZ = uPlayerPos.xz - vNeWorldPos.xz;
        float toPlayerLen = length(toPlayerXZ);
        float horNormLen = length(vNeWorldNormal.xz);
        if (vNeWorldPos.y > uPlayerPos.y + 0.08 && toPlayerLen > 0.001 && horNormLen > 0.25) {
          vec2 toPlayerDir = toPlayerXZ / toPlayerLen;
          float facingPlayer = dot(vNeWorldNormal.xz / horNormLen, toPlayerDir);
          if (facingPlayer > 0.05) {
            fovSampleXZ += toPlayerDir * 0.30;
          }
        }

        ${FOV_SAMPLING_GLSL}

        #include <dithering_fragment>`
      );
  };

  mat.customProgramCacheKey = () =>
    `ne-noir-v8-${topSideContrast ? 'tsc' : 'notsc'}-${groundVariation ? 'gv' : 'nogv'}-${contactAO ? 'ao' : 'noao'}-${dimFactor}`;
  return mat;
}

export const createNoirWorldMaterial = createCyberpunkWorldMaterial;

/**
 * Lit transparent floor decal/pad material that sits flush on asphalt, receives
 * shadows and sodium/teal light pools, and respects the clean solid-slate FOV mask.
 */
export function createNoirDecalMaterial(
  map: THREE.Texture,
  sharedUniforms: SharedShaderUniforms,
  opts?: { opacity?: number; emissive?: number; emissiveIntensity?: number; fovDimFactor?: number }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    transparent: true,
    opacity: opts?.opacity ?? 1.0,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 1.0,
    roughness: 0.92,
    metalness: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const dimFactor = opts?.fovDimFactor ?? 0.36;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFovMaskTex = sharedUniforms.uFovMaskTex;
    shader.uniforms.uFovCenter = sharedUniforms.uFovCenter;
    shader.uniforms.uFovHalfSize = sharedUniforms.uFovHalfSize;
    shader.uniforms.uPlayerPos = sharedUniforms.uPlayerPos;
    shader.uniforms.uShadowTint = sharedUniforms.uShadowTint;
    shader.uniforms.uDimFactor = { value: dimFactor };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNeWorldPos;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 neDecalWorldPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          neDecalWorldPos = instanceMatrix * neDecalWorldPos;
        #endif
        neDecalWorldPos = modelMatrix * neDecalWorldPos;
        vNeWorldPos = neDecalWorldPos.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNeWorldPos;
        uniform sampler2D uFovMaskTex;
        uniform vec2 uFovCenter;
        uniform float uFovHalfSize;
        uniform vec3 uPlayerPos;
        uniform vec3 uShadowTint;
        uniform float uDimFactor;`
      )
      .replace(
        '#include <dithering_fragment>',
        `
        vec2 fovSampleXZ = vNeWorldPos.xz;
        ${FOV_SAMPLING_GLSL}
        #include <dithering_fragment>`
      );
  };

  mat.customProgramCacheKey = () => `ne-noir-decal-v2-${dimFactor}`;
  return mat;
}

export const NoirGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 color = texel.rgb;

      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.02, 0.35, luma);
      vec3 splitTone = color * vec3(0.91, 0.96, 1.06);
      color = mix(color, splitTone, shadowMask * 0.65);

      color *= mix(0.96, 1.05, smoothstep(0.05, 0.65, luma));

      vec2 centered = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.16, 0.68, dot(centered, centered)) * 0.34;
      color *= vig;

      gl_FragColor = vec4(color, texel.a);
    }
  `,
};

export function createSilhouetteMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0xd2dae2,
    transparent: true,
    opacity: 0.35,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    wireframe: false,
  });
}
