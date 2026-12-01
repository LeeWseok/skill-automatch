'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseCommand, rankSkills } = require('../scripts/lib/commands');
const { tmpDir, runHook, fixture } = require('./helpers');

test('parseCommand recognises plain and namespaced forms only', () => {
  assert.deepStrictEqual(parseCommand('/room'), { cmd: 'room', args: '' });
  assert.deepStrictEqual(parseCommand('  /skill-automatch:match  sql formatting '), { cmd: 'match', args: 'sql formatting' });
  assert.strictEqual(parseCommand('/roomy'), null);
  assert.strictEqual(parseCommand('please /room'), null);
});

test('rankSkills needs whole-word hits, not substrings', () => {
  const skills = [{ name: 'hook-skill', description: 'when the user asks for a hook committed to their repository', source: 'user' }];
  assert.strictEqual(rankSkills('commit messages', skills).length, 0);
  assert.strictEqual(rankSkills('hook repository', skills)[0].hits, 2);
});

function env() {
  return { CLAUDE_PLUGIN_DATA: tmpDir('rr-data-'), CLAUDE_CONFIG_DIR: tmpDir('rr-cfg-'), CLAUDE_PROJECT_DIR: '' };
}

test('/room set, add, remove and errors', () => {
  const e = env();
  const base = fixture('user-prompt-hello.json');
  const run = (prompt) => runHook('on-prompt.js', { ...base, prompt }, e).ctx;
  assert.match(run('/room set research'), /category: research \(fixed\)[\s\S]*skill: concise/);
  assert.match(run('/room set nonsense'), /error: unknown category/);
  assert.match(run('/room add lean-code'), /changed: added lean-code/);
  assert.match(run('/room add results-first'), /error: at most 2 skills/);
  assert.match(run('/room add evil-skill'), /not on the whitelist/);
  assert.match(run('/room remove concise'), /changed: removed concise/);
  assert.match(run('/room reset'), /category: general \(provisional/);
});

test('/match with nothing installed asks Claude to search the catalog and runs nothing', () => {
  const r = runHook('on-prompt.js', { ...fixture('user-prompt-hello.json'), prompt: '/match pdf forms; rm -rf ~' }, env());
  assert.match(r.ctx, /nothing was applied/);
  assert.match(r.ctx, /catalog search: run the skill-automatch:find-skill skill/);
  assert.match(r.ctx, /unreviewed suggestions/);
});
