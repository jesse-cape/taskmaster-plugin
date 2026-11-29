import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from 'obsidian';
import type TaskmasterPlugin from './main';

export interface TaskmasterSettings {
	descriptionLabel: string;
}

export const DEFAULT_SETTINGS: TaskmasterSettings = {
	descriptionLabel: 'Description',
};

const DESCRIPTION_LABEL_DESC =
	'Text that marks the bullet under a task as its description. Shift+Enter on a task inserts that bullet. Enter on it creates the next task at the same indentation.';

/** Label used to recognize a description bullet. Blank values fall back to the default. */
export function normalizeLabel(label: string | undefined): string {
	const trimmed = label?.trim() ?? '';
	if (trimmed.length === 0 || /[\r\n]/.test(trimmed)) {
		return DEFAULT_SETTINGS.descriptionLabel;
	}
	return trimmed;
}

export class TaskmasterSettingTab extends PluginSettingTab {
	plugin: TaskmasterPlugin;

	constructor(app: App, plugin: TaskmasterPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	override display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Description label')
			.setDesc(DESCRIPTION_LABEL_DESC)
			.addText((text) => {
				text
					.setPlaceholder(DEFAULT_SETTINGS.descriptionLabel)
					.setValue(this.plugin.settings.descriptionLabel)
					.onChange(async (value) => {
						this.plugin.settings.descriptionLabel = value;
						await this.plugin.saveSettings();
					});
			});
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: 'Description label',
				desc: DESCRIPTION_LABEL_DESC,
				control: {
					type: 'text',
					key: 'descriptionLabel',
					defaultValue: DEFAULT_SETTINGS.descriptionLabel,
					placeholder: DEFAULT_SETTINGS.descriptionLabel,
					validate: (value) => {
						if (value.trim().length === 0) return 'Enter a label.';
						if (/[\r\n]/.test(value)) return 'The label must be a single line.';
						return;
					},
				},
			},
		];
	}

	override getControlValue(key: string): unknown {
		if (key === 'descriptionLabel') return this.plugin.settings.descriptionLabel;
		return undefined;
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		if (key !== 'descriptionLabel' || typeof value !== 'string') return;
		this.plugin.settings.descriptionLabel = value;
		await this.plugin.saveSettings();
	}
}
