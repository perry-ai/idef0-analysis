// SVG for one IDEF0 sheet. The look follows a classic colored IDEF0 print:
// a light paper sheet, a full-width header strip, a full-width bottom title
// strip, pastel activity boxes, and role-colored orthogonal arrows.

import { fitLine } from './layout.mjs';
import { wrapText } from './text.mjs';

export function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const COLOR_CLASS = {
  input: 'in',
  control: 'ctrl',
  output: 'out',
  mechanism: 'mech',
};

const STATUS_OPTIONS = ['WORKING', 'DRAFT', 'RECOMMENDED', 'PUBLICATION'];

function round(value) {
  return Math.round(value * 100) / 100;
}

function pointsToPath(points) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x)} ${round(point.y)}`).join(' ');
}

function textLines(lines, { x, y, className, anchor = 'start', lineHeight = 14 }) {
  return lines.map((line, index) => (
    `<text class="${className}" x="${round(x)}" y="${round(y + index * lineHeight)}" text-anchor="${anchor}">${escapeXml(line)}</text>`
  )).join('');
}

function infoCell({ x, y, w, h, label, value, anchor = 'start', strong = false, valueSize = 10.5 }) {
  const textX = anchor === 'center' ? x + w / 2 : (anchor === 'end' ? x + w - 8 : x + 8);
  const fitted = fitLine(value, w - 16, valueSize);
  return `<text class="info-key" x="${round(textX)}" y="${round(y + 11)}" text-anchor="${anchor}">${escapeXml(label)}</text>
