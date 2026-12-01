'use strict';
// Core of the hooks, as pure-ish functions so tests can call them with sample JSON.
const { classify } = require('./classify');
const profiles = require('./profile');
const { loadConfig, dataDir, configDir } = require('./io');
const { loadWhitelist, resolveSkills, injectionFor, fullText, ROOT } = require('./whitelist');
const { parseCommand, handleRoom, handleMatch } = require('./commands');
const { detectIntents } = require('./intents');
const { findSkill } = require('./installed');
const { truncateToBudget } = require('./tokens');
const { recommend } = require('./recommend');
const { currentTurn } = require('./transcript');
const fs = require('fs');
const path = require('path');

function loadCapabilities(root = ROOT) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'capabilities.json'), 'utf8'));
  } catch (_) {
    return { intents: {} };
  }
}

// v2: for each capability intent in this prompt, a one-line hint when a matching skill is installed,
// or a user-only notice (once per session and intent) when it is not. Only intent ids are stored.
function capabilityFor(prompt, p, ctx, root = ROOT) {
  const hints = [];
  const notices = [];
  if (!ctx.cfg.capabilities || p.cap_on === false || !p.enabled) return { hints, notices };
  const cat = ctx.caps.intents || {};
  p.cap_seen = p.cap_seen || {};
  for (const id of detectIntents(prompt)) {
    const it = cat[id];
    if (!it) continue;
    const name = findSkill(it.skills, ctx.cfgDir, ctx.projectDir);
    if (name) {
      hints.push(`[skill-automatch] This task fits the installed \`${name}\` skill. Load it with the Skill tool before you start.`);
      p.cap_seen[id] = `used ${name}`;
    } else if (!p.cap_seen[id]) {
      const c = it.candidate;
      notices.push(
        `skill-automatch: this looks like a ${it.label} task. The "${c.name}" skill (${c.repo}, ${c.license}, reviewed at commit ${c.sha.slice(0, 7)}) can help, but it is not installed. To install it yourself: ${c.install}. Note: ${c.caution}. skill-automatch never installs anything. Turn these tips off with /room cap off.`
      );
      p.cap_seen[id] = 'suggested';
    }
  }
  // v3: unless an installed skill was already pointed to, match the public catalog too. A reviewed
  // skill that is not installed only gets the user notice, so Claude still searches for alternatives.
  if (!hints.length) {
    const r = recommend(prompt, p, ctx, root);
    hints.push(...r.hints);
    notices.push(...r.notices);
  }
  return { hints, notices };
}

function context(input, opts = {}) {
  const dDir = opts.dataDir || dataDir();
  return {
    dDir,
    cfg: loadConfig(dDir),
    wl: loadWhitelist(opts.root || ROOT),
    caps: loadCapabilities(opts.root || ROOT),
    cfgDir: opts.configDir || configDir(),
    projectDir: process.env.CLAUDE_PROJECT_DIR || input.cwd || '',
    transcriptPath: typeof input.transcript_path === 'string' ? input.transcript_path : '',
  };
}

// UserPromptSubmit. Returns { text, notice }: text goes to Claude, notice to the user only.
function onPrompt(input, opts = {}) {
  const none = { text: '', notice: '' };
  const sid = input && input.session_id;
  if (!sid || typeof input.prompt !== 'string') return none;
  const ctx = context(input, opts);
  ctx.profile = profiles.load(sid, ctx.dDir);
  const prompt = input.prompt;

  const cmd = parseCommand(prompt);
  if (cmd) {
    const res = cmd.cmd === 'room' ? handleRoom(cmd.args, ctx) : handleMatch(cmd.args, ctx);
    profiles.save(sid, res.profile, ctx.dDir);
    return { text: res.text, notice: '' };
  }

  const p = ctx.profile || profiles.create(ctx.cfg.enabled_default);
  const isSlash = prompt.trim().startsWith('/');
  if (p.provisional && !isSlash) {
    p.prompts += 1;
    const r = classify(prompt); // the prompt text is used here only, never stored
    if (r.confident || p.prompts >= ctx.cfg.retry_until_prompt) {
      p.provisional = false;
      p.category = r.category;
      p.skills = resolveSkills(ctx.wl, ctx.wl.categories[r.category] || [], ctx.cfg.max_skills, ctx.cfgDir, ctx.projectDir);
      p.needs_full = p.skills.length > 0;
    }
  }
  const cap = isSlash ? { hints: [], notices: [] } : capabilityFor(prompt, p, ctx, opts.root || ROOT);
  const inj = injectionFor(p, ctx.wl, ctx.cfg, opts.root || ROOT);
  profiles.save(sid, p, ctx.dDir);
  if (Math.random() < 0.02) profiles.cleanup(ctx.cfg.profile_ttl_days, ctx.dDir);
  const text = [...cap.hints, inj.text].filter(Boolean).join('\n');
  return { text: truncateToBudget(text, ctx.cfg.budget_tokens), notice: cap.notices.join('\n') };
}

