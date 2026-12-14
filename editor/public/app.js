/* Local IDEF0 editor UI: form-based model editing + rendered preview.
 * The server owns validation/layout/render/build; this file only edits the
 * authored JSON and calls those endpoints. No drag/resize/free routing. */
(function () {
  'use strict';

  var KINDS = [
    { key: 'inputs', kind: 'input', title: '输入', letter: 'I' },
    { key: 'controls', kind: 'control', title: '控制', letter: 'C' },
    { key: 'outputs', kind: 'output', title: '输出', letter: 'O' },
    { key: 'mechanisms', kind: 'mechanism', title: '机制', letter: 'M' },
  ];
  var KIND_BY_KEY = {};
  KINDS.forEach(function (kind) { KIND_BY_KEY[kind.key] = kind; });

  var state = {
    model: null,
    path: '',
    mode: 'server',
    node: 'A-0',
    ownerId: null,
    levels: [],
    statusValues: ['WORKING', 'DRAFT', 'RECOMMENDED', 'PUBLICATION'],
    statusInfo: {},
    statusView: null,
    selectedActivityId: null,
    selectedFlowId: null,
    addForm: null,
    boundaryOpen: false,
    tab: 'model',
    dirty: false,
    busy: false,
    lastSvg: '',
  };
  var activityNumbers = {};

  function $(selector) { return document.querySelector(selector); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function api(path, body) {
    var bridge = window.IDEF0_EDITOR_BRIDGE;
    if (bridge && typeof bridge.request === 'function') {
      try {
        return Promise.resolve(bridge.request(path, body));
      } catch (error) {
        return Promise.reject(error);
      }
    }
    var options = body === undefined ? {} : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    };
    return fetch(path, options).then(function (response) {
      return response.json().catch(function () {
        return { ok: false, error: '服务器返回的不是 JSON（HTTP ' + response.status + '）。' };
      });
    });
  }
  function setStatus(text, tone) {
    var node = $('#status');
    node.textContent = text;
    node.style.color = tone === 'error' ? '#fecaca' : (tone === 'ok' ? '#bbf7d0' : '');
  }
  function markDirty() {
    state.dirty = true;
    $('#dirty').hidden = false;
    setStatus('已修改：点击“渲染”更新预览');
  }
  function isStandalone() { return state.mode === 'standalone'; }
  function applyStandaloneChrome() {
    if (!isStandalone()) return;
    var brand = document.querySelector('.brand strong');
    if (brand) brand.textContent = '编辑器 · 单文件版';
    var save = $('#btn-save');
    if (save) {
      save.textContent = '保存 JSON（下载）';
      save.title = '下载编辑后的 JSON（Ctrl+S）';
    }
    var build = $('#btn-build');
    if (build) {
      build.textContent = '构建 HTML（下载）';
      build.title = '下载由当前渲染引擎生成的单文件 HTML';
    }
    var hint = document.querySelector('.statusbar .hint');
    if (hint) {
      hint.textContent = '单文件模式：校验、布局、预览、状态推进与构建都在浏览器内完成，产物通过下载保存。';
    }
  }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  /* ---------- model access ---------- */
  function contextId() { return state.model.context.id || 'a0'; }
  function portId(port) { return typeof port === 'string' ? port : (port.id || port.label); }
  function portLabel(port) { return typeof port === 'string' ? port : (port.label || port.id); }
  function portNote(port) { return typeof port === 'object' ? (port.note || '') : ''; }
  function allPorts(activity) {
    var out = [];
    KINDS.forEach(function (kind) {
      (activity[kind.key] || []).forEach(function (port) {
        out.push({ port: port, kind: kind.kind, key: kind.key, id: portId(port), label: portLabel(port) });
      });
    });
    return out;
  }
  function findActivity(id, activities) {
    var list = activities || (state.model.context.decomposition ? state.model.context.decomposition.activities : []);
    for (var index = 0; index < (list || []).length; index += 1) {
      var activity = list[index];
      if (activity.id === id) return activity;
      if (activity.decomposition) {
        var nested = findActivity(id, activity.decomposition.activities);
        if (nested) return nested;
      }
    }
    return null;
  }
  function ownerActivity() {
    if (!state.ownerId) return state.model.context;
    if (state.ownerId === contextId()) return state.model.context;
    return findActivity(state.ownerId);
  }
  function currentDecomp() {
    if (!state.ownerId) return null;
    var owner = ownerActivity();
    return owner ? owner.decomposition : null;
  }
  function levelByNode(node) {
    for (var index = 0; index < state.levels.length; index += 1) {
      if (state.levels[index].node === node) return state.levels[index];
    }
    return null;
  }
  function numberFor(id) { return activityNumbers[id] || '—'; }
  function activityById(id) { return findActivity(id); }
  function portFromEndpoint(value) {
    if (!value) return null;
    if (value.charAt(0) === '.') {
      var owner = ownerActivity();
      return allPorts(owner).filter(function (entry) { return entry.id === value.slice(1); })[0] || null;
    }
    var dot = value.indexOf('.');
    if (dot <= 0) return null;
    var activity = findActivity(value.slice(0, dot));
    if (!activity) return null;
    return allPorts(activity).filter(function (entry) { return entry.id === value.slice(dot + 1); })[0] || null;
  }
  function endpointInfo(value) {
    if (!value) return null;
    var dot = value.indexOf('.');
    if (value.charAt(0) === '.') {
      var boundary = portFromEndpoint(value);
      return {
        boundary: true,
        activityId: null,
        activity: null,
        portId: value.slice(1),
        key: boundary ? boundary.key : null,
        kind: boundary ? boundary.kind : '',
        port: boundary ? boundary.port : null,
        label: boundary ? boundary.label : value.slice(1),
      };
    }
    if (dot <= 0) return null;
    var activityId = value.slice(0, dot);
    var portIdValue = value.slice(dot + 1);
    var entry = portFromEndpoint(value);
    return {
      boundary: false,
      activityId: activityId,
      activity: findActivity(activityId),
      portId: portIdValue,
      key: entry ? entry.key : null,
      kind: entry ? entry.kind : '',
      port: entry ? entry.port : null,
      label: entry ? entry.label : portIdValue,
    };
  }
  function endpointText(value) {
    var info = endpointInfo(value);
    if (!info) return value || '—';
    if (info.boundary) {
      var boundaryKind = info.key ? KIND_BY_KEY[info.key] : null;
      return '边界 · ' + (boundaryKind ? boundaryKind.title : '') + '「' + info.label + '」';
    }
    var kindInfo = info.key ? KIND_BY_KEY[info.key] : null;
    var activityName = info.activity ? numberFor(info.activity.id) + ' ' + info.activity.label : info.activityId;
    return activityName + ' · ' + (kindInfo ? kindInfo.title : '端口') + '「' + info.label + '」';
  }
  function endpointActivityId(value) {
    if (!value || value.charAt(0) === '.') return null;
    var dot = value.indexOf('.');
    return dot > 0 ? value.slice(0, dot) : null;
  }

  function currentStatus() {
    return String((state.model.meta && state.model.meta.status) || 'DRAFT').toUpperCase();
  }
  function todayISO() {
    var now = new Date();
    var local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }
  function statusTitle(name) {
    var info = state.statusInfo && state.statusInfo[name];
    return info ? info.title : name;
  }
  function statusDefinition(name) {
    var info = state.statusInfo && state.statusInfo[name];
    return info ? info.definition : '';
  }
  function statusNext(name) {
    var info = state.statusInfo && state.statusInfo[name];
    return info ? info.next : '';
  }
  function lastApproval() {
    var history = Array.isArray(state.model.meta.statusHistory) ? state.model.meta.statusHistory : [];
    var status = currentStatus();
    for (var index = history.length - 1; index >= 0; index -= 1) {
      if (String(history[index].to || '').toUpperCase() === status) return history[index];
    }
    return history[history.length - 1] || null;
  }
  function legalNextStatuses() {
    var map = { WORKING: 'DRAFT', DRAFT: 'RECOMMENDED', RECOMMENDED: 'PUBLICATION', PUBLICATION: 'WORKING' };
    var current = currentStatus();
    var targets = [];
    if (map[current]) targets.push(map[current]);
    if (current !== 'WORKING') targets.push('WORKING');
    return targets;
  }

  function rebuildLevels() {
    activityNumbers = {};
    function walk(decomp, ownerId, node, depth) {
      if (!decomp) return;
      state.levels.push({
        node: node,
        ownerId: ownerId,
        title: decomp.title || ownerId,
        depth: depth,
        activities: (decomp.activities || []).length,
      });
      (decomp.activities || []).forEach(function (activity, index) {
        var number = node === 'A0' ? 'A' + (index + 1) : node + (index + 1);
        activityNumbers[activity.id] = number;
        if (activity.decomposition) walk(activity.decomposition, activity.id, number, depth + 1);
      });
    }
    state.levels = [{ node: 'A-0', ownerId: null, title: state.model.meta.title || 'IDEF0 模型', depth: 0, activities: 1 }];
    activityNumbers[contextId()] = 'A0';
    if (state.model.context.decomposition) walk(state.model.context.decomposition, contextId(), 'A0', 1);
  }

  /* ---------- header / tree / tabs ---------- */
  function renderHeader() {
    $('#model-path').textContent = state.path || '';
    $('#model-path').title = state.path || '';
    $('#level-chip').textContent = state.node;
    $('#dirty').hidden = !state.dirty;
  }
  function renderTree() {
    var tree = $('#tree');
    tree.textContent = '';
    state.levels.forEach(function (level) {
      var button = el('button', 'tree-item');
      button.type = 'button';
      button.setAttribute('data-node', level.node);
      if (level.node === state.node) button.classList.add('is-current');
      var indent = el('span', 'tree-depth');
      indent.style.width = (level.depth * 12) + 'px';
      button.appendChild(indent);
      button.appendChild(el('span', 'tree-node', level.node));
      button.appendChild(el('span', 'tree-title', level.title));
      button.appendChild(el('span', 'count', String(level.activities)));
      button.addEventListener('click', function () { gotoLevel(level.node); });
      tree.appendChild(button);
    });
    $('#tree-count').textContent = state.levels.length + ' 张图';
  }
  function renderTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-tab') === state.tab);
    });
  }
  function gotoLevel(node, selectedActivityId) {
    var level = levelByNode(node);
    if (!level) return;
    state.node = level.node;
    state.ownerId = level.ownerId;
    state.selectedActivityId = selectedActivityId || null;
    state.selectedFlowId = null;
    state.addForm = null;
    state.boundaryOpen = false;
    state.tab = selectedActivityId || level.node !== 'A-0' ? 'activity' : 'model';
    renderHeader();
    renderTree();
    renderTabs();
    renderPanel();
    if (selectedActivityId) scrollToActivityDetail();
    if (window.history && history.replaceState) {
      history.replaceState(null, '', '?node=' + encodeURIComponent(level.node));
    }
    preview();
  }

  /* ---------- reusable form pieces ---------- */
  function textField(label, object, key, options) {
    var settings = options || {};
    var wrap = el('label', 'field');
    wrap.appendChild(el('span', null, label));
    var input = settings.multiline ? el('textarea') : el('input');
    if (!settings.multiline) input.type = 'text';
    input.value = object[key] == null ? '' : object[key];
    if (settings.placeholder) input.placeholder = settings.placeholder;
    input.addEventListener('input', function () {
      object[key] = input.value;
      markDirty();
    });
    wrap.appendChild(input);
    return wrap;
  }
  function readonlyField(label, value) {
    var wrap = el('label', 'field');
    wrap.appendChild(el('span', null, label));
    var input = el('input');
    input.type = 'text';
    input.value = value;
    input.readOnly = true;
    wrap.appendChild(input);
    return wrap;
  }
  function button(label, className, onClick) {
    var node = el('button', 'btn' + (className ? ' ' + className : ''), label);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }
  function allPortIds(activity) {
    var ids = {};
    allPorts(activity).forEach(function (entry) { ids[entry.id] = true; });
    return ids;
  }
  function nextPortId(activity) {
    var ids = allPortIds(activity);
    var counter = 1;
    while (ids['p' + counter]) counter += 1;
    return 'p' + counter;
  }
  function nextActivityId(decomp) {
    var ids = {};
    (decomp.activities || []).forEach(function (activity) { ids[activity.id] = true; });
    var counter = 1;
    while (ids['act-' + counter]) counter += 1;
    return 'act-' + counter;
  }

  /* ---------- panels ---------- */
  function renderPanel() {
    renderTabs();
    var panel = $('#panel');
    panel.textContent = '';
    if (!state.model) return;
    if (state.tab === 'model') renderModelPanel(panel);
    else renderActivityPanel(panel);
  }

  function renderModelPanel(panel) {
    panel.appendChild(el('h3', null, '模型信息'));
    panel.appendChild(textField('标题', state.model.meta, 'title', { placeholder: '模型标题' }));
    panel.appendChild(textField('副标题', state.model.meta, 'subtitle'));
    var row = el('div', 'row');
    row.appendChild(textField('项目', state.model.meta, 'project'));
    row.appendChild(textField('作者', state.model.meta, 'author'));
    panel.appendChild(row);
    var row2 = el('div', 'row');
    row2.appendChild(textField('日期', state.model.meta, 'date', { placeholder: 'YYYY-MM-DD' }));
    row2.appendChild(readonlyField('修订 revision', String(state.model.meta.revision || 1)));
    panel.appendChild(row2);
    panel.appendChild(textField('目的', state.model.meta, 'purpose', { multiline: true }));
    panel.appendChild(textField('观点', state.model.meta, 'viewpoint', { multiline: true }));

    renderStatusSection(panel);

    panel.appendChild(el('h3', null, '上下文活动'));
    panel.appendChild(textField('上下文名称', state.model.context, 'label'));
    panel.appendChild(textField('上下文说明', state.model.context, 'note', { multiline: true }));
    panel.appendChild(el('p', 'note', 'A-0 的边界箭头在“活动”页的上下文 ICOM 中编辑；上下文活动没有子层。'));
  }

  function renderStatusSection(panel) {
    var current = currentStatus();
    var viewed = state.statusView && state.statusInfo[state.statusView] ? state.statusView : current;
    panel.appendChild(el('h3', null, '状态 · FIPS 183'));
    var rail = el('div', 'status-rail');
    state.statusValues.forEach(function (name) {
      var pill = el('button', 'status-pill' + (name === current ? ' is-current' : '') + (name === viewed ? ' is-viewed' : ''), name);
      pill.type = 'button';
      pill.title = statusTitle(name);
      pill.addEventListener('click', function () {
        state.statusView = name;
        renderPanel();
      });
      rail.appendChild(pill);
    });
    panel.appendChild(rail);

    var card = el('div', 'status-card');
    card.appendChild(el('strong', null, viewed + ' · ' + statusTitle(viewed)));
    card.appendChild(el('p', null, statusDefinition(viewed) || '（无定义）'));
    card.appendChild(el('p', 'status-next', '下一步：' + (statusNext(viewed) || '—')));
    panel.appendChild(card);

    var approval = lastApproval();
    var facts = el('div', 'status-facts');
    facts.appendChild(el('span', null, '当前：' + current));
    facts.appendChild(el('span', null, '修订：' + (state.model.meta.revision || 1)));
    facts.appendChild(el('span', null, approval
      ? '最后记录：' + (approval.at || '—') + ' · ' + (approval.by || '—')
      : '尚无状态记录'));
    panel.appendChild(facts);

    var history = Array.isArray(state.model.meta.statusHistory) ? state.model.meta.statusHistory : [];
    if (history.length) {
      var list = el('div', 'status-history');
      history.forEach(function (entry) {
        var item = el('div', 'status-history-item');
        item.appendChild(el('span', 'status-when', entry.at || '—'));
        item.appendChild(el('span', 'status-move', (entry.from || '—') + ' → ' + entry.to));
        item.appendChild(el('span', 'status-by', entry.by || '—'));
        item.appendChild(el('span', 'status-note', entry.note || ''));
        list.appendChild(item);
      });
      panel.appendChild(list);
    } else {
      panel.appendChild(el('p', 'note', '还没有状态变更历史。推进状态会写入 meta.statusHistory 与 revision。'));
    }

    var targets = legalNextStatuses();
    if (targets.length) {
      var form = el('div', 'status-advance');
      var title = el('div', 'status-advance-head', current === 'PUBLICATION' ? '已冻结：只能回退到 WORKING 开新修订' : '推进状态');
      form.appendChild(title);
      var selectWrap = el('label', 'field');
      selectWrap.appendChild(el('span', null, '目标状态'));
      var select = el('select');
      targets.forEach(function (name) {
        var option = el('option', null, name + ' · ' + statusTitle(name));
        option.value = name;
        select.appendChild(option);
      });
      selectWrap.appendChild(select);
      form.appendChild(selectWrap);
      var byWrap = el('label', 'field');
      byWrap.appendChild(el('span', null, '责任人 by'));
      var byInput = el('input');
      byInput.type = 'text';
      byInput.placeholder = '评审人 / 发布人';
      byWrap.appendChild(byInput);
      form.appendChild(byWrap);
      var noteWrap = el('label', 'field');
      noteWrap.appendChild(el('span', null, '原因 / 结论 note'));
      var noteInput = el('input');
      noteInput.type = 'text';
      noteInput.placeholder = '例如：评审通过';
      noteWrap.appendChild(noteInput);
      form.appendChild(noteWrap);
      var dateWrap = el('label', 'field');
      dateWrap.appendChild(el('span', null, '日期'));
      var dateInput = el('input');
      dateInput.type = 'date';
      dateInput.value = todayISO();
      dateWrap.appendChild(dateInput);
      form.appendChild(dateWrap);
      form.appendChild(button('推进状态并保存', 'primary', async function () {
        if (!byInput.value.trim() || !noteInput.value.trim()) {
          setStatus('推进状态必须填写责任人和原因。', 'error');
          return;
        }
        setStatus('推进状态中…');
        var result = await api('/api/status', {
          model: state.model,
          to: select.value,
          by: byInput.value,
          note: noteInput.value,
          date: dateInput.value,
        });
        if (!result.ok) {
          renderDiagnostics(result.diagnostics);
          setStatus('状态推进失败：' + (result.error || '未知错误'), 'error');
          return;
        }
        state.model = result.model;
        state.path = result.path || state.path;
        state.dirty = false;
        state.statusView = result.status;
        renderHeader();
        renderPanel();
        await preview();
        setStatus((isStandalone() ? '状态已推进并下载：' : '状态已推进：')
          + result.from + ' → ' + result.status + '（' + result.at + ' · ' + result.by + '）', 'ok');
      }));
      form.appendChild(el('p', 'note', '与 CLI 的 idef0 status 使用同一套校验：逐级推进、写入日期/责任人/原因/模型 hash；不伪造审批记录。'));
      panel.appendChild(form);
    }
  }

  function renderActivityPanel(panel) {
    if (!currentDecomp()) {
      panel.appendChild(el('h3', null, '上下文 ICOM'));
      panel.appendChild(el('p', 'note', 'A-0 的边界箭头由上下文活动的 ICOM 自动生成；A-0 没有内部流。修改这里会改变上下文活动本身。'));
      renderBoundaryPortGroups(panel, state.model.context, true);
      var a0 = state.levels.filter(function (level) { return level.node === 'A0'; })[0];
      if (a0) {
        panel.appendChild(el('h3', null, '内部活动'));
        panel.appendChild(el('p', 'note', 'A0 的内部活动、流和子层在下一层编辑。'));
        panel.appendChild(button('打开 A0 层', 'primary', function () { gotoLevel('A0'); }));
      }
      return;
    }
    var decomp = currentDecomp();
    panel.appendChild(el('h3', null, '当前层级'));
    panel.appendChild(textField('层级标题', decomp, 'title'));
    panel.appendChild(textField('层级说明', decomp, 'note', { multiline: true }));
    renderBoundarySection(panel);

    var selected = state.selectedActivityId ? activityById(state.selectedActivityId) : null;
    panel.appendChild(el('h3', null, '活动'));
    var list = el('div', 'list');
    (decomp.activities || []).forEach(function (activity) {
      var item = el('div', 'list-item' + (activity.id === state.selectedActivityId ? ' is-selected' : ''));
      item.appendChild(el('span', 'node-badge', numberFor(activity.id)));
      var grow = el('span', 'grow');
      grow.appendChild(el('span', null, activity.label));
      if (activity.note) grow.appendChild(el('span', 'sub', activity.note));
      item.appendChild(grow);
      var open = button('展开', 'tiny', function () { selectActivity(activity.id); });
      item.appendChild(open);
      var remove = button('删除', 'tiny danger', function () { deleteActivity(activity); });
      item.appendChild(remove);
      item.addEventListener('click', function (event) {
        if (event.target === item || event.target === grow || grow.contains(event.target)) selectActivity(activity.id);
      });
      list.appendChild(item);
    });
    panel.appendChild(list);
    panel.appendChild(button('+ 添加活动', '', function () { addActivity(); }));

    if (!selected) {
      panel.appendChild(el('p', 'note', '选择一个活动后展开它的输入、控制、输出和机制；也可以在预览中直接点击活动。'));
      return;
    }
    panel.appendChild(el('h3', 'activity-detail-heading', '活动属性 · ' + numberFor(selected.id)));
    panel.appendChild(readonlyField('活动 id（流引用它的稳定标识）', selected.id));
    panel.appendChild(textField('名称', selected, 'label'));
    panel.appendChild(textField('说明', selected, 'note', { multiline: true }));
    panel.appendChild(el('p', 'note', '名称和说明可以随时改；id 保持不变，已有流仍指向它。'));

    var actions = el('div', 'actions-row');
    if (selected.decomposition) {
      actions.appendChild(button('打开子层 ' + numberFor(selected.id), 'primary', function () { gotoLevel(numberFor(selected.id)); }));
      actions.appendChild(button('删除子层', 'danger', function () {
        if (!window.confirm('删除 ' + numberFor(selected.id) + ' 的子层及其全部活动/流？')) return;
        delete selected.decomposition;
        rebuildLevels();
        gotoLevel(parentLevelOf(selected.id) || 'A-0');
      }));
    } else {
      actions.appendChild(button('+ 添加子层', '', function () {
        var seedId = addDecomposition(selected);
        rebuildLevels();
        gotoLevel(numberFor(selected.id), seedId);
      }));
    }
    actions.appendChild(button('删除活动', 'danger', function () { deleteActivity(selected); }));
    panel.appendChild(actions);
    renderActivityIcom(panel, selected);
  }

  function parentLevelOf(activityId) {
    var found = null;
    state.levels.forEach(function (level) {
      if (!level.ownerId) return;
      var decomp = level.ownerId === contextId() ? state.model.context.decomposition : (findActivity(level.ownerId) || {}).decomposition;
      if (decomp && (decomp.activities || []).some(function (activity) { return activity.id === activityId; })) {
        found = level.node;
      }
    });
    return found;
  }

  function kindCounts(activity) {
    return KINDS.map(function (kind) {
      return kind.letter + ' ' + ((activity[kind.key] || []).length);
    }).join(' · ');
  }

  function renderBoundarySection(panel) {
    var owner = ownerActivity();
    if (!owner) return;
    panel.appendChild(el('h3', null, '本层边界'));
    var card = el('div', 'boundary-card');
    var toggle = el('button', 'boundary-toggle');
    toggle.type = 'button';
    toggle.appendChild(el('span', 'boundary-caret', state.boundaryOpen ? '▾' : '▸'));
    var ownerName = owner === state.model.context
      ? '上下文活动'
      : numberFor(owner.id) + ' ' + owner.label;
    toggle.appendChild(el('span', 'boundary-summary', '继承自 ' + ownerName));
    toggle.appendChild(el('span', 'count', kindCounts(owner)));
    toggle.addEventListener('click', function () {
      state.boundaryOpen = !state.boundaryOpen;
      renderPanel();
    });
    card.appendChild(toggle);
    if (state.boundaryOpen) {
      var body = el('div', 'boundary-body');
      body.appendChild(el('p', 'note', '这些箭头就是所有者活动的 ICOM；在这里改名、增删会同步影响父层活动和子层边界。'));
      renderBoundaryPortGroups(body, owner, true);
      card.appendChild(body);
    }
    panel.appendChild(card);
  }

  function endpointSelect(options, value, settings) {
    var config = settings || {};
    var select = el('select');
    if (config.blank !== undefined) {
      var blank = el('option', null, config.blank);
      blank.value = '';
      select.appendChild(blank);
    }
    var found = false;
    options.forEach(function (entry) {
      var option = el('option', null, entry.label);
      option.value = entry.value;
      if (entry.value === value) {
        option.selected = true;
        found = true;
      }
      select.appendChild(option);
    });
    if (value && !found) {
      var fallback = el('option', null, groupLabelFromValue(value));
      fallback.value = value;
      fallback.selected = true;
      select.appendChild(fallback);
    }
    if (value) select.value = value;
    if (config.disabled) select.disabled = true;
    if (config.role) select.setAttribute('data-endpoint-role', config.role);
    return select;
  }

  function endpointField(labelText, select) {
    var wrap = el('label', 'field');
    wrap.appendChild(el('span', null, labelText));
    wrap.appendChild(select);
    return wrap;
  }

  function activityGroup(activity, component) {
    var kind = KIND_BY_KEY[component];
    return {
      value: 'activity:' + encodeURIComponent(activity.id) + ':' + component,
      label: numberFor(activity.id) + ' ' + activity.label + ' · ' + (kind ? kind.title : ''),
    };
  }

  function boundaryPortValue(component, portIdValue) {
    return 'boundary:' + component + ':' + encodeURIComponent(portIdValue);
  }

  function boundaryPortOption(component, port) {
    var kind = KIND_BY_KEY[component];
    return {
      value: boundaryPortValue(component, portId(port)),
      label: '边界 · ' + (kind ? kind.title : '') + '「' + portLabel(port) + '」',
    };
  }

  function boundaryPortOptions(component) {
    var owner = ownerActivity();
    var ports = owner && Array.isArray(owner[component]) ? owner[component] : [];
    return ports.map(function (port) { return boundaryPortOption(component, port); });
  }

  function groupOptions(components, excludeActivityId) {
    var decomp = currentDecomp();
    var options = [];
    ((decomp && decomp.activities) || []).forEach(function (activity) {
      if (activity.id === excludeActivityId) return;
      components.forEach(function (component) {
        options.push(activityGroup(activity, component));
      });
    });
    return options;
  }

  function parseGroupValue(value) {
    if (!value) return null;
    if (value.indexOf('boundary:') === 0) {
      var boundaryRest = value.slice('boundary:'.length);
      var boundarySplit = boundaryRest.indexOf(':');
      var boundaryComponent = boundarySplit < 0 ? boundaryRest : boundaryRest.slice(0, boundarySplit);
      var boundaryPortRef = boundarySplit < 0 ? null : decodeURIComponent(boundaryRest.slice(boundarySplit + 1));
      var boundaryOwner = ownerActivity();
      var boundaryPort = null;
      if (boundaryPortRef && boundaryOwner && Array.isArray(boundaryOwner[boundaryComponent])) {
        boundaryPort = boundaryOwner[boundaryComponent].filter(function (port) {
          return portId(port) === boundaryPortRef;
        })[0] || null;
      }
      return {
        boundary: true,
        activity: boundaryOwner,
        activityId: null,
        component: boundaryComponent,
        kind: KIND_BY_KEY[boundaryComponent] ? KIND_BY_KEY[boundaryComponent].kind : '',
        port: boundaryPort,
        portId: boundaryPortRef,
      };
    }
    if (value.indexOf('activity:') !== 0) return null;
    var rest = value.slice('activity:'.length);
    var split = rest.indexOf(':');
    if (split <= 0) return null;
    var activityId = decodeURIComponent(rest.slice(0, split));
    var component = rest.slice(split + 1);
    var activity = findActivity(activityId);
    if (!activity && activityId === contextId()) activity = state.model.context;
    return {
      boundary: false,
      activity: activity,
      activityId: activityId,
      component: component,
      kind: KIND_BY_KEY[component] ? KIND_BY_KEY[component].kind : '',
    };
  }

  function groupLabelFromValue(value) {
    var group = parseGroupValue(value);
    if (!group) return value || '—';
    if (group.boundary) {
      var boundaryKind = KIND_BY_KEY[group.component];
      var boundaryLabel = group.port ? '「' + portLabel(group.port) + '」' : '';
      return '边界 · ' + (boundaryKind ? boundaryKind.title : '') + boundaryLabel;
    }
    var activity = group.activity;
    var kindInfo = KIND_BY_KEY[group.component];
    return (activity ? numberFor(activity.id) + ' ' + activity.label : group.activityId)
      + ' · ' + (kindInfo ? kindInfo.title : '');
  }

  function endpointGroupValue(value, isSource) {
    var info = endpointInfo(value);
    if (!info) return '';
    if (info.boundary) return boundaryPortValue(info.key, info.portId);
    if (isSource) return 'activity:' + encodeURIComponent(info.activityId) + ':outputs';
    return 'activity:' + encodeURIComponent(info.activityId) + ':' + info.key;
  }

  function endpointGroupLabel(value, isSource) {
    var info = endpointInfo(value);
    if (!info) return value || '';
    if (info.boundary) {
      var boundaryKind = info.key ? KIND_BY_KEY[info.key] : null;
      return '边界 · ' + (boundaryKind ? boundaryKind.title : '') + '「' + info.label + '」';
    }
    var component = isSource ? 'outputs' : info.key;
    var kindInfo = component ? KIND_BY_KEY[component] : null;
    var activityName = info.activity ? numberFor(info.activity.id) + ' ' + info.activity.label : info.activityId;
    return activityName + ' · ' + (kindInfo ? kindInfo.title : '');
  }

  function incomingSourceGroupOptions(activity, kind) {
    return boundaryPortOptions(kind.key).concat(groupOptions(['outputs'], activity.id));
  }

  function outgoingTargetGroupOptions(activity) {
    return boundaryPortOptions('outputs').concat(groupOptions(['inputs', 'controls', 'mechanisms'], activity.id));
  }

  function flowSourceOptions(flow) {
    var fromInfo = endpointInfo(flow.from);
    var currentValue = endpointGroupValue(flow.from, true);
    if (fromInfo && fromInfo.boundary) {
      return {
        fixed: true,
        currentValue: currentValue,
        options: [{ value: currentValue, label: endpointGroupLabel(flow.from, true) }],
      };
    }
    return {
      fixed: false,
      currentValue: currentValue,
      options: groupOptions(['outputs'], null),
    };
  }

  function flowTargetOptions(flow) {
    var toInfo = endpointInfo(flow.to);
    var currentValue = endpointGroupValue(flow.to, false);
    if (toInfo && toInfo.boundary) {
      return {
        fixed: true,
        currentValue: currentValue,
        options: [{ value: currentValue, label: endpointGroupLabel(flow.to, false) }],
      };
    }
    var fromInfo = endpointInfo(flow.from);
    if (fromInfo && fromInfo.boundary && fromInfo.key) {
      return {
        fixed: false,
        currentValue: currentValue,
        options: groupOptions([fromInfo.key], null),
      };
    }
    return {
      fixed: false,
      currentValue: currentValue,
      options: groupOptions(['inputs', 'controls', 'mechanisms'], null),
    };
  }

  function setPortLabel(activity, kindKey, index, value) {
    var port = activity[kindKey][index];
    if (typeof port === 'string') activity[kindKey][index] = { id: port, label: value };
    else port.label = value;
  }

  function portFlows(activity, kind, port) {
    var decomp = currentDecomp();
    var endpoint = activity.id + '.' + portId(port);
    var result = [];
    ((decomp && decomp.flows) || []).forEach(function (flow, index) {
      var matches = kind.kind === 'output'
        ? flow.from === endpoint
        : flow.to === endpoint;
      if (matches) result.push({ flow: flow, index: index });
    });
    return result;
  }

  function findFlowIndex(from, to, exceptIndex) {
    var decomp = currentDecomp();
    var flows = (decomp && decomp.flows) || [];
    for (var index = 0; index < flows.length; index += 1) {
      if (index === exceptIndex) continue;
      if (flows[index].from === from && flows[index].to === to) return index;
    }
    return -1;
  }

  function pushFlow(from, to) {
    var decomp = currentDecomp();
    if (!decomp) return { ok: false, error: '当前层级没有可编辑的流。' };
    if (findFlowIndex(from, to, -1) >= 0) {
      return { ok: false, error: '这条流已经存在。' };
    }
    if (!Array.isArray(decomp.flows)) decomp.flows = [];
    decomp.flows.push({ from: from, to: to });
    return { ok: true, index: decomp.flows.length - 1 };
  }

  function effectiveFlowName(flow) {
    if (flow.label) return flow.label;
    var fromInfo = endpointInfo(flow.from);
    if (fromInfo) return fromInfo.label;
    var toInfo = endpointInfo(flow.to);
    return toInfo ? toInfo.label : '';
  }

  function ensurePortForGroup(group, label) {
    if (!group || !group.activity) {
      return { ok: false, error: '目标活动不存在。' };
    }
    if (!label) {
      return { ok: false, error: '流的名称不能为空。' };
    }
    if (!KIND_BY_KEY[group.component]) {
      return { ok: false, error: '未知的 ICOM 角色。' };
    }
    if (group.boundary) {
      if (!group.port) {
        return { ok: false, error: '请选择一个具体的边界箭头。' };
      }
      return {
        ok: true,
        port: group.port,
        created: false,
        endpoint: '.' + portId(group.port),
      };
    }
    if (!Array.isArray(group.activity[group.component])) group.activity[group.component] = [];
    var ports = group.activity[group.component];
    for (var index = 0; index < ports.length; index += 1) {
      if (portLabel(ports[index]) === label) {
        return {
          ok: true,
          port: ports[index],
          created: false,
          endpoint: group.boundary
            ? '.' + portId(ports[index])
            : group.activity.id + '.' + portId(ports[index]),
        };
      }
    }
    var port = { id: nextPortId(group.activity), label: label, note: '' };
    ports.push(port);
    return {
      ok: true,
      port: port,
      created: true,
      activity: group.activity,
      component: group.component,
      endpoint: group.boundary
        ? '.' + portId(port)
        : group.activity.id + '.' + portId(port),
    };
  }

  function rollbackPorts(createdPorts) {
    (createdPorts || []).forEach(function (entry) {
      if (!entry || !entry.created || !entry.activity) return;
      var list = entry.activity[entry.component];
      if (!Array.isArray(list)) return;
      var index = list.indexOf(entry.port);
      if (index >= 0) list.splice(index, 1);
    });
  }

  function openAddPort(activity, kind) {
    state.addForm = { activityId: activity.id, kindKey: kind.key, portId: null };
    state.selectedFlowId = null;
    renderPanel();
    applySelection();
  }

  function openBranchForm(activity, kind, portIdValue) {
    state.addForm = { activityId: activity.id, kindKey: kind.key, portId: portIdValue };
    state.selectedFlowId = null;
    renderPanel();
    applySelection();
  }

  function renderPortCard(activity, kind, port, index) {
    var card = el('div', 'port-card');
    card.setAttribute('data-port-id', portId(port));
    var head = el('div', 'port-card-head');
    var input = el('input');
    input.type = 'text';
    input.value = portLabel(port);
    input.title = '端口 id：' + portId(port);
    input.setAttribute('data-role', 'port-label');
    input.addEventListener('input', function () {
      setPortLabel(activity, kind.key, index, input.value);
      markDirty();
    });
    head.appendChild(input);
    head.appendChild(el('span', 'pid', portId(port)));
    var remove = button('×', 'tiny danger', function () {
      deletePort(activity, kind.key, index, false);
    });
    remove.title = '删除箭头及其全部流';
    head.appendChild(remove);
    card.appendChild(head);

    var flows = portFlows(activity, kind, port);
    var branches = el('div', 'branch-list');
    if (!flows.length) branches.appendChild(el('div', 'branch-empty', '未连接'));
    flows.forEach(function (entry) {
      branches.appendChild(renderFlowBranch(activity, kind, port, entry));
    });
    card.appendChild(branches);

    var branchFormOpen = state.addForm
      && state.addForm.activityId === activity.id
      && state.addForm.kindKey === kind.key
      && state.addForm.portId === portId(port);
    if (branchFormOpen) {
      card.appendChild(renderBranchForm(activity, kind, port));
    } else {
      var addBranch = button(
        kind.kind === 'output' ? '＋ 添加去向' : '＋ 添加来源',
        'tiny branch-add',
        function () { openBranchForm(activity, kind, portId(port)); },
      );
      card.appendChild(addBranch);
    }
    return card;
  }

  function renderFlowBranch(activity, kind, port, entry) {
    var flow = entry.flow;
    var index = entry.index;
    var selected = state.selectedFlowId === 'flow-' + index;
    var block = el('div', 'branch-block');
    block.setAttribute('data-flow-index', String(index));
    var row = el('div', 'branch-row');
    var main = el('button', 'branch-main' + (selected ? ' is-selected' : ''));
    main.type = 'button';
    main.appendChild(el('span', 'branch-arrow', kind.kind === 'output' ? '→' : '←'));
    main.appendChild(el('span', 'branch-text', endpointGroupLabel(
      kind.kind === 'output' ? flow.to : flow.from,
      kind.kind !== 'output',
    )));
    if (flow.label) main.appendChild(el('span', 'flow-tag', flow.label));
    main.title = endpointText(flow.from) + ' → ' + endpointText(flow.to);
    main.addEventListener('click', function () {
      state.selectedFlowId = selected ? null : 'flow-' + index;
      state.addForm = null;
      renderPanel();
      applySelection();
      scrollToActivityDetail();
    });
    row.appendChild(main);
    row.appendChild(button('×', 'tiny danger', function () { flowDelete(index); }));
    block.appendChild(row);
    if (selected) block.appendChild(renderFlowEditor(entry));
    return block;
  }

  function renderFlowEditor(entry) {
    var flow = entry.flow;
    var index = entry.index;
    var source = flowSourceOptions(flow);
    var target = flowTargetOptions(flow);
    var form = el('div', 'flow-editor');
    form.setAttribute('data-flow-editor', String(index));
    var sourceSelect = endpointSelect(source.options, source.currentValue, {
      disabled: source.fixed,
      role: 'source',
    });
    var targetSelect = endpointSelect(target.options, target.currentValue, {
      disabled: target.fixed,
      role: 'target',
    });
    form.appendChild(endpointField('源', sourceSelect));
    form.appendChild(endpointField('目标', targetSelect));
    var labelWrap = el('label', 'field');
    labelWrap.appendChild(el('span', null, '标签'));
    var labelInput = el('input');
    labelInput.type = 'text';
    labelInput.setAttribute('data-role', 'flow-label');
    labelInput.value = flow.label || '';
    labelInput.placeholder = '留空 = 源端口标签「' + (endpointInfo(flow.from) ? endpointInfo(flow.from).label : '') + '」';
    labelWrap.appendChild(labelInput);
    form.appendChild(labelWrap);
    if (source.fixed || target.fixed) {
      form.appendChild(el('p', 'note', '边界端固定，只能修改另一侧；边界箭头不能改变 ICOM 角色。'));
    }

    var actions = el('div', 'flow-editor-actions');
    actions.appendChild(button('应用', 'primary', function () {
      var sourceGroup = parseGroupValue(sourceSelect.value);
      var targetGroup = parseGroupValue(targetSelect.value);
      if (!sourceGroup || !targetGroup) {
        setStatus('源和目标都需要填写。', 'error');
        return;
      }
      if (!sourceGroup.boundary && !targetGroup.boundary
        && sourceGroup.activityId === targetGroup.activityId) {
        setStatus('源和目标不能是同一个活动。', 'error');
        return;
      }
      var flowName = labelInput.value.trim() || effectiveFlowName(flow);
      var createdPorts = [];
      var from = flow.from;
      var to = flow.to;
      var sourceInfo = endpointInfo(flow.from);
      var targetInfo = endpointInfo(flow.to);
      if (!(sourceInfo && sourceInfo.boundary) && sourceSelect.value !== source.currentValue) {
        var sourceResult = ensurePortForGroup(sourceGroup, flowName);
        if (!sourceResult.ok) {
          setStatus(sourceResult.error, 'error');
          return;
        }
        from = sourceResult.endpoint;
        if (sourceResult.created) createdPorts.push(sourceResult);
      }
      if (!(targetInfo && targetInfo.boundary) && targetSelect.value !== target.currentValue) {
        var targetResult = ensurePortForGroup(targetGroup, flowName);
        if (!targetResult.ok) {
          rollbackPorts(createdPorts);
          setStatus(targetResult.error, 'error');
          return;
        }
        to = targetResult.endpoint;
        if (targetResult.created) createdPorts.push(targetResult);
      }
      if (findFlowIndex(from, to, index) >= 0) {
        rollbackPorts(createdPorts);
        setStatus('这条流已经存在。', 'error');
        return;
      }
      flow.from = from;
      flow.to = to;
      var label = labelInput.value.trim();
      if (label) flow.label = label;
      else delete flow.label;
      var fromActivity = endpointActivityId(from);
      var toActivity = endpointActivityId(to);
      if (state.selectedActivityId !== fromActivity && state.selectedActivityId !== toActivity) {
        state.selectedActivityId = fromActivity || toActivity;
      }
      state.selectedFlowId = 'flow-' + index;
      state.addForm = null;
      markDirty();
      renderPanel();
      applySelection();
      preview();
    }));
    actions.appendChild(button('取消', '', function () {
      state.selectedFlowId = null;
      renderPanel();
      applySelection();
    }));
    actions.appendChild(button('删除流', 'danger', function () { flowDelete(index); }));
    form.appendChild(actions);
    return form;
  }

  function renderAddPortForm(activity, kind) {
    var form = el('div', 'add-form');
    form.setAttribute('data-form', 'new-port');
    form.appendChild(el('div', 'add-form-title', '新增' + kind.title));
    var labelWrap = el('label', 'field');
    labelWrap.appendChild(el('span', null, kind.title + '名称'));
    var labelInput = el('input');
    labelInput.type = 'text';
    labelInput.setAttribute('data-role', 'new-port-label');
    labelInput.placeholder = '例如：处理结果';
    labelWrap.appendChild(labelInput);
    form.appendChild(labelWrap);

    var connectionOptions = kind.kind === 'output'
      ? outgoingTargetGroupOptions(activity)
      : incomingSourceGroupOptions(activity, kind);
    var connectionWrap = el('label', 'field');
    connectionWrap.appendChild(el('span', null, kind.kind === 'output' ? '立即连接到（可选）' : '立即连接来源（可选）'));
    var connectionSelect = endpointSelect(connectionOptions, '', {
      blank: '（暂不连接）',
      role: 'connection',
    });
    connectionWrap.appendChild(connectionSelect);
    form.appendChild(connectionWrap);

    var actions = el('div', 'flow-editor-actions');
    actions.appendChild(button('添加' + kind.title, 'primary', function () {
      var label = labelInput.value.trim();
      var connection = connectionSelect.value;
      if (!label) {
        setStatus('请输入' + kind.title + '名称。', 'error');
        labelInput.focus();
        return;
      }
      if (!Array.isArray(activity[kind.key])) activity[kind.key] = [];
      var portIdValue = nextPortId(activity);
      var newPort = { id: portIdValue, label: label, note: '' };
      activity[kind.key].push(newPort);
      var flowResult = null;
      var createdPort = null;
      if (connection) {
        var group = parseGroupValue(connection);
        if (!group || (!group.boundary && group.activityId === activity.id)) {
          activity[kind.key].pop();
          setStatus('源和目标不能是同一个活动。', 'error');
          return;
        }
        var other = ensurePortForGroup(group, label);
        if (!other.ok) {
          activity[kind.key].pop();
          setStatus(other.error, 'error');
          return;
        }
        createdPort = other.created ? other : null;
        var currentEndpoint = activity.id + '.' + portIdValue;
        var from = kind.kind === 'output' ? currentEndpoint : other.endpoint;
        var to = kind.kind === 'output' ? other.endpoint : currentEndpoint;
        flowResult = pushFlow(from, to);
        if (!flowResult.ok) {
          activity[kind.key].pop();
          rollbackPorts(createdPort ? [createdPort] : []);
          setStatus(flowResult.error, 'error');
          return;
        }
      }
      state.addForm = null;
      state.selectedFlowId = flowResult ? 'flow-' + flowResult.index : null;
      markDirty();
      renderPanel();
      applySelection();
      preview();
    }));
    actions.appendChild(button('取消', '', function () {
      state.addForm = null;
      renderPanel();
    }));
    form.appendChild(actions);
    return form;
  }

  function renderBranchForm(activity, kind, port) {
    var form = el('div', 'add-form');
    form.setAttribute('data-form', 'branch');
    form.appendChild(el('div', 'add-form-title', kind.kind === 'output' ? '添加去向' : '添加来源'));
    var options = kind.kind === 'output'
      ? outgoingTargetGroupOptions(activity)
      : incomingSourceGroupOptions(activity, kind);
    var select = endpointSelect(options, '', {
      blank: kind.kind === 'output' ? '选择目标…' : '选择来源…',
      role: 'connection',
    });
    form.appendChild(endpointField(kind.kind === 'output' ? '目标' : '来源', select));
    if (!options.length) form.appendChild(el('p', 'note', '当前没有可用的' + (kind.kind === 'output' ? '目标' : '来源') + '。'));

    var actions = el('div', 'flow-editor-actions');
    actions.appendChild(button('添加流', 'primary', function () {
      if (!select.value) {
        setStatus(kind.kind === 'output' ? '请选择目标。' : '请选择来源。', 'error');
        return;
      }
      var group = parseGroupValue(select.value);
      if (!group || (!group.boundary && group.activityId === activity.id)) {
        setStatus('源和目标不能是同一个活动。', 'error');
        return;
      }
      var name = portLabel(port);
      var other = ensurePortForGroup(group, name);
      if (!other.ok) {
        setStatus(other.error, 'error');
        return;
      }
      var fixedEndpoint = activity.id + '.' + portId(port);
      var from = kind.kind === 'output' ? fixedEndpoint : other.endpoint;
      var to = kind.kind === 'output' ? other.endpoint : fixedEndpoint;
      var result = pushFlow(from, to);
      if (!result.ok) {
        rollbackPorts(other.created ? [other] : []);
        setStatus(result.error, 'error');
        return;
      }
      state.addForm = null;
      state.selectedFlowId = 'flow-' + result.index;
      markDirty();
      renderPanel();
      applySelection();
      preview();
    }));
    actions.appendChild(button('取消', '', function () {
      state.addForm = null;
      renderPanel();
    }));
    form.appendChild(actions);
    return form;
  }

  function renderActivityIcom(panel, activity) {
    panel.appendChild(el('h3', null, '输入 / 控制 / 输出 / 机制'));
    panel.appendChild(el('p', 'note', '箭头是活动上的 ICOM 定义，流是箭头的一条连接。新增箭头会自动创建底层端口；已有流可直接在分支下编辑。'));
    KINDS.forEach(function (kind) {
      var group = el('div', 'port-group icom-group');
      group.setAttribute('data-kind', kind.kind);
      group.setAttribute('data-activity-id', activity.id);
      var head = el('header');
      head.appendChild(el('span', 'dot ' + kind.kind));
      head.appendChild(el('span', null, kind.title));
      head.appendChild(el('span', 'count', String((activity[kind.key] || []).length)));
      var add = button('＋ 添加' + kind.title, 'tiny add-port', function () { openAddPort(activity, kind); });
      add.title = '添加' + kind.title;
      head.appendChild(add);
      group.appendChild(head);
      var list = el('div', 'port-list');
      (activity[kind.key] || []).forEach(function (port, index) {
        list.appendChild(renderPortCard(activity, kind, port, index));
      });
      if (state.addForm
        && state.addForm.activityId === activity.id
        && state.addForm.kindKey === kind.key
        && !state.addForm.portId) {
        list.appendChild(renderAddPortForm(activity, kind));
      }
      group.appendChild(list);
      panel.appendChild(group);
    });
  }

  function renderBoundaryPortGroups(panel, activity, isBoundary) {
    KINDS.forEach(function (kind) {
      var group = el('div', 'port-group');
      var head = el('header');
      head.appendChild(el('span', 'dot ' + kind.kind));
      head.appendChild(el('span', null, kind.title));
      head.appendChild(el('span', 'count', String((activity[kind.key] || []).length)));
      group.appendChild(head);
      var list = el('div', 'port-list');
      (activity[kind.key] || []).forEach(function (port, index) {
        var row = el('div', 'port-row');
        var input = el('input');
        input.type = 'text';
        input.value = portLabel(port);
        input.title = '端口 id：' + portId(port);
        input.addEventListener('input', function () {
          setPortLabel(activity, kind.key, index, input.value);
          markDirty();
        });
        row.appendChild(input);
        row.appendChild(el('span', 'pid', portId(port)));
        row.appendChild(button('×', 'tiny danger', function () { deletePort(activity, kind.key, index, isBoundary); }));
        list.appendChild(row);
      });
      var addRow = el('div', 'port-row');
      var addInput = el('input');
      addInput.type = 'text';
      addInput.placeholder = '新' + kind.title + '名称';
      addRow.appendChild(addInput);
      var addButton = button('+', 'tiny', function () {
        var label = addInput.value.trim();
        if (!label) { addInput.focus(); return; }
        if (!Array.isArray(activity[kind.key])) activity[kind.key] = [];
        activity[kind.key].push({ id: nextPortId(activity), label: label, note: '' });
        markDirty();
        renderPanel();
        preview();
      });
      addButton.title = '添加' + kind.title + '端口';
      addRow.appendChild(addButton);
      addRow.appendChild(el('span', 'pid', 'id 自动'));
      list.appendChild(addRow);
      group.appendChild(list);
      panel.appendChild(group);
    });
    if (isBoundary && activity === state.model.context) {
      panel.appendChild(el('p', 'note', 'A-0 的边界箭头由这些端口自动生成。'));
    }
  }

  /* ---------- mutations ---------- */
  function addActivity() {
    var decomp = currentDecomp();
    if (!decomp) return;
    if (!decomp.activities) decomp.activities = [];
    var activity = {
      id: nextActivityId(decomp),
      label: '新活动',
      note: '',
      inputs: [],
      controls: [],
      outputs: [],
      mechanisms: [],
    };
    decomp.activities.push(activity);
    state.selectedActivityId = activity.id;
    state.selectedFlowId = null;
    state.addForm = null;
    markDirty();
    rebuildLevels();
    renderTree();
    renderPanel();
    applySelection();
    preview();
  }

  function deleteActivity(activity) {
    var decomp = currentDecomp();
    if (!decomp || !activity) return;
    if (!window.confirm('删除活动「' + activity.label + '」？指向它的流会一起删除。')) return;
    decomp.activities = (decomp.activities || []).filter(function (candidate) { return candidate !== activity; });
    decomp.flows = (decomp.flows || []).filter(function (flow) {
      return flow.from.indexOf(activity.id + '.') !== 0 && flow.to.indexOf(activity.id + '.') !== 0;
    });
    if (state.selectedActivityId === activity.id) state.selectedActivityId = null;
    state.selectedFlowId = null;
    state.addForm = null;
    markDirty();
    rebuildLevels();
    renderTree();
    renderPanel();
    applySelection();
    preview();
  }

  function deletePort(activity, key, index, isBoundary) {
    var port = (activity[key] || [])[index];
    if (!port) return;
    var id = portId(port);
    if (!window.confirm('删除箭头「' + portLabel(port) + '」？引用它的流会一起删除。')) return;
    activity[key].splice(index, 1);
    var containing = activity === state.model.context
      ? state.model.context.decomposition
      : (activity.decomposition ? activity.decomposition : null);
    var owner = ownerActivity();
    var current = currentDecomp();
    var prefixes = [];
    if (activity === owner || isBoundary) prefixes.push('.' + id);
    else prefixes.push(activity.id + '.' + id);
    [containing, current].forEach(function (decomp) {
      if (!decomp || !Array.isArray(decomp.flows)) return;
      decomp.flows = decomp.flows.filter(function (flow) {
        return prefixes.every(function (prefix) {
          return !((flow.from === prefix) || (flow.to === prefix)
            || flow.from.indexOf(prefix + '.') === 0
            || flow.to.indexOf(prefix + '.') === 0);
        });
      });
    });
    state.selectedFlowId = null;
    state.addForm = null;
    markDirty();
    renderPanel();
    applySelection();
    preview();
  }

  function flowDelete(index) {
    var decomp = currentDecomp();
    if (!decomp) return;
    decomp.flows.splice(index, 1);
    state.selectedFlowId = null;
    state.addForm = null;
    markDirty();
    renderPanel();
    applySelection();
    preview();
  }

  function addDecomposition(activity) {
    var childId = 'act-1';
    var ports = {};
    var flows = [];
    KINDS.forEach(function (kind) {
      var copies = (activity[kind.key] || []).map(function (port) { return clone(port); });
      ports[kind.key] = copies;
      copies.forEach(function (port) {
        var id = portId(port);
        if (kind.kind === 'output') {
          flows.push({ from: childId + '.' + id, to: '.' + id });
        } else {
          flows.push({ from: '.' + id, to: childId + '.' + id });
        }
      });
    });
    activity.decomposition = {
      title: activity.label,
      note: '',
      activities: [{
        id: childId,
        label: '新活动',
        note: '',
        inputs: ports.inputs,
        controls: ports.controls,
        outputs: ports.outputs,
        mechanisms: ports.mechanisms,
      }],
      flows: flows,
    };
    return childId;
  }

  /* ---------- selection / preview ---------- */
  function selectActivity(id) {
    state.selectedActivityId = id;
    state.selectedFlowId = null;
    state.addForm = null;
    state.tab = 'activity';
    renderTabs();
    renderPanel();
    applySelection();
    scrollToActivityDetail();
  }
  function selectFlow(id) {
    var decomp = currentDecomp();
    if (!decomp || id.indexOf('flow-') !== 0) return;
    var index = Number(id.slice(5));
    var flow = decomp.flows ? decomp.flows[index] : null;
    if (!flow) return;
    state.selectedFlowId = id;
    state.selectedActivityId = endpointActivityId(flow.from) || endpointActivityId(flow.to);
    state.addForm = null;
    state.tab = 'activity';
    renderTabs();
    renderPanel();
    applySelection();
    scrollToActivityDetail();
  }
  function scrollToActivityDetail() {
    var target = $('#panel .flow-editor') || $('#panel .activity-detail-heading');
    if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function splitTokens(value) {
    return (value || '').split(/\s+/).filter(Boolean);
  }
  function flowMatchesActivity(flowNode, id) {
    if (!id) return false;
    if (flowNode.getAttribute('data-flow-from') === id || flowNode.getAttribute('data-flow-to') === id) return true;
    return splitTokens(flowNode.getAttribute('data-flow-targets')).indexOf(id) !== -1
      || splitTokens(flowNode.getAttribute('data-flow-sources')).indexOf(id) !== -1;
  }
  function applySelection() {
    var root = $('#preview');
    var svg = root.querySelector('svg.diagram');
    Array.prototype.forEach.call(root.querySelectorAll('.activity'), function (node) {
      node.classList.remove('is-selected', 'is-focused');
      node.removeAttribute('aria-pressed');
    });
    Array.prototype.forEach.call(root.querySelectorAll('.flow'), function (node) {
      node.classList.remove('is-active');
    });
    Array.prototype.forEach.call(root.querySelectorAll('.flow-segment'), function (node) {
      node.classList.remove('is-active');
    });
    Array.prototype.forEach.call(root.querySelectorAll('.flow-label-group'), function (node) {
      node.classList.remove('is-flow-selected', 'is-activity-flow-label');
    });
    if (svg) svg.classList.remove('has-flow-focus', 'has-activity-focus');

    if (state.selectedActivityId) {
      var activity = Array.prototype.filter.call(root.querySelectorAll('.activity'), function (node) {
        return node.getAttribute('data-activity-id') === state.selectedActivityId;
      })[0];
      if (activity) {
        activity.classList.add('is-selected');
        if (!state.selectedFlowId) {
          activity.classList.add('is-focused');
          activity.setAttribute('aria-pressed', 'true');
        }
        if (activity.scrollIntoView) activity.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }

    if (state.selectedFlowId && state.selectedFlowId.indexOf('flow-') === 0) {
      var index = Number(state.selectedFlowId.slice(5));
      var decomp = currentDecomp();
      var flow = decomp && decomp.flows ? decomp.flows[index] : null;
      if (flow) {
        var fromBoundary = flow.from.charAt(0) === '.';
        var toBoundary = flow.to.charAt(0) === '.';
        var fromId = fromBoundary ? '' : flow.from.split('.')[0];
        var toId = toBoundary ? '' : flow.to.split('.')[0];
        var candidates = Array.prototype.filter.call(root.querySelectorAll('.flow'), function (node) {
          var rFrom = node.getAttribute('data-flow-from') || '';
          var rTo = node.getAttribute('data-flow-to') || '';
          var targets = (node.getAttribute('data-flow-targets') || '').split(/\s+/).filter(Boolean);
          var sources = (node.getAttribute('data-flow-sources') || '').split(/\s+/).filter(Boolean);
          var fromOk = fromBoundary
            ? node.getAttribute('data-flow-boundary-from') === flow.from.slice(1)
            : (rFrom === fromId || sources.indexOf(fromId) !== -1);
          var toOk = toBoundary
            ? node.getAttribute('data-flow-boundary-to') === flow.to.slice(1)
            : (rTo === toId || targets.indexOf(toId) !== -1);
          return fromOk && toOk;
        });
        var routeNode = candidates[0];
        if (routeNode) {
          routeNode.classList.add('is-active');
          Array.prototype.forEach.call(routeNode.querySelectorAll('.flow-segment'), function (segment) {
            var role = segment.getAttribute('data-segment-role') || 'branch';
            var targets = (segment.getAttribute('data-segment-targets') || '').split(/\s+/).filter(Boolean);
            var sources = (segment.getAttribute('data-segment-sources') || '').split(/\s+/).filter(Boolean);
            var active = role === 'shared';
            if (!active && role === 'bus') {
              active = targets.length
                ? (!toId || targets.indexOf(toId) !== -1)
                : (!fromId || sources.indexOf(fromId) !== -1);
            } else if (!active) {
              active = targets.length
                ? (!toId || targets.indexOf(toId) !== -1)
                : (sources.length ? (!fromId || sources.indexOf(fromId) !== -1) : true);
            }
            if (active) segment.classList.add('is-active');
          });
          var label = Array.prototype.filter.call(root.querySelectorAll('.flow-label-group'), function (node) {
            return node.getAttribute('data-flow-id') === routeNode.getAttribute('data-flow-id');
          })[0];
          if (label) label.classList.add('is-flow-selected');
          if (svg) svg.classList.add('has-flow-focus');
        }
      }
      return;
    }

    if (!state.selectedActivityId) return;
    var id = state.selectedActivityId;
    var flowElements = {};
    Array.prototype.forEach.call(root.querySelectorAll('.flow'), function (flowNode) {
      var match = flowMatchesActivity(flowNode, id);
      flowNode.classList.toggle('is-active', match);
      flowElements[flowNode.getAttribute('data-flow-id')] = flowNode;
      var from = flowNode.getAttribute('data-flow-from') || '';
      var to = flowNode.getAttribute('data-flow-to') || '';
      var mode = flowNode.getAttribute('data-flow-mode') || 'single';
      var targets = splitTokens(flowNode.getAttribute('data-flow-targets'));
      var sources = splitTokens(flowNode.getAttribute('data-flow-sources'));
      var sourceSelected = from === id || sources.indexOf(id) !== -1;
      var targetSelected = to === id || targets.indexOf(id) !== -1;
      Array.prototype.forEach.call(flowNode.querySelectorAll('.flow-segment'), function (segment) {
        var active = false;
        if (match) {
          var role = segment.getAttribute('data-segment-role');
          var segmentTargets = splitTokens(segment.getAttribute('data-segment-targets'));
          var segmentSources = splitTokens(segment.getAttribute('data-segment-sources'));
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
    Array.prototype.forEach.call(root.querySelectorAll('.flow-label-group'), function (group) {
      var flowNode = flowElements[group.getAttribute('data-flow-id')];
      group.classList.toggle('is-activity-flow-label', Boolean(flowNode && flowNode.classList.contains('is-active')));
    });
    if (svg) svg.classList.add('has-activity-focus');
  }
  function bindPreview() {
    $('#preview').onclick = function (event) {
      var label = event.target.closest && event.target.closest('.flow-label-group');
      if (label) {
        var id = label.getAttribute('data-flow-id') || '';
        var match = /flow-(\d+)$/u.exec(id);
        if (match) selectFlow('flow-' + (Number(match[1]) - 1));
        return;
      }
      var activity = event.target.closest && event.target.closest('.activity');
      if (activity) {
        var activityId = activity.getAttribute('data-activity-id');
        if (activityId && currentDecomp()) selectActivity(activityId);
      }
    };
  }

  function renderDiagnostics(diagnostics) {
    var list = $('#diag-list');
    list.textContent = '';
    var items = diagnostics || [];
    var errors = items.filter(function (entry) { return entry.severity === 'error'; }).length;
    var warnings = items.length - errors;
    $('#diag-count').textContent = items.length ? (errors + ' 错误 · ' + warnings + ' 提示') : '无';
    if (!items.length) {
      list.appendChild(el('li', 'diag-empty', '校验通过。'));
      return;
    }
    items.slice(0, 120).forEach(function (entry) {
      var item = el('li', entry.severity);
      item.appendChild(el('span', 'diag-sev', entry.severity === 'error' ? '✗' : '!'));
      var body = el('span');
      body.appendChild(el('span', null, entry.message));
      if (entry.code) body.appendChild(el('span', 'diag-code', '  ' + entry.code));
      if (entry.fix) body.appendChild(el('div', 'diag-code', '修复：' + entry.fix));
      item.appendChild(body);
      list.appendChild(item);
    });
  }

  async function preview() {
    if (state.busy || !state.model) return;
    state.busy = true;
    setStatus('渲染中…');
    var result;
    try {
      result = await api('/api/preview', { model: state.model, node: state.node });
    } catch (error) {
      state.busy = false;
      setStatus('渲染请求失败：' + error.message, 'error');
      return;
    }
    state.busy = false;
    renderDiagnostics(result.diagnostics);
    if (!result.ok) {
      setStatus('校验失败，未更新预览；请先修正诊断中的错误。', 'error');
      state.dirty = true;
      $('#dirty').hidden = false;
      return;
    }
    state.lastSvg = result.svg;
    state.node = result.node;
    state.dirty = false;
    $('#dirty').hidden = true;
    $('#preview').innerHTML = result.svg;
    $('#canvas-node').textContent = result.node;
    $('#canvas-title').textContent = result.title;
    $('#layout-meta').textContent = result.layout.width + ' × ' + result.layout.height;
    rebuildLevels();
    renderTree();
    renderHeader();
    bindPreview();
    applySelection();
    var flows = (result.stats && result.stats.flows) ? result.stats.flows.boundary + result.stats.flows.internal : 0;
    setStatus('已渲染 ' + result.node + ' · ' + (result.stats ? result.stats.activities : 0) + ' 个活动 / ' + flows + ' 条流', 'ok');
  }

  async function save() {
    if (!state.model) return;
    setStatus('保存中…');
    var result = await api('/api/save', { model: state.model });
    renderDiagnostics(result.diagnostics);
    if (!result.ok) {
      setStatus('保存失败：' + (result.error || '模型校验失败'), 'error');
      return;
    }
    state.path = result.path || state.path;
    renderHeader();
    setStatus((isStandalone() ? '已下载：' : '已保存：') + state.path, 'ok');
  }

  async function build() {
    if (!state.model) return;
    setStatus('构建中…');
    var result = await api('/api/build', { model: state.model });
    renderDiagnostics(result.diagnostics);
    if (!result.ok) {
      setStatus('构建失败：' + (result.error || '未知错误'), 'error');
      return;
    }
    state.path = result.path || state.path;
    renderHeader();
    await preview();
    setStatus((isStandalone() ? '已构建并下载：' : '已构建：') + result.entry, 'ok');
    var head = document.querySelector('.diag-head');
    var old = document.querySelector('.build-result');
    if (old) old.remove();
    var box = el('div', 'build-result');
    box.style.cssText = 'padding:7px 12px;border-bottom:1px solid var(--ui-line);background:#ecfdf5;color:#065f46;font-size:11.5px;';
    box.appendChild(el('strong', null, isStandalone() ? '已下载：' : '构建完成：'));
    box.appendChild(el('span', null, result.entry));
    head.parentNode.insertBefore(box, head.nextSibling);
  }

  /* ---------- boot / import / keys ---------- */
  async function loadState() {
    var result = await api('/api/state');
    if (!result.ok) {
      setStatus('无法读取模型：' + (result.error || ''), 'error');
      return;
    }
    state.model = result.model;
    state.path = result.path;
    state.mode = result.mode || 'server';
    state.statusValues = result.statusValues || state.statusValues;
    state.statusInfo = result.statusInfo || {};
    state.statusView = null;
    state.ownerId = null;
    state.node = 'A-0';
    state.addForm = null;
    state.boundaryOpen = false;
    state.tab = 'model';
    rebuildLevels();
    var params = new URLSearchParams(location.search);
    var wanted = params.get('node');
    var wantedLevel = wanted ? levelByNode(wanted) : null;
    if (wantedLevel) {
      state.node = wantedLevel.node;
      state.ownerId = wantedLevel.ownerId;
      var wantedTab = params.get('tab');
      state.tab = wantedTab === 'model' || wantedTab === 'activity'
        ? wantedTab
        : (wantedLevel.node === 'A-0' ? 'model' : 'activity');
    }
    renderHeader();
    applyStandaloneChrome();
    renderTree();
    renderTabs();
    renderPanel();
    await preview();
    setStatus('就绪');
  }

  async function newModel() {
    if (!window.confirm('新建会替换当前编辑内容（保存前不会覆盖文件）。继续？')) return;
    var result = await api('/api/template');
    if (!result.ok) { setStatus('无法获取模板。', 'error'); return; }
    state.model = JSON.parse(result.text);
    state.ownerId = null;
    state.node = 'A-0';
    state.selectedActivityId = null;
    state.selectedFlowId = null;
    state.addForm = null;
    state.boundaryOpen = false;
    state.tab = 'model';
    state.dirty = true;
    if (isStandalone()) state.path = '未命名.idef0.json';
    rebuildLevels();
    renderHeader();
    renderTree();
    renderTabs();
    renderPanel();
    await preview();
  }

  function importModel(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        if (!parsed || !parsed.context || !parsed.meta) throw new Error('缺少 meta/context。');
        state.model = parsed;
        state.ownerId = null;
        state.node = 'A-0';
        state.selectedActivityId = null;
        state.selectedFlowId = null;
        state.addForm = null;
        state.boundaryOpen = false;
        state.tab = 'model';
        state.dirty = true;
        if (isStandalone() && file.name) state.path = file.name;
        rebuildLevels();
        renderHeader();
        renderTree();
        renderTabs();
        renderPanel();
        preview();
        setStatus('已导入，尚未保存。', 'ok');
      } catch (error) {
        setStatus('导入失败：' + error.message, 'error');
      }
    };
    reader.readAsText(file);
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#btn-render').addEventListener('click', preview);
    $('#btn-save').addEventListener('click', save);
    $('#btn-build').addEventListener('click', build);
    $('#btn-new').addEventListener('click', newModel);
    $('#file-import').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      if (file) importModel(file);
      event.target.value = '';
    });
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (tab) {
      tab.addEventListener('click', function () {
        state.tab = tab.getAttribute('data-tab');
        renderTabs();
        renderPanel();
      });
    });
    document.addEventListener('keydown', function (event) {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key === 's' || event.key === 'S') {
        event.preventDefault();
        save();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        preview();
      }
    });
    loadState();
  });
})();
