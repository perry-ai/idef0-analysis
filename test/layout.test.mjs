import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { layoutDiagram } from '../lib/layout.mjs';
import { prepareModel } from '../lib/model.mjs';
import { starterTemplate } from '../lib/template.mjs';

function example() {
  return prepareModel(JSON.parse(fs.readFileSync(new URL('../examples/order-fulfillment.idef0.json', import.meta.url), 'utf8'))).model;
}

function crosses(segmentStart, segmentEnd, box) {
  const x1 = Math.min(segmentStart.x, segmentEnd.x);
  const x2 = Math.max(segmentStart.x, segmentEnd.x);
  const y1 = Math.min(segmentStart.y, segmentEnd.y);
  const y2 = Math.max(segmentStart.y, segmentEnd.y);
  return x1 < box.x + box.w && x2 > box.x && y1 < box.y + box.h && y2 > box.y;
}

function segmentsOf(route) {
  return route.segments ?? [{ points: route.points, marker: true }];
}

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

test('every route is strictly orthogonal', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    for (const route of layout.routes) {
      for (const segment of segmentsOf(route)) {
        for (let index = 0; index < segment.points.length - 1; index += 1) {
          const a = segment.points[index];
          const b = segment.points[index + 1];
          const horizontal = Math.abs(a.y - b.y) < 0.01;
          const vertical = Math.abs(a.x - b.x) < 0.01;
          assert.ok(horizontal || vertical, `${page.node} ${route.flow.label} has a diagonal segment`);
        }
      }
    }
  }
});

test('no route cuts through an activity box or an information strip', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    const obstacles = layout.boxes.map((box) => ({ x: box.x, y: box.y, w: box.w, h: box.h, label: box.activity.number }));
    obstacles.push({ ...layout.topBlock, label: 'top-info' }, { ...layout.bottomBlock, label: 'bottom-info' });
    for (const route of layout.routes) {
      for (const segment of segmentsOf(route)) {
        for (let index = 0; index < segment.points.length - 1; index += 1) {
          for (const obstacle of obstacles) {
            assert.equal(
              crosses(segment.points[index], segment.points[index + 1], obstacle),
              false,
              `${page.node} ${route.flow.label} crosses ${obstacle.label}`,
            );
          }
        }
      }
    }
  }
});

test('boxes stay inside the frame and do not overlap', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    const boxes = layout.boxes;
    assert.equal(layout.topBlock.x, layout.inner.x, 'top info strip must align with the inner frame');
    assert.equal(layout.topBlock.w, layout.inner.w, 'top info strip must span the inner frame');
    assert.equal(layout.bottomBlock.x, layout.inner.x, 'bottom info strip must align with the inner frame');
    assert.equal(layout.bottomBlock.w, layout.inner.w, 'bottom info strip must span the inner frame');
    assert.equal(layout.bottomBlock.y + layout.bottomBlock.h, layout.inner.y + layout.inner.h,
      'bottom info strip must meet the inner frame bottom');
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      assert.ok(box.x >= layout.inner.x && box.x + box.w <= layout.inner.x + layout.inner.w);
      assert.ok(box.y >= layout.inner.y && box.y + box.h <= layout.inner.y + layout.inner.h);
      for (let other = index + 1; other < boxes.length; other += 1) {
        const candidate = boxes[other];
        const overlap = box.x < candidate.x + candidate.w
          && candidate.x < box.x + box.w
          && box.y < candidate.y + candidate.h
          && candidate.y < box.y + box.h;
        assert.equal(overlap, false, `${page.node} boxes overlap`);
      }
    }
  }
});

test('every flow label stays inside the inner frame', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    for (const label of layout.labels) {
      assert.ok(label, `${page.node} has an unplaced label`);
      assert.ok(label.rect.x >= layout.inner.x, `${page.node} label starts outside the frame`);
      assert.ok(label.rect.x + label.rect.w <= layout.inner.x + layout.inner.w, `${page.node} label ends outside the frame`);
      assert.ok(label.rect.y >= layout.inner.y, `${page.node} label starts above the frame`);
      assert.ok(label.rect.y + label.rect.h <= layout.inner.y + layout.inner.h, `${page.node} label ends below the frame`);
    }
  }
});

