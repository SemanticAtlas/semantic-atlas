import { describe, expect, it, vi } from 'vitest';
import type { App, SettingDefinition, SettingDefinitionItem, SettingDefinitionList } from 'obsidian';
import { createTranslator } from '../src/i18n';
import { DEFAULT_SETTINGS, type SemanticAtlasSettings } from '../src/settings/schema';
import { SemanticAtlasSettingTab } from '../src/settings/tab';
import { CLIPSTRAL_ID } from '../src/indexing/clipstral-model';
import type SemanticAtlasPlugin from '../src/main';

const t = createTranslator('en');

function tab(patch: (s: SemanticAtlasSettings) => void = () => {}, readOnly = false) {
	const settings: SemanticAtlasSettings = structuredClone<SemanticAtlasSettings>({ ...DEFAULT_SETTINGS });
	patch(settings);
	const plugin = { t, settings, settingsReadOnly: readOnly, saveSettings: vi.fn(async () => {}), refreshInterestAxisViews: vi.fn() };
	const settingTab = new SemanticAtlasSettingTab({} as App, plugin as unknown as SemanticAtlasPlugin);
	const update = vi.spyOn(settingTab, 'update');
	return { settingTab, plugin, update };
}

/** Every setting row of the definitions, groups and lists flattened. */
function rows(items: SettingDefinitionItem[]): SettingDefinition[] {
	return items.flatMap((item) => ('type' in item && (item.type === 'group' || item.type === 'list') ? rows(item.items ?? []) : 'type' in item ? [] : [item]));
}
const byName = (items: SettingDefinitionItem[], name: string) => rows(items).find((row) => row.name === name);
const visible = (row: SettingDefinition | undefined): boolean => {
	if (!row) return false;
	const v = row.visible;
	return v === undefined ? true : typeof v === 'function' ? v() : v;
};

describe('declarative settings tab', () => {
	it('declares its settings for the search of Obsidian 1.13 instead of drawing them in display()', () => {
		expect(Object.prototype.hasOwnProperty.call(SemanticAtlasSettingTab.prototype, 'display')).toBe(false);
		const items = tab().settingTab.getSettingDefinitions();
		for (const key of [
			'settings.debug.name', 'settings.show3dWidget.name', 'settings.enabled.name', 'settings.model.name', 'settings.performance.name',
			'settings.onMobile.name', 'settings.centring.name', 'settings.titleWeight.name', 'settings.maxChunk.name', 'settings.includeCode.name',
			'settings.excludeFolders.name', 'settings.excludeTags.name', 'settings.share.name', 'settings.shareFolder.name', 'settings.clear.name',
			'settings.resolution.name', 'settings.dateSource.name', 'settings.axes.name', 'settings.llm.provider.name', 'settings.graphKeys.previous',
			'settings.ribbon.landscape',
		] as const) {
			const row = byName(items, t(key));
			expect(row, key).toBeDefined();
			expect(row!.searchable ?? true).not.toBe(false);
		}
		const headings = items.flatMap((item) => ('heading' in item && item.heading ? [item.heading] : []));
		expect(headings).toEqual(expect.arrayContaining([t('settings.indexHeading'), t('settings.analysisHeading'), t('settings.llmHeading'), t('settings.ribbon.heading'), t('settings.graphKeys.heading')]));
	});

	it('shows the language-model rows only once a provider is chosen', () => {
		expect(visible(byName(tab().settingTab.getSettingDefinitions(), t('settings.llm.url.name')))).toBe(false);
		const { settingTab } = tab((s) => { s.llm = { ...s.llm, provider: 'openai' }; });
		expect(visible(byName(settingTab.getSettingDefinitions(), t('settings.llm.url.name')))).toBe(true);
		expect(visible(byName(settingTab.getSettingDefinitions(), t('settings.llm.test.name')))).toBe(true);
	});

	it('shows the date property only for property dates, and Clipstral only on a computer that chose it', () => {
		expect(visible(byName(tab().settingTab.getSettingDefinitions(), t('settings.dateProperty.name')))).toBe(false);
		const property = tab((s) => { s.analysis = { ...s.analysis, dateSource: 'property' }; });
		expect(visible(byName(property.settingTab.getSettingDefinitions(), t('settings.dateProperty.name')))).toBe(true);
		// The tests run as a phone (Platform.isMobile): no Clipstral, no thread count.
		const clipstral = tab((s) => { s.index = { ...s.index, model: CLIPSTRAL_ID }; });
		expect(visible(byName(clipstral.settingTab.getSettingDefinitions(), t('clipstral.configure')))).toBe(false);
		expect(visible(byName(clipstral.settingTab.getSettingDefinitions(), t('settings.threads.name')))).toBe(false);
	});

	it('lists the interest axes, adds and removes them', async () => {
		const { settingTab, plugin, update } = tab((s) => { s.analysis = { ...s.analysis, axes: [{ name: 'Music', description: 'jazz' }, { name: 'Plants', description: 'trees' }] }; });
		const list = settingTab.getSettingDefinitions().find((item): item is SettingDefinitionList => 'type' in item && item.type === 'list')!;
		expect(list.items).toHaveLength(2);
		list.onDelete!(0);
		await vi.waitFor(() => expect(update).toHaveBeenCalled());
		expect(plugin.settings.analysis.axes.map((a) => a.name)).toEqual(['Plants']);
		list.addItem!.action(null as unknown as HTMLElement);
		await vi.waitFor(() => expect(plugin.settings.analysis.axes).toHaveLength(2));
		expect(plugin.saveSettings).toHaveBeenCalled();
	});

	it('offers no change of the axes when the settings are read-only', () => {
		const list = tab(() => {}, true).settingTab.getSettingDefinitions().find((item): item is SettingDefinitionList => 'type' in item && item.type === 'list')!;
		expect(list.onDelete).toBeUndefined();
		expect(list.addItem).toBeUndefined();
	});
});
