import type { Engine, math, Geometry, SphericalPolynomial } from '@galacean/effects';
import { DrawPass, Material, GLSLVersion, VertexElementType } from '@galacean/effects';
import { PMaterialType, PGlobalState, PBRShaderGUID, UnlitShaderGUID } from './common';
import { LightShadows } from './shadow-options';
import { selectAdditionalLights } from './lighting';
import type { PMaterial } from './material';
import { PMaterialPBR, PMaterialUnlit, createPluginMaterial } from './material';
import { Matrix4, Vector3, Box3, transformBounds } from './math';
import type { PSkin, PMorph } from './animation';
import { PAnimTexture, TextureDataMode } from './animation';
import type { PSceneStates } from './scene';
import { bindLightmap } from './lightmap-bindings';
import { GeometryBoxProxy, HitTestingProxy } from '../utility/plugin-helper';
import { RayBoxTesting } from '../utility/hit-test-helper';
import type { MeshComponent } from '../plugin/mesh-component';
import type { SkyboxComponent } from '../plugin/skybox-component';
import { WireframeGeometry } from './wireframe';

type Box3 = math.Box3;
const uvKinds = [
  VertexElementType.TexCoord0,
  VertexElementType.TexCoord1,
  VertexElementType.TexCoord2,
  VertexElementType.TexCoord3,
  VertexElementType.TexCoord4,
  VertexElementType.TexCoord5,
] as const;

/**
 * PSubMesh 类，负责 Sub Mesh相关的功能，支持骨骼动画和 PBR 渲染
 */
export class PSubMesh {
  /**
   * 宿主 Mesh，包含了当前 Primitive
   */
  private parent?: MeshComponent;
  private skin?: PSkin; // from owner mesh
  /**
   * Morph 动画状态数据，来自 Mesh 对象，这里不创建不删除
   */
  private morph?: PMorph;
  private geometry: PGeometry;
  private wireframe?: WireframeGeometry;
  private material: PMaterial;
  //
  private jointMatrixList?: Float32Array;
  private jointNormalMatList?: Float32Array;
  private jointMatrixTexture?: PAnimTexture;
  private jointNormalMatTexture?: PAnimTexture;
  /**
   * 名称
   */
  name = '';
  /**
   * 渲染优先级
   */
  effectsPriority = 0;
  /**
   * 包围盒
   */
  boundingBox = new Box3();
  /**
   * 是否压缩，模式不压缩
   */
  isCompressed = false;

  constructor (private engine: Engine) {

  }

  /**
   * 创建 Primitive 对象
   * @param data - Primitive 参数
   * @param parent - 所属 Mesh 对象
   */
  create (geometry: Geometry, material: Material, parent: MeshComponent) {
    this.parent = parent;
    this.skin = parent.skin;
    this.morph = parent.morph;
    this.setGeometry(geometry);
    this.setMaterial(material);
    this.name = parent.item.name;
    this.effectsPriority = parent.priority;
    if (geometry.getDrawCount() === 0) { geometry.setDrawCount(geometry.getIndexData().length); }

    if (this.skin !== undefined) {
      const jointCount = this.skin.maxJointCount;

      this.jointMatrixList = new Float32Array(jointCount * 16);
      this.jointNormalMatList = new Float32Array(jointCount * 16);
      if (this.skin.isTextureDataMode()) {
        const isHalfFloat = this.skin.textureDataMode === TextureDataMode.half_float;

        this.jointMatrixTexture = new PAnimTexture(this.engine);
        this.jointNormalMatTexture = new PAnimTexture(this.engine);
        this.jointMatrixTexture.create(jointCount, isHalfFloat, 'jointMatrixTexture');
        this.jointNormalMatTexture.create(jointCount, isHalfFloat, 'jointNormalMatTexture');
      }
    } else {
      if (this.geometry.hasWeights() || this.geometry.hasJoints()) {
        // 最近出现发布后模型动画没播出来问题，
        // 是因为导出后 skin 属性丢失导致，所以增加这个检查
        console.warn('Geometry has weight and/or joint array, but the skin is missing.');
      }
    }

    this.isCompressed = this.geometry.isCompressed();

    //if (PGlobalState.getInstance().isTiny3dMode) {
    //  if (this._material.isAdditive || this._material.isTranslucent()) { this.mriPriority += 10000; }
    //}
  }