test('the diagonal sheet fits a laptop viewport at a readable scale', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  assert.equal(layout.boxes.length, 6);
  assert.ok(layout.width < 1750, `diagonal sheet width ${layout.width}`);
  // R-011 buys label/line clearance with a wider, taller sheet. Source labels
  // are assigned proportionally to target ports and use a two-row band, so the
  // 1440x900 fit is ~0.68 while 1920x1080 stays ~0.84.
  const fitScale = Math.min((1440 - 56) / layout.width, (900 - 58 - 36 - 56) / layout.height);
  assert.ok(fitScale > 0.67, `projected fit scale ${fitScale}`);
  const laptopScale = Math.min((1920 - 56) / layout.width, (1080 - 58 - 36 - 56) / layout.height);
  assert.ok(laptopScale > 0.83, `1920x1080 fit scale ${laptopScale}`);
});

test('control and mechanism rows follow their source lanes', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  for (const type of ['boundary-control', 'boundary-mechanism']) {
    const rows = layout.routes
      .filter((route) => route.bundle && route.type === type)
      .map((route) => ({
        text: route.labelText,
        order: route.rowY ?? 0,
        key: route.points[0].x,
      }))
      .sort((left, right) => left.order - right.order);
    for (let index = 1; index < rows.length; index += 1) {
      assert.ok(rows[index - 1].key <= rows[index].key,
        `${type} rows must follow their source lanes: ${rows[index - 1].text} (${rows[index - 1].key}) before ${rows[index].text} (${rows[index].key})`);
    }
  }
});

test('labels are not crossed by other routes and vertical lanes do not merge', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    const segments = [];
    for (const route of layout.routes) {
      for (const segment of segmentsOf(route)) {
        for (let index = 0; index < segment.points.length - 1; index += 1) {
          segments.push({ a: segment.points[index], b: segment.points[index + 1], route });
        }
      }
    }
    for (const route of layout.routes) {
      const label = route.label;
      if (!label) continue;
      const rect = { x: label.rect.x + 1, y: label.rect.y + 1, w: label.rect.w - 2, h: label.rect.h - 2 };
      for (const segment of segments) {
        if (segment.route === route) continue;
        const minX = Math.min(segment.a.x, segment.b.x);
        const maxX = Math.max(segment.a.x, segment.b.x);
        const minY = Math.min(segment.a.y, segment.b.y);
        const maxY = Math.max(segment.a.y, segment.b.y);
        const hit = maxX >= rect.x && minX <= rect.x + rect.w && maxY >= rect.y && minY <= rect.y + rect.h;
        assert.equal(hit, false, `${page.node} label "${label.lines.join(' ')}" is crossed by ${segment.route.id}`);
      }
    }
    const verticals = segments
      .filter((segment) => Math.abs(segment.a.x - segment.b.x) < 0.01 && Math.abs(segment.a.y - segment.b.y) > 6)
      .map((segment) => ({
        x: segment.a.x,
        y1: Math.min(segment.a.y, segment.b.y),
        y2: Math.max(segment.a.y, segment.b.y),
        route: segment.route,
      }));
    for (let left = 0; left < verticals.length; left += 1) {
      for (let right = left + 1; right < verticals.length; right += 1) {
        const a = verticals[left];
        const b = verticals[right];
        if (a.route === b.route) continue;
        const overlap = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        if (overlap > 4) {
          assert.ok(Math.abs(a.x - b.x) >= 8,
            `${page.node} vertical lanes ${a.route.id}/${b.route.id} merge at x=${Math.round(a.x)}`);
        }
      }
    }
  }
});

test('reused output labels gain source and target hints', () => {
  const model = starterTemplate();
  const decomposition = model.context.decomposition;
  model.context.controls.push({ id: 'result_ctl', label: '服务结果' });
  decomposition.activities[1].controls.push({ id: 'result_ctl', label: '服务结果' });
  decomposition.flows.push({ from: '.result_ctl', to: 'process.result_ctl' });
  const prepared = prepareModel(model);
  assert.equal(prepared.ok, true, JSON.stringify(prepared.diagnostics, null, 2));
  const layout = layoutDiagram(prepared.model.pages.find((page) => page.node === 'A0'), prepared.model.meta);
  const control = layout.routes.find((route) => route.route === 'boundary-control' && route.labelText.includes('服务结果'));
  const output = layout.routes.find((route) => route.route === 'boundary-output' && route.labelText.includes('服务结果'));
  assert.ok(control, 'annotated control route');
  assert.ok(output, 'annotated output route');
  assert.ok(control.labelText.includes('（来自 A2/A3）'), control.labelText);
  assert.ok(output.labelText.includes('（→ A2）'), output.labelText);
});

