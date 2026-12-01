'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./helpers');
const { queryTerms, buildIndex, search } = require('../scripts/lib/bm25');
const { recommend } = require('../scripts/lib/recommend');
const { DEFAULT_CONFIG } = require('../scripts/lib/io');

const PUBLIC = [
  ['debate-arena', 'acme/skills', 'debate-arena/SKILL.md', 'Run a structured debate between several expert personas with opposing perspectives, then synthesize a verdict.'],
  ['security-review', 'acme/skills', 'security-review/SKILL.md', 'Review code for security vulnerabilities such as injection, auth flaws and secrets.'],
  ['youtube-summary', 'other/yt', 'SKILL.md', 'Fetch a YouTube video transcript and summarize it into notes.'],
];

function fakeRoot() {
  const root = tmpDir('rr-root-');
  const ix = buildIndex(PUBLIC.map(([n, , , d]) => ({ fields: [[n.replace(/-/g, ' '), 3], [d, 2]] })));
  const meta = PUBLIC.map(([n, r, f, d]) => [n, r, f, 'abcdef123456', 1234, 'MIT', d]);
  fs.mkdirSync(path.join(root, 'catalog'));
  fs.writeFileSync(path.join(root, 'catalog', 'index.json'), JSON.stringify({ v: 1, min_score: 1, meta, ...ix }));
  return root;
}

const ROOT = fakeRoot();
const ctx = (cfgDir = tmpDir('rr-cfg-')) => ({ cfg: { ...DEFAULT_CONFIG, public_mode: 'notice' }, cfgDir, projectDir: '' });

test('Korean words expand to English search terms', () => {
  const q = queryTerms('이 안건 찬반 토론해서 여러 관점으로 봐줘');
  for (const t of ['debate', 'perspective']) assert.ok(q.includes(t), q.join(','));
});

test('BM25 ranks the debate skill first for a debate request', () => {
  const ix = buildIndex(PUBLIC.map(([n, , , d]) => ({ fields: [[n.replace(/-/g, ' '), 3], [d, 2]] })));
  assert.strictEqual(search(ix, queryTerms('토론해서 여러 관점으로 검토해줘'))[0].i, 0);
});

test('public match becomes a user-only notice with source and commit, once per session', () => {
  const p = { cap_seen: {} };
  const r = recommend('이 주제로 찬반 토론해서 여러 관점으로 검토해줘', p, ctx(), ROOT);
  assert.strictEqual(r.hints.length, 0);
  assert.match(r.notices[0], /"debate-arena" from acme\/skills \(1234 stars, MIT\)/);
  assert.match(r.notices[0], /Not reviewed by skill-automatch/);
  assert.match(r.notices[0], /github\.com\/acme\/skills\/tree\/abcdef123456\/debate-arena/);
  assert.strictEqual(recommend('찬반 토론 다시, 다른 관점으로', p, ctx(), ROOT).notices.length, 0);
});

test('an installed skill that matches gets a hint for Claude instead of a public notice', () => {
  const cfg = tmpDir('rr-cfg-');
  fs.mkdirSync(path.join(cfg, 'skills', 'sec-check'), { recursive: true });
  fs.writeFileSync(path.join(cfg, 'skills', 'sec-check', 'SKILL.md'), '---\nname: sec-check\ndescription: Security review of code for vulnerabilities and secrets.\n---\n');
  const r = recommend('보안 취약점 리뷰해줘', { cap_seen: {} }, ctx(cfg), ROOT);
  assert.match(r.hints[0], /`sec-check`/);
  assert.strictEqual(r.notices.length, 0);
});

test('weak or unrelated prompts suggest nothing', () => {
  for (const prompt of ['hi', '오늘 점심 뭐 먹지', 'thanks a lot']) {
    const r = recommend(prompt, { cap_seen: {} }, ctx(), ROOT);
    assert.deepStrictEqual([r.hints.length, r.notices.length], [0, 0], prompt);
  }
});

test('public suggestions can be turned off', () => {
  const c = ctx();
  c.cfg.public_suggestions = false;
  assert.strictEqual(recommend('찬반 토론해서 여러 관점으로', { cap_seen: {} }, c, ROOT).notices.length, 0);
});

test('model mode: Claude gets a one-line nudge to search instead of a keyword notice', () => {
  const c = ctx();
  c.cfg.public_mode = 'model';
  const r = recommend('우리 팀 의견이 갈려서 결론을 못 내겠어', { cap_seen: {} }, c, ROOT);
  assert.strictEqual(r.notices.length, 0);
  assert.strictEqual(r.hints.length, 1);
  assert.match(r.hints[0], /skill-automatch:find-skill/);
});

test('model mode stops nudging after the per-session search cap', () => {
  const c = ctx();
  c.cfg.public_mode = 'model';
  const f = path.join(tmpDir('rr-tr-'), 't.jsonl');
  const call = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node /x/skills/find-skill/find.js "a b"' } }] } };
  fs.writeFileSync(f, [call, call, call].map((l) => JSON.stringify(l)).join('\n') + '\n');
  c.transcriptPath = f;
  const r = recommend('우리 팀 의견이 갈려서 결론을 못 내겠어', { cap_seen: {} }, c, ROOT);
  assert.strictEqual(r.hints.length, 0);
});
