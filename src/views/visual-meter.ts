import { meterValue } from '../analysis/landscape-visuals';

/** Native meter retains its numeric meaning for assistive technology. */
export function renderMeter(parent: HTMLElement, value: number, min: number, max: number, label: string, unavailable: string): void {
	const data = meterValue(value, min, max);
	const row = parent.createDiv({ cls: 'semantic-atlas-meter' });
	if (!data) { row.createSpan({ cls: 'semantic-atlas-meter-value', text: unavailable }); return; }
	const meter = row.createEl('meter', { attr: { min: String(data.min), max: String(data.max), value: String(data.value), 'aria-label': label } });
	meter.textContent = String(data.value);
	row.createSpan({ cls: 'semantic-atlas-meter-value', text: data.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) });
}
