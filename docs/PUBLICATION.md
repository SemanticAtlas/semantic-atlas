# Publication checklist

This is the release runbook for the first Obsidian community submission, not a claim that the plugin has been approved. The [specification](SPEC.md#10-plan-de-phases-révisé) also calls for a website and ten screenshots.

## Before release

- [ ] Review the [developer policies](https://docs.obsidian.md/Developer+policies) and [plugin submission requirements](https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins); check the README declarations against the release.
- [ ] Resolve policy questions with the directory reviewers: the policy prohibits installing or updating a plugin or its dependencies. The optional model download fetches data weights, not executable plugin code, but its treatment under that policy must be confirmed. Likewise disclose the bundled, compressed WebAssembly and its reproducible sources; do not assume the automated scan will accept it.
- [ ] Run `just check` on the release commit and review any warnings. Check that the release version matches in `package.json`, `manifest.json` and `versions.json`, and that the identifier and name are still available in the directory.
- [ ] Exercise installation, model consent and offline import, indexing, the views, optional language-model consent, data clearing and reload in Obsidian. Check both desktop and mobile, including a shared index and a locally indexed device; record the app and OS versions and any limitations. The declared minimum Obsidian version also needs verification.
  - Desktop smoke check: Obsidian **1.11.4**, Linux with software rendering, synthetic 25-note vault. Model consent and download, indexing, analysis, related notes, link graph, landscape and explorer in 2D and 3D worked. This does not cover offline import, reload, data clearing, language-model consent, mobile or physical GPU compatibility.
  - Mobile partial check: Obsidian **1.15.1**, Pixel 10, Android **17**, synthetic 85-note vault. A desktop index snapshot loaded read-only; the link graph, landscape, explorer, 2D, 3D and free physics rendered. The link graph's expanded view and zoom controls were checked, including zoom in and out with injected two-finger touch events; manual gestures have not been checked. This does not cover local indexing, model consent, other touch interactions, data clearing, language-model consent or iOS. The 3D view had a grey background in the dark theme.
- [x] Prepare five desktop screenshots at **1200 × 800**. On 2 December 2026 the desktop selection and the landscape, timeline, structure, question, source-review, statistics and related-note images were recaptured in Obsidian 1.15.1 on Linux using a synthetic 85-note vault; no private notes are included. The model-consent image is from an earlier demonstration capture.
- [x] Prepare mobile screenshots at **900 × 1600** from the real mobile application, using an expendable vault with publishable content. On 2 December 2026 the [`screenshots/mobile/`](screenshots/mobile/) images were refreshed on the Pixel 10 with the synthetic 85-note vault and a read-only index snapshot. They cover the link graph, expanded graph, explorer, 3D, free physics, landscape map, groups, timeline and focused connections in 2D and 3D. The landscape map and focused-connection images show the combined map; the explorer, 3D and free-physics images show the preceding interface. The original 1080 × 2424 captures were scaled without distortion, padded in black and had the status bar masked. The directory accepts JPEG, PNG or WebP up to 5 MB each.
- [ ] Update the [website repository](https://github.com/SemanticAtlas/semanticatlas.github.io) and its privacy page to match the release, add the verified screenshots, and check its build and deployment. The website is maintained separately.
- [ ] Review release notes and licensing, including the bundled WebAssembly and downloaded model attribution. The embedded multithreaded WebAssembly is gzip-compressed and base64-encoded at build time; its source and build scripts are in [semantic-atlas-engine](https://github.com/SemanticAtlas/semantic-atlas-engine), not downloaded at runtime.

## Release and directory

Follow the current [official submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin); do not rely on an old pull-request-based process.

1. Commit and push the reviewed release version to the default branch. The directory reads its manifest from that branch.
2. Push a tag exactly matching the manifest version (`x.y.z`). The release workflow builds, checks the size, attests `main.js` and `styles.css`, and creates a **draft** release with `main.js`, `manifest.json` and `styles.css`. Review its assets, attestation and release notes, then publish it.
3. Sign in to [community.obsidian.md](https://community.obsidian.md), connect the GitHub account and add the repository under **Plugins → New plugin**. Choose the owner and review the required policy and support commitments.
4. On the entry, **Review branch → Run preview scan** can scan a branch, tag or commit before a release. Review its results as well as the release scan, correct errors, and complete publication through the directory. Record the results; a local lint pass is not the directory scan or an approval. Address subsequent feedback with a new version and release. Add screenshots in **Edit listing**.

## Current blockers

No plugin release or directory submission has been created as part of this preparation. On 2026-12-01, `semantic-atlas` and `Semantic Atlas` did not appear in the published community-plugin list; verify again at submission. Mobile verification beyond the partial check above, minimum-version verification, website synchronization with the actual release, the directory scan, the model-download policy question and release review remain to be completed. The directory requires an Obsidian account linked to an authorized GitHub account.

The link graph still lacks semantic springs, cluster cohesion and projection anchoring described in the target specification. These are development gaps, not completed publication features.
