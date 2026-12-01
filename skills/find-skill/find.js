#!/usr/bin/env node
'use strict';
// Searches skill-automatch's offline catalog of public skills (catalog/index.json.gz). No network.
//   node find.js "english keywords describing the task"
const path = require('path');
const { queryTerms, search, readIndex } = require('../../scripts/lib/bm25');

function main() {
  const q = process.argv.slice(2).join(' ').slice(0, 300);
  if (!q.trim()) return console.log('usage: node find.js "<english keywords>"');
  let ix;
  try {
    ix = readIndex(path.join(__dirname, '..', '..', 'catalog'));
  } catch (_) {
    return console.log('skill-automatch catalog not found');
  }
  // BM25 first, then a small bonus for stars so well-used copies of a skill rank higher.
  // The same skill often appears several times in one repo (translations, mirrors): keep one per repo and name.
  const seen = new Set();
  const hits = search(ix, queryTerms(q), 40)
    .filter((h) => h.hits >= 2)
    .map((h) => ({ ...h, rank: h.score + 4 * Math.log10(Math.max(1, ix.meta[h.i][4])) }))
    .sort((a, b) => b.rank - a.rank)
    .filter((h) => {
      const k = `${ix.meta[h.i][1]}|${ix.meta[h.i][0]}`.toLowerCase();
      return !seen.has(k) && seen.add(k);
    })
    .slice(0, 5);
  if (!hits.length) return console.log('no matching public skill');
  for (const h of hits) {
    const [name, repo, file, sha, stars, license, desc] = ix.meta[h.i];
    const dir = path.posix.dirname(file);
    console.log(`- ${name} (${repo}, ${stars} stars, ${license}): ${desc.length > 110 ? desc.slice(0, 109) + '…' : desc} https://github.com/${repo}/tree/${sha}/${dir}`);
  }
}

main();
