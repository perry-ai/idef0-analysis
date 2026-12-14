#!/usr/bin/env node
// Browser end-to-end smoke test for the generated single-file editor.
//
// Usage: node test/editor-standalone-smoke.mjs
//
// Builds the release-style editor HTML into a temp directory, opens it via
// file://, verifies its in-page preview and that saving/building trigger real
// browser downloads. Requires a local Chrome or Edge.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const browserCandidates = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function findBrowser() {
  return browserCandidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') {
        this.errors.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'exception');
      }
      if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
        this.errors.push(message.params.entry.text);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
    }
    return result.result.value;
  }

  async waitFor(expression, timeout = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await this.evaluate(expression)) return true;
      } catch {}
      await sleep(60);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  }
}

async function waitForDownload(directory, filename, timeout = 10000) {
  const target = path.join(directory, filename);
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fs.existsSync(target) && fs.statSync(target).size > 0) return target;
    await sleep(80);
  }
  throw new Error(`Timed out waiting for download: ${filename}`);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-editor-standalone-'));
const outDir = path.join(work, 'dist');
const downloadDir = path.join(work, 'downloads');
fs.mkdirSync(downloadDir, { recursive: true });
let child = null;

try {
  const browser = findBrowser();
  assert(browser, 'No Chrome or Edge found');
  const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build-editor.mjs'), outDir], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert(built.status === 0, `build-editor failed:\n${built.stderr || built.stdout}`);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const entry = path.join(outDir, `idef0-editor-${pkg.version}.html`);
  assert(fs.existsSync(entry), 'standalone editor artifact was not written');

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-editor-cdp-'));
  const port = 4700 + Math.floor(Math.random() * 300);
  child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1600,1000',
    pathToFileURL(entry).href,
  ], { stdio: 'ignore' });

  let page = null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) break;
    } catch {}
    await sleep(100);
  }
  assert(page, 'DevTools target not available');

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', reject);
  });
  const cdp = new Cdp(socket);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  let downloadDomain = 'Browser';
  try {
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloadDir,
      eventsEnabled: true,
    });
  } catch {
    downloadDomain = 'Page';
    await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
  }
  await cdp.waitFor('document.querySelector("#preview svg") !== null');

  const initial = await cdp.evaluate(`(() => ({
    bridge: Boolean(window.IDEF0_EDITOR_BRIDGE),
    mode: window.IDEF0_EDITOR_BRIDGE?.mode,
    brand: document.querySelector('.brand strong')?.textContent,
    save: document.querySelector('#btn-save')?.textContent,
    build: document.querySelector('#btn-build')?.textContent,
    path: document.querySelector('#model-path')?.textContent,
    tabs: [...document.querySelectorAll('#tabs button')].map((button) => button.textContent),
    tree: document.querySelectorAll('.tree-item').length,
    preview: Boolean(document.querySelector('#preview svg'))
  }))()`);
  assert(initial.bridge && initial.mode === 'standalone', 'standalone bridge missing');
  assert(initial.brand === '编辑器 · 单文件版', `unexpected brand: ${initial.brand}`);
  assert(initial.save.includes('下载') && initial.build.includes('下载'), 'standalone actions should advertise downloads');
  assert(initial.path === '未命名.idef0.json', `unexpected initial path: ${initial.path}`);
  assert(JSON.stringify(initial.tabs) === '["模型","活动"]', `unexpected editor tabs: ${initial.tabs}`);
  assert(initial.tree === 3 && initial.preview, 'starter model did not render in the standalone editor');
  console.log('✓ standalone editor loads offline with in-page preview');

  const previewed = await cdp.evaluate(`(() => {
    const state = window.IDEF0_EDITOR_BRIDGE.request('/api/state');
    const preview = window.IDEF0_EDITOR_BRIDGE.request('/api/preview', { model: state.model, node: 'A0' });
    return { ok: preview.ok, node: preview.node, hasLabel: preview.svg.includes('受理请求'), pages: preview.pages.length };
  })()`);
  assert(previewed.ok && previewed.node === 'A0' && previewed.hasLabel, 'standalone editor did not reuse the rendering pipeline');
  console.log('✓ in-page validate/layout/render pipeline works');

  const title = '单文件预览测试模型';
  await cdp.evaluate(`(() => {
    const input = document.querySelector('#panel input[type="text"]');
    input.value = ${JSON.stringify(title)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#btn-render').click();
  })()`);
  await cdp.waitFor('document.querySelector("#status").textContent.startsWith("已渲染")');

  await cdp.evaluate(`document.querySelector('#tabs button[data-tab="activity"]').click()`);
  await cdp.waitFor('document.querySelector("#panel").innerText.includes("上下文 ICOM")');
  assert(
    await cdp.evaluate('document.querySelector("#panel .port-row input[placeholder=\\"新输入名称\\"]") !== null'),
    'A-0 context ICOM should expose inline port creation',
  );
  console.log('✓ A-0 context ICOM remains editable in the activity tab');

  await cdp.evaluate(`document.querySelector('.tree-item[data-node="A0"]').click()`);
  await cdp.waitFor('document.querySelector("#canvas-node").textContent === "A0"');
  assert(await cdp.evaluate('document.querySelector(".boundary-toggle") !== null'), 'activity tab should expose inherited boundary ports');
  await cdp.evaluate(`document.querySelector('#preview .activity[data-activity-id="archive"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await cdp.waitFor('document.querySelector(".activity-detail-heading")?.textContent.includes("A3")');
  await cdp.waitFor('document.querySelector("#preview svg.diagram").classList.contains("has-activity-focus") && document.querySelector("#preview .activity[data-activity-id=\\"archive\\"]").classList.contains("is-focused")');
  await cdp.waitFor('Number(getComputedStyle(document.querySelector("#preview .activity[data-activity-id=\\"intake\\"]")).opacity) < 0.5');
  assert(await cdp.evaluate('document.querySelectorAll("#preview .flow.is-active").length > 0'), 'activity focus should activate the connected flows');
  console.log('✓ selecting an activity focuses the diagram');
  await cdp.evaluate(`document.querySelector('.port-card[data-port-id="result"] .branch-main').click()`);
  await cdp.waitFor('document.querySelector(".flow-editor") !== null');
  const flowFocus = await cdp.evaluate(`(() => {
    const svg = document.querySelector('#preview svg.diagram');
    return { flow: svg.classList.contains('has-flow-focus'), activity: svg.classList.contains('has-activity-focus') };
  })()`);
  assert(flowFocus.flow && !flowFocus.activity, 'selecting a flow should switch the preview to flow focus');
  const boundaryTargetFlow = await cdp.evaluate(`(() => {
    const source = document.querySelector('.flow-editor [data-endpoint-role="source"]');
    const target = document.querySelector('.flow-editor [data-endpoint-role="target"]');
    return {
      sourceDisabled: source.disabled,
      targetDisabled: target.disabled,
      target: target.value,
      targetLabel: target.options[target.selectedIndex].textContent
    };
  })()`);
  assert(
    !boundaryTargetFlow.sourceDisabled && boundaryTargetFlow.targetDisabled
      && boundaryTargetFlow.target === 'boundary:outputs:result'
      && boundaryTargetFlow.targetLabel === '边界 · 输出「服务结果」',
    'boundary output flow should fix the specific boundary target',
  );
  await cdp.evaluate(`[...document.querySelectorAll('.flow-editor button')].find((button) => button.textContent === '取消').click()`);
  await cdp.waitFor('document.querySelector(".flow-editor") === null');
  await cdp.waitFor('document.querySelector("#preview svg.diagram").classList.contains("has-activity-focus")');
  await cdp.evaluate(`document.querySelector('.port-card[data-port-id="incoming"] .branch-add').click()`);
  await cdp.waitFor('document.querySelector("[data-form=\\"branch\\"]") !== null');
  const branchSourceOptions = await cdp.evaluate(`(() => {
    const select = document.querySelector('[data-form="branch"] [data-endpoint-role="connection"]');
    return { labels: [...select.options].map((option) => option.textContent) };
  })()`);
  assert(branchSourceOptions.labels.includes('边界 · 输入「客户请求」'), 'boundary source options should name the specific boundary port');
  assert(!branchSourceOptions.labels.includes('边界 · 输入'), 'boundary source options should not be an undifferentiated group');
  await cdp.evaluate(`[...document.querySelectorAll('[data-form="branch"] button')].find((button) => button.textContent === '取消').click()`);
  await cdp.waitFor('document.querySelector("[data-form=\\"branch\\"]") === null');
  await cdp.evaluate(`document.querySelector('.port-card[data-port-id="incoming"] .branch-main').click()`);
  await cdp.waitFor('document.querySelector(".flow-editor") !== null');
  const internalFlow = await cdp.evaluate(`(() => {
    const source = document.querySelector('.flow-editor [data-endpoint-role="source"]');
    const target = document.querySelector('.flow-editor [data-endpoint-role="target"]');
    return {
      sourceDisabled: source.disabled,
      targetDisabled: target.disabled,
      source: source.value,
      target: target.value,
      targetOptions: [...target.options].map((option) => option.value),
      targetLabels: [...target.options].map((option) => option.textContent)
    };
  })()`);
  assert(!internalFlow.sourceDisabled && !internalFlow.targetDisabled, 'internal flow endpoints should both be editable');
  assert(internalFlow.targetOptions.includes('activity:intake:inputs'), 'internal flow should offer target activity roles');
  assert(internalFlow.targetLabels.includes('A1 受理请求 · 输入'), 'target options should use short activity-role labels');
  assert(internalFlow.targetLabels.every((label) => !label.includes('「')), 'target options should not include port labels');
  await cdp.evaluate(`(() => {
    const target = document.querySelector('.flow-editor [data-endpoint-role="target"]');
    target.value = 'activity:intake:inputs';
    [...document.querySelectorAll('.flow-editor button')].find((button) => button.textContent === '应用').click();
  })()`);
  await cdp.waitFor('document.querySelector("#status").textContent.startsWith("已渲染")');
  await cdp.waitFor('document.querySelector(".activity-detail-heading")?.textContent.includes("A2")');
  console.log('✓ existing internal flow can edit its source/target');

  await cdp.evaluate(`[...document.querySelectorAll('#panel button')].find((button) => button.textContent.includes('添加子层')).click()`);
  await cdp.waitFor('document.querySelector("#canvas-node").textContent === "A2"');
  await cdp.waitFor('document.querySelector(".activity-detail-heading")?.textContent.includes("A21")');
  const inherited = await cdp.evaluate(`(() => {
    const panel = document.querySelector('#panel').innerText;
    const labels = (kind) => [...document.querySelectorAll('.port-group[data-kind="' + kind + '"] .port-card-head input')].map((input) => input.value);
    const branches = [...document.querySelectorAll('.port-group[data-kind] .branch-text')].map((node) => node.textContent);
    return {
      boundary: panel.includes('继承自 A2 处理请求'),
      input: labels('input').includes('已受理请求'),
      control: labels('control').includes('服务规则'),
      output: labels('output').includes('服务结果'),
      mechanism: labels('mechanism').includes('业务系统'),
      boundaryBranches: branches.includes('边界 · 输入「已受理请求」')
        && branches.includes('边界 · 控制「服务规则」')
        && branches.includes('边界 · 输出「服务结果」')
        && branches.includes('边界 · 机制「业务系统」')
    };
  })()`);
  assert(
    inherited.boundary && inherited.input && inherited.control && inherited.output && inherited.mechanism && inherited.boundaryBranches,
    'new sublayer should inherit and display the parent ICOM',
  );
  console.log('✓ sublayer auto-initializes and selects the inherited activity');

  await cdp.evaluate(`document.querySelector('.port-card[data-port-id="rules"] .branch-main').click()`);
  await cdp.waitFor('document.querySelector(".flow-editor") !== null');
  const boundaryFlow = await cdp.evaluate(`(() => {
    const source = document.querySelector('.flow-editor [data-endpoint-role="source"]');
    const target = document.querySelector('.flow-editor [data-endpoint-role="target"]');
    return { sourceDisabled: source.disabled, targetDisabled: target.disabled };
  })()`);
  assert(boundaryFlow.sourceDisabled && !boundaryFlow.targetDisabled, 'boundary flow should fix the boundary source');
  await cdp.evaluate(`(() => {
    const input = document.querySelector('.flow-editor [data-role="flow-label"]');
    input.value = '自动继承的控制';
    [...document.querySelectorAll('.flow-editor button')].find((button) => button.textContent === '应用').click();
  })()`);
  await cdp.waitFor('document.querySelector("#status").textContent.startsWith("已渲染 A2")');
  console.log('✓ inherited boundary flow label is editable');

  await cdp.evaluate(`document.querySelector('.port-group[data-kind="output"] button.add-port').click()`);
  await cdp.waitFor('document.querySelector("[data-form=\\"new-port\\"]") !== null');
  await cdp.evaluate(`(() => {
    const form = document.querySelector('[data-form="new-port"]');
    form.querySelector('[data-role="new-port-label"]').value = '测试输出';
    form.querySelector('[data-endpoint-role="connection"]').value = 'boundary:outputs:result';
    [...form.querySelectorAll('button')].find((button) => button.textContent === '添加输出').click();
  })()`);
  await cdp.waitFor('document.querySelector("[data-form=\\"new-port\\"]") === null');
  await cdp.waitFor('document.querySelector("#status").textContent.startsWith("已渲染 A2")');
  await cdp.waitFor('[...document.querySelectorAll("#panel .port-card-head input[data-role=port-label]")].some((input) => input.value === "测试输出")');
  console.log('✓ an activity can add a port and its boundary flow in one step');

  await cdp.evaluate('document.querySelector("#btn-save").click()');
  const jsonFile = await waitForDownload(downloadDir, `${title}.idef0.json`);
  const downloadedModel = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert(downloadedModel.meta.title === title, 'downloaded JSON did not contain the edited model');
  const a0Flows = downloadedModel.context.decomposition.flows;
  const intake = downloadedModel.context.decomposition.activities.find((activity) => activity.id === 'intake');
  const intakeServiceOutput = intake.inputs.find((port) => port.label === '服务结果');
  assert(intakeServiceOutput, 'target activity should receive a new input named after the flow');
  assert(
    a0Flows.some((flow) => flow.from === 'process.result' && flow.to === `intake.${intakeServiceOutput.id}`),
    'edited internal flow should save the auto-created target endpoint',
  );
  const processActivity = downloadedModel.context.decomposition.activities.find((activity) => activity.id === 'process');
  assert(processActivity && processActivity.decomposition, 'adding a sublayer should persist its decomposition');
  const seed = processActivity.decomposition.activities[0];
  for (const key of ['inputs', 'controls', 'outputs', 'mechanisms']) {
    const inheritedLabels = seed[key].map((port) => port.label);
    assert(
      processActivity[key].every((port) => inheritedLabels.includes(port.label)),
      `initial child activity should inherit ${key}`,
    );
  }
  assert(
    processActivity.decomposition.flows.some((flow) => flow.from === '.rules' && flow.to === 'act-1.rules' && flow.label === '自动继承的控制'),
    'edited boundary flow label should be saved',
  );
  const testOutput = seed.outputs.find((port) => port.label === '测试输出');
  assert(testOutput, 'newly added output should be saved');
  assert(
    processActivity.decomposition.flows.some((flow) => flow.from === `act-1.${testOutput.id}` && flow.to === '.result'),
    'newly added output flow should be saved',
  );
  console.log('✓ save JSON downloads the edited model');

  await cdp.evaluate('document.querySelector("#btn-build").click()');
  await cdp.waitFor('document.querySelector("#status").textContent.startsWith("已构建并下载")');
  const htmlFile = await waitForDownload(downloadDir, `${title}.idef0.html`);
  const modelHtml = fs.readFileSync(htmlFile, 'utf8');
  assert(modelHtml.includes('data-idef0-bundle="1"'), 'built HTML should be the single-file reader bundle');
  assert(modelHtml.includes(title), 'built HTML should contain the edited title');
  assert(modelHtml.includes('测试输出') && modelHtml.includes('自动继承的控制'), 'built HTML should contain the new activity ICOM and flow');
  console.log('✓ build HTML downloads the same single-file reader bundle');

  assert(cdp.errors.length === 0, `browser errors:\n${cdp.errors.join('\n')}`);
  console.log(`standalone editor smoke passed (${downloadDomain} download behavior)`);
  socket.close();
} finally {
  if (child) child.kill();
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
}
