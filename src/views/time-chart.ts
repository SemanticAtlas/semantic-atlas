import { colourOf } from '@semanticatlas/core';
import { chartTicks, timelineChart } from '../analysis/landscape-visuals';
import { scrollToShowEnd } from '../analysis/time-details';
import type { landscapeGrowth } from '../analysis/landscape-groups';
import type { Translate } from '../i18n';

const SVG = 'http://www.w3.org/2000/svg';

/**
 * A line chart of dated counts; the adjacent table supplies accessible exact counts. The y axis
 * stays in place while the periods scroll, and the view opens on the `current` period (today),
 * marked and placed at the right edge.
 */
export function renderTimeChart(parent: HTMLElement, table: ReturnType<typeof landscapeGrowth>, t: Translate, current?: string): void {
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
	const frame = section.createDiv({ cls: 'semantic-atlas-time-chart-frame' });
	const doc = parent.ownerDocument;
	const height = 220, axisWidth = 44, pad = 16, right = 48, top = 14, bottom = 38;
	const width = Math.min(12000, Math.max(480 - axisWidth, data.periods.length * 70));
	const y = (count: number): number => height - bottom - count * (height - top - bottom) / Math.max(data.max, 1);
	const svgOf = (w: number, into: HTMLElement): SVGSVGElement => {
		const svg = doc.createElementNS(SVG, 'svg');
		svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
		svg.setAttribute('width', String(w)); svg.setAttribute('height', String(height));
		into.appendChild(svg);
		return svg;
	};
	const text = (svg: SVGSVGElement, value: string, px: number, py: number, anchor: string, cls?: string): void => {
		const label = doc.createElementNS(SVG, 'text'); label.textContent = value;
		label.setAttribute('x', String(px)); label.setAttribute('y', String(py)); label.setAttribute('text-anchor', anchor);
		if (cls) label.setAttribute('class', cls);
		svg.appendChild(label);
	};
	const path = (svg: SVGSVGElement, d: string, cls: string): SVGPathElement => {
		const p = doc.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); svg.appendChild(p);
		return p;
	};

	// The y axis, outside the scrolling area so that it stays visible.
	const axis = svgOf(axisWidth, frame);
	axis.setAttribute('aria-hidden', 'true');
	axis.addClass('semantic-atlas-time-chart-axis');
	path(axis, `M ${axisWidth - 0.5} ${top} V ${height - bottom}`, 'semantic-atlas-chart-axis');
	const ticks = chartTicks(data.max);
	for (const tick of ticks) text(axis, String(tick), axisWidth - 6, y(tick) + 4, 'end');

	const wrap = frame.createDiv({ cls: 'semantic-atlas-time-chart-scroll' });
	const svg = svgOf(width, wrap);
	svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('time.chart.accessible'));
	const x = (index: number): number => data.periods.length === 1 ? (pad + width - right) / 2 : pad + index * (width - pad - right) / (data.periods.length - 1);
	for (const tick of ticks) if (tick > 0) path(svg, `M 0 ${y(tick)} H ${width}`, 'semantic-atlas-chart-grid');
	path(svg, `M 0 ${height - bottom - 0.5} H ${width}`, 'semantic-atlas-chart-axis');
	const now = current === undefined ? -1 : data.periods.indexOf(current);
	if (now >= 0) {
		path(svg, `M ${x(now)} ${top} V ${height - bottom}`, 'semantic-atlas-chart-now');
		text(svg, t('time.now'), x(now), top - 2, 'middle', 'semantic-atlas-chart-now-label');
	}
	const step = Math.max(1, Math.ceil(data.periods.length / Math.max(1, Math.floor(width / 70))));
	data.periods.forEach((period, i) => { if (i % step === 0 || i === data.periods.length - 1 || i === now) text(svg, period, x(i), height - 12, 'middle', i === now ? 'semantic-atlas-chart-now-label' : undefined); });
	for (const series of data.series) {
		const line = path(svg, series.counts.map((count, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(2)} ${y(count).toFixed(2)}`).join(' '), 'semantic-atlas-chart-line');
		line.setAttribute('stroke', colourOf(series.id));
		if (data.periods.length <= 120) series.counts.forEach((count, i) => {
			const circle = doc.createElementNS(SVG, 'circle'); circle.setAttribute('cx', String(x(i))); circle.setAttribute('cy', String(y(count)));
			circle.setAttribute('r', '3'); circle.setAttribute('fill', colourOf(series.id));
			const title = doc.createElementNS(SVG, 'title'); title.textContent = t('time.detail.cellLabel', { count, group: series.name, period: data.periods[i]! });
			circle.appendChild(title); svg.appendChild(circle);
		});
	}
	section.appendChild(legend);
	// Open on today (or the latest period): its point at the right edge, with the right margin.
	const end = (now >= 0 ? x(now) : width) + right;
	const place = (): void => { wrap.scrollLeft = scrollToShowEnd(end, wrap.clientWidth, width); };
	place();
	window.requestAnimationFrame(place);
}
