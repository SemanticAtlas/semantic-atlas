import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { manifestIssues, nodeImports } from './check-community.mjs';

const manifest = {
	id: 'example-atlas', name: 'Example Atlas', version: '1.0.0', minAppVersion: '1.2.3',
	description: 'Explore notes.', author: 'Author', isDesktopOnly: false,
};

test('validates manifest identifiers, versions and descriptions', () => {
	assert.deepEqual(manifestIssues(manifest, { '1.0.0': '1.2.3' }), []);
	const issues = manifestIssues({ ...manifest, id: 'obsidian-plugin', version: 'v1.0.0', description: 'No period' }, {});
	assert(issues.some((issue) => issue.includes('invalid plugin id')));
	assert(issues.some((issue) => issue.includes('versions must')));
	assert(issues.some((issue) => issue.includes('description')));
});

test('finds runtime Node APIs even when dynamically or conditionally loaded, but ignores type-only imports', () => {
	const source = `
		import type { Stats } from 'node:fs';
		import { type Server } from 'node:http';
		if (Platform.isDesktop) require('child_process');
		const fs = import('node:fs');
		import { readFile } from 'fs/promises';
		import { shell } from 'electron';
	`;
	const found = nodeImports(source, 'plugin.ts');
	assert.equal(found.length, 4);
	assert(found.some((entry) => entry.includes('child_process')));
	assert(found.some((entry) => entry.includes('node:fs')));
	assert(found.some((entry) => entry.includes('fs/promises')));
	assert(found.some((entry) => entry.includes('electron')));
});
