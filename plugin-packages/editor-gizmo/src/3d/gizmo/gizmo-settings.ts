import { glContext } from '@galacean/effects';

/** Display-space colors sampled from bright handle regions. */
export const color = {
  xAxisColor: [213 / 255, 62 / 255, 0],
  yAxisColor: [111 / 255, 171 / 255, 0],
  zAxisColor: [45 / 255, 134 / 255, 245 / 255],
  hoverColor: [1, 0.769005066, 0.169762673],
  highlightColor: [1, 1, 0],
};
export const renderMode = glContext.TRIANGLES;
export const gizmoOpacity = 0.9;
export const transformGizmoStyle = { size: 80, axisLength: 0.8, lineWidth: 2, screenRingRadius: 1.1 };
/** Screen-space sizes in CSS pixels. */
export const directionGizmoStyle = { size: 80, margin: 12, axisLength: 26, markerSize: 20, lineWidth: 1.5 };
