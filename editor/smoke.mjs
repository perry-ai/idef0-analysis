#!/usr/bin/env node
// HTTP end-to-end smoke test for the local IDEF0 editor.
//
// Usage: node editor/smoke.mjs
//
// Starts editor/server.mjs against a temporary copy of the starter template,
// then checks: preview A-0/A0, add activity, add port + flow, save, build, and
// validates the saved JSON with the same module the CLI uses.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateFile } from '../lib/build.mjs';
import { starterTemplate } from '../lib/template.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, 'server.mjs');
const PORT = 4600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function get(pathname) {
  const response = await fetch(`${BASE}${pathname}`);
  return { status: response.status, body: await response.json() };
}

async function post(pathname, body) {
  const response = await fetch(`${BASE}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-editor-'));
const modelPath = path.join(workspace, 'editor-model.json');
fs.writeFileSync(modelPath, `${JSON.stringify(starterTemplate(), null, 2)}\n`);

const child = spawn(process.execPath, [SERVER, '--model', modelPath, '--port', String(PORT)], {
  cwd: path.resolve(HERE, '..'),
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
child.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

try {
  let state = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const result = await get('/api/state');
      if (result.body.ok) { state = result.body; break; }
    } catch {}
    await sleep(100);
  }
  assert(state, `editor server did not start\n${serverLog}`);
  assert(state.model.meta.title, 'state should include the model');
  assert(state.statusValues.includes('PUBLICATION'), 'state should expose the four statuses');
  console.log('✓ state');

  const contextPreview = await post('/api/preview', { model: state.model, node: 'A-0' });
  assert(contextPreview.body.ok, JSON.stringify(contextPreview.body.diagnostics));
  assert(contextPreview.body.svg.includes('<svg'), 'A-0 preview should return SVG');
  assert(contextPreview.body.node === 'A-0', 'A-0 preview node');
  console.log('✓ A-0 preview');

  const a0Preview = await post('/api/preview', { model: state.model, node: 'A0' });
  assert(a0Preview.body.ok, JSON.stringify(a0Preview.body.diagnostics));
  assert(a0Preview.body.node === 'A0', 'A0 preview node');
  assert(a0Preview.body.svg.includes('受理请求'), 'A0 preview should contain an activity label');
  const activityCountBefore = a0Preview.body.stats.activities;
  console.log('✓ A0 preview');

  const model = state.model;
  const decomp = model.context.decomposition;
  decomp.activities.push({
    id: 'smoke-new',
    label: '冒烟活动',
    note: 'editor smoke test',
    inputs: [],
    controls: [],
    outputs: [{ id: 'out1', label: '冒烟输出' }],
    mechanisms: [],
  });
  decomp.flows = decomp.flows || [];
  decomp.flows.push({ from: 'smoke-new.out1', to: 'process.rules' });
  const editedPreview = await post('/api/preview', { model, node: 'A0' });
  assert(editedPreview.body.ok, JSON.stringify(editedPreview.body.diagnostics));
  assert(editedPreview.body.svg.includes('冒烟活动'), 'edited preview should include the new activity');
  assert(editedPreview.body.stats.activities === activityCountBefore + 1, 'activity count should grow');
  console.log('✓ add activity + flow preview');

  const saved = await post('/api/save', { model });
  assert(saved.body.ok, JSON.stringify(saved.body.diagnostics));
  const checked = validateFile(modelPath, { strict: false });
  assert(checked.ok, JSON.stringify(checked.diagnostics));
  assert(checked.summary.counts.activities === activityCountBefore + 1, 'saved model should keep the new activity');
  console.log('✓ save + validate');

  const built = await post('/api/build', { model });
  assert(built.body.ok, JSON.stringify(built.body));
  assert(fs.existsSync(built.body.entry), `build entry missing: ${built.body.entry}`);
  const html = fs.readFileSync(built.body.entry, 'utf8');
  assert(html.includes('冒烟活动'), 'built HTML should include the new activity');
  assert(html.includes('data-idef0-bundle="1"'), 'build should be the single-file bundle');
  console.log('✓ build');

  const skipped = await post('/api/status', {
    model,
    to: 'PUBLICATION',
    by: '发布人',
    note: '跳过评审',
    date: '2026-12-14',
  });
  assert(skipped.status === 422, 'skipped status steps must be rejected');
  assert(!skipped.body.ok, 'skipped status steps should return ok:false');

  const advanced = await post('/api/status', {
    model,
    to: 'RECOMMENDED',
    by: '评审人',
    note: '冒烟评审通过',
    date: '2026-12-14',
  });
  assert(advanced.status === 200, JSON.stringify(advanced.body));
  assert(advanced.body.status === 'RECOMMENDED', 'status should advance to RECOMMENDED');
  assert(advanced.body.history.length === 1, 'status history should contain one transition');
  const savedAfterStatus = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
  assert(savedAfterStatus.meta.status === 'RECOMMENDED', 'status should be written to the model file');
  assert(savedAfterStatus.meta.revision === 2, 'revision should increment');
  console.log('✓ status advance');

  console.log(`editor smoke passed: ${modelPath}`);
} finally {
  child.kill();
  try { fs.rmSync(workspace, { recursive: true, force: true }); } catch {}
}
