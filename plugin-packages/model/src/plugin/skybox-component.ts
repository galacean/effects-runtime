import type { Engine, Renderer } from '@galacean/effects';
import { BillboardComponent, effectsClass, glContext, math, PLAYER_OPTIONS_ENV_EDITOR, RendererComponent, spec, Texture } from '@galacean/effects';
import type { SkyboxComponentData } from '../index';
import { getProbeCaptureStates } from '../runtime/reflection-probe-capture';
import { probeGammaToLinear, setEnvironmentDecodeFlags } from '../runtime/reflection-probes';
import type { PSceneManager } from '../runtime/scene';
import { SKYBOX_RENDER_GROUP } from '../runtime/skybox-renderer-feature';
import { getSceneManager } from './model-plugin';

/** Supplies the scene environment for background rendering and image-based lighting. */
@effectsClass(spec.DataType.SkyboxComponent)
export class SkyboxComponent extends RendererComponent {
  environmentTexture?: Texture;
  backgroundIntensity = 1;
  intensity = 1;
  reflectionsIntensity = 1;
  renderable = true;

  private visible = false;
  private sceneManager?: PSceneManager;
  private billboard?: BillboardComponent;
  private readonly viewRotation = new math.Matrix4();
  private readonly inverseViewProjection = new math.Matrix4();
  private readonly reflectionDecode = new math.Vector4();
  private readonly skyboxDecode = new math.Vector4(1, 0, 0, 0);

  constructor (engine: Engine, data?: SkyboxComponentData) {
    super(engine);
    if (data) { this.fromData(data); }
  }

  override fromData (data: SkyboxComponentData): void {
    super.fromData(data);
    this.environmentTexture = this.findObject(data.environmentTexture, Texture);
    this.backgroundIntensity = data.backgroundIntensity ?? 1;
    this.intensity = data.intensity;
    this.reflectionsIntensity = data.reflectionsIntensity;
    this.renderable = data.renderable;
  }

  override onAwake (): void {
    this.priority = this.item.renderOrder;
    this.visible = true;
    if (this.engine.env === PLAYER_OPTIONS_ENV_EDITOR) {
      this.billboard = this.item.addComponent(BillboardComponent);
      this.billboard.isVisualizationComponent = true;
      this.billboard.icon = 'skybox';
    }
  }

  override onEnable (): void {
    this.item.composition?.sceneRendering.addRenderer(this, SKYBOX_RENDER_GROUP);
    this.sceneManager = getSceneManager(this);
    this.sceneManager?.addSkybox(this);
  }

  override onDisable (): void {
    this.sceneManager?.removeSkybox(this);
    this.sceneManager = undefined;
    this.item.composition?.sceneRendering.removeRenderer(this, SKYBOX_RENDER_GROUP);
  }

  /** @internal The default reflection is independent of drawing the background. */
  setupDefaultReflection (renderer: Renderer): void {
    if (this.sceneManager?.skybox !== this || !this.available) {
      return;
    }

    const texture = this.environmentTexture!;

    if (this.visible && texture.environment?.sphericalPolynomial) {
      renderer.setGlobalFloat('_IblIntensity', this.intensity);
    }
    this.reflectionDecode.x = probeGammaToLinear(this.reflectionsIntensity);
    setEnvironmentDecodeFlags(texture, this.reflectionDecode);
    renderer.setGlobalTexture('_GlossyEnvironmentCubeMap', texture);
    renderer.setGlobalVector4('_GlossyEnvironmentCubeMap_HDR', this.reflectionDecode);
  }

  override render (renderer: Renderer): void {
    const scene = this.sceneManager;
    const texture = this.environmentTexture;

    if (!scene || scene.skybox !== this || !scene.renderSkybox || !this.visible || !this.renderable || !texture) { return; }

    const mesh = scene.getSceneCache().getSkyboxMesh();
    const { projectionMatrix, viewMatrix } = getProbeCaptureStates(renderer.renderingData) ?? scene.sceneStates;

    this.material = mesh.material;
    this.maskProcessor.applyMasks(renderer, this);
    this.inverseViewProjection.copyFrom(projectionMatrix).multiply(this.viewRotation.extractRotation(viewMatrix)).invert();
    setEnvironmentDecodeFlags(texture, this.skyboxDecode);
    this.material.setMatrix('_InvViewProjectionMatrix', this.inverseViewProjection);
    this.material.setTexture('_SkyCubemap', texture);
    this.material.setVector4('_SkyCubemap_HDR', this.skyboxDecode);
    this.material.setFloat('_BackgroundIntensity', this.backgroundIntensity);
    renderer.drawGeometry(mesh.geometry, math.Matrix4.IDENTITY, this.material);
  }

  override onDestroy (): void {
    this.billboard?.dispose();
    this.billboard = undefined;
  }

  setVisible (visible: boolean): void {
    this.visible = visible;
  }

  getVisible (): boolean {
    return this.visible;
  }

  get available (): boolean {
    const texture = this.environmentTexture;

    return texture?.source.target === glContext.TEXTURE_CUBE_MAP
      && (this.reflectionsIntensity > 0
        || (this.visible && this.intensity > 0 && !!texture.environment?.sphericalPolynomial));
  }
}
