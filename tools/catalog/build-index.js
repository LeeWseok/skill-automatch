#!/usr/bin/env node
'use strict';
// Turns catalog/skills.jsonl (from crawl.js) into:
//   catalog/catalog.json  readable catalog: one entry per skill with its keywords
//   catalog/index.json.gz compact BM25 index the hook loads (gzipped) (no network at run time)
//
//   node tools/catalog/build-index.js [catalog/skills.jsonl ...]
const fs = require('fs');
const path = require('path');
const { terms, buildIndex, writeIndex } = require('../../scripts/lib/bm25');

const DIR = path.join(__dirname, '..', '..', 'catalog');

function main() {
  const srcs = process.argv.length > 2 ? process.argv.slice(2) : [path.join(DIR, 'skills.jsonl')];
  const rows = srcs.flatMap((src) => fs.readFileSync(src, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  // Skills their authors asked to leave out: one "owner/repo" or "owner/repo/path/to/skill" per line.
  const exclude = fs.existsSync(path.join(DIR, 'exclude.txt'))
    ? fs.readFileSync(path.join(DIR, 'exclude.txt'), 'utf8').split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'))
    : [];
  const excluded = (r) => exclude.some((e) => e === r.repo.toLowerCase() || `${r.repo}/${path.posix.dirname(r.path)}`.toLowerCase().startsWith(e));
  for (let i = rows.length - 1; i >= 0; i--) if (excluded(rows[i])) rows.splice(i, 1);
  // No license detected on the repo: the skill is still linked, with a warning instead of a license id.
  for (const r of rows) if (!r.license || r.license === 'NOASSERTION') r.license = 'license not stated';
  // The same skill is often copied into many repos: keep the copy from the most-starred repo.
  const best = new Map();
  // Skills under a dot folder (.claude/, .agents/, .cursor/ ...) are usually a project's own tooling
  // or mirrored copies for other agents, not skills meant for reuse.
  // Test fixtures and examples inside a repo are not skills meant for use.
  for (const r of rows.filter((x) => !/(^|\/)\.[^/]+\//.test(x.path) && !/(^|\/)(tests?|fixtures?|__tests__|testdata)\//i.test(x.path))) {
    const key = `${r.name.toLowerCase()}|${r.description.toLowerCase().slice(0, 200)}`;
    const cur = best.get(key);
    if (!cur || r.stars > cur.stars) best.set(key, r);
  }
  // Translated copies of one skill in the same repo (same name, other language): keep the one whose
  // description is most Latin-script, since search keywords are English.
  const latin = (t) => (t.match(/[\x20-\x7e]/g) || []).length / Math.max(1, t.length);
  const perRepo = new Map();
  for (const r of best.values()) {
    const k = `${r.repo}|${r.name}`.toLowerCase();
    const cur = perRepo.get(k);
    if (!cur || latin(r.description) > latin(cur.description)) perRepo.set(k, r);
  }
  const skills = [...perRepo.values()].sort((a, b) => b.stars - a.stars);
  const docs = skills.map((s) => ({ fields: [[s.name.replace(/[-_:]/g, ' '), 3], [s.description, 2], [s.headings || '', 1]] }));
  const index = buildIndex(docs);

  // Keywords: the skill's terms ranked by tf-idf.
  const df = {};
  for (const [t, p] of Object.entries(index.post)) df[t] = p.length / 2;
  const catalog = skills.map((s) => {
    const tf = {};
    for (const [text, w] of [[s.name.replace(/[-_:]/g, ' '), 3], [s.description, 2], [s.headings || '', 1]]) for (const t of terms(text)) tf[t] = (tf[t] || 0) + w;
    const keywords = Object.entries(tf)
      .map(([t, f]) => [t, f * Math.log(skills.length / (df[t] || 1))])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([t]) => t);
    return { name: s.name, description: s.description, keywords, repo: s.repo, path: s.path, sha: s.sha, stars: s.stars, license: s.license, pushed_at: s.pushed_at };
  });

  // Drop terms that appear in more than 15% of skills: they carry little signal and bloat the index.
  const maxDf = Math.max(50, skills.length * 0.15);
  for (const t of Object.keys(index.post)) if (index.post[t].length / 2 > maxDf) delete index.post[t];

  const meta = skills.map((s) => [s.name, s.repo, s.path, s.sha.slice(0, 12), s.stars, s.license, s.description.slice(0, 160)]);
  fs.writeFileSync(path.join(DIR, 'catalog.json'), JSON.stringify({ built: new Date().toISOString(), source_rows: rows.length, skills: catalog }, null, 1));
  writeIndex(DIR, { v: 1, built: new Date().toISOString(), meta, n: index.n, avgdl: index.avgdl, dl: index.dl, post: index.post });
  const size = fs.statSync(path.join(DIR, 'index.json.gz')).size;
  console.log(`${rows.length} rows -> ${skills.length} unique skills; index ${(size / 1e6).toFixed(1)} MB`);
}

if (require.main === module) main();
