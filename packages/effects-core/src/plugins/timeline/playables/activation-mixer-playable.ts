import type { Component } from '../../../components';
import type { Constructor } from '../../../utils';
import type { VFXItem } from '../../../vfx-item';
import type { FrameContext } from '../playable';
import type { CacheDataManager } from '../cache-data-manager';
import type { ActivationTrackBehaviour } from '../tracks/activation-track';
import { TrackMixerPlayable } from './track-mixer-playable';

export class ActivationMixerPlayable extends TrackMixerPlayable {
  /** @internal */
  behaviours: ReadonlyMap<Constructor<Component>, ActivationTrackBehaviour<Component>>;

  constructor () {
    super();
    this.allowEmptySegments = true;
  }

  override evaluate (segmentId: number, boundItem: VFXItem | undefined, context: FrameContext, cache: CacheDataManager): void {
    if (!boundItem) {
      return;
    }
    const active = this.hasActiveClip(segmentId);

    boundItem.transform.setValid(active);
    boundItem.setActive(active);

    if (!active) {
      return;
    }
    // 片段依次写入 boundItem.time，取最后一个片段对应的起点。
    const { clips } = this.getSegment(segmentId);
    const clip = clips[clips.length - 1];
    const elapsedTime = context.time - clip.start;

    for (const componentType of this.behaviours.keys()) {
      const component = boundItem.getComponent(componentType);

      if (component?.enabled) {
        const behaviour = this.behaviours.get(componentType)!;

        behaviour.onSampleTime(component, elapsedTime, clip);
      }
    }
  }
}
