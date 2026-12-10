# IDEF0 分析

[English](README.md) · **简体中文**

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](package.json)

IDEF0 分析是一个独立工程：把一个系统或流程的描述转换成**多层 IDEF0 功能模型**，输入一个 JSON 文件，输出一个自包含 HTML。所有层级都内嵌在同一个文件里，用 `#/A2` 这样的地址路由，不需要维护一整个页面文件夹。

IDEF0 与通用架构图、流程图是两套表达体系：固定的 ICOM 四边、带节点编号的逐层拆解、上下文图，以及父子层之间的箭头连续性。本项目使用 JSON IR、构建前校验和单文件 HTML，并实现浅色图纸风格的 IDEF0 渲染器与真正的下钻链路。深色模式仍作为阅读器偏好保留。

> **第一次使用 Agent Skill？** 请看[从 GitHub Release 导入并完成第一次建模的中文实操指南](docs/import-skill-quickstart.md)，覆盖下载 zip、在 Trae 或其他支持 Skill 的 Agent 中安装，以及模型会做什么。

![A0 订单履约图](docs/order-fulfillment/preview-a0.png)

<p align="center"><sub>A0：斜向层叠的六个活动、ICOM 箭头、占满内框的上下信息栏，以及反馈回路。</sub></p>

## 快速开始

```bash
# 在代码库根目录校验
node bin/idef0.mjs validate examples/order-fulfillment.idef0.json

# 构建单文件报告
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/order-fulfillment

# 可选：每层输出一个 HTML，而不是单文件
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/split --split

# 打开 demo/order-fulfillment/index.html
```

无需全局安装：直接从 checkout 运行 CLI。GitHub Release 另提供独立的 Skill zip，供不想下载整个仓库的 Agent 使用。

无需安装依赖、无需联网，Node 18+ 即可运行。

从模板创建新模型：

```bash
node bin/idef0.mjs template my-model.idef0.json
node bin/idef0.mjs validate my-model.idef0.json
```

## 用自然语言建模

这个目录同时是一个 Agent Skill。加载 [`SKILL.md`](SKILL.md)（或让 Agent 指向它），然后用自然语言描述主题：

> 用 IDEF0 画一个“订单履约管理”的功能模型：从接单、库存分配、拣货包装、承运发运到履约结算，异常处理要能回到分配和拣货。库存分配和拣货包装各拆一层。输出到 `.idef0/order/`。

Skill 会提取目的/视角、活动、ICOM 和流，写入 JSON、校验、构建单文件 HTML，并报告入口链接和提示。后续可以直接用自然语言改模型（“把异常处理拆开”“营销不在范围内”“库存分配改叫库存预占”）；Agent 修改 JSON 后重新构建，而不是手改 HTML。

如果模型已经存在，迭代只需要：

```bash
node bin/idef0.mjs validate model.json
node bin/idef0.mjs build model.json --out out/
```

## 阅读器交互

| 操作 | 结果 |
|---|---|
| 单击活动 | 右侧显示活动说明和完整 ICOM；只让实际进入或离开该活动的分支产生流动。共享主干和到该分支为止的母线保持高亮，越过分叉点的母线和其他兄弟分支不变 |
| `M` / 流动 | 切换全图持续流动 |
| 单击流标签 | 高亮对应的整条流和标签；再次点击或点空白处取消 |
| 双击、Enter 或右键 | 在**同一个 HTML 内**打开子层（地址变为 `#/A2`） |
| Shift + 右键，或右键叶子活动 | 动作菜单：打开子层、查看详情、复制节点号、返回父层 |
| 面包屑 / 层级抽屉 | 在模型内上下移动；所有层级都可到达 |
| 滚轮、拖拽、`+`/`−`、`F` | 缩放和平移；在图纸上拖拽不会选中文字；`F` 适应窗口 |
| `T`、`?`、`G` | 切换主题、打开读图说明、打开层级抽屉 |
| 打印 | Chrome/Edge 打印布局隐藏阅读器界面，只打印当前层级 |

层级不再分成多个文件：单个 `index.html` 包含所有层级，浏览器地址栏记录当前位置（`#/A-0`、`#/A0`、`#/A2`）。相对链接、无需服务器、没有需要一起分发的文件夹。

