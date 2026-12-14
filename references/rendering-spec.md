# IDEF0 渲染规范（Rendering Spec）

本文是我们渲染 IDEF0 图的**规范**，不是建议清单。修改 `lib/layout.mjs`、`lib/svg.mjs` 或编辑器预览前，先对照这里的规则和实现状态；违反其中 MUST 规则的改动需要先改规范并补测试。

> 当前状态：`v0.2.3`。实现主要集中在 `lib/layout.mjs`，渲染在 `lib/svg.mjs`，交互在 `lib/bundle-js.mjs` / `lib/page-js.mjs`。

## 1. 总原则

- **语义优先**：布局不能改变 IDEF0 的 ICOM 语义、活动编号、父子层级或状态。
- **正交**：所有流线段只能是水平或垂直，不允许斜线。
- **方向可读**：forward（左活动 → 右活动/边界）走右上；feedback（右活动 → 左活动）走左下/下方。不能把 forward 流画成 feedback 的形状。
- **一条流一个语义**：同一个输出端口的多个内部活动分支属于**同一个输出**，保留多条分支线，但内部只保留一个分支标签；若同时有边界输出，边界标签单独保留。
- **不交叉、不压字、不重叠**：不同流的纵向段不能重叠；标签不能被其他流穿过；标签之间不能互相重叠；流不能穿过活动框或信息条。
- **先简单后总线**：1–3 条内部出流用直接横折；4 条以上才允许共享走廊/trunk/bus。
- **可预测**：相同模型重复渲染应得到相同坐标；顺序来自目标活动位置和端口，不来自 JSON 的偶然顺序。

## 2. 画幅、框和活动

| 规则 | 实现 | 状态 |
| --- | --- | --- |
| A-0 使用经典上下文布局，A0/A1… 使用阶梯分解布局 | `lib/layout-classic.mjs`、`layoutDecomposition` | ✅ |
| 活动框按阶梯向右下展开，框内显示活动名、注释、编号 | `layout.mjs` 的 `boxes` / `boxY` | ✅ |
| 活动框不能重叠、不能超出内框 | `layout.mjs` 的框预算；测试 `boxes stay inside the frame and do not overlap` | ✅ |
| 上下信息条保留，不参与流路由 | `topBlock`、`bottomBlock`、`obstacles` | ✅ |

## 3. 方向规则（MUST）

### 3.1 Forward

左活动输出给右侧活动时：

1. 从源活动**右边缘**输出；
2. 第一段必须**向右**（允许在源 y 上先走横线）；
3. 从目标活动上方经过；
4. 再向下进入目标输入/控制端口。

这样 forward 流位于目标区域的**右上部分**，不会落入左下角。实现：`forward-local` 和 upper single `forward` 的 `points` 都以 `{x: source.x, y: source.y}` → `{x: target.x…, y: source.y}` 开始。

测试：`forward flows run left-to-right and feedback runs right-to-left` 检查 forward 第一步向右且同 y；`forward` 不允许先向下/左。

### 3.2 Feedback

只有右侧活动输出给左侧活动时才允许：

- 从源输出向下/向右进入下方走廊；
- 在下方走廊向左；
- 再向上进入目标左侧输入。

实现：`lowerEntries` / lower corridor；测试同上的 feedback 方向检查。

### 3.3 边界

| 流 | 路径 | 标签位置 |
| --- | --- | --- |
| boundary-input | 左框 → 右到目标左边缘 | 左框源头 |
| boundary-control | 顶部通道 → 下到目标顶部 | 控制源标签 |
| boundary-mechanism | 底部通道 → 上到目标底部 | 机制源标签 |
| boundary-output | 源右侧 → 右框（单源且未复用） | 右框 |

## 4. 控制/机制源与端口

### 4.1 源分配

每个控制/机制 bundle 可以在自己的**任意目标端口**上落源，而不是固定第一端口。

- 源按目标活动中心 x 排序；
- 最左源 → 最左候选端口；
- 最右源 → 最右候选端口；
- 中间源按比例映射到中间候选量；
- 间距过挤时加惩罚，自动尝试第二/第三端口，使标签能贴在线旁。

实现：`assignChannelPorts`、`targetPorts`、`targetCenterX`，`gapPenalty`。测试：`channel sources use proportional target ports`。

### 4.2 源线直通

被选中的分支必须从源线**直通到一个活动**；其他目标从母线分叉，形成 T 形/十字形，不允许源线在中途停住后左右分叉。

实现：`primary` 选择、`verticalClear`、`fanoutBusSegments`；`channel buses reach their trunk source` 检查源分支直通和母线到达主干。

### 4.3 活动的入口顺序

同一个活动有多个控制/机制时：

- 顶部/底部端口按**进入源 x** 从左到右排；
- 左侧输入端口按**进入源 y** 从上到下排；
- 输出端口按目标 y 排。

实现：`portSlots` 的 `sourceX` / `anchor` 排序；`flowSourceX` 映射 bundle 源；测试 `activity edge order follows the incoming source order`。

### 4.4 标签

