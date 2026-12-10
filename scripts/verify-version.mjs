#!/usr/bin/env node
// Verify that the package version, SKILL.md version, changelog entry, and
// release tag agree. Run this before packing or publishing a release.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const tag = process.argv[2] || process.env.GITHUB_REF_NAME || '';
const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');

function fail(message) {
  console.error(`version check failed: ${message}`);
  process.exitCode = 1;
}

if (!tag) {
  fail('provide a tag, e.g. `npm run verify:version -- v0.1.0`, or set GITHUB_REF_NAME');
} else if (tag !== `v${pkg.version}`) {
  fail(`tag ${tag} does not match package.json version ${pkg.version} (expected v${pkg.version})`);
}

const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/u);
if (!frontmatter) {
  fail('SKILL.md has no YAML frontmatter');
} else {
  const name = frontmatter[1].match(/^name:\s*(\S+)\s*$/mu)?.[1];
  const version = frontmatter[1].match(/^\s+version:\s*"([^"]+)"\s*$/mu)?.[1];
  if (name !== pkg.name) fail(`SKILL.md name is ${JSON.stringify(name)}, package name is ${pkg.name}`);
  if (version !== pkg.version) {
    fail(`SKILL.md metadata.version is ${JSON.stringify(version)}, package version is ${pkg.version}`);
  }
}

if (!changelog.includes(`## [${pkg.version}]`)) {
  fail(`CHANGELOG.md has no "## [${pkg.version}]" section`);
}

if (!process.exitCode) {
  console.log(`version ok: ${pkg.name}@${pkg.version} (tag ${tag})`);
}
