import type { Engine } from '@galacean/effects';
import { math } from '@galacean/effects';
import { Button, ButtonDrawMode, HBoxContainer, Label, SizeFlags, VerticalAlignment, VSeparator } from '@galacean/effects-plugin-gui';
import { EditorIconButton, paintIcon } from '../icons/control-icons';
import type { EditorIcon } from '../icons/control-icons';
import { editorColors, editorMetrics } from '../theme/control-theme';
import { append, place } from './layout';
import { EditorMenuButton, type MenuAction } from './menu';

export class EditorToolbar extends HBoxContainer {
  constructor (engine: Engine, height = editorMetrics.toolbarHeight) {
    super(engine); this.setCustomMinimumSize(0, height); this.setThemeConstantOverride('separation', 4);
  }
  separator (): VSeparator {
    const separator = append(this, new VSeparator(this.engine));

    separator.setCustomMinimumSize(1, 20); separator.verticalSizeFlags = SizeFlags.ShrinkCenter;

    return separator;
  }
  label (text: string): Label {
    const caption = append(this, new Label(this.engine, text));

    caption.verticalAlignment = VerticalAlignment.Center;

    return caption;
  }
  override draw (): void {
    this.fillRect(0, 0, this.width, this.height, editorColors.panel);
  }
}

export class EditorSplitButton extends HBoxContainer {
  readonly primary: Button;
  readonly dropdown: EditorMenuButton;

  constructor (engine: Engine, text: string) {
    super(engine);
    this.setThemeConstantOverride('separation', 0);
    this.primary = append(this, new Button(engine, text));
    this.primary.themeTypeVariation = 'EditorSplitAction';
    this.primary.horizontalSizeFlags = SizeFlags.ExpandFill;
    this.dropdown = append(this, new EditorMenuButton(engine, ''));
    this.dropdown.themeTypeVariation = 'EditorSplitMenu';
    this.dropdown.iconName = 'wideChevronDown';
    this.dropdown.setCustomMinimumSize(0, editorMetrics.fieldHeight);
  }
}

export class EditorToggleButton extends EditorIconButton {
  constructor (engine: Engine, icon: EditorIcon, private readonly read: () => boolean, private readonly write: (value: boolean) => void, text = '') {
    super(engine, icon, text); this.toggleMode = true; this.themeTypeVariation = 'EditorToggleButton';
    this.on('toggled', value => this.write(value));
  }
  override update (delta: number): void { this.setPressedNoSignal(this.read()); super.update(delta); }
  override getDrawMode (): ButtonDrawMode {
    if (this.disabled || !this.enabledInHierarchy) { return ButtonDrawMode.Disabled; }
    // Checked and unchecked presses share the neutral toolbar background.
    if (this.isPressing()) { return ButtonDrawMode.Hover; }

    return this.buttonPressed ? this.isHovered() ? ButtonDrawMode.HoverPressed : ButtonDrawMode.Pressed : this.isHovered() ? ButtonDrawMode.Hover : ButtonDrawMode.Normal;
  }
}

export class EditorViewportToggleButton extends EditorToggleButton {
  constructor (engine: Engine, icon: EditorIcon, read: () => boolean, write: (value: boolean) => void) {
    super(engine, icon, read, write); this.themeTypeVariation = 'EditorViewportToggleButton';
  }
  override update (delta: number): void {
    super.update(delta);
    this.iconTint = this.buttonPressed ? editorColors.accentBlue : editorColors.foreground;
  }
  override getDrawMode (): ButtonDrawMode {
    return this.disabled || !this.enabledInHierarchy ? ButtonDrawMode.Disabled : this.isPressing() ? ButtonDrawMode.Pressed : this.isHovered() ? ButtonDrawMode.Hover : ButtonDrawMode.Normal;
  }
}

class EditorViewportSettingsMenu extends EditorMenuButton {
  protected override drawDecoration (mode: ButtonDrawMode): void {
    const tint = mode === ButtonDrawMode.Disabled ? editorColors.disabled : mode === ButtonDrawMode.Normal ? editorColors.foreground : editorColors.foregroundHover;

    paintIcon(this, 'more', (this.width - 20) / 2, (this.height - 20) / 2, 20, tint);
  }
}

export class EditorViewportSplitButton extends HBoxContainer {
  readonly dropdown: EditorMenuButton;

  constructor (engine: Engine, readonly primary: EditorIconButton, actions: () => MenuAction[]) {
    super(engine);
    primary.themeTypeVariation = 'EditorViewportSplitButton';
    if (primary instanceof EditorViewportToggleButton) {
      this.dropdown = new EditorMenuButton(engine, '', actions);
      this.dropdown.themeTypeVariation = 'EditorViewportSplitMenu';
      this.dropdown.showArrow = true;
    } else {
      this.dropdown = new EditorViewportSettingsMenu(engine, '', actions);
      this.dropdown.themeTypeVariation = 'EditorViewportSettingsMenu';
      this.dropdown.setCustomMinimumSize(12, 24);
    }
    append(this, primary); append(this, this.dropdown);
  }
  override draw (): void {
    if (this.primary.isHovered() || this.dropdown.isHovered()) {
      this.drawStyleBox(this.getThemeStyleBox('normal', 'EditorViewportMenu'), 0, 0, this.width, this.height);
    }
  }
  override getMinimumSize (): math.Vector2 {
    return new math.Vector2(24 + this.dropdown.getCombinedMinimumSize().x, 24);
  }
  protected override sortChildren (): void {
    place(this.primary, 0, 0, 24, this.height); place(this.dropdown, 24, 0, this.width - 24, this.height);
  }
}
