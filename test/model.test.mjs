import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { diagramDensity, prepareModel } from '../lib/model.mjs';
import { starterTemplate } from '../lib/template.mjs';

const root = new URL('..', import.meta.url);

function readExample(name) {
  return JSON.parse(fs.readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8'));
}

test('starter template is a valid two-level model', () => {
  const prepared = prepareModel(starterTemplate());
  assert.equal(prepared.ok, true, JSON.stringify(prepared.diagnostics, null, 2));
  assert.deepEqual(prepared.diagnostics, []);
  assert.deepEqual(prepared.model.pages.map((page) => page.node), ['A-0', 'A0', 'A1']);
  assert.deepEqual(prepared.model.pages[1].activities.map((activity) => activity.number), ['A1', 'A2', 'A3']);
  assert.deepEqual(prepared.model.pages[2].activities.map((activity) => activity.number), ['A11', 'A12', 'A13']);
});

test('order fulfillment example validates without diagnostics', () => {
  const prepared = prepareModel(readExample('order-fulfillment.idef0.json'));
  assert.equal(prepared.ok, true, JSON.stringify(prepared.diagnostics, null, 2));
  assert.deepEqual(prepared.diagnostics, []);
  assert.deepEqual(prepared.model.pages.map((page) => page.node), ['A-0', 'A0', 'A2', 'A3', 'A4']);
  assert.equal(prepared.model.pages.length, 5);
  assert.equal(prepared.model.activities.length - 1, 16);
  assert.equal(prepared.model.pages[1].activities.length, 6);
});

test('unknown flow endpoint is rejected with a fix', () => {
  const model = starterTemplate();
  model.context.decomposition.flows.push({ from: 'intake.missing', to: 'process.accepted' });
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, false);
  const error = prepared.diagnostics.find((entry) => entry.code === 'model/flow-port-unknown');
  assert.ok(error);
  assert.match(error.fix, /端口 id/u);
});

test('flow direction is enforced', () => {
  const model = starterTemplate();
  model.context.decomposition.flows.push({ from: 'process.accepted', to: 'intake.request' });
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, false);
  assert.ok(prepared.diagnostics.some((entry) => entry.code === 'model/flow-source-kind'));
});

test('boundary arrows keep their ICOM role', () => {
  const model = starterTemplate();
  model.context.decomposition.flows.push({ from: '.rules', to: 'process.system' });
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, false);
  const error = prepared.diagnostics.find((entry) => entry.code === 'model/boundary-role-change');
  assert.ok(error);
  assert.match(error.message, /控制.*机制/u);
});

test('duplicate port ids are rejected across ICOM kinds', () => {
  const model = starterTemplate();
  model.context.decomposition.activities[0].outputs[0].id = 'rules';
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, false);
  assert.ok(prepared.diagnostics.some((entry) => entry.code === 'model/port-duplicate'));
});

test('parent ICOM arrows that are not carried down produce warnings', () => {
  const model = starterTemplate();
  model.context.decomposition.flows = model.context.decomposition.flows.filter((flow) => flow.from !== '.rules');
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, true);
  const warning = prepared.diagnostics.find((entry) => entry.code === 'model/boundary-unused');
  assert.ok(warning);
  assert.equal(warning.severity, 'warning');
});

test('empty decomposition is an error', () => {
  const model = starterTemplate();
  model.context.decomposition.activities[0].decomposition = { activities: [] };
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, false);
  assert.ok(prepared.diagnostics.some((entry) => entry.code === 'model/decomposition-empty'));
});

test('authored activity ids keep their spelling', () => {
  const model = starterTemplate();
  model.context.decomposition.activities[0].id = 'ReceiveOrder';
  model.context.decomposition.flows = model.context.decomposition.flows.map((flow) => ({
    ...flow,
    from: flow.from.replace('intake.', 'ReceiveOrder.'),
    to: flow.to.replace('intake.', 'ReceiveOrder.'),
  }));
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, true, JSON.stringify(prepared.diagnostics, null, 2));
  assert.equal(prepared.model.pages[1].activities[0].id, 'ReceiveOrder');
});

