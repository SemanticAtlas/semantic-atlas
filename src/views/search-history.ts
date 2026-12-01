/** Navigation through explicitly saved searches, retaining an unfinished query. */
export class SearchHistory {
	private position: number;
	private draft: string | null;

	constructor(private entries: string[], query: string, private readonly limit = 30) {
		this.entries = entries.slice(-limit);
		this.position = this.entries.lastIndexOf(query);
		this.draft = this.position < 0 ? query : null;
		if (this.position < 0) this.position = this.entries.length;
	}

	get history(): string[] { return [...this.entries]; }
	get canPrevious(): boolean { return this.position > 0; }
	get canNext(): boolean { return this.position < this.entries.length - 1 || (this.position === this.entries.length - 1 && this.draft !== null); }

	edit(query: string): void {
		this.position = this.entries.length;
		this.draft = query;
	}

	remember(query: string): void {
		const trimmed = query.trim();
		if (!trimmed) return;
		this.entries = [...this.entries.filter((item) => item !== trimmed), trimmed].slice(-this.limit);
		this.position = this.entries.length - 1;
		this.draft = null;
	}

	move(direction: -1 | 1): string | null {
		const next = this.position + direction;
		if (next < 0 || next > this.entries.length || (next === this.entries.length && this.draft === null)) return null;
		this.position = next;
		return next === this.entries.length ? this.draft : this.entries[next] ?? null;
	}
}
