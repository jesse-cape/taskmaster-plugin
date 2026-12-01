import { taskBlockAt, type TaskBlock } from './task-block';
import { todoListAt, type TodoList } from './todo-list';

const ORDER_TEXT = /^-?(?:0|[1-9]\d*)$/;
const CREATED_TEXT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export interface ChunkCursor {
	local: number;
	ch: number;
}

/** An integer order, or null when the body is not one. */
export function parseOrder(body: string): number | null {
	const text = body.trim();
	if (!ORDER_TEXT.test(text)) return null;
	const value = Number(text);
	return Number.isSafeInteger(value) ? value : null;
}

export function orderLine(taskIndent: string, indentUnit: string, order: number): string {
	return `${taskIndent}${indentUnit}- /order ${order}`;
}

/** The task's own order. A value under a nested checkbox belongs to that checkbox. */
export function taskOrder(
	lines: readonly string[],
	block: TaskBlock,
	tabSize: number,
): number | null {
	for (const item of block.items) {
		if (item.command?.kind !== 'order') continue;
		const value = parseOrder(item.command.body);
		if (value == null) continue;
		const owner = taskBlockAt(lines, item.line, tabSize);
		if (owner?.block.task.line !== block.task.line) continue;
		return value;
	}
	return null;
}

/** One past the highest order in the list, or 1 when no task has one. */
export function nextTaskOrder(
	lines: readonly string[],
	list: TodoList,
	tabSize: number,
): number {
	let max: number | null = null;
	for (const block of list.tasks) {
		const order = taskOrder(lines, block, tabSize);
		if (order == null) continue;
		if (max == null || order > max) max = order;
	}
	return max == null ? 1 : max + 1;
}

/**
 * Order lines, and leftover created-time lines, hidden while the cursor is elsewhere.
 * A created-time line is no longer written. Sorting or dragging the list deletes it.
 */
export function collapsedMetaLines(
	lines: readonly string[],
	tabSize: number,
	editing: ReadonlySet<number>,
): Set<number> {
	const hidden = new Set<number>();
	for (let index = 0; index < lines.length; index++) {
		if (editing.has(index)) continue;
		const found = taskBlockAt(lines, index, tabSize);
		const command = found?.nested?.command;
		if (!found || found.nested?.line !== index || !command) continue;
		if (!todoListAt(lines, index, tabSize)) continue;
		if (command.kind === 'order' && parseOrder(command.body) != null) hidden.add(index);
		if (command.kind === 'created' && parseCreated(command.body) != null) hidden.add(index);
	}
	return hidden;
}

/** Remove leftover `/created` lines from a task chunk. */
export function stripCreatedLines(
	lines: string[],
	tabSize: number,
	cursor: ChunkCursor | null,
): ChunkCursor | null {
	const found = taskBlockAt(lines, 0, tabSize);
	if (!found || found.block.task.line !== 0) return cursor;
	const remove: number[] = [];
	for (const item of found.block.items) {
		if (item.command?.kind === 'created') remove.push(item.line);
	}
	remove.sort((left, right) => right - left);
	let next = cursor;
	for (const index of remove) {
		lines.splice(index, 1);
		next = shiftCursor(lines, next, index);
	}
	return next;
}

/** Write this chunk's own `/order` line. A nested checkbox keeps its order. */
export function writeChunkOrder(
	lines: string[],
	order: number,
	taskIndent: string,
	indentUnit: string,
	tabSize: number,
	cursor: ChunkCursor | null,
): ChunkCursor | null {
	const text = orderLine(taskIndent, indentUnit, order);
	const index = ownedOrderLine(lines, tabSize);
	if (index == null) {
		const at = lines.length === 0 ? 0 : 1;
		lines.splice(at, 0, text);
		if (cursor && cursor.local >= at) return { local: cursor.local + 1, ch: cursor.ch };
		return cursor;
	}
	if (lines[index] !== text) {
		lines[index] = text;
		if (cursor?.local === index) return { local: index, ch: Math.min(cursor.ch, text.length) };
	}
	return cursor;
}

function ownedOrderLine(lines: readonly string[], tabSize: number): number | null {
	const found = taskBlockAt(lines, 0, tabSize);
	if (!found || found.block.task.line !== 0) return null;
	for (const item of found.block.items) {
		if (item.command?.kind !== 'order' || parseOrder(item.command.body) == null) continue;
		const owner = taskBlockAt(lines, item.line, tabSize);
		if (owner?.block.task.line === 0) return item.line;
	}
	return null;
}

function shiftCursor(lines: readonly string[], cursor: ChunkCursor | null, index: number): ChunkCursor | null {
	if (!cursor) return null;
	if (cursor.local === index) {
		const line = Math.max(0, index - 1);
		return { local: line, ch: (lines[line] ?? '').length };
	}
	if (cursor.local > index) return { local: cursor.local - 1, ch: cursor.ch };
	return cursor;
}

function parseCreated(body: string): Date | null {
	const text = body.trim();
	if (!CREATED_TEXT.test(text)) return null;
	const date = new Date(text);
	if (Number.isNaN(date.getTime()) || date.toISOString() !== text) return null;
	return date;
}
