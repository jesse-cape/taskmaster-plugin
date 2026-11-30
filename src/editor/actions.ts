import { shiftIndent, type DocumentState } from './text';
import {
	subtreeEnd,
	taskBlockAt,
	type CommandKind,
	type TaskLine,
} from './task-block';

export interface EditorContext {
	indentUnit: string;
	tabSize: number;
}

/**
 * Enter inside a task that has nested lines starts the next task after the whole
 * block, at that task's indentation.
 */
export function tryEnter(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!found || found.block.endLine === found.block.task.line) return null;

	if (!found.onNested) {
		const taskText = state.lines[found.block.task.line] ?? '';
		if (state.cursor.ch < taskText.length) return null;
		if (found.block.task.text.trim().length === 0) return null;
	}

	const newLine = formatNewTask(found.block.task);
	const insertAt = found.block.endLine + 1;
	const lines = state.lines.slice();
	lines.splice(insertAt, 0, newLine);
	return { lines, cursor: { line: insertAt, ch: newLine.length } };
}

/** Shift-Enter inserts a plain nested bullet. Slash commands are typed into that bullet. */
export function tryShiftEnter(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!found) return null;

	const insertAt = subtreeEnd(state.lines, state.cursor.line, ctx.tabSize) + 1;
	const bullet = `${nestedIndent(found, state.lines[state.cursor.line] ?? '', ctx)}- `;
	const lines = state.lines.slice();
	lines.splice(insertAt, 0, bullet);
	return { lines, cursor: { line: insertAt, ch: bullet.length } };
}

/** Insert a `/desc` bullet under the current task, or move onto the first one. */
export function tryAddDescription(
	state: DocumentState,
	ctx: EditorContext,
): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!found) return null;

	const existing = found.block.items.find((item) => item.command?.kind === 'description');
	if (existing) {
		const text = state.lines[existing.line] ?? '';
		return { lines: state.lines, cursor: { line: existing.line, ch: text.length } };
	}

	const bullet = `${found.block.task.indent}${ctx.indentUnit}- /desc `;
	const insertAt = found.block.endLine + 1;
	const lines = state.lines.slice();
	lines.splice(insertAt, 0, bullet);
	return { lines, cursor: { line: insertAt, ch: bullet.length } };
}

/** Tab and Shift-Tab move a task and every nested line under it together. */
export function tryIndent(
	state: DocumentState,
	ctx: EditorContext,
	direction: 1 | -1,
): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!found || found.block.endLine === found.block.task.line) return null;
	return indentBlock(state, ctx, direction, found.block.task.line, found.block.endLine);
}

/**
 * Backspace in a slash-command marker removes that line.
 * A description's detail text is joined onto the task title.
 */
export function tryBackspace(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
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
	return { lines, cursor: { line: taskIndex, ch: taskLine.length } };
}

/** Mod-Enter on a nested line toggles the task checkbox. */
export function tryToggleCheckbox(
	state: DocumentState,
	ctx: EditorContext,
): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.tabSize);
	if (!found?.onNested) return null;

	const taskIndex = found.block.task.line;
	const taskLine = state.lines[taskIndex] ?? '';
	const toggled = toggleCheckbox(taskLine);
	if (toggled === null) return null;

	const lines = state.lines.slice();
	lines[taskIndex] = toggled;
	return { lines, cursor: state.cursor };
}

export function commandKindAt(
	lines: readonly string[],
	lineNumber: number,
	tabSize: number,
): CommandKind | null {
	const found = taskBlockAt(lines, lineNumber, tabSize);
	if (found?.nested?.line !== lineNumber) return null;
	return found.nested.command?.kind ?? null;
}

function nestedIndent(
	found: NonNullable<ReturnType<typeof taskBlockAt>>,
	currentLine: string,
	ctx: EditorContext,
): string {
	if (found.nested) return found.nested.indent;
	if (found.onNested) {
		const indent = /^[ \t]*/.exec(currentLine)?.[0] ?? '';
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
	const delta = leadingLength(updated) - leadingLength(current);
	return {
		lines,
		cursor: {
			line: cursorLine,
			ch: Math.max(0, state.cursor.ch + delta),
		},
	};
}

function leadingLength(line: string): number {
	return /^[ \t]*/.exec(line)?.[0].length ?? 0;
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
