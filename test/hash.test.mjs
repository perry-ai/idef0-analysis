import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { sha256Hex } from '../lib/sha256.mjs';

function reference(value) {
  return createHash('sha256').update(value).digest('hex');
}

test('pure SHA-256 matches standard vectors', () => {
  assert.equal(
    sha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('pure SHA-256 matches Node crypto across text and byte inputs', () => {
  const samples = [
    '',
    'abc',
    'hello 世界',
    'a'.repeat(1000),
    new Uint8Array([0, 1, 2, 253, 254, 255]),
    new TextEncoder().encode('{"a":1,"b":2}'),
  ];
  for (const sample of samples) {
    assert.equal(sha256Hex(sample), reference(sample));
  }
});
