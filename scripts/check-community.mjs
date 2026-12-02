import { builtinModules } from 'node:module';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const version = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const builtins = new Set(builtinModules.map((name) => name.replace(/^node:/, '')));

export function manifestIssues(manifest, versions) {
	const issues = [];
	for (const key of ['id', 'name', 'version', 'minAppVersion', 'description', 'author']) {
		if (typeof manifest[key] !== 'string' || !manifest[key].trim()) issues.push(`manifest: missing ${key}`);
	}
	if (typeof manifest.id === 'string' && (!/^[a-z-]+$/.test(manifest.id) || manifest.id.includes('obsidian') || manifest.id.endsWith('plugin'))) issues.push('manifest: invalid plugin id');
	if (typeof manifest.name === 'string' && (!/^[A-Za-z0-9 ()+-]+$/.test(manifest.name) || /obsidian|plugin/i.test(manifest.name))) issues.push('manifest: invalid plugin name');
	if (!version.test(manifest.version ?? '') || !version.test(manifest.minAppVersion ?? '')) issues.push('manifest: versions must use x.y.z');
	if (versions[manifest.version] !== manifest.minAppVersion) issues.push('versions.json: current version must map to minAppVersion');
	if (typeof manifest.description === 'string' && (manifest.description.length > 250 || !manifest.description.endsWith('.'))) issues.push('manifest: description must end in a period and be at most 250 characters');
	if (typeof manifest.isDesktopOnly !== 'boolean') issues.push('manifest: isDesktopOnly must be a boolean');
	return issues;
}

export function nodeImports(source, filename) {
	const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
	const found = [];
	const add = (specifier, node) => {
		if (!ts.isStringLiteral(specifier)) return;
		const module = specifier.text.replace(/^node:/, '');
		if (!builtins.has(module) && module !== 'electron' && !module.startsWith('electron/')) return;
		const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
		found.push(`${filename}:${line + 1}: ${specifier.text}`);
	};
	const walk = (node) => {
		if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
			const bindings = node.importClause?.namedBindings;
			const onlyTypes = !node.importClause?.name && bindings && ts.isNamedImports(bindings) && bindings.elements.every((item) => item.isTypeOnly);
			if (!onlyTypes) add(node.moduleSpecifier, node);
		} else if (ts.isCallExpression(node) && node.arguments.length === 1 &&
			(node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
			add(node.arguments[0], node);
		}
		ts.forEachChild(node, walk);
	};
	walk(file);
	return found;
}

async function sourceFiles(dir) {
	const result = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) result.push(...await sourceFiles(path));
		else if (entry.isFile() && /\.(?:ts|tsx|js|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) result.push(path);
	}
	return result;
}

async function main() {
	const root = process.cwd();
	const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
	const versions = JSON.parse(await readFile(join(root, 'versions.json'), 'utf8'));
	const issues = manifestIssues(manifest, versions);
	for (const name of ['README.md', 'LICENSE', 'main.js', 'styles.css']) {
		try {
			if (!(await stat(join(root, name))).isFile()) issues.push(`${name}: not a file`);
		} catch (error) {
			if (error.code !== 'ENOENT') throw error;
			issues.push(`${name}: missing (build before running this check)`);
		}
	}
	if (manifest.isDesktopOnly === false) {
		for (const file of await sourceFiles(join(root, 'src'))) {
			for (const occurrence of nodeImports(await readFile(file, 'utf8'), relative(root, file))) {
				issues.push(`${occurrence}: Node/Electron API requires isDesktopOnly: true under Obsidian submission rules`);
			}
		}
	}
	if (issues.length) {
		console.error(`Community preflight failed:\n${issues.map((issue) => `- ${issue}`).join('\n')}`);
		process.exitCode = 1;
	} else console.log('Community preflight passed. Automated checks do not replace Obsidian review.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
