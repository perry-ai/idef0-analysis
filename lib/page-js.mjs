/* Standalone IDEF0 reader behaviour. No external assets or network access. */
export const PAGE_JS = String.raw`
(function () {
  'use strict';
  var dataEl = document.getElementById('idef0-page-data');
  if (!dataEl) return;
  var DATA = JSON.parse(dataEl.textContent);
  var root = document.documentElement;
  var svg = document.querySelector('.diagram');
  var stage = document.querySelector('.stage');
  var viewport = document.getElementById('viewport');
  var inspector = document.querySelector('.inspector');
  var menu = document.getElementById('context-menu');
  var drawer = document.getElementById('tree-drawer');
  var modal = document.getElementById('help-modal');
  var zoomLabel = document.querySelector('.zoom-level');
  var sheet = { w: parseFloat(svg.getAttribute('data-sheet-width')) || 1200, h: parseFloat(svg.getAttribute('data-sheet-height')) || 700 };
  var view = { x: 0, y: 0, s: 1, w: 0, h: 0, base: 1 };
  var selected = null;
  var highlightedFlowId = null;
  var menuActivity = null;
  var drag = null;
  var suppressClick = false;
  var byId = {};
  DATA.activities.forEach(function (activity) { byId[activity.id] = activity; });

  function text(value) { return document.createTextNode(String(value == null ? '' : value)); }
  function el(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.appendChild(text(value));
    return node;
  }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  /* ---------- theme ---------- */
  function currentTheme() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }
  function setTheme(theme, remember) {
    root.setAttribute('data-theme', theme);
    if (remember) { try { localStorage.setItem('idef0-theme', theme); } catch (error) {} }
  }
  var themeButton = document.querySelector('[data-action="theme"]');
  if (DATA.meta.themeToggle === false && themeButton) themeButton.hidden = true;
  if (themeButton) themeButton.addEventListener('click', function () {
    setTheme(currentTheme() === 'dark' ? 'light' : 'dark', true);
  });
  var motionButton = document.querySelector('[data-action="motion"]');
  var liveMotion = false;
  try { liveMotion = localStorage.getItem('idef0-motion') === 'live'; } catch (error) {}
  function splitList(value) {
    return (value || '').split(/\s+/).filter(Boolean);
  }
  function flowMatchesSelection(flow, id) {
    if (!id) return false;
    if (flow.getAttribute('data-flow-from') === id || flow.getAttribute('data-flow-to') === id) return true;
    var targets = splitList(flow.getAttribute('data-flow-targets'));
    var sources = splitList(flow.getAttribute('data-flow-sources'));
    return targets.indexOf(id) !== -1 || sources.indexOf(id) !== -1;
  }
  function applyMotion() {
    var id = selected ? selected.getAttribute('data-activity-id') : '';
    var activityFocus = Boolean(id) && !highlightedFlowId;
    var flowElements = {};
    Array.prototype.forEach.call(document.querySelectorAll('.flow'), function (flow) {
      var flowSelected = Boolean(highlightedFlowId && flow.getAttribute('data-flow-id') === highlightedFlowId);
      var match = Boolean(liveMotion || flowSelected || flowMatchesSelection(flow, id));
      flow.classList.toggle('is-active', match);
      flowElements[flow.getAttribute('data-flow-id')] = flow;
      var from = flow.getAttribute('data-flow-from') || '';
      var to = flow.getAttribute('data-flow-to') || '';
      var mode = flow.getAttribute('data-flow-mode') || 'single';
      var targets = splitList(flow.getAttribute('data-flow-targets'));
      var sources = splitList(flow.getAttribute('data-flow-sources'));
      var sourceSelected = Boolean(id) && (from === id || sources.indexOf(id) !== -1);
      var targetSelected = Boolean(id) && (to === id || targets.indexOf(id) !== -1);
      Array.prototype.forEach.call(flow.querySelectorAll('.flow-segment'), function (segment) {
        var active = Boolean(liveMotion || flowSelected);
        if (!active && match) {
          var role = segment.getAttribute('data-segment-role');
          var segmentTargets = splitList(segment.getAttribute('data-segment-targets'));
          var segmentSources = splitList(segment.getAttribute('data-segment-sources'));
          if (role === 'branch' || role === 'bus') {
            if (mode === 'fanout') {
              if (sourceSelected) active = true;
              else if (targetSelected) active = segmentTargets.indexOf(id) !== -1;
            } else if (mode === 'join') {
              if (sourceSelected) active = segmentSources.indexOf(id) !== -1;
              else if (targetSelected) active = true;
            } else {
              active = true;
            }
          } else {
            active = true;
          }
        }
        segment.classList.toggle('is-active', active);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.activity'), function (node) {
      var focused = Boolean(selected) && node === selected;
      node.classList.toggle('is-focused', focused);
      if (focused) node.setAttribute('aria-pressed', 'true');
      else node.removeAttribute('aria-pressed');
    });
    var selectedFlow = highlightedFlowId ? flowElements[highlightedFlowId] : null;
    var selectedGroup = selectedFlow ? (selectedFlow.getAttribute('data-flow-group') || '') : '';
    Array.prototype.forEach.call(document.querySelectorAll('.flow-label-group'), function (group) {
      var on = Boolean(highlightedFlowId && (group.getAttribute('data-flow-id') === highlightedFlowId
        || (selectedGroup && group.getAttribute('data-flow-group') === selectedGroup)));
      group.classList.toggle('is-flow-selected', on);
      var flow = flowElements[group.getAttribute('data-flow-id')];
      group.classList.toggle('is-activity-flow-label', Boolean(activityFocus && flow && flow.classList.contains('is-active')));
      group.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (svg) {
      svg.classList.toggle('has-flow-focus', Boolean(highlightedFlowId));
      svg.classList.toggle('has-activity-focus', activityFocus);
    }
    if (motionButton) {
      motionButton.classList.toggle('is-on', liveMotion);
      motionButton.setAttribute('aria-pressed', liveMotion ? 'true' : 'false');
    }
  }
  if (motionButton) motionButton.addEventListener('click', function () {
    liveMotion = !liveMotion;
    try { localStorage.setItem('idef0-motion', liveMotion ? 'live' : 'selection'); } catch (error) {}
    applyMotion();
  });

  /* ---------- viewport ---------- */
  // The SVG keeps its authored viewBox so printing and no-JS readers see the
  // whole sheet. Pan/zoom is a transform on the inner group in user units;
  // the SVG's own meet scaling supplies the "fit" baseline.
  function stageSize() {
    var svgRect = svg.getBoundingClientRect();
    var stageRect = stage.getBoundingClientRect();
    view.w = Math.max(320, Math.round(svgRect.width || stageRect.width));
    view.h = Math.max(240, Math.round(svgRect.height || stageRect.height));
    view.base = Math.min(view.w / sheet.w, view.h / sheet.h);
  }
  function sheetOrigin() {
    var rect = svg.getBoundingClientRect();
    return {
      left: rect.left + (rect.width - sheet.w * view.base) / 2,
      top: rect.top + (rect.height - sheet.h * view.base) / 2
    };
  }
  function apply() {
    viewport.setAttribute('transform', 'translate(' + view.x + ' ' + view.y + ') scale(' + view.s + ')');
    if (zoomLabel) zoomLabel.textContent = Math.round(view.s * 100) + '%';
  }
  function fit() {
    view.s = 1;
    view.x = 0;
    view.y = 0;
    apply();
  }
  function zoomAt(factor, clientX, clientY) {
    var next = clamp(view.s * factor, 0.2, 4);
    if (Math.abs(next - view.s) < 0.0001) return;
    var origin = sheetOrigin();
    var ux = (clientX - origin.left) / view.base;
    var uy = (clientY - origin.top) / view.base;
    view.x = ux - (ux - view.x) * (next / view.s);
    view.y = uy - (uy - view.y) * (next / view.s);
    view.s = next;
    apply();
  }
  function resetView() {
    stageSize();
    fit();
  }
  stageSize();
  fit();
  window.addEventListener('resize', function () {
    stageSize();
    apply();
  });

  stage.addEventListener('wheel', function (event) {
    event.preventDefault();
    zoomAt(Math.exp(-event.deltaY * 0.0014), event.clientX, event.clientY);
  }, { passive: false });

  svg.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return;
    var activity = event.target.closest && event.target.closest('.activity');
    if (activity) return;
    if (event.target.closest && event.target.closest('.flow-label-group')) return;
    if (event.target.closest && event.target.closest('a,button')) return;
    drag = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false };
    suppressClick = false;
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-panning');
  });
  svg.addEventListener('pointermove', function (event) {
    if (!drag) return;
    var dx = event.clientX - drag.x;
    var dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    view.x = drag.vx + dx / view.base;
    view.y = drag.vy + dy / view.base;
    apply();
  });
  function endDrag(event) {
    if (!drag) return;
    suppressClick = drag.moved;
    drag = null;
    svg.classList.remove('is-panning');
    try { svg.releasePointerCapture(event.pointerId); } catch (error) {}
  }
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  function stageCenter() {
    var rect = stage.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  document.querySelector('[data-action="zoom-in"]').addEventListener('click', function () {
    var center = stageCenter();
    zoomAt(1.2, center.x, center.y);
  });
  document.querySelector('[data-action="zoom-out"]').addEventListener('click', function () {
    var center = stageCenter();
    zoomAt(1 / 1.2, center.x, center.y);
  });
  document.querySelector('[data-action="zoom-fit"]').addEventListener('click', resetView);

  /* ---------- selection + inspector ---------- */
  function clearSelection() {
    if (selected) selected.classList.remove('is-selected');
    selected = null;
    highlightedFlowId = null;
    applyMotion();
  }
  function findActivity(id) { return byId[id] || null; }
  function icomSection(kind, title, letter, ports) {
    var section = el('section');
    var head = el('h3');
    head.appendChild(el('span', 'dot ' + kind));
    head.appendChild(text(title));
    var badge = el('em', null, letter);
    head.appendChild(badge);
    section.appendChild(head);
    var list = el('ul');
    if (!ports || !ports.length) {
      var empty = el('li', 'empty', '（无）');
      list.appendChild(empty);
    } else {
      ports.forEach(function (port) {
        var item = el('li');
        item.appendChild(text(port.label || port.id));
        if (port.note) item.appendChild(el('span', 'muted', ' — ' + port.note));
        var links = port.links || [];
        if (links.length) {
          var linkRow = el('span', 'links');
          links.forEach(function (link) { linkRow.appendChild(el('span', null, link)); });
          item.appendChild(linkRow);
        }
        list.appendChild(item);
      });
    }
    section.appendChild(list);
    return section;
  }
  function renderInspector(activity) {
    inspector.textContent = '';
    var head = el('div', 'inspector-head');
    head.appendChild(el('span', 'inspector-node', activity.number));
    var headText = el('div');
    headText.appendChild(el('h2', null, activity.label));
    headText.appendChild(el('p', 'sub', activity.page ? '可拆解 · 下一层 ' + activity.pageNode : '叶子活动 · 无下一层'));
    head.appendChild(headText);
    var close = el('button', 'inspector-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭详情');
    close.addEventListener('click', closeInspector);
    head.appendChild(close);
    inspector.appendChild(head);

    var body = el('div', 'inspector-body');
    if (activity.note) body.appendChild(el('p', 'inspector-note', activity.note));
    if (activity.page) {
      var open = el('button', 'btn primary');
      open.type = 'button';
      open.appendChild(text('打开 ' + activity.pageNode + ' 拆解图'));
      var arrow = el('span', null, '→');
      open.appendChild(arrow);
      open.addEventListener('click', function () { location.href = activity.page; });
      body.appendChild(open);
      body.appendChild(el('p', 'hint', '双击活动、右键菜单或 Enter 也可以打开下一层。'));
    } else {
      body.appendChild(el('p', 'hint', '该活动没有下一层拆解；ICOM 箭头说明了它所需的输入、控制、机制与产生的输出。'));
    }
    var ports = activity.ports || {};
    var grid = el('div', 'icom');
    grid.appendChild(icomSection('in', '输入', 'I', ports.input));
    grid.appendChild(icomSection('ctrl', '控制', 'C', ports.control));
    grid.appendChild(icomSection('out', '输出', 'O', ports.output));
    grid.appendChild(icomSection('mech', '机制', 'M', ports.mechanism));
    body.appendChild(grid);
    inspector.appendChild(body);
    inspector.setAttribute('data-open', 'true');
    inspector.setAttribute('aria-hidden', 'false');
  }
  function select(activityEl) {
    if (selected === activityEl) { closeInspector(); return; }
    clearSelection();
    selected = activityEl;
    activityEl.classList.add('is-selected');
    var activity = findActivity(activityEl.getAttribute('data-activity-id'));
    if (activity) renderInspector(activity);
    applyMotion();
  }
  function selectFlow(flowId) {
    if (!flowId) return;
    if (highlightedFlowId === flowId) { clearSelection(); return; }
    if (selected) selected.classList.remove('is-selected');
    selected = null;
    inspector.setAttribute('data-open', 'false');
    inspector.setAttribute('aria-hidden', 'true');
    highlightedFlowId = flowId;
    hideMenu();
    applyMotion();
  }
  function closeInspector() {
    inspector.setAttribute('data-open', 'false');
    inspector.setAttribute('aria-hidden', 'true');
    clearSelection();
  }
  document.querySelectorAll('.inspector').forEach(function (panel) {
    panel.addEventListener('pointerdown', function (event) { event.stopPropagation(); });
  });

  function openActivity(activityEl) {
    var page = activityEl.getAttribute('data-page');
    if (page) location.href = page;
    else select(activityEl);
  }

  Array.prototype.forEach.call(document.querySelectorAll('.activity'), function (activityEl) {
    activityEl.addEventListener('click', function (event) {
      event.stopPropagation();
      if (suppressClick) { suppressClick = false; return; }
      select(activityEl);
    });
    activityEl.addEventListener('dblclick', function (event) {
      event.preventDefault();
      openActivity(activityEl);
    });
    activityEl.addEventListener('contextmenu', function (event) {
      event.preventDefault();
      var page = activityEl.getAttribute('data-page');
      // The drill-down contract treats a plain right click like a double click.
      // Shift+right-click (or right-click on a leaf) opens the action menu.
      if (page && !event.shiftKey) { location.href = page; return; }
      showMenu(event.clientX, event.clientY, activityEl);
    });
    activityEl.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openActivity(activityEl);
      } else if (event.key === 'Escape') {
        closeInspector();
      }
    });
    activityEl.addEventListener('focus', function () {
      if (!selected) select(activityEl);
    });
  });

  stage.addEventListener('click', function (event) {
    if (suppressClick) { suppressClick = false; return; }
    var labelEl = event.target.closest && event.target.closest('.flow-label-group');
    if (labelEl) {
      selectFlow(labelEl.getAttribute('data-flow-id'));
      return;
    }
    if (event.target.closest && event.target.closest('.activity')) return;
    closeInspector();
    hideMenu();
  });
  stage.addEventListener('keydown', function (event) {
    var labelEl = event.target.closest && event.target.closest('.flow-label-group');
    if (labelEl && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectFlow(labelEl.getAttribute('data-flow-id'));
      return;
    }
    if (event.key === 'Escape') {
      closeInspector();
      hideMenu();
    }
  });

  /* ---------- context menu ---------- */
  function showMenu(x, y, activityEl) {
    menuActivity = activityEl;
    var activity = findActivity(activityEl.getAttribute('data-activity-id'));
    if (!activity) return;
    menu.querySelector('.menu-title').textContent = activity.number + ' · ' + activity.label;
    var open = menu.querySelector('[data-menu="open"]');
    open.disabled = !activity.page;
    open.textContent = activity.page ? '打开 ' + activity.pageNode + ' 拆解图' : '没有下一层拆解';
    var back = menu.querySelector('[data-menu="parent"]');
    back.disabled = !DATA.parent;
    menu.hidden = false;
    var rect = menu.getBoundingClientRect();
    menu.style.left = clamp(x, 8, window.innerWidth - rect.width - 8) + 'px';
    menu.style.top = clamp(y, 8, window.innerHeight - rect.height - 8) + 'px';
  }
  function hideMenu() {
    menu.hidden = true;
    menuActivity = null;
  }
  menu.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-menu]');
    if (!button || button.disabled || !menuActivity) return;
    var action = button.getAttribute('data-menu');
    var activity = findActivity(menuActivity.getAttribute('data-activity-id'));
    if (action === 'open' && activity && activity.page) location.href = activity.page;
    else if (action === 'details') { select(menuActivity); hideMenu(); }
    else if (action === 'copy' && activity) { copyText(activity.number, button); return; }
    else if (action === 'parent' && DATA.parent) location.href = DATA.parent.file;
    hideMenu();
  });
  menu.addEventListener('pointerdown', function (event) { event.stopPropagation(); });
  document.addEventListener('pointerdown', function (event) {
    if (!menu.hidden && !menu.contains(event.target)) hideMenu();
    if (drawer.getAttribute('data-open') === 'true' && !drawer.contains(event.target) && !(event.target.closest && event.target.closest('[data-action="tree"]'))) closeDrawer();
  });
  function copyText(value, button) {
    var done = function () {
      var previous = button.textContent;
      button.textContent = '已复制 ' + value;
      setTimeout(function () { button.textContent = previous; }, 900);
    };
    var fallback = function () {
      try {
        var area = document.createElement('textarea');
        area.value = value;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var copied = document.execCommand && document.execCommand('copy');
        document.body.removeChild(area);
        if (copied) done();
      } catch (error) {}
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(done).catch(fallback);
    } else {
      fallback();
    }
  }

  /* ---------- tree drawer ---------- */
  function buildTree() {
    var list = drawer.querySelector('.tree-list');
    DATA.tree.forEach(function (page) {
      var item = el('li');
      var link = el('a', 'tree-link' + (page.current ? ' is-current' : ''));
      link.href = page.file;
      var indent = el('span', 'tree-indent');
      indent.style.width = (page.depth * 14) + 'px';
      link.appendChild(indent);
      link.appendChild(el('span', 'tree-node', page.node));
      link.appendChild(el('span', 'tree-title', page.title));
      link.appendChild(el('span', 'tree-count', page.activities + ' 活动'));
      item.appendChild(link);
      list.appendChild(item);
    });
  }
  function openDrawer() {
    drawer.setAttribute('data-open', 'true');
    drawer.setAttribute('aria-hidden', 'false');
  }
  function closeDrawer() {
    drawer.setAttribute('data-open', 'false');
    drawer.setAttribute('aria-hidden', 'true');
  }
  drawer.querySelectorAll('[data-close-drawer]').forEach(function (button) {
    button.addEventListener('click', closeDrawer);
  });
  buildTree();

  /* ---------- status rail (read-only) ---------- */
  var statusModal = document.getElementById('status-modal');
  var statusPanel = document.getElementById('status-panel');
  var STATUS_ORDER = ['WORKING', 'DRAFT', 'RECOMMENDED', 'PUBLICATION'];
  function statusHistory() {
    return Array.isArray(DATA.meta && DATA.meta.statusHistory) ? DATA.meta.statusHistory : [];
  }
  function openStatus(status) {
    if (!statusModal || !statusPanel) return;
    statusPanel.textContent = '';
    var current = String((DATA.meta && DATA.meta.status) || 'DRAFT').toUpperCase();
    var info = (DATA.statusInfo && DATA.statusInfo[status]) || {};
    var currentInfo = (DATA.statusInfo && DATA.statusInfo[current]) || {};
    var title = el('h2', null, '状态 · ' + status + ' · ' + (info.title || ''));
    title.id = 'status-title';
    statusPanel.appendChild(title);
    statusPanel.appendChild(el('p', 'lead', info.definition || ''));
    var rail = el('div', 'status-rail');
    STATUS_ORDER.forEach(function (name) {
      var chip = el('span', 'status-rail-item' + (name === current ? ' is-current' : '') + (name === status ? ' is-viewed' : ''), name);
      rail.appendChild(chip);
    });
    statusPanel.appendChild(rail);
    var facts = el('div', 'status-facts');
    facts.appendChild(el('p', null, '当前状态：' + current));
    facts.appendChild(el('p', null, '当前下一步：' + (currentInfo.next || '—')));
    facts.appendChild(el('p', null, '修订：' + ((DATA.meta && DATA.meta.revision) || 1)));
    statusPanel.appendChild(facts);
    statusPanel.appendChild(el('h3', null, '状态历史'));
    var history = statusHistory();
    if (!history.length) {
      statusPanel.appendChild(el('p', 'hint', '尚无状态变更记录。阅读器只展示状态，请在 CLI 用 idef0 status 推进。'));
    } else {
      var list = el('ul', 'status-history');
      history.forEach(function (entry) {
        var item = el('li');
        item.appendChild(el('span', 'status-when', entry.at || '—'));
        item.appendChild(el('span', 'status-move', (entry.from || '—') + ' → ' + entry.to));
        item.appendChild(el('span', 'status-by', entry.by || '—'));
        item.appendChild(el('span', 'status-note', entry.note || ''));
        list.appendChild(item);
      });
      statusPanel.appendChild(list);
    }
    statusPanel.appendChild(el('p', 'hint', '阅读器是只读产物，不会在这里改状态；请在 CLI 用 idef0 status 推进并写回模型 JSON。'));
    statusModal.hidden = false;
  }
  function closeStatus() {
    if (statusModal) statusModal.hidden = true;
  }
  if (statusModal) {
    statusModal.querySelector('.modal-backdrop').addEventListener('click', closeStatus);
    statusModal.querySelectorAll('[data-close-status]').forEach(function (button) {
      button.addEventListener('click', closeStatus);
    });
    document.addEventListener('click', function (event) {
      var chip = event.target.closest && event.target.closest('.status-chip');
      if (!chip) return;
      event.stopPropagation();
      openStatus(chip.getAttribute('data-status'));
    }, true);
    document.addEventListener('keydown', function (event) {
      var chip = event.target.closest && event.target.closest('.status-chip');
      if (chip && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        event.stopPropagation();
        openStatus(chip.getAttribute('data-status'));
      }
      if (event.key === 'Escape') closeStatus();
    });
  }

  /* ---------- help modal ---------- */
  function openModal() {
    modal.hidden = false;
    var close = modal.querySelector('.dialog-close');
    if (close) close.focus();
  }
  function closeModal() { modal.hidden = true; }
  modal.querySelector('.modal-backdrop').addEventListener('click', closeModal);
  modal.querySelectorAll('[data-close-modal]').forEach(function (button) {
    button.addEventListener('click', closeModal);
  });

  /* ---------- header actions ---------- */
  var actions = {
    tree: function () { if (drawer.getAttribute('data-open') === 'true') closeDrawer(); else openDrawer(); },
    help: openModal,
    print: function () { window.print(); }
  };
  Object.keys(actions).forEach(function (name) {
    var button = document.querySelector('[data-action="' + name + '"]');
    if (button) button.addEventListener('click', actions[name]);
  });

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', function (event) {
    var target = event.target;
    var typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (typing) return;
    if (event.key === 'Escape') {
      closeModal(); hideMenu(); closeDrawer(); closeInspector();
    } else if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      if (event.key === '?' || event.key === 'h' || event.key === 'H') { event.preventDefault(); openModal(); }
      else if (event.key === 'g' || event.key === 'G') { event.preventDefault(); actions.tree(); }
      else if (event.key === 'm' || event.key === 'M') { event.preventDefault(); if (motionButton) motionButton.click(); }
      else if (event.key === 't' || event.key === 'T') { event.preventDefault(); if (themeButton) themeButton.click(); }
      else if (event.key === 'f' || event.key === 'F' || event.key === '0') { event.preventDefault(); resetView(); }
      else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        var plus = stageCenter();
        zoomAt(1.2, plus.x, plus.y);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        var minus = stageCenter();
        zoomAt(1 / 1.2, minus.x, minus.y);
      }
    }
  });

  /* ---------- print ---------- */
  var printState = null;
  window.addEventListener('beforeprint', function () {
    printState = viewport.getAttribute('transform');
    viewport.setAttribute('transform', 'translate(0 0) scale(1)');
  });
  window.addEventListener('afterprint', function () {
    if (!printState) return;
    viewport.setAttribute('transform', printState);
    printState = null;
  });

  /* ---------- deep link ---------- */
  if (location.hash) {
    var wanted = location.hash.slice(1);
    var match = DATA.activities.filter(function (activity) { return activity.number === wanted; })[0];
    if (match) {
      var node = document.querySelector('[data-activity-id="' + match.id + '"]');
      if (node) select(node);
    }
  }

  applyMotion();
  document.querySelector('.status-text').textContent = DATA.modelTitle + ' · 共 ' + DATA.stats.pages + ' 张图 / ' + DATA.stats.activities + ' 个活动';
})();
`;
