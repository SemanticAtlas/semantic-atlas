# Explorer

The **Map** tab of Landscape brings the explorer and landscape maps together. It shows every analysed note by meaning, with the variables and links you choose. It needs the [semantic index](SEMANTIC-INDEX.md) and an analysis (see [the landscape](LANDSCAPE.md)). Nothing leaves your device. Writing a link or creating an export requires an explicit action.

Open **Landscape → Map**. The existing **Open the explorer** and **Open in the explorer, centred on this note** commands also open this map. In plugin settings, **Ribbon icons** lets you hide the menu or add separate icons for each view.

Opening a note from the explorer keeps that explorer open in its own tab. From the note, use **Return to the semantic explorer** in the editor menu or command palette to return to the same view. The return link lasts while that explorer remains open.

From an indexed open note, choose **Open local semantic graph** in the editor menu, ribbon menu or command palette. It creates a separate sub-map of the note and up to 19 of its closest analysed notes, with its own clusters and layout. It is a snapshot, not a view that automatically follows later notes. It needs at least 10 available notes; the breadcrumb returns to the complete map. **Open local link graph** is separate and follows explicit links around the active note.

When you move from a note or another Semantic Atlas graph to the explorer, the current note is selected. In a local semantic graph, double-clicking a note already open in an editor switches to the complete explorer and selects it; otherwise it opens the note. A notice explains when a filter or the index prevents the note from being shown.

## Focus on a note

Click a node to select it and animate the camera towards it, in 2D or 3D. A closer zoom you chose is retained; reduced-motion preferences are respected. **Show everything** restores the whole map.

The selected note's existing links are highlighted. **Weak semantic connections**, enabled by default, also draws dashed lines to its nearest indexed neighbours that do not already have an explicit link, embed or property connection. Labels show cosine similarity as a percentage (−100 % to 100 %), not a probability that the notes should be linked. The same scores are available in the note panel. They depend on the embedding model; they are not saved to your notes. Turn the option off to hide them. The existing **Suggested** links and their review remain separate. See the [mobile 2D](screenshots/mobile/focus-2d.png) and [3D](screenshots/mobile/focus-3d.png) examples.

## Layouts

- **t-SNE**, **UMAP** and **PaCMAP**: projections of the notes' vectors, computed on your device in a background worker (about 1 to 3 seconds for 500 notes). Each one is computed once per analysis and level; after a new analysis, it starts from the previous map and is aligned on it, so that the map changes little when a few notes change. Above 5,000 notes, a sample is projected and the other notes are placed among their neighbours.
- **Free physics**: a live force simulation (see below).
- **Landscape (forces)** (default in Landscape): the layout from the landscape analysis.

Changing the layout moves the notes smoothly (instantly with reduced motion). Under the toolbar, the **quality of the map** is measured: trustworthiness and continuity (1 is best) and the share of each note's 10 closest notes that stay among its 10 closest on the map. See [METRICS.md](METRICS.md).

> **Reading the map**: close notes are close in meaning. On a t-SNE or UMAP map, the distance between far groups and the size of groups mean little; PaCMAP keeps the layout of far groups only roughly.

## Space (3D)

**View: Space (3D)** shows the notes in three dimensions (t-SNE, UMAP or PaCMAP computed in 3D), with the same colours, sizes, links, cluster names (facing you, fainter when far), card, sub-maps and drift.

