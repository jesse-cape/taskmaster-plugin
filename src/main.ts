import { Plugin } from 'obsidian';
import { registerCommands } from './commands';
import { taskmasterExtensions } from './editor/extension';
import {
	DEFAULT_SETTINGS,
	TaskmasterSettingTab,
	type TaskmasterSettings,
} from './settings';

export default class TaskmasterPlugin extends Plugin {
	settings: TaskmasterSettings = DEFAULT_SETTINGS;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.registerEditorExtension(taskmasterExtensions(this));
		registerCommands(this);
		this.addSettingTab(new TaskmasterSettingTab(this.app, this));
	}

	async loadSettings(): Promise<void> {
		const data = (await this.loadData()) as Partial<TaskmasterSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
		if (typeof this.settings.descriptionLabel !== 'string') {
			this.settings.descriptionLabel = DEFAULT_SETTINGS.descriptionLabel;
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
