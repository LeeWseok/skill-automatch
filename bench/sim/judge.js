// Blind judge: for each (conversation, suggested skill) pair, a separate sonnet call answers whether the
// skill clearly fits the user's current request. The judge does not know which method suggested it.
//   node judge.js out-model.json out-keyword.json ...
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const ix = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'catalog', 'index.json.gz'))).toString());
const byUrl = new Map();
ix.meta.forEach((m) => byUrl.set(`${m[1]}|${path.posix.dirname(m[2])}`.toLowerCase(), m));
const byRepoName = new Map();
ix.meta.forEach((m) => { const k = `${m[1]}|${m[0]}`.toLowerCase(); if (!byRepoName.has(k)) byRepoName.set(k, m); });

function itemsOf(r) {
  const items = [];
  for (const u of r.urls || []) {
    const m = /github\.com\/([^/]+\/[^/]+)\/tree\/[0-9a-f]+\/?(.*)$/.exec(u);
    if (!m) continue;
    const meta = byUrl.get(`${m[1]}|${m[2].replace(/\/$/, '') || '.'}`.toLowerCase());
    items.push({ kind: 'catalog', name: meta ? meta[0] : m[2].split('/').pop(), repo: m[1], desc: meta ? meta[6] : '' });
  }
  for (const s of r.skillsUsed || []) if (!/find-skill|:match$|:room$/.test(s)) items.push({ kind: 'installed', name: s, repo: 'installed', desc: '' });
  for (const it of r.items || []) {
    const meta = byRepoName.get(`${it.repo}|${it.name}`.toLowerCase());
    items.push({ kind: 'catalog', name: it.name, repo: it.repo, desc: meta ? meta[6] : '' });
  }
  return items;
}

const SYS = 'You check skill recommendations. A skill is a reusable instruction package for an AI assistant. Given a conversation and one skill, answer YES if the skill is clearly relevant to and would help with what the user is asking for in the latest message (in the context of the conversation), otherwise NO. Answer with one word: YES or NO.';
function ask(conv, it) {
  return new Promise((res) => {
    const p = spawn('claude', ['-p', '--model', 'sonnet', '--system-prompt', SYS, '--tools', ''], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => res(/YES/i.test(out) ? 1 : 0));
    p.stdin.end(`Conversation:\n${conv}\n\nSkill: ${it.name} (${it.repo})${it.desc ? `\nDescription: ${it.desc}` : ''}`);
  });
}

(async () => {
  const cache = fs.existsSync(path.join(__dirname, 'judge-cache.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, 'judge-cache.json'), 'utf8')) : {};
  const jobs = [];
  const files = process.argv.slice(2);
  const data = files.map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')));
  for (const rows of data) for (const r of rows) {
    r.judged = itemsOf(r);
    const conv = [...r.ctx.map((m) => `User (earlier): ${m}`), `User (latest): ${r.p}`].join('\n');
    for (const it of r.judged) {
      it.rule = r.want ? (new RegExp(r.want, 'i').test(`${it.name} ${it.desc}`) ? 1 : 0) : 0;
      const key = `${r.p}|${it.repo}|${it.name}`;
      if (key in cache) it.judge = cache[key];
      else jobs.push({ key, conv, it });
    }
  }
  let i = 0;
  async function worker() { while (i < jobs.length) { const j = jobs[i++]; cache[j.key] = await ask(j.conv, j.it); } }
  await Promise.all(Array.from({ length: 8 }, worker));
  for (const rows of data) for (const r of rows) for (const it of r.judged) it.judge = cache[`${r.p}|${it.repo}|${it.name}`];
  fs.writeFileSync(path.join(__dirname, 'judge-cache.json'), JSON.stringify(cache, null, 1));
  files.forEach((f, k) => fs.writeFileSync(path.join(__dirname, f.replace('.json', '.judged.json')), JSON.stringify(data[k], null, 1)));
  console.log(`judged ${jobs.length} new pairs`);
})();
