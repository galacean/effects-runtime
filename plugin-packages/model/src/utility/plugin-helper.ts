import type {
  Scene, Attribute, GeometryProps, TextureSourceOptions, TextureSourceCubeData,
  TextureConfigOptions, Texture2DSourceOptionsImage, TextureCubeSourceOptionsImageMipmaps,
  Engine, math, RenderPass, spec,
} from '@galacean/effects';
import {
  Player, Transform, glContext, Material, Mesh, Texture, Geometry,
  TextureSourceType, getDefaultTextureFactory, RenderPassDestroyAttachmentType,
  DestroyOptions, loadImage, PLAYER_OPTIONS_ENV_EDITOR, GLSLVersion, VertexElementType,
} from '@galacean/effects';
import { deserializeGeometry } from '@galacean/effects-helper';
import type { GLTFImage, GLTFLight, GLTFTexture } from '@vvfx/resource-detection';
import type { ModelLightOptions, MeshComponent } from '../index';
import type { PMaterialBase } from '../runtime';
import { Matrix3, Matrix4, Vector3, Vector4, DEG2RAD } from '../runtime';
import { RayTriangleTesting } from './hit-test-helper';

type Box3 = math.Box3;

export interface PImageBufferData {
  /**
   * 类型，总是 buffer
   */
  type: 'buffer',
  /**
   * 数组
   */
  data: Uint8Array,
  /**
   * MIME 类型
   */
  mimeType: string,
}

interface AttributeLayout {
  type: number,
  size: number,
  offset?: number,
  stride?: number,
  normalize?: boolean,
}

/**
 * WebGL 辅助类，负责 WebGL 相关对象的创建
 */
export class WebGLHelper {
  /**
   * 立方体纹理参数
   */
  static cubemapTexConfig: TextureConfigOptions = {
    name: 'cubemap texture',
    wrapS: glContext.CLAMP_TO_EDGE,
    wrapT: glContext.CLAMP_TO_EDGE,
    magFilter: glContext.LINEAR,
    minFilter: glContext.LINEAR,
  };
  /**
   * 立方体纹理参数，带 Mipmap 滤波
   */
  static cubemapMipTexConfig: TextureConfigOptions = {
    wrapS: glContext.CLAMP_TO_EDGE,
    wrapT: glContext.CLAMP_TO_EDGE,
    magFilter: glContext.LINEAR,
    minFilter: glContext.LINEAR_MIPMAP_LINEAR,
  };

  /**
   * 创建二维纹理对象
   * @param engine - 引擎
   * @param image - glTF 图像参数
   * @param texture - glTF 纹理参数
   * @param isBaseColor - 是否基础颜色
   * @param tiny3dMode - 是否 Tiny3d 模式
   * @returns 二维纹理对象
   */
  static async createTexture2D (engine: Engine, image: GLTFImage, texture: GLTFTexture, isBaseColor?: boolean, tiny3dMode?: boolean): Promise<Texture> {
    if (image.imageData === undefined) {
      console.error(`createTexture2D: Invalid image data from ${image}.`);

      // 这里不应该发生的，做个兜底
      return Texture.create(engine, {
        name: 'createTexture2D',
        sourceType: TextureSourceType.data,
        data: {
          data: new Uint8Array([255, 255, 255, 255]),
          width: 1,
          height: 1,
        },
      });
    }
    const blob = new Blob([image.imageData], { type: image.mimeType });
    const urlCreator = window.URL || window.webkitURL;
    const imageUrl = urlCreator.createObjectURL(blob);
    const imageObj = new Image();

    imageObj.src = imageUrl;

    return new Promise(function (resolve, reject) {
      imageObj.onload = () => {
        let minFilter: number = texture.minFilter ?? glContext.LINEAR_MIPMAP_LINEAR;
        let premultiplyAlpha = false;

        if (tiny3dMode) {
          //if (minFilter === glContext.NEAREST_MIPMAP_LINEAR
          //  || minFilter === glContext.LINEAR_MIPMAP_NEAREST) {
          minFilter = glContext.LINEAR_MIPMAP_LINEAR;
          //}
          if (!WebGLHelper.isPow2(imageObj.width) || !WebGLHelper.isPow2(imageObj.height)) {
            minFilter = glContext.LINEAR;
          }
          //
          premultiplyAlpha = isBaseColor ? false : true;
        }

        let generateMipmap = false;

        if (minFilter == glContext.NEAREST_MIPMAP_NEAREST ||
          minFilter == glContext.LINEAR_MIPMAP_NEAREST ||
          minFilter == glContext.NEAREST_MIPMAP_LINEAR ||
          minFilter == glContext.LINEAR_MIPMAP_LINEAR) {
          generateMipmap = true;
        }

        const res = Texture.create(engine, {
          name: 'createTexture2D',
          wrapS: texture.wrapS ?? glContext.REPEAT,
          wrapT: texture.wrapT ?? glContext.REPEAT,
          magFilter: texture.magFilter ?? glContext.LINEAR,
          minFilter,
          anisotropic: 1,
          //flipY: tex.flipY,
          premultiplyAlpha,
          sourceType: TextureSourceType.image,
          image: imageObj,
          generateMipmap,
        });

        resolve(res);
        urlCreator.revokeObjectURL(imageUrl);
      };
      imageObj.onerror = reject;
    });
  }

