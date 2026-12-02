import { colourOf } from '@semanticatlas/core';
import { timelineChart } from '../analysis/landscape-visuals';
import type { landscapeGrowth } from '../analysis/landscape-groups';
import type { Translate } from '../i18n';

const SVG = 'http://www.w3.org/2000/svg';

/** A line chart of dated counts; the adjacent table supplies accessible exact counts. */
export function renderTimeChart(parent: HTMLElement, table: ReturnType<typeof landscapeGrowth>, t: Translate): void {
	const data = timelineChart(table);
	if (!data.periods.length) return;
	const section = parent.createEl('section', { cls: 'semantic-atlas-time-chart' });
	section.createEl('h3', { text: t('time.chart.title') });
	section.createEl('p', { cls: 'semantic-atlas-message', text: t('time.chart.help') });
	const legend = section.createDiv({ cls: 'semantic-atlas-time-chart-legend' });
	for (const series of data.series) {
		const item = legend.createSpan();
		const swatch = item.createSpan({ cls: 'semantic-atlas-swatch', attr: { 'aria-hidden': 'true' } });
		swatch.style.setProperty('--sa-swatch', colourOf(series.id));
		item.appendText(series.name);
	}
	const wrap = section.createDiv({ cls: 'semantic-atlas-time-chart-scroll' });
	const doc = parent.ownerDocument;
	const svg = doc.createElementNS(SVG, 'svg');
	const width = Math.min(12000, Math.max(480, data.periods.length * 70));
	const height = 220, left = 44, right = 48, top = 14, bottom = 38;
	svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
	svg.setAttribute('width', String(width)); svg.setAttribute('height', String(height));
	svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('time.chart.accessible'));
	wrap.appendChild(svg);
	const x = (index: number): number => data.periods.length === 1 ? (left + width - right) / 2 : left + index * (width - left - right) / (data.periods.length - 1);
	const y = (count: number): number => height - bottom - count * (height - top - bottom) / Math.max(data.max, 1);
	const text = (value: string, px: number, py: number, anchor: string): void => {
		const label = doc.createElementNS(SVG, 'text'); label.textContent = value;
		label.setAttribute('x', String(px)); label.setAttribute('y', String(py)); label.setAttribute('text-anchor', anchor); svg.appendChild(label);
	};
	const axis = doc.createElementNS(SVG, 'path');
	axis.setAttribute('d', `M ${left} ${top} V ${height - bottom} H ${width - right}`); axis.setAttribute('class', 'semantic-atlas-chart-axis'); svg.appendChild(axis);
	text(String(data.max), left - 6, top + 5, 'end'); text('0', left - 6, height - bottom + 5, 'end');
	const step = Math.max(1, Math.ceil(data.periods.length / Math.max(1, Math.floor(width / 70))));
	data.periods.forEach((period, i) => { if (i % step === 0 || i === data.periods.length - 1) text(period, x(i), height - 12, 'middle'); });
	for (const series of data.series) {
		const path = doc.createElementNS(SVG, 'path');
		path.setAttribute('d', series.counts.map((count, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(2)} ${y(count).toFixed(2)}`).join(' '));
		path.setAttribute('class', 'semantic-atlas-chart-line'); path.setAttribute('stroke', colourOf(series.id)); svg.appendChild(path);
		if (data.periods.length <= 120) series.counts.forEach((count, i) => {
			const circle = doc.createElementNS(SVG, 'circle'); circle.setAttribute('cx', String(x(i))); circle.setAttribute('cy', String(y(count)));
			circle.setAttribute('r', '3'); circle.setAttribute('fill', colourOf(series.id));
			const title = doc.createElementNS(SVG, 'title'); title.textContent = t('time.detail.cellLabel', { count, group: series.name, period: data.periods[i]! });
			circle.appendChild(title); svg.appendChild(circle);
		});
	}
	section.appendChild(legend);
}