test('channel labels carry no target-arrow hints', () => {
  const model = example();
  const layout = layoutDiagram(model.pages.find((page) => page.node === 'A0'), model.meta);
  const channelRoutes = layout.routes.filter((route) => route.route === 'boundary-control' || route.route === 'boundary-mechanism');
  assert.ok(channelRoutes.length > 0);
  for (const route of channelRoutes) {
    assert.equal(route.label?.targetHint ?? null, null, `${route.labelText} should have no target hint`);
  }
});

test('control and mechanism trunk sources are spread across the band', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  for (const type of ['boundary-control', 'boundary-mechanism']) {
    const rows = layout.routes
      .filter((route) => route.route === type && route.points?.length)
      .map((route) => ({
        row: route.rowY ?? route.label?.rect.y ?? 0,
        x: route.points[0].x,
        text: route.labelText,
      }))
      .sort((left, right) => left.row - right.row);
    assert.ok(rows.length >= 2, `${type} needs at least two rows`);
    const xs = rows.map((row) => row.x);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 180,
      `${type} sources should be spread, got ${xs.map((x) => Math.round(x)).join(', ')}`);
    for (let index = 1; index < rows.length; index += 1) {
      assert.ok(rows[index].x - rows[index - 1].x >= 17,
        `${type} source lanes should stay separated and ordered: ${rows[index - 1].text} / ${rows[index].text}`);
    }
  }
});

test('channel labels sit at their source and local labels stay near the source', () => {
  const model = example();
  for (const page of model.pages) {
    if (page.kind === 'context') continue;
    const layout = layoutDiagram(page, model.meta);
    for (const route of layout.routes) {
      const label = route.label;
      if (!label) continue;
      if (route.route === 'boundary-control' || route.route === 'boundary-mechanism') {
        const trunk = route.points[0];
        const center = { x: label.rect.x + label.rect.w / 2, y: label.rect.y + label.rect.h / 2 };
        assert.ok(Math.abs(center.x - trunk.x) <= 160,
          `${page.node} ${route.labelText} label drifted from its source (${Math.round(Math.abs(center.x - trunk.x))}px)`);
      }
      if (route.route === 'forward-local') {
        const source = route.points[0];
        const center = { x: label.rect.x + label.rect.w / 2, y: label.rect.y + label.rect.h / 2 };
        assert.ok(Math.abs(center.y - source.y) <= 42,
          `${page.node} ${route.flow.label} local label is too far from its source (${Math.round(Math.abs(center.y - source.y))}px)`);
      }
      if (route.bundle && route.type === 'internal-fanout' && route.fork) {
        const center = { x: label.rect.x + label.rect.w / 2, y: label.rect.y + label.rect.h / 2 };
        const distance = Math.hypot(center.x - route.fork.x, center.y - route.fork.y);
        assert.ok(distance <= 60,
          `${page.node} ${route.labelText} branch label should sit at the fork (${Math.round(distance)}px away)`);
      }
      if (route.route === 'boundary-input') {
        const source = route.points[0];
        const center = { x: label.rect.x + label.rect.w / 2, y: label.rect.y + label.rect.h / 2 };
        assert.ok(label.rect.x <= layout.area.x + 24, `${page.node} boundary input label should start at the frame root`);
        assert.ok(Math.abs(center.y - source.y) <= 44,
          `${page.node} ${route.flow.label} boundary input label is too far from its source (${Math.round(Math.abs(center.y - source.y))}px)`);
      }
    }
  }
});

test('channel buses reach their trunk source', () => {
  const model = example();
  const layout = layoutDiagram(model.pages.find((page) => page.node === 'A0'), model.meta);
  for (const route of layout.routes) {
    if (!route.bundle) continue;
    if (route.route !== 'boundary-control' && route.route !== 'boundary-mechanism') continue;
    const trunk = route.points[1];
    const connected = (route.segments ?? []).some((segment) => {
      if (segment.role !== 'bus') return false;
      const xs = segment.points.map((point) => point.x);
      return Math.abs(segment.points[0].y - trunk.y) < 0.1
        && Math.min(...xs) - 0.5 <= trunk.x
        && trunk.x <= Math.max(...xs) + 0.5;
    });
    assert.ok(connected, `${route.labelText} bus does not reach trunk x=${Math.round(trunk.x)}`);
    const primary = (route.branches ?? []).find(
      (branch) => Math.abs(branch.points[0].x - trunk.x) < 0.5,
    );
    assert.ok(primary, `${route.labelText} has no branch continuing from the source`);
    const end = primary.points[primary.points.length - 1];
    assert.ok(Math.abs(end.x - trunk.x) < 0.5,
      `${route.labelText} source does not continue straight into its first activity`);
  }
});

