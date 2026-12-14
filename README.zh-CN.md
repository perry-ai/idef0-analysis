# IDEF0 分析

[English](README.md) · **简体中文**

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](package.json)

把一个系统或流程的描述转换成**多层 IDEF0 功能模型**：输入一个 JSON 文件，输出一个自包含 HTML。所有层级都内嵌在同一个文件中，用 `#/A2` 路由。

![A0 订单履约图](docs/order-fulfillment/preview-a0.png)

## 快速开始

需要 Node.js 18+。无需安装依赖。

```bash
node bin/idef0.mjs validate examples/order-fulfillment.idef0.json
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/order-fulfillment

# 可选：每层输出一个 HTML
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/split --split

# 从模板开始
node bin/idef0.mjs template my-model.idef0.json
```

构建后打开 `demo/order-fulfillment/index.html`。

## 作为 Agent Skill 使用

本仓库同时是一个 Skill。加载 [`SKILL.md`](SKILL.md)，然后用自然语言描述模型：

> 用 IDEF0 画一个“订单履约管理”的功能模型：从接单、库存分配、拣货包装、承运发运到履约结算，异常处理要能回到分配和拣货。库存分配和拣货包装各拆一层。输出到 `.idef0/order/`。

Skill 会设计层级、写 JSON、校验、修复提示、构建 HTML，并报告入口路径。后续直接用自然语言改需求即可，不需要手改生成的 HTML。

