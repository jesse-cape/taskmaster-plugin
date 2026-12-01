import type { EditorContext } from './actions';
import { applyFold, type FoldMode } from './fold';
import { formatTodoHeader, parseTodoHeader } from './task-block';
import { reorderTodoList, type SortMode } from './sort-list';
import type { DocumentState } from './text';

export type ListCommand =
	| {
			kind: 'dropdown';
			id: string;
			label: string;
			options: readonly { value: string; label: string }[];
			/** Value shown when the header has not stored one yet. */
			defaultValue: string;
	  }
	| {
			kind: 'toggle';
			id: string;
			label: string;
	  };

/** Commands drawn on a todo list header. A dropdown picks a value. A toggle is on or off. */
export const LIST_COMMANDS: readonly ListCommand[] = [
	{
		kind: 'dropdown',
		id: 'sort',
		label: 'SORT BY',
		options: [
			{ value: 'none', label: 'NONE' },
			{ value: 'due', label: 'DUE' },
		],
		defaultValue: 'none',
	},
	{
		kind: 'dropdown',
		id: 'fold',
		label: 'FOLD',
		options: [
			{ value: 'none', label: 'NONE' },
			{ value: 'expand', label: 'EXPAND' },
			{ value: 'collapse', label: 'COLLAPSE' },
		],
		defaultValue: 'none',
	},
];

export function commandValue(commands: Readonly<Record<string, string>>, command: ListCommand): string {
	const stored = commands[command.id];
	if (command.kind === 'toggle') return stored === 'on' ? 'on' : 'off';
	if (stored != null && command.options.some((option) => option.value === stored)) return stored;
	return command.defaultValue;
}

/** Apply one command to the list that starts on `headerLine`. */
export function applyListCommand(
	state: DocumentState,
	headerLine: number,
	commandId: string,
	value: string,
	ctx: EditorContext,
): DocumentState | null {
	const command = LIST_COMMANDS.find((item) => item.id === commandId);
	if (!command) return null;
	if (command.kind === 'dropdown') {
		if (!command.options.some((option) => option.value === value)) return null;
		if (command.id === 'sort' && isSortMode(value)) return reorderTodoList(state, headerLine, value, ctx);
		if (command.id === 'fold' && isFoldMode(value)) return applyFold(state, headerLine, value, ctx);
		return writeCommand(state, headerLine, command.id, value);
	}
	if (value !== 'on' && value !== 'off') return null;
	return writeCommand(state, headerLine, command.id, value);
}

function writeCommand(
	state: DocumentState,
	headerLine: number,
	commandId: string,
	value: string,
): DocumentState | null {
	const parsed = parseTodoHeader(state.lines[headerLine] ?? '');
	if (!parsed) return null;
	const header = formatTodoHeader({
		...parsed,
		commands: { ...parsed.commands, [commandId]: value },
	});
	if (header === state.lines[headerLine]) return null;
	const lines = state.lines.slice();
	lines[headerLine] = header;
	const cursor =
		state.cursor.line === headerLine
			? { line: headerLine, ch: Math.min(state.cursor.ch, header.length) }
			: state.cursor;
	return { lines, cursor };
}

function isSortMode(value: string): value is SortMode {
	return value === 'none' || value === 'due';
}

function isFoldMode(value: string): value is FoldMode {
	return value === 'none' || value === 'expand' || value === 'collapse';
}
