'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { slugify } = require('./slugify');

test('basic slug', () => {
  assert.strictEqual(slugify('Hello, World!'), 'hello-world');
});

test('strips accents', () => {
  assert.strictEqual(slugify('Crème Brûlée'), 'creme-brulee');
});
