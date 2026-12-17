# Iridium's future

[What ships today](README.md) · [Feature limits](docs/FEATURES.md) · [Measurements](docs/VALIDATION.md)

Imagine opening a decade of field journals on a train with no signal. Yesterday's unfinished paragraph is ready to edit. A map shows every place you heard a bittern. Selecting one point brings up the original recording, the notebook page and a later correction. You can turn the observations into a report, leave the private locations out, and take the whole collection to a different editor.

That's the direction. Everything below is a proposal. The checkboxes are a working backlog, with room to change the order after people use Iridium.

## Where to pick up next

Start with one of these small, independently useful changes. Close each with a regression test, an updated user guide and a short note about what changed.

| Order | First change                                        | How to tell it works                                                                                                                                      |
| ----- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Open the last visible note before indexing finishes | Type immediately on a cold open of the 4,000-note fixture. Finish the scan and confirm the draft, selection and disk contents are intact.                 |
| 2     | Explain a failed save and make recovery easy        | Simulate a full disk, a locked file, a permissions change and an external delete. Preserve the draft through a retry, a copy to a new file and a restart. |
| 3     | Make search useful across repeated sessions         | Save a query, pin it beside a note, change a matching file externally and return tomorrow to fresh results.                                               |
| 4     | Expand Markdown compatibility one fixture at a time | A task inside an ordered list or blockquote toggles only its own marker. A reference link keeps its label and title through a folder move.                |
| 5     | Ship a release people can verify                    | Build from a clean checkout, verify the published hashes, then test installation, upgrade and removal on a disposable Windows machine.                    |

### First build session — open a vault progressively

- [ ] Record time to first readable note, first editable note, search readiness and complete link resolution separately. Keep the existing benchmark as a baseline.
- [ ] Restore the saved pane tree and read visible tabs directly from the chosen vault. Handle missing files with a useful empty pane.
- [ ] Show indexing progress in the status bar. Mark search, tasks and backlinks as incomplete until their indexes are ready. Allow cancellation and switching vaults.
- [ ] Keep link-rewriting moves behind a completed index. Queue filesystem changes during startup and reconcile them before declaring the vault ready.
- [ ] Test a slow disk, a corrupt cache, a rapid vault switch, a file edited during startup and closing the last window mid-scan. Late results must never replace a newer draft or land in another vault.
- [ ] Compare five cold and warm runs on the same PC. Aim for an editable note within two seconds on the existing fixture. Record misses as well as wins.

## A workspace that remembers how you work

- [ ] Restore the caret, selection, scroll position, folded headings and reading mode per tab. Reattach a selection by surrounding text if the file moved underneath it.
- [ ] Drag a pane into its own window. Let two windows edit the same draft through one save queue. Test closing them in both orders.
- [ ] Add a focus mode, a narrow writing column and a keyboard-only route through every dialog. Restore focus to the exact invoking control.
- [ ] Let a saved workspace open a combination such as today's note, unfinished project tasks and yesterday's graph. Resolve dates at opening time.
- [ ] Add quick capture from a global shortcut. Write to a local inbox with a timestamp and optional source URL, even when no main window is open.
- [ ] Build a command editor for remapping shortcuts. Flag conflicts before accepting a binding and provide a one-click reset.

## Find the thought you almost remember

- [ ] Add a query builder with live examples, date ranges and property filters. Show which terms matched and jump to the exact line.
- [ ] Give large result sets a next page, a stable ordering and a way to refine results without losing the current position.
- [ ] Preview unlinked mentions and proposed aliases. Let a reader accept one occurrence at a time, including when multiple notes share a name.
- [ ] Let two selected notes answer “How are these connected?” Show the shortest path with the actual sentences containing each link.
- [ ] Add a time slider to the graph. Compare which connections existed before and after a project milestone using available revisions. Label gaps where history is missing.
- [ ] Group dense regions by folder or tag, zoom into a group and inspect its full neighborhood. Provide the same exploration through a navigable text list.
- [ ] Build a “rediscover” view for neglected notes related to the current one. Explain each suggestion with shared tags, links or source phrases.

## From raw material to finished work

