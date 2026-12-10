import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { templateText } from '../lib/template.mjs';

test('templates/template.idef0.json matches the generator', () => {
  const file = fs.readFileSync(new URL('../templates/template.idef0.json', import.meta.url), 'utf8');
  assert.equal(file, templateText(), 'run node -e "import(\'./lib/template.mjs\').then(m => …)" to regenerate');
});
