import * as spec from '@galacean/effects-specification';
import type { Component } from '../../../components';
import { effectsClass } from '../../../decorators';
import type { Constructor } from '../../../utils';
import { ActivationMixerPlayable } from '../playables/activation-mixer-playable';
import type { ClipEvaluationData, TrackMixerPlayable } from '../playables/track-mixer-playable';
import { TrackAsset } from '../track';

/**
 * 同一组件类型的所有轨道共用一个回调实例，组件的播放状态保存在组件上。
 * @hidden
 */
export abstract class ActivationTrackBehaviour<T extends Component> {
  /**
   * 从 component.item.time 读取应用片段结束行为后的局部时间（秒）。
   * @param elapsedTime - 从片段起点算起、未经循环或截断的时间（秒）
   */
  abstract onSampleTime (component: T, elapsedTime: number, clip: ClipEvaluationData): void;
}

@effectsClass(spec.DataType.ActivationTrack)
export class ActivationTrack extends TrackAsset {
  private static readonly behaviours = new Map<Constructor<Component>, ActivationTrackBehaviour<Component>>();

  /** @hidden */
  static registerBehaviour<T extends Component> (
    componentType: Constructor<T>,
    behaviourType: new () => ActivationTrackBehaviour<T>,
  ): void {
    this.behaviours.set(componentType, new behaviourType());
  }

  override createTrackMixer (): TrackMixerPlayable {
    const mixer = new ActivationMixerPlayable();

    mixer.behaviours = ActivationTrack.behaviours;

    return mixer;
  }
}
