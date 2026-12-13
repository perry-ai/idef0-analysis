# IDEF0 model reference

The whole model is one JSON file. `validate` checks it structurally and semantically; `build` compiles it into a folder of standalone HTML pages. The runtime validator is authoritative; [`schema/idef0.schema.json`](../schema/idef0.schema.json) is an editor-friendly description of the same shape.

## Top level

```json
{
  "schema_version": 1,
  "meta": { },
  "context": { }
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `schema_version` | number | no | `1`; a different value produces a warning and is read as 1. |
| `meta` | object | yes | Title and model provenance. |
| `context` | object | yes | The A0 activity and, optionally, its decomposition. |

## `meta`

| Field | Type | Default | Purpose |
|---|---|---|---|
| `title` | string | — (required) | Model title; also the page title of A-0. |
| `subtitle` | string | `""` | One-line scope, shown on the A-0 page. |
| `locale` | string | `zh-CN` | `<html lang>` value. UI text stays Chinese; ICOM letters are language-independent. |
| `project` | string | `""` | Header-strip project cell. |
| `author` | string | `""` | Header-strip author cell. |
| `date` | string | `""` | Header-strip date. Use the user's date or leave blank; do not invent one. |
| `status` | string | `DRAFT` | One of `WORKING`, `DRAFT`, `RECOMMENDED`, `PUBLICATION` (FIPS PUB 183). Upper-cased; aliases `REVIEW`/`FINAL` map to `DRAFT`/`PUBLICATION`. Unknown values warn and render as `DRAFT`. |
| `revision` | number | `1` | Positive integer; increments when the CLI advances status. Shown in the header strip. |
| `statusHistory` | array | `[]` | Append-only transitions written by `idef0 status`: `{from,to,at,by,note,modelHash,revision}`. The reader displays it; it never writes it. |
| `purpose` | string | `""` | Why the model exists; shown in the header strip and help dialog. |
| `viewpoint` | string | `""` | Whose perspective the model takes. |
| `theme` | `auto` \| `light` \| `dark` | `light` | Initial theme. `light` is the paper look; `auto` follows the reader's system preference. |
| `theme_toggle` | boolean | `true` | Set `false` to hide the theme button. |

## Status lifecycle

Status is a review/approval state, not a display theme. The four official states and their meaning (FIPS PUB 183, C.4.1.3):

| State | Meaning | Next |
|---|---|---|
| `WORKING` | New or globally revised model; not in formal review. | `DRAFT` |
| `DRAFT` | Ready for review; acceptable to readers but not final. | `RECOMMENDED` |
| `RECOMMENDED` | Reviewed and approved; expected to be stable. | `PUBLICATION` |
| `PUBLICATION` | Frozen for final publication. | rollback to `WORKING` for a new revision |

- Advance only through the CLI: `node bin/idef0.mjs status model.json --set draft --by "作者" --note "提交评审"`.
- Every transition needs `at`, `by`, and `note`; the CLI rejects skipped steps and writes `meta.statusHistory` plus `meta.revision`.
- Any state may roll back to `WORKING` with a reason; the next approval cycle starts again.
- The HTML reader shows a status rail. Clicking a chip opens definitions, the current state, history, and the next requirement; it never changes the model.
- Old models without `statusHistory` remain valid.

## Ports

A port is a named ICOM arrow on an activity. It can be written as a string or an object:

```json
"inputs": ["客户订单"]
```

```json
"inputs": [{ "id": "order", "label": "客户订单", "note": "含支付结果" }]
```

| Field | Type | Default | Notes |
|---|---|---|---|
| `id` | string | the label | Used by flows. Must be unique across all four kinds inside one activity. Cannot contain `.` (or `。`). |
| `label` | string | the id | Shown on the arrow and in the inspector. |
| `note` | string | `""` | Extra detail in the inspector. |

Kinds and sides:

| Array | Kind | Side | Meaning |
|---|---|---|---|
| `inputs` | `input` | left | consumed/transformed |
| `controls` | `control` | top | rules and constraints |
| `outputs` | `output` | right | produced results |
| `mechanisms` | `mechanism` | bottom | performing resources |

Ports are evenly distributed along their side. Input/output ports are additionally display-sorted by flow direction (upward channel flows use upper slots, downward local/feedback flows use lower slots), so JSON array order does not force an avoidable crossing. Control/mechanism ports keep array order on the box side; the control/mechanism **channel rows and root labels** are sorted by the target activity's x position (fan-out uses the average x), matching R-001.

## Activities

`context` is an activity. A child activity has the same fields plus a `decomposition`:

```json
{
  "id": "receive",
  "label": "接收订单",
  "note": "校验支付与合规性，形成有效订单。",
  "inputs": [{ "id": "order", "label": "客户订单" }],
  "controls": [{ "id": "compliance", "label": "合规与风控规则" }],
  "outputs": [{ "id": "valid", "label": "有效订单" }],
  "mechanisms": [{ "id": "oms", "label": "OMS 订单系统" }],
  "decomposition": { "activities": [], "flows": [] }
}
```

| Field | Required | Notes |
|---|---|---|
| `label` | yes | Verb phrase; 6–12 Chinese characters is a good working size. |
| `id` | no | Stable ASCII reference. Defaults to a slug of the label; falls back to the node number. |
| `note` | no | Scope or method; up to two lines are rendered in the box, the full text is in the inspector. |
| four ICOM arrays | no | Missing kinds produce warnings; the box may legitimately omit one. |
| `decomposition` | no | Object or array. An array is shorthand for `{ "activities": [...] }`. |

Activity ids must be unique across the model when supplied. Duplicate ids are rewritten with a warning.

## Decomposition

```json
"decomposition": {
  "title": "库存分配",
  "note": "A2 拆成库存校验、仓选择、锁库与缺口处理。",
  "activities": [ ],
  "flows": [ ]
}
```

| Field | Default | Notes |
|---|---|---|
| `title` | the parent activity label | Page title and crumb text. |
| `note` | the parent activity note | Shown in the page meta/help. |
| `activities` | — (required) | 3–6 recommended; empty is an error; more than 6 is a warning. |
| `flows` | `[]` | Internal and boundary arrows for this sheet. |

## Flows

```json
{ "from": "receive.valid", "to": "allocate.valid_order", "label": "有效订单" }
```

| Field | Required | Notes |
|---|---|---|
| `from` | yes | Source endpoint. |
| `to` | yes | Target endpoint. |
| `label` | no | Defaults to the source port label. |
| `note` | no | Stored in the model; currently not rendered on the sheet. |

### Endpoint grammar

- `"<activityRef>.<portRef>"` — an activity on the same sheet.
- `".<portRef>"` — the parent activity's boundary port.

`activityRef` resolves by id, then label, then node number. `portRef` resolves by id, then label. Resolution stops at the first match, so keep ids and labels distinct inside one activity.

### Direction rules

| Source | Target | Allowed |
|---|---|---|
| internal **output** | internal input/control/mechanism | yes |
| internal output | internal output | no |
| boundary input/control/mechanism | internal input/control/mechanism of the **same kind** | yes |
| boundary output | — | not a source; it is a target |
| internal **output** | boundary output | yes |
| boundary port | boundary port | no |

A boundary arrow keeps its ICOM role: a parent control may only feed a child control, and so on. To model a genuine role change, declare two ports on the parent (for example `sla_rule` as a control and `sla_value` as an input) and connect them separately.

### Branch, join, feedback

```json
"flows": [
  { "from": "check.stock_available", "to": "choose.stock_available" },
  { "from": "check.stock_available", "to": "gap.stock_snapshot" },

  { "from": "reject.checked", "to": ".checked" },
  { "from": "pack.checked", "to": ".checked" },

  { "from": "exception.adjust", "to": "allocate.adjust" },
  { "from": "exception.adjust", "to": "pick.adjust" }
]
```

- The same output may appear in several flows (branch); the renderer draws one trunk, one bus, and a labelled branch to each target.
- Several outputs may target the same boundary output (join); they merge into one arrow at the frame. Internal joins enter the destination port as separate branches.
- A target earlier than the source is a feedback loop and is routed below the row.

## Node numbering and routes

| Concept | Example | Default single-file route | With `--split` |
|---|---|---|---|
| Context node | `A-0` | `#/A-0` | `index.html` |
| Context activity | `A0` | — | — |
| Decomposition of A0 | node `A0` | `#/A0` | `A0.html` |
| Boxes on A0 | `A1` … `A6` | — | — |
| Decomposition of A1 | node `A1` | `#/A1` | `A1.html` |
| Boxes on A1 | `A11` … `A16` | — | — |
| Decomposition of A11 | node `A11` | `#/A11` | `A11.html` |

