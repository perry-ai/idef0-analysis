#!/usr/bin/env node
// Screenshot one route of a built IDEF0 bundle.
//
// Usage:
//   node scripts/screenshot.mjs <index.html> <out.png> [options]
//
// Options:
//   --route A2            hash route to open (default: A0)
//   --size 2400x1600      browser viewport
//   --scale 1.5           device scale factor
//   --clip x,y,w,h        capture a clip in CSS pixels (default: viewport)
//   --eval "<js>"         run JS after the route loads (before the capture)
//   --full                capture the full page instead of the viewport
//
// Uses the same dependency-free DevTools protocol client as the browser smoke
// test. Chrome or Edge must be installed locally.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function findBrowser() {
  return CANDIDATES.find((candidate) => fs.existsSync(candidate)) ?? null;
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
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
    }
    return result.result.value;
  }

  async waitFor(expression, timeout = 8000) {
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

function parseArgs(argv) {
  const args = { positionals: [], route: 'A0', size: '2400x1600', scale: 1, clip: null, eval: null, full: false, url: null, wait: null };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith('--')) { args.positionals.push(value); continue; }
    if (value === '--route') { args.route = argv[++index]; continue; }
    if (value === '--url') { args.url = argv[++index]; continue; }
    if (value === '--wait') { args.wait = argv[++index]; continue; }
    if (value === '--size') {
      const [width, height] = String(argv[++index]).split('x').map(Number);
      args.size = { width, height };
      continue;
    }
    if (value === '--scale') { args.scale = Number(argv[++index]); continue; }
    if (value === '--clip') { args.clip = String(argv[++index]).split(',').map(Number); continue; }
    if (value === '--eval') { args.eval = argv[++index]; continue; }
    if (value === '--full') { args.full = true; continue; }
  }
  if (typeof args.size === 'string') {
    const [width, height] = args.size.split('x').map(Number);
    args.size = { width, height };
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const remote = Boolean(args.url);
  const [entry, output] = remote ? [null, args.positionals[0]] : args.positionals;
  if (!output || (!remote && !entry)) throw new Error('usage: node scripts/screenshot.mjs <index.html> <out.png> [--route A2] [--size 2400x1600]');
  if (!remote && !fs.existsSync(entry)) throw new Error(`missing entry: ${entry}`);
  const browser = findBrowser();
  if (!browser) throw new Error('No Chrome or Edge found');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'idef0-shot-'));
  const port = 9400 + Math.floor(Math.random() * 400);
  const url = remote
    ? args.url
    : `${pathToFileURL(path.resolve(entry)).href}#/${args.route.replace(/^#\/?/u, '')}`;
  const child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${args.size.width},${args.size.height}`,
    url,
  ], { stdio: 'ignore' });

  try {
    let page;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const targets = await httpJson(`http://127.0.0.1:${port}/json/list`);
        page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (page) break;
      } catch {}
      await sleep(100);
    }
    if (!page) throw new Error('DevTools target not available');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve);
      socket.addEventListener('error', reject);
    });
    const cdp = new Cdp(socket);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: args.size.width,
      height: args.size.height,
      deviceScaleFactor: args.scale,
      mobile: false,
    });
    await cdp.waitFor('document.readyState === "complete"');
    if (!remote) {
      await cdp.waitFor('document.querySelector(".node-chip") !== null');
      await cdp.waitFor(`document.querySelector(".node-chip").textContent.trim() === ${JSON.stringify(args.route.replace(/^#\/?/u, ''))}`);
      await cdp.waitFor('document.querySelector("svg.diagram") !== null');
    } else if (args.wait) {
      await cdp.waitFor(args.wait);
    }
    await sleep(250);
    if (args.eval) {
      const result = await cdp.evaluate(args.eval);
      if (result !== undefined) console.log(`eval: ${JSON.stringify(result)}`);
    }
    await sleep(150);
    const params = { format: 'png', captureBeyondViewport: Boolean(args.full) };
    if (args.clip) {
      const [x, y, width, height] = args.clip;
      params.clip = { x, y, width, height, scale: 1 };
    }
    const shot = await cdp.send('Page.captureScreenshot', params);
    fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
    fs.writeFileSync(output, Buffer.from(shot.data, 'base64'));
    if (cdp.errors.length) console.error(`browser errors:\n${cdp.errors.join('\n')}`);
    console.log(`${output} (${args.route})${cdp.errors.length ? ' [with browser errors]' : ''}`);
    socket.close();
  } finally {
    child.kill();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((error) => {
  console.error(`screenshot failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
