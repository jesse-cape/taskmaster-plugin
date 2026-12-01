import type { EditorContext } from './actions';
import {
	formatTodoHeader,
	ownedCommands,
	parseTaskLine,
	parseTodoHeader,
	taskBlockAt,
	type TaskBlock,
} from './task-block';
import type { Cursor, DocumentState } from './text';
import { todoListAt } from './todo-list';

export type FoldMode = 'none' | 'expand' | 'collapse';

export interface FoldControl {
	line: number;
	collapsed: boolean;
}

/**
 * Lines hidden because their top-level task is collapsed.
 * The task line stays visible. A list with no collapsed tasks hides nothing here.
 */
export function collapsedChildLines(lines: readonly string[], tabSize: number): Set<number> {
	const hidden = new Set<number>();
	const seen = new Set<number>();
	for (let index = 0; index < lines.length; index++) {
		const list = todoListAt(lines, index, tabSize);
		if (!list || seen.has(list.headerLine)) continue;
		seen.add(list.headerLine);
		for (const block of list.tasks) {
			if (collapsedLineIndexes(lines, block, tabSize).length === 0) continue;
			for (let line = block.task.line + 1; line <= block.endLine; line++) hidden.add(line);
		}
	}
	return hidden;
}

/** Top-level tasks that can be folded, and whether each one is collapsed. */
export function foldControls(lines: readonly string[], tabSize: number): FoldControl[] {
	const controls: FoldControl[] = [];
	const seen = new Set<number>();
	for (let index = 0; index < lines.length; index++) {
		const list = todoListAt(lines, index, tabSize);
		if (!list || seen.has(list.headerLine)) continue;
		seen.add(list.headerLine);
		for (const block of list.tasks) {
			const collapsed = collapsedLineIndexes(lines, block, tabSize).length > 0;
			if (!collapsed && !taskCanFold(block)) continue;
			controls.push({ line: block.task.line, collapsed });
		}
	}
	return controls;
}

/** Index where the task title starts, so a fold control can sit in front of it. */
export function taskTitleOffset(line: string): number | null {
	const task = parseTaskLine(line, 0);
	if (!task) return null;
	const afterMarker = task.indent.length + task.marker.length;
	const match = /^\s+\[[ xX]\]\s?/.exec(line.slice(afterMarker));
	if (!match) return null;
	return afterMarker + match[0].length;
}

/**
 * Apply FOLD to one list.
 * EXPAND opens every top-level task. COLLAPSE closes every top-level task that
 * has something nested under it. NONE clears the bulk choice and leaves each
 * task as it is.
 */
export function applyFold(
	state: DocumentState,
	headerLine: number,
	mode: FoldMode,
	ctx: EditorContext,
): DocumentState | null {
	const list = todoListAt(state.lines, headerLine, ctx.tabSize);
	const header = parseTodoHeader(state.lines[headerLine] ?? '');
	if (!list || list.headerLine !== headerLine || !header) return null;

	const lines = state.lines.slice();
	let cursor = state.cursor;
	if (mode !== 'none') {
		const taskLines = list.tasks.map((block) => block.task.line).sort((left, right) => right - left);
		for (const taskLine of taskLines) {
			cursor = setTaskCollapsed(lines, cursor, taskLine, mode === 'collapse', ctx);
		}
	}
	cursor = writeFold(lines, headerLine, cursor, mode);
	cursor = leaveHiddenLines(lines, cursor, ctx.tabSize);
	return sameLines(state.lines, lines) ? null : { lines, cursor };
}

/**
 * Open or close one top-level task.
 * A bulk EXPAND or COLLAPSE choice returns to NONE, because the list no longer
 * follows that single choice.
 */
export function toggleTaskFold(
	state: DocumentState,
	taskLine: number,
	ctx: EditorContext,
): DocumentState | null {
	const list = todoListAt(state.lines, taskLine, ctx.tabSize);
	const block = list?.tasks.find((task) => task.task.line === taskLine);
	if (!list || !block) return null;

	const lines = state.lines.slice();
	const collapsed = collapsedLineIndexes(lines, block, ctx.tabSize).length > 0;
	if (!collapsed && !taskCanFold(block)) return null;

	let cursor = setTaskCollapsed(lines, state.cursor, taskLine, !collapsed, ctx);
	cursor = clearBulkFold(lines, list.headerLine, cursor);
	cursor = leaveHiddenLines(lines, cursor, ctx.tabSize);
	return sameLines(state.lines, lines) ? null : { lines, cursor };
}

/**
 * Make each foldable top-level task match `foldedTaskLines`.
 * A list whose tasks change drops a bulk FOLD choice, so a manual fold
 * returns the command to NONE.
 */
export function matchTaskFolds(
	state: DocumentState,
	foldedTaskLines: ReadonlySet<number>,
	ctx: EditorContext,
): DocumentState | null {
	const groups = foldGroups(state.lines, ctx.tabSize).sort((left, right) => right.header - left.header);
	const lines = state.lines.slice();
	let cursor = state.cursor;
	for (const group of groups) {
		let changed = false;
		for (const taskLine of group.tasks.slice().sort((left, right) => right - left)) {
			if (taskIsCollapsed(lines, taskLine, ctx.tabSize) === foldedTaskLines.has(taskLine)) continue;
			cursor = setTaskCollapsed(lines, cursor, taskLine, foldedTaskLines.has(taskLine), ctx);
			changed = true;
		}
		if (changed) cursor = clearBulkFold(lines, group.header, cursor);
	}
	cursor = leaveHiddenLines(lines, cursor, ctx.tabSize);
	return sameLines(state.lines, lines) ? null : { lines, cursor };
}

