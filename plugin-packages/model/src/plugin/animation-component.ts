import type { VFXItem } from '@galacean/effects';
import { AnimationClip, Component, effectsClass, spec } from '@galacean/effects';
import type { AnimationComponentData } from '../index';
import { MeshComponent } from './mesh-component';

/**
 * 插件动画组件类，支持 3D 动画能力
 * @since 2.0.0
 */
@effectsClass(spec.DataType.AnimationComponent)
export class AnimationComponent extends Component {
  /**
   * 参数
   */
  data?: AnimationComponentData;

  elapsedTime = 0;
  animation = -1;
  clips: LoopingAnimationClip[] = [];

  override onStart (): void {
    this.elapsedTime = 0;
  }

  /**
   * 组件更新，更新内部对象状态
   * @param dt - 更新间隔
   */
  override onUpdate (dt: number): void {
    this.elapsedTime += dt * 0.001;
    if (this.animation >= 0 && this.animation < this.clips.length) {
      this.clips[this.animation].sampleAnimation(this.item, this.elapsedTime);
    }
  }

  /**
   * 反序列化，记录传入参数
   * @param data - 组件参数
   */
  override fromData (data: AnimationComponentData): void {
    super.fromData(data);
    this.data = data;
    //
    this.name = data.name ?? '<empty>';
    this.animation = data.animation ?? -1;
    this.disposeClips();
    for (const clipData of data.animationClips) {
      const clipObj = new LoopingAnimationClip(this.engine);
      const animationClip = this.findObject<AnimationClip>(clipData);

      clipObj.setFromAnimationClip(animationClip);
      this.clips.push(clipObj);
    }
  }

  override dispose (): void {
    this.disposeClips();
    super.dispose();
  }

  private disposeClips (): void {
    for (const clip of this.clips) {
      clip.dispose();
    }
    this.clips.length = 0;
  }
}

class LoopingAnimationClip extends AnimationClip {
  path2Node: Record<string, VFXItem> = {};

  override sampleAnimation (vfxItem: VFXItem, time: number) {
    const duration = this.duration;
    const life = Math.max(0, time) % duration;

    for (const curve of this.positionCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      target?.transform.setPosition(value.x, value.y, value.z);
    }

    for (const curve of this.rotationCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      target?.transform.setQuaternion(value.x, value.y, value.z, value.w);
    }

    for (const curve of this.scaleCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      target?.transform.setScale(value.x, value.y, value.z);
    }

    for (const curve of this.floatCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      if (curve.className === (spec.DataType.MeshComponent as string) || curve.className === 'ModelMeshComponent') {
        const component = target?.getComponent(MeshComponent);

        if (component) {
          const properties = curve.property.split('.');

          setProperty(component, properties, value);
        } else {
          console.error('Can\'t find mesh component.');
        }
      } else {
        console.warn(`Ignore curve: className ${curve.className}.`);
      }
    }
  }

  setFromAnimationClip (clip: AnimationClip) {
    this.duration = clip.duration;
    this.positionCurves = clip.positionCurves.slice();
    this.rotationCurves = clip.rotationCurves.slice();
    this.scaleCurves = clip.scaleCurves.slice();
    this.floatCurves = clip.floatCurves.slice();
  }

  getTargetItem (rootItem: VFXItem, path: string) {
    if (this.path2Node[path]) {
      return this.path2Node[path];
    }

    let target = rootItem;
    const nameList = path.split('/');

    for (const name of nameList) {
      let findTag = false;

      for (const child of target.children) {
        if (child.name === name) {
          target = child;
          findTag = true;

          break;
        }
      }
      if (!findTag) {
        throw new Error(`Can't find path in tree ${rootItem.id}, ${path}.`);
      }
    }

    this.path2Node[path] = target;

    return target;
  }
}

function setProperty<T> (obj: Object, properties: string[], value: T) {
  const len = properties.length;
  let current: any = obj;

  for (let i = 0; i < len - 1; i++) {
    const propName = properties[i];

    if (!(propName in current) || typeof current[propName] !== 'object') {
      console.error(`Invalid properties ${properties}.`);

      return;
    }
    current = current[propName];
  }

  current[properties[len - 1]] = value;
}
