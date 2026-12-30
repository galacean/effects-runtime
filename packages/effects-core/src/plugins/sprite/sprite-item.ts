import { Color } from '@galacean/effects-math/es/core/color';
import * as spec from '@galacean/effects-specification';
import { ColorPlayable } from '../../animation';
import { effectsClass } from '../../decorators';
import type { Engine } from '../../engine';
import type { ClipPlayable } from '../timeline/playable';
import { TimelineClip } from '../timeline/timeline-clip';
import type { Geometry } from '../../render';
import { BufferUsage, VertexElementType } from '../../render';
import { rotateVec2 } from '../../shape';
import { MaskableGraphic } from '../../components';
import type { Sprite } from './sprite';
import { SpriteRotation } from './sprite';
import { SpriteAnimation } from './sprite-animation';

/**
 * 图层元素基础属性, 经过处理后的 spec.SpriteContent.options
 */
export type SpriteItemOptions = {
  startColor: spec.vec4,
  renderLevel?: spec.RenderLevel,
};

let seed = 0;

@effectsClass(spec.DataType.SpriteColorPlayableAsset)
export class SpriteColorPlayableAsset extends TimelineClip {
  data: spec.SpriteColorPlayableAssetData;

  override createPlayable (): ClipPlayable {
    const spriteColorPlayable = new ColorPlayable();

    spriteColorPlayable.create(this.data);

    return spriteColorPlayable;
  }

  override fromData (data: spec.SpriteColorPlayableAssetData): void {
    super.fromData(data);
    this.data = data;
  }
}

/**
 * Sprite component class
 */
@effectsClass(spec.DataType.SpriteComponent)
export class SpriteComponent extends MaskableGraphic {
  /** @internal */
  readonly animation = new SpriteAnimation(this);

  /** @hidden */
  textureSheetAnimation?: spec.TextureSheetAnimation;

  /**
   * 引用的 Sprite 资产（纹理 + 归一化 UV 矩形 + rotation），渲染唯一数据源。
   */
  protected _sprite: Sprite;

  private _frame = 0;
  private uvDirty = true;

  /** @hidden */
  get time (): number {
    return this.animation.time;
  }

  /** @hidden */
  set time (value: number) {
    this.animation.time = value;
  }

  /** @hidden */
  get duration (): number {
    return this.animation.duration;
  }

  /** @hidden */
  set duration (value: number) {
    this.animation.duration = value;
  }

  /**
   * 雪碧图中当前显示的帧，从 0 开始，按行排列。
   * @internal
   */
  get frame (): number {
    return this._frame;
  }

  /** @internal */
  set frame (value: number) {
    if (this._frame !== value) {
      this._frame = value;
      this.uvDirty = true;
    }
  }

  /**
   * 当前 Sprite 资产。设置时同步纹理、重绑 _MainTex 并重建几何体 UV。
   * @since 2.10.0
   */
  get sprite (): Sprite {
    return this._sprite;
  }

  set sprite (sprite: Sprite) {
    this.applySpriteToRenderer(sprite);
    this.updateGeometry(this.geometry);
  }

  constructor (engine: Engine, props?: spec.SpriteComponentData) {
    super(engine);

    this.name = 'MSprite' + seed++;
    if (props) {
      this.fromData(props);
    }
  }

  override onUpdate (dt: number): void {
    this.animation.update(dt);
  }

  /** @hidden */
  override onPreRender (): void {
    super.onPreRender();

    if (this.uvDirty) {
      this.updateFrameUV();
      this.uvDirty = false;
    }
  }

  override onDisable (): void {
    super.onDisable();
    this.animation.reset();
  }

  private updateFrameUV (): void {
    const sheet = this.textureSheetAnimation;

    if (!sheet) {
      return;
    }
    const [x, y, width, height] = this.sprite?.rect ?? [0, 0, 1, 1];
    const column = this.frame % sheet.col;
    const row = Math.floor(this.frame / sheet.col);
    const frameWidth = width / sheet.col;
    const frameHeight = height / sheet.row;
    const offset = this.material.getVector4('_TexOffset');

    // 帧从左上角开始排列，图集旋转时交换两轴。
    if (this.sprite?.rotation === SpriteRotation.Rotate90) {
      offset?.set(x + row * frameHeight, y + column * frameWidth, frameHeight, frameWidth);
    } else {
      offset?.set(x + column * frameWidth, y + (sheet.row - 1 - row) * frameHeight, frameWidth, frameHeight);
    }
  }

  protected updateGeometry (geometry: Geometry) {
    this.uvDirty = true;

    const sprite = this.sprite;
    // sprite 缺省时按整图 [0,0,1,1] 不旋转处理，等价旧默认 splits=[[0,0,1,1,0]]。
    const flip = sprite?.rotation ?? SpriteRotation.None;
    const rect = sprite?.rect ?? [0, 0, 1, 1];
    const [x, y, w, h] = this.textureSheetAnimation
      ? [0, 0, 1, 1]
      : [rect[0], rect[1], rect[2], rect[3]];
    const isRotate90 = flip === SpriteRotation.Rotate90;
    const width = isRotate90 ? h : w;
    const height = isRotate90 ? w : h;
    const angle = isRotate90 ? -Math.PI / 2 : 0;

    const aUV = geometry.getAttributeData(VertexElementType.TexCoord0);
    const aPos = geometry.getAttributeData(VertexElementType.Position);
    const indices = geometry.getIndexData();

    const tempPosition: spec.vec2 = [0, 0];

    if (aUV && aPos && indices) {
      const vertexCount = aUV.length / 2;

      for (let i = 0; i < vertexCount; i++) {
        const positionOffset = i * 3;
        const uvOffset = i * 2;
        const positionX = aPos[positionOffset];
        const positionY = aPos[positionOffset + 1];

        tempPosition[0] = positionX;
        tempPosition[1] = positionY;
        rotateVec2(tempPosition, tempPosition, angle);

        aUV[uvOffset] = (tempPosition[0] + 0.5) * width + x;
        aUV[uvOffset + 1] = (tempPosition[1] + 0.5) * height + y;
      }

      this.updateAttributeData(VertexElementType.Position, aPos.slice(), 3);
      this.updateAttributeData(VertexElementType.TexCoord0, aUV.slice(), 2);
      this.geometry.setIndexData(indices.slice());
      this.geometry.setDrawCount(indices.length);
    }

    this.geometry.subMeshes.length = 0;
    for (const subMesh of geometry.subMeshes) {
      this.geometry.subMeshes.push({
        offset: subMesh.offset,
        indexCount: subMesh.indexCount,
        vertexCount: subMesh.vertexCount,
      });
    }
  }

