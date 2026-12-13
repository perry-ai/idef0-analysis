import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { starterTemplate } from '../lib/template.mjs';
import { validateFile } from '../lib/build.mjs';

const bin = fileURLToPath(new URL('../bin/idef0.mjs', import.meta.url));
const workspace = fileURLToPath(new URL('..', import.meta.url));

function runStatus(file, args = []) {
  const result = spawnSync(process.execPath, [bin, 'status', file, ...args, '--json'], {
    cwd: workspace,
    encoding: 'utf8',
  });
  let receipt = null;
  try {
    receipt = JSON.parse(result.stdout);
  } catch {}
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, receipt };
}

function modelFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-status-'));
  const file = path.join(dir, 'model.json');
  const model = starterTemplate();
  model.meta.status = 'WORKING';
  delete model.meta.statusHistory;
  fs.writeFileSync(file, `${JSON.stringify(model, null, 2)}\n`);
  return file;
}

test('status shows the current lifecycle and next step', () => {
  const file = modelFile();
  const { status, receipt } = runStatus(file);
  assert.equal(status, 0);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.status, 'WORKING');
  assert.equal(receipt.revision, 1);
  assert.equal(receipt.changed, false);
  assert.match(receipt.next, /DRAFT/u);
});

test('status advances one legal step and appends audited history', () => {
  const file = modelFile();
  const advanced = runStatus(file, ['--set', 'draft', '--by', '作者', '--note', '提交评审', '--date', '2026-12-14']);
  assert.equal(advanced.status, 0, advanced.stderr);
  assert.equal(advanced.receipt.ok, true);
  assert.equal(advanced.receipt.status, 'DRAFT');
  assert.equal(advanced.receipt.revision, 2);
  assert.equal(advanced.receipt.history.length, 1);
  assert.equal(advanced.receipt.history[0].by, '作者');

  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.meta.status, 'DRAFT');
  assert.equal(saved.meta.revision, 2);
  assert.equal(saved.meta.statusHistory.length, 1);
  assert.equal(saved.meta.statusHistory[0].from, 'WORKING');
  assert.equal(saved.meta.statusHistory[0].to, 'DRAFT');
  assert.match(saved.meta.statusHistory[0].modelHash, /^[a-f0-9]{64}$/u);
});

test('status rejects skipped steps, missing audit fields, and bad dates', () => {
  const file = modelFile();
  const skipped = runStatus(file, ['--set', 'publication', '--by', '发布人', '--note', '直接发布']);
  assert.equal(skipped.status, 1);
  assert.equal(skipped.receipt.ok, false);
  assert.match(skipped.receipt.error, /非法状态跳级/u);

  const missing = runStatus(file, ['--set', 'draft', '--by', '作者']);
  assert.equal(missing.status, 1);
  assert.match(missing.receipt.error, /--note/u);

  const badDate = runStatus(file, ['--set', 'draft', '--by', '作者', '--note', '提交', '--date', '2026/12/14']);
  assert.equal(badDate.status, 1);
  assert.match(badDate.receipt.error, /YYYY-MM-DD/u);

  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.meta.status, 'WORKING', 'failed advances must not write the model');
});

test('publication can only roll back to a new working revision', () => {
  const file = modelFile();
  assert.equal(runStatus(file, ['--set', 'draft', '--by', '作者', '--note', '提交评审']).status, 0);
  assert.equal(runStatus(file, ['--set', 'recommended', '--by', '评审人', '--note', '评审通过']).status, 0);
  assert.equal(runStatus(file, ['--set', 'publication', '--by', '发布人', '--note', '批准发布']).status, 0);

  const frozen = runStatus(file, ['--set', 'recommended', '--by', '发布人', '--note', '跳级']);
  assert.equal(frozen.status, 1);
  assert.match(frozen.receipt.error, /非法状态跳级/u);

  const rollback = runStatus(file, ['--set', 'working', '--by', '作者', '--note', '发布后发现需要修订']);
  assert.equal(rollback.status, 0, rollback.stderr);
  assert.equal(rollback.receipt.status, 'WORKING');
  assert.equal(rollback.receipt.revision, 5);
  assert.equal(rollback.receipt.history.length, 4);
});

test('editing a PUBLICATION model is reported as publication drift', () => {
  const file = modelFile();
  assert.equal(runStatus(file, ['--set', 'draft', '--by', '作者', '--note', '提交评审']).status, 0);
  assert.equal(runStatus(file, ['--set', 'recommended', '--by', '评审人', '--note', '评审通过']).status, 0);
  assert.equal(runStatus(file, ['--set', 'publication', '--by', '发布人', '--note', '批准发布']).status, 0);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.meta.title = '发布后又被改过的标题';
  fs.writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`);
  const receipt = validateFile(file, { strict: false });
  assert.equal(receipt.ok, true, 'drift is a warning, not a structural error');
  const warning = receipt.diagnostics.find((entry) => entry.code === 'model/publication-drift');
  assert.ok(warning, 'publication drift should be reported');
  assert.match(warning.fix, /status/u);
});
