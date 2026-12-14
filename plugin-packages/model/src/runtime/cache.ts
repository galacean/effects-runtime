import type { Mesh, TextureSourceOptions, RenderPass, Engine } from '@galacean/effects';
import { Texture } from '@galacean/effects';
import type { PMaterialBase } from './material';
import { PMaterialSkyboxFilter } from './skybox';
import { WebGLHelper, MeshHelper } from '../utility/plugin-helper';

/**
 * 合成缓存类，负责管理插件 WebGL 相关资源加载和创建
 */
export class CompositionCache {
  private meshCache: Map<string, Mesh>;
  private textureCache: Map<string, Texture>;

  constructor (private engine: Engine) {
    this.meshCache = new Map();
    this.textureCache = new Map();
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
    this.meshCache.forEach(mesh => {
      WebGLHelper.deleteMesh(mesh);
    });
    this.meshCache.clear();
    //
    this.textureCache.forEach(texture => {
      WebGLHelper.deleteTexture(texture);
    });
    this.textureCache.clear();
  }

  /** 保留兼容接口，渲染 Pass 由 RendererFeature 管理。 */
  getRenderPasses (): RenderPass[] {
    return [];
  }
}