  /**
   * 创建纹理对象列表
   * @param engine - 引擎
   * @param images - glTF 图像列表
   * @param textures - glTF 纹理参数列表
   * @returns 纹理对象列表
   */
  static async createTextureList (engine: Engine, images: GLTFImage[], textures: GLTFTexture[]): Promise<Texture[]> {
    const outTextures = await Promise.all(
      textures.map(tex => {
        return this.createTexture2D(engine, images[tex.source], tex);
      })
    );

    return outTextures;
  }

  /**
   * 获取立方体纹理数据
   * @param images - 图像数据列表
   * @returns
   */
  static async getTextureCubeData (images: PImageBufferData[]): Promise<TextureSourceCubeData> {
    const cubeData: TextureSourceCubeData = [
      await WebHelper.loadImageFromImageData(images[0]),
      await WebHelper.loadImageFromImageData(images[1]),
      await WebHelper.loadImageFromImageData(images[2]),
      await WebHelper.loadImageFromImageData(images[3]),
      await WebHelper.loadImageFromImageData(images[4]),
      await WebHelper.loadImageFromImageData(images[5]),
    ];

    return cubeData;
  }

  /**
   * 获取立方体纹理 Mipmap 数据
   * @param images - 图像数据二维列表
   * @returns 立方体纹理数据
   */
  static async getTextureCubeMipmapData (images: PImageBufferData[][]): Promise<TextureSourceCubeData[]> {
    const mipmaps: TextureSourceCubeData[] = [];

    for (let i = 0; i < images.length; i++) {
      mipmaps.push(await this.getTextureCubeData(images[i]));
    }

    return mipmaps;
  }

  /**
   * 从 URL 创建立方体纹理
   * @param engine - 引擎
   * @param cubeImage - 立方体图像 URL
   * @returns 纹理对象
   */
  static async createTextureCubeFromURL (engine: Engine, cubeImage: string[]): Promise<Texture> {
    const textureOptions = await getDefaultTextureFactory().loadSource(
      {
        type: TextureSourceType.image,
        target: glContext.TEXTURE_CUBE_MAP,
        map: cubeImage,
      },
      this.cubemapTexConfig,
    );

    return Texture.create(engine, textureOptions);
  }

  /**
   * 从 URL 创建带 Mipmap 立方体纹理
   * @param engine - 引擎
   * @param cubeImages - 立方体 Mipmap 图像 URL
   * @returns 纹理对象
   */
  static async createTextureCubeMipmapFromURL (engine: Engine, cubeImages: string[][]): Promise<Texture> {
    const textureOptions = await getDefaultTextureFactory().loadSource(
      {
        type: TextureSourceType.mipmaps,
        target: glContext.TEXTURE_CUBE_MAP,
        maps: cubeImages,
      },
      this.cubemapMipTexConfig,
    );

    return Texture.create(engine, textureOptions);
  }

  /**
   * 从缓冲区创建立方体纹理
   * @param engine - 引擎
   * @param cubeImages - 图像缓冲区数据列表
   * @returns 纹理对象
   */
  static async createTextureCubeFromBuffer (engine: Engine, cubeImages: PImageBufferData[]): Promise<Texture> {
    const cubemap = await WebGLHelper.getTextureCubeData(cubeImages);

    return Texture.create(
      engine,
      {
        name: 'createTextureCubeFromBuffer',
        sourceType: TextureSourceType.image,
        cube: cubemap,
        target: glContext.TEXTURE_CUBE_MAP,
        ...this.cubemapTexConfig,
      });
  }

  /**
   * 从缓冲区创建带 Mipmap 立方体纹理
   * @param engine - 引擎
   * @param cubeImages - 图像缓冲区数据二维列表
   * @param level0Size - 第 0 层 Mip 的图像大小
   * @returns 纹理对象
   */
  static async createTextureCubeMipmapFromBuffer (engine: Engine, cubeImages: PImageBufferData[][], level0Size: number): Promise<Texture> {
    const mipmaps = await WebGLHelper.getTextureCubeMipmapData(cubeImages);
    //
    let mipCount = 0;

    while (Math.pow(2, mipCount) < level0Size) {
      ++mipCount;
    }

    while (mipmaps.length <= mipCount) {
      const index = Math.pow(2, mipCount - mipmaps.length);
      const url = `https://gw.alipayobjects.com/zos/gltf-asset/67896749597915/img${index}.png`;
      const imageData = await loadImage(url);

      mipmaps.push([imageData, imageData, imageData, imageData, imageData, imageData]);
    }

    return Texture.create(
      engine,
      {
        name: 'createTextureCubeMipmapFromBuffer',
        sourceType: TextureSourceType.mipmaps,
        mipmaps,
        target: glContext.TEXTURE_CUBE_MAP,
        ...this.cubemapMipTexConfig,
      });
  }

  /**
   * 获取纹理对象
   * @param index - 索引
   * @param textures - 纹理数组
   * @returns 纹理获取或 undefined
   */
  static getTexture (index: number, textures: Texture[]): Texture | null {
    if (index < 0 || index >= textures.length) {
      return null;
    } else {
      return textures[index];
    }
  }

  /**
   * 从图像创建纹理
   * @param engine - 引擎
   * @param image - HTML 图像元素
   * @returns
   */
  static createTextureFromImage (engine: Engine, image: HTMLImageElement | HTMLCanvasElement): Texture {
    const options: TextureSourceOptions = {
      name: 'createTextureFromImage',
      image,
      sourceType: TextureSourceType.image,
      flipY: false,
      magFilter: glContext.LINEAR,
      minFilter: glContext.LINEAR,
      wrapT: glContext.REPEAT,
      wrapS: glContext.REPEAT,
    };

    return Texture.create(engine, options);
  }

