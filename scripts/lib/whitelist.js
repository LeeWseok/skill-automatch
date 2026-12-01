'use strict';
// Whitelist loading and the text injected each prompt (F2/F3).
const fs = require('fs');
const path = require('path');
const { detectUpstream } = require('./installed');
const { estimateTokens, truncateToBudget } = require('./tokens');

const ROOT = path.join(__dirname, '..', '..');

function loadWhitelist(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, 'whitelist.json'), 'utf8'));
}

function cardText(wl, id, root = ROOT) {
  const s = wl.skills[id];
  if (!s || !s.card) return '';
  try {
    return fs.readFileSync(path.join(root, s.card), 'utf8').trim();
  } catch (_) {
    return '';
  }
}

// Decide how each skill of a category is applied:
//   "plugin" = the original is installed as an enabled plugin and injects itself -> we inject nothing
//   "skill"  = the original is an installed skill -> one line telling Claude to use it
//   "card"   = not installed -> our short rule card
function resolveSkills(wl, ids, maxSkills, cfgDir, projectDir) {
  return ids
    .filter((id) => wl.skills[id])
    .slice(0, maxSkills)
    .map((id) => {
      const up = wl.skills[id].upstream;
      const d = detectUpstream(up, cfgDir, projectDir);
      if (d.state === 'plugin') return { id, mode: 'plugin', original: up.name };
      if (d.state === 'skill') return { id, mode: 'skill', original: up.skill };
      return { id, mode: 'card' };
    });
}

function fullText(profile, wl, budget, root = ROOT) {
  const parts = [];
  for (const s of profile.skills) {
    if (s.mode === 'card') parts.push(cardText(wl, s.id, root));
    else if (s.mode === 'skill')
      parts.push(`Use the installed \`${s.original}\` skill for this whole session (load it once with the Skill tool); it covers ${s.id}.`);
  }
  for (const name of profile.extra || []) parts.push(`Use the installed \`${name}\` skill where it fits this session's work.`);
  const body = parts.filter(Boolean);
  if (!body.length) return '';
  const text = [`[skill-automatch] Room: ${profile.category}. Apply for the rest of this session:`, ...body].join('\n');
  return truncateToBudget(text, budget);
}

function reminderText(profile) {
  const active = profile.skills.filter((s) => s.mode !== 'plugin').map((s) => s.id);
  const extra = profile.extra || [];
  if (!active.length && !extra.length) return '';
  const names = [...active, ...extra].join(', ');
  return `[skill-automatch] Room: ${profile.category}. Keep applying: ${names} (rules given earlier this session).`;
}

// Returns { text, kind } and updates profile bookkeeping. kind: "full" | "reminder" | "none".
function injectionFor(profile, wl, cfg, root = ROOT) {
  if (!profile.enabled) return { text: '', kind: 'none' };
  const every = cfg.full_every_n_turns;
  const periodic = every > 0 && profile.turns_since_full + 1 >= every;
  if (profile.needs_full || periodic) {
    const text = fullText(profile, wl, cfg.budget_tokens, root);
    if (text) {
      profile.needs_full = false;
      profile.turns_since_full = 0;
      return { text, kind: 'full' };
    }
    return { text: '', kind: 'none' };
  }
  const text = reminderText(profile);
  profile.turns_since_full += 1;
  return text ? { text, kind: 'reminder' } : { text: '', kind: 'none' };
}

module.exports = { loadWhitelist, cardText, resolveSkills, fullText, reminderText, injectionFor, estimateTokens, ROOT };
