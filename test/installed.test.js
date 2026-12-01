'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir, runHook, fixture } = require('./helpers');
const { detectUpstream, listSkills, parseFrontmatter } = require('../scripts/lib/installed');

// Same layout Claude Code v2.1.333 wrote after `claude plugin install ponytail@ponytail`.
function fakeConfig({ plugin, enabled = true, skill } = {}) {
  const cfg = tmpDir('rr-cfg-');
  if (plugin) {
    const installPath = path.join(cfg, 'plugins', 'cache', plugin, plugin, '1.0.0');
    fs.mkdirSync(path.join(installPath, 'skills', plugin), { recursive: true });
    fs.writeFileSync(path.join(installPath, 'skills', plugin, 'SKILL.md'), `---\nname: ${plugin}\ndescription: >\n  Fewer tokens for ${plugin}\n---\nbody`);
    fs.writeFileSync(
      path.join(cfg, 'plugins', 'installed_plugins.json'),
      JSON.stringify({ version: 2, plugins: { [`${plugin}@${plugin}`]: [{ scope: 'user', installPath, version: '1.0.0', gitCommitSha: 'abc' }] } })
    );
    fs.writeFileSync(path.join(cfg, 'settings.json'), JSON.stringify({ enabledPlugins: { [`${plugin}@${plugin}`]: enabled } }));
  }
  if (skill) {
    fs.mkdirSync(path.join(cfg, 'skills', skill), { recursive: true });
    fs.writeFileSync(path.join(cfg, 'skills', skill, 'SKILL.md'), `---\nname: ${skill}\ndescription: terse replies\n---\n`);
  }
  return cfg;
}

const PONY = { plugin: 'ponytail', skill: 'ponytail' };

test('enabled plugin is detected as "plugin"', () => {
  assert.strictEqual(detectUpstream(PONY, fakeConfig({ plugin: 'ponytail' })).state, 'plugin');
});

test('disabled plugin counts as not installed', () => {
  assert.strictEqual(detectUpstream(PONY, fakeConfig({ plugin: 'ponytail', enabled: false })).state, 'none');
});

test('skill folder is detected as "skill"', () => {
  assert.strictEqual(detectUpstream(PONY, fakeConfig({ skill: 'ponytail' })).state, 'skill');
});

test('missing or broken config counts as not installed', () => {
  const cfg = tmpDir('rr-cfg-');
  fs.mkdirSync(path.join(cfg, 'plugins'));
  fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), '{broken');
  assert.strictEqual(detectUpstream(PONY, cfg).state, 'none');
  assert.strictEqual(detectUpstream(null, cfg).state, 'none');
});

test('frontmatter parser reads folded descriptions', () => {
  assert.deepStrictEqual(parseFrontmatter('---\nname: x\ndescription: >\n  a b\n  c\n---\n'), { name: 'x', description: 'a b c' });
});

test('plugin skills are listed with their namespace', () => {
  const names = listSkills(fakeConfig({ plugin: 'ponytail' })).map((s) => s.name);
  assert.deepStrictEqual(names, ['ponytail:ponytail']);
});

test('hook injects nothing when the original plugin applies itself', () => {
  const e = { CLAUDE_PLUGIN_DATA: tmpDir('rr-data-'), CLAUDE_CONFIG_DIR: fakeConfig({ plugin: 'ponytail' }), CLAUDE_PROJECT_DIR: '' };
  const r = runHook('on-prompt.js', fixture('user-prompt-coding.json'), e);
  assert.strictEqual(r.stdout, '');
  const st = runHook('on-prompt.js', { ...fixture('user-prompt-coding.json'), prompt: '/room' }, e);
  assert.match(st.ctx, /original plugin "ponytail" is installed and applies itself/);
  assert.doesNotMatch(st.ctx, /optional: the full original/);
});

test('hook points to an installed original skill instead of the card', () => {
  const e = { CLAUDE_PLUGIN_DATA: tmpDir('rr-data-'), CLAUDE_CONFIG_DIR: fakeConfig({ skill: 'ponytail' }), CLAUDE_PROJECT_DIR: '' };
  const r = runHook('on-prompt.js', fixture('user-prompt-coding.json'), e);
  assert.match(r.ctx, /Use the installed `ponytail` skill/);
  assert.doesNotMatch(r.ctx, /Lean code:/);
});
