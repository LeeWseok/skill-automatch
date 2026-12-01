'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir, runHook, fixture } = require('./helpers');

function env(cfg = tmpDir('rr-cfg-')) {
  return { CLAUDE_PLUGIN_DATA: tmpDir('rr-data-'), CLAUDE_CONFIG_DIR: cfg, CLAUDE_PROJECT_DIR: '' };
}

function withSkill(rel) {
  const cfg = tmpDir('rr-cfg-');
  fs.mkdirSync(path.join(cfg, rel), { recursive: true });
  fs.writeFileSync(path.join(cfg, rel, 'SKILL.md'), '---\nname: x\n---\n');
  return cfg;
}

const slides = { ...fixture('user-prompt-hello.json'), prompt: '다음 주 발표자료 만들어줘' };

test('installed skill: one-line hint to Claude, no user notice', () => {
  const r = runHook('on-prompt.js', slides, env(withSkill('skills/pptx')));
  assert.match(r.ctx, /installed `pptx` skill/);
  assert.strictEqual(r.json.systemMessage, undefined);
});

test('skills synced from claude.ai are found under their namespace', () => {
  const r = runHook('on-prompt.js', slides, env(withSkill('skills/synced/org_user/pptx')));
  assert.match(r.ctx, /`anthropic-skills:pptx`/);
});

test('missing skill: user-only notice once per session, nothing for Claude', () => {
  const e = env();
  const first = runHook('on-prompt.js', slides, e);
  assert.match(first.json.systemMessage, /not installed[\s\S]*claude plugin install document-skills@anthropic-agent-skills/);
  assert.match(first.json.systemMessage, /e4bb5d9/);
  assert.strictEqual(first.ctx, undefined);
  const again = runHook('on-prompt.js', { ...slides, prompt: '슬라이드 한 장 더' }, e);
  assert.strictEqual(again.stdout, '');
});

test('/room cap off stops tips; /room lists what was seen', () => {
  const e = env();
  runHook('on-prompt.js', slides, e);
  const st = runHook('on-prompt.js', { ...slides, prompt: '/room' }, e);
  assert.match(st.ctx, /task: slides - matching skill not installed/);
  runHook('on-prompt.js', { ...slides, prompt: '/room cap off' }, e);
  assert.strictEqual(runHook('on-prompt.js', { ...slides, prompt: 'Build a landing page' }, e).stdout, '');
});

test('hint and efficiency card together stay within the budget', () => {
  const e = env(withSkill('skills/xlsx'));
  const r = runHook('on-prompt.js', { ...slides, prompt: 'Analyze sales.csv with pandas and export the result to excel' }, e);
  assert.match(r.ctx, /installed `xlsx` skill/);
  assert.match(r.ctx, /Room: data/);
  const { estimateTokens } = require('../scripts/lib/tokens');
  assert.ok(estimateTokens(r.ctx) <= 300);
});

test('missing reviewed skill: user notice and Claude still searches the public catalog', () => {
  const e = env();
  fs.writeFileSync(path.join(e.CLAUDE_PLUGIN_DATA, 'config.json'), JSON.stringify({ public_mode: 'model' }));
  const r = runHook('on-prompt.js', { ...slides, prompt: '애플워치 발전사 발표 자료 만들어줘' }, e);
  assert.match(r.json.systemMessage, /not installed/);
  assert.match(r.ctx, /skill-automatch:find-skill/);
});
