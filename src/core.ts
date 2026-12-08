import { ui, kindLabel, folders, locale } from "./i18n";
import { java } from "@codemirror/lang-java";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { javascript } from "@codemirror/lang-javascript";
import type { SyntaxNode } from "@lezer/common";
import type { LanguageSupport } from "@codemirror/language";

const languages: Record<string, LanguageSupport> = {
  java: java(),
  py: python(),
  cpp: cpp(),
  js: javascript(),
  ts: javascript({ typescript: true }),
  tsx: javascript({ typescript: true, jsx: true }),
  jsx: javascript({ jsx: true }),
};
export function language(path: string) {
  const ext = path.split(".").pop()!.toLowerCase();
  const kind = /^(c|cc|cpp|cxx|h|hpp|hxx|hh)$/.test(ext)
    ? "cpp"
    : /^[mc]js$/.test(ext)
      ? "js"
      : ext;
  return Object.hasOwn(languages, kind) ? languages[kind] : undefined;
}
export const excluded =
  /^(?:\.git|\.obsidian|\.idea|\.gradle|node_modules|target|dist|build|out|vendor|__pycache__|\.venv|coverage)$/;
export const rootPath = (p: string) => (p === "/" ? "" : p);
export const inside = (path: string, root: string) =>
  !rootPath(root) || path.startsWith(rootPath(root) + "/");
