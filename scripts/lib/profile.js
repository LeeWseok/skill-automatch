'use strict';
// Per-session profile. Stores labels only, never prompt text:
// { v, category, provisional, prompts, skills, extra, enabled, needs_full, turns_since_full,
//   cap_on, cap_seen: { <intent id>: "used <skill>" | "suggested" }, created_at, updated_at }
const fs = require('fs');
const path = require('path');
const { readJson, writeJsonAtomic, dataDir } = require('./io');

function safeId(id) {
  const s = String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  return s || null;
}

function profilePath(sessionId, dir = dataDir()) {
  const id = safeId(sessionId);
  return id ? path.join(dir, 'sessions', `${id}.json`) : null;
}

function load(sessionId, dir) {
  const f = profilePath(sessionId, dir);
  if (!f) return null;
  const p = readJson(f, null);
  return p && p.v === 1 ? p : null;
}

function save(sessionId, profile, dir) {
  const f = profilePath(sessionId, dir);
  if (!f) return;
  profile.updated_at = new Date().toISOString();
  writeJsonAtomic(f, profile);
}

function create(enabledDefault) {
  const now = new Date().toISOString();
  return {
    v: 1,
    category: 'general',
    provisional: true,
    prompts: 0,
    skills: [],
    extra: [],
    enabled: enabledDefault,
    needs_full: false,
    turns_since_full: 0,
    cap_on: true,
    cap_seen: {},
    created_at: now,
    updated_at: now,
  };
}

// Delete profiles older than ttlDays. Called occasionally, never required for correctness.
function cleanup(ttlDays, dir = dataDir()) {
  const sdir = path.join(dir, 'sessions');
  const cutoff = Date.now() - ttlDays * 86400000;
  let names = [];
  try {
    names = fs.readdirSync(sdir);
  } catch (_) {
    return;
  }
  for (const n of names) {
    const f = path.join(sdir, n);
    try {
      if (fs.statSync(f).mtimeMs < cutoff) fs.unlinkSync(f);
    } catch (_) {
      /* ignore */
    }
  }
}

module.exports = { load, save, create, cleanup, profilePath, safeId };
