// Build every page of an IDEF0 model and verify the cross-page links.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { layoutDiagram } from './layout.mjs';
import { prepareModel, modelSummary, publicationDrift } from './model.mjs';
import { renderPage } from './page.mjs';
import { renderBundle } from './bundle.mjs';
import { renderSvg } from './svg.mjs';

export const GENERATOR = 'idef0-analysis';

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function validateFile(modelPath, { strict = false } = {}) {
  let bytes;
  try {
    bytes = fs.readFileSync(modelPath);
  } catch (error) {
    return {
      ok: false,
      command: 'validate',
      model: path.resolve(modelPath),
      error: `模型文件无法读取：${error.message}`,
      diagnostics: [{
        severity: 'error',
        code: 'input/read',
        message: `模型文件无法读取：${error.message}`,
        fix: '提供可读的 IDEF0 JSON 文件。',
      }],
    };
  }
  let input;
  try {
    input = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    return {
      ok: false,
      command: 'validate',
      model: path.resolve(modelPath),
      error: `JSON 解析失败：${error.message}`,
      diagnostics: [{
        severity: 'error',
        code: 'input/json',
        message: `JSON 解析失败：${error.message}`,
        fix: '修复 JSON 语法后重试（注意尾逗号与引号）。',
      }],
    };
  }
  const prepared = prepareModel(input);
  const drift = publicationDrift(input, prepared);
  if (drift) prepared.diagnostics.push(drift);
  const errors = prepared.diagnostics.filter((entry) => entry.severity === 'error');
  const warnings = prepared.diagnostics.filter((entry) => entry.severity === 'warning');
  const ok = !errors.length && (!strict || !warnings.length);
  return {
    ok,
    command: 'validate',
    model: path.resolve(modelPath),
    sha256: sha256(bytes),
    ...(prepared.model ? { summary: modelSummary(prepared.model) } : {}),
    counts: {
      errors: errors.length,
      warnings: warnings.length,
    },
    diagnostics: prepared.diagnostics,
  };
}

