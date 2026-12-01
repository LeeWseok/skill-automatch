'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { classify, stripPasted } = require('../scripts/lib/classify');
const labeled = require('./fixtures/labeled-prompts.json');

test('labeled prompts reach at least 90% accuracy', () => {
  const misses = labeled.filter(([p, want]) => classify(p).category !== want);
  const acc = 1 - misses.length / labeled.length;
  assert.ok(acc >= 0.9, `accuracy ${acc.toFixed(2)}; misses: ${JSON.stringify(misses.map(([p, w]) => [p, w, classify(p).category]))}`);
});

test('every "general" sample is not confident', () => {
  for (const [p, want] of labeled) if (want === 'general') assert.strictEqual(classify(p).confident, false, p);
});

test('empty and non-string input fall back to general', () => {
  for (const v of ['', undefined, null, 42]) assert.strictEqual(classify(v).category, 'general');
});

test('a tie between categories is general', () => {
  // data (데이터, 분석) vs writing (보고서, 써줘) score the same
  const r = classify('데이터 분석 보고서 써줘');
  assert.strictEqual(r.category, 'general');
});

test('pasted blocks are ignored', () => {
  const pasted = '<pasted_content id="1">Traceback (most recent call last) ```code```</pasted_content>';
  assert.strictEqual(stripPasted(pasted).trim(), '');
  assert.strictEqual(classify(`${pasted} 이 글 교정해줘`).category, 'writing');
});

test('Korean keywords match with particles attached', () => {
  assert.strictEqual(classify('함수를 리팩토링해서 버그를 고쳐줘').category, 'coding');
});

test('CRLF and very long input are handled', () => {
  assert.strictEqual(classify('fix the bug\r\nin app.ts\r\n' + 'x'.repeat(100000)).category, 'coding');
});
