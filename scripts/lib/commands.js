'use strict';
// /room and /match are handled here, inside the UserPromptSubmit hook. The result goes back as
// additionalContext and the skill body only tells Claude to relay it. This avoids a permission
// prompt on every call (a skill's !`cmd` shell injection needs one).
const { CATEGORIES } = require('./classify');
const { listSkills } = require('./installed');
const { resolveSkills, fullText, reminderText } = require('./whitelist');
const { estimateTokens } = require('./tokens');
const profiles = require('./profile');

const CMD_RE = /^\/(?:skill-automatch:)?(room|match)(?:\s+([\s\S]*))?$/i;

function parseCommand(prompt) {
  const m = CMD_RE.exec(String(prompt || '').trim());
  return m ? { cmd: m[1].toLowerCase(), args: (m[2] || '').trim() } : null;
}

function wrap(lines) {
  return ['ROOM-STATUS (skill-automatch output; relay it to the user as is):', ...lines, 'END-ROOM-STATUS'].join('\n');
}

function statusLines(p, ctx) {
  const { wl, cfg } = ctx;
  const lines = [];
  lines.push(`skill-automatch: ${p.enabled ? 'on' : 'off'}`);
  const how = p.provisional ? `provisional, re-checked until prompt ${cfg.retry_until_prompt}` : 'fixed';
  lines.push(`category: ${p.category} (${how})`);
  if (!p.skills.length) lines.push('skills: none for this category');
  for (const s of p.skills) {
    const what =
      s.mode === 'plugin'
        ? `original plugin "${s.original}" is installed and applies itself; skill-automatch injects nothing`
        : s.mode === 'skill'
        ? `installed skill "${s.original}" is used (one-line instruction)`
        : `skill-automatch rule card (~${estimateTokens(require('./whitelist').cardText(wl, s.id))} tokens)`;
    lines.push(`skill: ${s.id} - ${what}`);
  }
  for (const e of p.extra || []) lines.push(`skill: ${e} - added by /match`);
  const full = fullText(p, wl, cfg.budget_tokens);
  const rem = reminderText(p);
  lines.push(
    `injection: ~${estimateTokens(full)} tokens on first use and after compaction, ~${estimateTokens(rem)} tokens per later prompt (cap ${cfg.budget_tokens})`
  );
  const missing = p.skills.filter((s) => s.mode === 'card' && wl.skills[s.id].upstream);
  for (const s of missing) {
    const up = wl.skills[s.id].upstream;
    lines.push(
      `optional: the full original "${up.name}" (${up.license}) is not installed. To install it yourself: ${up.install} (reviewed at commit ${up.sha.slice(0, 12)}; check what you install)`
    );
  }
  const seen = Object.entries(p.cap_seen || {});
  lines.push(`capability tips: ${p.cap_on === false || !ctx.cfg.capabilities ? 'off' : 'on'}${seen.length ? '' : ' (none needed so far)'}`);
  for (const [id, what] of seen) lines.push(`task: ${id} - ${what === 'suggested' ? 'matching skill not installed; install tip shown once' : what}`);
  lines.push('commands: /room set <coding|data|research|writing|general>, /room add|remove <skill>, /room off|on, /room cap on|off, /room reset');
  return lines;
}

function applyCategory(p, cat, ctx) {
  p.category = cat;
  p.skills = resolveSkills(ctx.wl, ctx.wl.categories[cat] || [], ctx.cfg.max_skills, ctx.cfgDir, ctx.projectDir);
  p.needs_full = true;
}

