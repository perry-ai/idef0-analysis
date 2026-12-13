#!/usr/bin/env node
// Local IDEF0 editor server.
//
// The editor is a form-based semantic editor for the same JSON IR the Skill and
// CLI use. It never re-implements layout or routing: preview and build call the
// existing prepareModel / layoutDiagram / renderSvg / buildModel pipeline.
//
// Usage:
//   node editor/server.mjs [--model path/to/model.json] [--port 4173] [--open]
//
// With no --model, the server keeps a working copy in editor/.workspace/.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildModel } from '../lib/build.mjs';
import { layoutDiagram } from '../lib/layout.mjs';
import {
  canTransition,
  contentHash,
  modelSummary,
  prepareModel,
  STATUS_INFO,
  STATUS_VALUES,
} from '../lib/model.mjs';
import { renderSvg } from '../lib/svg.mjs';
import { PAGE_CSS } from '../lib/page-css.mjs';
import { starterTemplate, templateText } from '../lib/template.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const WORKSPACE = path.join(HERE, '.workspace');

function parseArgs(argv) {
  const options = { port: 4173, model: null, open: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--port') options.port = Number(argv[++index]) || 4173;
    else if (value === '--model') options.model = argv[++index];
    else if (value === '--open') options.open = true;
    else if (value === '--help' || value === '-h') options.help = true;
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(`IDEF0 editor

  node editor/server.mjs [--model <file>] [--port 4173] [--open]

The editor opens a local-only page. Preview and build reuse the existing
validate → layout → render → build chain; the JSON remains the source of truth.`);
  process.exit(0);
}

fs.mkdirSync(WORKSPACE, { recursive: true });
const modelPath = options.model
  ? path.resolve(options.model)
  : path.join(WORKSPACE, 'model.json');
if (options.model && !fs.existsSync(modelPath)) {
  console.error(`模型文件不存在：${modelPath}`);
  process.exit(1);
}
if (!fs.existsSync(modelPath)) {
  fs.writeFileSync(modelPath, `${JSON.stringify(starterTemplate(), null, 2)}\n`);
}

function readModelFile() {
  const raw = fs.readFileSync(modelPath, 'utf8');
  return JSON.parse(raw.replace(/^\uFEFF/u, ''));
}

function writeAtomic(file, content) {
  const temporary = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    fs.writeFileSync(temporary, content);
    fs.renameSync(temporary, file);
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    throw error;
  }
}

function json(res, status, value) {
  const body = `${JSON.stringify(value)}\n`;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function levelsFor(model) {
  return model.pages.map((page) => ({
    node: page.node,
    title: page.title,
    depth: page.depth,
    parent: page.parentPage?.node ?? null,
    ownerId: page.parentActivity?.id ?? null,
    activities: page.activities.length,
  }));
}

function preview(model, node) {
  const prepared = prepareModel(model);
  const diagnostics = prepared.diagnostics;
  if (!prepared.ok) {
    return {
      ok: false,
      diagnostics,
      pages: [],
    };
  }
  const normalized = prepared.model;
  const page = normalized.pages.find((entry) => entry.node === node)
    ?? normalized.pages[0];
  const layout = layoutDiagram(page, normalized.meta);
  const svg = renderSvg(layout, page, normalized.meta);
  return {
    ok: true,
    node: page.node,
    title: page.title,
    svg,
    diagnostics,
    pages: levelsFor(normalized),
    stats: modelSummary(normalized).counts,
    layout: {
      width: layout.width,
      height: layout.height,
      topBand: layout.channels?.topBandHeight ?? null,
      bottomBand: layout.channels?.bottomBandHeight ?? null,
    },
    meta: {
      status: normalized.meta.status,
      revision: normalized.meta.revision,
      statusHistory: normalized.meta.statusHistory,
    },
  };
}

function saveModel(model) {
  const prepared = prepareModel(model);
  if (!prepared.ok) {
    return { ok: false, error: '模型校验失败，未保存。', diagnostics: prepared.diagnostics };
  }
  writeAtomic(modelPath, `${JSON.stringify(model, null, 2)}\n`);
  return { ok: true, path: modelPath, diagnostics: prepared.diagnostics };
}

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// Same audited lifecycle as `idef0 status`; the local editor is allowed to
// write it because it owns the file, but it must record by/note/date/hash.
function advanceStatus(model, input) {
  const prepared = prepareModel(model);
  if (!prepared.ok) {
    return { ok: false, error: '模型校验失败，未推进状态。', diagnostics: prepared.diagnostics };
  }
  const from = prepared.model.meta.status;
  const to = String(input.to || '').toUpperCase();
  if (!STATUS_VALUES.includes(to)) {
    return { ok: false, error: `未知状态 "${input.to}"。可用：${STATUS_VALUES.join(' / ')}。` };
  }
  if (to === from) return { ok: false, error: `模型已经是 ${to}。` };
  if (!canTransition(from, to)) {
    return { ok: false, error: `非法状态跳级：${from} → ${to}。PUBLICATION 只能回退到 WORKING 再产生新修订。` };
  }
  const by = String(input.by || '').trim();
  const note = String(input.note || '').trim();
  const at = String(input.date || todayISO()).trim();
  if (!by) return { ok: false, error: '推进状态需要 --by / 责任人。' };
  if (!note) return { ok: false, error: '推进状态需要 --note / 原因。' };
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(at)) return { ok: false, error: `日期 "${at}" 需要 YYYY-MM-DD。` };

  const revision = (Number(model.meta?.revision) || prepared.model.meta.revision || 1) + 1;
  const next = JSON.parse(JSON.stringify(model));
  next.meta = next.meta && typeof next.meta === 'object' ? next.meta : {};
  next.meta.status = to;
  next.meta.statusHistory = [
    ...(Array.isArray(next.meta.statusHistory) ? next.meta.statusHistory : []),
    { from, to, at, by, note, modelHash: contentHash(next), revision },
  ];
  next.meta.revision = revision;
  const checked = prepareModel(next);
  if (!checked.ok) {
    return { ok: false, error: '推进后的模型校验失败。', diagnostics: checked.diagnostics };
  }
  writeAtomic(modelPath, `${JSON.stringify(next, null, 2)}\n`);
  return {
    ok: true,
    path: modelPath,
    model: next,
    from,
    status: to,
    revision,
    at,
    by,
    note,
    history: checked.model.meta.statusHistory,
    diagnostics: checked.diagnostics,
  };
}