export function inScope(path: string, roots: string[]) {
  return (
    !!language(path) &&
    roots.some(
      (root) =>
        inside(path, root) &&
        !path
          .slice(rootPath(root).length)
          .split("/")
          .some((p) => excluded.test(p)),
    )
  );
}
export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, "0");
}
export interface SymbolInfo {
  name: string;
  signature: string;
  line: number;
  end: number;
  kind: "class" | "method";
  from: number;
  to: number;
}
export interface NoteRef {
  target: string;
  line: number;
  from: number;
  to: number;
}
export interface Parsed {
  symbols: SymbolInfo[];
  refs: NoteRef[];
  fields: string[];
  comments: [number, number][];
}
export function parse(path: string, source: string): Parsed {
  const symbols: SymbolInfo[] = [],
    refs: NoteRef[] = [],
    fields: string[] = [],
    comments: [number, number][] = [];
  const tree = language(path)?.language.parser.parse(source);
  if (!tree) return { symbols, refs, fields, comments };
  const offsets = [0];
  for (let i = 0; i < source.length; i++)
    if (source[i] === "\n") offsets.push(i + 1);
  function line(pos: number) {
    let l = 0,
      r = offsets.length;
    while (l + 1 < r) {
      const mid = (l + r) >> 1;
      if (offsets[mid] <= pos) l = mid;
      else r = mid;
    }
    return l + 1;
  }
  const str = (n: SyntaxNode) => source.slice(n.from, n.to);
  const names = [
    "Definition",
    "VariableDefinition",
    "PropertyDefinition",
    "VariableName",
    "TypeIdentifier",
    "TypeDefinition",
    "FieldIdentifier",
    "Identifier",
  ];
  const find = (node: SyntaxNode, types: string[]) => {
    for (let n = node.firstChild; n; n = n.nextSibling)
      if (types.includes(n.name)) return n;
    return null;
  };
  const classes =
    /^(ClassDeclaration|ClassDefinition|ClassSpecifier|InterfaceDeclaration|RecordDeclaration|EnumDeclaration|StructSpecifier)$/;
  tree.iterate({
    enter(t) {
      const node = t.node;
      if (
        t.name === "VariableDeclarator" &&
        node.parent?.name === "FieldDeclaration"
      ) {
        const name = node.getChild("Definition");
        if (name) fields.push(str(name));
      }
      if (t.name.endsWith("Comment")) {
        comments.push([t.from, t.to]);
        for (const m of str(node).matchAll(
          /\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]/g,
        )) {
          const from = t.from + m.index!;
          refs.push({
            target: m[1].trim(),
            line: line(from),
            from,
            to: from + m[0].length,
          });
        }
        return;
      }
      const cls = classes.test(t.name);
      if (
        !cls &&
        !/^(MethodDeclaration|ConstructorDeclaration|FunctionDeclaration|FunctionDefinition|ArrowFunction|MethodDefinition)$/.test(
          t.name,
        )
      )
        return;
      let base = node.getChild("FunctionDeclarator") || node;
      let name = find(base, names);
      if (t.name === "ArrowFunction") {
        if (node.parent?.name !== "VariableDeclaration") return;
        name = find(node.parent, names);
      }
      if (!name && base.getChild("ScopedIdentifier"))
        name = base.getChild("ScopedIdentifier")!.lastChild;
      if (!name) return;
      const params = find(base, [
        "FormalParameters",
        "ParamList",
        "ParameterList",
      ]);
      const parents: string[] = [];
      for (let p = node.parent; p; p = p.parent)
        if (classes.test(p.name)) {
          let id = find(p, names);
          if (id) parents.unshift(str(id));
        }
      const signature = [
        ...parents,
        str(name) + (params ? str(params).replace(/\s+/g, " ") : ""),
      ].join(".");
      symbols.push({
        name: str(name),
        signature,
        line: line(name.from),
        end: line(Math.max(name.from, t.to - 1)),
        kind: cls ? "class" : "method",
        from: name.from,
        to: name.to,
      });
    },
  });
  return { symbols, refs, fields, comments };
}
export function enclosing(symbols: SymbolInfo[], l: number) {
  return symbols
    .filter((s) => s.line <= l && s.end >= l)
    .sort((a, b) => a.end - a.line - (b.end - b.line))[0];
}
export interface Anchor {
  line: number;
  end: number;
  signature: string;
  quote: string;
  before: string;
  after: string;
  fingerprint: string;
}
export function anchor(
  source: string,
  parsed: Parsed,
  line: number,
  end: number,
): Anchor {
  const lines = source.split("\n");
  if (line < 1 || end < line || end > lines.length || end - line > 199)
    throw Error(ui.rangeError);
  const quote = lines.slice(line - 1, end).join("\n");
  if (!quote.trim() || quote.length > 32000) throw Error(ui.quoteError);
  return {
    line,
    end,
    signature: enclosing(parsed.symbols, line)?.signature || "",
    quote,
    before: lines[line - 2] || "",
    after: lines[end] || "",
    fingerprint: hash(source),
  };
}
export function relocate(
  source: string,
  parsed: Parsed,
  a: Anchor,
): number | null {
  const lines = source.split("\n"),
    n = a.end - a.line + 1;
  if (
    hash(source) === a.fingerprint &&
    lines.slice(a.line - 1, a.end).join("\n") === a.quote
  )
    return a.line;
  const first = a.quote.split("\n")[0],
    res: { line: number; score: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== first || lines.slice(i, i + n).join("\n") !== a.quote)
      continue;
    const same =
      !!a.signature &&
      enclosing(parsed.symbols, i + 1)?.signature === a.signature;
    const score =
      (same ? 4 : 0) +
      Number(!!a.before && a.before === lines[i - 1]) +
      Number(!!a.after && a.after === lines[i + n]);
    if (!same && score === 0 && a.quote.trim().length < 20) continue;
    res.push({ line: i + 1, score });
  }
  res.sort((a, b) => b.score - a.score);
  return !res.length || res[0].score === res[1]?.score ? null : res[0].line;
}
export interface RecordNote {
  id: string;
  path: string;
  kind: string;
  anchor: Anchor;
  body: string;
  note: string;
}
export function isAnnotationPath(path: string) {
  return Object.values(folders).some((folder) => inside(path, folder));
}

