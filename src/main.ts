import {
  App,
  Notice,
  Plugin,
  SuggestModal,
  TFile,
  TFolder,
  MarkdownView,
  parseLinktext,
  PluginSettingTab,
  Setting,
} from "obsidian";
import {
  type Parsed,
  type RecordNote,
  records,
  serialize,
  anchor,
  link,
  notePath,
  inScope,
  language,
  parse,
  prefix,
  sourceUrls,
  inside,
} from "./core";
import { StudyView, TYPE } from "./view";

export interface Row {
  title: string;
  sub: string;
  run: () => unknown;
}
export class Picker extends SuggestModal<Row> {
  constructor(
    app: App,
    title: string,
    private rows: (q: string) => Row[],
    private seed = "",
  ) {
    super(app);
    this.setPlaceholder(title);
    this.limit = 100;
  }
  onOpen() {
    super.onOpen();
    if (this.seed) {
      this.inputEl.value = this.seed;
      this.inputEl.dispatchEvent(new Event("input"));
      this.inputEl.select();
    }
  }
  getSuggestions(query: string) {
    return this.rows(query.trim().toLowerCase()).slice(0, 100);
  }
  renderSuggestion(row: Row, el: HTMLElement) {
    el.createDiv({ text: row.title });
    el.createDiv({ cls: "cs-secondary", text: row.sub });
  }
  onChooseSuggestion(row: Row) {
    Promise.resolve().then(row.run).catch(report);
  }
}
export function report(err: unknown) {
  new Notice(
    "源码研读 · " + (err instanceof Error ? err.message : String(err)),
    7000,
  );
}
const maxBytes = 2 * 1024 * 1024;
interface Ref {
  path: string;
  line: number;
  end: number;
  id: string;
  note: string;
}
interface Config {
  roots: string[];
  dark: boolean;
}
class Settings extends PluginSettingTab {
  constructor(private p: StudyPlugin) {
    super(p.app, p);
  }
  display() {
    let el = this.containerEl;
    el.empty();
    new Setting(el)
      .setName("源码项目")
      .setDesc("只索引所选目录内的源码。批注保存在资料库的「源码批注」目录。")
      .addButton((b) =>
        b
          .setButtonText("添加文件夹")
          .onClick(() => this.p.pickRoot(() => this.display())),
      );
    for (const path of this.p.config.roots)
      new Setting(el)
        .setName(path)
        .setDesc("移除范围会保留源码和批注。")
        .addButton((b) =>
          b.setButtonText("移除").onClick(async () => {
            await this.p.remove(path);
            this.display();
          }),
        );
    new Setting(el)
      .setName("Darcula 深色代码区")
      .addToggle((t) =>
        t.setValue(this.p.config.dark).onChange((v) => this.p.theme(v)),
      );
    new Setting(el)
      .setName("索引")
      .setDesc(
        this.p.index.size +
          " 个文件，" +
          this.p.skipped +
          " 个文件过大或无法读取。单文件上限 2 MiB。",
      )
      .addButton((b) =>
        b.setButtonText("重新扫描").onClick(async () => {
          await this.p.scan();
          this.display();
        }),
      );
  }
}
export default class StudyPlugin extends Plugin {
  config: Config = { roots: [], dark: false };
  index = new Map<string, Parsed>();
  skipped = 0;
  notes = new Map<string, RecordNote[]>();
  refs = new Map<string, Ref[]>();
  private action?: HTMLElement;
  private generation = 0;
  private stopped = false;
  private queue = Promise.resolve();
  private updates = new Map<string, number>();
  private rev = new Map<string, number>();
  private notifyTimer = 0;
  get views() {
    return this.app.workspace
      .getLeavesOfType(TYPE)
      .map((l) => l.view)
      .filter((v): v is StudyView => v instanceof StudyView);
  }
  async onload() {
    const saved = await this.loadData();
    this.config = {
      roots: Array.isArray(saved?.roots)
        ? saved.roots.filter((s: unknown) => typeof s === "string" && s)
        : [],
      dark: saved?.dark ?? document.body.classList.contains("theme-dark"),
    };
    this.registerView(TYPE, (leaf) => new StudyView(leaf, this));
    this.addSettingTab(new Settings(this));
    this.addRibbonIcon("file-code-2", "源码研读 · 打开源码", () =>
      this.choose(),
    );
    this.addCommand({
      id: "add",
      name: "添加源码项目",
      callback: () => this.pickRoot(),
    });
    this.addCommand({
      id: "open",
      name: "打开源码",
      callback: () => this.choose(),
    });
    this.addCommand({
      id: "search",
      name: "搜索源码、批注与关联笔记",
      callback: () => this.search(),
    });
    this.addCommand({
      id: "backlinks",
      name: "查看当前笔记关联的源码",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
        if (!file) return false;
        if (!checking) this.showBacklinks(file);
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.updateAction()),
    );
    this.registerEvent(
      this.app.workspace.on("file-open", () => this.updateAction()),
    );
    this.addCommand({
      id: "scan",
      name: "重新扫描源码目录",
      callback: () => void this.scan().catch(report),
    });
    this.addCommand({
      id: "insert",
      name: "插入源码引用",
      editorCallback: (ed) =>
        this.search("", (path, line) =>
          ed.replaceSelection(link(path, line, line, this.app.vault.getName())),
        ),
    });
    for (const [id, name, fn] of [
      ["comment", "添加源码批注", (v: StudyView) => v.write()],
      ["references", "查看关联笔记", (v: StudyView) => v.context()],
      ["copy", "复制选区链接", (v: StudyView) => v.copy()],
    ] as const)
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const v = this.app.workspace.getActiveViewOfType(StudyView);
          if (!v) return false;
          if (!checking) fn(v);
          return true;
        },
      });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFolder)
          menu.addItem((i) =>
            i
              .setTitle(
                this.config.roots.includes(file.path)
                  ? "研读此目录"
                  : "添加为源码项目",
              )
              .setIcon("folder-code")
              .onClick(() => this.add(file.path).catch(report)),
          );
        if (file instanceof TFile && language(file.path))
          menu.addItem((i) =>
            i
              .setTitle("在源码研读中打开")
              .setIcon("file-code-2")
              .onClick(async () => {
                if (!this.accept(file.path)) {
                  new Notice("请先添加包含该文件的目录");
                  this.pickRoot();
                  return;
                }
                await this.open(file.path);
              }),
          );
      }),
    );
    for (const action of [this.manifest.id, "code-study"]) {
      this.registerObsidianProtocolHandler(action, (p) => {
        void this.follow(p).catch(report);
      });
    }
    this.registerDomEvent(document, "click", (e) => this.intercept(e), true);
    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      const vault = this.app.vault;
      this.registerEvent(
        vault.on("create", (f) => {
          if (f instanceof TFile) this.schedule(f);
        }),
      );
      this.registerEvent(
        vault.on("modify", (f) => {
          if (f instanceof TFile) this.schedule(f);
        }),
      );
      this.registerEvent(
        vault.on("delete", (f) => {
          this.drop(f.path);
          if (f instanceof TFolder) void this.scan();
          this.refresh();
        }),
      );
      this.registerEvent(
        vault.on("rename", (f, old) => {
          this.drop(old);
          if (f instanceof TFile) this.schedule(f);
          else {
            this.config.roots = this.config.roots.map((r) =>
              r === old || inside(r, old) ? f.path + r.slice(old.length) : r,
            );
            void this.saveData(this.config);
            void this.scan();
          }
          this.refresh();
        }),
      );
      this.registerEvent(
        this.app.metadataCache.on("changed", (f) => {
          if (f.extension === "md") this.schedule(f);
        }),
      );
      void this.scan(false).catch(report);
    });
  }
  onunload() {
    this.action?.remove();
    this.stopped = true;
    this.generation++;
    for (const id of this.updates.values()) window.clearTimeout(id);
    window.clearTimeout(this.notifyTimer);
  }
  accept(path: string) {
    return inScope(path, this.config.roots);
  }
  async theme(v: boolean) {
    this.config.dark = v;
    for (const view of this.views) view.setTheme();
    await this.saveData(this.config);
  }
  pickRoot(done?: () => void) {
    let folders = this.app.vault.getAllFolders(true);
    new Picker(this.app, "选择资料库内的源码目录", (q) =>
      folders
        .filter((d) => d.path.toLowerCase().includes(q))
        .map((d) => ({
          title: d.path,
          sub: this.config.roots.includes(d.path) ? "已添加" : "添加为源码项目",
          run: async () => {
            await this.add(d.path, !done);
            done?.();
          },
        })),
    ).open();
  }
  async add(path: string, pick = true) {
    if (!this.app.vault.getFolderByPath(path) && path !== "/")
      throw Error("目录不存在");
    if (!this.config.roots.includes(path)) {
      this.config.roots.push(path);
      await this.saveData(this.config);
    }
    const scanning = this.scan();
    if (pick) this.choose(path);
    await scanning;
  }
  async remove(path: string) {
    this.config.roots = this.config.roots.filter((r) => r !== path);
    await this.saveData(this.config);
    await this.scan(false);
  }
  choose(root?: string) {
    if (!this.config.roots.length) return this.pickRoot();
    const files = this.app.vault
      .getFiles()
      .filter((f) => this.accept(f.path) && (!root || inside(f.path, root)))
      .sort((a, b) => a.path.localeCompare(b.path));
    if (!files.length) {
      new Notice("目录中未发现可读源码。右键其他文件夹添加项目。");
      return;
    }
    new Picker(this.app, "打开源码 · 输入文件名或路径", (q) =>
      files
        .filter((f) => f.path.toLowerCase().includes(q))
        .slice(0, 100)
        .map((f) => ({
          title: f.name,
          sub: f.path,
          run: () => this.open(f.path),
        })),
    ).open();
  }
  async scan(announce = true) {
    const gen = ++this.generation;
    this.skipped = 0;
    this.index.clear();
    this.notes.clear();
    this.refs.clear();
    const files = this.app.vault
      .getFiles()
      .filter(
        (f) =>
          this.accept(f.path) ||
          (f.extension === "md" &&
            (this.config.roots.length > 0 || inside(f.path, prefix))),
      );
    files.sort(
      (a, b) =>
        Number(inside(b.path, prefix)) - Number(inside(a.path, prefix)) ||
        Number(a.extension === "md") - Number(b.extension === "md"),
    );
    let then = performance.now();
    for (const file of files) {
      if (gen !== this.generation || this.stopped) return;
      await this.readOne(file, gen);
      if (performance.now() - then > 25) {
        await new Promise((r) => window.setTimeout(r, 8));
        then = performance.now();
      }
    }
    if (gen !== this.generation) return;
    this.refresh();
    if (announce)
      new Notice(
        "已解析 " +
          this.index.size +
          " 个源码文件" +
          (this.skipped
            ? "，跳过 " + this.skipped + " 个过大或无法读取的文件"
            : ""),
      );
  }
  private drop(path: string) {
    this.rev.set(path, (this.rev.get(path) || 0) + 1);
    this.index.delete(path);
    this.notes.delete(path);
    this.refs.delete(path);
  }
  private schedule(file: TFile) {
    const path = file.path;
    if (
      (file.extension !== "md" && !this.accept(path)) ||
      (!this.config.roots.length && !inside(path, prefix))
    )
      return;
    window.clearTimeout(this.updates.get(path));
    this.updates.set(
      path,
      window.setTimeout(async () => {
        this.updates.delete(path);
        if (
          this.stopped ||
          file.path !== path ||
          this.app.vault.getFileByPath(path) !== file
        )
          return;
        await this.readOne(file, this.generation);
        if (file.extension === "md") this.refresh();
        else {
          for (const view of this.views)
            if (view.path === path) void view.loadSource(true).catch(report);
          this.updateAction();
        }
      }, 180),
    );
  }
  private refresh() {
    window.clearTimeout(this.notifyTimer);
    this.notifyTimer = window.setTimeout(() => {
      if (!this.stopped) {
        for (const v of this.views) v.updateNotes();
        this.updateAction();
      }
    }, 90);
  }
  private async readOne(file: TFile, gen: number) {
    const path = file.path,
      rev = (this.rev.get(path) || 0) + 1;
    this.rev.set(path, rev);
    try {
      if (file.stat.size > maxBytes && !inside(path, prefix)) {
        this.drop(path);
        if (file.extension !== "md") this.skipped++;
        return;
      }
      const text = (await this.app.vault.cachedRead(file)).replace(
        /\r\n?/g,
        "\n",
      );
      if (
        gen !== this.generation ||
        rev !== this.rev.get(path) ||
        path !== file.path ||
        this.stopped
      )
        return;
      if (file.extension === "md") {
        const rec = inside(path, prefix) ? records(text, path) : [];
        if (rec.length) this.notes.set(path, rec);
        else this.notes.delete(path);
        const found: Ref[] = sourceUrls(text)
          .map((x) => ({ ...x, note: path }))
          .filter(
            (x) => !rec.some((r) => r.id === x.id) && this.accept(x.path),
          );
        for (const ref of this.app.metadataCache.getFileCache(file)?.links ||
          []) {
          let v = this.resolve(ref.link, path);
          if (v) found.push({ ...v, note: path, id: "" });
        }
        if (found.length) this.refs.set(path, found);
        else this.refs.delete(path);
      } else if (this.accept(path)) this.index.set(path, parse(path, text));
    } catch (err) {
      this.drop(path);
      this.skipped++;
      console.warn("Interactive Code Notes", path, err);
    }
  }
  resolve(raw: string, from: string) {
    const { path, subpath } = parseLinktext(raw);
    if (!language(path)) return;
    const actual =
      this.app.vault.getFileByPath(path) ||
      this.app.metadataCache.getFirstLinkpathDest(path, from);
    if (!actual || !this.accept(actual.path)) return;
    let match = /^#L(\d+)(?:-L?(\d+))?$/i.exec(subpath);
    if (subpath && !match) return;
    return {
      path: actual.path,
      line: Number(match?.[1] || 1),
      end: Number(match?.[2] || match?.[1] || 1),
    };
  }
  backlinks(file: TFile) {
    const out: Row[] = [],
      seen = new Set<string>();
    const pointsTo = (target: string, from: string) =>
      this.app.metadataCache.getFirstLinkpathDest(
        parseLinktext(target).path,
        from,
      )?.path === file.path;
    const add = (
      path: string,
      line: number,
      end: number,
      kind: string,
      id = "",
    ) => {
      if (!this.accept(path)) return;
      const key = path + "#" + line + "#" + id;
      if (seen.has(key)) return;
      seen.add(key);
      const name = enclosingFor(this.index.get(path), line);
      out.push({
        title:
          path.split("/").pop() +
          "  " +
          (name ? name + "()  " : "") +
          "L" +
          line,
        sub: kind + " · " + path,
        run: () => this.open(path, line, end, id),
      });
    };
    for (const r of this.refs.get(file.path) || [])
      add(r.path, r.line, r.end, "笔记引用", r.id);
    for (const [path, index] of this.index)
      for (const r of index.refs)
        if (pointsTo(r.target, path)) add(path, r.line, r.line, "源码注释");
    for (const rec of this.allNotes()) {
      if (
        rec.note === file.path ||
        [...rec.body.matchAll(/\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g)].some(
          (m) => pointsTo(m[1], rec.note),
        )
      )
        add(
          rec.path,
          rec.anchor.line,
          rec.anchor.end,
          "批注 · " + rec.kind,
          rec.id,
        );
    }
    return out;
  }
  private updateAction() {
    this.action?.remove();
    this.action = undefined;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView),
      file = view?.file;
    if (!file || !view || this.stopped) return;
    const rows = this.backlinks(file);
    if (rows.length)
      this.action = view.addAction(
        "file-code-2",
        "关联源码 · " + rows.length,
        () => this.showBacklinks(file),
      );
  }
  showBacklinks(file: TFile) {
    const rows = this.backlinks(file);
    if (!rows.length) {
      new Notice("当前笔记还没有关联源码");
      return;
    }
    new Picker(this.app, "关联源码 · " + file.basename, (q) =>
      rows.filter((r) => (r.title + r.sub).toLowerCase().includes(q)),
    ).open();
  }
  private intercept(e: MouseEvent) {
    if (e.defaultPrevented || e.button !== 0 || !(e.target instanceof Element))
      return;
    const el = e.target.closest<HTMLElement>(
      "a.internal-link, a.external-link, .nav-file-title[data-path], .cm-hmd-internal-link",
    );
    if (!el) return;
    const text =
      el.dataset.href ||
      el.getAttribute("href") ||
      el.dataset.path ||
      el.textContent ||
      "";
    if (/^obsidian:\/\/(?:interactive-code-notes|code-study)\?/.test(text)) {
      const url = new URL(text);
      if (url.searchParams.get("vault") !== this.app.vault.getName()) return;
      e.preventDefault();
      e.stopPropagation();
      void this.follow(Object.fromEntries(url.searchParams)).catch(report);
      return;
    }
    const v = this.resolve(
      text,
      this.app.workspace.getActiveFile()?.path || "",
    );
    if (!v) return;
    e.preventDefault();
    e.stopPropagation();
    void this.open(v.path, v.line, v.end).catch(report);
  }
  async open(path: string, line = 1, end = line, id = "") {
    const f = this.app.vault.getFileByPath(path);
    if (!f || !this.accept(path)) throw Error("文件不存在或未添加其源码目录。");
    if (f.stat.size > maxBytes) throw Error("只支持 2 MiB 以内的源码。");
    const workspace = this.app.workspace;
    let leaf =
      this.views.find((v) => v.path === path)?.leaf || workspace.getLeaf("tab");
    await leaf.setViewState({
      type: TYPE,
      active: true,
      state: { path, line, end, id },
    });
    await workspace.revealLeaf(leaf);
    if (leaf.view instanceof StudyView) leaf.view.locate(line, end, id);
  }
  async follow(p: Record<string, string>) {
    if (p.vault && p.vault !== this.app.vault.getName())
      throw Error("该链接属于其他资料库。");
    const r = p.id ? this.allNotes().find((n) => n.id === p.id) : null;
    if (p.id && !r) {
      new Notice("批注尚未载入或已移除，请完成扫描后重试。");
      return;
    }
    await this.open(
      r?.path || p.path,
      Number(p.line) || 1,
      Number(p.end) || Number(p.line) || 1,
      p.id,
    );
  }
  allNotes() {
    return [...this.notes.values()].flat();
  }
  related(path: string) {
    return [...this.refs.values()].flat().filter((r) => r.path === path);
  }
  save(
    path: string,
    source: string,
    from: number,
    to: number,
    body: string,
    kind: string,
  ) {
    const task = this.queue.then(async () => {
      const vault = this.app.vault;
      const file = vault.getFileByPath(path);
      if (!file || !this.accept(path) || !body.trim())
        throw Error("请确认文件范围并填写批注。");
      if ((await vault.read(file)).replace(/\r\n?/g, "\n") !== source)
        throw Error("源码刚刚变化，请重新核对选区后保存。");
      const note = notePath(path);
      const record: RecordNote = {
        id: crypto.randomUUID(),
        path,
        kind,
        anchor: anchor(
          source,
          this.index.get(path) || parse(path, source),
          from,
          to,
        ),
        body: body.trim(),
        note,
      };
      if (!vault.getFolderByPath(prefix)) await vault.createFolder(prefix);
      const entry = serialize(record, vault.getName());
      let md = vault.getFileByPath(note);
      if (!md)
        md = await vault.create(
          note,
          "# " + file.name + " 研读批注\n\n`" + path + "`\n" + entry,
        );
      else
        await vault.process(md, (t) => {
          if (
            !t.includes("`" + path + "`") &&
            !records(t, note).some((r) => r.path === path)
          )
            throw Error("已存在同名非批注文件。");
          return t.trimEnd() + "\n" + entry;
        });
      await this.readOne(md, this.generation);
      this.refresh();
      return record;
    });
    this.queue = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  search(seed = "", insert?: (path: string, line: number) => void) {
    if (!this.config.roots.length) return this.pickRoot();
    const run = (path: string, line: number) => () =>
      insert ? insert(path, line) : this.open(path, line);
    new Picker(
      this.app,
      insert ? "选择要引用的文件或方法" : "搜索源码、批注与关联笔记",
      (q) => {
        const exact: Row[] = [],
          rest: Row[] = [],
          notes: Row[] = [];
        for (const [path, idx] of this.index) {
          if (path.toLowerCase().includes(q) && rest.length < 90)
            rest.push({
              title: path.split("/").pop()!,
              sub: path,
              run: run(path, 1),
            });
          if (q)
            for (const s of idx.symbols) {
              if (!s.name.toLowerCase().includes(q)) continue;
              const rows = s.name.toLowerCase() === q ? exact : rest;
              if (rows.length < 90)
                rows.push({
                  title: s.signature,
                  sub: path + " · L" + s.line,
                  run: run(path, s.line),
                });
            }
        }
        if (!insert) {
          for (const n of this.allNotes())
            if (
              (n.body + n.anchor.signature + n.path).toLowerCase().includes(q)
            )
              notes.push({
                title: n.kind + " · " + n.body.slice(0, 68),
                sub: n.anchor.signature || n.path,
                run: () => this.open(n.path, n.anchor.line, n.anchor.end, n.id),
              });
          for (const [path, refs] of this.refs)
            if (
              path.toLowerCase().includes(q) ||
              refs.some((r) =>
                (
                  r.path +
                  " " +
                  (enclosingFor(this.index.get(r.path), r.line) || "")
                )
                  .toLowerCase()
                  .includes(q),
              )
            )
              notes.push({
                title: path,
                sub: "引用源码的笔记",
                run: () => this.app.workspace.openLinkText(path, "", true),
              });
        }
        return [...exact.slice(0, 35), ...notes.slice(0, 25), ...rest];
      },
    ).open();
  }
}
function enclosingFor(parsed: Parsed | undefined, l: number) {
  return parsed?.symbols.find(
    (s) => s.kind === "method" && s.line <= l && s.end >= l,
  )?.name;
}
