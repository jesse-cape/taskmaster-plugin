import { StateEffect, StateField } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { MarkdownView, type App } from 'obsidian';
import { dateOrder, type DateOrder } from './date-order';

export const setDateOrderEffect = StateEffect.define<DateOrder>();

/** Date order for this editor. New editors read the latest saved order. */
export const dateOrderField = StateField.define<DateOrder>({
	create: () => dateOrder(),
	update(value, transaction) {
		let next = value;
		for (const effect of transaction.effects) {
			if (effect.is(setDateOrderEffect)) next = effect.value;
		}
		return next;
	},
});

/** Push a saved date order into editors that are already open. */
export function refreshDateOrder(app: App, order: DateOrder): void {
	app.workspace.iterateAllLeaves((leaf) => {
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		const cm = (view.editor as { cm?: unknown }).cm;
		if (cm instanceof EditorView) cm.dispatch({ effects: setDateOrderEffect.of(order) });
	});
}