<text class="info-value${strong ? ' info-value-strong' : ''}" x="${round(textX)}" y="${round(y + 24)}" font-size="${valueSize}" text-anchor="${anchor}">${escapeXml(fitted)}</text>`;
}

function statusChips({ x, y, status }) {
  const active = String(status || '').toUpperCase();
  return STATUS_OPTIONS.map((option, index) => {
    const chipX = x + index * 108;
    const isActive = active === option || (active === 'REVIEW' && option === 'DRAFT') || (active === 'FINAL' && option === 'PUBLICATION');
    return `<g class="status-chip${isActive ? ' is-active' : ''}" data-status="${option}" transform="translate(${round(chipX)} ${round(y)})" role="button" tabindex="0" aria-label="状态 ${option}：查看定义与历史" aria-pressed="${isActive ? 'true' : 'false'}">
            <rect class="status-chip-box" width="100" height="19" rx="3"/>
            <text class="status-chip-text" x="50" y="13" text-anchor="middle">${escapeXml(option)}</text>
          </g>`;
  }).join('');
}

function renderTopBlock(topBlock, diagram, meta) {
  const { x, y, w } = topBlock;
  const rows = [30, 30, 34];
  const y1 = y + rows[0];
  const y2 = y1 + rows[1];
  const y3 = y2 + rows[2];
  const history = Array.isArray(meta.statusHistory) ? meta.statusHistory : [];
  const lastApproval = [...history].reverse()
    .find((entry) => entry.to === String(meta.status || '').toUpperCase())
    ?? history[history.length - 1];
  const statusValue = lastApproval
    ? `${meta.status || 'DRAFT'} · ${lastApproval.at || '—'} · ${lastApproval.by || '—'}`
    : (meta.status || 'DRAFT');
  const columns1 = [
    { f: 0.27, label: 'USED AT · IDEF0', value: meta.project || meta.title },
    { f: 0.15, label: 'AUTHOR', value: meta.author || '—' },
    { f: 0.23, label: 'PROJECT', value: meta.project || meta.title },
    { f: 0.12, label: 'DATE', value: meta.date || '—' },
    { f: 0.08, label: 'REV', value: String(meta.revision || 1) },
    { f: 0.15, label: 'CONTEXT', value: 'A-0' },
  ];
  const columns2 = [
    { f: 0.58, label: 'NOTES', value: meta.purpose || meta.subtitle || '—' },
    { f: 0.26, label: 'READER', value: meta.viewpoint || '—' },
    { f: 0.16, label: 'STATUS', value: statusValue },
  ];

  let cursor = x;
  const row1 = columns1.map((column) => {
    const cellW = w * column.f;
    const markup = `<g class="info-cell">
          ${infoCell({ x: cursor, y, w: cellW, h: rows[0], label: column.label, value: column.value })}
        </g>`;
    const separator = `<line class="info-line" x1="${round(cursor)}" y1="${round(y)}" x2="${round(cursor)}" y2="${round(y1)}"/>`;
    cursor += cellW;
    return `${separator}${markup}`;
  }).join('\n');

  cursor = x;
  const row2 = columns2.map((column) => {
    const cellW = w * column.f;
    const markup = `<g class="info-cell">
          ${infoCell({ x: cursor, y: y1, w: cellW, h: rows[1], label: column.label, value: column.value })}
        </g>`;
    const separator = `<line class="info-line" x1="${round(cursor)}" y1="${round(y1)}" x2="${round(cursor)}" y2="${round(y2)}"/>`;
    cursor += cellW;
    return `${separator}${markup}`;
  }).join('\n');

  const statusLabel = `<text class="info-key" x="${round(x + 10)}" y="${round(y2 + 13)}">STATUS</text>`;
  const chips = statusChips({ x: x + 62, y: y2 + 8, status: meta.status });
  const sheet = `<text class="info-key" x="${round(x + w - 10)}" y="${round(y2 + 13)}" text-anchor="end">SHEET ${diagram.index} / ${diagram.total}</text>`;

  return `<g class="info-block top-info">
        <rect class="info-bg" x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(y3 - y)}"/>
        ${row1}
        <line class="info-line" x1="${round(x)}" y1="${round(y1)}" x2="${round(x + w)}" y2="${round(y1)}"/>
        ${row2}
        <line class="info-line" x1="${round(x)}" y1="${round(y2)}" x2="${round(x + w)}" y2="${round(y2)}"/>
        ${statusLabel}
        ${chips}
        ${sheet}
      </g>`;
}

function renderBottomBlock(block, diagram) {
  const { x, y, w } = block;
  const leftW = 150;
  const rightW = 140;
  const titleW = w - leftW - rightW;
  return `<g class="info-block bottom-info">
        <rect class="info-bg" x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(block.h)}"/>
        <line class="info-line" x1="${round(x)}" y1="${round(y)}" x2="${round(x + w)}" y2="${round(y)}"/>
        <line class="info-line" x1="${round(x + leftW)}" y1="${round(y)}" x2="${round(x + leftW)}" y2="${round(y + block.h)}"/>
        <line class="info-line" x1="${round(x + leftW + titleW)}" y1="${round(y)}" x2="${round(x + leftW + titleW)}" y2="${round(y + block.h)}"/>
        <text class="info-key" x="${round(x + 10)}" y="${round(y + 16)}">NODE</text>
        <text class="bottom-node" x="${round(x + 10)}" y="${round(y + 42)}">${escapeXml(diagram.node)}</text>
        <text class="info-key" x="${round(x + leftW + 12)}" y="${round(y + 16)}">TITLE</text>
        <text class="bottom-title" x="${round(x + leftW + titleW / 2)}" y="${round(y + 39)}" text-anchor="middle">${escapeXml(fitLine(diagram.title, titleW - 28, 16))}</text>
        <text class="info-key" x="${round(x + leftW + titleW + 12)}" y="${round(y + 16)}">NUMBER</text>
        <text class="bottom-number" x="${round(x + leftW + titleW + 12)}" y="${round(y + 40)}">${escapeXml(`${diagram.index} / ${diagram.total}`)}</text>
      </g>`;
}

export function renderSvg(layout, diagram, meta, options = {}) {
  const { width, height, frame, inner, topBlock, bottomBlock, boxes, routes } = layout;
  const pageNode = diagram.node;
  const pageTitle = diagram.title;
  const hrefForPage = options.hrefForPage ?? ((page) => page.page);
  const activityTarget = (activity) => (
    activity.decomposition ? hrefForPage(activity.decomposition) : ''
  );

  const marker = (color) => (
    `<marker id="arrow-${color}" viewBox="0 0 10 10" refX="9.2" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path class="marker-${color}" d="M0 0.6 L10 5 L0 9.4 Z"/>
        </marker>`
  );

  const samePoints = (left, right) => left.length === right.length
    && left.every((point, index) => Math.abs(point.x - right[index].x) < 0.01 && Math.abs(point.y - right[index].y) < 0.01);

  const flowMarkup = routes.map((route) => {
    const color = COLOR_CLASS[route.color] || 'in';
    const label = route.label;
    const segments = route.segments ?? [{ points: route.points, marker: true }];
    const branches = route.branches ?? [];
    const segmentMarkup = segments.map((segment) => {
      const d = pointsToPath(segment.points);
      const marker = segment.marker === false ? '' : ` marker-end="url(#arrow-${color})"`;
      const branch = branches.find((candidate) => samePoints(candidate.points, segment.points));
      const role = segment.role || (branch ? 'branch' : 'shared');
      const segmentTargets = segment.targets ?? (branch?.flow.to.activity ? [branch.flow.to.activity.id] : []);
      const segmentSources = segment.sources ?? (branch?.flow.from.activity ? [branch.flow.from.activity.id] : []);
      const segmentAttributes = [
        `data-segment-role="${role}"`,
        segmentTargets.length ? `data-segment-targets="${escapeXml(segmentTargets.join(' '))}"` : '',
        segmentSources.length ? `data-segment-sources="${escapeXml(segmentSources.join(' '))}"` : '',
      ].filter(Boolean).join(' ');
      return `        <g class="flow-segment" ${segmentAttributes}>
          <path class="flow-path" d="${d}"${marker}/>
          <path class="flow-motion" d="${d}"/>
        </g>`;
    }).join('\n');
    const targetIds = (route.toIds ?? []).join(' ');
    const sourceIds = (route.fromIds ?? []).join(' ');
    const attributes = [
      `data-flow-id="${escapeXml(route.id)}"`,
      `data-flow-mode="${escapeXml(route.mode || 'single')}"`,
      route.flow?.from?.boundary ? `data-flow-boundary-from="${escapeXml(route.flow.from.port.id)}"` : '',
      route.flow?.to?.boundary ? `data-flow-boundary-to="${escapeXml(route.flow.to.port.id)}"` : '',
      route.fromId ? `data-flow-from="${escapeXml(route.fromId)}"` : '',
      route.toId ? `data-flow-to="${escapeXml(route.toId)}"` : '',
      targetIds ? `data-flow-targets="${escapeXml(targetIds)}"` : '',
      sourceIds ? `data-flow-sources="${escapeXml(sourceIds)}"` : '',
    ].filter(Boolean).join(' ');
    const labelMarkup = label
      ? textLines(label.lines, {
        x: label.x,
        y: label.y,
        className: `flow-label flow-label-${color}`,
        anchor: label.anchor,
        lineHeight: label.lineHeight,
      })
        + (label.targetHint
          ? `<text class="flow-label flow-label-${color} flow-label-target" x="${round(label.targetHint.x)}" y="${round(label.targetHint.y)}" text-anchor="${label.targetHint.anchor}">${escapeXml(label.targetHint.text)}</text>`
          : '')
      : '';
    const hintText = label?.targetHint?.text ?? '';
    const labelText = label ? label.lines.join(' ') : '';
    const labelGroup = label
      ? `      <g class="flow-label-group" data-flow-id="${escapeXml(route.id)}" data-flow-label="${escapeXml(labelText)}"${hintText ? ` data-flow-target-hint="${escapeXml(hintText)}"` : ''} role="button" tabindex="0" aria-label="高亮流：${escapeXml(labelText)}" aria-pressed="false">
        <rect class="flow-label-hit" x="${round(label.rect.x)}" y="${round(label.rect.y)}" width="${round(label.rect.w)}" height="${round(label.rect.h)}" rx="3"/>
