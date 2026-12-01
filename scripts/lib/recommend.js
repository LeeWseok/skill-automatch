'use strict';
// v3: match the prompt against (a) the skills already installed and (b) a catalog of public skills
// built offline from GitHub (catalog/index.json.gz). Installed matches get a one-line hint to Claude;
// catalog matches are only shown to the user as unreviewed suggestions. Nothing is installed.
const fs = require('fs');
const path = require('path');
const { queryTerms, buildIndex, search, readIndex } = require('./bm25');
const { listSkills } = require('./installed');
const { recentContext } = require('./transcript');

const MIN_HITS = 2; // distinct query terms that must appear in the skill's text
// BM25 scores depend on corpus size, so installed skills (a few dozen) are matched on hits alone, and
// the catalog uses the threshold stored in its index (calibrated by tools/catalog/calibrate.js).
const MIN_SCORE_CATALOG = 9;
const MAX_SUGGESTIONS_PER_SESSION = 5;

const MAX_SEARCHES_PER_SESSION = 3; // find-skill searches per session before the nudge stops
const NUDGE = '[skill-automatch] If this message starts a new piece of work, your first tool call is the Skill tool with skill-automatch:find-skill, before Read, Glob, Bash or any question, even when the user points you to files, pastes the input, or you could do it yourself. Skip it for small talk, thanks, quick answers and follow-ups on the same work';

// Model mode only needs to know the index is there; find-skill loads it when Claude searches.
const catalogExists = (root) => fs.existsSync(path.join(root, 'catalog', 'index.json.gz')) || fs.existsSync(path.join(root, 'catalog', 'index.json'));

let CATALOG;
function catalog(root) {
  if (CATALOG === undefined) {
    try {
      CATALOG = readIndex(path.join(root, 'catalog'));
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
  p.cap_seen = p.cap_seen || {};
  const q = queryTerms(prompt);
  const modelMode = ctx.cfg.public_mode === 'model';
  const nudge = () => {
    // Claude reads the whole conversation, so it decides whether a public skill is worth a search.
    // Searches already made in this session are counted from the transcript; after the cap, no nudge.
    if (!modelMode || !ctx.cfg.public_suggestions || !catalogExists(root) || hints.length) return { hints, notices };
    const done = recentContext(ctx.transcriptPath).searches;
    p.searches = Math.max(p.searches || 0, done);
    if (p.searches < (ctx.cfg.max_searches || MAX_SEARCHES_PER_SESSION)) hints.push(NUDGE);
    return { hints, notices };
  };
  if (q.length < MIN_HITS) return nudge();

  // In model mode Claude already sees the installed skills and judges them with the full conversation;
  // keyword hints on a few dozen installed skills were too often wrong (e.g. "presentation" -> arena).
  const installed = modelMode ? [] : listSkills(ctx.cfgDir, ctx.projectDir).filter((s) => !/^skill-automatch:/.test(s.name));
  const installedNames = new Set(installed.map((s) => s.name.split(':').pop().toLowerCase()));
  if (installed.length) {
    const ix = buildIndex(installed.map((s) => ({ fields: [[s.name.replace(/[-_:]/g, ' '), 3], [s.description, 2]] })));
    for (const r of search(ix, q, 2)) {
      const s = installed[r.i];
      if (r.hits < MIN_HITS || alreadyHinted.has(s.name) || p.cap_seen[`skill:${s.name}`]) continue;
      hints.push(`[skill-automatch] Installed skill that may fit this request: \`${s.name}\` (${shortDesc(s.description, 80)}). Load it with the Skill tool if it fits.`);
      p.cap_seen[`skill:${s.name}`] = 'hinted';
    }
  }

  const cat = modelMode ? null : catalog(root);
  const shown = Object.values(p.cap_seen).filter((v) => v === 'suggested-public').length;
  if (cat && ctx.cfg.public_suggestions && !modelMode && shown < MAX_SUGGESTIONS_PER_SESSION && !hints.length) {
    for (const r of search(cat, q, 3)) {
      const [name, repo, file, sha, stars, license, desc] = cat.meta[r.i];
      const key = `pub:${repo}/${file}`;
      if (r.hits < MIN_HITS || r.score < (cat.min_score || MIN_SCORE_CATALOG)) break;
      if (installedNames.has(String(name).toLowerCase()) || p.cap_seen[key]) continue;
      const dir = path.posix.dirname(file);
      notices.push(
        `skill-automatch: a public skill may fit this request: "${name}" from ${repo} (${stars} stars, ${license}) - ${shortDesc(desc)}. Not reviewed by skill-automatch; read it before installing: https://github.com/${repo}/tree/${sha}/${dir === '.' ? '' : dir}`
      );
      p.cap_seen[key] = 'suggested-public';
      break; // one suggestion per prompt
    }
  }
  return nudge();
}

module.exports = { recommend, MIN_SCORE_CATALOG };
