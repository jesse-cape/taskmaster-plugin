import { indentWidth, leadingWhitespace } from './text';

export interface TaskLine {
	line: number;
	indent: string;
	/** List marker without the following space, such as `-` or `1.` */
	marker: string;
	checked: boolean;
	text: string;
}

export interface DescriptionLine {
	line: number;
	indent: string;
	marker: string;
	/** Full text after the bullet marker. */
	text: string;
	/** Text after the description label, without the leading separator. */
	body: string;
	/** Column where the bullet text starts. */
	contentStart: number;
}

export interface TaskBlock {
	task: TaskLine;
	description: DescriptionLine | null;
	/** Inclusive line index of the last line that still belongs to this task. */
	endLine: number;
}

export interface LocatedTask {
	block: TaskBlock;
	onDescription: boolean;
}

const TASK_PATTERN = /^(\s*)([-*+]|\d+[.)])\s+\[([ xX])\]\s?(.*)$/;
const BULLET_PATTERN = /^(\s*)([-*+])(\s+)(.*)$/;
const FENCE_PATTERN = /^[ \t]{0,3}(```+|~~~+)(.*)$/;

export function parseTaskLine(line: string, lineNumber: number): TaskLine | null {
	const match = TASK_PATTERN.exec(line);
	if (!match) return null;
	const indent = match[1] ?? '';
	const marker = match[2] ?? '';
	const check = match[3] ?? ' ';
	const text = match[4] ?? '';
	return {
		line: lineNumber,
		indent,
		marker,
		checked: check !== ' ',
		text,
	};
}

export function parseDescriptionLine(
	line: string,
	lineNumber: number,
	label: string,
): DescriptionLine | null {
	if (label.length === 0) return null;
	const match = BULLET_PATTERN.exec(line);
	if (!match) return null;
	const indent = match[1] ?? '';
	const marker = match[2] ?? '';
	const spacing = match[3] ?? '';
	const text = match[4] ?? '';
	const body = bodyAfterLabel(text, label);
	if (body === null) return null;
	return {
		line: lineNumber,
		indent,
		marker,
		text,
		body,
		contentStart: indent.length + marker.length + spacing.length,
	};
}

export function isAttachedDescription(
	taskLine: string,
	maybeDescription: string,
	label: string,
	tabSize: number,
): boolean {
	const task = parseTaskLine(taskLine, 0);
	const description = parseDescriptionLine(maybeDescription, 1, label);
	if (!task || !description) return false;
	return indentWidth(description.indent, tabSize) > indentWidth(task.indent, tabSize);
}

export function taskBlockAt(
	lines: readonly string[],
	lineNumber: number,
	label: string,
	tabSize: number,
): LocatedTask | null {
	const current = lines[lineNumber];
	if (current === undefined || isInsideFence(lines, lineNumber)) return null;

	const task = parseTaskLine(current, lineNumber);
	if (task) {
		const next = lines[lineNumber + 1];
		const description =
			next === undefined ? null : parseDescriptionLine(next, lineNumber + 1, label);
		const attached =
			description !== null &&
			indentWidth(description.indent, tabSize) > indentWidth(task.indent, tabSize);
		const blockDescription = attached ? description : null;
		return {
			block: {
				task,
				description: blockDescription,
				endLine: blockEnd(lines, task, blockDescription, tabSize),
			},
			onDescription: false,
		};
	}

	if (lineNumber === 0) return null;
	const description = parseDescriptionLine(current, lineNumber, label);
	const previous = lines[lineNumber - 1];
	if (!description || previous === undefined) return null;
	const parent = parseTaskLine(previous, lineNumber - 1);
	if (!parent) return null;
	if (indentWidth(description.indent, tabSize) <= indentWidth(parent.indent, tabSize)) {
		return null;
	}
	return {
		block: {
			task: parent,
			description,
			endLine: blockEnd(lines, parent, description, tabSize),
		},
		onDescription: true,
	};
}

export function isInsideFence(lines: readonly string[], lineNumber: number): boolean {
	let open: string | null = null;
	const last = Math.min(lineNumber, lines.length);
	for (let index = 0; index < last; index++) {
		open = nextFenceState(open, lines[index] ?? '');
	}
	return open !== null;
}

export function isFenceDelimiter(line: string): boolean {
	return FENCE_PATTERN.test(line);
}

function nextFenceState(open: string | null, line: string): string | null {
	const match = FENCE_PATTERN.exec(line);
	if (!match) return open;
	const marker = match[1] ?? '';
	const info = match[2] ?? '';
	const kind = marker.startsWith('~') ? '~' : '`';
	if (open === null) return kind;
	if (kind === open && info.trim().length === 0) return null;
	return open;
}

function bodyAfterLabel(text: string, label: string): string | null {
	if (text === label) return '';
	if (!text.startsWith(label)) return null;
	const next = text.charAt(label.length);
	if (next !== ':' && next !== ' ' && next !== '\t') return null;
	return text.slice(label.length).replace(/^[: \t]+/, '');
}

function blockEnd(
	lines: readonly string[],
	task: TaskLine,
	description: DescriptionLine | null,
	tabSize: number,
): number {
	if (!description) return task.line;
	let end = description.line;
	const taskWidth = indentWidth(task.indent, tabSize);
	for (let index = description.line + 1; index < lines.length; index++) {
		const line = lines[index] ?? '';
		if (line.trim().length === 0) break;
		if (indentWidth(leadingWhitespace(line), tabSize) <= taskWidth) break;
		end = index;
	}
	return end;
}
