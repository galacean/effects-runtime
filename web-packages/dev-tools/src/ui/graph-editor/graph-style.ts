import { math } from '@galacean/effects';
import { color, editorColors } from '../theme/control-theme';

export class GraphStyle {
  static readonly titleFontScale = 1;
  static readonly contentFontScale = .9;
  static readonly titleSpacing = 6;
  static readonly pinRadius = 5.5;
  static readonly pinColumnSpacing = 16;
  static readonly nodeBorderThickness = 2;
  static readonly transitionWidth = 3;
  static readonly transitionOffset = 8;
  static readonly arrowHeadWidth = 5;
  static readonly gridSize = 16;
  static readonly gridRulePeriod = 8;
  static readonly gridBackground = color('262626');
  static readonly gridLine = color('2B2B2B');
  static readonly gridRule = color('191919');
  static readonly gridCenter = color('101010');
  static readonly selectionFill = editorColors.clear;
  static readonly selectionOutline = editorColors.foreground;
  static readonly s_defaultTitleColor = editorColors.header;
  static readonly s_nodeBackgroundColor = color('101010');
  static readonly s_nodeSelectedBorderColor = color('FF9C00');
  static readonly s_activeIndicatorBorderColor = new math.Color(0.196, 0.804, 0.196, 1);

  static readonly s_connectionColor = new math.Color(0.725, 0.725, 0.725, 1);
  static readonly s_connectionColorValid = new math.Color(0, 1, 0, 1);
  static readonly s_connectionColorInvalid = new math.Color(1, 0, 0, 1);
  static readonly s_connectionColorActive = new math.Color(0.196, 0.804, 0.196, 1);
  static readonly s_connectionColorHovered = new math.Color(1, 1, 1, 1);
  static readonly s_connectionColorSelected = new math.Color(1, 1, 0, 1);

  static readonly s_genericNodeSeparatorColor = new math.Color(0.392, 0.392, 0.392, 1);
  static readonly s_genericNodeInternalRegionDefaultColor = new math.Color(0.157, 0.157, 0.157, 1);

  static readonly s_activeBorderIndicatorThickness = 2;
  static readonly s_activeBorderIndicatorPadding = GraphStyle.s_activeBorderIndicatorThickness + 3;
}