  /**
   * 删除纹理
   * @param texture - 纹理对象
   */
  static deleteTexture (texture: Texture) {
    texture.dispose();
  }

  /**
   * 删除 Mesh
   * @param mesh - Mesh 对象
   */
  static deleteMesh (mesh: Mesh) {
    mesh.dispose({
      geometries: DestroyOptions.destroy,
    });
  }

  /**
   * 删除几何
   * @param geometry - 几何体
   */
  static deleteGeometry (geometry: Geometry) {
    geometry.dispose();
  }

  /**
   * 删除渲染 Pass
   * @param pass - 渲染 Pass
   */
  static deleteRenderPass (pass: RenderPass) {
    pass.dispose({
      depthStencilAttachment: RenderPassDestroyAttachmentType.force,
      colorAttachment: RenderPassDestroyAttachmentType.force,
    });
  }

  /**
   * 返回 Mesh 是否半透明
   * @param component - MeshComponent 对象
   * @returns 是否半透明
   */
  static isTransparentMesh (component: MeshComponent): boolean {
    return component.material.blending === true;
  }

  /**
   * renderer 是否支持 Float 纹理
   * @param engine - 引擎对象
   * @returns
   */
  static isSupportFloatTexture (engine: Engine): boolean {
    const capability = engine.displayServer.renderingDevice.gpuCapability;

    return capability.detail.floatTexture !== 0;
  }

  /**
   * renderer 是否支持 HalfFloat 纹理
   * @returns
   */
  static isSupportHalfFloatTexture (engine: Engine): boolean {
    const capability = engine.displayServer.renderingDevice.gpuCapability;

    return capability.detail.halfFloatTexture !== 0;
  }

  /**
   * 是否 2 的幂次
   * @param v - 数值
   * @returns
   */
  static isPow2 (v: number): boolean {
    return !(v & (v - 1)) && (!!v);
  }
}

/**
 * Mesh 辅助类，负责 Mesh 相关的基础对象创建
 */
export class MeshHelper {
  /**
   * 创建滤波 Mesh
   * @param engine - 引擎
   * @param name - 名称
   * @param material - 3D 材质
   * @returns Mesh 对象
   */
  static createFilterMesh (engine: Engine, name: string, material: PMaterialBase): Mesh {
    const vertexShader = material.vertexShaderCode;
    const fragmentShader = material.fragmentShaderCode;
    const geometry = Geometry.create(engine, MeshHelper.getPlaneGeometry());
    const isWebGL2 = engine.displayServer.renderingDevice.gpuCapability.level === 2;
    const effectsMaterial = Material.create(
      engine,
      {
        shader: {
          vertex: vertexShader,
          fragment: fragmentShader,
          glslVersion: isWebGL2 ? GLSLVersion.GLSL3 : GLSLVersion.GLSL1,
        },
      }
    );

    material.setMaterialStates(effectsMaterial);

    return Mesh.create(
      engine,
      {
        name,
        worldMatrix: Matrix4.fromIdentity(),
        material: effectsMaterial,
        geometry,
      }
    );
  }

  /**
   * 获取平面的几何参数
   * @returns 几何参数
   */
  static getPlaneGeometry (): GeometryProps {
    const data = MeshHelper.getPlaneVertexArray();

    return {
      attributes: {
        [VertexElementType.Position]: {
          type: glContext.FLOAT,
          size: 3,
          data,
          stride: Float32Array.BYTES_PER_ELEMENT * 8,
          offset: 0,
        },
        [VertexElementType.TexCoord0]: {
          type: glContext.FLOAT,
          size: 2,
          stride: Float32Array.BYTES_PER_ELEMENT * 8,
          offset: Float32Array.BYTES_PER_ELEMENT * 3,
          dataSource: VertexElementType.Position,
        },
        [VertexElementType.Normal]: {
          type: glContext.FLOAT,
          size: 3,
          stride: Float32Array.BYTES_PER_ELEMENT * 8,
          offset: Float32Array.BYTES_PER_ELEMENT * 5,
          dataSource: VertexElementType.Position,
        },
      },
      drawStart: 0,
      drawCount: data.length / 8,
    };
  }

  /**
   * 获取平面顶点数组
   * @returns 浮点数组
   */
  static getPlaneVertexArray (): Float32Array {
    const halfSize = 1;

    return new Float32Array([
      -halfSize, -halfSize, 0, 0, 0, 0, 0, 1,
      halfSize, -halfSize, 0, 1, 0, 0, 0, 1,
      halfSize, halfSize, 0, 1, 1, 0, 0, 1,

      -halfSize, -halfSize, 0, 0, 0, 0, 0, 1,
      halfSize, halfSize, 0, 1, 1, 0, 0, 1,
      -halfSize, halfSize, 0, 0, 1, 0, 0, 1,
    ]);
  }
}

/**
 * 3D 插件辅助类，为插件提供基础的函数
 */
export class PluginHelper {
  /**
   * 创建 3D 灯光参数，从 glTF 灯光参数
   * @param light - glTF 灯光参数
   * @returns 3D 灯光参数
   */
  static createLightOptions (light: GLTFLight): ModelLightOptions {
    const color = light.color ?? [255, 255, 255, 255];

    if (light.type === 'point') {
      return {
        color,
        intensity: light.intensity ?? 1.0,
        //
        lightType: 'point',
        range: light.range ?? 0,
      };
    } else if (light.type === 'spot') {
      return {
        color,
        intensity: light.intensity ?? 1.0,
        //
        lightType: 'spot',
        range: light.range ?? 0,
        innerConeAngle: light.innerConeAngle ?? 0,
        outerConeAngle: light.outerConeAngle ?? Math.PI / 4.0,
      };
    } else { // "directional"
      return {
        color,
        intensity: light.intensity ?? 1.0,
        //
        lightType: 'directional',
      };
    }
  }

