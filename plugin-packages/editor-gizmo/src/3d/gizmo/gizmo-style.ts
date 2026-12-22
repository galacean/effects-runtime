import { glContext, math } from '@galacean/effects';

/** Linear RGB used by the selection outline. */
export const selectionColor = new math.Vector3(0.828, 0.364, 0.003);

/** Wireframes and icons write directly to the display target. */
export const selectionDisplayColor = new math.Vector3(
  toDisplayChannel(selectionColor.x),
  toDisplayChannel(selectionColor.y),
  toDisplayChannel(selectionColor.z),
);

function toDisplayChannel (value: number): number {
  // Quantize to 8-bit linear color before gamma encoding.
  return (Math.round(value * 255) / 255) ** (1 / 2.2);
}

export const renderMode = glContext.TRIANGLES;
export const gizmoOpacity = 0.9;
export const transformGizmoStyle = {
  size: 80,
  axisLength: 0.8,
  lineWidth: 2,
  screenRingRadius: 1.1,
  hoverColor: [1, 0.769005066, 0.169762673],
  interactColor: [1, 1, 0],
};
/** Screen-space sizes in CSS pixels. */
export const directionGizmoStyle = { size: 80, margin: 12, axisLength: 26, markerSize: 20, lineWidth: 1.5 };
