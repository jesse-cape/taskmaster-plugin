export interface Cursor {
	line: number;
	ch: number;
}

export interface DocumentState {
	lines: string[];
	cursor: Cursor;
}

export interface TextSplice {
	from: number;
	to: number;
	insert: string;
}

export function leadingWhitespace(line: string): string {
	return /^[ \t]*/.exec(line)?.[0] ?? '';
}

export function indentWidth(indent: string, tabSize: number): number {
	const size = tabSize > 0 ? tabSize : 4;
	let width = 0;
	for (const char of indent) {
		width += char === '\t' ? size - (width % size) : 1;
	}
	return width;
}

/** Insert or remove one indent unit. Removal keeps mixed tabs and spaces aligned to the unit width. */
export function shiftIndent(
	line: string,
	unit: string,
	tabSize: number,
	direction: 1 | -1,
): string {
	if (direction > 0) return `${unit}${line}`;

	if (unit.length > 0 && line.startsWith(unit)) return line.slice(unit.length);

	const size = tabSize > 0 ? tabSize : 4;
	if (unit.includes('\t')) {
		const spaces = /^ */.exec(line)?.[0].length ?? 0;
		if (spaces > 0) return line.slice(Math.min(spaces, size));
		return line;
	}

	if (line.startsWith('\t')) return line.slice(1);

	const spaces = /^ */.exec(line)?.[0].length ?? 0;
	if (spaces === 0 || unit.length === 0) return line;
	return line.slice(Math.min(spaces, unit.length));
}

export function documentLength(lines: readonly string[]): number {
	if (lines.length === 0) return 0;
	let length = 0;
	for (const line of lines) length += line.length;
	return length + lines.length - 1;
}

export function cursorOffset(lines: readonly string[], cursor: Cursor): number {
	const lineCount = lines.length;
	if (lineCount === 0) return 0;
	const line = Math.max(0, Math.min(cursor.line, lineCount - 1));
	let offset = 0;
	for (let index = 0; index < line; index++) {
		offset += (lines[index]?.length ?? 0) + 1;
	}
	const text = lines[line] ?? '';
	return offset + Math.max(0, Math.min(cursor.ch, text.length));
}

export function offsetToCursor(lines: readonly string[], offset: number): Cursor {
	let remaining = Math.max(0, offset);
	for (let line = 0; line < lines.length; line++) {
		const text = lines[line] ?? '';
		if (remaining <= text.length) return { line, ch: remaining };
		remaining -= text.length + 1;
	}
	const last = Math.max(0, lines.length - 1);
	return { line: last, ch: lines[last]?.length ?? 0 };
}

/**
 * Replace the changed line range in `before` with the matching lines from `after`.
 * Offsets refer to `before.join('\n')`.
 */
export function changedLines(
	before: readonly string[],
	after: readonly string[],
): TextSplice | null {
	if (
		before.length === after.length &&
		before.every((line, index) => line === after[index])
	) {
		return null;
	}

	let start = 0;
	while (
		start < before.length &&
		start < after.length &&
		before[start] === after[start]
	) {
		start++;
	}

	let endBefore = before.length;
	let endAfter = after.length;
	while (
		endBefore > start &&
		endAfter > start &&
		before[endBefore - 1] === after[endAfter - 1]
	) {
		endBefore--;
		endAfter--;
	}

	const insertLines = after.slice(start, endAfter);
	let from = lineStartOffset(before, start);
	const to = lineStartOffset(before, endBefore);
	let insert = insertLines.join('\n');

	const replacesThroughEnd = endBefore === before.length && start < endBefore;
	if (replacesThroughEnd && start > 0) {
		from -= 1;
		insert = insertLines.length > 0 ? `\n${insert}` : '';
	} else if (start === endBefore && endBefore === before.length && before.length > 0) {
		insert = `\n${insert}`;
	} else if (endBefore < before.length && insertLines.length > 0) {
		insert = `${insert}\n`;
	}

	return { from, to, insert };
}

function lineStartOffset(lines: readonly string[], line: number): number {
	if (line <= 0) return 0;
	if (line >= lines.length) return documentLength(lines);
	let offset = 0;
	for (let index = 0; index < line; index++) {
		offset += (lines[index]?.length ?? 0) + 1;
	}
	return offset;
}
