import * as THREE from 'three';

export interface SharedShaderUniforms {
  uFovMaskTex: { value: THREE.Texture };
  uFovCenter: { value: THREE.Vector2 };
  uFovHalfSize: { value: number };
  uCameraPos: { value: THREE.Vector3 };
  uPlayerPos: { value: THREE.Vector3 };
}

export function createSharedShaderUniforms(fovMaskTex: THREE.Texture): SharedShaderUniforms {
  return {
    uFovMaskTex: { value: fovMaskTex },
    uFovCenter: { value: new THREE.Vector2(0, 0) },
    uFovHalfSize: { value: 38.0 },
    uCameraPos: { value: new THREE.Vector3(0, 20.5, 14) },
    uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
  };
}

export interface CyberpunkMaterialOptions {
  color: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  map?: THREE.Texture;
  cutaway?: boolean;
  useInstanceCutaway?: boolean;
  fovDimFactor?: number;
  sharedUniforms: SharedShaderUniforms;
}

const BAYER_GLSL = `
float bayer4x4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int idx = y * 4 + x;
  float cell = 0.0;
  if (idx == 0) cell = 0.0;
  else if (idx == 1) cell = 8.0;
  else if (idx == 2) cell = 2.0;
  else if (idx == 3) cell = 10.0;
  else if (idx == 4) cell = 12.0;
  else if (idx == 5) cell = 4.0;
  else if (idx == 6) cell = 14.0;
  else if (idx == 7) cell = 6.0;
  else if (idx == 8) cell = 3.0;
  else if (idx == 9) cell = 11.0;
  else if (idx == 10) cell = 1.0;
  else if (idx == 11) cell = 9.0;
  else if (idx == 12) cell = 15.0;
  else if (idx == 13) cell = 7.0;
  else if (idx == 14) cell = 13.0;
  else cell = 5.0;
  return (cell + 0.5) / 16.0;
}
`;

function buildCutawayFragmentGlsl(useInstanceCutaway: boolean): string {
  if (useInstanceCutaway) {
    return `
    if (vCutFactor > 0.005 && vNeWorldPos.y > 1.1) {
      float heightMask = smoothstep(1.1, 1.8, vNeWorldPos.y);
      float keepAlpha = 1.0 - clamp(vCutFactor, 0.0, 1.0) * heightMask;
      if (keepAlpha < 0.99 && keepAlpha < bayer4x4(gl_FragCoord.xy)) {
        discard;
      }
    }
    `;
  }

  // Outer perimeter containment walls: soft dither only when strictly between camera and player
  return `
  if (vNeWorldPos.y > 1.1) {
    vec3 camToPlayer = uPlayerPos - uCameraPos;
    float segLenSq = max(dot(camToPlayer, camToPlayer), 0.001);
    float tProj = dot(vNeWorldPos - uCameraPos, camToPlayer) / segLenSq;
    if (tProj > 0.05 && tProj < 0.78) {
      vec3 closest = uCameraPos + camToPlayer * tProj;
      float distToRay = length(vNeWorldPos - closest);
      if (distToRay < 4.5) {
        float heightMask = smoothstep(1.1, 1.8, vNeWorldPos.y);
        float keepAlpha = mix(1.0, smoothstep(1.5, 4.5, distToRay), heightMask);
        if (keepAlpha < 0.99 && keepAlpha < bayer4x4(gl_FragCoord.xy)) {
          discard;
        }
      }
    }
  }
  `;
}

function patchVertexForCutaway(vertexShader: string, useInstanceCutaway: boolean): string {
  return vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vNeWorldPos;
      ${useInstanceCutaway ? 'attribute float aCutFactor;\nvarying float vCutFactor;' : ''}`
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 neWorldPos = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        neWorldPos = instanceMatrix * neWorldPos;
      #endif
      neWorldPos = modelMatrix * neWorldPos;
      vNeWorldPos = neWorldPos.xyz;
      ${useInstanceCutaway ? 'vCutFactor = aCutFactor;' : ''}`
    );
}

