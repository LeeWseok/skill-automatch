// Simulation runner v2: each conversation runs in a real Claude Code session (sonnet) with the plugin,
// in a fresh config folder (no memory, no synced skills, no settings from this machine), with the
// conversation's files in the work folder, normal file tools allowed and a longer turn limit.
//   SET=situations-d.json PLUGIN=/path TAG=d-v4-r1 MODE=model|off node run2.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const S = JSON.parse(fs.readFileSync(path.join(__dirname, process.env.SET || 'situations-d.json'), 'utf8'));
const tag = process.env.TAG || 'model';
const PLUGIN = process.env.PLUGIN || path.join(__dirname, '..', '..');
const MODE = process.env.MODE || 'model';
const TURNS = process.env.TURNS || '12';

const cases = [];
for (const s of S.situations) s.convs.forEach((c, j) => cases.push({ id: `${s.id}.${j}`, sit: s.id, kind: c.ctx.length ? 'multi' : c.lang === 'ko' ? 'ko' : 'other', ...c, want: s.want }));
S.negatives.forEach((c, j) => cases.push({ id: `neg.${j}`, sit: 'negative', kind: c.ctx.length ? 'multi' : c.lang === 'ko' ? 'ko' : 'other', ...c, want: null }));
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

// Variables that would leak this machine's memory, skills or instructions into the test session.
const DROP = /^(CLAUDE_MEMORY_STORES|CLAUDE_COWORK_MEMORY_PATH_OVERRIDE|CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD|CLAUDE_ADDITIONAL_DIRECTORIES|CLAUDE_CODE_SYNC_SKILLS|CLAUDE_CODE_SYNC_PLUGINS|CLAUDE_CODE_CHILD_NOTES_DIR|CLAUDE_PLUGIN_DATA|CLAUDE_PROJECT_DIR)$/;

function run(c) {
  return new Promise((res) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sim-'));
    const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cfg-'));
    const data = path.join(cfg, 'plugins', 'data', 'skill-automatch-inline');
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, 'config.json'), MODE === 'off' ? '{"public_suggestions":false}' : '{}');
    for (const [name, body] of Object.entries(c.files || {})) {
      if (body.startsWith('@')) fs.copyFileSync(path.join(__dirname, body.slice(1)), path.join(work, name));
      else fs.writeFileSync(path.join(work, name), body);
    }
    const env = {};
    for (const [k, v] of Object.entries(process.env)) if (!DROP.test(k)) env[k] = v;
    env.CLAUDE_CONFIG_DIR = cfg;
    const args = ['-p', '--model', 'sonnet', '--plugin-dir', PLUGIN, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--max-turns', TURNS,
      '--tools', 'Skill,Bash,Read,Write,Edit,Glob,Grep', '--allowedTools', 'Skill', 'Bash(node:*)', 'Read', 'Write', 'Edit', 'Glob', 'Grep'];
    const p = spawn('claude', args, { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    const t = Date.now();
    const timer = setTimeout(() => p.kill('SIGKILL'), 420000);
    p.on('close', () => {
      clearTimeout(timer);
      const ev = out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return {}; } });
      let cost = 0;
      const queries = [], skillsUsed = [], texts = [], bash = [], tools = [], notices = [], picks = [];
      let firstSuggestAt = -1, step = 0;
      for (const e of ev) {
        if (e.type === 'assistant') for (const b of e.message.content || []) {
          if (b.type === 'tool_use') { step++; tools.push(b.name); }
          if (b.type === 'tool_use' && b.name === 'Skill') skillsUsed.push(b.input.skill);
          if (b.type === 'tool_use' && b.name === 'Bash') { bash.push(b.input.command || ''); const m = /find\.js"?\s+(?:--install\s+)?["']([^"']+)["']/.exec(b.input.command || ''); if (m) queries.push(m[1]); const pk = /--pick\s+(\d+)/.exec(b.input.command || ''); if (pk && /find\.js/.test(b.input.command)) picks.push(Number(pk[1])); }
          if (b.type === 'text') { texts.push(b.text); if (firstSuggestAt < 0 && /github\.com\/[^\s]+\/tree\//.test(b.text)) firstSuggestAt = step; }
        }
        if (e.type === 'result') cost += e.total_cost_usd || 0;
        if (e.type === 'system' && e.subtype === 'informational' && /skill-automatch/.test(e.content || '')) notices.push(e.content);
      }
      const all = [...texts, ...notices].join('\n');
      const urls = [...new Set(all.match(/https:\/\/github\.com\/[^\s)>\]|,。、]+\/tree\/[0-9a-f]{7,40}\/[^\s)>\]|,。、]*/g) || [])];
      fs.rmSync(cfg, { recursive: true, force: true });
      res({ ...c, files: Object.keys(c.files || {}), queries, picks, notices, skillsUsed, urls, bash, tools, firstSuggestAt, steps: step, texts, last: texts.slice(-1)[0] || '', cost, ms: Date.now() - t, turns: ev.filter((e) => e.type === 'assistant').length });
    });
    for (const m of [...c.ctx, c.p]) p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: m } }) + '\n');
    p.stdin.end();
  });
}

(async () => {
  const q = cases.filter((c) => !only || only.has(c.id));
  const out = [];
  let n = 0;
  async function worker() { while (q.length) { const c = q.shift(); let r = await run(c); for (let k = 0; k < 2 && !r.cost && !r.texts.length; k++) r = await run(c); /* an API error ends a session with no reply: retry */ if (!r.cost && /hit your .*limit/i.test(r.texts.join(' '))) { process.stderr.write('usage limit reached: stopping without writing results\n'); process.exit(3); } out.push(r); process.stderr.write(`[${++n}] ${r.id} search=${r.queries.length} pick=${r.picks.join(',')} notice=${r.notices.length} urls=${r.urls.length} skills=${r.skillsUsed.join('+')} at=${r.firstSuggestAt}/${r.steps} $${r.cost.toFixed(3)}\n`); } }
  await Promise.all(Array.from({ length: Number(process.env.WORKERS || 6) }, worker));
  fs.writeFileSync(path.join(__dirname, `out-${tag}.json`), JSON.stringify(out, null, 1));
  process.stderr.write('done\n');
})();
