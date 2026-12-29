import { math, spec } from '@galacean/effects';
import { editorStyleSettings, marqueeSelectionStyle } from '../../editor-style';
import { defineConfig } from '../../configs/config-definition';
import type {
  EffectsEditModeConfig,
  IconConfig,
  ItemCreateConfig,
  MaskConfig,
  ImageCutConfig,
  ImageExpandConfig,
  SelectionBehaviorConfig,
  SelectionPreviewConfig,
  SelectionTransformConfig,
  SnapConfig,
  SpriteTextEditConfig,
  ResizeSelectionConfig,
  TransformHandlesConfig,
  CurveConfig,
  GradientConfig,
  CrystalLatticeConfig,
  FFDWireframeConfig,
  ViewportNavigationConfig,
  ViewportOverlayConfig,
  RulerConfig,
  PenConfig,
  ShapeConfig,
} from './types';

export { DEFAULT_LOADING_FRAGMENT, loadingConfig } from './loading-config';

export const effectsEditModeConfig = defineConfig<'mode.effects-edit', EffectsEditModeConfig>({
  id: 'mode.effects-edit',
  defaults: { allowTransform: true },
});

export const rulerConfig = defineConfig<'ruler', RulerConfig>({
  id: 'ruler',
  defaults: {
    origin: { x: 0, y: 0 },
    linesVisible: true,
    snapMode: 'shift',
    snapTargets: 'scene',
    enabled: true,
    editable: true,
    rulerSize: 20,
    rulerValueScale: 1,
    guideSelectionMode: 'ruler',
    guideColor: 0x0d99ffe6,
    selectedGuideColor: 0xf59e0be6,
    guideLineWidth: 1,
    guideHitDistance: 5,
    rulerTextColor: 0x6b7280ff,
    rulerGridColor: 0x6b7280ff,
    rulerBackgroundColor: 0xf3f4f6ff,
    guidePositionVisible: true,
    guidePositionFontSize: 10,
    guidePositionTextColor: 0xffffffff,
    guidePositionBackgroundColor: 0xf59e0bf2,
    shiftSnapEnabled: true,
    shiftSnapDistance: 5,
  },
});

export const viewportNavigationConfig = defineConfig<'viewport.navigation', ViewportNavigationConfig>({
  id: 'viewport.navigation',
  defaults: {
    scrollWheelZoom: false,
    invertZoom: false,
    zoomStep: 0.1,
  },
});

export const viewportOverlayConfig = defineConfig<'viewport.overlay', ViewportOverlayConfig>({
  id: 'viewport.overlay',
  defaults: {
    boxColor: 0xFF0000FF,
    boxWidth: 1,
    outerMaskEnabled: true,
    markColor: 0x0000002B,
    safeAreaEnabled: true,
    safeAreaBoxColor: 0x00FF004D,
  },
});

export const selectionPreviewConfig = defineConfig<'selection.preview', SelectionPreviewConfig>({
  id: 'selection.preview',
  defaults: {
    videoPreSelectedPlay: true,
    preSelectedColor: 0x3b82f6ff,
    preSelectedWidth: 2,
    regionBoxColor: marqueeSelectionStyle.fillColor,
    regionWireframeColor: marqueeSelectionStyle.lineColor,
    regionWireframeWidth: marqueeSelectionStyle.lineThickness,
  },
});

export const selectionBehaviorConfig = defineConfig<'selection.behavior', SelectionBehaviorConfig>({
  id: 'selection.behavior',
  defaults: { compositionSelection: 'children' },
});

export const selectionTransformConfig = defineConfig<'selection.transform', SelectionTransformConfig>({
  id: 'selection.transform',
  defaults: {},
});

export const selectionSnapConfig = defineConfig<'selection.snap', SnapConfig>({
  id: 'selection.snap',
  defaults: {
    enabled: true,
    lineWidth: 0.8,
    lineColor: 0xF24822FF,
    distance: 5,
  },
});

const xAxisColor = parseInt(new math.Color(...editorStyleSettings.xAxisColor, 1).toHexString().slice(1), 16);
const yAxisColor = parseInt(new math.Color(...editorStyleSettings.yAxisColor, 1).toHexString().slice(1), 16);

