# Architecture

## Process boundaries

`electron/main.cjs` owns the native window, file dialogs, export jobs and the active vault. A sandboxed renderer receives a narrow API through `electron/preload.cjs`. IPC verifies the sender and main frame. The renderer has no Node integration; external navigation and new windows are restricted.

`electron/vault.cjs` implements filesystem operations. Paths are scoped to the selected real vault root, including symlink/junction checks, Windows device names, alternate data stream syntax and hidden-directory restrictions. Mutations are serialized. Saves compare the current file hash, record a local revision, stage content in the destination directory, sync and rename. This reduces incomplete writes but does not provide an operating-system-level compare-and-swap against other processes.

## Moves and recovery

`electron/revisions.cjs` stores up to 60 snapshots in each path's history directory. Moving a note through Iridium transfers the whole directory to the destination key. The original snapshot bytes remain intact and the history API returns the current path. For folders, the vault enumerates individual files before moving anything. An unrelated history already at a destination is kept separately under `.iridium/history/retired-*` to avoid offering someone else's revisions for the new file.

Renames, moves to trash and restores share a transaction journal. It records the source, destination, history transfers, planned link rewrites, pending revision IDs and changes to settings. Removing the journal commits the operation. If a step fails, rollback reverses the transfers, removes provisional snapshots and restores only content that still matches the transaction. Startup handles interrupted operations and journals from earlier versions. Trashed history lives alongside the recoverable content until restoration. Restore refuses an occupied destination.

The vault cannot infer moves performed outside Iridium or reconstruct history mappings for pre-upgrade renames. An external process can also race the final filesystem replacement.

## Indexing and rendering

`electron/indexer.cjs` scans the vault in a worker thread with up to 32 concurrent file reads. It skips hidden paths, `node_modules` and symbolic links. Each time the vault opens, the worker reads every Markdown file under 5 MiB and computes a SHA-256 hash of its UTF-8 text. This catches edits made while the vault was closed, even when the file size and modification time stayed the same.

`electron/disk-index.cjs` uses the hash to look up frontmatter properties, tags, headings and word counts. Identical notes can share these fields across folders and moves. `index-utils.cjs` derives task lines and link offsets from the current Markdown on every read. The worker resolves links against the current file paths using the same rules in `resolve.mjs` as the renderer and rename planner.

The first hexadecimal digit of each hash selects one of 16 JSON files, each limited to 4 MiB. The worker checks the format version, checksum and record structure, prunes unused hashes and replaces changed files via a temporary file and rename. Concurrent instances may replace each other's cached entries. A missing or damaged entry triggers parsing from Markdown. If the cache location is unsafe or a write fails, indexing continues in memory. Checksums detect accidental damage. Someone who can rewrite the cache and checksum can still change displayed metadata. **Rebuild vault index** bypasses both caches and regenerates the index from the saved files.

Windows uses a recursive filesystem watcher on the vault root. Chokidar is the fallback. The service groups notifications over 340 ms, ignores internal paths and queues changes received during a refresh for another pass. For edits to known files the worker rereads the affected paths, reuses the link resolver and sends only changed entries and notes. `index-update.mjs` merges them without mutating previous snapshots. Changes in file membership trigger full link resolution and snapshot transfer. Within a session these scans can reuse parsed notes in memory when size and modification time match.

## On-demand text and search

The main process and renderer receive note metadata, including hashes, tasks, link offsets, headings and properties. The worker discards the original Markdown string after parsing. It clones the metadata so slices captured by regular expressions cannot keep a whole source string alive. The rename planner decides which destinations need rewriting using the original link text in the metadata. Only then does it read the affected notes and compare their hashes before staging a move.

`electron/search.cjs` builds an in-memory Bloom filter of lowercased three-character sequences for every indexed note. Each filter uses 64 to 4,096 bytes and stays in the worker. Missing sequences can rule out a match. Possible body matches and queries shorter than three characters require checking the actual file. The worker verifies the current hash and skips files that changed before the next refresh. Titles, tags, paths and task fields can often answer queries directly.

