// Blind judges (several models): for each (conversation, suggested or used skill) pair, each model
// answers YES/NO on whether the skill clearly fits the latest request. Judges don't know the method.
//   JUDGES=sonnet,opus node judge2.js out-a.json out-b.json ...
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const ix = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'catalog', 'index.json.gz'))).toString());
const byUrl = new Map();
ix.meta.forEach((m) => byUrl.set(`${m[1]}|${path.posix.dirname(m[2])}`.toLowerCase(), m));
const JUDGES = (process.env.JUDGES || 'sonnet,opus').split(',');

function itemsOf(r) {
  const items = [];
  for (const u of r.urls || []) {
    const m = /github\.com\/([^/]+\/[^/]+)\/tree\/[0-9a-f]+\/?(.*)$/.exec(u);
    if (!m) continue;
    const meta = byUrl.get(`${m[1]}|${m[2].replace(/\/$/, '') || '.'}`.toLowerCase());
    items.push({ kind: 'catalog', name: meta ? meta[0] : m[2].split('/').pop(), repo: m[1], desc: meta ? meta[6] : '' });
  }
  for (const s of new Set(r.skillsUsed || [])) if (!/^skill-automatch:/.test(s)) items.push({ kind: 'installed', name: s, repo: 'installed', desc: '' });
  return items;
}

const SYS = 'You check skill recommendations. A skill is a reusable instruction package for an AI assistant. Given a conversation and one skill, answer YES if the skill is clearly relevant to and would help with what the user is asking for in the latest message (in the context of the conversation), otherwise NO. Answer with one word: YES or NO.';
const env = { ...process.env };
for (const k of ['CLAUDE_MEMORY_STORES', 'CLAUDE_COWORK_MEMORY_PATH_OVERRIDE', 'CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD']) delete env[k];
function ask(model, conv, it) {
  return new Promise((res) => {
    const p = spawn('claude', ['-p', '--model', model, '--system-prompt', SYS, '--tools', ''], { stdio: ['pipe', 'pipe', 'pipe'], env, cwd: '/tmp' });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => res(/YES/i.test(out) ? 1 : 0));
    p.stdin.end(`Conversation:\n${conv}\n\nSkill: ${it.name} (${it.repo})${it.desc ? `\nDescription: ${it.desc}` : ''}`);
  });
}

(async () => {
  const cf = path.join(__dirname, 'judge2-cache.json');
  const cache = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : {};
  const jobs = [];
  const files = process.argv.slice(2);
  const data = files.map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')));
  const key = (model, r, it) => `${model}|${[...r.ctx, r.p].join(' / ')}|${it.repo}|${it.name}`;
  const queued = new Set();
  for (const rows of data) for (const r of rows) {
    r.judged = itemsOf(r);
    const conv = [...r.ctx.map((m) => `User (earlier): ${m}`), `User (latest): ${r.p}`].join('\n');
    for (const it of r.judged) {
      it.rule = r.want ? (new RegExp(r.want, 'i').test(`${it.name} ${it.desc}`) ? 1 : 0) : 0;
      for (const m of JUDGES) { const k = key(m, r, it); if (!(k in cache) && !queued.has(k)) { queued.add(k); jobs.push({ k, m, conv, it }); } }
    }
  }
  let i = 0;
  async function worker() { while (i < jobs.length) { const j = jobs[i++]; cache[j.k] = await ask(j.m, j.conv, j.it); } }
  await Promise.all(Array.from({ length: 8 }, worker));
  for (const rows of data) for (const r of rows) for (const it of r.judged) { it.j = {}; for (const m of JUDGES) it.j[m] = cache[key(m, r, it)]; }
  fs.writeFileSync(cf, JSON.stringify(cache, null, 1));
  files.forEach((f, k) => fs.writeFileSync(path.join(__dirname, f.replace('.json', '.judged.json')), JSON.stringify(data[k], null, 1)));
  console.log(`judged ${jobs.length} new pairs`);
})();
