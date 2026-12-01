import { clearBulkFold } from './fold';
import { nextTaskOrder, orderLine } from './order';
import type { DateOrder } from './date-order';
import { reorderTodoList, sortModeFromLine } from './sort-list';
import {
	parseTodoHeader,
	subtreeEnd,
	taskBlockAt,
	type LocatedTask,
	type TaskBlock,
	type TaskLine,
} from './task-block';
import { leadingWhitespace, shiftIndent, type DocumentState } from './text';
import { todoListAt, type TodoList } from './todo-list';

export interface EditorContext {
	indentUnit: string;
	tabSize: number;
	now: Date;
	dateOrder: DateOrder;
}

/**
 * Enter at the end of an empty `/todo` line inserts the first task.
 * Enter inside a task that has nested lines starts the next task after the
 * whole block, at that task's indentation.
 */
export function tryEnter(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const list = todoListAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!list) return null;
	if (state.cursor.line === list.headerLine) return enterOnTodoHeader(state, list, ctx);

	const found = taskInList(state, ctx, list);
	if (!found || !hasUserNested(found.block)) return null;

	if (!found.onNested) {
		const taskText = state.lines[found.block.task.line] ?? '';
		if (state.cursor.ch < taskText.length) return null;
		if (found.block.task.text.trim().length === 0) return null;
	}

	return finishNewTask(state, list.headerLine, found.block.endLine + 1, formatNewTask(found.block.task), found.block.task.indent, ctx);
}

/** Shift-Enter inserts a plain nested bullet. Slash commands are typed into that bullet. */
export function tryShiftEnter(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskAtCursor(state, ctx);
	if (!found) return null;

	const insertAt = subtreeEnd(state.lines, state.cursor.line, ctx.tabSize) + 1;
	const bullet = `${nestedIndent(found, state.lines[state.cursor.line] ?? '', ctx)}- `;
	return insertLine(state, insertAt, bullet);
}

/** Insert a `/desc` bullet under the current task, or move onto the first one. */
export function tryAddDescription(
	state: DocumentState,
	ctx: EditorContext,
): DocumentState | null {
	const found = taskAtCursor(state, ctx);
	if (!found) return null;

	const existing = found.block.items.find((item) => item.command?.kind === 'description');
	if (existing) {
		const text = state.lines[existing.line] ?? '';
		return { lines: state.lines, cursor: { line: existing.line, ch: text.length } };
	}

	const bullet = `${found.block.task.indent}${ctx.indentUnit}- /desc `;
	return insertLine(state, found.block.endLine + 1, bullet);
}

/** Tab and Shift-Tab move a task and every nested line under it together. */
export function tryIndent(
	state: DocumentState,
	ctx: EditorContext,
	direction: 1 | -1,
): DocumentState | null {
	const found = taskAtCursor(state, ctx);
	if (!found || found.block.endLine === found.block.task.line) return null;
	return indentBlock(state, ctx, direction, found.block.task.line, found.block.endLine);
}

/**
 * Backspace in a slash-command marker removes that line.
 * A description's detail text is joined onto the task title.
 * A channel name, due date, order, created time, or collapse marker is not.
 * Deleting a collapse marker also clears a bulk FOLD choice.
 */
export function tryBackspace(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskAtCursor(state, ctx);
	const nested = found?.nested;
	if (!found?.onNested || !nested?.command) return null;
	if (state.cursor.ch > nested.contentStart) return null;
	if (subtreeEnd(state.lines, nested.line, ctx.tabSize) > nested.line) return null;

	const taskIndex = found.block.task.line;
	let taskLine = state.lines[taskIndex] ?? '';
	const lines = state.lines.slice();
	lines.splice(nested.line, 1);
	if (nested.command.kind === 'description' && nested.command.body.trim().length > 0) {
		taskLine = `${taskLine.replace(/\s*$/, '')} ${nested.command.body.trim()}`;
	}
	lines[taskIndex] = taskLine;
	const cursor = { line: taskIndex, ch: taskLine.length };
	if (nested.command.kind === 'collapsed') {
		const list = todoListAt(lines, taskIndex, ctx.tabSize);
		if (list && parseTodoHeader(lines[list.headerLine] ?? '')?.commands.fold) {
			return { lines, cursor: clearBulkFold(lines, list.headerLine, cursor) };
		}
	}
	return { lines, cursor };
}

/** Mod-Enter on a nested line toggles the task checkbox. */
export function tryToggleCheckbox(
	state: DocumentState,
	ctx: EditorContext,
): DocumentState | null {
	const found = taskAtCursor(state, ctx);
	if (!found?.onNested) return null;

	const taskIndex = found.block.task.line;
	const taskLine = state.lines[taskIndex] ?? '';
	const toggled = toggleCheckbox(taskLine);
	if (toggled === null) return null;

	const lines = state.lines.slice();
	lines[taskIndex] = toggled;
	return { lines, cursor: state.cursor };
}