function handleRoom(args, ctx) {
  let p = ctx.profile || profiles.create(ctx.cfg.enabled_default);
  const [sub, val] = args.split(/\s+/);
  const lines = [];
  switch ((sub || '').toLowerCase()) {
    case '':
    case 'status':
      break;
    case 'off':
      p.enabled = false;
      lines.push('changed: skill-automatch is off for this session');
      break;
    case 'on':
      p.enabled = true;
      p.needs_full = true;
      lines.push('changed: skill-automatch is on for this session');
      break;
    case 'set':
      if (!CATEGORIES.includes(val)) {
        lines.push(`error: unknown category "${val || ''}". Use one of ${CATEGORIES.join(', ')}`);
        break;
      }
      p.provisional = false;
      applyCategory(p, val, ctx);
      lines.push(`changed: category set to ${val}`);
      break;
    case 'add': {
      if (!ctx.wl.skills[val]) {
        lines.push(`error: "${val || ''}" is not on the whitelist (${Object.keys(ctx.wl.skills).join(', ')})`);
        break;
      }
      if (p.skills.some((s) => s.id === val)) {
        lines.push(`unchanged: ${val} is already active`);
        break;
      }
      if (p.skills.length >= ctx.cfg.max_skills) {
        lines.push(`error: at most ${ctx.cfg.max_skills} skills per session; remove one first`);
        break;
      }
      p.skills.push(...resolveSkills(ctx.wl, [val], 1, ctx.cfgDir, ctx.projectDir));
      p.provisional = false;
      p.needs_full = true;
      lines.push(`changed: added ${val}`);
      break;
    }
    case 'remove': {
      const before = p.skills.length + p.extra.length;
      p.skills = p.skills.filter((s) => s.id !== val);
      p.extra = p.extra.filter((e) => e !== val);
      p.provisional = false;
      lines.push(before === p.skills.length + p.extra.length ? `unchanged: ${val || ''} was not active` : `changed: removed ${val}`);
      break;
    }
    case 'cap':
      if (val !== 'on' && val !== 'off') {
        lines.push('error: use /room cap on or /room cap off');
        break;
      }
      p.cap_on = val === 'on';
      lines.push(`changed: capability skill tips are ${val} for this session`);
      break;
    case 'reset':
      p = profiles.create(ctx.cfg.enabled_default);
      lines.push('changed: room reset; the next prompts are classified again');
      break;
    default:
      lines.push(`error: unknown subcommand "${sub}"`);
  }
  return { profile: p, text: wrap([...lines, ...statusLines(p, ctx)]) };
}

const STOP = new Set(
  'the a an and or for to of in on with my this that is are be it want need use using skill skills please help me i we can could would should something some any 스킬 좀 해줘 있으면 좋겠다 필요해 원해'.split(' ')
);

function terms(text) {
  const out = new Set();
  for (const w of String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!w || STOP.has(w)) continue;
    if (/^[\x00-\x7f]+$/.test(w) ? w.length >= 3 : w.length >= 2) out.add(w);
  }
  return [...out];
}

function rankSkills(query, skills) {
  const q = terms(query);
  if (!q.length) return [];
  return skills
    .filter((s) => !/^skill-automatch:/.test(s.name))
    .map((s) => {
      const hay = `${s.name} ${s.description}`.toLowerCase();
      const words = new Set(hay.split(/[^\p{L}\p{N}]+/u));
      // ASCII terms must match a whole word (plural ok); Korean terms match as substrings.
      const hit = (t) => (/^[\x00-\x7f]+$/.test(t) ? words.has(t) || words.has(`${t}s`) || (t.endsWith('s') && words.has(t.slice(0, -1))) : hay.includes(t));
      const hits = q.filter(hit).length;
      return { ...s, hits, score: hits / q.length, terms: q.length };
    })
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.score - a.score || b.hits - a.hits);
}

function handleMatch(args, ctx) {
  const p = ctx.profile || profiles.create(ctx.cfg.enabled_default);
  const query = args || '';
  const ranked = query ? rankSkills(query, listSkills(ctx.cfgDir, ctx.projectDir)) : [];
  const lines = [`query: ${query || '(none: use the conversation)'}`];
  const best = ranked[0];
  // Strong = at least two query terms hit, or the whole query is a single term that hits.
  const strong = best && (best.hits >= 2 || (best.terms === 1 && best.hits === 1));
  if (strong) {
    if (!p.extra.includes(best.name)) {
      p.extra = [...p.extra, best.name].slice(-ctx.cfg.max_skills);
      p.needs_full = true;
    }
    lines.push(`applied: installed skill "${best.name}" (${best.source}) is now used for this session`);
    for (const r of ranked.slice(1, 3)) lines.push(`also close: ${r.name} (${r.source})`);
    lines.push('undo: /room remove ' + best.name);
  } else {
    lines.push(query ? 'no installed skill matches the query well enough; nothing was applied' : 'no query given; nothing was applied');
    lines.push(
      'catalog search: run the skill-automatch:find-skill skill now. Base its English keywords on what the user is working on in this conversation (and the query, if any). Show the best 1-3 results as unreviewed suggestions with repository, stars, link and the install command the user can run themselves. If an installed skill in your skill list fits better, say so. Never install anything.'
    );
  }
  return { profile: p, text: wrap([...lines, ...statusLines(p, ctx)]) };
}

module.exports = { parseCommand, handleRoom, handleMatch, rankSkills, terms };