  /**
   * 转成播放器中 [0, 255] 区间的颜色值
   * @param color - RGB 颜色值
   * @returns RGB 颜色值
   */
  static toPlayerColor3 (color: spec.vec3): spec.vec3 {
    // [0, 1] => [0, 255]
    return [
      this.scaleTo255(color[0]),
      this.scaleTo255(color[1]),
      this.scaleTo255(color[2]),
    ];
  }

  /**
   * 转成播放器中 [0, 255] 区间的颜色值
   * @param color - RGBA 颜色值
   * @returns RGBA 颜色值
   */
  static toPlayerColor4 (color: spec.vec4): spec.vec4 {
    // [0, 1] => [0, 255]
    return [
      this.scaleTo255(color[0]),
      this.scaleTo255(color[1]),
      this.scaleTo255(color[2]),
      this.scaleTo255(color[3]),
    ];
  }

  /**
   * 转成插件中 [0, 1] 区间的颜色值
   * @param color - RGB 颜色值
   * @returns RGB 颜色值
   */
  static toPluginColor3 (color: spec.vec3): spec.vec3 {
    // [0, 255] => [0, 1]
    return [
      this.scaleTo1(color[0]),
      this.scaleTo1(color[1]),
      this.scaleTo1(color[2]),
    ];
  }

  /**
   * 转成插件中 [0, 1] 区间的颜色值
   * @param color - RGBA 颜色值
   * @returns RGBA 颜色值
   */
  static toPluginColor4 (color: spec.vec4): spec.vec4 {
    // [0, 255] => [0, 1]
    return [
      this.scaleTo1(color[0]),
      this.scaleTo1(color[1]),
      this.scaleTo1(color[2]),
      this.scaleTo1(color[3]),
    ];
  }

  /**
   * 创建 UV 变换矩阵，从 UV 变换参数中
   * @param material - 提供 UV 变换参数的材质
   * @param stName - UV 缩放和平移参数的名称
   * @param rotateName - UV 旋转参数的名称
   * @returns 3阶变换矩阵
   */
  static createUVTransform (material: Material, stName: string, rotateName: string): Matrix3 {
    const stValue = material.getVector4(stName);
    const rotateValue = material.getFloat(rotateName);

    const res = Matrix3.fromIdentity();

    if (stValue) {
      res.setFromArray([
        1, 0, 0,
        0, 1, 0,
        stValue.z, stValue.w, 1,
      ]);
    }

    const temp = new Matrix3();

    if (rotateValue) {
      const cosTheta = Math.cos(rotateValue);
      const sinTheta = Math.sin(rotateValue);

      temp.setFromArray([
        cosTheta, sinTheta, 0,
        -sinTheta, cosTheta, 0,
        0, 0, 1,
      ]);
      res.multiply(temp);
    }

    if (stValue) {
      temp.setFromArray([
        stValue.x, 0, 0,
        0, stValue.y, 0,
        0, 0, 1,
      ]);
      res.multiply(temp);
    }

    res.transpose();

    return res;
  }

  /**
   * 获取截断后的数值
   * @param val - 数值
   * @param minv - 最小值
   * @param maxv - 最大值
   * @returns
   */
  static clamp (val: number, minv: number, maxv: number): number {
    return Math.max(Math.min(val, maxv), minv);
  }

  /**
   * 转换成 [0, 255] 区间数值
   * @param val - [0, 1] 区间数值
   * @returns
   */
  static scaleTo255 (val: number): number {
    const intVal = Math.round(val * 255);

    return Math.max(0, Math.min(intVal, 255));
  }

  /**
   * 转换成 [0, 1] 区间数值
   * @param val - [0, 255] 区间数值
   * @returns
   */
  static scaleTo1 (val: number): number {
    const floatVal = val / 255.0;

    return Math.max(0.0, Math.min(floatVal, 1.0));
  }

  /**
   * 根据相机的位置、Y 轴旋转角度和目标点位置来计算相机变换，
   * 使得相机能够专注于目标点上
   * @param cameraPosition - 相机位置
   * @param YRotationAngle - Y 轴旋转角度
   * @param targetPoint - 目标点
   * @returns 相机变换
   */
  static focusOnPoint (cameraPosition: spec.vec3, YRotationAngle: number, targetPoint: spec.vec3) {
    const camPos = Vector3.fromArray(cameraPosition);
    const targetPos = Vector3.fromArray(targetPoint);
    const deltaPos = new Vector3().copyFrom(camPos).subtract(targetPos);
    const rotationMat = Matrix4.fromRotationAxis(new Vector3(0, 1, 0), YRotationAngle * DEG2RAD);

    rotationMat.transformPoint(deltaPos);
    const newCamPos = deltaPos.clone().add(targetPos);
    const viewMatrix = new Matrix4().lookAt(newCamPos, targetPos, new Vector3(0, 1, 0)).invert();
    const effectsTransform = new Transform();

    effectsTransform.setValid(true);
    effectsTransform.cloneFromMatrix(viewMatrix);

    return effectsTransform;
  }

