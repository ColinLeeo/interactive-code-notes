import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { EditorState } from "@codemirror/state";
import {
  annotationFolder,
  anchor,
  isAnnotationPath,
  notePath,
  parse,
  records,
  serialize,
  sourceUrls,
} from "../src/core";
import {
  useLanguage,
  ui,
  kindLabel,
  kindKey,
  editorPhrases,
} from "../src/i18n";

test("Obsidian locale selects command, annotation, error and editor language", () => {
  for (const [lang, label, find, kind, err] of [
    ["zh-CN", "添加批注", "查找", "疑问", /200 行/],
    ["zh", "添加批注", "查找", "疑问", /200 行/],
    ["en-GB", "Add annotation", "Find", "Question", /200 lines/],
    ["de", "Add annotation", "Find", "Question", /200 lines/],
  ] as const) {
    useLanguage(lang);
    assert.equal(ui.addAnnotation, label);
    const editor = EditorState.create({
      extensions: [EditorState.phrases.of(editorPhrases())],
    });
    assert.equal(editor.phrase("Find"), find);
    assert.equal(kindLabel("question"), kind);
    assert.equal(kindLabel("疑问"), kind);
    assert.equal(kindKey("疑问"), "question");
    assert.equal(kindLabel("Custom"), "Custom");
    assert.throws(() => anchor("", parse("f.ts", ""), 1, 201), err);
  }
});

test("existing annotation files and both indexes survive locale changes", () => {
  const path = "engine/Reader.ts",
    source = "function read() {}";
  const files = new Set<string>(),
    dirs = new Set<string>();
  const folder = () =>
    annotationFolder(
      path,
      (f) => files.has(f),
      (f) => dirs.has(f),
    );
  for (const lang of ["zh", "en"]) {
    files.clear();
    dirs.clear();
    useLanguage(lang);
    const original = folder(),
      note = notePath(path, original);
    assert.equal(original, lang === "en" ? "Code Annotations" : "源码批注");
    dirs.add(original);
    files.add(note);
    const record = {
      id: "abc",
      path,
      anchor: anchor(source, parse(path, source), 1, 1),
      kind: "question",
      body: "[[Design]]",
      note,
    };
    const saved = serialize(record, "Vault");
    assert.ok(saved.includes("## " + ui.question));
    useLanguage(lang === "en" ? "zh" : "en");
    assert.equal(folder(), original);
    dirs.add(lang === "en" ? "源码批注" : "Code Annotations");
    assert.equal(folder(), original);
    assert.deepEqual(records(saved, note), [record]);
    assert.equal(kindLabel(records(saved, note)[0].kind), ui.question);
    assert.ok(isAnnotationPath(note));
    assert.ok(!isAnnotationPath(original + "-archive/page.md"));
  }
});

test("skill output round-trips through the plugin with reserved characters and inclusive lines", () => {
  const root = mkdtempSync(join(tmpdir(), "icn-test-"));
  const vault = join(root, "My Vault");
  const source = "engine/读 #1+ (new) [v2].ts";
  const helper = fileURLToPath(
    new URL(
      "../skills/interactive-code-notes/scripts/source_link.py",
      import.meta.url,
    ),
  );
  const generate = (...args: string[]) =>
    execFileSync("python3", [helper, vault, ...args], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  try {
    mkdirSync(join(vault, "engine"), { recursive: true });
    writeFileSync(join(vault, source), "function next() {\r\n  return 1;\r\n}");
    const markdown = generate(source, "2", "3");
    const url = new URL(
      markdown.slice(markdown.indexOf("](obsidian:") + 2, -1),
    );
    assert.equal(url.hostname, "interactive-code-notes");
    assert.equal(url.searchParams.get("vault"), "My Vault");
    assert.deepEqual(sourceUrls(markdown), [
      { path: source, line: 2, end: 3, id: "" },
    ]);
    assert.equal(sourceUrls(generate(source, "2"))[0].end, 2);
    for (const args of [
      [source, "0"],
      [source, "3", "2"],
      [source, "4"],
      ["../outside.ts", "1"],
      ["missing.ts", "1"],
    ])
      assert.throws(() => generate(...args));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
