'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./helpers');
const { recentContext } = require('../scripts/lib/transcript');

test('recent user messages and the auto title come from the transcript tail', () => {
  const f = path.join(tmpDir('rr-tr-'), 't.jsonl');
  const lines = [
    { type: 'user', message: { role: 'user', content: '회사 소개 자료를 만들어야 해' } },
    { type: 'ai-title', aiTitle: 'Investor deck', sessionId: 's' },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'x' }] } },
    { type: 'user', isMeta: true, message: { role: 'user', content: 'meta' } },
    { type: 'user', message: { role: 'user', content: [{ type: 'text', text: '투자자 대상이야' }] } },
  ];
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  assert.deepStrictEqual(recentContext(f, 2), { prompts: ['회사 소개 자료를 만들어야 해', '투자자 대상이야'], title: 'Investor deck', searches: 0 });
  assert.deepStrictEqual(recentContext(path.join(f, 'missing'), 2), { prompts: [], title: '', searches: 0 });
});
