import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildModel, validateFile } from '../lib/build.mjs';
import { renderBundle } from '../lib/bundle.mjs';
import { prepareModel } from '../lib/model.mjs';
import { starterTemplate } from '../lib/template.mjs';

const examplePath = fileURLToPath(new URL('../examples/order-fulfillment.idef0.json', import.meta.url));

function tempDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `idef0-${name}-`));
}

function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function bundleData(html) {
  const match = html.match(/<script type="application\/json" id="idef0-bundle-data">([\s\S]*?)<\/script>/u);
  assert.ok(match, 'bundle data is missing');
  return JSON.parse(match[1]);
}

test('build writes one single-file bundle and a manifest', () => {
  const out = tempDir('bundle');
  const receipt = buildModel(examplePath, out);
  assert.equal(receipt.ok, true, JSON.stringify(receipt.diagnostics, null, 2));
  assert.equal(receipt.mode, 'bundle');
  assert.equal(receipt.pages.length, 5);
  assert.equal(receipt.counts.pages, 5);
  assert.equal(receipt.counts.activities, 16);
  assert.equal(receipt.entry, path.join(out, 'index.html'));
  assert.equal(receipt.index, path.join(out, 'index.html'));
  assert.deepEqual(fs.readdirSync(out).sort(), ['idef0-manifest.json', 'index.html']);
  for (const page of receipt.pages) {
    assert.equal(page.file, 'index.html');
    assert.match(page.route, /^#\/A/u);
    assert.ok(page.bytes > 80000);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'idef0-manifest.json'), 'utf8'));
  assert.equal(manifest.schema, 'idef0-build/1');
  assert.equal(manifest.mode, 'bundle');
  assert.equal(manifest.entry, 'index.html');
  assert.deepEqual(manifest.pages.map((page) => page.node), ['A-0', 'A0', 'A2', 'A3', 'A4']);
  assert.deepEqual(manifest.pages.map((page) => page.route), ['#/A-0', '#/A0', '#/A2', '#/A3', '#/A4']);
  assert.deepEqual(manifest.counts, {
    pages: 5,
    activities: 16,
    diagrams: 4,
    ports: { input: 24, control: 24, output: 24, mechanism: 24 },
    flows: { boundary: 69, internal: 14 },
  });
});

test('the bundle embeds every level and every drill-down route', () => {
  const out = tempDir('bundle-html');
  buildModel(examplePath, out);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.equal((html.match(/<template data-node=/gu) || []).length, 5);
  assert.equal((html.match(/<svg /gu) || []).length, 5);
  assert.match(html, /id="idef0-bundle-data"/u);
  assert.match(html, /data-page="#\/A2"/u);
  assert.match(html, /class="info-block top-info"/u);
  assert.match(html, /data-tone="0"/u);
  assert.match(html, /@keyframes idef0-flow/u);
  assert.match(html, /data-flow-from=/u);
  assert.match(html, /data-segment-role="branch"/u);
  assert.match(html, /data-segment-role="bus"/u);
  assert.match(html, /data-flow-mode="fanout"/u);
  assert.match(html, /data-segment-targets="allocate"/u);
  assert.match(html, /data-segment-sources="exception"/u);
  assert.match(html, /data-segment-role="shared"/u);
  assert.match(html, /class="flow-label-group"/u);
  assert.match(html, /data-flow-label="合规与风控规则"/u);
  assert.doesNotMatch(html, />undefined</u);
  assert.doesNotMatch(html, />NaN</u);
  assert.doesNotMatch(html, /\[object Object\]/u);

  const data = bundleData(html);
  assert.deepEqual(Object.keys(data.pages).sort(), ['A-0', 'A0', 'A2', 'A3', 'A4']);
  assert.equal(data.tree.length, 5);
  assert.equal(data.pages['A0'].activities.length, 6);
  assert.equal(data.pages['A0'].activities[1].page, '#/A2');
  assert.equal(data.pages['A0'].activities[4].page, null);
  assert.equal(data.pages['A0'].parent.file, '#/A-0');
  assert.equal(data.pages['A-0'].activities[0].page, '#/A0');
  assert.equal(data.pages['A-0'].parent, null);
  assert.equal(data.pages['A2'].node, 'A2');
});