  override fromData (data: spec.SpriteComponentData): void {
    super.fromData(data);  // MaskableGraphic: 设 renderer.texture（whiteTexture 或 data.renderer.texture）、_MainTex、_Color

    // 单 split / 新数据流：引用 Sprite 资产，渲染读 this.sprite
    if (data.sprite) {
      const sprite = this.findObject<Sprite>(data.sprite);

      if (sprite) {
        this.applySpriteToRenderer(sprite);
      }
    }

    this.textureSheetAnimation = data.textureSheetAnimation;
    this.animation.duration = data.duration ?? this.item.duration;
    this._frame = 0;

    const geometry = data.geometry ? this.findObject<Geometry>(data.geometry) : this.defaultGeometry;
    const splits = data.splits;

    if (splits && splits.length > 1) {
      // 原有打包纹理拆分逻辑（多 split，2x2 纹理打包），保留向后兼容；
      // 不依赖组件 splits 字段，直接用 data.splits。
      this.updateGeometryFromMultiSplit(splits);
    } else {
      this.updateGeometry(geometry);
    }

    this.interaction = data.interaction;

    const startColor = data.options.startColor || [1, 1, 1, 1];

    this.material.setColor('_Color', new Color().setFromArray(startColor));
  }

  /**
   * 应用 Sprite 资产到渲染器：同步纹理并重绑 _MainTex。不重建几何体。
   * fromData（后续自行 updateGeometry）与 sprite setter（随后 updateGeometry）共用。
   * 直接写 _sprite，避免经 setter 触发 updateGeometry。
   */
  protected applySpriteToRenderer (sprite: Sprite): void {
    this._sprite = sprite;
    this.renderer.texture = sprite.texture;
    this.material.setTexture('_MainTex', sprite.texture);
  }

  /**
   * @deprecated
   * 原有打包纹理拆分逻辑，仅在老数据 splits.length>1（2x2 纹理打包）时使用，保留向后兼容。
   * 不依赖组件状态，splits 由参数传入（同时存在帧动画与多 split 的数据不存在）。
   */
  protected updateGeometryFromMultiSplit (splits: spec.SplitParameter[]) {
    const sx = 1, sy = 1;
    const geometry = this.defaultGeometry;

    const originData = [-.5, .5, -.5, -.5, .5, .5, .5, -.5];
    const aUV = [];
    const index = [];
    const position = [];
    const col = 2;
    const row = 2;

    for (let x = 0; x < col; x++) {
      for (let y = 0; y < row; y++) {
        const base = (y * 2 + x) * 4;
        const split: number[] = splits[y * 2 + x] as number[];

        const texOffset = split[4] ? [0, 0, 1, 0, 0, 1, 1, 1] : [0, 1, 0, 0, 1, 1, 1, 0];
        const dw = ((x + x + 1) / col - 1) / 2;
        const dh = ((y + y + 1) / row - 1) / 2;
        const tox = split[0];
        const toy = split[1];
        const tsx = split[4] ? split[3] : split[2];
        const tsy = split[4] ? split[2] : split[3];
        const origin = [
          originData[0] / col + dw,
          originData[1] / row + dh,
          originData[2] / col + dw,
          originData[3] / row + dh,
          originData[4] / col + dw,
          originData[5] / row + dh,
          originData[6] / col + dw,
          originData[7] / row + dh,
        ];

        aUV.push(
          texOffset[0] * tsx + tox, texOffset[1] * tsy + toy,
          texOffset[2] * tsx + tox, texOffset[3] * tsy + toy,
          texOffset[4] * tsx + tox, texOffset[5] * tsy + toy,
          texOffset[6] * tsx + tox, texOffset[7] * tsy + toy,
        );
        position.push((origin[0]) * sx, (origin[1]) * sy, 0.0,
          (origin[2]) * sx, (origin[3]) * sy, 0.0,
          (origin[4]) * sx, (origin[5]) * sy, 0.0,
          (origin[6]) * sx, (origin[7]) * sy, 0.0);
        index.push(base, 1 + base, 2 + base, 2 + base, 1 + base, 3 + base);
      }
    }
    this.updateAttributeData(VertexElementType.Position, new Float32Array(position), 3);
    geometry.setIndexData(new Uint16Array(index));
    this.updateAttributeData(VertexElementType.TexCoord0, new Float32Array(aUV), 2);
    geometry.setDrawCount(index.length);
  }

  private updateAttributeData (name: string, data: spec.TypedArray, size: number): void {
    const buffer = this.geometry.getVertexBuffer(name)?.buffer;

    if (!buffer || data.byteLength > buffer.capacity) {
      this.geometry.setVerticesData(name, data, { size }, BufferUsage.Dynamic);

      return;
    }
    this.geometry.setAttributeData(name, data);
  }
}
