// Simulation runner: each conversation runs in a real Claude Code session (sonnet) with the plugin.
//   TAG=model node run.js        (plugin config is set by the caller)
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const S = JSON.parse(fs.readFileSync(path.join(__dirname, process.env.SET || 'situations.json'), 'utf8'));
const tag = process.env.TAG || 'model';
const PLUGIN = process.env.PLUGIN || path.join(__dirname, '..', '..');

const cases = [];
for (const s of S.situations) s.convs.forEach((c, j) => cases.push({ id: `${s.id}.${j}`, sit: s.id, kind: c.ctx.length ? 'multi' : c.lang === 'ko' ? 'ko' : 'other', ...c, want: s.want }));
S.negatives.forEach((c, j) => cases.push({ id: `neg.${j}`, sit: 'negative', kind: c.ctx.length ? 'multi' : c.lang === 'ko' ? 'ko' : 'other', ...c, want: null }));
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

function run(c) {
  return new Promise((res) => {
    const work = fs.mkdtempSync('/tmp/rr-sim-');
    const args = ['-p', '--model', 'sonnet', '--plugin-dir', PLUGIN, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--max-turns', '6', '--tools', 'Skill,Bash', '--allowedTools', 'Skill', 'Bash(node:*)'];
    const p = spawn('claude', args, { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    const t = Date.now();
    const timer = setTimeout(() => p.kill('SIGKILL'), 300000);
    p.on('close', () => {
      clearTimeout(timer);
      const ev = out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return {}; } });
      let cost = 0;
      const queries = [];
      const skillsUsed = [];
      const texts = [];
      for (const e of ev) {
        if (e.type === 'assistant') for (const b of e.message.content || []) {
          if (b.type === 'tool_use' && b.name === 'Skill') skillsUsed.push(b.input.skill);
          if (b.type === 'tool_use' && b.name === 'Bash') { const m = /find\.js"?\s+"([^"]+)"/.exec(b.input.command || ''); if (m) queries.push(m[1]); }
          if (b.type === 'text') texts.push(b.text);
        }
        if (e.type === 'result') cost += e.total_cost_usd || 0;
      }
      const all = texts.join('\n');
      const urls = [...new Set(all.match(/https:\/\/github\.com\/[^\s)>\]|,。、]+\/tree\/[0-9a-f]{7,40}\/[^\s)>\]|,。、]*/g) || [])];
      res({ ...c, queries, skillsUsed, urls, last: texts.slice(-1)[0] || '', cost, ms: Date.now() - t, turns: ev.filter((e) => e.type === 'assistant').length });
    });
    for (const m of [...c.ctx, c.p]) p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: m } }) + '\n');
    p.stdin.end();
  });
}

(async () => {
  const q = cases.filter((c) => !only || only.has(c.id));
  const out = [];
  let n = 0;
  async function worker() { while (q.length) { const c = q.shift(); const r = await run(c); out.push(r); process.stderr.write(`[${++n}] ${r.id} search=${r.queries.length} urls=${r.urls.length} skills=${r.skillsUsed.join('+')} $${r.cost.toFixed(3)}\n`); } }
  await Promise.all(Array.from({ length: 6 }, worker));
  fs.writeFileSync(path.join(__dirname, `out-${tag}.json`), JSON.stringify(out, null, 1));
  process.stderr.write('done\n');
})();
