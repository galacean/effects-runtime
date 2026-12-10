import type { Player } from '@galacean/effects';
import { MeshComponent } from '../plugin/mesh-component';

/**
 * 获取播放器关联的 GPU 信息
 * @param player - 播放器
 * @returns
 */
export function getRendererGPUInfo (player: Player) {
  const instance = player.gpuCapability;

  return JSON.stringify(instance, undefined, 2);
}

/**
 * 获取播放器中已开始运行的网格组件
 * @param player - 播放器
 * @returns
 */
export function getMeshComponents (player: Player) {
  const meshList: MeshComponent[] = [];

  const composition = player.getCompositions()[0];

  composition?.items.forEach(item => {
    const meshComponent = item.getComponent(MeshComponent);

    if (meshComponent?.sceneManager) {
      meshList.push(meshComponent);
    }
  });

  return meshList;
}