  /**
   * 场景预处理，在移动端 3D 插件会对场景进行预处理，调整纹理参数
   * @param scene - 场景
   * @param runtimeEnv - 运行时环境
   * @param compatibleMode - 兼容模式
   */
  static preprocessScene (scene: Scene, runtimeEnv: string, compatibleMode: string): void {
    const tiny3dMode = compatibleMode === 'tiny3d';
    const jsonScene = scene.jsonScene;

    if (runtimeEnv === PLAYER_OPTIONS_ENV_EDITOR || !tiny3dMode || !jsonScene?.textures || !jsonScene.materials) {
      return;
    }

    const dataMap: Record<string, TextureSourceOptions> = {};

    scene.textureOptions.forEach(tex => {
      const id = tex.id;

      if (id) {
        dataMap[id] = tex;
      }
    });

    jsonScene.materials.forEach(mat => {
      this.preprocessTextureOptions(dataMap, mat.textures['_BaseColorSampler'], true, tiny3dMode);
      this.preprocessTextureOptions(dataMap, mat.textures['_MetallicRoughnessSampler'], false, tiny3dMode);
      this.preprocessTextureOptions(dataMap, mat.textures['_NormalSampler'], false, tiny3dMode);
      this.preprocessTextureOptions(dataMap, mat.textures['_OcclusionSampler'], false, tiny3dMode);
      this.preprocessTextureOptions(dataMap, mat.textures['_EmissiveSampler'], false, tiny3dMode);
    });
  }

  /**
   * 纹理参数预处理，设置环绕模式和滤波器
   * @param dataMap - 按纹理 ID 索引的纹理配置
   * @param textureInfo - 材质纹理属性或纹理数据路径
   * @param isBaseColor - 是否基础颜色
   * @param tiny3dMode - 是否 Tiny3d 模式
   * @returns
   */
  static preprocessTextureOptions (dataMap: Record<string, TextureSourceOptions>, textureInfo: spec.MaterialTextureProperty | spec.DataPath, isBaseColor: boolean, tiny3dMode: boolean) {
    if (!tiny3dMode || !textureInfo) {
      return;
    }

    let texId;

    if ('texture' in textureInfo) {
      texId = textureInfo.texture.id;
    } else {
      texId = textureInfo.id;
    }

    if (!texId) {
      return;
    }

    const texOptions = dataMap[texId];

    if (!texOptions) {
      return;
    }

    if (texOptions.target === undefined || texOptions.target === glContext.TEXTURE_2D) {
      texOptions.wrapS = glContext.REPEAT;
      texOptions.wrapT = glContext.REPEAT;
      texOptions.magFilter = glContext.LINEAR;
      texOptions.minFilter = glContext.LINEAR_MIPMAP_LINEAR;
      if (!isBaseColor) {
        texOptions.premultiplyAlpha = true;
      }
      const newOptions = texOptions as Texture2DSourceOptionsImage;

      newOptions.generateMipmap = true;
      const image = newOptions.image;

      if (image && image.width && image.height) {
        if (!WebGLHelper.isPow2(image.width) || !WebGLHelper.isPow2(image.height)) {
          texOptions.minFilter = glContext.LINEAR;
        }
      }
    } else if (texOptions.target === glContext.TEXTURE_CUBE_MAP) {
      texOptions.wrapS = glContext.CLAMP_TO_EDGE;
      texOptions.wrapT = glContext.CLAMP_TO_EDGE;
      if ((texOptions as TextureCubeSourceOptionsImageMipmaps).mipmaps !== undefined) {
        if ((texOptions as TextureCubeSourceOptionsImageMipmaps).mipmaps.length === 1) {
          texOptions.magFilter = glContext.LINEAR;
          texOptions.minFilter = glContext.LINEAR;
        } else {
          texOptions.magFilter = glContext.LINEAR;
          texOptions.minFilter = glContext.LINEAR_MIPMAP_LINEAR;
        }
      } else {
        texOptions.magFilter = glContext.LINEAR;
        texOptions.minFilter = glContext.LINEAR;
      }
    }
  }

  /**
   * 创建几何体，根据几何参数描述 JSON 和数据数组
   * @param engine - 引擎
   * @param geomJson - 几何参数描述 JSON
   * @param bins - 数据数组
   * @returns 几何体
   */
  static createGeometry (engine: Engine, geomJson: spec.GeometryOptionsJSON, bins: ArrayBuffer[]): Geometry {
    const geomOptions = deserializeGeometry(geomJson, bins);
    const attributes: Record<string, Attribute> = {};

    // 兼容代码，解决 attribute 的名称问题
    for (const attrib in geomOptions.attributes) {
      const attribData = geomOptions.attributes[attrib];
      const name = this.getAttributeName(attrib);

      attributes[name] = attribData;
    }
    geomOptions.attributes = attributes;

    return Geometry.create(engine, geomOptions);
  }

  /**
   * 索引数组类型转换
   * @param type - 类型
   * @param array - 索引数组
   * @returns 索引数组
   */
  static getIndexArray (type: number, array: spec.TypedArray) {
    switch (type) {
      case WebGLRenderingContext['UNSIGNED_INT']:
        return array as Uint32Array;
      case WebGLRenderingContext['UNSIGNED_SHORT']:
        return array as Uint16Array;
      case WebGLRenderingContext['UNSIGNED_BYTE']:
        return array as Uint8Array;
      default:
        console.error(`Invalid index attribute type ${type}.`);
    }
  }

