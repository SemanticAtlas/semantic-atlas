/**
 * Versioned settings schema and migrations.
 *
 * Every saved object carries a `version`. Older versions are migrated step by step;
 * a version newer than this build is never overwritten (`readOnly`), so that a
 * downgrade does not destroy settings written by a later release.
 */

import { DEFAULT_MODEL, MODELS } from '@semanticatlas/core';
import { readRelatedPreferences, type RelatedPreference } from '../indexing/related-preferences';
import { DEFAULT_GRAPH_KEYS, readGraphKeys, type GraphKeys } from '../views/graph-keyboard';
import { readPerformancePreset, type PerformancePreset } from './performance';
import { CLIPSTRAL_ID } from '../indexing/clipstral-model';

export const SETTINGS_VERSION = 12;

export const RIBBON_ACTIONS = ['menu', 'research', 'explorer', 'localExplorer', 'graph', 'localGraph', 'landscape', 'search', 'related'] as const;
export type RibbonAction = (typeof RIBBON_ACTIONS)[number];
export type RibbonSettings = Record<RibbonAction, boolean>;
export const DEFAULT_RIBBON_SETTINGS: Readonly<RibbonSettings> = Object.freeze({
	menu: true, research: true, explorer: false, localExplorer: false, graph: false, localGraph: false, landscape: false, search: false, related: false,
});

export interface IndexSettings {
	/** Index the vault (on desktop). Off until the user turns it on and the model is present. */
	enabled: boolean;
	/** Index on phones and tablets too (off by default: memory and battery). */
	onMobile: boolean;
	/** Centre vectors using the French/English language heuristic. */
	centring: boolean;
	/** Weight of the title in a note's vector, 0 to 1. */
	titleWeight: number;
	/** Largest passage, in model tokens (64 to 512). */
	maxChunkTokens: number;
	/** Tokens repeated between consecutive passages. */
	overlapTokens: number;
	/** Notes shorter than this (in tokens) are indexed by their title only. */
	minTokens: number;
	/** Folders left out (paths, without trailing slash). */
	excludeFolders: string[];
	/** Notes with one of these tags are left out (without '#'). */
	excludeTags: string[];
	/** Keep code blocks in the passages (left out by default). */
	includeCode: boolean;
	/** Front-matter property holding a note's date, if any. */
	dateProperty: string;
	/** Embedding threads on computers (1 to 16), 0 for automatic (half the cores, at most 4). */
	threads: number;
	/** Resource preset; custom keeps the manual thread count. */
	performance: PerformancePreset;
	/** Embedding model (see the core's MODELS); a desktop-only model falls back to the default on phones. */
	model: string;
	/** Write a snapshot of the index into the vault, for phones and tablets (off by default). */
	share: boolean;
	/** Folder of the snapshot, visible in the vault. */
	shareFolder: string;
}

export interface Axis {
	name: string;
	/** Free text describing the interest; embedded by the same model as the notes. */
	description: string;
}

/** A cluster name given by hand, with the notes that identify its cluster. */
export interface ManualName {
	name: string;
	/** One sentence describing the cluster (from a language model, accepted by the user). */
	summary?: string;
	/** Most central notes of the cluster when it was last analysed (paths). */
	anchors: string[];
}

export type Verdict = 'linked' | 'unrelated' | 'ignored';

/** What the user decided about a suggested link (a < b). */
export interface Judgement {
	a: string;
	b: string;
	verdict: Verdict;
}

export type DateSource = 'property' | 'created' | 'modified';

export interface AnalysisSettings {
	/** Leiden resolution: larger values give smaller clusters (0.2 to 5). */
	resolution: number;
	/** Interest axes declared by the user. */
	axes: Axis[];
	/** Names given by hand; a name follows the cluster holding most of its anchors. */
	names: ManualName[];
	/** Date of a note for the time views. */
	dateSource: DateSource;
	/** Suggested links the user linked, declared unrelated or ignored: never suggested again. */
	judged: Judgement[];
}

export type LlmProvider = 'off' | 'openai' | 'anthropic' | 'ollama';

/** Optional language model, off by default. */
export interface LlmSettings {
	provider: LlmProvider;
	/** Base address, e.g. https://api.openai.com/v1 or http://localhost:11434. */
	baseUrl: string;
	model: string;
	/** Id of the API key in Obsidian's secret storage (the key itself is never in data.json). */
	secretId: string;
}

export const DEFAULT_LLM_SETTINGS: Readonly<LlmSettings> = Object.freeze({ provider: 'off', baseUrl: '', model: '', secretId: '' });

export interface SemanticAtlasSettings {
	version: typeof SETTINGS_VERSION;
	/** Show debug and warning messages in the developer console. */
	debug: boolean;
	show3dWidget: boolean;
	index: IndexSettings;
	analysis: AnalysisSettings;
	llm: LlmSettings;
	webSearchSecretId: string;
	relatedPreferences: RelatedPreference[];
	graphKeys: GraphKeys;
	ribbon: RibbonSettings;
}

