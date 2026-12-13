// Compose one standalone HTML reader page for an IDEF0 sheet.

import { PAGE_CSS } from './page-css.mjs';
import { PAGE_JS } from './page-js.mjs';
import { STATUS_INFO } from './model.mjs';
import { renderSvg, escapeXml } from './svg.mjs';

export function buildPageData(diagram, model, layout, options = {}) {
  const hrefFor = options.hrefForPage ?? ((page) => page.page);
  const includeTree = options.includeTree !== false;
  const activities = diagram.activities.map((activity) => {
    const ports = {};
    for (const kind of ['input', 'control', 'output', 'mechanism']) {
      const key = `${kind}s`;
      const list = activity.ports[key] ?? [];
      ports[kind] = list.map((port) => {
        const links = [];
        for (const flow of diagram.flows) {
          if (flow.to.activity === activity && flow.to.port === port) {
            if (flow.from.boundary) links.push(`来自上层边界 · ${kindTitle(flow.from.port.kind)}`);
            else links.push(`来自 ${flow.from.activity.number} · ${flow.from.port.label}`);
          }
          if (flow.from.activity === activity && flow.from.port === port) {
            if (flow.to.boundary) links.push('输出到上层边界');
            else links.push(`去往 ${flow.to.activity.number} · ${flow.to.port.label}`);
          }
        }
        return { id: port.id, label: port.label, note: port.note, links };
      });
    }
    return {
      id: activity.id,
      number: activity.number,
      label: activity.label,
      note: activity.note,
      page: activity.decomposition ? hrefFor(activity.decomposition) : null,
      pageNode: activity.decomposition ? activity.decomposition.node : null,
      ports,
    };
  });

  const pageHref = (page) => hrefFor(page);

  return {
    schema: 'idef0-page/1',
    file: diagram.page,
    node: diagram.node,
    title: diagram.title,
    note: diagram.note,
    modelTitle: model.meta.title,
    statusInfo: STATUS_INFO,
    meta: {
      project: model.meta.project,
      author: model.meta.author,
      date: model.meta.date,
      status: model.meta.status,
      statusHistory: model.meta.statusHistory,
      revision: model.meta.revision,
      purpose: model.meta.purpose,
      viewpoint: model.meta.viewpoint,
      theme: model.meta.theme,
      themeToggle: model.meta.themeToggle,
    },
    crumbs: (diagram.crumbs ?? []).map((crumb) => {
      const crumbPage = model.pageByFile.get(crumb.file);
      const href = crumbPage ? pageHref(crumbPage) : crumb.file;
      return {
        node: crumb.node,
        title: crumb.title,
        file: href,
        href,
        current: Boolean(crumb.current),
      };
    }),
    parent: diagram.parentPage
      ? { file: pageHref(diagram.parentPage), href: pageHref(diagram.parentPage), node: diagram.parentPage.node, title: diagram.parentPage.title }
      : null,
    tree: includeTree ? model.pages.map((page) => ({
      node: page.node,
      title: page.title,
      file: pageHref(page),
      href: pageHref(page),
      depth: page.depth,
      current: page.page === diagram.page,
      activities: page.activities.length,
      decomposed: page.activities.filter((activity) => activity.decomposition).length,
    })) : [],
    stats: {
      pages: model.pages.length,
      activities: model.activities.length - 1,
      diagrams: model.pages.length - 1,
    },
    layout: {
      width: layout.width,
      height: layout.height,
      activities: layout.boxes.length,
      flows: diagram.flows.length,
    },
    activities,
  };
}

function kindTitle(kind) {
  return { input: '输入', control: '控制', output: '输出', mechanism: '机制' }[kind] ?? kind;
}

function renderCrumbs(crumbs) {
  return crumbs.map((crumb, index) => {
    const separator = index > 0 ? '<span class="crumb-sep">/</span>' : '';
    if (crumb.current) {
      return `${separator}<span class="crumb is-current"><span class="crumb-node">${escapeXml(crumb.node)}</span>${escapeXml(crumb.title)}</span>`;
    }
    const href = escapeXml(crumb.file);
    return `${separator}<a class="crumb" href="${href}"><span class="crumb-node">${escapeXml(crumb.node)}</span>${escapeXml(crumb.title)}</a>`;
  }).join('');
}

function serializeJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
}

