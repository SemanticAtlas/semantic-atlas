# Landscape

The landscape shows the vault by meaning: the themes your notes form, how they sit next to each other, how they grew over time and how close they are to the interests you declare. It needs the [semantic index](SEMANTIC-INDEX.md); nothing leaves your device and no note is ever changed.

Run **Open the landscape**. Automatic analysis runs a few seconds after an indexing pass completes, then 30 seconds after later index changes. It waits during active indexing to avoid competing with embedding; the update command can still run it explicitly. **Update the analysis** (command, or the button of the view) runs it now. It needs at least 10 indexed notes.

When you switch to the landscape from a note or another Semantic Atlas graph, its map selects the current note. If a filter or the index prevents the note from being shown, a notice explains this.

## Tabs

| Tab | What it shows |
|---|---|
| **Map** | The unified explorer and landscape map, with a 2D/3D selector, projections, free physics, links, suggested links, sub-maps and note details. Colour by cluster, nearest interest axis, relevance bands or the other explorer variables; filter by title in either dimension. Click to select a note and double-click to open it. See [Explorer](EXPLORER.md) for navigation and controls. |
| **Clusters** | One card per cluster: its name, size, stability, the notes that connect it to other clusters, its distinctive terms and its most central notes. Each note has a gauge and the cosine similarity to its cluster's centroid, from −1 to 1: a higher value indicates greater centrality, not a probability of belonging. The pencil button renames the group; a name given by hand can be given back to the keyword name. |
| **Over time** | A line chart and table show notes per group and per year, quarter or month, grouped by cluster, nearest interest axis or relevance centile bands. These three choices and the title filter are shared with the map. Both use the current filters; undated notes appear in the table only. They reach the current period (empty periods are added after the last dated note), marked **Today** and highlighted, and open scrolled so that it sits at the right edge; with an end date before today, they stop at that date. While the periods scroll, the chart's vertical axis and the table's group column stay in place; long group names wrap so that the column takes at most about a quarter of a phone's width. Select a group for its notes and, for clusters, its characteristic terms and stability; select a period for its notes and group breakdown; select a number for the notes at that intersection. Filter by title and an inclusive start and end date; dates and periods use UTC. When a date bound is set, undated notes are excluded. Choose file creation, file modification, or a named note property such as `created` or `updated` directly in the view. The default follows the plugin setting. Missing or invalid property dates are counted as undated rather than replaced by file dates. |
| **Structure** | A heatmap compares each semantic cluster with every configured interest axis. A cell is the mean cosine similarity (−1 to 1) of the cluster's notes with an available vector; the colours are relative to the smallest and largest displayed cell means. The count beneath an axis is the number of analysed notes for which it is the closest axis. Select a cluster or its count for its notes, an axis for all scored notes, the count for the closest notes, or a cell or overall mean for its contributing notes and scores. The group names and clickable note counts remain visible when no interest axes are configured, while axes are loading, or when the model is unavailable on this device. When no axes are configured, **Configure interest axes** opens the plugin settings at the relevant section; if the host cannot navigate there, a notice gives the manual path. The landscape refreshes when axis settings are changed and the settings tab is closed. The axis comparisons require interest axes and the local model; unavailable vectors are excluded from means, not counted as zero. Below it, compare agreement (AMI, ARI) between semantic clusters, link communities, folders and tags; compare link modularity to random graphs; inspect clusters without internal links, scattered folders and misplaced notes. These views never move or change a note. |
| **Axes** | For each interest axis declared in the settings, how close each cluster is (mean centile of its notes) and the notes closest to the axis. |

![Landscape timeline with a line chart and a table of notes by group and month](screenshots/desktop/over-time.png)

![Landscape structure heatmap comparing clusters and interest axes](screenshots/desktop/structure.png)

The **Quality of the analysis** panel, under the tabs, tells how far the clusters can be trusted. Gauges show their numeric values beside the visual scale, including negative values; unavailable measures have no gauge. Isolation is one minus the cosine similarity to the nearest note, on a 0-to-2 scale.