  /**
   * 属性名称转换
   * @param name - 旧名称
   * @returns 新名称
   */
  static getAttributeName (name: string): string {
    switch (name) {
      case 'POSITION': return VertexElementType.Position;
      case 'NORMAL': return VertexElementType.Normal;
      case 'TANGENT': return VertexElementType.Tangent;
      case 'TEXCOORD_0': return VertexElementType.TexCoord0;
      case 'TEXCOORD_1': return VertexElementType.TexCoord1;
      case 'JOINTS_0': return VertexElementType.BlendIndices;
      case 'WEIGHTS_0': return VertexElementType.BlendWeights;
    }

    if (!name.startsWith('a')) {
      // aPos, aNormal, aTangent,
      // aUV, aUV2, aJoints, aWeights
      // aTargetXXX
      console.warn(`Unknown attribute name: ${name}.`);
    }

    return name;
  }

  /**
   * 获取纹理对象
   * @param textures - 纹理数组
   * @param index - 索引
   * @returns
   */
  static getTextureObj (textures: Texture[], index?: number): Texture | null {
    if (typeof index !== 'number') {
      return null;
    }

    if (index < 0 || index >= textures.length) {
      console.error(`Invalid index for textures: ${index}, ${textures.length}.`);
    }

    return textures[index];
  }
}

/**
 * Web 辅助类，负责 Web 相关的基础功能
 */
export class WebHelper {
  /**
   * 获取图像文件名，从 URL 链接中
   * @param url - 链接
   * @param ext - 扩展名
   * @returns
   */
  static getImageFileName (url: string, ext?: string): string {
    const begin = url.lastIndexOf('/');
    const end = url.lastIndexOf('.');
    const substr = url.substring(begin + 1, end);

    return ext ? substr + ext : substr;
  }

  /**
   * 获取当前时间字符串
   * @returns
   */
  static getCurrnetTimeStr (): string {
    const date = new Date(Date.now());
    const timeStr = date.toLocaleString('zh-CN');
    const ms = `${date.getMilliseconds()}`;

    return timeStr.split(/[ /:]+/).join('') + ms.padStart(3, '0');
  }

  /**
   * 将 URL 链接保存成文件
   * @param url - 链接
   * @param filename - 文件名
   */
  static saveFileForURL (url: string, filename: string) {
    const a = document.createElement('a');

    a.setAttribute('download', filename);
    a.target = '_blank';
    a.href = url;
    a.click();
  }

  /**
   * 创建播放器
   * @param manualRender - 是否手动渲染
   * @returns
   */
  static createPlayer (manualRender = true) {
    const canvas = document.createElement('canvas');

    canvas.width = 512;
    canvas.height = 512;

    return new Player({
      canvas,
      renderFramework: 'webgl2',
      env: PLAYER_OPTIONS_ENV_EDITOR,
      renderOptions: {
        willCaptureImage: true,
      },
      manualRender,
    });
  }

  /**
   * 休眠
   * @param ms - 时间，单位是毫秒
   * @returns
   */
  static async sleep (ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 从 glTF 图像加载 HTML 图像元素
   * @param image - glTF 图像
   * @returns HTML 图像元素
   */
  static async loadImageFromGLTFImage (image: GLTFImage): Promise<HTMLImageElement> {
    return loadImage(new Blob([image.imageData], { type: image.mimeType }));
  }

  /**
   * 从图像缓存区数据加载 HTML 图像元素
   * @param image - 图像缓冲区数据
   * @returns
   */
  static async loadImageFromImageData (image: PImageBufferData): Promise<HTMLImageElement> {
    return loadImage(new Blob([image.data], { type: image.mimeType }));
  }

  /**
   * 获取画布渲染的内容，转成 PNG 图片数据
   * @param canvas - HTML 画布元素
   * @returns PNG 图片数据
   */
  static async getCanvasArrayBuffer (canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
    return new Promise<ArrayBuffer>(function (resolve, reject) {
      canvas.toBlob(function (b) {
        if (b) {
          resolve(b.arrayBuffer());
        } else {
          reject(new Error('No canvas blob.'));
        }
      }, 'image/png', 1);
    });
  }

  /**
   * 从 HTML 图像、视频或位图图像对象获取图像数据
   * @param image - HTML 图像、视频或位图图像
   * @returns PNG 图片数据
   */
  static async getImageArrayBuffer (image: HTMLImageElement | ImageBitmap | HTMLVideoElement): Promise<ArrayBuffer> {
    const cvs = document.createElement('canvas');

    cvs.width = image.width;
    cvs.height = image.height;
    (cvs.getContext('2d') as CanvasRenderingContext2D).drawImage(image, 0, 0);

    return this.getCanvasArrayBuffer(cvs);
  }

  /**
   * 获取画布元素渲染结果
   * @param canvas - 画布元素
   * @returns
   */
  static getCanvasImageData (canvas: HTMLCanvasElement): ImageData {
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }

  /**
   * 翻转图像
   * @param imageData - 图像数据
   * @returns 翻转后的图像
   */
  static flipImageData (imageData: ImageData): ImageData {
    const flipped = document.createElement('canvas');
    const ctx = flipped.getContext('2d') as CanvasRenderingContext2D;

    flipped.width = imageData.width;
    flipped.height = imageData.height;
    // first put the imageData
    ctx.putImageData(imageData, 0, 0);
    // because we've got transparency
    ctx.globalCompositeOperation = 'copy';
    ctx.scale(1, -1); // Y flip
    ctx.translate(0, -imageData.height); // so we can draw at 0,0
    ctx.drawImage(flipped, 0, 0);
    // now we can restore the context to defaults if needed
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    return ctx.getImageData(0, 0, flipped.width, flipped.height);
  }

  /**
   * 从 HTML 图像、视频或位图图像对象获取翻转后的图像数据
   * @param image - HTML 图像、视频或位图图像
   * @returns PNG 图片数据
   */
  static getImageData (image: HTMLImageElement | ImageBitmap | HTMLVideoElement): ImageData {
    const cvs = document.createElement('canvas');

    cvs.width = image.width;
    cvs.height = image.height;
    const ctx = cvs.getContext('2d') as CanvasRenderingContext2D;

    ctx.drawImage(image, 0, 0);

    return this.flipImageData(ctx.getImageData(0, 0, cvs.width, cvs.height));
  }

  /**
   * 获取位图数据，从 HTML 画布元素
   * @param canvas - HTML 画布元素
   * @returns uint8 数组
   */
  static getWebGLCanvasImageBuffer (canvas: HTMLCanvasElement): Uint8Array {
    const ctx = canvas.getContext('webgl2') as WebGL2RenderingContext;
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);

    ctx.readPixels(0, 0, canvas.width, canvas.height, ctx.RGBA, ctx.UNSIGNED_BYTE, pixels);

    return pixels;
  }
}

