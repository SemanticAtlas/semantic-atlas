export function relationsQuery(query: string): (node: { id: string; label: string }, tags: readonly string[]) => boolean {
	const term = query.trim().toLocaleLowerCase();
	if (!term) return () => true;
	if (term.startsWith('tag:')) {
		const tag = term.slice(4).trim().replace(/^#/, '');
		if (!tag) return () => false;
		return (_node, tags) => tags.some((value) => {
			const name = value.replace(/^#/, '').toLocaleLowerCase();
			return name === tag || name.startsWith(`${tag}/`);
		});
	}
	return (node) => node.id.toLocaleLowerCase().includes(term) || node.label.toLocaleLowerCase().includes(term);
}
