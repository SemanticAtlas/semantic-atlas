# Semantic Atlas

Map your Obsidian vault by meaning, not only by links:

- find the notes close to the one you are writing, and link them;
- search the whole vault by meaning;
- see the overall structure: themes, groups, bridges between themes, change over time;
- compare the content with interest axes you declare yourself;
- discover the missing links between notes that are close but never linked;
- compare the structure you built (links, folders, tags) with the one meaning reveals.

Everything is computed on your device. By default, no data leaves it.

> **Status: early development.** Available today:
> - the [link graph](docs/LINK-GRAPH.md), global or local, with notes not created yet as an option;
> - the [semantic index](docs/SEMANTIC-INDEX.md): related notes, search by meaning, random close note;
> - the [landscape](docs/LANDSCAPE.md): map of the themes, clusters you can rename, themes over time, interest axes, structure and the quality of the analysis;
> - the [explorer](docs/EXPLORER.md): 2D and 3D projections, free physics, sub-maps, suggested links and drift.
>
> See the documentation for limitations, [the specification](docs/SPEC.md) and the [changelog](CHANGELOG.md).

![Landscape view in a demonstration vault](docs/screenshots/desktop/landscape.png)

## Installation

Not yet published in the community directory. For a development build, run `npm ci` and `npm run build`, then copy `main.js`, `manifest.json` and `styles.css` into `<vault>/<config folder>/plugins/semantic-atlas/`. Enable the plugin in **Settings → Community plugins**. Once a release is available, the same files can be obtained from its assets.

Run **Set up the semantic index** to choose whether to download or import the model. Indexing is off by default. See the [semantic index guide](docs/SEMANTIC-INDEX.md) for setup and mobile use.

## Declarations

| Capability | Use |
|---|---|
| Network | Model files are downloaded only after confirmation: granite from `github.com` (release `granite-r2-q8_0-v1` of SemanticAtlas/semantic-atlas-models), redirected to `release-assets.githubusercontent.com`; optional Qwen3 (computers only) from `huggingface.co`, redirected to its CDN. The dialog shows the source, size and license; versions are fixed and SHA-256 is checked. You can import the files instead. No notes are sent for model download. An **optional language model**, off by default, sends up to 25 central note titles per cluster, axis names and existing cluster names to your configured endpoint only after you request naming and confirm the displayed information. No note content is sent. |
| File system and storage | Reads notes through Obsidian and saves plugin settings in `data.json`. Models, index and analysis are stored in IndexedDB on this device. Opening an unresolved note in the link graph creates it; **Link** on a suggestion adds a link at the end of a note. Optional index sharing writes JSON files in a visible vault folder (**Semantic Atlas** by default) and removes obsolete index shards there. These files contain note paths, content hashes and vectors, not note text; they are subject to your vault's sync. |
| Clipboard | Writes a list of links only when you choose to copy in Related notes or the explorer's drift. Never reads the clipboard. |
| Other capabilities | WebAssembly and Web Workers bundled in `main.js`, IndexedDB, Canvas 2D and WebGL 2 for the 3D view. The optional language model can use a key stored in Obsidian's secret storage. |

## Credits

Bundled in `main.js`:

- [@semanticatlas/core](https://github.com/SemanticAtlas/semantic-atlas-core) and [@semanticatlas/engine](https://github.com/SemanticAtlas/semantic-atlas-engine) (MIT, same author). The engine's embedding module uses [Candle](https://github.com/huggingface/candle) (MIT or Apache-2.0).
- [@huggingface/tokenizers](https://github.com/huggingface/tokenizers.js) (Apache-2.0).
- [MiniSearch](https://github.com/lucaong/minisearch) (MIT).

Downloaded on request: [granite-embedding-97m-multilingual-r2](https://huggingface.co/ibm-granite/granite-embedding-97m-multilingual-r2), Copyright IBM Corp., Apache-2.0. It is converted to GGUF Q8_0 by Semantic Atlas; see the release's NOTICE. Optional, downloaded on request on computers: [Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B), Qwen, Apache-2.0, official GGUF Q8_0 file, not modified nor republished.

## Privacy

No telemetry, no account, no ads, no paid features.

## Development

Requires Node.js 22.12 or later and [just](https://github.com/casey/just).

```sh
just install   # npm ci
just check     # lint, types, tests, build, size budget, reproducibility, llms.txt
just dev       # rebuild on change
```

Documentation for tools and language models: [`llms.txt`](llms.txt), [`llms-full.txt`](llms-full.txt).

## License

[MIT](LICENSE) © Sébastien Celles. Part of the [Semantic Atlas](https://github.com/SemanticAtlas) project.