Numbers are derived from position; never put them in labels. The default build embeds every level in one `index.html` and routes by `#/<node>`, so the file can be emailed or zipped on its own. `--split` writes one relative HTML per level instead.

Every build also writes `idef0-manifest.json`, which lists `node`, `title`, `file`, `route`, `parent`, `depth`, activity count, and flow count for every level; `mode` is `bundle` or `split`.

## Rendering behavior

- The sheet is a diagonal cascade of 3–6 activities from the top-left to the bottom-right. Forward flows rise above their source and run left-to-right; feedback drops below its source and runs right-to-left.
- **Control band (top).** Each boundary-control bundle gets one horizontal row above the boxes, one trunk source spread across the top (ordered left → right by target activity x), and a branch (with a short jog only when needed) into each target port. The trunk is near the bundle's target region rather than packed into a single left column.
- **Mechanism band (bottom).** The mirror image: one row and trunk source per mechanism bundle below the boxes, spread across the bottom, branches rising into the target ports.
- **One output, one internal label.** A source output port may feed the boundary and one or more internal activities. Keep the boundary label at the frame; among internal branches emit one label at the fork/source and suppress only duplicate internal branch labels.
- **One output, one internal flow.** An internal output to 2–3 activities is one fan-out: a shared trunk/fork and direct branches, not two independent flows. The label sits at the fork and focusing any branch highlights the whole fan-out. Only 4+ targets use the shared corridor/bus.
- **Edge order.** If an activity has several controls or mechanisms, the ports on its top/bottom edge are ordered by the incoming source's x position. The arrival order then matches the source order, so lines do not cross just outside the activity. Left-edge inputs are ordered by the incoming source's y position.
- **Source labels.** Control/mechanism sources are assigned across their own target ports in proportion to where their targets sit: leftmost source to leftmost port, rightmost source to rightmost port, middle sources in between. A tight gap moves a source to its next candidate port so its label can sit beside the line. The chosen branch continues straight into its activity; additional targets branch off the bus (T/cross), never a mid-air left/right fork. Labels stay beside those source lanes; when sources still cluster, labels fall back to a clean left column immediately beside them. No long leader is used. Boundary-input labels sit at the frame root on their trunk; short forward-local labels sit beside the source port/stub; internal activity-to-activity branches put the label at the fork where the output splits.
- **Row/lane invariants (R-011).** Parallel horizontal rows and horizontal segments are separated by at least one text line; vertical segments that overlap in y get distinct x lanes (8px minimum); only the same bundle may share a trunk beyond a fork. If these constraints do not fit, the canvas grows before labels are allowed to collide.
- Adjacent boxes route local flows through the cell gap; non-adjacent forward flows use a row in the upper corridor. Boundary arrows enter horizontally from the left, leave horizontally to the right, drop from the top (controls), and rise from the bottom (mechanisms).
- Boundary ports with several targets are drawn once as a trunk plus a bus and one branch per activity; several activity outputs into the same boundary output merge into one arrow. Internal outputs that feed several activities use the same one-trunk/many-branches pattern, with one label per bundle.
- A source activity's output ports are display-sorted by departure direction, and a target's input ports by arrival direction. An upward channel and a downward local flow therefore do not cross at the same box side.
- The A-0 context box keeps the classic wider/taller layout and midpoint labels; its geometry does not use the lane/row bands. Decomposition activities use the compact diagonal size.
- A full-width header strip and a full-width footer strip carry the document metadata and the node/title/number block. Both span the inner frame exactly and are drawn behind the frame line, so their left, right, top, and bottom edges align with the border.
- Selecting an activity enters **activity focus**: the box, its ICOM flows, and the corresponding flow labels stay at full weight; unrelated activities, flows, and labels recede (0.26 for activities/flows, 0.42 for labels). Only the branch that actually enters or leaves the activity animates; sibling branches and the bus beyond the junction stay dim. Clicking the activity again, the background, a flow label, or `Escape` clears it. The `M` button switches continuous motion for the whole sheet.
- Clicking a status chip opens a read-only status panel; clicking a flow label highlights that flow; clicking it again clears the highlight.
- The default palette is light paper with pastel activity boxes and role-colored arrows; dark mode is a reader preference.
- On A-0, boundary labels sit at the midpoint of their arrows. On child diagrams, boundary inputs sit at the frame root, boundary outputs at the frame target, internal flow labels on their longest horizontal run, and control/mechanism labels in the reserved column. A label is never deliberately crossed by a foreign line.
- The reader shells (pan/zoom, inspector, menu, drawer, theme, print, status panel) are inline; there are no external assets or network calls.
- Print restores all recession/opacity states and keeps the current status and last approval in the header strip.