export function renderPage({ diagram, model, layout, svg }) {
  const pageData = buildPageData(diagram, model, layout);
  const locale = model.meta.locale || 'zh-CN';
  const theme = model.meta.theme === 'auto' ? 'dark' : model.meta.theme;
  const defaultTheme = model.meta.theme === 'auto' ? 'auto' : theme;
  const pageTitle = `${diagram.node} · ${diagram.title}`;

  return `<!doctype html>
<html lang="${escapeXml(locale)}" data-theme="${escapeXml(theme)}" data-default-theme="${escapeXml(defaultTheme)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeXml(pageTitle)} — IDEF0</title>
<meta name="description" content="${escapeXml(`${model.meta.title} · ${diagram.title}。IDEF0 功能分解图，双击活动打开下一层拆解。`)}">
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
    <nav class="crumbs" aria-label="层级导航">${renderCrumbs(pageData.crumbs)}</nav>
    <span class="node-chip" title="当前图节点">${escapeXml(diagram.node)}</span>
    <div class="tools">
      <button type="button" class="tool" data-action="tree" title="层级树 (G)">层级</button>
      <button type="button" class="tool" data-action="motion" title="箭头流动效果 (M)" aria-pressed="false">流动</button>
      <button type="button" class="tool" data-action="theme" title="切换主题 (T)">主题</button>
      <button type="button" class="tool" data-action="print" title="打印当前页">打印</button>
      <button type="button" class="tool" data-action="help" title="读图说明 (?)">说明</button>
    </div>
  </header>

  <main class="workspace">
    <section class="stage" aria-label="IDEF0 图">
${svg}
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
    <span class="status-text"></span>
  </footer>
</div>

<div class="menu" id="context-menu" role="menu" hidden>
  <div class="menu-title">活动</div>
  <button type="button" data-menu="open" role="menuitem">打开拆解图</button>
  <button type="button" data-menu="details" role="menuitem">查看详情</button>
  <button type="button" data-menu="copy" role="menuitem">复制活动编号</button>
  <button type="button" data-menu="parent" role="menuitem">返回上层图</button>
</div>

<aside class="drawer" id="tree-drawer" aria-hidden="true" aria-label="层级树">
  <h2>层级树 · ${pageData.stats.pages} 张图</h2>
  <ul class="tree-list"></ul>
  <button type="button" class="btn" data-close-drawer style="margin-top:12px">关闭</button>
</aside>

<div class="modal" id="help-modal" hidden>
  <div class="modal-backdrop"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
    <button type="button" class="dialog-close" data-close-modal aria-label="关闭">×</button>
    <h2 id="help-title">IDEF0 读图与操作</h2>
    <p class="lead">${escapeXml(model.meta.title)} · 功能分解模型。每个方框是一个功能活动，四边箭头表示它的 ICOM 接口。</p>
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
      <li>右上角带 <b>＋</b> 的方框有下一层拆解图；双击、右键或选中后按 Enter 打开；Shift+右键可打开操作菜单。</li>
      <li>上层边界的箭头应当在子图中延续；同一输出可以分支给多个活动，多个输出也可以汇合为同一输入。</li>
      <li>顶部信息栏给出 used at、作者、项目、日期、版本、状态与上下文；底部信息栏给出节点号、标题与页码；页面底部图例说明四种箭头角色。</li>
    </ul>
    <h3>操作</h3>
    <div class="shortcut-grid">
      <kbd>单击</kbd><span>查看活动详情，只让实际进出该活动的分支流动</span>
      <kbd>流标签</kbd><span>高亮这条流；再次点击或点空白处取消</span>
      <kbd>M</kbd><span>切换全图流动效果</span>
      <kbd>双击 / Enter</kbd><span>打开下一层拆解图</span>
      <kbd>右键</kbd><span>打开下一层拆解图（可拆解活动）；叶子活动打开菜单</span>
      <kbd>Shift + 右键</kbd><span>操作菜单：拆解图、详情、复制编号、返回上层</span>
      <kbd>滚轮 / + −</kbd><span>以光标为中心缩放</span>
      <kbd>拖拽</kbd><span>平移画布</span>
      <kbd>F / 0</kbd><span>适应窗口</span>
      <kbd>G</kbd><span>层级树</span>
      <kbd>T</kbd><span>切换明暗主题</span>
      <kbd>?</kbd><span>打开本说明</span>
    </div>
    <h3>模型</h3>
    <ul>
      <li>项目：${escapeXml(model.meta.project || '—')} · 作者：${escapeXml(model.meta.author || '—')} · 状态：${escapeXml(model.meta.status || 'DRAFT')} · 日期：${escapeXml(model.meta.date || '—')}</li>
      ${model.meta.purpose ? `<li>目的：${escapeXml(model.meta.purpose)}</li>` : ''}
      ${model.meta.viewpoint ? `<li>观点：${escapeXml(model.meta.viewpoint)}</li>` : ''}
      <li>共 ${pageData.stats.pages} 张图 · ${pageData.stats.activities} 个活动 · ${model.meta.depth} 层</li>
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

<script type="application/json" id="idef0-page-data">${serializeJson(pageData)}</script>
<script>
${PAGE_JS}
</script>
</body>
</html>
`;
}
