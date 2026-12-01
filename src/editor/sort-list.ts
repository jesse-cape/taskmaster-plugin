import type { EditorContext } from './actions';
import { createdStampLine, taskCreated } from './created';
import { taskDueDate } from './due-date';
import { formatTodoHeader, parseTodoHeader, type TaskBlock } from './task-block';
import type { Cursor, DocumentState } from './text';
import { todoListAt } from './todo-list';

export type SortMode = 'none' | 'due';

interface SortBlock {
	lines: string[];
	taskIndent: string;
	created: number | null;
	dueDay: number | null;
	origin: number;
	cursorLocal: number | null;
	cursorCh: number;
}

/**
 * Reorder one todo list and remember the choice on its header.
 * NONE orders by created time, oldest first. DUE orders by due date, oldest
 * first, and tasks without a due date follow. Equal keys keep created order.
 * A task without a created time gets one that keeps its place among the other
 * tasks that also have none.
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
	const created = fillCreated(
		blocks.map((block) => block.created),
		ctx.now.getTime(),
	);
	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index];
		const stamp = created[index];
		if (!block || stamp == null) continue;
		if (block.created == null) {
			block.lines.splice(1, 0, createdStampLine(block.taskIndent, ctx.indentUnit, new Date(stamp)));
			if (block.cursorLocal != null && block.cursorLocal >= 1) block.cursorLocal += 1;
		}
		block.created = stamp;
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
		created: taskCreated(lines, block, ctx.tabSize)?.getTime() ?? null,
		dueDay: due ? calendarDay(due) : null,
		origin: block.task.line,
		cursorLocal: local,
		cursorCh: cursor.ch,
	};
}

function fillCreated(existing: readonly (number | null)[], now: number): number[] {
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
			keys[index + offset] = fillGap(previous, next, offset, count, now);
		}
		index = end;
	}
	return keys.map((key) => key ?? now);
}

function fillGap(
	previous: number | null,
	next: number | null,
	offset: number,
	count: number,
	now: number,
): number {
	if (previous == null && next == null) return now - (count - 1 - offset);
	if (previous == null && next != null) return next - (count - offset);
	if (previous != null && next == null) return Math.max(previous + 1, now) + offset;
	if (previous == null || next == null) return now;
	const gap = next - previous;
	const step = Math.floor(gap / (count + 1));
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
	const created = (left.created ?? 0) - (right.created ?? 0);
	if (created !== 0) return created;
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
