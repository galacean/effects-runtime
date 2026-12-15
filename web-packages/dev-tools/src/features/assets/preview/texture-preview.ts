import type { Engine, GPUFramebuffer } from '@galacean/effects';
import { Material, Texture, TextureSourceType, math, glContext } from '@galacean/effects';
import type { Control } from '@galacean/effects-plugin-gui';
import type { RenderingDeviceWebGL } from '@galacean/effects-webgl';
import type { PreviewTextureSource } from './texture-preview-cache';

export interface TextureDisplay {
  channels: [number, number, number, number],
  desaturate: boolean,
  nearest?: boolean,
}
export interface TexturePreview {
  tex: PreviewTextureSource,
  uv0: math.Vector2,
  uv1: math.Vector2,
  corners?: [math.Vector2, math.Vector2, math.Vector2, math.Vector2],
  layer?: number,
  exposure?: number,
}

const previewFragment = `
precision highp float;
varying vec2 uv;
#ifdef PREVIEW_ARRAY
uniform highp sampler2DArray _MainTex;
uniform float _Layer;
#else
uniform highp sampler2D _MainTex;
#endif
uniform vec4 _TopUV;
uniform vec4 _BottomUV;
uniform vec4 _Channels;
uniform float _Premultiplied;
uniform vec3 _GrayscaleWeights;
uniform float _Exposure;
void main() {
    vec2 p = mix(mix(_TopUV.xy, _TopUV.zw, uv.x), mix(_BottomUV.xy, _BottomUV.zw, uv.x), uv.y);
#ifdef PREVIEW_ARRAY
    vec4 c = textureLod(_MainTex, vec3(p, _Layer), 0.0);
#else
    vec4 c = texture2D(_MainTex, p);
#endif
    if (_Premultiplied > 0.5 && c.a > 0.00001) {
        c.rgb /= c.a;
    }
    if (_Exposure > 0.0) {
        vec3 linear = max(c.rgb, vec3(0.0)) * _Exposure;
        c.rgb = pow(linear / (1.0 + linear), vec3(1.0 / 2.2));
    }
    if (dot(_Channels.rgb, vec3(1.0)) < 0.5) {
        c = vec4(vec3(c.a * _Channels.a), 1.0);
    } else {
        c.rgb *= _Channels.rgb;
        if (any(greaterThan(_GrayscaleWeights, vec3(0.0)))) {
            c.rgb = vec3(dot(c.rgb, _GrayscaleWeights));
        }
        c.a = mix(1.0, c.a, _Channels.a);
    }
    gl_FragColor = c;
}`;

export function imageTexturePreview (image: { texture: PreviewTextureSource, flipY?: boolean }): TexturePreview {
  return { tex: image.texture, uv0: new math.Vector2(0, image.flipY ? 1 : 0), uv1: new math.Vector2(1, image.flipY ? 0 : 1) };
}

export function initializePreviewTexture (texture: Texture): boolean {
  if (!(texture instanceof Texture) || texture.isDestroyed) { return false; }
  texture.initialize();

  return Number.isFinite(texture.width) && Number.isFinite(texture.height) && texture.width > 0 && texture.height > 0;
}

export function getOrCreateTexturePreview (texture: Texture, source: PreviewTextureSource = texture): TexturePreview | null {
  if (!initializePreviewTexture(texture) || texture.source.target === glContext.TEXTURE_CUBE_MAP) { return null; }

  return imageTexturePreview({ texture: source, flipY: texture.source.sourceType === TextureSourceType.framebuffer || !!texture.source.flipY });
}

/** Prepares preview textures before UI submission. */
export class TexturePresentation {
  private static readonly pending = new Set<TexturePresentation>();
  private result?: Texture;
  private preview?: TexturePreview;
  private display?: TextureDisplay;
  private maxDimension = 2048;
  private target?: GPUFramebuffer;
  private material?: Material;
  private converted = false;
  private layerSource?: Texture['source'];
  private layerKey?: string;

  constructor (private readonly engine: Engine) { }

  static renderPending (engine: Engine): void {
    for (const presentation of this.pending) {
      if (presentation.engine === engine) { this.pending.delete(presentation); presentation.prepare(); }
    }
  }

  update (preview?: TexturePreview, display?: TextureDisplay, maxDimension = 2048): void {
    this.preview = preview; this.display = display; this.maxDimension = maxDimension;
    TexturePresentation.pending.add(this);
  }

