#!/usr/bin/env node
'use strict';
// Maintainer tool (never run by the hooks): builds catalog/skills.jsonl from public GitHub repos.
//   1. discover repos with the GitHub search API (via the `gh` CLI), split by star ranges
//   2. keep repos that are not forks/archived and were pushed in the last 12 months. Repos without a
//      detected license are kept too (they are only linked, never copied); --license limits that.
//   3. partial clone each repo (no blobs), list SKILL.md files, check out only those files
//   4. record name, description, path, repo, pinned commit, stars, license
// SKILL.md files are untrusted text: they are parsed as data and never executed.
//
//   node tools/catalog/crawl.js --min-stars 500 [--max-repos 50] [--out catalog/skills.jsonl]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { parseFrontmatter } = require('../../scripts/lib/installed');

const QUERIES = ['topic:agent-skills', 'topic:claude-skills', 'topic:claude-code-skills', 'topic:claude-skill', 'topic:skills topic:claude-code', '"SKILL.md" in:readme'];
const BANDS = [[5000, null], [2000, 4999], [1000, 1999], [500, 999], [300, 499], [200, 299], [150, 199], [100, 149], [50, 99]];

function parseArgs(argv) {
  const a = { minStars: 500, maxRepos: Infinity, out: path.join(__dirname, '..', '..', 'catalog', 'skills.jsonl'), months: 12, concurrency: 6, maxSkillsPerRepo: 300, license: 'any' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--min-stars') a.minStars = Number(v());
    else if (k === '--max-repos') a.maxRepos = Number(v());
    else if (k === '--out') a.out = path.resolve(v());
    else if (k === '--months') a.months = Number(v());
    else if (k === '--concurrency') a.concurrency = Number(v());
    else if (k === '--license') a.license = v(); // any | required | missing
    else throw new Error(`unknown argument ${k}`);
  }
  return a;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ghSearch(q, page) {
  const r = spawnSync('gh', ['api', '-X', 'GET', 'search/repositories', '-f', `q=${q}`, '-f', 'per_page=100', '-f', `page=${page}`], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}

async function discover(a) {
  const repos = new Map();
  for (const q of QUERIES) {
    for (const [lo, hi] of BANDS) {
      if ((hi !== null && hi < a.minStars)) continue;
      const lower = Math.max(lo, a.minStars);
      const stars = hi === null ? `stars:>=${lower}` : `stars:${lower}..${hi}`;
      for (let page = 1; page <= 10; page++) {
        let res;
        for (let tries = 0; ; tries++) {
          try {
            res = ghSearch(`${q} ${stars} fork:false archived:false`, page);
            break;
          } catch (e) {
            if (tries >= 3) throw e;
            await sleep(30000); // search API rate limit
          }
        }
        for (const it of res.items || []) {
          if (!repos.has(it.full_name)) {
            repos.set(it.full_name, {
              repo: it.full_name,
              stars: it.stargazers_count,
              license: it.license ? it.license.spdx_id : null,
              pushed_at: it.pushed_at,
              description: (it.description || '').slice(0, 300),
            });
          }
        }
        await sleep(2200);
        if (!res.items || res.items.length < 100) break;
      }
      process.stderr.write(`  ${q} ${stars}: ${repos.size} repos so far\n`);
    }
  }
  return [...repos.values()];
}

function keep(r, a) {
  const cutoff = Date.now() - a.months * 30 * 86400000;
  const licensed = !!r.license && r.license !== 'NOASSERTION';
  if (a.license === 'required' && !licensed) return false;
  if (a.license === 'missing' && licensed) return false;
  return Date.parse(r.pushed_at) >= cutoff;
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (c) => (out += c));
    p.stderr.on('data', (c) => (err += c));
    const t = setTimeout(() => p.kill('SIGKILL'), opts.timeout || 180000);
    p.on('close', (code) => {
      clearTimeout(t);
      resolve({ code, out, err });
    });
  });
}

