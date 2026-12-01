import { completionStatus } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { Prec, type Extension } from '@codemirror/state';
import {
	type DecorationSet,
	EditorView,
	keymap,
	ViewPlugin,
	type ViewUpdate,
} from '@codemirror/view';
import {
	tryBackspace,
	tryEnter,
	tryIndent,
	tryShiftEnter,
	tryToggleCheckbox,
	type EditorContext,
} from './actions';
import { dateOrderField } from './date-order-field';
import type { DateOrder } from './date-order';
import { buildDataTagDecorations } from './data-tag';
import { buildCommandsBarDecorations } from './commands-bar';
import { buildDueDateDecorations } from './due-decorations';
import { taskDragExtension } from './drag-decorations';
import { buildFoldDecorations } from './fold-decorations';
import { taskFoldSync } from './fold-sync';
import { applyToView, contextForView, readView } from './editing';
import type { DocumentState } from './text';
import { buildTodoListDecorations } from './todo-border';
import { editingLinesKey } from './visible-lines';

const BLOCKED_SYNTAX = new Set([
	'FencedCode',
	'CodeBlock',
	'CodeText',
	'InlineCode',
	'CommentBlock',
]);

export function taskmasterExtensions(): Extension {
	return [
		dateOrderField,
		todoListPlugin(),
		dataTagPlugin(),
		dueDatePlugin(),
		foldPlugin(),
		taskDragExtension(),
		taskFoldSync(),
		commandsBarPlugin(),
		taskKeymap(),
	];
}

function taskKeymap(): Extension {
	return Prec.highest(
		keymap.of([
			{ key: 'Enter', run: (view) => runEdit(view, tryEnter) },
			{ key: 'Shift-Enter', run: (view) => runEdit(view, tryShiftEnter) },
			{
				key: 'Tab',
				run: (view) => runEdit(view, (state, ctx) => tryIndent(state, ctx, 1)),
			},
			{
				key: 'Shift-Tab',
				run: (view) => runEdit(view, (state, ctx) => tryIndent(state, ctx, -1)),
			},
			{ key: 'Backspace', run: (view) => runEdit(view, tryBackspace) },
			{ key: 'Mod-Enter', run: (view) => runEdit(view, tryToggleCheckbox) },
		]),
	);
}

function runEdit(
	view: EditorView,
	edit: (state: DocumentState, ctx: EditorContext) => DocumentState | null,
): boolean {
	if (!canHandleKey(view)) return false;
	const state = readView(view);
	const next = edit(state, contextForView(view));
	if (!next || sameState(state, next)) return next !== null;
	applyToView(view, state.lines, next);
	return true;
}

function canHandleKey(view: EditorView): boolean {
	if (view.composing || view.state.readOnly) return false;
	const selection = view.state.selection;
	if (selection.ranges.length !== 1 || !selection.main.empty) return false;
	if (completionStatus(view.state) === 'active') return false;
	if (inVimNormalMode(view)) return false;
	if (inIgnoredSyntax(view, selection.main.head)) return false;
	return true;
}

function sameState(before: DocumentState, after: DocumentState): boolean {
	if (before.cursor.line !== after.cursor.line || before.cursor.ch !== after.cursor.ch) {
		return false;
	}
	if (before.lines === after.lines) return true;
	return (
		before.lines.length === after.lines.length &&
		before.lines.every((line, index) => line === after.lines[index])
	);
}

/** Skip Vim normal mode when the editor exposes that state. Insert mode still edits. */
function inVimNormalMode(view: EditorView): boolean {
	const direct = (view.state as { vim?: { insertMode?: boolean } }).vim;
	if (direct?.insertMode === false) return true;

	const plugins = (
		view as unknown as {
			plugins?: readonly {
				value?: { cm?: { state?: { vim?: { insertMode?: boolean } } } };
			}[];
		}
	).plugins;
	if (!plugins) return false;
	for (const plugin of plugins) {
		const insertMode = plugin.value?.cm?.state?.vim?.insertMode;
		if (insertMode === false) return true;
	}
	return false;
}

function inIgnoredSyntax(view: EditorView, pos: number): boolean {
	try {
		let node: SyntaxWalk | null = syntaxTree(view.state).resolveInner(pos, -1);
		while (node) {
			if (BLOCKED_SYNTAX.has(node.name) || node.name.toLowerCase().includes('frontmatter')) {
				return true;
			}
			node = node.parent;
		}
	} catch {
		return false;
	}
	return false;
}

interface SyntaxWalk {
	name: string;
	parent: SyntaxWalk | null;
}

function todoListPlugin(): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			editingLines: string;
			order: DateOrder;

			constructor(view: EditorView) {
				this.editingLines = editingLinesKey(view);
				this.order = view.state.field(dateOrderField);
				this.decorations = buildTodoListDecorations(view);
			}

			update(update: ViewUpdate): void {
				const editingLines = editingLinesKey(update.view);
				const order = update.state.field(dateOrderField);
				if (
					update.docChanged ||
					update.viewportChanged ||
					editingLines !== this.editingLines ||
					order !== this.order
				) {
					this.editingLines = editingLines;
					this.order = order;
					this.decorations = buildTodoListDecorations(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function dueDatePlugin(): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			editingLines: string;
			order: DateOrder;

			constructor(view: EditorView) {
				this.editingLines = editingLinesKey(view);
				this.order = view.state.field(dateOrderField);
				this.decorations = buildDueDateDecorations(view);
			}

			update(update: ViewUpdate): void {
				const editingLines = editingLinesKey(update.view);
				const order = update.state.field(dateOrderField);
				if (
					update.docChanged ||
					update.viewportChanged ||
					editingLines !== this.editingLines ||
					order !== this.order
				) {
					this.editingLines = editingLines;
					this.order = order;
					this.decorations = buildDueDateDecorations(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function foldPlugin(): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildFoldDecorations(view);
			}

			update(update: ViewUpdate): void {
				if (update.docChanged || update.viewportChanged) {
					this.decorations = buildFoldDecorations(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function commandsBarPlugin(): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			editingLines: string;

			constructor(view: EditorView) {
				this.editingLines = editingLinesKey(view);
				this.decorations = buildCommandsBarDecorations(view);
			}

			update(update: ViewUpdate): void {
				const editingLines = editingLinesKey(update.view);
				if (
					update.docChanged ||
					update.viewportChanged ||
					editingLines !== this.editingLines
				) {
					this.editingLines = editingLines;
					this.decorations = buildCommandsBarDecorations(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function dataTagPlugin(): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			editingLines: string;

			constructor(view: EditorView) {
				this.editingLines = editingLinesKey(view);
				this.decorations = buildDataTagDecorations(view);
			}

			update(update: ViewUpdate): void {
				const editingLines = editingLinesKey(update.view);
				if (
					update.docChanged ||
					update.viewportChanged ||
					editingLines !== this.editingLines
				) {
					this.editingLines = editingLines;
					this.decorations = buildDataTagDecorations(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}
