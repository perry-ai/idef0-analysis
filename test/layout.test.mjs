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
  // R-011 buys label/line clearance with a wider, taller sheet. The pre-R-011
  // layout fitted 1440x900 at 0.80 but crossed control labels with other
  // trunks; the lane-and-row router lands at ~0.71 and stays readable at
  // 1920x1080, which is the supported default.
  const fitScale = Math.min((1440 - 56) / layout.width, (900 - 58 - 36 - 56) / layout.height);
  assert.ok(fitScale > 0.70, `projected fit scale ${fitScale}`);
  const laptopScale = Math.min((1920 - 56) / layout.width, (1080 - 58 - 36 - 56) / layout.height);
  assert.ok(laptopScale > 0.85, `1920x1080 fit scale ${laptopScale}`);
});

test('control and mechanism rows follow the target activity x', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  const boxById = new Map(layout.boxes.map((box) => [box.activity.id, box]));
  for (const type of ['boundary-control', 'boundary-mechanism']) {
    const rows = layout.routes
      .filter((route) => route.bundle && route.type === type)
      .map((route) => {
        const targets = route.toIds.map((id) => boxById.get(id).x);
        return {
          text: route.labelText,
          order: route.rowY ?? route.label?.rect.y ?? 0,
          key: targets.reduce((sum, value) => sum + value, 0) / targets.length,
        };
      })
      .sort((left, right) => left.order - right.order);
    for (let index = 1; index < rows.length; index += 1) {
      assert.ok(rows[index - 1].key <= rows[index].key,
        `${type} rows must be ordered by target x: ${rows[index - 1].text} (${rows[index - 1].key}) before ${rows[index].text} (${rows[index].key})`);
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

test('target hints can be turned off', () => {
  const input = JSON.parse(fs.readFileSync(new URL('../examples/order-fulfillment.idef0.json', import.meta.url), 'utf8'));
  input.meta.target_hints = false;
  const prepared = prepareModel(input);
  const layout = layoutDiagram(prepared.model.pages.find((page) => page.node === 'A0'), prepared.model.meta);
  const channelRoutes = layout.routes.filter((route) => route.route === 'boundary-control' || route.route === 'boundary-mechanism');
  assert.ok(channelRoutes.length > 0);
  for (const route of channelRoutes) {
    assert.equal(route.label?.targetHint ?? null, null, `${route.labelText} should have no hint`);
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
        assert.ok(label.rect.x >= trunk.x, `${page.node} ${route.labelText} label starts before its trunk`);
        assert.ok(label.rect.x - trunk.x <= 18, `${page.node} ${route.labelText} label drifted from its trunk (${Math.round(label.rect.x - trunk.x)}px)`);
      }
      if (route.route === 'forward-local') {
        const source = route.points[0];
        const center = { x: label.rect.x + label.rect.w / 2, y: label.rect.y + label.rect.h / 2 };
        assert.ok(Math.abs(center.y - source.y) <= 42,
          `${page.node} ${route.flow.label} local label is too far from its source (${Math.round(Math.abs(center.y - source.y))}px)`);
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

test('shared internal output becomes one trunk with branches', () => {
  const model = example();
  const page = model.pages.find((entry) => entry.node === 'A0');
  const layout = layoutDiagram(page, model.meta);
  const adjust = layout.routes.find((route) => route.bundle && route.type === 'internal-fanout'
    && route.labelText === '调整指令');
  assert.ok(adjust, 'adjust output should be one internal bundle');
  assert.deepEqual([...adjust.toIds].sort(), ['allocate', 'pick']);
  assert.ok(adjust.segments.length >= 4, 'trunk + bus + two branches');
  assert.equal(layout.routes.filter((route) => !route.bundle && route.flow.label === '调整指令').length, 0);

  const template = prepareModel(starterTemplate()).model;
  const a1 = layoutDiagram(template.pages.find((entry) => entry.node === 'A1'), template.meta);
  const registered = a1.routes.find((route) => route.bundle && route.type === 'internal-fanout');
  assert.ok(registered);
  assert.equal(registered.toIds.length, 2);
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
