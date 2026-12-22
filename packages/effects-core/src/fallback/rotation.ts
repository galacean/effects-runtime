import { Euler, Quaternion } from '@galacean/effects-math/es/core/index';
import * as spec from '@galacean/effects-specification';
import { generateGUID } from '../utils';
import { axes, convertEulerCurves, convertTimelineRotation, nativeAngles, negateAngles, oldRotation } from './rotation-axes';

const { DataType } = spec;

function readRotation (data: spec.TransformData): Quaternion {
  const q = data.quat;

  return q ? new Quaternion(q.x, q.y, q.z, q.w) : oldRotation(data.eulerHint);
}

function migrateTransform (data: spec.TransformData): spec.TransformData {
  const rotation = readRotation(data);
  const { x, y, z } = data.eulerHint ?? Euler.fromQuaternion(rotation);
  const reference = data.quat ? { x, y, z } : negateAngles({ x, y, z });
  const euler = Quaternion.fromEuler(new Euler(reference.x, reference.y, reference.z));
  const eulerHint = Math.abs(euler.dot(rotation)) >= 1 - 1e-14 ? reference : nativeAngles(rotation, reference);

  // A model loader can share the original transform with its cached glTF resources.
  return { ...data, eulerHint };
}

function migrateCameraRotation (data: spec.TransformData, quat: spec.Vector4Data): spec.TransformData {
  const rotation = new Quaternion(quat.x, quat.y, quat.z, quat.w);
  const reference = negateAngles(data.eulerHint ?? Euler.fromQuaternion(rotation));
  // The old controller used the inverse of a stored quaternion for the lens.
  const { x, y, z, w } = rotation.conjugate();

  return { ...data, quat: { x, y, z, w }, eulerHint: nativeAngles(rotation, reference) };
}

/** The previous migration supplies absolute channels and stores timing on each clip. */
function migrateTimelineRotations (json: spec.JSONScene, items: Map<string, spec.VFXItemData>, cameras: Set<string>): void {
  const assets = new Map((json.miscs ?? []).map(asset => [asset.id, asset]));
  const references = new Map<string, number>();
  const converted = new Set<string>();

  for (const asset of assets.values()) {
    if (asset.dataType !== DataType.TransformTrack) { continue; }
    for (const { id } of (asset as spec.TrackAssetData).clips) {
      references.set(id, (references.get(id) ?? 0) + 1);
    }
  }

  for (const data of json.components ?? []) {
    if (data.dataType !== DataType.CompositionComponent) { continue; }
    const composition = data as spec.CompositionComponentData;
    const timeline = composition.timelineAsset && assets.get(composition.timelineAsset.id) as spec.TimelineAssetData | undefined;

    if (!timeline) { continue; }
    const bindings = new Map(composition.sceneBindings?.map(({ key, value }) => [key.id, value.id]));
    const root = json.compositions.find(comp => comp.components?.some(ref => ref.id === composition.id));
    const end = root ? root.duration + (root.startTime ?? 0) : items.get(composition.item.id)?.duration ?? 0;
    const visit = ({ id }: spec.DataPath, parent?: string): void => {
      const track = assets.get(id) as spec.TrackAssetData | undefined;

      if (!track) { return; }
      const owner = bindings.get(id) ?? parent;
      const item = owner && items.get(owner);

      if (track.dataType === DataType.TransformTrack && item && !cameras.has(item.id) && !converted.has(id)) {
        converted.add(id);
        const transform = item.transform;
        const initial = transform?.quat
          ? Euler.fromQuaternion(readRotation(transform))
          : transform?.eulerHint ?? { x: 0, y: 0, z: 0 };

        track.clips = track.clips.map(ref => {
          const clip = assets.get(ref.id) as spec.TransformPlayableAssetData;
          const duration = clip?.duration ?? 0;

          if (!clip?.rotationOverLifetime || duration <= 0) { return ref; }
          const life = clip.endBehavior === spec.EndBehavior.forward ? Math.max(1, (end - (clip.start ?? 0)) / duration) : 1;
          const rotation = convertTimelineRotation(clip.rotationOverLifetime, initial, life);

          if (!rotation) { return ref; }
          const remaining = references.get(clip.id)! - 1;

          references.set(clip.id, remaining);
          if (remaining === 0) {
            clip.rotationOverLifetime = rotation;

            return ref;
          }
          // Other bindings still need the original curves, including camera tracks.
          const replacement = { ...clip, id: generateGUID(), rotationOverLifetime: rotation };

          json.miscs.push(replacement);

          return { id: replacement.id };
        });
      }
      track.children?.forEach(child => visit(child, owner));
    };

    timeline.tracks.forEach(track => visit(track));
  }
}

function migrateEulerClips (json: spec.JSONScene, items: Map<string, spec.VFXItemData>, cameras: Set<string>, parents: Map<string, string>): void {
  const assets = json.animations ?? [];
  const graphs = new Map(assets.filter(asset => asset.dataType === DataType.AnimationGraphAsset)
    .map(asset => [asset.id, asset as spec.AnimationGraphAssetData]));
  const cameraPaths = new Map<string, Set<string>>();

  for (const data of json.components ?? []) {
    if (data.dataType !== DataType.Animator || !cameras.size) { continue; }
    const animator = data as spec.AnimatorData;
    const resources = graphs.get(animator.graphAsset?.id)?.graphDataSet.resources;
    const root = json.compositions.find(comp => comp.components?.some(ref => ref.id === animator.id))?.id ?? animator.item.id;

    if (!resources) { continue; }
    for (const camera of cameras) {
      const path: string[] = [];
      let id: string | undefined = camera;

      while (id !== root && id && items.has(id)) {
        path.unshift(items.get(id)!.name);
        id = parents.get(id);
      }
      if (id === root) {
        for (const ref of resources) {
          const paths = cameraPaths.get(ref.id) ?? new Set<string>();

          paths.add(path.join('/'));
          cameraPaths.set(ref.id, paths);
        }
      }
    }
  }

  for (const clip of assets) {
    if (clip.dataType !== DataType.AnimationClip) { continue; }
    const paths = cameraPaths.get(clip.id);

    for (const curve of clip.eulerCurves ?? []) {
      if (!paths?.has(curve.path)) {
        curve.keyFrames = [curve.keyFrames[0], convertEulerCurves(curve.keyFrames[1])];
      }
    }
  }
}

