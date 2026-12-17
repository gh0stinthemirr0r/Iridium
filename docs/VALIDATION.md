# Iridium validation

## 0.4.0 on Windows x64, 17 December 2026

On Node 24.22.2, `npm run check` passed 108 unit and integration tests, the TypeScript and Vite build, and four Electron UI suites. The desktop tests used temporary vaults and profiles. Vite still reports large JavaScript chunks.

| Scenario           | What the tests checked                                                                                                                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading and saving | Full and incremental snapshots omit Markdown bodies and worker search filters. Renames read only notes requiring link edits and stop if the source has changed. Desktop tests cover tasks, templates, exports and editing.                    |
| Search             | Tests exercise title and body queries, metadata filters, negation, Unicode, false positives, cancellation, truncation, changes on disk and filesystem notifications.                                                                          |
| Embedded notes     | Tests cover nested relative paths, cycles, read limits, draft precedence, stale responses and unavailable targets. A desktop test edits a note in one pane and checks its embedded copy in a second pane before and after closing the source. |
| Graph              | Model tests use 10,000 notes and verify neighbor lookup beyond the drawn sample. A desktop fixture with 421 notes and 3,360 links exercises canvas selection, pointer zoom, keyboard navigation, tag filters and discovery of isolated notes. |

### Packaged desktop comparison

The [0.3.0 desktop benchmark](benchmarks/desktop-030.json) and [0.4.0 desktop benchmark](benchmarks/desktop-040.json) each ran once on the unpacked Windows x64 application. Each run used a fresh profile, a 1,440 × 960 viewport and 4,000 distinct synthetic Markdown files totaling 33,003,943 bytes. Both versions indexed all 4,000 notes, found 4,000 tasks and resolved 4,000 links.

| Measurement                                     |            0.3.0 |           0.4.0 |
| ----------------------------------------------- | ---------------: | --------------: |
| Startup to the Welcome heading                  |        15,809 ms |       12,278 ms |
| Serialized snapshot                             | 36,105,444 bytes | 2,336,561 bytes |
| Full note text in snapshot                      | 33,003,943 bytes |         0 bytes |
| Reading view, retained renderer JavaScript heap |         42.50 MB |         9.45 MB |
| Graph view, retained renderer JavaScript heap   |         47.77 MB |        10.03 MB |
| Graph opening                                   |           731 ms |           91 ms |
| Graph filtering to one result                   |            63 ms |           22 ms |
| DOM elements inside the graph                   |           16,032 |              32 |

The benchmark sampled the renderer's JavaScript heap after forced garbage collection. Values use decimal MB and exclude the main process, worker, GPU, native memory and peak usage. UTF-8 JSON size estimates how much snapshot data crosses process boundaries.

Graph timings include two animation frames after the graph or filtered result was ready. Version 0.3.0 drew all 4,000 links. Version 0.4.0 drew a sample of 3,200 while retaining exact counts and neighbor queries. System load and filesystem caching affect timings. Both builds read every eligible file on startup.

### 10,000-note service check

The [0.4.0 service benchmark](benchmarks/benchmark-040.json) uses smaller notes and excludes Electron startup and rendering. Packaging ran in parallel. The first scan took 3,913 ms and reopening took 3,576 ms. The worker reused metadata for all 10,000 files and resolved all 10,000 links. The first save and reindex took 59 ms. Five subsequent saves had a median of 46 ms.

| Search                          | Result                                 | Worker time |
| ------------------------------- | -------------------------------------- | ----------: |
| Filename                        | One matching file                      |       23 ms |
| Phrase unique to an edited file | The edited file                        |       24 ms |
| Common phrase                   | 200 results with the overflow flag set |      112 ms |

The search timings exclude the delay while the UI waits for typing to pause. Short queries, common three-character sequences and large files can require more disk reads.

### Windows release checks

`npm run test:packaged` exercised the unpacked application. It passed checks for worker startup, metadata snapshots, body search, task completion, pane changes, revisions, trash, index rebuild, graph rendering and HTML, PDF and ZIP exports. All 16 files under `electron` and all 271 under `dist` matched their copies in the application archive.