- [ ] Turn a selection into a new note with a backlink and a reversible edit. Let writers merge duplicate notes after previewing every changed link.
- [ ] Support heading and block references that survive a heading rename. Preserve anchor spelling, whitespace, aliases and Windows line endings in untouched text.
- [ ] Add a reference shelf for PDFs and local documents. Capture a quotation with a page number and reopen the exact passage from a footnote.
- [ ] Link voice notes to timestamps. Offer opt-in offline transcription with editable speaker names and links back to the recording.
- [ ] Turn a canvas selection into an outline and rearrange sections as cards. Preserve unsupported canvas fields when saving.
- [ ] Let a writer assemble a long manuscript from many small notes. Preview the table of contents and unresolved references, then export an accessible HTML book or EPUB.
- [ ] Introduce a static site export with an explicit page checklist. Preview private backlinks, attachment paths, metadata and broken links before writing the output folder.

## Projects that live inside ordinary notes

- [ ] Give tasks optional due dates, recurrences and dependencies using a documented Markdown convention. Preview exactly what will be written.
- [ ] Build a weekly review that finds open loops, decisions and completed work across daily notes. Every item should link to its source line.
- [ ] Add calendar, board and timeline views over the same properties used by a collection. Dragging a card should show the planned property change and support undo.
- [ ] Support reusable templates with typed prompts, safe defaults and a preview. Keep templates portable as text files.
- [ ] Add a local map view for notes with coordinates and dates. Keep precise locations private by default when exporting a field journal.

## Trust, recovery and scale

- [ ] Make a recovery center for interrupted writes, conflict copies, orphaned revisions and trash. Show a side-by-side diff before restoring.
- [ ] Reproduce the historical intermittent checkbox save failure under file locks and competing writers. Record the failing operation and error code locally, with note text excluded from diagnostics.
- [ ] Detect likely external moves. Present ambiguous matches for confirmation before transferring history, especially for duplicate or empty files.
- [ ] Offer verified backups that include attachments and optional revision history. Restore into a separate folder and compare hashes before replacing anything.
- [ ] Add a dry-run vault health report for broken links, duplicate names, missing attachments and unreachable notes. Export the report locally and make every proposed repair reviewable.
- [ ] Measure 10,000, 50,000 and 100,000 notes across nested directories, multilingual text, large attachments and dense links. Track peak memory across processes, typing latency and disk reads.
- [ ] Improve keyboard access, screen reader announcements, text scaling, high contrast, reduced motion, right-to-left text and input method support. Include real user testing.
- [ ] Build a signed Windows release and a documented rollback path. Add opt-in update checks once an upgrade can recover safely from an interrupted download.
- [ ] Test macOS and Linux on real filesystems before announcing support. Exercise filename collisions, case sensitivity, watchers and native shortcuts.

## Bigger experiments, each with an exit hatch

- [ ] **A pocket field notebook.** Start with offline capture and a read-only mobile viewer. Add editing after round trips preserve links, filenames and attachments.
- [ ] **Private device sync.** Begin with two local test folders and a conflict simulator. Exercise rename-versus-edit, delete-versus-edit, offline devices and lost keys before handling a real vault.
- [ ] **A shared research table.** Invite a collaborator to one collection, keep unrelated notes private and show exactly which linked files would be shared. Support revocation and an export of contributions.
- [ ] **An optional local research assistant.** Answer questions over selected notes with clickable passages and an explicit “insufficient evidence” result. Show edits as a diff. Keep remote providers off unless deliberately configured.
- [ ] **A small extension platform.** Start with declarative commands, documented events and a versioned API. Require explicit capabilities for writing files or contacting a network. Provide a safe startup mode with extensions disabled.
- [ ] **A time capsule.** Export a self-contained reading copy with attachments, a searchable index, a manifest and instructions a future reader can use without Iridium.

## How to choose the next project

Keep plain files readable outside Iridium. Make consequential changes previewable and recoverable. Measure improvements on repeatable fixtures. When a feature requires a service, preserve a useful offline path. Keep exports explicit about what leaves the vault.

When returning to this list, pick one workflow that felt slow or fragile in actual use. Record the smallest example that reproduces it, choose a measurable outcome and ship that slice first. Move completed work into the feature guide and release notes so this file stays useful.
