---
name: idef0-analysis
description: "Build multi-level IDEF0 function models as one standalone, explorable HTML: context diagram A-0, decompositions A0/A1/A11, ICOM arrows (Input, Control, Output, Mechanism), standard node numbering, a classic diagonal sheet with full-width header/footer information strips, lane-and-row control/mechanism channels, selection-driven activity/flow focus, double-click/right-click drill-down inside the same file (#/A2 routes), and a read-only FIPS 183 status rail. Turn a natural-language system description into a validated JSON model and one self-contained page. Use when the user asks for IDEF0, IDEF0 建模, function modeling, functional decomposition, ICOM, activity modeling, or a hierarchical function/process model. No install or network needed."
license: MIT
metadata:
  version: "0.2.3"
  author: perry-ai
---

# IDEF0 Analysis

Turn a described system, process, or capability into a **multi-level IDEF0 function model**: one JSON file, one self-contained HTML with every level embedded, and a real drill-down chain from the context diagram to leaf activities.

Run commands from the user's working directory. Give each model request its own output folder, for example `.idef0/<slug>/`. Replace `<skill-root>` below with this Skill's absolute path (the folder containing `bin/`).

```bash
node <skill-root>/bin/idef0.mjs validate model.json --json
node <skill-root>/bin/idef0.mjs build model.json --out .idef0/order/ --json
```

`build` writes a single `index.html` containing every level, plus `idef0-manifest.json`. Open `index.html`; any box marked **＋** drills down by double-click or right-click without leaving the file. Add `--split` if the user explicitly wants one HTML per level.

Read [`references/idef0-concepts.md`](references/idef0-concepts.md) before modeling. It is short and defines the ICOM, node-numbering, and decomposition rules this renderer enforces. Before changing routing, labels, or layout, read [`references/rendering-spec.md`](references/rendering-spec.md); it is the normative rendering spec and maps each rule to its implementation and tests.

## What the user gets

- A **context diagram A-0** with one activity box (A0) and its boundary ICOM arrows.
- One **decomposition level per activity** that has children: A0 → A1…A6, A1 → A11…A16, and so on. All levels live in the same HTML and are reached by `#/A2` routes (or one page per level with `--split`).
- **ICOM routing**: inputs enter from the left, controls from the top, outputs leave from the right, mechanisms enter from the bottom. Arrows that share a boundary port or an internal output share one trunk and branch at a bus; multiple outputs into one boundary output merge into a single arrow.
- **One output, one internal flow**: an output to 2–3 internal activities is one fan-out with a shared trunk/fork and direct branches, not two independent flows. The label sits at the fork; focusing it highlights the branch paths and label together. Only 4+ targets use the shared corridor/几-shaped bus.
- **Gap verticals**: vertical approaches into one activity are spread across the gap between the previous and target activity — one at 1/2, two at 1/3+2/3, three at 1/4+2/4+3/4. The nearest source uses the lowest input port so its horizontal run does not cross farther verticals.
- **One output, one internal label**: a source output port may branch to the boundary and to internal activities. Keep the boundary label at the frame and one label at the internal fork/source; suppress only duplicate internal branch labels.
- **Edge order**: when one activity has several controls or mechanisms, their ports on the top/bottom edge are ordered by the incoming source's x position. Arrival order therefore matches the source order and lines do not cross just outside the box. Input ports follow the incoming source's y order on the left edge.
- **Lane-and-row channels**: control bundles get a dedicated top band and mechanism bundles a bottom band. Sources are assigned across their own target ports in proportion to where their target activities sit: leftmost source to leftmost port, rightmost source to rightmost port, middle sources in between. Tight source gaps are penalised, so a source moves to its second or third port when the label would not fit beside the first. The chosen branch continues straight into its activity; additional targets branch off the bus (T/cross), never a mid-air left/right fork. Labels stay beside those source lanes; when sources still cluster, labels use a clean left column immediately beside them. Rows are at least one text line apart and different flows never share a vertical lane; high-density sheets grow the canvas instead of crossing labels with lines. Boundary-input and short local-flow labels also stay at their source stub.
- **Standard page furniture**: IDEF0 double border, a full-width header strip (used-at, author, project, date, revision, notes, reader, status, context), a full-width bottom strip (node, title, number), node badge, light paper palette, and an ICOM legend.
- **Reader interactions** in every page: click for activity details and **activity focus** (the activity and its ICOM flows/labels stay lit, unrelated content recedes, and only the branch that actually feeds or leaves the activity animates); click a flow label to highlight that whole flow; double-click / Enter / right-click to open a child level in the same file; Shift+right-click for the action menu (open, details, copy number, parent); `M` toggles continuous flow; breadcrumb + hierarchy drawer; pan/zoom; dark/light theme; print.
- **Read-only status rail**: `WORKING` / `DRAFT` / `RECOMMENDED` / `PUBLICATION` follow FIPS PUB 183. Clicking a chip opens its definition, current state, history, and next step; the reader never advances status.
- **Validation before rendering**: structural errors stop the build; modeling warnings are reported and can be made fatal with `--strict`. A high flow count produces a density-budget warning instead of silently cramming the sheet.