export const DEFAULT_INDEX_SETTINGS: Readonly<IndexSettings> = Object.freeze({
	enabled: false,
	onMobile: false,
	centring: true,
	titleWeight: 0.2,
	maxChunkTokens: 256,
	overlapTokens: 32,
	minTokens: 8,
	excludeFolders: [],
	excludeTags: [],
	includeCode: false,
	dateProperty: '',
	threads: 0,
	performance: 'auto',
	model: DEFAULT_MODEL,
	share: false,
	shareFolder: 'Semantic Atlas',
});

export const DEFAULT_ANALYSIS_SETTINGS: Readonly<AnalysisSettings> = Object.freeze({
	resolution: 1,
	axes: [],
	names: [],
	dateSource: 'modified',
	judged: [],
});

export const DEFAULT_SETTINGS: Readonly<SemanticAtlasSettings> = Object.freeze({
	version: SETTINGS_VERSION,
	debug: false,
	show3dWidget: true,
	index: DEFAULT_INDEX_SETTINGS,
	analysis: DEFAULT_ANALYSIS_SETTINGS,
	llm: DEFAULT_LLM_SETTINGS,
	webSearchSecretId: '',
	relatedPreferences: [],
	graphKeys: DEFAULT_GRAPH_KEYS,
	ribbon: DEFAULT_RIBBON_SETTINGS,
});

export interface MigrationResult {
	settings: SemanticAtlasSettings;
	/** True when the stored data differs from `settings` and should be saved. */
	changed: boolean;
	/** True when the data comes from a newer version: use it, never save over it. */
	readOnly: boolean;
}

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const readVersion = (raw: Raw): number => {
	const v = raw.version;
	return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0;
};

/** Migrations from version `n` to `n + 1`, indexed by `n`. */
const MIGRATIONS: ReadonlyArray<(raw: Raw) => Raw> = [
	// 0 -> 1: unversioned data, fields kept as they are.
	(raw) => ({ ...raw, version: 1 }),
	// 1 -> 2: semantic index settings, with their defaults.
	(raw) => ({ ...raw, version: 2, index: { ...DEFAULT_INDEX_SETTINGS } }),
	// 2 -> 3: analysis settings (resolution, axes, manual names, date source).
	(raw) => ({ ...raw, version: 3, analysis: { ...DEFAULT_ANALYSIS_SETTINGS } }),
	// 3 -> 4: preferences for individual related notes.
	(raw) => ({ ...raw, version: 4, relatedPreferences: [] }),
	// 4 -> 5: graph navigation keys.
	(raw) => ({ ...raw, version: 5, graphKeys: { ...DEFAULT_GRAPH_KEYS } }),
	// 5 -> 6: one ribbon menu by default; direct view icons are optional.
	(raw) => ({ ...raw, version: 6, ribbon: { ...DEFAULT_RIBBON_SETTINGS } }),
	// 6 -> 7: an optional shortcut for the local semantic graph.
	(raw) => ({ ...raw, version: 7 }),
	// 7 -> 8: the 3D navigation widget remains visible by default.
	(raw) => ({ ...raw, version: 8 }),
	// 8 -> 9: keep the existing centring unless the user opts out.
	(raw) => ({ ...raw, version: 9 }),
	// 9 -> 10: retain an explicit thread count instead of replacing it with a preset.
	(raw) => {
		const index = isRecord(raw.index) ? raw.index : {};
		return { ...raw, version: 10, index: { ...index, performance: index.performance ?? (typeof index.threads === 'number' && index.threads > 0 ? 'custom' : 'auto') } };
	},
	// 10 -> 11: keep older devices from overwriting the search secret reference and provider choice.
	(raw) => ({ ...raw, version: 11 }),
	// 11 -> 12: make the question view discoverable while retaining the other ribbon choices.
	(raw) => ({ ...raw, version: 12 }),
];

const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const num = (v: unknown, d: number, min: number, max: number, integer = true): number =>
	typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, integer ? Math.round(v) : v)) : d;
const strings = (v: unknown, d: readonly string[]): string[] =>
	Array.isArray(v) && v.every((x) => typeof x === 'string') ? [...(v)] : [...d];
const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);

