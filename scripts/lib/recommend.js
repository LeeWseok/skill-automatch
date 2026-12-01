'use strict';
// v3: match the prompt against (a) the skills already installed and (b) a catalog of public skills
// built offline from GitHub (catalog/index.json). Installed matches get a one-line hint to Claude;
// catalog matches are only shown to the user as unreviewed suggestions. Nothing is installed.
const fs = require('fs');
const path = require('path');
const { queryTerms, buildIndex, search } = require('./bm25');
const { listSkills } = require('./installed');

const MIN_HITS = 2; // distinct query terms that must appear in the skill's text
// BM25 scores depend on corpus size, so installed skills (a few dozen) are matched on hits alone, and
// the catalog uses the threshold stored in its index (calibrated by tools/catalog/calibrate.js).
const MIN_SCORE_CATALOG = 9;
const MAX_SUGGESTIONS_PER_SESSION = 5;

let CATALOG;
function catalog(root) {
  if (CATALOG === undefined) {
    try {
      CATALOG = JSON.parse(fs.readFileSync(path.join(root, 'catalog', 'index.json'), 'utf8'));
    } catch (_) {
      CATALOG = null;
    }
  }
  return CATALOG;
}

function shortDesc(s, n = 90) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

// Returns { hints: [text for Claude], notices: [text for the user] } and records what was shown in p.cap_seen.
function recommend(prompt, p, ctx, root, alreadyHinted = new Set()) {
  const hints = [];
  const notices = [];
  const q = queryTerms(prompt);
  if (q.length < MIN_HITS) return { hints, notices };
  p.cap_seen = p.cap_seen || {};

  const installed = listSkills(ctx.cfgDir, ctx.projectDir).filter((s) => !/^room-router:/.test(s.name));
  const installedNames = new Set(installed.map((s) => s.name.split(':').pop().toLowerCase()));
  if (installed.length) {
    const ix = buildIndex(installed.map((s) => ({ fields: [[s.name.replace(/[-_:]/g, ' '), 3], [s.description, 2]] })));
    for (const r of search(ix, q, 2)) {
      const s = installed[r.i];
      if (r.hits < MIN_HITS || alreadyHinted.has(s.name) || p.cap_seen[`skill:${s.name}`]) continue;
      hints.push(`[room-router] Installed skill that may fit this request: \`${s.name}\` (${shortDesc(s.description, 80)}). Load it with the Skill tool if it fits.`);
      p.cap_seen[`skill:${s.name}`] = 'hinted';
    }
  }

  const cat = catalog(root);
  const shown = Object.values(p.cap_seen).filter((v) => v === 'suggested-public').length;
  if (cat && ctx.cfg.public_suggestions && shown < MAX_SUGGESTIONS_PER_SESSION && !hints.length) {
    for (const r of search(cat, q, 3)) {
      const [name, repo, file, sha, stars, license, desc] = cat.meta[r.i];
      const key = `pub:${repo}/${file}`;
      if (r.hits < MIN_HITS || r.score < (cat.min_score || MIN_SCORE_CATALOG)) break;
      if (installedNames.has(String(name).toLowerCase()) || p.cap_seen[key]) continue;
      const dir = path.posix.dirname(file);
      notices.push(
        `room-router: a public skill may fit this request: "${name}" from ${repo} (${stars} stars, ${license}) - ${shortDesc(desc)}. Not reviewed by room-router; read it before installing: https://github.com/${repo}/tree/${sha}/${dir === '.' ? '' : dir}`
      );
      p.cap_seen[key] = 'suggested-public';
      break; // one suggestion per prompt
    }
  }
  return { hints, notices };
}

module.exports = { recommend, MIN_SCORE_CATALOG };
