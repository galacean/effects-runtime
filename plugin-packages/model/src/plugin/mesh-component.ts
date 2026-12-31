import type { Engine, Geometry, HitTestCustomParams, RenderStateOverrides, Renderer, Transform } from '@galacean/effects';
import { DrawPass, effectsClass, HitTestType, math, RendererComponent, spec, VertexElementType, VFXItem, ViewMode } from '@galacean/effects';
import type { ModelItemBounding, MeshComponentData } from '../index';
import { PMorph, PSkin } from '../runtime/animation';
import { PGlobalState } from '../runtime/common';
import { PSubMesh } from '../runtime/mesh';
import { ReflectionProbeUsage } from '../runtime/reflection-probe-options';
import { getProbeCaptureStates } from '../runtime/reflection-probes';
import type { PSceneManager } from '../runtime/scene';
import { ShadowCastingMode } from '../runtime/shadow-options';
import { setupWireframe } from '../runtime/wireframe';
import { RayBoxTesting } from '../utility/hit-test-helper';
import { BoxMesh } from '../utility/ri-helper';
import type { LightmapGI } from './lightmap-gi';
import { getSceneManager } from './model-plugin';
import { supportsModelView } from './model-render-mode';

const debugOverrides: RenderStateOverrides = { blending: false };

export interface LightmapBinding {
  lightmap: LightmapGI | null,
  lightmapUvScale: math.Vector4,
  lightmapSliceIndex: number,
}

@effectsClass(spec.DataType.MeshComponent)
export class MeshComponent extends RendererComponent {
  static readonly defaultLightmapTexelSize = 0.2;

  /** World units per texel used when unwrapping this model. */
  lightmapTexelSize = MeshComponent.defaultLightmapTexelSize;
  /** Per-instance density multiplier applied when packing the lightmap. */
  lightmapTexelScale = 1;
  shadowCastingMode = ShadowCastingMode.On;
  receiveShadows = true;
  reflectionProbeUsage = ReflectionProbeUsage.BlendProbes;
  probeAnchor: Transform | null = null;
  rootBone?: VFXItem;
  defaultMorphWeights?: number[];
  sceneManager?: PSceneManager;
  skin?: PSkin;
  morph?: PMorph;
  morphWeights: number[] = [];
  readonly subMeshes: PSubMesh[] = [];
  bounding?: ModelItemBounding;
  visBoundingBox = false;
  isBuilt = false;

  private readonly lightmapBinding: LightmapBinding = {
    lightmap: null,
    lightmapUvScale: new math.Vector4(0, 0, 0, 0),
    lightmapSliceIndex: 0,
  };
  private _geometry?: Geometry;
  private _interaction?: ModelItemBounding;
  private boundingBoxMesh?: BoxMesh;
  private readonly renderWorldMatrix = new math.Matrix4();
  private readonly worldRenderBounds = new math.Box3();

  constructor (engine: Engine, data?: MeshComponentData) {
    super(engine);
    if (data) {
      this.fromData(data);
    }
  }

  getLightmapBinding (): LightmapBinding {
    return this.lightmapBinding;
  }

  get geometry (): Geometry | undefined {
    return this._geometry;
  }

  set geometry (value: Geometry | undefined) {
    this._geometry = value;
    if (this.sceneManager) {
      this.rebuildMesh();
    }
  }

  get interaction (): ModelItemBounding | undefined {
    return this._interaction;
  }

  set interaction (value: ModelItemBounding | undefined) {
    this._interaction = value;
    this.bounding = value;
  }

  override fromData (data: MeshComponentData): void {
    super.fromData(data);
    this.name = data.name ?? '';
    this.rootBone = data.rootBone ? this.findObject(data.rootBone, VFXItem) : undefined;
    this.shadowCastingMode = data.shadowCastingMode ?? ShadowCastingMode.On;
    this.receiveShadows = data.receiveShadows ?? true;
    this.reflectionProbeUsage = data.reflectionProbeUsage ?? ReflectionProbeUsage.BlendProbes;
    this.probeAnchor = data.probeAnchor ? this.findObject(data.probeAnchor, VFXItem)?.transform ?? null : null;
    this.defaultMorphWeights = data.morph?.weights;
    this.interaction = data.interaction;
    this.geometry = this.findObject<Geometry>(data.geometry);
  }

  override onAwake (): void {
    this.priority = this.item.renderOrder;
    this.item.getHitTestParams = this.getHitTestParams;
  }

  override onEnable (): void {
    this.updateRenderTransform();
    const scene = getSceneManager(this);

    if (this.sceneManager !== scene) {
      this.sceneManager = scene;
      this.rebuildMesh();
    } else if (scene) {
      super.onEnable();
    }
    scene?.addMesh(this);
  }

