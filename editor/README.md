# IDEF0 可视化编辑器（MVP）

这是 IDEF0 Analysis 之外的人工建模入口，位于独立目录，不进入 Skill 包。

```text
人工可视化编辑 → 同一份 JSON → 同一套 validate / layout / render → 最终 HTML
```

编辑器只改语义：活动、ICOM 端口、流、层级。**不做**拖拽活动框、缩放活动框、调整斜向阶梯、自由折线或流的摆放；预览使用 `lib/layout.mjs` + `lib/svg.mjs` 的现有自动版式，因此编辑器预览与最终 build 产物一致。

![编辑器：层级树 / 实时预览 / 活动与端口表单](../docs/editor/preview.png)

## 启动

```bash
node editor/server.mjs --model path/to/model.json
node editor/server.mjs --model path/to/model.json --port 4173 --open
node editor/server.mjs                 # 无模型时使用 editor/.workspace/model.json
```

默认只监听 `127.0.0.1`，不联网、不引入运行时依赖。浏览器打开终端里打印的地址。

## 基本流程

1. **层级树**：A-0 → A0 → A2…；点击切换当前层级。
2. **模型**：标题、项目、作者、日期、目的、观点；状态只读，用 CLI 推进。
3. **活动**：添加/删除/重命名活动；为活动添加/删除子层。
4. **端口**：编辑当前层级边界端口，以及选中活动的输入/控制/输出/机制端口。
5. **流**：选择源端口和目标端口建立 flow；角色错误、端点不存在等由现有 `validate` 报诊断。
6. **渲染**：点击“渲染”（或 `Ctrl+Enter`）重新布局并更新预览；点击画布中的活动会联动右侧属性面板与高亮。
7. **保存 JSON**：写回源文件（`Ctrl+S`）。
8. **构建 HTML**：保存后调用现有 `build`，输出到模型旁的 `<name>.idef0/index.html`。

## 设计约束

- JSON 保持 `schema_version` / `meta` / `context` / `activities` / `flows` 结构，不含编辑器专属字段。
- 预览与构建复用 `prepareModel`、`layoutDiagram`、`renderSvg`、`buildModel`，不复制布局算法。
- 节点编号、父层边界、ICOM 角色由现有模型层推导；编辑器只维护 authored JSON。
- 保存前要求模型无 error；warning 会保留并在诊断面板显示。
- 状态推进仍走 `idef0 status`，编辑器不写审批历史。

## 非目标（MVP）

- 自由拖拽/缩放活动框、手工调整流线；
- 撤销/重做、多人协作、云端存储、鉴权；
- 编辑器专属 JSON 方言；
- 在编辑器里直接推进评审状态。

## 文件

```text
editor/
  server.mjs          本机 HTTP 服务：静态页 + preview/save/build API
  public/index.html   三栏界面：层级树 / 预览 / 属性
  public/app.js       表单编辑、层级联动、诊断、渲染调用
  public/style.css    编辑器 chrome；预览样式来自 /preview.css
  smoke.mjs           HTTP 端到端冒烟测试
  .workspace/         无 --model 时的工作副本（git 忽略）
```

## 测试

```bash
node editor/smoke.mjs
```

测试会复制模板到临时目录，启动本机服务，验证预览、添加活动、添加端口/流、保存、构建和产物存在，然后清理。