export const transformHandlesConfig = defineConfig<'transform-handles', TransformHandlesConfig>({
  id: 'transform-handles',
  defaults: {
    xAxisEnabled: true,
    yAxisEnabled: true,
    anchorEnabled: true,
    xAxisLineColor: xAxisColor,
    yAxisLineColor: yAxisColor,
    xAxisFillColor: xAxisColor,
    yAxisFillColor: yAxisColor,
    axisLineWidth: 2,
    activeAxisLineWidth: 3,
    axisLength: 60,
    axisArrowLength: 10,
    axisArrowWidth: 8,
    anchorRadius: 6,
    anchorFillRadius: 4,
    anchorLineColor: 0x41FAEFFF,
    anchorLineWidth: 1,
    anchorFillColor: 0xFFFFFFFF,
    groupCornerSize: 8,
    groupCornerLineColor: 0x41FAEFFF,
    groupCornerLineWidth: 1,
    groupCornerFillColor: 0xFFFFFFFF,
    labelFontSize: 12,
    labelTextColor: 0xFFFFFFFF,
    labelBackgroundColor: 0x000000BF,
    labelPaddingX: 8,
    labelPaddingY: 6,
    labelLineGap: 4,
    labelOffsetX: 10,
    labelOffsetY: 10,
  },
});

export const curveConfig = defineConfig<'curve', CurveConfig>({
  id: 'curve',
  defaults: {
    pathColor: 0x3B82F6FF,
    pathWidth: 2,
    pathOutlineColor: 0xFFFFFFCC,
    pathOutlineWidth: 4,
    controlLineColor: 0x94A3B8FF,
    controlLineWidth: 1,
    controlLineOutlineColor: 0xFFFFFFCC,
    controlLineOutlineWidth: 3,
    pointSize: 8,
    selectedPointSize: 10,
    hoverPointSize: 10,
    pointFillColor: 0xFFFFFFFF,
    selectedPointFillColor: 0x3B82F6FF,
    hoverPointFillColor: 0xDBEAFEFF,
    pointLineColor: 0x3B82F6FF,
    pointLineWidth: 1.5,
    pointOutlineColor: 0xFFFFFFCC,
    pointOutlineWidth: 1,
    controlPointRadius: 4,
    selectedControlPointRadius: 5,
    hoverControlPointRadius: 5,
    controlPointFillColor: 0xFFFFFFFF,
    selectedControlPointFillColor: 0xD97706FF,
    hoverControlPointFillColor: 0xFEF3C7FF,
    controlPointLineColor: 0xD97706FF,
    controlPointLineWidth: 1.5,
    controlPointOutlineColor: 0xFFFFFFCC,
    controlPointOutlineWidth: 1,
  },
});

export const gradientConfig = defineConfig<'gradient', GradientConfig>({
  id: 'gradient',
  defaults: {
    lineColor: 0x41FAEFFF,
    lineWidth: 1,
    rangeLineColor: 0x41FAEFFF,
    rangeLineWidth: 1,
    rotationRadius: 12,
    rotationLineColor: 0x41FAEFFF,
    rotationLineWidth: 1,
    endpointRadius: 4,
    endpointFillColor: 0x41FAEFFF,
    endpointLineColor: 0x41FAEFFF,
    endpointLineWidth: 0,
    stopWidth: 12,
    stopHeight: 14,
    stopOffset: 12,
    stopLineColor: 0xFFFFFFFF,
    stopLineWidth: 1,
    selectedStopLineColor: 0x41FAEFFF,
    selectedStopLineWidth: 2,
    labelFontSize: 12,
    labelTextColor: 0x41FAEFFF,
    labelOffsetX: 10,
    labelOffsetY: 16,
  },
});

export const crystalLatticeConfig = defineConfig<'crystal-lattice', CrystalLatticeConfig>({
  id: 'crystal-lattice',
  defaults: {
    showMoveLabel: false,
    lineColor: 0x999999FF,
    lineWidth: 1,
    boundaryLineColor: 0x41FAEFFF,
    boundaryLineWidth: 2,
    selectedLineColor: 0x41FAEFFF,
    selectedLineWidth: 3,
    pointRadius: 3.5,
    selectedPointRadius: 4.5,
    pointFillColor: 0xFFFFFFFF,
    selectedPointFillColor: 0x41FAEFFF,
    softPointFillColor: 0xFFB34FFF,
    pointBorderColor: 0x18324FFF,
    pointBorderWidth: 1.5,
    hoverRingRadius: 7.5,
    hoverRingColor: 0x41FAEFFF,
    hoverRingWidth: 1.5,
    hoverRingOutlineColor: 0x18324FFF,
    hoverRingOutlineWidth: 3,
    frameLineColor: 0x41FAEFFF,
    frameLineWidth: 1,
    framePadding: 12,
    frameMinSize: 36,
    cornerSize: 8,
    cornerFillColor: 0x41FAEFFF,
    cornerLineColor: 0x41FAEFFF,
    cornerLineWidth: 0,
    centerSize: 8,
    centerLineColor: 0x41FAEFFF,
    centerLineWidth: 1,
    softRangeLineColor: 0xFFB34F99,
    softRangeLineWidth: 1,
    marqueeLineColor: marqueeSelectionStyle.lineColor,
    marqueeLineWidth: marqueeSelectionStyle.lineThickness,
    marqueeFillColor: marqueeSelectionStyle.fillColor,
    labelFontSize: 12,
    labelTextColor: 0xFFFFFFFF,
    labelBackgroundColor: 0x000000BF,
    labelPaddingX: 6,
    labelPaddingY: 4,
    labelOffsetX: 12,
    labelOffsetY: 12,
    labelViewportMargin: 4,
  },
});

