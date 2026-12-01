#!/usr/bin/env node
'use strict';
// Paired on/off benchmark. Runs each task under each arm with `claude -p`, then records tokens,
// cost, code volume and a pass/fail quality check. Raw rows go to bench/results/<stamp>.jsonl.
//
//   node bench/run.js                         # dry run: prints the plan and the run count
//   node bench/run.js --yes --model haiku --reps 3
//   node bench/run.js --yes --original lean-code=/path/to/ponytail --original concise=/path/to/caveman
//
// Arms: off (no plugin), card (skill-automatch), original (the upstream plugin alone, per skill).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { classify } = require('../scripts/lib/classify');
const { listPlugins } = require('../scripts/lib/installed');
const { configDir } = require('../scripts/lib/io');
const { summarize } = require('./summarize');

const ROOT = path.join(__dirname, '..');
const TASKS_DIR = path.join(__dirname, 'tasks');
const WL = JSON.parse(fs.readFileSync(path.join(ROOT, 'whitelist.json'), 'utf8'));

function parseArgs(argv) {
  const a = { yes: false, model: 'haiku', reps: 3, tasks: null, arms: ['off', 'card', 'original'], original: {}, budget: 1.0, seed: 1, claude: 'claude', timeoutS: 600, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--yes') a.yes = true;
    else if (k === '--model') a.model = v();
    else if (k === '--reps') a.reps = Number(v());
    else if (k === '--tasks') a.tasks = v().split(',');
    else if (k === '--arms') a.arms = v().split(',');
    else if (k === '--original') {
      const [id, dir] = v().split(/=(.*)/s);
      a.original[id] = path.resolve(dir);
    } else if (k === '--max-budget-usd') a.budget = Number(v());
    else if (k === '--seed') a.seed = Number(v());
    else if (k === '--claude') a.claude = v();
    else if (k === '--timeout') a.timeoutS = Number(v());
    else if (k === '--keep') a.keep = true;
    else throw new Error(`unknown argument ${k}`);
  }
  return a;
}

function loadTasks(filter) {
  return fs
    .readdirSync(TASKS_DIR)
    .filter((d) => fs.existsSync(path.join(TASKS_DIR, d, 'task.json')))
    .filter((d) => !filter || filter.includes(d))
    .map((d) => ({ ...JSON.parse(fs.readFileSync(path.join(TASKS_DIR, d, 'task.json'), 'utf8')), dir: path.join(TASKS_DIR, d) }));
}

// Plugin dirs for an arm, or null when the arm does not apply to this task.
function pluginDirsFor(arm, task, args) {
  if (arm === 'off') return [];
  if (arm === 'card') return [ROOT];
  if (arm === 'original') {
    const ids = WL.categories[task.category] || [];
    const dirs = ids.map((id) => args.original[id]).filter(Boolean);
    return dirs.length ? [...new Set(dirs)] : null;
  }
  throw new Error(`unknown arm ${arm}`);
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sh(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
}

function prepareWorkdir(task, runId) {
  // Outside the repo: files inside a --plugin-dir are protected, so edits there are refused.
  const work = path.join(os.tmpdir(), 'skill-automatch-bench', runId);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const fixture = path.join(task.dir, 'fixture');
  if (fs.existsSync(fixture)) fs.cpSync(fixture, work, { recursive: true });
  const git = (...g) => sh('git', g, { cwd: work });
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=bench', '-c', 'user.email=bench@localhost', 'commit', '-q', '--allow-empty', '-m', 'fixture');
  return work;
}

function diffStat(work) {
  sh('git', ['add', '-A'], { cwd: work });
  const r = sh('git', ['diff', '--cached', '--numstat', 'HEAD'], { cwd: work });
  let added = 0;
  let deleted = 0;
  for (const line of (r.stdout || '').split('\n')) {
    const [a, d] = line.split('\t');
    if (/^\d+$/.test(a)) added += Number(a);
    if (/^\d+$/.test(d)) deleted += Number(d);
  }
  return { added, deleted };
}

function runCheck(task, work, resultText) {
  const c = task.check || {};
  if (c.type === 'node-test') {
    if (c.hidden) fs.cpSync(path.join(task.dir, c.hidden), work, { recursive: true });
    const files = fs.readdirSync(work).filter((f) => f.endsWith('.test.js'));
    if (!files.length) return { pass: false, note: 'no test files' };
    const r = sh(process.execPath, ['--test', ...files], { cwd: work, timeout: 60000 });
    return { pass: r.status === 0, note: r.status === 0 ? '' : 'tests failed' };
  }
  if (c.type === 'contains-all') {
    const text = String(resultText || '');
    const missing = c.values.filter((v) => !new RegExp(v, 'i').test(text));
    const words = text.split(/\s+/).filter(Boolean).length;
    const tooLong = c.max_words && words > c.max_words;
    return { pass: !missing.length && !tooLong, note: [missing.length ? `missing ${missing.join(', ')}` : '', tooLong ? `${words} words` : ''].filter(Boolean).join('; ') };
  }
  return { pass: false, note: 'unknown check' };
}

// Sum usage from the session log (one entry per unique assistant message id).
function transcriptUsage(sessionId) {
  const projects = path.join(configDir(), 'projects');
  let file = null;
  try {
    for (const d of fs.readdirSync(projects)) {
      const f = path.join(projects, d, `${sessionId}.jsonl`);
      if (fs.existsSync(f)) {
        file = f;
        break;
      }
    }
  } catch (_) {
    return null;
  }
  if (!file) return null;
  const seen = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    try {
      const e = JSON.parse(line);
      const m = e.message;
      if (e.type === 'assistant' && m && m.usage) seen.set(m.id || e.uuid, m.usage);
    } catch (_) {
      /* skip */
    }
  }
  const u = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, messages: seen.size };
  for (const x of seen.values()) for (const k of Object.keys(u)) if (k !== 'messages') u[k] += x[k] || 0;
  return u;
}

