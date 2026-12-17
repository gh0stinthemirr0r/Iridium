module.exports = {
  "Welcome.md": `---\ntitle: Welcome to Iridium\ntags: [getting-started, ideas]\n---\n# A place for connected thinking\n\nYour ideas deserve room to grow. Iridium is a quiet workspace for writing, exploring, and connecting what matters.\n\n> Start with a thought. Follow a connection. See where it takes you.\n\n## Make yourself at home\n\n- [x] Open your first workspace\n- [ ] Write a note with **Ctrl+N**\n- [ ] Connect it to [[Getting started]]\n- [ ] Explore your notes in the graph\n\n## Everything stays yours\n\nYour notes are plain Markdown files in a folder you control. Open them in any editor, keep them in your own backup system, and take them anywhere.\n\nExplore [[Projects/A better workspace]] for a project example, or browse [[Ideas/Small things, often]] for a little inspiration.\n\n---\n\n**A useful shortcut:** press **Ctrl+P** to search commands, or **Ctrl+O** to jump to a note.\n`,
  "Getting started.md": `# Getting started\n\n## Write naturally\n\nUse Markdown for headings, **bold**, *italics*, lists, and code. Switch between source, split, and reading views in the note toolbar.\n\n## Build connections\n\nType a wiki link like [[Welcome]]. The context panel shows which notes link to the current one. Ctrl-click a link in the editor to follow it.\n\n## Keep a daily rhythm\n\nThe calendar button opens today's note. Templates can live in the Templates folder and be inserted through the command palette.\n\n## Work with confidence\n\nIridium detects external edits, keeps local revision history, and moves deleted files into a recoverable trash.\n`,
  "Projects/A better workspace.md": `---\nstatus: In progress\npriority: High\ntags: [project, design]\n---\n# A better workspace\n\nThe best tools disappear while you use them. What would a workspace feel like if it gave thinking a little more space?\n\n## Principles\n\n1. Put the writing first.\n2. Make connections visible, not noisy.\n3. Keep the user's files portable.\n\n## Next steps\n\n- [ ] Sketch the first-run experience\n- [ ] Explore [[Ideas/Small things, often]]\n- [ ] Gather references in [[Reading list]]\n\n## Decisions\n\n| Decision | Reason |\n| --- | --- |\n| Plain Markdown | Durable and portable |\n| Local files | Ownership and offline access |\n| Quiet interface | More space to think |\n`,
  "Ideas/Small things, often.md": `---\ntags: [ideas, practice]\n---\n# Small things, often\n\nA small practice repeated is more useful than an ambitious system abandoned.\n\nCapture a sentence. Link two ideas. Revisit a note. Let the structure emerge from the work.\n\nRelated: [[Projects/A better workspace]], [[Daily practice]]\n`,
  "Daily practice.md": `# Daily practice\n\n## Capture\n\nWrite down one thing you noticed.\n\n## Connect\n\nFind an older note it relates to. [[Ideas/Small things, often]] is a useful starting point.\n\n## Reflect\n\nWhat changed in your understanding?\n`,
  "Reading list.md": `---\ntags: [reading]\n---\n# Reading list\n\n- [ ] A book that changes a question\n- [ ] An essay from outside your field\n- [x] Your own notes from last month\n\nUse [[Projects/A better workspace]] to capture how these ideas influence your work.\n`,
  "Templates/Daily note.md": `# {{date}}\n\n## Today\n\n- [ ] \n\n## Notes\n\n\n## Reflection\n\n`,
  "Ideas.canvas": JSON.stringify(
    {
      nodes: [
        {
          id: "welcome",
          type: "file",
          file: "Welcome.md",
          x: 80,
          y: 80,
          width: 280,
          height: 160,
        },
        {
          id: "idea",
          type: "text",
          text: "What if your next idea is already connected to something you know?",
          x: 470,
          y: 160,
          width: 300,
          height: 180,
        },
      ],
      edges: [
        { id: "e1", fromNode: "welcome", toNode: "idea", label: "Explore" },
      ],
    },
    null,
    2,
  ),
  "Projects.base": `name: Projects\nfilters:\n  folder: Projects\ncolumns: [title, status, priority, tags]\n`,
};
