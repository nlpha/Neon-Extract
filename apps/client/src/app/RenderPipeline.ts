import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CameraController } from '../engine/CameraController.js';
import { NoirGradeShader } from '../engine/Shaders.js';

export const LOFI_RENDER_SCALE = 0.65;

const SHADOW_FRUSTUM_HALF = 32;
const SHADOW_MAP_SIZE = 2048;
const SHADOW_TEXEL_SIZE = (SHADOW_FRUSTUM_HALF * 2) / SHADOW_MAP_SIZE;
const LIGHT_OFFSET = new THREE.Vector3(104, 176, 80);

export function computeLoFiSize(w: number, h: number): { loW: number; loH: number } {
  return {
    loW: Math.max(1, Math.round(w * LOFI_RENDER_SCALE)),
    loH: Math.max(1, Math.round(h * LOFI_RENDER_SCALE)),
  };
}

export function enforceNearestComposerTargets(composer: EffectComposer): void {
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
    rt.texture.minFilter = THREE.NearestFilter;
    rt.texture.magFilter = THREE.NearestFilter;
    rt.texture.generateMipmaps = false;
    rt.texture.needsUpdate = true;
  }
}

export class RenderPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camCtrl: CameraController;
  public readonly composer: EffectComposer;
  public readonly bloomPass: UnrealBloomPass;
  public readonly lastSceneRenderStats = { calls: 0, triangles: 0, lines: 0, points: 0 };

  private readonly dirLight: THREE.DirectionalLight;
  private readonly lightDir: THREE.Vector3;
  private readonly lightRight: THREE.Vector3;
  private readonly lightUp: THREE.Vector3;
  private readonly shadowFocusVec = new THREE.Vector3();
  private readonly snappedTarget = new THREE.Vector3();

  constructor(appEl: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    appEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x141a22);
    this.scene.fog = new THREE.Fog(0x141a22, 34, 90);

    const hemiLight = new THREE.HemisphereLight(0xa8bbd0, 0x222b36, 1.25);
    this.dirLight = new THREE.DirectionalLight(0xe4edf7, 2.35);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.dirLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.near = 12;
    this.dirLight.shadow.camera.far = 340;
    this.dirLight.shadow.bias = -0.0008;
    this.dirLight.shadow.normalBias = 0.04;
    this.dirLight.shadow.radius = 2;

    const fillLight = new THREE.DirectionalLight(0x637890, 0.72);
    fillLight.position.set(-24, 18, -22);
    this.scene.add(hemiLight, this.dirLight, this.dirLight.target, fillLight);

    this.lightDir = LIGHT_OFFSET.clone().normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    this.lightRight = new THREE.Vector3().crossVectors(worldUp, this.lightDir).normalize();
    this.lightUp = new THREE.Vector3().crossVectors(this.lightDir, this.lightRight).normalize();
    this.updateShadowFocus(0, 0);

    this.camCtrl = new CameraController(window.innerWidth / window.innerHeight);

    const { loW: initLoW, loH: initLoH } = computeLoFiSize(window.innerWidth, window.innerHeight);
    const loFiTarget = new THREE.WebGLRenderTarget(initLoW, initLoH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });

    this.composer = new EffectComposer(this.renderer, loFiTarget);
    this.composer.setPixelRatio(1);
    const renderPass = new RenderPass(this.scene, this.camCtrl.camera);
    const origSceneRender = renderPass.render.bind(renderPass);
    renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      origSceneRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      const r = renderer.info.render;
      this.lastSceneRenderStats.calls = r.calls;
      this.lastSceneRenderStats.triangles = r.triangles;
      this.lastSceneRenderStats.lines = r.lines;
      this.lastSceneRenderStats.points = r.points;
    };
    this.composer.addPass(renderPass);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initLoW, initLoH),
      0.28,
      0.22,
      0.9
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new ShaderPass(NoirGradeShader));
    this.composer.addPass(new OutputPass());
    this.composer.setSize(initLoW, initLoH);
    enforceNearestComposerTargets(this.composer);
  }

  public updateShadowFocus = (focusX: number, focusZ: number, focusY = 0): void => {
    this.shadowFocusVec.set(focusX, focusY, focusZ);
    const rightCoord = Math.round(this.shadowFocusVec.dot(this.lightRight) / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const upCoord = Math.round(this.shadowFocusVec.dot(this.lightUp) / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const depthCoord = this.shadowFocusVec.dot(this.lightDir);

    this.snappedTarget
      .set(0, 0, 0)
      .addScaledVector(this.lightRight, rightCoord)
      .addScaledVector(this.lightUp, upCoord)
      .addScaledVector(this.lightDir, depthCoord);

    this.dirLight.target.position.copy(this.snappedTarget);
    this.dirLight.position.copy(this.snappedTarget).add(LIGHT_OFFSET);
    this.dirLight.target.updateMatrixWorld();
  };

  public resize = (w = window.innerWidth, h = window.innerHeight): void => {
    const { loW, loH } = computeLoFiSize(w, h);
    this.camCtrl.resize(w / h);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(1);
    this.composer.setSize(loW, loH);
    this.bloomPass.setSize(loW, loH);
    enforceNearestComposerTargets(this.composer);
  };

  public bindResize(): void {
    window.addEventListener('resize', () => {
      this.resize(window.innerWidth, window.innerHeight);
    });
  }

  public render = (): void => {
    this.composer.render();
  };
}
