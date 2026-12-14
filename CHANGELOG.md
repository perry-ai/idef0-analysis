# Changelog

All notable changes to IDEF0 Analysis are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.3.0] - 2026-12-15

### Added

- **Single-file editor artifact.** `npm run build:editor` now builds `dist/idef0-editor-<version>.html`, a fully inlined offline editor with the same forms, preview, validation, status advancement, and single-file reader build as the local editor. It stays out of the repository; CI uploads the current commit as a workflow artifact and tagged releases attach the versioned HTML and SHA-256 checksum.
- Browser-safe editor core shared by the local server and the single-file build, with a dependency-free module bundler and a pure JavaScript SHA-256 implementation. No generated HTML is hand-edited.
- Tests for hash parity, shared preview/status/build behavior, deterministic standalone output, and a `file://` browser smoke covering JSON and HTML downloads.
- **Activity-first editor interaction.** The editor now has two tabs, 模型 and 活动. Selecting an activity expands its ICOM arrows and their flow branches; branches can be edited in place (source, target, label), and arrows can be added with an optional connection in one step. The separate 端口 and 流 tabs are removed.
- **Automatic sublayer inheritance.** Adding a sublayer now creates one seed child activity with the parent activity's ICOM ports and generates the matching boundary flows, then opens and selects that child.
- **Interaction specification.** [`editor/INTERACTION-SPEC.md`](editor/INTERACTION-SPEC.md) records the new activity-centric editing contract.
- **Role-level activity flow endpoints.** Activity-side source/target selectors now show only activity + ICOM role (for example `A5 效果对比与适用条件 · 输入`). The specific port is resolved from the flow name: reuse an existing same-role same-label port, or create one on the selected activity automatically. This makes new relationships such as adding a new input on A5 possible without leaving the flow editor.
- **Specific boundary port selection.** Boundary-side selectors keep one option per boundary arrow, for example `边界 · 输入「客户请求」`, so a flow can identify the parent arrow unambiguously; new boundary arrows are still defined in the owner activity rather than invented by the flow editor.

### Changed

- The local Node editor remains supported; only its server endpoints now call the same `editor/core.mjs` validation, preview, and status logic used by the standalone editor.
- Single-file mode maps saving to browser downloads: JSON and built HTML are downloaded, and status advancement downloads the updated JSON.
- Boundary ports are edited inside the activity panel as inherited owner-activity ICOM; the JSON IR, port ids, validation, layout, and rendering rules are unchanged.
- Activity endpoint pickers now include roles that do not yet have any port, because creating a connection may create the destination/source activity port; boundary pickers remain tied to concrete existing boundary ports.
- Selecting an activity in the editor now applies the reader's activity-focus presentation to the preview: the selected box and its connected ICOM flows/labels stay emphasized while unrelated content recedes. Flow selection switches to flow focus and returns to activity focus when cancelled.
- Discrete structural edits (arrows, flows, activities, flow-editor apply, sublayer creation) refresh the preview automatically; text fields still use the Render action.

## [0.2.3] - 2026-12-14

### Changed

- A-0 control and mechanism labels now sit centered directly on their source vertical lines. The line is masked only behind the text; there is no frame or visible box.
- A-0 label wrapping is width-based: the maximum width is the smallest neighboring source-line gap minus 4px on each side, rather than a fixed character count. Lines are balanced by measured width and Latin words stay intact.
- A-0 control/mechanism label groups share one visual center line, including single-line and multi-line labels.

## [0.2.2] - 2026-12-14

### Changed

- Control/mechanism root labels now sit immediately beside their own trunk at the top/bottom frame, instead of in a far-left column with long dashed leaders. The dashed leaders and target-arrow hints are removed.
- Boundary-input labels are anchored at the frame root on their trunk; short forward-local labels sit beside the source port/stub instead of far along an unrelated run.
- Source label lanes allocate space from the label width, so neighbouring source labels cannot overlap or drift into another trunk.
- An internal output with 2–3 targets is now one fan-out: a shared trunk/fork with direct branches, one label at the fork, and focus highlights the branch paths together. Only 4+ targets use the shared corridor/几-shaped bus.
- Vertical approaches into one input are spread across the gap between the previous and target activity (1 at 1/2, 2 at 1/3+2/3, 3 at 1/4+2/4+3/4); the nearest source takes the lowest input port and lower sources take the left lanes, so their horizontal runs do not cross the upper verticals.
- Boundary output labels are always retained, even when the same source output also feeds internal activities. Only duplicate **internal** branch labels are suppressed; the internal branches share one label at their fork/source.
- Multiple forward/feedback flows into the same input port now receive separate vertical approach lanes, so their verticals no longer overlap (e.g. 现状清单与投入 / 试点运行数据 / 团队推进记录).
- Activity control/mechanism ports on the top/bottom edge now follow the incoming source's left-to-right order, so multiple controls or mechanisms enter in the same order as their source lanes instead of crossing just outside the box.
- Control/mechanism sources are assigned across their own target ports in proportion to target-activity positions: leftmost source → leftmost port, rightmost → rightmost, middle sources in between. A tight gap moves a source to its next port so its label can stay beside the line. The chosen branch continues straight into the activity; additional targets branch off the bus (T/cross), and no source stops mid-air to split left/right.
- When several sources cluster on the same activity, labels fall back to a clean left label column immediately beside the source lanes; no long leader is used.
- Mechanism-input rows now sit below feedback/forward-mechanism rows in the lower band, so A5 output flows stay above the mechanism horizontals.
- Internal activity-to-activity fan-out labels now sit at the fork where the output splits into its targets.

### Fixed

