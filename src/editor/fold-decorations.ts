import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { applyToView, contextForView, readView } from './editing';
import { foldControls, taskTitleOffset, toggleTaskFold } from './fold';
import { eachVisibleLine, linesThroughViewport } from './visible-lines';

class FoldWidget extends WidgetType {
	constructor(
		private readonly taskLine: number,
		private readonly collapsed: boolean,
	) {
		super();
	}

	eq(other: WidgetType): boolean {
		return (
			other instanceof FoldWidget &&
			other.taskLine === this.taskLine &&
			other.collapsed === this.collapsed
		);
	}

	toDOM(view: EditorView): HTMLElement {
		const button = createEl('button', {
			cls: this.collapsed
				? 'taskmaster-fold is-collapsed'
				: 'taskmaster-fold',
			text: this.collapsed ? '▸' : '▾',
			attr: {
				type: 'button',
				'aria-expanded': this.collapsed ? 'false' : 'true',
				'aria-label': this.collapsed ? 'Expand task' : 'Collapse task',
			},
		});
		button.addEventListener('mousedown', (event) => {
			event.preventDefault();
			event.stopPropagation();
			const state = readView(view);
			const next = toggleTaskFold(state, this.taskLine, contextForView(view));
			if (next) applyToView(view, state.lines, next);
		});
		return button;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

/** A triangle on each top-level task that has nested lines. */
export function buildFoldDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { lines, tabSize } = linesThroughViewport(view);
	if (lines.length === 0) return builder.finish();

	const controls = new Map(foldControls(lines, tabSize).map((control) => [control.line, control.collapsed]));
	let lastAdded = -1;
	eachVisibleLine(view, (line) => {
		if (line.from < lastAdded) return;
		const collapsed = controls.get(line.index);
		if (collapsed === undefined) return;
		const offset = taskTitleOffset(lines[line.index] ?? '');
		if (offset == null) return;
		const pos = line.from + offset;
		if (pos < line.from || pos > line.to || pos < lastAdded) return;
		builder.add(
			pos,
			pos,
			Decoration.widget({ widget: new FoldWidget(line.index, collapsed), side: -1 }),
		);
		lastAdded = pos;
	});

	return builder.finish();
}
