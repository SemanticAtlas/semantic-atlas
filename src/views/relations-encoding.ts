import { colourOf, sizes, type ExplorerLegend, type RelationsNodeStyle } from '@semanticatlas/core';
import { encodeColours, formatVariable } from '../explorer/encoding';
import { sizeValues, type ColourBy, type SizeBy, type VariableContext } from '../explorer/variables';
import type { Translate } from '../i18n';

export type RelationsColourBy = ColourBy | 'theme';

export function relationsEncoding(
	ids: string[],
	colourBy: RelationsColourBy,
	sizeBy: SizeBy,
	ctx: VariableContext,
	t: Translate,
): { styles: RelationsNodeStyle[]; legend: ExplorerLegend | null } {
	const styles: RelationsNodeStyle[] = ids.map((id) => ({ id }));
	let legend: ExplorerLegend | null = null;
	if (colourBy === 'theme') {
		for (const style of styles) style.colour = null;
	} else if (colourBy === 'cluster') {
		const entries = ctx.result.clusters.map((cluster) => {
			const members = ids.flatMap((id, i) => ctx.result.notes.get(id)?.cluster === cluster.id ? [i] : []);
			return { label: cluster.name, colour: colourOf(cluster.id), count: members.length, members };
		}).filter((entry) => entry.count > 0);
		if (entries.length > 0) legend = { type: 'categories', entries };
	} else {
		const encoded = encodeColours(colourBy, ids, ctx, t);
		styles.forEach((style, i) => {
			style.colour = encoded.colours[i]!;
			style.colourLabel = encoded.labels[i]!;
		});
		legend = encoded.legend;
	}
	if (sizeBy !== 'degree') {
		const values = sizeValues(sizeBy, ids, ctx);
		const encoded = sizes(values, ids.length);
		styles.forEach((style, i) => {
			style.size = encoded[i]!;
			style.sizeLabel = values === null
				? t('explorer.size.fixed')
				: formatVariable(values[i]!, 'pagerank', t('explorer.missing'));
		});
	}
	return { styles, legend };
}
