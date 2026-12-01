'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { detectIntents } = require('../scripts/lib/intents');

const cases = [
  ['Summarize this video https://www.youtube.com/watch?v=abc123', ['video-summary']],
  ['https://youtu.be/abc123 핵심만 정리해줘', ['video-summary']],
  ['유튜브 영상 요약해줘', ['video-summary']],
  ['Make a 5-slide deck about coffee and save it as coffee.pptx', ['slides']],
  ['다음 주 발표자료 만들어줘', ['slides']],
  ['PPT 디자인 좀 AI 티 안 나게', ['slides']],
  ['Fill in this PDF form', ['documents']],
  ['보고서를 워드 파일로 만들어줘', ['documents']],
  ['엑셀로 정리해줘', ['spreadsheet']],
  ['Build a landing page for my coffee shop', ['web-design']],
  ['우리 가게 홈페이지 만들어줘', ['web-design']],
  ['fix the bug in app.js', []],
  ['what is the capital of France', []],
  ['I love watching youtube', []],
];

for (const [prompt, want] of cases) {
  test(`intents: ${prompt}`, () => assert.deepStrictEqual(detectIntents(prompt), want));
}

test('pasted blocks do not trigger intents', () => {
  assert.deepStrictEqual(detectIntents('<pasted_content id="1">see slides.pptx</pasted_content> thanks'), []);
});