`src/useVaultSearch.ts` debounces input for 130 ms, ignores superseded results and refreshes when note metadata changes. The worker checks up to 16 files and 8 MiB of indexed source bytes per batch. It stops superseded searches between batches. Results include paths, titles and snippets capped at 160 characters. Finding a 201st match marks the list as truncated.

## Workspace and editing

`src/panes.ts` manages a binary tree of right and downward splits. Each leaf owns tabs, an active path, a view mode and two navigation stacks of up to 100 visits each. `electron/layout.mjs` validates the tree in both processes, limits it to eight panes, and maps paths through moves and trash. Flat tabs remain available for compatibility. The current layout and named workspaces share the same format.

`src/PaneTree.tsx` computes bounds for each leaf and divider, rendering editors as siblings with stable keys. Splitting a pane or merging its neighbor therefore leaves the original editor mounted. `WorkspacePane.tsx` renders each tab bar and document view. `App.tsx` directs commands and sidebar actions to the focused pane. `Preview.tsx` sanitizes Markdown with DOMPurify, renders math and Mermaid and resolves heading anchors within its own pane.

`src/useDocuments.ts` shares a draft, pending reads and save queue per path across panes. It invalidates pending reads after the last tab closes and keeps conflicts for different notes in a queue. Vault changes and shutdown wait for writes. `Editor.tsx` forwards exact CodeMirror changes between views of the same document. Receiving editors map their selections through these changes and clear stale undo history on deletions or replacements. `TaskView.tsx` groups saved tasks by note. Each task edit checks the source line and expected hash before writing.

Clean documents are released when they are no longer visible. Drafts remain available across panes until saved. Task edits load the source on demand and check its hash before changing a marker. `src/embeds.ts` discovers Markdown embeds during rendering, reuses visible drafts and deduplicates reads. Each preview or export limits nested expansion to two levels, 32 occurrences and 8 MiB of source, with four simultaneous reads at most. Backlink cards request short excerpts on hover or keyboard focus.

## Graph and large lists

`src/graphModel.ts` computes degrees and filters all notes in scope. It centers the selected local note or the most connected global note, then distributes the remaining notes around it. It samples up to 3,200 overview edges deterministically. Selection recomputes neighbors from the complete links, highlights all neighboring nodes and draws up to 3,200 connecting lines. `src/graphPaint.ts` batches canvas drawing, skips offscreen dots and places up to 36 non-overlapping labels. For scopes of 120 notes or fewer, individual buttons provide keyboard access. Larger graphs use the filter input and canvas for keyboard navigation.

The explorer renders a scrolling window of rows. Backlinks, outgoing links and graph sidebar results render in pages. The worker still reads every eligible Markdown file at startup. Structural changes still send a complete metadata snapshot. Broad searches and very large graphs can require work proportional to the vault size.

## Data

- `.md`: user-authored Markdown and YAML frontmatter.
- `.canvas`: JSON nodes/edges, compatible with a basic subset of JSON Canvas.
- `.base`: Iridium's small YAML collection schema.
- `.iridium/settings.json`: appearance, folders, tabs, bookmarks, workspaces and declarative extensions.
- `.iridium/index-v1/` contains disposable plaintext metadata. It can include sensitive frontmatter and headings. The cache omits full note bodies, task records and link offsets.
- Other `.iridium` files: revisions, recoverable trash and rename transaction records.
- Windows application-data directory: recent vault registry; sample workspace if created.

## Packaging

Vite bundles the renderer. Electron Builder packages the main process and production dependencies into ASAR and creates a Windows x64 portable launcher and MSI. Browser libraries ship inside the renderer bundle. The application is unsigned and uses original Iridium icon artwork.

No proprietary implementation or extracted application assets are included. Analysis of the reference informed observable workflows; the implementation is independently written.