class AttributeArray {
  data!: spec.TypedArray;
  //
  length = 0;
  offset = 0;
  stride = 0;
  //
  typeSize = 0;
  compCount = 0;
  //
  signed = false;
  compressed = false;
  compressScale = 1.0;

  create (inAttrib: AttributeLayout, inArray: spec.TypedArray) {
    switch (inAttrib.type) {
      case WebGLRenderingContext['INT']:
        this.typeSize = 4;
        this.signed = true;
        this.compressScale = 1 / 2147483647.0;

        break;
      case WebGLRenderingContext['SHORT']:
        this.typeSize = 2;
        this.signed = true;
        this.compressScale = 1 / 32767.0;

        break;
      default:
        this.typeSize = 4;
        this.signed = true;
        this.compressScale = 1.0;
    }

    this.data = inArray;
    this.length = this.data.length;
    this.compCount = inAttrib.size;
    //
    this.offset = inAttrib.offset ?? 0;
    if (this.offset > 0) {
      if (this.offset % this.typeSize !== 0) { console.error(`Invalid offset ${this.offset}, type size ${this.typeSize}.`); }
      this.offset = this.offset / this.typeSize;
    }
    //
    this.stride = inAttrib.stride ?? 0;
    if (this.stride > 0) {
      if (this.stride % this.typeSize !== 0) { console.error(`Invalid stride ${this.stride}, type size ${this.typeSize}.`); }
      this.stride = this.stride / this.typeSize;
    } else {
      this.stride = this.compCount;
    }
    //
    this.compressed = inAttrib.normalize === true;
  }

  getData (index: number): [number, number, number, number] | undefined {
    let offset = this.offset;

    offset += index * this.stride;
    if (offset + this.compCount > this.length) { return; }

    let res: [number, number, number, number];

    if (this.compCount === 2) {
      res = [this.data[offset], this.data[offset + 1], 0, 0];
    } else if (this.compCount === 3) {
      res = [this.data[offset], this.data[offset + 1], this.data[offset + 2], 0];
    } else {
      res = [this.data[offset], this.data[offset + 1], this.data[offset + 2], this.data[offset + 3]];
    }

    if (this.compressed) {
      for (let i = 0; i < this.compCount; i++) {
        res[i] *= this.compressScale;
        if (this.signed) {
          res[i] = Math.max(res[i], -1.0);
        }
      }
    }

    return res;
  }

  getLength (): number {
    return Math.round((this.length - this.offset) / this.stride);
  }
}

class GeometryVertexData {
  /**
   * 渲染开始索引
   */
  drawStart = 0;
  /**
   * 渲染索引数目
   */
  drawCount = 0;
  /**
   * 索引数组
   */
  index?: spec.TypedArray;
  /**
   * 位置数组
   */
  position!: AttributeArray;
  /**
   * 关节点数组
   */
  joint?: AttributeArray;
  /**
   * 权重数组
   */
  weight?: AttributeArray;
  /**
   * 绑定矩阵数组
   */
  bindMatrices: Matrix4[] = [];
}

/** 包围盒和三角形拾取使用同一份顶点布局。 */
function initGeometryVertexData (data: GeometryVertexData, geometry: Geometry, bindMatrices: Matrix4[]) {
  data.drawStart = 0;
  data.drawCount = Math.abs(geometry.getDrawCount());
  data.index = geometry.getIndexData();
  const positionLayout = getAttributeLayout(geometry, VertexElementType.Position)!;

  data.position = new AttributeArray();
  data.position.create(positionLayout, geometry.getAttributeData(VertexElementType.Position) as spec.TypedArray);

  const jointLayout = getAttributeLayout(geometry, VertexElementType.BlendIndices);
  const weightLayout = getAttributeLayout(geometry, VertexElementType.BlendWeights);

  if (jointLayout && weightLayout) {
    data.joint = new AttributeArray();
    data.joint.create(jointLayout, geometry.getAttributeData(VertexElementType.BlendIndices) as spec.TypedArray);
    data.weight = new AttributeArray();
    data.weight.create(weightLayout, geometry.getAttributeData(VertexElementType.BlendWeights) as spec.TypedArray);
  }
  data.bindMatrices = bindMatrices;
}

