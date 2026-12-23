import { UpdateModes } from '../../components';
import type { Texture2DSourceOptionsVideo } from '../../texture';
import type { SpriteComponent } from './sprite-item';

/** @internal */
export class SpriteAnimation {
  /** @internal */
  time = 0;
  /** @internal */
  duration = 1;
  /** @internal */
  updateMode = UpdateModes.EveryUpdate;

  constructor (private readonly component: SpriteComponent) {}

  /** @internal */
  update (dt: number): void {
    const time = this.getPlaybackTime();

    this.updateVideo(time);
    if (this.updateMode === UpdateModes.EveryUpdate) {
      this.applyFrame(time);
      this.time = time + dt / 1000;
    }
  }

  /** @internal */
  sampleFrame (time: number): void {
    this.time = time;
    this.applyFrame(this.getPlaybackTime());
  }

  /** @internal */
  reset (): void {
    this.time = 0;
    this.component.frame = 0;
  }

  private getPlaybackTime (): number {
    const { time, duration } = this;

    if (time > duration && (this.component.textureSheetAnimation?.loop ?? true)) {
      return duration > 0 ? time % duration : 0;
    }

    return time;
  }

  private applyFrame (time: number): void {
    const sheet = this.component.textureSheetAnimation;

    // 未开启动画的图层保留手动指定的帧。
    if (sheet?.animate) {
      const total = sheet.total || sheet.row * sheet.col;
      const progress = time > 0 ? Math.min(time / this.duration, 1) : 0;

      this.component.frame = Math.round(progress * (total - 1));
    }
  }

  private updateVideo (time: number): void {
    const texture = this.component.renderer.texture;
    const { video } = texture.source as Texture2DSourceOptionsVideo;

    if (video) {
      if (time === 0) {
        video.pause();
      } else {
        video.play().catch(e => {
          this.component.engine.renderErrors.add(e);
        });
      }
      texture.uploadCurrentVideoFrame();
    }
  }
}