## Workflow

Do not ask for permission to model an ordinary request. Extract the scope, write the model, validate, build, then report the link and any warnings.

### 1. Fix purpose and viewpoint

Write one sentence for each in `meta.purpose` and `meta.viewpoint`. They decide what belongs inside the model and what is environment. If the user did not state them, infer a reasonable business/technical viewpoint and say so in the delivery note; do not invent dates, amounts, or rules.

### 2. Find the activities

- A box is a **function**: start with a verb (“接收订单”, “分配库存”, “承运发运”). Avoid org units, systems, or data objects as boxes; those are mechanisms or outputs.
- 3–6 activities per diagram is the working range. More than 6 is valid but produces a warning and a wide sheet; split into a deeper level instead.
- Two to four levels are usually enough. Decompose only where the reader needs the detail; a leaf may stay a leaf.

### 3. Assign ICOM for every box

- **Input (left)** — what the activity consumes or transforms (orders, requests, raw data, a package).
- **Control (top)** — rules that constrain how it happens (policy, SLA, compliance, pricing table, schedule).
- **Output (right)** — what it produces (validated order, allocation result, delivered order, report).
- **Mechanism (bottom)** — who/what performs it (system, team, carrier, tool, facility).

Every activity should normally carry all four roles. If one is genuinely absent, omit the port and explain it in `note`; the validator will warn.

### 4. Connect the arrows

- Internal flow: `"from": "<activityId>.<outputPortId>", "to": "<activityId>.<inputPortId>"`.
- Boundary arrow: prefix with a dot — `".<portId>"` refers to the parent activity's port.
- An output may branch to several targets; several outputs may join into one input/control/mechanism.
- An output can feed an **input**, a **control**, or a **mechanism** of another activity.
- Feedback is normal: route a later activity's output back to an earlier activity.
- A child diagram may only use its parent's boundary ports and must retain the same ICOM role. `boundary-role-change` is an error; add a same-role port on the parent instead.
- Every parent boundary port should appear in the child; missing ones produce `boundary-unused` warnings.
- Controls and mechanisms are ranked by their target activities' positions, then assigned left-to-right target ports in proportion (leftmost source → leftmost port, rightmost → rightmost). The source trunk sits on the chosen port; do not reorder JSON ports to change the channel order. Do not add target-arrow hints to labels; labels stay clean near the source.
- If an output is later reused as a control/mechanism elsewhere, keep both labels but let the renderer add `（来自 A1）` / `（→ A3）`; do not delete the duplicate label.

### 5. Name the model and levels

- `meta.title` is the model/business title.
- `context.label` is the A0 box. Its `decomposition.title` is the A0 level title.
- Activity ids are stable short ASCII ids used by flows; labels are the human names. Omit `id` and the label becomes the id (then keep labels stable).
- The renderer assigns node numbers: context level A-0 → box A0 → child boxes A1… → grandchildren A11…. Never hand-number boxes in labels.

