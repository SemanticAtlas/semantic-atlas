/** Selection belongs to one query and only to its currently visible results. */
export class SearchSelection {
	private query = '';
	private readonly ids = new Set<string>();

	reset(query: string): boolean {
		const normalized = query.trim();
		if (normalized === this.query) return false;
		this.query = normalized;
		this.ids.clear();
		return true;
	}

	retain(visible: readonly string[]): void {
		const available = new Set(visible);
		for (const id of this.ids) if (!available.has(id)) this.ids.delete(id);
	}

	set(id: string, selected: boolean): void {
		if (selected) this.ids.add(id);
		else this.ids.delete(id);
	}

	has(id: string): boolean {
		return this.ids.has(id);
	}

	ordered(visible: readonly string[]): string[] {
		return visible.filter((id) => this.ids.has(id));
	}
}
