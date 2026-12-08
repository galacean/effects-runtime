import { Euler, Matrix4, Quaternion } from '@galacean/effects-math/es/core/index';
import * as spec from '@galacean/effects-specification';
import { BezierCurve, createValueGetter, InterpolationMode } from '../math/value-getters';
import { mapTransformCurve } from './transform';

export const axes = ['x', 'y', 'z'] as const;
type ScalarCurve = spec.FixedNumberExpression | number;
type EulerCurves = [ScalarCurve, ScalarCurve, ScalarCurve];
type ConvertedCurves = [spec.FixedNumberExpression, spec.FixedNumberExpression, spec.FixedNumberExpression];

/** The pre-3.11 node matrix used the inverse of the quaternion made from its Euler angles. */
export function oldRotation (angles: spec.Vector3Data): Quaternion {
  return Quaternion.fromEuler(new Euler(angles.x, angles.y, angles.z)).conjugate();
}

export function nativeAngles (rotation: Quaternion, reference: spec.Vector3Data): spec.Vector3Data {
  const m = new Matrix4().setFromQuaternion(rotation).elements;
  const cosPitch = Math.hypot(m[0], m[1]);
  const deg = 180 / Math.PI;
  const y = Math.atan2(-m[2], cosPitch) * deg;
  const nearest = (value: number, ref: number) => value + 360 * Math.round((ref - value) / 360);

  if (cosPitch < 1e-10) {
    const sign = Math.sign(y);
    const heading = reference.z - sign * reference.x;
    const difference = nearest(Math.atan2(-m[4], m[5]) * deg, heading) - heading;

    return { x: reference.x - sign * difference / 2, y: nearest(y, reference.y), z: reference.z + difference / 2 };
  }
  const x = Math.atan2(m[6], m[10]) * deg;
  const z = Math.atan2(m[1], m[0]) * deg;
  const near = (x: number, y: number, z: number) => ({ x: nearest(x, reference.x), y: nearest(y, reference.y), z: nearest(z, reference.z) });
  const first = near(x, y, z), second = near(x + 180, 180 - y, z + 180);
  const distance = (angle: spec.Vector3Data) => (angle.x - reference.x) ** 2 + (angle.y - reference.y) ** 2 + (angle.z - reference.z) ** 2;

  return distance(first) <= distance(second) ? first : second;
}

export function negateAngles (a: spec.Vector3Data): spec.Vector3Data {
  return { x: -a.x || 0, y: -a.y || 0, z: -a.z || 0 };
}

function hasAngle (curve: ScalarCurve): boolean {
  if (typeof curve === 'number') { return curve !== 0; }
  if (curve[0] === spec.ValueType.CONSTANT) { return curve[1] !== 0; }
  if (curve[0] === spec.ValueType.LINE) { return curve[1].some(key => key[1] !== 0); }

  return curve[0] !== spec.ValueType.BEZIER_CURVE || curve[1].some(key => key[1].some((v, i) => i % 2 === 1 && v !== 0));
}

interface CurveTimes {
  knots: Set<number>,
  jumps: Set<number>,
}

/** Preserve the input key times and identify discontinuities. */
function scalarSampler (curve: ScalarCurve, times: CurveTimes): (time: number) => number {
  const getter = createValueGetter(curve);

  if (getter instanceof BezierCurve) {
    const keys = getter.getKeyFrames();

    keys.forEach(({ time }, index) => {
      times.knots.add(time);
      if (keys[index - 1]?.interpolationMode === InterpolationMode.Constant) { times.jumps.add(time); }
    });
  } else if (typeof curve !== 'number' && curve[0] === spec.ValueType.LINE) {
    curve[1].forEach(([time]) => times.knots.add(time));
  }

  return time => getter.getValue(time);
}

type Sample = { time: number, value: spec.Vector3Data };
const lerp = (a: spec.Vector3Data, b: spec.Vector3Data, t: number) => ({
  x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
});

