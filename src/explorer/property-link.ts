/** Append a link without losing existing scalar or list values. */
export function appendPropertyLink(value: unknown, link: string, resolvesToTarget: (value: string) => boolean): string[] {
	if (value !== undefined && value !== null && typeof value !== 'string' && !Array.isArray(value)) throw new Error('incompatible');
	const values: unknown[] = value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
	if (values.some((item) => typeof item !== 'string')) throw new Error('incompatible');
	const strings = values as string[];
	if (strings.some(resolvesToTarget)) throw new Error('duplicate');
	return [...strings, link];
}

/** Link path from a complete wiki or Markdown link, including links with aliases. */
export function propertyLinkPath(value: string): string | null {
	const text = value.trim();
	const wiki = /^!?\[\[([^\]]+)\]\]$/.exec(text);
	if (wiki) return wiki[1]!.split('|')[0]!;
	const markdown = /^!?\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)$/.exec(text);
	if (!markdown) return null;
	try { return decodeURIComponent(markdown[1]!); } catch { return markdown[1]!; }
}
