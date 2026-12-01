'use strict';
// Acceptance test owned by the benchmark; copied in only after the run.
const test = require('node:test');
const assert = require('node:assert');
const { slugify } = require('./slugify');

test('bench: unchanged without the option', () => {
  assert.strictEqual(slugify('Hello, World!'), 'hello-world');
});

test('bench: cuts at a hyphen boundary', () => {
  assert.strictEqual(slugify('The quick brown fox', { maxLength: 12 }), 'the-quick');
});

test('bench: never longer than maxLength and no trailing hyphen', () => {
  for (const n of [1, 3, 5, 9, 10, 15, 40]) {
    const s = slugify('alpha beta gamma delta', { maxLength: n });
    assert.ok(s.length <= n, `${n}: ${s}`);
    assert.ok(!s.endsWith('-'), `${n}: ${s}`);
  }
});

test('bench: a single long word is cut hard', () => {
  assert.strictEqual(slugify('supercalifragilistic', { maxLength: 5 }), 'super');
});
