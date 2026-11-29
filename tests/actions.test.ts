import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	tryAddDescription,
	tryBackspace,
	tryEnter,
	tryIndent,
	tryShiftEnter,
	tryToggleCheckbox,
	type EditorContext,
} from '../src/editor/actions';
import { isAttachedDescription, taskBlockAt } from '../src/editor/task-block';
import {
	changedLines,
	cursorOffset,
	offsetToCursor,
	type Cursor,
	type DocumentState,
} from '../src/editor/text';

const TAB: EditorContext = {
	label: 'Description',
	indentUnit: '\t',
	tabSize: 4,
};

const SPACES: EditorContext = {
	label: 'Description',
	indentUnit: '  ',
	tabSize: 2,
};

function run(
	edit: (state: DocumentState, ctx: EditorContext) => DocumentState | null,
	lines: string[],
	cursor: Cursor,
	ctx: EditorContext = TAB,
): DocumentState | null {
	const result = edit({ lines, cursor }, ctx);
	if (!result) return null;

	const splice = changedLines(lines, result.lines);
	if (splice) {
		const text = lines.join('\n');
		const next = text.slice(0, splice.from) + splice.insert + text.slice(splice.to);
		assert.equal(next, result.lines.join('\n'));
		assert.equal(cursorOffset(lines, offsetToCursor(lines, splice.from)), splice.from);
		assert.equal(cursorOffset(lines, offsetToCursor(lines, splice.to)), splice.to);
	} else {
		assert.deepEqual(result.lines, lines);
	}

	const cursorLine = result.lines[result.cursor.line] ?? '';
	assert.ok(result.cursor.ch >= 0 && result.cursor.ch <= cursorLine.length);
	return result;
}

test('enter on a description starts a task at the parent indentation', () => {
	const lines = ['- [ ] Buy milk', '\t- Description: oat and whole'];
	const result = run(tryEnter, lines, { line: 1, ch: lines[1]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'- [ ] Buy milk',
		'\t- Description: oat and whole',
		'- [ ] ',
	]);
	assert.deepEqual(result?.cursor, { line: 2, ch: '- [ ] '.length });
});

test('enter keeps a nested task at that task indentation', () => {
	const lines = ['- [ ] Parent', '\t- [ ] Child', '\t\t- Description'];
	const result = run(tryEnter, lines, { line: 2, ch: lines[2]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'- [ ] Parent',
		'\t- [ ] Child',
		'\t\t- Description',
		'\t- [ ] ',
	]);
	assert.equal(result?.cursor.line, 3);
});

test('enter in the middle of a description still starts the next task', () => {
	const lines = ['- [ ] Buy milk', '\t- Description: oat and whole'];
	const result = run(tryEnter, lines, { line: 1, ch: 8 });
	assert.equal(result?.lines[1], '\t- Description: oat and whole');
	assert.equal(result?.lines[2], '- [ ] ');
});

test('enter at the end of a task skips its description', () => {
	const lines = ['- [ ] Buy milk', '\t- Description', '- [ ] Eggs'];
	const result = run(tryEnter, lines, { line: 0, ch: lines[0]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'- [ ] Buy milk',
		'\t- Description',
		'- [ ] ',
		'- [ ] Eggs',
	]);
	assert.equal(result?.cursor.line, 2);
});

test('enter at the end of a task skips description children', () => {
	const lines = ['- [ ] Parent', '\t- Description', '\t\t- detail', '- [ ] Next'];
	const result = run(tryEnter, lines, { line: 1, ch: lines[1]?.length ?? 0 });
	assert.deepEqual(result?.lines, [
		'- [ ] Parent',
		'\t- Description',
		'\t\t- detail',
		'- [ ] ',
		'- [ ] Next',
	]);
});

test('enter in the middle of a task title is left to the editor', () => {
	const lines = ['- [ ] Buy milk', '\t- Description'];
	assert.equal(run(tryEnter, lines, { line: 0, ch: 6 }), null);
});

test('enter on a task without a description is left to the editor', () => {
	assert.equal(run(tryEnter, ['- [ ] Buy milk'], { line: 0, ch: 14 }), null);
});

test('a same-indent Description bullet is not part of the task', () => {
	const lines = ['- [ ] Buy milk', '- Description'];
	assert.equal(isAttachedDescription(lines[0] ?? '', lines[1] ?? '', 'Description', 4), false);
	assert.equal(run(tryEnter, lines, { line: 1, ch: 13 }), null);
});

test('enter inside a fenced code block is left to the editor', () => {
	const lines = ['```', '- [ ] Buy milk', '\t- Description', '```'];
	assert.equal(run(tryEnter, lines, { line: 2, ch: lines[2]?.length ?? 0 }), null);
	assert.equal(taskBlockAt(lines, 2, 'Description', 4), null);
});

test('shift-enter inserts a description and the next enter starts a task', () => {
	const inserted = run(tryShiftEnter, ['- [ ] Buy milk'], { line: 0, ch: 14 }, SPACES);
	assert.deepEqual(inserted?.lines, ['- [ ] Buy milk', '  - Description']);
	assert.deepEqual(inserted?.cursor, { line: 1, ch: '  - Description'.length });

	const next = run(
		tryEnter,
		inserted?.lines ?? [],
		inserted?.cursor ?? { line: 0, ch: 0 },
		SPACES,
	);
	assert.deepEqual(next?.lines, ['- [ ] Buy milk', '  - Description', '- [ ] ']);
});