async function skillsOf(r, a, tmp) {
  const dir = path.join(tmp, r.repo.replace('/', '__'));
  const git = (...g) => run('git', ['-C', dir, ...g], { timeout: 180000 });
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const c = await run('git', ['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', `https://github.com/${r.repo}.git`, dir], { env, timeout: 180000 });
  if (c.code !== 0) return { error: 'clone failed' };
  try {
    const sha = (await git('rev-parse', 'HEAD')).out.trim();
    const files = (await git('ls-tree', '-r', '--name-only', 'HEAD')).out.split('\n').filter((f) => /(^|\/)SKILL\.md$/.test(f)).slice(0, a.maxSkillsPerRepo);
    if (!files.length) return { sha, skills: [] };
    await git('checkout', '-q', 'HEAD', '--', ...files);
    const skills = [];
    for (const f of files) {
      let text;
      try {
        text = fs.readFileSync(path.join(dir, f), 'utf8').slice(0, 20000);
      } catch (_) {
        continue;
      }
      const fm = parseFrontmatter(text);
      const name = (fm.name || path.basename(path.dirname(f)) || r.repo.split('/')[1]).slice(0, 80);
      const description = [fm.description, fm.when_to_use].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 600);
      if (!description) continue;
      const headings = (text.match(/^#{1,3} .+$/gm) || []).slice(0, 12).map((h) => h.replace(/^#+\s*/, '')).join(' | ').slice(0, 300);
      skills.push({ id: `${r.repo}/${f}`, name, description, headings, path: f, repo: r.repo, sha, stars: r.stars, license: r.license, pushed_at: r.pushed_at });
    }
    return { sha, skills };
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
    } catch (_) {
      /* a leftover temp dir must not stop the crawl */
    }
  }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  // Discovery takes a while (search API rate limits), so its result is cached next to the output.
  const cache = a.out.replace(/\.jsonl$/, '.discovered.json');
  let found;
  if (fs.existsSync(cache) && JSON.parse(fs.readFileSync(cache, 'utf8')).min_stars === a.minStars) {
    found = JSON.parse(fs.readFileSync(cache, 'utf8')).repos;
    process.stderr.write(`using cached discovery: ${found.length} repos\n`);
  } else {
    process.stderr.write(`discovering repos with >= ${a.minStars} stars\n`);
    found = await discover(a);
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, JSON.stringify({ min_stars: a.minStars, at: new Date().toISOString(), repos: found }));
  }
  const repos = found.filter((r) => keep(r, a)).sort((x, y) => y.stars - x.stars).slice(0, a.maxRepos);
  process.stderr.write(`${found.length} repos found, ${repos.length} kept (license: ${a.license}, pushed in ${a.months} months)\n`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-crawl-'));
  fs.mkdirSync(path.dirname(a.out), { recursive: true });
  // Resume: repos already in the partial output are skipped.
  const outTmp = `${a.out}.tmp`;
  const done = new Set();
  if (fs.existsSync(outTmp)) {
    for (const l of fs.readFileSync(outTmp, 'utf8').split('\n')) if (l) done.add(JSON.parse(l).repo);
  } else {
    fs.writeFileSync(outTmp, '');
  }
  const doneList = `${a.out}.done`;
  if (fs.existsSync(doneList)) for (const l of fs.readFileSync(doneList, 'utf8').split('\n')) if (l) done.add(l);
  const todo = repos.filter((r) => !done.has(r.repo));
  process.stderr.write(`${done.size} repos already done, ${todo.length} to go\n`);
  let next = 0;
  let total = 0;
  const reposOut = [];
  async function worker() {
    while (next < todo.length) {
      const r = todo[next++];
      const res = await skillsOf(r, a, tmp);
      reposOut.push({ ...r, sha: res.sha || null, skills: res.skills ? res.skills.length : 0, error: res.error || null });
      for (const s of res.skills || []) fs.appendFileSync(outTmp, JSON.stringify(s) + '\n');
      total += (res.skills || []).length;
      fs.appendFileSync(doneList, r.repo + '\n');
      process.stderr.write(`[${reposOut.length}/${todo.length}] ${r.repo} (${r.stars}): ${res.error || `${(res.skills || []).length} skills`}\n`);
    }
  }
  await Promise.all(Array.from({ length: a.concurrency }, worker));
  fs.renameSync(outTmp, a.out);
  fs.rmSync(doneList, { force: true });
  fs.writeFileSync(a.out.replace(/\.jsonl$/, '.repos.json'), JSON.stringify({ built: new Date().toISOString(), min_stars: a.minStars, months: a.months, repos: reposOut.sort((x, y) => y.stars - x.stars) }, null, 1));
  fs.rmSync(tmp, { recursive: true, force: true });
  process.stderr.write(`done: ${total} skills from ${reposOut.filter((r) => r.skills).length} repos -> ${a.out}\n`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { keep };