  /**
   * 创建 GE Mesh、Geometry 和 Material 对象，用于后面的渲染
   * @param lightCount - 灯光数目
   * @param skybox - 天空盒
   */
  build (lightCount: number, skybox?: SkyboxComponent) {
    const primitiveMacroList = this.getMacroList(lightCount, skybox);
    const materialMacroList = this.material.getMacroList(primitiveMacroList);

    let material: Material;
    const isWebGL2 = PGlobalState.getInstance().isWebGL2;

    if (this.material.effectMaterial) {
      material = this.material.effectMaterial;
      if (!this.geometry.hasUVCoords(2)) {
        material.disableMacro('HAS_UV_SET2');
      }

      materialMacroList.forEach(macro => {
        const { name, value } = macro;

        material.enableMacro(name, value);
      });

      this.material.setMaterialStates(material);
    } else {
      material = Material.create(
        this.engine,
        {
          shader: {
            vertex: this.material.vertexShaderCode,
            fragment: this.material.fragmentShaderCode,
            glslVersion: isWebGL2 ? GLSLVersion.GLSL3 : GLSLVersion.GLSL1,
          },
        }
      );
      this.material.setMaterialStates(material);
    }
  }

  private getMacroList (lightCount: number, skybox?: SkyboxComponent): MacroInfo[] {
    const macroList: MacroInfo[] = [];

    if (this.geometry.hasNormals()) {
      macroList.push({ name: 'HAS_NORMALS' });
    }
    if (this.geometry.hasTangents()) {
      macroList.push({ name: 'HAS_TANGENTS' });
    }

    if (this.morph !== undefined && this.morph.hasMorph()) {
      // 存在 Morph 动画，需要配置 Morph 动画相关的 Shader 宏定义
      // USE_MORPHING 是总开关，WEIGHT_COUNT 是 weights 数组长度（Shader）
      macroList.push({ name: 'USE_MORPHING' });
      macroList.push({ name: 'WEIGHT_COUNT', value: this.morph.morphWeightsLength });
      for (let i = 0; i < this.morph.morphWeightsLength; i++) {
        if (this.morph.hasPositionMorph) {
          macroList.push({ name: `HAS_TARGET_POSITION${i}` });
        }
        if (this.morph.hasNormalMorph) {
          macroList.push({ name: `HAS_TARGET_NORMAL${i}` });
        }
        if (this.morph.hasTangentMorph) {
          macroList.push({ name: `HAS_TARGET_TANGENT${i}` });
        }
      }
    }

    if (this.material.materialType !== PMaterialType.unlit) {
      if (this.geometry.hasNormals()) {
        macroList.push({ name: 'USE_PUNCTUAL' });
        macroList.push({ name: 'LIGHT_COUNT', value: lightCount });
      }

      if (skybox !== undefined && skybox.available) {
        macroList.push({ name: 'USE_IBL' });
        if (this.engine.displayServer.renderingDevice.gpuCapability.detail.shaderTextureLod) {
          macroList.push({ name: 'USE_TEX_LOD' });
        }
      }
    }

    return macroList;
  }

  /**
   * 销毁，需要释放创建的 GE 对象
   */
  dispose () {
    // @ts-expect-error
    this.engine = null;
    this.parent = undefined;
    this.skin = undefined;
    this.morph = undefined;
    this.releaseWireframe();
    this.geometry.dispose();
    this.material.dispose();
    //
    this.jointMatrixList = undefined;
    this.jointNormalMatList = undefined;
    this.jointMatrixTexture?.dispose();
    this.jointMatrixTexture = undefined;
    this.jointNormalMatTexture?.dispose();
    this.jointNormalMatTexture = undefined;
  }

  /**
   * 更新内部 GE 材质着色器 Uniform 数据，根据场景状态
   * @param worldMatrix - 世界矩阵
   * @param normalMatrix - 法线矩阵
   * @param sceneStates - 场景状态
   * @param useProbes - 当前网格已绑定反射探针
   */
  updateMaterial (worldMatrix: Matrix4, normalMatrix: Matrix4, sceneStates: PSceneStates, useProbes = false) {
    const { drawPass } = this.engine.renderer.renderingData;

    this.updateUniformsByAnimation(worldMatrix, normalMatrix);
    if (drawPass === DrawPass.Depth) {
      if (this.material.isAlphaClip() || this.material.isTransparent()) {
        this.material.updateUniforms(this.getEffectsMaterial());
      }
    } else if (drawPass !== DrawPass.Wireframe) {
      this.updateUniformsByScene(sceneStates, useProbes);
      this.material.updateUniforms(this.getEffectsMaterial());
    }
  }

  canCastShadows (): boolean {
    const id = this.getEffectsMaterial().shader.shaderData.id;

    return (id === PBRShaderGUID || id === UnlitShaderGUID) && (this.material.isOpaque() || this.material.isAlphaClip());
  }