test('bus segment direction matches source-to-target motion', () => {
  const model = example();
  for (const page of model.pages) {
    if (page.kind === 'context') continue;
    const layout = layoutDiagram(page, model.meta);
    for (const route of layout.routes) {
      if (!route.bundle) continue;
      const busSegments = (route.segments ?? []).filter((segment) => segment.role === 'bus');
      if (!busSegments.length) continue;
      if (route.route === 'boundary-control' || route.route === 'boundary-mechanism') {
        const fixedY = route.points[1].y;
        const trunkX = route.points[1].x;
        for (const segment of busSegments) {
          const start = segment.points[0];
          const end = segment.points[1];
          assert.ok(Math.abs(start.y - fixedY) < 0.1 && Math.abs(end.y - fixedY) < 0.1);
          assert.ok(Math.abs(end.x - trunkX) >= Math.abs(start.x - trunkX) - 0.1,
            `${page.node} ${route.labelText} bus runs back toward the trunk`);
        }
      } else if (route.route === 'boundary-input') {
        const trunkY = route.points[0].y;
        for (const segment of busSegments) {
          const start = segment.points[0];
          const end = segment.points[1];
          assert.ok(Math.abs(end.y - trunkY) >= Math.abs(start.y - trunkY) - 0.1,
            `${page.node} ${route.labelText} input bus runs back toward the frame`);
        }
      } else if (route.route === 'boundary-output') {
        const trunkY = route.points[0].y;
        for (const segment of busSegments) {
          const start = segment.points[0];
          const end = segment.points[1];
          assert.ok(Math.abs(end.y - trunkY) <= Math.abs(start.y - trunkY) + 0.1,
            `${page.node} ${route.labelText} join bus runs away from the frame`);
        }
      } else if (route.type === 'internal-fanout' && route.fork) {
        for (const segment of busSegments) {
          const start = segment.points[0];
          const end = segment.points[1];
          assert.ok(Math.abs(end.x - route.fork.x) >= Math.abs(start.x - route.fork.x) - 0.1,
            `${page.node} ${route.labelText} internal bus runs back toward the fork`);
        }
      }
    }
  }
});

test('channel sources use proportional target ports', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  for (const type of ['boundary-control', 'boundary-mechanism']) {
    const routes = layout.routes
      .filter((route) => route.route === type)
      .sort((left, right) => left.points[0].x - right.points[0].x);
    assert.ok(routes.length > 1);
    const candidateXs = (route) => (route.branches ?? []).map((branch) => branch.points[branch.points.length - 1].x);
    assert.equal(routes[0].points[0].x, Math.min(...candidateXs(routes[0])), `${type} leftmost source should use its leftmost port`);
    assert.equal(routes[routes.length - 1].points[0].x, Math.max(...candidateXs(routes[routes.length - 1])), `${type} rightmost source should use its rightmost port`);
    for (const route of routes) {
      const xs = candidateXs(route);
      assert.ok(xs.some((x) => Math.abs(x - route.points[0].x) < 0.5),
        `${type} ${route.labelText} source must sit on one of its target ports`);
    }
  }
});

test('activity edge order follows the incoming source order', () => {
  const model = example();
  for (const page of model.pages) {
    if (page.kind === 'context') continue;
    const layout = layoutDiagram(page, model.meta);
    for (const activity of page.activities) {
      const incoming = [];
      for (const route of layout.routes) {
        for (const branch of route.branches ?? []) {
          if (branch.flow.to.activity.id !== activity.id) continue;
          const kind = branch.flow.to.port.kind;
          if (kind !== 'control' && kind !== 'mechanism') continue;
          incoming.push({
            kind,
            portX: branch.points[branch.points.length - 1].x,
            sourceX: route.points[0].x,
          });
        }
      }
      for (const kind of ['control', 'mechanism']) {
        const ports = incoming.filter((item) => item.kind === kind)
          .sort((left, right) => left.portX - right.portX);
        for (let index = 1; index < ports.length; index += 1) {
          assert.ok(ports[index - 1].sourceX <= ports[index].sourceX + 0.5,
            `${page.node} ${activity.number} ${kind} ports must follow source order (${ports[index - 1].sourceX} before ${ports[index].sourceX})`);
        }
      }
    }
  }
});