Electron Builder produced both unsigned x64 packages from the tested build. The portable launcher's embedded executable and archive matched the unpacked files by SHA-256. The verification script checked versions, MSI metadata, payload sizes and the SHA-256 manifest. The [0.4.0 release](https://github.com/gh0stinthemirr0r/Iridium/releases/tag/v0.4.0) provides the Windows downloads and checksums.

Runtime testing used the unpacked executable. The MSI installation flow and portable launcher were not run for 0.4.0. The reading-view save failure seen once in 0.3.0 did not recur. Its cause remains undetermined.

### Scope and limits

- Indexing and automatic link rewrites cover Markdown files smaller than 5 MiB. The text editor accepts files up to 10 MiB. Structural changes send a full metadata snapshot.
- Revision transfer covers moves through Iridium. Undo history belongs to a mounted editor and resets when another view removes or replaces text. Another program can still modify a file between the last comparison and replacement.
- The tests used local Windows storage. They do not cover long-running sync, network drives, fresh installations, other machines, real microphones, assistive technology, hosted or mobile workflows, or every Unicode, large-media and Obsidian-format edge case. See [feature coverage](FEATURES.md) for implementation limits.

## Reproducing the checks

Run these commands from the project root on Windows x64 with Node 24. The desktop benchmark uses the unpacked application created by the packaging step.

```powershell
npm ci
npm run check
npm run package
npm run test:packaged
node scripts/benchmark.cjs
node scripts/benchmark-desktop.cjs --packaged
```

## Historical results

### 0.3.0 on Windows x64, 17 December 2026

The final `npm run check` on Node 24.22.2 passed 82 automated tests, the TypeScript and Vite production build and three Electron suites. Vite reported large JavaScript chunks.

| Area           | Evidence                                                                                                                                                                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metadata index | Reopening detected offline edits even with matching file sizes and modification times. Tests exercised damaged pages, unsafe cache locations, concurrent access, shared content, manual rebuilds and attempts to supply false link offsets or task lines.                                            |
| Revisions      | Tests covered rename chains, folder moves, link rewrites, reused names, trash and restore, older journals and recovery from interrupted transfers.                                                                                                                                                   |
| Workspace      | Tests checked legacy settings, malformed layouts, navigation limits, tab movement and nested merges. Desktop checks covered shared drafts, independent undo, F6, dragging tabs, named layouts, restart, simultaneous conflicts and undo after splitting and merging.                                 |
| Windows app    | The unpacked executable passed startup, renderer isolation, ASAR worker indexing, split and merge, task completion, rename and trash with revisions, index rebuild, graph rendering and HTML, PDF and ZIP exports. All 15 files under `electron` and 271 under `dist` matched their packaged copies. |

One earlier run during packaging showed **Save needs attention** after a reading-view checkbox change. Three consecutive reruns of the suite passed. Another check completed 160 successive checkbox saves with concurrent refreshes and 16 index rebuilds. The smoke test gained diagnostics for the on-disk edit, revision count and visible errors.

Electron Builder created both unsigned Windows x64 packages from the same unpacked build. The portable launcher's executable and archive matched the unpacked files by SHA-256. The verification script checked executable versions, MSI properties, payload sizes and both checksums. Runtime testing used the unpacked executable. The MSI and portable wrapper were not run.

The [0.3.0 service benchmark](benchmarks/benchmark-030.json) opened a new 10,000-note vault in 4,383 ms. After six saves and a service restart it reopened in 4,142 ms with 10,000 disk hits, zero metadata parses and all 10,000 links resolved. The first save and reindex took 88 ms. The following five took 56, 52, 55, 52 and 53 ms, with a median of 53 ms.

This single service run excluded window startup, rendering, memory use and large graphs. Reopening still involved file reads, hashing and source-derived link and task parsing. Version 0.3.0 retained the full indexed Markdown in the renderer.

### 0.2.0 on Windows x64, 17 December 2026

