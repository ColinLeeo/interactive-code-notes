# Interactive Code Notes

Read source code in Obsidian, annotate a selection and follow links between an implementation and the notes that explain it.

[Simplified Chinese edition](README.zh-CN.md)

## Get started

1. Install and enable **Interactive Code Notes** from [Obsidian Community plugins](https://community.obsidian.md/plugins/interactive-code-notes).
2. Right-click a folder in your vault, choose **Add as source project**, and open a source file. The plugin follows the Obsidian interface language. Chinese locales use Simplified Chinese. Other locales use English.
3. Select the relevant lines, right-click **Add annotation**, enter an observation and use **Link note** to reference an existing note. Click **Save annotation**. The gutter marker reopens it.
4. In the linked note, run **Show source linked to this note** to jump back to the selection.

## Link an explanation to code

Put a vault-relative reference such as `[[engine/Reader.java#L20-L24|page selection]]` next to the explanation in a Markdown note. Click it in reading view to open lines 20 through 24. At those lines, **Show linked notes** takes you back to the explanation. **Copy link to selection** in the reader generates a Markdown link to the current range. Source comments can also point to a note or heading with `[[Page selection#Decision]]`.

Line references use fixed line numbers. An annotation created in the reader also stores the excerpt, surrounding lines and enclosing signature. The reader uses them to find the excerpt after edits and marks ambiguous matches for review. File moves and renames need manual follow-up.

## Generate a linked walkthrough with an AI assistant

The [companion skill](skills/interactive-code-notes/SKILL.md) guides an assistant to read the implementation, verify the line ranges, and write a note with links the plugin indexes in both directions. To use it with Codex, copy the entire [skill folder](skills/interactive-code-notes) into `~/.codex/skills/`, or extract the [skill archive](https://github.com/ColinLeeo/interactive-code-notes/releases/latest/download/interactive-code-notes-skill.zip) there. The plugin and the skill can be installed independently.

Example request in a vault with a registered source project:

> Use $interactive-code-notes to explain when Reader.nextPage skips an empty page. Save the explanation in Design/Page selection.md and link each branch to the lines that implement it.

## Reader and storage

The reader supports Java, C/C++, JavaScript, TypeScript, JSX/TSX and Python. Use the file outline to find declarations, double-tap Shift to search projects, or use the search panel to find text in the current file. Source files open read-only.

A new English-language vault stores annotation notes under `Code Annotations/`. Existing annotation folders and notes are reused after a language change. Edit the note body freely, keeping the excerpt, hidden markers and block ID intact. The plugin scans selected source folders and vault Markdown locally. The index is in memory. Code and notes follow your vault's sync settings.

To upgrade from the **Code Study** prototype, disable it, enable **Interactive Code Notes**, and select the source folders again. Existing annotations and links remain readable.

## Development

Use Node.js 22 or later and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

Build output is in `dist/interactive-code-notes/`. For manual installation, copy `main.js`, `manifest.json` and `styles.css` from the [release](https://github.com/ColinLeeo/interactive-code-notes/releases/latest) into `.obsidian/plugins/interactive-code-notes/` in your vault. The source uses [Apache 2.0](LICENSE). The release includes third-party license notices.
