import {
	PluginSettingTab,
	type App,
	type SettingDefinition,
	type SettingDefinitionItem,
} from 'obsidian';
import { isDateOrder, type DateOrder } from './editor/date-order';
import type TaskmasterPlugin from './main';

export interface TaskmasterSettings {
	descBackground: string;
	descText: string;
	chanBackground: string;
	chanText: string;
	dateFormat: DateOrder;
}

/** Faded grey-blue and light blue for DESC. Faded grey-orange and light orange for CHAN. */
export const DEFAULT_SETTINGS: TaskmasterSettings = {
	descBackground: '#4A5968',
	descText: '#D4EBFF',
	chanBackground: '#6B5648',
	chanText: '#FFD2AE',
	dateFormat: 'mdy',
};

const COLOR_VARS: Record<ColorKey, string> = {
	descBackground: '--taskmaster-desc-background',
	descText: '--taskmaster-desc-text',
	chanBackground: '--taskmaster-chan-background',
	chanText: '--taskmaster-chan-text',
};

const COLOR_KEYS = [
	'descBackground',
	'descText',
	'chanBackground',
	'chanText',
] as const satisfies readonly (keyof TaskmasterSettings)[];

type ColorKey = (typeof COLOR_KEYS)[number];

const HEX = /^#[0-9a-fA-F]{6}$/;
const styledDocuments = new Set<Document>();

export function normalizeSettings(data: unknown): TaskmasterSettings {
	const source = isRecord(data) ? data : {};
	return {
		descBackground: hexOr(source.descBackground, DEFAULT_SETTINGS.descBackground),
		descText: hexOr(source.descText, DEFAULT_SETTINGS.descText),
		chanBackground: hexOr(source.chanBackground, DEFAULT_SETTINGS.chanBackground),
		chanText: hexOr(source.chanText, DEFAULT_SETTINGS.chanText),
		dateFormat: isDateOrder(source.dateFormat) ? source.dateFormat : DEFAULT_SETTINGS.dateFormat,
	};
}

export function applyDataTagColors(settings: TaskmasterSettings, doc?: Document): void {
	if (doc) styledDocuments.add(doc);
	else {
		styledDocuments.add(document);
		styledDocuments.add(activeWindow.document);
	}
	for (const styled of styledDocuments) {
		const root = styled.documentElement;
		for (const key of COLOR_KEYS) {
			root.style.setProperty(COLOR_VARS[key], hexOr(settings[key], DEFAULT_SETTINGS[key]));
		}
	}
}

export function clearDataTagColors(): void {
	for (const doc of styledDocuments) {
		for (const key of COLOR_KEYS) {
			doc.documentElement.style.removeProperty(COLOR_VARS[key]);
		}
	}
	styledDocuments.clear();
}

export class TaskmasterSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly taskmaster: TaskmasterPlugin,
	) {
		super(app, taskmaster);
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: 'group',
				heading: 'Data tags',
				items: [
					colorControl(
						'Description background',
						'Background color of the DESC data tag.',
						'descBackground',
					),
					colorControl('Description text', 'Text color of the DESC data tag.', 'descText'),
					colorControl(
						'Channel background',
						'Background color of the CHAN data tag.',
						'chanBackground',
					),
					colorControl('Channel text', 'Text color of the CHAN data tag.', 'chanText'),
				],
			},
			{
				type: 'group',
				heading: 'Due date',
				items: [
					{
						name: 'Date format',
						desc: 'How a numeric due date is read, and how the date is shown on the task.',
						control: {
							type: 'dropdown',
							key: 'dateFormat',
							options: {
								mdy: 'MM/DD/YYYY',
								dmy: 'DD/MM/YYYY',
							},
							defaultValue: 'mdy',
						},
					},
				],
			},
		];
	}

	override getControlValue(key: string): unknown {
		if (key === 'dateFormat') return this.taskmaster.settings.dateFormat;
		if (!isColorKey(key)) return undefined;
		return this.taskmaster.settings[key];
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'dateFormat') {
			if (!isDateOrder(value)) return;
			this.taskmaster.settings.dateFormat = value;
			await this.taskmaster.saveSettings();
			return;
		}
		if (!isColorKey(key) || typeof value !== 'string' || !HEX.test(value)) return;
		this.taskmaster.settings[key] = value;
		await this.taskmaster.saveSettings();
	}
}

function colorControl(
	name: string,
	desc: string,
	key: ColorKey,
): SettingDefinition {
	return {
		name,
		desc,
		control: {
			type: 'color',
			key,
			validate: (value) => (HEX.test(value) ? undefined : 'Enter a color like #4A5968.'),
		},
	};
}

function isColorKey(key: string): key is (typeof COLOR_KEYS)[number] {
	return (COLOR_KEYS as readonly string[]).includes(key);
}

function hexOr(value: unknown, fallback: string): string {
	return typeof value === 'string' && HEX.test(value) ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}