### 6. Validate, build, then read the result

```bash
node <skill-root>/bin/idef0.mjs validate model.json --json
```

Fix every `severity: "error"` first. Warnings are real modeling smells; fix the important ones and mention the rest. Then:

```bash
node <skill-root>/bin/idef0.mjs build model.json --out .idef0/<slug>/ --json
```

A passing receipt lists each level with its node, title, activity count, and route; `entry` is the one file to open. Do not hand-edit generated HTML: edit the JSON and rebuild. Use `--split` only when the user asks for separate pages.

A `model/diagram-density` warning means the sheet is above the flow budget (36 flows or 30 boundary flows on one diagram). Do not silence it by deleting real arrows: split an activity into a child diagram, or tell the user the sheet will be wider and its fit scale smaller. A `model/mechanism-role-audit` warning means a mechanism label reads like feedback or a conclusion; reclassify it as input/control instead of only changing color.

Status changes are a separate audited command, never a JSON hand edit:

```bash
node <skill-root>/bin/idef0.mjs status model.json
node <skill-root>/bin/idef0.mjs status model.json --set draft --by "作者" --note "提交评审"
```

Do not invent an approver, date, or note. If the user asks to advance status, use the flag they specified and let the CLI enforce the one-step-at-a-time rule.

### 7. Check the reader path

Open `index.html` and follow the model the way the user will:

- Context level: one box, all boundary arrows visible, no clipping.
- A0: every box carries a number; flows read left to right; feedback loops are distinguishable; both information strips are legible. A repeated control such as 合规规则 must appear as one trunk with branches, not one separate vertical per box.
- Label placement: on A-0 put boundary labels at the middle of their arrows; on child diagrams put boundary inputs at the frame root and boundary outputs at the frame target; put internal flow labels at the middle of their horizontal run. Keep each label beside its own flow; a small overlap is better than moving the text beside an unrelated flow.
- Same-output crossings: if one output goes up to a channel and another goes down locally, the layout should place the upward one above the downward one. The renderer sorts input/output port display order by flow direction; do not reorder JSON ports just to fix a crossing.
- Flow labels: click one to confirm it highlights the matching flow; labels stay on their own flow, and a small overlap is allowed if no clear slot exists.
- Drill-down: a decomposed box has the **＋** badge; double-click and right-click both reach the same child level in the same HTML; the breadcrumb and browser back return to the parent.
- Activity focus: clicking a box keeps that box, its ICOM flows, and their labels at full weight; other activities/flows/labels recede. Clicking it again, the background, a flow label, or `Escape` clears it.
- Control/mechanism channels: labels sit beside their own source lane, never crossed by a trunk; no target-arrow hint is added.
- Status: clicking a chip opens a read-only panel; it must not change `meta.status`.
- Flow motion: selecting a box animates only its connected arrows; `M` switches continuous motion for the whole sheet.
- Leaf: no **＋**, and the inspector still explains its ICOM.

When a browser is available, `node <skill-root>/test/browser-smoke.mjs <output-dir>` runs this path end-to-end.

## Model shape

