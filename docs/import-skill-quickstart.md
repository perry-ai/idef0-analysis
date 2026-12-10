# 从 GitHub Release 引入 IDEF0 分析 Skill：小白实操指南

> 这份文档面向第一次使用 Agent Skill 的人。示例交互使用 Trae，但“解压 → 放进 skills 目录 → 让 Agent 加载 → 提需求 → 验收 HTML”的流程适用于其他支持本地 Skill 目录的 Agent。
>
> 示例版本：`idef0-analysis-skill-0.1.1.zip`。实际请优先使用 [最新 Release](https://github.com/perry-ai/idef0-analysis/releases/latest)。

## 先记住两件事

| 谁 | 需要做什么 |
|---|---|
| **人** | 下载 zip、校验、解压、把 `idef0-analysis/` 放进 Agent 的 skills 目录、验证 CLI、提出清楚的建模需求、验收生成的 HTML |
| **模型** | 读取 `SKILL.md` 和参考资料、设计层级、写 JSON、运行校验、修复提示、构建单文件 HTML、说明结果 |

一句话：

> **人负责“把工具放对、把需求说清、验收结果”；模型负责“设计模型、写文件、校验、构建”。**

---

## 0. 开始前准备

需要：

- Node.js **18 或更高版本**；
- 一个支持本地 Skill 目录的 Agent（示例使用 Trae）；
- 能解压 zip 的工具；
- 不需要 `npm install`，也不需要联网构建。

先确认 Node：

```bash
node --version
```

如果版本低于 18，先升级 Node。

---

## 1. 下载 Release 里的 Skill 包

打开：

<https://github.com/perry-ai/idef0-analysis/releases/latest>

在 **Assets** 里下载：

```text
idef0-analysis-skill-<version>.zip
```

例如：

```text
idef0-analysis-skill-0.1.1.zip
```

同时可以下载：

```text
idef0-analysis-skill-0.1.1.zip.sha256
```

注意：不要下载 GitHub 自动生成的 **Source code (zip)**；要下载名字里带 `skill` 的那个资产。

### 可选：校验下载文件

Windows PowerShell：

```powershell
Get-FileHash .\idef0-analysis-skill-0.1.1.zip -Algorithm SHA256
Get-Content .\idef0-analysis-skill-0.1.1.zip.sha256
```

macOS / Linux：

```bash
sha256sum -c idef0-analysis-skill-0.1.1.zip.sha256
```

两个 SHA-256 值一致即可。

---

## 2. 解压，并确认目录结构

解压后应该看到**一个顶层目录**：

```text
idef0-analysis/
├─ SKILL.md
├─ skill-manifest.json
├─ bin/
├─ lib/
├─ schema/
├─ templates/
├─ references/
├─ examples/
├─ CHANGELOG.md
├─ LICENSE
└─ package.json
```

关键检查：

- `SKILL.md` 必须直接在 `idef0-analysis/` 下；
- `bin/`、`lib/`、`references/` 与 `SKILL.md` 同级；
- 不要再套一层，例如不要出现：

```text
idef0-analysis/idef0-analysis/SKILL.md   ← 错误
```

如果解压工具默认把所有文件摊平了，请先新建一个 `idef0-analysis` 文件夹，再把内容放进去。

---

## 3. 放进 Agent 的 skills 目录

### Trae 示例

在项目根目录下创建：

```text
<your-project>/.trae/skills/idef0-analysis/
```

最终应得到：

```text
<your-project>/
└─ .trae/
   └─ skills/
      └─ idef0-analysis/
         ├─ SKILL.md
         ├─ bin/
         ├─ lib/
         └─ ...
```

也就是：**注册的目录是 `idef0-analysis/`，不是它外面的 `skills/`，也不是里面再套一层。**

### 其他 Agent

把 `idef0-analysis/` 放进该 Agent 文档指定的 skill/技能目录。不同工具目录名可能不同，但共同要求通常都是：

- 一个独立文件夹；
- 根目录有 `SKILL.md`；
- 相关脚本和参考资料用相对路径放在同一目录下。

如果不确定路径，可以直接问 Agent：

> 这个项目应该把本地 Skill 放到哪个目录？请给出绝对路径和最终目录结构。

### 也可以让 Agent 帮你安装

示例交互中，用户把 zip 交给 Agent，Agent 做了这些事：

1. 解压 zip；
2. 检查 `SKILL.md`、`bin/`、`references/`；
3. 把 `idef0-analysis/` 复制到项目的 `.trae/skills/`；
4. 验证安装结果；
5. 清理临时文件。

这对新手很省事，但**最后仍要由人检查目录结构**，避免出现嵌套目录或只复制了部分文件。

---

## 4. 验证 CLI 是否能运行

在项目根目录执行（路径按你的实际位置调整）：

```bash
node .trae/skills/idef0-analysis/bin/idef0.mjs --version
```

应输出版本号，例如：

```text
0.1.1
```

再验证一个示例模型：

```bash
node .trae/skills/idef0-analysis/bin/idef0.mjs validate \
  .trae/skills/idef0-analysis/examples/order-fulfillment.idef0.json
```

应看到类似：

```text
IDEF0 校验通过：5 张图 · 16 个活动 · 0 条提示
```

如果这一步失败，先检查：

- `bin/idef0.mjs` 是否存在；
- Node 是否 ≥ 18；
- 路径是否多套了一层 `idef0-analysis`；
- 是否误把 zip 里的 `idef0-analysis/` 本身又放进了另一个 `idef0-analysis/`。

---

## 5. 让 Agent 识别这个 Skill

安装后建议：

1. **新开一个会话**，或至少刷新/重载当前会话；
2. 在提问里明确写出 Skill 名称；
3. 如果 Agent 支持选择 Skill，手动选中 `idef0-analysis`。

最稳妥的开场：

> 使用 `idef0-analysis` 这个 Skill 帮我建模。

有些 Agent 会根据 `SKILL.md` 的 description 自动触发；但第一次使用时，**显式点名**更可靠。

---

## 6. 给模型一个清楚的任务

### 推荐写法

```text
用 idef0-analysis 给“电商球鞋商店”做一个三层 IDEF0 模型。

范围：
- 包含商品运营、营销推广、订单交易、履约配送、供应链管理；
- 订单交易、履约配送、供应链管理各拆一层；
- 不包含财务对账、人力管理、技术基础设施细节。

视角：
- 电商运营负责人。

输出：
- 输出到 .idef0/sneaker-shop/；
- 生成单文件 HTML，并告诉我入口路径。
```

### 最好一次说清的四件事

1. **范围**：系统/业务包含什么、不包含什么；
2. **层级**：A0 下有几个活动，哪些活动需要继续拆；
3. **视角**：从谁的角度看这个系统；
4. **输出位置**：例如 `.idef0/<model-name>/`。

如果只说“帮我画一个电商系统”，模型也能开始，但更容易做出你不想要的边界。

---

## 7. 模型大概会发生什么

下面是示例交互的实际过程，也是你通常可以预期的流程。

### 7.1 读取 Skill

模型先读取：

- `SKILL.md`：工作流、命令、建模约束；
- `references/model-reference.md`：JSON 结构、节点编号、ICOM 规则；
- `references/authoring-guide.md`：如何拆活动、连箭头；
- `templates/` 和 `examples/`：可参考的模型。

### 7.2 设计层级

示例中的球鞋商店模型设计了：

```text
A-0  球鞋电商运营管理（上下文图）
└─ A0  球鞋电商运营管理
   ├─ A1 商品运营        [叶子]
   ├─ A2 营销推广        [叶子]
   ├─ A3 订单交易        [可下钻]
   │  ├─ A31 订单接收校验
   │  ├─ A32 在线支付确认
   │  └─ A33 库存锁定分配
   ├─ A4 履约配送        [可下钻]
   │  ├─ A41 拣货打包
   │  ├─ A42 物流发运
   │  └─ A43 签收确认
   └─ A5 供应链管理      [可下钻]
      ├─ A51 库存监控
      ├─ A52 供应商补货
      └─ A53 退换货处理
```

示例最终得到 **4 层图、14 个活动**；这是示例结果，不代表每次都必须一样。

> 小提示：口语里的“三层”有时指 A0 下面的分解深度；工具按“图”计数，所以 A-0、A0、A3、A4、A5 会显示为 4 张图。和模型沟通时，可以直接说“A0 下 5 个活动，其中 A3/A4/A5 各拆一层”，这样最清楚。

### 7.3 写 JSON

模型把内容写成一份 JSON，包含：

- `meta`：标题、目的、视角、状态；
- `context`：A-0 的输入、控制、输出、机制；
- `activities`：每层活动及其 ICOM；
- `flows`：边界流和内部流；
- 节点编号和父子关系。

**JSON 是唯一源文件**。模型不应手改生成后的 HTML。

### 7.4 运行校验并修复

模型会执行类似：

```bash
node bin/idef0.mjs validate model.json
```

示例交互中，第一次出现了若干“端口未连接”的 warning，之后又出现了一个 `output → output` 的 error。模型根据提示逐步修改 JSON，最后达到：

```text
0 errors / 0 warnings
```

这属于正常迭代。校验提示不是“模型坏了”，而是在告诉模型哪些 ICOM 关系还没有闭合。

### 7.5 构建单文件 HTML

验证通过后执行：

```bash
node bin/idef0.mjs build model.json --out .idef0/sneaker-shop/
```

产物：

```text
.idef0/sneaker-shop/
├─ index.html
└─ idef0-manifest.json
```

`index.html` 是**自包含文件**：

- 所有层级都内嵌；
- 地址栏用 `#/A-0`、`#/A0`、`#/A3` 路由；
- 不需要服务器即可直接双击打开；
- 示例中 Agent 启动本地服务器只是为了预览，**不是必需步骤**。

### 7.6 汇报结果

模型通常会告诉你：

- 层级与活动数量；
- 验证结果；
- HTML 入口路径；
- 主路径和关键闭环；
- 哪些内容被刻意排除。

示例中的结果摘要：

| 指标 | 示例值 |
|---|---:|
| 总层级 | 4 层（A-0 + A0 + A3/A4/A5） |
| 总活动数 | 14 |
| 主路径 | 客户下单 → 订单校验 → 支付确认 → 库存锁定 → 拣货打包 → 物流发运 → 签收 |
| 反馈闭环 | 补货入库 → 商品运营 → 上架商品 → 营销推广 |
| 验证 | 0 error / 0 warning |
| 产物 | 单个 `index.html` |

---

## 8. 人怎么验收

### 8.1 检查文件

确认输出目录里至少有：

```text
index.html
idef0-manifest.json
```

### 8.2 打开 HTML

直接双击 `index.html`，或让 Agent 打开。

检查：

- 能否从 `#/A-0` 进入；
- 点击活动是否出现详情和箭头流动；
- 带 `＋` 的活动能否双击下钻；
- 面包屑能否返回上层；
- 打印预览是否只显示图纸。

### 8.3 检查模型内容

不需要一上来就看 JSON。先看三件事：

1. 活动名称是不是你业务里的说法；
2. 输入、控制、输出、机制是否放对边；
3. 哪些活动被拆开、哪些还是叶子，是否符合你的层级预期。

如果不对，直接用自然语言让模型改：

> 把“异常处理”从 A2 拆出来，单独作为 A6；营销推广不在本次范围内，删掉。

模型应修改 JSON 并重新校验、构建，而不是手改 HTML。

---

## 9. 常见问题

### Agent 说找不到 Skill

- 检查 `idef0-analysis/SKILL.md` 是否直接位于 skill 目录下；
- 检查是不是套了两层 `idef0-analysis/`；
- 新开会话或刷新；
- 提问时显式写 `使用 idef0-analysis Skill`。

### `node` 不是内部或外部命令

Node 未安装，或没有加入 PATH。安装 Node 18+ 后重新打开终端。

### 验证时出现 warning / error

让模型读取完整诊断并修复。常见原因是：

- 端口声明了但没箭头；
- 父层边界端口没有带进子图；
- 箭头方向或目标端口不合法；
- 输出连到了输出。

### Agent 启动了 localhost，但页面打不开

不必依赖服务器。找到输出目录里的 `index.html`，直接双击打开即可。`#/A-0` 这种路由对本地文件也有效。

### 构建成功，但页面内容不是我想要的

先检查：

- `meta.viewpoint` 是否是你想要的视角；
- 活动边界是否包含/排除了正确的范围；
- 是不是让模型“先设计再写”，而不是直接堆 JSON。

### 输出目录在哪里？

默认在模型旁的 `<model-name>.idef0/`；如果命令行加了 `--out`，就在指定目录。示例使用 `.idef0/sneaker-shop/`，这是习惯位置，不是强制要求。

---

## 10. 安全与隐私

- Skill 和构建过程在本地运行，不需要联网；
- 生成的 HTML 是自包含文件，模型里的业务名称、活动、说明都会写进 HTML；
- 不要把真实客户名单、内部地址、密钥、未公开的财务数据直接放进模型；
- 对外分享 HTML 前，先检查模型里的组织名、系统名、SLA、日期等是否需要脱敏；
- 本项目的示例数据是虚构的，可以放心参考结构，但不要直接把示例业务内容当作你的真实业务。

---

## 11. 一页检查清单

- [ ] Node.js ≥ 18
- [ ] 从 Release 的 Assets 下载 `idef0-analysis-skill-<version>.zip`
- [ ] 需要时校验 SHA-256
- [ ] 解压得到 `idef0-analysis/SKILL.md`
- [ ] 把整个 `idef0-analysis/` 放进 Agent 的 skills 目录
- [ ] 确认没有 `idef0-analysis/idef0-analysis/`
- [ ] 运行 `bin/idef0.mjs --version`
- [ ] 校验一个示例模型
- [ ] 新开会话，显式点名 `idef0-analysis`
- [ ] 一次说清范围、层级、视角、输出位置
- [ ] 等模型完成“设计 → JSON → 校验 → 修复 → 构建”
- [ ] 打开 `index.html` 验收
- [ ] 分享前检查是否需要脱敏

---

## 附：示例交互的脱敏摘要

```text
用户：引入这个 Skill（附 zip）。
模型：解压 → 检查 SKILL.md 和脚本 → 复制到项目的 .trae/skills/idef0-analysis/
     → 验证安装 → 清理临时文件。

用户：用这个 Skill 做一个电商球鞋商店的三层 IDEF0 模型。
模型：读取参考资料 → 设计 A-0/A0/A3/A4/A5 → 写 JSON
     → 校验（先出现 warning，再出现 error）→ 修复
     → 0 error / 0 warning → build 单文件 HTML
     → 汇报层级、活动、主路径、反馈闭环和入口路径。
```

这份摘要只保留流程和结果，省略了本机路径、用户名、端口和临时工作区信息。
