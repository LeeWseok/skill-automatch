'use strict';
// Core of the hooks, as pure-ish functions so tests can call them with sample JSON.
const { classify } = require('./classify');
const profiles = require('./profile');
const { loadConfig, dataDir, configDir } = require('./io');
const { loadWhitelist, resolveSkills, injectionFor, fullText, ROOT } = require('./whitelist');
const { parseCommand, handleRoom, handleMatch } = require('./commands');

function context(input, opts = {}) {
  const dDir = opts.dataDir || dataDir();
  return {
    dDir,
    cfg: loadConfig(dDir),
    wl: loadWhitelist(opts.root || ROOT),
    cfgDir: opts.configDir || configDir(),
    projectDir: process.env.CLAUDE_PROJECT_DIR || input.cwd || '',
  };
}

// UserPromptSubmit. Returns the text to inject ('' for none).
function onPrompt(input, opts = {}) {
  const sid = input && input.session_id;
  if (!sid || typeof input.prompt !== 'string') return '';
  const ctx = context(input, opts);
  ctx.profile = profiles.load(sid, ctx.dDir);
  const prompt = input.prompt;

  const cmd = parseCommand(prompt);
  if (cmd) {
    const res = cmd.cmd === 'room' ? handleRoom(cmd.args, ctx) : handleMatch(cmd.args, ctx);
    profiles.save(sid, res.profile, ctx.dDir);
    return res.text;
  }

  const p = ctx.profile || profiles.create(ctx.cfg.enabled_default);
  const isSlash = prompt.trim().startsWith('/');
  if (p.provisional && !isSlash) {
    p.prompts += 1;
    const r = classify(prompt); // the prompt text is used here only, never stored
    if (r.confident || p.prompts >= ctx.cfg.retry_until_prompt) {
      p.provisional = false;
      p.category = r.category;
      p.skills = resolveSkills(ctx.wl, ctx.wl.categories[r.category] || [], ctx.cfg.max_skills, ctx.cfgDir, ctx.projectDir);
      p.needs_full = p.skills.length > 0;
    }
  }
  const inj = injectionFor(p, ctx.wl, ctx.cfg, opts.root || ROOT);
  profiles.save(sid, p, ctx.dDir);
  if (Math.random() < 0.02) profiles.cleanup(ctx.cfg.profile_ttl_days, ctx.dDir);
  return inj.text;
}

// SessionStart with source "compact": re-inject the full rules right after compaction.
function onCompact(input, opts = {}) {
  const sid = input && input.session_id;
  if (!sid) return '';
  const ctx = context(input, opts);
  const p = profiles.load(sid, ctx.dDir);
  if (!p || !p.enabled) return '';
  const text = fullText(p, ctx.wl, ctx.cfg.budget_tokens, opts.root || ROOT);
  p.needs_full = false;
  p.turns_since_full = 0;
  profiles.save(sid, p, ctx.dDir);
  return text;
}

module.exports = { onPrompt, onCompact };
