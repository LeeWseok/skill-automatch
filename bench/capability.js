#!/usr/bin/env node
'use strict';
// v2 capability benchmark. For each task: does the matching skill get used, and is the result better?
// Arms: none (skill not available), skill (skill installed, no skill-automatch), router (skill + skill-automatch).
// Quality: blind pairwise judging of rendered screenshots, A/B order shuffled per pair.
//
//   node bench/capability.js                       # dry run
//   node bench/capability.js --yes --reps 5        # installs example-skills from anthropics/skills into temp config dirs
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TASKS = path.join(__dirname, 'cap-tasks');

function parseArgs(argv) {
  const a = { yes: false, model: 'sonnet', judge: 'sonnet', reps: 5, skillsDir: 'anthropics/skills', install: 'example-skills@anthropic-agent-skills', budget: 2, claude: 'claude', seed: 1 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--yes') a.yes = true;
    else if (k === '--model') a.model = v();
    else if (k === '--judge') a.judge = v();
    else if (k === '--reps') a.reps = Number(v());
    else if (k === '--skills-source') a.skillsDir = v();
    else if (k === '--install') a.install = v();
    else if (k === '--max-budget-usd') a.budget = Number(v());
    else if (k === '--claude') a.claude = v();
    else if (k === '--seed') a.seed = Number(v());
    else throw new Error(`unknown argument ${k}`);
  }
  return a;
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function claude(args, cmdArgs, cwd, input, timeoutMs = 900000, env = {}) {
  const win = process.platform === 'win32';
  return spawnSync(args.claude, win ? cmdArgs.map((x) => (/[\s"]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x)) : cmdArgs, {
    cwd,
    input,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    shell: win,
    timeout: timeoutMs,
    maxBuffer: 128 * 1024 * 1024,
  });
}

// Parse a stream-json run: Skill tool calls, final result and cost.
function parseStream(stdout) {
  const skills = [];
  let result = null;
  for (const line of String(stdout || '').split('\n')) {
    let j;
    try {
      j = JSON.parse(line);
    } catch (_) {
      continue;
    }
    if (j.type === 'assistant' && j.message && Array.isArray(j.message.content)) {
      for (const b of j.message.content) if (b.type === 'tool_use' && b.name === 'Skill') skills.push(String((b.input && (b.input.skill || b.input.command)) || ''));
    }
    if (j.type === 'result') result = j;
  }
  return { skills, result };
}

async function screenshot(htmlFile, pngFile) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    // Offline: the page must stand alone, so block every network request.
    await page.route('**/*', (r) => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
    await page.goto('file://' + htmlFile, { waitUntil: 'load', timeout: 20000 });
    await page.screenshot({ path: pngFile, fullPage: false });
    return true;
  } catch (_) {
    return false;
  } finally {
    await browser.close();
  }
}

function judge(args, task, pngA, pngB) {
  const prompt = `${task.rubric}

Two candidate landing pages were rendered to images. Read both image files:
A: ${pngA}
B: ${pngB}

Reply with only one JSON object on one line: {"winner":"A"|"B"|"tie","reason":"<one sentence>"}`;
  const r = claude(args, ['-p', '--model', args.judge, '--output-format', 'json', '--allowedTools', 'Read', '--max-budget-usd', '1'], path.dirname(pngA), prompt, 300000);
  try {
    const out = JSON.parse(r.stdout);
    const m = /\{[^{}]*"winner"[^{}]*\}/.exec(out.result || '');
    return { ...JSON.parse(m[0]), cost: out.total_cost_usd };
  } catch (_) {
    return { winner: 'error', reason: (r.stderr || '').slice(0, 200), cost: 0 };
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tasks = fs.readdirSync(TASKS).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(TASKS, f), 'utf8')));
  // Each arm gets its own Claude config dir so plugin installs do not leak between arms. The skill is
  // really installed (marketplace add + plugin install) so skill-automatch detects it the way it would for a user.
  const arms = { none: { cfg: 'clean', plugins: [] }, skill: { cfg: 'skills', plugins: [] }, router: { cfg: 'skills', plugins: [ROOT] } };
  const runs = tasks.length * 3 * args.reps;
  console.log(`model ${args.model}, judge ${args.judge}, ${tasks.length} task(s) x 3 arms x ${args.reps} reps = ${runs} runs + ${tasks.length * 3 * args.reps} judgements`);
  if (!args.yes) return console.log('dry run. Add --yes to run (this calls the model and costs money).');

  const cfgs = { clean: fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cfg-clean-')), skills: fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cfg-skills-')) };
  for (const step of [['plugin', 'marketplace', 'add', args.skillsDir], ['plugin', 'install', args.install]]) {
    const r = claude(args, step, ROOT, '', 120000, { CLAUDE_CONFIG_DIR: cfgs.skills });
    if (r.status !== 0) throw new Error(`setup failed: ${step.join(' ')}: ${r.stderr || r.stdout}`);
  }
  const reg = JSON.parse(fs.readFileSync(path.join(cfgs.skills, 'plugins', 'installed_plugins.json'), 'utf8'));
  const inst = (reg.plugins[args.install] || [])[0] || {};
  console.log(`installed ${args.install} at commit ${inst.gitCommitSha || 'unknown'}`);
  args.installedSha = inst.gitCommitSha || 'unknown';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(__dirname, 'results', `cap-${stamp}`);
  fs.mkdirSync(out, { recursive: true });
  const rand = rng(args.seed);
  const rows = [];
  for (const task of tasks) {
    for (let rep = 1; rep <= args.reps; rep++) {
      const shots = {};
      for (const arm of Object.keys(arms).sort(() => rand() - 0.5)) {
        // Outside the repo: files inside a --plugin-dir are protected and edits there are refused.
        const work = fs.mkdtempSync(path.join(os.tmpdir(), `rr-cap-${arm}-`));
        const cmd = ['-p', '--model', args.model, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--max-budget-usd', String(args.budget)];
        for (const d of arms[arm].plugins) cmd.push('--plugin-dir', d);
        const r = claude(args, cmd, work, task.prompt, 900000, { CLAUDE_CONFIG_DIR: cfgs[arms[arm].cfg] });
        const { skills, result } = parseStream(r.stdout);
        const html = path.join(work, task.output);
        const png = path.join(out, `${task.id}-${rep}-${arm}.png`);
        const made = fs.existsSync(html);
        const shot = made && (await screenshot(html, png));
        if (made) fs.copyFileSync(html, path.join(out, `${task.id}-${rep}-${arm}.html`));
        if (shot) shots[arm] = png;
        const row = {
          type: 'run', task: task.id, intent: task.intent, arm, rep, model: args.model,
          skill_calls: skills, used_skill: skills.some((s) => /frontend-design|pptx|docx|xlsx|pdf|youtube/.test(s)),
          output_made: made, cost_usd: result ? result.total_cost_usd : null, num_turns: result ? result.num_turns : null,
          duration_ms: result ? result.duration_ms : null, ok: !!result && !result.is_error,
        };
        rows.push(row);
        fs.appendFileSync(path.join(out, 'rows.jsonl'), JSON.stringify(row) + os.EOL);
        console.log(`${task.id} #${rep} ${arm}: skills=[${skills.join(',')}] made=${made} $${row.cost_usd}`);
        fs.rmSync(work, { recursive: true, force: true });
      }
      for (const [x, y] of [['none', 'skill'], ['none', 'router'], ['skill', 'router']]) {
        if (!shots[x] || !shots[y]) continue;
        const flip = rand() < 0.5;
        const [a, b] = flip ? [y, x] : [x, y];
        const j = judge(args, task, shots[a], shots[b]);
        const winner = j.winner === 'A' ? a : j.winner === 'B' ? b : j.winner;
        const row = { type: 'judge', task: task.id, rep, pair: `${x} vs ${y}`, shown_as: `A=${a} B=${b}`, winner, reason: j.reason, cost_usd: j.cost };
        rows.push(row);
        fs.appendFileSync(path.join(out, 'rows.jsonl'), JSON.stringify(row) + os.EOL);
        console.log(`  judge ${x} vs ${y}: ${winner}`);
      }
    }
  }
  const md = report(rows, args);
  fs.writeFileSync(path.join(out, 'report.md'), md);
  console.log('\n' + md + `\nScreenshots and pages: ${out}`);
}