![单击 A2 打开检查器，只动画相连的分支](docs/order-fulfillment/demo-inspector.gif)

<p align="center"><sub><b>单击 A2「库存分配」</b>：右侧打开检查器，只动画真正进入或离开 A2 的主干和分支。这是选中活动，不会跳转页面。</sub></p>

![从检查器打开 A2 子图](docs/order-fulfillment/demo-drilldown.gif)

<p align="center"><sub><b>点击检查器里的“打开 A2 拆解图”</b>：地址从 <code>#/A0</code> 变为 <code>#/A2</code>，A0 图纸切换为 A2 子图（A21–A24）。双击、Enter 或右键菜单也能完成同样操作。</sub></p>

![点击合规流标签，高亮整条控制流 bundle](docs/order-fulfillment/demo-flow.gif)

<p align="center"><sub><b>点击“合规与风控规则”标签</b>：整条控制流 bundle 高亮——顶部边界主干，以及分别进入 A1 接收订单、A2 库存分配、A5 异常处理、A6 履约结算的分支；其他流和标签变淡。</sub></p>

![全图流动效果](docs/order-fulfillment/preview-motion.png)

![浅色主题下的 A2](docs/order-fulfillment/preview-a2-light.png)

<p align="center"><sub>GIF 是交互预览；完整静态图在 <a href="docs/order-fulfillment/">docs/order-fulfillment/</a>。</sub></p>

## 构建产物

```
index.html              所有层级内嵌；#/A-0、#/A0、#/A2、…
idef0-manifest.json     节点、路由、父层、深度、数量
```

`build` 会先在内存中渲染所有层级、检查每一条下钻路由，然后才写文件。产物不包含绝对路径和时间戳，因此同一个模型可以字节级一致地重建。传 `--split` 则每层输出一个 HTML（`index.html`、`A0.html`、`A2.html` 等）。

示例是单个约 180 KB 的文件，包含 5 个层级、16 个活动。

## 模型结构

```json
{
  "schema_version": 1,
  "meta": { "title": "订单履约管理", "purpose": "…", "viewpoint": "…" },
  "context": {
    "label": "订单履约管理",
    "inputs": [{ "id": "order", "label": "客户订单" }],
    "controls": [{ "id": "policy", "label": "履约策略" }],
    "outputs": [{ "id": "delivered", "label": "已交付订单" }],
    "mechanisms": [{ "id": "oms", "label": "OMS 订单系统" }],
    "decomposition": {
      "title": "订单履约管理",
      "activities": [
        {
          "id": "receive",
          "label": "接收订单",
          "inputs": [{ "id": "order", "label": "客户订单" }],
          "controls": [{ "id": "policy", "label": "履约策略" }],
          "outputs": [{ "id": "valid", "label": "有效订单" }],
          "mechanisms": [{ "id": "oms", "label": "OMS 订单系统" }]
        }
      ],
      "flows": [
        { "from": ".order", "to": "receive.order" },
        { "from": "receive.valid", "to": ".delivered" }
      ]
    }
  }
}
```

- `.<port>` 表示父层边界箭头；`activity.port` 表示活动之间的内部箭头。
- 节点编号自动推导：A-0 上下文 → A0 → A1…A6 → A11…。单文件构建中，点击活动会打开 `#/A2`；`--split` 模式则打开 `A2.html`。
- 每个子图继承父层的边界端口，ICOM 角色必须一致。

完整参考：[`references/model-reference.md`](references/model-reference.md)。概念：[`references/idef0-concepts.md`](references/idef0-concepts.md)。建模指南：[`references/authoring-guide.md`](references/authoring-guide.md)。

## 版式行为

图纸遵循经典彩色 IDEF0 打印样式：