## Validation diagnostics

| Code | Severity | Meaning |
|---|---|---|
| `model/root`, `model/context`, `model/meta-title` | error | Missing or malformed root/context/title. |
| `model/activity-label` | error | Child activity without a label. |
| `model/decomposition-empty` | error | Decomposition with no activities. |
| `model/port-label`, `model/port-invalid` | error | Malformed port entry. |
| `model/port-duplicate` | error | Duplicate port id inside one activity. |
| `model/port-id-dot` | error | Port id contains `.` or `。`, which breaks endpoint parsing. |
| `model/flow-invalid`, `model/flow-endpoints`, `model/flow-reference` | error | Malformed flow or endpoint syntax. |
| `model/flow-activity-unknown`, `model/flow-port-unknown`, `model/flow-boundary-unknown` | error | Endpoint does not exist; the message lists available ids. |
| `model/flow-source-kind`, `model/flow-target-kind` | error | Arrow points the wrong way for the port kind. |
| `model/boundary-role-change` | error | Boundary arrow changed ICOM role on the child. |
| `model/flow-boundary-only`, `model/flow-boundary-target` | error | Both ends are boundary, or a boundary arrow targets a non-output port. |
| `model/flow-self` | warning | Flow connects a box to itself; ignored. |
| `model/flow-duplicate` | warning | The same from→to pair appears twice. |
| `model/boundary-unused` | warning | A parent boundary port does not appear on the child. |
| `model/port-unconnected` | warning | A declared port has no arrow. |
| `model/activity-port-empty` | warning | An activity omits an ICOM role. |
| `model/too-many-activities` | warning | More than 6 activities on one sheet. |
| `model/label-long` | warning | Activity label is likely to wrap/truncate. |
| `model/activity-id-rewritten` | warning | Duplicate id was made unique. |
| `model/schema-version` | warning | Unknown schema version, read as 1. |
| `model/diagram-density` | warning | More than 36 flows or 30 boundary flows on one sheet (R-003 density budget); split or accept a wider canvas. |
| `model/mechanism-role-audit` | warning | A mechanism label reads like feedback/conclusion/report (R-007); reclassify it instead of only changing color. |
| `model/status-unknown` | warning | `meta.status` is not one of the four FIPS 183 states; rendered as DRAFT. |
| `model/status-mismatch` | warning | `meta.status` disagrees with the last `statusHistory` step. |
| `model/status-history-invalid` | error | A history entry has an unknown status or bad shape. |
| `model/status-history-fields` | error | A history entry misses `at`, `by`, or `note`. |
| `model/status-transition` | error | A history entry skips a lifecycle step. |
| `model/publication-drift` | warning | A `PUBLICATION` model's content changed after approval; build/validate report it instead of silently treating it as the same revision. |