test('shift-enter on a task that already has a description moves into it', () => {
	const lines = ['- [ ] Buy milk', '\t- Description: oat'];
	const result = run(tryShiftEnter, lines, { line: 0, ch: 4 });
	assert.deepEqual(result?.lines, lines);
	assert.deepEqual(result?.cursor, { line: 1, ch: lines[1]?.length });
});

test('tab and shift-tab move the task and description together', () => {
	const lines = ['- [ ] Buy milk', '\t- Description: oat'];
	const indented = run(
		(state, ctx) => tryIndent(state, ctx, 1),
		lines,
		{ line: 1, ch: 4 },
		{ ...TAB, indentUnit: '\t' },
	);
	assert.deepEqual(indented?.lines, ['\t- [ ] Buy milk', '\t\t- Description: oat']);

	const outdented = run(
		(state, ctx) => tryIndent(state, ctx, -1),
		indented?.lines ?? [],
		{ line: 1, ch: 5 },
	);
	assert.deepEqual(outdented?.lines, lines);
});

test('shift-tab at the root does not detach the description', () => {
	const lines = ['- [ ] Buy milk', '\t- Description'];
	const result = run((state, ctx) => tryIndent(state, ctx, -1), lines, { line: 1, ch: 3 });
	assert.deepEqual(result?.lines, lines);
	assert.deepEqual(result?.cursor, { line: 1, ch: 3 });
});

test('tab on a plain task is left to the editor', () => {
	assert.equal(
		run((state, ctx) => tryIndent(state, ctx, 1), ['- [ ] Buy milk'], { line: 0, ch: 4 }),
		null,
	);
});

test('backspace in an empty description marker returns to the task', () => {
	const lines = ['- [ ] Buy milk', '\t- Description'];
	const contentStart = '\t- '.length;
	const result = run(tryBackspace, lines, { line: 1, ch: contentStart });
	assert.deepEqual(result?.lines, ['- [ ] Buy milk']);
	assert.deepEqual(result?.cursor, { line: 0, ch: '- [ ] Buy milk'.length });
});

test('backspace in the description marker joins its text onto the task', () => {
	const lines = ['- [ ] Buy milk', '\t- Description: oat milk'];
	const result = run(tryBackspace, lines, { line: 1, ch: 3 });
	assert.deepEqual(result?.lines, ['- [ ] Buy milk oat milk']);
	assert.equal(result?.cursor.ch, '- [ ] Buy milk oat milk'.length);
});

test('backspace inside the description text is left to the editor', () => {
	const lines = ['- [ ] Buy milk', '\t- Description: oat'];
	assert.equal(run(tryBackspace, lines, { line: 1, ch: 10 }), null);
});

test('mod-enter on the description toggles the task', () => {
	const lines = ['- [x] Buy milk', '\t- Description'];
	const result = run(tryToggleCheckbox, lines, { line: 1, ch: 4 });
	assert.equal(result?.lines[0], '- [ ] Buy milk');
	assert.equal(result?.cursor.line, 1);

	const checked = run(tryToggleCheckbox, result?.lines ?? [], { line: 1, ch: 4 });
	assert.equal(checked?.lines[0], '- [x] Buy milk');
});

test('mod-enter on the task line is left to the editor', () => {
	assert.equal(
		run(tryToggleCheckbox, ['- [ ] Buy milk', '\t- Description'], { line: 0, ch: 4 }),
		null,
	);
});

test('numbered and starred tasks keep their marker on the next task', () => {
	const numbered = run(tryEnter, ['1. [ ] First', '   - Description'], {
		line: 1,
		ch: '   - Description'.length,
	});
	assert.equal(numbered?.lines[2], '2. [ ] ');

	const starred = run(tryEnter, ['* [x] Done', '\t- Description: note'], {
		line: 1,
		ch: 4,
	});
	assert.equal(starred?.lines[2], '* [ ] ');
});

test('the label must be a whole word and can carry text after it', () => {
	assert.equal(
		isAttachedDescription('- [ ] Task', '\t- Descriptional', 'Description', 4),
		false,
	);
	assert.equal(
		isAttachedDescription('- [ ] Task', '\t- Description extra', 'Description', 4),
		true,
	);
	assert.equal(
		isAttachedDescription('- [ ] Task', '\t- Notes: later', 'Notes', 4),
		true,
	);
});

test('add description focuses an existing description line', () => {
	const lines = ['- [ ] Buy milk', '\t- Notes'];
	const result = run(tryAddDescription, lines, { line: 0, ch: 2 }, { ...TAB, label: 'Notes' });
	assert.deepEqual(result?.lines, lines);
	assert.deepEqual(result?.cursor, { line: 1, ch: lines[1]?.length });
});

test('line splices cover insert, append, and delete', () => {
	const insert = changedLines(['A', 'B'], ['A', 'C', 'B']);
	assert.ok(insert);
	assert.equal('A\nB'.slice(0, insert.from) + insert.insert + 'A\nB'.slice(insert.to), 'A\nC\nB');

	const append = changedLines(['A'], ['A', 'C']);
	assert.ok(append);
	assert.equal('A'.slice(0, append.from) + append.insert + 'A'.slice(append.to), 'A\nC');

	const remove = changedLines(['A', 'X'], ['A']);
	assert.ok(remove);
	assert.equal('A\nX'.slice(0, remove.from) + remove.insert + 'A\nX'.slice(remove.to), 'A');

	const replace = changedLines(['A', 'X', 'B'], ['A', 'Y', 'B']);
	assert.ok(replace);
	assert.equal(
		'A\nX\nB'.slice(0, replace.from) + replace.insert + 'A\nX\nB'.slice(replace.to),
		'A\nY\nB',
	);
});
