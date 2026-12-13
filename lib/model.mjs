// IDEF0 model normalization and semantic validation.
//
// The authored JSON is deliberately small: a context activity, optional
// decompositions, activity ICOM ports, and directed flows. This module turns it
// into an explicit page/diagram tree with stable IDs, IDEF0 node numbers
// (A-0 → A0 → A1 → A11), resolved flow endpoints, and diagnostics.
//
// Everything here is deterministic and side-effect free so the CLI can validate
// without writing an artifact and tests can assert exact receipts.

import { createHash } from 'node:crypto';

import { textUnits } from './text.mjs';

export const SCHEMA_VERSION = 1;

// IDEF0 Status is a review/approval lifecycle (FIPS PUB 183, C.4.1.3), not a
// reader theme: WORKING → DRAFT → RECOMMENDED → PUBLICATION. Any step may fall
// back to WORKING with a recorded reason, and PUBLICATION freezes the model
// until a new working revision is opened.
export const STATUS_VALUES = ['WORKING', 'DRAFT', 'RECOMMENDED', 'PUBLICATION'];

export const STATUS_INFO = {
  WORKING: {
    label: 'WORKING',
    title: '工作中',
    definition: '新图、作者新建，或发生了全局性修改；仍在工作中，尚未进入正式评审。',
    next: '内容稳定后提交评审，状态推进到 DRAFT，并记录作者、日期与说明。',
  },
  DRAFT: {
    label: 'DRAFT',
    title: '草稿 / 待评审',
    definition: '已达到读者可接受的程度，准备提交评审委员会；可供评审，但不是最终批准稿。',
    next: '评审通过后推进到 RECOMMENDED，并记录评审人、评审日期与结论。',
  },
  RECOMMENDED: {
    label: 'RECOMMENDED',
    title: '已推荐',
    definition: '图和支撑文字已经评审、批准，预计不再有重大修改；已获推荐，可进入最终出版准备。',
    next: '完成发布批准并冻结模型后推进到 PUBLICATION，记录发布人与模型 hash。',
  },
  PUBLICATION: {
    label: 'PUBLICATION',
    title: '已发布 / 冻结',
    definition: '准备最终印刷/发布；发布状态，应视为冻结版本。',
    next: '如需修改，先回退到 WORKING 生成新修订，不得静默改写已发布版本。',
  },
};

const STATUS_TRANSITIONS = {
  WORKING: ['DRAFT'],
  DRAFT: ['RECOMMENDED'],
  RECOMMENDED: ['PUBLICATION'],
  PUBLICATION: [],
};

const STATUS_ALIASES = { REVIEW: 'DRAFT', FINAL: 'PUBLICATION' };

export function canTransition(from, to) {
  if (from === to) return true;
  if (to === 'WORKING') return true;
  return Boolean(STATUS_TRANSITIONS[from]?.includes(to));
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (isObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalValue(value[key]);
    return out;
  }
  return value;
}

/**
 * Hash the authored content (schema + context + non-lifecycle meta), ignoring
 * status/statusHistory/revision. Status history stores this hash so a later
 * build can detect PUBLICATION drift.
 */
export function contentHash(input) {
  const source = isObject(input) ? input : {};
  const meta = isObject(source.meta) ? source.meta : {};
  const { status, statusHistory, revision, ...contentMeta } = meta;
  const content = {
    schema_version: source.schema_version ?? source.schemaVersion ?? SCHEMA_VERSION,
    meta: contentMeta,
    context: source.context,
  };
  return createHash('sha256').update(JSON.stringify(canonicalValue(content))).digest('hex');
}

/**
 * R-013: a PUBLICATION model whose content changed after the approval is not
 * silently treated as the same published revision.
 */
export function publicationDrift(input, prepared) {
  if (!prepared?.model || prepared.model.meta.status !== 'PUBLICATION') return null;
  const history = prepared.model.meta.statusHistory;
  const lastPublished = [...history].reverse().find((entry) => entry.to === 'PUBLICATION' && entry.modelHash);
  if (!lastPublished) return null;
  if (lastPublished.modelHash === contentHash(input)) return null;
  return diagnostic('warning', 'model/publication-drift',
    '模型处于 PUBLICATION，但内容在批准后被修改；发布版本已被改写。',
    '$.meta.status',
    '先执行 idef0 status <model.json> --set working --by <人> --note <原因> 产生新的 WORKING 修订，再修改/构建。');
}

