import type { DataAsset } from '@galacean/effects';
import { BillboardComponent, effectsClass, PLAYER_OPTIONS_ENV_EDITOR, RendererComponent, spec } from '@galacean/effects';
import { AudioPlayer } from './audio-player';

@effectsClass(spec.DataType.AudioComponent)
export class AudioComponent extends RendererComponent {
  audioPlayer: AudioPlayer;
  private isPlaying = false;
  private billboard?: BillboardComponent;

  override onAwake (): void {
    super.onAwake();

    if (this.engine.env === PLAYER_OPTIONS_ENV_EDITOR) {
      this.billboard = this.item.addComponent(BillboardComponent);
      this.billboard.isVisualizationComponent = true;
      this.billboard.icon = 'audio';
    }

    this.item.composition?.on('play', (option: { time: number }) => {
      this.audioPlayer.setMuted(false);
      if (this.item.time <= 0) {return;}
      this.audioPlayer.setCurrentTime(this.item.time);
      this.audioPlayer.play();
      this.isPlaying = true;
    });

    this.item.composition?.on('pause', () => {
      this.audioPlayer.setMuted(true);
      this.audioPlayer.pause();
      this.isPlaying = false;
    });

    this.item.composition?.on('goto', (option: { time: number }) => {
      this.audioPlayer.setMuted(true);
      this.audioPlayer.setCurrentTime(this.item.time);
    });
  }

  override onUpdate (dt: number): void {
    super.onUpdate(dt);

    const { time, duration, endBehavior } = this.item;

    if (time > 0 && this.isPlaying == false) {
      this.audioPlayer.play();
      this.isPlaying = true;
    }

    this.audioPlayer.setOptions({
      duration,
      endBehavior,
    });
  }

  override fromData (data: spec.AudioComponentData): void {
    super.fromData(data);

    const { options } = data;
    const { playbackRate = 1, muted = false, volume = 1 } = options;
    let audio: AudioBuffer | HTMLAudioElement | undefined = undefined;

    if (options.audio) {
      const audioAsset = this.findObject<DataAsset<HTMLAudioElement | AudioBuffer>>(options.audio);

      audio = audioAsset.data;
    }

    this.audioPlayer = new AudioPlayer(this.engine, audio);
    this.audioPlayer.pause();
    this.setPlaybackRate(playbackRate);
    this.setMuted(muted);
    this.setVolume(volume);
  }

  /**
   * 设置音频资源
   * @param audio - 音频资源
   */
  setAudioSource (audio: HTMLAudioElement | AudioBuffer): void {
    this.audioPlayer.setAudioSource(audio);
  }

  /**
   * 设置音量
   * @param volume - 音量
   */
  setVolume (volume: number): void {
    this.audioPlayer.setVolume(volume);
  }

  /**
   * 获取当前音频的播放时刻
   */
  getCurrentTime (): number {
    return this.audioPlayer.getCurrentTime();
  }

  /**
   * 设置是否静音
   * @param muted - 是否静音
   */
  setMuted (muted: boolean): void {
    this.audioPlayer.setMuted(muted);
  }

  /**
   * 设置是否循环播放
   * @param loop - 是否循环播放
   */
  setLoop (loop: boolean): void {
    this.audioPlayer.setLoop(loop);
  }

  /**
   * 设置播放速率
   * @param rate - 播放速率
   */
  setPlaybackRate (rate: number): void {
    this.audioPlayer.setPlaybackRate(rate);
  }

  override onDisable (): void {
    super.onDisable();

    this.audioPlayer.pause();
  }

  override onDestroy (): void {
    this.billboard?.dispose();
    this.billboard = undefined;
  }

  override dispose (): void {
    super.dispose();

    this.audioPlayer.dispose();
  }
}
