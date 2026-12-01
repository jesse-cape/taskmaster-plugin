import { ownedCommands, taskBlockAt } from './task-block';
import { todoListAt } from './todo-list';
import type { TaskBlock } from './task-block';

const CREATED_TEXT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A UTC timestamp, or null when the body is not one. */
export function parseCreated(body: string): Date | null {
	const text = body.trim();
	if (!CREATED_TEXT.test(text)) return null;
	const date = new Date(text);
	if (Number.isNaN(date.getTime()) || date.toISOString() !== text) return null;
	return date;
}

export function createdStampLine(taskIndent: string, indentUnit: string, date: Date): string {
	return `${taskIndent}${indentUnit}- /created ${date.toISOString()}`;
}

/** The task's own created time. A stamp under a nested checkbox belongs to that checkbox. */
export function taskCreated(
	lines: readonly string[],
	block: TaskBlock,
	tabSize: number,
): Date | null {
	for (const command of ownedCommands(lines, block, 'created', tabSize)) {
		const date = parseCreated(command.body);
		if (date) return date;
	}
	return null;
}

/** Created lines that parse, hidden while the cursor is somewhere else. */
export function collapsedCreatedLines(
	lines: readonly string[],
	tabSize: number,
	editing: ReadonlySet<number>,
): Set<number> {
	const hidden = new Set<number>();
	for (let index = 0; index < lines.length; index++) {
		if (editing.has(index)) continue;
		const found = taskBlockAt(lines, index, tabSize);
		const command = found?.nested?.command;
		if (!found || found.nested?.line !== index || command?.kind !== 'created') continue;
		if (!todoListAt(lines, index, tabSize) || !parseCreated(command.body)) continue;
		hidden.add(index);
	}
	return hidden;
}