function buildHtml(model) {
  const saved = saveModel(model);
  if (!saved.ok) return saved;
  const outDir = path.join(path.dirname(modelPath), `${path.basename(modelPath, path.extname(modelPath))}.idef0`);
  const receipt = buildModel(modelPath, outDir, { strict: false });
  if (!receipt.ok) {
    return {
      ok: false,
      error: receipt.error || '构建失败。',
      diagnostics: receipt.diagnostics ?? [],
    };
  }
  return {
    ok: true,
    path: modelPath,
    out: receipt.out,
    entry: receipt.entry,
    pages: receipt.pages,
    counts: receipt.counts,
    diagnostics: receipt.diagnostics ?? [],
  };
}

const PREVIEW_CSS = (() => {
  const marker = '/* ---------- svg: classic light IDEF0 sheet ---------- */';
  const index = PAGE_CSS.indexOf(marker);
  return index >= 0 ? PAGE_CSS.slice(index) : PAGE_CSS;
})();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/u, '');
  const file = path.resolve(PUBLIC, relative);
  if (!file.startsWith(PUBLIC + path.sep) && file !== path.join(PUBLIC, 'index.html')) {
    json(res, 403, { ok: false, error: 'forbidden' });
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    json(res, 404, { ok: false, error: 'not found' });
    return;
  }
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/state') {
      json(res, 200, {
        ok: true,
        path: modelPath,
        model: readModelFile(),
        statusValues: STATUS_VALUES,
        statusInfo: STATUS_INFO,
        node: 'A-0',
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/template') {
      json(res, 200, { ok: true, text: templateText() });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/preview.css') {
      res.writeHead(200, {
        'content-type': 'text/css; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(PREVIEW_CSS);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/preview') {
      const body = JSON.parse(await readBody(req));
      if (!body.model) {
        json(res, 400, { ok: false, error: '缺少 model。' });
        return;
      }
      json(res, 200, preview(body.model, body.node || 'A-0'));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/save') {
      const body = JSON.parse(await readBody(req));
      if (!body.model) {
        json(res, 400, { ok: false, error: '缺少 model。' });
        return;
      }
      const result = saveModel(body.model);
      json(res, result.ok ? 200 : 422, result);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/status') {
      const body = JSON.parse(await readBody(req));
      if (!body.model) {
        json(res, 400, { ok: false, error: '缺少 model。' });
        return;
      }
      const result = advanceStatus(body.model, body);
      json(res, result.ok ? 200 : 422, result);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/build') {
      const body = JSON.parse(await readBody(req));
      if (!body.model) {
        json(res, 400, { ok: false, error: '缺少 model。' });
        return;
      }
      const result = buildHtml(body.model);
      json(res, result.ok ? 200 : 422, result);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/reset') {
      const body = JSON.parse(await readBody(req));
      if (!body.model) {
        json(res, 400, { ok: false, error: '缺少 model。' });
        return;
      }
      writeAtomic(modelPath, `${JSON.stringify(body.model, null, 2)}\n`);
      json(res, 200, { ok: true, path: modelPath });
      return;
    }
    if (req.method === 'GET') {
      serveStatic(req, res, url.pathname);
      return;
    }
    json(res, 405, { ok: false, error: 'method not allowed' });
  } catch (error) {
    json(res, 500, { ok: false, error: error?.message || String(error) });
  }
});

const host = '127.0.0.1';
server.listen(options.port, host, () => {
  const address = `http://${host}:${options.port}/`;
  console.log(`IDEF0 编辑器：${address}`);
  console.log(`模型：${modelPath}`);
  console.log('仅监听本机；Ctrl+C 停止。');
  if (options.open) {
    const target = address;
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
  }
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