/** Fit default-order Euler curves to the old orientation, including whole turns and held keys. */
function bakeRotation (
  at: (time: number) => spec.Vector3Data, start: number, end: number,
  times: CurveTimes,
): Sample[] {
  let previous = at(start);
  const samples = [{ time: start, value: nativeAngles(oldRotation(previous), negateAngles(previous)) }];
  const knots = Array.from(times.knots).filter(time => time > start && time < end).sort((a, b) => a - b);

  knots.push(end);
  // Small angular errors are visible on glossy surfaces.
  const minDot = Math.cos(0.001 * Math.PI / 360);
  const far = (angles: spec.Vector3Data) => axes.some(axis => Math.abs(angles[axis] - previous[axis]) > 75);
  const append = (until: number, angles: spec.Vector3Data, depth: number): void => {
    const last = samples[samples.length - 1];
    const right = nativeAngles(oldRotation(angles), last.value);
    const span = until - last.time;
    let subdivide = far(angles);

    for (let i = 1; i < 8 && !subdivide && depth < 24; i++) {
      const ratio = i / 8;
      const actual = at(last.time + span * ratio);
      const { x, y, z } = lerp(last.value, right, ratio);
      const interpolated = Quaternion.fromEuler(new Euler(x, y, z));

      subdivide = far(actual) || Math.abs(interpolated.dot(oldRotation(actual))) < minDot;
    }
    if (subdivide && depth < 24) {
      const mid = last.time + span / 2;

      append(mid, at(mid), depth + 1);
      append(until, angles, depth + 1);

      return;
    }
    samples.push({ time: until, value: right });
    previous = angles;
  };

  for (const time of knots) {
    const last = samples[samples.length - 1];

    if (time === last.time) { continue; }
    if (times.jumps.has(time)) {
      const before = time - Math.min((time - last.time) * 1e-8, 1e-8);

      append(time, at(before), 0);
      previous = at(time);
      samples.push({ time, value: nativeAngles(oldRotation(previous), samples[samples.length - 1].value) });
    } else {
      append(time, at(time), 0);
    }
  }

  return samples;
}

export function convertEulerCurves (curves: spec.Vector3CurveData): spec.Vector3CurveData;
export function convertEulerCurves (curves: EulerCurves, endTime?: number): ConvertedCurves;
export function convertEulerCurves (curves: EulerCurves, endTime?: number): ConvertedCurves {
  if (curves.filter(hasAngle).length <= 1) {
    const [x, y, z] = curves;

    return [mapTransformCurve(x, -1), mapTransformCurve(y, -1), mapTransformCurve(z, -1)];
  }
  const times: CurveTimes = { knots: new Set(), jumps: new Set() };
  const [x, y, z] = curves.map(curve => scalarSampler(curve, times));
  const knots = Array.from(times.knots);
  const start = knots.reduce((edge, time) => Math.min(edge, time), 0);
  const end = endTime ?? knots.reduce((edge, time) => Math.max(edge, time), 0);

  const samples = bakeRotation(time => ({ x: x(time), y: y(time), z: z(time) }), start, end, times);
  const keys = (axis: typeof axes[number]): spec.BezierValue => [
    spec.ValueType.BEZIER_CURVE, samples.map(({ time, value }) => [spec.BezierKeyframeType.LINE, [time, value[axis]]]),
  ];

  return [keys('x'), keys('y'), keys('z')];
}

export function convertTimelineRotation (
  rotation: spec.RotationOverLifetime, initial: spec.Vector3Data, endTime: number,
): spec.RotationOverLifetime | undefined {
  const { separateAxes, x, y, z } = rotation;
  const channels = [separateAxes ? x : undefined, separateAxes ? y : undefined, z] as const;

  if (channels.every(channel => channel === undefined)) { return; }
  const curves: EulerCurves = [channels[0] ?? initial.x, channels[1] ?? initial.y, channels[2] ?? initial.z];
  const [rx, ry, rz] = curves.filter(hasAngle).length > 1
    ? convertEulerCurves(curves, endTime)
    : channels.map(channel => channel === undefined ? undefined : mapTransformCurve(channel, -1));

  return { ...rotation, separateAxes: true, x: rx, y: ry, z: rz };
}