function normalizeStatusState(meta, diagnostics) {
  const rawHistory = Array.isArray(meta.statusHistory) ? meta.statusHistory : [];
  const history = [];
  rawHistory.forEach((item, index) => {
    const path = `$.meta.statusHistory[${index}]`;
    if (!isObject(item)) {
      diagnostics.push(diagnostic('error', 'model/status-history-invalid',
        `statusHistory[${index}] 必须是对象。`, path));
      return;
    }
    const from = STATUS_ALIASES[str(item.from).toUpperCase()] ?? str(item.from).toUpperCase();
    const to = STATUS_ALIASES[str(item.to).toUpperCase()] ?? str(item.to).toUpperCase();
    const at = str(item.at);
    const by = str(item.by);
    const note = str(item.note);
    if (!STATUS_VALUES.includes(to)) {
      diagnostics.push(diagnostic('error', 'model/status-history-invalid',
        `statusHistory[${index}].to "${item.to}" 不是合法状态。`, `${path}.to`,
        `使用 ${STATUS_VALUES.join(' / ')}。`));
      return;
    }
    if (from && !STATUS_VALUES.includes(from)) {
      diagnostics.push(diagnostic('error', 'model/status-history-invalid',
        `statusHistory[${index}].from "${item.from}" 不是合法状态。`, `${path}.from`,
        `使用 ${STATUS_VALUES.join(' / ')}。`));
      return;
    }
    if (!at || !by || !note) {
      diagnostics.push(diagnostic('error', 'model/status-history-fields',
        `statusHistory[${index}] 需要 at、by、note：状态推进必须留下日期、责任人和原因。`, path,
        '例如 {"from":"DRAFT","to":"RECOMMENDED","at":"2026-12-14","by":"评审人","note":"评审通过"}。'));
      return;
    }
    if (from && !canTransition(from, to)) {
      diagnostics.push(diagnostic('error', 'model/status-transition',
        `非法状态跳级：${from} → ${to}。`, path,
        '按 WORKING → DRAFT → RECOMMENDED → PUBLICATION 推进；回退到 WORKING 必须记录原因。'));
      return;
    }
    if (to === 'WORKING' && from && from !== 'WORKING' && !note) {
      diagnostics.push(diagnostic('error', 'model/status-rollback-note',
        `从 ${from} 回退到 WORKING 必须写明原因。`, `${path}.note`));
      return;
    }
    history.push({
      from,
      to,
      at,
      by,
      note,
      modelHash: str(item.modelHash),
      revision: Number.isFinite(Number(item.revision)) ? Math.max(1, Math.trunc(Number(item.revision))) : undefined,
    });
  });

  const explicit = str(meta.status).toUpperCase();
  const mapped = STATUS_ALIASES[explicit] ?? explicit;
  if (explicit && !STATUS_VALUES.includes(mapped)) {
    diagnostics.push(diagnostic('warning', 'model/status-unknown',
      `meta.status "${meta.status}" 不是 IDEF0 状态；按 DRAFT 展示。`, '$.meta.status',
      `使用 ${STATUS_VALUES.join(' / ')}。`));
  }
  const fallback = history.length ? history[history.length - 1].to : 'DRAFT';
  const status = STATUS_VALUES.includes(mapped) ? mapped : fallback;
  if (history.length && history[history.length - 1].to !== status) {
    diagnostics.push(diagnostic('warning', 'model/status-mismatch',
      `meta.status 为 ${status}，但 statusHistory 最后一步是 ${history[history.length - 1].to}。`,
      '$.meta.status',
      '让 meta.status 与最后一条状态历史一致，或补一条状态变更记录。'));
  }
  const revision = Number.isFinite(Number(meta.revision)) && Number(meta.revision) > 0
    ? Math.trunc(Number(meta.revision))
    : 1;
  return { status, history, revision };
}

const PORT_KINDS = [
  { key: 'inputs', kind: 'input', icom: 'I', side: 'left', title: '输入', en: 'Input' },
  { key: 'controls', kind: 'control', icom: 'C', side: 'top', title: '控制', en: 'Control' },
  { key: 'outputs', kind: 'output', icom: 'O', side: 'right', title: '输出', en: 'Output' },
  { key: 'mechanisms', kind: 'mechanism', icom: 'M', side: 'bottom', title: '机制', en: 'Mechanism' },
];