// SessionStart with source "compact": re-inject the full rules right after compaction.
function onCompact(input, opts = {}) {
  const sid = input && input.session_id;
  if (!sid) return '';
  const ctx = context(input, opts);
  const p = profiles.load(sid, ctx.dDir);
  if (!p || !p.enabled) return '';
  const text = fullText(p, ctx.wl, ctx.cfg.budget_tokens, opts.root || ROOT);
  p.needs_full = false;
  p.turns_since_full = 0;
  profiles.save(sid, p, ctx.dDir);
  return text;
}

// Stop. Model mode only. After searching, Claude records its choice with `find.js --pick n`. Claude
// often forgot to write the suggestion by the end of a long turn, and asking it again made it repeat its
// answer, so the hook shows the picked skill itself, as a one-line notice to the user (Claude does not
// see it). Nothing is shown when Claude picked none or already wrote a skill link.
const NOTICE = {
  en: 'skill-automatch: a public skill that may fit this task: {s}. Not reviewed by skill-automatch; nothing was installed. {u}',
  ko: 'skill-automatch: 이 작업에 맞을 수 있는 공개 스킬: {s}. skill-automatch가 검토하지 않았고, 설치한 것은 없습니다. {u}',
  ja: 'skill-automatch: この作業に合いそうな公開スキル: {s}。skill-automatch は内容を確認しておらず、何もインストールしていません。 {u}',
  zh: 'skill-automatch：可能适合这项任务的公开技能：{s}。skill-automatch 未审查该技能，也没有安装任何内容。 {u}',
  es: 'skill-automatch: una skill pública que puede servir para esta tarea: {s}. skill-automatch no la ha revisado y no se instaló nada. {u}',
  de: 'skill-automatch: ein öffentlicher Skill, der zu dieser Aufgabe passen könnte: {s}. Nicht von skill-automatch geprüft; nichts wurde installiert. {u}',
  fr: "skill-automatch : un skill public qui pourrait convenir à cette tâche : {s}. Non vérifié par skill-automatch ; rien n'a été installé. {u}",
  pt: 'skill-automatch: uma skill pública que pode servir para esta tarefa: {s}. Não revisada pelo skill-automatch; nada foi instalado. {u}',
  it: 'skill-automatch: una skill pubblica che potrebbe servire per questa attività: {s}. Non verificata da skill-automatch; non è stato installato nulla. {u}',
};
const clean = (t, n) => String(t).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n);

// Returns the notice for the user, or '' for none.
function onStop(input, opts = {}) {
  const sid = input && input.session_id;
  if (!sid || input.stop_hook_active) return '';
  const ctx = context(input, opts);
  if (ctx.cfg.public_mode !== 'model' || !ctx.cfg.public_suggestions || !ctx.cfg.capabilities) return '';
  const p = profiles.load(sid, ctx.dDir);
  if (p && p.cap_on === false) return '';
  const t = currentTurn(ctx.transcriptPath);
  if (!t.picked || t.mentioned) return '';
  // The link goes last, with no punctuation after it, so terminals keep it clickable.
  const s = `${clean(t.picked.name, 80)} (${clean(t.picked.repo, 100)}, ★${t.picked.stars.toLocaleString('en-US')})`;
  return (NOTICE[t.lang] || NOTICE.en).replace('{s}', s).replace('{u}', clean(t.picked.url, 300));
}

module.exports = { onPrompt, onCompact, onStop, loadCapabilities };
