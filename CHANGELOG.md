# Changelog

All notable changes to IDEF0 Analysis are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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

[Unreleased]: https://github.com/perry-ai/idef0-analysis/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/perry-ai/idef0-analysis/releases/tag/v0.1.0
