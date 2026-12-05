# Semantic Atlas

Map your Obsidian vault by meaning, not only by links:

- explore global and local link graphs, with configurable note colours and sizes;
- discover clusters, their central notes and bridges, compare them with folders and tags, and follow themes over time;
- navigate 2D and 3D semantic maps, with configurable projections, colours, sizes, links and force simulation;
- find related notes, search by meaning, rediscover older notes, review similar pairs and explore semantic paths;
- compare notes and clusters with interest axes you define, and inspect the quality of the analysis.
- inspect vault-wide content and metadata statistics independently of the index.

Notes are processed on your device by default. Optional language-model requests may send the information disclosed before sending to your chosen endpoint.

> **Status: early development.** Available today:
> - the [link graph](docs/LINK-GRAPH.md), global or local, with configurable colours and sizes and notes not created yet;
> - the [semantic index](docs/SEMANTIC-INDEX.md): related notes, search by meaning, random close note;
> - the [landscape](docs/LANDSCAPE.md): a unified 2D/3D map and explorer, clusters you can rename, themes over time, interest axes, structure and analysis quality;
> - the [map controls](docs/EXPLORER.md): projections, free physics, sub-maps, suggested links and drift.
>
> See the documentation for limitations, [the specification](https://github.com/SemanticAtlas/semantic-atlas-obsidian/blob/main/docs/SPEC.md) and the [changelog](https://github.com/SemanticAtlas/semantic-atlas-obsidian/blob/main/CHANGELOG.md).

## Explore the atlas

Review notes related to the current note, with matching passages and links back to their sources.

![Related notes and passages alongside an Obsidian note](docs/screenshots/desktop/related-notes.png)

The link graph shows explicit links, coloured by semantic cluster when an analysis is available. Choose note colours and sizes and visible link layers, add semantic-neighbour and suggested-link overlays, and adjust the layout forces.

![Link graph coloured by semantic cluster in a demonstration vault](docs/screenshots/desktop/link-graph.png)

The explorer maps notes by meaning, with adjustable forces, cluster cohesion and anchoring to a projection.

![Semantic map with cluster colours and force controls](docs/screenshots/desktop/physics.png)

The landscape groups related notes into themes and shows their distribution.

![Landscape of semantic clusters in a demonstration vault](docs/screenshots/desktop/landscape.png)

Explore the same notes in 3D.

![Three-dimensional semantic map coloured by cluster](docs/screenshots/desktop/space-3d.png)

See also [2D projections](docs/screenshots/desktop/explorer.png) and [cluster cards](docs/screenshots/desktop/clusters.png). These screenshots use a synthetic demonstration vault.

On mobile, see the [link graph](docs/screenshots/mobile/graph.png), [explorer](docs/screenshots/mobile/explorer.png) and [landscape](docs/screenshots/mobile/landscape.png) from the same demonstration vault.

For more desktop and mobile captures, see the [Obsidian feature gallery](https://semanticatlas.github.io/obsidian/).

## Installation

Requires **Obsidian 1.13.4** or later, on desktop or mobile (version 0.2.6 was the last for Obsidian 1.11.4 to 1.13.3). The settings appear in Obsidian's settings search.

**From the community directory** (recommended): in Obsidian, open **Settings → Community plugins**, turn on community plugins if asked, select **Browse**, search for **Semantic Atlas**, then **Install** and **Enable**. The [directory page](https://community.obsidian.md/plugins/semantic-atlas) and the link [obsidian://show-plugin?id=semantic-atlas](obsidian://show-plugin?id=semantic-atlas) open it directly. Then run **Set up the semantic index** (see the [semantic index guide](docs/SEMANTIC-INDEX.md)); nothing is downloaded before you confirm.

**Previews for testers**: versions not yet in the directory can be installed with [BRAT](https://github.com/TfTHacker/obsidian42-brat) (run **BRAT: Add a beta plugin for testing** and enter `SemanticAtlas/semantic-atlas-obsidian`), or by hand: download `main.js`, `manifest.json` and `styles.css` from a [release](https://github.com/SemanticAtlas/semantic-atlas-obsidian/releases) into `<vault>/<config folder>/plugins/semantic-atlas/`, then enable the plugin.

The plugin is still in early development: try it on a copy of your vault or a test vault first. Its data stays on the device (index and model in IndexedDB, settings in the plugin folder); **Clear all data of the plugin** removes it. Report problems in the [issues](https://github.com/SemanticAtlas/semantic-atlas-obsidian/issues); questions, ideas and feedback are welcome in the [Obsidian forum thread](https://forum.obsidian.md/t/semantic-atlas-for-obsidian-explore-your-vault-by-meaning-semantic-search-maps-graphs-local-first/122574).

For a development build, run `npm ci` and `npm run build`, then copy the same three files into the plugin folder.

Run **Set up the semantic index** to choose whether to download or import the model. Indexing is off by default. See the [semantic index guide](docs/SEMANTIC-INDEX.md) for setup and mobile use.

## Declarations

| Capability | Use |
|---|---|
| Network | Model files are downloaded only after confirmation: granite from `github.com` (release `granite-r2-q8_0-v1` of SemanticAtlas/semantic-atlas-models), redirected to `release-assets.githubusercontent.com`; optional Qwen3 (computers only) from `huggingface.co`, redirected to its CDN. The dialog shows the source, size and license; versions are fixed and SHA-256 is checked. You can import the files instead. No notes are sent for model download. An **optional language model**, off by default, sends up to 25 central note titles per cluster, axis names and existing cluster names to your configured endpoint only after you request naming and confirm the displayed information. Experimental HyDE sends the confirmed query, which may contain selected note text, to that endpoint. The settings test sends a short greeting prompt, without vault content, when you press Test. The source-backed answer sends the confirmed question, note paths and selected excerpts; the note-specific question sends the complete displayed note including frontmatter; optional Brave Search receives the question and returns snippets that can be selected for the model. A separate confirmed edit proposal sends the full content of up to five selected notes, the question and the generated answer to the configured model. |
| File system and storage | Lists every file of the vault and reads its Markdown notes through Obsidian (except the excluded folders and tags), to index them, analyse them and link to them; this gives the plugin every file path of the vault, which stays on the device. Saves plugin settings in `data.json`. Models, index and analysis are stored in IndexedDB on this device. Opening an unresolved note in the link graph creates it; **Link** on a suggestion adds a link at the end of a note; reviewed research proposals modify only the individually approved notes. Optional index sharing writes a `manifest.json` and [safetensors](https://github.com/huggingface/safetensors) files in a visible vault folder (**Semantic Atlas** by default), and the computer's landscape analysis in `analysis.safetensors`, and removes the obsolete snapshot files there (earlier JSON shards, emptied buckets). These files contain note paths, content hashes, vectors and analysis results (clusters with their names and keywords, measures, map positions, suggested links), not note text; they are subject to your vault's sync. A phone or tablet keeps the analysis it computed in IndexedDB. Nothing is read or written outside the vault and Obsidian's storage for this device. |
| Clipboard | Writes links or explicitly selected sources and excerpts when you choose to copy them. Never reads the clipboard. |
| Other capabilities | WebAssembly and Web Workers bundled in `main.js`, IndexedDB, Canvas 2D and WebGL 2 for the 3D view. The optional language model can use a key stored in Obsidian's secret storage. |
| Bundled code | The WebAssembly modules are compiled from the Rust sources of [semantic-atlas-engine](https://github.com/SemanticAtlas/semantic-atlas-engine) (MIT) by reproducible builds, at the versions pinned in `package-lock.json`; the multithreaded one is embedded gzipped. `main.js` is minified, not obfuscated, and is the same byte for byte when rebuilt from this repository; each release attests its build provenance. |
| Not done | No telemetry, no ads, no account. The plugin never installs or updates itself, other plugins or code: model files are data (weights and tokenizer), at fixed versions checked by SHA-256, downloaded only when you confirm, or imported by you. |

The experimental Clipstral option requires the separate desktop-only [Semantic Atlas Desktop](https://github.com/SemanticAtlas/semantic-atlas-obsidian-desktop) companion. After explicit consent, it runs user-selected local Node.js and Python executables and a separately installed core runtime. Those trusted local processes receive note text; their paths are stored locally per vault and device. Nothing is downloaded automatically. See the [setup guide](docs/SEMANTIC-INDEX.md#experimental-clipstral-on-desktop).

## Credits

Bundled in `main.js`:

- [@semanticatlas/core](https://github.com/SemanticAtlas/semantic-atlas-core) and [@semanticatlas/engine](https://github.com/SemanticAtlas/semantic-atlas-engine) (MIT, same author). The engine's embedding module uses [Candle](https://github.com/huggingface/candle) (MIT or Apache-2.0).
- [@huggingface/tokenizers](https://github.com/huggingface/tokenizers.js) (Apache-2.0).
- [MiniSearch](https://github.com/lucaong/minisearch) (MIT).

Downloaded on request: [granite-embedding-97m-multilingual-r2](https://huggingface.co/ibm-granite/granite-embedding-97m-multilingual-r2), Copyright IBM Corp., Apache-2.0. It is converted to GGUF Q8_0 by Semantic Atlas; see the release's NOTICE. Optional, downloaded on request on computers: [Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B), Qwen, Apache-2.0, official GGUF Q8_0 file, not modified nor republished.

## Privacy

No telemetry, no account, no ads, no paid features.

## Development

After building, `npm run test:community` exercises the preflight checks and `npm run check:community` checks manifest and version fields, required release files and direct Node/Electron imports in plugin source. CI and release run both. This is not the official directory review and cannot check all policies or dynamically constructed dependencies.

Requires Node.js 22.12 or later and [just](https://github.com/casey/just).

```sh
just install   # npm ci
just check     # lint, types, tests, build, size budget, reproducibility, llms.txt
just dev       # rebuild on change
```

Documentation for tools and language models: [`llms.txt`](llms.txt), [`llms-full.txt`](llms-full.txt).

## License

[MIT](LICENSE) © Sébastien Celles. Part of the [Semantic Atlas](https://github.com/SemanticAtlas) project.


### Optional local MCP companion

A separate desktop-only companion lets MCP clients search authorized notes and propose edits for review. It starts stopped, defaults to read-only access and requires an Obsidian secret. See the [companion setup and security notes](https://github.com/SemanticAtlas/semantic-atlas-obsidian-mcp).
