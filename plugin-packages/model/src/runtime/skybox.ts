import type { Mesh, Material, Renderer, SphericalPolynomial } from '@galacean/effects';
import { glContext, Texture, TextureSourceType, generateGUID } from '@galacean/effects';
import type { ModelSkyboxComponentData } from '../index';
import { PObjectType, PMaterialType } from './common';
import { PEntity } from './object';
import { PMaterialBase } from './material';
import type { PSceneManager } from './scene';
import { Matrix4 } from './math';
import type { ModelSkyboxComponent } from '../plugin/model-item';

/**
 * 天空盒类，支持天空盒的渲染和 IBL 光照效果
 */
export class PSkybox extends PEntity {
  /**
   * 所属的天空盒组件
   */
  owner?: ModelSkyboxComponent;
  /**
   * 是否渲染
   */
  renderable = true;
  /**
   * 强度
   */
  intensity = 1.0;
  /**
   * 反射强度
   */
  reflectionsIntensity = 1.0;
  /** Shared environment for the background and image-based lighting. */
  environmentTexture?: Texture;
  mipCount = 0;
  sphericalPolynomial?: SphericalPolynomial;
  lodGenerationScale = 0.8;
  lodGenerationOffset = 0;
  reflectionMipmaps?: Texture[];
  /**
   * BRDF 查询纹理
   */
  brdfLUT?: Texture;
  /**
   * 优先级
   */
  priority = 0;
  /**
   * 天空盒 Mesh
   */
  skyboxMesh?: Mesh;
  /**
   * 天空盒材质
   */
  skyboxMaterial?: PMaterialSkyboxFilter;
  /**
   * 是否构建过
   */
  get isBuilt (): boolean { return !!this.skyboxMesh; }

  private readonly viewRotation = new Matrix4();
  private readonly inverseViewProjection = new Matrix4();

  /**
   * 构造函数
   * @param name - 名称
   * @param data - 天空盒参数
   * @param owner - 所属天空盒组件元素
   */
  constructor (name: string, data?: ModelSkyboxComponentData, owner?: ModelSkyboxComponent) {
    super();
    this.name = name;
    this.type = PObjectType.skybox;
    this.visible = false;
    this.owner = owner;

    this.priority = owner?.item?.renderOrder ?? 0;
    if (data) { this.setSource(data); }
  }

  setSource (data: ModelSkyboxComponentData) {
    this.renderable = data.renderable;
    this.intensity = data.intensity;
    this.reflectionsIntensity = data.reflectionsIntensity;
    const previousTexture = this.environmentTexture;
    const environment = data.environmentTexture as Texture;
    const metadata = environment.environment!;

    this.environmentTexture = environment;
    this.mipCount = Math.floor(Math.log2(environment.width)) + 1;
    this.sphericalPolynomial = metadata.sphericalPolynomial;
    this.lodGenerationScale = metadata.lodGenerationScale;
    this.lodGenerationOffset = metadata.lodGenerationOffset;
    if (environment !== previousTexture) {
      this.reflectionMipmaps?.forEach(texture => texture.dispose());
      this.reflectionMipmaps = undefined;
      if (!environment.engine.displayServer.renderingDevice.gpuCapability.detail.shaderTextureLod
        && environment.source.target === glContext.TEXTURE_CUBE_MAP && environment.source.sourceType === TextureSourceType.mipmaps) {
        const source = environment.source;
        const maxLod = (this.mipCount - 1) * this.lodGenerationScale + this.lodGenerationOffset;

        this.reflectionMipmaps = [0, 0.5, 1].map(roughness => {
          const lod = Math.round(Math.max(0, Math.min(maxLod, this.lodGenerationOffset + (maxLod - this.lodGenerationOffset) * roughness)));

          return Texture.create(environment.engine, {
            ...source, id: generateGUID(), sourceFrom: undefined,
            mipmaps: [source.mipmaps[lod]], minFilter: glContext.LINEAR,
          });
        });
      }
    }
  }

  /**
   * 设置 BRDF 查询纹理
   * @param brdfLUT - 纹理
   */
  setup (brdfLUT?: Texture) {
    this.brdfLUT = brdfLUT;
  }

  /**
   * 构建天空盒，创建天空盒材质，从场景缓存中创建天空盒 Mesh
   * @param sceneCache - 场景缓存
   * @returns
   */
  build (scene: PSceneManager) {
    if (!this.skyboxMesh) {
      this.skyboxMaterial = new PMaterialSkyboxFilter();
      this.skyboxMaterial.build();
      this.skyboxMesh = scene.getSceneCache().getFilterMesh('SkyboxFilterPlane', this.skyboxMaterial);
    }

    return this.skyboxMesh;
  }

  override render (scene: PSceneManager, renderer: Renderer) {
    const texture = this.environmentTexture;

    if (!this.visible || !this.renderable || !texture) { return; }
    const mesh = this.build(scene);
    const { projectionMatrix, viewMatrix } = scene.sceneStates;
    const { cameraData, globalVolume } = renderer.renderingData;

    mesh.material.enableMacro('TONEMAP_ACES');
    mesh.material.enableMacro('SKY_RGBD', texture.isRGBD);

    this.inverseViewProjection.copyFrom(projectionMatrix).multiply(this.viewRotation.extractRotation(viewMatrix)).invert();
    mesh.material.setMatrix('_InvViewProjectionMatrix', this.inverseViewProjection);
    mesh.material.setTexture('_SkyCubemap', texture);
    mesh.material.setFloat('_Exposure', this.owner?.backgroundIntensity ?? 1);
    mesh.material.setInt('_PostToneMapping', Number(!!(cameraData?.postProcessEnabled && globalVolume?.tonemapping.active)));
    renderer.drawGeometry(mesh.geometry, Matrix4.IDENTITY, mesh.material);
  }

  /**
   * 销毁
   */
  override dispose () {
    super.dispose();
    this.reflectionMipmaps?.forEach(texture => texture.dispose());
    this.reflectionMipmaps = undefined;
    this.owner = undefined;
    this.environmentTexture = undefined;
    this.brdfLUT = undefined;
    this.skyboxMesh = undefined;
    this.skyboxMaterial?.dispose();
    this.skyboxMaterial = undefined;
  }

  /**
   * 环境纹理和光照数据是否可用
   */
  get available (): boolean {
    return this.visible && !!this.environmentTexture && !!this.brdfLUT && !!this.sphericalPolynomial
      && (this.intensity > 0 || this.reflectionsIntensity > 0);
  }

  /**
   * 当前强度，如果不可见返回 0
   */
  get currentIntensity (): number {
    return this.visible ? this.intensity : 0;
  }

  /**
   * 当前反射强度，如果不可见返回 0
   */
  get currentReflectionsIntensity (): number {
    return this.visible ? this.reflectionsIntensity : 0;
  }

}

/**
 * 天空盒材质类
 */
export class PMaterialSkyboxFilter extends PMaterialBase {
  constructor () {
    super();
    this.type = PObjectType.material;
    this.materialType = PMaterialType.skyboxFilter;
  }

  override setMaterialStates (material: Material) {
    material.depthTest = true;
    material.depthFunc = glContext.LEQUAL;
    material.depthMask = false;
    material.culling = false;
    material.blending = false;
  }
}
