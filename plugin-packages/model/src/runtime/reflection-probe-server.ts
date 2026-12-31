import { effectsClass, EngineServer } from '@galacean/effects';
import type { ReflectionProbeComponent } from '../plugin/reflection-probe-component';
import { ReflectionProbeMode, ReflectionProbeRefreshMode, ReflectionProbeTimeSlicingMode } from './reflection-probe-options';
import type { PSceneManager } from './scene';

/** @internal Each sequence has one or six face steps followed by two filter steps. */
export interface ReflectionProbeSlice {
  probe: ReflectionProbeComponent,
  scene: PSceneManager,
  faceSteps: number,
  step: number,
}

@effectsClass('ReflectionProbeServer')
export class ReflectionProbeServer extends EngineServer {
  private readonly scenes = new Set<PSceneManager>();
  private readonly immediate = new Map<ReflectionProbeComponent, PSceneManager>();
  private readonly timeSliced: ReflectionProbeSlice[] = [];
  private frame = 1;

  override onInit (): void {
    this.engine.on('contextrestored', this.invalidateCaptures);
  }

  add (scene: PSceneManager, probe: ReflectionProbeComponent): void {
    scene.reflectionProbes.add(probe);
    this.scenes.add(scene);
  }

  remove (scene: PSceneManager, probe: ReflectionProbeComponent): void {
    this.cancel(probe);
    scene.reflectionProbes.remove(probe);
    if (!scene.reflectionProbes.hasProbes) {
      this.scenes.delete(scene);
    }
  }

  schedule (probe: ReflectionProbeComponent, scene: PSceneManager, mode: ReflectionProbeTimeSlicingMode): number {
    if (mode === ReflectionProbeTimeSlicingMode.NoTimeSlicing) {
      this.immediate.set(probe, scene);
    } else {
      // Keep the face and mip steps in order even if a full refresh publishes in between.
      const faceSteps = mode === ReflectionProbeTimeSlicingMode.IndividualFaces ? 6 : 1;

      this.timeSliced.push({ probe, scene, faceSteps, step: 0 });
    }

    return this.frame;
  }

  cancel (probe: ReflectionProbeComponent): void {
    this.immediate.delete(probe);
    for (let i = this.timeSliced.length - 1; i >= 0; i--) {
      if (this.timeSliced[i].probe === probe) {
        this.timeSliced.splice(i, 1);
      }
    }
  }

  restartSlices (probe: ReflectionProbeComponent): void {
    for (const request of this.timeSliced) {
      if (request.probe === probe) {
        request.step = 0;
      }
    }
  }

  override onDraw (): void {
    for (const scene of this.scenes) {
      this.prepare(scene);
    }
    this.renderQueued();
  }

  /** Previews draw one scene outside the engine loop. */
  renderProbes (scene: PSceneManager): void {
    this.prepare(scene);
    this.renderQueued(scene);
  }

  private prepare (scene: PSceneManager): void {
    const probes = scene.reflectionProbes;

    for (const probe of probes.registeredProbes) {
      if (probe.mode === ReflectionProbeMode.Realtime && probe.refreshMode === ReflectionProbeRefreshMode.EveryFrame) {
        probe.renderProbe();
      }
    }
    probes.update();
  }

  /** Finish all immediate requests, then advance only the oldest sliced request. */
  private renderQueued (preview?: PSceneManager): void {
    for (const [probe, scene] of this.immediate) {
      if (!preview || preview === scene) {
        probe.updateCapture(scene, this.frame);
        this.immediate.delete(probe);
      }
    }
    for (let i = 0; i < this.timeSliced.length; i++) {
      const request = this.timeSliced[i];

      if (!preview || preview === request.scene) {
        if (request.probe.updateCapture(request.scene, this.frame, request)) {
          this.timeSliced.splice(i, 1);
        } else {
          request.step++;
        }

        break;
      }
    }
    this.frame++;
  }

  private readonly invalidateCaptures = (): void => {
    for (const scene of this.scenes) {
      for (const probe of scene.reflectionProbes.registeredProbes) {
        probe.invalidateCapture();
      }
    }
  };

  override onDispose (): void {
    this.engine.off('contextrestored', this.invalidateCaptures);
    this.immediate.clear();
    this.timeSliced.length = 0;
    this.scenes.clear();
  }
}
