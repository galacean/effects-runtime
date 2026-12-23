import { EffectComponent, UpdateModes } from '../../components';
import { ParticleSystem } from '../particle/particle-system';
import { SpriteComponent } from '../sprite/sprite-item';
import { ActivationTrack, ActivationTrackBehaviour } from './tracks/activation-track';

/** @internal */
export class ParticleActivationBehaviour extends ActivationTrackBehaviour<ParticleSystem> {
  override onSampleTime (component: ParticleSystem): void {
    const time = component.item.time;

    if (time < component.time) {
      component.reset();
    }

    // 粒子停止或循环时，simulate 不一定会递增组件自身的时间。
    const maxSimulateTime = 0.016;
    let simulatedTime = component.time;

    while (simulatedTime + maxSimulateTime < time) {
      component.simulate(maxSimulateTime);
      simulatedTime += maxSimulateTime;
    }
    component.simulate(time - simulatedTime);
  }
}

/** @internal */
export class SpriteActivationBehaviour extends ActivationTrackBehaviour<SpriteComponent> {
  override onSampleTime (component: SpriteComponent): void {
    const { animation } = component;

    animation.updateMode = UpdateModes.Manual;
    animation.sampleFrame(component.item.time);
  }
}

/** @internal */
export class EffectActivationBehaviour extends ActivationTrackBehaviour<EffectComponent> {
  override onSampleTime (component: EffectComponent): void {
    component.updateMode = UpdateModes.Manual;
    component.time = component.item.time;
  }
}

ActivationTrack.registerBehaviour(ParticleSystem, ParticleActivationBehaviour);
ActivationTrack.registerBehaviour(SpriteComponent, SpriteActivationBehaviour);
ActivationTrack.registerBehaviour(EffectComponent, EffectActivationBehaviour);