/**
 * Patches MeshStandardMaterial with:
 * 1. World-space FOV mask sampling (dims & desaturates outside CPU visibility polygon)
 * 2. Calm, matte per-building Bayer 4x4 dither cutaway (no side-wall punch or bright scanlines)
 */
export function createCyberpunkWorldMaterial(
  opts: CyberpunkMaterialOptions
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color,
    roughness: opts.roughness ?? 0.78,
    metalness: opts.metalness ?? 0.25,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1.0,
    map: opts.map ?? null,
  });

  const enableCutaway = opts.cutaway ?? false;
  const useInstanceCutaway = enableCutaway && (opts.useInstanceCutaway ?? false);
  const dimFactor = opts.fovDimFactor ?? 0.34;
  const u = opts.sharedUniforms;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFovMaskTex = u.uFovMaskTex;
    shader.uniforms.uFovCenter = u.uFovCenter;
    shader.uniforms.uFovHalfSize = u.uFovHalfSize;
    shader.uniforms.uCameraPos = u.uCameraPos;
    shader.uniforms.uPlayerPos = u.uPlayerPos;
    shader.uniforms.uDimFactor = { value: dimFactor };

    shader.vertexShader = patchVertexForCutaway(shader.vertexShader, useInstanceCutaway);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNeWorldPos;
        ${useInstanceCutaway ? 'varying float vCutFactor;' : ''}
        uniform sampler2D uFovMaskTex;
        uniform vec2 uFovCenter;
        uniform float uFovHalfSize;
        uniform vec3 uCameraPos;
        uniform vec3 uPlayerPos;
        uniform float uDimFactor;
        ${BAYER_GLSL}`
      )
      .replace(
        '#include <dithering_fragment>',
        `
        ${enableCutaway ? buildCutawayFragmentGlsl(useInstanceCutaway) : ''}

        // World-Space FOV Mask Sampling
        vec2 fovUv = (vNeWorldPos.xz - uFovCenter) / (2.0 * uFovHalfSize) + 0.5;
        float fovVis = 0.0;
        if (fovUv.x >= 0.0 && fovUv.x <= 1.0 && fovUv.y >= 0.0 && fovUv.y <= 1.0) {
          fovVis = texture2D(uFovMaskTex, vec2(fovUv.x, 1.0 - fovUv.y)).r;
        }
        float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 desat = mix(vec3(luma), gl_FragColor.rgb, 0.32);
        vec3 outsideColor = desat * uDimFactor;
        gl_FragColor.rgb = mix(outsideColor, gl_FragColor.rgb, fovVis);

        #include <dithering_fragment>`
      );
  };

  mat.customProgramCacheKey = () =>
    `ne-world-bayer-${enableCutaway ? 'cut' : 'nocut'}-${useInstanceCutaway ? 'inst' : 'noinst'}-${dimFactor}`;
  return mat;
}

/**
 * Unlit neon trim material participating in calm per-building Bayer dither cutaway.
 */
export function createCutawayTrimMaterial(
  color: number,
  sharedUniforms: SharedShaderUniforms
): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCameraPos = sharedUniforms.uCameraPos;
    shader.uniforms.uPlayerPos = sharedUniforms.uPlayerPos;

    shader.vertexShader = patchVertexForCutaway(shader.vertexShader, true);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNeWorldPos;
        varying float vCutFactor;
        uniform vec3 uCameraPos;
        uniform vec3 uPlayerPos;
        ${BAYER_GLSL}`
      )
      .replace(
        '#include <dithering_fragment>',
        `
        ${buildCutawayFragmentGlsl(true)}
        #include <dithering_fragment>`
      );
  };

  mat.customProgramCacheKey = () => `ne-trim-bayer-${color}`;
  return mat;
}

export function createSilhouetteMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0x00f0ff,
    transparent: true,
    opacity: 0.45,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    wireframe: false,
  });
}