// Reuse the existing note even when the user changes the app language.
export function annotationFolder(
  path: string,
  hasFile: (path: string) => boolean,
  hasFolder: (path: string) => boolean,
) {
  const preferred = folders[locale];
  const other = preferred === folders.en ? folders.zh : folders.en;
  if (hasFile(notePath(path, preferred))) return preferred;
  if (hasFile(notePath(path, other))) return other;
  return hasFolder(preferred) || !hasFolder(other) ? preferred : other;
}
export function notePath(path: string, folder: string = folders[locale]) {
  return (
    folder +
    "/" +
    path
      .split("/")
      .pop()!
      .replace(/[\[\]#|^:]/g, "_") +
    " " +
    hash(path) +
    ".md"
  );
}
function encode(o: unknown) {
  let binary = "";
  for (const byte of new TextEncoder().encode(JSON.stringify(o)))
    binary += String.fromCharCode(byte);
  return btoa(binary);
}
function decode(s: string) {
  return JSON.parse(
    new TextDecoder().decode(Uint8Array.from(atob(s), (x) => x.charCodeAt(0))),
  );
}
export function link(
  path: string,
  line: number,
  end: number,
  vault: string,
  id?: string,
) {
  const q = new URLSearchParams({
    vault,
    path,
    line: String(line),
    end: String(end),
  });
  if (id) q.set("id", id);
  const label =
    (path.split("/").pop() || path).replace(/[\[\]]/g, "") +
    " L" +
    line +
    (end > line ? "–" + end : "");
  return (
    "[" +
    label +
    "](obsidian://interactive-code-notes?" +
    q
      .toString()
      .replaceAll("(", "%28")
      .replaceAll(")", "%29")
      .replaceAll("+", "%20") +
    ")"
  );
}
export function serialize(r: RecordNote, vault: string) {
  const { id, path, anchor: a, kind } = r;
  const title = (a.signature || path.split("/").pop()!).replace(/[\r\n]/g, " ");
  const delimiter = "`".repeat(
    Math.max(3, ...(a.quote.match(/`+/g) || []).map((x) => x.length + 1)),
  );
  return [
    "",
    "## " + kindLabel(kind) + " · " + title,
    "",
    "<!-- interactive-code-notes " +
      encode({ id, path, anchor: a, kind }) +
      " -->",
    link(path, a.line, a.end, vault, id),
    "",
    delimiter + path.split(".").pop(),
    a.quote,
    delimiter,
    "",
    "<!-- note:" + id + " -->",
    r.body.trim(),
    "",
    "^cs-" + id,
    "<!-- end:" + id + " -->",
    "",
  ].join("\n");
}
export function records(text: string, note: string): RecordNote[] {
  const list: RecordNote[] = [];
  for (const m of text.matchAll(
    /^<!-- (?:interactive-code-notes|code-study) ([A-Za-z0-9+/=]+) -->$/gm,
  )) {
    try {
      const data = decode(m[1]);
      if (
        typeof data.path !== "string" ||
        typeof data.id !== "string" ||
        !/^[\da-f-]+$/.test(data.id) ||
        typeof data.anchor?.quote !== "string" ||
        typeof data.kind !== "string" ||
        !Number.isInteger(data.anchor.line) ||
        !Number.isInteger(data.anchor.end) ||
        data.anchor.line < 1 ||
        data.anchor.end < data.anchor.line ||
        data.anchor.end - data.anchor.line > 199 ||
        !data.anchor.quote.trim() ||
        data.anchor.quote.split("\n").length !==
          data.anchor.end - data.anchor.line + 1
      )
        continue;
      const tag = "<!-- note:" + data.id + " -->",
        start = text.indexOf(tag, m.index),
        end = text.indexOf("<!-- end:" + data.id + " -->", start);
      if (start < 0 || end < 0) continue;
      const body = text
        .slice(start + tag.length, end)
        .trim()
        .replace(new RegExp("\\s*\\^cs-" + data.id + "$"), "")
        .trim();
      list.push({ ...data, body, note });
    } catch {}
  }
  return list;
}
export function sourceUrls(text: string) {
  const out: { path: string; line: number; end: number; id: string }[] = [];
  for (const m of text.matchAll(
    /obsidian:\/\/(?:interactive-code-notes|code-study)\?[^\s)>"']+/g,
  )) {
    let p = new URLSearchParams(m[0].split("?")[1]),
      path = p.get("path");
    if (path)
      out.push({
        path,
        line: Number(p.get("line")) || 1,
        end: Number(p.get("end")) || Number(p.get("line")) || 1,
        id: p.get("id") || "",
      });
  }
  return out;
}
