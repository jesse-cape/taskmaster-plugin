import type TaskmasterPlugin from './main';
import { tryAddDescription } from './editor/actions';
import { applyToEditor, contextForEditor, readEditor } from './editor/editing';

export function registerCommands(plugin: TaskmasterPlugin): void {
	plugin.addCommand({
		id: 'add-description',
		name: 'Add description',
		editorCheckCallback: (checking, editor) => {
			const state = readEditor(editor);
			const next = tryAddDescription(
				state,
				contextForEditor(editor, plugin.settings.descriptionLabel),
			);
			if (!next) return false;
			if (!checking) applyToEditor(editor, state.lines, next);
			return true;
		},
	});
}