  /** Convert after preview rendering has finished and before UI batches are built. */
  private prepare (): void {
    const { preview, display, maxDimension } = this;

    this.result = undefined; this.converted = false;
    let source = preview && (typeof preview.tex === 'function' ? preview.tex() : preview.tex);

    if (!source || source.isDestroyed || !preview) { return; }
    const device = this.engine.displayServer.renderingDevice as RenderingDeviceWebGL;
    const sourceDevice = source.engine.displayServer.renderingDevice as RenderingDeviceWebGL;

    if (device.contextWasLost || sourceDevice.contextWasLost || device.gl !== sourceDevice.gl) { return; }
    const layer = preview.layer;
    const arrayLayer = source.source.sourceType === TextureSourceType.layers ? layer : undefined;
    const useArray = arrayLayer !== undefined && device.gpuCapability.level === 2;

    if (arrayLayer !== undefined && !useArray) {
      source = source.getLayerData(arrayLayer)!;
    }
    if (!initializePreviewTexture(source)) { return; }
    const premultiplied = source.source.premultiplyAlpha || source.source.sourceType === TextureSourceType.framebuffer;
    const filtered = display && (display.desaturate || display.channels.some(channel => channel !== 1));

    this.result = source;
    if (!premultiplied && !filtered && !preview.corners && layer === undefined && preview.exposure === undefined) { return; }
    // Full-resolution array pages only need another blit when the source or viewing controls change.
    const key = layer === undefined ? undefined : [layer, preview.exposure, display?.channels, display?.desaturate, display?.nearest, maxDimension].join(':');

    if (key && key === this.layerKey && source.source === this.layerSource) {
      this.result = this.target!.getColorTextures()[0];
      this.converted = true;

      return;
    }
    this.layerKey = key;
    this.layerSource = key ? source.source : undefined;
    const width = Math.max(1, Math.floor(Math.min(maxDimension, source.width))), height = Math.max(1, Math.floor(Math.min(maxDimension, source.height)));
    const filter = display?.nearest ? glContext.NEAREST : glContext.LINEAR;

    if (!this.target) {
      const color = Texture.create(this.engine, { name: 'EditorPreview', sourceType: TextureSourceType.framebuffer,
        data: { width, height }, minFilter: filter, magFilter: filter, wrapS: glContext.CLAMP_TO_EDGE, wrapT: glContext.CLAMP_TO_EDGE });

      color.unregisterObject();
      this.target = device.createFramebuffer({ name: 'EditorPreview', attachments: [color], viewport: [0, 0, width, height], storeAction: {} });
      this.target.initialize();
      this.material = Material.create(this.engine, { shader: {
        vertex: 'precision highp float; attribute vec2 aPos; varying vec2 uv; void main(){ uv=vec2(aPos.x*.5+.5,.5-aPos.y*.5); gl_Position=vec4(aPos,0.,1.); }',
        fragment: previewFragment,
      } });
      this.material.unregisterObject(); this.material.blending = this.material.depthTest = this.material.culling = false;
    }
    const corners = preview.corners ?? [preview.uv0, new math.Vector2(preview.uv1.x, preview.uv0.y), preview.uv1, new math.Vector2(preview.uv0.x, preview.uv1.y)];
    const material = this.material!;

    if (useArray) {
      material.enableMacro('PREVIEW_ARRAY', true);
      material.setFloat('_Layer', arrayLayer);
    } else {
      material.disableMacro('PREVIEW_ARRAY');
    }
    material.setVector4('_TopUV', new math.Vector4(corners[0].x, corners[0].y, corners[1].x, corners[1].y));
    material.setVector4('_BottomUV', new math.Vector4(corners[3].x, corners[3].y, corners[2].x, corners[2].y));
    const channels = display?.channels ?? [1, 1, 1, 1];
    const weights = new math.Vector3();

    if (layer !== undefined && channels[0] + channels[1] + channels[2] === 1) {
      weights.set(1, 1, 1);
    } else if (display?.desaturate) {
      weights.set(.299, .587, .114);
    }
    material.setVector4('_Channels', new math.Vector4(...channels));
    material.setVector3('_GrayscaleWeights', weights);
    material.setFloat('_Premultiplied', premultiplied ? 1 : 0);
    material.setFloat('_Exposure', preview.exposure === undefined ? 0 : 2 ** preview.exposure);
    device.gl.bindVertexArray(null); device.gl.activeTexture(device.gl.TEXTURE0); device.reset(); device.setScissorTest(false);
    this.target.resize(0, 0, width, height);
    const color = this.target.getColorTextures()[0];

    if (color.source.magFilter !== filter) {
      color.updateSource({ minFilter: filter, magFilter: filter });
    }
    this.engine.renderer.blit(source, this.target, material);
    this.result = color; this.converted = true;
  }

  draw (control: Control, x: number, y: number, width: number, height: number): void {
    if (!this.result || this.result.isDestroyed || !this.preview) { return; }
    const p = this.preview;
    const region = this.converted ? { u0: 0, v0: 0, u1: 1, v1: 1 } : { u0: p.uv0.x, v0: p.uv1.y, u1: p.uv1.x, v1: p.uv0.y };

    control.drawTexture(x, y, width, height, this.result, region);
  }
  dispose (): void {
    TexturePresentation.pending.delete(this); this.result = undefined; this.preview = undefined;
    this.layerSource = undefined;
    this.target?.dispose(); this.material?.dispose();
  }
}
