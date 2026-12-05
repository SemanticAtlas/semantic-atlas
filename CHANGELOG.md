# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- The README links to the plugin's thread on the Obsidian forum.

## [0.3.2] - 2026-12-05

### Fixed

- Map and explorer: the connections of the selected note (lines and similarity percentages) could stay drawn at an earlier position and scale, away from the note, after the zoom or fit buttons or another animated camera move. The layer now follows the camera until it stops.

## [0.3.1] - 2026-12-05

Documentation only: the same plugin as 0.3.0, with the README of the community directory page up to date.

### Changed

- Semantic Atlas is in the [Obsidian community directory](https://community.obsidian.md/plugins/semantic-atlas): the README explains how to install it from Obsidian; BRAT remains for previews.
- The README links to the specification and the changelog by absolute URLs, which the directory page renders correctly.

## [0.3.0] - 2026-12-05

### Changed

- **Requires Obsidian 1.13.4 or later** (0.2.6 remains the last version for 1.11.4 to 1.13.3). The settings are declared with Obsidian's settings API (`getSettingDefinitions`) instead of being drawn by hand: Obsidian's settings search now finds them, and conditional rows (language model, date property, Clipstral) are shown or hidden in place.
- The interest axes are an Obsidian settings list, with its own add and delete buttons.

### Fixed

- The description of the snapshot folder said JSON files; it holds a `manifest.json`, safetensors files and the shared analysis.

## [0.2.6] - 2026-12-05

### Changed

- Orbit Gizmo 0.1.0 comes from its distribution tag, which holds the built package: installing the development dependencies no longer builds it, and the directory's source scan can resolve its types.
- The indexing progress is built with Obsidian's element helpers.

## [0.2.5] - 2026-12-05

### Fixed

- Landscape, **Over time**: on a phone, the group column of the table took the width of the longest group name, leaving little room for the periods. Long names now wrap beside their colour (at most about 28 % of the screen width, 16em on a computer).

## [0.2.4] - 2026-12-05

### Changed

- Landscape, **Over time**: the chart and the table reach the current period, marked **Today** and highlighted, and open on it at the right edge instead of on the oldest periods. The chart's vertical axis (with grid lines) and the table's group column stay visible while the periods scroll.

## [0.2.3] - 2026-12-05

### Fixed

- On a phone or tablet reading a shared index, the landscape and the map stayed on “Analysis of the vault in progress” with 0 notes for minutes: the languages of the notes, detected in the background after start-up, changed the index once per note, and each change restarted the analysis. They now change it once, at the end, so the analysis shared by the computer is shown at once.

## [0.2.2] - 2026-12-05

### Added

- Shared analysis: with index sharing on, the computer also shares its landscape analysis (`analysis.safetensors`, at most every ten minutes). A phone or tablet reading the snapshot uses it when it matches the notes it has read, instead of computing the analysis again (close to a minute on a large vault); otherwise it computes it once and keeps it for the next starts.
- Two-finger pinch to zoom and move in the map (2D and 3D), the explorer and the link graphs, from Semantic Atlas core 0.25.0.

### Changed

- A phone or tablet no longer reads the shared snapshot again when the sync touches its files without changing its manifest.
- The pinch of the local link graph now comes from the core library, the same in every view.

## [0.2.1] - 2026-12-05

### Added

- During a long first indexing with sharing on, the notes indexed so far are written to the shared snapshot every ten minutes (marked partial), so phones and tablets can use them before the end; a phone says when the snapshot it uses is partial.
- The sharing settings describe the snapshot found in the vault (format, notes, model, date) and warn when it may mislead the other devices: sharing off on this computer, another model, the earlier format, or a partial snapshot.

### Changed

- The indexing progress says that notes are saved as they go (“up to date or saved”), and that the current batch of four is saved when it ends, instead of “awaiting save”.

## [0.2.0] - 2026-12-05

First release for the Obsidian community directory.

### Changed

- README declarations aligned with the Obsidian developer policies: no telemetry, ads or account; nothing installed or updated (model files are data, downloaded only on confirmation and checked by SHA-256); nothing read or written outside the vault and Obsidian's storage; bundled WebAssembly built reproducibly from its Rust sources; the shared index snapshot in safetensors files.
- Checked in Obsidian 1.11.4, the declared minimum, and on Android (local indexing, model download, data clearing, shared snapshot).

## [0.1.3] - 2026-12-05

Preview, a GitHub pre-release for testers (install with BRAT). Update every device: phones and tablets need it to read the new snapshot format.

### Changed

- Index snapshot for phones and tablets, format 2: up to 256 standard [safetensors](https://github.com/huggingface/safetensors) files (int8 vectors, a float32 scale per note, note paths and hashes as metadata), a note always in the same file, listed by a JSON manifest with each file's SHA-256. When a note changes, only its file is written again (about 40 KB for 13,500 notes instead of the whole snapshot), the snapshot is about a quarter smaller, a sync in progress is detected exactly, and other tools read it (Python, numpy; see the semantic index guide). Format 1 snapshots are still read; phones and tablets need this version to read format 2.

## [0.1.2] - 2026-12-05

Preview, a GitHub pre-release for testers (install with BRAT).

### Fixed

- A phone or tablet now reads the index snapshot shared by a computer when its files arrive after Obsidian has started (sync or copy): it is read again a few seconds after its files change, instead of only at start-up. **Set up the semantic index** on a phone says whether the snapshot is in use, why it could not be read yet, or how to get one, instead of only that the index is off.

## [0.1.1] - 2026-12-05

Preview, a GitHub pre-release for testers (install with BRAT).

### Added

- Node size in the link graph, global or local: a slider from ×0.25 to ×4 in the graph options, kept by each graph view, applied while dragging without moving the notes.

### Changed

- @semanticatlas/core 0.24.0 (node scale of the link graph). Passages shown under related notes and search results now cover the paragraphs their words come from rather than their whole heading section, once notes are indexed again.

## [0.1.0] - 2026-12-04

First preview, a GitHub pre-release for testers (install with BRAT). Not yet in the community directory.

### Fixed

- `main.js` is the same on every machine: the embedded multithreaded module is now gzipped by fflate (pure JavaScript, pinned, no timestamp) instead of Node's zlib, whose output differed between Node 24 releases (a build with Node 24.7.0 and one with 24.22.3 gave different files).

### Changed

- Keep semantic groups and their clickable note counts visible in Structure even when interest axes are missing or unavailable.

- Give the local link graph more room by collapsing its options, legend and accessible link table by default.

- Defer automatic landscape analysis during active indexing to reduce competition for CPU; manual analysis remains available.
- Preserve local indexes separately by model and passage configuration, and apply synchronized configuration changes without mixing batches.
- Clarify that indexing throughput is an average and show notes processed within the current, not-yet-saved batch.
- Keep the mobile map height stable when a selected note opens its details.
- Move the 3D navigation widget choice to the map toolbar and add a per-view off option.
- Combine the landscape map and explorer in Landscape → Map, with 2D/3D, shared title filtering, axis colours, projections, physics and explorer controls. Existing explorer commands open the unified map.
- Refresh desktop screenshots of the graph, landscape, question and statistics views using a synthetic vault.
- Question the indexed vault without manually choosing notes: relevant sources are selected automatically and shown before generation, with manual selection still available.
- Keep the current note selected when navigating between the editor and Semantic Atlas graphs; double-click an already open note in a local graph to find it in the corresponding global view.
- Indexing progress now includes already up-to-date notes when resuming an interrupted vault.
- The 3D ground is opaque and extends to the horizon; notes and stars behind it are hidden.
- Use core 0.21.0 to enable 3D environment and display controls and note hover previews in the explorer.
- Clarify optional HyDE network disclosure and current multilingual evaluation limits.

### Added

- Filter related notes by included or excluded paths and frontmatter properties before ranking.

- Open the interest-axis settings directly from the empty Structure and Axes views and refresh the landscape after axis changes.

- Ask about the active note from its header or context menu, optionally search the web, and review proposed note changes.

- Expose a versioned in-process read API for the separately maintained desktop MCP companion, supporting scoped local access and reviewed edits.

- Show an indicative remaining indexing time based on recent batches, updated while a batch is running.

- Focus the map on a selected note with animated zoom, highlight existing connections, and show optional weak semantic connections with cosine similarity percentages in 2D and 3D.
- Explore a cluster-by-interest-axis heatmap in Landscape structure, with linked cluster counts, closest-axis counts and mean similarity details.
- Add a filtered timeline chart and numeric gauges for landscape quality, group centrality and relevance.
- Keep and display a local history of indexing runs, including processed notes, failures, active time and throughput.
- A dedicated question view with a visible ribbon shortcut and local source selection before the model request.
- Optional web search snippets and reviewed, per-note edits following a source-backed answer; Anthropic API and authenticated Ollama endpoints are supported.
- Explore the notes behind timeline groups, periods and individual counts, with group terms and period breakdowns.
- Click a suggested link in the 2D explorer, or use its suggestion card, to add it to a chosen note property.
- Map and timeline colouring by cluster, nearest interest axis or relevance centile, plus a shared title filter and an inclusive date range for the timeline.
- Experimental desktop Clipstral text indexing via the optional desktop companion and an explicitly configured local core runtime, with per-device paths and consent.
- A read-only vault statistics view for note content, metadata and distributions, plus indexing throughput in the progress display.
- Discovery: random notes, a daily selection by modification date, semantic bridges and review of near-duplicate candidates.
- An adventurous semantic walk in the explorer and optional source-backed answers from selected search results, with an exact-prompt preview.
- Test the configured language model with a short JSON chat request that contains no vault content.
- Live indexing activity and progress in the status bar, ribbon, settings and semantic views, including on mobile.
- Automatic, Economy, Balanced, Performance and Custom resource presets for indexing threads and shadows in new 3D views; existing manual threads and saved views are preserved.
- 3D notes cast shadows on the ground and other notes, with an option to disable shadows in the display controls.
- Choose the cube, axes or sphere navigation widget directly in each 3D explorer; the choice is saved with the view.
- An option to disable French/English vector centring for other languages without re-embedding notes; shared snapshots use the same setting.
- A setting to show or hide the 3D navigation widget; its cube has muted pastel faces.
- Graph and map keyboard navigation: J selects the previous note and K the next by default; both keys are configurable.
- Link graph: filter by note name or path and hide notes without visible explicit links.
- Link graph: optionally show and open attachments alongside notes.
- Link graph: optional custom colour groups matching names or paths; semantic colours remain the default.
- Link graph: filter and colour groups by `tag:`, including nested and front-matter tags.
- Semantic search: select results and copy their links as a Markdown list.
- Explorer: zoom and expand controls in 2D and 3D, with camera following during 3D drift.
- Explorer: interactive 3D orientation cube with drag-to-orbit, clickable faces, edges and corners, rotation arrows, a compass for graph axes, home view and keyboard navigation.
- Explorer: use the independent Orbit Gizmo package for 3D navigation.
- Ribbon: a single menu for all views by default, with optional direct icons.
- Explorer: keep the original map open when opening a note, with a return action from its editor.
- Explorer: open an independent local semantic graph around an indexed note and its closest neighbours.
- Landscape timeline: choose file creation, file modification or any named date property in the view.
- Semantic search: choose note or passage results, increase the result limit and copy selected sources with excerpts.
- Related notes: expand a note's Markdown content or find related notes from an editor selection.
- Editor: choose and insert an unlinked related-note link at the cursor.
- Explorer: collect selected notes and export them as a Canvas or a source-backed synthesis outline.
- Bases: rank filtered notes by semantic proximity to a chosen reference note.
- Search: optional, explicitly confirmed HyDE query expansion using the configured language model and local embeddings.
- Explorer: an icon in the Obsidian ribbon opens the semantic map.
- Persistent semantic-search sidebar with expandable passage previews, draggable results, query history and a command to search selected text; the quick-search command remains available.
- Related notes: pin or hide individual results per source note, restore hidden results, and retain those choices in the plugin settings across note and folder renames.
- Link graph: configurable note colours and sizes, with a legend and accessible values; cluster colour and link-based size are the defaults. Unanalysed notes keep the theme colour when coloured by cluster. Link, embed and property layers can be shown or hidden independently. Optional semantic-neighbour and suggested-link overlays have configurable limits, accessible table columns and a shortcut to review suggestions in the explorer. Centre, repulsion, link strength and link length can be adjusted or reset to their defaults. Choices are saved with the view. Uses @semanticatlas/core 0.19.0.
- Link graph and explorer: on mobile, the view scrolls to the complete graph instead of clipping it behind the controls. Avoid restarting the link graph when restoring an unchanged view state, so its initial camera can follow the layout.
- Link graph: expand it over the Obsidian window, zoom with buttons or a two-finger pinch, and show all notes with one button.
- Weekly Dependabot updates for npm dependencies and GitHub Actions.

- Phase 0 specification (`docs/SPEC.md`): differences with the current Obsidian documentation, library choices, decisions, budgets, evaluation plan and risks.
- Project skeleton: reproducible esbuild build, official Obsidian ESLint rules, Vitest and fast-check tests, CI (lint, types, tests, build, size budget, reproducibility, llms.txt), release workflow with build provenance attestation, justfile.
- Versioned settings with migrations; settings saved by a newer release are used but never overwritten; reload on external change (sync).
- Debug mode setting: the console stays silent except for errors unless it is enabled.
- English and French interface, chosen from Obsidian's language.
- Semantic index (see `docs/SEMANTIC-INDEX.md`):
  - the embedding model is downloaded only after the user agreed (dialog with source, size and license; ranges; SHA-256 checked), or imported from files;
  - indexing runs in a background worker, incrementally by content hash, active note first, and can be paused;
  - vectors are kept in IndexedDB on the device;
  - commands: "Open related notes" (sidebar view with passages, drag to insert a link, hide already linked notes, copy as links, pause), "Search by meaning" (hybrid BM25 + vectors with rank fusion), "Open a random close note", "Pause indexing" / "Resume indexing", "Clear all data of the plugin";
  - index settings (version 2, migrated): title weight, passage length, excluded folders and tags, code blocks, mobile;
  - status bar progress;
  - tested in Obsidian 1.15.1 with 516 notes.
- Embedding on several processor cores on computers (setting "Indexing threads", automatic by default: half the cores, at most 4), with the same vectors: Qwen3 3 times faster with 3 threads in Obsidian (516 notes in about 29 minutes instead of 86), granite 3 minutes instead of 4. Uses @semanticatlas/engine 0.8.0 (embed-mt.wasm, embedded gzipped: main.js 2.45 MB) and @semanticatlas/core 0.17.0; falls back to one thread when threads cannot start.
- Choice of the embedding model (setting "Embedding model", decision D14): granite stays the default; Qwen3-Embedding-0.6B is offered on computers as a higher-quality, slow option (topic purity 0.731 against 0.705, search across languages 0.912 against 0.854; about 50 minutes for 500 notes, 650.6 MB from Hugging Face at a fixed commit, SHA-256 checked). Changing the model indexes the vault again after the download dialog, which shows the Hugging Face source and the cost. Uses @semanticatlas/core 0.16.0 and @semanticatlas/engine 0.7.0.
- Per-language centring of the note vectors (decision D14): neighbours, search, landscape and explorer follow topics across French and English rather than the language (topic purity of the 10 closest notes 0.663 → 0.687 on the test vault); nothing is indexed again. Uses @semanticatlas/core 0.15.0.
- Explorer in 3D (view "Space (3D)"): t-SNE, UMAP and PaCMAP in three dimensions drawn with WebGL 2, orbit, pan, zoom and keyboard flight, cluster names facing the camera and fading with distance, card, drift and sub-maps, and the free physics in 3D; a message when WebGL 2 is missing. Link graph: disconnected groups no longer leave empty space. Uses @semanticatlas/core 0.12.0 and @semanticatlas/engine 0.6.0.
- Phones and tablets: a computer can share a snapshot of the index (note vectors in 8-bit precision, JSON shards of at most 4 MB in a visible folder of the vault, off by default); a device without the model reads it read-only (related notes, landscape, explorer, search by words widened by meaning). Explorer on mobile: no halo by default, fewer links drawn.
- Optional language model, off by default (OpenAI-compatible endpoint or Ollama; API key in Obsidian's secret storage): command "Name the clusters with the language model" shows what is sent (titles only) and where, then the proposed names and descriptions, applied only when kept ticked. Uses @semanticatlas/core 0.10.0.
- Structure tab in the landscape: agreement of clusters, link communities, folders and main tags (AMI, ARI), links against degree-preserving random graphs, clusters without links, scattered folders, notes far from their folder. Uses @semanticatlas/core 0.9.0.
- Free physics in the explorer: live force simulation in a background worker (stops at rest and when hidden; stable state only with reduced motion), starting from and anchored to a projection, with link and meaning springs, cluster cohesion, anchoring, collision, halos and a forces panel (reheat, freeze, reset); drag notes, Shift or long press to pin; click highlights neighbours; cluster names highlight, centre and open their sub-map. Uses @semanticatlas/core 0.8.0 and @semanticatlas/engine 0.5.0.
- Explorer view (commands "Open the explorer" and "Open in the explorer, centred on this note", see `docs/EXPLORER.md`): notes placed by meaning with t-SNE (default), UMAP or PaCMAP, warm-started and aligned on the previous map, with the measured quality of the map (trustworthiness, continuity, neighbours kept) and a reading warning, colour by cluster, folder, main tag, role, bridge, isolation, precursor, recent activity, date, relevance or page rank (missing values in grey), size by links, page rank, centrality or recent activity, links by kind, interactive legend, card of the selected note, drift through the closest notes (0.1 to 10 s per step, path copied as links), sub-maps of a cluster, folder, main tag, the notes shown or a drift path (20 to 2,000 notes, own clusters and suggestions, trail of levels). Suggested links with their reasons (similarity, shared words, common neighbours, shared tags, closest passages) and three actions (link, not related, ignore), remembered in the settings; the score is checked on the vault's own links and combined with shared neighbours and tags only when that wins. Uses @semanticatlas/core 0.7.0 and @semanticatlas/engine 0.4.0.
- Landscape view (command "Open the landscape", see `docs/LANDSCAPE.md`): map of the notes by cluster, cluster cards with renaming (a name given by hand follows the most central notes of its cluster, so it is kept across devices and after clearing the data), notes per cluster over time (year, quarter or month, by modification, creation or a date property), interest axes against clusters, and a "Quality of the analysis" panel (modularity, silhouette, stability, hubness, near duplicates, most isolated notes, with indicative thresholds). The analysis (Leiden clusters by consensus, names, roles, centralities, layout) runs in a background worker after indexing and keeps identifiers, names and positions from one run to the next; command "Update the analysis". Settings version 3 (migrated): cluster size, date source and property, interest axes, names given by hand. Tested in Obsidian 1.15.1 with 516 notes (analysis in under a second).
- Link graph view (commands "Open link graph" and "Open local link graph"): explicit links, embeds and front-matter links from the metadata cache. It is laid out by the Semantic Atlas engine (WebAssembly, embedded) and offers a local graph by depth, optional ghost notes for links to notes not created yet, an accessible table of links, keyboard navigation and theme colours. The view state is saved. See `docs/LINK-GRAPH.md`. Tested in Obsidian 1.15.1 (desktop, light and dark themes, plugin reload).

[Unreleased]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.3.2...HEAD
[0.3.2]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.3.1...0.3.2
[0.3.1]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.3.0...0.3.1
[0.3.0]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.6...0.3.0
[0.2.6]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.5...0.2.6
[0.2.5]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.4...0.2.5
[0.2.4]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.3...0.2.4
[0.2.3]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.2...0.2.3
[0.2.2]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.1...0.2.2
[0.2.1]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.2.0...0.2.1
[0.2.0]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.1.3...0.2.0
[0.1.3]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.1.2...0.1.3
[0.1.2]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.1.1...0.1.2
[0.1.1]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/compare/0.1.0...0.1.1
[0.1.0]: https://github.com/SemanticAtlas/semantic-atlas-obsidian/releases/tag/0.1.0