控制/机制标签放在源线旁；源太密时回退到紧邻源车道的左侧标签列，不使用长虚线引导。实现：`placeChannelLabel`、`controlLabelBand` / `mechanismLabelBand`，`channel labels do not overlap each other`。

## 5. 内部活动之间的流

### 5.1 少量目标：一个 fork + 直接分支

同一输出 1–3 个目标：

- 视为**一个流**，建立一个共享 trunk/fork；
- 从 fork 直接分出 1–3 条横折分支，不建立上/下走廊；
- 一个标签放在 fork 处；
- 聚焦时整个 fan-out 的分支和标签一起高亮。

实现：`internalBundles` 对 2+ 目标建 bundle，`entry.direct`；upper direct bundle 的 `fork`、`fanoutBusSegments`、`branches`。测试：`small internal fan-outs share one fork/trunk`。

### 5.2 4 个以上目标：共享走廊

同一输出 4 个以上目标：

- 一个 trunk 离开源；
- 一条母线；
- 按目标顺序分叉；
- 标签放在 fork 处（`route.fork`）。

实现：`internalBundles` 的 corridor 分支；测试：`4+ internal targets share a trunk and bus`。

## 6. 纵向车道

**不同流的纵向段不能重叠。** 若两条不同流的纵向段 y 范围重叠，它们的 x 必须至少错开 8px。

- 所有纵向路由通过 `LaneBook` 分配；
- 直接 forward 的接近段也分配 `lanes.allocate(target.x - 12, …)`；
- 多条流进入同一输入端口时得到不同 approach x；
- 不允许用固定的 `target.x - 12` 直接画多条竖线。

实现：`LaneBook`、`forward-local` / upper `forward` 的 `approach` 分配，以及 `gapGroups` 的 `gapLane`。测试：`labels are not crossed by other routes and vertical lanes do not merge`、`multiple flows into one input keep separate vertical lanes`。

### 6.1 活动之间的竖向分布

进入同一个活动左侧输入的竖向接入线，在**前一个活动右边缘与目标活动左边缘之间的空隙**内均匀分布：

| 竖向条数 | 位置 |
| --- | --- |
| 1 | 1/2 |
| 2 | 1/3、2/3 |
| 3 | 1/4、2/4、3/4 |

同时：

- **最临近的输入放在最下方**（目标左侧最下面的输入端口）；
- 同一活动的源按 **y 从下到上** 映射到空隙的**从左到右**车道：更低的源用左车道，更高的源用右车道；
- 这样近源的横线不会穿过远源的竖线。

实现：`gapGroups`、`entry.gapLane`、`portSlots` 的 input `sourceX` 排序。测试：`multiple flows into one input keep separate vertical lanes`（含 1/4、2/4、3/4 位置与“最近源最下方”检查）。

## 7. 标签规则

### 7.1 一个输出一个标签（活动分支）+ 边界标签

同一个输出端口可以连到边界和内部活动：

- 边界线保留**边界标签**（颜色与边界线一致，放在右侧边界）；
- 活动与活动之间的分支只保留**一个内部标签**，放在 fork/源端口；
- 其余内部分支不再重复标签；
- 边界标签和内部标签是不同角色，允许**同名但不同颜色**同时存在。

实现：`sourceOutputGroups` 只对内部 `forward`/`forward-local`/`feedback` 分支去重，**不包含** `boundary-output`；内部主标签用 `outputLabelAtSource`/bundle fork；其余内部分支 `suppressLabel`。测试：`one internal label per source output port, boundary label retained`。

> 边界 output **bundle**（多个源汇到同一边界端口）仍按边界端口标签；内部 bundle 会参与内部组去重。

### 7.2 各类标签位置

| 类型 | 位置 |
| --- | --- |
| boundary-input | 左框源头 |
| boundary-output（单源、未复用） | 右框 |
| 被内部复用的输出 | 输出源端口/分叉处，只一个 |
| 控制/机制源 | 源线旁；密集时左列 |
| forward-local | 源端口/短竖线旁 |
| 4+ 内部 fan-out | fork 处 |
| 普通内部流 | 最长水平段附近 |

实现：`placeLabel` 的候选分支、`placeChannelLabel`。测试：`every flow label stays inside the inner frame`、`every flow label avoids activity boxes and information strips`、`channel labels do not overlap each other`。

### 7.3 A-0 居中压线标签

A-0 的控制/机制标签采用“文字压线”风格：

- 标签居中压在自己的竖直源线上，线从标签上方进入、下方穿出；
- 标签使用**无边框**的不透明遮罩（与纸面同色），只负责盖住自己的线，不显示框；
- 同一组控制标签共用同一个中心 y，机制标签同理；单行/多行按文本块中心对齐；
- 每行宽度由相邻源线的间距决定：`maxWidth = 最小相邻线间距 - 2 × 4px`（左右各留半间距再少 4px），不再使用固定字符数；
- 英文单词不拆；超宽自动换行；尽量按宽度均衡分配，避免单字孤行；
- 标签放在该源线最长纯竖直线段的中点，避开箭头、母线、分叉点；
- 标签遮罩不能覆盖其他线、其他标签、活动框或信息条；
- 碰撞时只沿本线上下错位，不横向漂移；
- 控制/机制颜色不变；焦点高亮时文字和遮罩一起高亮。

