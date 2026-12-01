# Semantic index

The semantic index finds notes by their meaning. Its embedding models are multilingual, but our quality measurements so far cover French and English; other languages and mixed-language vaults need evaluation. Language detection and stop words are currently limited to French and English, so the model's language coverage does not guarantee equivalent search quality. The embedding model runs on your device. Optional HyDE search sends the query to a language-model endpoint only after an explicit confirmation; a query can itself contain selected note text.

## Set it up

1. Run **Set up the semantic index**, or turn on **Index this vault** in the settings.
2. A dialog shows the model (granite-embedding-97m-multilingual-r2 by IBM, Apache-2.0), its size (128.9 MB), where it comes from (release `granite-r2-q8_0-v1` of [SemanticAtlas/semantic-atlas-models](https://github.com/SemanticAtlas/semantic-atlas-models)) and where it is kept.
3. **Download and index** downloads the three files of the model in ranges, checks their SHA-256, keeps them on this device, then indexes the vault. Without network, **Import files…** accepts the same three files downloaded elsewhere; they are recognised by their SHA-256.

Nothing is downloaded before you click. The model is never updated silently: a new model can only come with a new version of the plugin, and you choose whether to download it.

## Choose the model

The setting **Embedding model** offers two models. Changing it indexes the vault again with the new model, after the same download dialog; the files of the other model stay on the device until you clear the data of the plugin.

| Model | Download | 516 notes, 3 threads (computer) | 1 thread | Memory | Where |
|---|--:|--:|--:|--:|---|
| **granite-embedding-97m-multilingual-r2** (IBM, Apache-2.0), default | 128.9 MB | 3 minutes | about 4 minutes | about 120 MB | computers, phones and tablets |
| **Qwen3-Embedding-0.6B** (Qwen, Apache-2.0), higher quality | 650.6 MB | about 29 minutes | about 86 minutes | about 660 MB | computers only |

Measured in Obsidian 1.15.1 on Linux, on a 6-core computer (one fast core and four slower ones), with the 516 notes of the test vault (Wikipedia introductions of about 185 words); other computers differ.

Qwen3 gives better maps and search across languages: on the S2 test set, with per-language centring, topic purity of the 10 closest notes 0.731 against 0.705 for granite, title search across French and English 0.912 against 0.854, translations alike. It is about 10 times slower, so it suits a vault you index once and then follow note by note. Its vectors are cut to their first 512 dimensions (the model is trained for it). Queries carry the model's retrieval instruction; notes none.

Qwen3's files are the official ones, downloaded from [Hugging Face](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF) at a fixed commit (`370f27d7` for the GGUF Q8_0 weights, `97b0c614` for the tokenizer and configuration), which redirects to its CDN (`*.cdn.hf.co`); each file's SHA-256 is checked, as for granite. **Import files…** accepts the same three files: the Q8_0 weights, tokenizer and configuration, recognised by their hashes.

The plugin does not yet accept arbitrary Hugging Face models. The shared core supports supplying compatible safetensors and their configuration, but this is not yet integrated into the plugin's model selector.

On a phone or tablet, Qwen3 is not offered and granite is used. A snapshot of the index shared by a computer keeps the model it was made with: the phone reads it whatever its own setting.

## Progress and performance

The desktop status bar and the Semantic Atlas ribbon icon show activity while loading the model, checking notes or indexing. The plugin settings, related notes, semantic search, landscape and explorer also show progress, including on mobile: the bar counts notes processed in the current indexing pass. Download progress uses bytes; checking notes has an indeterminate indicator. The animation respects reduced-motion preferences.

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

In **Related notes**:

- drag a title into the editor to insert a link, in your link format;
- **Hide notes already linked** leaves out the notes linked from or to the active note;
- pin a result to keep it at the top, or hide it; **Show hidden** restores hidden results for the current note. These choices belong to the pair of notes and are saved in the plugin settings. Pinned results stay visible even when the linked-note filter is enabled;
- expand **Show note content** to read the full Markdown source without opening it;
- the copy button copies the list as links;
- the pause button stops following the active note.

To start from a passage, select text in an editor and run **Find notes related to the selection**. The view pauses on that text and uses the local model; resume following notes to return to whole-note recommendations. Pin and hide preferences apply to whole notes, not temporary text selections.

In an indexed note, **Insert a related-note link** offers up to 30 semantically close notes that are not already linked in either direction. Filter the list by path and choose one to insert its link at the cursor. This is an explicit command, not automatic inline completion; if text is selected, the link is inserted after it rather than replacing it.

In **Semantic search**, results update as you type. Choose **Notes** for hybrid semantic and keyword ranking or **Passages** for individual passages ranked by semantic similarity; several passages may come from one note. Choose up to 20, 50 or 100 results. Passage search requires the local model and passage vectors: shared snapshots contain note vectors only. Expand a result to inspect its matching passage, click its title to open the note, or drag the title into the editor as a link. Press Enter to add a query to the history; the previous and next buttons navigate it and preserve an unfinished query. The query, mode, limit and up to 30 remembered searches are saved in the Obsidian workspace layout. The existing **Search by meaning** command remains available as a quick search.

### Discover and rediscover

Run **Discover and rediscover notes**. Choose a random note from the vault, one of the ten nearest to the starting note, the older half by modification date, or a note from a smaller semantic cluster. Choose the starting note in the bridge controls; it defaults to the active note. The latter two semantic modes require an up-to-date index or analysis. Small clusters are not a measure of how often you visit a theme.

**Today's rediscoveries** selects up to five notes from the older half by modification date, consistently for the same day and unchanged vault. Reading history is not tracked, and nothing appears or notifies you automatically. **Bridge between two notes** finds a shortest path by hop count in the undirected semantic-neighbour graph, not necessarily a meaningful explanation; disconnected notes have no path. **Review similar notes** lists the near-duplicate candidates from the analysis. Similarity is not proof: translations and related notes may appear, and nothing is merged or deleted.

### Question your vault

Search for a question and choose **Ask about these sources**. The modal shows excerpts of at most 1,200 characters from up to five selected results, or the first five if none are selected. This retrieval is local and works without a language model. Passage results use the matched passages; when no passage is available, the beginning of the note body is used instead, with front matter omitted.

With an optional language model configured, the complete prompt, question, note paths and excerpts, destination and model are displayed before **Send question and excerpts**. This sends that information to the configured endpoint, which may be remote and charge for the request. The model's generated answer and numbered citations are not verified: check the linked sources, and treat notes and model output as untrusted. No response or source is saved automatically. If a source or index changes before sending, search again.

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
- **Incremental**: notes are re-indexed when their content changes (content hash, two seconds after the last change), renamed or deleted. The active note goes first, then the most recently modified.
- **Languages**: multilingual models put notes of one language closer together whatever their topic. By default, each note's language (French or English) is guessed from its common words, and vectors are centred on the mean of the notes of their language before related notes, search, the landscape and the explorer; queries and axes too. This heuristic may misclassify other languages: turn off **French and English centring** to use raw vectors instead. It applies to shared snapshots too; the stored vectors are unchanged and no notes are embedded again. Keyword search still uses French and English stop words. Measured on the 479 French/English Wikipedia notes of the test vault: topic purity of the 10 closest notes 0.663 → 0.687, notes in the other language among them 46 % → 52 %.
- **Search**: passages by meaning and words (BM25, accents folded, French and English stop words), merged by rank (reciprocal rank fusion).
- **Storage**: vectors are kept in IndexedDB on this device. They are not in your vault and not synced. Changing the passage length, the title weight or the code-block option rebuilds the index.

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

- **Share the index from a computer** (setting **Share the index with my phones and tablets**, off by default): a minute after indexing, the computer writes a snapshot of the index into a visible folder of the vault (**Semantic Atlas** by default; JSON files of at most 4 MB, about 0.65 KB a note). It contains note paths, content hashes and vectors in 8-bit precision, but not note text. Your sync brings it to the other devices. A device without the model reads it, read-only: related notes (without passages), the landscape and the explorer work, and search by words is widened by meaning (the notes closest to the best word matches). Interest axes need the model and are not available there. With Obsidian Sync, turn on the sync of other file types. **Write now** writes it at once. Clearing local plugin data does not delete the shared folder; remove it from the vault separately if no longer needed.
- **Index on the device** (setting **Index on phones and tablets**): the model is downloaded there too (about 129 MB) and the device indexes on its own.

Measured on 516 notes: snapshot of 337 KB written in 0.1 s; related notes read from it match the full index.
