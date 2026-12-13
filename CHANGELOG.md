# Changelog

All notable changes to IDEF0 Analysis are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.2] - 2026-12-14

### Changed

- Control/mechanism root labels now sit immediately beside their own trunk at the top/bottom frame (with the target hint), instead of in a far-left column with long dashed leaders. The dashed leaders are removed, which also removes the ambiguous leader/channel crossings.
- Boundary-input labels are anchored at the frame root on their trunk; short forward-local labels sit beside the source port/stub instead of far along an unrelated run.
- Source label lanes allocate space from the label width, so neighbouring source labels cannot overlap or drift into another trunk.

### Fixed

- Inline target hints rendered on top of the label text when the label used a start anchor; they now follow the text in reading order.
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

[Unreleased]: https://github.com/perry-ai/idef0-analysis/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.2
[0.2.1]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.1
[0.2.0]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.2.0
[0.1.1]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.1.1
[0.1.0]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.1.0
