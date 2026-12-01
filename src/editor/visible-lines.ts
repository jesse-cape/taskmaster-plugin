import { EditorView } from '@codemirror/view';

export interface VisibleLine {
	/** 0-based index into the `lines` array from {@link linesThroughViewport}. */
	index: number;
	from: number;
	to: number;
}

/**
 * Text from the start of the document through the last visible line.
 * Parsers need the lines above the viewport to find a task or `/todo` header.
 */
export function linesThroughViewport(view: EditorView): { lines: string[]; tabSize: number } {
	const doc = view.state.doc;
	const ranges = view.visibleRanges;
	const lastRange = ranges[ranges.length - 1];
	const tabSize = view.state.tabSize || 4;
	if (!lastRange) return { lines: [], tabSize };

	const lastLine = doc.lineAt(Math.min(lastRange.to, doc.length)).number;
	const lines: string[] = [];
	for (let line = 1; line <= lastLine; line++) lines.push(doc.line(line).text);
	return { lines, tabSize };
}

/** 0-based line indexes touched by the selection, in order. */
export function selectedLineIndexes(view: EditorView): number[] {
	const lines = new Set<number>();
	for (const range of view.state.selection.ranges) {
		const from = view.state.doc.lineAt(range.from).number - 1;
		const to = view.state.doc.lineAt(Math.min(range.to, view.state.doc.length)).number - 1;
		for (let line = from; line <= to; line++) lines.add(line);
	}
	return [...lines].sort((a, b) => a - b);
}

export function editingLinesKey(view: EditorView): string {
	return selectedLineIndexes(view).join(',');
}

export function eachVisibleLine(view: EditorView, visit: (line: VisibleLine) => void): void {
	const doc = view.state.doc;
	for (const range of view.visibleRanges) {
		let pos = range.from;
		while (pos <= range.to && pos <= doc.length) {
			const line = doc.lineAt(pos);
			visit({ index: line.number - 1, from: line.from, to: line.to });
			if (line.to >= doc.length) return;
			pos = line.to + 1;
		}
	}
}
