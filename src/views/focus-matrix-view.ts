import { colourOf, type AnalysisResult } from '@semanticatlas/core';
import type { Translate } from '../i18n';
import { focusHeatScale, type FocusCell, type FocusMatrix } from '../analysis/focus-matrix';
import type { FocusDetail } from './focus-detail-modal';

interface FocusMatrixOptions { emptyMessage?: string; configure?: () => void }

/** Renders the matrix; the host owns detail navigation and note access. */
export function renderFocusMatrix(body: HTMLElement, matrix: FocusMatrix, result: AnalysisResult, t: Translate, open: (detail: FocusDetail) => void, options: FocusMatrixOptions = {}): void {
	body.createEl('h3', { text: t('focus.title') });
	body.createEl('p', { cls: 'semantic-atlas-message', text: matrix.columns.length ? t('focus.help') : options.emptyMessage ?? t('axes.none') });
	if (!matrix.columns.length && options.configure) renderAxesSettingsAction(body, t, options.configure);
	const scale = focusHeatScale(matrix.rows.flatMap((row) => row.cells.map((cell) => cell.mean)));
	if (scale) body.createEl('p', { cls: 'semantic-atlas-message', text: t('focus.scale', { min: scale.min.toFixed(2), max: scale.max.toFixed(2) }) });
	const wrap = body.createDiv({ cls: 'semantic-atlas-table-wrap' });
	const table = wrap.createEl('table', { cls: 'semantic-atlas-axes semantic-atlas-focus-matrix' });
	table.createEl('caption', { text: t(matrix.columns.length ? 'focus.caption' : 'focus.groupsCaption') });
	const header = table.createEl('thead');
	const first = header.createEl('tr');
	first.createEl('th', { text: t('focus.group'), attr: { scope: 'col' } });
	first.createEl('th', { text: t('focus.groupCount'), attr: { scope: 'col' } });
	const button = (parent: HTMLElement, label: string, text: string, detail: FocusDetail): void => {
		const b = parent.createEl('button', { type: 'button', text, cls: 'semantic-atlas-time-link', attr: { 'aria-label': label } });
		b.addEventListener('click', () => open(detail));
	};
	for (const column of matrix.columns) {
		const th = first.createEl('th', { attr: { scope: 'col' } });
		button(th, t('focus.axisLabel', { axis: column.id }), column.id, { title: column.id, explanation: t('focus.axisDetail'), notes: column.notes });
	}
	if (matrix.columns.length) {
		const counts = header.createEl('tr');
		counts.createEl('th', { text: t('focus.nearestCount'), attr: { scope: 'row', colspan: '2' } });
		for (const column of matrix.columns) {
			const cell = counts.createEl('td');
			button(cell, t('focus.nearestLabel', { axis: column.id, count: column.nearest.length }), String(column.nearest.length), { title: column.id, explanation: t('focus.nearestDetail'), notes: column.nearest });
		}
	}
	const valueCell = (parent: HTMLElement, cell: FocusCell, title: string): void => {
		const td = parent.createEl('td', { cls: 'semantic-atlas-heat' });
		if (cell.mean === null) { td.setText('—'); return; }
		td.style.setProperty('--sa-heat', String(scale?.at(cell.mean) ?? 0));
		const text = cell.mean.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
		button(td, t('focus.cellLabel', { title, value: text, count: cell.notes.length }), text, { title, explanation: t('focus.cellDetail', { value: text }), notes: cell.notes });
	};
	const rows = table.createEl('tbody');
	for (const row of matrix.rows) {
		const tr = rows.createEl('tr');
		tr.style.setProperty('--sa-swatch', colourOf(row.id));
		const cluster = result.clusters.find((value) => value.id === row.id);
		const detail: FocusDetail = { title: row.name, explanation: t('focus.groupDetail'), notes: row.members.map((id) => ({ id })), terms: cluster?.terms ?? [] };
		const label = tr.createEl('th', { attr: { scope: 'row' } });
		label.createSpan({ cls: 'semantic-atlas-swatch', attr: { 'aria-hidden': 'true' } });
		button(label, t('focus.groupLabel', { group: row.name }), row.name, detail);
		const count = tr.createEl('td');
		button(count, t('focus.groupCountLabel', { group: row.name, count: row.members.length }), String(row.members.length), detail);
		row.cells.forEach((cell, k) => valueCell(tr, cell, t('focus.intersection', { group: row.name, axis: matrix.columns[k]!.id })));
	}
	if (matrix.columns.length) {
		const footer = table.createEl('tfoot').createEl('tr');
		footer.createEl('th', { text: t('focus.overallMean'), attr: { scope: 'row', colspan: '2' } });
		for (const column of matrix.columns) valueCell(footer, column, column.id);
	}
}

/** Offer the same navigation in Structure and the Axes tab. */
export function renderAxesSettingsAction(body: HTMLElement, t: Translate, configure: () => void): void {
	body.createEl('button', { type: 'button', text: t('axes.configure') }).addEventListener('click', configure);
}
