// Geometry for one IDEF0 sheet.
//
// The context diagram (A-0) keeps the classic layout: one large box, labels on
// the long boundary arrows, and no channel bands. Decomposition sheets use a
// lane-and-row router:
//
//   [label column][control lanes]        top band
//   +----------------------------------------------+
//   |  A1 \                                        |
//   |       A2 \                                   |
//   |            A3 \                              |
//   |                 A4 \                         |
//   |                      A5                      |
//   +----------------------------------------------+
//   [label column][mechanism lanes]      bottom band
//
// Control and mechanism arrows share a bundle trunk above/below the boxes, get
// one horizontal row each, and branch down/up to their activity ports. The
// labels live in a dedicated column left of the lanes, so no vertical line can
// cross the text. Each different flow gets its own x lane and its own y row;
// rows are at least one text line apart. That is the hard geometry constraint
// from R-011.
//
// Everything here is deterministic and side-effect free.

import { PORT_KIND_INFO, PORT_KINDS } from './model.mjs';
import { fitLine, textWidth, wrapText } from './text.mjs';
import { layoutDiagram as layoutClassic } from './layout-classic.mjs';

export const BOX_W = 164;
export const BOX_H = 84;
export const DX = 228;
export const DY = 90;
export const FRAME_MARGIN = 18;
export const FRAME_INSET = 6;
export const TOP_BLOCK_H = 94;
export const BOTTOM_BLOCK_H = 56;
export const LEFT_SPACE = 148;
export const RIGHT_SPACE = 170;
export const MIN_WIDTH = 1060;
export const LABEL_FONT = 11.5;
export const LABEL_LINE = 14;
export const HINT_FONT = 9.5;
const LABEL_COL_MAX = 150;
const LABEL_GAP = 5;
const HINT_LINE = 11;
const BOX_TONES = 6;

function rect(x, y, w, h) {
  return { x, y, w, h };
}

function intersects(a, b, pad = 0) {
  return !(a.x + a.w + pad <= b.x
    || b.x + b.w + pad <= a.x
    || a.y + a.h + pad <= b.y
    || b.y + b.h + pad <= a.y);
}

function dedupePoints(points) {
  const out = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) out.push(point);
  }
  return out;
}

function activityPorts(activity, kind) {
  const entry = PORT_KINDS.find((candidate) => candidate.kind === kind);
  return activity.ports[entry.key];
}

function boundaryColor(flow) {
  if (flow.from.boundary) return flow.from.port.kind;
  if (flow.to.boundary) return 'output';
  return flow.to.port.kind;
}

function horizontalSegments(points) {
  const segments = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x - b.x) > 4) {
      segments.push({
        x1: Math.min(a.x, b.x),
        x2: Math.max(a.x, b.x),
        y: a.y,
        length: Math.abs(a.x - b.x),
      });
    }
  }
  return segments;
}

function pointAtFraction(points, fraction) {
  const lengths = [];
  let total = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const length = Math.abs(points[index + 1].x - points[index].x)
      + Math.abs(points[index + 1].y - points[index].y);
    lengths.push(length);
    total += length;
  }
  if (!total) return points[0];
  let target = total * fraction;
  for (let index = 0; index < lengths.length; index += 1) {
    if (target <= lengths[index] || index === lengths.length - 1) {
      const ratio = Math.max(0, Math.min(1, target / lengths[index]));
      return {
        x: points[index].x + (points[index + 1].x - points[index].x) * ratio,
        y: points[index].y + (points[index + 1].y - points[index].y) * ratio,
      };
    }
    target -= lengths[index];
  }
  return points[points.length - 1];
}

function blockHeight(lines, hint) {
  return Math.max(1, lines.length) * LABEL_LINE + (hint && !hint.inline ? HINT_LINE : 0);
}

function makeLabel({ lines, truncated, width, anchorX, anchor, top, hint }) {
  const height = blockHeight(lines, hint);
  const inlineHint = Boolean(hint && hint.inline);
  // An inline target hint keeps the row one text line tall: the label text
  // and the hint sit side by side, in reading order for the anchor.
  const textAnchorX = inlineHint && anchor === 'end' ? anchorX - hint.width - 8 : anchorX;
  const hintAnchorX = inlineHint && anchor === 'start' ? anchorX + width + 8 : anchorX;
  const textLeft = anchor === 'middle' ? textAnchorX - width / 2
    : (anchor === 'end' ? textAnchorX - width : textAnchorX);
  const hintLeft = hint ? (anchor === 'middle' ? hintAnchorX - hint.width / 2
    : (anchor === 'end' ? hintAnchorX - hint.width : hintAnchorX)) : 0;
  const rectLeft = hint ? Math.min(textLeft, hintLeft) : textLeft;
  const rectRight = Math.max(textLeft + width, hint ? hintLeft + hint.width : -Infinity);
  return {
    lines,
    truncated,
    width,
    font: LABEL_FONT,
    lineHeight: LABEL_LINE,
    x: textAnchorX,
    y: top + LABEL_FONT,
    anchor,
    rect: { x: rectLeft - 2, y: top, w: rectRight - rectLeft + 4, h: height + 2 },
    targetHint: hint
      ? {
        text: hint.text,
        width: hint.width,
        font: HINT_FONT,
        x: hintAnchorX,
        y: inlineHint ? top + LABEL_FONT : top + lines.length * LABEL_LINE + HINT_LINE - 1,
        anchor,
      }
      : null,
  };
}

// "A1/A2/A3" or "A1-A5"; used as the lightweight R-002 target hint.
function formatTargets(numbers, order) {
  const positions = numbers
    .map((number) => ({ number, index: order.indexOf(number) }))
    .filter((entry) => entry.index >= 0)
    .sort((left, right) => left.index - right.index);
  const runs = [];
  for (const entry of positions) {
    const last = runs[runs.length - 1];
    if (last && entry.index === last.end + 1) last.end = entry.index;
    else runs.push({ start: entry.index, end: entry.index });
  }
  const parts = runs.map((run) => {
    if (run.start === run.end) return order[run.start];
    if (run.end === run.start + 1) return `${order[run.start]}/${order[run.end]}`;
    return `${order[run.start]}\u2013${order[run.end]}`;
  });
  return `\u2192 ${parts.join('/')}`;
}

class LaneBook {
  constructor(gap) {
    this.gap = gap;
    this.entries = [];
  }

  conflicts(x, y1, y2, gap = this.gap) {
    const low = Math.min(y1, y2);
    const high = Math.max(y1, y2);
    return this.entries.some((entry) => (
      Math.abs(entry.x - x) < gap
      && !(high <= entry.y1 + 0.01 || low >= entry.y2 - 0.01)
    ));
  }

  reserve(x, y1, y2) {
    this.entries.push({ x, y1: Math.min(y1, y2), y2: Math.max(y1, y2) });
    return x;
  }