function readVertexPosition (
  data: GeometryVertexData, index: number, out: Vector3, vertex: Vector4,
  skinMatrix: Matrix4 | undefined, usage: 'bounds' | 'picking',
): Vector3 | null {
  const position = data.position.getData(index);

  if (!position) { return null; }

  // 包围盒使用原始位置作为蒙皮数据缺失或退化时的顶点位置。
  if (!skinMatrix || usage === 'bounds') {
    out.set(position[0], position[1], position[2]);
  }
  if (!skinMatrix) { return out; }

  const joints = data.joint?.getData(index);
  const weights = data.weight?.getData(index);

  if (!joints || !weights) { return out; }

  skinMatrix.setZero();
  for (let i = 0; i < 4; i++) {
    if (weights[i] === 0) { continue; }
    const joint = joints[i];

    if (usage === 'bounds' && (joint < 0 || joint >= data.bindMatrices.length)) { return out; }
    skinMatrix.addScaledMatrix(data.bindMatrices[joint], weights[i]);
  }

  vertex.set(position[0], position[1], position[2], 1);
  const skinned = skinMatrix.transformVector4(vertex);

  if (usage === 'picking' || Math.abs(skinned.w) > 1e-4) {
    const scale = 1 / skinned.w;

    out.set(skinned.x * scale, skinned.y * scale, skinned.z * scale);
  }

  return out;
}

/**
 * 几何包围盒代理类
 */
export class GeometryBoxProxy extends GeometryVertexData {
  /**
   * 创建函数，根据几何体和绑定矩阵数组
   * @param geometry - 几何体
   * @param bindMatrices - 绑定矩阵数组
   */
  create (geometry: Geometry, bindMatrices: Matrix4[]) {
    initGeometryVertexData(this, geometry, bindMatrices);
  }

  /**
   * 获取包围盒，如果有骨骼动画，需要先更新位置
   * @param box - 包围盒，会被修改
   * @returns 包围盒
   */
  getBoundingBox (box: Box3) {
    box.makeEmpty();
    const hasAnimation = this.joint !== undefined && this.weight !== undefined && this.bindMatrices.length > 0;
    const skinMatrix = hasAnimation ? new Matrix4() : undefined;
    const position = new Vector3();
    const vertex = new Vector4();
    const indexSet: Set<number> = new Set();

    if (this.index !== undefined) {
      for (let i = 0; i < this.drawCount; i++) {
        const j = this.drawStart + i;

        if (j < this.index.length) {
          indexSet.add(this.index[j]);
        }
      }
    } else {
      for (let i = 0; i < this.drawCount; i++) {
        indexSet.add(this.drawStart + i);
      }
    }

    indexSet.forEach(index => {
      const point = readVertexPosition(this, index, position, vertex, skinMatrix, 'bounds');

      if (point) { box.expandByPoint(point); }
    });

    return box;
  }
}

/**
 * 点击测试代理类，
 */
export class HitTestingProxy extends GeometryVertexData {
  /**
   * 是否双面
   */
  doubleSided = false;
  /**
   * 是否有动画
   */
  hasAnimation = false;
  /**
   * 蒙皮矩阵
   */
  skinMatrix = new Matrix4();

  /**
   * 创建对象，传入几何体、是否双面和绑定矩阵列表
   * @param geometry - 几何体
   * @param doubleSided - 是否双面
   * @param bindMatrices - 绑定矩阵列表
   */
  create (geometry: Geometry, doubleSided: boolean, bindMatrices: Matrix4[]) {
    initGeometryVertexData(this, geometry, bindMatrices);
    this.doubleSided = doubleSided;
    this.hasAnimation = this.joint !== undefined && this.weight !== undefined && this.bindMatrices.length > 0;
  }

  /**
   * 点击测试，返回射线参数值
   * @param rayOrigin - 射线原点
   * @param rayDirection - 射线方向
   * @returns 射线参数值或 undefined
   */
  getHitPoint (rayOrigin: Vector3, rayDirection: Vector3): number | undefined {
    let mint: number | undefined;
    const p0 = new Vector3(), p1 = new Vector3(), p2 = new Vector3();
    const q0 = new Vector4(), q1 = new Vector4(), q2 = new Vector4();
    const backfaceCulling = !this.doubleSided;

    for (let i = 0; i + 2 < this.drawCount; i += 3) {
      let i0 = this.drawStart + i;
      let i1 = this.drawStart + i + 1;
      let i2 = this.drawStart + i + 2;

      if (this.index !== undefined) {
        i0 = this.index[i0];
        i1 = this.index[i1];
        i2 = this.index[i2];
      }

      const r0 = this.getPosition(i0, p0, q0);
      const r1 = this.getPosition(i1, p1, q1);
      const r2 = this.getPosition(i2, p2, q2);

      if (!r0 || !r1 || !r2) {
        continue;
      }

      const t = RayTriangleTesting(rayOrigin, rayDirection, r0, r1, r2, backfaceCulling);

      if (t === undefined) {
        continue;
      }

      if (mint === undefined || mint > t) {
        mint = t;
      }
    }

    return mint;
  }

  /**
   * 获取顶点位置
   * @param index - 顶点索引
   * @param vec3 - 顶点位置，会被修改和返回
   * @param vec4 - 临时变量，用于骨骼动画时的计算
   * @returns 顶点位置
   */
  getPosition (index: number, vec3: Vector3, vec4: Vector4): Vector3 | null {
    return readVertexPosition(this, index, vec3, vec4, this.hasAnimation ? this.skinMatrix : undefined, 'picking');
  }
}

function getAttributeLayout (geometry: Geometry, name: string): AttributeLayout | undefined {
  const vertexBuffer = geometry.getVertexBuffer(name);

  if (!vertexBuffer) {
    return;
  }

  return {
    type: vertexBuffer.type,
    size: vertexBuffer.size,
    offset: vertexBuffer.byteOffset,
    stride: vertexBuffer.byteStride,
    normalize: vertexBuffer.normalized,
  };
}
