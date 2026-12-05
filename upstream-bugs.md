# Upstream bugs

Bugs found in third-party services or tools while building the plugin, with our workaround and their reporting status.

## Obsidian community directory: some relative README links are not rewritten

- **Where**: the plugin page of the community directory (`community.obsidian.md/plugins/semantic-atlas`), which renders the README. Seen on 2026-12-05 with version 0.3.0.
- **Effect**: most relative links become `https://github.com/semanticatlas/semantic-atlas-obsidian/blob/HEAD/…` (for example `docs/SEMANTIC-INDEX.md` in a quoted list), but `[the specification](docs/SPEC.md)` and `[changelog](CHANGELOG.md)`, in a quoted paragraph of the same block, stay relative and lead to pages of the directory that do not exist.
- **Workaround**: absolute GitHub URLs for these two links in the README.
- **Status**: not reported yet.
