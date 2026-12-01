import { indentWidth } from './text';
import {
	isInsideFence,
	parseTaskLine,
	taskBlockAt,
	todoHeaderIndent,
	type TaskBlock,
	type TaskLine,
} from './task-block';

/**
 * A `/todo` container. `tasks` is the document order of the top-level task
 * blocks. Sorting will reorder these blocks later; the header line is where
 * those controls will go once a task has sort fields.
 */
export interface TodoList {
	indent: string;
	headerLine: number;
	/** Inclusive last line drawn inside the border. */
	endLine: number;
	tasks: TaskBlock[];
}

export function todoListAt(
	lines: readonly string[],
	lineNumber: number,
	tabSize: number,
): TodoList | null {
	if (lineNumber < 0 || lineNumber >= lines.length) return null;
	for (let index = lineNumber; index >= 0; index--) {
		if (isInsideFence(lines, index)) continue;
		const indent = todoHeaderIndent(lines[index] ?? '');
		if (indent === null) continue;
		const list = todoListFrom(lines, index, indent, tabSize);
		return lineNumber <= list.endLine ? list : null;
	}
	return null;
}

function todoListFrom(
	lines: readonly string[],
	headerLine: number,
	indent: string,
	tabSize: number,
): TodoList {
	const headerWidth = indentWidth(indent, tabSize);
	const tasks: TaskBlock[] = [];
	let endLine = headerLine;
	let index = headerLine + 1;

	while (index < lines.length) {
		const line = lines[index] ?? '';
		if (line.trim().length === 0) {
			const nextTask = nextTaskLine(lines, index + 1, tabSize, headerWidth);
			if (nextTask === null) break;
			endLine = nextTask - 1;
			index = nextTask;
			continue;
		}
		if (!taskInListAt(lines, index, tabSize, headerWidth)) break;
		const located = taskBlockAt(lines, index, tabSize);
		if (!located || located.block.task.line !== index) break;
		tasks.push(located.block);
		endLine = located.block.endLine;
		index = endLine + 1;
	}

	return { indent, headerLine, endLine, tasks };
}

function nextTaskLine(
	lines: readonly string[],
	from: number,
	tabSize: number,
	headerWidth: number,
): number | null {
	for (let index = from; index < lines.length; index++) {
		if ((lines[index] ?? '').trim().length === 0) continue;
		return taskInListAt(lines, index, tabSize, headerWidth) ? index : null;
	}
	return null;
}

function taskInListAt(
	lines: readonly string[],
	index: number,
	tabSize: number,
	headerWidth: number,
): TaskLine | null {
	const line = lines[index] ?? '';
	if (line.trim().length === 0 || isInsideFence(lines, index) || todoHeaderIndent(line) !== null) {
		return null;
	}
	const task = parseTaskLine(line, index);
	if (!task || indentWidth(task.indent, tabSize) < headerWidth) return null;
	return task;
}
