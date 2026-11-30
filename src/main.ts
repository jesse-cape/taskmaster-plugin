import { Plugin } from 'obsidian';
import { registerCommands } from './commands';
import { taskmasterExtensions } from './editor/extension';

export default class TaskmasterPlugin extends Plugin {
	async onload(): Promise<void> {
		this.registerEditorExtension(taskmasterExtensions());
		registerCommands(this);
	}
}