function enterOnTodoHeader(
	state: DocumentState,
	list: TodoList,
	ctx: EditorContext,
): DocumentState | null {
	const header = state.lines[list.headerLine] ?? '';
	const wordEnd = list.indent.length + '/todo'.length;
	if (state.cursor.ch < wordEnd || state.cursor.ch > header.length || list.tasks.length > 0) {
		return null;
	}
	return finishNewTask(state, list.headerLine, list.headerLine + 1, `${list.indent}- [ ] `, list.indent, ctx);
}

function finishNewTask(
	state: DocumentState,
	headerLine: number,
	index: number,
	taskLine: string,
	taskIndent: string,
	ctx: EditorContext,
): DocumentState {
	const list = todoListAt(state.lines, headerLine, ctx.tabSize);
	const order = list ? nextTaskOrder(state.lines, list, ctx.tabSize) : 1;
	const inserted = insertLines(state, index, [
		taskLine,
		orderLine(taskIndent, ctx.indentUnit, order),
	]);
	const mode = sortModeFromLine(inserted.lines[headerLine] ?? '');
	if (!mode) return inserted;
	return reorderTodoList(inserted, headerLine, mode, ctx) ?? inserted;
}

function hasUserNested(block: TaskBlock): boolean {
	for (let index = block.task.line + 1; index <= block.endLine; index++) {
		const item = block.items.find((entry) => entry.line === index);
		const kind = item?.command?.kind;
		if (kind === 'created' || kind === 'order' || kind === 'collapsed') continue;
		return true;
	}
	return false;
}

function insertLine(state: DocumentState, index: number, text: string): DocumentState {
	return insertLines(state, index, [text]);
}

function insertLines(state: DocumentState, index: number, added: readonly string[]): DocumentState {
	const lines = state.lines.slice();
	lines.splice(index, 0, ...added);
	const text = added[0] ?? '';
	return { lines, cursor: { line: index, ch: text.length } };
}

/** Task under the cursor when that task sits in a list body. The `/todo` line is not a task. */
function taskAtCursor(state: DocumentState, ctx: EditorContext): LocatedTask | null {
	const list = todoListAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!list || state.cursor.line === list.headerLine) return null;
	return taskInList(state, ctx, list);
}

function taskInList(
	state: DocumentState,
	ctx: EditorContext,
	list: TodoList,
): LocatedTask | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!found || !listOwns(list, found)) return null;
	return found;
}

function listOwns(list: TodoList, found: LocatedTask): boolean {
	return found.block.task.line > list.headerLine && found.block.endLine <= list.endLine;
}

function nestedIndent(
	found: NonNullable<ReturnType<typeof taskBlockAt>>,
	currentLine: string,
	ctx: EditorContext,
): string {
	if (found.nested) return found.nested.indent;
	if (found.onNested) {
		const indent = leadingWhitespace(currentLine);
		if (indent.length > 0) return indent;
	}
	return `${found.block.task.indent}${ctx.indentUnit}`;
}

function indentBlock(
	state: DocumentState,
	ctx: EditorContext,
	direction: 1 | -1,
	start: number,
	end: number,
): DocumentState {
	const taskLine = state.lines[start] ?? '';
	const nextTask = shiftIndent(taskLine, ctx.indentUnit, ctx.tabSize, direction);
	if (direction < 0 && nextTask === taskLine) return state;

	const lines = state.lines.slice();
	for (let index = start; index <= end; index++) {
		lines[index] = shiftIndent(lines[index] ?? '', ctx.indentUnit, ctx.tabSize, direction);
	}

	const cursorLine = state.cursor.line;
	const current = state.lines[cursorLine] ?? '';
	const updated = lines[cursorLine] ?? '';
	const delta = leadingWhitespace(updated).length - leadingWhitespace(current).length;
	return {
		lines,
		cursor: {
			line: cursorLine,
			ch: Math.max(0, state.cursor.ch + delta),
		},
	};
}

function formatNewTask(task: TaskLine): string {
	return `${task.indent}${nextMarker(task.marker)} [ ] `;
}

function nextMarker(marker: string): string {
	const numbered = /^(\d+)([.)])$/.exec(marker);
	if (!numbered) return marker;
	return `${Number(numbered[1]) + 1}${numbered[2]}`;
}

function toggleCheckbox(taskLine: string): string | null {
	const toggled = taskLine.replace(/\[([ xX])\]/, (_match, mark: string) =>
		mark === ' ' ? '[x]' : '[ ]',
	);
	return toggled === taskLine ? null : toggled;
}
