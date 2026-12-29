import { math } from '@galacean/effects';
import { color, copyWithNewOpacity, editorColors as I } from '../../ui/theme/control-theme';

const headerHSV = I.header.clone().toLinear().toHSV();
const selectionHSV = I.selectionColor.clone().toLinear().toHSV();

export const SEQUENCE_COLORS = {
  background: color('202020'), brighterHeader: math.Color.fromHSV(headerHSV.r, headerHSV.g, Math.min(1, headerHSV.b * 2)).toGamma(),
  line: color('181818'), grid: color('343434'), minorGrid: color('2A2A2A'), muted: color('787878'),
  trackSelectionColor: copyWithNewOpacity(I.selectionColor, 0.2),
  sectionSelectionColor: copyWithNewOpacity(I.selectionColor, 0.8),
  sectionBodySelectionColor: math.Color.fromHSV(selectionHSV.r, selectionHSV.g * 0.5, Math.max(0.03, selectionHSV.b * 0.1), 0.8).toGamma(),
  highlightTint: copyWithNewOpacity(math.Color.WHITE, 0.15), hoverTint: copyWithNewOpacity(math.Color.WHITE, 0.05),
  keyBorderTint: new math.Color(0.05, 0.05, 0.05, 1).toGamma(),
  keyAuto: color('FC7C7C'), keyUser: color('E7B7BC', 0.65), keyBreak: color('9DDABC', 0.91),
  keyLinear: color('00CEB3'), keyConstant: color('00B2D9'),
  playhead: I.accentRed, playheadLine: copyWithNewOpacity(math.Color.WHITE, 0.5),
  rangeStart: color('3D9B48'), rangeEnd: color('B34B3D'), object: color('D49B45'),
  axes: I.axes,
  sections: { TransformTrack: color('535663'), SpriteColorTrack: color('59445D'),
    ActivationTrack: color('405C47'), default: color('525765') } as Record<string, math.Color>,
};
export const SEQUENCE_LAYOUT = {
  rowHeight: 24, objectHeight: 28, trackHeight: 27, groupHeight: 23, channelHeight: 22,
  rulerHeight: 38, toolbarHeight: 40, curveToolbarHeight: 40, footerHeight: 30, detailsHeight: 30, curveGutter: 38,
  treePadding: 4, treeIndent: 10, expanderSize: 16, rowIconSize: 16, columnIconSize: 14,
  toolbarIconSize: 20, toolbarButtonSize: 36, toolbarButtonHeight: 28, toolbarMenuWidth: 44, toolbarPadding: 6,
  columnSpacing: 22, columnRightPadding: 14, valueWidth: 64, valueHeight: 20,
  defaultOutlinerWidth: 360, minOutlinerWidth: 150, minTrackAreaWidth: 160, splitterWidth: 8,
};
export { curveTickStep as niceStep } from '../../ui/curve-editor/curve-screen-space';