${labelMarkup}
      </g>`
      : '';
    const leaderMarkup = route.leader
      ? `<path class="flow-leader" d="${pointsToPath(route.leader)}"/>`
      : '';
    return `      <g class="flow flow-${color}" ${attributes}>
${leaderMarkup}
${segmentMarkup}
      </g>
${labelGroup}`;
  }).join('\n');

  const boxMarkup = boxes.map((box) => {
    const activity = box.activity;
    const label = wrapText(activity.label, box.w - 28, 14.5, 2);
    const note = activity.note ? wrapText(activity.note, box.w - 44, 10.5, 2) : { lines: [] };
    const labelHeight = label.lines.length * 18;
    const noteHeight = note.lines.length ? 5 + note.lines.length * 12 : 0;
    const total = labelHeight + noteHeight;
    const labelTop = box.y + (box.h - total) / 2 + 13;
    const noteTop = labelTop + labelHeight + 5;
    const decomposes = Boolean(activity.decomposition);
    const href = activityTarget(activity);
    const aria = `${activity.number} ${activity.label}`
      + (decomposes ? `，可拆解，双击或右键打开 ${activity.decomposition.page.replace(/\.html$/u, '')} 拆解图` : '，查看详情');
    const badge = decomposes
      ? `<g class="decomp-badge" aria-hidden="true" transform="translate(${round(box.x + box.w - 18)} ${round(box.y + 7)})">
          <rect class="badge-disc" width="11" height="11" rx="2.5"/>
          <path class="badge-plus" d="M5.5 2.4v6.2M2.4 5.5h6.2"/>
        </g>`
      : '';

    return `      <g class="activity" data-tone="${box.tone}" data-activity-id="${escapeXml(activity.id)}" data-number="${escapeXml(activity.number)}" data-label="${escapeXml(activity.label)}"${decomposes ? ` data-page="${escapeXml(href)}"` : ''} tabindex="0" role="button" aria-label="${escapeXml(aria)}">
        <rect class="activity-box" x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="3"/>
        <rect class="activity-edge" x="${round(box.x)}" y="${round(box.y)}" width="3.5" height="${round(box.h)}" rx="1.5"/>
