'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir, runHook, fixture } = require('./helpers');

function env() {
  // Empty config dir = nothing installed, so rule cards are used.
  return { CLAUDE_PLUGIN_DATA: tmpDir('rr-data-'), CLAUDE_CONFIG_DIR: tmpDir('rr-cfg-'), CLAUDE_PROJECT_DIR: '' };
}

test('coding prompt: full card first, short reminder after', () => {
  const e = env();
  const first = runHook('on-prompt.js', fixture('user-prompt-coding.json'), e);
  assert.strictEqual(first.status, 0);
  assert.strictEqual(first.json.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(first.ctx, /Room: coding/);
  assert.match(first.ctx, /Lean code/);
  const second = runHook('on-prompt.js', { ...fixture('user-prompt-coding.json'), prompt: 'thanks, now the other one' }, e);
  assert.match(second.ctx, /Keep applying: lean-code/);
  assert.ok(second.ctx.length < 120, 'reminder stays short');
});

test('profile stores labels only, never the prompt text', () => {
  const e = env();
  const input = fixture('user-prompt-coding.json');
  runHook('on-prompt.js', input, e);
  const file = path.join(e.CLAUDE_PLUGIN_DATA, 'sessions', 'smoke-1.json');
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('cart.js') && !raw.includes('failing'), raw);
  assert.deepStrictEqual(Object.keys(JSON.parse(raw)).sort(), ['cap_on', 'cap_seen', 'category', 'created_at', 'enabled', 'extra', 'needs_full', 'prompts', 'provisional', 'skills', 'turns_since_full', 'updated_at', 'v']);
});

test('ambiguous first prompt injects nothing and is re-tried until prompt 3', () => {
  const e = env();
  const hello = fixture('user-prompt-hello.json');
  assert.strictEqual(runHook('on-prompt.js', hello, e).stdout, '');
  const second = runHook('on-prompt.js', { ...hello, prompt: 'csv 파일 데이터 분석해줘, 월별 평균' }, e);
  assert.match(second.ctx, /Room: data/);
});

test('room is fixed as general after 3 ambiguous prompts', () => {
  const e = env();
  const hello = fixture('user-prompt-hello.json');
  for (const p of ['hi', 'hmm', 'ok']) runHook('on-prompt.js', { ...hello, prompt: p }, e);
  const after = runHook('on-prompt.js', { ...hello, prompt: 'fix the bug in app.js' }, e);
  assert.strictEqual(after.stdout, '', 'no re-classification after the third prompt');
});

test('compaction re-injects the full card', () => {
  const e = env();
  runHook('on-prompt.js', fixture('user-prompt-coding.json'), e);
  const r = runHook('on-compact.js', fixture('session-start-compact.json'), e);
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.json.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(r.ctx, /Lean code/);
});

test('fail-open: garbage, empty and missing fields exit 0 with no output', () => {
  const e = env();
  for (const input of ['not json', '', '{}', '{"session_id":"x"}', '{"prompt":"fix bug"}']) {
    for (const script of ['on-prompt.js', 'on-compact.js']) {
      const r = runHook(script, input, e);
      assert.strictEqual(r.status, 0, `${script} ${input}`);
      assert.strictEqual(r.stdout, '', `${script} ${input}`);
    }
  }
});

test('fail-open: unwritable data dir still exits 0', () => {
  const e = env();
  const file = path.join(e.CLAUDE_PLUGIN_DATA, 'blocker');
  fs.writeFileSync(file, 'x');
  const r = runHook('on-prompt.js', fixture('user-prompt-coding.json'), { ...e, CLAUDE_PLUGIN_DATA: path.join(file, 'sub') });
  assert.strictEqual(r.status, 0);
});

test('/room off stops injection, /room on brings the full card back', () => {
  const e = env();
  const base = fixture('user-prompt-coding.json');
  runHook('on-prompt.js', base, e);
  const off = runHook('on-prompt.js', { ...base, prompt: '/room off' }, e);
  assert.match(off.ctx, /ROOM-STATUS/);
  assert.match(off.ctx, /skill-automatch: off/);
  assert.strictEqual(runHook('on-prompt.js', { ...base, prompt: 'next' }, e).stdout, '');
  runHook('on-prompt.js', { ...base, prompt: '/skill-automatch:room on' }, e);
  assert.match(runHook('on-prompt.js', { ...base, prompt: 'next' }, e).ctx, /Lean code/);
});

test('unsafe session ids are not used as file names', () => {
  const e = env();
  const r = runHook('on-prompt.js', { ...fixture('user-prompt-coding.json'), session_id: '../../evil' }, e);
  assert.strictEqual(r.status, 0);
  assert.ok(fs.existsSync(path.join(e.CLAUDE_PLUGIN_DATA, 'sessions', 'evil.json')));
});