function runOnce(task, arm, rep, args, stamp) {
  const runId = `${stamp}-${task.id}-${arm}-${rep}`;
  const work = prepareWorkdir(task, runId);
  const cmdArgs = [
    '-p',
    '--output-format', 'json',
    '--model', args.model,
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Read,Edit,Write,Glob,Grep,Bash(node:*),Bash(python3:*),Bash(ls:*),Bash(cat:*)',
    '--max-budget-usd', String(args.budget),
  ];
  for (const d of pluginDirsFor(arm, task, args)) cmdArgs.push('--plugin-dir', d);
  const win = process.platform === 'win32';
  const t0 = Date.now();
  // The prompt goes in on stdin so no shell quoting is involved on any platform.
  const r = sh(args.claude, win ? cmdArgs.map((x) => (/[\s"]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x)) : cmdArgs, {
    cwd: work,
    input: task.prompt,
    timeout: args.timeoutS * 1000,
    shell: win,
    maxBuffer: 64 * 1024 * 1024,
  });
  const wall = Date.now() - t0;
  let out = null;
  try {
    out = JSON.parse(r.stdout);
  } catch (_) {
    /* leave null */
  }
  const usage = (out && out.usage) || {};
  const diff = diffStat(work);
  const check = runCheck(task, work, out && out.result);
  const row = {
    stamp,
    task: task.id,
    category: task.category,
    classified_as: classify(task.prompt).category,
    arm,
    rep,
    model: args.model,
    ok: !!out && !out.is_error,
    error: out ? (out.is_error ? out.subtype || 'error' : '') : `exit ${r.status} ${(r.stderr || '').slice(0, 200)}`,
    cost_usd: out ? out.total_cost_usd : null,
    input_tokens: usage.input_tokens || 0,
    output_tokens: usage.output_tokens || 0,
    cache_creation_input_tokens: usage.cache_creation_input_tokens || 0,
    cache_read_input_tokens: usage.cache_read_input_tokens || 0,
    num_turns: out ? out.num_turns : null,
    duration_ms: out ? out.duration_ms : wall,
    transcript: out && out.session_id ? transcriptUsage(out.session_id) : null,
    lines_added: diff.added,
    lines_deleted: diff.deleted,
    pass: check.pass,
    check_note: check.note,
    result_words: out && out.result ? String(out.result).split(/\s+/).filter(Boolean).length : 0,
    result_head: out && out.result ? String(out.result).slice(0, 600) : '',
    permission_denials: out && Array.isArray(out.permission_denials) ? out.permission_denials.length : null,
  };
  if (!args.keep) fs.rmSync(work, { recursive: true, force: true });
  return row;
}

function contamination() {
  const watch = new Set(['skill-automatch', ...Object.values(WL.skills).map((s) => s.upstream && s.upstream.plugin).filter(Boolean)]);
  return listPlugins(configDir(), process.cwd()).filter((p) => p.enabled && watch.has(p.name)).map((p) => p.key);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const tasks = loadTasks(args.tasks);
  const rand = rng(args.seed);
  const plan = [];
  for (let rep = 1; rep <= args.reps; rep++) {
    for (const task of shuffle(tasks, rand)) {
      for (const arm of shuffle(args.arms, rand)) if (pluginDirsFor(arm, task, args)) plan.push({ task, arm, rep });
    }
  }
  console.log(`model ${args.model}, ${tasks.length} tasks, arms ${args.arms.join('/')}, ${args.reps} reps -> ${plan.length} runs, each capped at $${args.budget}`);
  const skipped = args.arms.includes('original') ? tasks.filter((t) => !pluginDirsFor('original', t, args)).map((t) => t.id) : [];
  if (skipped.length) console.log(`"original" arm skipped for: ${skipped.join(', ')} (no --original dir for that category)`);
  const bad = contamination();
  if (bad.length) {
    console.log(`warning: these plugins are enabled globally and would leak into every arm: ${bad.join(', ')}. Disable them while benchmarking.`);
  }
  if (!args.yes) {
    console.log('dry run. Add --yes to run (this calls the model and costs money).');
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${stamp}.jsonl`);
  plan.forEach(({ task, arm, rep }, i) => {
    const row = runOnce(task, arm, rep, args, stamp);
    fs.appendFileSync(outFile, JSON.stringify(row) + os.EOL);
    console.log(`[${i + 1}/${plan.length}] ${task.id} ${arm} #${rep}: ${row.ok ? 'ok' : row.error} pass=${row.pass} out=${row.output_tokens} $${row.cost_usd}`);
  });
  const md = summarize(outFile);
  fs.writeFileSync(outFile.replace(/\.jsonl$/, '.md'), md);
  console.log('\n' + md);
}

if (require.main === module) main();
module.exports = { parseArgs, pluginDirsFor, runCheck, diffStat, transcriptUsage };
