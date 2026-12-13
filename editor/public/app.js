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
    node: 'A-0',
    ownerId: null,
    levels: [],
    statusValues: ['WORKING', 'DRAFT', 'RECOMMENDED', 'PUBLICATION'],
    statusInfo: {},
    statusView: null,
    selectedActivityId: null,
    selectedFlowId: null,
    flowSearch: '',
    flowCollapsed: null,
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
  function endpointLabel(value) {
    if (!value) return '—';
    if (value.charAt(0) === '.') {
      var boundary = portFromEndpoint(value);
      return '边界 · ' + (boundary ? boundary.label : value.slice(1));
    }
    var port = portFromEndpoint(value);
    var dot = value.indexOf('.');
    var activity = findActivity(value.slice(0, dot));
    return (activity ? numberFor(activity.id) + ' ' + activity.label : value.slice(0, dot))
      + ' · ' + (port ? port.label : value.slice(dot + 1));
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

  function activityIndexInCurrent(id) {
    var decomp = currentDecomp();
    if (!decomp) return -1;
    return (decomp.activities || []).map(function (activity) { return activity.id; }).indexOf(id);
  }
  function flowGroupInfo(flow) {
    var from = flow.from || '';
    if (from.charAt(0) === '.') {
      var entry = portFromEndpoint(from);
      return {
        key: from,
        label: '边界 · ' + (entry ? KIND_BY_KEY[entry.key].title + '「' + entry.label + '」' : from.slice(1)),
        order: -1,
        suborder: 0,
        kind: entry ? entry.kind : '',
      };
    }
    var dot = from.indexOf('.');
    var activity = findActivity(from.slice(0, dot));
    var port = portFromEndpoint(from);
    return {
      key: from,
      label: (activity ? numberFor(activity.id) + ' ' + activity.label : from.slice(0, dot))
        + ' · 输出「' + (port ? port.label : from.slice(dot + 1)) + '」',
      order: activityIndexInCurrent(activity ? activity.id : ''),
      suborder: port ? allPorts(activity).map(function (item) { return item.id; }).indexOf(port.id) : 0,
      kind: 'output',
    };
  }
  function flowTargetLabel(flow) {
    var to = flow.to || '';
    if (to.charAt(0) === '.') {
      var boundary = portFromEndpoint(to);
      return '边界 · 输出「' + (boundary ? boundary.label : to.slice(1)) + '」';
    }
    return endpointLabel(to);
  }
  function flowMatchesSearch(flow, group, query) {
    if (!query) return true;
    var haystack = [
      group.label,
      flow.label || '',
      flow.from || '',
      flow.to || '',
      endpointLabel(flow.from),
      endpointLabel(flow.to),
      flowTargetLabel(flow),
    ].join(' ').toLowerCase();
    return haystack.indexOf(query.toLowerCase()) !== -1;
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
  function gotoLevel(node) {
    var level = levelByNode(node);
    if (!level) return;
    state.node = level.node;
    state.ownerId = level.ownerId;
    state.selectedActivityId = null;
    state.selectedFlowId = null;
    state.tab = level.node === 'A-0' ? 'model' : 'activity';
    renderHeader();
    renderTree();
    renderTabs();
    renderPanel();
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
    else if (state.tab === 'activity') renderActivityPanel(panel);
    else if (state.tab === 'ports') renderPortsPanel(panel);
    else renderFlowsPanel(panel);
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
    panel.appendChild(el('p', 'note', 'A-0 的边界端口在“端口”页编辑；上下文活动没有子层。'));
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
        state.dirty = false;
        state.statusView = result.status;
        renderHeader();
        renderPanel();
        await preview();
        setStatus('状态已推进：' + result.from + ' → ' + result.status + '（' + result.at + ' · ' + result.by + '）', 'ok');
      }));
      form.appendChild(el('p', 'note', '与 CLI 的 idef0 status 使用同一套校验：逐级推进、写入日期/责任人/原因/模型 hash；不伪造审批记录。'));
      panel.appendChild(form);
    }
  }

  function renderActivityPanel(panel) {
    if (!currentDecomp()) {
      panel.appendChild(el('p', 'note', 'A-0 只有上下文活动。打开 A0 层编辑具体活动。'));
      var a0 = state.levels.filter(function (level) { return level.node === 'A0'; })[0];
      if (a0) panel.appendChild(button('打开 A0 层', 'primary', function () { gotoLevel('A0'); }));
      return;
    }
    var decomp = currentDecomp();
    panel.appendChild(el('h3', null, '当前层级'));
    panel.appendChild(textField('层级标题', decomp, 'title'));
    panel.appendChild(textField('层级说明', decomp, 'note', { multiline: true }));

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
      var open = button('编辑', 'tiny', function () { selectActivity(activity.id); });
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
      panel.appendChild(el('p', 'note', '选择一个活动后可以编辑名称、说明、端口和子层。'));
      return;
    }
    panel.appendChild(el('h3', null, '活动属性 · ' + numberFor(selected.id)));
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
        addDecomposition(selected);
        rebuildLevels();
        gotoLevel(numberFor(selected.id));
      }));
    }
    actions.appendChild(button('删除活动', 'danger', function () { deleteActivity(selected); }));
    panel.appendChild(actions);
    panel.appendChild(el('h3', null, '端口'));
    panel.appendChild(el('p', 'note', '在“端口”页维护这个活动的 ICOM 端口；端口 id 保持稳定。'));
    var ports = allPorts(selected);
    panel.appendChild(el('p', 'note', ports.length ? ports.map(function (entry) { return KIND_BY_KEY[entry.key].letter + ' ' + entry.label; }).join(' · ') : '（还没有端口）'));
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

  function renderPortsPanel(panel) {
    var owner = ownerActivity();
    if (!owner) return;
    panel.appendChild(el('h3', null, '边界端口 · ' + (owner.label || '上下文活动')));
    panel.appendChild(el('p', 'note', '边界端口属于当前层级的所有者活动；子层的 .端口 id 从这里继承。'));
    renderPortGroups(panel, owner, true);

    var selected = state.selectedActivityId ? activityById(state.selectedActivityId) : null;
    panel.appendChild(el('h3', null, '活动端口'));
    if (!selected) {
      panel.appendChild(el('p', 'note', '选择一个活动后编辑它的输入/控制/输出/机制端口。'));
      return;
    }
    panel.appendChild(el('p', 'note', numberFor(selected.id) + ' · ' + selected.label));
    renderPortGroups(panel, selected, false);
  }

  function renderPortGroups(panel, activity, isBoundary) {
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
          if (typeof port === 'string') {
            activity[kind.key][index] = { id: port, label: input.value };
          } else {
            port.label = input.value;
          }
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

  function renderFlowsPanel(panel) {
    var decomp = currentDecomp();
    if (!decomp) {
      panel.appendChild(el('p', 'note', 'A-0 没有流列表：它的边界箭头由上下文端口自动生成。'));
      return;
    }
    var owner = ownerActivity();
    var flows = decomp.flows || [];
    var query = state.flowSearch.trim();
    var groups = {};
    var order = [];
    flows.forEach(function (flow, index) {
      var info = flowGroupInfo(flow);
      if (!groups[info.key]) {
        groups[info.key] = { info: info, flows: [] };
        order.push(info.key);
      }
      groups[info.key].flows.push({ flow: flow, index: index });
    });
    var groupList = order.map(function (key) { return groups[key]; }).sort(function (left, right) {
      return left.info.order - right.info.order
        || left.info.suborder - right.info.suborder
        || left.info.label.localeCompare(right.info.label);
    });
    if (state.flowCollapsed === null) {
      state.flowCollapsed = {};
      groupList.forEach(function (group) { state.flowCollapsed[group.info.key] = true; });
    }
    panel.appendChild(el('h3', null, '流 · ' + flows.length + ' 条 · ' + groupList.length + ' 组'));

    var toolbar = el('div', 'flow-toolbar');
    var search = el('input');
    search.id = 'flow-search';
    search.type = 'search';
    search.placeholder = '搜索活动、端口、标签…';
    search.value = state.flowSearch;
    search.addEventListener('input', function () {
      state.flowSearch = search.value;
      var caret = search.selectionStart;
      renderPanel();
      var next = $('#flow-search');
      if (next) {
        next.focus();
        try { next.setSelectionRange(caret, caret); } catch (error) {}
      }
    });
    toolbar.appendChild(search);
    var bulk = el('div', 'flow-toolbar-actions');
    bulk.appendChild(button('展开', 'tiny', function () {
      state.flowCollapsed = {};
      groupList.forEach(function (group) { state.flowCollapsed[group.info.key] = false; });
      renderPanel();
    }));
    bulk.appendChild(button('折叠', 'tiny', function () {
      state.flowCollapsed = {};
      groupList.forEach(function (group) { state.flowCollapsed[group.info.key] = true; });
      renderPanel();
    }));
    toolbar.appendChild(bulk);
    panel.appendChild(toolbar);
    panel.appendChild(el('p', 'note', '点击组名展开/折叠；搜索会自动展开匹配组。'));

    var visibleGroups = 0;
    var list = el('div', 'flow-groups');
    groupList.forEach(function (group) {
      var matches = group.flows.filter(function (entry) { return flowMatchesSearch(entry.flow, group.info, query); });
      if (!matches.length) return;
      visibleGroups += 1;
      var collapsed = query ? false : Boolean(state.flowCollapsed[group.info.key]);
      var selectedHere = matches.some(function (entry) { return state.selectedFlowId === 'flow-' + entry.index; });
      if (selectedHere) collapsed = false;
      var wrap = el('div', 'flow-group' + (collapsed ? ' is-collapsed' : ''));
      var head = el('button', 'flow-group-head');
      head.type = 'button';
      head.appendChild(el('span', 'flow-caret', collapsed ? '▸' : '▾'));
      head.appendChild(el('span', 'flow-group-title', group.info.label));
      head.appendChild(el('span', 'count', String(group.flows.length)));
      head.addEventListener('click', function () {
        state.flowCollapsed[group.info.key] = !collapsed;
        renderPanel();
      });
      wrap.appendChild(head);
      if (!collapsed) {
        var body = el('div', 'flow-group-body');
        matches.forEach(function (entry) {
          var flow = entry.flow;
          var item = el('div', 'flow-item' + (state.selectedFlowId === 'flow-' + entry.index ? ' is-selected' : ''));
          var main = el('div', 'flow-main');
          var target = el('div', 'flow-target');
          target.appendChild(el('span', 'flow-arrow', '→'));
          target.appendChild(el('span', 'flow-target-label', flowTargetLabel(flow)));
          if (flow.label) target.appendChild(el('span', 'flow-tag', flow.label));
          main.appendChild(target);
          main.appendChild(el('span', 'edge', flow.from + '  →  ' + flow.to));
          item.appendChild(main);
          item.appendChild(button('×', 'tiny danger', function () { flowDelete(entry.index); }));
          item.addEventListener('click', function () {
            state.selectedFlowId = 'flow-' + entry.index;
            state.selectedActivityId = null;
            state.tab = 'flows';
            renderTabs();
            renderPanel();
            applySelection();
          });
          body.appendChild(item);
        });
        wrap.appendChild(body);
      }
      list.appendChild(wrap);
    });
    if (!flows.length) {
      list.appendChild(el('p', 'diag-empty', '还没有流。'));
    } else if (!visibleGroups) {
      list.appendChild(el('p', 'diag-empty', '没有匹配的流。'));
    }
    panel.appendChild(list);
    panel.appendChild(el('p', 'note', '按源端口分组：每个输出/边界端口一组，组内列出它的所有目标；搜索会临时展开匹配组。'));

    panel.appendChild(el('h3', null, '添加流'));
    var sources = [];
    (decomp.activities || []).forEach(function (activity) {
      (activity.outputs || []).forEach(function (port) {
        sources.push({ value: activity.id + '.' + portId(port), label: numberFor(activity.id) + ' ' + activity.label + ' · 输出 ' + portLabel(port) });
      });
    });
    allPorts(owner).forEach(function (entry) {
      sources.push({ value: '.' + entry.id, label: '边界 · ' + KIND_BY_KEY[entry.key].title + ' ' + entry.label });
    });
    var targets = [];
    (decomp.activities || []).forEach(function (activity) {
      ['inputs', 'controls', 'mechanisms'].forEach(function (key) {
        (activity[key] || []).forEach(function (port) {
          targets.push({
            value: activity.id + '.' + portId(port),
            label: numberFor(activity.id) + ' ' + activity.label + ' · ' + KIND_BY_KEY[key].title + ' ' + portLabel(port),
          });
        });
      });
    });
    (owner.outputs || []).forEach(function (port) {
      targets.push({ value: '.' + portId(port), label: '边界 · 输出 ' + portLabel(port) });
    });

    var form = el('div', 'flow-form');
    var sourceWrap = el('label', 'field');
    sourceWrap.appendChild(el('span', null, '源（输出或边界端口）'));
    var sourceSelect = el('select');
    sourceSelect.appendChild(el('option', null, '选择源…'));
    sourceSelect.firstChild.value = '';
    sources.forEach(function (entry) {
      var option = el('option', null, entry.label);
      option.value = entry.value;
      sourceSelect.appendChild(option);
    });
    sourceWrap.appendChild(sourceSelect);
    form.appendChild(sourceWrap);

    var targetWrap = el('label', 'field');
    targetWrap.appendChild(el('span', null, '目标（输入/控制/机制或边界输出）'));
    var targetSelect = el('select');
    targetSelect.appendChild(el('option', null, '选择目标…'));
    targetSelect.firstChild.value = '';
    targets.forEach(function (entry) {
      var option = el('option', null, entry.label);
      option.value = entry.value;
      targetSelect.appendChild(option);
    });
    targetWrap.appendChild(targetSelect);
    form.appendChild(targetWrap);

    var labelWrap = el('label', 'field');
    labelWrap.appendChild(el('span', null, '流标签（可留空，自动用源端口名）'));
    var labelInput = el('input');
    labelInput.type = 'text';
    labelWrap.appendChild(labelInput);
    form.appendChild(labelWrap);

    form.appendChild(button('+ 添加流', 'primary', function () {
      if (!sourceSelect.value || !targetSelect.value) {
        setStatus('选择源和目标端口后才能添加流。', 'error');
        return;
      }
      if (!decomp.flows) decomp.flows = [];
      var flow = { from: sourceSelect.value, to: targetSelect.value };
      if (labelInput.value.trim()) flow.label = labelInput.value.trim();
      decomp.flows.push(flow);
      state.selectedFlowId = null;
      markDirty();
      renderPanel();
    }));
    panel.appendChild(form);
    panel.appendChild(el('p', 'note', '角色不匹配、端点不存在等错误会在渲染时由现有 validate 报出；这里不做第二套校验。'));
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
    markDirty();
    rebuildLevels();
    renderTree();
    renderPanel();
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
    markDirty();
    rebuildLevels();
    renderTree();
    renderPanel();
  }

  function deletePort(activity, key, index, isBoundary) {
    var port = (activity[key] || [])[index];
    if (!port) return;
    var id = portId(port);
    if (!window.confirm('删除端口「' + portLabel(port) + '」？引用它的流会一起删除。')) return;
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
    markDirty();
    renderPanel();
  }

  function flowDelete(index) {
    var decomp = currentDecomp();
    if (!decomp) return;
    decomp.flows.splice(index, 1);
    state.selectedFlowId = null;
    markDirty();
    renderPanel();
  }

  function addDecomposition(activity) {
    activity.decomposition = {
      title: activity.label,
      note: '',
      activities: [{
        id: 'act-1',
        label: '新活动',
        note: '',
        inputs: [],
        controls: [],
        outputs: [],
        mechanisms: [],
      }],
      flows: [],
    };
  }

  /* ---------- selection / preview ---------- */
  function selectActivity(id) {
    state.selectedActivityId = id;
    state.selectedFlowId = null;
    state.tab = 'activity';
    renderTabs();
    renderPanel();
    applySelection();
  }
  function selectFlow(id) {
    state.selectedFlowId = id;
    state.selectedActivityId = null;
    state.tab = 'flows';
    renderTabs();
    renderPanel();
    applySelection();
  }
  function applySelection() {
    var root = $('#preview');
    Array.prototype.forEach.call(root.querySelectorAll('.activity.is-selected'), function (node) {
      node.classList.remove('is-selected');
    });
    Array.prototype.forEach.call(root.querySelectorAll('.flow.is-active'), function (node) {
      node.classList.remove('is-active');
    });
    Array.prototype.forEach.call(root.querySelectorAll('.flow-label-group.is-flow-selected'), function (node) {
      node.classList.remove('is-flow-selected');
    });
    if (state.selectedActivityId) {
      var activity = Array.prototype.filter.call(root.querySelectorAll('.activity'), function (node) {
        return node.getAttribute('data-activity-id') === state.selectedActivityId;
      })[0];
      if (activity) {
        activity.classList.add('is-selected');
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
        }
      }
    }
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
        if (activityId) selectActivity(activityId);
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
    setStatus('已保存：' + state.path, 'ok');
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
    setStatus('已构建：' + result.entry, 'ok');
    var head = document.querySelector('.diag-head');
    var old = document.querySelector('.build-result');
    if (old) old.remove();
    var box = el('div', 'build-result');
    box.style.cssText = 'padding:7px 12px;border-bottom:1px solid var(--ui-line);background:#ecfdf5;color:#065f46;font-size:11.5px;';
    box.appendChild(el('strong', null, '构建完成：'));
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
    state.statusValues = result.statusValues || state.statusValues;
    state.statusInfo = result.statusInfo || {};
    state.statusView = null;
    state.ownerId = null;
    state.node = 'A-0';
    state.tab = 'model';
    rebuildLevels();
    var params = new URLSearchParams(location.search);
    var wanted = params.get('node');
    var wantedLevel = wanted ? levelByNode(wanted) : null;
    if (wantedLevel) {
      state.node = wantedLevel.node;
      state.ownerId = wantedLevel.ownerId;
      var wantedTab = params.get('tab');
      state.tab = wantedTab || (wantedLevel.node === 'A-0' ? 'model' : 'activity');
    }
    renderHeader();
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
    state.tab = 'model';
    state.dirty = true;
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
        state.tab = 'model';
        state.dirty = true;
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