第一次安装时，从[最新 Release](https://github.com/perry-ai/idef0-analysis/releases/latest) 下载 Skill zip，解压到 skills 目录；需要逐步说明时看 [`docs/import-skill-quickstart.md`](docs/import-skill-quickstart.md)。

## 阅读器

| 操作 | 效果 |
|---|---|
| 单击活动 | 显示说明和 ICOM，聚焦该活动及其 ICOM 流，只动画连接的分支 |
| 双击 / Enter / 右键 | 在同一个 HTML 内打开子图 |
| 单击流标签 | 高亮对应流；再次点击取消 |
| 单击 STATUS 状态 | 打开只读定义/历史面板（不会改模型状态） |
| `M` | 切换全图流动 |
| `F`、拖拽、滚轮 | 适应、平移、缩放 |
| `T`、`?`、`G` | 主题、帮助、层级抽屉 |
| 打印 | 只打印当前层级，不显示阅读器界面；状态和最后批准信息保留 |

![单击 A2：检查器和相连分支](docs/order-fulfillment/demo-inspector.gif)

<p align="center"><sub>单击 A2：打开检查器，动画相连分支。</sub></p>

![打开 A2 子图](docs/order-fulfillment/demo-drilldown.gif)

<p align="center"><sub>打开 A2 子图，地址切换到 <code>#/A2</code>。</sub></p>

![点击流标签高亮控制流 bundle](docs/order-fulfillment/demo-flow.gif)

<p align="center"><sub>点击“合规与风控规则”：高亮对应控制流 bundle。</sub></p>

## 编辑器（MVP）

需要手工定义活动、端口和流时，仓库另外提供独立的本地编辑器 [`editor/`](editor/README.md)，无需安装依赖：

```bash
node editor/server.mjs --model my-model.idef0.json --open
# Windows 可直接双击 editor/start.cmd
```

它是**语义编辑器 + 预览**，不是自由画布：编辑同一份 JSON IR，复用同一套 `validate → layout → render → build`。明确不提供拖拽/缩放活动框、自定义走线或自由摆放。点击“渲染”重新布局当前层级；“保存 JSON”写回源文件；“构建 HTML”生成与 CLI 相同的单文件产物。现在从活动出发编辑：点击活动直接展开输入、控制、输出、机制，流分支就在对应箭头下编辑；活动端只选活动和 ICOM 角色，具体端口按流名称自动复用或新建，边界端则选择具体边界端口；新增子层会自动继承父活动的 ICOM。模型页带完整的四态 FIPS 183 rail、定义、历史，以及带审计字段的状态推进表单。

同一个编辑器还可以构建为**完全内联的单文件 HTML**，双击即可离线使用，无需 Node 服务：

```bash
npm run build:editor
# dist/idef0-editor-<version>.html + .sha256
```

单文件模式复用同一套模块化源码与渲染规则；它通过“导入”打开 JSON，通过下载保存 JSON / 构建 HTML。构建产物不提交到仓库：CI 会把当前提交的编辑器作为 workflow artifact，tag 发布时作为 Release 资产附带。源码仍按 `editor/core.mjs`、`editor/standalone.mjs`、`lib/*.mjs` 等模块划分，单文件 HTML 只是构建结果。

## 产物

```text
index.html              所有层级内嵌，hash 路由
idef0-manifest.json     节点、路由、父层、深度、数量
```

构建会先检查所有路由，再写文件；同一模型输出字节级一致。`--split` 表示每层一个 HTML。

## 模型

模型是一份小型 JSON IR：

```json
{
  "schema_version": 1,
  "meta": { "title": "订单履约管理", "purpose": "…", "viewpoint": "…" },
  "context": {
    "label": "订单履约管理",
    "decomposition": {
      "activities": [{ "id": "receive", "label": "接收订单" }],
      "flows": [{ "from": ".order", "to": "receive.order" }]
    }
  }
}
```

- `.<port>` 是父层边界箭头，`activity.port` 是内部箭头。
- 节点编号自动推导：A-0 → A0 → A1… → A11…。
- 每个子图继承父层边界端口。

详细说明见 [`references/model-reference.md`](references/model-reference.md)、[`references/idef0-concepts.md`](references/idef0-concepts.md) 和 [`references/authoring-guide.md`](references/authoring-guide.md)。

## 校验

```bash
node bin/idef0.mjs validate model.json --json
node bin/idef0.mjs build model.json --out out/ --strict

# 状态是可审计的生命周期，不是阅读器开关
node bin/idef0.mjs status model.json
node bin/idef0.mjs status model.json --set draft --by "作者" --note "提交评审"
```

`--strict` 会把 warning 当成失败，适合 CI。诊断会带 JSON 路径和修复提示。状态按 `WORKING → DRAFT → RECOMMENDED → PUBLICATION` 逐级推进，把日期、责任人、原因和模型 hash 写进 `meta.statusHistory`；跳级会被拒绝。阅读器只展示状态与历史。

## Skill 包

带 Tag 的版本会发布：

```text
idef0-analysis-skill-<version>.zip
idef0-analysis-skill-<version>.zip.sha256
```

zip 是目录式 Skill：解压到 skills 目录，注册 `idef0-analysis/`，根目录是 `SKILL.md`。包内包含 CLI、schema、模板、references、示例、许可证和包元数据。npm 发布目前关闭。

发版规则见 [`RELEASING.md`](RELEASING.md)。

## 测试

```bash
npm test
node test/browser-smoke.mjs   # 需要 Chrome 或 Edge
npm run test:editor           # 编辑器 HTTP 端到端
npm run test:editor:standalone  # 单文件编辑器 file:// 与下载端到端
```

## 限制

- 只做 IDEF0，不是通用架构图、BPMN 或时序图工具。
- 每张图只有一条斜向阶梯，不支持自由摆放。
- 生成的 HTML 需要 JavaScript 才能做路由和流动动画。
- 单文件编辑器模式通过下载保存 JSON / HTML，不能直接覆盖本地原文件。

## 参与贡献

见 [`CONTRIBUTING.md`](CONTRIBUTING.md)、[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) 和 [`SECURITY.md`](SECURITY.md)。议案、已实现项和已否决/暂缓项统一记录在 [`ROADMAP.md`](ROADMAP.md)。不要在 issue 或 fixture 中放客户名、内部 URL 或凭据。

## 致谢

本项目的产物思路与单文件可视化报告方式部分借鉴自 [Archify](https://github.com/tt-a1i/archify)。IDEF0 分析在其图表思路基础上，针对 IDEF0 做了模板定制、版式与校验、以及多层级下钻功能开发；本项目是独立实现，运行时不依赖 Archify，也不属于 Archify 官方项目。

## 许可证

MIT。Copyright © 2026 perry-ai。IDEF0 由 FIPS PUB 183 (1993) 标准化；本项目是独立实现。
