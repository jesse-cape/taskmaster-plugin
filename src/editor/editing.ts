import { Editor } from 'obsidian';
import { indentUnit } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import type { EditorContext } from './actions';
import { dateOrder } from './date-order';
import { dateOrderField } from './date-order-field';
import {
	changedLines,
	cursorOffset,
	offsetToCursor,
	type DocumentState,
} from './text';

export function readView(view: EditorView): DocumentState {
	const lines: string[] = [];
	for (let line = 1; line <= view.state.doc.lines; line++) {
		lines.push(view.state.doc.line(line).text);
	}
	const head = view.state.selection.main.head;
	const cursorLine = view.state.doc.lineAt(head);
	return {
		lines,
		cursor: { line: cursorLine.number - 1, ch: head - cursorLine.from },
	};
}

export function readEditor(editor: Editor): DocumentState {
	const lines: string[] = [];
	const count = editor.lineCount();
	for (let line = 0; line < count; line++) lines.push(editor.getLine(line));
	const cursor = editor.getCursor();
	return { lines, cursor: { line: cursor.line, ch: cursor.ch } };
}

export function contextForView(view: EditorView): EditorContext {
	return contextFromIndent(view);
}

export function contextForEditor(editor: Editor): EditorContext {
	return contextFromIndent(viewOf(editor));
}

export function applyToView(
	view: EditorView,
	before: readonly string[],
	next: DocumentState,
): void {
	const splice = changedLines(before, next.lines);
	view.dispatch({
		...(splice ? { changes: splice } : {}),
		selection: { anchor: cursorOffset(next.lines, next.cursor) },
		scrollIntoView: true,
	});
}

export function applyToEditor(
	editor: Editor,
	before: readonly string[],
	next: DocumentState,
): void {
	const splice = changedLines(before, next.lines);
	if (splice) {
		editor.replaceRange(
			splice.insert,
			offsetToCursor(before, splice.from),
			offsetToCursor(before, splice.to),
		);
	}
	editor.setCursor(next.cursor);
}

function contextFromIndent(view: EditorView | null): EditorContext {
	const unit = view?.state.facet(indentUnit) ?? '\t';
	return {
		indentUnit: unit.length > 0 ? unit : '\t',
		tabSize: view?.state.tabSize || 4,
		now: new Date(),
		dateOrder: view?.state.field(dateOrderField, false) ?? dateOrder(),
	};
}

function viewOf(editor: Editor): EditorView | null {
	const candidate = (editor as Editor & { cm?: unknown }).cm;
	return candidate instanceof EditorView ? candidate : null;
}
