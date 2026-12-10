import type { Engine, math, Geometry, SphericalPolynomial } from '@galacean/effects';
import { spec, Material, GLSLVersion, VertexElementType } from '@galacean/effects';
import { PLightType, PMaterialType, PGlobalState } from './common';
import type { PMaterial } from './material';
import { PMaterialPBR, PMaterialUnlit, createPluginMaterial } from './material';
import { Matrix4, Vector3, Box3, Vector2 } from './math';
import type { PSkin, PMorph } from './animation';
import { PAnimTexture, TextureDataMode } from './animation';
import type { PSceneStates } from './scene';
import { GeometryBoxProxy, HitTestingProxy } from '../utility/plugin-helper';
import { RayBoxTesting } from '../utility/hit-test-helper';
import type { MeshComponent } from '../plugin/mesh-component';
import type { SkyboxComponent } from '../plugin/skybox-component';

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
    const primitiveMacroList = this.getMacroList(lightCount, true, skybox);
    const materialMacroList = this.material.getMacroList(primitiveMacroList);

    let material: Material;
    const isWebGL2 = PGlobalState.getInstance().isWebGL2;

    if (this.material.effectMaterial) {
      material = this.material.effectMaterial;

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

  // TODO: 待移除？
  private getFeatureList (lightCount: number, pbrPass: boolean, skybox?: SkyboxComponent): string[] {
    const featureList: string[] = [];

    if (this.geometry.hasNormals()) {
      featureList.push('HAS_NORMALS 1');
    }
    if (this.geometry.hasTangents()) {
      featureList.push('HAS_TANGENTS 1');
    }
    if (this.geometry.hasUVCoords(1)) {
      featureList.push('HAS_UV_SET1 1');
    }
    if (this.geometry.hasUVCoords(2)) {
      featureList.push('HAS_UV_SET2 1');
    }

    if (this.morph !== undefined && this.morph.hasMorph()) {
      // 存在 Morph 动画，需要配置 Morph 动画相关的 Shader 宏定义
      // USE_MORPHING 是总开关，WEIGHT_COUNT 是 weights 数组长度（Shader）
      featureList.push('USE_MORPHING');
      featureList.push(`WEIGHT_COUNT ${this.morph.morphWeightsLength}`);
      for (let i = 0; i < this.morph.morphWeightsLength; i++) {
        if (this.morph.hasPositionMorph) {
          featureList.push(`HAS_TARGET_POSITION${i}`);
        }
        if (this.morph.hasNormalMorph) {
          featureList.push(`HAS_TARGET_NORMAL${i}`);
        }
        if (this.morph.hasTangentMorph) {
          featureList.push(`HAS_TARGET_TANGENT${i}`);
        }
      }
    }

    if (this.skin !== undefined) {
      featureList.push('USE_SKINNING 1');
      featureList.push(`JOINT_COUNT ${this.skin.getJointCount()}`);
      featureList.push('HAS_JOINT_SET1 1');
      featureList.push('HAS_WEIGHT_SET1 1');
      if (this.skin.textureDataMode) { featureList.push('USE_SKINNING_TEXTURE 1'); }
    }

    if (this.material.materialType !== PMaterialType.unlit) {
      // let hasLight = false;

      if (lightCount > 0 && this.geometry.hasNormals()) {
        // hasLight = true;
        featureList.push('USE_PUNCTUAL 1');
        featureList.push(`LIGHT_COUNT ${lightCount}`);
      }

      if (skybox !== undefined && skybox.available) {
        // hasLight = true;
        featureList.push('USE_IBL 1');
        featureList.push('USE_TEX_LOD 1');
      }

      // if(!hasLight){
      //   featureList.push('MATERIAL_UNLIT 1');
      // }
    }

    // 渲染中间结果输出，用于渲染效果调试，支持 pbr 和 unlit
    const renderMode = PGlobalState.getInstance().renderMode3D;
    const outputDefine = this.getRenderMode3DDefine(renderMode);

    if (outputDefine !== undefined) {
      featureList.push('DEBUG_OUTPUT 1');
      featureList.push(`${outputDefine} 1`);
    }

    return featureList;
  }

  private getMacroList (lightCount: number, pbrPass: boolean, skybox?: SkyboxComponent): MacroInfo[] {
    const macroList: MacroInfo[] = [];

    if (this.geometry.hasNormals()) {
      macroList.push({ name: 'HAS_NORMALS' });
    }
    if (this.geometry.hasTangents()) {
      macroList.push({ name: 'HAS_TANGENTS' });
    }
    if (this.geometry.hasUVCoords(1)) {
      macroList.push({ name: 'HAS_UV_SET1' });
    }
    if (this.geometry.hasUVCoords(2)) {
      macroList.push({ name: 'HAS_UV_SET2' });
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

    if (this.skin !== undefined) {
      macroList.push({ name: 'USE_SKINNING' });
      macroList.push({ name: 'JOINT_COUNT', value: this.skin.maxJointCount });
      macroList.push({ name: 'HAS_JOINT_SET1' });
      macroList.push({ name: 'HAS_WEIGHT_SET1' });
      if (this.skin.textureDataMode) {
        macroList.push({ name: 'USE_SKINNING_TEXTURE' });
      }
    }

    if (this.material.materialType !== PMaterialType.unlit) {
      if (lightCount > 0 && this.geometry.hasNormals()) {
        macroList.push({ name: 'USE_PUNCTUAL' });
        macroList.push({ name: 'LIGHT_COUNT', value: lightCount });
      }

      if (skybox !== undefined && skybox.available) {
        macroList.push({ name: 'USE_IBL' });
        macroList.push({ name: 'USE_TEX_LOD' });
      }

      // if(!hasLight){
      //   featureList.push('MATERIAL_UNLIT 1');
      // }
    }

    // 渲染中间结果输出，用于渲染效果调试，支持 pbr 和 unlit
    const renderMode = PGlobalState.getInstance().renderMode3D;
    const outputDefine = this.getRenderMode3DDefine(renderMode);

    if (outputDefine !== undefined) {
      macroList.push({ name: 'DEBUG_OUTPUT' });
      macroList.push({ name: outputDefine });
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
   * @param nomralMatrix - 法线矩阵
   * @param sceneStates - 场景状态
   */
  updateMaterial (worldMatrix: Matrix4, nomralMatrix: Matrix4, sceneStates: PSceneStates) {
    this.updateUniformsByAnimation(worldMatrix, nomralMatrix);
    this.updateUniformsByScene(sceneStates);
    this.material.updateUniforms(this.getEffectsMaterial());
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
    const bindMatrices: Matrix4[] = [];

    if (boxt === undefined) {
      return;
    }

    if (this.skin !== undefined) {
      const animMatrices = this.skin.animationMatrices;

      animMatrices.forEach(mat => {
        bindMatrices.push(new Matrix4().multiplyMatrices(invWorldMatrix, mat));
      });
    }

    const proxy = new HitTestingProxy();
    const doubleSided = this.material.isBothSide();

    proxy.create(this.geometry.geometry, doubleSided, bindMatrices);

    return proxy.getHitPoint(newOrigin, newDirection);
  }

  /**
   * 计算包围盒
   * @param inverseWorldMatrix - 逆世界矩阵
   * @returns
   */
  computeBoundingBox (inverseWorldMatrix: Matrix4): Box3 {
    if (this.skin === undefined && !this.boundingBox.isEmpty()) {
      // 包围盒缓存了，直接返回计算的结果
      return this.boundingBox;
    }

    // 重新计算包围盒
    const bindMatrices: Matrix4[] = [];

    if (this.skin !== undefined) {
      const animMatrices = this.skin.animationMatrices;

      animMatrices.forEach(mat => {
        bindMatrices.push(new Matrix4().multiplyMatrices(inverseWorldMatrix, mat));
      });
    }

    const proxy = new GeometryBoxProxy();

    proxy.create(this.geometry.geometry, bindMatrices);

    return proxy.getBoundingBox(this.boundingBox);
  }

  /**
   * 渲染输出模式转成着色器中的宏定义
   * @param mode - 渲染输出模式
   * @returns 返回相应的宏定义
   */
  getRenderMode3DDefine (mode: spec.RenderMode3D): string | undefined {
    switch (mode) {
      case spec.RenderMode3D.uv:
        return 'DEBUG_UV';
      case spec.RenderMode3D.normal:
        return 'DEBUG_NORMAL';
      case spec.RenderMode3D.basecolor:
        return 'DEBUG_BASECOLOR';
      case spec.RenderMode3D.alpha:
        return 'DEBUG_ALPHA';
      case spec.RenderMode3D.metallic:
        return 'DEBUG_METALLIC';
      case spec.RenderMode3D.roughness:
        return 'DEBUG_ROUGHNESS';
      case spec.RenderMode3D.ao:
        return 'DEBUG_OCCLUSION';
      case spec.RenderMode3D.emissive:
        return 'DEBUG_EMISSIVE';
      case spec.RenderMode3D.diffuse:
        return 'DEBUG_DIFFUSE';
    }
  }

  private updateUniformsByAnimation (worldMatrix: Matrix4, normalMatrix: Matrix4) {
    const material = this.getEffectsMaterial();

    material.setMatrix('_NormalMatrix', normalMatrix);
    //
    const skin = this.skin;

    if (skin !== undefined) {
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

  private updateUniformsByScene (sceneStates: PSceneStates) {
    const material = this.getEffectsMaterial();

    material.setVector3('_Camera', sceneStates.cameraPosition);
    //
    if (!this.isUnlitMaterial()) {
      const { maxLightCount, lightList, inverseViewMatrix } = sceneStates;

      for (let i = 0; i < maxLightCount; i++) {
        if (i < lightList.length) {
          const light = lightList[i];
          const intensity = light.getVisible() ? light.intensity : 0;

          if (light.followCamera) {
            const newDirection = inverseViewMatrix.transformNormal(light.getWorldDirection(), new Vector3());
            const newPosition = inverseViewMatrix.transformPoint(light.getWorldPosition(), new Vector3());

            material.setVector3(`_Lights[${i}].direction`, newDirection);
            material.setVector3(`_Lights[${i}].position`, newPosition);
          } else {
            material.setVector3(`_Lights[${i}].direction`, light.getWorldDirection());
            material.setVector3(`_Lights[${i}].position`, light.getWorldPosition());
          }
          material.setFloat(`_Lights[${i}].range`, light.range);
          material.setVector3(`_Lights[${i}].color`, new Vector3(light.color.r, light.color.g, light.color.b));
          material.setFloat(`_Lights[${i}].intensity`, intensity);
          material.setFloat(`_Lights[${i}].innerConeCos`, Math.cos(light.innerConeAngle));
          material.setFloat(`_Lights[${i}].outerConeCos`, Math.cos(light.outerConeAngle));
          material.setInt(`_Lights[${i}].type`, PLightType[light.lightType]);
          material.setVector2(`_Lights[${i}].padding`, Vector2.ZERO);
        } else {
          material.setVector3(`_Lights[${i}].direction`, Vector3.ZERO);
          material.setFloat(`_Lights[${i}].range`, 0);
          material.setVector3(`_Lights[${i}].color`, Vector3.ZERO);
          material.setFloat(`_Lights[${i}].intensity`, 0);
          material.setVector3(`_Lights[${i}].position`, Vector3.ZERO);
          material.setFloat(`_Lights[${i}].innerConeCos`, 0);
          material.setFloat(`_Lights[${i}].outerConeCos`, 0);
          material.setInt(`_Lights[${i}].type`, 99999);
          material.setVector2(`_Lights[${i}].padding`, Vector2.ZERO);
        }
      }

      const skybox = sceneStates.skybox;

      if (skybox?.available) {
        const environment = skybox.environmentTexture!;
        const metadata = environment.environment!;
        const polynomial = metadata.sphericalPolynomial;
        const brdfLUT = sceneStates.brdfLUT!;

        material.enableMacro('USE_IBL', true);
        material.enableMacro('USE_TEX_LOD', !environment.lodTextureMid);
        material.enableMacro('ENVIRONMENT_LOD_FALLBACK', !!environment.lodTextureMid);
        material.enableMacro('REFLECTION_RGBD', environment.isRGBD);
        material.enableMacro('BRDF_RGBD', brdfLUT.isRGBD);
        material.setVector3('_EnvironmentLod', new Vector3(environment.width, metadata.lodGenerationScale, metadata.lodGenerationOffset));
        material.setVector2('_IblIntensity', new Vector2(skybox.intensity, skybox.reflectionsIntensity));
        material.setTexture('_brdfLUT', brdfLUT);
        for (const key of Object.keys(polynomial) as (keyof SphericalPolynomial)[]) {
          material.setVector3(`_SphericalPolynomial.${key}`, Vector3.fromArray(polynomial[key]));
        }
        material.setInt('_MipCount', Math.floor(Math.log2(environment.width)));
        if (environment.lodTextureMid) {
          material.setTexture('_SpecularEnvSampler', environment.lodTextureMid);
          material.setTexture('_SpecularEnvHigh', environment.lodTextureHigh!);
          material.setTexture('_SpecularEnvLow', environment.lodTextureLow!);
        } else {
          material.setTexture('_SpecularEnvSampler', environment);
          material.setTexture('_SpecularEnvHigh', environment);
          material.setTexture('_SpecularEnvLow', environment);
        }
      } else {
        material.disableMacro('USE_IBL');
        material.disableMacro('USE_TEX_LOD');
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
    if (val instanceof PGeometry) {
      this.geometry = val;
    } else {
      this.geometry = new PGeometry(val);
    }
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
  getWorldBoundingBox (): Box3 {
    if (this.parent === undefined) {
      if (this.boundingBox.isEmpty()) {
        this.computeBoundingBox(Matrix4.fromIdentity());
      }

      return this.boundingBox;
    } else {
      const matrix = this.parent.transform.getWorldMatrix();

      if (this.boundingBox.isEmpty()) {
        this.computeBoundingBox(matrix.clone().invert());
      }

      return this.boundingBox.clone().applyMatrix4(matrix);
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
    const geomExt = this.geometry as GeometryExt;

    if (geomExt.getDrawCount() === 0) {
      const indexArray = geomExt.getIndexData();

      if (indexArray !== undefined) {
        geomExt.setDrawCount(indexArray.length);
      }
    }
    if (hide) {
      if (geomExt.getDrawCount() >= 0) {
        geomExt.setDrawCount(-geomExt.getDrawCount());
      }
    } else {
      if (geomExt.getDrawCount() < 0) {
        geomExt.setDrawCount(-geomExt.getDrawCount());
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

interface GeometryExt extends Geometry {
  newDrawCount?: number,
}
