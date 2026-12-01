import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { collapsedCreatedLines } from './created';
import { collapsedChildLines } from './fold';
import { dateOrderField } from './date-order-field';
import { dueMarkup } from './due-date';
import { todoListAt, type TodoList } from './todo-list';
import { eachVisibleLine, linesThroughViewport, selectedLineIndexes } from './visible-lines';

const startDecoration = Decoration.line({
	class: 'taskmaster-todo-list taskmaster-todo-list-start',
});
const endDecoration = Decoration.line({
	class: 'taskmaster-todo-list taskmaster-todo-list-end',
});
const bothDecoration = Decoration.line({
	class: 'taskmaster-todo-list taskmaster-todo-list-start taskmaster-todo-list-end',
});
const middleDecoration = Decoration.line({
	class: 'taskmaster-todo-list',
});

/** Rounded rectangle around each `/todo` container. */
export function buildTodoListDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	const editing = new Set(selectedLineIndexes(view));
	const hidden = dueMarkup(
		lines,
		tabSize,
		view.state.field(dateOrderField),
		new Date(),
		editing,
	).collapsed;
	for (const index of collapsedCreatedLines(lines, tabSize, editing)) hidden.add(index);
	for (const index of collapsedChildLines(lines, tabSize)) hidden.add(index);
	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		if (hidden.has(line.index)) return;
		const list = todoListAt(lines, line.index, tabSize);
		if (!list || line.from <= lastAdded) return;
		const isStart = line.index === list.headerLine;
		const isEnd = line.index === visibleEnd(list, hidden);
		builder.add(line.from, line.from, todoLineDecoration(isStart, isEnd));
		lastAdded = line.from;
	});

	return builder.finish();
}

function visibleEnd(list: TodoList, hidden: ReadonlySet<number>): number {
	for (let index = list.endLine; index > list.headerLine; index--) {
		if (!hidden.has(index)) return index;
	}
	return list.headerLine;
}

function todoLineDecoration(isStart: boolean, isEnd: boolean): Decoration {
	if (isStart && isEnd) return bothDecoration;
	if (isStart) return startDecoration;
	if (isEnd) return endDecoration;
	return middleDecoration;
}
