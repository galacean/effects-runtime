import {
  ClearFlag, ContextItem, DrawPass, FilterMode, RenderPass, RenderPassEvent, RenderPassInput, RendererFeature, glContext,
  RenderTextureFormat, RenderTextureReadWrite, ResourceData, ViewMode, math,
  type GPUFramebuffer, type Material, type Renderer, type RendererComponent, type RenderingData, type Texture, type VFXItem,
} from '@galacean/effects';
import { WireframeData } from '@galacean/effects-plugin-model';
import type { Editor3D } from '../editor-3d';
import { selectionColor } from '../gizmo/gizmo-style';
import { createSelectionOutlineMaterial, SelectionShaders } from './selection-outline-material';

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

  override reset (): void {
    this.draws.length = 0;
    this.selection = undefined;
    this.sceneColor = undefined;
    this.output = undefined;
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
    this.depthPass = new SelectionDepthPass(renderer);
    this.compositePass = new SelectionOutlinePass(renderer);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    const camera = data.cameraData!.camera;

    if (!this.editor.enabled || !this.editor.visible || camera !== this.editor.composition?.camera) { return; }
    const items = this.editor.selectedItems;

    if (!items.length) {
      return;
    }
    const selected = new Map<VFXItem, number>();

    for (let index = 0; index < items.length; index++) {
      selected.set(items[index], index + 1);
    }
    const wireframe = camera.renderMode === ViewMode.Wireframe ? data.frameData.create(WireframeData) : undefined;
    const draws: SelectionDraw[] = [];

    for (const component of data.cullResults!.visibleRenderers) {
      if (!component.materials.length || component.maskProcessor.isTrackMatteSourceOnly) {
        continue;
      }
      let id: number | undefined;

      for (let item: VFXItem | undefined = component.item; item; item = item.parent) {
        id = selected.get(item);
        if (id !== undefined) {
          break;
        }
      }
      if (id === undefined) {
        continue;
      }
      if (wireframe) {
        wireframe.colors.set(component, selectionColor);
      } else {
        draws.push(new SelectionDraw(component, id, this.shaders));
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
  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'SelectionDepthPass';
    this.renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing;
    this.configureClear(ClearFlag.All, math.Color.CLEAR);
  }

  override onCameraSetup (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const [, , width, height] = renderer.getViewport();
    const capabilities = renderer.engine.displayServer.renderingDevice.gpuCapability.detail;
    const halfFloat = capabilities.halfFloatTexture && capabilities.halfFloatColorAttachment;
    const samples = halfFloat ? renderer.msaaSamples : 1;

    // Half-float retains object identifiers when MSAA resolves fractional coverage.
    const format = halfFloat ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;

    outline.selection = renderer.getTemporaryRT('EditorSelection', width, height, 24, FilterMode.Point, format, RenderTextureReadWrite.Linear, samples);
    this.configureTarget(outline.selection);
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const previousId = data.globalUniforms.vector3s._SelectionId;

    data.drawPass = DrawPass.Depth;
    outline.draws.sort((a, b) => a.priority - b.priority);
    for (const draw of outline.draws) {
      draw.render(renderer);
    }
    outline.selection!.resolve(glContext.COLOR_BUFFER_BIT | glContext.DEPTH_BUFFER_BIT);
    if (previousId === undefined) {
      delete data.globalUniforms.vector3s._SelectionId;
    } else {
      data.globalUniforms.vector3s._SelectionId = previousId;
    }
  }

  override onCameraCleanup (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);

    this.target = undefined;
    renderer.releaseTemporaryRT(outline.selection!);
  }
}

class SelectionDraw {
  private readonly id: math.Vector3;

  constructor (private readonly component: RendererComponent, id: number, private readonly shaders: SelectionShaders) {
    this.id = new math.Vector3((id & 255) / 255, (id >> 8 & 255) / 255, (id >> 16 & 255) / 255);
  }

  get priority (): number {
    return this.component.priority;
  }

  render (renderer: Renderer): void {
    const { component } = this;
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
    renderer.setGlobalVector3('_SelectionId', this.id);
    component.render(renderer);
    for (const { material, state } of savedMaterials) {
      Object.assign(material, state);
    }
  }
}

class SelectionOutlinePass extends RenderPass {
  private readonly material: Material;

  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'SelectionOutlinePass';
    this.input = RenderPassInput.Depth;
    this.renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing;
    this.material = createSelectionOutlineMaterial(renderer.engine);
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const selection = outline.selection!;
    const selectionTexture = selection.getColorTextures()[0];
    const { width, height } = selectionTexture;
    const target = renderer.getFramebuffer();
    const format = target?.getColorTextures()[0].source.type === glContext.HALF_FLOAT
      ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;
    let sceneColor: Texture;

    if (target) {
      target.resolve(glContext.COLOR_BUFFER_BIT);
      sceneColor = target.getColorTextures()[0];
    } else {
      outline.sceneColor = renderer.getTemporaryRT('EditorOutlineSceneColor', width, height, 0, FilterMode.Point, format);
      sceneColor = outline.sceneColor.getColorTextures()[0];
      renderer.copyTexture(null, sceneColor);
    }
    // Composite separately so sampled scene depth is never attached to the draw target.
    outline.output = renderer.getTemporaryRT('EditorOutlineColor', width, height, 0, FilterMode.Point, format);

    this.material.setTexture('_SelectionDepth', selection.getDepthTexture()!);
    this.material.setTexture('_SceneDepth', data.frameData.get(ResourceData).cameraDepth!);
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
