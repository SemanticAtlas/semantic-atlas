# Publication checklist

This is the release runbook for the first Obsidian community submission, not a claim that the plugin has been approved. The [specification](SPEC.md#10-plan-de-phases-révisé) also calls for a website and ten screenshots.

## Before release

- [ ] Review the [developer policies](https://docs.obsidian.md/Developer+policies) and [plugin submission requirements](https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins); check the README declarations against the release.
- [ ] Run `just check` on the release commit and review any warnings. Check that the release version matches in `package.json`, `manifest.json` and `versions.json`, and that the identifier and name are still available in the directory.
- [ ] Exercise installation, model consent and offline import, indexing, the views, optional language-model consent, data clearing and reload in Obsidian. Check both desktop and mobile, including a shared index and a locally indexed device; record the app and OS versions and any limitations. The declared minimum Obsidian version also needs verification.
  - Desktop smoke check: Obsidian **1.11.4**, Linux with software rendering, synthetic 25-note vault. Model consent and download, indexing, analysis, related notes, link graph, landscape and explorer in 2D and 3D worked. This does not cover offline import, reload, data clearing, language-model consent, mobile or physical GPU compatibility.
- [x] Prepare five desktop screenshots at **1200 × 800**. The selection in [`screenshots/desktop/`](screenshots/desktop/) is `link-graph.png`, `explorer.png`, `space-3d.png`, `physics.png` and `clusters.png`. They were captured from Obsidian 1.15.1 on Linux using a 1200 × 800 desktop viewport and a synthetic 85-note vault; no private notes are included. Related-notes and model-consent screenshots from an earlier 25-note version are also available.
- [ ] Prepare five mobile screenshots at **900 × 1600** from the real mobile application, using an expendable vault with publishable content. Record the device, app version and vault used. Do not represent an untested device or unavailable view as working. The directory accepts JPEG, PNG or WebP up to 5 MB each.
- [ ] Update the [website repository](https://github.com/SemanticAtlas/semanticatlas.github.io) and its privacy page to match the release, add the verified screenshots, and check its build and deployment. The website is maintained separately.
- [ ] Review release notes and licensing, including the bundled WebAssembly and downloaded model attribution. The embedded multithreaded WebAssembly is gzip-compressed and base64-encoded at build time; its source and build scripts are in [semantic-atlas-engine](https://github.com/SemanticAtlas/semantic-atlas-engine), not downloaded at runtime.

## Release and directory

Follow the current [official submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin); do not rely on an old pull-request-based process.

1. Commit and push the reviewed release version to the default branch. The directory reads its manifest from that branch.
2. Push a tag exactly matching the manifest version (`x.y.z`). The release workflow builds, checks the size, attests `main.js` and `styles.css`, and creates a **draft** release with `main.js`, `manifest.json` and `styles.css`. Review its assets, attestation and release notes, then publish it.
3. Sign in to [community.obsidian.md](https://community.obsidian.md), connect the GitHub account and add the repository under **Plugins → New plugin**. Choose the owner and review the required policy and support commitments.
4. On the entry, **Review branch → Run preview scan** can scan a branch, tag or commit before a release. Review its results as well as the release scan, correct errors, and complete publication through the directory. Record the results; a local lint pass is not the directory scan or an approval. Address subsequent feedback with a new version and release. Add screenshots in **Edit listing**.

## Current blockers

No plugin release or directory submission has been created as part of this preparation. Mobile screenshots and verification, minimum-version verification, website synchronization, the directory scan and release review remain to be completed. The directory requires an Obsidian account linked to an authorized GitHub account.

The link graph still lacks the explorer's other colour and size variables, semantic springs, cluster cohesion and projection anchoring described in the target specification. These are development gaps, not completed publication features.
