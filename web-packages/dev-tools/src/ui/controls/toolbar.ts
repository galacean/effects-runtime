import type { Engine } from '@galacean/effects';
import { math } from '@galacean/effects';
import { ButtonDrawMode, HBoxContainer, Label, SizeFlags, VerticalAlignment, VSeparator } from '@galacean/effects-plugin-gui';
import { EditorIconButton } from '../icons/control-icons';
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

/** The icon toggles the option; the adjacent menu selects its value. */
export class EditorViewportSplitButton extends HBoxContainer {
  readonly primary: EditorViewportToggleButton;
  readonly dropdown: EditorMenuButton;

  constructor (engine: Engine, icon: EditorIcon, read: () => boolean, write: (value: boolean) => void, actions: () => MenuAction[]) {
    super(engine);
    this.primary = new EditorViewportToggleButton(engine, icon, read, write);
    this.primary.themeTypeVariation = 'EditorViewportSplitToggle';
    this.dropdown = new EditorMenuButton(engine, '', actions);
    this.dropdown.themeTypeVariation = 'EditorViewportSplitMenu'; this.dropdown.showArrow = true;
    append(this, this.primary); append(this, this.dropdown);
  }
  override getMinimumSize (): math.Vector2 {
    return new math.Vector2(24 + this.dropdown.getCombinedMinimumSize().x, 24);
  }
  protected override sortChildren (): void {
    place(this.primary, 0, 0, 24, this.height); place(this.dropdown, 24, 0, this.width - 24, this.height);
  }
}