${textLines(label.lines, { x: box.x + box.w / 2, y: labelTop, className: 'activity-label', anchor: 'middle', lineHeight: 18 })}
${note.lines.length ? textLines(note.lines, { x: box.x + box.w / 2, y: noteTop, className: 'activity-note', anchor: 'middle', lineHeight: 12 }) : ''}
        <text class="activity-number" x="${round(box.x + box.w - 9)}" y="${round(box.y + box.h - 7)}" text-anchor="end">${escapeXml(activity.number)}</text>
${badge}
        <title>${escapeXml(`${activity.number} ${activity.label}${activity.note ? ` — ${activity.note}` : ''}${decomposes ? '（双击打开拆解图）' : ''}`)}</title>
      </g>`;
  }).join('\n');

  return `<svg class="diagram" viewBox="0 0 ${round(width)} ${round(height)}" data-sheet-width="${round(width)}" data-sheet-height="${round(height)}" data-idef0-node="${escapeXml(pageNode)}" role="img" aria-labelledby="idef0-title idef0-desc">
      <title id="idef0-title">${escapeXml(`${pageNode} ${pageTitle}`)}</title>
      <desc id="idef0-desc">${escapeXml(`IDEF0 功能分解图：${pageTitle}。${diagram.activities.length} 个活动。双击可拆解的活动打开下一层。`)}</desc>
      <defs>
        ${marker('in')}
        ${marker('ctrl')}
        ${marker('out')}
        ${marker('mech')}
      </defs>
      <g class="viewport" id="viewport">
        <g class="sheet">
          <rect class="sheet-bg" x="${frame.x - 6}" y="${frame.y - 6}" width="${round(frame.w + 12)}" height="${round(frame.h + 12)}" rx="8"/>
          ${renderTopBlock(topBlock, diagram, meta)}
          ${renderBottomBlock(bottomBlock, diagram)}
          <rect class="frame-outer" x="${round(frame.x)}" y="${round(frame.y)}" width="${round(frame.w)}" height="${round(frame.h)}"/>
          <rect class="frame-inner" x="${round(inner.x)}" y="${round(inner.y)}" width="${round(inner.w)}" height="${round(inner.h)}"/>

          <g class="activities">
${boxMarkup}
          </g>

          <g class="flows">
${flowMarkup}
          </g>
        </g>
      </g>
    </svg>`;
}
