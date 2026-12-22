import type { math, Transform } from '@galacean/effects';

export function getEditorRotation (transform: Transform): math.Euler {
  return transform.rotation.clone();
}
