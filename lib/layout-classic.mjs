// Geometry for one IDEF0 sheet.
//
// Layout follows the classic "staircase" sheet: activities cascade from the
// top-left to the bottom-right, forward flows run left-to-right above the
// activity they leave, and feedback flows run right-to-left below the activity
// they leave. Full-width information strips sit at the top and bottom.
//
// The result is a diagonal grid whose cell gap gives every riser a clear
// vertical lane; no route needs to cut through a box.

import { PORT_KIND_INFO, PORT_KINDS } from './model.mjs';
import { fitLine, textWidth, wrapText } from './text.mjs';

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
const LABEL_ASCENT = LABEL_FONT * 0.78;
const LABEL_DESCENT = LABEL_FONT * 0.22;
const CONTROL_ROW = 20;
const MECH_ROW = 20;
const CHANNEL_GAP = 18;
const RISER_GAP = 6;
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

function labelRect(x, y, width, height, anchor) {
  const left = anchor === 'middle' ? x - width / 2 : (anchor === 'end' ? x - width : x);
  return { x: left - 2, y: y - height + 3, w: width + 4, h: height + 2 };
}

function chipTextRect(x, startY, width, lineCount, anchor) {
  const left = anchor === 'middle' ? x - width / 2 : (anchor === 'end' ? x - width : x);
  return {
    x: left,
    y: startY - LABEL_ASCENT,
    w: width,
    h: (lineCount - 1) * LABEL_LINE + LABEL_ASCENT + LABEL_DESCENT,
  };
}

function chipStartY(centerY, lineCount) {
  return centerY + (LABEL_ASCENT - LABEL_DESCENT) / 2 - (lineCount - 1) * LABEL_LINE / 2;
}

function labelProbe(rect) {
  return { x: rect.x + 3, y: rect.y + 3, w: Math.max(1, rect.w - 6), h: Math.max(1, rect.h - 6) };
}

const CHIP_SIDE_MARGIN = 4;

// A-0 controls/mechanisms use a centered label plate. The wrap width comes
// from the gap to the neighboring flow lines, not a fixed character count.
// Keep the Latin word units intact and balance lines by measured width.
function wrapChipLabel(text, maxWidth = 62, maxLines = 4) {
  const source = String(text ?? '').trim();
  if (!source) return { lines: [], width: 0, truncated: false };
  const tokens = [];
  let ascii = '';
  for (const char of source) {
    if (/[A-Za-z0-9_-]/u.test(char)) {
      ascii += char;
    } else {
      if (ascii) {
        tokens.push(ascii);
        ascii = '';
      }
      tokens.push(char);
    }
  }
  if (ascii) tokens.push(ascii);

  const widths = tokens.map((token) => textWidth(token, LABEL_FONT));
  const prefix = [0];
  for (const width of widths) prefix.push(prefix[prefix.length - 1] + width);
  const totalWidth = prefix[prefix.length - 1];
  if (totalWidth > maxLines * maxWidth) {
    return wrapText(source, maxWidth, LABEL_FONT, maxLines);
  }
  const lineCount = Math.min(maxLines, Math.max(1, Math.ceil(totalWidth / maxWidth)));
  if (lineCount === 1) {
    return {
      lines: [source],
      width: textWidth(source, LABEL_FONT),
      truncated: false,
    };
  }
  const target = totalWidth / lineCount;
  const inf = Number.POSITIVE_INFINITY;
  const best = Array.from({ length: lineCount + 1 }, () => Array(tokens.length + 1).fill(inf));
  const previous = Array.from({ length: lineCount + 1 }, () => Array(tokens.length + 1).fill(-1));
  best[0][0] = 0;
  for (let line = 1; line <= lineCount; line += 1) {
    for (let end = 1; end <= tokens.length; end += 1) {
      for (let start = 0; start < end; start += 1) {
        if (!Number.isFinite(best[line - 1][start])) continue;
        const width = prefix[end] - prefix[start];
        if (width > maxWidth && end - start > 1) continue;
        const deviation = width - target;
        const cost = best[line - 1][start] + deviation * deviation;
        if (cost < best[line][end]) {
          best[line][end] = cost;
          previous[line][end] = start;
        }
      }
    }
  }
  if (!Number.isFinite(best[lineCount][tokens.length])) {
    return wrapText(source, maxWidth, LABEL_FONT, maxLines);
  }
  const lines = [];
  let end = tokens.length;
  for (let line = lineCount; line >= 1; line -= 1) {
    const start = previous[line][end];
    lines.unshift(tokens.slice(start, end).join('').replace(/^\s+|\s+$/gu, ''));
    end = start;
  }
  return {
    lines,
    width: Math.max(0, ...lines.map((line) => textWidth(line, LABEL_FONT))),
    truncated: false,
  };
}

function longestVerticalChip(segments) {
  let best = null;
  for (const points of segments) {
    for (let index = 0; index < points.length - 1; index += 1) {
      const a = points[index];
      const b = points[index + 1];
      if (Math.abs(a.x - b.x) > 0.01) continue;
      const length = Math.abs(a.y - b.y);
      if (length < 18 || (best && length <= best.length)) continue;
      best = { x: a.x, centerY: (a.y + b.y) / 2, length };
    }
  }
  return best
    ? { x: best.x, centerY: best.centerY, anchor: 'middle', chip: true, grow: 'down' }
    : null;
}


