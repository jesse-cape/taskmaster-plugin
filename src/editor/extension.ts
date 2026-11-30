import { completionStatus } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { Prec, RangeSetBuilder, type Extension } from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	EditorView,
	keymap,
	ViewPlugin,
	type ViewUpdate,
} from '@codemirror/view';
import {
	commandKindAt,
	tryBackspace,
	tryEnter,
	tryIndent,
	tryShiftEnter,
	tryToggleCheckbox,
	type EditorContext,
} from './actions';
import { applyToView, contextForView, readView } from './editing';
import { isInsideFence } from './task-block';
import type { DocumentState } from './text';

const descriptionDecoration = Decoration.line({ class: 'taskmaster-description' });
const channelDecoration = Decoration.line({ class: 'taskmaster-channel' });

const BLOCKED_SYNTAX = new Set([
	'FencedCode',
	'CodeBlock',
	'CodeText',
	'InlineCode',
	'CommentBlock',
]);

export function taskmasterExtensions(): Extension {
	return [commandLinePlugin(), taskKeymap()];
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

function commandLinePlugin(): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildCommandDecorations(view);
			}

			update(update: ViewUpdate): void {
				if (update.docChanged || update.viewportChanged) {
					this.decorations = buildCommandDecorations(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function buildCommandDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const doc = view.state.doc;
	const ranges = view.visibleRanges;
	const lastRange = ranges[ranges.length - 1];
	if (!lastRange) return builder.finish();

	const tabSize = view.state.tabSize || 4;
	const lastLine = doc.lineAt(Math.min(lastRange.to, doc.length)).number;
	const lines: string[] = [];
	for (let line = 1; line <= lastLine; line++) lines.push(doc.line(line).text);

	let lastAdded = -1;
	for (const range of ranges) {
		let pos = range.from;
		while (pos <= range.to && pos <= doc.length) {
			const line = doc.lineAt(pos);
			const index = line.number - 1;
			const kind = isInsideFence(lines, index)
				? null
				: commandKindAt(lines, index, tabSize);
			const decoration =
				kind === 'description'
					? descriptionDecoration
					: kind === 'channel'
						? channelDecoration
						: null;
			if (decoration && line.from > lastAdded) {
				builder.add(line.from, line.from, decoration);
				lastAdded = line.from;
			}
			if (line.to >= doc.length) break;
			pos = line.to + 1;
		}
	}

	return builder.finish();
}
