import type { ModelSpec } from '@semanticatlas/core';

/** Clipstral runs only through the separately installed desktop host, not the WASM engine. */
export type IndexModelSpec = Omit<ModelSpec, 'modelType'> & { modelType: ModelSpec['modelType'] | 'mistral_contrastive' };

export const CLIPSTRAL_ID = 'clipstral-1b-bfdaf7bd';
export const CLIPSTRAL_SPEC: IndexModelSpec = {
	id: CLIPSTRAL_ID,
	release: 'mistralai/Mistral-Multimodal-Embed-1B@bfdaf7bd',
	name: 'Mistral Multimodal Embed 1B (Clipstral)',
	license: 'Apache-2.0',
	licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
	sourceUrl: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B',
	modelType: 'mistral_contrastive',
	dims: 1024,
	maxTokens: 512,
	pooling: 'last',
	desktopOnly: true,
	prefix: { query: '', passage: '' },
	totalBytes: 2500369987,
	assets: {
		weights: {
			name: 'model.safetensors',
			url: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/resolve/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff/model.safetensors',
			size: 2483290508,
			sha256: 'e1ce98fbbe92b6110f5ce54a6e3dcc80d045f0b85409c63fae2358eb36e00641',
		},
		tokenizer: {
			name: 'tokenizer.json',
			url: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/resolve/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff/tokenizer.json',
			size: 17078379,
			sha256: '4cf03ba7a9f5527b5fb6f948b14d683a17a12e152ff9c7195aef3964b2e98471',
		},
		config: {
			name: 'config.json',
			url: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/resolve/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff/config.json',
			size: 1100,
			sha256: 'f8306d1cbdb96398bb60968cc9077f50b6b398c1a3d8c4812493248249b6fe65',
		},
	},
};