- Control/mechanism buses now start at the trunk and run outward to each branch; join buses run inward to the merge. Dash motion therefore follows source → target instead of running backward on a bus.
- Control/mechanism buses now extend to the trunk source even when the trunk is to the right of every branch lane; this removes the visible gaps on `AI 工具使用规定`, `研发工具链`, and `统计分析工具`.
- Internal labels such as 指标清单与埋点方案 / 试点运行数据 / 团队推进记录 are now adjacent to their source or flow instead of being displaced by fallback placement.

## [0.2.1] - 2026-12-14

### Changed

- Control and mechanism trunk sources are now spread across the top/bottom bands near their target regions instead of being packed into one narrow left lane block. Rows, source order, labels, and leaders stay consistent; the reserved label column keeps text off the routing.
- The visual editor groups flows by source port, with collapsible groups, counts, search, expand/collapse all, and selection that highlights the matching trunk/bus/branch in the preview.
- The editor model panel now shows the full FIPS 183 status rail, definitions, current revision, last record, and history, and can advance status with the same audited rules as `idef0 status` (by/note/date, one legal step, history + hash).
- Added `editor/start.cmd` (Windows double-click) and `editor/start.sh` for starting the local editor. A `file://` standalone HTML editor is discussed in `editor/README.md` but remains a separate, unimplemented mode.

### Added

- Spread-source geometry regression test and editor status-transition smoke coverage.

## [0.2.0] - 2026-12-14

### Added

- **Lane-and-row decomposition layout (R-001, R-002, R-004, R-005, R-008, R-011).** Control and mechanism bundles now get dedicated top/bottom bands, one horizontal row and trunk lane per bundle, and labels in a reserved left column with faint leaders. Channels and labels are ordered by the target activity's x position; labels show a compact target hint (`→ A2/A3`). Rows are at least one text line apart, overlapping verticals get distinct x lanes, and labels are never crossed by a foreign route. High-density sheets grow the canvas instead of stacking labels.
- **Activity focus (R-012).** Clicking an activity keeps the box, its ICOM flows, and their labels at full weight while unrelated activities/flows/labels recede; sibling branches stay dim. Mutually exclusive with flow-label focus; click again, background, close, or `Escape` clears; print restores everything.
- **Status lifecycle (R-013).** New `idef0 status` command, `meta.revision`, and optional `meta.statusHistory` with date/owner/reason/model hash. The reader's four FIPS 183 status chips open a read-only definition/history/next-step panel; the reader never advances status. The header strip shows current status and last approval.
- **Density budget and modeling audits (R-003, R-006, R-007).** `model/diagram-density` warns above 36 flows / 30 boundary flows; `model/mechanism-role-audit` flags mechanisms that read like feedback; reused output labels gain source/target annotations.
- **Visual editor MVP (R-014).** A separate `editor/` directory with a local dependency-free server and three-pane UI: hierarchy tree, live rendered preview, and forms for model/activity/port/flow editing. Preview, save, and build all reuse the existing validate → layout → render → build chain. No drag/resize/free routing.
- **Tooling and tests.** `scripts/screenshot.mjs` for CDP screenshots; status CLI tests; editor HTTP smoke test; browser tests for activity focus, status panel, print restore, and geometry audits for label crossings and merged lanes.

### Changed

- The context diagram A-0 keeps its classic layout; decomposition diagrams use the new router. Sheet dimensions grow and the fit-to-window scale drops (order-fulfillment A0 ≈0.80 → ≈0.71 at 1440×900; ≈0.92 at 1920×1080).
- Order-fulfillment and paper-structure examples build with the new layout and pass the geometry invariants.
- `meta.status` is normalized to the four official values; `REVIEW`/`FINAL` remain aliases, unknown values warn and fall back to `DRAFT`.
- `SKILL.md`, model reference, READMEs, and roadmap document the new behavior and tradeoffs.

### Fixed

- Control/mechanism labels no longer overlap each other or get crossed by other trunks in high-density diagrams.
- Different vertical flows no longer share one x line when their y ranges overlap.
- The bottom information strip keeps a dynamic gap below the lowest mechanism row.

## [0.1.1] - 2026-12-11

### Changed

- Slimmed the standalone Skill zip to the files an agent actually needs: `SKILL.md`, the CLI/renderer, schema, templates, references, examples, license, package metadata, and the manifest.
- Removed README files, screenshots (`docs/`), demos, and tests from the Skill artifact. They remain in the repository.
- Documented the artifact layout and the rule that the zip contains one `idef0-analysis/` skill folder rather than a flat `SKILL.md`.

## [0.1.0] - 2026-12-11

Initial public release.

### Added

- IDEF0 context diagram, decompositions, and standard node numbering (`A-0`, `A0`, `A1`, `A11`).
- ICOM validation, boundary continuity checks, and actionable diagnostics.
- Deterministic layout with diagonal cascades, shared trunks, branches, joins, and feedback routing.
- Single self-contained HTML with hash routes (`#/A-0`, `#/A0`, `#/A2`) and an optional `--split` mode.
- Reader interactions: activity inspector, branch-level flow motion, flow-label focus, hierarchy drawer, breadcrumb, pan/zoom, theme toggle, print, and reduced-motion support.
- JSON Schema, starter template, order-fulfillment example, and paper-structure example.
- Agent Skill instructions for natural-language model authoring.
- Node test suite and headless browser smoke test.
- English and Simplified Chinese README files.
- MIT license and community documentation.
- Standalone Agent Skill zip with a SHA-256 checksum, built by a tag-driven GitHub Release workflow.

[Unreleased]: https://github.com/perry-ai/idef0-analysis/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.3.0
[0.2.3]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.3
[0.2.2]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.2
[0.2.1]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.1
[0.2.0]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.0
[0.1.1]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.1.1
[0.1.0]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.1.0
