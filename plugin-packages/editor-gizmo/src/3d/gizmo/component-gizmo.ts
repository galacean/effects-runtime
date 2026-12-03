import { glContext, Material, math, type Component, type Geometry, type Renderer, type Texture, type VFXItem } from '@galacean/effects';
import type { Point2 } from '../../math/types';
import type { Editor3D } from '../editor-3d';
import { createPrimitiveGeometry, PrimitiveType } from '../geometry/primitives';
import vertex from '../rendering/component-gizmo.vert.glsl';
import fragment from '../rendering/component-gizmo.frag.glsl';
import { Gizmo3D } from './gizmo-3d';
import { color, transformGizmoStyle } from './gizmo-settings';

const iconSize = 32;

/** Editor-only representation of a scene component, without adding scene items. */
export abstract class ComponentGizmo<T extends Component = Component> extends Gizmo3D {
  readonly iconBounds = new math.Box3(new math.Vector3(-0.5, -0.5, 0), new math.Vector3(0.5, 0.5, 0));
  readonly iconMatrix = new math.Matrix4();
  protected readonly matrix = new math.Matrix4();
  protected readonly shapeMaterial: Material;
  protected selected = false;
  private readonly iconGeometry: Geometry;
  private readonly iconMaterial: Material;
  private hovered = false;

  constructor (owner: Editor3D, readonly component: T, texture: Texture) {
    super(owner);
    this.iconGeometry = createPrimitiveGeometry(owner.engine, PrimitiveType.Plane, { width: 1, height: 1 });
    this.iconMaterial = this.createMaterial(texture);
    this.shapeMaterial = this.createMaterial();
  }

  override update (): void {
    this.visible = true;
    this.selected = false;
    const selected = this.owner.selectedItems;

    for (let item: VFXItem | undefined = this.component.item; item; item = item.parent) {
      this.visible &&= item.isActive && item.isVisible;
      this.selected ||= selected.includes(item);
    }
    if (!this.visible) { return; }
    this.updateMatrix();
    const position = this.matrix.getTranslation(new math.Vector3());
    const camera = this.owner.composition!.camera;
    const rotation = camera.getInverseViewMatrix().getTransform().rotation;
    // Cap the icon's screen size while retaining its world-space depth and distance scaling.
    const size = Math.min(1, this.owner.getHandleSize(position) * iconSize / transformGizmoStyle.size);

    this.iconMatrix.compose(position, rotation, new math.Vector3(size, size, size));
    this.updateGeometry();
  }

  protected updateMatrix (): void {
    const { translation, rotation } = this.component.transform.getWorldMatrix().getTransform();

    this.matrix.compose(translation, rotation, math.Vector3.ONE);
  }

  protected abstract updateGeometry (): void;
  protected abstract drawDetails (renderer: Renderer): void;

  override draw (renderer: Renderer): void {
    const transform = this.owner.composition!.editorTransform;

    this.shapeMaterial.setVector4('_EditorTransform', transform);
    this.iconMaterial.setVector4('_EditorTransform', transform);
    this.drawDetails(renderer);
    this.iconMaterial.setVector3('_Color', this.selected || this.hovered ? math.Vector3.fromArray(color.hoverColor) : math.Vector3.ONE);
    renderer.drawGeometry(this.iconGeometry, this.iconMatrix, this.iconMaterial);
  }

  hover (item?: VFXItem): void {
    this.hovered = false;
    for (let node: VFXItem | undefined = this.component.item; node; node = node.parent) {
      this.hovered ||= node === item;
    }
  }

  hitTest (point: Point2): math.Vector3 | undefined {
    if (!this.visible) { return; }
    const composition = this.owner.composition!;
    const position = this.matrix.getTranslation(new math.Vector3());
    const clip = new math.Vector4(position.x, position.y, position.z, 1).applyMatrix(composition.camera.getViewProjectionMatrix());

    if (clip.w <= 0 || clip.z < -clip.w || clip.z > clip.w) { return; }
    const center = this.owner.project(position);
    const corner = this.owner.project(new math.Vector3(0.5, 0.5, 0).applyMatrix(this.iconMatrix));

    if (center && corner && Math.abs(point.x - center.x) <= Math.abs(corner.x - center.x)
      && Math.abs(point.y - center.y) <= Math.abs(corner.y - center.y)) {
      return position;
    }
  }

  private createMaterial (texture?: Texture): Material {
    const material = Material.create(this.owner.engine, { shader: {
      name: texture ? 'ComponentGizmoIcon' : 'ComponentGizmoShape', vertex, fragment,
      macros: texture ? [['GIZMO_ICON', true]] : [],
    } });

    material.depthTest = true;
    material.depthFunc = glContext.LEQUAL;
    material.depthMask = false;
    material.stencilTest = false;
    material.culling = false;
    material.blending = !!texture;
    material.blendFunction = [glContext.ONE, glContext.ONE_MINUS_SRC_ALPHA, glContext.ONE, glContext.ONE_MINUS_SRC_ALPHA];
    if (texture) { material.setTexture('_Icon', texture); }

    return material;
  }

  override dispose (): void {
    this.iconGeometry.dispose();
    this.iconMaterial.dispose();
    this.shapeMaterial.dispose();
    super.dispose();
  }
}
