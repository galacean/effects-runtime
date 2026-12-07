import { Euler, Quaternion } from '@galacean/effects-math/es/core/index';
import * as spec from '@galacean/effects-specification';
import { axes, convertEulerCurves, nativeAngles, negateAngles, oldRotation } from './rotation-axes';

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

/** The previous migration has already written absolute channels and moved timing onto the clip. */
function migrateTimelineRotations (json: spec.JSONScene, cameras: Set<string>): void {
  const assets = new Map((json.miscs ?? []).map(asset => [asset.id, asset]));

  for (const data of json.components ?? []) {
    if (data.dataType !== DataType.CompositionComponent) { continue; }
    const composition = data as spec.CompositionComponentData;
    const timeline = composition.timelineAsset && assets.get(composition.timelineAsset.id) as spec.TimelineAssetData | undefined;

    if (!timeline) { continue; }
    const bindings = new Map(composition.sceneBindings?.map(({ key, value }) => [key.id, value.id]));
    const duration = json.compositions.find(comp => comp.components?.some(key => key.id === composition.id))?.duration ?? 0;
    const visit = (key: spec.DataPath, parent?: string): void => {
      const track = assets.get(key.id) as spec.TrackAssetData | undefined;

      if (!track) { return; }
      const owner = bindings.get(key.id) ?? parent;

      if (owner && !cameras.has(owner) && track.dataType === DataType.TransformTrack) {
        for (const ref of track.clips) {
          const clip = assets.get(ref.id) as spec.TransformPlayableAssetData;
          const rotation = clip.rotationOverLifetime;

          if (!rotation) { continue; }
          const { separateAxes, x, y, z } = rotation;
          const clipDuration = clip.duration ?? 0;
          const end = clip.endBehavior === spec.EndBehavior.forward && clipDuration > 0
            ? Math.max(1, (duration - (clip.start ?? 0)) / clipDuration) : 1;
          const [rx, ry, rz] = convertEulerCurves([separateAxes ? x ?? 0 : 0, separateAxes ? y ?? 0 : 0, z ?? 0], end);

          clip.rotationOverLifetime = { ...rotation, separateAxes: true, x: rx, y: ry, z: rz };
        }
      }
      track.children?.forEach(child => visit(child, owner));
    };

    timeline.tracks.forEach(key => visit(key));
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

    return { ...converted, rotationAxes: { reference: oldRotation(angles).toArray(), verticalAxis } };
  });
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

  migrateTimelineRotations(json, cameras);
  migrateEulerClips(json, items, cameras, parents);

  const byName = new Map(json.items.map(item => [item.name, item]));
  const contours = (shapes: spec.CustomShape[]): void => {
    for (const shape of shapes) {
      if (shape.transform) { shape.transform = migrateTransform(shape.transform); }
    }
  };

  for (const component of json.components ?? []) {
    if (component.dataType === DataType.ShapeComponent) {
      const shape = component as spec.ShapeComponentData;

      if (shape.transform) { shape.transform = migrateTransform(shape.transform); }
      if (shape.type === spec.ShapePrimitiveType.Custom) { contours((shape as spec.CustomShapeData).shapes); }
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
    } else if (component.dataType === DataType.OrientationComponent) {
      migrateOrientation(component as spec.OrientationComponentData, byName, cameras);
    }
  }

  for (const item of json.items) {
    if (item.transform && !cameras.has(item.id)) { item.transform = migrateTransform(item.transform); }
  }
}