从 `v0.2.3` 起 A-0 使用该规则。实现：`layout-classic.mjs` 的 `wrapChipLabel`、`longestVerticalChip`、`label.chip`；`svg.mjs` 的 `.flow-label-bg`；`page-css.mjs`。

### 7.4 禁止项

- 禁止目标编号小箭头（`→ A2/A3`）和目标提示；
- 禁止用长虚线把标签引到远处；
- 禁止标签互相重叠；
- 禁止标签被其他流穿过；
- 禁止同一输出端口出现两个标签。

## 8. 重点与状态

- 活动聚焦、流聚焦、标签聚焦仍按源→目标方向运动；
- 聚焦一个输出分支时，同一源输出（`data-flow-group`）的边界标签和内部标签一起高亮；活动聚焦时所有连到该活动的标签高亮；
- 高亮标签使用全不透明、加粗和 underline；非聚焦标签降到 0.42；
- 打印恢复全部内容；
- reduced-motion 下不新增动画；
- 状态只读阅读器不写模型，编辑器通过 `/api/status` 推进。

实现：`bundle-js.mjs`、`page-js.mjs`、`page-css.mjs`、`svg.mjs` 的 `data-flow-group`。测试：`browser-smoke.mjs`（活动/流聚焦）与手工 CDP 探测。

## 9. 已知限制（不是规范许可）

- 由于标签可读性，密集图在 1440×900 的适配比例可能约 0.68；1920×1080 约 0.84。规范不允许为了放大而压字/穿线。
- feedback 目前仍走下方走廊，不强制做成直接横折；forward 才强制右上。
- 边界 output bundle + 内部复用去重是 partial（见 7.1）。
- 同一输出端口的分支可以共享源附近的水平段；规范只禁止**不同流的纵向段重叠**，不禁止同源水平主干。

## 10. 实现状态总表

| # | 规则 | 状态 | 代码 | 测试 |
| --- | --- | --- | --- | --- |
| R-01 | 正交、不穿框 | ✅ | `layout.mjs` 路由/`obstacles` | `every route is strictly orthogonal` 等 |
| R-02 | forward 右上、feedback 左下 | ✅ | `forward-local`、upper/lower corridor | `forward flows run left-to-right…` |
| R-03 | 边界 input/output 方向 | ✅ | boundary route builders | `channel buses…`、`boundary output joins…` |
| R-04 | 控制/机制源按目标端口比例分配 | ✅ | `assignChannelPorts` | `channel sources use proportional target ports` |
| R-05 | 源线直通活动、其他目标分叉 | ✅ | `primary`、`fanoutBusSegments` | `channel buses reach their trunk source` |
| R-06 | 活动入口按源顺序 | ✅ | `portSlots` / `flowSourceX` | `activity edge order follows…` |
| R-07 | 1–3 内部目标：一个 fork + 直接分支 | ✅ | `internalBundles` 的 `direct` + `fork` | `small internal fan-outs share one fork/trunk` |
| R-08 | 4+ 内部目标共享 trunk/bus | ✅ | `internalBundles`、bus | `4+ internal targets share…` |
| R-09 | 不同流纵向不重叠 | ✅ | `LaneBook` + approach lanes | `vertical lanes do not merge`、`multiple flows into one input…` |
| R-10 | 同一输出的内部分支一个标签；边界标签保留 | ✅ | `sourceOutputGroups`、`suppressLabel` | `one internal label per source output port, boundary label retained` |
| R-11 | 标签不穿线、不压框、不重叠 | ✅ | `placeLabel`、`placeChannelLabel` | 对应 label 测试 |
| R-12 | 禁止目标编号/长虚线 | ✅ | 无 hint/leader 代码 | `channel labels carry no target-arrow hints` |
| R-13 | 边界 output bundle + 内部复用去重 | ⚠ partial（边界 bundle 自身按边界端口标签；内部 bundle 已参与源组） | `sourceOutputGroups` | `one label per source output port`（普通单源完整） |
| R-14 | 活动之间竖向按 1/2、1/3、1/4 分布，近源最下方 | ✅ | `gapGroups` / `gapLane` / input `sourceX` sort | `multiple flows into one input…` |
| R-15 | A-0 控制/机制居中压线标签、按线间距宽度换行 | ✅ | `layout-classic.mjs` / `.flow-label-bg` | `A-0 control/mechanism labels are centered chips…` |

## 11. 修改流程

1. 先判断是否违反本文的 MUST 规则；
2. 在 `references/rendering-spec.md` 更新规则或“已知限制”；
3. 在 `lib/layout.mjs` 实现，必要时同步 `svg.mjs`/`editor`；
4. 在 `test/layout.test.mjs`、`test/build.test.mjs`、`browser-smoke.mjs` 增加回归；
5. 跑 `npm test` + 浏览器/编辑器 smoke；
6. **用户确认后**才提交/发版；不要在确认前打 tag 或生成发布包。
