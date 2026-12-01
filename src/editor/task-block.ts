import { indentWidth, leadingWhitespace } from './text';

export type CommandKind = 'description' | 'channel' | 'due' | 'order' | 'created' | 'collapsed';

/** Label drawn in place of the slash command while that line is not being edited. */
export const DATA_TAG_LABEL: Record<Exclude<CommandKind, 'due' | 'order' | 'created' | 'collapsed'>, string> = {
	description: 'DESC',
	channel: 'CHAN',
};

/** Label drawn in place of a `/todo` header while that line is not being edited. */
export const TODO_TAG_LABEL = 'TODO';

export interface TaskLine {
	line: number;
	indent: string;
	/** List marker without the following space, such as `-` or `1.` */
	marker: string;
	checked: boolean;
	text: string;
}

export interface TaskCommand {
	kind: CommandKind;
	/** Command word without the leading slash, such as `desc` or `c`. */
	alias: string;
	/** Text after the command word. */
	body: string;
}

export interface CommandTerm {
	kind: CommandKind;
	/** Index of the leading slash in the line. */
	from: number;
	/** Index after the command word, an optional colon, and one trailing space or tab. */
	to: number;
}

export interface NestedItem {
	line: number;
	indent: string;
	marker: string;
	text: string;
	/** Index where the bullet text starts. */
	contentStart: number;
	command: TaskCommand | null;
}

export interface TaskBlock {
	task: TaskLine;
	items: NestedItem[];
	/** Inclusive line index of the last line that still belongs to this task. */
	endLine: number;
}

export interface LocatedTask {
	block: TaskBlock;
	/** True when the cursor is on a line nested under the task. */
	onNested: boolean;
	nested: NestedItem | null;
}

