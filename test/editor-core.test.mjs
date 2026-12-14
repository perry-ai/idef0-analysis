import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildEditorHtml,
  editorPreviewCss,
  previewEditorModel,
  transitionEditorStatus,
  validateEditorModel,
} from '../editor/core.mjs';
import { buildModel } from '../lib/build.mjs';
import { starterTemplate } from '../lib/template.mjs';

test('editor core previews the same levels as the server', () => {
  const model = starterTemplate();
  const context = previewEditorModel(model, 'A-0');
  assert.equal(context.ok, true);
  assert.equal(context.node, 'A-0');
  assert.match(context.svg, /<svg/u);

  const a0 = previewEditorModel(model, 'A0');
  assert.equal(a0.ok, true);
  assert.equal(a0.node, 'A0');
  assert.match(a0.svg, /受理请求/u);
  assert.equal(a0.stats.activities, 6);
});

test('editor preview CSS is sliced from the shared reader stylesheet', () => {
  const css = editorPreviewCss();
  assert.match(css, /\/\* ---------- svg: classic light IDEF0 sheet ---------- \*\//u);
  assert.match(css, /\.sheet/u);
});

test('editor core advances the audited status lifecycle without touching the input', () => {
  const model = starterTemplate();
  const result = transitionEditorStatus(model, {
    to: 'RECOMMENDED',
    by: '测试评审人',
    note: '冒烟评审通过',
    date: '2026-12-14',
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, 'RECOMMENDED');
  assert.equal(result.revision, 2);
  assert.equal(result.model.meta.status, 'RECOMMENDED');
  assert.equal(result.model.meta.statusHistory.length, 1);
  assert.match(result.model.meta.statusHistory[0].modelHash, /^[a-f0-9]{64}$/u);
  assert.equal(model.meta.status, 'DRAFT');

  const skipped = transitionEditorStatus(model, {
    to: 'PUBLICATION',
    by: '测试评审人',
    note: '跳级',
    date: '2026-12-14',
  });
  assert.equal(skipped.ok, false);
});

test('single-file editor build reuses the CLI bundle output', () => {
  const model = starterTemplate();
  const editorBuild = buildEditorHtml(model);
  assert.equal(editorBuild.ok, true);
  assert.match(editorBuild.html, /data-idef0-bundle="1"/u);
  assert.match(editorBuild.html, /受理请求/u);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-editor-core-'));
  try {
    const modelPath = path.join(directory, 'model.json');
    fs.writeFileSync(modelPath, `${JSON.stringify(model, null, 2)}\n`);
    const cliBuild = buildModel(modelPath, path.join(directory, 'out'), { strict: false });
    assert.equal(cliBuild.ok, true);
    assert.equal(
      editorBuild.html,
      fs.readFileSync(path.join(directory, 'out', 'index.html'), 'utf8'),
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('editor core reports invalid models and keeps the validation contract', () => {
  const broken = starterTemplate();
  broken.context.decomposition.flows.push({ from: '.missing', to: 'intake.request' });
  const checked = validateEditorModel(broken);
  assert.equal(checked.ok, false);
  assert.ok(checked.diagnostics.some((entry) => entry.severity === 'error'));
  const built = buildEditorHtml(broken);
  assert.equal(built.ok, false);
  assert.ok(built.diagnostics.some((entry) => entry.severity === 'error'));
});