test('channel labels do not overlap each other', () => {
  const model = example();
  for (const page of model.pages) {
    if (page.kind === 'context') continue;
    const layout = layoutDiagram(page, model.meta);
    const channelLabels = layout.routes
      .filter((route) => route.route === 'boundary-control' || route.route === 'boundary-mechanism')
      .map((route) => route.label?.rect)
      .filter(Boolean);
    for (let left = 0; left < channelLabels.length; left += 1) {
      for (let right = left + 1; right < channelLabels.length; right += 1) {
        const a = channelLabels[left];
        const b = channelLabels[right];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.ok(!overlap, `${page.node} channel labels overlap at ${a.x},${a.y} / ${b.x},${b.y}`);
      }
    }
  }
});

test('the lower information strip clears the lowest channel row', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    const lowest = Math.max(
      ...[...layout.routes.flatMap((route) => route.segments ?? [{ points: route.points }])
        .flatMap((segment) => segment.points)]
        .map((point) => point.y),
      ...layout.labels.filter(Boolean).map((label) => label.rect.y + label.rect.h),
    );
    assert.ok(layout.bottomBlock.y - lowest >= 10,
      `${page.node} bottom strip gap ${Math.round(layout.bottomBlock.y - lowest)}`);
  }
});

test('layout is deterministic', () => {
  const model = example();
  const page = model.pages[1];
  assert.deepEqual(layoutDiagram(page, model.meta), layoutDiagram(page, model.meta));
});

test('a small three-box sheet uses the diagonal grid', () => {
  const model = prepareModel(starterTemplate()).model;
  const page = model.pages[1];
  const layout = layoutDiagram(page, model.meta);
  assert.equal(layout.boxes[0].w, 164);
  for (let index = 1; index < layout.boxes.length; index += 1) {
    assert.ok(layout.boxes[index].x > layout.boxes[index - 1].x, 'boxes cascade right');
    assert.ok(layout.boxes[index].y > layout.boxes[index - 1].y, 'boxes cascade down');
  }
});

test('every flow label avoids activity boxes and information strips', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    const obstacles = [
      ...layout.boxes,
      layout.topBlock,
      layout.bottomBlock,
    ].map((box) => ({ x: box.x, y: box.y, w: box.w, h: box.h }));
    for (const label of layout.labels) {
      for (const obstacle of obstacles) {
        assert.equal(
          crosses(
            { x: label.rect.x, y: label.rect.y },
            { x: label.rect.x + label.rect.w, y: label.rect.y + label.rect.h },
            obstacle,
          ),
          false,
          `${page.node} label "${label.lines.join(' ')}" overlaps a box`,
        );
      }
    }
  }
});