/** Drop a bulk FOLD choice. Per-task collapsed lines stay. */
export function clearBulkFold(lines: string[], headerLine: number, cursor: Cursor): Cursor {
	return writeFold(lines, headerLine, cursor, 'none');
}

function foldGroups(lines: readonly string[], tabSize: number): { header: number; tasks: number[] }[] {
	const groups: { header: number; tasks: number[] }[] = [];
	const seen = new Set<number>();
	for (let index = 0; index < lines.length; index++) {
		const list = todoListAt(lines, index, tabSize);
		if (!list || seen.has(list.headerLine)) continue;
		seen.add(list.headerLine);
		const tasks: number[] = [];
		for (const block of list.tasks) {
			if (collapsedLineIndexes(lines, block, tabSize).length === 0 && !taskCanFold(block)) continue;
			tasks.push(block.task.line);
		}
		if (tasks.length > 0) groups.push({ header: list.headerLine, tasks });
	}
	return groups;
}

function taskIsCollapsed(lines: readonly string[], taskLine: number, tabSize: number): boolean {
	const found = taskBlockAt(lines, taskLine, tabSize);
	if (!found || found.block.task.line !== taskLine) return false;
	return collapsedLineIndexes(lines, found.block, tabSize).length > 0;
}

function setTaskCollapsed(
	lines: string[],
	cursor: Cursor,
	taskLine: number,
	collapsed: boolean,
	ctx: EditorContext,
): Cursor {
	const found = taskBlockAt(lines, taskLine, ctx.tabSize);
	if (!found || found.block.task.line !== taskLine) return cursor;
	const markers = collapsedLineIndexes(lines, found.block, ctx.tabSize);
	if (!collapsed) {
		for (const marker of markers) cursor = deleteAt(lines, cursor, marker, taskLine);
		return cursor;
	}
	if (markers.length > 0 || !taskCanFold(found.block)) return cursor;
	return insertAt(
		lines,
		cursor,
		taskLine + 1,
		`${found.block.task.indent}${ctx.indentUnit}- /collapsed`,
	);
}

function writeFold(lines: string[], headerLine: number, cursor: Cursor, mode: FoldMode): Cursor {
	const header = parseTodoHeader(lines[headerLine] ?? '');
	if (!header) return cursor;
	const commands = { ...header.commands };
	if (mode === 'none') delete commands.fold;
	else commands.fold = mode;
	const next = formatTodoHeader({ ...header, commands });
	lines[headerLine] = next;
	if (cursor.line !== headerLine) return cursor;
	return { line: headerLine, ch: Math.min(cursor.ch, next.length) };
}

function leaveHiddenLines(lines: readonly string[], cursor: Cursor, tabSize: number): Cursor {
	const hidden = collapsedChildLines(lines, tabSize);
	if (!hidden.has(cursor.line)) return cursor;
	for (let index = cursor.line; index >= 0; index--) {
		if (hidden.has(index)) continue;
		const found = taskBlockAt(lines, index, tabSize);
		if (!found || found.block.task.line !== index || cursor.line > found.block.endLine) continue;
		if (collapsedLineIndexes(lines, found.block, tabSize).length === 0) continue;
		return { line: index, ch: (lines[index] ?? '').length };
	}
	return cursor;
}

function taskCanFold(block: TaskBlock): boolean {
	for (let line = block.task.line + 1; line <= block.endLine; line++) {
		const item = block.items.find((entry) => entry.line === line);
		const kind = item?.command?.kind;
		if (kind === 'collapsed' || kind === 'created' || kind === 'order') continue;
		return true;
	}
	return false;
}

function collapsedLineIndexes(
	lines: readonly string[],
	block: TaskBlock,
	tabSize: number,
): number[] {
	const indexes: number[] = [];
	for (const command of ownedCommands(lines, block, 'collapsed', tabSize)) {
		const item = block.items.find((entry) => entry.command === command);
		if (item) indexes.push(item.line);
	}
	indexes.sort((left, right) => right - left);
	return indexes;
}

function insertAt(lines: string[], cursor: Cursor, index: number, text: string): Cursor {
	lines.splice(index, 0, text);
	if (cursor.line >= index) return { line: cursor.line + 1, ch: cursor.ch };
	return cursor;
}

function deleteAt(lines: string[], cursor: Cursor, index: number, fallbackLine: number): Cursor {
	lines.splice(index, 1);
	if (cursor.line === index) {
		const line = Math.min(fallbackLine, lines.length - 1);
		return { line, ch: (lines[line] ?? '').length };
	}
	if (cursor.line > index) return { line: cursor.line - 1, ch: cursor.ch };
	return cursor;
}

function sameLines(before: readonly string[], after: readonly string[]): boolean {
	return before.length === after.length && before.every((line, index) => line === after[index]);
}
