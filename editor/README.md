# IDEF0 可视化编辑器（MVP）

这是 IDEF0 Analysis 之外的人工建模入口，位于独立目录，不进入 Skill 包。

编辑器有两种运行方式，源码和规则只有一份：

1. **本地 Node 服务**（开发与日常编辑）：可写回源 JSON，构建 HTML 写到模型旁边的 `<name>.idef0/index.html`。
2. **单文件 HTML**（发布产物）：把编辑器界面、浏览器 API 桥接、校验、布局、渲染和最终阅读器构建全部内联进一个 HTML；双击即可离线使用，保存 JSON / 构建 HTML 通过浏览器下载完成。

```text
人工可视化编辑 → 同一份 JSON → 同一套 validate / layout / render → 最终 HTML
```

编辑器只改语义：活动、ICOM 端口、流、层级。**不做**拖拽活动框、缩放活动框、调整斜向阶梯、自由折线或流的摆放；预览使用 `lib/layout.mjs` + `lib/svg.mjs` 的现有自动版式，因此编辑器预览与最终 build 产物一致。完整交互契约见 [`INTERACTION-SPEC.md`](INTERACTION-SPEC.md)。

![编辑器：层级树 / 实时预览 / 活动 ICOM 表单](../docs/editor/preview.png)

点击活动后，右侧直接展开它的输入、控制、输出和机制，预览同步进入活动聚焦（选中活动与相连 ICOM 高亮，其他内容淡化）。每个箭头下列出流分支；点击分支即可在下方编辑源、目标与标签，选中后预览切换为流聚焦并高亮对应主干/分支。活动端下拉只列“活动 + ICOM 角色”（如 `A5 效果对比与适用条件 · 输入`），具体端口按流名称自动复用或新建；边界端必须选择具体边界端口（如 `边界 · 输入「客户请求」`）。

![编辑器：流编辑](../docs/editor/preview-flows.png)

状态页包含四态 rail、定义、修订、最后记录、历史和带审计字段的推进表单：

![编辑器：状态](../docs/editor/preview-status.png)

## 本地 Node 模式

```bash
node editor/server.mjs --model path/to/model.json
node editor/server.mjs --model path/to/model.json --port 4173 --open
node editor/server.mjs                 # 无模型时使用 editor/.workspace/model.json
```

Windows 下可直接双击 `editor/start.cmd`；macOS/Linux 可运行 `./editor/start.sh`。两者都会启动本机服务并打开浏览器。

默认只监听 `127.0.0.1`，不联网、不引入运行时依赖。

## 单文件模式（发布产物）

先构建单文件编辑器：

```bash
npm run build:editor
# 或：node scripts/build-editor.mjs [output-dir]
```

默认输出到 git 忽略的 `dist/`：

```text
dist/idef0-editor-<version>.html
dist/idef0-editor-<version>.html.sha256
```

这个 HTML 可以直接双击以 `file://` 打开。所有功能都在浏览器内完成：

- 打开后默认载入 starter template；用“导入”选择已有 `.idef0.json`；
- “渲染”调用同一套 `prepareModel → layoutDiagram → renderSvg`；
- “保存 JSON”下载当前模型；“构建 HTML”下载与 CLI 相同的单文件阅读器；
- 状态推进仍按 `WORKING → DRAFT → RECOMMENDED → PUBLICATION` 逐级校验，并记录责任人、原因、日期与模型 hash；单文件模式下会同时下载更新后的 JSON。

单文件模式不能直接覆盖磁盘上的原文件，这是浏览器 `file://` 的安全边界；下载的 JSON 仍是源数据，后续可再次“导入”。单文件产物是构建结果，源码仓库只保留模块化源码，不保留生成后的 HTML（`dist/` 已加入 `.gitignore`）。CI 会把当前提交构建出的编辑器保存为 workflow artifact；打 tag 发布时，Release 会附加带版本号的 HTML 与校验文件。

### 源码如何分模块

单文件 HTML 不是手工维护的源文件，而是由 `scripts/build-editor.mjs` 从模块生成：

- `editor/public/index.html`：三栏界面骨架；
- `editor/public/app.js`：表单编辑、层级联动、诊断、选择与状态面板；
- `editor/standalone.mjs`：单文件模式的浏览器 API 桥接，把 `/api/*` 请求映射到共享核心，并把写入改成下载；
- `editor/core.mjs`：无 Node 依赖的校验、预览、状态推进和最终 HTML 构建核心，本地服务与单文件模式共用；
- `lib/*.mjs`：模型、布局、SVG、页面/阅读器构建规则；
- `editor/standalone-builder.mjs`：无第三方依赖的构建器，解析本仓库的 ESM 模块并在构建时内联 CSS/JS。

