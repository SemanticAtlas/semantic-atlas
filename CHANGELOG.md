# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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
- Per-language centring of the note vectors (decision D14): neighbours, search, landscape and explorer follow topics across French and English rather than the language (topic purity of the 10 closest notes 0.663 → 0.687 on the test vault); nothing is indexed again. Uses @semanticatlas/core 0.15.0.
- Explorer in 3D (view "Space (3D)"): t-SNE, UMAP and PaCMAP in three dimensions drawn with WebGL 2, orbit, pan, zoom and keyboard flight, cluster names facing the camera and fading with distance, card, drift and sub-maps, and the free physics in 3D; a message when WebGL 2 is missing. Link graph: disconnected groups no longer leave empty space. Uses @semanticatlas/core 0.12.0 and @semanticatlas/engine 0.6.0.
- Phones and tablets: a computer can share a snapshot of the index (note vectors in 8-bit precision, JSON shards of at most 4 MB in a visible folder of the vault, off by default); a device without the model reads it read-only (related notes, landscape, explorer, search by words widened by meaning). Explorer on mobile: no halo by default, fewer links drawn.
- Optional language model, off by default (OpenAI-compatible endpoint or Ollama; API key in Obsidian's secret storage): command "Name the clusters with the language model" shows what is sent (titles only) and where, then the proposed names and descriptions, applied only when kept ticked. Uses @semanticatlas/core 0.10.0.
- Structure tab in the landscape: agreement of clusters, link communities, folders and main tags (AMI, ARI), links against degree-preserving random graphs, clusters without links, scattered folders, notes far from their folder. Uses @semanticatlas/core 0.9.0.
- Free physics in the explorer: live force simulation in a background worker (stops at rest and when hidden; stable state only with reduced motion), starting from and anchored to a projection, with link and meaning springs, cluster cohesion, anchoring, collision, halos and a forces panel (reheat, freeze, reset); drag notes, Shift or long press to pin; click highlights neighbours; cluster names highlight, centre and open their sub-map. Uses @semanticatlas/core 0.8.0 and @semanticatlas/engine 0.5.0.
- Explorer view (commands "Open the explorer" and "Open in the explorer, centred on this note", see `docs/EXPLORER.md`): notes placed by meaning with t-SNE (default), UMAP or PaCMAP, warm-started and aligned on the previous map, with the measured quality of the map (trustworthiness, continuity, neighbours kept) and a reading warning, colour by cluster, folder, main tag, role, bridge, isolation, precursor, recent activity, date, relevance or page rank (missing values in grey), size by links, page rank, centrality or recent activity, links by kind, interactive legend, card of the selected note, drift through the closest notes (0.1 to 10 s per step, path copied as links), sub-maps of a cluster, folder, main tag, the notes shown or a drift path (20 to 2,000 notes, own clusters and suggestions, trail of levels). Suggested links with their reasons (similarity, shared words, common neighbours, shared tags, closest passages) and three actions (link, not related, ignore), remembered in the settings; the score is checked on the vault's own links and combined with shared neighbours and tags only when that wins. Uses @semanticatlas/core 0.7.0 and @semanticatlas/engine 0.4.0.
- Landscape view (command "Open the landscape", see `docs/LANDSCAPE.md`): map of the notes by cluster, cluster cards with renaming (a name given by hand follows the most central notes of its cluster, so it is kept across devices and after clearing the data), notes per cluster over time (year, quarter or month, by modification, creation or a date property), interest axes against clusters, and a "Quality of the analysis" panel (modularity, silhouette, stability, hubness, near duplicates, most isolated notes, with indicative thresholds). The analysis (Leiden clusters by consensus, names, roles, centralities, layout) runs in a background worker after indexing and keeps identifiers, names and positions from one run to the next; command "Update the analysis". Settings version 3 (migrated): cluster size, date source and property, interest axes, names given by hand. Tested in Obsidian 1.15.1 with 516 notes (analysis in under a second).
- Link graph view (commands "Open link graph" and "Open local link graph"): explicit links, embeds and front-matter links from the metadata cache. It is laid out by the Semantic Atlas engine (WebAssembly, embedded) and offers a local graph by depth, optional ghost notes for links to notes not created yet, an accessible table of links, keyboard navigation and theme colours. The view state is saved. See `docs/LINK-GRAPH.md`. Tested in Obsidian 1.15.1 (desktop, light and dark themes, plugin reload).
