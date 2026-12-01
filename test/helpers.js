'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

function tmpDir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  // Data dirs start with public suggestions off so tests do not depend on the shipped catalog.
  if (prefix === 'rr-data-') fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify({ public_suggestions: false }));
  return d;
}

// Runs a hook script the way Claude Code does: JSON on stdin, output on stdout.
function runHook(script, input, env = {}) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', script)], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 10000,
  });
  let json = null;
  try {
    json = r.stdout ? JSON.parse(r.stdout) : null;
  } catch (_) {
    /* leave null */
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json, ctx: json && json.hookSpecificOutput && json.hookSpecificOutput.additionalContext };
}

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'hook-input', name), 'utf8'));
}

module.exports = { ROOT, tmpDir, runHook, fixture };