- **斜向层叠。** 3–6 个活动从左上到右下排列，每个方框向右、向下各移动一格。
- **右上方向的流从左到右。** 前向数据/控制流从输出出发，上升到源活动上方的空白带，向右走，再下降到目标。相邻活动优先使用格子间隙，而不是绕远路。
- **左下方向的流从右到左。** 反馈流从源活动下方下降，向左走，再上升到更早的活动。
- **边界箭头。** 输入从左侧水平进入，输出从右侧水平离开，控制从顶部下降，机制从底部上升。
- **两条信息栏。** 顶部信息栏（used-at、作者、项目、日期、版本、备注、读者、状态、上下文）和底部信息栏（节点、标题、页码）完整跨越内框，左右上下都对齐。
- **分支与汇合共享主干。** 同一个边界端口出来的箭头只离开图框一次，走一条母线，再分叉到各活动；多个活动输出汇入同一个边界输出时合并成一条箭头。内部输出分叉到多个活动时也采用“一条主干、多条分支”。
- **A-0 使用更大的活动框和更宽的侧向间距。** 控制和机制标签可以稳定落在各自箭头中点，不会挤在一起；子图层仍保持紧凑的斜向方框尺寸。
- **端口顺序跟随流向。** 输入/输出端口按流离开或到达的方向排序：向上走长通道的流占上方的槽位，向下的局部流/反馈流占下方槽位。这样可以在不修改 JSON 顺序的情况下消除可避免的交叉。
- **默认浅色图纸。** 柔和的活动底色、按角色着色的箭头、深色图框和白色图纸。深色模式仍可从顶部按钮切换。
- **标签位置按层级决定。** A-0 的边界标签位于箭头中点；子图的边界输入位于图框根部，边界输出位于图框目标端，内部流标签位于最长水平段的中点。标签始终靠近自己的流；在无法避免时允许轻微重叠，而不是移动到无关的流旁边。
- 每条流或 bundle 只放一个标签；尽量避免压住其他流和方框，但优先保证靠近自己的流。点击标签会高亮整条流，再次点击取消。
- 流动效果使用 50% 角色色 + 50% 白的亮芯、`4 / 11` 的虚线节奏、1 秒循环；开启“减少动态效果”时显示静态高亮，打印时隐藏流动层。
- 打印使用 A4 横向；六个活动的密集图纸建议选 A3 或浏览器的适应页面。

## 校验

`validate` 会报告错误和警告，附带 JSON 路径和修复提示。常见警告包括：父层箭头没有带入子图、声明了端口但没有箭头、活动缺少某个 ICOM 角色。

```bash
node bin/idef0.mjs validate model.json --json
node bin/idef0.mjs build model.json --out out/ --strict
node bin/idef0.mjs build model.json --out out/ --split   # 兼容：每层一个文件
```

`--strict` 会把警告也当成失败，适合 CI。

## Skill 包

每个带 Tag 的版本都会发布一个独立的 Agent Skill zip：

```text
idef0-analysis-skill-<version>.zip
idef0-analysis-skill-<version>.zip.sha256
```