构建器只支持本仓库当前使用的相对 ESM import/export 形式；遇到 `node:*`、非相对导入或未知导入/导出语法会直接报错，避免生成悄悄失效的产物。

## 基本流程

1. **层级树**：A-0 → A0 → A2…；点击切换当前层级。
2. **模型**：标题、项目、作者、日期、目的、观点；状态可在面板中查看并按受审计的规则推进。
3. **活动**：添加/删除/重命名活动；为活动添加/删除子层。新增子层时会自动继承父活动的 ICOM，并生成初始子活动及其边界流。
4. **ICOM**：点击活动（列表或预览中的活动框）后展开输入、控制、输出、机制。箭头（底层端口）在这里自动创建/复用；不再需要先到独立端口页建立端点。
5. **流**：每个箭头下列出分支；点击分支后在原处编辑源、目标、标签。活动端选择活动和 ICOM 角色，具体端口按流名称自动复用/新建；边界端选择具体边界端口；边界流固定一端，内部流两端可选。角色错误、端点不存在等由现有 `validate` 报诊断。
6. **边界**：当前层的父活动端口显示在“本层边界”中，可改名和增删；修改会同步影响父层活动和子层边界。
7. **状态**：四个 FIPS 183 状态（WORKING / DRAFT / RECOMMENDED / PUBLICATION）的 rail、定义、当前状态、修订、历史与最后记录都在“模型”页；可直接填写责任人/原因/日期推进状态，服务端使用与 CLI 相同的逐级校验并写回 `meta.statusHistory`。
8. **渲染**：新增/删除箭头、流、活动和应用流编辑后自动刷新预览；文本修改仍点击“渲染”（或 `Ctrl+Enter`）更新预览。点击画布中的活动会联动右侧属性面板与高亮。
9. **保存 JSON**：本地模式写回源文件（`Ctrl+S`）；单文件模式下载 JSON。
10. **构建 HTML**：本地模式调用现有 `build`，输出 `<name>.idef0/index.html`；单文件模式下载同规则的单文件 HTML。

## 设计约束

- JSON 保持 `schema_version` / `meta` / `context` / `activities` / `flows` 结构，不含编辑器专属字段。
- 端口仍保留在 JSON IR 中，作为箭头定义和流的引用端点；界面只隐藏“先建端口再连线”的低层步骤。
- 预览与构建复用 `prepareModel`、`layoutDiagram`、`renderSvg`、`renderBundle` / `buildModel`，不复制布局算法。
- 节点编号、父层边界、ICOM 角色由现有模型层推导；编辑器只维护 authored JSON。
- 保存前要求模型无 error；warning 会保留并在诊断面板显示。
- 状态推进走与 `idef0 status` 相同的状态机（逐级、必填 by/note/date、写 hash），编辑器不把审批记录放进 localStorage。
- 单文件编辑器复用同一份 `editor/core.mjs` 与 `lib/*.mjs`；它不复制布局/渲染算法，也不产生编辑器专属的 JSON 方言。

## 非目标（MVP）

- 自由拖拽/缩放活动框、手工调整流线；
- 撤销/重做、多人协作、云端存储、鉴权；
- 编辑器专属 JSON 方言；
- 单文件模式下直接覆盖原文件（只能通过下载保存）；
- 在单文件模式中执行 Node 专属的文件系统操作。

## 文件

```text
editor/
  core.mjs            浏览器安全的共享核心：预览、校验、状态、构建
  standalone.mjs      单文件模式的 /api 桥接与下载
  standalone-builder.mjs  生成单文件编辑器的模块打包/内联器
  server.mjs          本机 HTTP 服务：静态页 + preview/save/status/build API
  start.cmd            Windows 双击启动（Node + 浏览器）
  start.sh             macOS/Linux 启动
  public/index.html   三栏界面：层级树 / 预览 / 属性
  public/app.js       活动 ICOM 与流内联编辑、层级联动、状态推进、诊断、渲染调用
  public/style.css    编辑器 chrome；预览样式来自 /preview.css
  smoke.mjs           HTTP 端到端冒烟测试
  .workspace/         无 --model 时的工作副本（git 忽略）
  INTERACTION-SPEC.md 活动中心 ICOM 交互规范
```

发布脚本位于 `scripts/build-editor.mjs`。构建产物不进入版本库。

## 测试

```bash
node editor/smoke.mjs
node test/editor-standalone-smoke.mjs   # 需要本地 Chrome 或 Edge
```

本地模式测试会复制模板到临时目录，启动本机服务，验证预览、添加活动、添加端口/流、保存、构建和产物存在，然后清理。单文件测试会先构建产物，再通过 `file://` 打开并验证离线预览、现有流端点/边界流编辑、子层自动继承、新增箭头与流、JSON 下载和 HTML 下载；它不会把产物写进仓库。