`npm run check` passed 47 automated tests, the TypeScript and Vite production build and two Electron suites on Node 24.22.2. The build reported large JavaScript chunks.

| Scenario                   | Evidence                                                                                                                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tasks and reading view     | The suite checked checkbox locations around fenced examples, frontmatter, display math and embedded notes. It completed and reopened a nested task, located its source line and verified the CRLF file byte for byte. |
| Moves and recovery         | Rooted links, duplicate names, aliases and Markdown titles survived moves. Simulated disk failures rolled back paths and settings. Recovery skipped unrelated changes and missing files.                              |
| Editor and vault lifecycle | Tests covered revision binding, review of a second external edit, deletion, recreation, immediate shutdown, tab restoration and resetting navigation on vault switches.                                               |
| Index and file watching    | Editing one file updated only that note. Changing paths or index eligibility refreshed the note set. The Windows watcher detected external edits, folder moves and deletions and ignored hidden files.                |
| Invalid data               | Invalid canvas and collection files remained editable in source view. Canvas operations preserved unrelated fields. Invalid configuration entries left usable settings intact.                                        |

The unpacked app passed version, isolation, ASAR worker startup, task editing, file operations, graph and HTML, PDF and ZIP export checks. The packaged watcher, worker, shared index update logic and main process matched their source files. Both unsigned packages passed version, MSI metadata, payload and checksum verification. No installation was performed.

The service benchmark created 10,000 small Markdown files with one task and one link each. Each run resolved all 10,000 links.

| Implementation during 0.2.0 development            | Cold open | First save and reindex |
| -------------------------------------------------- | --------: | ---------------------: |
| Full snapshot with per-file watchers               |  6,414 ms |               2,011 ms |
| Partial updates with per-file watchers             |  6,285 ms |               1,227 ms |
| Partial updates with the Windows recursive watcher |  6,194 ms |                  48 ms |

These timings came from individual runs under different system loads. Five subsequent saves with the Windows watcher took 36, 43, 38, 41 and 35 ms, with a median of 38 ms. At this stage, revisions stayed under their original paths after renames. Initial and structural scans sent complete snapshots.

### 0.1.1 installer and icon verification

The executable and MSI included the transparent crystal icon. All seven ICO sizes passed alpha-channel checks. The MSI installed on one Windows machine with exit code 0. Checks confirmed uninstall registration, version 0.1.1.0 and desktop and Start menu shortcuts. The installed copy passed startup, renderer isolation, worker indexing, file operations, graph rendering and HTML, PDF and ZIP export checks.

### 0.1.0 on Windows x64, 12 October 2026

The TypeScript and Vite production build passed. All 18 backend tests passed, covering parsing, unsafe frontmatter exclusion, duplicate-link resolution, concurrent writes, save and deletion conflicts, link-aware moves, path boundaries, junctions, trash collisions, injected write failures, revision retention, Windows device names, rollback and interrupted transactions.

The Electron UI suite exercised isolated rendering, authoring and autosave, wiki navigation, backlinks, search, graph, canvas, collections, themes, commands, daily notes, live preview, math, Mermaid, embeds, slides, named workspaces, exports and clean shutdown. It captured no renderer exceptions.

Playwright's `firstWindow()` timed out on the packaged build. The packaged tests used Electron's window APIs to check startup, worker indexing inside ASAR, renderer isolation, file operations, graph rendering and HTML, PDF and ZIP exports. These checks covered a subset of the development suite's mouse and keyboard workflows. The unsigned x64 portable build included the Iridium icon and product metadata.

A single 10,000-note service run took 4,081 ms to open and 1,991 ms to save and reindex. It indexed all notes and resolved all 10,000 links. This excluded UI startup, graph rendering and sustained interaction.

At the time of that release, the production dependency audit reported no findings. The development audit reported eight moderate findings in the Electron Builder dependency chain and none rated high or critical. The renderer bundles libraries from development dependencies, so a production-only audit covers only part of the shipped JavaScript. These findings describe the historical dependency set.
