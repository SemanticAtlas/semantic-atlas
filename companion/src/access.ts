/** A deliberately explicit folder allowlist; an empty list authorizes nothing. */
export function allowed(path: string, folders: readonly string[]): boolean {
	if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some((part) => !part || part.startsWith('.'))) return false;
	return folders.some((folder) => folder === '.' || path.startsWith(`${folder}/`));
}

export function parseFolders(value: string): string[] {
	return value.split('\n').map((s) => s.trim().replace(/\/$/, '')).filter((s) =>
		s === '.' || (!!s && !s.startsWith('/') && !s.includes('\\') && s.split('/').every((part) => !!part && part !== '.' && part !== '..')));
}
