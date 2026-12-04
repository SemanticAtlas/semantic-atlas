import esbuild from 'esbuild';
import process from 'process';
import { builtinModules, createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { packWasm } from './scripts/pack-wasm.mjs';

// The release main.js must be byte-for-byte reproducible: the community directory
// rebuilds it from source and compares. No timestamps, no environment-dependent paths.
const banner = `/*
Semantic Atlas - bundled file, see the source at https://github.com/SemanticAtlas/semantic-atlas-obsidian
*/
`;

const prod = process.argv[2] === 'production';

// The workers (from @semanticatlas/core) are bundled on their own, then inlined in main.js
// as source text and started from a blob URL: Obsidian installs a single main.js.
const WORKERS = { 'embed-worker': '@semanticatlas/core/embed-worker', 'analysis-worker': '@semanticatlas/core/analysis-worker', 'physics-worker': '@semanticatlas/core/physics-worker' };
const embedWorker = {
	name: 'workers',
	setup(build) {
		build.onResolve({ filter: /^virtual:(embed|analysis|physics)-worker$/ }, (args) => ({ path: args.path.slice('virtual:'.length), namespace: 'worker' }));
		build.onLoad({ filter: /.*/, namespace: 'worker' }, async (args) => {
			const result = await esbuild.build({
				entryPoints: [WORKERS[args.path]],
				bundle: true,
				format: 'iife',
				platform: 'browser',
				target: 'es2021',
				minify: prod,
				write: false,
				legalComments: 'eof',
				logLevel: 'warning',
			});
			return { contents: `export default ${JSON.stringify(result.outputFiles[0].text)};`, loader: 'js' };
		});
	},
};

// embed-mt.wasm (kernel threads, computers only) is inlined gzipped, as base64 text, and
// unpacked at run time: it would otherwise add about 1.2 MB to main.js. The packing is pure
// JavaScript without timestamp (scripts/pack-wasm.mjs), so main.js is the same on every machine.
const gzWasm = {
	name: 'gz-wasm',
	setup(build) {
		build.onResolve({ filter: /^virtual:embed-mt-wasm$/ }, () => ({ path: 'embed-mt.wasm', namespace: 'gz-wasm' }));
		build.onLoad({ filter: /.*/, namespace: 'gz-wasm' }, () => {
			const file = createRequire(import.meta.url).resolve('@semanticatlas/engine/embed-mt.wasm');
			const packed = packWasm(readFileSync(file));
			return { contents: `export default ${JSON.stringify(packed)};`, loader: 'js', watchFiles: [file] };
		});
	},
};

const context = await esbuild.context({
	banner: { js: banner },
	entryPoints: ['src/main.ts'],
	bundle: true,
	external: [
		'obsidian',
		'electron',
		'@codemirror/autocomplete',
		'@codemirror/collab',
		'@codemirror/commands',
		'@codemirror/language',
		'@codemirror/lint',
		'@codemirror/search',
		'@codemirror/state',
		'@codemirror/view',
		'@lezer/common',
		'@lezer/highlight',
		'@lezer/lr',
		...builtinModules,
	],
	format: 'cjs',
	target: 'es2021',
	logLevel: 'info',
	sourcemap: prod ? false : 'inline',
	treeShaking: true,
	// The compute engine (WebAssembly) is embedded in main.js: nothing is downloaded.
	loader: { '.wasm': 'binary' },
	plugins: [embedWorker, gzWasm],
	legalComments: prod ? 'eof' : 'inline',
	outfile: 'main.js',
	minify: prod,
});

if (prod) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
}
