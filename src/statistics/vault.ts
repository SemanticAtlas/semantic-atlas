export interface StatisticsNote {
	path: string;
	folder: string;
	bytes: number;
	body: string;
	created: number;
	modified: number;
	cached: boolean;
	tags: string[];
	properties: Record<string, unknown> | null;
	headings: number[];
	resolved: number;
	unresolved: number;
	incoming: number;
	tasks: string[];
}

export interface Distribution {
	name: string;
	count: number;
}

export interface VaultStatisticsResult {
	notes: number;
	bytes: number;
	words: number;
	characters: number;
	medianWords: number;
	empty: number;
	cached: number;
	frontmatter: number;
	untagged: number;
	unlinked: number;
	resolved: number;
	unresolved: number;
	headings: number;
	tasks: { open: number; done: number; other: number };
	folders: Distribution[];
	tags: Distribution[];
	properties: Distribution[];
	propertyTypes: Distribution[];
	lengths: Distribution[];
	headingLevels: Distribution[];
	created: Distribution[];
	modified: Distribution[];
}

export function countWords(text: string): number {
	return (text.match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? []).length;
}

const increment = (map: Map<string, number>, key: string): void => { map.set(key, (map.get(key) ?? 0) + 1); };
const distribution = (map: Map<string, number>): Distribution[] =>
	[...map].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
const year = (time: number): string | null => {
	if (!Number.isFinite(time) || time <= 0) return null;
	const date = new Date(time);
	return Number.isFinite(date.getTime()) ? String(date.getFullYear()) : null;
};
const valueType = (value: unknown): string => {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'list';
	if (value instanceof Date) return 'date';
	return typeof value === 'object' ? 'object' : typeof value;
};

/** Counts one vault snapshot incrementally; metadata totals only include notes whose cache is available. */
export class VaultStatistics {
	private notes = 0;
	private bytes = 0;
	private words = 0;
	private characters = 0;
	private empty = 0;
	private cached = 0;
	private frontmatter = 0;
	private untagged = 0;
	private unlinked = 0;
	private resolved = 0;
	private unresolved = 0;
	private headings = 0;
	private readonly tasks = { open: 0, done: 0, other: 0 };
	private readonly wordCounts: number[] = [];
	private readonly folders = new Map<string, number>();
	private readonly tags = new Map<string, number>();
	private readonly properties = new Map<string, number>();
	private readonly propertyTypes = new Map<string, number>();
	private readonly headingLevels = new Map<string, number>();
	private readonly created = new Map<string, number>();
	private readonly modified = new Map<string, number>();

	add(note: StatisticsNote): void {
		this.notes++;
		this.bytes += Math.max(0, note.bytes);
		const body = cleanMarkdown(note.body);
		const words = countWords(body);
		this.words += words;
		this.characters += Array.from(body).length;
		this.wordCounts.push(words);
		if (!body.trim()) this.empty++;
		increment(this.folders, note.folder || '/');
		const created = year(note.created);
		const modified = year(note.modified);
		if (created) increment(this.created, created);
		if (modified) increment(this.modified, modified);
		if (!note.cached) return;
		this.cached++;
		const tags = new Set(note.tags);
		if (tags.size === 0) this.untagged++;
		for (const tag of tags) increment(this.tags, tag);
		if (note.properties && Object.keys(note.properties).length > 0) {
			this.frontmatter++;
			for (const [key, value] of Object.entries(note.properties)) {
				increment(this.properties, key);
				increment(this.propertyTypes, valueType(value));
			}
		}
		this.headings += note.headings.length;
		for (const level of note.headings) increment(this.headingLevels, String(level));
		this.resolved += note.resolved;
		this.unresolved += note.unresolved;
		if (note.resolved === 0 && note.unresolved === 0 && note.incoming === 0) this.unlinked++;
		for (const task of note.tasks) {
			if (task === ' ') this.tasks.open++;
			else if (task.toLowerCase() === 'x') this.tasks.done++;
			else this.tasks.other++;
		}
	}

	result(): VaultStatisticsResult {
		const sorted = [...this.wordCounts].sort((a, b) => a - b);
		const mid = Math.floor(sorted.length / 2);
		const medianWords = sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
		const lengths = [
			{ name: '0–99', count: sorted.filter((n) => n < 100).length },
			{ name: '100–499', count: sorted.filter((n) => n >= 100 && n < 500).length },
			{ name: '500–999', count: sorted.filter((n) => n >= 500 && n < 1000).length },
			{ name: '1000+', count: sorted.filter((n) => n >= 1000).length },
		];
		return {
			notes: this.notes, bytes: this.bytes, words: this.words, characters: this.characters, medianWords,
			empty: this.empty, cached: this.cached, frontmatter: this.frontmatter, untagged: this.untagged,
			unlinked: this.unlinked, resolved: this.resolved, unresolved: this.unresolved,
			headings: this.headings, tasks: { ...this.tasks }, folders: distribution(this.folders),
			tags: distribution(this.tags), properties: distribution(this.properties), propertyTypes: distribution(this.propertyTypes),
			lengths, headingLevels: distribution(this.headingLevels), created: distribution(this.created), modified: distribution(this.modified),
		};
	}
}
import { cleanMarkdown } from '@semanticatlas/core';