从 [最新 GitHub Release](https://github.com/perry-ai/idef0-analysis/releases/latest) 下载、校验 checksum、解压即可。压缩包内只有一个顶层 `idef0-analysis/` 目录，根目录就是 `SKILL.md`，同时包含 CLI、渲染器、schema、模板、references、示例、许可证和包元数据。Agent 可以直接加载 `idef0-analysis/SKILL.md`，不需要 clone 整个仓库，也不需要 npm 安装。README 和截图留在仓库中，故意不放进 Skill 产物。

这个 zip 是“目录式”而不是“扁平式”：把它解压到存放 skills 的目录，再注册生成的 `idef0-analysis/` 文件夹。这符合那些要求“一个包含 `SKILL.md` 和可选 `references/`、`scripts/` 等相对资源的 skill 目录”的加载器；它不是 zip 根目录直接放一个 `SKILL.md` 的结构。

第一次导入、安装和建模的完整中文实操说明见 [`docs/import-skill-quickstart.md`](docs/import-skill-quickstart.md)，其中包含 Trae 示例和模型执行流程。

发布流程由 Tag 驱动：`vX.Y.Z` Tag 就是发版时间，自动构建 zip、校验 checksum 并创建 GitHub Release。版本规则和操作清单见 [`RELEASING.md`](RELEASING.md)。npm 发布目前有意关闭（`package.json` 为 private）。

## 测试

```bash
npm test                                # 4 个单元测试文件，共 34 个测试
node test/browser-smoke.mjs             # 需要 Chrome 或 Edge，驱动真实无头浏览器
```

34 个 Node 测试覆盖模型归一化、编号、ICOM 方向规则、正交路由（不穿越方框/信息栏）、共享主干与分支、标签摆放与容纳、确定性输出、内嵌层级路由、split 输出和 strict 模式。浏览器 smoke 测试覆盖：点击活动 → 检查器 + 分支动画、点击流标签 → 流高亮、双击/右键 → 页内下钻、Shift+右键菜单、hash 历史、面包屑、层级抽屉、主题切换和缩放。

## 目录

```
bin/idef0.mjs          CLI（build、validate、template、demo）
lib/model.mjs          归一化、节点编号、语义校验
lib/layout.mjs         斜向网格、ICOM 路由、通道和标签布局
lib/svg.mjs            SVG 图纸（图框、上下信息栏、活动框、箭头、标签）
lib/bundle.mjs         单文件外壳与所有层级路由数据
lib/bundle-js.mjs      页内路由、检查器、流动、缩放
lib/page.mjs           split 模式页面外壳
lib/page-css.mjs       阅读器样式（浅色/深色、检查器、抽屉、打印）
lib/page-js.mjs        split 模式阅读器行为
lib/build.mjs          bundle/split 构建、路由检查、回执
lib/template.mjs       起始模板
schema/                面向编辑器的 JSON Schema
templates/             可直接复制的两层模型
examples/              order-fulfillment.idef0.json、paper-structure.idef0.json
demo/order-fulfillment/ 已构建示例
demo/paper-structure/   已构建的论文分析示例
docs/                  预览图和导入指南
references/            IDEF0 概念、模型参考、建模指南
package.json           包元数据和 CLI 入口
scripts/               发版、版本校验和 Skill 打包脚本
CONTRIBUTING.md        开发与评审流程
CODE_OF_CONDUCT.md     社区行为准则
SECURITY.md            私下报告安全问题
RELEASING.md           语义化版本与 Tag 驱动发版流程
```

## 设计说明

- **为什么需要专用渲染器？** IDEF0 需要固定的 ICOM 四边、带节点编号的页面、父子箭头连续性和逐页下钻。这些是结构约束，不是样式问题，因此本项目自己负责几何布局和页面外壳，而不是把 IDEF0 硬塞进通用图类型。
- **为什么是斜向阶梯？** 这是经典 IDEF0 图纸的布局，也给每条 ICOM 箭头天然的车道：前向流在源活动上方，反馈流在下方，输入从左侧来，输出向右侧去。渲染器把复杂度集中在正交路由和标签避碰，而不是通用图布局。
- **为什么是单个 HTML？** 模型是一个层级，不是一个文件夹。内嵌所有层级可以让深链接（`#/A2`）、浏览器历史、层级抽屉和“发给同事”都只依赖一个文件。`--split` 仍保留给需要一文件一层的流程。
- **为什么有流动效果？** 点击方框是读者在问“什么喂给它、它又喂给什么”。只动画实际连接的分支可以回答这个问题，同时不把整张图变成噪声；`M` 按钮可以选择全图动画。
- **为什么没有外部资源？** “可携带 HTML”意味着一个文件在任何地方都能打开。字体回退到系统 UI 字体栈；所有 CSS 和 JS 都内联；唯一的图像是内联 SVG。

## 限制

- 不渲染隧道箭头、跨页连接器或 ICOM 角色变更。
- 每张图只有一条斜向阶梯；没有自由摆放方框或多列网格。
- 默认是浅色图纸；深色模式是阅读器偏好，不是主要交付物。
- 单文件阅读器需要 JavaScript 来切换层级和流动；`--split` 页面也需要 JavaScript 处理自身交互。
- 渲染器不决定业务规则。建模 Skill 不应臆造 SLA、阈值、日期或组织名称。
- 界面文案是中文；ICOM 字母和模型内容可以使用任意语言。

## 参与贡献

开发流程、测试要求和评审标准见 [`CONTRIBUTING.md`](CONTRIBUTING.md)。社区行为规范见 [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)。安全问题请按 [`SECURITY.md`](SECURITY.md) 私下报告，不要开公开 issue。

不要在 issue、fixture、截图或 PR 中包含客户名称、内部 URL、凭据或机密模型内容。

## 许可证

MIT，详见 [LICENSE](LICENSE)。Copyright © 2026 perry-ai。IDEF0 由 FIPS PUB 183 (1993) 标准化；本项目是该表示法的独立实现，不复制标准正文。
