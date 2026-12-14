# Releasing IDEF0 Analysis

## Release contract

A release is defined by a Git tag named `vMAJOR.MINOR.PATCH`, for example `v0.1.0`.

Pushing the tag triggers [`Release`](.github/workflows/release.yml), which:

1. verifies that the tag, `package.json.version`, `SKILL.md` `metadata.version`, and `CHANGELOG.md` agree;
2. runs the unit tests and validates both examples;
3. builds the standalone Skill package and the single-file editor;
4. verifies their SHA-256 checksums;
5. creates a GitHub Release and attaches both artifacts and their checksums.

The tag is the release timestamp. Do not publish from a branch, and do not create a release without a tag.

## Versioning

Use [Semantic Versioning](https://semver.org/):

- **MAJOR** — a breaking change to the CLI, JSON model, generated HTML contract, or Skill installation layout.
- **MINOR** — a backward-compatible feature, layout mode, interaction, or model capability.
- **PATCH** — a backward-compatible fix, documentation correction, or packaging fix.

Before 1.0.0 the project may still make breaking changes in a minor release, but the changelog must call them out explicitly.

Keep these in sync before tagging:

- `package.json` `version`;
- `SKILL.md` `metadata.version`;
- `CHANGELOG.md` section `## [x.y.z]` (with a date);
- the tag `vx.y.z`.

`scripts/verify-version.mjs` fails the release if any of them disagree.

## Skill package

The Skill release assets are:

```text
idef0-analysis-skill-<version>.zip
idef0-analysis-skill-<version>.zip.sha256
```

The zip has one top-level directory:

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

It deliberately excludes `README*`, `docs/` (screenshots and the repo quickstart), `demo/`, `test/`, `.github/`, and `dist/`. An agent or skill installer can unpack the zip into a skills directory and load `idef0-analysis/SKILL.md` directly; the CLI runs from the same root:

```bash
node idef0-analysis/bin/idef0.mjs validate idef0-analysis/examples/order-fulfillment.idef0.json
```

The archive is intentionally a **skill folder**, not a flat `SKILL.md` at the zip root: unzip it into the directory that contains your skills, and the resulting `idef0-analysis/` folder is the unit a loader should register.

Build the package locally with:

```bash
npm run pack:skill
# or: node scripts/pack-skill.mjs
```

The default output is `dist/`, which is gitignored.

## Single-file editor artifact

The release also ships a browser-only editor:

```text
idef0-editor-<version>.html
idef0-editor-<version>.html.sha256
```

It is generated from the same modular sources used by the local Node editor:
`editor/public/index.html`, `editor/public/app.js`, `editor/core.mjs`,
`editor/standalone.mjs`, and the rendering modules under `lib/`. The build
inlines the browser API bridge, preview CSS, validation, layout, SVG rendering,
and the reader bundle builder so the HTML works from `file://` with no server.

Build it locally with:

```bash
npm run build:editor
# or: node scripts/build-editor.mjs
```

The default output is `dist/`, which is gitignored. Do not commit the generated
HTML. CI uploads the current commit's editor as a workflow artifact, and the
release workflow attaches the versioned HTML and checksum to the GitHub
Release.

In single-file mode, **保存 JSON** and **构建 HTML** download files instead of
writing them back; status advancement also downloads the updated JSON. Opening
the saved HTML through `file://` remains the supported distribution path.

## npm packaging

npm publishing is intentionally disabled for now. `package.json` is marked `"private": true`, so an accidental `npm publish` cannot ship the package. The CLI is still usable directly from the checkout, and the Skill zip is the supported distribution artifact.

If npm publishing is enabled later, remove `"private": true`, add an `NPM_TOKEN` secret, and add a publish step to the release workflow after the tests and Skill package checks.

## Release checklist

```bash
# 1. choose the version and update package.json, SKILL.md, CHANGELOG.md
# 2. run the same checks the workflow will run
npm run verify:version -- v0.1.1
npm test
npm run validate:examples
npm run pack:skill
npm run build:editor

# 3. commit the release metadata
git add package.json SKILL.md CHANGELOG.md
git commit -m "release: v0.1.1"

# 4. tag and push the tag; the tag is the release trigger
git tag -a v0.1.1 -m "IDEF0 Analysis v0.1.1"
git push origin main
git push origin v0.1.1
```

Do not move or reuse a published tag. If a release is broken, publish a new patch version; GitHub releases should not be force-overwritten.

## Verification after release

- Open the GitHub Release and confirm both artifact families are attached.
- Download the zip, verify `sha256sum -c idef0-analysis-skill-<version>.zip.sha256`, unzip, and run `bin/idef0.mjs --version` and one example validation.
- Download `idef0-editor-<version>.html`, verify its `.sha256`, open it through `file://`, and confirm the preview, JSON download, and HTML download work.
- Confirm the GitHub Actions `Release` run is green.

## First release

`v0.1.0` is the initial release. npm publishing is intentionally out of scope; the GitHub Release zip is the distribution artifact.
