# IDEF0 Analysis

**English** · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](package.json)

Turn a described system or process into a **multi-level IDEF0 function model**: one JSON file in, one self-contained HTML out. Every level is embedded in the same file and routed by `#/A2`.

![A0 order-fulfilment sheet](docs/order-fulfillment/preview-a0.png)

## Quick start

Node.js 18+ is required. No install or dependencies.

```bash
node bin/idef0.mjs validate examples/order-fulfillment.idef0.json
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/order-fulfillment

# optional: one HTML per level
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/split --split

# start from the template
node bin/idef0.mjs template my-model.idef0.json
```

Open `demo/order-fulfillment/index.html` after building.

## Use as an Agent Skill

The repository is also a Skill. Load [`SKILL.md`](SKILL.md) and describe the model in natural language:

> 用 IDEF0 画一个“订单履约管理”的功能模型：从接单、库存分配、拣货包装、承运发运到履约结算，异常处理要能回到分配和拣货。库存分配和拣货包装各拆一层。输出到 `.idef0/order/`。

The Skill designs the hierarchy, writes the JSON, validates it, fixes diagnostics, builds the HTML, and reports the entry path. Ask for changes in language and it edits the model, not the generated HTML.

For a first-time install, download the Skill zip from the [latest Release](https://github.com/perry-ai/idef0-analysis/releases/latest), unzip it into your skills directory, and open [`docs/import-skill-quickstart.md`](docs/import-skill-quickstart.md) if you need the step-by-step version.

## Reader

| Interaction | Result |
|---|---|
| Click an activity | Show its note and ICOM; focus the activity and its ICOM flows; animate only the connected branches |
| Double-click / Enter / right-click | Open the child diagram in the same HTML |
| Click a flow label | Highlight that flow; click again to clear |
| Click a STATUS chip | Open the read-only definition/history panel (does not change the model) |
| `M` | Toggle whole-sheet flow animation |
| `F`, drag, wheel | Fit, pan, zoom |
| `T`, `?`, `G` | Theme, help, hierarchy drawer |
| Print | Print the current level without reader chrome; status and last approval stay visible |

![Click A2: inspector and connected branches](docs/order-fulfillment/demo-inspector.gif)

<p align="center"><sub>Click A2: inspector and connected branches.</sub></p>

![Open the A2 child diagram](docs/order-fulfillment/demo-drilldown.gif)

<p align="center"><sub>Open the A2 child diagram; the route changes to <code>#/A2</code>.</sub></p>

![Click a flow label to highlight its control bundle](docs/order-fulfillment/demo-flow.gif)

<p align="center"><sub>Click 合规与风控规则: highlight its control-flow bundle.</sub></p>

## Editor (MVP)

For people who want to define activities, ports, and flows by hand, the repository also ships a local, dependency-free visual editor in [`editor/`](editor/README.md):

```bash
node editor/server.mjs --model my-model.idef0.json --open
# Windows: double-click editor/start.cmd
```

It is a **semantic editor + preview**, not a free canvas: it edits the same JSON IR and reuses the same `validate → layout → render → build` chain. It deliberately does not support dragging/resizing activity boxes, custom routing, or free placement. Click **渲染** to re-layout the current level; **保存 JSON** writes the source file; **构建 HTML** produces the same single-file bundle as the CLI. The editor is now activity-first: selecting an activity expands its inputs, controls, outputs, and mechanisms, with flow branches edited directly under each arrow; activity-side pickers choose only the activity and ICOM role, and the exact port is reused or created from the flow name, while boundary-side pickers choose the specific boundary port; adding a sublayer auto-inherits the parent ICOM. The model panel carries the full four-state FIPS 183 rail, definitions, history, and an audited status-advance form.

The same editor can also be built as a **fully inlined single-file HTML** for offline use without a Node server:

```bash
npm run build:editor
# dist/idef0-editor-<version>.html + .sha256
```

Single-file mode imports JSON with the file picker and saves JSON / builds HTML through browser downloads. It reuses the same modular source and rendering rules. The generated HTML is not committed: CI uploads the current editor as a workflow artifact, and tagged releases attach it as a release asset. The source stays modular (`editor/core.mjs`, `editor/standalone.mjs`, `lib/*.mjs`, and the UI files); the single HTML is only a build result.

## Output

```text
index.html              every level embedded and hash-routed
idef0-manifest.json     nodes, routes, parents, depth, counts
```

The build checks every route before writing. The same model produces byte-identical output. `--split` writes one HTML per level.

## Model

The model is a small JSON IR:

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

- `.<port>` is a parent boundary arrow; `activity.port` is internal.
- Nodes are derived: A-0 → A0 → A1… → A11….
- Every child diagram inherits the parent boundary ports.

See [`references/rendering-spec.md`](references/rendering-spec.md), [`references/model-reference.md`](references/model-reference.md), [`references/idef0-concepts.md`](references/idef0-concepts.md), and [`references/authoring-guide.md`](references/authoring-guide.md).

## Validation

```bash
node bin/idef0.mjs validate model.json --json
node bin/idef0.mjs build model.json --out out/ --strict

# status is an audited lifecycle, not a reader toggle
node bin/idef0.mjs status model.json
node bin/idef0.mjs status model.json --set draft --by "作者" --note "提交评审"
```

`--strict` treats warnings as failures for CI. Diagnostics include JSON paths and fix hints. Status advances one legal step at a time (`WORKING → DRAFT → RECOMMENDED → PUBLICATION`), records date/owner/reason/model hash in `meta.statusHistory`, and rejects skipped steps. The reader only displays status and history.

## Skill package

Tagged releases publish:

```text
idef0-analysis-skill-<version>.zip
idef0-analysis-skill-<version>.zip.sha256
```

The zip is a folder-style Skill: unzip it into your skills directory and register `idef0-analysis/`, whose root contains `SKILL.md`. It includes the CLI, schema, templates, references, examples, license, and package metadata. npm publishing is intentionally disabled.

See [`RELEASING.md`](RELEASING.md) for versioning and release steps.

## Tests

```bash
npm test
node test/browser-smoke.mjs   # needs Chrome or Edge
npm run test:editor           # editor HTTP end-to-end
npm run test:editor:standalone  # standalone editor file:// + downloads
```

## Limits

- IDEF0 only: not a general architecture, BPMN, or sequence-diagram tool.
- One diagonal cascade per diagram; no free-form layout.
- The generated HTML needs JavaScript for routing and flow motion.
- The single-file editor saves JSON and HTML through browser downloads; it cannot overwrite an existing local file.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and [`SECURITY.md`](SECURITY.md). Proposals, implemented items, and rejected/deferred ideas are tracked in [`ROADMAP.md`](ROADMAP.md). Do not put customer names, internal URLs, or credentials into issues or fixtures.

## Acknowledgements

The artifact approach and single-file visual reporting idea are inspired by [Archify](https://github.com/tt-a1i/archify). IDEF0 Analysis builds on that diagramming direction with IDEF0-specific templates, layout/validation, and multi-level drill-down; it is an independent implementation, does not require Archify at runtime, and is not an official Archify project.

## License

MIT. Copyright © 2026 perry-ai. IDEF0 is standardized in FIPS PUB 183 (1993); this is an independent implementation.