test('forward flows run left-to-right and feedback runs right-to-left', () => {
  const model = example();
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    for (const route of layout.routes) {
      if (route.route === 'forward' || route.route === 'forward-local') {
        const start = route.points[0];
        const next = route.points[1];
        assert.ok(next && next.x > start.x && Math.abs(next.y - start.y) < 0.01,
          `${page.node} ${route.flow.label} forward flow must leave to the upper-right, not dive left/down`);
        const horizontals = route.points.slice(0, -1).map((point, index) => ({ point, next: route.points[index + 1] }));
        for (const { point, next } of horizontals) {
          if (Math.abs(point.y - next.y) < 0.01 && Math.abs(point.x - next.x) > 8) {
            assert.ok(next.x > point.x, `${page.node} ${route.flow.label} forward flow runs left-to-right`);
          }
        }
      }
      if (route.route === 'forward-local' && route.label) {
        const center = { x: route.label.rect.x + route.label.rect.w / 2, y: route.label.rect.y + route.label.rect.h / 2 };
        let nearest = Infinity;
        for (const segment of segmentsOf(route)) {
          for (let index = 0; index < segment.points.length - 1; index += 1) {
            nearest = Math.min(nearest, distanceToSegment(center, segment.points[index], segment.points[index + 1]));
          }
        }
        assert.ok(nearest <= 50, `${page.node} ${route.flow.label} local label is detached from its flow (${Math.round(nearest)}px)`);
      }
      if (route.route === 'feedback') {
        const segments = [];
        for (let index = 0; index < route.points.length - 1; index += 1) {
          const a = route.points[index];
          const b = route.points[index + 1];
          if (Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x - b.x) > 8) segments.push({ a, b });
        }
        const longest = segments.sort((left, right) => Math.abs(right.a.x - right.b.x) - Math.abs(left.a.x - left.b.x))[0];
        assert.ok(longest, `${page.node} ${route.flow.label} feedback has a horizontal run`);
        assert.ok(longest.b.x < longest.a.x, `${page.node} ${route.flow.label} feedback runs right-to-left`);
      }
      if (route.bundle && route.type === 'internal-fanout') {
        const horizontal = [];
        for (const segment of segmentsOf(route)) {
          for (let index = 0; index < segment.points.length - 1; index += 1) {
            const a = segment.points[index];
            const b = segment.points[index + 1];
            if (Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x - b.x) > 20) horizontal.push({ a, b });
          }
        }
        const longest = horizontal.sort((left, right) => Math.abs(right.a.x - right.b.x) - Math.abs(left.a.x - left.b.x))[0];
        assert.ok(longest, `${page.node} ${route.labelText} bundle has a bus`);
        if (route.direction === 'upper') {
          assert.ok(longest.b.x > longest.a.x, `${page.node} ${route.labelText} upper bus runs left-to-right`);
        } else {
          assert.ok(longest.b.x < longest.a.x, `${page.node} ${route.labelText} feedback bus runs right-to-left`);
        }
      }
      if (page.node === 'A0') {
        const shortage = layout.routes.find((entry) => entry.flow.label === '缺货清单');
        const allocation = layout.routes.find((entry) => entry.flow.label === '分配结果');
        assert.ok(shortage && allocation);
        assert.ok(shortage.points[0].y < allocation.points[0].y,
          'upward channel output must use the upper slot; downward local output the lower slot');
      }
    }
  }
});

test('shared boundary ports become one trunk with branches', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  const controls = layout.routes.filter((route) => route.bundle && route.type === 'boundary-control');
  const compliance = controls.find((route) => route.flow.from.port.id === 'compliance');
  assert.ok(compliance, 'compliance should be one bundled control');
  assert.equal(compliance.toIds.length, 4);
  assert.ok(compliance.segments.length >= 3, 'one trunk + bus + branches');
  assert.equal(layout.routes.filter((route) => !route.bundle && route.route === 'boundary-control'
    && route.flow.from.port.id === 'compliance').length, 0, 'no separate compliance lines remain');

  const mech = layout.routes.find((route) => route.bundle && route.type === 'boundary-mechanism'
    && route.flow.from.port.id === 'oms');
  assert.ok(mech);
  assert.equal(mech.toIds.length, 3);

  const a2 = layoutDiagram(model.pages.find((entry) => entry.node === 'A2'), model.meta);
  const inputBundle = a2.routes.find((route) => route.bundle && route.type === 'boundary-input');
  assert.ok(inputBundle);
  assert.equal(inputBundle.toIds.length, 2);
});

test('boundary output joins share one arrow to the frame', () => {
  const model = prepareModel(starterTemplate()).model;
  const page = model.pages.find((entry) => entry.node === 'A1');
  const layout = layoutDiagram(page, model.meta);
  const joined = layout.routes.find((route) => route.bundle && route.type === 'boundary-output');
  assert.ok(joined);
  assert.equal(joined.fromIds.length, 2);
  const markerSegments = joined.segments.filter((segment) => segment.marker);
  assert.equal(markerSegments.length, 1, 'exactly one arrow reaches the boundary');
});

test('small internal fan-outs share one fork/trunk', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  const adjust = layout.routes.filter((route) => route.bundle
    && route.type === 'internal-fanout'
    && route.labelText === '调整指令');
  assert.equal(adjust.length, 1);
  assert.deepEqual([...adjust[0].toIds].sort(), ['allocate', 'pick']);
  assert.ok(adjust[0].segments.some((segment) => segment.role === 'bus'));
  assert.equal(layout.routes.filter((route) => !route.bundle && route.flow.label === '调整指令').length, 0);

  const template = prepareModel(starterTemplate()).model;
  const a1 = layoutDiagram(template.pages.find((entry) => entry.node === 'A1'), template.meta);
  const registered = a1.routes.find((route) => route.type === 'internal-fanout');
  assert.ok(registered);
  assert.equal(registered.toIds.length, 2);
});

