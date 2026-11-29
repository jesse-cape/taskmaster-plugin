import { shiftIndent, type DocumentState } from './text';
import { taskBlockAt, type TaskLine } from './task-block';

export interface EditorContext {
	label: string;
	indentUnit: string;
	tabSize: number;
}

/**
 * Enter on a description, or at the end of a task that has one, starts the next task
 * after the whole item and at the task's indentation.
 */
export function tryEnter(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.label, ctx.tabSize);
	if (!found?.block.description) return null;

	if (!found.onDescription) {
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

/** Shift-Enter on a task inserts a description bullet, or moves into the one already there. */
export function tryShiftEnter(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.label, ctx.tabSize);
	if (!found || found.onDescription) return null;
	return tryAddDescription(state, ctx);
}

/** Insert the description under the current task, or move the cursor onto it. */
export function tryAddDescription(
	state: DocumentState,
	ctx: EditorContext,
): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.label, ctx.tabSize);
	if (!found) return null;

	if (found.block.description) {
		const line = found.block.description.line;
		const text = state.lines[line] ?? '';
		return { lines: state.lines, cursor: { line, ch: text.length } };
	}

	const description = `${found.block.task.indent}${ctx.indentUnit}- ${ctx.label}`;
	const insertAt = found.block.task.line + 1;
	const lines = state.lines.slice();
	lines.splice(insertAt, 0, description);
	return { lines, cursor: { line: insertAt, ch: description.length } };
}

/** Tab and Shift-Tab move the task and its description together. */
export function tryIndent(
	state: DocumentState,
	ctx: EditorContext,
	direction: 1 | -1,
): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.label, ctx.tabSize);
	if (!found?.block.description) return null;
	if (found.onDescription || state.cursor.line === found.block.task.line) {
		return indentBlock(state, ctx, direction, found.block.task.line, found.block.endLine);
	}
	return null;
}

/**
 * Backspace in the description marker joins that line back into the task,
 * the same way backspace at the start of a list item joins it to the previous one.
 */
export function tryBackspace(state: DocumentState, ctx: EditorContext): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.label, ctx.tabSize);
	if (!found?.onDescription || !found.block.description) return null;
	if (state.cursor.ch > found.block.description.contentStart) return null;
	if (found.block.endLine > found.block.description.line) return null;

	const taskIndex = found.block.task.line;
	const taskLine = state.lines[taskIndex] ?? '';
	const body = found.block.description.body.trim();
	const lines = state.lines.slice();
	lines.splice(found.block.description.line, 1);

	const nextTask = body.length > 0 ? `${taskLine.replace(/\s*$/, '')} ${body}` : taskLine;
	lines[taskIndex] = nextTask;
	return { lines, cursor: { line: taskIndex, ch: nextTask.length } };
}

/** Mod-Enter on the description toggles the task checkbox. */
export function tryToggleCheckbox(
	state: DocumentState,
	ctx: EditorContext,
): DocumentState | null {
	const found = taskBlockAt(state.lines, state.cursor.line, ctx.label, ctx.tabSize);
	if (!found?.onDescription) return null;

	const taskIndex = found.block.task.line;
	const taskLine = state.lines[taskIndex] ?? '';
	const toggled = taskLine.replace(/\[([ xX])\]/, (_match, mark: string) =>
		mark === ' ' ? '[x]' : '[ ]',
	);
	if (toggled === taskLine) return null;

	const lines = state.lines.slice();
	lines[taskIndex] = toggled;
	return { lines, cursor: state.cursor };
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