  /**
   * 点击测试，先进行简单的包围合测试，然后再计算精准的点击测试，这个测试非常耗时不要在移动端上使用
   * @param newOrigin - 射线原点
   * @param newDirection - 射线方向
   * @param worldMatrix - 世界矩阵
   * @param invWorldMatrix - 逆世界矩阵
   * @returns 射线的 t 参数
   */
  hitTesting (newOrigin: Vector3, newDirection: Vector3, worldMatrix: Matrix4, invWorldMatrix: Matrix4) {
    const bounding = this.boundingBox;
    const boxt = RayBoxTesting(newOrigin, newDirection, bounding.min, bounding.max);

    if (boxt === undefined) {
      return;
    }

    const proxy = new HitTestingProxy();
    const doubleSided = this.material.isBothSide();

    proxy.create(this.geometry.geometry, doubleSided, this.getLocalSkinMatrices(invWorldMatrix));

    return proxy.getHitPoint(newOrigin, newDirection);
  }

  /**
   * 计算包围盒
   * @param inverseWorldMatrix - 逆世界矩阵
   * @returns
   */
  computeBoundingBox (inverseWorldMatrix: Matrix4): Box3 {
    if (this.skin === undefined) {
      if (this.boundingBox.isEmpty()) {
        this.geometry.geometry.getBoundingBox(this.boundingBox);
      }

      return this.boundingBox;
    }

    const proxy = new GeometryBoxProxy();

    proxy.create(this.geometry.geometry, this.getLocalSkinMatrices(inverseWorldMatrix));

    return proxy.getBoundingBox(this.boundingBox);
  }

  private getLocalSkinMatrices (inverseWorldMatrix: Matrix4): Matrix4[] {
    const matrices: Matrix4[] = [];

    this.skin?.animationMatrices.forEach(matrix => {
      matrices.push(new Matrix4().multiplyMatrices(inverseWorldMatrix, matrix));
    });

    return matrices;
  }

  private updateUniformsByAnimation (worldMatrix: Matrix4, normalMatrix: Matrix4) {
    const material = this.getEffectsMaterial();
    const skin = this.skin;
    const hasSkin = skin !== undefined;

    material.setMatrix('_NormalMatrix', normalMatrix);
    // 静态网格与蒙皮网格可以共用材质，绘制时按当前网格选择蒙皮变体。
    material.enableMacro('USE_SKINNING', hasSkin);
    material.enableMacro('HAS_JOINT_SET1', hasSkin);
    material.enableMacro('HAS_WEIGHT_SET1', hasSkin);
    material.enableMacro('JOINT_COUNT', hasSkin && skin.maxJointCount);
    material.enableMacro('USE_SKINNING_TEXTURE', hasSkin && skin.isTextureDataMode());

    if (hasSkin) {
      const jointMatrixList = this.jointMatrixList as Float32Array;
      const jointNormalMatList = this.jointNormalMatList as Float32Array;

      skin.computeMeshAnimMatrices(worldMatrix, jointMatrixList, jointNormalMatList);
      if (skin.textureDataMode) {
        const jointMatrixTexture = this.jointMatrixTexture as PAnimTexture;
        const jointNormalMatTexture = this.jointNormalMatTexture as PAnimTexture;

        jointMatrixTexture.update(jointMatrixList);
        jointNormalMatTexture.update(jointNormalMatList);
        material.setTexture('_jointMatrixSampler', jointMatrixTexture.getTexture());
        material.setTexture('_jointNormalMatrixSampler', jointNormalMatTexture.getTexture());
      } else {
        const jointMatrixNumbers: number[] = [];
        const jointNormalMatNumbers: number[] = [];

        jointMatrixList.forEach(val => jointMatrixNumbers.push(val));
        jointNormalMatList.forEach(val => jointNormalMatNumbers.push(val));
        material.setMatrixNumberArray('_jointMatrix', jointMatrixNumbers);
        material.setMatrixNumberArray('_jointNormalMatrix', jointNormalMatNumbers);
      }
    }

    // Morph 相关的数据更新，仅需要更新 weights 数组
    const morph = this.morph;

    if (morph !== undefined && morph.hasMorph()) {
      const morphWeights = morph.morphWeightsArray.slice();

      material.setFloats('_morphWeights', morphWeights);
    }
  }

