// Browser-safe editor core shared by the local Node server and the single-file
// editor. This module must not import node:* modules or touch the filesystem:
// it only validates, lays out, renders, advances audited status, and builds
// the final single-file reader HTML.

import { renderBundle } from '../lib/bundle.mjs';
import { layoutDiagram } from '../lib/layout.mjs';
import {
  STATUS_INFO,
  STATUS_VALUES,
  canTransition,
  contentHash,
  modelSummary,
  prepareModel,
  publicationDrift,
} from '../lib/model.mjs';
import { PAGE_CSS } from '../lib/page-css.mjs';
import { renderSvg } from '../lib/svg.mjs';
import { starterTemplate, templateText } from '../lib/template.mjs';

export { STATUS_INFO, STATUS_VALUES };

const PREVIEW_CSS_MARKER = '/* ---------- svg: classic light IDEF0 sheet ---------- */';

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

export function editorStarterModel() {
  return starterTemplate();
}

export function editorTemplateText() {
  return templateText();
}

export function editorPreviewCss() {
  const index = PAGE_CSS.indexOf(PREVIEW_CSS_MARKER);
  return index >= 0 ? PAGE_CSS.slice(index) : PAGE_CSS;
}

export function previewEditorModel(input, node) {
  const prepared = prepareModel(input);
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

export function validateEditorModel(input) {
  const prepared = prepareModel(input);
  return {
    ok: prepared.ok,
    diagnostics: prepared.diagnostics,
  };
}

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// Same audited lifecycle as `idef0 status`. The server wrapper writes the
// result to disk; the single-file editor turns it into a JSON download.
export function transitionEditorStatus(model, input) {
  const prepared = prepareModel(model);
  if (!prepared.ok) {
    return {
      ok: false,
      error: '模型校验失败，未推进状态。',
      diagnostics: prepared.diagnostics,
    };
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
  return {
    ok: true,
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

export function buildEditorHtml(input) {
  const prepared = prepareModel(input);
  const drift = publicationDrift(input, prepared);
  if (drift) prepared.diagnostics.push(drift);
  const errors = prepared.diagnostics.filter((entry) => entry.severity === 'error');
  const warnings = prepared.diagnostics.filter((entry) => entry.severity === 'warning');
  if (!prepared.ok || errors.length) {
    return {
      ok: false,
      error: 'IDEF0 模型校验失败。',
      counts: {
        errors: errors.length,
        warnings: warnings.length,
      },
      diagnostics: prepared.diagnostics,
    };
  }
  const model = prepared.model;
  try {
    const html = renderBundle(model);
    return {
      ok: true,
      html,
      title: model.meta.title,
      counts: {
        ...modelSummary(model).counts,
        errors: errors.length,
        warnings: warnings.length,
        bytes: new TextEncoder().encode(html).length,
      },
      diagnostics: prepared.diagnostics,
    };
  } catch (error) {
    return {
      ok: false,
      error: `单文件渲染失败：${error.message}`,
      diagnostics: [
        ...prepared.diagnostics,
        {
          severity: 'error',
          code: 'build/bundle-render',
          message: `单文件渲染失败：${error.message}`,
        },
      ],
    };
  }
}
