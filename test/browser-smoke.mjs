#!/usr/bin/env node
// Browser interaction smoke test for the generated single-file IDEF0 reader.
//
// Usage: node test/browser-smoke.mjs [demo-dir]
// Requires a local Chrome or Edge and the built order-fulfillment demo.
//
// The test drives a real headless browser through the DevTools protocol and
// checks the navigation affordances, the drill-down routing, and the
// selection-driven flow animation.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = path.resolve(process.argv[2] || path.join(repoRoot, 'demo', 'order-fulfillment'));
const PORT = 9333;

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function findBrowser() {
  for (const candidate of CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function httpJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  return response.json();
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
        this.errors.push(message.params.exceptionDetails?.text || 'exception');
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
      throw new Error(result.exceptionDetails.text || result.exceptionDetails.exception?.description || 'evaluate failed');
    }
    return result.result.value;
  }

  async waitFor(expression, timeout = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await this.evaluate(expression)) return true;
      } catch {}
      await sleep(50);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  }

  async waitLoad(timeout = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await this.evaluate('document.readyState === "complete"')) return true;
      } catch {}
      await sleep(50);
    }
    throw new Error('Timed out waiting for page load');
  }

  async route(hash, node) {
    await this.evaluate(`location.hash = ${JSON.stringify(hash)}`);
    await this.waitFor(`location.hash === ${JSON.stringify(hash)}`);
    await this.waitFor(`document.getElementById("node-chip").textContent === ${JSON.stringify(node)}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const entry = path.join(demoDir, 'index.html');
  if (!fs.existsSync(entry)) throw new Error(`Demo is not built: ${entry}`);
  const browser = findBrowser();
  if (!browser) throw new Error('No Chrome or Edge found');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-cdp-'));
  const url = `${pathToFileURL(entry).href}#/A0`;
  const child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1440,900',
    url,
  ], { stdio: 'ignore' });

  try {
    let page;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      try {
        const targets = await httpJson(`http://127.0.0.1:${PORT}/json/list`);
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
    await cdp.waitLoad();
    await cdp.waitFor('document.querySelectorAll(".activity").length === 6');

    // Initial route is A0 from the hash.
    assert(await cdp.evaluate('document.getElementById("node-chip").textContent === "A0"'), 'A0 route did not load');
    assert(await cdp.evaluate('location.hash === "#/A0"'), 'hash should name the current level');
    const selectionStyles = await cdp.evaluate(`({
      stage: getComputedStyle(document.getElementById('stage')).userSelect,
      diagram: getComputedStyle(document.querySelector('.diagram')).userSelect,
      inspector: getComputedStyle(document.querySelector('.inspector')).userSelect
    })`);
    assert(selectionStyles.stage === 'none', 'stage should not allow native text selection while panning');
    assert(selectionStyles.diagram === 'none', 'diagram text should not be selectable while panning');
    assert(selectionStyles.inspector === 'text', 'inspector text should remain selectable');

    const stageBox = await cdp.evaluate(`(() => {
      const rect = document.getElementById('stage').getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: stageBox.left + 40, y: stageBox.top + 40, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: stageBox.left + 160, y: stageBox.top + 100, button: 'left' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: stageBox.left + 160, y: stageBox.top + 100, button: 'left', clickCount: 1 });
    assert(await cdp.evaluate('window.getSelection().toString() === ""'), 'dragging the canvas must not select diagram text');
    await cdp.evaluate('document.querySelector("[data-action=zoom-fit]").click()');

    // Single click selects, opens the inspector, and animates connected flows.
    await cdp.evaluate('document.querySelector("[data-activity-id=allocate]").dispatchEvent(new MouseEvent("click", {bubbles:true}))');
    await cdp.waitFor('document.querySelector(".inspector").getAttribute("data-open") === "true"');
    const inspector = await cdp.evaluate(`({
      title: document.querySelector('.inspector h2').textContent,
      node: document.querySelector('.inspector-node').textContent,
      chinese: document.querySelector('.inspector-body').textContent.includes('有效订单')
    })`);
    assert(inspector.node === 'A2' && inspector.title === '库存分配', `unexpected inspector ${JSON.stringify(inspector)}`);
    assert(inspector.chinese, 'inspector did not show ICOM labels');
    const motion = await cdp.evaluate(`({
      active: document.querySelectorAll('.flow.is-active').length,
      total: document.querySelectorAll('.flow').length,
      activeSegments: document.querySelectorAll('.flow-segment.is-active').length,
      totalSegments: document.querySelectorAll('.flow-segment').length,
      activeBranches: document.querySelectorAll('.flow-segment.is-active[data-segment-role="branch"]').length,
      activeBus: document.querySelectorAll('.flow-segment.is-active[data-segment-role="bus"]').length,
      foreignBranches: [...document.querySelectorAll('.flow-segment.is-active[data-segment-role="branch"]')].filter((segment) => {
        const targets = (segment.getAttribute('data-segment-targets') || '').split(/\\s+/);
        const sources = (segment.getAttribute('data-segment-sources') || '').split(/\\s+/);
        return targets.indexOf('allocate') === -1 && sources.indexOf('allocate') === -1;
      }).length,
      foreignBus: [...document.querySelectorAll('.flow-segment.is-active[data-segment-role="bus"]')].filter((segment) => {
        const targets = (segment.getAttribute('data-segment-targets') || '').split(/\\s+/).filter(Boolean);
        const sources = (segment.getAttribute('data-segment-sources') || '').split(/\\s+/).filter(Boolean);
        if (targets.length) return targets.indexOf('allocate') === -1;
        if (sources.length) return sources.indexOf('allocate') === -1;
        return false;
      }).length,
      animation: getComputedStyle(document.querySelector('.flow-segment.is-active .flow-motion')).animationName,
      connected: [...document.querySelectorAll('.flow.is-active')].every((flow) => {
        const targets = (flow.getAttribute('data-flow-targets') || '').split(/\\s+/);
        const sources = (flow.getAttribute('data-flow-sources') || '').split(/\\s+/);
        return flow.getAttribute('data-flow-from') === 'allocate'
          || flow.getAttribute('data-flow-to') === 'allocate'
          || targets.indexOf('allocate') !== -1
          || sources.indexOf('allocate') !== -1;
      })
    })`);
    assert(motion.active > 0, 'selecting an activity should activate connected flows');
    assert(motion.connected, 'only flows connected to the selected activity should be active');
    assert(motion.activeBranches > 0, 'the selected activity should activate at least one incoming branch');
    assert(motion.activeBus > 0, 'the shared bus should light up to the selected branch');
    assert(motion.foreignBranches === 0, 'branches to neighbouring activities must stay inactive');
    assert(motion.foreignBus === 0, 'bus segments beyond the selected branch must stay inactive');
    assert(motion.animation.includes('idef0-flow'), `flow motion animation missing: ${motion.animation}`);

    // The "flow" toolbar button switches the whole sheet to continuous motion.
    await cdp.evaluate('document.querySelector("[data-action=motion]").click()');
    await cdp.waitFor(`document.querySelectorAll('.flow.is-active').length === ${motion.total}`);
    await cdp.waitFor(`document.querySelectorAll('.flow-segment.is-active').length === ${motion.totalSegments}`);
    await cdp.evaluate('document.querySelector("[data-action=motion]").click()');
    await cdp.waitFor(`document.querySelectorAll('.flow.is-active').length === ${motion.active}`);
    await cdp.waitFor(`document.querySelectorAll('.flow-segment.is-active').length === ${motion.activeSegments}`);

    // Activity focus (R-012): the focused activity, its ICOM flows, and their
    // labels stay opaque; unrelated activities, flows, and labels recede.
    await cdp.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))');
    await cdp.waitFor('document.querySelector(".diagram").classList.contains("has-activity-focus") === false');
    await cdp.evaluate('document.querySelector("[data-activity-id=allocate]").dispatchEvent(new MouseEvent("click", {bubbles:true}))');
    await cdp.waitFor('document.querySelector(".diagram").classList.contains("has-activity-focus")');
    await cdp.waitFor('Number(getComputedStyle(document.querySelector(".flow:not(.is-active)")).opacity) < 0.5');
    await cdp.waitFor('Number(getComputedStyle(document.querySelector(".activity:not(.is-focused)")).opacity) < 0.5');
    const activityFocus = await cdp.evaluate(`({
      focused: document.querySelectorAll('.activity.is-focused').length,
      pressed: document.querySelector('.activity.is-focused').getAttribute('aria-pressed'),
      labels: document.querySelectorAll('.flow-label-group.is-activity-flow-label').length,
      flowOpacity: Number(getComputedStyle(document.querySelector('.flow:not(.is-active)')).opacity),
      activityOpacity: Number(getComputedStyle(document.querySelector('.activity:not(.is-focused)')).opacity),
      labelOpacity: Number(getComputedStyle(document.querySelector('.flow-label-group:not(.is-activity-flow-label)')).opacity)
    })`);
    assert(activityFocus.focused === 1, 'exactly one activity should be focused');
    assert(activityFocus.pressed === 'true', 'focused activity should report pressed');
    assert(activityFocus.labels > 0, 'connected flow labels should be highlighted');
    assert(activityFocus.flowOpacity < 0.5, `unrelated flows should recede (${activityFocus.flowOpacity})`);
    assert(activityFocus.activityOpacity < 0.5, `unrelated activities should recede (${activityFocus.activityOpacity})`);
    assert(activityFocus.labelOpacity < 0.5, `unrelated labels should recede (${activityFocus.labelOpacity})`);

    await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
    await cdp.waitFor('Number(getComputedStyle(document.querySelector(".activity:not(.is-focused)")).opacity) === 1');
    await cdp.waitFor('Number(getComputedStyle(document.querySelector(".flow:not(.is-active)")).opacity) === 1');
    const printOpacity = await cdp.evaluate(`({
      activity: Number(getComputedStyle(document.querySelector('.activity:not(.is-focused)')).opacity),
      flow: Number(getComputedStyle(document.querySelector('.flow:not(.is-active)')).opacity)
    })`);
    assert(printOpacity.activity === 1, 'print must restore unrelated activities');
    assert(printOpacity.flow === 1, 'print must restore unrelated flows');
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });

    // Clicking the focused activity again cancels the focus.
    await cdp.evaluate('document.querySelector("[data-activity-id=allocate]").dispatchEvent(new MouseEvent("click", {bubbles:true}))');
    await cdp.waitFor('document.querySelector(".diagram").classList.contains("has-activity-focus") === false');
    assert(await cdp.evaluate('document.querySelector(".inspector").getAttribute("data-open") === "false"'), 'second click should close the inspector');

    // Escape also clears activity focus.
    await cdp.evaluate('document.querySelector("[data-activity-id=allocate]").dispatchEvent(new MouseEvent("click", {bubbles:true}))');
    await cdp.waitFor('document.querySelector(".diagram").classList.contains("has-activity-focus")');
    await cdp.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))');
    await cdp.waitFor('document.querySelector(".diagram").classList.contains("has-activity-focus") === false');

    // The status rail opens a read-only definition/history panel and never
    // changes the model status from the reader.
    await cdp.evaluate(`document.querySelector('.status-chip[data-status=RECOMMENDED]').dispatchEvent(new MouseEvent('click', {bubbles:true}))`);
    await cdp.waitFor('document.getElementById("status-modal").hidden === false');
    const statusPanel = await cdp.evaluate(`({
      title: document.querySelector('#status-panel h2').textContent,
      current: document.querySelector('.status-rail-item.is-current').textContent,
      activeChip: document.querySelector('.status-chip.is-active').getAttribute('data-status'),
      history: document.querySelectorAll('.status-history li').length,
      statusModalOpen: document.getElementById('status-modal').hidden === false
    })`);
    assert(statusPanel.statusModalOpen, 'status panel did not open');
    assert(statusPanel.title.includes('RECOMMENDED'), `unexpected status title ${statusPanel.title}`);
    assert(statusPanel.current === 'DRAFT', 'status panel should show the current status');
    assert(statusPanel.activeChip === 'DRAFT', 'clicking a chip must not change the status');
    assert(statusPanel.history === 0, 'demo model has no status history yet');
    await cdp.evaluate('document.querySelector("[data-close-status]").click()');
    await cdp.waitFor('document.getElementById("status-modal").hidden === true');

    // A flow label is itself a target: clicking it highlights that whole flow
    // and clears the activity selection.
    await cdp.evaluate(`(() => {
      const labels = [...document.querySelectorAll('.flow-label-group[data-flow-id]')];
      const label = labels.find((item) => item.getAttribute('data-flow-id').includes('bundle-control'))
        || labels[0];
      label.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true}));
    })()`);
    await cdp.waitFor('document.querySelectorAll(".flow-label-group.is-flow-selected").length === 1');
    const labelSelection = await cdp.evaluate(`(() => {
      const label = document.querySelector('.flow-label-group.is-flow-selected');
      const flow = [...document.querySelectorAll('.flow')].find((item) => item.getAttribute('data-flow-id') === label.getAttribute('data-flow-id'));
      return {
        pressed: label.getAttribute('aria-pressed'),
        activeFlows: document.querySelectorAll('.flow.is-active').length,
        activeSegments: flow ? flow.querySelectorAll('.flow-segment.is-active').length : 0,
        totalSegments: flow ? flow.querySelectorAll('.flow-segment').length : 0,
        activitySelected: document.querySelectorAll('.activity.is-selected').length,
        inspectorOpen: document.querySelector('.inspector').getAttribute('data-open'),
        focused: document.querySelector('.diagram').classList.contains('has-flow-focus')
      };
    })()`);
    assert(labelSelection.pressed === 'true', 'clicked label should report pressed');
    assert(labelSelection.focused, 'clicking a flow label should dim the rest of the sheet');
    assert(labelSelection.activeFlows === 1, 'only the clicked flow should be active');
    assert(labelSelection.activeSegments === labelSelection.totalSegments && labelSelection.totalSegments > 0, 'all segments of the clicked flow should be active');
    assert(labelSelection.activitySelected === 0, 'clicking a flow label should clear activity selection');
    assert(labelSelection.inspectorOpen === 'false', 'clicking a flow label should close the activity inspector');
    await cdp.evaluate('document.querySelector(".flow-label-group.is-flow-selected").dispatchEvent(new MouseEvent("click", {bubbles:true, cancelable:true}))');
    await cdp.waitFor('document.querySelectorAll(".flow-label-group.is-flow-selected").length === 0');
    await cdp.waitFor('document.querySelector(".diagram").classList.contains("has-flow-focus") === false');

    // Double click drills down inside the same HTML.
    await cdp.evaluate('document.querySelector("[data-activity-id=allocate]").dispatchEvent(new MouseEvent("dblclick", {bubbles:true}))');
    await cdp.waitFor('location.hash === "#/A2"');
    await cdp.waitFor('document.getElementById("node-chip").textContent === "A2"');
    assert(await cdp.evaluate('document.querySelectorAll(".activity").length === 4'), 'A2 should have 4 activities');
    assert(await cdp.evaluate('document.title.includes("A2")'), 'document title should follow the route');
    assert(await cdp.evaluate('document.querySelectorAll("template[data-node]").length === 5'), 'all five levels stay embedded');
    assert(await cdp.evaluate('document.querySelectorAll(".activity.is-selected").length === 0'), 'route change clears the selection');

    // Right click on a leaf shows the menu and disables the drilldown.
    await cdp.evaluate(`(() => {
      const node = document.querySelector('[data-number="A24"]');
      const rect = node.getBoundingClientRect();
      node.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, clientX: rect.left + 20, clientY: rect.top + 20}));
    })()`);
    await cdp.waitFor('document.querySelector("#context-menu").hidden === false');
    const menu = await cdp.evaluate(`({
      title: document.querySelector('.menu-title').textContent,
      openDisabled: document.querySelector('[data-menu=open]').disabled
    })`);
    assert(menu.title.includes('A24'), `menu title ${menu.title}`);
    assert(menu.openDisabled, 'leaf activity must not offer a drilldown');
    await cdp.evaluate('document.querySelector("[data-menu=details]").click()');
    await cdp.waitFor('document.querySelector(".inspector h2").textContent === "处理库存缺口"');

    // A plain right click on a decomposed activity drills down directly.
    await cdp.route('#/A0', 'A0');
    await cdp.evaluate(`(() => {
      const node = document.querySelector('[data-number="A2"]');
      const rect = node.getBoundingClientRect();
      node.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, clientX: rect.left + 20, clientY: rect.top + 20}));
    })()`);
    await cdp.waitFor('location.hash === "#/A2"');

    // Shift + right click opens the action menu for the same activity.
    await cdp.route('#/A0', 'A0');
    await cdp.evaluate(`(() => {
      const node = document.querySelector('[data-number="A2"]');
      const rect = node.getBoundingClientRect();
      node.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, shiftKey:true, clientX: rect.left + 20, clientY: rect.top + 20}));
    })()`);
    await cdp.waitFor('document.querySelector("#context-menu").hidden === false');
    assert(await cdp.evaluate('document.querySelector("[data-menu=open]").disabled === false'), 'decomposed activity must offer drilldown');
    await cdp.evaluate('document.querySelector("[data-menu=open]").click()');
    await cdp.waitFor('location.hash === "#/A2"');

    // The breadcrumb returns to the context level and the tree lists every page.
    await cdp.evaluate('document.querySelector(".crumbs .crumb").click()');
    await cdp.waitFor('location.hash === "#/A-0"');
    await cdp.waitFor('document.querySelectorAll(".activity").length === 1');
    await cdp.evaluate('document.querySelector("[data-action=tree]").click()');
    await cdp.waitFor('document.querySelector("#tree-drawer").getAttribute("data-open") === "true"');
    assert(await cdp.evaluate('document.querySelectorAll(".tree-link").length === 5'), 'tree drawer should list 5 pages');

    // Hash navigation supports browser history.
    await cdp.route('#/A2', 'A2');
    await cdp.evaluate('history.back()');
    await cdp.waitFor('location.hash === "#/A-0"');

    // Theme toggle flips the document theme.
    const before = await cdp.evaluate('document.documentElement.getAttribute("data-theme")');
    await cdp.evaluate('document.querySelector("[data-action=theme]").click()');
    const after = await cdp.evaluate('document.documentElement.getAttribute("data-theme")');
    assert(before !== after, 'theme toggle did not change data-theme');

    // Zoom controls update the viewport transform.
    const transformBefore = await cdp.evaluate('document.querySelector("#viewport").getAttribute("transform")');
    await cdp.evaluate('document.querySelector("[data-action=zoom-in]").click()');
    const transformAfter = await cdp.evaluate('document.querySelector("#viewport").getAttribute("transform")');
    assert(transformBefore !== transformAfter, 'zoom-in did not change the viewport');

    assert(cdp.errors.length === 0, `browser errors: ${cdp.errors.join('; ')}`);
    socket.close();
    console.log(`IDEF0 browser smoke passed: ${demoDir}`);
  } finally {
    child.kill();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((error) => {
  console.error(`IDEF0 browser smoke failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
