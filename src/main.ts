import { Plugin } from 'obsidian';
import { registerCommands } from './commands';
import { taskmasterExtensions } from './editor/extension';
import {
	applyDataTagColors,
	clearDataTagColors,
	normalizeSettings,
	TaskmasterSettingTab,
	type TaskmasterSettings,
} from './settings';

export default class TaskmasterPlugin extends Plugin {
	settings: TaskmasterSettings = normalizeSettings(null);

	async onload(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
		applyDataTagColors(this.settings);
		this.registerEvent(
			this.app.workspace.on('window-open', (_workspace, opened) => {
				applyDataTagColors(this.settings, opened.document);
			}),
		);
		this.addSettingTab(new TaskmasterSettingTab(this.app, this));
		this.registerEditorExtension(taskmasterExtensions());
		registerCommands(this);
	}

	onunload(): void {
		clearDataTagColors();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		applyDataTagColors(this.settings);
	}
}
