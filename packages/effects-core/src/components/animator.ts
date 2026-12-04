import * as spec from '@galacean/effects-specification';
import type { AnimationGraphAsset, StateMachineNode } from '../plugins/animation-graph';
import { GraphInstance } from '../plugins/animation-graph';
import { Component } from './component.js';
import { effectsClass } from '../decorators';
import { VFXItem } from '../vfx-item';
import { ParticleSystem } from '../plugins/particle/particle-system';

/**
 * @since 2.6.0
 */
@effectsClass(spec.DataType.Animator)
export class Animator extends Component {
  /** Particle activation bindings restart on clip entry. @internal */
  static readonly supportsParticleClipRestart = true;

  private particleActivations = new Map<ParticleSystem, { owner: object, active: boolean }>();
  /**
   * @internal
   */
  graphInstance: GraphInstance | null = null;
  private graphAsset: AnimationGraphAsset | null = null;

  /**
   * 获取动画图实例
   * @returns 动画图实例，尚未初始化时返回 null
   * @hidden
   */
  getGraphInstance (): GraphInstance | null {
    return this.graphInstance;
  }

  /**
   * 设置布尔类型参数
   * @param name - 参数名
   * @param value - 参数值
   * @since 2.7.0
   */
  setBool (name: string, value: boolean) {
    if (this.graphInstance) {
      this.graphInstance.setBool(name, value);
    }
  }

  /**
   * 设置浮点类型参数
   * @param name - 参数名
   * @param value - 参数值
   * @since 2.7.0
   */
  setFloat (name: string, value: number) {
    if (this.graphInstance) {
      this.graphInstance.setFloat(name, value);
    }
  }

  /**
   * 设置触发器参数
   * @since 2.7.0
   * @param name - 参数名
   */
  setTrigger (name: string) {
    if (this.graphInstance) {
      this.graphInstance.setTrigger(name);
    }
  }

  /**
   * 重置触发器参数
   * @since 2.7.0
   * @param name - 参数名
   */
  resetTrigger (name: string) {
    if (this.graphInstance) {
      this.graphInstance.resetTrigger(name);
    }
  }

  /**
   * 获取状态机节点
   * @param machineName - 状态机名称
   * @since 2.7.0
   * @returns 状态机节点
   */
  getStateMachineNode (machineName: string): StateMachineNode | null {
    let result: StateMachineNode | null = null;

    if (this.graphInstance) {
      result = this.graphInstance.getStateMachineNode(machineName);
    }

    return result;
  }

  override onStart (): void {
    if (this.graphAsset) {
      this.graphInstance = new GraphInstance(this.graphAsset, this.item);
    }
  }

  override onUpdate (dt: number): void {
    if (!this.graphInstance) {
      return;
    }

    const result = this.graphInstance.evaluateGraph(dt / 1000);

    // Apply transform animation
    //-------------------------------------------------------------------------
    const animatedTransforms = this.graphInstance.skeleton.animatedTransforms;

    for (let i = 0; i < animatedTransforms.length; i++) {
      const position = result.pose.parentSpaceTransforms[i].position;
      const rotation = result.pose.parentSpaceTransforms[i].rotation;
      const scale = result.pose.parentSpaceTransforms[i].scale;
      const euler = result.pose.parentSpaceTransforms[i].euler;

      animatedTransforms[i].setPosition(position.x, position.y, position.z);
      animatedTransforms[i].setScale(scale.x, scale.y, scale.z);

      if (this.graphInstance.skeleton.useEuler) {
        animatedTransforms[i].setRotation(euler.x, euler.y, euler.z);
      } else {
        animatedTransforms[i].setQuaternion(rotation.x, rotation.y, rotation.z, rotation.w);
      }
    }

    // Apply property animation
    //-------------------------------------------------------------------------
    const floatAnimatedObjects = this.graphInstance.skeleton.floatAnimatedObjects;

    for (let i = 0; i < floatAnimatedObjects.length; i++) {
      const animatedObject = floatAnimatedObjects[i];
      const property = animatedObject.propertyName;

      animatedObject.directTarget[property] = result.pose.floatPropertyValues[i];

      if (animatedObject.target instanceof Component) {
        animatedObject.target.onApplyAnimationProperties();
      }
    }

    const colorAnimatedObjects = this.graphInstance.skeleton.colorAnimatedObjects;

    for (let i = 0; i < colorAnimatedObjects.length; i++) {
      const animatedObject = colorAnimatedObjects[i];
      const property = animatedObject.propertyName;

      animatedObject.directTarget[property] = result.pose.colorPropertyValues[i];

      if (animatedObject.target instanceof Component) {
        animatedObject.target.onApplyAnimationProperties();
      }
    }

    // A layer can stop contributing without emitting another activation owner.
    for (const [particle, previous] of this.particleActivations) {
      if (!particle.item) {
        this.particleActivations.delete(particle);
      } else if (!particle.item.isActive) {
        previous.active = false;
      }
    }

    // Restart only contributing particle bindings after the complete pose has been applied.
    for (const [i, owner] of result.pose.activationOwners) {
      const animatedObject = floatAnimatedObjects[i];
      const property = animatedObject.propertyName;

      if (owner && property === 'isActive' && animatedObject.target instanceof VFXItem) {
        const particle = animatedObject.target.getComponent(ParticleSystem);

        if (particle) {
          const active = animatedObject.target.isActive;
          const previous = this.particleActivations.get(particle);

          // Initialization and all transform/property bindings have to run before emission starts.
          if (!active) {
            if (previous) {
              previous.owner = owner;
              previous.active = false;
            }
          } else if ((previous?.owner !== owner || !previous.active) && particle.restart()) {
            this.particleActivations.set(particle, { owner, active });
          }
        }
      }
    }

    // Trigger animation events
    //-------------------------------------------------------------------------
    for (const eventReference of this.graphInstance.activeEvents) {
      const eventInfo = eventReference.data;
      const event = eventInfo.event;

      event.onEvent(this.item, eventReference);
    }
  }

  override fromData (data: spec.AnimatorData): void {
    super.fromData(data);
    this.graphAsset = this.findObject<AnimationGraphAsset>(data.graphAsset);
  }
}
