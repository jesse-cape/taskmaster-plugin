import type { EditorContext } from './actions';
import { stripCreatedLines, taskOrder, writeChunkOrder, type ChunkCursor } from './order';
import { taskDueDate } from './due-date';
import { formatTodoHeader, parseTodoHeader, type TaskBlock } from './task-block';
import type { Cursor, DocumentState } from './text';
import { todoListAt } from './todo-list';

export type SortMode = 'none' | 'due';

interface SortBlock {
	lines: string[];
	taskIndent: string;
	order: number | null;
	dueDay: number | null;
	origin: number;
	cursorLocal: number | null;
	cursorCh: number;
}

/**
 * Reorder one todo list and remember the choice on its header.
 * NONE orders by order number, smallest first. DUE orders by due date, oldest
 * first, and tasks without a due date follow. Equal keys keep order number.
 * A task without an order gets one that keeps its place among the other tasks.
 */
export function reorderTodoList(
	state: DocumentState,
	headerLine: number,
	mode: SortMode,
	ctx: EditorContext,
): DocumentState | null {
	const list = todoListAt(state.lines, headerLine, ctx.tabSize);
	const header = parseTodoHeader(state.lines[headerLine] ?? '');
	if (!list || list.headerLine !== headerLine || !header) return null;

	const blocks = list.tasks.map((block) =>
		prepareBlock(state.lines, block, list.endLine, state.cursor, ctx),
	);
	const orders = fillOrders(blocks.map((block) => block.order));
	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index];
		const order = orders[index];
		if (!block || order == null) continue;
		let cursor: ChunkCursor | null =
			block.cursorLocal == null ? null : { local: block.cursorLocal, ch: block.cursorCh };
		cursor = stripCreatedLines(block.lines, ctx.tabSize, cursor);
		cursor = writeChunkOrder(block.lines, order, block.taskIndent, ctx.indentUnit, ctx.tabSize, cursor);
		block.order = order;
		block.cursorLocal = cursor?.local ?? null;
		if (cursor) block.cursorCh = cursor.ch;
	}

	const sorted = blocks.slice().sort((left, right) => compareBlocks(mode, left, right));
	const firstTask = list.tasks[0]?.task.line ?? list.endLine + 1;
	const prefix = state.lines.slice(headerLine + 1, firstTask);
	const body = sorted.flatMap((block) => block.lines);
	const nextHeader = formatTodoHeader({
		...header,
		commands: { ...header.commands, sort: mode },
	});
	const lines = state.lines.slice();
	lines.splice(headerLine, list.endLine - headerLine + 1, nextHeader, ...prefix, ...body);
	const cursor = cursorAfterSort(
		state.cursor,
		list.endLine,
		headerLine,
		nextHeader,
		prefix.length,
		sorted,
		lines.length - state.lines.length,
	);
	return sameLines(state.lines, lines) ? null : { lines, cursor };
}

export function sortModeFromLine(line: string): SortMode | null {
	const value = parseTodoHeader(line)?.commands.sort;
	return value === 'none' || value === 'due' ? value : null;
}

function prepareBlock(
	lines: readonly string[],
	block: TaskBlock,
	listEnd: number,
	cursor: Cursor,
	ctx: EditorContext,
): SortBlock {
	let end = block.endLine + 1;
	while (end <= listEnd && (lines[end] ?? '').trim().length === 0) end += 1;
	const local = cursor.line >= block.task.line && cursor.line < end ? cursor.line - block.task.line : null;
	const due = taskDueDate(lines, block, ctx.tabSize, ctx.dateOrder, ctx.now);
	return {
		lines: lines.slice(block.task.line, end),
		taskIndent: block.task.indent,
		order: taskOrder(lines, block, ctx.tabSize),
		dueDay: due ? calendarDay(due) : null,
		origin: block.task.line,
		cursorLocal: local,
		cursorCh: cursor.ch,
	};
}

function fillOrders(existing: readonly (number | null)[]): number[] {
	const keys: (number | null)[] = existing.slice();
	let index = 0;
	while (index < keys.length) {
		if (keys[index] != null) {
			index += 1;
			continue;
		}
		let end = index;
		while (end < keys.length && keys[end] == null) end += 1;
		const previous = index > 0 ? keys[index - 1] ?? null : null;
		const next = end < keys.length ? keys[end] ?? null : null;
		const count = end - index;
		for (let offset = 0; offset < count; offset++) {
			keys[index + offset] = gapValue(previous, next, offset, count);
		}
		index = end;
	}
	return keys.map((key, position) => key ?? position + 1);
}

function gapValue(
	previous: number | null,
	next: number | null,
	offset: number,
	count: number,
): number {
	if (previous == null && next == null) return offset + 1;
	if (previous == null && next != null) return next - (count - offset);
	if (previous != null && next == null) return previous + 1 + offset;
	if (previous == null || next == null) return offset + 1;
	const step = Math.floor((next - previous) / (count + 1));
	if (step > 0) return previous + step * (offset + 1);
	return previous + offset + 1;
}

function compareBlocks(mode: SortMode, left: SortBlock, right: SortBlock): number {
	if (mode === 'due') {
		if (left.dueDay == null && right.dueDay != null) return 1;
		if (left.dueDay != null && right.dueDay == null) return -1;
		if (left.dueDay != null && right.dueDay != null && left.dueDay !== right.dueDay) {
			return left.dueDay - right.dueDay;
		}
	}
	const order = (left.order ?? 0) - (right.order ?? 0);
	if (order !== 0) return order;
	return left.origin - right.origin;
}

function cursorAfterSort(
	cursor: Cursor,
	listEnd: number,
	headerLine: number,
	header: string,
	prefixLength: number,
	blocks: readonly SortBlock[],
	shift: number,
): Cursor {
	if (cursor.line > listEnd) return { line: cursor.line + shift, ch: cursor.ch };
	if (cursor.line === headerLine) return { line: headerLine, ch: Math.min(cursor.ch, header.length) };
	let line = headerLine + 1 + prefixLength;
	for (const block of blocks) {
		if (block.cursorLocal != null) {
			return { line: line + block.cursorLocal, ch: block.cursorCh };
		}
		line += block.lines.length;
	}
	return cursor;
}

function calendarDay(date: Date): number {
	return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function sameLines(before: readonly string[], after: readonly string[]): boolean {
	return before.length === after.length && before.every((line, index) => line === after[index]);
}
