import test from 'node:test';
import assert from 'node:assert/strict';

import { buildStandaloneEditor } from '../editor/standalone-builder.mjs';

test('standalone editor is one deterministic HTML with no external assets', () => {
  const first = buildStandaloneEditor();
  const second = buildStandaloneEditor();
  assert.equal(first.html, second.html);
  assert.match(first.html, /data-idef0-editor="standalone"/u);
  assert.match(first.html, /IDEF0_EDITOR_BRIDGE/u);
  assert.match(first.html, /<style>/u);
  assert.doesNotMatch(first.html, /<link[^>]+rel="stylesheet"/iu);
  assert.doesNotMatch(first.html, /<script[^>]+src=/iu);
  assert.doesNotMatch(first.html, /<script[^>]+type="module"/iu);
  assert.ok(first.modules.includes('editor/standalone.mjs'));
  assert.ok(first.modules.includes('lib/layout.mjs'));
  assert.ok(first.modules.includes('lib/model.mjs'));
});
