import { categoricalColours, colourOf, MISSING_COLOUR, numericColours, SEQUENTIAL, type ExplorerLegend } from '@semanticatlas/core';
import type { Translate } from '../i18n';
import { categoryValues, isCategory, numericValues, type ColourBy, type VariableContext } from './variables';

export function formatVariable(value: number, by: ColourBy, missing: string): string {
	if (!Number.isFinite(value)) return missing;
	if (by === 'date') return new Date(value).toLocaleDateString();
	if (by === 'isolation' || by === 'relevance') return String(Math.round(value));
	return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

export function encodeColours(
	by: ColourBy,
	ids: string[],
	ctx: VariableContext,
	t: Translate,
): { colours: string[]; labels: string[]; legend: ExplorerLegend } {
	const missingLabel = t('explorer.missing');
	if (isCategory(by)) {
		const raw = categoryValues(by, ids, ctx);
		const values = by === 'role'
			? raw.map((role) => role ? t(`role.${role as 'core' | 'connector' | 'peripheral'}`) : null)
			: raw;
		const clusterIds = new Map(ctx.result.clusters.map((c) => [c.name, c.id]));
		const enc = categoricalColours(values, {
			otherLabel: t('explorer.other'),
			missingLabel,
			...(by === 'cluster' ? { max: 1000, colourOf: (name: string) => colourOf(clusterIds.get(name) ?? 0) } : {}),
		});
		return { colours: enc.colours, labels: values.map((value) => value ?? missingLabel), legend: { type: 'categories', entries: enc.legend } };
	}
	const values = numericValues(by, ids, ctx);
	const enc = numericColours(values);
	const fmt = (x: number): string => formatVariable(x, by, '–');
	return {
		colours: enc.colours,
		labels: values.map((value) => formatVariable(value, by, missingLabel)),
		legend: {
			type: 'scale',
			colours: SEQUENTIAL,
			minLabel: fmt(enc.min),
			maxLabel: fmt(enc.max),
			...(enc.missing > 0 ? { missing: { label: t('explorer.missingCount', { count: enc.missing }), colour: MISSING_COLOUR } } : {}),
		},
	};
}
