import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'main.js',
		'companion/main.js',
		'companion/build.mjs',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'versions.json',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
		'scripts',
		'docs',
	]),
	{
		languageOptions: {
			globals: { ...globals.browser },
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json', 'tests/fixtures/*.mjs'],
				},
				tsconfigRootDir: decodeURIComponent(new URL('.', import.meta.url).pathname),
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommendedWithLocalesEn,
	{
		files: ['tests/fixtures/*.mjs'],
		languageOptions: { globals: { ...globals.node } },
	},
	{
		files: ['companion/src/**/*.ts'],
		languageOptions: { globals: { ...globals.node, ...globals.browser } },
		rules: { 'obsidianmd/no-nodejs-modules': 'off' }, // Companion manifest is desktop-only.
	},
	{
		files: ['tests/mcp-companion.test.ts'],
		rules: { 'no-restricted-globals': 'off' },
	},
	{
		files: ['src/**/*.ts'],
		rules: {
			'obsidianmd/ui/sentence-case': 'error',
		},
	},
);