export const ffdWireframeConfig = defineConfig<'ffd-wireframe', FFDWireframeConfig>({
  id: 'ffd-wireframe',
  defaults: {
    lineColor: 0xFF0000FF,
    lineWidth: 1,
  },
});

export const resizeSelectionConfig = defineConfig<'resize-selection', ResizeSelectionConfig>({
  id: 'resize-selection',
  defaults: {
    pixelRatio: 1,
    contentRatio: 1,
    wireframeColor: 0x3b82f6ff,
    wireframeWidth: 1.5,
    cornerFillColor: 0xFFFFFFFF,
    cornerLineColor: 0x3b82f6ff,
    cornerLineWidth: 1.5,
    scaleCircleSize: 4,
    rotationCircleSize: 7,
    infoShowEnabled: true,
    nameShowEnabled: true,
    sizeShowEnabled: true,
    sizeTextColor: 0x666666FF,
    nameTextColor: 0x666666FF,
    frameMoveLineColor: 0x3b82f6ff,
    frameMoveLineWidth: 2,
    imageLogoUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*F2wVS7x0MfIAAAAAQBAAAAgAev-aAQ/original',
    groupLogoUrl: 'https://mdn.alipayobjects.com/huamei_ppzin5/afts/img/Yo69Sr7boqYAAAAAH3AAAAgADjdkAQFr/original',
    textLogoUrl: 'https://mdn.alipayobjects.com/huamei_ppzin5/afts/img/Yo69Sr7boqYAAAAAH3AAAAgADjdkAQFr/original',
    videoLogoUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*w1fnS4mq0VgAAAAAQCAAAAgAev-aAQ/original',
    frameLogoUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*DRF_RpndkjUAAAAAQDAAAAgAev-aAQ/original',
    effectsLogoUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*RMewR4ruUnYAAAAAQGAAAAgAev-aAQ/original',
  },
});

export const imageCutConfig = defineConfig<'tool.image-cut', ImageCutConfig>({
  id: 'tool.image-cut',
  defaults: {
    maskColor: 0xFFFFFF80,
    cutBoxLineWidth: 2,
    cutBoxLineColor: 0x6A34FFFF,
    itemBoxLineWidth: 1,
    itemBoxLineColor: 0x6A34FFFF,
    cutBoxCornerRadius: 5,
    cutBoxCornerFillColor: 0xFFFFFFFF,
    cutBoxCornerLineWidth: 2,
    cutBoxCornerLineColor: 0x6A34FFFF,
    scaleInteractionDistance: 8,
    directionScaleInteractionDistance: 5,
    gridLineWidth: 1,
    gridLineColor: 0xFFFFFFFF,
    gridCount: 2,
  },
});

export const imageExpandConfig = defineConfig<'tool.image-expand', ImageExpandConfig>({
  id: 'tool.image-expand',
  defaults: {
    maskColor: 0x6A34FF33,
    expandBoxLineWidth: 2,
    expandBoxLineColor: 0x6A34FFFF,
    expandBoxCornerRadius: 5,
    expandBoxCornerLineWidth: 2,
    expandBoxCornerLineColor: 0x6A34FFFF,
    expandBoxCornerFillColor: 0xFFFFFFFF,
    scaleInteractionDistance: 8,
    directionScaleInteractionDistance: 5,
    gridLineWidth: 1,
    gridLineColor: 0xFFFFFFFF,
    gridCount: 2,
  },
});

export const maskConfig = defineConfig<'tool.mask', MaskConfig>({
  id: 'tool.mask',
  defaults: {
    maskImage: '',
    brushSize: 20,
    brushColor: 0x6A34FF80,
    maskColor: 0x00FF00FF,
    maskBackgroundColor: 0xFFFFFFFF,
    boxLineWidth: 1,
    boxLineColor: 0x6A34FFFF,
  },
});

