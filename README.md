# Interactive Code Notes

Read source files in an Obsidian tab, attach Markdown notes to selected lines, and jump between the implementation and the notes that explain it.

[简体中文](README.zh-CN.md)

## Try it

1. Right-click a folder in your vault and choose **添加为源码项目** (Add source project). Select a Java, C/C++, JavaScript, TypeScript, JSX/TSX or Python file.
2. Select a few lines, right-click and choose **添加批注** (Add annotation). Write your explanation and use **关联笔记** to link an existing note.
3. Click the marker in the editor gutter to read the annotation again. Open the linked note and use **查看当前笔记关联的源码** (Show related source) to jump back to the code.

Commands and interface labels are currently in Simplified Chinese. The file outline, code folding and light and dark themes work in the desktop editor. Double-tap Shift in the reader to find indexed files, symbols, annotations and linked notes.

## Link a note and a source file

A source comment can refer to a note with `[[Page selection]]`. In a note, use `[[engine/Reader.java#L20-L24|page selection]]` to refer to a range. The reader also has a toolbar button for copying a Markdown link to the current selection.

Annotations live in ordinary Markdown files under `源码批注/` in the vault. Each annotation stores the selected code, nearby lines and a method signature when available. After the source changes, the reader tries to locate the excerpt again. An ambiguous or changed excerpt is marked for review. File renames and moves require manual follow-up.

## Install

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/ColinLeeo/interactive-code-notes/releases/latest) into `.obsidian/plugins/interactive-code-notes/` in your vault, then enable **Interactive Code Notes** in Community plugins. The release also contains a zip with the same files.

Users of the local **Code Study** prototype can disable it, enable Interactive Code Notes and select their source folders again. Existing Markdown annotations and old source links remain readable.

## Local data and development

The plugin runs on desktop and reads source files from the folders you select and Markdown references in your vault. Indexes are built in memory. Annotations and copied code excerpts are stored in your vault and follow your usual sync settings. The plugin works offline.

With Node.js 22+ and pnpm installed, run:

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

Build output is in `dist/interactive-code-notes/`. The source is licensed under [Apache 2.0](LICENSE). The editor uses CodeMirror, Lezer and JetBrains Mono. Their license notices are included with the release.
