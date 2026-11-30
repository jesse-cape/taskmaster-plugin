import { RangeSetBuilder } from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	EditorView,
	WidgetType,
} from '@codemirror/view';
import { commandTermAt, DATA_TAG_LABEL, type CommandKind } from './task-block';

class DataTagWidget extends WidgetType {
	constructor(private readonly kind: CommandKind) {
		super();
	}

	eq(other: WidgetType): boolean {
		return other instanceof DataTagWidget && other.kind === this.kind;
	}

	toDOM(): HTMLElement {
		return createSpan({
			cls: `taskmaster-data-tag taskmaster-data-tag-${this.kind}`,
			text: DATA_TAG_LABEL[this.kind],
		});
	}

	ignoreEvent(): boolean {
		return false;
	}
}

/** Lines touched by the selection show the slash command instead of a data tag. */
export function editingLinesKey(view: EditorView): string {
	const lines = new Set<number>();
	for (const range of view.state.selection.ranges) {
		const from = view.state.doc.lineAt(range.from).number;
		const to = view.state.doc.lineAt(Math.min(range.to, view.state.doc.length)).number;
		for (let line = from; line <= to; line++) lines.add(line);
	}
	return [...lines].sort((a, b) => a - b).join(',');
}

export function buildDataTagDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const doc = view.state.doc;
	const ranges = view.visibleRanges;
	const lastRange = ranges[ranges.length - 1];
	if (!lastRange) return builder.finish();

	const tabSize = view.state.tabSize || 4;
	const lastLine = doc.lineAt(Math.min(lastRange.to, doc.length)).number;
	const lines: string[] = [];
	for (let line = 1; line <= lastLine; line++) lines.push(doc.line(line).text);

	const editing = new Set(editingLinesKey(view).split(',').filter((line) => line.length > 0));
	let lastAdded = -1;
	for (const range of ranges) {
		let pos = range.from;
		while (pos <= range.to && pos <= doc.length) {
			const line = doc.lineAt(pos);
			const term = editing.has(String(line.number))
				? null
				: commandTermAt(lines, line.number - 1, tabSize);
			if (term) {
				const from = line.from + term.from;
				const to = line.from + term.to;
				if (from >= lastAdded && from < to && to <= line.to) {
					builder.add(from, to, Decoration.replace({ widget: new DataTagWidget(term.kind) }));
					lastAdded = to;
				}
			}
			if (line.to >= doc.length) break;
			pos = line.to + 1;
		}
	}

	return builder.finish();
}