export const spriteTextEditConfig = defineConfig<'tool.sprite-text-edit', SpriteTextEditConfig>({
  id: 'tool.sprite-text-edit',
  defaults: {
    textColor: 0xFFFFFFFF,
    preSelectedTextColor: 0xFFFFFFFF,
    boxLineWidth: 3,
    dashLineDash: 8,
    dashLineGap: 8,
    editBoxColor: 0x3B82F626,
    editBoxLineColor: 0x3B82F6FF,
    editBoxPreSelectedColor: 0x3B82F640,
    editBoxLinePreSelectedColor: 0x3B82F6FF,
    hasChangedEditBoxColor: 0x22C55E33,
    hasChangedEditBoxLineColor: 0x22C55EFF,
    hasChangedEditBoxPreSelectedColor: 0x22C55E4D,
    hasChangedEditBoxLinePreSelectedColor: 0x22C55EFF,
    editBoxSelectedColor: 0xFFFF0099,
  },
});

export const iconConfig = defineConfig<'feedback.icon', IconConfig>({
  id: 'feedback.icon',
  defaults: {
    autoShow: true,
    videoPlayButtonEnabled: true,
    videoPlayUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*ORMmSYYHIHUAAAAAJbAAAAgAev-aAQ/original',
    videoPlayShift: [20, 20],
    videoPlayWidth: 20,
    videoPlayHeight: 20,
    imageGeneratorUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*bYB-TIEWLBkAAAAAQGAAAAgAev-aAQ/original',
    videoGeneratorUrl: 'https://mdn.alipayobjects.com/huamei_ixsp8m/afts/img/A*6cTFT44CuKEAAAAAQCAAAAgAev-aAQ/original',
    generatorWidth: 200,
    generatorHeight: 200,
  },
});

export const itemCreateConfig = defineConfig<'tool.item-create', ItemCreateConfig>({
  id: 'tool.item-create',
  defaults: {
    frameBorderColor: 0x2178FFCC,
    frameBorderWidth: 1,
    frameFillColor: 0x2178FF26,
    frameChildBoxColor: 0x2178FF59,
  },
});

const initialShapeStyle = {
  initialStrokeEnabled: true,
  initialOpacity: 1,
  initialStrokeAlignment: 0.5,
  initialStrokeMiterLimit: 10,
  initialFillColor: 0xffffffff,
  initialStrokeColor: 0x000000ff,
  initialStrokeWidth: 0,
  initialStrokeCap: spec.LineCap.Round,
  initialStrokeJoin: spec.LineJoin.Round,
};

export const penConfig = defineConfig<'tool.pen', PenConfig>({
  id: 'tool.pen',
  defaults: {
    ...initialShapeStyle,
    initialStrokeWidth: 0.02,
    hitDistance: 8,
    pointSize: 6,
    controlPointSize: 6,
    pointColor: 0xffffffff,
    selectedPointColor: 0x0d99ffff,
    pointLineColor: 0x0d99ffff,
    hoverPointLineColor: 0x80c8ffff,
    lineColor: 0x8c8c8cff,
    selectedLineColor: 0x0d99ffff,
    hoverLineColor: 0x80c8ffff,
    handleColor: 0xffffffff,
    selectedHandleColor: 0x0d99ffff,
    handleLineColor: 0x0d99ffff,
    hoverHandleLineColor: 0x80c8ffff,
    activeHandleLineColor: 0xff8a00ff,
    previewLineColor: 0x0d99ffff,
    lassoLineColor: 0x80c8ffff,
    lineWidth: 1.5,
    selectedLineWidth: 2,
    pointLineWidth: 1,
    controlPointLineWidth: 1,
    hoverLineWidth: 1.5,
    handleLineWidth: 1,
    activeHandleLineWidth: 1,
    previewLineWidth: 1,
    lassoLineWidth: 1,
  },
});

export const shapeConfig = defineConfig<'tool.shape', ShapeConfig>({
  id: 'tool.shape',
  defaults: {
    ...initialShapeStyle,
    initialFillEnabled: true,
    previewColor: 0x80c8ffcc,
    previewLineWidth: 1,
    defaultWidth: 2.4,
    defaultHeight: 1.6,
    minWidth: 0.0024,
    minHeight: 0.0016,
    minRadius: 0.0024,
    rectangleRoundness: 0,
    polygonPointCount: 6,
    polygonRadius: 0.5,
    polygonRoundness: 0,
    starPointCount: 5,
    starInnerRadius: 0.25,
    starOuterRadius: 0.5,
    starInnerRoundness: 0,
    starOuterRoundness: 0,
  },
});
