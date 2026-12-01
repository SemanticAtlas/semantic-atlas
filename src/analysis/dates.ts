import type { DateSource } from '../settings/schema';

export function dateFromSource(
	source: DateSource,
	property: string,
	file: { ctime: number; mtime: number },
	frontmatter: Record<string, unknown> | undefined,
): number | undefined {
	if (source === 'property' && !property) return undefined;
	const value = source === 'created' ? file.ctime : source === 'modified' ? file.mtime : frontmatter?.[property];
	if (typeof value !== 'string' && typeof value !== 'number') return undefined;
	const date = typeof value === 'number' ? value : Date.parse(value);
	return Number.isFinite(date) ? date : undefined;
}