- **modularity**: how much more the notes resemble their own cluster than the others; below 0.3 the themes are weakly separated, above 0.5 they are clear;
- **silhouette**: whether each note is closer to its cluster than to the next one; text embeddings usually give low values, below 0.05 the clusters overlap a lot;
- **stability**: agreement between ten runs of the clustering with different seeds; a cluster below 60 % is marked unstable, its boundaries are uncertain;
- **hubness**: how much a few notes appear in everyone's neighbours, and its correction;
- **near duplicates**: pairs of notes almost identical in meaning; with a multilingual model a note and its translation appear here too;
- the **most isolated notes**, far from any other.

These thresholds are rules of thumb, not statistical tests. See [METRICS.md](METRICS.md) and the core's `docs/ANALYSIS.md` for the definitions.

## Settings

Under **Landscape** in the settings:

- **Cluster size**: the resolution of the clustering, 0.2 to 5 (1 by default); larger values give more, smaller clusters.
- **Date of a note**: last modification, creation, or a property (then give its name, for example `created`).
- The **Over time** tab can override that date source and property independently; its choices are saved with the view and do not change the default used elsewhere.
- **Interest axes**: a name and a few words for each theme you want to follow. Each axis is embedded by the same model as the notes, on this device.

Axis and relevance colours require at least one configured interest axis and a working local model. Relevance groups are vault-wide centiles of the best axis score, divided into five bands; they are not absolute similarity percentages. Notes without a score are marked as missing.

## Names

Clusters are named by their most distinctive words (class-based TF-IDF on titles, headings, tags and text), without a language model. Words found in a quarter of the notes and in nearly every cluster (a title suffix, a template heading) are ignored.

A cluster keeps its identifier, colour and keyword name from one analysis to the next as long as it keeps most of its notes (at least 60 % in common).

A name given by hand is saved in the plugin's settings with the five most central notes of its cluster (its anchors), so it follows the vault on your other devices and survives clearing the data. After each analysis, it goes to the cluster that holds most of its anchors, and the anchors are updated. It is dropped when its anchors end up spread over several clusters (the theme split), or when two named clusters merge (the name with more anchors in the merged cluster stays).

## Names from a language model (optional)

Off by default. In the settings, under **Language model (optional)**, choose an endpoint compatible with the OpenAI chat API (its address, model and API key; the key is kept in Obsidian's secret storage, never in the plugin's settings file) or Ollama on your computer.

Use **Test** to send a short greeting prompt and check that the model returns a JSON chat response. The test sends no vault content, but a remote provider may charge for the request.

Then **Name the clusters with the language model** (command, or the button of the **Clusters** tab):

1. A dialog shows where the request goes, which model, and exactly what is sent: the titles of up to 25 central notes of each cluster, your interest axes and the names already given. No content of your notes is sent.
2. After you press **Send**, the proposed names (2 to 5 words) and a one-sentence description are listed. Answers that do not follow the expected format are left out; the keyword names stay for those clusters.
3. Only the names you keep ticked are applied, as names given by hand (with their description, shown on the cluster's card).

## How it works

The analysis runs in a background worker, with the Semantic Atlas engine (WebAssembly):

1. graph of the 5 to 15 nearest neighbours of each note, corrected for hubs (local scaling);
2. Leiden clustering (modularity), consensus of ten runs, small clusters merged into their closest neighbour;
3. names, roles (core, connector, peripheral), centralities on the explicit links (PageRank, betweenness, core number, articulation points);
4. map layout with a force simulation of the semantic graph.

It takes about a second for 500 notes. The last analysis (clusters, names and positions) is kept in this device's index database, to keep identifiers and the map stable; it is deleted with the other data by **Clear all data of the plugin**. On a phone or tablet that reads a shared index, the analysis shared by the computer is used when it matches the notes read, and otherwise the analysis computed on the device is kept for the next starts (see [Shared analysis](SEMANTIC-INDEX.md#shared-analysis)).
