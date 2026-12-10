# IDEF0 Analysis

**English** · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](package.json)

IDEF0 Analysis is a standalone project that turns a description of a system or process into a **multi-level IDEF0 function model**: one JSON file in, one self-contained HTML out. Every level is embedded in the same file and routed by `#/A2`; there is no page folder to keep together.

IDEF0 is a different discipline from general architecture or flow diagrams: fixed ICOM sides, node-numbered decompositions, a context diagram, and parent/child arrow continuity. This project uses a JSON IR, a validation-first build, and standalone HTML, then adds a light-paper IDEF0 sheet renderer with a real drill-down chain. Dark mode remains a reader preference.

> **New to Agent Skills?** Follow the [Chinese step-by-step import and first-model guide](docs/import-skill-quickstart.md). It covers downloading the Release zip, installing it in Trae or another skill-aware agent, and what the model will do.

![A0 order-fulfilment sheet](docs/order-fulfillment/preview-a0.png)

<p align="center"><sub>A0: six activities in a diagonal cascade, ICOM arrows, full-width header/footer information strips, and feedback loops.</sub></p>

## Quick start

```bash
# from a checkout
node bin/idef0.mjs validate examples/order-fulfillment.idef0.json

# build the single-file report
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/order-fulfillment

# optional: one HTML per level instead of one single file
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/split --split

# open demo/order-fulfillment/index.html
```

No global install is required: run the CLI from the checkout. The GitHub Release ships a standalone Skill zip for agents that should not clone the repository.

No install, no dependencies, no network. Node 18+ is enough.

Start a new model from the template:

```bash
node bin/idef0.mjs template my-model.idef0.json
node bin/idef0.mjs validate my-model.idef0.json
```

## Use natural language

This folder is also an agent Skill. Load [`SKILL.md`](SKILL.md) (or point an agent at it), then describe the subject in ordinary language:

> 用 IDEF0 画一个“订单履约管理”的功能模型：从接单、库存分配、拣货包装、承运发运到履约结算，异常处理要能回到分配和拣货。库存分配和拣货包装各拆一层。输出到 `.idef0/order/`。

The Skill extracts purpose/viewpoint, activities, ICOM and flows, writes the JSON, validates it, builds the single HTML, and reports the entry link plus any warnings. Ask for changes in language (“把异常处理拆开”“营销不在范围内”“库存分配改叫库存预占”); the agent edits the JSON and rebuilds rather than touching HTML.
If the model already exists, iteration is just:

```bash
node bin/idef0.mjs validate model.json
node bin/idef0.mjs build model.json --out out/
```

## What the reader does

| Interaction | Result |
|---|---|
| Click an activity | Inspector with the activity note and its full ICOM; only the branch that actually enters or leaves that activity animates. The shared trunk and the bus span up to that branch stay lit; the bus beyond the junction and sibling branches do not |
| `M` / 流动 | Toggle continuous flow animation across the whole sheet |
| Click a flow label | Highlight that flow and its label; click again (or click the background) to clear |
| Double-click, Enter, or right-click | Open the child decomposition **inside the same HTML** (route `#/A2`) |
| Shift + right-click, or right-click a leaf | Action menu: open child, details, copy node number, return to parent |
| Breadcrumb / hierarchy drawer | Move up and across the model; every level is reachable |
| Wheel, drag, +/−, `F` | Zoom and pan; dragging the sheet pans without selecting diagram text; `F` fits the sheet |
| `T`, `?`, `G` | Toggle theme, open the reading guide, open the hierarchy drawer |
| Print | Chrome/Edge print layout hides the reader chrome and prints the current level |

Levels are no longer separate files: the single `index.html` contains every level, and the browser address bar carries the current level (`#/A-0`, `#/A0`, `#/A2`). Relative links, no server, no folder to keep together.

![Single-click A2 opens the inspector and animates only its connected branches](docs/order-fulfillment/demo-inspector.gif)

<p align="center"><sub><b>Single click A2「库存分配」</b> opens the inspector and animates only the trunk and branches that actually enter or leave A2. This is selection, not navigation.</sub></p>

![Open A2 child diagram from the inspector](docs/order-fulfillment/demo-drilldown.gif)

<p align="center"><sub><b>Click “打开 A2 拆解图”</b> in the inspector: the route changes from <code>#/A0</code> to <code>#/A2</code> and the child diagram (A21–A24) replaces the A0 sheet. Double-click, Enter, or the context menu can do the same.</sub></p>

![Click the compliance flow label to highlight its control bundle](docs/order-fulfillment/demo-flow.gif)

<p align="center"><sub><b>Click the “合规与风控规则” label</b>: the whole control bundle is highlighted — the top boundary trunk plus its branches into A1 接收订单, A2 库存分配, A5 异常处理, and A6 履约结算. Other flows and labels dim.</sub></p>

![Continuous flow animation](docs/order-fulfillment/preview-motion.png)

