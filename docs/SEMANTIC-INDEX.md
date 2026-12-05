# Semantic index

The semantic index finds notes by their meaning. Its embedding models are multilingual, but our quality measurements so far cover French and English; other languages and mixed-language vaults need evaluation. Language detection and stop words are currently limited to French and English, so the model's language coverage does not guarantee equivalent search quality. The embedding model runs on your device. Optional HyDE search sends the query to a language-model endpoint only after an explicit confirmation; a query can itself contain selected note text.

## Set it up

1. Run **Set up the semantic index**, or turn on **Index this vault** in the settings.
2. A dialog shows the model (granite-embedding-97m-multilingual-r2 by IBM, Apache-2.0), its size (128.9 MB), where it comes from (release `granite-r2-q8_0-v1` of [SemanticAtlas/semantic-atlas-models](https://github.com/SemanticAtlas/semantic-atlas-models)) and where it is kept.
3. **Download and index** downloads the three files of the model in ranges, checks their SHA-256, keeps them on this device, then indexes the vault. Without network, **Import files…** accepts the same three files downloaded elsewhere; they are recognised by their SHA-256.

Nothing is downloaded before you click. The model is never updated silently: a new model can only come with a new version of the plugin, and you choose whether to download it.

## Choose the model

The setting **Embedding model** offers the two built-in models below and an experimental local Clipstral backend on desktop. A model or passage configuration gets its own local index. The first use requires indexing; switching back reuses the saved compatible index and updates changed notes. Built-in model files stay on the device until you clear the data of the plugin.

| Model | Download | 516 notes, 3 threads (computer) | 1 thread | Memory | Where |
|---|--:|--:|--:|--:|---|
| **granite-embedding-97m-multilingual-r2** (IBM, Apache-2.0), default | 128.9 MB | 3 minutes | about 4 minutes | about 120 MB | computers, phones and tablets |
| **Qwen3-Embedding-0.6B** (Qwen, Apache-2.0), higher quality | 650.6 MB | about 29 minutes | about 86 minutes | about 660 MB | computers only |

Measured in Obsidian 1.15.1 on Linux, on a 6-core computer (one fast core and four slower ones), with the 516 notes of the test vault (Wikipedia introductions of about 185 words); other computers differ.

Qwen3 gives better maps and search across languages: on the S2 test set, with per-language centring, topic purity of the 10 closest notes 0.731 against 0.705 for granite, title search across French and English 0.912 against 0.854, translations alike. It is about 10 times slower, so it suits a vault you index once and then follow note by note. Its vectors are cut to their first 512 dimensions (the model is trained for it). Queries carry the model's retrieval instruction; notes none.

Qwen3's files are the official ones, downloaded from [Hugging Face](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF) at a fixed commit (`370f27d7` for the GGUF Q8_0 weights, `97b0c614` for the tokenizer and configuration), which redirects to its CDN (`*.cdn.hf.co`); each file's SHA-256 is checked, as for granite. **Import files…** accepts the same three files: the Q8_0 weights, tokenizer and configuration, recognised by their hashes.

### Experimental Clipstral on desktop

Clipstral (Mistral Multimodal Embed 1B, Apache-2.0) is an optional local backend, not a WASM model or an automatic download. Install and enable the separate desktop-only [Semantic Atlas Desktop](https://github.com/SemanticAtlas/semantic-atlas-obsidian-desktop) companion alongside this plugin. It also needs a separately installed **experimental, currently unpublished** Semantic Atlas core runtime, standalone Node.js, Python environment, and pinned model files (about 2.5 GB, with additional memory needed). Follow `src/embed/clipstral-runtime/README.md` in that core installation; build the core and install its dependencies. Use the complete model revision specified there, including its Python source. The runtime verifies the pinned files before loading model code and uses offline mode.

Select **Clipstral 1B** and configure absolute paths to standalone Node, the Python executable, the core runtime's `host.mjs`, and the model directory; choose CPU, Apple MPS or CUDA. Obsidian's Electron executable is not a substitute for standalone Node. On the tested Mac M4, MPS uses a PyTorch CPU fallback for unsupported operations. After reviewing the warning, explicitly trust the files and start indexing. Only use trusted files and keep them protected: the selected executables and scripts run with your user's permissions and receive note text. The worker communicates locally over standard input/output; there is no automatic model download or network request by the plugin.

Paths are stored in Obsidian's vault-specific local storage on each device, not in synced plugin settings. Startup reuses the saved configuration; a different desktop must be configured separately. If the companion is disabled, Clipstral indexing stops without deleting the index; enabling it resumes indexing. Clearing downloaded models also forgets the paths, but does not delete the separately installed files. The plugin indexes and searches **text** with Clipstral; it does not yet index or search image attachments. Other arbitrary Hugging Face models are not supported.

On a phone or tablet, Qwen3 and Clipstral are not offered and granite is used for local indexing. A snapshot of the index shared by a computer keeps the model it was made with: the phone reads it whatever its own setting.

## Progress and performance

The desktop status bar and the Semantic Atlas ribbon icon show activity while loading the model, checking notes or indexing. The plugin settings, related notes, semantic search, landscape and explorer also show progress, including on mobile: once checking finishes, the bar includes notes already up to date as well as notes processed in this pass. Once measurable, the rate shows successfully stored notes per second, minute or hour, averaged over active batch work; time paused or between batches is excluded. It is an average, not a live estimate. The settings also show the model actually used by the active index, which may temporarily differ from a newly synchronized choice. The current batch shows how many notes the worker has processed but not yet saved; the main count advances only after the batch is stored. One long note can take much longer than the average. Download progress uses bytes; checking notes has an indeterminate indicator. The animation respects reduced-motion preferences.

During indexing, an indicative remaining time appears once at least eight notes and ten seconds of completed batch work have been measured. It uses up to the last 20 batches and is refreshed during a long batch, so it can increase when progress slows. Note size and device load vary, so it is not a deadline. Checking, model loading or download, pauses and subsequent landscape analysis are excluded. The estimate disappears while paused and is recalculated when work resumes.

The local index is saved in IndexedDB as each batch completes. After restarting Obsidian, the plugin checks note content and resumes with changed or unfinished notes; the interrupted batch can be repeated. A model or passage configuration not previously indexed, cleared local data or browser storage eviction requires rebuilding. Existing indexes for other configurations are preserved and reused when compatible. Checking all notes can take time even when they do not need embedding.

**Performance preset** in the plugin settings chooses resource defaults for this device. Automatic estimates from the number of logical CPU cores (not a speed, GPU or memory benchmark): mobile and computers with at most two logical cores use Economy; other computers use Balanced. Unknown CPU counts use a conservative four-core assumption. You can choose a different preset:

| Preset | Indexing threads on computers | Shadows in new 3D views |
|---|---|---|
| Economy | 1 | Off |
| Balanced | Half the logical cores, at most 4 | On |
| Performance | Three quarters of the logical cores, at most 8 | On |
| Custom | **Indexing threads**, including its automatic option | On |

Phones and tablets and devices without shared memory use one thread regardless of the preset; a worker that cannot start also falls back to one. The choice does not change the embedding model, mobile indexing permission, passage settings or existing view settings. Shadows can still be changed individually in each 3D view. Changing threads takes effect after the current indexing pass, without interrupting its current batch or re-embedding notes; previously chosen manual thread counts remain in the Custom preset. The setting is saved with the plugin settings, but Automatic is evaluated separately on each device.

The vectors are exactly the same with any thread count. In the test above, Qwen3 indexed 3 times faster with 3 threads than with one; granite gained less (4 to 3 minutes), as more of its work stays on one thread.

## Use it

| Command | What it does |
|---|---|
| **Open related notes** | Sidebar view: the notes closest in meaning to the active note, with the passage that makes them close. |
| **Find notes related to the selection** | Compare notes with the selected editor text rather than the whole active note. |
| **Insert a related-note link** | Choose an unlinked related note and insert its link at the editor cursor. |
| **Search by meaning** | Search all notes by meaning and words together. Results show the best passage. |
| **Open semantic search** | Open a persistent sidebar with expandable passage previews and query history. |
| **Search selection by meaning** | Search the text selected in the editor in that sidebar. |
| **Open a random close note** | Opens one of the 10 notes closest to the active note. |
| **Discover and rediscover notes** | Open a random note, see a daily selection, find a semantic bridge or review near-duplicates. |
| **Pause indexing** / **Resume indexing** | Stops or restarts the background work. |
| **Clear all data of the plugin** | Deletes this vault's index, and optionally the model, from this device. |
| **Open vault statistics** | Read-only overview of all Markdown notes, including those excluded from indexing. |

### Vault statistics

The statistics view reads all Markdown notes locally and can be refreshed on demand. It reports file sizes, approximate word and character counts, mean and median note length, empty notes, distributions by length, folder, filesystem creation and modification year, and metadata-cache coverage. It also summarises tags, properties and value types, headings, links and tasks. Words and characters use cleaned Markdown; frontmatter is excluded when its cache is available. Bytes include the whole file. Metadata figures cover only notes with a cache and may be incomplete while Obsidian is loading it. Failed reads are reported; this is a snapshot, not an automatically updated dashboard.

In **Related notes**:

- drag a title into the editor to insert a link, in your link format;
- **Hide notes already linked** leaves out the notes linked from or to the active note;
- **Filters** restricts paths and frontmatter properties before ranking. Enter one path fragment per line: an included path needs one match and any excluded path is rejected. Enter properties as `name` or `name: value`, one per line: all included properties must match and any excluded property rejects the note. Matching ignores case; values match exactly, including an element of a list. A property without a value tests its presence. Property filtering relies on the Obsidian metadata cache. These filters also apply to pinned notes and copied results, and are saved in the workspace layout;
- pin a result to keep it at the top, or hide it; **Show hidden** restores hidden results for the current note. These choices belong to the pair of notes and are saved in the plugin settings. Pinned results stay visible even when the linked-note filter is enabled;
- expand **Show note content** to read the full Markdown source without opening it;
- the copy button copies the list as links;
- the pause button stops following the active note.

To start from a passage, select text in an editor and run **Find notes related to the selection**. The view pauses on that text and uses the local model; resume following notes to return to whole-note recommendations. Pin and hide preferences apply to whole notes, not temporary text selections.

In an indexed note, **Insert a related-note link** offers up to 30 semantically close notes that are not already linked in either direction. Filter the list by path and choose one to insert its link at the cursor. This is an explicit command, not automatic inline completion; if text is selected, the link is inserted after it rather than replacing it.

In **Semantic search**, results update as you type. Choose **Notes** for hybrid semantic and keyword ranking or **Passages** for individual passages ranked by semantic similarity; several passages may come from one note. Choose up to 20, 50 or 100 results. Passage search requires the local model and passage vectors: shared snapshots contain note vectors only. Expand a result to inspect its matching passage, click its title to open the note, or drag the title into the editor as a link. Press Enter to add a query to the history; the previous and next buttons navigate it and preserve an unfinished query. The query, mode, limit and up to 30 remembered searches are saved in the Obsidian workspace layout. The existing **Search by meaning** command remains available as a quick search.

### Discover and rediscover

Run **Discover and rediscover notes**. Choose a random note from the vault, one of the ten nearest to the starting note, the older half by modification date, or a note from a smaller semantic cluster. Choose the starting note in the bridge controls; it defaults to the active note. The latter two semantic modes require an up-to-date index or analysis. Small clusters are not a measure of how often you visit a theme.

### Indexing statistics

Open **Vault statistics** from the Semantic Atlas menu or **View statistics** under indexing settings. The indexing section shows the loaded index and up to 30 recent runs, with the model, status, successfully stored notes, failures, active batch time, throughput and indexed total after each run. Batch time includes reading, embedding and storing, but excludes scanning and pauses; unchanged notes do not count as processed. A process stopped during a batch can only report work stored by the preceding completed batches. Runs started before this feature cannot be reconstructed.

The history is kept locally for this vault and device, survives restarting Obsidian, and does not contain note contents or paths. It is not shared with other devices. Clearing all plugin data also removes the local history.

**Today's rediscoveries** selects up to five notes from the older half by modification date, consistently for the same day and unchanged vault. Reading history is not tracked, and nothing appears or notifies you automatically. **Bridge between two notes** finds a shortest path by hop count in the undirected semantic-neighbour graph, not necessarily a meaningful explanation; disconnected notes have no path. **Review similar notes** lists the near-duplicate candidates from the analysis. Similarity is not proof: translations and related notes may appear, and nothing is merged or deleted.

### Question or enrich a note

Open a Markdown note and choose **Ask AI about this note** using the speech-bubble action in its header, the editor or file context menu, or the corresponding command. The note stays selected in the research view even when focus moves away. Enter a question and choose **Review the note and question**. This mode does not require the semantic index, and can be switched back to vault-wide search.

The complete saved note, including frontmatter, is displayed along with the exact prompt, model and destination before **Send the question and complete note**. Notes over 30,000 characters are refused rather than silently truncated. Save any pending editor changes and retry if the note changes before or during a request. Nothing is sent to a model until you explicitly click send. A local model keeps that request on its configured local endpoint; a remote endpoint receives the shown content and may charge for it.

Optionally search the web from this dialog, even before configuring a language model. Configure a Brave Search API secret in the plugin settings; clicking **Search the web** sends only the displayed question to Brave, and results are snippets rather than full pages. Select the snippets to include and inspect the resulting prompt before sending. The answer can be used to propose changes to the current note or other selected notes. Each proposal displays additions and deletions and requires a separate human approval; a changed note is not overwritten.

### Question your vault

Click the **Ask your vault** ribbon icon (two speech bubbles), or select it in the Semantic Atlas ribbon menu. Enter a question and choose **Find sources and prepare an answer**. The plugin searches the entire semantic index locally, automatically chooses up to five relevant notes, and shows their excerpts before any model request. Alternatively, tick **Choose the source notes myself** to select up to five of the results. Excluded and unindexed notes are not searched. The generated answer is based on those excerpts, not a reading or exhaustive summary of every note; relevant information may be missed, especially for broad questions about the entire vault.

Each excerpt is at most 1,200 characters. Retrieval works without a language model. When no passage is available, the beginning of the note body is used instead, with front matter omitted. The ordinary semantic search also offers **Ask about these sources** for selected results or the first five if none are selected.

![Question view with a question and automatic source selection](screenshots/desktop/ask-vault.png)

![Automatically selected source excerpts reviewed before a model request](screenshots/desktop/sources-review.png)

With an optional language model configured, the complete prompt, question, note paths and excerpts, destination and model are displayed before **Send question and excerpts**. This sends that information to the configured endpoint, which may be remote and charge for the request. The model's generated answer and numbered citations are not verified: check the linked sources, and treat notes and model output as untrusted. No response or source is saved automatically. If a source or index changes before sending, search again.

For optional web research, select a Brave Search API key in Obsidian's secret storage under the language-model settings. **Search the web** sends the question shown in the dialog to Brave. Search results are snippets, not full pages; explicitly select the results to include in the model prompt. Review the final prompt and destination before sending. Search and model providers may charge separately, and external pages and model responses are untrusted.

After an answer, **Propose changes to notes** lets you select up to five existing notes, including notes outside the search results. The complete contents of those notes, the question, answer and cited source paths are displayed before a separate model request. The returned edits are limited to the selected paths. Each note has an additions/deletions preview and a separate **Apply** button. A note that changed on disk or in an open editor since the preview is not overwritten. Unchanged portions between two changes may appear as removed and added in the preview; review the complete diff. Notes over 30,000 characters are not sent for editing.

Configure Ollama locally (`http://localhost:11434`) or remotely with an optional API secret (`https://ollama.com` for direct cloud access); Anthropic via its Messages API and API secret; or an OpenAI-compatible Chat Completions endpoint with its API secret. Mistral's OpenAI-compatible endpoint can be configured at `https://api.mistral.ai/openai/v1`. Ollama cloud models do not support structured outputs, so the plugin asks for JSON in the prompt and rejects responses it cannot parse. Compatibility depends on the provider and model. A ChatGPT or Claude consumer subscription is not itself an API key: API billing and eligibility are separate, although some plans may offer API credits. Signing into a subscription, including Vibe's browser login, is not implemented by this plugin; it does not read other applications' credentials.

Select results with their checkboxes and choose **Copy selected links** to copy a Markdown list in result order. **Copy selected sources with excerpts** instead copies the links and matching passages, truncated to 4,000 characters each. If no passage is available it copies the first 4,000 characters of the note's Markdown, including any front matter. Nothing is sent to an AI automatically. Check the contents before pasting them elsewhere. The selection is cleared when the query or result mode changes or the view closes.

### HyDE

In the persistent search view, **Use HyDE** asks the configured optional language model for a hypothetical passage and embeds it locally to find semantically similar notes or passages. Note search still combines that semantic ranking with keyword ranking of the original query. The hypothetical text is displayed as such and is not a source or evidence.

The confirmation shows the endpoint, model, instruction and exact query before sending; no other vault content is included. The endpoint may be remote, and the query may itself contain sensitive text. The generated passage is temporary, can be removed with **Return to ordinary search**, and is not saved with the view. A local embedding model is required: a shared snapshot alone cannot run HyDE. Nothing is sent until you confirm, and changing a query prevents an outstanding response from being applied.

### Bases

Enable Obsidian's **Bases** core plugin, open a Base, add a **Semantic proximity** view and choose a reference note in its view options. It ranks the Base's returned notes by similarity to that reference and shows their configured properties. Bases filters and limits apply **before** semantic ranking; unindexed notes and the reference note itself are omitted. The view ranks the returned rows rather than preserving Bases grouping or its original order. If Bases was enabled after Semantic Atlas loaded, reload the extension.

The score is the cosine similarity between notes. It ranks the results of one note, but it has no absolute meaning and is not comparable from one note to another.

## How it works

- **Text**: each note is read through Obsidian (the cached content and metadata cache). The front matter is dropped. Code blocks and embedded queries (Dataview, Tasks, Bases) are left out; links are replaced by their displayed text.
- **Passages**: the text is cut at headings into passages of up to 256 tokens, with an overlap of 32. Each passage carries its heading path.
- **Note vector**: the passages and the title (with aliases) are embedded by the model in a background worker. A note's vector is 20 % title and 80 % the mean of its passages, weighted by length.
- **Saved as it goes**: notes are embedded in batches of four, and each batch is saved on the device before the next one starts, so an interrupted indexing resumes where it stopped.
- **Incremental**: notes are re-indexed when their content changes (content hash, two seconds after the last change), renamed or deleted. The active note goes first, then the most recently modified.
- **Languages**: multilingual models put notes of one language closer together whatever their topic. By default, each note's language (French or English) is guessed from its common words, and vectors are centred on the mean of the notes of their language before related notes, search, the landscape and the explorer; queries and axes too. This heuristic may misclassify other languages: turn off **French and English centring** to use raw vectors instead. It applies to shared snapshots too; the stored vectors are unchanged and no notes are embedded again. Keyword search still uses French and English stop words. Measured on the 479 French/English Wikipedia notes of the test vault: topic purity of the 10 closest notes 0.663 → 0.687, notes in the other language among them 46 % → 52 %.
- **Search**: passages by meaning and words (BM25, accents folded, French and English stop words), merged by rank (reciprocal rank fusion).
- **Storage**: vectors are kept in IndexedDB on this device. They are not in your vault and not synced. A new passage length, title weight or code-block option uses a separate index; compatible older indexes remain available. **Clear all data of the plugin** removes all local index variants for the vault.

## Measured

- **Indexing**: in Obsidian 1.15.1 (Linux, one core for the worker), 480 Wikipedia introductions in French and English (about 185 words each) took about 4 minutes, roughly 2 notes per second.
- **Reload**: after a reload, the index was ready in 2.2 s without recomputing anything.
- **Model quality**: see spike S2 in [semantic-atlas-core](https://github.com/SemanticAtlas/semantic-atlas-core/tree/main/spikes/s2-quality). The model is close to blind to language: a French note and an English note on the same subject are neighbours.

## Limits of this version

- Indexing a large vault takes time: about 3 notes per second with granite on a computer, so 20,000 notes take about 2 hours; Qwen3 is about 10 times slower. It runs in the background and can be paused.
- **Mobile**: indexing is off by default (memory and battery). Sharing a desktop index is optional; see below.
- **Search**: no stemming yet.
- **Search sidebar**: on a shared index without the model, separately ranked passages and passage previews are unavailable.

## Phones and tablets

By default the index does not run on phones and tablets (memory and battery). Two ways to use it there:

- **Share the index from a computer** (setting **Share the index with my phones and tablets**, off by default): a minute after indexing, the computer writes a snapshot of the index into a visible folder of the vault (**Semantic Atlas** by default). It contains note paths, content hashes and vectors in 8-bit precision, but not note text: up to 256 [safetensors](https://github.com/huggingface/safetensors) files, a note always in the same one, listed by `manifest.json` with each file's SHA-256 (see [the snapshot format](#snapshot-format)). When a note changes, only its file is written again, so your sync sends a few kilobytes rather than the whole snapshot; a device that receives a manifest before all its files (sync in progress) waits and reads the snapshot once they agree. Your sync brings it to the other devices. A device without the model reads it at start-up, and again a few seconds after its files are created or changed (they often arrive after Obsidian has started, one by one); it reads it read-only: related notes (without passages), the landscape and the explorer work, and search by words is widened by meaning (the notes closest to the best word matches). Interest axes need the model and are not available there. With Obsidian Sync, turn on the sync of other file types. **Write now** writes it at once. During a long first indexing, the notes indexed so far are shared every ten minutes (marked as partial in the manifest, `complete: false`), so a phone can already use them; the complete snapshot follows a minute after indexing ends. Under the setting, the snapshot found in the vault is described (format, notes, model, date), with a warning when it may mislead the other devices: sharing turned off on this computer, another model than this computer's index, the earlier format, or a partial snapshot. On a phone or tablet, **Set up the semantic index** says whether the snapshot is in use (number of notes and date), why it could not be read yet (for example, a sync still in progress), or how to get one. Clearing local plugin data does not delete the shared folder; remove it from the vault separately if no longer needed.
- **Index on the device** (setting **Index on phones and tablets**): the model is downloaded there too (about 129 MB) and the device indexes on its own.

Measured on 516 notes: snapshot of 337 KB written in 0.1 s; related notes read from it match the full index.

The snapshot files are only the optional sync copy, not the local IndexedDB index used to resume work.

### Shared analysis

With sharing on, the computer also writes its last landscape analysis (clusters, roles, measures, map positions, nearest neighbours, suggested links) next to the snapshot, in `analysis.safetensors`, at most every ten minutes. A phone or tablet reading the snapshot uses it when it was made from exactly the notes and content of the snapshot it has read (a fingerprint of the note paths and content hashes), instead of computing the analysis again: on a large vault, this saves close to a minute at each start. Otherwise the device computes the analysis itself, once, and keeps it in its own storage for the next starts until the snapshot changes. The words of the notes, used to explain suggested links, are read in the background. A snapshot whose manifest has not changed is not read again when its files are touched by the sync.

## Snapshot format

The snapshot is meant to be read by other tools too. `manifest.json` (format 2) gives the model (`modelId`, `modelSha256`), the vector size (`dims`), the number of notes and the list of `buckets` (`name`, `notes`, `sha256`). Each bucket `index-xx.safetensors` (`xx`: the first byte, in hexadecimal, of the SHA-256 of the note path) is a standard safetensors file with:

- `vectors`: int8, notes × dims;
- `scales`: float32, one per note: a note's vector is `vectors[i] × scales[i]`, normalised to unit length;
- metadata `ids` and `hashes`: JSON arrays of the note paths and content hashes, in the order of the rows.

`analysis.safetensors` (format `semantic-atlas-analysis-1` in its metadata) holds one tensor per measure of the notes, in the order of the metadata `ids`: `cluster` and `core_number` (int32), `role` (int8: core, connector, peripheral) and `articulation` (int8), the float32 measures (`stability`, `participation`, `withinModuleZ`, `centrality`, `isolation`, `isolationCentile`, `pagerank`, `betweenness`, `x`, `y`), `knn_neighbours` (uint32, notes × k, positions in `ids`) and `knn_similarities` (float32), and `similarity_centiles` (float64). The clusters, near duplicates, quality and suggested links are JSON in the metadata `analysis`.

In Python:

```python
import json, numpy as np
from safetensors import safe_open

manifest = json.load(open("Semantic Atlas/manifest.json"))
ids, rows = [], []
for bucket in manifest["buckets"]:
    with safe_open(f"Semantic Atlas/{bucket['name']}", framework="np") as f:
        meta, q, s = f.metadata(), f.get_tensor("vectors"), f.get_tensor("scales")
    x = q.astype(np.float32) * s[:, None]
    rows.append(x / np.linalg.norm(x, axis=1, keepdims=True))
    ids += json.loads(meta["ids"])
vectors = np.vstack(rows)  # one row per note of `ids`
```

The plugin writes and reads these files with its own small TypeScript implementation of the [safetensors specification](https://github.com/huggingface/safetensors#format) (no library is bundled); its tests read the files back with the reference Python library `safetensors`. These are the vectors before the per-language centring the plugin applies when it uses them. Snapshots written before version 0.1.3 (format 1, JSON files `index-001.json`…) are still read; a computer with 0.1.3 replaces them with format 2 the next time it writes. A phone or tablet needs 0.1.3 or later to read format 2.
## Optional MCP companion

The optional [desktop MCP companion](https://github.com/SemanticAtlas/semantic-atlas-obsidian-mcp) discovers the `semantic-atlas:read-api-v1:discover` in-process event. The provider returns version 1 status and search/related-note paths and scores, and refuses semantic queries while indexing is active. The companion provides its own access controls and review workflow. It requires a Semantic Atlas build containing this contract; see its documentation for compatibility and setup.


The local link graph groups its settings and colour legend under **Graph options and legend**, collapsed by default to leave more room for the graph. The link table remains available in a separate expandable section and is also collapsed by default in the local graph. The zoom, fit and expand controls remain on the graph; the global graph opens its options and table by default.
