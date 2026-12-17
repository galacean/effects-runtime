/* eslint-disable @typescript-eslint/no-extraneous-class */
import { type Component, type Composition, type Constructor, VFXItem } from '@galacean/effects';

/** 创建 VFXItem、挂载组件并加入合成的底层工厂。 */
export class VFXItemFactory {
  /**
   * 创建并挂载 VFXItem。
   * @param composition 目标合成
   * @param parent 父元素
   * @param name 元素名称
   * @param types 待挂载的组件类型
   * @returns 新建的 VFXItem
   */
  static createVFXItem (
    composition: Composition,
    parent: VFXItem | null = null,
    name = 'NewVFXItem',
    ...types: Constructor<Component>[]
  ): VFXItem {
    return VFXItemFactory.createWithInitializer(composition, parent, name, item => {
      for (const type of types) {
        item.addComponent(type);
      }
    });
  }

  /** @internal 挂载到正在播放的合成会立即触发组件生命周期，需先完成初始化。 */
  static createWithInitializer (
    composition: Composition,
    parent: VFXItem | null,
    name: string,
    initialize: (item: VFXItem) => void,
  ): VFXItem {
    const vfxItem = new VFXItem(composition.engine);

    vfxItem.name = name;
    try {
      initialize(vfxItem);
      if (parent) {
        vfxItem.setParent(parent);
      } else {
        composition.addItem(vfxItem);
      }
    } catch (error) {
      vfxItem.dispose();
      throw error;
    }

    return vfxItem;
  }
}
