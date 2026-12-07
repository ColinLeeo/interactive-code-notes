import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anchor,
  parse,
  records,
  relocate,
  serialize,
  sourceUrls,
  link,
  inScope,
  notePath,
} from "../src/core";
const path = "工程/reader test (2)/Scanner.java";
const source =
  'class Scanner {\n  // [[读路径#分页|说明]]\n  int read(int n) {\n    return n + 1;\n  }\n  String read(String n) {return "[[ignore]]";}\n}';
const info = parse(path, source);
test("only index source in selected folders", () => {
  for (const p of [
    "工程/target/A.java",
    "工程/.git/A.java",
    "工程2/A.java",
    "工程/node_modules/x.ts",
    "工程/README.md",
    "工程/build/A.cpp",
  ])
    assert.equal(inScope(p, ["工程"]), false);
  assert.ok(inScope(path, ["工程"]));
  assert.ok(inScope("file.py", ["/"]));
  assert.ok(!inScope("file.py", []));
});
test("Java methods include overload signatures, notes only come from comments", () => {
  assert.deepEqual(
    info.symbols.map((x) => x.signature),
    ["Scanner", "Scanner.read(int n)", "Scanner.read(String n)"],
  );
  assert.deepEqual(
    info.refs.map((x) => x.target),
    ["读路径#分页"],
  );
});
test("additional language grammars", () => {
  for (const [ext, text] of [
    ["js", "function hello() {}"],
    ["ts", "class A { hello(n:number){} }"],
    ["py", "def hello(n):\n  return n"],
    ["cpp", "int hello(int a){ return a; }"],
  ])
    assert.ok(
      parse("t." + ext, text).symbols.find((x) => x.name === "hello"),
      ext,
    );
});
test("anchors survive inserted lines, refuse changed or ambiguous code", () => {
  const a = anchor(source, info, 4, 4),
    moved = "\n\n" + source;
  assert.equal(relocate(moved, parse(path, moved), a), 6);
  const changed = source.replace("+ 1", "+ 2");
  assert.equal(relocate(changed, parse(path, changed), a), null);
  const repeated = source + "\n" + source;
  assert.equal(relocate(repeated, parse(path, repeated), a), null);
  assert.throws(() => anchor(source, info, 0, 200));
});
test("Markdown survives reload and external editing, malformed record stays isolated", () => {
  const r = {
    anchor: anchor(source, info, 3, 5),
    note: notePath(path),
    body: "一段中文 [[笔记]]\n\n第二段 🎯",
    kind: "理解",
    id: "abc-22",
    path,
  };
  const md = serialize(r, "个人资料库");
  assert.deepEqual(records(md, r.note), [r]);
  assert.deepEqual(
    records(
      "<!-- code-study NOPE -->\n" +
        md.replace("第二段", "修改后") +
        serialize({ ...r, id: "cafe" }, "个人资料库"),
      r.note,
    ).map((n) => n.body),
    [r.body.replace("第二段", "修改后"), r.body],
  );
  assert.deepEqual(sourceUrls(md), [{ path, line: 3, end: 5, id: r.id }]);
  assert.deepEqual(
    sourceUrls(link("a+b#/页 a.ts", 1, 2, "default"))[0].path,
    "a+b#/页 a.ts",
  );
});

test("links and annotations round-trip across the public rename", () => {
  const record = {
    anchor: anchor(source, info, 3, 5),
    note: notePath(path),
    body: "[[Reading]]",
    kind: "理解",
    id: "abcd",
    path,
  };
  const current = serialize(record, "Vault");
  assert.match(current, /obsidian:\/\/interactive-code-notes\?/);
  assert.match(current, /<!-- interactive-code-notes /);
  const legacy = current.replaceAll("interactive-code-notes", "code-study");
  assert.deepEqual(records(legacy, record.note), [record]);
  assert.deepEqual(sourceUrls(legacy), sourceUrls(current));
});