  private updateUniformsByScene (sceneStates: PSceneStates, useProbes: boolean) {
    const material = this.getEffectsMaterial();

    material.setVector3('_Camera', sceneStates.cameraPosition);
    //
    if (!this.isUnlitMaterial()) {
      const { maxLightCount, lighting } = sceneStates;
      const useLightmap = this.parent && bindLightmap(
        material, this.parent.getLightmapBinding(), this.getEffectsGeometry(), this.parent.item.composition,
      );
      const additionalLights = useLightmap ? lighting.lightmapAdditionalLights : lighting.additionalLights;
      const cullLights = maxLightCount > 0 && additionalLights.length > maxLightCount;
      const lights = cullLights
        ? selectAdditionalLights(additionalLights, this.parent!.getWorldRenderBounds(), maxLightCount)
        : additionalLights;
      const count = Math.min(lights.length, maxLightCount);

      const bakedMain = useLightmap && lighting.mainLightBaked;
      const shadowmap = this.engine.renderer.renderingData.globalUniforms.textures._MainLightShadowmapTexture;

      if (shadowmap && this.parent?.receiveShadows && !bakedMain) {
        material.enableMacro('MAIN_LIGHT_SHADOWS', true);
        material.enableMacro('SHADOWS_SOFT', lighting.mainLight?.shadows === LightShadows.Soft);
      } else {
        material.disableMacro('MAIN_LIGHT_SHADOWS');
        material.disableMacro('SHADOWS_SOFT');
      }
      material.setVector3('_MainLightDirection', lighting.mainDirection);
      material.setVector3('_MainLightColor', bakedMain ? Vector3.ZERO : lighting.mainColor);
      material.setVector3('_AmbientColor', lighting.ambientColor);
      material.setInt('_AdditionalLightsCount', count);
      for (let i = 0; i < count; i++) {
        const light = lights[i];

        material.setVector3(`_Lights[${i}].position`, light.position);
        material.setVector3(`_Lights[${i}].color`, light.color);
        material.setVector4(`_Lights[${i}].attenuation`, light.attenuation);
        material.setVector3(`_Lights[${i}].spotDirection`, light.spotDirection);
      }

      const skybox = sceneStates.skybox;
      const capability = this.engine.displayServer.renderingDevice.gpuCapability;
      const useIBL = !!skybox?.available;

      if (useProbes) {
        material.enableMacro('USE_REFLECTION_PROBES', true);
        sceneStates.reflectionProbes!.configureMaterial(material);
      } else {
        material.disableMacro('USE_REFLECTION_PROBES');
        material.disableMacro('REFLECTION_PROBE_BLENDING');
        material.disableMacro('REFLECTION_PROBE_BOX_PROJECTION');
        material.disableMacro('REFLECTION_PROBE_ROTATION');
        material.disableMacro('SECOND_REFLECTION_PROBE');
      }
      material.enableMacro('USE_TEX_LOD', (useProbes || useIBL) && capability.detail.shaderTextureLod);

      if (useIBL) {
        const environment = skybox.environmentTexture!;
        const polynomial = skybox.getVisible() && environment.environment?.sphericalPolynomial;

        material.enableMacro('USE_IBL', true);
        material.enableMacro('SPECULAR_IBL_ONLY', !polynomial);
        if (polynomial) {
          for (const key of Object.keys(polynomial) as (keyof SphericalPolynomial)[]) {
            material.setVector3(`_SphericalPolynomial.${key}`, Vector3.fromArray(polynomial[key]));
          }
        }
      } else {
        material.disableMacro('USE_IBL');
        material.disableMacro('SPECULAR_IBL_ONLY');
      }
    }
  }

  /**
   * 是否有蒙皮
   * @returns
   */
  hasSkin (): boolean {
    return this.skin !== undefined;
  }

  /**
   * 获取 GE 几何体
   * @returns
   */
  getEffectsGeometry (): Geometry {
    return this.geometry.geometry;
  }

  /**
   * 设置几何体
   * @param val - 插件或 GE 几何体
   */
  setGeometry (val: PGeometry | Geometry) {
    this.releaseWireframe();
    if (val instanceof PGeometry) {
      this.geometry = val;
    } else {
      this.geometry = new PGeometry(val);
    }
  }

  getWireframeGeometry (index: number): Geometry {
    this.wireframe ??= new WireframeGeometry(this.getEffectsGeometry());

    return this.wireframe.update(index);
  }

  releaseWireframe (): void {
    this.wireframe?.geometry.dispose();
    this.wireframe = undefined;
  }

