import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { todoListAt } from './todo-list';
import { eachVisibleLine, linesThroughViewport } from './visible-lines';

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

	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		const list = todoListAt(lines, line.index, tabSize);
		if (!list || line.from <= lastAdded) return;
		const isStart = line.index === list.headerLine;
		const isEnd = line.index === list.endLine;
		builder.add(line.from, line.from, todoLineDecoration(isStart, isEnd));
		lastAdded = line.from;
	});

	return builder.finish();
}

function todoLineDecoration(isStart: boolean, isEnd: boolean): Decoration {
	if (isStart && isEnd) return bothDecoration;
	if (isStart) return startDecoration;
	if (isEnd) return endDecoration;
	return middleDecoration;
}
