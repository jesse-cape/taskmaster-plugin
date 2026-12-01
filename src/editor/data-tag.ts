import { RangeSetBuilder } from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	EditorView,
	WidgetType,
} from '@codemirror/view';
import { commandTermAt, DATA_TAG_LABEL, type CommandKind } from './task-block';
import { todoListAt } from './todo-list';
import { eachVisibleLine, linesThroughViewport } from './visible-lines';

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
	return selectedLineNumbers(view).join(',');
}

export function buildDataTagDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	const editing = new Set(selectedLineNumbers(view));
	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		const list = todoListAt(lines, line.index, tabSize);
		if (editing.has(line.index) || !list || line.index === list.headerLine) return;
		const term = commandTermAt(lines, line.index, tabSize);
		if (!term) return;
		const from = line.from + term.from;
		const to = line.from + term.to;
		if (from < lastAdded || from >= to || to > line.to) return;
		builder.add(from, to, Decoration.replace({ widget: new DataTagWidget(term.kind) }));
		lastAdded = to;
	});

	return builder.finish();
}

function selectedLineNumbers(view: EditorView): number[] {
	const lines = new Set<number>();
	for (const range of view.state.selection.ranges) {
		const from = view.state.doc.lineAt(range.from).number - 1;
		const to = view.state.doc.lineAt(Math.min(range.to, view.state.doc.length)).number - 1;
		for (let line = from; line <= to; line++) lines.add(line);
	}
	return [...lines].sort((a, b) => a - b);
}
