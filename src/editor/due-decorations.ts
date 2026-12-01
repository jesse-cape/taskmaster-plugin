import { RangeSetBuilder } from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	EditorView,
	WidgetType,
} from '@codemirror/view';
import { collapsedCreatedLines } from './created';
import { collapsedChildLines } from './fold';
import { dateOrderField } from './date-order-field';
import { dueMarkup, type DueStatus } from './due-date';
import { eachVisibleLine, linesThroughViewport, selectedLineIndexes } from './visible-lines';

const dueLine = Decoration.line({ class: 'taskmaster-has-due' });
const collapsedLine = Decoration.line({ class: 'taskmaster-due-collapsed' });

class DueDateWidget extends WidgetType {
	constructor(
		private readonly label: string,
		private readonly status: DueStatus,
		private readonly sourceLine: number,
	) {
		super();
	}

	eq(other: WidgetType): boolean {
		return (
			other instanceof DueDateWidget &&
			other.label === this.label &&
			other.status === this.status &&
			other.sourceLine === this.sourceLine
		);
	}

	toDOM(view: EditorView): HTMLElement {
		const el = createSpan({
			cls: `taskmaster-due-date taskmaster-due-date-${this.status}`,
			text: this.label,
		});
		el.addEventListener('mousedown', (event) => {
			event.preventDefault();
			const doc = view.state.doc;
			if (this.sourceLine < 0 || this.sourceLine >= doc.lines) return;
			const line = doc.line(this.sourceLine + 1);
			view.dispatch({ selection: { anchor: line.to } });
		});
		return el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

/** Right-aligned date on the task line, and a collapsed source line. */
export function buildDueDateDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	const editing = new Set(selectedLineIndexes(view));
	const { placed, collapsed } = dueMarkup(
		lines,
		tabSize,
		view.state.field(dateOrderField),
		new Date(),
		editing,
	);
	for (const index of collapsedCreatedLines(lines, tabSize, editing)) collapsed.add(index);
	for (const index of collapsedChildLines(lines, tabSize)) collapsed.add(index);
	const byTask = new Map(placed.map((item) => [item.taskLine, item]));
	let lastAdded = -1;

	eachVisibleLine(view, (line) => {
		if (line.from < lastAdded) return;
		if (collapsed.has(line.index)) {
			builder.add(line.from, line.from, collapsedLine);
			lastAdded = line.from;
			return;
		}
		const due = byTask.get(line.index);
		if (!due) return;
		builder.add(line.from, line.from, dueLine);
		builder.add(
			line.to,
			line.to,
			Decoration.widget({
				widget: new DueDateWidget(due.label, due.status, due.sourceLine),
				side: 1,
			}),
		);
		lastAdded = line.to;
	});

	return builder.finish();
}