export const PORT_KIND_INFO = Object.fromEntries(PORT_KINDS.map((entry) => [entry.kind, entry]));

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function str(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function diagnostic(severity, code, message, path, fix) {
  return {
    severity,
    code,
    message,
    ...(path ? { path } : {}),
    ...(fix ? { fix } : {}),
  };
}

// Authored ids are stable references; keep their spelling (case included) so
// flows written as "Receive.order" keep working. Only generated ids are
// slugged. Dots are rejected because "." separates the activity and port in a
// flow endpoint.
function explicitActivityId(value, fallback, path, diagnostics) {
  const id = str(value);
  if (!id) return fallback;
  if (/[.\u3002]/u.test(id)) {
    diagnostics.push(diagnostic('error', 'model/activity-id-dot',
      `活动 id "${id}" 不能包含 "." 或 "。"，它用于 flow 端点解析。`, path,
      '改用不含点号的短 id。'));
    return fallback;
  }
  return id;
}

function normalizePorts(rawActivity, path, activity, diagnostics) {
  const ports = {};
  const seen = new Set();
  for (const kind of PORT_KINDS) {
    const rawList = Array.isArray(rawActivity?.[kind.key]) ? rawActivity[kind.key] : [];
    ports[kind.key] = [];
    rawList.forEach((entry, index) => {
      let id;
      let label;
      let note = '';
      if (typeof entry === 'string') {
        label = entry.trim();
        id = label;
      } else if (isObject(entry)) {
        label = str(entry.label ?? entry.name ?? entry.id);
        id = str(entry.id) || label;
        note = str(entry.note);
      } else {
        diagnostics.push(diagnostic('error', 'model/port-invalid',
          `${activity.number || '活动'} 的 ${kind.key}[${index}] 必须是字符串或 {id,label} 对象。`,
          `${path}.${kind.key}[${index}]`));
        return;
      }
      if (!label) {
        diagnostics.push(diagnostic('error', 'model/port-label',
          `${activity.number || '活动'} 的 ${kind.key}[${index}] 缺少 label。`,
          `${path}.${kind.key}[${index}]`));
        return;
      }
      if (!id) id = label;
      if (/[.\u3002]/u.test(id)) {
        diagnostics.push(diagnostic('error', 'model/port-id-dot',
          `端口 id "${id}" 不能包含 "." 或 "。"，它用于 flow 端点解析。`,
          `${path}.${kind.key}[${index}]`,
          '改用带字母数字的短 id，或直接省略 id 让 label 作为 id。'));
        return;
      }
      if (seen.has(id)) {
        diagnostics.push(diagnostic('error', 'model/port-duplicate',
          `${activity.number || '活动'} 的端口 id "${id}" 重复。`,
          `${path}.${kind.key}[${index}]`,
          '同一活动内的 ICOM 端口 id 必须唯一。'));
        return;
      }
      seen.add(id);
      const port = {
        id,
        label,
        note,
        kind: kind.kind,
        side: kind.side,
        index: ports[kind.key].length,
        activity,
      };
      ports[kind.key].push(port);
    });
  }
  return ports;
}

function portList(ports) {
  return PORT_KINDS.flatMap((kind) => ports[kind.key]);
}

// R-007: a mechanism is a resource (person, tool, method, model). Feedback,
// conclusions, requests, or reports usually belong on the input or control
// side. Flag the smell without silently reclassifying the port.
const MECHANISM_ROLE_HINT = /建议|结论|报告|意见|要求|反馈|决定|审批结果/u;

function auditMechanismRoles(activity, path, diagnostics) {
  for (const port of activity.ports.mechanisms) {
    if (!MECHANISM_ROLE_HINT.test(port.label)) continue;
    diagnostics.push(diagnostic('warning', 'model/mechanism-role-audit',
      `${activity.number} 的机制 "${port.label}" 更像其他活动产生的反馈/结论，而不是执行资源。`,
      `${path}.mechanisms[${port.index}]`,
      '机制应填写执行活动的人、工具、方法或模型；建议/结论/要求改放到输入或控制侧。'));
  }
}

/** R-003: flow-count budget for one sheet. */
export function diagramDensity(diagram) {
  const flows = diagram.flows?.length ?? 0;
  const boundaryFlows = (diagram.flows ?? []).filter((flow) => flow.boundary).length;
  const level = flows > 36 || boundaryFlows > 30
    ? 'high'
    : (flows > 24 || boundaryFlows > 18 ? 'elevated' : 'normal');
  return { flows, boundaryFlows, level };
}

function checkDensity(diagram, path, diagnostics) {
  const density = diagramDensity(diagram);
  if (density.level !== 'high') return;
  diagnostics.push(diagnostic('warning', 'model/diagram-density',
    `${diagram.node} 有 ${density.flows} 条流（其中 ${density.boundaryFlows} 条边界流），超过高密度预算（36 条流 / 30 条边界流）。`,
    `${path}.flows`,
    '使用 A3 画幅、拆分活动或增加子图；渲染器会展开顶部/底部通道，适应窗口的缩放比例会相应下降。'));
}

function activityNumber(parent, index) {
  // Context children are A1..A6; deeper children concatenate the parent
  // number (A1 → A11, A11 → A111), which is the IDEF0 node convention.
  if (parent === 'A0') return `A${index + 1}`;
  return `${parent}${index + 1}`;
}

/**
 * Normalize and validate a model.
 * @returns {{ok: boolean, model: object|null, diagnostics: object[]}}
 */
export function prepareModel(input) {
  const diagnostics = [];
  const errors = () => diagnostics.filter((entry) => entry.severity === 'error');

  if (!isObject(input)) {
    return { ok: false, model: null, diagnostics: [diagnostic('error', 'model/root', '模型根节点必须是 JSON 对象。', '$')] };
  }
  const schemaVersion = input.schema_version ?? input.schemaVersion ?? SCHEMA_VERSION;
  if (schemaVersion !== SCHEMA_VERSION) {
    diagnostics.push(diagnostic('warning', 'model/schema-version',
      `schema_version 为 ${JSON.stringify(schemaVersion)}，当前渲染器按 ${SCHEMA_VERSION} 处理。`, '$.schema_version'));
  }

  const meta = isObject(input.meta) ? input.meta : {};
  const title = str(meta.title);
  if (!title) {
    diagnostics.push(diagnostic('error', 'model/meta-title', 'meta.title 必须是非空字符串。', '$.meta.title',
      '为模型写一个可读的标题，例如 "订单履约管理"。'));
  }

  const rawContext = isObject(input.context) ? input.context : null;
  if (!rawContext) {
    diagnostics.push(diagnostic('error', 'model/context', 'context 必须是包含 label 的对象。', '$.context',
      'IDEF0 模型必须有一个上下文活动（A-0 上的唯一活动 A0）。'));
    return { ok: false, model: null, diagnostics };
  }

  const statusState = normalizeStatusState(meta, diagnostics);

  const normalizeMeta = {
    title: title || 'IDEF0 模型',
    subtitle: str(meta.subtitle),
    locale: str(meta.locale) || 'zh-CN',
    project: str(meta.project),
    author: str(meta.author),
    date: str(meta.date),
    status: statusState.status,
    statusHistory: statusState.history,
    revision: statusState.revision,
    purpose: str(meta.purpose),
    viewpoint: str(meta.viewpoint),
    theme: ['auto', 'light', 'dark'].includes(str(meta.theme)) ? str(meta.theme) : 'light',
    themeToggle: meta.theme_toggle !== false,
    targetHints: meta.target_hints !== false && meta.targetHints !== false,
  };

  const contextActivity = {
    id: explicitActivityId(rawContext.id, 'a0', '$.context.id', diagnostics),
    label: str(rawContext.label),
    note: str(rawContext.note),
    number: 'A0',
    kind: 'context',
    depth: 0,
    page: 'index.html',
    parent: null,
    decomposition: null,
    ports: null,
  };
  if (!contextActivity.label) {
    diagnostics.push(diagnostic('error', 'model/context-label', 'context.label 必须是非空字符串。', '$.context.label',
      '上下文活动通常是整个系统或已建模主题的名字。'));
    return { ok: false, model: null, diagnostics };
  }
  contextActivity.ports = normalizePorts(rawContext, '$.context', contextActivity, diagnostics);
  auditMechanismRoles(contextActivity, '$.context', diagnostics);

  if (!portList(contextActivity.ports).some((port) => port.kind === 'output')) {
    diagnostics.push(diagnostic('warning', 'model/context-output', '上下文活动没有输出，A-0 将只有输入/控制/机制箭头。', '$.context'));
  }

  const activities = [contextActivity];
  const activityById = new Map([[contextActivity.id, contextActivity]]);
  const diagrams = [];

  // Recursively attach decompositions. Children get IDEF0 numbers from their
  // parent activity, and their boundary arrows are the parent activity's ports.
  function attachDecomposition(activity, rawDecomposition, path) {
    if (rawDecomposition === undefined || rawDecomposition === null) return;
    const decomposition = Array.isArray(rawDecomposition)
      ? { activities: rawDecomposition }
      : rawDecomposition;
    if (!isObject(decomposition)) {
      diagnostics.push(diagnostic('error', 'model/decomposition', `${activity.number} 的 decomposition 必须是对象或活动数组。`, path));
      return;
    }
    const rawActivities = Array.isArray(decomposition.activities) ? decomposition.activities : [];
    if (!rawActivities.length) {
      diagnostics.push(diagnostic('error', 'model/decomposition-empty',
        `${activity.number} 声明了 decomposition 但没有任何活动。`, `${path}.activities`,
        '删除该 decomposition，或加入 3–6 个功能活动。'));
      return;
    }
    if (rawActivities.length > 6) {
      diagnostics.push(diagnostic('warning', 'model/too-many-activities',
        `${activity.number} 的拆解包含 ${rawActivities.length} 个活动，超过 IDEF0 建议的 3–6 个。`, `${path}.activities`,
        '合并相邻活动，或把这组活动拆到更深一层。'));
    }

    const diagram = {
      kind: 'decomposition',
      node: activity.number,
      page: `${activity.number}.html`,
      title: str(decomposition.title) || activity.label,
      note: str(decomposition.note) || activity.note,
      parentActivity: activity,
      boundary: activity.ports,
      activities: [],
      flows: [],
      depth: activity.depth + 1,
    };
    activity.decomposition = diagram;

    const localIds = new Set();
    rawActivities.forEach((rawActivity, index) => {
      if (!isObject(rawActivity)) {
        diagnostics.push(diagnostic('error', 'model/activity-invalid',
          `${activity.number} 的第 ${index + 1} 个活动必须是对象。`, `${path}.activities[${index}]`));
        return;
      }
      const number = activityNumber(activity.number, index);
      const label = str(rawActivity.label);
      if (!label) {
        diagnostics.push(diagnostic('error', 'model/activity-label',
          `${number} 缺少 label。`, `${path}.activities[${index}].label`,
          '每个活动用一个动词短语命名，例如 "校验库存"。'));
        return;
      }
      let id = explicitActivityId(rawActivity.id, number.toLowerCase(), `${path}.activities[${index}].id`, diagnostics);
      if (localIds.has(id) || (activityById.has(id) && activityById.get(id).number !== number)) {
        const unique = `${id}-${index + 1}`;
        diagnostics.push(diagnostic('warning', 'model/activity-id-rewritten',
          `活动 id "${id}" 重复，已改写为 "${unique}"。`, `${path}.activities[${index}].id`,
          '给同一层活动使用唯一 id。'));
        id = unique;
      }
      localIds.add(id);
      const child = {
        id,
        label,
        note: str(rawActivity.note),
        number,
        kind: 'activity',
        depth: diagram.depth,
        page: null,
        parent: activity,
        decomposition: null,
        ports: null,
      };
      child.ports = normalizePorts(rawActivity, `${path}.activities[${index}]`, child, diagnostics);
      auditMechanismRoles(child, `${path}.activities[${index}]`, diagnostics);
      activityById.set(id, child);
      activities.push(child);
      diagram.activities.push(child);
      if (rawActivity.decomposition !== undefined) {
        attachDecomposition(child, rawActivity.decomposition, `${path}.activities[${index}].decomposition`);
      }
    });

    // IDEF0 activity boxes normally carry all four ICOM roles. Warn once per
    // box so a first draft that only lists outputs is still buildable.
    for (const child of diagram.activities) {
      for (const kind of PORT_KINDS) {
        if (!child.ports[kind.key].length) {
          diagnostics.push(diagnostic('warning', 'model/activity-port-empty',
            `${child.number} ${child.label} 没有${kind.title}箭头。`, `${path}.activities`,
            `为 ${child.number} 补一个${kind.title}端口，或确认该功能确实不需要${kind.title}。`));
        }
      }
      if (textUnits(child.label) > 40) {
        diagnostics.push(diagnostic('warning', 'model/label-long',
          `${child.number} 的标签较长，可能压缩到 2 行后截断。`, `${path}.activities`,
          '把活动名控制在 12 个汉字以内，细节放进 note。'));
      }
    }

    diagrams.push(diagram);
    resolveFlows(diagram, decomposition.flows, path, diagnostics, activityById);
    checkDensity(diagram, path, diagnostics);
  }

  attachDecomposition(contextActivity, rawContext.decomposition, '$.context.decomposition');

  // Context page: one activity box, every port becomes a boundary arrow.
  const contextDiagram = {
    kind: 'context',
    node: 'A-0',
    page: 'index.html',
    title: normalizeMeta.title,
    note: normalizeMeta.subtitle || contextActivity.note,
    parentActivity: null,
    boundary: contextActivity.ports,
    activities: [contextActivity],
    flows: [],
    depth: 0,
  };
  contextActivity.page = 'index.html';
  for (const kind of PORT_KINDS) {
    for (const port of contextActivity.ports[kind.key]) {
      contextDiagram.flows.push({
        id: `boundary-${port.kind}-${port.id}`,
        label: port.label,
        from: { boundary: port.kind, port, side: port.side },
        to: { activity: contextActivity, port, side: port.side },
        boundary: 'from',
      });
    }
  }
  // Output ports flow from the box to the frame.
  contextDiagram.flows = contextDiagram.flows.map((flow) => (
    flow.from.port.kind === 'output'
      ? {
        ...flow,
        from: { activity: contextActivity, port: flow.from.port, side: 'right' },
        to: { boundary: 'output', port: flow.from.port, side: 'right' },
        boundary: 'to',
      }
      : flow
  ));

  // Resolve page links: an activity's page is its decomposition page.
  for (const activity of activities) {
    if (activity.decomposition) activity.page = activity.decomposition.page;
  }

  // Relative page links are only valid for same-directory HTML files.
  for (const activity of activities) {
    if (activity.decomposition && !/^[A-Za-z0-9][A-Za-z0-9_-]*\.html$/.test(activity.page)) {
      diagnostics.push(diagnostic('error', 'model/page-name', `页面文件名 "${activity.page}" 不安全。`, '$.context'));
    }
  }

  const errorCount = errors().length;
  if (errorCount) {
    return { ok: false, model: null, diagnostics };
  }

  // Build the page tree in document order: context first, then depth-first.
  const pages = [contextDiagram];
  const walk = (diagram) => {
    for (const activity of diagram.activities) {
      if (activity.decomposition) {
        pages.push(activity.decomposition);
        walk(activity.decomposition);
      }
    }
  };
  walk(contextDiagram);

  for (const [index, page] of pages.entries()) {
    page.index = index + 1;
    page.total = pages.length;
    page.parentPage = page.kind === 'context'
      ? null
      : pages.find((candidate) => candidate.kind === 'decomposition' && candidate.node === page.parentActivity.parent?.number)
        ?? (page.parentActivity.parent === contextActivity ? contextDiagram : null);
    // The parent page is the page whose box links here: for a decomposition of
    // activity X, it is the diagram that contains X.
    page.parentPage = page.kind === 'context'
      ? null
      : pages.find((candidate) => candidate.activities?.includes(page.parentActivity)) ?? contextDiagram;
    page.crumbs = [];
    let cursor = page;
    while (cursor) {
      page.crumbs.unshift({ node: cursor.node, title: cursor.title, file: cursor.page, current: cursor === page });
      cursor = cursor.parentPage;
    }
  }
  // Context page's own crumb.
  contextDiagram.crumbs = [{ node: 'A-0', title: contextDiagram.title, file: 'index.html', current: true }];

  const pageByFile = new Map(pages.map((page) => [page.page, page]));
  for (const page of pages) {
    for (const activity of page.activities) {
      if (activity.decomposition) {
        if (!pageByFile.has(activity.decomposition.page)) {
          diagnostics.push(diagnostic('error', 'model/page-missing', `活动 ${activity.number} 的拆解页缺失。`, '$'));
        }
      }
    }
  }

  const metaReturns = {
    ...normalizeMeta,
    node: 'A-0',
    pageCount: pages.length,
    activityCount: activities.length - 1,
    // Number of diagram levels, counting the context sheet: A-0/A0/A1 = 3.
    depth: Math.max(0, ...pages.map((page) => page.depth)) + 1,
  };

  const normalized = {
    schemaVersion: SCHEMA_VERSION,
    meta: metaReturns,
    context: contextActivity,
    activities,
    diagrams: pages,
    pages,
    activityById,
    pageByFile,
  };

  return { ok: errors().length === 0, model: normalized, diagnostics };
}

function resolveFlows(diagram, rawFlows, path, diagnostics, activityById) {
  const list = Array.isArray(rawFlows) ? rawFlows : [];
  if (rawFlows !== undefined && !Array.isArray(rawFlows)) {
    diagnostics.push(diagnostic('error', 'model/flows', `${diagram.node} 的 flows 必须是数组。`, `${path}.flows`));
    return;
  }
  const usedBoundary = new Set();
  const seenPairs = new Set();

  list.forEach((rawFlow, index) => {
    const flowPath = `${path}.flows[${index}]`;
    if (!isObject(rawFlow)) {
      diagnostics.push(diagnostic('error', 'model/flow-invalid', 'flow 必须是 {from,to} 对象。', flowPath));
      return;
    }
    const fromRaw = str(rawFlow.from);
    const toRaw = str(rawFlow.to);
    if (!fromRaw || !toRaw) {
      diagnostics.push(diagnostic('error', 'model/flow-endpoints',
        'flow 需要 from 与 to，例如 {"from":"接收订单.有效订单","to":"库存分配.有效订单"}。', flowPath,
        '端口引用写作 "活动id.端口id"；边界端口写作 ".端口id"。'));
      return;
    }

    const from = parseEndpoint(fromRaw, diagram, 'from', flowPath, diagnostics, activityById);
    const to = parseEndpoint(toRaw, diagram, 'to', flowPath, diagnostics, activityById);
    if (!from || !to) return;

    if (from.boundary && to.boundary) {
      diagnostics.push(diagnostic('error', 'model/flow-boundary-only',
        `flow ${fromRaw} → ${toRaw} 两端都是边界，没有连接任何活动。`, flowPath));
      return;
    }
    if (!from.boundary && from.port.kind !== 'output') {
      diagnostics.push(diagnostic('error', 'model/flow-source-kind',
        `flow 源 ${fromRaw} 不是输出端口（${PORT_KIND_INFO[from.port.kind].title}）。`, flowPath,
        '内部箭头必须从某个活动的输出出发；边界输入请写作 ".端口id"。'));
      return;
    }
    if (!to.boundary && to.port.kind === 'output') {
      diagnostics.push(diagnostic('error', 'model/flow-target-kind',
        `flow 目标 ${toRaw} 是输出端口；输出只能流向其他活动的输入/控制/机制或父层边界。`, flowPath));
      return;
    }
    if (!from.boundary && !to.boundary && from.activity === to.activity) {
      diagnostics.push(diagnostic('warning', 'model/flow-self',
        `flow ${fromRaw} → ${toRaw} 连接同一活动，已忽略。`, flowPath));
      return;
    }
    if (from.boundary && !to.boundary) {
      // A boundary arrow's role may not silently change on the child diagram:
      // the box side carries the ICOM meaning. Keep the model honest.
      if (from.port.kind !== to.port.kind) {
        diagnostics.push(diagnostic('error', 'model/boundary-role-change',
          `边界${PORT_KIND_INFO[from.port.kind].title} "${from.port.label}" 在子图接入了${PORT_KIND_INFO[to.port.kind].title}端口；IDEF0 边界箭头要保持 ICOM 角色。`, flowPath,
          '把子活动端口改成相同角色，或在父层增加一个同角色端口。'));
        return;
      }
      usedBoundary.add(`${from.port.kind}:${from.port.id}`);
    }
    if (to.boundary) {
      usedBoundary.add(`${to.port.kind}:${to.port.id}`);
    }

    const pairKey = `${endpointKey(from)}→${endpointKey(to)}`;
    if (seenPairs.has(pairKey)) {
      diagnostics.push(diagnostic('warning', 'model/flow-duplicate',
        `flow ${fromRaw} → ${toRaw} 重复出现。`, flowPath));
    }
    seenPairs.add(pairKey);

    const label = str(rawFlow.label)
      || (from.boundary ? from.port.label : from.port.label)
      || to.port.label;
    const note = str(rawFlow.note);
    diagram.flows.push({
      id: `${diagram.node}-flow-${index + 1}`,
      label,
      note,
      from,
      to,
      boundary: from.boundary ? 'from' : (to.boundary ? 'to' : null),
      role: from.boundary ? from.port.kind : (to.boundary ? to.port.kind : to.port.kind),
      roleChanged: false,
    });
  });

  // Parent ICOM arrows that never appear on the child diagram break the
  // decomposition chain. Report one warning per unused port.
  for (const kind of PORT_KINDS) {
    for (const port of diagram.boundary[kind.key]) {
      if (!usedBoundary.has(`${port.kind}:${port.id}`)) {
        diagnostics.push(diagnostic('warning', 'model/boundary-unused',
          `${diagram.node} 没有延续父层${kind.title}箭头 "${port.label}"。`, `${path}.flows`,
          '为它补一条从 ".端口id" 出发的 flow，或从父层删除该端口。'));
      }
    }
  }

  // Dangling internal ports make the diagram hard to read; warn without
  // blocking a first draft.
  for (const activity of diagram.activities) {
    for (const kind of PORT_KINDS) {
      for (const port of activity.ports[kind.key]) {
        const connected = diagram.flows.some((flow) => (
          (flow.from.activity === activity && flow.from.port === port)
          || (flow.to.activity === activity && flow.to.port === port)
        ));
        if (!connected) {
          diagnostics.push(diagnostic('warning', 'model/port-unconnected',
            `${activity.number} 的${kind.title} "${port.label}" 没有连接任何箭头。`, `${path}.flows`));
        }
      }
    }
  }
}

function endpointKey(endpoint) {
  return endpoint.boundary ? `.${endpoint.port.id}` : `${endpoint.activity.id}.${endpoint.port.id}`;
}

function parseEndpoint(raw, diagram, role, path, diagnostics, activityById) {
  if (raw.startsWith('.')) {
    const portRef = raw.slice(1);
    const port = resolvePort(diagram.boundary, portRef);
    if (!port) {
      diagnostics.push(diagnostic('error', 'model/flow-boundary-unknown',
        `边界端口 "${portRef}" 不存在。可用端口：${boundaryPortNames(diagram.boundary)}。`, `${path}.${role}`,
        '边界端口来自父层活动；检查拼写，或先在父层活动上声明该端口。'));
      return null;
    }
    if (role === 'to' && port.kind !== 'output') {
      diagnostics.push(diagnostic('error', 'model/flow-boundary-target',
        `边界箭头只能指向父层的输出端口；"${portRef}" 是${PORT_KIND_INFO[port.kind].title}。`, `${path}.${role}`));
      return null;
    }
    return { boundary: port.kind, port, side: port.side };
  }
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot === raw.length - 1) {
    diagnostics.push(diagnostic('error', 'model/flow-reference',
      `端点 "${raw}" 需要写作 "活动id.端口id" 或 ".边界端口id"。`, `${path}.${role}`));
    return null;
  }
  const activityRef = raw.slice(0, dot);
  const portRef = raw.slice(dot + 1);
  const activity = resolveActivity(diagram, activityRef);
  if (!activity) {
    diagnostics.push(diagnostic('error', 'model/flow-activity-unknown',
      `活动 "${activityRef}" 不在 ${diagram.node} 中。可用活动：${diagram.activities.map((entry) => `${entry.id}(${entry.number})`).join('、')}。`, `${path}.${role}`,
      'flow 只能引用同一张图内的活动；跨层连接请通过父层边界端口。'));
    return null;
  }
  const port = resolvePort(activity.ports, portRef);
  if (!port) {
    diagnostics.push(diagnostic('error', 'model/flow-port-unknown',
      `活动 ${activity.number} 没有端口 "${portRef}"。可用端口：${portList(activity.ports).map((entry) => entry.id).join('、')}。`, `${path}.${role}`,
      '端口 id 默认等于 label；也可以显式写 {"id":"short","label":"..."}。'));
    return null;
  }
  return { activity, port, side: port.side, boundary: null };
}

