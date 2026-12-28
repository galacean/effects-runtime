import type { Composition, Scene } from '@galacean/effects';
import { logger, Plugin } from '@galacean/effects';
import { adaptSceneFFDForDevice } from './reduction';

export class FFDLoader extends Plugin {
  override name = 'ffd';

  /**
   * 合成实例化前，根据目标设备 Vertex Uniform 容量对场景中的 FFD 组件执行设备自适应降阶
   * （同时覆盖静态控制点与动态控制点动画轨道重建），避免污染原始 scene.jsonScene。
   */
  override onCompositionCreating (composition: Composition, scene?: Scene): void {
    if (!scene?.objectsDataCache || scene.objectsDataCache.size === 0) {
      return;
    }

    const maxVertexUniforms = composition.engine.displayServer?.renderingDevice?.gpuCapability?.detail?.maxVertexUniforms;

    if (typeof maxVertexUniforms !== 'number' || !Number.isFinite(maxVertexUniforms)) {
      return;
    }

    adaptSceneFFDForDevice(scene.objectsDataCache, maxVertexUniforms, {
      logger: message => logger.warn(message),
    });
  }
}