test('every in-page link names a real embedded level', () => {
  const out = tempDir('bundle-links');
  buildModel(examplePath, out);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const data = bundleData(html);
  const nodes = new Set(Object.keys(data.pages));
  const hrefs = [...html.matchAll(/href="#\/([^"]+)"/gu)].map((match) => decodeURIComponent(match[1]));
  for (const node of hrefs) assert.ok(nodes.has(node), `missing route #/${node}`);
  const targets = [...html.matchAll(/data-page="#\/([^"]+)"/gu)].map((match) => decodeURIComponent(match[1]));
  for (const node of targets) assert.ok(nodes.has(node), `missing drill-down #/${node}`);
  for (const template of html.matchAll(/<template data-node="([^"]+)"/gu)) {
    assert.ok(nodes.has(template[1]), `orphan template ${template[1]}`);
  }
});

test('build is deterministic', () => {
  const first = tempDir('det-a');
  const second = tempDir('det-b');
  buildModel(examplePath, first);
  buildModel(examplePath, second);
  for (const file of ['index.html', 'idef0-manifest.json']) {
    assert.equal(sha256File(path.join(first, file)), sha256File(path.join(second, file)), file);
  }
});

test('split mode still writes one HTML per level', () => {
  const out = tempDir('split');
  const receipt = buildModel(examplePath, out, { mode: 'split' });
  assert.equal(receipt.ok, true, JSON.stringify(receipt.diagnostics, null, 2));
  assert.equal(receipt.mode, 'split');
  assert.equal(receipt.pages.length, 5);
  assert.deepEqual(receipt.pages.map((page) => page.file), ['index.html', 'A0.html', 'A2.html', 'A3.html', 'A4.html']);
  for (const page of receipt.pages) {
    assert.ok(fs.existsSync(path.join(out, page.file)), `${page.file} missing`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'idef0-manifest.json'), 'utf8'));
  assert.equal(manifest.mode, 'split');
  const files = new Set(receipt.pages.map((page) => page.file));
  for (const page of receipt.pages) {
    const html = fs.readFileSync(path.join(out, page.file), 'utf8');
    const hrefs = [...html.matchAll(/href="([^"]+\.html)"/gu)].map((match) => match[1]);
    for (const href of hrefs) assert.ok(files.has(href), `${page.file} links to missing ${href}`);
    const targets = [...html.matchAll(/data-page="([^"]+\.html)"/gu)].map((match) => match[1]);
    for (const target of targets) assert.ok(files.has(target), `${page.file} drill-down to missing ${target}`);
  }
  assert.match(fs.readFileSync(path.join(out, 'A0.html'), 'utf8'), /id="idef0-page-data"/u);
});

test('the starter template renders a merge as one boundary arrow', () => {
  const model = prepareModel(starterTemplate()).model;
  const html = renderBundle(model);
  assert.match(html, /data-flow-mode="join"/u);
  assert.match(html, /data-segment-role="bus"/u);
  assert.match(html, /data-segment-sources="validate/u);
});

test('validate reports summary counts and rejects broken JSON', () => {
  const receipt = validateFile(examplePath);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.counts.errors, 0);
  assert.equal(receipt.counts.warnings, 0);
  assert.equal(receipt.summary.pages.length, 5);
  assert.equal(receipt.summary.counts.flows.internal, 14);
  assert.match(receipt.sha256, /^[a-f0-9]{64}$/u);

  const dir = tempDir('invalid');
  const file = path.join(dir, 'broken.json');
  fs.writeFileSync(file, '{ "schema_version": 1, ');
  const broken = validateFile(file);
  assert.equal(broken.ok, false);
  assert.equal(broken.diagnostics[0].code, 'input/json');
});

test('strict mode turns warnings into a failed build', () => {
  const dir = tempDir('strict');
  const model = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  model.context.decomposition.flows = model.context.decomposition.flows.filter((flow) => flow.to !== 'ship.sla');
  const modelPath = path.join(dir, 'warn.idef0.json');
  fs.writeFileSync(modelPath, JSON.stringify(model, null, 2));
  const loose = buildModel(modelPath, path.join(dir, 'loose'));
  assert.equal(loose.ok, true, JSON.stringify(loose.diagnostics, null, 2));
  assert.ok(loose.counts.warnings > 0);
  const strict = buildModel(modelPath, path.join(dir, 'strict'), { strict: true });
  assert.equal(strict.ok, false);
});

test('build report never leaks absolute page links', () => {
  const out = tempDir('relative');
  const receipt = buildModel(examplePath, out);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /href="[A-Za-z]:\\\\/u);
  assert.equal(receipt.pages[0].parent, null);
  assert.equal(receipt.pages[1].parent, '#/A-0');
});
