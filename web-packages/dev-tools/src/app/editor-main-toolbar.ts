import type { Engine } from '@galacean/effects';
import { Control, SizeFlags, TextOverflow, type Label } from '@galacean/effects-plugin-gui';
import { ContentBrowserPanel } from '../features/content-browser/content-browser-panel';
import { SceneViewportPanel } from '../features/scene/viewport/scene-viewport-panel';
import { sceneWorkspace } from '../features/scene/scene-workspace';
import { editorCommands } from '../framework/commands/editor-commands';
import { EditorWindow } from '../framework/windows/editor-window';
import { append, expand } from '../ui/controls/layout';
import { EditorToolbar } from '../ui/controls/toolbar';
import { setTooltip } from '../ui/controls/tooltip';
import { EditorIconButton, type EditorIcon } from '../ui/icons/control-icons';
import { editorMetrics } from '../ui/theme/control-theme';

export class EditorMainToolbar extends EditorToolbar {
  private readonly commands: { button: EditorIconButton, command: string }[] = [];
  private readonly sceneName: Label;

  constructor (engine: Engine) {
    super(engine, editorMetrics.mainToolbarHeight - 12);
    this.command('save', 'Save Current Scene (Ctrl+S)', 'scene.save');
    const browse = this.button('browseContent', 'Content Browser');

    browse.on('pressed', () => EditorWindow.getWindow(ContentBrowserPanel).open());
    this.separator();
    this.command('settings', 'Project Settings', 'project.settings');
    this.command('light', 'Build Lighting Only (Ctrl+Shift+;)', 'scene.build-lighting');
    this.separator();
    const scene = this.button('scene', 'Scene');

    scene.on('pressed', () => EditorWindow.getWindow(SceneViewportPanel).open());
    this.sceneName = this.label(''); this.sceneName.textOverflow = TextOverflow.Ellipsis;
    this.sceneName.setCustomMinimumSize(40, 0);
    append(this, expand(new Control(engine), true, false));
  }
  private button (icon: EditorIcon, tooltip: string): EditorIconButton {
    const button = append(this, new EditorIconButton(this.engine, icon));

    button.themeTypeVariation = 'EditorMainToolbarButton'; button.iconSize = 20;
    button.setCustomMinimumSize(32, 28); button.verticalSizeFlags = SizeFlags.ShrinkCenter;
    setTooltip(button, tooltip);

    return button;
  }
  private command (icon: EditorIcon, tooltip: string, command: string): void {
    const button = this.button(icon, tooltip);

    button.on('pressed', () => editorCommands.execute(command)); this.commands.push({ button, command });
  }
  override update (delta: number): void {
    const document = sceneWorkspace.current;

    this.sceneName.text = document ? document.name + (document.dirty ? '*' : '') : 'No Scene';
    for (const { button, command } of this.commands) { button.disabled = !editorCommands.canExecute(command); }
    super.update(delta);
  }
}
