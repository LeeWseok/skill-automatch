'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { total } = require('./cart');

test('sums every line', () => {
  assert.strictEqual(total([{ price: 500, qty: 2 }, { price: 250, qty: 1 }]), 1250);
});

test('applies a percentage discount', () => {
  assert.strictEqual(total([{ price: 1000, qty: 1 }], 10), 900);
});

test('empty cart is zero', () => {
  assert.strictEqual(total([]), 0);
});