function migrateOrientation (
  data: spec.OrientationComponentData, items: Map<string, spec.VFXItemData>, cameras: Set<string>,
): void {
  const { targets } = data.options;

  if (!targets) { return; }
  data.options.targets = targets.map(target => {
    const item = items.get(target.name);
    const transform = item?.transform;
    const horizontal = target.hMin || target.hMax, vertical = target.vMin || target.vMax;

    if (!item || !transform || cameras.has(item.id) || !(horizontal || vertical)) { return target; }
    const angles = transform.quat ? Euler.fromQuaternion(readRotation(transform)) : transform.eulerHint;
    const active = axes.filter(axis => angles[axis] || (axis === 'x' && horizontal) || (axis === 'y' && vertical));
    const converted = { ...target, hMin: -target.hMin, hMax: -target.hMax, vMin: -target.vMin, vMax: -target.vMax };

    if (!transform.quat && active.length <= 1) { return converted; }

    // Live input composes offsets in parent and local space, using the original resting pose.
    const z = angles.z * Math.PI / 180;
    const verticalAxis: spec.vec3 = [-Math.sin(z), Math.cos(z), 0];

    return { ...converted, rotationAxes: { reference: readRotation(transform).toArray(), verticalAxis } };
  });
}

function migrateOrientationTargets (
  json: spec.JSONScene, items: Map<string, spec.VFXItemData>, cameras: Set<string>, parents: Map<string, string>,
): void {
  const compositions = new Map(json.compositions.map(composition => [composition.id, composition]));
  const scopes = new Map<string, Map<string, spec.VFXItemData>>();

  for (const component of json.components ?? []) {
    if (component.dataType !== DataType.OrientationComponent) { continue; }
    let owner = component.item.id;
    let parent = parents.get(owner);

    while (parent) {
      owner = parent;
      parent = parents.get(owner);
    }
    const composition = compositions.get(owner);

    if (!composition) { continue; }
    let byName = scopes.get(owner);

    if (!byName) {
      const scope = new Map<string, spec.VFXItemData>();
      const visit = ({ id }: spec.DataPath): void => {
        const item = items.get(id);

        if (!item) { return; }
        scope.set(item.name, item);
        const { refId } = item as { refId?: string };

        if (refId) { compositions.get(refId)?.children?.forEach(visit); }
        item.children?.forEach(visit);
      };

      composition.children?.forEach(visit);
      scopes.set(owner, scope);
      byName = scope;
    }
    migrateOrientation(component as spec.OrientationComponentData, byName, cameras);
  }
}

function migrateContours (shapes: spec.CustomShape[]): spec.CustomShape[] {
  return shapes.map(shape => shape.transform ? { ...shape, transform: migrateTransform(shape.transform) } : shape);
}

export function migrateSceneRotations (json: spec.JSONScene): void {
  const items = new Map(json.items.map(item => [item.id, item]));
  const cameras = new Set((json.components ?? []).filter(data => data.dataType === DataType.CameraController).map(data => data.item.id));
  const parents = new Map<string, string>();

  for (const item of json.items) {
    if (item.parentId) { parents.set(item.id, item.parentId); }
  }
  for (const owner of [...json.items, ...json.compositions]) {
    for (const child of owner.children ?? []) { parents.set(child.id, owner.id); }
  }

  migrateTimelineRotations(json, items, cameras);
  migrateEulerClips(json, items, cameras, parents);
  migrateOrientationTargets(json, items, cameras, parents);

  for (const component of json.components ?? []) {
    if (component.dataType === DataType.ShapeComponent) {
      const shape = component as spec.ShapeComponentData;

      if (shape.transform) { shape.transform = migrateTransform(shape.transform); }
      if (shape.type === spec.ShapePrimitiveType.Custom) {
        const customShape = shape as spec.CustomShapeData;

        customShape.shapes = migrateContours(customShape.shapes);
      }
    } else if (component.dataType === DataType.MaskComponent) {
      const mask = component as spec.MaskComponentData;

      mask.masks = (mask.masks ?? []).map(entry => ({
        ...entry, path: { ...entry.path, shapes: migrateContours(entry.path.shapes) },
      }));
    } else if (component.dataType === DataType.TreeComponent) {
      // Early model scenes still store tree nodes inside the component.
      const tree = component as spec.ComponentData & spec.ModelTreeContent<'json'>;

      for (const { transform } of tree.options.tree.nodes) {
        if (transform?.rotation && !transform.quat) {
          const [x, y, z] = transform.rotation;

          transform.quat = oldRotation({ x, y, z }).toArray();
          delete transform.rotation;
        }
      }
    }
  }

  for (const item of json.items) {
    const transform = item.transform;

    if (!transform) { continue; }
    if (cameras.has(item.id)) {
      if (transform.quat) { item.transform = migrateCameraRotation(transform, transform.quat); }
    } else {
      item.transform = migrateTransform(transform);
    }
  }
}