- Drag to turn around, Shift-drag (or right-drag) to move, wheel or a two-finger pinch to zoom.
- Choose **Navigation widget** in the map toolbar: off, cube, axes or sphere. The choice is available in both 2D and 3D; the widget itself appears only in 3D. Each follows the camera and can be dragged to orbit. Click a cube face, edge or corner, or an axis marker on the axes and sphere, to look from that direction without changing the target or distance. Curved arrows turn by 45 degrees; the compass points N, E, S and W select the graph's axes (they are not geographic directions). The home button fits the graph and restores its initial orientation. Focus the widget and use the arrow keys or Home for the same actions. The choice, including off, is saved with the view.
- The navigation widget is provided by [Orbit Gizmo](https://github.com/SemanticAtlas/orbit-gizmo), bundled with the plugin at a pinned revision. **Show 3D navigation widget** in plugin settings can hide it globally in all open views; it is enabled by default. When the global setting is off, the toolbar explains why the chosen widget is hidden.
- The 3D controls can show an opaque ground grid extending to the horizon and stars, switch between perspective and orthographic projection, and adjust lighting, appearance and exposure. The ground hides notes and stars on its far side. These settings are kept with the explorer view.
- Notes cast soft approximate shadows on the ground and on other notes, according to the lighting preset. Turn off **Cast shadows** under **3D display** if the extra rendering slows your device; links and labels do not cast shadows. New views use the plugin's performance preset for the initial shadow setting; saved views keep their own choice.
- Use the graph's zoom and expand buttons for an immersive view. Escape or the restore button exits it; the drift button remains available while expanded.
- On the keyboard (click the space first): arrows turn; W and S fly forward and back, A and D left and right, Q and E down and up; + and − zoom; 0 shows everything; J and K select the previous and next note; Enter opens it. The selection keys are configurable in the plugin settings.
- **Free physics** works in 3D too, with the same forces panel (anchored to the projection in three dimensions). Notes cannot be dragged in 3D: dragging turns the view.
- It needs WebGL 2; without it, a message suggests the map in 2D.

The title filter also applies in 3D. 3D is a way to explore: depth hides notes behind others and distances are seen in perspective. The measured quality of the map is shown as in 2D.

![3D semantic map with cluster colours](screenshots/desktop/space-3d.png)

## Free physics

The notes move, repel each other and settle, as in a usual graph view, with the colours, names and halos of the clusters. The simulation runs in a background worker and **stops when it is stable** or when the view is hidden: nothing runs at rest. With reduced motion, only the stable state is shown.

![Semantic map and configurable forces](screenshots/desktop/physics.png)

- **Forces** (panel **Forces**, changes apply at once): centre, repulsion, link springs and meaning springs (each note to its closest notes above a centile of similarity, stiffer for closer notes; 0 turns a kind of spring off, whatever links are shown), link length, **cluster cohesion** (0 to 1: pull towards the cluster's centre), **anchoring to the map** (0 to 1: spring towards the note's place on the chosen projection; at 1 the notes stay on the map of meaning, at 0 only the physics acts), damping, note spacing, halos. **Reheat**, **Freeze** and **Reset**.
- The notes start from the chosen projection (t-SNE by default) and stay anchored to it.
- **Drag** a note to move it; the simulation warms up around it. Hold **Shift** or press long to **pin** it where you drop it.
- **Click** a note to highlight its direct neighbours; double-click to open it.
- Hover a **cluster name** to highlight the cluster, click it to centre the view, double-click it to open its sub-map.
- After a new analysis, notes already placed keep their place and new ones enter at their place on the map.

Measured in the engine's tests (specification, section 8.4): kinetic energy decreasing on at least 95 % of the steps once cool, stable within 300 steps, with every force on; cohesion 0 to 1 lowering the intra / inter cluster distance ratio by more than 30 %; anchoring 1 within 2 % of the map's size.

## Map

- **Colour by**: cluster, folder, main tag (the note's tag used by the most notes), role (core of its cluster, connector, peripheral), bridge (participation coefficient), isolation, precursor, recent activity, date, relevance to the interest axes (when axes are declared), page rank. Numbers use a colour-blind-safe scale by rank; notes without a value are grey and counted in the legend ("no value"), never shown as zero.
- **Size by**: links, page rank, centrality in its cluster, recent activity, or the same size.
- **Legend**: hover an entry to highlight its notes; select it to show them alone.
- **Links shown**: links, embeds, properties and suggested links (dashed), each on or off. With many links, only those of the hovered or selected note are drawn.
- **Navigation**: drag to move, wheel, a two-finger pinch or the zoom buttons to zoom (the pinch also moves the map with the fingers), **Show everything** to fit the map, and **Expand graph** to fill the Obsidian window. Escape or the restore button exits the expanded view. Click a note to select it, double-click to open it. With the keyboard, on the map: arrows move, + and − zoom, 0 shows everything, J and K select the previous and next note (announced), Enter opens it, Escape clears the selection.
- The display choices are saved with the view.

## Card of the selected note

The start of its text, its cluster, role and isolation, its closest notes with their similarity, and its links in and out. Click a name to select it on the map; Ctrl or Cmd-click to open it.

## Export a selection

Select nodes one by one and use **Add selected note** on their cards or in the **Selection** panel. You can also add the drift path. Remove notes individually; the selection remains in this explorer until it closes.

**Create canvas** creates a new Canvas containing file nodes on a grid and directed, existing links between the chosen notes. It does not preserve the current graph positions, semantic-neighbour edges or suggested links. **Create synthesis outline** creates a new Markdown note with source links and short excerpts, not an AI-generated synthesis. Excerpts are the cleaned beginning of each note, excluding front matter. Both are created in the configured new-file folder, with a unique name, without overwriting existing files.

## Suggested links

Pairs of notes close in meaning that are not linked, with their reasons: similarity, words both notes contain (the rarest first), notes linked to both, shared tags, and, on demand, the two closest passages. A pair already two links apart is flagged.

Before ranking them, the score is **checked on your own links**: 20 % of them are hidden, and the panel tells whether the score finds them again better when it also counts shared neighbours and tags than with similarity alone. The combination is used only when it clearly wins (at least 0.02 of AUC, without losing precision); with fewer than about 150 links there is not enough to check, and similarity alone is used. See the core's `docs/LINKS.md` and [METRICS.md](METRICS.md).

Actions:

- **Link** adds a link to the second note on a new line at the end of the first one, in your link format;
- **Add to property** lets you choose which note to update and the property name (default `see also`). It adds a wikilink to a list, preserving existing text values; it refuses duplicates or incompatible property types. You can also click a dashed suggested link on the 2D map to open this dialog. The suggestion panel provides the same action without using the pointer;
- **Not related** and **Ignore** hide the pair.

Your decisions are saved in the plugin's settings (they follow renamed notes) and the pair is never suggested again. Near duplicates are listed in the landscape's quality panel, not here. In a bilingual vault, a note and its translation often come first: link them if you wish.

## Drift

**Drift** walks from the selected note (or a random one), one step every 0.1 to 10 seconds (**Step**); the camera follows smoothly in 2D and 3D (unless reduced motion is enabled). **Walk: Close** follows the most similar unvisited neighbour as before. **Adventurous** chooses at random among less-close unvisited neighbours, falling back to the close walk if needed. The path is listed with the similarity of each step and can be copied as a list of links. The walk style is saved with the view.

## Sub-maps

**Sub-map** maps a part of the vault on its own, with its own clusters, names, layout and suggested links: the cluster, folder or main tag of the selected note, the notes shown (after a filter or a legend selection), or the drift path. A sub-map holds 20 to 2,000 notes, and can be split again. The trail above the map goes back to any level. Sub-maps are computed on demand and not saved; names given by hand apply to the whole vault's clusters only.

## Not yet

Bringing small isolated groups closer and spreading overlapping notes (post-processing of the projections), and WebGL for the 2D map above 2,000 notes come later.
