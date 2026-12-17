import type { ClipEvaluationData } from '@galacean/effects';
import { ActivationTrack, ActivationTrackBehaviour, decimalEqual, spec, UpdateModes } from '@galacean/effects';
import { SpineComponent } from './spine-component';

/** @internal */
class SpineActivationBehaviour extends ActivationTrackBehaviour<SpineComponent> {
  override onSampleTime (component: SpineComponent, elapsedTime: number, clip: ClipEvaluationData): void {
    component.updateMode = UpdateModes.Manual;
    let time = component.item.time;

    if (clip.endBehavior === spec.EndBehavior.restart && component.getActiveAnimation()?.length === 1) {
      const state = component.getAnimationState();
      const entry = state.getCurrent(0);

      // 周期一致时由动作自身循环，让骨架的物理模拟时间连续推进。
      if (entry?.loop && decimalEqual(entry.animationEnd - entry.animationStart, clip.duration * state.timeScale * entry.timeScale)) {
        time = elapsedTime;
      }
    }
    component.setAnimationTime(time);
  }
}

// TODO：后续编辑器加入独立的 Spine 轨道。
ActivationTrack.registerBehaviour(SpineComponent, SpineActivationBehaviour);
