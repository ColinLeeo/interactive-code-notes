# Interactive Code Notes

在 Obsidian 的桌面标签页中阅读资料库里的源码。选中几行写一条批注，再从相关笔记回到原位置。插件跟随 Obsidian 的界面语言：中文环境使用简体中文，其他语言环境使用英文。

[英文版](README.md)

## 第一次使用

1. 在 Obsidian 桌面版打开资料库，进入「设置 → 第三方插件」，搜索并安装 **Interactive Code Notes**，然后启用。也可以打开[插件市场页面](https://community.obsidian.md/plugins/interactive-code-notes)。
2. 在文件树右键选中一个**库内文件夹**，选择「添加为源码项目」。也可以使用命令面板的「Interactive Code Notes · 添加源码项目」。无需调整目录布局或分支。
3. 在文件选择框输入文件名。之后可点左侧源码图标或调用「打开源码」。即便文件树隐藏了不支持的扩展名，也可以从插件命令打开文件。
4. 选中一段源码，右键「添加批注」，写下内容，点「关联笔记」插入已有笔记的双链，保存。每份有批注的源码对应一篇 Markdown 笔记。新建中文资料库时，默认目录是 `源码批注/`。切换界面语言后会继续使用已有批注及其目录。
5. 打开被引用的笔记，点击标题栏中的源码按钮，或运行「查看当前笔记关联的源码」。选择关联位置，跳回原文件和行号。

## 在两边建立引用

- 读源码时，可直接点击注释里的 `[[页读取与分页]]` 或 `[[笔记名#小节|显示文字]]`。双链只在解析器识别的代码注释里提取。个人理解可以放进批注，源码保持只读。
- 在 Markdown 阅读视图中，点击 `[[项目/IoTDB/SeriesScanUtil.java#L625-L627|分页分支]]` 跳到选区。使用库内完整路径可消除同名文件的歧义。命令「插入源码引用」可搜索文件和方法。在源码里点链条按钮可复制当前选区的 Markdown 链接。在引用的行上使用「查看关联笔记」，可以回到写下解释的笔记。
- 普通行号链接定位到指定行。自动生成的**批注原文**带有稳定 ID 和原文上下文。源码前方增删行时，优先核对方法签名、摘录和相邻行。无法唯一匹配时显示「待重新定位」，可以打开批注笔记对照。文件移动或改名后不会自动迁移旧批注。
- 在生成的 Markdown 中可编辑正文或增加双链。保留代码摘录、HTML 注释标记和块 ID。插件重新扫描后可恢复批注。一个选区最多 200 行、32,000 字符。批注目录和隐藏标记中包含所选源码及相邻行，分享或同步笔记前请留意其中的内容。

## 用智能助手生成带源码引用的说明

[配套技能](skills/interactive-code-notes/SKILL.md)会引导助手阅读指定逻辑、核对行号，把对应的源码链接写进说明。使用 Codex 时，将[整个技能目录](skills/interactive-code-notes)复制到 `~/.codex/skills/`，或将[技能压缩包](https://github.com/ColinLeeo/interactive-code-notes/releases/latest/download/interactive-code-notes-skill.zip)解压到该目录。技能和插件可以分别安装。

在已添加源码项目的资料库中，可以这样提问：

> 用 $interactive-code-notes 解释 Reader.nextPage 在什么条件下会跳过空页。把说明写入「设计/分页策略.md」，在每个分支旁链接对应的源码行。

## 编辑器操作

| 操作 | 入口 |
|---|---|
| 当前文件的方法和类型 | 右上角文件结构按钮或 ⌘F12 |
| 项目文件、符号、批注和关联笔记 | 编辑器内双击 Shift 或放大镜 |
| 当前文件内查找 | ⌘F 或 Ctrl+F |
| 跳到定义 | 点击代码中的同名调用，或把光标放在名称上按 ⌘B / Ctrl+B |
| 返回与前进 | 顶部箭头，或 ⌘[ 与 ⌘] |
| 批注 | 拖选源码后右键，或按 ⌥Enter / Alt+Enter |
| 查看与修改 | 点行号旁图标，选择「打开批注原文」 |
| 配色 | 右上角日月按钮，支持浅色和 Darcula 深色 |

快捷键被系统占用时可使用工具栏和命令面板。移除项目范围只会清除索引，保留源文件和笔记。

## 范围与限制

支持 Java、C/C++、JavaScript、TypeScript、JSX/TSX 和 Python。按语法树提取常见的类、方法和函数声明。局部跳转依赖符号名，同名候选需手动选择。跨文件可通过搜索定位，不做完整的类型推断或调用链推导。当前不负责编辑、编译或执行源码。

仅读取库内数据。选定项目后会扫描所选目录的源码和全库 Markdown 中的源码引用。默认排除 `.git`、`node_modules`、`target`、`build`、`dist` 等目录，单个源码文件和普通笔记上限 2 MiB。索引在内存中，启动和手动重新扫描时重建，文件发生变化后自动更新。插件本身不联网，不上传代码，无需登录。配置使用 Obsidian 插件数据，批注保存在可阅读的 Markdown 中。

## 工程与验证

使用 Node.js 22 或更新版本及 pnpm。安装依赖后运行测试和构建。

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

输出位于 `dist/interactive-code-notes/`，第三方许可在 `THIRD-PARTY.txt`。手动安装时，将[发行包](https://github.com/ColinLeeo/interactive-code-notes/releases/latest)中的 `main.js`、`manifest.json` 和 `styles.css` 放入资料库的 `.obsidian/plugins/interactive-code-notes/` 目录。

- `src/core.ts` 管理语言解析、批注定位和 Markdown 格式。
- `src/main.ts` 管理目录范围、增量索引、链接解析和 Obsidian 命令。
- `src/view.ts` 与 `src/styles.css` 实现编辑器、批注、检索与定位交互。
- `tests/core.test.ts` 覆盖目录边界、语法解析、选区重定位、Markdown 回读和特殊字符路径。

## 从 Code Study 升级

先在 Obsidian 中停用旧插件，再启用 Interactive Code Notes 并重新选择源码目录。同一资料库中的旧批注和源码链接会继续生效。
