import type { EditorContext } from './actions';
import { stripCreatedLines, writeChunkOrder, type ChunkCursor } from './order';
import { formatTodoHeader, parseTodoHeader } from './task-block';
import type { Cursor, DocumentState } from './text';
import { todoListAt, type TodoList } from './todo-list';

export type DropPlace = 'before' | 'after';

export interface TaskDrop {
	headerLine: number;
	/** Task line to insert before. Null inserts after the last task. */
	beforeLine: number | null;
}

interface MoveChunk {
	start: number;
	lines: string[];
	taskIndent: string;
	cursorLocal: number | null;
	cursorCh: number;
}

/**
 * Where a drag over `lineIndex` would insert the task from `fromLine`.
 * The top half of a task line inserts before that task. Anywhere else in
 * its block inserts after it. The header inserts before the first task.
 * A target in another list is ignored.
 */
export function resolveDrop(
	lines: readonly string[],
	tabSize: number,
	fromLine: number,
	lineIndex: number,
	place: DropPlace,
): TaskDrop | null {
	const source = todoListAt(lines, fromLine, tabSize);
	if (!source || !source.tasks.some((task) => task.task.line === fromLine)) return null;
	const target = todoListAt(lines, lineIndex, tabSize);
	if (!target || target.headerLine !== source.headerLine) return null;
	return dropInList(lines, source, lineIndex, place);
}

/** True when dropping `fromLine` before `beforeLine` would change the list. */
export function taskDropChanges(
	lines: readonly string[],
	tabSize: number,
	fromLine: number,
	beforeLine: number | null,
): boolean {
	const list = todoListAt(lines, fromLine, tabSize);
	if (!list) return false;
	const starts = list.tasks.map((task) => task.task.line);
	const from = starts.indexOf(fromLine);
	if (from < 0) return false;
	const to = beforeLine == null ? starts.length : starts.indexOf(beforeLine);
	if (to < 0) return false;
	const destination = from < to ? to - 1 : to;
	return from !== destination;
}

/**
 * Move one top-level task within its list.
 * Nested lines and a blank line under the task move with it.
 * Every top-level task is then numbered 1, 2, 3, and so on from the top.
 * SORT BY is stored as none. Other header commands stay.
 */
export function moveTodoTask(
	state: DocumentState,
	fromLine: number,
	beforeLine: number | null,
	ctx: EditorContext,
): DocumentState | null {
	if (!taskDropChanges(state.lines, ctx.tabSize, fromLine, beforeLine)) return null;
	const list = todoListAt(state.lines, fromLine, ctx.tabSize);
	if (!list || list.tasks.length === 0) return null;

	const chunks = taskChunks(state.lines, list, state.cursor);
	const from = chunks.findIndex((chunk) => chunk.start === fromLine);
	let to = beforeLine == null ? chunks.length : chunks.findIndex((chunk) => chunk.start === beforeLine);
	if (from < 0 || to < 0) return null;
	if (from < to) to -= 1;
	if (from === to) return null;

	const moved = chunks[from];
	if (!moved) return null;
	const ordered = chunks.slice();
	ordered.splice(from, 1);
	ordered.splice(to, 0, moved);
	for (let index = 0; index < ordered.length; index++) {
		const chunk = ordered[index];
		if (!chunk) continue;
		const cursor = applyChunkOrder(chunk, index + 1, ctx);
		chunk.cursorLocal = cursor?.local ?? null;
		if (cursor) chunk.cursorCh = cursor.ch;
	}

	const firstTask = list.tasks[0]?.task.line ?? list.endLine + 1;
	const prefix = state.lines.slice(list.headerLine + 1, firstTask);
	const header = headerSortedNone(state.lines[list.headerLine] ?? '');
	const body = ordered.flatMap((chunk) => chunk.lines);
	const lines = state.lines.slice();
	lines.splice(list.headerLine, list.endLine - list.headerLine + 1, header, ...prefix, ...body);
	const cursor = cursorAfterMove(
		state.cursor,
		list.endLine,
		list.headerLine,
		header,
		prefix.length,
		ordered,
		lines.length - state.lines.length,
	);
	return sameLines(state.lines, lines) ? null : { lines, cursor };
}

function headerSortedNone(line: string): string {
	const header = parseTodoHeader(line);
	if (!header) return line;
	return formatTodoHeader({
		...header,
		commands: { ...header.commands, sort: 'none' },
	});
}

function dropInList(
	lines: readonly string[],
	list: TodoList,
	lineIndex: number,
	place: DropPlace,
): TaskDrop | null {
	const first = list.tasks[0];
	if (!first) return null;
	if (lineIndex <= list.headerLine || lineIndex < first.task.line) {
		return { headerLine: list.headerLine, beforeLine: first.task.line };
	}
	const chunks = taskChunks(lines, list, { line: 0, ch: 0 });
	const index = chunks.findIndex(
		(chunk) => lineIndex >= chunk.start && lineIndex < chunk.start + chunk.lines.length,
	);
	const chunk = index < 0 ? null : chunks[index];
	if (!chunk) return null;
	const insertAfter = place === 'after' || lineIndex !== chunk.start;
	if (!insertAfter) return { headerLine: list.headerLine, beforeLine: chunk.start };
	const next = chunks[index + 1];
	return { headerLine: list.headerLine, beforeLine: next?.start ?? null };
}

function taskChunks(lines: readonly string[], list: TodoList, cursor: Cursor): MoveChunk[] {
	return list.tasks.map((block) => {
		let end = block.endLine + 1;
		while (end <= list.endLine && (lines[end] ?? '').trim().length === 0) end += 1;
		const local = cursor.line >= block.task.line && cursor.line < end ? cursor.line - block.task.line : null;
		return {
			start: block.task.line,
			lines: lines.slice(block.task.line, end),
			taskIndent: block.task.indent,
			cursorLocal: local,
			cursorCh: cursor.ch,
		};
	});
}

function applyChunkOrder(chunk: MoveChunk, order: number, ctx: EditorContext): ChunkCursor | null {
	let cursor: ChunkCursor | null =
		chunk.cursorLocal == null ? null : { local: chunk.cursorLocal, ch: chunk.cursorCh };
	cursor = stripCreatedLines(chunk.lines, ctx.tabSize, cursor);
	return writeChunkOrder(chunk.lines, order, chunk.taskIndent, ctx.indentUnit, ctx.tabSize, cursor);
}

function cursorAfterMove(
	cursor: Cursor,
	listEnd: number,
	headerLine: number,
	header: string,
	prefixLength: number,
	chunks: readonly MoveChunk[],
	shift: number,
): Cursor {
	if (cursor.line > listEnd) return { line: cursor.line + shift, ch: cursor.ch };
	if (cursor.line === headerLine) return { line: headerLine, ch: Math.min(cursor.ch, header.length) };
	let line = headerLine + 1 + prefixLength;
	for (const chunk of chunks) {
		if (chunk.cursorLocal != null) return { line: line + chunk.cursorLocal, ch: chunk.cursorCh };
		line += chunk.lines.length;
	}
	return cursor;
}

function sameLines(before: readonly string[], after: readonly string[]): boolean {
	return before.length === after.length && before.every((line, index) => line === after[index]);
}