export function buildModel(modelPath, outDir, { strict = false, write = true, mode = 'bundle' } = {}) {
  const buildMode = mode === 'split' ? 'split' : 'bundle';
  let bytes;
  try {
    bytes = fs.readFileSync(modelPath);
  } catch (error) {
    return {
      ok: false,
      command: 'build',
      model: path.resolve(modelPath),
      out: path.resolve(outDir),
      error: `模型文件无法读取：${error.message}`,
      diagnostics: [{
        severity: 'error',
        code: 'input/read',
        message: `模型文件无法读取：${error.message}`,
        fix: '提供可读的 IDEF0 JSON 文件。',
      }],
    };
  }
  let input;
  try {
    input = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    return {
      ok: false,
      command: 'build',
      model: path.resolve(modelPath),
      out: path.resolve(outDir),
      error: `JSON 解析失败：${error.message}`,
      diagnostics: [{
        severity: 'error',
        code: 'input/json',
        message: `JSON 解析失败：${error.message}`,
        fix: '修复 JSON 语法后重试（注意尾逗号与引号）。',
      }],
    };
  }

  const prepared = prepareModel(input);
  const drift = publicationDrift(input, prepared);
  if (drift) prepared.diagnostics.push(drift);
  if (!prepared.ok) {
    return {
      ok: false,
      command: 'build',
      model: path.resolve(modelPath),
      out: path.resolve(outDir),
      error: 'IDEF0 模型校验失败。',
      counts: {
        errors: prepared.diagnostics.filter((entry) => entry.severity === 'error').length,
        warnings: prepared.diagnostics.filter((entry) => entry.severity === 'warning').length,
      },
      diagnostics: prepared.diagnostics,
    };
  }
  const model = prepared.model;
  const warnings = prepared.diagnostics.filter((entry) => entry.severity === 'warning');

  if (buildMode === 'bundle') {
    return buildBundleOutput({
      model, modelPath, outDir, bytes, prepared, strict, write,
    });
  }

  // Split mode: one HTML per level, kept for explicit `--split` requests.

  // Render everything before touching the output directory: a failed page
  // never leaves a half-written model set behind.
  const pages = [];
  for (const diagram of model.pages) {
    const layout = layoutDiagram(diagram, model.meta);
    const svg = renderSvg(layout, diagram, model.meta);
    const html = renderPage({ diagram, model, layout, svg });
    pages.push({
      file: diagram.page,
      node: diagram.node,
      title: diagram.title,
      parent: diagram.parentPage?.page ?? null,
      depth: diagram.depth,
      activities: diagram.activities.length,
      flows: diagram.flows.length,
      svgWidth: layout.width,
      svgHeight: layout.height,
      html,
      bytes: Buffer.byteLength(html),
      sha256: sha256(Buffer.from(html)),
    });
  }

  const pageFiles = new Set(pages.map((page) => page.file));
  const linkProblems = [];
  for (const diagram of model.pages) {
    if (!pageFiles.has(diagram.page)) {
      linkProblems.push({ code: 'build/page-missing', message: `${diagram.node} 的页面缺失：${diagram.page}` });
    }
    for (const activity of diagram.activities) {
      if (activity.decomposition && !pageFiles.has(activity.decomposition.page)) {
        linkProblems.push({ code: 'build/link-missing', message: `${activity.number} 指向不存在的 ${activity.decomposition.page}` });
      }
    }
  }
  if (linkProblems.length) {
    return {
      ok: false,
      command: 'build',
      model: path.resolve(modelPath),
      out: path.resolve(outDir),
      error: '跨页链接校验失败。',
      diagnostics: linkProblems.map((problem) => ({ severity: 'error', ...problem })),
      pages: pages.map(stripHtml),
    };
  }

  const manifest = {
    schema: 'idef0-build/1',
    generator: GENERATOR,
    mode: 'split',
    title: model.meta.title,
    node: 'A-0',
    entry: 'index.html',
    pages: pages.map((page) => ({
      node: page.node,
      title: page.title,
      file: page.file,
      parent: page.parent,
      depth: page.depth,
      activities: page.activities,
      flows: page.flows,
      bytes: page.bytes,
      sha256: page.sha256,
    })),
    counts: modelSummary(model).counts,
  };

  const outputRoot = path.resolve(outDir);
  if (write) {
    try {
      fs.mkdirSync(outputRoot, { recursive: true });
      for (const page of pages) {
        writeAtomic(path.join(outputRoot, page.file), page.html);
      }
      writeAtomic(path.join(outputRoot, 'idef0-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    } catch (error) {
      return {
        ok: false,
        command: 'build',
        model: path.resolve(modelPath),
        out: outputRoot,
        error: `输出目录无法写入：${error.message}`,
        diagnostics: [{
          severity: 'error',
          code: 'output/write',
          message: `输出目录无法写入：${error.message}`,
          fix: '选择一个可写目录；不要指向一个已存在的文件。',
        }],
      };
    }
  }

  const errors = prepared.diagnostics.filter((entry) => entry.severity === 'error');
  const ok = !errors.length && (!strict || !warnings.length);
  return {
    ok,
    command: 'build',
    mode: 'split',
    model: path.resolve(modelPath),
    out: outputRoot,
    sha256: sha256(bytes),
    title: model.meta.title,
    entry: path.join(outputRoot, 'index.html'),
    pages: pages.map(stripHtml),
    counts: {
      ...modelSummary(model).counts,
      errors: errors.length,
      warnings: warnings.length,
      bytes: pages.reduce((sum, page) => sum + page.bytes, 0),
    },
    diagnostics: prepared.diagnostics,
  };
}

function buildBundleOutput({ model, modelPath, outDir, bytes, prepared, strict, write }) {
  let html;
  try {
    html = renderBundle(model);
  } catch (error) {
    return {
      ok: false,
      command: 'build',
      mode: 'bundle',
      model: path.resolve(modelPath),
      out: path.resolve(outDir),
      error: `单文件渲染失败：${error.message}`,
      diagnostics: [{
        severity: 'error',
        code: 'build/bundle-render',
        message: `单文件渲染失败：${error.message}`,
        fix: '检查模型中的页面/分解关系；必要时使用 --split 输出多文件排查。',
      }],
    };
  }

  const summary = modelSummary(model);
  const pageByNode = new Map(model.pages.map((page) => [page.node, page]));
  const linkProblems = [];
  for (const page of model.pages) {
    for (const activity of page.activities) {
      if (activity.decomposition && !pageByNode.has(activity.decomposition.node)) {
        linkProblems.push({
          code: 'build/link-missing',
          message: `${activity.number} 指向不存在的层级 ${activity.decomposition.node}`,
        });
      }
    }
  }
  if (linkProblems.length) {
    return {
      ok: false,
      command: 'build',
      mode: 'bundle',
      model: path.resolve(modelPath),
      out: path.resolve(outDir),
      error: '跨层级链接校验失败。',
      diagnostics: linkProblems.map((problem) => ({ severity: 'error', ...problem })),
    };
  }

  const htmlBytes = Buffer.byteLength(html);
  const htmlSha = sha256(Buffer.from(html));
  const pages = model.pages.map((diagram) => ({
    file: 'index.html',
    route: `#/${diagram.node}`,
    node: diagram.node,
    title: diagram.title,
    parent: diagram.parentPage ? `#/${diagram.parentPage.node}` : null,
    depth: diagram.depth,
    activities: diagram.activities.length,
    flows: diagram.flows.length,
    bytes: htmlBytes,
    sha256: htmlSha,
  }));

  const manifest = {
    schema: 'idef0-build/1',
    generator: GENERATOR,
    mode: 'bundle',
    title: model.meta.title,
    node: 'A-0',
    entry: 'index.html',
    pages: pages.map((page) => ({
      node: page.node,
      title: page.title,
      file: page.file,
      route: page.route,
      parent: page.parent,
      depth: page.depth,
      activities: page.activities,
      flows: page.flows,
    })),
    counts: summary.counts,
  };

  const outputRoot = path.resolve(outDir);
  if (write) {
    try {
      fs.mkdirSync(outputRoot, { recursive: true });
      writeAtomic(path.join(outputRoot, 'index.html'), html);
      writeAtomic(path.join(outputRoot, 'idef0-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    } catch (error) {
      return {
        ok: false,
        command: 'build',
        mode: 'bundle',
        model: path.resolve(modelPath),
        out: outputRoot,
        error: `输出目录无法写入：${error.message}`,
        diagnostics: [{
          severity: 'error',
          code: 'output/write',
          message: `输出目录无法写入：${error.message}`,
          fix: '选择一个可写目录；不要指向一个已存在的文件。',
        }],
      };
    }
  }

  const errors = prepared.diagnostics.filter((entry) => entry.severity === 'error');
  const warnings = prepared.diagnostics.filter((entry) => entry.severity === 'warning');
  const ok = !errors.length && (!strict || !warnings.length);
  return {
    ok,
    command: 'build',
    mode: 'bundle',
    model: path.resolve(modelPath),
    out: outputRoot,
    sha256: sha256(bytes),
    title: model.meta.title,
    entry: path.join(outputRoot, 'index.html'),
    index: path.join(outputRoot, 'index.html'),
    pages,
    counts: {
      ...summary.counts,
      errors: errors.length,
      warnings: warnings.length,
      bytes: htmlBytes,
    },
    diagnostics: prepared.diagnostics,
  };
}

function stripHtml(page) {
  return {
    file: page.file,
    node: page.node,
    title: page.title,
    parent: page.parent,
    depth: page.depth,
    activities: page.activities,
    flows: page.flows,
    bytes: page.bytes,
    sha256: page.sha256,
  };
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

export function printDiagnostics(diagnostics, { stream = process.stderr } = {}) {
  for (const entry of diagnostics) {
    const marker = entry.severity === 'error' ? '✗' : '!';
    const location = entry.path ? ` (${entry.path})` : '';
    stream.write(`${marker} [${entry.code}] ${entry.message}${location}\n`);
    if (entry.fix) stream.write(`    修复：${entry.fix}\n`);
  }
}
