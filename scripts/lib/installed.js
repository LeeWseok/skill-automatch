'use strict';
// Finds installed plugins and skills by reading Claude Code's own files. Read-only, no commands run.
//   plugins: <config>/plugins/installed_plugins.json  (version 2: { plugins: { "name@market": [{ installPath, gitCommitSha }] } })
//   enabled: enabledPlugins in <config>/settings.json, <project>/.claude/settings.json, <project>/.claude/settings.local.json
//   skills:  <config>/skills/<name>/SKILL.md, <project>/.claude/skills/<name>/SKILL.md, <plugin installPath>/skills/<name>/SKILL.md
const fs = require('fs');
const path = require('path');
const { readJson, configDir } = require('./io');

function enabledMap(cfgDir, projectDir) {
  const files = [path.join(cfgDir, 'settings.json')];
  if (projectDir) {
    files.push(path.join(projectDir, '.claude', 'settings.json'));
    files.push(path.join(projectDir, '.claude', 'settings.local.json'));
  }
  const out = {};
  for (const f of files) {
    const s = readJson(f, null);
    if (s && s.enabledPlugins && typeof s.enabledPlugins === 'object') Object.assign(out, s.enabledPlugins);
  }
  return out;
}

// [{ key: "name@market", name, installPath, sha, enabled }]
function listPlugins(cfgDir = configDir(), projectDir) {
  const reg = readJson(path.join(cfgDir, 'plugins', 'installed_plugins.json'), null);
  if (!reg || !reg.plugins || typeof reg.plugins !== 'object') return [];
  const enabled = enabledMap(cfgDir, projectDir);
  const out = [];
  for (const [key, entries] of Object.entries(reg.plugins)) {
    const e = Array.isArray(entries) ? entries[0] : entries;
    if (!e || typeof e !== 'object') continue;
    out.push({
      key,
      name: key.split('@')[0],
      installPath: e.installPath || '',
      sha: e.gitCommitSha || '',
      enabled: enabled[key] === true,
    });
  }
  return out;
}

// state: "plugin" (enabled plugin with its own hooks: it applies itself), "skill" (skill folder,
// invoked on demand), or "none". Detection failure counts as "none" so our card is used.
function detectUpstream(up, cfgDir = configDir(), projectDir) {
  if (!up) return { state: 'none' };
  try {
    const p = listPlugins(cfgDir, projectDir).find((x) => x.name === up.plugin && x.enabled);
    if (p) return { state: 'plugin', key: p.key, sha: p.sha };
    const dirs = [path.join(cfgDir, 'skills', up.skill)];
    if (projectDir) dirs.push(path.join(projectDir, '.claude', 'skills', up.skill));
    for (const d of dirs) {
      if (fs.existsSync(path.join(d, 'SKILL.md'))) return { state: 'skill', path: d };
    }
  } catch (_) {
    /* fall through */
  }
  return { state: 'none' };
}

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let val = kv[2].trim();
    if (val === '>' || val === '|' || val === '>-' || val === '|-') {
      const parts = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      val = parts.join(' ');
    }
    out[kv[1]] = val.replace(/^["']|["']$/g, '');
  }
  return out;
}

function skillsIn(dir, source, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (_) {
    return;
  }
  for (const ent of entries.slice(0, 300)) {
    if (!ent.isDirectory() || ent.name === 'synced') continue;
    const file = path.join(dir, ent.name, 'SKILL.md');
    let text;
    try {
      text = fs.readFileSync(file, 'utf8').slice(0, 4000);
    } catch (_) {
      continue;
    }
    const fm = parseFrontmatter(text);
    if (fm['disable-model-invocation'] === 'true' && fm['user-invocable'] === 'false') continue;
    out.push({
      name: fm.name || ent.name,
      description: (fm.description || '').slice(0, 600),
      source,
    });
  }
}

// Installed skills from user, project and enabled plugins. [{ name, description, source }]
function listSkills(cfgDir = configDir(), projectDir) {
  const out = [];
  skillsIn(path.join(cfgDir, 'skills'), 'user', out);
  if (projectDir) skillsIn(path.join(projectDir, '.claude', 'skills'), 'project', out);
  const synced = path.join(cfgDir, 'skills', 'synced');
  for (const d of fs.existsSync(synced) ? fs.readdirSync(synced) : []) {
    const before = out.length;
    skillsIn(path.join(synced, d), 'claude.ai', out);
    for (let i = before; i < out.length; i++) out[i].name = `anthropic-skills:${out[i].name}`;
  }
  for (const p of listPlugins(cfgDir, projectDir)) {
    if (!p.enabled || !p.installPath || p.name === 'skill-automatch') continue;
    const before = out.length;
    skillsIn(path.join(p.installPath, 'skills'), `plugin:${p.name}`, out);
    for (let i = before; i < out.length; i++) out[i].name = `${p.name}:${out[i].name}`;
  }
  return out;
}

// Name to invoke an installed skill by, or null. Looks in project and user skill folders, skills
// synced from claude.ai (invoked as anthropic-skills:<name>), and enabled plugins (<plugin>:<name>).
function findSkill(names, cfgDir = configDir(), projectDir) {
  const has = (dir) => fs.existsSync(path.join(dir, 'SKILL.md'));
  try {
    for (const n of names) {
      if (projectDir && has(path.join(projectDir, '.claude', 'skills', n))) return n;
      if (has(path.join(cfgDir, 'skills', n))) return n;
    }
    for (const p of listPlugins(cfgDir, projectDir)) {
      if (!p.enabled || !p.installPath) continue;
      for (const n of names) if (has(path.join(p.installPath, 'skills', n))) return `${p.name}:${n}`;
    }
    const synced = path.join(cfgDir, 'skills', 'synced');
    for (const d of fs.existsSync(synced) ? fs.readdirSync(synced) : []) {
      for (const n of names) if (has(path.join(synced, d, n))) return `anthropic-skills:${n}`;
    }
  } catch (_) {
    /* treat as not installed */
  }
  return null;
}

module.exports = { listPlugins, detectUpstream, listSkills, parseFrontmatter, findSkill };
