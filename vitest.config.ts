import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [{
		name: 'obsidian-test-modules',
		resolveId(id) {
			if (['obsidian', 'virtual:embed-worker', 'virtual:embed-mt-wasm', 'virtual:analysis-worker', '@semanticatlas/engine/embed.wasm', '@semanticatlas/engine/engine.wasm'].includes(id)) return `\0test:${id}`;
			return undefined;
		},
		load(id) {
			if (id === '\0test:obsidian') return 'export const Platform = { isMobile: true }; export class TFile {} export const normalizePath = x => x, getAllTags = () => [], parseFrontMatterAliases = () => [], requestUrl = () => {}; export class PluginSettingTab { constructor(app) { this.app = app; } update() {} refreshDomState() {} hide() {} } export class Setting {} export class Notice {} export class SecretComponent {}';
			if (id.startsWith('\0test:@semanticatlas/engine/')) return 'export default new Uint8Array();';
			if (id.startsWith('\0test:virtual:')) return 'export default "";';
			return undefined;
		},
	}],
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node',
	},
});