function resolveActivity(diagram, ref) {
  return diagram.activities.find((activity) => (
    activity.id === ref || activity.label === ref || activity.number === ref
  )) ?? null;
}

function resolvePort(ports, ref) {
  return portList(ports).find((port) => port.id === ref || port.label === ref) ?? null;
}

function boundaryPortNames(ports) {
  return portList(ports).map((port) => `${port.kind[0].toUpperCase()}${port.kind.slice(1)}:${port.id}`).join('、') || '（无）';
}

/** Collect the ICOM legend and counts used by the page shell and receipt. */
export function modelSummary(model) {
  const pages = model.pages.map((page) => ({
    node: page.node,
    title: page.title,
    file: page.page,
    parent: page.parentPage?.page ?? null,
    depth: page.depth,
    activities: page.activities.length,
    decomposed: page.activities.filter((activity) => activity.decomposition).length,
    density: diagramDensity(page),
  }));
  const ports = { input: 0, control: 0, output: 0, mechanism: 0 };
  const flows = { boundary: 0, internal: 0 };
  for (const page of model.pages) {
    for (const activity of page.activities) {
      for (const kind of PORT_KINDS) ports[kind.kind] += activity.ports[kind.key].length;
    }
    for (const flow of page.flows) {
      if (flow.boundary) flows.boundary += 1;
      else flows.internal += 1;
    }
  }
  return {
    pages,
    counts: {
      pages: model.pages.length,
      activities: model.activities.length - 1,
      diagrams: model.pages.length - 1,
      ports,
      flows,
    },
  };
}

export { PORT_KINDS };
