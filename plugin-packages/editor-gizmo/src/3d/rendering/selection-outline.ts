import {
  ContextItem, FilterMode, RenderPass, RenderPassEvent, RendererFeature, glContext,
  RenderTextureFormat, RenderTextureReadWrite, ResourceData, TextureLoadAction, math,
  type GPUFramebuffer, type Material, type Renderer, type RendererComponent, type RenderingData, type Texture, type VFXItem,
} from '@galacean/effects';
import type { Editor3D } from '../editor-3d';
import { createSelectionOutlineMaterial, SelectionShaders } from './selection-outline-material';

type SelectionDraw = { component: RendererComponent, id: math.Vector3 };
type SelectionMaterialState = Pick<Material,
| 'shader' | 'blending' | 'depthTest' | 'depthMask' | 'depthFunc'
| 'culling' | 'polygonOffsetFill' | 'sampleAlphaToCoverage'
>;
type SavedMaterial = { material: Material, state: SelectionMaterialState };

/** Targets belong to one camera render and are returned to the pool after compositing. */
class SelectionOutlineData extends ContextItem {
  draws: SelectionDraw[] = [];
  selection?: GPUFramebuffer;
  sceneColor?: GPUFramebuffer;
  output?: GPUFramebuffer;
  sceneDepthTarget?: GPUFramebuffer;
  sceneDepth?: Texture;

  override reset (): void {
    this.draws.length = 0;
    this.selection = undefined;
    this.sceneColor = undefined;
    this.output = undefined;
    this.sceneDepthTarget = undefined;
    this.sceneDepth = undefined;
  }
}

/** Object identities and depth are rendered independently of manipulation handles. */
export class SelectionOutlineRendererFeature extends RendererFeature {
  private depthPass: SelectionDepthPass;
  private compositePass: SelectionOutlinePass;
  private shaders: SelectionShaders;

  constructor (private readonly editor: Editor3D) { super(); }

  override create (renderer: Renderer): void {
    this.shaders = new SelectionShaders(renderer.engine);
    this.depthPass = new SelectionDepthPass(renderer, this.shaders);
    this.compositePass = new SelectionOutlinePass(renderer);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    if (!this.editor.enabled || !this.editor.visible || data.cameraData?.camera !== this.editor.composition?.camera) { return; }
    const selected = new Map(this.editor.selectedItems.map((item, index) => [item, index + 1]));
    const draws: SelectionDraw[] = [];

    if (selected.size) {
      for (const component of data.renderList.objects) {
        if (!component.materials.length || component.maskProcessor.isTrackMatteSourceOnly) { continue; }
        let id = 0;

        for (let item: VFXItem | undefined = component.item; item; item = item.parent) {
          const selectedId = selected.get(item);

          if (selectedId !== undefined) {
            id = selectedId;

            break;
          }
        }
        if (id === 0) { continue; }
        draws.push({ component, id: new math.Vector3((id & 255) / 255, (id >> 8 & 255) / 255, (id >> 16 & 255) / 255) });
      }
    }
    if (!draws.length) { return; }
    const outline = data.frameData.create(SelectionOutlineData);

    outline.draws = draws;
    renderer.enqueuePass(this.depthPass);
    renderer.enqueuePass(this.compositePass);
  }

  override dispose (): void {
    this.active = false;
    this.depthPass.dispose();
    this.compositePass.dispose();
    this.shaders.dispose();
  }
}

