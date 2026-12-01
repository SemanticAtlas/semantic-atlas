# Semantic index

The semantic index finds notes by their meaning, in French and English alike. It runs on your device with a local embedding model: your notes never leave it.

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

On a phone or tablet, Qwen3 is not offered and granite is used. A snapshot of the index shared by a computer keeps the model it was made with: the phone reads it whatever its own setting.

## Threads

On computers, the notes are embedded on several processor cores (setting **Indexing threads**; automatic by default: half the cores, at most 4). The vectors are exactly the same as with one thread, so changing the setting indexes nothing again. In the test above, Qwen3 indexed 3 times faster with 3 threads than with one; granite gained less (4 to 3 minutes), as more of its work stays on one thread. Phones and tablets use one thread. If threads cannot start, one thread is used.

## Use it

| Command | What it does |
|---|---|
| **Open related notes** | Sidebar view: the notes closest in meaning to the active note, with the passage that makes them close. |
| **Search by meaning** | Search all notes by meaning and words together. Results show the best passage. |
| **Open a random close note** | Opens one of the 10 notes closest to the active note. |
| **Pause indexing** / **Resume indexing** | Stops or restarts the background work. |
| **Clear all data of the plugin** | Deletes this vault's index, and optionally the model, from this device. |

In **Related notes**:

- drag a title into the editor to insert a link, in your link format;
- **Hide notes already linked** leaves out the notes linked from or to the active note;
- the copy button copies the list as links;
- the pause button stops following the active note.

The score is the cosine similarity between notes. It ranks the results of one note, but it has no absolute meaning and is not comparable from one note to another.

## How it works

- **Text**: each note is read through Obsidian (the cached content and metadata cache). The front matter is dropped. Code blocks and embedded queries (Dataview, Tasks, Bases) are left out; links are replaced by their displayed text.
- **Passages**: the text is cut at headings into passages of up to 256 tokens, with an overlap of 32. Each passage carries its heading path.
- **Note vector**: the passages and the title (with aliases) are embedded by the model in a background worker. A note's vector is 20 % title and 80 % the mean of its passages, weighted by length.
- **Incremental**: notes are re-indexed when their content changes (content hash, two seconds after the last change), renamed or deleted. The active note goes first, then the most recently modified.
- **Languages**: multilingual models put notes of one language closer together whatever their topic. Each note's language (French or English) is guessed from its common words, and vectors are centred on the mean of the notes of their language before related notes, search, the landscape and the explorer; queries and axes too. The stored vectors are unchanged, so nothing is indexed again. Measured on the 479 Wikipedia notes of the test vault: topic purity of the 10 closest notes 0.663 → 0.687, notes in the other language among them 46 % → 52 %.
- **Search**: passages by meaning and words (BM25, accents folded, French and English stop words), merged by rank (reciprocal rank fusion).
- **Storage**: vectors are kept in IndexedDB on this device. They are not in your vault and not synced. Changing the passage length, the title weight or the code-block option rebuilds the index.

## Measured

- **Indexing**: in Obsidian 1.15.1 (Linux, one core for the worker), 480 Wikipedia introductions in French and English (about 185 words each) took about 4 minutes, roughly 2 notes per second.
- **Reload**: after a reload, the index was ready in 2.2 s without recomputing anything.
- **Model quality**: see spike S2 in [semantic-atlas-core](https://github.com/SemanticAtlas/semantic-atlas-core/tree/main/spikes/s2-quality). The model is close to blind to language: a French note and an English note on the same subject are neighbours.

## Limits of this version

- Indexing a large vault takes time: about 3 notes per second with granite on a computer, so 20,000 notes take about 2 hours; Qwen3 is about 10 times slower. It runs in the background and can be paused.
- **Mobile**: indexing is off by default (memory and battery). Sharing a desktop index is optional; see below.
- **Related notes view**: pinning or hiding a result is not available yet.
- **Search**: no stemming yet.

## Phones and tablets

By default the index does not run on phones and tablets (memory and battery). Two ways to use it there:

- **Share the index from a computer** (setting **Share the index with my phones and tablets**, off by default): a minute after indexing, the computer writes a snapshot of the index into a visible folder of the vault (**Semantic Atlas** by default; JSON files of at most 4 MB, about 0.65 KB a note). It contains note paths, content hashes and vectors in 8-bit precision, but not note text. Your sync brings it to the other devices. A device without the model reads it, read-only: related notes (without passages), the landscape and the explorer work, and search by words is widened by meaning (the notes closest to the best word matches). Interest axes need the model and are not available there. With Obsidian Sync, turn on the sync of other file types. **Write now** writes it at once. Clearing local plugin data does not delete the shared folder; remove it from the vault separately if no longer needed.
- **Index on the device** (setting **Index on phones and tablets**): the model is downloaded there too (about 129 MB) and the device indexes on its own.

Measured on 516 notes: snapshot of 337 KB written in 0.1 s; related notes read from it match the full index.
