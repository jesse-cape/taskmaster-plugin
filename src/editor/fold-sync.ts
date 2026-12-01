import { codeFolding, foldable, foldEffect, foldState, foldedRanges, unfoldEffect } from '@codemirror/language';
import { Annotation, StateEffect, type Transaction } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { applyToView, contextForView, readView } from './editing';
import { foldControls, matchTaskFolds } from './fold';
import { taskBlockAt, type TaskBlock } from './task-block';
import { todoListAt } from './todo-list';

const Syncing = Annotation.define<true>();

/**
 * Keep Obsidian's fold arrows and FOLD in agreement.
 * A marker collapses a task. The arrow opens or closes that one task, and
 * EXPAND or COLLAPSE opens or closes every task.
 */
export function taskFoldSync() {
	return ViewPlugin.fromClass(
		class {
			private pending: 'markers' | 'folds' | null = null;
			private timer = 0;

			constructor(view: EditorView) {
				this.schedule(view, 'folds');
			}

			update(update: ViewUpdate): void {
				if (update.transactions.some((tr) => tr.annotation(Syncing))) return;
				if (update.transactions.some(isUserFold)) this.schedule(update.view, 'markers');
				else if (update.docChanged) this.schedule(update.view, 'folds');
			}

			destroy(): void {
				window.clearTimeout(this.timer);
			}

			private schedule(view: EditorView, mode: 'markers' | 'folds'): void {
				this.pending = mode;
				window.clearTimeout(this.timer);
				this.timer = window.setTimeout(() => {
					const pending = this.pending;
					this.pending = null;
					if (pending === 'markers') this.applyMarkers(view);
					this.applyFolds(view);
				}, 0);
			}

			private applyMarkers(view: EditorView): void {
				const state = readView(view);
				const ctx = contextForView(view);
				const folded = new Set<number>();
				for (const control of foldControls(state.lines, ctx.tabSize)) {
					const block = taskBlockAt(state.lines, control.line, ctx.tabSize)?.block;
					if (block && foldsInBlock(view, block).length > 0) folded.add(control.line);
				}
				const next = matchTaskFolds(state, folded, ctx);
				if (next) applyToView(view, state.lines, next);
			}

			private applyFolds(view: EditorView): void {
				const state = readView(view);
				const ctx = contextForView(view);
				const effects: StateEffect<unknown>[] = [];
				for (const control of foldControls(state.lines, ctx.tabSize)) {
					const block = taskBlockAt(state.lines, control.line, ctx.tabSize)?.block;
					if (!block) continue;
					const existing = foldsInBlock(view, block);
					if (control.collapsed && existing.length === 0) {
						const line = view.state.doc.line(control.line + 1);
						const range = foldable(view.state, line.from, line.to) ?? manualRange(view, block);
						if (range) effects.push(foldEffect.of(range));
					} else if (!control.collapsed) {
						for (const fold of existing) effects.push(unfoldEffect.of(fold));
					}
				}
				dispatchFolds(view, effects);
			}
		},
	);
}

/** Open or close the editor folds for one list. The note text is updated separately. */
export function syncFoldChoice(view: EditorView, headerLine: number, mode: string): void {
	const state = readView(view);
	const ctx = contextForView(view);
	const list = todoListAt(state.lines, headerLine, ctx.tabSize);
	if (!list || list.headerLine !== headerLine) return;

	const effects: StateEffect<unknown>[] = [];
	for (const block of list.tasks) {
		const existing = foldsInBlock(view, block);
		if (mode === 'expand') {
			for (const fold of existing) effects.push(unfoldEffect.of(fold));
			continue;
		}
		if (mode !== 'collapse' || existing.length > 0 || !blockCanFold(block)) continue;
		const line = view.state.doc.line(block.task.line + 1);
		const range = foldable(view.state, line.from, line.to) ?? manualRange(view, block);
		if (range) effects.push(foldEffect.of(range));
	}
	dispatchFolds(view, effects);
}

function isUserFold(tr: Transaction): boolean {
	return tr.effects.some((effect) => effect.is(foldEffect) || effect.is(unfoldEffect));
}

/** Folds that cover a task or the lines nested under it. A fold often starts on the child line. */
function foldsInBlock(view: EditorView, block: TaskBlock): { from: number; to: number }[] {
	const doc = view.state.doc;
	const taskLine = block.task.line;
	const endLine = block.endLine;
	if (taskLine < 0 || endLine < taskLine || endLine >= doc.lines) return [];
	const from = doc.line(taskLine + 1).from;
	const to = doc.line(endLine + 1).to;
	const folds: { from: number; to: number }[] = [];
	const seen = new Set<string>();
	foldedRanges(view.state).between(from, to, (start, end) => {
		const key = `${start}:${end}`;
		if (seen.has(key)) return;
		seen.add(key);
		folds.push({ from: start, to: end });
	});
	return folds;
}

function blockCanFold(block: TaskBlock): boolean {
	for (let line = block.task.line + 1; line <= block.endLine; line++) {
		const kind = block.items.find((item) => item.line === line)?.command?.kind;
		if (kind !== 'created' && kind !== 'order' && kind !== 'collapsed') return true;
	}
	return false;
}

function manualRange(view: EditorView, block: TaskBlock): { from: number; to: number } | null {
	const doc = view.state.doc;
	if (block.endLine <= block.task.line || block.endLine >= doc.lines) return null;
	const task = doc.line(block.task.line + 1);
	const end = doc.line(block.endLine + 1);
	if (end.to <= task.to) return null;
	return { from: task.to, to: end.to };
}

function dispatchFolds(view: EditorView, effects: readonly StateEffect<unknown>[]): void {
	if (effects.length === 0) return;
	const withFolding = view.state.field(foldState, false)
		? effects
		: [...effects, StateEffect.appendConfig.of(codeFolding())];
	view.dispatch({ effects: withFolding, annotations: Syncing.of(true) });
}
