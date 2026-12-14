// Browser bridge for the single-file editor build. The regular editor talks to
// the local Node server over /api/*; this bridge provides the same request
// surface entirely in the page and turns file writes into downloads.

import {
  STATUS_INFO,
  STATUS_VALUES,
  buildEditorHtml,
  editorStarterModel,
  editorTemplateText,
  previewEditorModel,
  transitionEditorStatus,
  validateEditorModel,
} from './core.mjs';

function safeBaseName(model) {
  const raw = String(model?.meta?.title || 'model').trim();
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_')
    .replace(/[. ]+$/u, '')
    .slice(0, 96);
  return cleaned || 'model';
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadModelJson(model) {
  const filename = `${safeBaseName(model)}.idef0.json`;
  downloadText(filename, `${JSON.stringify(model, null, 2)}\n`, 'application/json;charset=utf-8');
  return filename;
}

function standaloneState() {
  return {
    ok: true,
    mode: 'standalone',
    path: '未命名.idef0.json',
    model: editorStarterModel(),
    statusValues: STATUS_VALUES,
    statusInfo: STATUS_INFO,
    node: 'A-0',
  };
}

function saveStandalone(model) {
  const checked = validateEditorModel(model);
  if (!checked.ok) {
    return {
      ok: false,
      error: '模型校验失败，未保存。',
      diagnostics: checked.diagnostics,
    };
  }
  return {
    ok: true,
    path: downloadModelJson(model),
    diagnostics: checked.diagnostics,
  };
}

function statusStandalone(body) {
  const result = transitionEditorStatus(body.model, body);
  if (!result.ok) return result;
  return {
    ...result,
    path: downloadModelJson(result.model),
  };
}

function buildStandalone(model) {
  const built = buildEditorHtml(model);
  if (!built.ok) return built;
  const filename = `${safeBaseName(model)}.idef0.html`;
  downloadText(filename, built.html, 'text/html;charset=utf-8');
  return {
    ...built,
    entry: filename,
  };
}

function request(pathname, body) {
  switch (pathname) {
    case '/api/state':
      return standaloneState();
    case '/api/template':
      return { ok: true, text: editorTemplateText() };
    case '/api/preview':
      return previewEditorModel(body.model, body.node || 'A-0');
    case '/api/save':
      return saveStandalone(body.model);
    case '/api/status':
      return statusStandalone(body);
    case '/api/build':
      return buildStandalone(body.model);
    default:
      return { ok: false, error: `单文件编辑器不支持接口：${pathname}` };
  }
}

window.IDEF0_EDITOR_BRIDGE = {
  mode: 'standalone',
  request,
};