![A2 in light theme](docs/order-fulfillment/preview-a2-light.png)

<p align="center"><sub>GIFs are interaction previews; full-resolution stills are in <a href="docs/order-fulfillment/">docs/order-fulfillment/</a>.</sub></p>

## Build output

```
index.html              all levels embedded; #/A-0, #/A0, #/A2, …
idef0-manifest.json     nodes, routes, parents, depth, counts
```

`build` renders every level in memory, checks every drill-down route, and only then writes the file. It contains no absolute paths and no timestamps, so the same model builds byte-identically. Pass `--split` to write one HTML per level instead (`index.html`, `A0.html`, `A2.html`, …).

The example is a single file of about 180 KB with 5 levels and 16 activities.

## The model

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

- `.<port>` is a parent boundary arrow; `activity.port` is an internal arrow.
- Node numbers are derived: A-0 context → A0 → A1…A6 → A11…. In the single-file build an activity opens the route `#/A2`; with `--split` it opens `A2.html`.
- Every child diagram uses its parent's boundary ports, with the same ICOM role.

Full reference: [`references/model-reference.md`](references/model-reference.md). Concepts: [`references/idef0-concepts.md`](references/idef0-concepts.md). Authoring recipe: [`references/authoring-guide.md`](references/authoring-guide.md).

## Layout behavior

The sheet follows the classic colored IDEF0 print:

- **Diagonal cascade.** Three to six activities run from the top-left to the bottom-right; each next box sits one cell right and one cell down.
- **Upper-right flows go left-to-right.** Forward data/control flows leave an output, rise into the clear band above the source box, run right, and drop into the target. Adjacent boxes use the cell gap instead of a long over-the-top loop.
- **Lower-left flows go right-to-left.** Feedback drops below the source box, runs left, and rises into an earlier activity.
- **Boundary arrows** enter horizontally on the left, leave horizontally on the right, drop from the top (controls), and rise from the bottom (mechanisms).
- **Two information strips.** A full-width header (used-at, author, project, date, revision, notes, reader, status, context) and a full-width footer (node, title, number) span the inner frame exactly, with no 4px side inset.
- **Branches and joins share a trunk.** Arrows from the same boundary port leave the frame once, run one bus, then branch to each activity; several activity outputs feeding the same boundary output merge into one arrow. An internal output feeding several activities gets the same one-trunk/many-branches treatment.
- **A-0 uses a larger box and wider side spacing.** Controls and mechanisms get room to keep their labels at the arrow midpoint without crowding; decomposition sheets keep the compact diagonal box size.
- **Port order follows flow direction.** Input/output ports are sorted for display by where their flows leave or arrive: upward channel flows take upper slots, downward local/feedback flows take lower slots. This removes avoidable crossings without changing JSON order.
- **Light paper by default.** Pastel activity boxes, colored role arrows, dark ink frame, and a white sheet. Dark mode remains available from the header button.
- **Label placement follows the level.** On A-0 every boundary label sits at the middle of its arrow. On child diagrams, boundary inputs sit at the frame root, boundary outputs at the frame target, and internal flow labels at the middle of their longest horizontal run. A label stays beside its own flow; a small overlap is preferred over moving it next to an unrelated flow.
- Flow labels are placed once per route or bundle; labels avoid other routes and boxes when possible, but proximity to the flow wins. Clicking a label highlights that flow and can be toggled off.
- Flow motion uses a 50/50 role-color/white core and a moderate 4/11 dash rhythm at 1s; reduced-motion readers get a static highlight, and print hides the motion layer.
- Printing uses A4 landscape; for a dense six-activity sheet choose A3 or the browser's fit-to-page option.

## Validation

`validate` reports errors and warnings with JSON paths and fix hints. Typical warnings are a parent arrow that was not carried into the child, a declared port with no arrow, or an activity missing an ICOM role.

```bash
node bin/idef0.mjs validate model.json --json
node bin/idef0.mjs build model.json --out out/ --strict
node bin/idef0.mjs build model.json --out out/ --split   # legacy one-file-per-level
```

`--strict` makes warnings fatal for CI.

## Skill package

Every tagged release publishes a standalone Agent Skill zip:

```text
idef0-analysis-skill-<version>.zip
idef0-analysis-skill-<version>.zip.sha256
```