  /**
   * 设置材质
   * @param val - 插件材质对象或材质参数
   */
  setMaterial (val: PMaterial | Material) {
    if (val instanceof PMaterialUnlit) {
      this.material = val;
    } else if (val instanceof PMaterialPBR) {
      this.material = val;
    } else {
      this.material = createPluginMaterial(val);
    }
  }

  /**
   * 获取 GE 材质
   * @returns
   */
  getEffectsMaterial (): Material {
    return this.material.effectMaterial;
  }

  /**
   * 是否无光照材质
   * @returns
   */
  isUnlitMaterial (): boolean {
    return this.material.materialType === PMaterialType.unlit;
  }

  /**
   * 是否有 Morph 动画：
   * 需要注意 Morph 对象存在，但还是没有 Morph 动画的情况
   * @returns 返回是否有 Morph 动画
   */
  hasMorph (): boolean {
    if (this.morph === undefined) {
      return false;
    }

    return this.morph.hasMorph();
  }

  /**
   * 获取世界坐标下的包围盒
   * @returns
   */
  getWorldBoundingBox (out = new Box3(), worldMatrix?: Matrix4): Box3 {
    if (this.parent === undefined) {
      if (this.boundingBox.isEmpty()) {
        this.computeBoundingBox(Matrix4.fromIdentity());
      }

      return this.boundingBox;
    } else {
      const matrix = worldMatrix ?? this.parent.transform.getWorldMatrix();

      if (this.skin || this.boundingBox.isEmpty()) {
        this.computeBoundingBox(matrix.clone().invert());
      }

      return transformBounds(this.boundingBox, matrix, out);
    }
  }
}

/**
 * 3D 几何类
 */
export class PGeometry {
  /**
   * 属性名称数组
   */
  attributeNames: string[];

  /**
   * 创建 3D 几何体，根据 GE 几何体
   * @param geometry - GE 几何体
   */
  constructor (public geometry: Geometry) {
    this.attributeNames = geometry.getAttributeNames();
  }

  /**
   * 销毁
   */
  dispose () {
    // @ts-expect-error
    this.geometry = undefined;
    this.attributeNames = [];
  }

  /**
   * 是否有某个属性
   * @param name - 属性名
   * @returns
   */
  hasAttribute (name: string): boolean {
    const index = this.attributeNames.findIndex(item => {
      return item === name;
    });

    return index !== -1;
  }

  /**
   * 设置隐藏，通过修改几何体中的渲染数目
   * @param hide - 隐藏值
   */
  setHide (hide: boolean) {
    const { geometry } = this;

    if (geometry.getDrawCount() === 0) {
      const indexArray = geometry.getIndexData();

      if (indexArray !== undefined) {
        geometry.setDrawCount(indexArray.length);
      }
    }
    if (hide) {
      if (geometry.getDrawCount() >= 0) {
        geometry.setDrawCount(-geometry.getDrawCount());
      }
    } else {
      if (geometry.getDrawCount() < 0) {
        geometry.setDrawCount(-geometry.getDrawCount());
      }
    }
  }

  /**
   * 是否压缩格式
   * @returns
   */
  isCompressed (): boolean {
    const positionAttrib = this.geometry.getAttributeData(VertexElementType.Position);

    if (positionAttrib === undefined) {
      return false;
    }

    // FIXME: get attributes from geometry
    //return positionAttrib.normalize === true;
    return false;
  }

  /**
   * 是否有位置属性
   * @returns
   */
  hasPositions (): boolean {
    return this.hasAttribute(VertexElementType.Position);
  }

  /**
   * 是否有法线属性
   * @returns
   */
  hasNormals (): boolean {
    return this.hasAttribute(VertexElementType.Normal);
  }

  /**
   * 是否有切线属性
   * @returns
   */
  hasTangents (): boolean {
    return this.hasAttribute(VertexElementType.Tangent);
  }

  /**
   * 是否有纹理坐标属性
   * @param index - 纹理坐标索引
   * @returns
   */
  hasUVCoords (index: number): boolean {
    const kind = uvKinds[index - 1];

    return kind !== undefined && this.hasAttribute(kind);
  }

  /**
   * 是否有颜色属性
   * @returns
   */
  hasColors (): boolean {
    return this.hasAttribute(VertexElementType.Color);
  }

  /**
   * 是否有关节点属性
   * @returns
   */
  hasJoints (): boolean {
    return this.hasAttribute(VertexElementType.BlendIndices);
  }

  /**
   * 是否有权重属性
   * @returns
   */
  hasWeights (): boolean {
    return this.hasAttribute(VertexElementType.BlendWeights);
  }
}

export interface MacroInfo {
  name: string,
  value?: boolean | number,
}
