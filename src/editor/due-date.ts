import { en, parse } from 'chrono-node';
import type { DateOrder } from './date-order';
import { ownedCommands, taskBlockAt, type TaskBlock } from './task-block';
import { todoListAt } from './todo-list';

export type DueStatus = 'past' | 'today' | 'future';

export interface PlacedDueDate {
	taskLine: number;
	sourceLine: number;
	label: string;
	status: DueStatus;
}

/**
 * Read a due-date body. The whole trimmed body must be one date.
 * A month and year with no day, such as `April 2026`, is the 1st of that month.
 * A month name alone is the next time that month occurs. `this Friday` is the
 * Friday of the current week, including today. `next Monday` is the Monday of
 * the following week when today is Monday, and the coming Monday otherwise.
 * A two-digit year is expanded by the parser (`26` is 2026).
 */
export function parseDueDate(body: string, order: DateOrder, today: Date): Date | null {
	const text = body.trim();
	if (text.length === 0) return null;
	const parsed = (order === 'dmy' ? en.GB : { parse }).parse(text, today);
	const result = parsed[0];
	if (!result || result.index !== 0 || result.text.length !== text.length) return null;
	const date = result.start.date();
	return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDueDate(date: Date, order: DateOrder): string {
	const day = pad(date.getDate());
	const month = pad(date.getMonth() + 1);
	const year = String(date.getFullYear()).padStart(4, '0');
	return order === 'dmy' ? `${day}/${month}/${year}` : `${month}/${day}/${year}`;
}

/** The task's own due date. A due line under a nested checkbox belongs to that checkbox. */
export function taskDueDate(
	lines: readonly string[],
	block: TaskBlock,
	tabSize: number,
	order: DateOrder,
	today: Date,
): Date | null {
	for (const command of ownedCommands(lines, block, 'due', tabSize)) {
		const date = parseDueDate(command.body, order, today);
		if (date) return date;
	}
	return null;
}

export function dueStatus(date: Date, today: Date): DueStatus {
	const dueDay = calendarDay(date);
	const todayDay = calendarDay(today);
	if (dueDay < todayDay) return 'past';
	if (dueDay > todayDay) return 'future';
	return 'today';
}

/**
 * The first parseable `/due` or `/date` line in a task is that task's due date.
 * That source line is collapsed unless the selection is on it. A body that is
 * not a date stays visible and does not count.
 */
export function dueMarkup(
	lines: readonly string[],
	tabSize: number,
	order: DateOrder,
	today: Date,
	editing: ReadonlySet<number>,
): { placed: PlacedDueDate[]; collapsed: Set<number> } {
	const placed: PlacedDueDate[] = [];
	const collapsed = new Set<number>();
	const seen = new Set<number>();

	for (let index = 0; index < lines.length; index++) {
		const found = taskBlockAt(lines, index, tabSize);
		const command = found?.nested?.command;
		if (!found || found.nested?.line !== index || command?.kind !== 'due') continue;
		if (!todoListAt(lines, index, tabSize)) continue;
		const date = parseDueDate(command.body, order, today);
		if (!date || seen.has(found.block.task.line)) continue;
		seen.add(found.block.task.line);
		placed.push({
			taskLine: found.block.task.line,
			sourceLine: index,
			label: formatDueDate(date, order),
			status: dueStatus(date, today),
		});
		if (!editing.has(index)) collapsed.add(index);
	}

	return { placed, collapsed };
}

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

function calendarDay(date: Date): number {
	return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}
