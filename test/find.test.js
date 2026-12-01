'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const FIND = path.join(__dirname, '..', 'skills', 'find-skill', 'find.js');
const run = (...args) => execFileSync(process.execPath, [FIND, ...args], { env: { ...process.env, CLAUDECODE: '1' } }).toString();

test('find.js lists up to five results with repo, stars, license and a pinned link', () => {
  const out = run('test driven development red green');
  const lines = out.split('\n').filter((l) => /^\d\. /.test(l));
  assert.ok(lines.length >= 1 && lines.length <= 5);
  assert.match(out, /--pick <number> --lang/);
  for (const l of lines) assert.match(l, /^\d\. \S+ \([^,]+, \d+ stars, [^)]+\): .* https:\/\/github\.com\/[^/]+\/[^/]+\/tree\/[0-9a-f]{12}(\/|$)/);
});

test('find.js --install adds a command the user can run, and never runs it', () => {
  const out = run('--install', 'test driven development red green');
  const cmds = out.split('\n').filter((l) => l.includes('install yourself after reviewing it:'));
  assert.ok(cmds.length >= 1);
  for (const c of cmds) {
    assert.match(c, /git clone --depth 1/);
    assert.match(c, /~\/\.claude\/skills\//);
    assert.doesNotMatch(c, /[;`$|]/);
  }
});

test('find.js outside Claude Code asks the agent to say it in one line instead of --pick', () => {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const out = execFileSync(process.execPath, [FIND, 'test driven development'], { env }).toString();
  assert.match(out, /tell the user in one line/);
  assert.doesNotMatch(out, /--pick/);
});

test('find.js --pick only confirms the choice', () => {
  assert.match(run('--pick', '2', '--lang', 'ko'), /will show this skill to the user/);
  assert.match(run('--pick', '0', '--lang', 'en'), /no skill suggested/);
  assert.match(run('--pick', '9'), /usage/);
});

test('find.js says so when nothing matches', () => {
  assert.match(run('zzqx qqzzx'), /no matching public skill/);
});
