import {
  ItemView,
  Menu,
  Modal,
  Platform,
  Notice,
  WorkspaceLeaf,
  setIcon,
  type ViewStateResult,
} from "obsidian";
import {
  EditorState,
  StateEffect,
  StateField,
  RangeSetBuilder,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
  gutter,
  GutterMarker,
  Decoration,
  WidgetType,
  drawSelection,
  type DecorationSet,
} from "@codemirror/view";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  syntaxHighlighting,
  HighlightStyle,
  unfoldEffect,
  foldedRanges,
} from "@codemirror/language";
import { defaultKeymap } from "@codemirror/commands";
import { searchKeymap, search } from "@codemirror/search";
import { tags as t } from "@lezer/highlight";
import {
  type Parsed,
  type RecordNote,
  parse,
  enclosing,
  language,
  relocate,
  link,
} from "./core";
import { ui, kindKey, kindLabel, annotationKinds, editorPhrases } from "./i18n";
import type StudyPlugin from "./main";
import { Picker, report, type Row } from "./main";
// Existing workspace layouts restore tabs using this persisted view type.
export const TYPE = "code-study-reader";
const syntax = HighlightStyle.define([
  { tag: [t.keyword, t.bool, t.null, t.modifier], color: "var(--cs-kw)" },
  { tag: [t.number], color: "var(--cs-num)" },
  { tag: [t.string, t.regexp], color: "var(--cs-str)" },
  { tag: [t.comment], color: "var(--cs-comment)" },
  { tag: t.docComment, color: "var(--cs-doc)", fontStyle: "italic" },
  {
    tag: [
      t.definition(t.function(t.variableName)),
      t.definition(t.propertyName),
    ],
    color: "var(--cs-decl)",
  },
  { tag: [t.annotation, t.meta], color: "var(--cs-meta)" },
]);
function tool(
  container: HTMLElement,
  icon: string,
  name: string,
  action: () => unknown,
) {
  const b = container.createEl("button", {
    cls: "clickable-icon",
    attr: { title: name, "aria-label": name },
  });
  setIcon(b, icon);
  b.onclick = () => void Promise.resolve().then(action).catch(report);
  return b;
}
class Dot extends GutterMarker {
  constructor(
    private label: string,
    private q: boolean,
  ) {
    super();
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cs-marker" + (this.q ? " cs-question" : "");
    el.title = this.label;
    setIcon(el, "message-square-text");
    return el;
  }
}
class Hint extends WidgetType {
  constructor(
    readonly owner: StudyView,
    readonly at: number,
    readonly count: number,
    readonly docs: number,
  ) {
    super();
  }
  eq(other: Hint) {
    return (
      this.at === other.at &&
      this.count === other.count &&
      this.docs === other.docs &&
      other.owner === this.owner
    );
  }
  toDOM() {
    const line = document.createElement("div");
    line.className = "cs-lens";
    if (this.count)
      line.createEl("button", { text: ui.annotations(this.count) }).onclick =
        () => this.owner.context(this.at);
    if (this.docs)
      line.createEl("button", { text: ui.linkedNotes(this.docs) }).onclick =
        () => this.owner.context(this.at, true);
    return line;
  }
  ignoreEvent() {
    return true;
  }
}
const refresh = StateEffect.define<{
  decs: DecorationSet;
  dots: ReturnType<RangeSetBuilder<GutterMarker>["finish"]>;
}>();
const review = StateField.define<{
  decs: DecorationSet;
  dots: ReturnType<RangeSetBuilder<GutterMarker>["finish"]>;
}>({
  create: () => ({
    decs: Decoration.none,
    dots: new RangeSetBuilder<GutterMarker>().finish(),
  }),
  update(v, tr) {
    for (const eff of tr.effects) if (eff.is(refresh)) return eff.value;
    return v;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decs),
});
class Compose extends Modal {
  constructor(
    private v: StudyView,
    private a: number,
    private b: number,
    private snapshot: string,
    private path: string,
  ) {
    super(v.app);
  }
  onOpen() {
    this.setTitle(
      ui.addAnnotation +
        " · L" +
        this.a +
        (this.b > this.a ? "–" + this.b : ""),
    );
    const el = this.contentEl;
    el.createEl("pre", {
      text: this.snapshot
        .split("\n")
        .slice(this.a - 1, this.b)
        .join("\n"),
      cls: "cs-fragment",
    });
    const body = el.createEl("textarea", {
      cls: "cs-body",
      attr: {
        rows: "5",
        placeholder: ui.annotationPrompt,
      },
    });
    const row = el.createDiv({ cls: "cs-compose" }),
      kind = row.createEl("select");
    for (const k of annotationKinds)
      kind.createEl("option", { text: ui[k], value: k });
    const add = row.createEl("button", { text: ui.linkNote });
    add.onclick = () =>
      new Picker(this.app, ui.findNote, (q) =>
        this.app.vault
          .getMarkdownFiles()
          .filter((f) => f.path.toLowerCase().includes(q))
          .slice(0, 100)
          .map((f) => ({
            title: f.basename,
            sub: f.path,
            run: () => {
              const path = this.app.metadataCache.fileToLinktext(
                f,
                this.v.p.annotationFile(this.path).note,
                true,
              );
              body.setRangeText(
                "[[" + path + "]]",
                body.selectionStart,
                body.selectionEnd,
                "end",
              );
              body.focus();
            },
          })),
      ).open();
    const save = row.createEl("button", {
      text: ui.saveAnnotation,
      cls: "mod-cta",
    });
    save.onclick = async () => {
      if (save.disabled) return;
      save.disabled = true;
      try {
        const saved = await this.v.p.save(
          this.path,
          this.snapshot,
          this.a,
          this.b,
          body.value,
          kind.value,
        );
        this.close();
        this.v.updateNotes();
        new Notice(
          ui.savedTo(saved.note.slice(0, saved.note.lastIndexOf("/"))),
        );
      } catch (e) {
        report(e);
      } finally {
        save.disabled = false;
      }
    };
    body.onkeydown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        save.click();
      }
    };
    body.focus();
  }
}
interface Pos {
  line: number;
  end: number;
  scroll: number;
}
export class StudyView extends ItemView {
  path = "";
  cm?: EditorView;
  src = "";
  idx: Parsed = { symbols: [], refs: [], fields: [], comments: [] };
  private position!: HTMLElement;
  private badge!: HTMLButtonElement;
  private sheet?: HTMLElement;
  private seq = 0;
  private pendingScroll?: IntersectionObserver;
  private keyTime = 0;
  private back: Pos[] = [];
  private forward: Pos[] = [];
  private locs = new Map<RecordNote, number | null>();
  private previous!: HTMLButtonElement;
  private next!: HTMLButtonElement;
  constructor(
    leaf: WorkspaceLeaf,
    public p: StudyPlugin,
  ) {
    super(leaf);
    this.navigation = true;
  }
  getViewType() {
    return TYPE;
  }
  getDisplayText() {
    return this.path.split("/").pop() || ui.reader;
  }
  getIcon() {
    return "file-code-2";
  }
  getState() {
    const [line, end] = this.range();
    return { path: this.path, line, end };
  }
  async setState(
    state: { path?: string; line?: number; end?: number; id?: string },
    result: ViewStateResult,
  ) {
    await super.setState(state, result);
    if (!state.path) return;
    if (this.path !== state.path || !this.cm) {
      this.path = state.path;
      this.back = [];
      this.forward = [];
      await this.loadSource(false);
    }
    this.locate(state.line || 1, state.end || state.line || 1, state.id);
    // During workspace restoration Obsidian can attach the leaf after setState.
    // Reapply the initial scroll once the editor has a measurable viewport.
    this.pendingScroll?.disconnect();
    const editor = this.cm;
    if (editor) {
      const selection = editor.state.selection.main;
      const visible = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        visible.disconnect();
        window.setTimeout(() => {
          if (this.cm !== editor || !editor.state.selection.main.eq(selection))
            return;
          const { from, to } = editor.viewport;
          if (selection.from < from || selection.from > to)
            editor.dispatch({
              effects: EditorView.scrollIntoView(selection.from, {
                y: "center",
              }),
            });
        }, 300);
      });
      visible.observe(editor.dom);
      this.pendingScroll = visible;
    }
  }
  async onClose() {
    this.seq++;
    this.pendingScroll?.disconnect();
    this.cm?.destroy();
    this.cm = undefined;
    this.contentEl.empty();
  }
  setTheme() {
    this.contentEl.classList.toggle("cs-dark", this.p.config.dark);
  }
  async loadSource(preserve = false) {
    const seq = ++this.seq;
    const el = this.contentEl;
    const f = this.app.vault.getFileByPath(this.path);
    const old = this.cm ? this.snapshot() : null;
    this.hide();
    const valid = f && this.p.accept(f.path) && f.stat.size <= 2097152;
    const src = valid
      ? (await this.app.vault.cachedRead(f)).replace(/\r\n?/g, "\n")
      : "";
    if (seq !== this.seq) return;
    if (preserve && valid && this.cm && this.src === src) return;
    this.cm?.destroy();
    this.cm = undefined;
    el.empty();
    el.addClass("cs-reader");
    this.setTheme();
    if (!valid) {
      el.createDiv({
        cls: "cs-empty",
        text: ui.unavailable,
      });
      return;
    }
    this.src = src;
    this.idx = parse(f.path, src);
    this.p.index.set(f.path, this.idx);
    const bar = el.createDiv({ cls: "cs-bar" });
    tool(bar, "folder-open", ui.openProjectSource, () => this.p.choose());
    this.previous = tool(bar, "arrow-left", ui.back, () => this.step(-1));
    this.next = tool(bar, "arrow-right", ui.forward, () => this.step(1));
    bar.createSpan({ cls: "cs-path", text: f.path, title: f.path });
    tool(
      bar,
      "list-tree",
      ui.outline + (Platform.isMacOS ? " · ⌘F12" : " · Ctrl+F12"),
      () => this.outline(),
    );
    tool(bar, "search", ui.searchEverywhere, () => this.p.search());
    tool(
      bar,
      "message-square-plus",
      ui.addAnnotation + (Platform.isMacOS ? " · ⌥Enter" : " · Alt+Enter"),
      () => this.write(),
    );
    tool(bar, "notebook-tabs", ui.annotationsAndNotes, () => this.context());
    tool(bar, "link", ui.copySelection, () => this.copy());
    tool(bar, "sun-moon", ui.toggleTheme, () =>
      this.p.theme(!this.p.config.dark),
    );
    const host = el.createDiv({ cls: "cs-editor" });
    const footer = el.createDiv({ cls: "cs-status" });
    this.badge = footer.createEl("button", { cls: "cs-symbol" });
    this.badge.onclick = () => this.outline();
    this.position = footer.createSpan();
    const cm = (this.cm = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: src,
        extensions: [
          EditorState.readOnly.of(true),
          EditorState.phrases.of(editorPhrases()),
          EditorView.editable.of(false),
          EditorView.contentAttributes.of({
            tabindex: "0",
            "aria-label": f.name,
          }),
          language(f.path)!,
          syntaxHighlighting(syntax),
          review,
          drawSelection(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          bracketMatching(),
          gutter({
            class: "cs-gutter",
            markers: (v) => v.state.field(review).dots,
            domEventHandlers: {
              mousedown: (v, l) => {
                const n = v.state.doc.lineAt(l.from).number;
                this.jump(n, n, false);
                if (this.at(n).length) this.context(n);
                else this.write(n, n);
                return true;
              },
            },
          }),
          lineNumbers({
            domEventHandlers: {
              mousedown: (v, line, e) => {
                const a = (e as MouseEvent).shiftKey
                  ? v.state.selection.main.anchor
                  : line.from;
                v.dispatch({
                  selection: {
                    anchor: a,
                    head: line.from < a ? line.from : line.to,
                  },
                });
                v.focus();
                return true;
              },
            },
          }),
          foldGutter(),
          search({ top: true }),
          keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]),
          EditorView.domEventHandlers({
            click: (ev, v) => {
              const target = (ev.target as HTMLElement).closest<HTMLElement>(
                ".cs-native",
              )?.dataset.csTarget;
              if (target && v.state.selection.main.empty) {
                void this.app.workspace.openLinkText(target, this.path, true);
                return true;
              }
              const pos = v.posAtCoords(ev);
              if (pos === null || !v.state.selection.main.empty) return false;
              const ref = this.idx.refs.find(
                (x) => x.from <= pos && x.to >= pos,
              );
              if (ref) {
                void this.app.workspace.openLinkText(
                  ref.target,
                  this.path,
                  true,
                );
                return true;
              }
              if (
                ev.metaKey ||
                ev.ctrlKey ||
                (ev.target as HTMLElement).closest(".cs-call")
              ) {
                this.definition(pos);
                return true;
              }
              return false;
            },
            contextmenu: (ev, v) => {
              ev.preventDefault();
              if (v.state.selection.main.empty) {
                const pos = v.posAtCoords(ev);
                if (pos !== null) v.dispatch({ selection: { anchor: pos } });
              }
              const menu = new Menu();
              menu.addItem((i) =>
                i
                  .setTitle(ui.addAnnotation)
                  .setIcon("message-square-plus")
                  .onClick(() => this.write()),
              );
              menu.addItem((i) =>
                i
                  .setTitle(ui.showAnnotations)
                  .setIcon("book-open")
                  .onClick(() => this.context()),
              );
              menu.addItem((i) =>
                i
                  .setTitle(ui.copySourceLink)
                  .setIcon("link")
                  .onClick(() => this.copy()),
              );
              menu.addItem((i) =>
                i
                  .setTitle(ui.goToDefinition)
                  .onClick(() => this.definition(v.state.selection.main.head)),
              );
              menu.showAtMouseEvent(ev);
              return true;
            },
            keydown: (e) => {
              if (e.key === "Shift" && !e.repeat) {
                let now = Date.now();
                if (now - this.keyTime < 390) {
                  this.keyTime = 0;
                  this.p.search();
                  return true;
                }
                this.keyTime = now;
                return false;
              }
              this.keyTime = 0;
              const mod = e.metaKey || e.ctrlKey;
              if (e.key === "Escape" && this.sheet) {
                this.hide();
                return true;
              }
              if (e.altKey && e.key === "Enter") this.write();
              else if (mod && e.key === "F12") this.outline();
              else if (mod && e.key === "b")
                this.definition(this.cm!.state.selection.main.head);
              else if (mod && ["[", "]"].includes(e.key))
                this.step(e.key === "[" ? -1 : 1);
              else return false;
              e.preventDefault();
              e.stopPropagation();
              return true;
            },
          }),
          EditorView.updateListener.of((v) => {
            if (v.selectionSet) {
              this.hide();
              this.status();
            }
          }),
        ],
      }),
    }));
    host.addEventListener("mousedown", () => this.hide());
    this.updateNotes();
    if (preserve && old) this.jump(old.line, old.end, false, old.scroll);
    else this.status();
  }
  range(): [number, number] {
    const state = this.cm?.state;
    if (!state) return [1, 1];
    const s = state.selection.main;
    return [
      state.doc.lineAt(s.from).number,
      state.doc.lineAt(s.empty ? s.to : s.to - 1).number,
    ];
  }
  snapshot() {
    const [line, end] = this.range();
    return { line, end, scroll: this.cm?.scrollDOM.scrollTop || 0 };
  }
  private step(dir: number) {
    const [from, to] =
      dir < 0 ? [this.back, this.forward] : [this.forward, this.back];
    if (!from.length) return;
    to.push(this.snapshot());
    const p = from.pop()!;
    this.jump(p.line, p.end, false, p.scroll);
  }
  status() {
    if (!this.cm) return;
    const [a, b] = this.range(),
      sym = enclosing(this.idx.symbols, a);
    this.badge.setText(sym?.name || ui.outline);
    this.badge.title = sym?.signature || ui.outline;
    this.previous.disabled = !this.back.length;
    this.next.disabled = !this.forward.length;
    const lost = [...this.locs.values()].filter((x) => x === null).length;
    this.position.setText(
      (lost ? ui.pending(lost) + " · " : "") +
        (a === b
          ? a +
            ":" +
            (1 +
              this.cm.state.selection.main.head -
              this.cm.state.doc.lineAt(this.cm.state.selection.main.head).from)
          : "L" + a + "–" + b) +
        " · UTF-8 · " +
        ui.readOnly,
    );
  }
  locate(l: number, e: number, id?: string) {
    if (!this.cm) return;
    if (id) {
      this.updateNotes();
      const n = [...this.locs].find(([r]) => r.id === id);
      if (!n || !n[1]) {
        new Notice(ui.ambiguousAnchor);
        this.context();
        return;
      }
      l = n[1];
      e = l + n[0].anchor.end - n[0].anchor.line;
    }
    this.jump(l, e, false);
    if (id) this.context(l);
  }
  jump(line: number, end = line, remember = true, scroll?: number) {
    const v = this.cm;
    if (!v) return;
    if (!Number.isSafeInteger(line) || line < 1 || line > v.state.doc.lines) {
      new Notice(ui.lineOutside);
      return;
    }
    if (remember) {
      this.back.push(this.snapshot());
      this.forward = [];
    }
    if (!Number.isSafeInteger(end) || end < line || end > v.state.doc.lines)
      end = line;
    const first = v.state.doc.line(line),
      pos = first.from + first.text.search(/\S|$/),
      last = v.state.doc.line(end);
    const effects: StateEffect<unknown>[] = [];
    foldedRanges(v.state).between(first.from, last.to, (from, to) => {
      effects.push(unfoldEffect.of({ from, to }));
    });
    if (scroll === undefined)
      effects.push(EditorView.scrollIntoView(pos, { y: "center" }));
    v.dispatch({
      selection:
        line === end ? { anchor: pos } : { anchor: first.from, head: last.to },
      effects,
    });
    if (scroll !== undefined) v.scrollDOM.scrollTop = scroll;
    v.focus();
    this.status();
  }
  private at(line: number) {
    return [...this.locs].filter(
      ([r, n]) =>
        n !== null && line >= n && line <= n + r.anchor.end - r.anchor.line,
    );
  }
  private markerRanges() {
    const marks: ReturnType<Decoration["range"]>[] = [];
    for (const m of this.src.matchAll(/^ {4,}/gm)) {
      if (m[0].length > 2)
        marks.push(
          Decoration.mark({ class: "cs-indent" }).range(
            m.index! + 2,
            m.index! + m[0].length,
          ),
        );
    }
    for (const r of this.idx.refs)
      marks.push(
        Decoration.mark({
          class: "cs-native",
          attributes: {
            "data-cs-target": r.target,
            title: ui.openTarget(r.target),
          },
        }).range(r.from, r.to),
      );
    const names = new Set(this.idx.symbols.map((s) => s.name)),
      defs = new Set(this.idx.symbols.map((s) => s.from));
    for (const s of this.idx.symbols)
      marks.push(
        Decoration.mark({ class: "cs-declaration" }).range(s.from, s.to),
      );
    const fields = new Set(this.idx.fields);
    let comment = 0;
    for (const [from, to] of this.idx.comments)
      if (this.src.startsWith("/**", from))
        marks.push(Decoration.mark({ class: "cs-javadoc" }).range(from, to));
    for (const m of this.src.matchAll(/\b[\w$]+\b/g)) {
      const from = m.index!,
        to = from + m[0].length;
      while (
        comment < this.idx.comments.length &&
        this.idx.comments[comment][1] <= from
      )
        comment++;
      if (this.idx.comments[comment]?.[0] <= from || defs.has(from)) continue;
      if (names.has(m[0]) && this.src[to] === "(")
        marks.push(Decoration.mark({ class: "cs-call" }).range(from, to));
      else if (fields.has(m[0]))
        marks.push(Decoration.mark({ class: "cs-field" }).range(from, to));
    }
    return marks;
  }
  updateNotes() {
    const v = this.cm;
    if (!v) return;
    if (!this.p.accept(this.path) || !this.app.vault.getFileByPath(this.path)) {
      void this.loadSource().catch(report);
      return;
    }
    this.locs.clear();
    for (const r of this.p.allNotes())
      if (r.path === this.path)
        this.locs.set(r, relocate(this.src, this.idx, r.anchor));
    const dots = new RangeSetBuilder<GutterMarker>(),
      seen = new Set<number>(),
      marks = this.markerRanges();
    for (const [r, n] of [...this.locs].sort(
      (a, b) => (a[1] || 0) - (b[1] || 0),
    )) {
      if (n === null || seen.has(n)) continue;
      seen.add(n);
      const at = v.state.doc.line(n).from;
      dots.add(
        at,
        at,
        new Dot(r.body.slice(0, 80), kindKey(r.kind) === "question"),
      );
    }
    const ref = this.p.related(this.path);
    for (const x of this.idx.symbols) {
      if (x.kind === "class") continue;
      const within = (n: number | null) =>
        n !== null && x.line <= n && n <= x.end;
      const n = [...this.locs.values()].filter(within).length;
      const d =
        ref.filter((r) => within(r.line)).length +
        this.idx.refs.filter((r) => within(r.line)).length;
      if (n + d)
        marks.push(
          Decoration.widget({
            widget: new Hint(this, x.line, n, d),
            block: true,
            side: -1,
          }).range(v.state.doc.line(x.line).from),
        );
    }
    v.dispatch({
      effects: refresh.of({
        decs: Decoration.set(marks, true),
        dots: dots.finish(),
      }),
    });
    this.status();
  }
  private definition(pos: number) {
    const v = this.cm;
    if (!v) return;
    const range = v.state.wordAt(pos);
    if (!range) return;
    const word = v.state.sliceDoc(range.from, range.to);
    const hits = this.idx.symbols.filter((x) => x.name === word);
    if (hits.length === 1) {
      this.jump(hits[0].line);
      return;
    }
    if (hits.length) this.outline(word);
    else this.p.search(word);
  }
  outline(seed = "") {
    new Picker(
      this.app,
      ui.outline,
      (q) =>
        this.idx.symbols
          .filter((x) => x.signature.toLowerCase().includes(q))
          .sort(
            (a, b) =>
              Number(b.name.toLowerCase() === q) -
              Number(a.name.toLowerCase() === q),
          )
          .map((x) => ({
            title: x.signature,
            sub: (x.kind === "class" ? ui.type : ui.method) + " · L" + x.line,
            run: () => this.jump(x.line),
          })),
      seed,
    ).open();
  }
  write(a = this.range()[0], b = this.range()[1]) {
    this.hide();
    new Compose(this, a, b, this.src, this.path).open();
  }
  async copy() {
    const [a, b] = this.range();
    await navigator.clipboard.writeText(
      link(this.path, a, b, this.app.vault.getName()),
    );
    new Notice(ui.copied);
  }
  hide() {
    this.sheet?.remove();
    this.sheet = undefined;
  }
  context(line = this.range()[0], docsFirst = false) {
    this.hide();
    const x = enclosing(this.idx.symbols, line);
    if (!line) line = this.range()[0];
    const panel = (this.sheet = this.contentEl.createDiv({ cls: "cs-sheet" }));
    panel.tabIndex = -1;
    panel.onkeydown = (e) => {
      if (e.key === "Escape") {
        this.hide();
        this.cm?.focus();
      }
    };
    const head = panel.createDiv({ cls: "cs-sheet-head" });
    head.createEl("strong", {
      text: (x?.name || this.getDisplayText()) + " · L" + line,
    });
    tool(head, "x", ui.close, () => this.hide());
    const near = (l: number) => (x ? x.line <= l && l <= x.end : l === line);
    const notes = () => {
      for (const [r, n] of [...this.locs].sort(
        (a, b) => Number(b[1] === line) - Number(a[1] === line),
      )) {
        if (n !== null && !near(n) && x?.kind === "method") continue;
        const part = panel.createDiv({ cls: "cs-entry" });
        part.createSpan({
          cls: "cs-secondary",
          text:
            kindLabel(r.kind) +
            " · " +
            (n === null
              ? ui.needsReview
              : "L" +
                n +
                (r.anchor.end > r.anchor.line
                  ? "–" + (n + r.anchor.end - r.anchor.line)
                  : "") +
                (n !== r.anchor.line ? " · " + ui.moved : "")),
        });
        part.createDiv({ text: r.body, cls: "cs-note-text" });
        if (n !== null)
          part.createEl("button", { text: ui.locate }).onclick = () => {
            this.hide();
            this.jump(n, n + r.anchor.end - r.anchor.line);
          };
        part.createEl("button", { text: ui.openAnnotation }).onclick = () =>
          void this.app.workspace.openLinkText(
            r.note + "#^cs-" + r.id,
            this.path,
            true,
          );
        for (const m of r.body.matchAll(/\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g))
          part.createEl("button", { text: m[1] }).onclick = () =>
            void this.app.workspace.openLinkText(m[1], r.note, true);
      }
    };
    const refs = () => {
      const set = new Set<string>();
      const add = (path: string, n: number, source: string) => {
        if (set.has(path + n)) return;
        set.add(path + n);
        const box = panel.createDiv({ cls: "cs-entry" });
        box.createSpan({ cls: "cs-secondary", text: source + " · L" + n });
        box.createEl("button", { text: path.replace(/\.md$/, "") }).onclick =
          () => void this.app.workspace.openLinkText(path, this.path, true);
      };
      for (const r of this.idx.refs)
        if (
          near(r.line) ||
          enclosing(this.idx.symbols, r.line)?.kind !== "method" ||
          x?.kind !== "method"
        )
          add(r.target, r.line, ui.sourceComment);
      for (const r of this.p.related(this.path))
        if (near(r.line) || r.line === 1 || x?.kind !== "method")
          add(r.note, r.line, ui.noteReference);
    };
    if (docsFirst) {
      refs();
      notes();
    } else {
      notes();
      refs();
    }
    const foot = panel.createDiv({ cls: "cs-entry" });
    foot.createEl("button", { text: "+ " + ui.addAnnotation }).onclick = () =>
      this.write(line, line);
    if (x?.kind === "method")
      foot.createEl("button", { text: ui.wholeFile }).onclick = () =>
        this.context(0);
    if (this.cm && this.contentEl.clientWidth < 930) {
      const pos = this.cm.coordsAtPos(this.cm.state.selection.main.head);
      if (pos) {
        const top = Math.round(
          pos.bottom - this.contentEl.getBoundingClientRect().top + 8,
        );
        if (top < this.contentEl.clientHeight - 180) {
          panel.style.top = top + "px";
          panel.style.maxHeight = this.contentEl.clientHeight - top - 34 + "px";
        }
      }
    }
  }
}
