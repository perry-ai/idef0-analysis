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
const LABEL_COL_MAX = 150;
const LABEL_GAP = 5;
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

function blockHeight(lines) {
  return Math.max(1, lines.length) * LABEL_LINE;
}

function makeLabel({ lines, truncated, width, anchorX, anchor, top }) {
  const height = blockHeight(lines);
  const textLeft = anchor === 'middle' ? anchorX - width / 2
    : (anchor === 'end' ? anchorX - width : anchorX);
  const rectRight = textLeft + width;
  return {
    lines,
    truncated,
    width,
    font: LABEL_FONT,
    lineHeight: LABEL_LINE,
    x: anchorX,
    y: top + LABEL_FONT,
    anchor,
    rect: { x: textLeft - 2, y: top, w: rectRight - textLeft + 4, h: height + 2 },
  };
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
      direct: direction === 'upper' && entries.length <= 3,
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
    entry.sourceLabelHeight = blockHeight(entry.wrapped.lines);
    entry.order = diagram.flows.indexOf(entryFlows(entry)[0].flow);
  }

  const leftSpace = LEFT_SPACE;
  const activityWidth = leftSpace + Math.max(0, n - 1) * DX + BOX_W + RIGHT_SPACE;
  const width = Math.max(MIN_WIDTH, activityWidth + 2 * FRAME_MARGIN);

  const frame = rect(FRAME_MARGIN, FRAME_MARGIN, width - 2 * FRAME_MARGIN, 0);
  const inner = rect(frame.x + FRAME_INSET, frame.y + FRAME_INSET, frame.w - 2 * FRAME_INSET, 0);
  const topBlock = rect(inner.x, inner.y, inner.w, TOP_BLOCK_H);
  const areaTop = topBlock.y + topBlock.h + 10;
  const areaLeft = inner.x;
  const areaRight = inner.x + inner.w;

  const boxXFor = (index) => inner.x + leftSpace + index * DX;

  // Every bundle may align its source to any of its own target ports. Sources
  // are ranked by where their targets sit, then assigned left-to-right ports:
  // leftmost source -> leftmost port, rightmost -> rightmost, the middle ones
  // in proportion. Tight gaps are penalised so a source can move to its second
  // or third port when the label would not fit beside the first.
  function targetPorts(entry) {
    const ports = new Map();
    for (const item of entryFlows(entry)) {
      const activity = item.flow.to.activity;
      const port = item.flow.to.port;
      const count = port.kind === 'control'
        ? activity.ports.controls.length
        : activity.ports.mechanisms.length;
      const x = boxXFor(boxIndex.get(activity.id)) + BOX_W * (port.index + 1) / (count + 1);
      ports.set(`${activity.id}:${port.id}`, { x, activityId: activity.id, portId: port.id, kind: port.kind });
    }
    return [...ports.values()].sort((left, right) => left.x - right.x);
  }

  function targetCenterX(entry) {
    const centers = entryFlows(entry).map((item) => (
      boxXFor(boxIndex.get(item.flow.to.activity.id)) + BOX_W / 2
    ));
    return centers.reduce((sum, value) => sum + value, 0) / Math.max(1, centers.length);
  }

  function assignChannelPorts(entries) {
    const items = entries
      .map((entry) => ({ entry, xs: targetPorts(entry), center: targetCenterX(entry) }))
      .sort((left, right) => left.center - right.center || left.entry.order - right.entry.order);
    if (!items.length) return;
    if (items.length === 1) {
      items[0].entry.trunkX = items[0].xs[0].x;
      items[0].entry.trunkPort = items[0].xs[0];
      return;
    }
    const all = [...new Set(items.flatMap((item) => item.xs.map((port) => port.x)))].sort((left, right) => left - right);
    const first = all[0];
    const last = all[all.length - 1];
    const memo = new Map();
    const solve = (index, previousX) => {
      if (index === items.length) return { cost: 0, picks: [] };
      const key = `${index}:${previousX}`;
      if (memo.has(key)) return memo.get(key);
      let best = null;
      for (const port of items[index].xs) {
        const x = port.x;
        if (x <= previousX + 0.5) continue;
        const isFirst = index === 0;
        const isLast = index === items.length - 1;
        const target = isFirst
          ? items[index].xs[0].x
          : (isLast ? items[index].xs[items[index].xs.length - 1].x : first + (index / (items.length - 1)) * (last - first));
        const gapPenalty = isFirst ? 0 : Math.max(0, 112 - (x - previousX)) * 8;
        const cost = Math.abs(x - target) * 2 + gapPenalty;
        const rest = solve(index + 1, x);
        if (!rest) continue;
        const total = cost + rest.cost;
        if (!best || total < best.cost) best = { cost: total, picks: [port, ...rest.picks] };
      }
      memo.set(key, best);
      return best;
    };
    const result = solve(0, -Infinity);
    if (!result) {
      for (const item of items) {
        item.entry.trunkX = item.xs[0].x;
        item.entry.trunkPort = item.xs[0];
      }
      return;
    }
    items.forEach((item, index) => {
      item.entry.trunkX = result.picks[index].x;
      item.entry.trunkPort = result.picks[index];
    });
  }

  assignChannelPorts(controlEntries);
  assignChannelPorts(mechanismEntries);
  controlEntries.sort((left, right) => left.trunkX - right.trunkX || left.order - right.order);
  mechanismEntries.sort((left, right) => left.trunkX - right.trunkX || left.order - right.order);
  const flowSourceX = new Map();
  for (const entry of [...controlEntries, ...mechanismEntries]) {
    for (const item of entryFlows(entry)) flowSourceX.set(item.flow.id, entry.trunkX);
  }
  const controlColumnRight = controlEntries.length
    ? Math.min(...controlEntries.map((entry) => entry.trunkX)) - 10
    : areaRight;
  const mechanismColumnRight = mechanismEntries.length
    ? Math.min(...mechanismEntries.map((entry) => entry.trunkX)) - 10
    : areaRight;

  // ----- Top band ----------------------------------------------------------
  const controlLabelMax = controlEntries.reduce(
    (max, entry) => Math.max(max, entry.sourceLabelHeight),
    0,
  );
  const controlLabelBand = { top: areaTop + 6, bottom: areaTop + 6 + 2 * controlLabelMax + 8 };
  const controlLabelBottom = controlLabelBand.bottom;
  const controlRowStart = controlLabelBottom + 10;
  let cursor = controlRowStart;
  controlEntries.forEach((entry) => {
    entry.rowY = cursor;
    cursor += 18;
  });
  for (const entry of upperEntries) {
    if (entry.direct || (!entry.entries && entry.route === 'forward')) {
      entry.rowY = null;
      continue;
    }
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
  // Other lower-corridor flows (feedback, forward mechanisms) stay closer to
  // the boxes; mechanism-input buses sit below them, nearest the frame.
  let bottomCursor = maxBoxBottom + 16;
  for (const entry of lowerEntries) {
    const text = entry.entries ? entry.entries[0].flow.label : (entry.flow.label || entry.flow.to.port.label);
    entry.labelText = text;
    entry.wrapped = wrapText(text, 170, LABEL_FONT, 2);
    entry.labelHeight = entry.wrapped.lines.length * LABEL_LINE;
    entry.rowY = bottomCursor + entry.labelHeight + 5;
    bottomCursor = entry.rowY + 6;
  }
  const mechanismStart = bottomCursor + 12;
  mechanismEntries.forEach((entry, index) => {
    entry.rowY = mechanismStart + index * 18;
  });
  bottomCursor = mechanismStart + mechanismEntries.length * 18;
  const mechanismLabelMax = mechanismEntries.reduce(
    (max, entry) => Math.max(max, entry.sourceLabelHeight),
    0,
  );
  const mechanismLabelTotal = mechanismEntries.length ? 2 * mechanismLabelMax + 8 : 0;
  const mechanismLabelTop = bottomCursor + 10;
  const mechanismLabelBand = {
    top: mechanismLabelTop,
    bottom: mechanismLabelTop + mechanismLabelTotal,
  };
  const areaBottom = mechanismLabelTop + mechanismLabelTotal + 10;
  const bottomBlock = rect(inner.x, areaBottom + 10, inner.w, BOTTOM_BLOCK_H);
  const height = bottomBlock.y + BOTTOM_BLOCK_H + 24;
  frame.h = height - 2 * FRAME_MARGIN;
  inner.h = frame.h - 2 * FRAME_INSET;
  const area = rect(inner.x, areaTop, inner.w, areaBottom - areaTop);
  const areaBottomY = area.y + area.h;

  // ----- Ports -------------------------------------------------------------
  const portSlots = new Map();
  for (const activity of activities) {
    for (const kind of ['input', 'output', 'control', 'mechanism']) {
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
        // Controls and mechanisms enter the top/bottom edge in the same
        // left-to-right order as their source lanes, so their lines do not
        // cross just outside the activity.
        const sourceXs = entries.map((entry) => {
          if (flowSourceX.has(entry.flow.id)) return flowSourceX.get(entry.flow.id);
          if (entry.flow.from.boundary) return areaLeft;
          if (entry.trunkX !== undefined) return entry.trunkX;
          const source = boxes.get(entry.flow.from.activity?.id);
          return source ? source.x + source.w : Infinity;
        });
        return {
          port,
          score,
          anchor: anchors.length ? Math.min(...anchors) : Infinity,
          sourceX: sourceXs.length ? Math.min(...sourceXs) : Infinity,
          index: port.index,
        };
      });
      scored.sort((left, right) => {
        if (kind === 'control' || kind === 'mechanism') {
          return left.sourceX - right.sourceX || left.index - right.index;
        }
        if (kind === 'input') {
          // The nearest source (largest x) gets the bottom input port; far
          // sources enter higher up. This is what keeps the gap verticals from
          // crossing their horizontal runs.
          return left.sourceX - right.sourceX || left.anchor - right.anchor || left.index - right.index;
        }
        return left.score - right.score || left.anchor - right.anchor || left.index - right.index;
      });
      scored.forEach((entry, slot) => {
        portSlots.set(`${activity.id}:${kind}:${entry.port.id}`, slot);
      });
    }
  }

  const portPosition = (activityId, port) => {    const box = boxes.get(activityId);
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

  // Port slots may move a chosen port left/right so the activity edge follows
  // the source order. Snap the source trunk to the port's final x, then sort
  // the channel rows the same way.
  for (const entry of [...controlEntries, ...mechanismEntries]) {
    if (!entry.trunkPort) continue;
    const port = entry.trunkPort;
    entry.trunkX = portPosition(port.activityId, { id: port.portId, kind: port.kind }).x;
  }
  controlEntries.sort((left, right) => left.trunkX - right.trunkX || left.order - right.order);
  mechanismEntries.sort((left, right) => left.trunkX - right.trunkX || left.order - right.order);
  controlEntries.forEach((entry, index) => {
    entry.rowY = controlRowStart + index * 18;
  });
  mechanismEntries.forEach((entry, index) => {
    entry.rowY = mechanismStart + index * 18;
  });

  // A source trunk may continue straight into at most one target branch. That
  // is only allowed when the vertical does not cut through another box.
  function verticalClear(x, y1, y2, ignoreBox) {
    const low = Math.min(y1, y2);
    const high = Math.max(y1, y2);
    return ![...boxes.values()].some((box) => (
      box !== ignoreBox
      && x > box.x + 2
      && x < box.x + box.w - 2
      && high > box.y + 2
      && low < box.y + box.h - 2
    ));
  }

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

  // Fan-out bus: the flow leaves the trunk and travels outward to every branch.
  // Segment point order is trunk → branch so the dash animation runs the way
  // the reader expects.
  function fanoutBusSegments(axis, fixed, trunkCoord, entries, key) {
    const coords = [...new Set(entries.map((entry) => entry.coord))];
    const segments = [];
    for (const side of [-1, 1]) {
      const list = coords
        .filter((coord) => (side < 0 ? coord < trunkCoord - 0.5 : coord > trunkCoord + 0.5))
        .sort((left, right) => (side < 0 ? right - left : left - right));
      let previous = trunkCoord;
      for (const coord of list) {
        const reachable = entries
          .filter((entry) => (side < 0
            ? entry.coord <= coord + 0.5
            : entry.coord >= coord - 0.5))
          .map((entry) => entry.id);
        const points = axis === 'x'
          ? [{ x: previous, y: fixed }, { x: coord, y: fixed }]
          : [{ x: fixed, y: previous }, { x: fixed, y: coord }];
        segments.push({ points, role: 'bus', marker: false, [key]: reachable });
        previous = coord;
      }
    }
    return segments;
  }

  // Join bus: several sources travel inward to the merge/trunk point. Segment
  // point order is branch → trunk so the dash animation runs toward the frame.
  function joinBusSegments(axis, fixed, trunkCoord, entries, key) {
    const coords = [...new Set(entries.map((entry) => entry.coord))];
    const segments = [];
    for (const side of [-1, 1]) {
      const list = coords
        .filter((coord) => (side < 0 ? coord < trunkCoord - 0.5 : coord > trunkCoord + 0.5))
        .sort((left, right) => (side < 0 ? right - left : left - right));
      let previous = trunkCoord;
      for (const coord of list) {
        const reachable = entries
          .filter((entry) => (side < 0
            ? entry.coord <= coord + 0.5
            : entry.coord >= coord - 0.5))
          .map((entry) => entry.id);
        const points = axis === 'x'
          ? [{ x: coord, y: fixed }, { x: previous, y: fixed }]
          : [{ x: fixed, y: coord }, { x: fixed, y: previous }];
        segments.push({ points, role: 'bus', marker: false, [key]: reachable });
        previous = coord;
      }
    }
    return segments;
  }

  const routes = [];

  // ----- Boundary controls -------------------------------------------------
  for (const entry of controlEntries) {
    const flows = entryFlows(entry);
    const isBundle = Boolean(entry.entries);
    const targets = flows.map((item) => ({
      flow: item.flow,
      port: portPosition(item.flow.to.activity.id, item.flow.to.port),
    })).sort((left, right) => left.port.x - right.port.x);
    const trunk = [{ x: entry.trunkX, y: area.y }, { x: entry.trunkX, y: entry.rowY }];
    const primary = [...targets]
      .sort((left, right) => Math.abs(left.port.x - entry.trunkX) - Math.abs(right.port.x - entry.trunkX))
      .find((target) => verticalClear(
        entry.trunkX,
        entry.rowY,
        target.port.y,
        boxes.get(target.flow.to.activity.id),
      )) ?? null;
    const branches = targets.map((target) => {
      const box = boxes.get(target.flow.to.activity.id);
      // One branch continues straight down from the source trunk, so the
      // vertical always reaches an activity instead of stopping at the bus.
      const laneX = target === primary
        ? entry.trunkX
        : branchLane(target.port, entry.rowY, target.port.y, box);
      if (target === primary) lanes.reserve(laneX, entry.rowY, target.port.y);
      return { flow: target.flow, laneX, points: controlBranch(laneX, entry.rowY, target.port) };
    });
    const busEntries = branches.map((branch) => ({
      id: branch.flow.to.activity.id,
      coord: branch.laneX,
    }));
    const segments = [
      { points: dedupePoints(trunk), marker: false, role: 'shared' },
      ...fanoutBusSegments('x', entry.rowY, entry.trunkX, busEntries, 'targets'),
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
      label: null,
      channelEntry: entry,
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
    const primary = [...targets]
      .sort((left, right) => Math.abs(left.port.x - entry.trunkX) - Math.abs(right.port.x - entry.trunkX))
      .find((target) => verticalClear(
        entry.trunkX,
        entry.rowY,
        target.port.y,
        boxes.get(target.flow.to.activity.id),
      )) ?? null;
    const branches = targets.map((target) => {
      const box = boxes.get(target.flow.to.activity.id);
      const laneX = target === primary
        ? entry.trunkX
        : branchLane(target.port, target.port.y, entry.rowY, box);
      if (target === primary) lanes.reserve(laneX, entry.rowY, target.port.y);
      return { flow: target.flow, laneX, points: mechanismBranch(laneX, entry.rowY, target.port) };
    });
    const busEntries = branches.map((branch) => ({
      id: branch.flow.to.activity.id,
      coord: branch.laneX,
    }));
    const segments = [
      { points: dedupePoints(trunk), marker: false, role: 'shared' },
      ...fanoutBusSegments('x', entry.rowY, entry.trunkX, busEntries, 'targets'),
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
      label: null,
      channelEntry: entry,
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
    const busSegments = fanoutBusSegments(
      'y', busX, minY,
      targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.port.y })),
      'targets',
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
    const busSegments = joinBusSegments(
      'y', busX, minY,
      sources.map((source) => ({ id: source.flow.from.activity.id, coord: source.port.y })),
      'sources',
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
  // Vertical approaches into one activity are spread across the gap between
  // the previous activity and the target: 1/2 for one, 1/3+2/3 for two,
  // 1/4+2/4+3/4 for three. The nearest source gets the left/bottom lane so its
  // horizontal run never has to cross the farther verticals.
  const gapGroups = new Map();
  const gapInputs = [];
  for (const entry of singleEntries) {
    if (entry.route !== 'forward-local' && entry.route !== 'forward') continue;
    if (entry.flow.to.port.kind !== 'input') continue;
    gapInputs.push(entry);
  }
  for (const bundle of internalBundles) {
    if (!bundle.direct) continue;
    for (const entry of bundle.entries) {
      if (entry.flow.to.port.kind !== 'input') continue;
      gapInputs.push(entry);
    }
  }
  for (const entry of gapInputs) {
    const targetBox = boxes.get(entry.flow.to.activity.id);
    const group = gapGroups.get(entry.flow.to.activity.id) ?? [];
    group.push({ entry, targetBox });
    gapGroups.set(entry.flow.to.activity.id, group);
  }
  for (const group of gapGroups.values()) {
    const { targetBox } = group[0];
    const previous = targetBox.index > 0 ? boxes.get(activities[targetBox.index - 1].id) : null;
    const gapLeft = previous ? previous.x + BOX_W : areaLeft + 6;
    const gapRight = targetBox.x;
    if (gapRight - gapLeft < 16) continue;
    group.sort((left, right) => {
      const leftSource = portPosition(left.entry.flow.from.activity.id, left.entry.flow.from.port);
      const rightSource = portPosition(right.entry.flow.from.activity.id, right.entry.flow.from.port);
      // Lower source first: it gets the left lane, so its horizontal run stays
      // short. Upper sources get the right lanes and never cross it.
      return rightSource.y - leftSource.y || rightSource.x - leftSource.x;
    });
    group.forEach((item, index) => {
      const desired = gapLeft + ((index + 1) / (group.length + 1)) * (gapRight - gapLeft);
      const source = portPosition(item.entry.flow.from.activity.id, item.entry.flow.from.port);
      const target = portPosition(item.entry.flow.to.activity.id, item.entry.flow.to.port);
      item.entry.gapLane = lanes.allocate(desired, source.y, target.y, {
        min: gapLeft + 4,
        max: gapRight - 4,
        gap: 8,
        step: 2,
      });
    });
  }

  for (const entry of singleEntries) {
    if (entry.route !== 'forward-local') continue;
    const { flow } = entry;
    const source = portPosition(flow.from.activity.id, flow.from.port);
    const target = portPosition(flow.to.activity.id, flow.to.port);
    // Forward flows stay in the upper-right quadrant: leave the source on its
    // right edge, run right above the target, then drop into the target port.
    let points;
    if (flow.to.port.kind === 'control') {
      points = [
        { x: source.x, y: source.y },
        { x: target.x, y: source.y },
        { x: target.x, y: target.y },
      ];
    } else {
      const approach = entry.gapLane ?? lanes.allocate(target.x - 12, source.y, target.y, {
        min: target.x - 36,
        max: target.x - 4,
        gap: 8,
        step: 4,
      });
      points = [
        { x: source.x, y: source.y },
        { x: approach, y: source.y },
        { x: approach, y: target.y },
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
    if (isBundle && entry.direct) {
      const targets = flows.map((item) => {
        const port = portPosition(item.flow.to.activity.id, item.flow.to.port);
        return {
          flow: item.flow,
          port,
          lane: item.flow.to.port.kind === 'input'
            ? (item.gapLane ?? port.x - 12)
            : port.x,
        };
      }).sort((left, right) => left.lane - right.lane);
      const fork = { x: source.x + 16, y: source.y };
      const trunk = [{ x: source.x, y: source.y }, { x: fork.x, y: fork.y }];
      const busSegments = fanoutBusSegments(
        'x', source.y, fork.x,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.lane })),
        'targets',
      );
      const branches = targets.map((target) => ({
        flow: target.flow,
        points: target.flow.to.port.kind === 'control'
          ? [{ x: target.lane, y: source.y }, { x: target.lane, y: target.port.y }]
          : [
            { x: target.lane, y: source.y },
            { x: target.lane, y: target.port.y },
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
        fork,
        points: trunk,
        segments: [
          { points: trunk, marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true, role: 'branch' })),
        ],
        branches,
        color: flows.some((item) => item.flow.to.port.kind === 'control') ? 'control' : 'input',
        label: null,
        labelText: sourceFlow.from.port.label,
        fromId: '',
        toId: '',
        fromIds: [sourceFlow.from.activity.id],
        toIds: targets.map((target) => target.flow.to.activity.id),
        busY: source.y,
      });
      continue;
    }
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
      const trunk = [{ x: source.x, y: source.y }, { x: stub, y: source.y }, { x: stub, y: entry.rowY }];
      const busSegments = fanoutBusSegments(
        'x', entry.rowY, stub,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.endpoint })),
        'targets',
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
        fork: { x: stub, y: entry.rowY },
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
      if (sourceFlow.to.port.kind === 'input' || sourceFlow.to.port.kind === 'control') {
        // One to three outputs use a direct upper-right elbow. Go right first,
        // above the target, then drop into the target port. Only 4+ fan-outs
        // are allowed to wrap through a shared corridor.
        const approachX = sourceFlow.to.port.kind === 'input'
          ? (entry.gapLane ?? lanes.allocate(target.x - 12, source.y, target.y, {
            min: target.x - 36,
            max: target.x - 4,
            gap: 8,
            step: 4,
          }))
          : target.x;
        const points = sourceFlow.to.port.kind === 'control'
          ? [
            { x: source.x, y: source.y },
            { x: approachX, y: source.y },
            { x: approachX, y: target.y },
          ]
          : [
            { x: source.x, y: source.y },
            { x: approachX, y: source.y },
            { x: approachX, y: target.y },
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
          labelText: sourceFlow.label,
          fromId: sourceFlow.from.activity.id,
          toId: sourceFlow.to.activity.id,
          fromIds: [],
          toIds: [],
        });
        continue;
      }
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
      const trunk = [{ x: source.x, y: source.y }, { x: stub, y: source.y }, { x: stub, y: entry.rowY }];
      const busSegments = fanoutBusSegments(
        'x', entry.rowY, stub,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.endpoint })),
        'targets',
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
        fork: { x: stub, y: entry.rowY },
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
    if (route.outputLabelAtSource) {
      strict = true;
      const source = route.outputLabelAtSource;
      candidates.push({ x: source.x + 8, y: source.y, anchor: 'start' });
    } else if (route.route === 'boundary-input') {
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
    } else if (route.bundle && route.type === 'internal-fanout' && route.fork) {
      strict = true;
      // Activity-to-activity branch: the label belongs at the fork, where the
      // single output splits into its targets.
      candidates.push({ x: route.fork.x, y: route.fork.y, anchor: 'middle' });
      candidates.push({ x: route.fork.x + 8, y: route.fork.y, anchor: 'start' });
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

  function placeChannelLabel(route) {
    const entry = route.channelEntry;
    const band = route.route === 'boundary-control' ? controlLabelBand : mechanismLabelBand;
    const width = entry.wrapped.width;
    const height = blockHeight(entry.wrapped.lines);
    const yCandidates = [];
    if (route.route === 'boundary-control') {
      for (let y = band.top; y <= band.bottom - height; y += 4) yCandidates.push(y);
    } else {
      for (let y = band.bottom - height; y >= band.top; y -= 4) yCandidates.push(y);
    }
    const xOffsets = [0, -10, 10, -20, 20];
    for (const y of yCandidates) {
      for (const side of [
        { anchor: 'end', x: entry.trunkX - 6 },
        { anchor: 'start', x: entry.trunkX + 6 },
      ]) {
        for (const dx of xOffsets) {
          const anchorX = side.x + dx;
          const left = side.anchor === 'end' ? anchorX - width : anchorX;
          const candidate = { x: left - 2, y, w: width + 4, h: height + 2 };
          if (!fitsLabel(candidate) || crossesRoute(candidate)) continue;
          placed.push(candidate);
          return makeLabel({
            lines: entry.wrapped.lines,
            truncated: entry.wrapped.truncated,
            width,
            anchorX,
            anchor: side.anchor,
            top: y,
          });
        }
      }
    }
    // Dense clustered sources: fall back to a clean left label column, still
    // immediately left of every source lane. No long leader is needed.
    const columnRight = route.route === 'boundary-control' ? controlColumnRight : mechanismColumnRight;
    for (const y of yCandidates) {
      for (const dx of [0, -8, -16]) {
        const anchorX = columnRight + dx;
        const candidate = { x: anchorX - width - 2, y, w: width + 4, h: height + 2 };
        if (!fitsLabel(candidate) || crossesRoute(candidate)) continue;
        placed.push(candidate);
        return makeLabel({
          lines: entry.wrapped.lines,
          truncated: entry.wrapped.truncated,
          width,
          anchorX,
          anchor: 'end',
          top: y,
        });
      }
    }
    // Last resort: keep it close to the source lane.
    const top = route.route === 'boundary-control' ? band.top : band.bottom - height;
    const anchorX = entry.trunkX - 6;
    placed.push({ x: anchorX - width - 2, y: top, w: width + 4, h: height + 2 });
    return makeLabel({
      lines: entry.wrapped.lines,
      truncated: entry.wrapped.truncated,
      width,
      anchorX,
      anchor: 'end',
      top,
    });
  }

  for (const route of routes) {
    if (!route.channelEntry) continue;
    route.label = placeChannelLabel(route);
  }

  // Activity-to-activity branches of one output share one label at their fork.
  // A boundary output keeps its own label at the frame, because it is a
  // different role/color even when the same source port also feeds activities.
  const sourceOutputGroups = new Map();
  for (const route of routes) {
    if (route.route === 'boundary-output') continue;
    if (route.bundle && route.type !== 'internal-fanout') continue;
    if (!route.flow?.from?.activity || route.flow.from.boundary) continue;
    if (!['forward', 'forward-local', 'feedback'].includes(route.route)) continue;
    const key = `${route.flow.from.activity.id}:${route.flow.from.port.id}`;
    const list = sourceOutputGroups.get(key) ?? [];
    list.push(route);
    sourceOutputGroups.set(key, list);
  }
  for (const group of sourceOutputGroups.values()) {
    if (group.length < 2) continue;
    const primary = group.find((route) => route.type === 'internal-fanout') ?? group[0];
    if (primary.type === 'internal-fanout') {
      primary.labelText = primary.flow.from.port.label;
    } else {
      const source = portPosition(primary.flow.from.activity.id, primary.flow.from.port);
      primary.labelText = primary.flow.from.port.label;
      primary.outputLabelAtSource = { x: source.x, y: source.y };
    }
    for (const route of group) {
      if (route !== primary) route.suppressLabel = true;
    }
  }

  for (const route of routes) {
    if (route.suppressLabel) continue;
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
    labels: routes.filter((route) => !route.suppressLabel).map((route) => route.label),
    channels: {
      controlRows: controlEntries.length,
      mechanismRows: mechanismEntries.length,
      upperRows: upperEntries.length,
      lowerRows: lowerEntries.length,
      sourceLabels: true,
      topBandHeight: boxY0 - areaTop,
      bottomBandHeight: areaBottom - maxBoxBottom,
    },
    meta,
  };
}

export function portSideLabel(kind) {
  return PORT_KIND_INFO[kind]?.title ?? kind;
}

export { fitLine, textWidth, intersects };