  allocate(preferred, y1, y2, { min = -Infinity, max = Infinity, gap = this.gap, step = 6 } = {}) {
    const clampX = (value) => Math.max(min, Math.min(max, value));
    const base = clampX(preferred);
    if (!this.conflicts(base, y1, y2, gap)) return this.reserve(base, y1, y2);
    for (let distance = step; distance <= 480; distance += step) {
      for (const sign of [1, -1]) {
        const candidate = clampX(base + sign * distance);
        if (candidate === base) continue;
        if (!this.conflicts(candidate, y1, y2, gap)) return this.reserve(candidate, y1, y2);
      }
    }
    return this.reserve(base, y1, y2);
  }
}

function boxHeightFor(activity) {
  const maxPorts = Math.max(1, ...PORT_KINDS.map((kind) => activity.ports[kind.key].length));
  return Math.max(BOX_H, maxPorts * 24 + 18);
}

export function layoutDiagram(diagram, meta = {}) {
  if (diagram.kind === 'context') return layoutClassic(diagram, meta);
  return layoutDecomposition(diagram, meta);
}

function layoutDecomposition(diagram, meta) {
  const activities = diagram.activities;
  const n = activities.length;
  const boxIndex = new Map(activities.map((activity, index) => [activity.id, index]));
  const activityOrder = activities.map((activity) => activity.number);

  // Classify every flow before placing boxes so lanes and rows can be budgeted.
  const classified = diagram.flows.map((flow) => {
    if (flow.from.boundary) {
      return { flow, route: `boundary-${flow.from.port.kind}`, kind: flow.from.port.kind };
    }
    if (flow.to.boundary) {
      return { flow, route: 'boundary-output', kind: 'output' };
    }
    const source = boxIndex.get(flow.from.activity.id);
    const target = boxIndex.get(flow.to.activity.id);
    const targetKind = flow.to.port.kind;
    if (target > source) {
      if (targetKind === 'mechanism') return { flow, route: 'forward-mechanism', source, target, kind: targetKind };
      if (target === source + 1) return { flow, route: 'forward-local', source, target, kind: targetKind };
      return { flow, route: 'forward', source, target, kind: targetKind };
    }
    return { flow, route: 'feedback', source, target, kind: targetKind };
  });

  // Boundary arrows that share a port are one bundle: one trunk from the
  // frame, one bus, then branches to each activity.
  const boundaryGroups = new Map();
  let singleEntries = [];
  for (const entry of classified) {
    if (entry.route.startsWith('boundary-')) {
      const key = entry.route === 'boundary-output'
        ? `out:${entry.flow.to.port.id}`
        : `${entry.route}:${entry.flow.from.port.id}`;
      const list = boundaryGroups.get(key) ?? [];
      list.push(entry);
      boundaryGroups.set(key, list);
    } else {
      singleEntries.push(entry);
    }
  }

  const boundaryBundles = [];
  for (const [key, entries] of boundaryGroups) {
    if (entries.length === 1) {
      singleEntries.push(entries[0]);
      continue;
    }
    boundaryBundles.push({
      key,
      type: entries[0].route,
      entries,
      port: entries[0].route === 'boundary-output' ? entries[0].flow.to.port : entries[0].flow.from.port,
      lane: 0,
    });
  }

  const controlBundles = boundaryBundles.filter((bundle) => bundle.type === 'boundary-control');
  const inputBundles = boundaryBundles.filter((bundle) => bundle.type === 'boundary-input');
  const mechanismBundles = boundaryBundles.filter((bundle) => bundle.type === 'boundary-mechanism');
  const outputBundles = boundaryBundles.filter((bundle) => bundle.type === 'boundary-output');
  controlBundles.forEach((bundle, index) => { bundle.lane = index; });
  inputBundles.forEach((bundle, index) => { bundle.lane = index; });
  mechanismBundles.forEach((bundle, index) => { bundle.lane = index; });
  outputBundles.forEach((bundle, index) => { bundle.lane = index; });

  // Internal flows that leave the same output port also share one trunk.
  const internalGroups = new Map();
  const ungrouped = [];
  for (const entry of singleEntries) {
    const internal = !entry.flow.from.boundary && !entry.flow.to.boundary;
    if (internal && ['forward', 'forward-local', 'feedback'].includes(entry.route)) {
      const key = `${entry.flow.from.activity.id}.${entry.flow.from.port.id}`;
      const list = internalGroups.get(key) ?? [];
      list.push(entry);
      internalGroups.set(key, list);
    } else {
      ungrouped.push(entry);
    }
  }
  const internalBundles = [];
  for (const [key, entries] of internalGroups) {
    if (entries.length < 2) {
      ungrouped.push(...entries);
      continue;
    }
    const direction = entries.every((entry) => entry.route === 'feedback')
      ? 'lower'
      : (entries.every((entry) => entry.route === 'forward' || entry.route === 'forward-local') ? 'upper' : null);
    const kinds = new Set(entries.map((entry) => entry.flow.to.port.kind));
    const supported = direction === 'upper'
      ? [...kinds].every((kind) => kind === 'input' || kind === 'control')
      : direction === 'lower'
        ? [...kinds].every((kind) => kind === 'input' || kind === 'mechanism')
        : false;
    if (!direction || !supported) {
      ungrouped.push(...entries);
      continue;
    }
    internalBundles.push({
      key,
      type: 'internal-fanout',
      direction,
      source: entries[0].source,
      entries,
      lane: 0,
    });
  }
  singleEntries = ungrouped;

  // ----- Channel entries ---------------------------------------------------
  const controlEntries = [];
  const mechanismEntries = [];
  for (const bundle of boundaryBundles) {
    if (bundle.type === 'boundary-control') controlEntries.push(bundle);
    else if (bundle.type === 'boundary-mechanism') mechanismEntries.push(bundle);
  }
  for (const entry of singleEntries) {
    if (entry.route === 'boundary-control') controlEntries.push(entry);
    else if (entry.route === 'boundary-mechanism') mechanismEntries.push(entry);
  }
  const upperEntries = [
    ...singleEntries.filter((entry) => entry.route === 'forward'),
    ...internalBundles.filter((bundle) => bundle.direction === 'upper'),
  ];
  const lowerEntries = [
    ...singleEntries.filter((entry) => entry.route === 'feedback' || entry.route === 'forward-mechanism'),
    ...internalBundles.filter((bundle) => bundle.direction === 'lower'),
  ];

  function entryFlows(entry) {
    return entry.entries ?? [entry];
  }

  function entryLabelText(entry) {
    return entry.entries ? entry.port.label : (entry.flow.label || entry.flow.from.port.label);
  }

  function entryTargets(entry) {
    return entryFlows(entry).map((item) => item.flow.to.activity.number);
  }

  // R-006: when an output label is reused as a control/mechanism on another
  // activity, keep both labels but say where the signal came from / goes to.
  const outputTexts = new Map();
  for (const entry of classified) {
    if (entry.flow.from.port.kind !== 'output') continue;
    const text = entry.flow.label || entry.flow.from.port.label;
    const sources = outputTexts.get(text) ?? new Set();
    sources.add(entry.flow.from.activity?.number ?? '');
    outputTexts.set(text, sources);
  }
  const controlTargetsByText = new Map();
  for (const entry of [...controlEntries, ...mechanismEntries]) {
    const base = entryLabelText(entry);
    const targets = controlTargetsByText.get(base) ?? new Set();
    for (const number of entryTargets(entry)) targets.add(number);
    controlTargetsByText.set(base, targets);
  }
  const outputAnnotations = new Map();
  for (const entry of classified) {
    if (entry.flow.from.port.kind !== 'output') continue;
    const text = entry.flow.label || entry.flow.from.port.label;
    const targets = controlTargetsByText.get(text);
    if (!targets) continue;
    const source = entry.flow.from.activity?.number ?? '';
    const downstream = [...targets]
      .filter((number) => number !== source)
      .sort((left, right) => activityOrder.indexOf(left) - activityOrder.indexOf(right));
    if (!downstream.length) continue;
    outputAnnotations.set(entry.flow.id, `${text}（→ ${downstream.join('/')}）`);
  }

  for (const entry of [...controlEntries, ...mechanismEntries]) {
    const base = entryLabelText(entry);
    const sources = [...(outputTexts.get(base) ?? [])]
      .sort((left, right) => activityOrder.indexOf(left) - activityOrder.indexOf(right));
    entry.labelText = sources.length ? `${base}（来自 ${sources.join('/')}）` : base;
  }

  for (const entry of [...controlEntries, ...mechanismEntries]) {
    const text = entry.labelText;
    entry.wrapped = wrapText(text, LABEL_COL_MAX, LABEL_FONT, 2);
    const hintText = meta.targetHints === false ? '' : formatTargets(entryTargets(entry), activityOrder);
    entry.hintText = hintText ? fitLine(hintText, LABEL_COL_MAX, HINT_FONT) : '';
    const hintWidth = entry.hintText ? textWidth(entry.hintText, HINT_FONT) : 0;
    const inline = hintWidth > 0 && entry.wrapped.width + hintWidth + 8 <= LABEL_COL_MAX;
    entry.hint = entry.hintText
      ? { text: entry.hintText, width: hintWidth, inline }
      : null;
    entry.sourceLabelWidth = Math.max(40, Math.ceil(
      entry.hint
        ? (entry.hint.inline
          ? entry.wrapped.width + entry.hint.width + 8
          : Math.max(entry.wrapped.width, entry.hint.width))
        : entry.wrapped.width,
    ));
    entry.sourceLabelHeight = blockHeight(entry.wrapped.lines, entry.hint);
    entry.order = diagram.flows.indexOf(entryFlows(entry)[0].flow);
  }

  // The source labels now sit next to their trunk at the top/bottom frame.
  // Each band needs enough width for the labels and their source lanes.
  const bandWidth = (entries) => entries.reduce(
    (sum, entry) => sum + entry.sourceLabelWidth + 26,
    52,
  );
  const leftSpace = LEFT_SPACE;
  const activityWidth = leftSpace + Math.max(0, n - 1) * DX + BOX_W + RIGHT_SPACE;
  const width = Math.max(
    MIN_WIDTH,
    activityWidth + 2 * FRAME_MARGIN,
    bandWidth(controlEntries) + 2 * (FRAME_MARGIN + FRAME_INSET),
    bandWidth(mechanismEntries) + 2 * (FRAME_MARGIN + FRAME_INSET),
  );

  const frame = rect(FRAME_MARGIN, FRAME_MARGIN, width - 2 * FRAME_MARGIN, 0);
  const inner = rect(frame.x + FRAME_INSET, frame.y + FRAME_INSET, frame.w - 2 * FRAME_INSET, 0);
  const topBlock = rect(inner.x, inner.y, inner.w, TOP_BLOCK_H);
  const areaTop = topBlock.y + topBlock.h + 10;
  const areaLeft = inner.x;
  const areaRight = inner.x + inner.w;

  const boxXFor = (index) => inner.x + leftSpace + index * DX;

  function sortEntries(entries) {
    return entries
      .map((entry) => {
        // R-001 orders the channel by the target activity's x, not by the
        // individual port x; fan-out uses the average activity x.
        const xs = entryFlows(entry).map((item) => boxXFor(boxIndex.get(item.flow.to.activity.id)));
        return {
          entry,
          average: xs.reduce((sum, value) => sum + value, 0) / Math.max(1, xs.length),
          minimum: Math.min(...xs),
          order: entry.order ?? 0,
        };
      })
      .sort((left, right) => (
        left.average - right.average || left.minimum - right.minimum || left.order - right.order
      ))
      .map((item) => item.entry);
  }

  function spreadTrunks(entries) {
    if (!entries.length) return;
    const minX = areaLeft + 14;
    const maxX = areaRight - 14;
    const ideals = entries.map((entry) => {
      const centers = entryFlows(entry).map((item) => (
        boxXFor(boxIndex.get(item.flow.to.activity.id)) + BOX_W / 2
      ));
      return centers.reduce((sum, value) => sum + value, 0) / Math.max(1, centers.length);
    });
    let cursor = minX;
    entries.forEach((entry, index) => {
      let x = Math.max(ideals[index], cursor);
      // Keep the label's right edge inside the frame.
      x = Math.min(x, Math.max(minX, maxX - entry.sourceLabelWidth - 10));
      entry.trunkX = x;
      entry.sourceLabelX = x + 6;
      cursor = x + entry.sourceLabelWidth + 26;
    });
  }

  controlEntries.splice(0, controlEntries.length, ...sortEntries(controlEntries));
  mechanismEntries.splice(0, mechanismEntries.length, ...sortEntries(mechanismEntries));
  spreadTrunks(controlEntries);
  spreadTrunks(mechanismEntries);

  // ----- Top band ----------------------------------------------------------
  const controlLabelTop = areaTop + 6;
  let controlLabelBottom = controlLabelTop;
  controlEntries.forEach((entry) => {
    entry.labelTop = controlLabelTop;
    controlLabelBottom = Math.max(controlLabelBottom, controlLabelTop + entry.sourceLabelHeight);
  });
  let cursor = controlLabelBottom + 10;
  controlEntries.forEach((entry) => {
    entry.rowY = cursor;
    cursor += 18;
  });
  for (const entry of upperEntries) {
    const text = entry.entries ? entry.entries[0].flow.label : (entry.flow.label || entry.flow.from.port.label);
    entry.labelText = text;
    entry.wrapped = wrapText(text, 170, LABEL_FONT, 2);
    entry.labelHeight = entry.wrapped.lines.length * LABEL_LINE;
    entry.rowY = cursor + entry.labelHeight + 5;
    cursor = entry.rowY + 6;
  }
  const topBandBottom = cursor;
  const boxY0 = topBandBottom + 8;

  // ----- Boxes -------------------------------------------------------------
  const boxes = new Map();
  let boxY = boxY0;
  activities.forEach((activity, index) => {
    const height = boxHeightFor(activity);
    boxes.set(activity.id, {
      activity,
      index,
      tone: index % BOX_TONES,
      x: boxXFor(index),
      y: boxY,
      w: BOX_W,
      h: height,
    });
    boxY += height + 8;
  });
  const maxBoxBottom = Math.max(...[...boxes.values()].map((box) => box.y + box.h));

  // ----- Bottom band -------------------------------------------------------
  let bottomCursor = maxBoxBottom + 16;
  mechanismEntries.forEach((entry) => {
    entry.rowY = bottomCursor;
    bottomCursor += 18;
  });
  for (const entry of lowerEntries) {
    const text = entry.entries ? entry.entries[0].flow.label : (entry.flow.label || entry.flow.to.port.label);
    entry.labelText = text;
    entry.wrapped = wrapText(text, 170, LABEL_FONT, 2);
    entry.labelHeight = entry.wrapped.lines.length * LABEL_LINE;
    entry.rowY = bottomCursor + entry.labelHeight + 5;
    bottomCursor = entry.rowY + 6;
  }
  const mechanismLabelHeight = mechanismEntries.reduce(
    (max, entry) => Math.max(max, entry.sourceLabelHeight),
    0,
  );
  const mechanismLabelTop = bottomCursor + 5;
  mechanismEntries.forEach((entry) => {
    entry.labelTop = mechanismLabelTop + mechanismLabelHeight - entry.sourceLabelHeight;
  });
  const areaBottom = mechanismLabelTop + mechanismLabelHeight + 4;
  const bottomBlock = rect(inner.x, areaBottom + 10, inner.w, BOTTOM_BLOCK_H);
  const height = bottomBlock.y + BOTTOM_BLOCK_H + 24;
  frame.h = height - 2 * FRAME_MARGIN;
  inner.h = frame.h - 2 * FRAME_INSET;
  const area = rect(inner.x, areaTop, inner.w, areaBottom - areaTop);
  const areaBottomY = area.y + area.h;

  // ----- Ports -------------------------------------------------------------
  const portSlots = new Map();
  for (const activity of activities) {
    for (const kind of ['input', 'output']) {
      const ports = activityPorts(activity, kind);
      if (!ports.length) continue;
      const scored = ports.map((port) => {
        const entries = classified.filter((entry) => (
          kind === 'output'
            ? entry.flow.from.activity?.id === activity.id && entry.flow.from.port === port
            : entry.flow.to.activity?.id === activity.id && entry.flow.to.port === port
        ));
        const scores = entries.map((entry) => {
          if (kind === 'output') {
            if (entry.route === 'feedback') return 3;
            if (entry.route === 'forward-local') return 1;
            if (entry.route === 'forward') return -1;
            if (entry.route === 'forward-mechanism') return 1;
            return 0;
          }
          if (entry.route === 'feedback') return 1;
          if (entry.route === 'forward' || entry.route === 'forward-local') return -1;
          return 0;
        });
        const score = scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0;
        const anchors = entries.map((entry) => {
          if (kind === 'output') {
            const target = boxes.get(entry.flow.to.activity?.id);
            return target ? target.y : Infinity;
          }
          const source = boxes.get(entry.flow.from.activity?.id);
          return source ? source.y : (boxes.get(activity.id)?.y ?? 0);
        });
        return {
          port,
          score,
          anchor: anchors.length ? Math.min(...anchors) : Infinity,
          index: port.index,
        };
      });
      scored.sort((left, right) => (
        left.score - right.score || left.anchor - right.anchor || left.index - right.index
      ));
      scored.forEach((entry, slot) => {
        portSlots.set(`${activity.id}:${kind}:${entry.port.id}`, slot);
      });
    }
  }

  const portPosition = (activityId, port) => {
    const box = boxes.get(activityId);
    const list = activityPorts(box.activity, port.kind);
    const count = list.length;
    const slot = portSlots.get(`${activityId}:${port.kind}:${port.id}`) ?? port.index;
    if (port.kind === 'input') {
      return { x: box.x, y: box.y + box.h * (slot + 1) / (count + 1), side: 'left' };
    }
    if (port.kind === 'output') {
      return { x: box.x + box.w, y: box.y + box.h * (slot + 1) / (count + 1), side: 'right' };
    }
    if (port.kind === 'control') {
      return { x: box.x + box.w * (slot + 1) / (count + 1), y: box.y, side: 'top' };
    }
    return { x: box.x + box.w * (slot + 1) / (count + 1), y: box.y + box.h, side: 'bottom' };
  };

  // ----- Lanes -------------------------------------------------------------
  const lanes = new LaneBook(10);
  controlEntries.forEach((entry) => {
    lanes.reserve(entry.trunkX, area.y, entry.rowY);
  });
  mechanismEntries.forEach((entry) => {
    lanes.reserve(entry.trunkX, entry.rowY, areaBottomY);
  });

  function branchLane(port, yStart, yEnd, box) {
    return lanes.allocate(port.x, yStart, yEnd, {
      min: box.x + 8,
      max: box.x + box.w - 8,
      gap: 9,
      step: 5,
    });
  }

  function controlBranch(laneX, rowY, port) {
    if (Math.abs(laneX - port.x) < 0.01) {
      return [{ x: port.x, y: rowY }, { x: port.x, y: port.y }];
    }
    const jogY = port.y - 10;
    return [
      { x: laneX, y: rowY },
      { x: laneX, y: jogY },
      { x: port.x, y: jogY },
      { x: port.x, y: port.y },
    ];
  }

  function mechanismBranch(laneX, rowY, port) {
    if (Math.abs(laneX - port.x) < 0.01) {
      return [{ x: port.x, y: rowY }, { x: port.x, y: port.y }];
    }
    const jogY = port.y + 10;
    return [
      { x: laneX, y: rowY },
      { x: laneX, y: jogY },
      { x: port.x, y: jogY },
      { x: port.x, y: port.y },
    ];
  }

  function busSegmentsAlong(axis, fixed, start, entries, direction, key) {
    const unique = [...new Set(entries.map((entry) => entry.coord))]
      .sort((left, right) => (direction > 0 ? left - right : right - left));
    const segments = [];
    let previous = start;
    for (const coord of unique) {
      if (direction > 0 ? coord <= previous + 0.5 : coord >= previous - 0.5) {
        previous = coord;
        continue;
      }
      const reachable = entries
        .filter((entry) => (direction > 0 ? entry.coord >= coord - 0.5 : entry.coord <= coord + 0.5))
        .map((entry) => entry.id);
      const points = axis === 'x'
        ? [{ x: previous, y: fixed }, { x: coord, y: fixed }]
        : [{ x: fixed, y: previous }, { x: fixed, y: coord }];
      segments.push({ points, role: 'bus', marker: false, [key]: reachable });
      previous = coord;
    }
    return segments;
  }

  const routes = [];

  function makeLabelFor(entry, anchorX, anchor, top) {
    return makeLabel({
      lines: entry.wrapped.lines,
      truncated: entry.wrapped.truncated,
      width: entry.wrapped.width,
      anchorX,
      anchor,
      top,
      hint: entry.hint,
    });
  }

  // ----- Boundary controls -------------------------------------------------
  for (const entry of controlEntries) {
    const flows = entryFlows(entry);
    const isBundle = Boolean(entry.entries);
    const targets = flows.map((item) => ({
      flow: item.flow,
      port: portPosition(item.flow.to.activity.id, item.flow.to.port),
    })).sort((left, right) => left.port.x - right.port.x);
    const trunk = [{ x: entry.trunkX, y: area.y }, { x: entry.trunkX, y: entry.rowY }];
    const branches = targets.map((target) => {
      const box = boxes.get(target.flow.to.activity.id);
      const laneX = branchLane(target.port, entry.rowY, target.port.y, box);
      return { flow: target.flow, laneX, points: controlBranch(laneX, entry.rowY, target.port) };
    });
    const busStart = Math.min(entry.trunkX, ...branches.map((branch) => branch.laneX));
    const segments = [
      { points: dedupePoints(trunk), marker: false, role: 'shared' },
      ...busSegmentsAlong(
        'x', entry.rowY, busStart,
        branches.map((branch) => ({ id: branch.flow.to.activity.id, coord: branch.laneX })),
        1, 'targets',
      ),
      ...(isBundle
        ? branches.map((branch) => ({ points: branch.points, marker: true }))
        : [{ points: branches[0].points, marker: true }]),
    ];
    const route = {
      id: isBundle ? `bundle-control-${entry.port.id}` : entry.flow.id,
      bundle: isBundle,
      type: isBundle ? 'boundary-control' : 'boundary-control-single',
      mode: isBundle ? 'fanout' : 'single',
      flow: flows[0].flow,
      route: 'boundary-control',
      rowY: entry.rowY,
      points: dedupePoints(trunk),
      segments,
      branches: isBundle ? branches : [{ flow: flows[0].flow, points: branches[0].points }],
      color: 'control',
      label: makeLabelFor(entry, entry.sourceLabelX, 'start', entry.labelTop),
      labelText: entry.labelText,
      fromId: '',
      toId: isBundle ? '' : flows[0].flow.to.activity.id,
      fromIds: [],
      toIds: isBundle ? targets.map((target) => target.flow.to.activity.id) : [],
    };
    // Keep `points` as the bundle trunk; the bus is in segments. For a single
    // flow make the whole route visible to tests that only read `points`.
    if (!isBundle) route.points = dedupePoints([
      ...trunk,
      ...branches[0].points,
    ]);
    routes.push(route);
  }

  // ----- Boundary mechanisms ----------------------------------------------
  for (const entry of mechanismEntries) {
    const flows = entryFlows(entry);
    const isBundle = Boolean(entry.entries);
    const targets = flows.map((item) => ({
      flow: item.flow,
      port: portPosition(item.flow.to.activity.id, item.flow.to.port),
    })).sort((left, right) => left.port.x - right.port.x);
    const trunk = [{ x: entry.trunkX, y: areaBottomY }, { x: entry.trunkX, y: entry.rowY }];
    const branches = targets.map((target) => {
      const box = boxes.get(target.flow.to.activity.id);
      const laneX = branchLane(target.port, target.port.y, entry.rowY, box);
      return { flow: target.flow, laneX, points: mechanismBranch(laneX, entry.rowY, target.port) };
    });
    const busStart = Math.min(entry.trunkX, ...branches.map((branch) => branch.laneX));
    const segments = [
      { points: dedupePoints(trunk), marker: false, role: 'shared' },
      ...busSegmentsAlong(
        'x', entry.rowY, busStart,
        branches.map((branch) => ({ id: branch.flow.to.activity.id, coord: branch.laneX })),
        1, 'targets',
      ),
      ...(isBundle
        ? branches.map((branch) => ({ points: branch.points, marker: true }))
        : [{ points: branches[0].points, marker: true }]),
    ];
    const route = {
      id: isBundle ? `bundle-mechanism-${entry.port.id}` : entry.flow.id,
      bundle: isBundle,
      type: isBundle ? 'boundary-mechanism' : 'boundary-mechanism-single',
      mode: isBundle ? 'fanout' : 'single',
      flow: flows[0].flow,
      route: 'boundary-mechanism',
      rowY: entry.rowY,
      points: dedupePoints(trunk),
      segments,
      branches: isBundle ? branches : [{ flow: flows[0].flow, points: branches[0].points }],
      color: 'mechanism',
      label: makeLabelFor(entry, entry.sourceLabelX, 'start', entry.labelTop),
      labelText: entry.labelText,
      fromId: '',
      toId: isBundle ? '' : flows[0].flow.to.activity.id,
      fromIds: [],
      toIds: isBundle ? targets.map((target) => target.flow.to.activity.id) : [],
    };
    if (!isBundle) route.points = dedupePoints([...trunk, ...branches[0].points]);
    routes.push(route);
  }

  // ----- Boundary inputs ---------------------------------------------------
  for (const entry of singleEntries) {
    if (entry.route !== 'boundary-input') continue;
    const { flow } = entry;
    const target = portPosition(flow.to.activity.id, flow.to.port);
    const points = [{ x: area.x, y: target.y }, { x: target.x, y: target.y }];
    routes.push({
      id: flow.id,
      flow,
      route: 'boundary-input',
      points,
      segments: [{ points, marker: true, role: 'shared' }],
      color: 'input',
      label: null,
      fromId: '',
      toId: flow.to.activity.id,
      fromIds: [],
      toIds: [],
    });
  }

  for (const bundle of inputBundles) {
    const entries = bundle.entries;
    const targets = entries.map((entry) => ({
      flow: entry.flow,
      port: portPosition(entry.flow.to.activity.id, entry.flow.to.port),
    })).sort((left, right) => left.port.y - right.port.y);
    const busX = area.x + 18 + bundle.lane * 16;
    const minY = Math.min(...targets.map((target) => target.port.y));
    const maxY = Math.max(...targets.map((target) => target.port.y));
    const trunk = [{ x: area.x, y: minY }, { x: busX, y: minY }];
    const busSegments = busSegmentsAlong(
      'y', busX, minY,
      targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.port.y })),
      1, 'targets',
    );
    const branches = targets.map((target) => ({
      flow: target.flow,
      points: [{ x: busX, y: target.port.y }, { x: target.port.x, y: target.port.y }],
    }));
    routes.push({
      id: `bundle-input-${bundle.port.id}`,
      bundle: true,
      type: bundle.type,
      mode: 'fanout',
      flow: entries[0].flow,
      route: 'boundary-input',
      points: trunk,
      segments: [
        { points: dedupePoints(trunk), marker: false, role: 'shared' },
        ...busSegments,
        ...branches.map((branch) => ({ points: branch.points, marker: true })),
      ],
      branches,
      color: 'input',
      label: null,
      labelText: bundle.port.label,
      fromId: '',
      toId: '',
      fromIds: [],
      toIds: targets.map((target) => target.flow.to.activity.id),
      busY: minY,
    });
  }

  // ----- Boundary outputs --------------------------------------------------
  for (const entry of singleEntries) {
    if (entry.route !== 'boundary-output') continue;
    const { flow } = entry;
    const source = portPosition(flow.from.activity.id, flow.from.port);
    const points = [{ x: source.x, y: source.y }, { x: areaRight, y: source.y }];
    routes.push({
      id: flow.id,
      flow,
      route: 'boundary-output',
      points,
      segments: [{ points, marker: true, role: 'shared' }],
      color: 'output',
      label: null,
      fromId: flow.from.activity.id,
      toId: '',
      fromIds: [],
      toIds: [],
    });
  }

  for (const bundle of outputBundles) {
    const entries = bundle.entries;
    const sources = entries.map((entry) => ({
      flow: entry.flow,
      port: portPosition(entry.flow.from.activity.id, entry.flow.from.port),
    })).sort((left, right) => left.port.y - right.port.y);
    const busX = areaRight - 18 - bundle.lane * 16;
    const minY = Math.min(...sources.map((source) => source.port.y));
    const maxY = Math.max(...sources.map((source) => source.port.y));
    const branches = sources.map((source) => ({
      flow: source.flow,
      points: [{ x: source.port.x, y: source.port.y }, { x: busX, y: source.port.y }],
    }));
    const busSegments = busSegmentsAlong(
      'y', busX, minY,
      sources.map((source) => ({ id: source.flow.from.activity.id, coord: source.port.y })),
      1, 'sources',
    );
    const trunk = [{ x: busX, y: minY }, { x: areaRight, y: minY }];
    routes.push({
      id: `bundle-output-${bundle.port.id}`,
      bundle: true,
      type: bundle.type,
      mode: 'join',
      flow: entries[0].flow,
      route: 'boundary-output',
      points: trunk,
      segments: [
        ...branches.map((branch) => ({ points: branch.points, marker: false })),
        ...busSegments,
        { points: dedupePoints(trunk), marker: true, role: 'shared' },
      ],
      branches,
      color: 'output',
      label: null,
      labelText: outputAnnotations.get(entries[0].flow.id) || bundle.port.label,
      fromId: '',
      toId: '',
      fromIds: sources.map((source) => source.flow.from.activity.id),
      toIds: [],
      busY: minY,
    });
  }

  // ----- Forward-local flows ----------------------------------------------
  for (const entry of singleEntries) {
    if (entry.route !== 'forward-local') continue;
    const { flow } = entry;
    const sourceBox = boxes.get(flow.from.activity.id);
    const targetBox = boxes.get(flow.to.activity.id);
    const source = portPosition(flow.from.activity.id, flow.from.port);
    const target = portPosition(flow.to.activity.id, flow.to.port);
    const laneX = lanes.allocate(sourceBox.x + sourceBox.w + 18, source.y, target.y, {
      min: sourceBox.x + sourceBox.w + 6,
      max: sourceBox.x + sourceBox.w + 60,
      gap: 9,
      step: 5,
    });
    let points;
    if (flow.to.port.kind === 'control') {
      const above = targetBox.y - 12;
      points = [
        { x: source.x, y: source.y },
        { x: laneX, y: source.y },
        { x: laneX, y: above },
        { x: target.x, y: above },
        { x: target.x, y: target.y },
      ];
    } else {
      points = [
        { x: source.x, y: source.y },
        { x: laneX, y: source.y },
        { x: laneX, y: target.y },
        { x: target.x, y: target.y },
      ];
    }
    routes.push({
      id: flow.id,
      flow,
      route: 'forward-local',
      points: dedupePoints(points),
      segments: [{ points: dedupePoints(points), marker: true, role: 'shared' }],
      color: boundaryColor(flow),
      label: null,
      fromId: flow.from.activity.id,
      toId: flow.to.activity.id,
      fromIds: [],
      toIds: [],
    });
  }

  // ----- Upper corridor: forward channels ---------------------------------
  for (const entry of upperEntries) {
    const isBundle = Boolean(entry.entries);
    const flows = isBundle ? entry.entries : [entry];
    const sourceFlow = flows[0].flow;
    const sourceBox = boxes.get(sourceFlow.from.activity.id);
    const source = portPosition(sourceFlow.from.activity.id, sourceFlow.from.port);
    const stub = lanes.allocate(source.x + 16, source.y, entry.rowY, {
      min: sourceBox.x + sourceBox.w + 6,
      max: sourceBox.x + sourceBox.w + 64,
      gap: 9,
      step: 5,
    });
    if (isBundle) {
      const targets = flows.map((item) => {
        const target = portPosition(item.flow.to.activity.id, item.flow.to.port);
        const targetBox = boxes.get(item.flow.to.activity.id);
        const endpoint = item.flow.to.port.kind === 'control'
          ? target.x
          : lanes.allocate(target.x - 12, entry.rowY, target.y, {
            min: target.x - 26,
            max: target.x - 4,
            gap: 8,
            step: 4,
          });
        return { flow: item.flow, port: target, endpoint, targetBox };
      }).sort((left, right) => left.port.x - right.port.x);
      const maxX = Math.max(stub, ...targets.map((target) => target.endpoint));
      const trunk = [{ x: source.x, y: source.y }, { x: stub, y: source.y }, { x: stub, y: entry.rowY }];
      const busSegments = busSegmentsAlong(
        'x', entry.rowY, stub,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.endpoint })),
        1, 'targets',
      );
      const branches = targets.map((target) => ({
        flow: target.flow,
        points: target.flow.to.port.kind === 'control'
          ? [{ x: target.endpoint, y: entry.rowY }, { x: target.port.x, y: entry.rowY }, { x: target.port.x, y: target.port.y }]
          : [
            { x: target.endpoint, y: entry.rowY },
            { x: target.endpoint, y: target.port.y },
            { x: target.port.x, y: target.port.y },
          ],
      }));
      routes.push({
        id: `bundle-internal-${entry.key}`,
        bundle: true,
        type: entry.type,
        direction: entry.direction,
        mode: 'fanout',
        flow: sourceFlow,
        route: entry.type,
        points: trunk,
        segments: [
          { points: dedupePoints(trunk), marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true })),
        ],
        branches,
        color: flows.some((item) => item.flow.to.port.kind === 'control') ? 'control' : 'input',
        label: null,
        labelText: sourceFlow.from.port.label,
        fromId: '',
        toId: '',
        fromIds: [sourceFlow.from.activity.id],
        toIds: targets.map((target) => target.flow.to.activity.id),
        busY: entry.rowY,
      });
    } else {
      const target = portPosition(sourceFlow.to.activity.id, sourceFlow.to.port);
      const approach = sourceFlow.to.port.kind === 'control'
        ? target.x
        : lanes.allocate(target.x - 12, entry.rowY, target.y, {
          min: target.x - 26,
          max: target.x - 4,
          gap: 8,
          step: 4,
        });
      const points = sourceFlow.to.port.kind === 'control'
        ? [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y: entry.rowY },
          { x: target.x, y: entry.rowY },
          { x: target.x, y: target.y },
        ]
        : [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y: entry.rowY },
          { x: approach, y: entry.rowY },
          { x: approach, y: target.y },
          { x: target.x, y: target.y },
        ];
      routes.push({
        id: sourceFlow.id,
        flow: sourceFlow,
        route: 'forward',
        points: dedupePoints(points),
        segments: [{ points: dedupePoints(points), marker: true, role: 'shared' }],
        color: boundaryColor(sourceFlow),
        label: null,
        fromId: sourceFlow.from.activity.id,
        toId: sourceFlow.to.activity.id,
        fromIds: [],
        toIds: [],
      });
    }
  }

  // ----- Lower corridor: feedback and forward mechanisms ------------------
  for (const entry of lowerEntries) {
    const isBundle = Boolean(entry.entries);
    const flows = isBundle ? entry.entries : [entry];
    const sourceFlow = flows[0].flow;
    const sourceBox = boxes.get(sourceFlow.from.activity.id);
    const source = portPosition(sourceFlow.from.activity.id, sourceFlow.from.port);
    const stub = lanes.allocate(source.x + 16, entry.rowY, source.y, {
      min: sourceBox.x + sourceBox.w + 6,
      max: sourceBox.x + sourceBox.w + 64,
      gap: 9,
      step: 5,
    });
    if (isBundle) {
      const lowerDirection = sourceFlow.to.port.kind === 'mechanism';
      const targets = flows.map((item) => {
        const target = portPosition(item.flow.to.activity.id, item.flow.to.port);
        const endpoint = item.flow.to.port.kind === 'mechanism'
          ? target.x
          : lanes.allocate(target.x - 12, entry.rowY, target.y, {
            min: target.x - 26,
            max: target.x - 4,
            gap: 8,
            step: 4,
          });
        return { flow: item.flow, port: target, endpoint };
      }).sort((left, right) => left.port.x - right.port.x);
      const minX = Math.min(stub, ...targets.map((target) => target.endpoint));
      const trunk = [{ x: source.x, y: source.y }, { x: stub, y: source.y }, { x: stub, y: entry.rowY }];
      const busSegments = busSegmentsAlong(
        'x', entry.rowY, stub,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.endpoint })),
        -1, 'targets',
      );
      const branches = targets.map((target) => ({
        flow: target.flow,
        points: target.flow.to.port.kind === 'mechanism'
          ? [{ x: target.endpoint, y: entry.rowY }, { x: target.endpoint, y: target.port.y }, { x: target.port.x, y: target.port.y }]
          : [
            { x: target.endpoint, y: entry.rowY },
            { x: target.endpoint, y: target.port.y },
            { x: target.port.x, y: target.port.y },
          ],
      }));
      routes.push({
        id: `bundle-internal-${entry.key}`,
        bundle: true,
        type: entry.type,
        direction: entry.direction,
        mode: 'fanout',
        flow: sourceFlow,
        route: entry.type,
        points: trunk,
        segments: [
          { points: dedupePoints(trunk), marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true })),
        ],
        branches,
        color: flows.some((item) => item.flow.to.port.kind === 'mechanism') ? 'mechanism' : 'input',
        label: null,
        labelText: sourceFlow.from.port.label,
        fromId: '',
        toId: '',
        fromIds: [sourceFlow.from.activity.id],
        toIds: targets.map((target) => target.flow.to.activity.id),
        busY: entry.rowY,
      });
    } else {
      const target = portPosition(sourceFlow.to.activity.id, sourceFlow.to.port);
      let points;
      if (sourceFlow.to.port.kind === 'control') {
        const approach = lanes.allocate(target.x - 12, target.y - 26, entry.rowY, {
          min: target.x - 26,
          max: target.x - 4,
          gap: 8,
          step: 4,
        });
        const above = target.y - 26;
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y: entry.rowY },
          { x: approach, y: entry.rowY },
          { x: approach, y: above },
          { x: target.x, y: above },
          { x: target.x, y: target.y },
        ];
      } else if (sourceFlow.to.port.kind === 'mechanism') {
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y: entry.rowY },
          { x: target.x, y: entry.rowY },
          { x: target.x, y: target.y },
        ];
      } else {
        const approach = lanes.allocate(target.x - 12, target.y, entry.rowY, {
          min: target.x - 26,
          max: target.x - 4,
          gap: 8,
          step: 4,
        });
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y: entry.rowY },
          { x: approach, y: entry.rowY },
          { x: approach, y: target.y },
          { x: target.x, y: target.y },
        ];
      }
      routes.push({
        id: sourceFlow.id,
        flow: sourceFlow,
        route: sourceFlow.to.port.kind === 'mechanism' ? 'forward-mechanism' : 'feedback',
        points: dedupePoints(points),
        segments: [{ points: dedupePoints(points), marker: true, role: 'shared' }],
        color: boundaryColor(sourceFlow),
        label: null,
        fromId: sourceFlow.from.activity.id,
        toId: sourceFlow.to.activity.id,
        fromIds: [],
        toIds: [],
      });
    }
  }

  // ----- Labels ------------------------------------------------------------
  const placed = [];
  for (const route of routes) {
    if (route.label) placed.push(route.label.rect);
  }

  const obstacles = [
    ...boxes.values(),
    topBlock,
    bottomBlock,
  ].map((box) => rect(box.x, box.y, box.w, box.h));

  const routeSegments = [];
  for (const route of routes) {
    for (const segment of route.segments ?? [{ points: route.points }]) {
      for (let index = 0; index < segment.points.length - 1; index += 1) {
        const a = segment.points[index];
        const b = segment.points[index + 1];
        routeSegments.push(rect(
          Math.min(a.x, b.x) - 1,
          Math.min(a.y, b.y) - 1,
          Math.max(3, Math.abs(b.x - a.x) + 2),
          Math.max(3, Math.abs(b.y - a.y) + 2),
        ));
      }
    }
  }

  function fitsLabel(labelRect) {
    if (labelRect.x < area.x + 2 || labelRect.x + labelRect.w > areaRight - 2) return false;
    if (labelRect.y < area.y + 2 || labelRect.y + labelRect.h > areaBottomY - 2) return false;
    if (obstacles.some((obstacle) => intersects(labelRect, obstacle, 3))) return false;
    if (placed.some((other) => intersects(labelRect, other, 1))) return false;
    return true;
  }

  function crossesRoute(labelRect) {
    return routeSegments.some((segment) => intersects(labelRect, segment, 0));
  }

  function placeLabel(route) {
    const text = route.labelText
      || (route.flow ? outputAnnotations.get(route.flow.id) : '')
      || route.flow?.label
      || route.flow?.from?.port?.label
      || '';
    route.labelText = text;
    const maxWidth = route.route === 'boundary-input' ? 140
      : route.route === 'boundary-output' ? 150
        : route.route === 'forward-local' ? 132 : 170;
    const wrapped = wrapText(text, maxWidth, LABEL_FONT, 2);
    const height = Math.max(1, wrapped.lines.length) * LABEL_LINE;
    const segments = (route.segments ?? [{ points: route.points }])
      .flatMap((segment) => horizontalSegments(segment.points))
      .sort((left, right) => right.length - left.length);
    const longest = segments[0];
    if (!longest) return null;

    const candidates = [];
    let strict = false;
    if (route.route === 'boundary-input') {
      strict = true;
      // The label belongs at the frame root where this arrow enters, not at
      // the middle of a long branch. For a bundle that is the trunk's y.
      const sourceY = route.points[0]?.y ?? longest.y;
      candidates.push({ x: area.x + 8, y: sourceY, anchor: 'start' });
    } else if (route.route === 'forward-local') {
      strict = true;
      // Short local flows cannot carry a wide label above their horizontal
      // run; put it next to the source port/stub, within one line of the flow.
      const source = route.points[0];
      const stub = route.points[1] ?? source;
      candidates.push({ x: source.x + 8, y: source.y, anchor: 'start' });
      candidates.push({ x: stub.x + 8, y: source.y, anchor: 'start' });
    } else if (route.route === 'boundary-output') {
      candidates.push({ x: areaRight - 10, y: longest.y, anchor: 'end' });
      for (const fraction of [0.75, 0.5, 0.25]) {
        candidates.push({
          x: longest.x1 + (longest.x2 - longest.x1) * fraction,
          y: longest.y,
          anchor: 'middle',
        });
      }
    } else {
      for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        candidates.push({
          x: longest.x1 + (longest.x2 - longest.x1) * fraction,
          y: longest.y,
          anchor: 'middle',
        });
      }
      candidates.push({ x: longest.x1 + 8, y: longest.y, anchor: 'start' });
      candidates.push({ x: longest.x2 - 8, y: longest.y, anchor: 'end' });
    }

    const offsets = strict
      ? [[0, 0], [24, 0], [-24, 0], [48, 0], [-48, 0], [0, -(LABEL_LINE + 4)], [0, LABEL_LINE + 4]]
      : [
        [0, 0], [0, -(LABEL_LINE + 6)], [0, LABEL_LINE + 6],
        [-24, 0], [24, 0], [-48, 0], [48, 0],
        [0, -(2 * LABEL_LINE + 12)], [0, 2 * LABEL_LINE + 12],
      ];
    let fallback = null;
    for (const base of candidates) {
      for (const [dx, dy] of offsets) {
        for (const side of ['above', 'below']) {
          const top = side === 'above'
            ? base.y - LABEL_GAP - height + dy
            : base.y + LABEL_GAP + dy;
          const left = base.anchor === 'middle' ? base.x + dx - wrapped.width / 2
            : (base.anchor === 'end' ? base.x + dx - wrapped.width : base.x + dx);
          const candidate = { x: left - 2, y: top, w: wrapped.width + 4, h: height + 2 };
          if (!fitsLabel(candidate)) continue;
          if (crossesRoute(candidate)) {
            fallback = fallback ?? { base, top, side };
            continue;
          }
          placed.push(candidate);
          return makeLabel({
            lines: wrapped.lines,
            truncated: wrapped.truncated,
            width: wrapped.width,
            anchorX: base.x + dx,
            anchor: base.anchor,
            top,
          });
        }
      }
    }
    // Keep the label close to its own route even if every slot is occupied;
    // the dedicated channel labels above never reach this fallback.
    const base = fallback?.base ?? candidates[0];
    let top = fallback?.top;
    if (top === undefined) top = base.y - LABEL_GAP - height;
    const left = base.anchor === 'middle' ? base.x - wrapped.width / 2
      : (base.anchor === 'end' ? base.x - wrapped.width : base.x);
    let labelRect = { x: left - 2, y: top, w: wrapped.width + 4, h: height + 2 };
    if (!fitsLabel(labelRect)) {
      for (const [dx, dy] of offsets) {
        const candidate = { x: labelRect.x + dx, y: labelRect.y + dy, w: labelRect.w, h: labelRect.h };
        if (fitsLabel(candidate)) {
          labelRect = candidate;
          break;
        }
      }
    }
    placed.push(labelRect);
    return makeLabel({
      lines: wrapped.lines,
      truncated: wrapped.truncated,
      width: wrapped.width,
      anchorX: base.x + (labelRect.x - left + 2),
      anchor: base.anchor,
      top: labelRect.y,
    });
  }

  for (const route of routes) {
    if (route.label) continue;
    route.label = placeLabel(route);
  }

  return {
    width,
    height,
    frame,
    inner,
    area,
    topBlock,
    bottomBlock,
    titleBlock: bottomBlock,
    boxes: [...boxes.values()],
    routes,
    labels: routes.map((route) => route.label),
    channels: {
      controlRows: controlEntries.length,
      mechanismRows: mechanismEntries.length,
      upperRows: upperEntries.length,
      lowerRows: lowerEntries.length,
      sourceLabels: true,
      topBandHeight: boxY0 - areaTop,
      bottomBandHeight: areaBottom - maxBoxBottom,
    },
    targetHints: true,
    meta,
  };
}

export function portSideLabel(kind) {
  return PORT_KIND_INFO[kind]?.title ?? kind;
}

export { fitLine, textWidth, intersects };