test('activity ids may not contain a dot', () => {
  const model = starterTemplate();
  model.context.decomposition.activities[0].id = 'receive.order';
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, false);
  assert.ok(prepared.diagnostics.some((entry) => entry.code === 'model/activity-id-dot'));
});

test('page files follow the IDEF0 node numbering', () => {
  const prepared = prepareModel(readExample('order-fulfillment.idef0.json'));
  const files = prepared.model.pages.map((page) => page.page);
  assert.deepEqual(files, ['index.html', 'A0.html', 'A2.html', 'A3.html', 'A4.html']);
  const page = prepared.model.pages.find((entry) => entry.node === 'A2');
  assert.equal(page.page, 'A2.html');
  assert.deepEqual(page.crumbs.map((crumb) => crumb.node), ['A-0', 'A0', 'A2']);
  assert.match(root.pathname, /idef0-analysis/u);
});

test('mechanism ports that read like feedback are flagged', () => {
  const model = starterTemplate();
  model.context.decomposition.activities[0].mechanisms.push({ id: 'feedback', label: '修订建议' });
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, true);
  const warning = prepared.diagnostics.find((entry) => entry.code === 'model/mechanism-role-audit');
  assert.ok(warning);
  assert.equal(warning.severity, 'warning');
  assert.match(warning.fix, /机制/u);
});

test('high-density sheets get a flow-budget warning', () => {
  const model = starterTemplate();
  const flows = model.context.decomposition.flows;
  const base = flows.slice(0, 12);
  for (let round = 0; round < 4; round += 1) flows.push(...base);
  const prepared = prepareModel(model);
  const warning = prepared.diagnostics.find((entry) => entry.code === 'model/diagram-density');
  assert.ok(warning);
  assert.match(warning.message, /超过高密度预算/u);
  assert.match(warning.fix, /A3/u);
  assert.equal(diagramDensity(prepared.model.pages[1]).level, 'high');
});

test('status history follows the FIPS 183 lifecycle', () => {
  const model = starterTemplate();
  model.meta.status = 'DRAFT';
  model.meta.statusHistory = [{
    from: 'WORKING', to: 'DRAFT', at: '2026-12-14', by: '作者', note: '提交评审',
  }];
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, true, JSON.stringify(prepared.diagnostics, null, 2));
  assert.equal(prepared.model.meta.status, 'DRAFT');
  assert.equal(prepared.model.meta.statusHistory.length, 1);
  assert.equal(prepared.model.meta.revision, 1);

  const skipped = starterTemplate();
  skipped.meta.status = 'PUBLICATION';
  skipped.meta.statusHistory = [{
    from: 'WORKING', to: 'PUBLICATION', at: '2026-12-14', by: '发布人', note: '直接发布',
  }];
  const bad = prepareModel(skipped);
  assert.equal(bad.ok, false);
  assert.ok(bad.diagnostics.some((entry) => entry.code === 'model/status-transition'));

  const incomplete = starterTemplate();
  incomplete.meta.status = 'DRAFT';
  incomplete.meta.statusHistory = [{ from: 'WORKING', to: 'DRAFT', at: '2026-12-14' }];
  const missing = prepareModel(incomplete);
  assert.equal(missing.ok, false);
  assert.ok(missing.diagnostics.some((entry) => entry.code === 'model/status-history-fields'));
});

test('status aliases and unknown values stay readable', () => {
  const alias = starterTemplate();
  alias.meta.status = 'FINAL';
  const prepared = prepareModel(alias);
  assert.equal(prepared.model.meta.status, 'PUBLICATION');

  const unknown = starterTemplate();
  unknown.meta.status = 'BLOCKED';
  const fallback = prepareModel(unknown);
  assert.equal(fallback.ok, true);
  assert.equal(fallback.model.meta.status, 'DRAFT');
  assert.ok(fallback.diagnostics.some((entry) => entry.code === 'model/status-unknown'));
});