function median(xs) {
  const a = xs.filter((x) => typeof x === 'number').sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function report(rows, args) {
  const out = [`# Capability benchmark`, '', `Model ${args.model}, judge ${args.judge}, ${args.reps} reps. Skill: ${args.install} from ${args.skillsDir} at commit ${args.installedSha}.`, ''];
  out.push('| task | arm | runs | used the skill | output made | median cost $ |', '|---|---|---|---|---|---|');
  for (const task of [...new Set(rows.map((r) => r.task))]) {
    for (const arm of ['none', 'skill', 'router']) {
      const rs = rows.filter((r) => r.type === 'run' && r.task === task && r.arm === arm);
      if (!rs.length) continue;
      const c = median(rs.map((r) => r.cost_usd));
      out.push(`| ${task} | ${arm} | ${rs.length} | ${rs.filter((r) => r.used_skill).length}/${rs.length} | ${rs.filter((r) => r.output_made).length}/${rs.length} | ${c === null ? '-' : c.toFixed(3)} |`);
    }
  }
  out.push('', '| task | pair | wins (first) | wins (second) | ties | errors |', '|---|---|---|---|---|---|');
  for (const task of [...new Set(rows.map((r) => r.task))]) {
    for (const pair of ['none vs skill', 'none vs router', 'skill vs router']) {
      const js = rows.filter((r) => r.type === 'judge' && r.task === task && r.pair === pair);
      if (!js.length) continue;
      const [x, y] = pair.split(' vs ');
      out.push(`| ${task} | ${pair} | ${x} ${js.filter((j) => j.winner === x).length} | ${y} ${js.filter((j) => j.winner === y).length} | ${js.filter((j) => j.winner === 'tie').length} | ${js.filter((j) => j.winner === 'error').length} |`);
    }
  }
  return out.join('\n') + '\n';
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { parseStream, report };
