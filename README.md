<p align="center">
  <img src="assets/icon.png" alt="" width="84" height="84" />
</p>

<h1 align="center">Iridium</h1>

<p align="center"><strong>A local Markdown workspace for Windows.</strong><br/>
Write in plain files, follow connections between notes, and keep the next task beside the work.</p>

<p align="center">
  <a href="https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/Iridium-0.4.0-x64.msi"><strong>Download installer</strong></a> ·
  <a href="https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/Iridium-0.4.0-portable.exe">Portable EXE</a> ·
  <a href="https://github.com/gh0stinthemirr0r/Iridium/releases/tag/v0.4.0">Release notes</a> ·
  <a href="FUTURE_STATE.md">Roadmap</a>
</p>

![A field journal open in three Iridium panes, with a reading view on the left, Markdown source above a checklist on the right, and backlinks in the sidebar](docs/screenshots/panes.png)

Iridium opens a folder of UTF-8 Markdown files as a **vault**. You can use the same files in another editor, work offline, and keep your own backup. No account is required. The desktop app uses Electron, React, TypeScript and CodeMirror.

[Get started](#get-started) · [Explore a vault](#explore-a-vault) · [Keyboard shortcuts](#keyboard-shortcuts) · [Data and recovery](#data-and-recovery) · [Build from source](#build-from-source)

## Get started

Choose a **Windows x64** build from [Iridium 0.4.0](https://github.com/gh0stinthemirr0r/Iridium/releases/tag/v0.4.0). Both downloads are unsigned. You can compare your download against the [SHA-256 checksums](https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/SHA256SUMS-0.4.0.txt) using the [installation guide](docs/INSTALLATION.md).

| Download                                                                                                               | When to use it                                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [Windows installer (.msi)](https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/Iridium-0.4.0-x64.msi) | Install for your Windows user with Start menu and desktop shortcuts.                      |
| [Portable app (.exe)](https://github.com/gh0stinthemirr0r/Iridium/releases/download/v0.4.0/Iridium-0.4.0-portable.exe) | Run without installing. Preferences still use the normal Windows application-data folder. |

### Try a five-minute field journal

1. Open an empty folder, or choose **Explore a sample workspace** to try Iridium with example notes. The screenshots here use a separate fictional field journal.
2. Press **Ctrl+N**, name the note `River bend`, and write a sentence about the place.
3. Create another note called `Marsh survey` and paste the Markdown below. Press **Ctrl+S** to save immediately. Iridium also saves automatically.
4. Press **Ctrl+E** to read it. Follow **River bend** and look for **Marsh survey** under **Backlinks**. Focus the backlink card to see the line that connects them.
5. Open **Tasks** in the left rail. Check off the recorder task, then click its text to jump to the original line.

```markdown
# Marsh survey

At first light, a great blue heron landed at [[River bend]]. #fieldwork

- [ ] Charge the recorder
- [ ] Compare today's water level with the last visit
```

## Explore a vault

### Write beside your sources

Choose **Split right** or **Split down** on a tab bar. Open a different note from the explorer, or leave the same note open and select **Source view** on one side and **Reading view** on the other. Both panes share a draft. Drag a tab between panes and drag a divider to resize. Double-click the divider to balance both sides.

Iridium remembers up to eight panes, their sizes, tabs, focus, view modes and navigation history. **Close pane** merges its tabs into a neighbor. Use **Save workspace layout** and **Restore workspace layout** in the command palette to switch between arrangements.

The editor also supports basic live preview, wiki-link completion, callouts, tables, footnotes, math and Mermaid diagrams. Use `[[River bend|the bend]]` for a link with a display name or `![[River bend]]` to embed the note. An embedded note can reflect a draft open in another pane.

### Follow a connection

![Graph of nine linked field notes with Marsh survey selected, its eight neighbors highlighted and the most linked notes listed on the right](docs/screenshots/graph.png)

Select a dot to highlight its neighbors. Double-click to open the note. Scroll to zoom, drag a dot to move it, or hold **Shift** and drag to pan. In the filter, type a title, path or `#tag`, use the arrow keys to select a match, then press **Enter**.

**Most linked** opens the local graph around a frequently referenced note. **Isolated** finds notes with no connections to other notes. Dense overviews draw a sample of up to 3,200 links. Counts and neighbor selection use all matching links.

### Find a passage or finish a task

![Tasks collected from Bird sightings, Checklist and Field sketches, with three of eight completed and links to the source lines](docs/screenshots/tasks.png)

Search works across saved notes. Combine filters with quoted phrases and a leading minus to exclude matches. Results show the newest 200 matches. **200+** means there are more.

| Search                             | What it finds                                    |
| ---------------------------------- | ------------------------------------------------ |
| `"great blue heron" -tag:archived` | An exact phrase outside notes tagged as archived |
| `path:Projects "launch date"`      | Project notes containing the phrase              |
| `file:survey tag:fieldwork`        | Notes with a matching filename and tag           |
| `content:"water level"`            | Matches in the Markdown itself                   |
| `task-todo:recorder`               | Open tasks mentioning a recorder                 |
| `task-done:sketch`                 | Completed tasks mentioning a sketch              |

In **Tasks**, use **Open**, **Completed** or **All** and narrow the list by note, folder, tag or task text. A checkbox changes only its marker in the source file. Iridium checks the file version first. Tasks in an embedded note are read-only in the host, and tasks with a pending draft become editable after the source saves.

### Sketch a route or organize a project

![Morning route canvas with a Marsh survey card branching into three timed stops, each connected to a different field note](docs/screenshots/canvas.png)

Run **Create a canvas** to connect text cards and notes on a spatial board. Run **Create a collection** to make a sortable table from note properties. The sample workspace includes `Ideas.canvas` and `Projects.base` to explore.

Open the command palette for daily notes, templates, attachments, voice recordings, slides and HTML, PDF or ZIP exports. Audio capture requires a working microphone.

## Keyboard shortcuts

| Action                              | Shortcut                               |
| ----------------------------------- | -------------------------------------- |
| Create, open, save or close a note  | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+W` |
| Open the command palette            | `Ctrl+P`                               |
| Search the vault                    | `Ctrl+Shift+F`                         |
| Switch between source and reading   | `Ctrl+E`                               |
| Follow a link in source view        | Ctrl-click                             |
| Split right or down                 | `Ctrl+\` or `Ctrl+Shift+\`             |
| Focus the next or previous pane     | `F6` or `Shift+F6`                     |
| Resize or balance a focused divider | Arrow keys or `Enter`                  |
| Open settings                       | `Ctrl+,`                               |

## Data and recovery

**Back up the entire vault, including its hidden `.iridium` folder.** The ZIP export contains visible vault files and omits hidden settings and recovery data. A separate backup is important even when revision history is enabled.

- **History and trash.** Iridium keeps up to 60 revisions per file. Use **Rename or move** inside Iridium to carry revisions and update links. Moves made outside the app cannot be reliably matched to old snapshots. Use **Show revision history** or **Open recoverable trash** to recover earlier work.
- **External changes.** If another program changes a file while you edit, compare both versions before saving. If the file disappears, choose whether to recreate it, keep editing or discard your draft. Undo belongs to each editor. Replacing or deleting text in another view can reset the receiving editor's undo history.
- **Local indexing.** The app rereads eligible Markdown at startup. It stores plaintext metadata such as properties, tags and headings in `.iridium/index-v1`. This can contain sensitive information. **Rebuild vault index** regenerates it from saved files.
- **Limits.** Indexing covers Markdown files smaller than 5 MiB. The text editor accepts files up to 10 MiB. Embeds expand up to two levels, 32 occurrences and 8 MiB per preview or export. Extra references remain links.

Iridium supports a subset of JSON Canvas and its own small YAML collection format. It does not import Obsidian settings, execute Obsidian plugins or provide hosted sync. Check the [feature guide](docs/FEATURES.md) before migrating a vault that depends on application-specific behavior.

## Build from source

Use Windows x64, Git and Node.js 24 with npm. The lockfile and desktop tests were verified with Node 24.22.2. The first install and launch may download Electron and its build tools.

```powershell
git clone https://github.com/gh0stinthemirr0r/Iridium.git
Set-Location Iridium
npm ci
npm run dev
```

| Command                        | Purpose                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| `npm test`                     | Run the Node test suite.                                                               |
| `npm run build`                | Type-check TypeScript and bundle the renderer with Vite.                               |
| `npm start`                    | Launch the built renderer in Electron. Run the build first.                            |
| `npm run check`                | Run tests, build and exercise four desktop suites using temporary vaults and profiles. |
| `npm run package`              | Build the unpacked app, Windows MSI and portable EXE under `release/`.                 |
| `npm run test:packaged`        | Test the unpacked executable after packaging.                                          |
| `node scripts/screenshots.cjs` | Recreate the graph, tasks and canvas screenshots after a build.                        |

The [installation guide](docs/INSTALLATION.md) explains package verification. The separate `tests/msi-install.ps1` test **installs the application** and should run only on a disposable Windows system.

### Measuring performance

The [validation report](docs/VALIDATION.md) includes the methodology, raw measurements and known limitations. In one 4,000-note comparison, retained renderer JavaScript heap in reading view fell from 42.50 MB in 0.3.0 to 9.45 MB in 0.4.0. Graph opening fell from 731 ms to 91 ms. These measurements exclude the main process, worker and GPU from the heap figure. Startup still reads each indexed file.

```powershell
node scripts/benchmark.cjs
node scripts/benchmark-desktop.cjs --packaged
```

## Project guide

- [Architecture](docs/ARCHITECTURE.md) explains the Electron processes, storage, search and recovery.
- [Feature coverage](docs/FEATURES.md) lists supported formats and limitations.
- [Future state](FUTURE_STATE.md) collects proposed work and concrete checks for the next development session.
- [Report a bug](https://github.com/gh0stinthemirr0r/Iridium/issues/new?template=bug_report.md) with a minimal fictional example. Issues are public. Keep personal notes, private paths and raw logs out of reports.

## License

Iridium currently declares `UNLICENSED` in `package.json`. This repository includes no open-source license for the project. Third-party dependencies retain their respective licenses.
