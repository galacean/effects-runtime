import { math, type Transform } from '@galacean/effects';

const { Quaternion } = math;

type Quaternion = math.Quaternion;

/** Read the authored angles when they still describe the current quaternion. */
export function getTransformRotation (transform: Transform): math.Euler {
  const hint = transform.rotation;
  const quaternion = new Quaternion().setFromEuler(hint).conjugate();

  return Math.abs(quaternion.dot(transform.getQuaternion())) > 1 - 1e-10
    ? hint.clone() : getContinuousRotation(transform.getQuaternion(), new math.Euler());
}

export function getContinuousRotation (quaternion: Quaternion, previous: math.Euler): math.Euler {
  const matrix = new math.Matrix4().setFromQuaternion(quaternion.clone().conjugate()).elements;
  const cosPitch = Math.hypot(matrix[0], matrix[1]);
  const degrees = 180 / Math.PI;
  const rotation = new math.Euler(
    Math.atan2(matrix[6], matrix[10]) * degrees,
    Math.atan2(-matrix[2], cosPitch) * degrees,
    Math.atan2(matrix[1], matrix[0]) * degrees,
    math.EulerOrder.ZYX,
  );
  const nearest = (value: number, reference: number) => value + 360 * Math.round((reference - value) / 360);

  if (cosPitch < 1e-10) {
    rotation.x = 0;
    rotation.z = Math.atan2(-matrix[4], matrix[5]) * degrees;
  }
  // Both ZYX solutions describe the same orientation; keep the one nearest the previous angles.
  const candidates = [rotation, new math.Euler(rotation.x + 180, 180 - rotation.y, rotation.z + 180, rotation.order)];

  if (cosPitch < 1e-10) {
    const sign = Math.sign(rotation.y);
    const difference = nearest(rotation.z, previous.z - sign * previous.x) - (previous.z - sign * previous.x);

    candidates.push(new math.Euler(previous.x - sign * difference / 2, rotation.y, previous.z + difference / 2, rotation.order));
  }
  for (const candidate of candidates) {
    candidate.x = nearest(candidate.x, previous.x);
    candidate.y = nearest(candidate.y, previous.y);
    candidate.z = nearest(candidate.z, previous.z);
  }
  const distance = (value: math.Euler) => (value.x - previous.x) ** 2 + (value.y - previous.y) ** 2 + (value.z - previous.z) ** 2;

  return candidates.reduce((best, candidate) => distance(candidate) < distance(best) ? candidate : best);
}
