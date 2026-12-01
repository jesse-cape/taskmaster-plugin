import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, type DecorationSet, type EditorView, WidgetType } from '@codemirror/view';
import {
	commandTermAt,
	DATA_TAG_LABEL,
	TODO_TAG_LABEL,
	todoCommandTerm,
	type CommandKind,
} from './task-block';
import { todoListAt } from './todo-list';
import { eachVisibleLine, linesThroughViewport, selectedLineIndexes } from './visible-lines';

class DataTagWidget extends WidgetType {
	constructor(
		private readonly label: string,
		private readonly kind: string,
	) {
		super();
	}

	eq(other: WidgetType): boolean {
		return other instanceof DataTagWidget && other.label === this.label && other.kind === this.kind;
	}

	toDOM(): HTMLElement {
		return createSpan({
			cls: `taskmaster-data-tag taskmaster-data-tag-${this.kind}`,
			text: this.label,
		});
	}

	ignoreEvent(): boolean {
		return false;
	}
}

export function buildDataTagDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	const editing = new Set(selectedLineIndexes(view));
	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		if (editing.has(line.index)) return;
		const list = todoListAt(lines, line.index, tabSize);
		if (!list) return;
		if (line.index === list.headerLine) {
			const term = todoCommandTerm(lines[line.index] ?? '');
			if (!term) return;
			lastAdded = addTag(
				builder,
				lastAdded,
				line.from,
				line.to,
				term.from,
				term.to,
				TODO_TAG_LABEL,
				'todo',
			);
			return;
		}
		const term = commandTermAt(lines, line.index, tabSize);
		if (
			!term ||
			term.kind === 'due' ||
			term.kind === 'order' ||
			term.kind === 'created' ||
			term.kind === 'collapsed'
		) {
			return;
		}
		lastAdded = addTag(
			builder,
			lastAdded,
			line.from,
			line.to,
			term.from,
			term.to,
			DATA_TAG_LABEL[term.kind],
			term.kind,
		);
	});

	return builder.finish();
}

function addTag(
	builder: RangeSetBuilder<Decoration>,
	lastAdded: number,
	lineFrom: number,
	lineTo: number,
	termFrom: number,
	termTo: number,
	label: string,
	kind: Exclude<CommandKind, 'due' | 'order' | 'created' | 'collapsed'> | 'todo',
): number {
	const from = lineFrom + termFrom;
	const to = lineFrom + termTo;
	if (from < lastAdded || from >= to || to > lineTo) return lastAdded;
	builder.add(from, to, Decoration.replace({ widget: new DataTagWidget(label, kind) }));
	return to;
}
