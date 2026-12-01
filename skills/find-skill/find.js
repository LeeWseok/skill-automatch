#!/usr/bin/env node
'use strict';
// Searches skill-automatch's offline catalog of public skills (catalog/index.json.gz). No network.
//   node find.js "english keywords describing the task"
//   node find.js --install "english keywords"   also print a command the user can run to install each result
//   node find.js --pick <n> --lang <code>        record Claude's choice (0 = none); the Stop hook shows it
const path = require('path');
const { queryTerms, search, readIndex } = require('../../scripts/lib/bm25');

const LANGS = ['en', 'ko', 'ja', 'zh', 'es', 'de', 'fr', 'pt', 'it'];

// A command the user can run to copy one skill folder into ~/.claude/skills. Printed, never run.
function installCommand(name, repo, dir) {
  const safe = (t) => String(t).replace(/[^A-Za-z0-9._/-]/g, '');
  const n = safe(name).replace(/\//g, '-') || 'skill';
  const tmp = `/tmp/skill-automatch-${n}`;
  if (dir === '.') return `mkdir -p ~/.claude/skills && git clone --depth 1 https://github.com/${safe(repo)}.git ~/.claude/skills/${n}`;
  return `mkdir -p ~/.claude/skills && git clone --depth 1 --filter=blob:none --sparse https://github.com/${safe(repo)}.git ${tmp} && git -C ${tmp} sparse-checkout set --no-cone '/${safe(dir)}/' && cp -R ${tmp}/${safe(dir)} ~/.claude/skills/${n}`;
}

function pick(args) {
  const n = Number(args[args.indexOf('--pick') + 1]);
  if (!Number.isInteger(n) || n < 0 || n > 5) return console.log('usage: node find.js --pick <0-5> --lang <code>');
  if (n === 0) return console.log('Noted: no skill suggested. Continue with the task.');
  console.log('Noted. skill-automatch will show this skill to the user in one line after your reply. Continue with the task; you do not need to mention it yourself.');
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--pick')) return pick(args);
  const install = args.includes('--install');
  const q = args.filter((a) => a !== '--install').join(' ').slice(0, 300);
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
  const qt = queryTerms(q);
  const hits = search(ix, qt, 40)
    .filter((h) => h.hits >= Math.min(2, qt.length))
    .map((h) => ({ ...h, rank: h.score + 4 * Math.log10(Math.max(1, ix.meta[h.i][4])) }))
    .sort((a, b) => b.rank - a.rank)
    .filter((h) => {
      const k = `${ix.meta[h.i][1]}|${ix.meta[h.i][0]}`.toLowerCase();
      return !seen.has(k) && seen.add(k);
    })
    .slice(0, 5);
  if (!hits.length) return console.log('no matching public skill');
  hits.forEach((h, k) => {
    const [name, repo, file, sha, stars, license, desc] = ix.meta[h.i];
    const dir = path.posix.dirname(file);
    console.log(`${k + 1}. ${name} (${repo}, ${stars} stars, ${license}): ${desc.length > 110 ? desc.slice(0, 109) + '…' : desc} https://github.com/${repo}/tree/${sha}${dir === '.' ? '' : '/' + dir}`);
    if (install) console.log(`   install yourself after reviewing it: ${installCommand(name, repo, dir)}`);
  });
  if (install) return;
  // Inside Claude Code the plugin's Stop hook shows the pick to the user; other agents say it themselves.
  if (!process.env.CLAUDECODE) return console.log('\nIf one of these clearly fits the user\'s task, tell the user in one line (name, repository, stars, link; not reviewed, nothing installed). Never install it yourself.');
  console.log(`\nNow run: node "${__filename}" --pick <number> --lang <${LANGS.join('|')}>`);
  console.log('Use the number of the result that best fits the kind of work the user asked for, even if you can do the task without it (0 only if none fits that kind of work), and the user\'s language. Run it once, then continue with the task.');
}

main();