```json
{
  "schema_version": 1,
  "meta": {
    "title": "订单履约管理",
    "subtitle": "从下单到交付与结算",
    "locale": "zh-CN",
    "project": "订单履约数字化",
    "author": "示例作者",
    "date": "2026-12-10",
    "status": "DRAFT",
    "purpose": "说明履约的功能分解与 ICOM 约束",
    "viewpoint": "履约运营与系统架构"
  },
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

The complete field list, defaults, endpoint grammar, and diagnostic codes are in [`references/model-reference.md`](references/model-reference.md).

## Authoring rules that prevent most repairs

- **One verb phrase per box.** 6–12 Chinese characters or about 2–4 English words; put detail in `note`.
- **Port ids are short and stable.** `order`, `policy`, `valid`, `oms`; never duplicate an id inside one activity (across ICOM kinds too).
- **Do not reuse the parent's number in labels.** `label: "接收订单"`, not `"A1 接收订单"`.
- **Boundary arrows are continuous.** If the parent has a control, the child diagram should show it feeding some box, with the same role.
- **Mechanisms are resources, not data.** “WMS” is a mechanism; “库存快照” is an input.
- **Controls are rules, not requests.** “SLA” is a control; “订单” is an input.
- **Feedback needs an explicit path.** Route the later output back; do not rely on spatial proximity.
- **Prefer an exception activity with an output back to the main flow** over a note that says “if something fails”.
- **Do not model the same activity twice.** If two boxes share a label, one is probably a child of the other.
- **Keep each diagram to a diagonal cascade of 3–6 boxes.** The renderer lays out one staircase per diagram, from the top-left to the bottom-right; that is what keeps the ICOM arrows readable.

## Repairs

A non-zero exit is never success. Read the JSON receipt (`--json`) and fix by diagnostic code:

| Code | Meaning | Fix |
|---|---|---|
| `model/flow-port-unknown` | endpoint names a port that does not exist | use an id/label declared on that activity |
| `model/flow-activity-unknown` | activity id/label not on this diagram | flows connect only boxes on the same sheet; use `.port` for boundary arrows |
| `model/flow-source-kind` | an internal arrow starts at a non-output | internal flows start at an output; boundary inputs use `.port` |
| `model/flow-target-kind` | an arrow points at an output | point it at input/control/mechanism, or at `.output` for the boundary |
| `model/boundary-role-change` | a control becomes an input on the child | keep the role or add a same-role parent port |
| `model/boundary-unused` | parent arrow not carried down | connect `.port` on the child or remove it from the parent |
| `model/port-unconnected` | a declared port has no arrow | connect it or delete it |
| `model/port-duplicate` | duplicate port id in one activity | rename one id |
| `model/decomposition-empty` | decomposition has no activities | add 3–6 or delete the decomposition |
| `model/diagram-density` | more flows than one sheet can carry legibly | split into a child diagram or accept a wider sheet; do not delete real arrows |
| `model/mechanism-role-audit` | a mechanism label reads like feedback/conclusion | move it to input or control; keep mechanisms for resources |
| `model/status-transition` | illegal status jump / skipped step | advance one step; use `status --set` with `--by` and `--note` |
| `model/status-history-fields` | history entry misses date/owner/reason | complete the audit fields; never fabricate them |

Warnings never block a normal build; use `--strict` when the user asks for a lint-clean model. Do not silence a warning by deleting a real ICOM arrow; prefer fixing the flow.

## Delivery

Reply in the user's language, briefly:

- Lead with the one file: `[打开 IDEF0 模型](<abs>/index.html)`; mention that all levels are embedded.
- State the level count, activity count, and depth (for example “5 层 / 16 个活动 / 3 层深”).
- Name the viewpoint and anything deliberately left outside the model.
- Mention warnings only when they remain; do not paste the whole receipt.
- If the model has a status history, state the current status and last approval briefly; never imply the reader can change it.
- Never offer a folder, a manifest, or the JSON when the single HTML is the deliverable; the manifest is for tooling.

If validation or a browser check fails, say so plainly, keep the last passing output, and link it only if it is still the model the user asked for.

## Boundaries

- This Skill renders the model; it does not decide business rules. Do not invent SLAs, approval thresholds, dates, organization names, or status approvers to fill a box.
- Do not install packages, start a server, or fetch remote assets. Every model is one self-contained HTML file, offline and shareable as a single attachment.
- The single-file reader needs JavaScript for level routing, the inspector, activity focus, status history, and flow motion. `--split` writes one HTML per level for workflows that require separate files.
- One diagonal cascade of 3–6 activities per diagram is the supported layout. Tunnelled arrows, free-form box placement, and ICOM role changes are not rendered; model around them.
- The visual editor lives in a separate directory of the source repository. It is a semantic form editor that reuses this pipeline; it is not a free canvas and is not part of the Skill zip.
- This is not a general architecture or BPMN tool. If the user asks for services, boundaries, or sequence semantics, use a tool dedicated to those notations instead.