Download it from the [latest GitHub Release](https://github.com/perry-ai/idef0-analysis/releases/latest), verify the checksum, and unzip. The archive has one top-level `idef0-analysis/` directory with `SKILL.md` at its root, plus the CLI, renderer, schema, templates, references, examples, license, and package metadata. An agent can load `idef0-analysis/SKILL.md` directly; no repository clone or npm install is required. README files and screenshots stay in the repository and are intentionally not part of the Skill artifact.

The zip is folder-style, not flat: unzip it into the directory that contains your skills, then register the resulting `idef0-analysis/` folder. This matches loaders that expect a skill directory containing `SKILL.md` and optional `references/`, `scripts/`, or other relative assets. It is not a single loose `SKILL.md` at the zip root.

For a step-by-step beginner walkthrough in Chinese, including the Trae import example and the model's expected behavior, see [`docs/import-skill-quickstart.md`](docs/import-skill-quickstart.md).

The release workflow is tag-driven: a `vX.Y.Z` tag is the release timestamp and builds the zip, checks its checksum, and creates the GitHub Release. See [`RELEASING.md`](RELEASING.md) for the version policy and checklist. npm publishing is intentionally disabled for now (`package.json` is private).

## Tests

```bash
npm test                                # 4 unit-test files, 34 tests
node test/browser-smoke.mjs             # needs Chrome or Edge; drives a real headless browser
```

The 34-test Node suite covers model normalization, numbering, ICOM direction rules, orthogonal routing (no box/information-strip crossings), shared trunks and branches, label placement and containment, deterministic output, embedded-level routes, split output, and strict mode. The browser smoke test exercises click → inspector + branch animation, click → flow-label highlight, double-click/right-click → in-page drill-down, Shift+right-click menu, hash history, breadcrumb, tree drawer, theme toggle, and zoom.

## Directory

```
bin/idef0.mjs          CLI (build, validate, template, demo)
lib/model.mjs          normalization, node numbering, semantic validation
lib/layout.mjs         diagonal grid, ICOM routing, channel and label placement
lib/svg.mjs            SVG sheet (frame, header/footer strips, boxes, arrows, labels)
lib/bundle.mjs         single-file shell with all levels and route data
lib/bundle-js.mjs      in-page router, inspector, motion, zoom
lib/page.mjs           split-mode page shell
lib/page-css.mjs       reader styling (light/dark, inspector, drawer, print)
lib/page-js.mjs        split-mode reader behaviour
lib/build.mjs          bundle/split build, route checks, receipts
lib/template.mjs       starter model
schema/                editor-facing JSON Schema
templates/             a ready-to-copy two-level model
examples/              order-fulfillment.idef0.json, paper-structure.idef0.json
demo/order-fulfillment/ built example
demo/paper-structure/   built paper-analysis example
docs/                  preview images and the beginner import guide
references/            IDEF0 concepts, model reference, authoring guide
package.json           package metadata and CLI entry points
scripts/                release/version/Skill packaging scripts
CONTRIBUTING.md        development and review workflow
CODE_OF_CONDUCT.md     community expectations
SECURITY.md            private vulnerability reporting
RELEASING.md           semantic versioning and tag-driven release process
```

## Design notes

- **Why a dedicated renderer?** IDEF0 needs four fixed arrow sides, node-numbered pages, parent/child arrow continuity, and per-page drill-down. Those are structural, not stylistic, so this project owns its geometry and page shell instead of trying to express IDEF0 as a generic diagram type.
- **Why the diagonal staircase?** It is the layout of a classic IDEF0 sheet and it gives each ICOM arrow a natural lane: forward flows above the source, feedback below it, inputs from the left, outputs to the right. The renderer spends its complexity on orthogonal routing and label collision avoidance rather than a general graph layout.
- **Why one HTML?** A model is a hierarchy, not a folder. Embedding all levels keeps deep links (`#/A2`), browser history, the hierarchy drawer, and “send it to a colleague” all working with one file. `--split` remains for workflows that need one artefact per level.
- **Why a moving flow effect?** Clicking a box is the reader's question “what feeds this and what does it feed?”. Animating only the connected arrows answers that without turning the whole sheet into noise; the `M` button optionally animates everything.
- **Why no external assets?** “Portable HTML” means one file opens anywhere. Fonts fall back to the reader's system UI stack; all CSS and JS are inline; the only images are inline SVG.

## Limits

- Tunnelled arrows, off-page connectors, and ICOM role changes are not rendered.
- One diagonal staircase per diagram; there is no free-form box placement or multi-column grid.
- The default is light paper; dark mode is a reader preference, not the primary deliverable.
- The single-file reader needs JavaScript for level switching and flow motion; `--split` pages also use JavaScript for their own interactions.
- The renderer does not decide business rules. The authoring Skill must not invent SLAs, thresholds, dates, or organization names.
- UI copy is Chinese; ICOM letters and the model content can be any language.

## Contributing

Development workflow, test expectations, and review criteria are in [`CONTRIBUTING.md`](CONTRIBUTING.md). Community behavior is covered by [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Report suspected vulnerabilities privately through [`SECURITY.md`](SECURITY.md), not in a public issue.

Do not include customer names, internal URLs, credentials, or confidential model content in issues, fixtures, screenshots, or pull requests.

## License

MIT. See [LICENSE](LICENSE). Copyright © 2026 perry-ai. IDEF0 is standardized in FIPS PUB 183 (1993); this project is an independent implementation of the notation, not a reproduction of the standard text.
