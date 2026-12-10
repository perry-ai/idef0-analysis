# Contributing to IDEF0 Analysis

Thanks for helping improve IDEF0 Analysis. This project is a small, dependency-free renderer and an agent Skill for IDEF0 function models. It is an independent project and does not require another diagram tool to build or run.

## Before you start

- Read [`README.md`](README.md) and [`SKILL.md`](SKILL.md) to understand the JSON-first workflow.
- For a bug, open an issue with the model file or a minimal reproduction, the command you ran, the expected result, and the actual result.
- For a security issue, follow [`SECURITY.md`](SECURITY.md) instead of opening a public issue.
- Do not include customer names, internal URLs, credentials, personal data, or confidential model content in issues, fixtures, screenshots, or pull requests.

## Project invariants

Please keep these properties unless the change explicitly discusses an alternative:

1. **JSON is the source of truth.** Do not ask authors to edit generated HTML.
2. **Deterministic output.** The same model and version must produce byte-identical HTML and manifests. No timestamps, absolute paths, random IDs, or environment-specific values.
3. **No runtime dependencies.** Node 18+ and the standard library only. The generated reader has no network requests or external assets.
4. **One self-contained HTML by default.** `--split` remains a compatibility mode, not the primary artifact.
5. **Validation before rendering.** Errors and warnings carry JSON paths and actionable hints.
6. **Accessibility and print.** Preserve keyboard access, reduced-motion behavior, and the A4/A3 print path.
7. **Bilingual documentation.** User-facing docs must stay in sync in `README.md` and `README.zh-CN.md`; detailed references live under `references/`.

## Local setup

Requirements: Node.js 18 or newer. No `npm install` is required for the core CLI.

```bash
node --version
npm test
node test/browser-smoke.mjs
```

The browser smoke test needs Chrome or Edge. It starts a local headless browser, drives the generated demo, and does not contact the network beyond `127.0.0.1`.

Useful commands:

```bash
node bin/idef0.mjs validate examples/order-fulfillment.idef0.json
node bin/idef0.mjs validate examples/paper-structure.idef0.json
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/order-fulfillment
node bin/idef0.mjs build examples/paper-structure.idef0.json --out demo/paper-structure
```

If you change layout, labels, generated CSS/JS, or the reader, rebuild both demos and refresh the preview images in `docs/`.

## What to include in a change

- **Model or schema change:** update `schema/`, `templates/`, normalizer/validator, and tests.
- **Layout or rendering change:** add a focused regression test; rebuild demos; check light/dark and print.
- **Reader interaction change:** extend `test/browser-smoke.mjs`.
- **CLI change:** update `--help`, README examples, and the package `bin` mapping if needed.
- **Documentation change:** update both README languages and any affected reference page.
- **Example data:** keep it fictional and generic. Never commit real customer or employer data.

## Tests and evidence

Minimum evidence for a pull request:

- `node --test test/` passes.
- `node test/browser-smoke.mjs` passes for reader/UI changes.
- `node bin/idef0.mjs validate` reports zero errors for the examples you touched.
- Generated demos are rebuilt when output changes.
- If a behavior is intentionally changed, the PR explains the old and new behavior.

For a layout change, include a before/after screenshot or a short description of the label/arrow movement. For a security fix, include a regression test when it is safe to do so.

## Style

- ES modules, two-space indentation, single quotes, semicolons.
- Keep functions deterministic and side-effect free unless they are explicitly filesystem/CLI code.
- Prefer small helpers over new dependencies.
- Use ASCII in code identifiers and file names; user-facing text may be Chinese or English.
- No secrets, tokens, private URLs, or personal data in code, fixtures, or docs.
- Generated HTML must escape model text. Do not introduce raw interpolation of user-provided labels.

## Commit and pull request

Small, focused commits are preferred. A conventional prefix such as `fix:`, `feat:`, `docs:`, or `test:` is welcome but not required.

A pull request should answer:

1. What problem does it solve?
2. What is the smallest reproduction or use case?
3. What tests or manual checks did you run?
4. Does it change generated output, and were demos rebuilt?
5. Does it change the public model format or CLI?

By contributing, you agree that your contribution is licensed under the project's MIT license and that you have the right to submit it.

## Releases

Releases are tag-driven. See [`RELEASING.md`](RELEASING.md) for semantic version rules and the exact checklist. Do not publish npm releases; `package.json` is intentionally private and the supported artifact is the GitHub Release Skill zip.

## Review and maintainership

The maintainer is [perry-ai](https://github.com/perry-ai). Reviews focus on correctness, determinism, accessibility, and keeping the project small. A change may be declined if it adds a runtime dependency, makes output non-deterministic, or turns the renderer into a general-purpose graph editor.

Be specific, assume good intent, and keep discussion about the work rather than the person. The [Code of Conduct](CODE_OF_CONDUCT.md) applies to all project spaces.
