import { readFile, stat } from 'node:fs/promises';
import { manifestIssues } from './check-community.mjs';

const manifest = JSON.parse(await readFile('companion/manifest.json', 'utf8'));
const versions = JSON.parse(await readFile('companion/versions.json', 'utf8'));
const issues = manifestIssues(manifest, versions);
if (manifest.isDesktopOnly !== true) issues.push('companion must be desktop-only');
for (const path of ['companion/README.md', 'companion/main.js', 'companion/styles.css']) {
	try { if (!(await stat(path)).isFile()) issues.push(`${path}: not a file`); }
	catch { issues.push(`${path}: missing`); }
}
if (issues.length) {
	console.error(issues.join('\n'));
	process.exitCode = 1;
} else console.log('Desktop companion preflight passed. Automated checks do not replace Obsidian review.');
