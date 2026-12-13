// Single-file bundle: all diagram levels in one HTML, routed by #/node.

import { layoutDiagram } from './layout.mjs';
import { buildPageData } from './page.mjs';
import { PAGE_CSS } from './page-css.mjs';
import { BUNDLE_JS } from './bundle-js.mjs';
import { renderSvg, escapeXml } from './svg.mjs';
import { modelSummary, STATUS_INFO } from './model.mjs';

function serializeJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
}

function pageHref(page) {
  return `#/${page.node}`;
}

export function renderBundle(model) {
  const entries = model.pages.map((diagram) => {
    const layout = layoutDiagram(diagram, model.meta);
    const svg = renderSvg(layout, diagram, model.meta, { hrefForPage: pageHref });
    const data = buildPageData(diagram, model, layout, {
      hrefForPage: pageHref,
      includeTree: false,
    });
    return { diagram, layout, svg, data };
  });

  const tree = model.pages.map((page) => ({
    node: page.node,
    title: page.title,
    file: pageHref(page),
    depth: page.depth,
    activities: page.activities.length,
    decomposed: page.activities.filter((activity) => activity.decomposition).length,
  }));

  const summary = modelSummary(model);
  const pages = {};
  for (const entry of entries) {
    pages[entry.diagram.node] = {
      ...entry.data,
      file: pageHref(entry.diagram),
      tree: [],
    };
  }

  const data = {
    modelTitle: model.meta.title,
    meta: model.meta,
    statusInfo: STATUS_INFO,
    stats: {
      pages: summary.pages.length,
      activities: summary.counts.activities,
      diagrams: summary.counts.diagrams,
    },
    initial: 'A-0',
    tree,
    pages,
  };

  const theme = model.meta.theme === 'auto' ? 'dark' : model.meta.theme;
  const defaultTheme = model.meta.theme === 'auto' ? 'auto' : theme;
  const locale = model.meta.locale || 'zh-CN';
  const title = `${model.meta.title} · IDEF0`;
  const templates = entries.map((entry) => (
    `<template data-node="${escapeXml(entry.diagram.node)}">${entry.svg}</template>`
  )).join('\n');

  return `<!doctype html>
<html lang="${escapeXml(locale)}" data-theme="${escapeXml(theme)}" data-default-theme="${escapeXml(defaultTheme)}" data-idef0-bundle="1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeXml(title)}</title>
<meta name="description" content="${escapeXml(`${model.meta.title}。所有 IDEF0 层级内嵌在一个 HTML 中，地址栏 #/A2 可直达任意层级。`)}">
<meta name="generator" content="idef0-analysis">
<script>
(function () {
  try {
    var params = new URLSearchParams(location.search);
    var requested = params.get('theme');
    var stored = localStorage.getItem('idef0-theme');
    var root = document.documentElement;
    if (requested === 'light' || requested === 'dark') root.setAttribute('data-theme', requested);
    else if (stored === 'light' || stored === 'dark') root.setAttribute('data-theme', stored);
    else if (root.getAttribute('data-default-theme') === 'auto'
      && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      root.setAttribute('data-theme', 'light');
    }
  } catch (error) {}
})();
</script>
<style>
${PAGE_CSS}
.sheet-host { width: 100%; height: 100%; }
</style>
</head>
<body>
<div class="app">
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark">IDEF0</span>
      <span class="brand-sub">功能模型</span>
      <span class="brand-title" title="${escapeXml(model.meta.title)}">${escapeXml(model.meta.title)}</span>
    </div>
    <nav class="crumbs" id="crumbs" aria-label="层级导航"></nav>
    <span class="node-chip" id="node-chip" title="当前图节点">A-0</span>
    <div class="tools">
      <button type="button" class="tool" data-action="tree" title="层级树 (G)">层级</button>
      <button type="button" class="tool" data-action="motion" title="箭头流动效果 (M)" aria-pressed="false">流动</button>
      <button type="button" class="tool" data-action="theme" title="切换主题 (T)">主题</button>
      <button type="button" class="tool" data-action="print" title="打印当前层级">打印</button>
      <button type="button" class="tool" data-action="help" title="读图说明 (?)">说明</button>
    </div>
  </header>

  <main class="workspace">
    <section class="stage" id="stage" aria-label="IDEF0 图">
      <div class="sheet-host" id="sheet-host"></div>
      <div class="zoom" role="group" aria-label="缩放">
        <button type="button" data-action="zoom-out" title="缩小">−</button>
        <button type="button" data-action="zoom-fit" title="适应窗口 (F)">适应</button>
        <button type="button" data-action="zoom-in" title="放大">+</button>
        <span class="zoom-level" aria-live="polite">100%</span>
      </div>
    </section>

    <aside class="inspector" aria-hidden="true" aria-label="活动详情"></aside>
  </main>

  <footer class="statusbar">
    <div class="legend-compact" aria-label="ICOM 图例">
      <span class="legend-item"><span class="legend-line in"></span>输入 I</span>
      <span class="legend-item"><span class="legend-line ctrl"></span>控制 C</span>
      <span class="legend-item"><span class="legend-line out"></span>输出 O</span>
      <span class="legend-item"><span class="legend-line mech"></span>机制 M</span>
    </div>
    <span class="status-text" id="status-text"></span>
  </footer>
</div>

<noscript><div style="padding:24px;font-family:sans-serif">这个单文件 IDEF0 阅读器需要 JavaScript 才能切换层级。</div></noscript>

<div class="menu" id="context-menu" role="menu" hidden>
  <div class="menu-title">活动</div>
  <button type="button" data-menu="open" role="menuitem">打开拆解图</button>
  <button type="button" data-menu="details" role="menuitem">查看详情</button>
  <button type="button" data-menu="copy" role="menuitem">复制活动编号</button>
  <button type="button" data-menu="parent" role="menuitem">返回上层图</button>
</div>

<aside class="drawer" id="tree-drawer" aria-hidden="true" aria-label="层级树">
  <h2>层级树 · ${tree.length} 张图</h2>
  <ul class="tree-list"></ul>
  <button type="button" class="btn" data-close-drawer style="margin-top:12px">关闭</button>
</aside>

<div class="modal" id="help-modal" hidden>
  <div class="modal-backdrop"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
    <button type="button" class="dialog-close" data-close-modal aria-label="关闭">×</button>
    <h2 id="help-title">IDEF0 读图与操作</h2>
    <p class="lead">${escapeXml(model.meta.title)} · 所有层级已内嵌在这一个 HTML 中。地址栏的 <code>#/A2</code> 可直接分享某一层，浏览器前进/后退可切换层级。</p>
    <p class="hint"><b>快速操作：</b>单击活动看详情与流动；双击 / Enter / 右键打开拆解；Shift + 右键打开菜单。</p>
    <div class="icom-key">
      <div><b>I</b> 输入 · 左：被活动转换的事物</div>
      <div><b>C</b> 控制 · 上：约束活动如何做的规则</div>
      <div><b>O</b> 输出 · 右：活动产生的结果</div>
      <div><b>M</b> 机制 · 下：执行活动的资源</div>
    </div>
    <h3>读图</h3>
    <ul>
      <li>方框右下角的编号是活动节点号：上下文图为 A-0，其唯一活动为 A0，下一层为 A1、A2…，再下一层为 A11、A12…</li>
      <li>右上角带 <b>＋</b> 的方框有下一层拆解图；双击、右键或选中后按 Enter 打开，页面不会离开当前文件。</li>
      <li>单击活动会展示它的 ICOM，并只让实际进入或离开该活动的那条分支产生流动；共享主干以及到该分支为止的母线保持高亮，越过该分叉点的母线和其他分支不会联动。按 <b>M</b> 或“流动”按钮可让全图持续流动。</li>
      <li>上层边界的箭头在子图中延续；同一输出可以分支，多个输出也可以汇合。</li>
      <li>顶部信息栏给出 used at、作者、项目、日期、版本、状态与上下文；底部信息栏给出节点号、标题与页码。</li>
    </ul>
    <h3>操作</h3>
    <div class="shortcut-grid">
      <kbd>单击</kbd><span>查看活动详情，只让实际进出该活动的分支流动</span>
      <kbd>流标签</kbd><span>高亮这条流；再次点击或点空白处取消</span>
      <kbd>双击 / Enter</kbd><span>在当前 HTML 内打开下一层</span>
      <kbd>右键</kbd><span>直接打开下一层；叶子活动打开菜单</span>
      <kbd>Shift + 右键</kbd><span>操作菜单：拆解图、详情、复制编号、返回上层</span>
      <kbd>M</kbd><span>全图流动效果</span>
      <kbd>G</kbd><span>层级树</span>
      <kbd>F / 0</kbd><span>适应窗口</span>
      <kbd>T</kbd><span>切换明暗主题</span>
      <kbd>?</kbd><span>打开本说明</span>
    </div>
    <h3>模型</h3>
    <ul>
      <li>项目：${escapeXml(model.meta.project || '—')} · 作者：${escapeXml(model.meta.author || '—')} · 状态：${escapeXml(model.meta.status || 'DRAFT')} · 日期：${escapeXml(model.meta.date || '—')}</li>
      ${model.meta.purpose ? `<li>目的：${escapeXml(model.meta.purpose)}</li>` : ''}
      ${model.meta.viewpoint ? `<li>观点：${escapeXml(model.meta.viewpoint)}</li>` : ''}
      <li>共 ${summary.pages.length} 张图 · ${summary.counts.activities} 个活动 · ${model.meta.depth} 层 · 单个 HTML</li>
    </ul>
  </div>
</div>

<div class="modal" id="status-modal" hidden>
  <div class="modal-backdrop"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="status-title">
    <button type="button" class="dialog-close" data-close-status aria-label="关闭">×</button>
    <div id="status-panel"></div>
  </div>
</div>

${templates}

<script type="application/json" id="idef0-bundle-data">${serializeJson(data)}</script>
<script>
${BUNDLE_JS}
</script>
</body>
</html>
`;
}
