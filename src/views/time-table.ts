import { colourOf } from '@semanticatlas/core';
import type { Translate } from '../i18n';
import type { landscapeGrowth } from '../analysis/landscape-groups';

type GrowthTable = ReturnType<typeof landscapeGrowth>;
type OpenDetail = (group?: number, period?: string | null) => void;

/** Render the table; navigation and the meaning of its selections belong to the host. */
export function renderTimeTable(body: HTMLElement, table: GrowthTable, t: Translate, open: OpenDetail): void {
	const wrap = body.createDiv({ cls: 'semantic-atlas-table-wrap' });
	const el = wrap.createEl('table', { cls: 'semantic-atlas-growth' });
	el.createEl('caption', { text: t('time.caption') });
	const head = el.createEl('thead').createEl('tr');
	head.createEl('th', { text: t('time.cluster'), attr: { scope: 'col' } });
	for (const period of table.periods) {
		const th = head.createEl('th', { attr: { scope: 'col' } });
		const button = th.createEl('button', { text: period, cls: 'semantic-atlas-time-link', attr: { 'aria-label': t('time.detail.periodLabel', { period }) } });
		button.addEventListener('click', () => open(undefined, period));
	}
	const undated = head.createEl('th', { attr: { scope: 'col' } });
	undated.createEl('button', { text: t('time.undated'), cls: 'semantic-atlas-time-link' }).addEventListener('click', () => open(undefined, null));
	const tbody = el.createEl('tbody');
	for (const row of table.rows) {
		const tr = tbody.createEl('tr');
		tr.style.setProperty('--sa-swatch', colourOf(row.id));
		const th = tr.createEl('th', { attr: { scope: 'row' } });
		th.createSpan({ cls: 'semantic-atlas-swatch', attr: { 'aria-hidden': 'true' } });
		th.createEl('button', { text: row.name, cls: 'semantic-atlas-time-link', attr: { 'aria-label': t('time.detail.groupLabel', { group: row.name }) } }).addEventListener('click', () => open(row.id));
		row.counts.forEach((count, i) => {
			const period = table.periods[i]!;
			const td = tr.createEl('td');
			const bar = td.createDiv({ cls: 'semantic-atlas-bar', attr: { 'aria-hidden': 'true' } });
			bar.style.setProperty('--sa-share', String(table.max > 0 ? count / table.max : 0));
			if (count) td.createEl('button', { cls: 'semantic-atlas-count semantic-atlas-time-link', text: String(count), attr: { 'aria-label': t('time.detail.cellLabel', { group: row.name, period, count }) } }).addEventListener('click', () => open(row.id, period));
		});
		const td = tr.createEl('td');
		if (row.undated) td.createEl('button', { cls: 'semantic-atlas-time-link', text: String(row.undated), attr: { 'aria-label': t('time.detail.cellLabel', { group: row.name, period: t('time.undated'), count: row.undated }) } }).addEventListener('click', () => open(row.id, null));
	}
}