  override onDisable (): void {
    this.sceneManager?.removeMesh(this);
    for (const subMesh of this.subMeshes) {
      subMesh.releaseWireframe();
    }
    super.onDisable();
  }

  private rebuildMesh (): void {
    this.releaseMesh();
    this.worldRenderBounds.makeEmpty();
    const { geometry, rootBone } = this;

    if (!this.sceneManager || !geometry) {
      this.setIsRenderable(false);

      return;
    }
    const skin = geometry.getSkinProps();

    if (rootBone && skin.rootBoneName && skin.boneNames && skin.inverseBindMatrices) {
      this.skin = new PSkin();
      this.skin.create(skin, this.engine, rootBone, this.sceneManager.maxJointCount);
      if (this.item.parentId && this.item.parent) {
        this.skin.updateParentItem(this.item.parent);
      }
    }

    const morph = new PMorph();

    if (morph.create(geometry) && morph.hasMorph()) {
      if (this.defaultMorphWeights) {
        morph.initWeights(this.defaultMorphWeights);
      }
      this.morph = morph;
    }

    for (const material of this.materials) {
      const subMesh = new PSubMesh(this.engine);

      subMesh.create(geometry, material, this);
      this.subMeshes.push(subMesh);
    }
    if (!this.subMeshes.length) {
      console.warn(`No primitive inside mesh item ${this.item.name}.`);
    }
    this.setIsRenderable(this.subMeshes.length > 0);
  }

  override onUpdate (): void {
    if (!this.isBuilt && this.sceneManager) {
      for (const subMesh of this.subMeshes) {
        subMesh.build(this.sceneManager.maxLightCount, this.sceneManager.skybox);
      }
      if (PGlobalState.getInstance().visBoundingBox) {
        this.boundingBoxMesh = new BoxMesh(this.engine, this.priority);
      }
      this.isBuilt = true;
    }
    // 与变形权重同时采样，父节点的动画可能在本轮更新中稍后执行。
    this.updateRenderTransform();
    if (this.morph && this.morphWeights.length > 0) {
      this.morph.updateWeights(this.morphWeights);
    }
  }

  override onLateUpdate (): void {
    this.skin?.updateSkinMatrices();
  }

  private updateRenderTransform (): void {
    this.renderWorldMatrix.copyFrom(this.transform.getWorldMatrix());
    this.worldRenderBounds.makeEmpty();
  }

  /** @internal All submeshes share geometry, skin matrices and the sampled render transform. */
  override getWorldRenderBounds (): math.Box3 {
    if (this.worldRenderBounds.isEmpty() && this.subMeshes.length) {
      this.subMeshes[0].getWorldBoundingBox(this.worldRenderBounds, this.renderWorldMatrix);
    }

    return this.worldRenderBounds;
  }

  override render (renderer: Renderer): void {
    if (renderer.renderingData.drawPass === DrawPass.None || this.forceRenderingOff ||
      this.shadowCastingMode === ShadowCastingMode.ShadowsOnly || !this.sceneManager) {
      return;
    }
    this.maskProcessor.applyMasks(renderer, this);
    this.drawSubMeshes(renderer);
  }