const normalizeIndex = (raw: unknown): IndexSettings => {
	const r = isRecord(raw) ? raw : {};
	const d = DEFAULT_INDEX_SETTINGS;
	return {
		enabled: bool(r.enabled, d.enabled),
		onMobile: bool(r.onMobile, d.onMobile),
		centring: bool(r.centring, d.centring),
		titleWeight: num(r.titleWeight, d.titleWeight, 0, 1, false),
		maxChunkTokens: num(r.maxChunkTokens, d.maxChunkTokens, 64, 512),
		overlapTokens: num(r.overlapTokens, d.overlapTokens, 0, 128),
		minTokens: num(r.minTokens, d.minTokens, 0, 256),
		excludeFolders: strings(r.excludeFolders, d.excludeFolders),
		excludeTags: strings(r.excludeTags, d.excludeTags),
		includeCode: bool(r.includeCode, d.includeCode),
		dateProperty: str(r.dateProperty, d.dateProperty),
		threads: num(r.threads, d.threads, 0, 16),
		performance: readPerformancePreset(r.performance),
		model: typeof r.model === 'string' && (r.model in MODELS || r.model === CLIPSTRAL_ID) ? r.model : d.model,
		share: bool(r.share, d.share),
		shareFolder: str(r.shareFolder, d.shareFolder).replace(/^\/+|\/+$/g, '') || d.shareFolder,
	};
};

const DATE_SOURCES: readonly DateSource[] = ['property', 'created', 'modified'];
const VERDICTS: readonly Verdict[] = ['linked', 'unrelated', 'ignored'];

const normalizeAnalysis = (raw: unknown): AnalysisSettings => {
	const r = isRecord(raw) ? raw : {};
	const d = DEFAULT_ANALYSIS_SETTINGS;
	const axes = Array.isArray(r.axes)
		? r.axes.filter((a): a is Axis => isRecord(a) && typeof a.name === 'string' && typeof a.description === 'string').map((a) => ({ name: a.name, description: a.description }))
		: [];
	const names = Array.isArray(r.names)
		? r.names
				.filter((n): n is { name: string; anchors: unknown[] } => isRecord(n) && typeof n.name === 'string' && n.name !== '' && Array.isArray(n.anchors))
				.map((n) => {
					const out: ManualName = { name: n.name, anchors: n.anchors.filter((a): a is string => typeof a === 'string') };
					const summary = (n as { summary?: unknown }).summary;
					if (typeof summary === 'string' && summary !== '') out.summary = summary.slice(0, 300);
					return out;
				})
				.filter((n) => n.anchors.length > 0)
		: [];
	return {
		resolution: num(r.resolution, d.resolution, 0.2, 5, false),
		axes,
		names,
		dateSource: DATE_SOURCES.includes(r.dateSource as DateSource) ? (r.dateSource as DateSource) : d.dateSource,
		judged: Array.isArray(r.judged)
			? r.judged
					.filter((j): j is Judgement => isRecord(j) && typeof j.a === 'string' && typeof j.b === 'string' && VERDICTS.includes(j.verdict as Verdict))
					.map((j) => (j.a <= j.b ? { a: j.a, b: j.b, verdict: j.verdict } : { a: j.b, b: j.a, verdict: j.verdict }))
			: [],
	};
};

const normalize = (raw: Raw): SemanticAtlasSettings => ({
	version: SETTINGS_VERSION,
	debug: typeof raw.debug === 'boolean' ? raw.debug : DEFAULT_SETTINGS.debug,
	show3dWidget: bool(raw.show3dWidget, DEFAULT_SETTINGS.show3dWidget),
	index: normalizeIndex(raw.index),
	analysis: normalizeAnalysis(raw.analysis),
	llm: normalizeLlm(raw.llm),
	webSearchSecretId: str(raw.webSearchSecretId, ''),
	relatedPreferences: readRelatedPreferences(raw.relatedPreferences),
	graphKeys: readGraphKeys(raw.graphKeys),
	ribbon: Object.fromEntries(RIBBON_ACTIONS.map((key) => [key, bool(isRecord(raw.ribbon) ? raw.ribbon[key] : undefined, DEFAULT_RIBBON_SETTINGS[key])])) as RibbonSettings,
});

const PROVIDERS: readonly LlmProvider[] = ['off', 'openai', 'anthropic', 'ollama'];

const normalizeLlm = (raw: unknown): LlmSettings => {
	const r = isRecord(raw) ? raw : {};
	return {
		provider: PROVIDERS.includes(r.provider as LlmProvider) ? (r.provider as LlmProvider) : 'off',
		baseUrl: str(r.baseUrl, ''),
		model: str(r.model, ''),
		secretId: str(r.secretId, ''),
	};
};

export function migrateSettings(stored: unknown): MigrationResult {
	if (!isRecord(stored)) {
		return { settings: normalize({}), changed: true, readOnly: false };
	}

	const version = readVersion(stored);
	if (version > SETTINGS_VERSION) {
		return { settings: normalize(stored), changed: false, readOnly: true };
	}

	let raw: Raw = { ...stored };
	for (let v = version; v < SETTINGS_VERSION; v++) {
		const step = MIGRATIONS[v];
		if (!step) throw new Error(`Missing settings migration from version ${v}`);
		raw = step(raw);
	}

	const settings = normalize(raw);
	return { settings, changed: JSON.stringify(stored) !== JSON.stringify(settings), readOnly: false };
}