export function layoutDiagram(diagram, meta = {}) {
  const activities = diagram.activities;
  const n = activities.length;
  const isContext = diagram.kind === 'context';
  const contextWidth = isContext ? 420 : BOX_W;
  const contextHeight = isContext ? 160 : BOX_H;

  const activityWidth = LEFT_SPACE + Math.max(0, n - 1) * DX + contextWidth + RIGHT_SPACE;
  const width = Math.max(MIN_WIDTH, activityWidth + 2 * FRAME_MARGIN);

  const frame = rect(FRAME_MARGIN, FRAME_MARGIN, width - 2 * FRAME_MARGIN, 0);
  const inner = rect(frame.x + FRAME_INSET, frame.y + FRAME_INSET, frame.w - 2 * FRAME_INSET, 0);
  const topBlock = rect(inner.x, inner.y, inner.w, TOP_BLOCK_H);
  const areaTop = topBlock.y + topBlock.h + 10;

  const boxIndex = new Map(activities.map((activity, index) => [activity.id, index]));
  const controlsOf = (activity) => activity.ports.controls.length;
  const mechanismsOf = (activity) => activity.ports.mechanisms.length;

  // Classify every flow before placing boxes so the top reserve and the lower
  // extent account for the channels they need.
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

  // One lane per flow above its source (forward) or below it (feedback).
  const upperBySource = new Map();
  const lowerBySource = new Map();
  const forwardMechanismByTarget = new Map();
  for (const entry of singleEntries) {
    if (entry.route === 'forward') {
      const list = upperBySource.get(entry.source) ?? [];
      entry.lane = list.length;
      list.push(entry);
      upperBySource.set(entry.source, list);
    } else if (entry.route === 'feedback') {
      const list = lowerBySource.get(entry.source) ?? [];
      entry.lane = list.length;
      list.push(entry);
      lowerBySource.set(entry.source, list);
    } else if (entry.route === 'forward-mechanism') {
      const list = forwardMechanismByTarget.get(entry.target) ?? [];
      entry.lane = list.length;
      list.push(entry);
      forwardMechanismByTarget.set(entry.target, list);
    }
  }
  const bundleLaneState = new Map();
  for (const bundle of internalBundles) {
    const laneKey = `${bundle.source}:${bundle.direction}`;
    const singles = bundle.direction === 'upper'
      ? (upperBySource.get(bundle.source)?.length ?? 0)
      : (lowerBySource.get(bundle.source)?.length ?? 0);
    const offset = bundleLaneState.get(laneKey) ?? 0;
    bundle.lane = singles + offset;
    bundleLaneState.set(laneKey, offset + 1);
  }

  const controlLabelsFor = (activity) => singleEntries.filter((entry) => (
    entry.flow.to.activity?.id === activity.id && entry.flow.to.port.kind === 'control'
  )).length;
  const mechanismLabelsFor = (activity) => singleEntries.filter((entry) => (
    entry.flow.to.activity?.id === activity.id && entry.flow.to.port.kind === 'mechanism'
  )).length;

  const upper0 = (upperBySource.get(0)?.length ?? 0)
    + internalBundles.filter((bundle) => bundle.direction === 'upper' && bundle.source === 0).length;
  const topReserve = 28 + controlLabelsFor(activities[0]) * CONTROL_ROW + upper0 * CHANNEL_GAP
    + controlBundles.length * CHANNEL_GAP + 12;
  const boxY0 = areaTop + topReserve;

  const boxes = new Map();
  const boxHeightFor = (activity) => {
    const maxPorts = Math.max(
      1,
      ...PORT_KINDS.map((kind) => activity.ports[kind.key].length),
    );
    return Math.max(BOX_H, maxPorts * 24 + 18);
  };
  let rowY = boxY0;
  activities.forEach((activity, index) => {
    const x = n === 1
      ? inner.x + (inner.w - contextWidth) / 2
      : inner.x + LEFT_SPACE + index * DX;
    const h = isContext
      ? Math.max(contextHeight, boxHeightFor(activity))
      : boxHeightFor(activity);
    boxes.set(activity.id, {
      activity,
      index,
      tone: index % BOX_TONES,
      x,
      y: rowY,
      w: isContext ? contextWidth : BOX_W,
      h,
    });
    rowY += h + 8;
  });

  // Ports are JSON-array ordered by default. Reorder input/output ports by
  // the direction each flow leaves/arrives, so an upward channel and a
  // downward local flow do not cross at the box side.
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

  // Lower extent: mechanism labels under every box, then the deepest
  // feedback/forward-mechanism lane.
  let lowerExtent = Math.max(...[...boxes.values()].map((box) => (
    box.y + box.h + 24 + mechanismLabelsFor(box.activity) * MECH_ROW + 12
  )));
  for (const entry of singleEntries) {
    if (entry.route !== 'feedback' && entry.route !== 'forward-mechanism') continue;
    const box = boxes.get(entry.flow.from.activity.id);
    const targetBox = boxes.get(entry.flow.to.activity.id);
    const base = entry.route === 'feedback'
      ? box.y + box.h + 24 + mechanismLabelsFor(box.activity) * MECH_ROW
      : targetBox.y + targetBox.h + 24 + mechanismLabelsFor(targetBox.activity) * MECH_ROW;
    lowerExtent = Math.max(lowerExtent, base + entry.lane * CHANNEL_GAP + 18);
  }
  const maxBoxBottom = Math.max(...[...boxes.values()].map((box) => box.y + box.h));
  for (const bundle of mechanismBundles) {
    lowerExtent = Math.max(lowerExtent, maxBoxBottom + 22 + bundle.lane * CHANNEL_GAP + 20);
  }
  for (const bundle of internalBundles) {
    if (bundle.direction !== 'lower') continue;
    const box = boxes.get(bundle.entries[0].flow.from.activity.id);
    const base = box.y + box.h + 24 + mechanismLabelsFor(box.activity) * MECH_ROW;
    lowerExtent = Math.max(lowerExtent, base + bundle.lane * CHANNEL_GAP + 18);
  }

  const areaBottom = lowerExtent;
  const bottomBlock = rect(inner.x, areaBottom + 10, inner.w, BOTTOM_BLOCK_H);
  const height = bottomBlock.y + BOTTOM_BLOCK_H + 24;
  frame.h = height - 2 * FRAME_MARGIN;
  inner.h = frame.h - 2 * FRAME_INSET;

  const area = rect(inner.x, areaTop, inner.w, areaBottom - areaTop);
  const areaRight = area.x + area.w;
  const areaBottomY = area.y + area.h;

  // A bus is split at every branch junction. Each sub-segment records which
  // targets (fan-out) or sources (join) are reachable through it, so a
  // selection can light only the route from the source to that branch.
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

  const upperChannelY = (sourceBox, sourceActivity, lane) => (
    sourceBox.y - 26 - controlsOf(sourceActivity) * CONTROL_ROW - lane * CHANNEL_GAP
  );
  const lowerChannelY = (box, activity, lane) => (
    box.y + box.h + 24 + mechanismsOf(activity) * MECH_ROW + lane * CHANNEL_GAP
  );

  const routes = [];
  for (const entry of singleEntries) {
    const { flow } = entry;
    let points = [];
    if (entry.route === 'boundary-input') {
      const target = portPosition(flow.to.activity.id, flow.to.port);
      points = [{ x: area.x, y: target.y }, { x: target.x, y: target.y }];
    } else if (entry.route === 'boundary-control') {
      const target = portPosition(flow.to.activity.id, flow.to.port);
      points = [{ x: target.x, y: area.y }, { x: target.x, y: target.y }];
    } else if (entry.route === 'boundary-mechanism') {
      const target = portPosition(flow.to.activity.id, flow.to.port);
      points = [{ x: target.x, y: areaBottomY }, { x: target.x, y: target.y }];
    } else if (entry.route === 'boundary-output') {
      const source = portPosition(flow.from.activity.id, flow.from.port);
      points = [{ x: source.x, y: source.y }, { x: areaRight, y: source.y }];
    } else if (entry.route === 'forward') {
      const sourceBox = boxes.get(flow.from.activity.id);
      const target = portPosition(flow.to.activity.id, flow.to.port);
      const source = portPosition(flow.from.activity.id, flow.from.port);
      const stub = source.x + 12 + (entry.lane % 3) * RISER_GAP;
      const y = upperChannelY(sourceBox, sourceBox.activity, entry.lane);
      if (flow.to.port.kind === 'control') {
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y },
          { x: target.x, y },
          { x: target.x, y: target.y },
        ];
      } else {
        const approach = target.x - 12 - (entry.lane % 2) * RISER_GAP;
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y },
          { x: approach, y },
          { x: approach, y: target.y },
          { x: target.x, y: target.y },
        ];
      }
    } else if (entry.route === 'forward-local') {
      // Adjacent diagonal boxes: drop through the clear cell gap instead of
      // rising over the source and coming straight back down (which would draw
      // a zero-width spike above the box).
      const sourceBox = boxes.get(flow.from.activity.id);
      const targetBox = boxes.get(flow.to.activity.id);
      const source = portPosition(flow.from.activity.id, flow.from.port);
      const target = portPosition(flow.to.activity.id, flow.to.port);
      const lane = sourceBox.x + sourceBox.w + 18;
      if (flow.to.port.kind === 'control') {
        const above = targetBox.y - 12;
        points = [
          { x: source.x, y: source.y },
          { x: lane, y: source.y },
          { x: lane, y: above },
          { x: target.x, y: above },
          { x: target.x, y: target.y },
        ];
      } else {
        points = [
          { x: source.x, y: source.y },
          { x: lane, y: source.y },
          { x: lane, y: target.y },
          { x: target.x, y: target.y },
        ];
      }
    } else if (entry.route === 'feedback') {
      const sourceBox = boxes.get(flow.from.activity.id);
      const target = portPosition(flow.to.activity.id, flow.to.port);
      const source = portPosition(flow.from.activity.id, flow.from.port);
      const stub = source.x + 12 + (entry.lane % 3) * RISER_GAP;
      const y = lowerChannelY(sourceBox, sourceBox.activity, entry.lane);
      if (flow.to.port.kind === 'control') {
        const approach = target.x - 12 - (entry.lane % 2) * RISER_GAP;
        const above = target.y - 26;
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y },
          { x: approach, y },
          { x: approach, y: above },
          { x: target.x, y: above },
          { x: target.x, y: target.y },
        ];
      } else if (flow.to.port.kind === 'mechanism') {
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y },
          { x: target.x, y },
          { x: target.x, y: target.y },
        ];
      } else {
        const approach = target.x - 12 - (entry.lane % 2) * RISER_GAP;
        points = [
          { x: source.x, y: source.y },
          { x: stub, y: source.y },
          { x: stub, y },
          { x: approach, y },
          { x: approach, y: target.y },
          { x: target.x, y: target.y },
        ];
      }
    } else if (entry.route === 'forward-mechanism') {
      const targetBox = boxes.get(flow.to.activity.id);
      const target = portPosition(flow.to.activity.id, flow.to.port);
      const source = portPosition(flow.from.activity.id, flow.from.port);
      const stub = source.x + 12 + (entry.lane % 3) * RISER_GAP;
      const y = lowerChannelY(targetBox, targetBox.activity, entry.lane);
      points = [
        { x: source.x, y: source.y },
        { x: stub, y: source.y },
        { x: stub, y },
        { x: target.x, y },
        { x: target.x, y: target.y },
      ];
    }

    routes.push({
      id: flow.id,
      flow,
      route: entry.route,
      points: dedupePoints(points),
      segments: [{ points: dedupePoints(points), marker: true, role: 'shared' }],
      color: boundaryColor(flow),
      label: null,
      mode: 'single',
      fromId: flow.from.activity?.id ?? '',
      toId: flow.to.activity?.id ?? '',
      fromIds: [],
      toIds: [],
    });
  }

  // ----- Boundary bundles: one trunk, one bus, branches to each target ----
  for (const bundle of boundaryBundles) {
    const entries = bundle.entries;
    if (bundle.type === 'boundary-control') {
      const targets = entries.map((entry) => ({
        flow: entry.flow,
        port: portPosition(entry.flow.to.activity.id, entry.flow.to.port),
      })).sort((left, right) => left.port.x - right.port.x);
      const busY = area.y + 14 + bundle.lane * CHANNEL_GAP;
      const trunkX = Math.min(...targets.map((target) => target.port.x));
      const maxX = Math.max(...targets.map((target) => target.port.x));
      const trunk = [{ x: trunkX, y: area.y }, { x: trunkX, y: busY }];
      const bus = [{ x: trunkX, y: busY }, { x: maxX, y: busY }];
      const busSegments = busSegmentsAlong(
        'x', busY, trunkX,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.port.x })),
        1, 'targets',
      );
      const branches = targets.map((target) => ({
        flow: target.flow,
        points: [{ x: target.port.x, y: busY }, { x: target.port.x, y: target.port.y }],
      }));
      const contextChip = isContext
        ? longestVerticalChip([trunk, ...branches.map((branch) => branch.points)])
        : null;
      routes.push({
        id: `bundle-control-${bundle.port.id}`,
        bundle: true,
        type: bundle.type,
        mode: 'fanout',
        flow: entries[0].flow,
        route: bundle.type,
        points: trunk,
        segments: [
          { points: dedupePoints(trunk), marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true })),
        ],
        branches,
        color: 'control',
        label: null,
        labelText: bundle.port.label,
        labelCandidates: isContext
          ? [contextChip ?? { x: (trunkX + maxX) / 2, y: busY - 9, anchor: 'middle', grow: 'up' }]
          : [{ x: trunkX + 6, y: area.y + 14 + bundle.lane * LABEL_LINE, anchor: 'start', grow: 'down' }],
        fromId: '',
        toId: '',
        fromIds: [],
        toIds: targets.map((target) => target.flow.to.activity.id),
      });
    } else if (bundle.type === 'boundary-input') {
      const targets = entries.map((entry) => ({
        flow: entry.flow,
        port: portPosition(entry.flow.to.activity.id, entry.flow.to.port),
      })).sort((left, right) => left.port.y - right.port.y);
      const busX = area.x + 18 + bundle.lane * 16;
      const minY = Math.min(...targets.map((target) => target.port.y));
      const maxY = Math.max(...targets.map((target) => target.port.y));
      const trunk = [{ x: area.x, y: minY }, { x: busX, y: minY }];
      const bus = [{ x: busX, y: minY }, { x: busX, y: maxY }];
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
        route: bundle.type,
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
        labelCandidates: isContext
          ? [{ x: (area.x + busX) / 2, y: minY - 10, anchor: 'middle', grow: 'up' }]
          : [{ x: area.x + 10, y: minY - 10, anchor: 'start', grow: 'up' }],
        fromId: '',
        toId: '',
        fromIds: [],
        toIds: targets.map((target) => target.flow.to.activity.id),
      });
    } else if (bundle.type === 'boundary-mechanism') {
      const targets = entries.map((entry) => ({
        flow: entry.flow,
        port: portPosition(entry.flow.to.activity.id, entry.flow.to.port),
      })).sort((left, right) => left.port.x - right.port.x);
      const busY = maxBoxBottom + 22 + bundle.lane * CHANNEL_GAP;
      const trunkX = Math.min(...targets.map((target) => target.port.x));
      const maxX = Math.max(...targets.map((target) => target.port.x));
      const trunk = [{ x: trunkX, y: areaBottomY }, { x: trunkX, y: busY }];
      const bus = [{ x: trunkX, y: busY }, { x: maxX, y: busY }];
      const busSegments = busSegmentsAlong(
        'x', busY, trunkX,
        targets.map((target) => ({ id: target.flow.to.activity.id, coord: target.port.x })),
        1, 'targets',
      );
      const branches = targets.map((target) => ({
        flow: target.flow,
        points: [{ x: target.port.x, y: busY }, { x: target.port.x, y: target.port.y }],
      }));
      const contextChip = isContext
        ? longestVerticalChip([trunk, ...branches.map((branch) => branch.points)])
        : null;
      routes.push({
        id: `bundle-mechanism-${bundle.port.id}`,
        bundle: true,
        type: bundle.type,
        mode: 'fanout',
        flow: entries[0].flow,
        route: bundle.type,
        points: trunk,
        segments: [
          { points: dedupePoints(trunk), marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true })),
        ],
        branches,
        color: 'mechanism',
        label: null,
        labelText: bundle.port.label,
        labelCandidates: isContext
          ? [contextChip ?? { x: (trunkX + maxX) / 2, y: busY - 9, anchor: 'middle', grow: 'up' }]
          : [{ x: trunkX + 6, y: areaBottomY - 14 - bundle.lane * LABEL_LINE, anchor: 'start', grow: 'up' }],
        fromId: '',
        toId: '',
        fromIds: [],
        toIds: targets.map((target) => target.flow.to.activity.id),
      });
    } else if (bundle.type === 'boundary-output') {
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
      const bus = [{ x: busX, y: minY }, { x: busX, y: maxY }];
      const mergeY = minY;
      const trunk = [{ x: busX, y: mergeY }, { x: areaRight, y: mergeY }];
      const busSegments = busSegmentsAlong(
        'y', busX, mergeY,
        sources.map((source) => ({ id: source.flow.from.activity.id, coord: source.port.y })),
        1, 'sources',
      );
      routes.push({
        id: `bundle-output-${bundle.port.id}`,
        bundle: true,
        type: bundle.type,
        mode: 'join',
        flow: entries[0].flow,
        route: bundle.type,
        points: trunk,
        segments: [
          ...branches.map((branch) => ({ points: branch.points, marker: false })),
          ...busSegments,
          { points: dedupePoints(trunk), marker: true, role: 'shared' },
        ],
        branches,
        color: 'output',
        label: null,
        labelText: bundle.port.label,
        labelCandidates: isContext
          ? [{ x: (busX + areaRight) / 2, y: mergeY - 9, anchor: 'middle', grow: 'up' }]
          : [{ x: areaRight - 10, y: mergeY - 9, anchor: 'end', grow: 'up' }],
        fromId: '',
        toId: '',
        fromIds: sources.map((source) => source.flow.from.activity.id),
        toIds: [],
      });
    }
  }

  // ----- Internal bundles: one trunk from an output, then a branch per target
  for (const bundle of internalBundles) {
    const sourceBox = boxes.get(bundle.entries[0].flow.from.activity.id);
    const source = portPosition(bundle.entries[0].flow.from.activity.id, bundle.entries[0].flow.from.port);
    const stub = source.x + 12;
    const targets = bundle.entries.map((entry) => ({
      flow: entry.flow,
      port: portPosition(entry.flow.to.activity.id, entry.flow.to.port),
    }));
    if (bundle.direction === 'upper') {
      const busY = sourceBox.y - 26 - controlsOf(sourceBox.activity) * CONTROL_ROW - bundle.lane * CHANNEL_GAP;
      const endpoints = targets.map((target) => (
        target.flow.to.port.kind === 'control' ? target.port.x : target.port.x - 12
      ));
      const maxX = Math.max(...endpoints);
      const trunk = [{ x: source.x, y: source.y }, { x: stub, y: source.y }, { x: stub, y: busY }];
      const bus = [{ x: stub, y: busY }, { x: maxX, y: busY }];
      const busSegments = busSegmentsAlong(
        'x', busY, stub,
        targets.map((target) => ({
          id: target.flow.to.activity.id,
          coord: target.flow.to.port.kind === 'control' ? target.port.x : target.port.x - 12,
        })),
        1, 'targets',
      );
      const branches = targets.map((target) => (
        target.flow.to.port.kind === 'control'
          ? {
            flow: target.flow,
            points: [{ x: target.port.x, y: busY }, { x: target.port.x, y: target.port.y }],
          }
          : {
            flow: target.flow,
            points: [
              { x: target.port.x - 12, y: busY },
              { x: target.port.x - 12, y: target.port.y },
              { x: target.port.x, y: target.port.y },
            ],
          }
      ));
      const hasControl = targets.some((target) => target.flow.to.port.kind === 'control');
      routes.push({
        id: `bundle-internal-${bundle.key}`,
        bundle: true,
        type: bundle.type,
        direction: bundle.direction,
        mode: 'fanout',
        flow: bundle.entries[0].flow,
        route: bundle.type,
        points: trunk,
        segments: [
          { points: dedupePoints(trunk), marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true })),
        ],
        branches,
        color: hasControl ? 'control' : 'input',
        label: null,
        labelText: bundle.entries[0].flow.from.port.label,
        labelCandidates: [
          { x: (stub + maxX) / 2, y: busY - 9, anchor: 'middle', grow: 'up' },
          { x: stub + 6, y: busY - 9, anchor: 'start', grow: 'up' },
        ],
        fromId: '',
        toId: '',
        fromIds: [bundle.entries[0].flow.from.activity.id],
        toIds: targets.map((target) => target.flow.to.activity.id),
      });
    } else {
      const busY = sourceBox.y + sourceBox.h + 24 + mechanismLabelsFor(sourceBox.activity) * MECH_ROW
        + bundle.lane * CHANNEL_GAP;
      const endpoints = targets.map((target) => (
        target.flow.to.port.kind === 'mechanism' ? target.port.x : target.port.x - 12
      ));
      const minX = Math.min(...endpoints);
      const trunk = [{ x: source.x, y: source.y }, { x: stub, y: source.y }, { x: stub, y: busY }];
      const bus = [{ x: stub, y: busY }, { x: minX, y: busY }];
      const busSegments = busSegmentsAlong(
        'x', busY, stub,
        targets.map((target) => ({
          id: target.flow.to.activity.id,
          coord: target.flow.to.port.kind === 'mechanism' ? target.port.x : target.port.x - 12,
        })),
        -1, 'targets',
      );
      const branches = targets.map((target) => (
        target.flow.to.port.kind === 'mechanism'
          ? {
            flow: target.flow,
            points: [{ x: target.port.x, y: busY }, { x: target.port.x, y: target.port.y }],
          }
          : {
            flow: target.flow,
            points: [
              { x: target.port.x - 12, y: busY },
              { x: target.port.x - 12, y: target.port.y },
              { x: target.port.x, y: target.port.y },
            ],
          }
      ));
      const hasMechanism = targets.some((target) => target.flow.to.port.kind === 'mechanism');
      routes.push({
        id: `bundle-internal-${bundle.key}`,
        bundle: true,
        type: bundle.type,
        direction: bundle.direction,
        mode: 'fanout',
        flow: bundle.entries[0].flow,
        route: bundle.type,
        points: trunk,
        segments: [
          { points: dedupePoints(trunk), marker: false, role: 'shared' },
          ...busSegments,
          ...branches.map((branch) => ({ points: branch.points, marker: true })),
        ],
        branches,
        color: hasMechanism ? 'mechanism' : 'input',
        label: null,
        labelText: bundle.entries[0].flow.from.port.label,
        labelCandidates: [
          { x: (stub + minX) / 2, y: busY - 9, anchor: 'middle', grow: 'up' },
          { x: stub - 6, y: busY - 9, anchor: 'end', grow: 'up' },
        ],
        fromId: '',
        toId: '',
        fromIds: [bundle.entries[0].flow.from.activity.id],
        toIds: targets.map((target) => target.flow.to.activity.id),
      });
    }
  }

  // ----- Labels -----------------------------------------------------------
  const placed = [];
  const obstacles = [
    ...boxes.values(),
    topBlock,
    bottomBlock,
  ].map((box) => rect(box.x, box.y, box.w, box.h));

  const routeObstacles = [];
  for (const route of routes) {
    const segments = route.segments ?? [{ points: route.points }];
    for (const segment of segments) {
      for (let index = 0; index < segment.points.length - 1; index += 1) {
        const a = segment.points[index];
        const b = segment.points[index + 1];
        const minX = Math.min(a.x, b.x);
        const minY = Math.min(a.y, b.y);
        routeObstacles.push({
          route,
          rect: rect(
            minX - 1,
            minY - 1,
            Math.max(3, Math.abs(b.x - a.x) + 2),
            Math.max(3, Math.abs(b.y - a.y) + 2),
          ),
        });
      }
    }
  }

  const labelPriority = (route) => {
    if (route.route && route.route.startsWith('boundary-')) return 0;
    if (route.bundle) return 1;
    return 2;
  };
  const contextChipMaxWidths = new Map();
  if (isContext) {
    for (const type of ['boundary-control', 'boundary-mechanism']) {
      const xs = routes
        .filter((route) => route.route === type)
        .map((route) => route.points[0].x)
        .sort((left, right) => left - right);
      const gaps = xs.slice(1).map((x, index) => x - xs[index]);
      if (gaps.length) {
        // Keep each side of the label just inside half the gap to its
        // neighboring flow line.
        contextChipMaxWidths.set(type, Math.max(40, Math.min(...gaps) - 2 * CHIP_SIDE_MARGIN));
      }
    }
  }
  const labelOrder = [...routes].sort((left, right) => labelPriority(left) - labelPriority(right));

  for (const route of labelOrder) {
    if (route.bundle) {
      const chip = Boolean(route.labelCandidates?.[0]?.chip);
      const wrapped = chip
        ? wrapChipLabel(route.labelText || route.flow.label, contextChipMaxWidths.get(route.route) ?? 62)
        : wrapText(route.labelText || route.flow.label, 190, LABEL_FONT, 2);
      const width = wrapped.width;
      const lineCount = Math.max(1, wrapped.lines.length);
      const blockHeight = lineCount * LABEL_LINE;
      let chosen = null;
      for (const base of route.labelCandidates) {
        const centered = Boolean(base.chip);
        const startY = centered
          ? chipStartY(base.centerY, lineCount)
          : (base.grow === 'up' ? base.y - (lineCount - 1) * LABEL_LINE : base.y);
        const offsets = centered
          ? [[0, 0], [0, -LABEL_LINE - 2], [0, LABEL_LINE + 2], [0, -2 * (LABEL_LINE + 2)], [0, 2 * (LABEL_LINE + 2)]]
          : [[0, 0], [0, -LABEL_LINE - 2], [0, LABEL_LINE + 2], [-20, 0], [20, 0]];
        for (const [dx, dy] of offsets) {
          const candidate = {
            x: base.x + dx,
            y: startY + dy,
            anchor: base.anchor,
            chip: centered,
            rect: centered
              ? chipTextRect(base.x + dx, startY + dy, width, lineCount, base.anchor)
              : labelRect(base.x + dx, startY + dy, width, blockHeight, base.anchor),
          };
          if (candidate.rect.x < area.x + 2 || candidate.rect.x + candidate.rect.w > areaRight - 2) continue;
          if (candidate.rect.y < area.y + 2 || candidate.rect.y + candidate.rect.h > areaBottomY - 2) continue;
          if (obstacles.some((obstacle) => intersects(candidate.rect, obstacle, 3))) continue;
          if (routeObstacles.some((obstacle) => (!centered || obstacle.route !== route)
            && intersects(labelProbe(candidate.rect), obstacle.rect, 0))) continue;
          if (placed.some((other) => intersects(candidate.rect, other, 2))) continue;
          chosen = candidate;
          break;
        }
        if (chosen) break;
      }
      if (!chosen) {
        const base = route.labelCandidates[0];
        const centered = Boolean(base.chip);
        const startY = centered
          ? chipStartY(base.centerY, lineCount)
          : (base.grow === 'up' ? base.y - (lineCount - 1) * LABEL_LINE : base.y);
        const textRect = centered
          ? chipTextRect(base.x, startY, width, lineCount, base.anchor)
          : labelRect(base.x, startY, width, blockHeight, base.anchor);
        chosen = {
          x: base.x,
          y: startY,
          anchor: base.anchor,
          chip: centered,
          rect: textRect,
        };
      }
      placed.push(chosen.rect);
      route.label = {
        lines: wrapped.lines,
        truncated: wrapped.truncated,
        x: chosen.x,
        y: chosen.y,
        anchor: chosen.anchor,
        rect: chosen.rect,
        width,
        font: LABEL_FONT,
        lineHeight: LABEL_LINE,
        chip: chosen.chip,
      };
      continue;
    }
    const { flow } = route;
    const targetBox = flow.to.activity ? boxes.get(flow.to.activity.id) : null;
    const sourceBox = flow.from.activity ? boxes.get(flow.from.activity.id) : null;
    let maxWidth = 150;
    const candidates = [];

    if (route.route === 'boundary-input') {
      maxWidth = 140;
      const port = portPosition(flow.to.activity.id, flow.to.port);
      if (isContext) {
        candidates.push({ x: (area.x + targetBox.x) / 2, y: port.y - 9, anchor: 'middle', grow: 'up' });
      } else {
        candidates.push({ x: area.x + 10, y: port.y - 9, anchor: 'start', grow: 'up' });
      }
    } else if (route.route === 'boundary-control') {
      maxWidth = 132;
      const port = portPosition(flow.to.activity.id, flow.to.port);
      if (isContext) {
        candidates.push({
          x: port.x,
          centerY: (area.y + targetBox.y) / 2,
          anchor: 'middle',
          chip: true,
        });
      } else {
        candidates.push({ x: port.x + 7, y: area.y + 14 + flow.to.port.index * LABEL_LINE, anchor: 'start', grow: 'down' });
      }
    } else if (route.route === 'boundary-mechanism') {
      maxWidth = 132;
      const port = portPosition(flow.to.activity.id, flow.to.port);
      if (isContext) {
        candidates.push({
          x: port.x,
          centerY: (targetBox.y + targetBox.h + areaBottomY) / 2,
          anchor: 'middle',
          chip: true,
        });
      } else {
        candidates.push({ x: port.x + 7, y: areaBottomY - 14 - flow.to.port.index * LABEL_LINE, anchor: 'start', grow: 'up' });
      }
    } else if (route.route === 'boundary-output') {
      maxWidth = 140;
      const port = portPosition(flow.from.activity.id, flow.from.port);
      if (isContext) {
        candidates.push({ x: (sourceBox.x + sourceBox.w + areaRight) / 2, y: port.y - 9, anchor: 'middle', grow: 'up' });
      } else {
        candidates.push({ x: areaRight - 10, y: port.y - 9, anchor: 'end', grow: 'up' });
      }
    } else if (route.route === 'forward-local') {
      maxWidth = 132;
      const middle = pointAtFraction(route.points, 0.5);
      candidates.push({ x: middle.x + 10, y: middle.y - 9, anchor: 'start', grow: 'up' });
      candidates.push({ x: middle.x - 10, y: middle.y - 9, anchor: 'end', grow: 'up' });
    } else {
      // Channel flows: a label near the riser stays in the open gutter even
      // when the horizontal run is short (adjacent diagonal boxes).
      const isFeedback = route.route === 'feedback';
      const isMechanism = flow.to.port.kind === 'mechanism';
      maxWidth = 160;
      const stubPoint = route.points[1] ?? route.points[0];
      const channelY = route.points[2]?.y ?? route.points[0].y;
      if (isMechanism && !isFeedback) {
        const segments = horizontalSegments(route.points).sort((a, b) => b.length - a.length);
        const run = segments[0];
        const mid = run ? (run.x1 + run.x2) / 2 : stubPoint.x + 40;
        candidates.push({ x: mid, y: (run ? run.y : channelY) + 18, anchor: 'middle', grow: 'down' });
      } else {
        const segments = horizontalSegments(route.points).sort((a, b) => b.length - a.length);
        const run = segments[0];
        // Activity-to-activity flows read best at the middle of their longest
        // horizontal run; this also matches 运单信息/缺货清单.
        if (run) {
          candidates.push({ x: (run.x1 + run.x2) / 2, y: run.y - 9, anchor: 'middle', grow: 'up' });
        }
        const sourceY = route.points[0]?.y ?? sourceBox.y;
        candidates.push({
          x: stubPoint.x + 6,
          y: sourceY - 9,
          anchor: 'start',
          grow: 'up',
        });
      }
    }

    const isChip = candidates.some((candidate) => candidate.chip);
    const wrapped = isChip
      ? wrapChipLabel(flow.label || flow.from.port.label, contextChipMaxWidths.get(route.route) ?? 62)
      : wrapText(flow.label || flow.from.port.label, Math.max(64, maxWidth), LABEL_FONT, 2);
    const width = wrapped.width;
    const lineCount = Math.max(1, wrapped.lines.length);
    const blockHeight = lineCount * LABEL_LINE;
    const offsets = isChip
      ? [[0, 0], [0, -LABEL_LINE - 2], [0, LABEL_LINE + 2], [0, -2 * (LABEL_LINE + 2)], [0, 2 * (LABEL_LINE + 2)]]
      : [[0, 0], [0, -LABEL_LINE - 2], [0, LABEL_LINE + 2], [-20, 0], [20, 0], [0, -2 * LABEL_LINE - 4], [0, 2 * LABEL_LINE + 4], [0, -3 * LABEL_LINE - 6], [0, 3 * LABEL_LINE + 6]];

    let chosen = null;
    for (const base of candidates) {
      const centered = Boolean(base.chip);
      const startY = centered
        ? chipStartY(base.centerY, lineCount)
        : (base.grow === 'up' ? base.y - (lineCount - 1) * LABEL_LINE : base.y);
      for (const [dx, dy] of offsets) {
        const candidate = {
          x: base.x + dx,
          y: startY + dy,
          anchor: base.anchor,
          chip: centered,
          rect: centered
            ? chipTextRect(base.x + dx, startY + dy, width, lineCount, base.anchor)
            : labelRect(base.x + dx, startY + dy, width, blockHeight, base.anchor),
        };
        if (candidate.rect.x < area.x + 2 || candidate.rect.x + candidate.rect.w > areaRight - 2) continue;
        if (candidate.rect.y < area.y + 2 || candidate.rect.y + candidate.rect.h > areaBottomY - 2) continue;
        if (obstacles.some((obstacle) => intersects(candidate.rect, obstacle, 3))) continue;
        if (routeObstacles.some((obstacle) => (!centered || obstacle.route !== route)
          && intersects(labelProbe(candidate.rect), obstacle.rect, 0))) continue;
        if (placed.some((other) => intersects(candidate.rect, other, 1))) continue;
        chosen = candidate;
        break;
      }
      if (chosen) break;
    }
    if (!chosen) {
      const base = candidates[0] ?? { x: area.x + 8, y: area.y + 30, anchor: 'start', grow: 'down' };
      const centered = Boolean(base.chip);
      const startY = centered
        ? chipStartY(base.centerY, lineCount)
        : (base.grow === 'up' ? base.y - (lineCount - 1) * LABEL_LINE : base.y);
      // Keep the label next to its own route. If arrows block every slot, we
      // accept a small overlap with an arrow, but still avoid other labels
      // and boxes by nudging vertically/horizontally around the same anchor.
      outer: for (const dy of [0, -LABEL_LINE - 2, LABEL_LINE + 2, -2 * LABEL_LINE - 4, 2 * LABEL_LINE + 4, -3 * LABEL_LINE - 6, 3 * LABEL_LINE + 6]) {
        for (const dx of (centered ? [0] : [0, -20, 20, -40, 40])) {
          const candidate = {
            x: base.x + dx,
            y: startY + dy,
            anchor: base.anchor,
            chip: centered,
            rect: centered
              ? chipTextRect(base.x + dx, startY + dy, width, lineCount, base.anchor)
              : labelRect(base.x + dx, startY + dy, width, blockHeight, base.anchor),
          };
          if (candidate.rect.x < area.x + 2 || candidate.rect.x + candidate.rect.w > areaRight - 2) continue;
          if (candidate.rect.y < area.y + 2 || candidate.rect.y + candidate.rect.h > areaBottomY - 2) continue;
          if (obstacles.some((obstacle) => intersects(candidate.rect, obstacle, 3))) continue;
          if (placed.some((other) => intersects(candidate.rect, other, 1))) continue;
          chosen = candidate;
          break outer;
        }
      }
      if (!chosen) {
        const textRect = centered
          ? chipTextRect(base.x, startY, width, lineCount, base.anchor)
          : labelRect(base.x, startY, width, blockHeight, base.anchor);
        chosen = {
          x: base.x,
          y: startY,
          anchor: base.anchor,
          chip: centered,
          rect: textRect,
        };
      }
    }
    placed.push(chosen.rect);
    route.label = {
      lines: wrapped.lines,
      truncated: wrapped.truncated,
      x: chosen.x,
      y: chosen.y,
      anchor: chosen.anchor,
      rect: chosen.rect,
      width,
      font: LABEL_FONT,
      lineHeight: LABEL_LINE,
      chip: chosen.chip,
    };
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
    upperChannels: [...upperBySource.values()].reduce((sum, list) => sum + list.length, 0),
    lowerChannels: [...lowerBySource.values()].reduce((sum, list) => sum + list.length, 0),
    meta,
  };
}

export function portSideLabel(kind) {
  return PORT_KIND_INFO[kind]?.title ?? kind;
}

export { fitLine, textWidth, intersects };
