import { RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	EditorView,
	ViewPlugin,
	type ViewUpdate,
	WidgetType,
} from '@codemirror/view';
import { moveTodoTask, resolveDrop, taskDropChanges } from './drag-list';
import { dateOrderField } from './date-order-field';
import { dueMarkup } from './due-date';
import { applyToView, contextForView, readView } from './editing';
import { collapsedChildLines, taskTitleOffset } from './fold';
import { collapsedMetaLines } from './order';
import { todoListAt } from './todo-list';
import { eachVisibleLine, linesThroughViewport, selectedLineIndexes } from './visible-lines';

interface TaskDrag {
	fromLine: number;
	headerLine: number;
	beforeLine: number | null;
	show: boolean;
}

const DRAG_START = 4;
let dragSession = false;

const setTaskDrag = StateEffect.define<TaskDrag | null>();

const taskDragField = StateField.define<TaskDrag | null>({
	create() {
		return null;
	},
	update(value, transaction) {
		let next = value;
		for (const effect of transaction.effects) {
			if (effect.is(setTaskDrag)) next = effect.value;
		}
		if (transaction.docChanged) return null;
		return next;
	},
});

const dropBeforeLine = Decoration.line({ class: 'taskmaster-drop-before' });
const dropAfterLine = Decoration.line({ class: 'taskmaster-drop-after' });

class DragHandle extends WidgetType {
	constructor(private readonly taskLine: number) {
		super();
	}

	eq(other: WidgetType): boolean {
		return other instanceof DragHandle && other.taskLine === this.taskLine;
	}

