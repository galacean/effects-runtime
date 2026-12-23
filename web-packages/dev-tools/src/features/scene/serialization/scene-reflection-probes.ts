import type { SerializedRawCubemap } from '@galacean/effects';
import { deserializeRawCubemap, generateGUID, glContext, spec, Texture } from '@galacean/effects';
import { ReflectionProbeMode, ReflectionProbeComponent } from '@galacean/effects-plugin-model';
import { objectReferences } from '../../assets/model/object-asset-data';
import type { SceneDocument } from '../document/scene-document';
import { bakeReflectionProbes, type ReflectionCaptureData } from '../lighting/reflection-probe-baker';
import { encodeBase64 } from './scene-lighting';

/** A duplicate or a custom reference may still use the previous bake. */
function reusableTexture (document: SceneDocument, probe: ReflectionProbeComponent): number {
  const { scene, serializer } = document;
  const custom = probe.mode === ReflectionProbeMode.Custom;
  const current = custom ? probe.customBakedTexture : probe.bakedTexture;
  const other = custom ? probe.bakedTexture : probe.customBakedTexture;

  if (!current) {
    return -1;
  }
  const previous = serializer.id(current);
  const id = serializer.id(probe);
  const references = objectReferences([scene.materials, scene.miscs, other && serializer.reference(other)]);

  for (const component of scene.components) {
    if (component.id !== id) {
      objectReferences(component, references);
    }
  }

  return references.has(previous) ? -1 : scene.textures!.findIndex(texture => texture.id === previous && 'faceSize' in texture);
}

function cubemapData (probe: ReflectionProbeComponent, capture: ReflectionCaptureData, bin: number, name = probe.item.name + ' Reflection'): SerializedRawCubemap {
  const data: SerializedRawCubemap = {
    id: generateGUID(), name, dataType: spec.DataType.Texture,
    faceSize: capture.faceSize, target: glContext.TEXTURE_CUBE_MAP, type: capture.type, gammaSpace: false,
    format: glContext.RGBA, minFilter: glContext.LINEAR_MIPMAP_LINEAR, magFilter: glContext.LINEAR,
    mipmaps: [],
  };
  const faceBytes = capture.pixels.byteLength / 6;
  let offset = 0;

  for (let size = capture.faceSize; size > 0; size >>= 1) {
    const bytes = size * size * 4 * capture.pixels.BYTES_PER_ELEMENT;
    const pointer = (face: number): spec.BinaryPointer => [spec.ValueType.BINARY, [bin, face * faceBytes + offset, bytes]];

    data.mipmaps.push([pointer(0), pointer(1), pointer(2), pointer(3), pointer(4), pointer(5)]);
    offset += bytes;
  }

  return data;
}

function storeProbe (document: SceneDocument, probe: ReflectionProbeComponent, capture: ReflectionCaptureData, newCubemapName?: string): void {
  const { scene, serializer } = document;
  const textures = scene.textures ??= [];
  const bins = scene.bins ??= [];
  const slot = newCubemapName === undefined ? reusableTexture(document, probe) : -1;
  const bin = slot < 0 ? bins.length : (textures[slot] as SerializedRawCubemap).mipmaps[0][0][1][0];
  const name = slot >= 0 && probe.mode === ReflectionProbeMode.Custom ? textures[slot].name : newCubemapName;
  const data = cubemapData(probe, capture, bin, name);
  const buffer = capture.pixels.buffer as ArrayBuffer;
  const buffers: ArrayBuffer[] = [];

  buffers[bin] = buffer;
  const source = deserializeRawCubemap(data, buffers);

  document.composition.sceneRoot.sourceScene!.objectsDataCache.set(data.id, source as spec.EffectsObjectData);
  const texture = serializer.object(data.id) as Texture;

  bins[bin] = {
    id: generateGUID(), dataType: spec.DataType.BinaryAsset,
    url: 'data:application/octet-stream;base64,' + encodeBase64(new Uint8Array(buffer)),
  };
  textures[slot < 0 ? textures.length : slot] = data;
  if (probe.mode === ReflectionProbeMode.Custom) {
    probe.customBakedTexture = texture;
  } else {
    probe.bakedTexture = texture;
  }
}

export async function bakeSceneReflectionProbes (document: SceneDocument, selected?: ReflectionProbeComponent, newCubemapName?: string): Promise<void> {
  const probes: ReflectionProbeComponent[] = [];
  let hasLighting = !!document.displayedLightmap?.lightData;

  if (selected) {
    probes.push(selected);
  } else {
    for (const item of document.composition.items) {
      for (const probe of item.getComponents(ReflectionProbeComponent)) {
        if (probe.isActiveAndEnabled && probe.mode === ReflectionProbeMode.Baked) {
          probes.push(probe);
          hasLighting ||= !!probe.bakedTexture;
        }
      }
    }
  }
  const label = selected ? 'Bake Reflection Probe' : 'Bake All Reflection Probes';
  const revision = document.bakeRevision;
  const { engine } = document.composition;
  const isCurrent = () => !document.composition.isDestroyed && document.bakeRevision === revision;
  let captures: ReflectionCaptureData[];

  if (!selected && hasLighting && probes.length > 1) {
    // Refresh existing snapshots in order without publishing partial results to the scene.
    const snapshots = new Map<ReflectionProbeComponent, Texture>();

    captures = [];
    for (const probe of probes) {
      const [capture] = await bakeReflectionProbes(engine, [probe], false, snapshots);

      captures.push(capture);
      if (captures.length === probes.length || !isCurrent()) {
        break;
      }
      const source = deserializeRawCubemap(cubemapData(probe, capture, 0), [capture.pixels.buffer as ArrayBuffer]);

      snapshots.set(probe, Texture.create(engine, source));
    }
    for (const texture of snapshots.values()) {
      texture.dispose();
    }
  } else {
    captures = await bakeReflectionProbes(engine, probes, !selected && !hasLighting);
  }

  // A scene edit or closing the composition can invalidate the captured probes while filtering.
  if (!isCurrent()) {
    return;
  }
  document.begin(label);
  document.observe(label, () => {
    for (let i = 0; i < probes.length; i++) {
      storeProbe(document, probes[i], captures[i], newCubemapName);
    }
  }, probes);
  document.commit(true);
}
