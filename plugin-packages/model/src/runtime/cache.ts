import type { Mesh, Geometry, TextureSourceOptions, RenderPass, spec, Engine } from '@galacean/effects';
import { Texture, glContext, TextureSourceType, loadImage } from '@galacean/effects';
import type { PMaterialBase } from './material';
import { PMaterialSkyboxFilter } from './skybox';
import { WebGLHelper, MeshHelper, PluginHelper } from '../utility/plugin-helper';
import { brdfLutDataURL } from './brdf-lut';

/**
 * 合成缓存类，负责管理插件 WebGL 相关资源加载和创建
 */
export class CompositionCache {
  // 模型环境光照使用的 BRDF 查询纹理
  private brdfLutTexture?: Texture;
  //
  private meshCache: Map<string, Mesh>;
  private textureCache: Map<string, Texture>;
  private geometryCache: Map<string, Geometry>;
  private renderPassCache: Map<string, RenderPass>;
  //
  private static brdfLutTexOptions?: TextureSourceOptions;

  /**
   * 加载静态的纹理数据
   * @returns
   */
  static async loadStaticResources () {
    if (this.brdfLutTexOptions !== undefined) {
      // 避免重复创建
      return;
    }

    const brdfLutImage = await loadImage(brdfLutDataURL);

    this.brdfLutTexOptions = {
      name: 'brdfLut',
      wrapS: glContext.CLAMP_TO_EDGE,
      wrapT: glContext.CLAMP_TO_EDGE,
      magFilter: glContext.LINEAR,
      minFilter: glContext.LINEAR,
      anisotropic: 1,
      sourceType: TextureSourceType.image,
      image: brdfLutImage,
      isRGBD: true,
      generateMipmap: false,
      flipY: false,
      premultiplyAlpha: false,
    };
  }

  constructor (private engine: Engine) {
    this.meshCache = new Map();
    this.textureCache = new Map();
    this.geometryCache = new Map();
    this.renderPassCache = new Map();
  }

  /**
   * 缓存模型光照需要的 BRDF 查询纹理
   */
  setup () {
    if (this.brdfLutTexture === undefined || this.brdfLutTexture.isDestroyed) {
      if (CompositionCache.brdfLutTexOptions === undefined) {
        // A Composition can be created and played directly without going through
        // the player's asynchronous asset-loading lifecycle. In that case the
        // optional BRDF LUT is not ready yet, but non-PBR content can still run.
        return;
      }
      //
      const brdfLutTextureName = 'brdfLutTexture';

      this.brdfLutTexture = Texture.create(this.engine, CompositionCache.brdfLutTexOptions);
      this.deleteTexture(brdfLutTextureName);
      this.setTexture(brdfLutTextureName, this.brdfLutTexture);
    }
  }

  /**
   * 获取缓存的纹理对象
   * @param name - 名称
   * @returns 纹理对象
   */
  getTexture (name: string): Texture | undefined {
    return this.textureCache.get(name);
  }

  /**
   * 设置纹理对象缓存
   * @param name - 名称
   * @param tex - 纹理对象
   */
  setTexture (name: string, tex: Texture) {
    this.textureCache.set(name, tex);
  }

  /**
   * 获取或者创建纹理对象
   * @param name - 名称
   * @param options - 纹理参数
   * @returns 纹理对象
   */
  getOrCreateTexture (name: string, options: TextureSourceOptions): Texture {
    const tex = this.textureCache.get(name);

    if (tex !== undefined) {
      return tex;
    }
    const newTex = Texture.create(this.engine, options);

    this.textureCache.set(name, newTex);

    return newTex;
  }

  /**
   * 根据名称删除纹理对象
   * @param name - 名称
   * @returns 是否删除成功
   */
  deleteTexture (name: string): boolean {
    const tex = this.textureCache.get(name);

    if (tex !== undefined) {
      tex.dispose();
    }

    return this.textureCache.delete(name);
  }

  /**
   * 获取或者创建几何体
   * @param name - 名称
   * @param geomJson - 几何体参数
   * @param bins - 几何体数据
   * @returns 几何体
   */
  getOrCreateGeometry (name: string, geomJson: spec.GeometryOptionsJSON, bins: ArrayBuffer[]): Geometry {
    const cachedGeom = this.geometryCache.get(name);

    if (cachedGeom !== undefined) {
      return cachedGeom;
    }

    const geom = PluginHelper.createGeometry(this.engine, geomJson, bins);

    this.geometryCache.set(name, geom);

    return geom;
  }

  getSkyboxMesh (): Mesh {
    const name = 'SkyboxFilterPlane';
    const mesh = this.meshCache.get(name);

    if (mesh) { return mesh; }

    const material = new PMaterialSkyboxFilter();

    material.build();

    return this.getFilterMesh(name, material);
  }

  /**
   * 获取滤波 Mesh
   * @param name - 名称
   * @param material - 材质
   * @returns
   */
  getFilterMesh (name: string, material: PMaterialBase): Mesh {
    const cachedMesh = this.meshCache.get(name);

    if (cachedMesh !== undefined) {
      return cachedMesh;
    }

    const mesh = MeshHelper.createFilterMesh(this.engine, name, material);

    this.meshCache.set(name, mesh);

    return mesh;
  }

  /**
   * 销毁缓存，释放所有缓存的对象
   */
  dispose () {
    // @ts-expect-error
    this.engine = null;
    this.brdfLutTexture = undefined;
    this.meshCache.forEach(mesh => {
      WebGLHelper.deleteMesh(mesh);
    });
    this.meshCache.clear();
    //
    this.textureCache.forEach(texture => {
      WebGLHelper.deleteTexture(texture);
    });
    this.textureCache.clear();
    //
    this.geometryCache.forEach(geometry => {
      WebGLHelper.deleteGeometry(geometry);
    });
    this.geometryCache.clear();
    //
    this.renderPassCache.forEach(pass => {
      WebGLHelper.deleteRenderPass(pass);
    });
    this.renderPassCache.clear();
  }

  /**
   * 获取所有的渲染 Pass
   * @returns
   */
  getRenderPasses (): RenderPass[] {
    const resList: RenderPass[] = [];

    this.renderPassCache.forEach(pass => {
      resList.push(pass);
    });

    return resList;
  }

  /**
   * 获取纹理对象，用户 IBL 渲染
   * @returns
   */
  getBrdfLutTexture (): Texture | undefined {
    return this.brdfLutTexture;
  }

}