  /** 按原始子网格索引绘制，未指定列表时绘制整个网格。 */
  drawSubMeshes (renderer: Renderer, subMeshIndices?: readonly number[], stateOverrides?: RenderStateOverrides): void {
    const { drawPass, globalMacros, globalUniforms } = renderer.renderingData;
    const debugMode: ViewMode | undefined = drawPass === DrawPass.Forward && globalMacros.DEBUG_OUTPUT ? globalUniforms.ints._DebugMaterialMode : undefined;
    const wireframe = drawPass === DrawPass.Wireframe ? setupWireframe(renderer, this) : undefined;
    const worldMatrix = this.renderWorldMatrix;
    const normalMatrix = worldMatrix.clone().invert().transpose();
    const capture = getProbeCaptureStates(renderer.renderingData);
    const states = capture ?? this.sceneManager!.sceneStates;
    const probes = states.reflectionProbes;
    const count = subMeshIndices ? subMeshIndices.length : this.subMeshes.length;
    let useProbes: boolean | undefined;

    for (let i = 0; i < count; i++) {
      const index = subMeshIndices ? subMeshIndices[i] : i;
      const subMesh = this.subMeshes[index];
      const material = subMesh.getEffectsMaterial();
      const geometry = subMesh.getEffectsGeometry();

      if (drawPass === DrawPass.Forward && useProbes === undefined && probes?.hasProbes && !subMesh.isUnlitMaterial()) {
        useProbes = probes.bind(renderer, this);
      }
      subMesh.updateMaterial(worldMatrix, normalMatrix, states, useProbes);
      material.enableMacro('HAS_UV_SET1', geometry.getVertexBuffer(VertexElementType.TexCoord0) !== undefined);
      material.enableMacro('HAS_UV_SET2', geometry.getVertexBuffer(VertexElementType.TexCoord1) !== undefined);
      if (wireframe) {
        renderer.drawGeometry(subMesh.getWireframeGeometry(index), worldMatrix, material, 0, wireframe);
      } else if (debugMode !== undefined && !supportsModelView(debugMode, geometry, material)) {
        renderer.setGlobalMacro('DEBUG_OUTPUT', false);
        renderer.drawGeometry(geometry, worldMatrix, material, index);
        renderer.setGlobalMacro('DEBUG_OUTPUT', true);
      } else {
        const overrides = debugMode !== undefined && debugMode !== ViewMode.Unlit ? debugOverrides : stateOverrides;

        renderer.drawGeometry(geometry, worldMatrix, material, index, overrides);
      }
    }

    if (!capture && drawPass === DrawPass.Forward && this.visBoundingBox && this.boundingBoxMesh) {
      const { min, max } = this.getLocalBoundingBox(worldMatrix.clone().invert());
      const positions = new Float32Array([
        min.x, min.y, min.z, max.x, min.y, min.z, max.x, max.y, min.z, min.x, max.y, min.z,
        min.x, min.y, max.z, max.x, min.y, max.z, max.x, max.y, max.z, min.x, max.y, max.z,
      ]);

      this.boundingBoxMesh.update(worldMatrix, states.viewProjectionMatrix, positions, math.Vector3.ONE);
      const mesh = this.boundingBoxMesh.mesh;

      renderer.drawGeometry(mesh.geometry, math.Matrix4.IDENTITY, mesh.material);
    }
  }

  override onDestroy (): void {
    if (this.item.getHitTestParams === this.getHitTestParams) {
      this.item.getHitTestParams = VFXItem.prototype.getHitTestParams;
    }
    this.sceneManager = undefined;
    this.releaseMesh();
  }

  private releaseMesh (): void {
    for (const subMesh of this.subMeshes) {
      subMesh.dispose();
    }
    this.subMeshes.length = 0;
    this.skin?.dispose();
    this.skin = undefined;
    this.morph = undefined;
    this.boundingBoxMesh?.dispose();
    this.boundingBoxMesh = undefined;
    this.isBuilt = false;
  }

  override getBoundingBox (out = new math.Box3()): math.Box3 {
    if (!this.subMeshes.length) {
      return out.makeEmpty();
    }

    return this.getLocalBoundingBox(this.transform.getWorldMatrix().clone().invert(), out);
  }

  private getLocalBoundingBox (inverseWorldMatrix: math.Matrix4, out = new math.Box3()): math.Box3 {
    out.makeEmpty();
    for (const subMesh of this.subMeshes) {
      out.union(subMesh.computeBoundingBox(inverseWorldMatrix));
    }

    return out;
  }

  computeBoundingBox (): ModelItemBounding | undefined {
    if (!this.subMeshes.length) {
      return;
    }
    const box = this.getBoundingBox();
    const center = box.getCenter(new math.Vector3());
    const size = box.getSize(new math.Vector3());

    this.bounding = {
      behavior: this.bounding?.behavior,
      type: spec.ModelBoundingType.box,
      center: [center.x, center.y, center.z],
      size: [size.x, size.y, size.z],
    };

    return this.bounding;
  }

  getHitTestParams = (force?: boolean): HitTestCustomParams | undefined => {
    const behavior = this.bounding?.behavior;

    if (this.subMeshes.length && (force || Number.isInteger(behavior))) {
      return {
        behavior: behavior as number,
        type: HitTestType.custom,
        clipMasks: this.frameClipMasks,
        collect: ray => this.hitTesting(ray.origin, ray.direction),
      };
    }
  };

  hitTesting (rayOrigin: math.Vector3, rayDirection: math.Vector3): math.Vector3[] {
    const world = this.renderWorldMatrix;
    const inverse = world.clone().invert();
    const origin = inverse.transformPoint(rayOrigin, new math.Vector3());
    const direction = inverse.transformNormal(rayDirection, new math.Vector3());
    const box = this.getLocalBoundingBox(inverse);
    let distance = RayBoxTesting(origin, direction, box.min, box.max);

    if (distance === undefined) {
      return [];
    }
    if (PGlobalState.getInstance().isEditorEnv) {
      distance = undefined;
      for (const subMesh of this.subMeshes) {
        const hit = subMesh.hitTesting(origin, direction, world, inverse);

        if (hit !== undefined && (distance === undefined || hit < distance)) {
          distance = hit;
        }
      }
    }

    return distance === undefined ? [] : [world.transformPoint(origin.add(direction.multiply(distance)))];
  }
}