const TODO_HEADER = /^(\s*)\/todo((?:[ \t]+[a-z][a-z0-9]*:[a-z][a-z0-9]*)*)[ \t]*$/i;
const TASK_PATTERN = /^(\s*)([-*+]|\d+[.)])\s+\[([ xX])\]\s?(.*)$/;
const BULLET_PATTERN = /^(\s*)([-*+])(\s+)(.*)$/;
const FENCE_PATTERN = /^[ \t]{0,3}(```+|~~~+)(.*)$/;

/** Longer aliases are listed first so `/desc` does not match `/d`. */
const COMMANDS: readonly { alias: string; kind: CommandKind }[] = [
	{ alias: 'channel', kind: 'channel' },
	{ alias: 'collapsed', kind: 'collapsed' },
	{ alias: 'created', kind: 'created' },
	{ alias: 'order', kind: 'order' },
	{ alias: 'date', kind: 'due' },
	{ alias: 'desc', kind: 'description' },
	{ alias: 'due', kind: 'due' },
	{ alias: 'c', kind: 'channel' },
	{ alias: 'd', kind: 'description' },
];

export interface TodoHeader {
	indent: string;
	/** The `/todo` word as written, so `/TODO` keeps its case. */
	word: string;
	/** Command values on the header, such as `sort` → `due`. */
	commands: Record<string, string>;
}

/** A `/todo` header and its command values, or null when the line is not a header. */
export function parseTodoHeader(line: string): TodoHeader | null {
	const match = TODO_HEADER.exec(line);
	if (!match) return null;
	const indent = match[1] ?? '';
	const commands: Record<string, string> = {};
	for (const token of (match[2] ?? '').trim().split(/[ \t]+/)) {
		if (token.length === 0) continue;
		const split = token.indexOf(':');
		commands[token.slice(0, split).toLowerCase()] = token.slice(split + 1).toLowerCase();
	}
	return { indent, word: line.slice(indent.length, indent.length + '/todo'.length), commands };
}

export function formatTodoHeader(header: TodoHeader): string {
	const tokens = Object.keys(header.commands)
		.sort()
		.filter((key) => (header.commands[key] ?? '').length > 0)
		.map((key) => `${key}:${header.commands[key]}`);
	if (tokens.length === 0) return `${header.indent}${header.word}`;
	return `${header.indent}${header.word} ${tokens.join(' ')}`;
}

/** Leading indent of a `/todo` line, or null when the line is not a header. */
export function todoHeaderIndent(line: string): string | null {
	return parseTodoHeader(line)?.indent ?? null;
}

/** Indexes of the `/todo` command word, or null when the line is not a header. */
export function todoCommandTerm(line: string): { from: number; to: number } | null {
	const indent = todoHeaderIndent(line);
	if (indent === null) return null;
	const from = indent.length;
	return { from, to: from + '/todo'.length };
}

export function parseTaskLine(line: string, lineNumber: number): TaskLine | null {
	const match = TASK_PATTERN.exec(line);
	if (!match) return null;
	return {
		line: lineNumber,
		indent: match[1] ?? '',
		marker: match[2] ?? '',
		checked: (match[3] ?? ' ') !== ' ',
		text: match[4] ?? '',
	};
}

export function parseSlashCommand(text: string): TaskCommand | null {
	if (!text.startsWith('/')) return null;
	const rest = text.slice(1);
	for (const command of COMMANDS) {
		if (rest.length < command.alias.length) continue;
		if (rest.slice(0, command.alias.length).toLowerCase() !== command.alias) continue;
		const next = rest.charAt(command.alias.length);
		if (next !== '' && next !== ':' && next !== ' ' && next !== '\t') continue;
		return {
			kind: command.kind,
			alias: command.alias,
			body: rest.slice(command.alias.length).replace(/^[: \t]+/, ''),
		};
	}
	return null;
}

/** Slash command on a nested bullet, or null when the line is not one. */
export function commandTermAt(
	lines: readonly string[],
	lineNumber: number,
	tabSize: number,
): CommandTerm | null {
	const found = taskBlockAt(lines, lineNumber, tabSize);
	const nested = found?.nested;
	if (!nested || nested.line !== lineNumber || !nested.command) return null;

	const line = lines[lineNumber] ?? '';
	const from = nested.contentStart;
	let to = from + 1 + nested.command.alias.length;
	if (line.charAt(to) === ':') to += 1;
	if (line.charAt(to) === ' ' || line.charAt(to) === '\t') to += 1;
	if (to > line.length) return null;
	return { kind: nested.command.kind, from, to };
}

export function parseNestedItem(line: string, lineNumber: number): NestedItem | null {
	if (parseTaskLine(line, lineNumber)) return null;
	const match = BULLET_PATTERN.exec(line);
	if (!match) return null;
	const indent = match[1] ?? '';
	const marker = match[2] ?? '';
	const spacing = match[3] ?? '';
	const text = match[4] ?? '';
	return {
		line: lineNumber,
		indent,
		marker,
		text,
		contentStart: indent.length + marker.length + spacing.length,
		command: parseSlashCommand(text),
	};
}

export function taskBlockAt(
	lines: readonly string[],
	lineNumber: number,
	tabSize: number,
): LocatedTask | null {
	const current = lines[lineNumber];
	if (current === undefined || isInsideFence(lines, lineNumber)) return null;

	const task = parseTaskLine(current, lineNumber) ?? owningTask(lines, lineNumber, tabSize);
	if (!task) return null;
	return locate(lines, task, lineNumber, tabSize);
}

/** Last line of this line's nested subtree, inclusive. A `/todo` line ends it. */
export function subtreeEnd(
	lines: readonly string[],
	lineNumber: number,
	tabSize: number,
): number {
	const width = indentWidth(leadingWhitespace(lines[lineNumber] ?? ''), tabSize);
	let end = lineNumber;
	for (let index = lineNumber + 1; index < lines.length; index++) {
		const line = lines[index] ?? '';
		if (!staysInBlock(line, width, tabSize)) break;
		end = index;
	}
	return end;
}

export function isInsideFence(lines: readonly string[], lineNumber: number): boolean {
	let open: string | null = null;
	const last = Math.min(lineNumber, lines.length);
	for (let index = 0; index < last; index++) {
		open = nextFenceState(open, lines[index] ?? '');
	}
	return open !== null;
}

function locate(
	lines: readonly string[],
	task: TaskLine,
	cursorLine: number,
	tabSize: number,
): LocatedTask | null {
	const block = collectBlock(lines, task, tabSize);
	if (cursorLine < task.line || cursorLine > block.endLine) return null;
	return {
		block,
		onNested: cursorLine !== task.line,
		nested: block.items.find((item) => item.line === cursorLine) ?? null,
	};
}

function collectBlock(lines: readonly string[], task: TaskLine, tabSize: number): TaskBlock {
	const taskWidth = indentWidth(task.indent, tabSize);
	const items: NestedItem[] = [];
	let endLine = task.line;
	for (let index = task.line + 1; index < lines.length; index++) {
		const line = lines[index] ?? '';
		if (!staysInBlock(line, taskWidth, tabSize)) break;
		endLine = index;
		const nested = parseNestedItem(line, index);
		if (nested) items.push(nested);
	}
	return { task, items, endLine };
}

/** Commands of one kind that belong to this task, not to a nested checkbox. */
export function ownedCommands(
	lines: readonly string[],
	block: TaskBlock,
	kind: CommandKind,
	tabSize: number,
): TaskCommand[] {
	const commands: TaskCommand[] = [];
	for (const item of block.items) {
		if (item.command?.kind !== kind) continue;
		const owner = taskBlockAt(lines, item.line, tabSize);
		if (owner?.block.task.line !== block.task.line) continue;
		commands.push(item.command);
	}
	return commands;
}

function owningTask(
	lines: readonly string[],
	lineNumber: number,
	tabSize: number,
): TaskLine | null {
	const currentWidth = indentWidth(leadingWhitespace(lines[lineNumber] ?? ''), tabSize);
	for (let index = lineNumber - 1; index >= 0; index--) {
		const line = lines[index] ?? '';
		if (line.trim().length === 0) return null;
		const task = parseTaskLine(line, index);
		if (!task || indentWidth(task.indent, tabSize) >= currentWidth) continue;
		const block = collectBlock(lines, task, tabSize);
		return lineNumber <= block.endLine ? task : null;
	}
	return null;
}

/** False for a blank line, a `/todo` header, or a same-or-shallower indent. */
function staysInBlock(line: string, parentWidth: number, tabSize: number): boolean {
	if (line.trim().length === 0 || todoHeaderIndent(line) !== null) return false;
	return indentWidth(leadingWhitespace(line), tabSize) > parentWidth;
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