Exit codes: `0` when no errors (warnings allowed unless `--strict`), `1` for validation/build failure, `2` for CLI argument errors.

## CLI

```bash
node bin/idef0.mjs validate <model.json> [--json] [--strict]
node bin/idef0.mjs build <model.json> [--out <dir>] [--json] [--strict] [--split] [--open]
node bin/idef0.mjs status <model.json> [--json]
node bin/idef0.mjs status <model.json> --set draft --by "作者" --note "提交评审" [--date 2026-12-14]
node bin/idef0.mjs template [output.json]
node bin/idef0.mjs demo [out-dir]
```

- `build` defaults `--out` to `<model-dir>/<model-name>.idef0/`.
- By default `build` writes one `index.html` with every level and a `#/A2` router; `--split` writes one HTML per level.
- `--json` prints one machine-readable receipt (`ok`, `mode`, `pages`, `counts`, `diagnostics`).
- `--strict` treats warnings as failure (useful for CI).
- `--open` opens the entry page after a successful build.
- `status` without `--set` prints the current state, history, and next step. With `--set` it validates the step, requires `--by`/`--note` (and an optional `--date`), writes `meta.statusHistory` + `meta.revision`, and refuses to skip a state. It never asks the reader/browser to approve anything.

## Limits

- Tunnelled arrows, off-page connectors, and ICOM role changes are not rendered.
- One diagonal staircase per diagram; free-form placement and multi-column grids are not supported.
- High-density diagrams grow taller/wider to keep labels and lanes clear; the fit-to-window scale drops accordingly. Use `--split`, a larger screen, or pan/zoom for reading. The density warning names the budget.
- The status rail is read-only. Advancing status is a CLI/file operation; the generated HTML has no authentication or persistence.
- The visual editor is a separate local tool (`editor/`), not part of the single-file artifact.
- The default single-file reader needs JavaScript for `#/node` routing, the inspector, and flow motion. `--split` pages also need JavaScript for their interactions.
- In `--split` mode, links stay in the same folder and use `.html` filenames.
- `note` is limited to a readable length in the box (two lines); the inspector shows the full string.