test('4+ internal targets share a trunk and bus', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../examples/order-fulfillment.idef0.json', import.meta.url), 'utf8'));
  raw.context.decomposition.flows.push(
    { from: 'receive.valid_order', to: 'pick.adjust' },
    { from: 'receive.valid_order', to: 'ship.parcel' },
    { from: 'receive.valid_order', to: 'settle.waybill' },
    { from: 'receive.valid_order', to: 'exception.shortage' },
  );
  const model = prepareModel(raw).model;
  const layout = layoutDiagram(model.pages.find((entry) => entry.node === 'A0'), model.meta);
  const bundle = layout.routes.find((route) => route.bundle
    && route.type === 'internal-fanout'
    && route.fromIds?.includes('receive'));
  assert.ok(bundle, '4+ targets should share one internal trunk');
  assert.ok(bundle.toIds.length >= 4);
  assert.ok(bundle.segments.some((segment) => segment.role === 'bus'));
});

test('multiple flows into one input keep separate vertical lanes', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../examples/order-fulfillment.idef0.json', import.meta.url), 'utf8'));
  raw.context.decomposition.flows.push(
    { from: 'allocate.shortage', to: 'settle.waybill' },
    { from: 'pick.parcel', to: 'settle.waybill' },
  );
  const model = prepareModel(raw).model;
  const layout = layoutDiagram(model.pages.find((entry) => entry.node === 'A0'), model.meta);
  const settleBox = layout.boxes.find((box) => box.activity.id === 'settle');
  const previousBox = layout.boxes.find((box) => box.index === settleBox.index - 1);
  const gapLeft = previousBox.x + previousBox.w;
  const gapRight = settleBox.x;
  const arms = [];
  for (const route of layout.routes) {
    if (route.bundle) {
      for (const branch of route.branches ?? []) {
        if (branch.flow.to.activity.id !== 'settle' || branch.flow.to.port.kind !== 'input') continue;
        const sourceBox = layout.boxes.find((box) => box.activity.id === route.flow.from.activity.id);
        arms.push({
          route,
          points: branch.points,
          sourceX: sourceBox.x + sourceBox.w,
          portY: branch.points[branch.points.length - 1].y,
        });
      }
    } else if (route.flow?.to?.activity?.id === 'settle' && route.flow.to.port.kind === 'input') {
      const sourceBox = layout.boxes.find((box) => box.activity.id === route.flow.from.activity.id);
      arms.push({
        route,
        points: route.points,
        sourceX: sourceBox.x + sourceBox.w,
        portY: route.points[route.points.length - 1].y,
      });
    }
  }
  const approaches = arms.map((arm) => {
    const verticals = [];
    for (let index = 0; index < arm.points.length - 1; index += 1) {
      const a = arm.points[index];
      const b = arm.points[index + 1];
      if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) > 6) verticals.push(a.x);
    }
    return verticals[verticals.length - 1];
  });
  assert.equal(approaches.length, 3);
  const sorted = [...approaches].sort((left, right) => left - right);
  const fractions = [1 / 4, 2 / 4, 3 / 4];
  sorted.forEach((x, index) => {
    const expected = gapLeft + fractions[index] * (gapRight - gapLeft);
    assert.ok(Math.abs(x - expected) <= 2,
      `input lane ${index + 1} should sit at ${Math.round(expected)}px, got ${Math.round(x)}px`);
  });
  const arrivals = [...arms].sort((left, right) => left.sourceX - right.sourceX);
  for (let index = 1; index < arrivals.length; index += 1) {
    assert.ok(arrivals[index - 1].portY <= arrivals[index].portY + 0.5,
      'the nearest source should enter the lowest input port');
  }
  for (let left = 0; left < arms.length; left += 1) {
    for (let right = left + 1; right < arms.length; right += 1) {
      const a = arms[left];
      const b = arms[right];
      for (let ai = 0; ai < a.points.length - 1; ai += 1) {
        for (let bi = 0; bi < b.points.length - 1; bi += 1) {
          const ah = a.points[ai];
          const ah2 = a.points[ai + 1];
          const bv = b.points[bi];
          const bv2 = b.points[bi + 1];
          if (Math.abs(ah.y - ah2.y) > 0.01 || Math.abs(bv.x - bv2.x) > 0.01) continue;
          const x = bv.x;
          const y = ah.y;
          const insideA = x > Math.min(ah.x, ah2.x) + 1 && x < Math.max(ah.x, ah2.x) - 1;
          const insideB = y > Math.min(bv.y, bv2.y) + 1 && y < Math.max(bv.y, bv2.y) - 1;
          assert.ok(!(insideA && insideB), `${a.route.id}/${b.route.id} elbows cross`);
        }
      }
    }
  }
  const verticals = [];
  for (const route of layout.routes) {
    for (const segment of segmentsOf(route)) {
      for (let index = 0; index < segment.points.length - 1; index += 1) {
        const a = segment.points[index];
        const b = segment.points[index + 1];
        if (Math.abs(a.x - b.x) > 0.01 || Math.abs(a.y - b.y) <= 6) continue;
        verticals.push({
          x: a.x,
          y1: Math.min(a.y, b.y),
          y2: Math.max(a.y, b.y),
          route,
        });
      }
    }
  }
  for (let left = 0; left < verticals.length; left += 1) {
    for (let right = left + 1; right < verticals.length; right += 1) {
      const a = verticals[left];
      const b = verticals[right];
      if (a.route === b.route) continue;
      if (Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) <= 4) continue;
      assert.ok(Math.abs(a.x - b.x) >= 8,
        `${a.route.id}/${b.route.id} vertical lanes merge at x=${Math.round(a.x)}`);
    }
  }
});

