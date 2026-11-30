import {
  ContextItem, FilterMode, SpriteComponent, RenderPass, RenderPassEvent, RendererFeature,
  RenderTextureFormat, ResourceData, TextureLoadAction, math,
  type GPUFramebuffer, type Material, type Renderer, type RenderingData, type Texture, type VFXItem,
} from '@galacean/effects';
import { ModelMeshComponent } from '@galacean/effects-plugin-model';
import type { Editor3D } from '../editor-3d';
import { createSelectionOutlineMaterial, SelectionMaterials } from './selection-outline-material';

type SelectionRenderer = ModelMeshComponent | SpriteComponent;
type SelectionDraw = { component: SelectionRenderer, id: math.Vector3 };

/** Targets belong to one camera render and are returned to the pool after compositing. */
class SelectionOutlineData extends ContextItem {
  draws: SelectionDraw[] = [];
  selection?: GPUFramebuffer;
  sceneDepthTarget?: GPUFramebuffer;
  sceneDepth?: Texture;

  override reset (): void {
    this.draws.length = 0;
    this.selection = undefined;
    this.sceneDepthTarget = undefined;
    this.sceneDepth = undefined;
  }
}

/** Object identities and depth are rendered independently of manipulation handles. */
export class SelectionOutline extends RendererFeature {
  private depthPass: SelectionDepthPass;
  private compositePass: SelectionOutlinePass;
  private materials: SelectionMaterials;

  constructor (private readonly editor: Editor3D) { super(); }

  override create (renderer: Renderer): void {
    this.materials = new SelectionMaterials(renderer.engine);
    this.depthPass = new SelectionDepthPass(renderer, this.materials);
    this.compositePass = new SelectionOutlinePass(renderer, this.editor);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    if (!this.editor.enabled || !this.editor.visible || data.options?.camera !== this.editor.composition?.camera) { return; }
    const selected = new Map(this.editor.selectedItems.map((item, index) => [item, index + 1]));
    const sources = new Set<Material>();
    const draws: SelectionDraw[] = [];

    if (selected.size) {
      for (const component of data.renderList.objects) {
        if (!(component instanceof ModelMeshComponent || component instanceof SpriteComponent)
          || !component.getVisible() || component.maskManager.isMask) { continue; }
        if (component instanceof ModelMeshComponent && !component.sceneManager) { continue; }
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
        component.materials.forEach(material => sources.add(material));
      }
    }
    this.materials.retain(sources);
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
    this.materials.dispose();
  }
}

class SelectionDepthPass extends RenderPass {
  constructor (renderer: Renderer, private readonly materials: SelectionMaterials) {
    super(renderer);
    this.name = 'SelectionDepthPass';
    this.renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing;
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const target = renderer.getFramebuffer();
    const viewport = renderer.getViewport();
    const width = data.options?.target?.viewport[2] ?? renderer.getWidth();
    const height = data.options?.target?.viewport[3] ?? renderer.getHeight();
    const capabilities = renderer.engine.displayServer.renderingDevice.gpuCapability.detail;
    const halfFloat = capabilities.halfFloatTexture && capabilities.halfFloatColorAttachment;
    const samples = halfFloat ? renderer.msaaSamples : 1;

    outline.sceneDepth = data.frameData.get(ResourceData).cameraDepth;
    if (!outline.sceneDepth) {
      // The default framebuffer has no sampleable depth attachment.
      outline.sceneDepthTarget = renderer.getTemporaryRT('EditorSceneDepth', width, height, 24, FilterMode.Nearest, RenderTextureFormat.RGBA32, samples);
      this.beginTarget(renderer, outline.sceneDepthTarget);
      renderer.renderMeshes(data.renderList.objects);
      outline.sceneDepthTarget.resolve();
      outline.sceneDepth = outline.sceneDepthTarget.getDepthTexture();
    }
    // Half-float retains object identifiers when MSAA resolves fractional coverage.
    const format = halfFloat ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;

    outline.selection = renderer.getTemporaryRT('EditorSelection', width, height, 24, FilterMode.Nearest, format, samples);
    this.beginTarget(renderer, outline.selection);
    this.draw(renderer, outline.draws);
    outline.selection.resolve();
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

  private draw (renderer: Renderer, draws: readonly SelectionDraw[]): void {
    for (const { component, id } of draws) {
      component.maskManager.drawStencilMask(renderer, component);
      if (component instanceof ModelMeshComponent) {
        component.content.updateMaterial(component.sceneManager!);
        for (const [index, subMesh] of component.content.subMeshes.entries()) {
          const source = subMesh.getEffectsMaterial();

          const material = this.materials.get(source, 'model');

          material.setVector3('u_SelectionId', id);
          renderer.drawGeometry(subMesh.getEffectsGeometry(), component.content.matrix, material, index);
        }
      } else {
        for (const [index, source] of component.materials.entries()) {
          const material = this.materials.get(source, 'sprite');

          material.setVector3('u_SelectionId', id);
          renderer.drawGeometry(component.geometry, component.transform.getWorldMatrix(), material, index);
        }
      }
    }
  }

  override onCameraCleanup (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);

    if (outline.selection) { renderer.releaseTemporaryRT(outline.selection); }
    if (outline.sceneDepthTarget) { renderer.releaseTemporaryRT(outline.sceneDepthTarget); }
  }
}

class SelectionOutlinePass extends RenderPass {
  private readonly material: Material;

  constructor (renderer: Renderer, private readonly editor: Editor3D) {
    super(renderer);
    this.name = 'SelectionOutlinePass';
    this.renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing;
    this.material = createSelectionOutlineMaterial(renderer.engine);
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const outline = data.frameData.get(SelectionOutlineData);
    const selection = outline.selection!;
    const viewport = this.editor.viewportSize;

    this.material.setTexture('u_SelectionDepth', selection.getDepthTexture()!);
    this.material.setTexture('u_SceneDepth', outline.sceneDepth!);
    this.material.setVector2('u_PixelSize', new math.Vector2(1 / viewport.x, 1 / viewport.y));
    renderer.blit(selection.getColorTextures()[0], data.options?.target ?? null, this.material);
  }

  override onCameraCleanup (renderer: Renderer): void {
    const texture = renderer.engine.assetServer.transparentTexture;

    this.material.setTexture('_MainTex', texture);
    this.material.setTexture('u_SelectionDepth', texture);
    this.material.setTexture('u_SceneDepth', texture);
  }

  override dispose (): void {
    this.material.dispose();
    super.dispose();
  }
}