class SelectionDepthPass extends RenderPass {
  constructor (renderer: Renderer, private readonly shaders: SelectionShaders) {
    super(renderer);
    this.name = 'SelectionDepthPass';
    this.renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing;
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const target = renderer.getFramebuffer();
    const viewport = renderer.getViewport();
    const width = data.cameraData?.targetTexture?.viewport[2] ?? renderer.getWidth();
    const height = data.cameraData?.targetTexture?.viewport[3] ?? renderer.getHeight();
    const capabilities = renderer.engine.displayServer.renderingDevice.gpuCapability.detail;
    const halfFloat = capabilities.halfFloatTexture && capabilities.halfFloatColorAttachment;
    const samples = halfFloat ? renderer.msaaSamples : 1;

    const previousId = data.globalUniforms.vector3s._SelectionId;

    outline.sceneDepth = data.frameData.get(ResourceData).cameraDepth;
    if (!outline.sceneDepth) {
      // The default framebuffer has no sampleable depth attachment.
      outline.sceneDepthTarget = renderer.getTemporaryRT(
        'EditorSceneDepth', width, height, 24, FilterMode.Nearest, RenderTextureFormat.RGBA32, RenderTextureReadWrite.Linear, samples,
      );
      this.beginTarget(renderer, outline.sceneDepthTarget);
      renderer.drawRenderers(data.renderList.objects);
      outline.sceneDepthTarget.resolve(glContext.DEPTH_BUFFER_BIT);
      outline.sceneDepth = outline.sceneDepthTarget.getDepthTexture();
    }
    // Half-float retains object identifiers when MSAA resolves fractional coverage.
    const format = halfFloat ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;

    outline.selection = renderer.getTemporaryRT('EditorSelection', width, height, 24, FilterMode.Nearest, format, RenderTextureReadWrite.Linear, samples);
    this.beginTarget(renderer, outline.selection);
    for (const { component, id } of outline.draws) {
      const savedMaterials: SavedMaterial[] = [];

      for (const material of new Set(component.materials)) {
        savedMaterials.push({
          material,
          state: {
            shader: material.shader,
            blending: material.blending,
            depthTest: material.depthTest,
            depthMask: material.depthMask,
            depthFunc: material.depthFunc,
            culling: material.culling,
            polygonOffsetFill: material.polygonOffsetFill,
            sampleAlphaToCoverage: material.sampleAlphaToCoverage,
          },
        });
        material.shader = this.shaders.get(material.shader);
        material.blending = false;
        material.depthTest = true;
        material.depthMask = true;
        material.depthFunc = glContext.LEQUAL;
        material.culling = false;
        material.polygonOffsetFill = false;
        material.sampleAlphaToCoverage = false;
      }
      renderer.setGlobalVector3('_SelectionId', id);
      renderer.drawRenderers([component]);
      for (const { material, state } of savedMaterials) {
        Object.assign(material, state);
      }
    }
    outline.selection.resolve(glContext.COLOR_BUFFER_BIT | glContext.DEPTH_BUFFER_BIT);
    if (previousId === undefined) {
      delete data.globalUniforms.vector3s._SelectionId;
    } else {
      data.globalUniforms.vector3s._SelectionId = previousId;
    }
    renderer.setFramebuffer(target);
    renderer.setViewport(...viewport);
  }

  private beginTarget (renderer: Renderer, target: GPUFramebuffer): void {
    renderer.setFramebuffer(target);
    renderer.clear({
      colorAction: TextureLoadAction.clear, clearColor: [0, 0, 0, 0],
      depthAction: TextureLoadAction.clear, clearDepth: 1, stencilAction: TextureLoadAction.clear,
    });
  }

  override onCameraCleanup (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);

    if (outline.selection) { renderer.releaseTemporaryRT(outline.selection); }
    if (outline.sceneDepthTarget) { renderer.releaseTemporaryRT(outline.sceneDepthTarget); }
  }
}

class SelectionOutlinePass extends RenderPass {
  private readonly material: Material;

  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'SelectionOutlinePass';
    this.renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing;
    this.material = createSelectionOutlineMaterial(renderer.engine);
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const selection = outline.selection!;
    const selectionTexture = selection.getColorTextures()[0];
    const { width, height } = selectionTexture;
    const target = data.cameraData?.targetTexture ?? null;
    const format = target?.getColorTextures()[0].source.type === glContext.HALF_FLOAT
      ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;
    let sceneColor: Texture;

    if (target) {
      target.resolve(glContext.COLOR_BUFFER_BIT);
      sceneColor = target.getColorTextures()[0];
    } else {
      outline.sceneColor = renderer.getTemporaryRT('EditorOutlineSceneColor', width, height, 0, FilterMode.Nearest, format);
      sceneColor = outline.sceneColor.getColorTextures()[0];
      renderer.copyTexture(null, sceneColor);
    }
    // Composite separately so sampled scene depth is never attached to the draw target.
    outline.output = renderer.getTemporaryRT('EditorOutlineColor', width, height, 0, FilterMode.Nearest, format);

    this.material.setTexture('_SelectionDepth', selection.getDepthTexture()!);
    this.material.setTexture('_SceneDepth', outline.sceneDepth!);
    this.material.setTexture('_SceneColor', sceneColor);
    this.material.setVector2('_PixelSize', new math.Vector2(1 / width, 1 / height));
    renderer.blit(selectionTexture, outline.output, this.material);
    renderer.blit(outline.output.getColorTextures()[0], target);
  }

  override onCameraCleanup (renderer: Renderer, data: RenderingData): void {
    const texture = renderer.engine.assetServer.transparentTexture;

    this.material.setTexture('_MainTex', texture);
    this.material.setTexture('_SelectionDepth', texture);
    this.material.setTexture('_SceneDepth', texture);
    this.material.setTexture('_SceneColor', texture);
    const outline = data.frameData.get(SelectionOutlineData);

    if (outline.sceneColor) { renderer.releaseTemporaryRT(outline.sceneColor); }
    renderer.releaseTemporaryRT(outline.output!);
  }

  override dispose (): void {
    this.material.dispose();
    super.dispose();
  }
}
