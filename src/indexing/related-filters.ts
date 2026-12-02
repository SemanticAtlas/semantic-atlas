/** Filters are independent of Obsidian so they can be applied before ranking results. */
export interface RelatedFilters {
	includePaths: string;
	excludePaths: string;
	includeProperties: string;
	excludeProperties: string;
}

type PropertyMatcher = { key: string; value: string | null };
export interface CompiledRelatedFilters {
	includePaths: string[];
	excludePaths: string[];
	includeProperties: PropertyMatcher[];
	excludeProperties: PropertyMatcher[];
}

const lines = (text: string): string[] => text.split('\n').map((line) => line.trim().toLocaleLowerCase()).filter(Boolean);
const properties = (text: string): PropertyMatcher[] => lines(text).map((line) => {
	const colon = line.indexOf(':');
	return colon < 0 ? { key: line, value: null } : { key: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() };
}).filter((matcher) => matcher.key.length > 0);

export function compileRelatedFilters(filters: RelatedFilters): CompiledRelatedFilters {
	return { includePaths: lines(filters.includePaths), excludePaths: lines(filters.excludePaths), includeProperties: properties(filters.includeProperties), excludeProperties: properties(filters.excludeProperties) };
}

function matchesProperty(matcher: PropertyMatcher, metadata: Record<string, unknown> | undefined): boolean {
	if (!metadata) return false;
	const key = Object.keys(metadata).find((candidate) => candidate.toLocaleLowerCase() === matcher.key);
	if (key === undefined) return false;
	if (matcher.value === null) return true;
	const value: unknown = metadata[key];
	const values: unknown[] = Array.isArray(value) ? value : [value];
	return values.some((item) => (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') && String(item).trim().toLocaleLowerCase() === matcher.value);
}

export function matchesRelatedFilters(filters: CompiledRelatedFilters, path: string, metadata: Record<string, unknown> | undefined): boolean {
	const normalized = path.toLocaleLowerCase();
	return (filters.includePaths.length === 0 || filters.includePaths.some((part) => normalized.includes(part)))
		&& !filters.excludePaths.some((part) => normalized.includes(part))
		&& filters.includeProperties.every((matcher) => matchesProperty(matcher, metadata))
		&& !filters.excludeProperties.some((matcher) => matchesProperty(matcher, metadata));
}
