'use strict';
// Shared helpers: stdin, output, paths, config. Standard library only.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_CONFIG = {
  budget_tokens: 300, // cap for the full rule text injected at once
  max_skills: 2, // rule cards per session
  retry_until_prompt: 3, // ambiguous rooms are re-classified up to this prompt number
  full_every_n_turns: 0, // 0 = full cards only on first injection and after compaction
  enabled_default: true,
  match_external: true, // /match may run a locally available `skills find` (never installs)
  external_timeout_ms: 5000,
  profile_ttl_days: 30,
  capabilities: true, // v2: point to installed capability skills, notify about missing ones
  public_suggestions: true, // v3: suggest matching public skills from catalog/index.json.gz
  public_mode: 'model', // "model": Claude decides when to search (find-skill); "notice": keyword match, user-only notice
  max_searches: 3, // model mode: find-skill searches per session before the hook stops suggesting one
};

function readStdin(timeoutMs) {
  return new Promise((resolve) => {
    let data = '';
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve(data);
      }
    };
    const t = setTimeout(finish, timeoutMs);
    t.unref();
    try {
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (c) => (data += c));
      process.stdin.on('end', finish);
      process.stdin.on('error', finish);
    } catch (_) {
      finish();
    }
  });
}

// text goes to Claude's context; notice (optional) is shown to the user only, never to Claude.
function emitContext(eventName, text, notice) {
  if (!text && !notice) return;
  const out = {};
  if (notice) out.systemMessage = notice;
  if (text) out.hookSpecificOutput = { hookEventName: eventName, additionalContext: text };
  process.stdout.write(JSON.stringify(out));
}

function configDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function dataDir() {
  return process.env.CLAUDE_PLUGIN_DATA || path.join(os.homedir(), '.skill-automatch');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

function loadConfig(dir = dataDir()) {
  const user = readJson(path.join(dir, 'config.json'), {});
  const cfg = { ...DEFAULT_CONFIG };
  for (const k of Object.keys(DEFAULT_CONFIG)) {
    if (user && typeof user[k] === typeof DEFAULT_CONFIG[k]) cfg[k] = user[k];
  }
  return cfg;
}

module.exports = {
  DEFAULT_CONFIG,
  readStdin,
  emitContext,
  configDir,
  dataDir,
  readJson,
  writeJsonAtomic,
  loadConfig,
};
