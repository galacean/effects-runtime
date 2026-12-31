import { generateGUID, spec } from '@galacean/effects';
import { applyRenderPreset, RenderPreset } from './render-presets';

export function createEmptyScene (): spec.JSONScene {
  const compositionId = generateGUID(), componentId = generateGUID(), timelineId = generateGUID();
  const component: spec.CompositionComponentData = {
    id: componentId, dataType: spec.DataType.CompositionComponent, item: { id: compositionId },
    timelineAsset: { id: timelineId }, sceneBindings: [],
  };
  const timeline: spec.TimelineAssetData = { id: timelineId, dataType: spec.DataType.TimelineAsset, tracks: [] };

  return {
    version: '3.11' as spec.JSONSceneVersion, type: 'ge', playerVersion: { web: '2.8.3', native: '0.0.1.202311221223' },
    renderSettings: applyRenderPreset(RenderPreset.PC),
    compositionId, compositions: [{
      id: compositionId, name: 'Untitled Scene', duration: 5, startTime: 0, endBehavior: spec.EndBehavior.restart,
      previewSize: [1440, 810], children: [], components: [{ id: componentId }],
      camera: { fov: 45, far: 100, near: 0.1, clipMode: spec.CameraClipMode.landscape, position: [0, 7, 12], rotation: [-30, 0, 0] },
    }],
    components: [component], miscs: [timeline], items: [], images: [], fonts: [], plugins: [],
    materials: [], shaders: [], geometries: [], textures: [], animations: [], bins: [],
  };
}