	toDOM(view: EditorView): HTMLElement {
		const handle = createSpan({
			cls: 'taskmaster-drag',
			text: '⋮⋮',
			attr: { 'aria-label': 'Drag task' },
		});
		handle.addEventListener('pointerdown', (event) => {
			if (view.state.readOnly || event.button !== 0) return;
			event.preventDefault();
			event.stopPropagation();
			trackDrag(view, this.taskLine, event);
		});
		return handle;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

/** A grip on each top-level task, and a line showing where a drag would insert it. */
export function taskDragExtension() {
	return [taskDragField, dragHandlePlugin(), dropMarkerPlugin()];
}

function dragHandlePlugin() {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildDragHandles(view);
			}

			update(update: ViewUpdate): void {
				if (update.docChanged || update.viewportChanged) {
					this.decorations = buildDragHandles(update.view);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function dropMarkerPlugin() {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			drag: TaskDrag | null;

			constructor(view: EditorView) {
				this.drag = view.state.field(taskDragField);
				this.decorations = buildDropMarker(view, this.drag);
			}

			update(update: ViewUpdate): void {
				const drag = update.state.field(taskDragField);
				if (update.docChanged || update.viewportChanged || drag !== this.drag) {
					this.drag = drag;
					this.decorations = buildDropMarker(update.view, drag);
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);
}

function buildDragHandles(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	const handles = new Set<number>();
	const seen = new Set<number>();
	for (let index = 0; index < lines.length; index++) {
		const list = todoListAt(lines, index, tabSize);
		if (!list || seen.has(list.headerLine)) continue;
		seen.add(list.headerLine);
		for (const block of list.tasks) handles.add(block.task.line);
	}

	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		if (line.from < lastAdded || !handles.has(line.index)) return;
		const offset = taskTitleOffset(lines[line.index] ?? '');
		if (offset == null) return;
		const pos = line.from + offset;
		if (pos < line.from || pos > line.to || pos < lastAdded) return;
		builder.add(pos, pos, Decoration.widget({ widget: new DragHandle(line.index), side: -2 }));
		lastAdded = pos;
	});
	return builder.finish();
}

function buildDropMarker(view: EditorView, drag: TaskDrag | null): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	if (!drag?.show) return builder.finish();
	const doc = view.state.doc;
	const marker = markerLine(view, drag);
	if (!marker || marker.line < 0 || marker.line >= doc.lines) return builder.finish();
	const line = doc.line(marker.line + 1);
	builder.add(line.from, line.from, marker.edge === 'before' ? dropBeforeLine : dropAfterLine);
	return builder.finish();
}

function markerLine(view: EditorView, drag: TaskDrag): { line: number; edge: 'before' | 'after' } | null {
	if (drag.beforeLine != null) return { line: drag.beforeLine, edge: 'before' };
	const state = readView(view);
	const tabSize = view.state.tabSize || 4;
	const list = todoListAt(state.lines, drag.fromLine, tabSize);
	if (!list) return null;
	const editing = new Set(selectedLineIndexes(view));
	const hidden = dueMarkup(
		state.lines,
		tabSize,
		view.state.field(dateOrderField),
		new Date(),
		editing,
	).collapsed;
	for (const index of collapsedMetaLines(state.lines, tabSize, editing)) hidden.add(index);
	for (const index of collapsedChildLines(state.lines, tabSize)) hidden.add(index);
	let line = list.endLine;
	while (line > list.headerLine && hidden.has(line)) line -= 1;
	return { line, edge: 'after' };
}

function trackDrag(view: EditorView, fromLine: number, start: PointerEvent): void {
	if (dragSession) return;
	dragSession = true;
	const originX = start.clientX;
	const originY = start.clientY;
	let dragging = false;

	const move = (event: PointerEvent): void => {
		if (event.pointerId !== start.pointerId) return;
		if (!dragging) {
			const distance = Math.hypot(event.clientX - originX, event.clientY - originY);
			if (distance < DRAG_START) return;
			dragging = true;
			view.dom.classList.add('taskmaster-dragging');
		}
		event.preventDefault();
		publishDrag(view, dragAt(view, fromLine, event));
	};

	const end = (event: PointerEvent, commit: boolean): void => {
		if (event.pointerId !== start.pointerId) return;
		window.removeEventListener('pointermove', move);
		window.removeEventListener('pointerup', up);
		window.removeEventListener('pointercancel', cancel);
		dragSession = false;
		view.dom.classList.remove('taskmaster-dragging');
		if (!dragging || !commit || !view.dom.isConnected) {
			publishDrag(view, null);
			return;
		}
		const drag = view.state.field(taskDragField);
		publishDrag(view, null);
		if (!drag?.show) return;
		const state = readView(view);
		const next = moveTodoTask(state, drag.fromLine, drag.beforeLine, contextForView(view));
		if (next) applyToView(view, state.lines, next);
	};

	const up = (event: PointerEvent): void => end(event, true);
	const cancel = (event: PointerEvent): void => end(event, false);
	window.addEventListener('pointermove', move);
	window.addEventListener('pointerup', up);
	window.addEventListener('pointercancel', cancel);
}

function dragAt(view: EditorView, fromLine: number, event: PointerEvent): TaskDrag | null {
	const rect = view.dom.getBoundingClientRect();
	const inside =
		event.clientX >= rect.left &&
		event.clientX <= rect.right &&
		event.clientY >= rect.top &&
		event.clientY <= rect.bottom;
	const state = readView(view);
	const tabSize = view.state.tabSize || 4;
	const source = todoListAt(state.lines, fromLine, tabSize);
	if (!source) return null;
	const idle: TaskDrag = {
		fromLine,
		headerLine: source.headerLine,
		beforeLine: null,
		show: false,
	};
	if (!inside) return idle;
	const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
	if (pos == null) return idle;
	const line = view.state.doc.lineAt(pos);
	const coords = view.coordsAtPos(line.from);
	const place = coords && event.clientY < (coords.top + coords.bottom) / 2 ? 'before' : 'after';
	const drop = resolveDrop(state.lines, tabSize, fromLine, line.number - 1, place);
	if (!drop || !taskDropChanges(state.lines, tabSize, fromLine, drop.beforeLine)) return idle;
	return {
		fromLine,
		headerLine: drop.headerLine,
		beforeLine: drop.beforeLine,
		show: true,
	};
}

function publishDrag(view: EditorView, drag: TaskDrag | null): void {
	if (!view.dom.isConnected) return;
	const current = view.state.field(taskDragField);
	if (sameDrag(current, drag)) return;
	view.dispatch({ effects: setTaskDrag.of(drag) });
}

function sameDrag(left: TaskDrag | null, right: TaskDrag | null): boolean {
	if (left === right) return true;
	if (!left || !right) return false;
	return (
		left.fromLine === right.fromLine &&
		left.headerLine === right.headerLine &&
		left.beforeLine === right.beforeLine &&
		left.show === right.show
	);
}