test('one internal label per source output port, boundary label retained', () => {
  const model = example();
  for (const page of model.pages) {
    if (page.kind === 'context') continue;
    const layout = layoutDiagram(page, model.meta);
    const groups = new Map();
    for (const route of layout.routes) {
      if (!route.flow?.from?.activity || route.flow.from.boundary) continue;
      if (!['boundary-output', 'forward', 'forward-local', 'feedback'].includes(route.route)) continue;
      const key = `${route.flow.from.activity.id}:${route.flow.from.port.id}`;
      const list = groups.get(key) ?? [];
      list.push(route);
      groups.set(key, list);
    }
    for (const group of groups.values()) {
      const internalLabels = group.filter((route) => route.route !== 'boundary-output' && route.label);
      assert.ok(internalLabels.length <= 1,
        `${page.node} output ${group[0].flow.from.port.label} carries ${internalLabels.length} internal labels`);
      const boundary = group.find((route) => route.route === 'boundary-output');
      if (boundary) assert.ok(boundary.label, `${page.node} boundary label must be retained for ${boundary.labelText}`);
    }
  }
});

test('A-0 control/mechanism labels are centered chips with width-based wrapping', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A-0');
  const layout = layoutDiagram(page, model.meta);
  for (const routeType of ['boundary-control', 'boundary-mechanism']) {
    const group = layout.routes.filter((route) => route.route === routeType);
    const labels = group.filter((route) => route.label);
    assert.ok(labels.length > 0);
    const xs = group.map((route) => route.points[0].x).sort((left, right) => left - right);
    const gaps = xs.slice(1).map((x, index) => x - xs[index]);
    const maxWidth = Math.min(...gaps) - 8;
    const centers = labels.map((route) => route.label.rect.y + route.label.rect.h / 2);
    for (let index = 1; index < centers.length; index += 1) {
      assert.ok(Math.abs(centers[index] - centers[0]) < 1, `${routeType} labels must share one vertical center`);
    }
    for (const route of labels) {
      assert.equal(route.label.chip, true);
      assert.equal(route.label.x, route.points[0].x);
      assert.ok(route.label.rect.w <= maxWidth + 1,
        `${route.labelText} is ${Math.round(route.label.rect.w)}px wide; gap limit is ${Math.round(maxWidth)}px`);
    }
  }
});

test('the starter template obeys the same routing and label invariants', () => {
  const model = prepareModel(starterTemplate()).model;
  for (const page of model.pages) {
    const layout = layoutDiagram(page, model.meta);
    const obstacles = layout.boxes.map((box) => ({ x: box.x, y: box.y, w: box.w, h: box.h, label: box.activity.number }));
    obstacles.push({ ...layout.topBlock, label: 'top-info' }, { ...layout.bottomBlock, label: 'bottom-info' });
    for (const route of layout.routes) {
      for (const segment of segmentsOf(route)) {
        for (let index = 0; index < segment.points.length - 1; index += 1) {
          const a = segment.points[index];
          const b = segment.points[index + 1];
          assert.ok(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01, `${page.node} diagonal segment`);
          for (const obstacle of obstacles) {
            assert.equal(crosses(a, b, obstacle), false, `${page.node} ${route.flow.label} crosses ${obstacle.label}`);
          }
        }
      }
    }
  }
});
