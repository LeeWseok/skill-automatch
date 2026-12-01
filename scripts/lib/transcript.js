'use strict';
// Reads the recent conversation from Claude Code's transcript (the hook's transcript_path) so that
// matching can use context, not only the latest message. Read-only; nothing is stored.
const fs = require('fs');

const TAIL_BYTES = 256 * 1024;

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content) || content.some((b) => b && b.type === 'tool_result')) return '';
  return content.filter((b) => b && b.type === 'text').map((b) => b.text).join(' ');
}

// { prompts: [up to n earlier user messages, oldest first], title: Claude Code's auto title or '',
//   searches: find-skill searches seen in the tail }
function readTail(file) {
  if (!file) return '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const len = Math.min(size, TAIL_BYTES);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      return buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch (_) {
    return '';
  }
}

// find.js calls that are searches. A pick (`find.js --pick n`) and the pick hint that every search
// prints also name find.js, so they are subtracted.
function countSearches(text) {
  const all = (text.match(/find-skill\/find\.js/g) || []).length;
  const picks = (text.match(/find-skill\/find\.js(?:\\")?\s+--pick/g) || []).length;
  return Math.max(0, all - picks);
}

function recentContext(file, n = 2) {
  const out = { prompts: [], title: '', searches: 0 };
  const text = readTail(file);
  if (!text) return out;
  out.searches = countSearches(text);
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0 && (out.prompts.length < n || !out.title); i--) {
    const l = lines[i];
    if (!l || l[0] !== '{') continue;
    let e;
    try {
      e = JSON.parse(l);
    } catch (_) {
      continue; // first line of the tail may be cut
    }
    if (!out.title && e.type === 'ai-title' && typeof e.aiTitle === 'string') out.title = e.aiTitle.slice(0, 200);
    if (out.prompts.length < n && e.type === 'user' && !e.isMeta && e.message) {
      const t = textOf(e.message.content).trim();
      if (t && !t.startsWith('<')) out.prompts.unshift(t.slice(0, 1000));
    }
  }
  return out;
}

// What happened since the user's latest message: the skill Claude picked with `find.js --pick n`
// (the matching line of the search output before it, and the language it named), and whether
// Claude's replies already contain a skill link.
const RESULT_LINE = /^(\d)\. (.+?) \(([^,()\s]+), (\d+) stars, [^)]*\): .* (https:\/\/github\.com\/\S+\/tree\/[0-9a-f]+\S*)$/;

function currentTurn(file) {
  const out = { picked: null, lang: 'en', mentioned: false };
  const text = readTail(file);
  if (!text) return out;
  const entries = [];
  for (const l of text.split('\n')) {
    if (!l || l[0] !== '{') continue;
    try {
      entries.push(JSON.parse(l));
    } catch (_) {
      /* first line of the tail may be cut */
    }
  }
  let start = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.type === 'user' && !e.isMeta && e.message && textOf(e.message.content).trim() && !textOf(e.message.content).trim().startsWith('<')) {
      start = i + 1;
      break;
    }
  }
  const searchIds = new Set();
  let lastResults = [];
  for (const e of entries.slice(start)) {
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const b of content) {
      if (!b) continue;
      if (e.type === 'assistant' && b.type === 'tool_use') {
        const cmd = b.input && typeof b.input.command === 'string' ? b.input.command : '';
        if (!/find-skill\/find\.js/.test(cmd)) continue;
        const m = /--pick\s+(\d+)/.exec(cmd);
        if (m) {
          const n = Number(m[1]);
          const lang = (/--lang\s+([a-z]{2})\b/.exec(cmd) || [])[1] || 'en';
          const line = n > 0 ? lastResults.find((r) => r.n === n) : null;
          out.picked = line || null;
          out.lang = lang;
        } else searchIds.add(b.id);
      }
      if (e.type === 'assistant' && b.type === 'text' && /github\.com\/\S+\/tree\//.test(b.text || '')) out.mentioned = true;
      if (e.type === 'user' && b.type === 'tool_result' && searchIds.has(b.tool_use_id)) {
        const r = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((c) => (c && c.text) || '').join('\n') : '';
        lastResults = [];
        for (const l of r.split('\n')) {
          const x = RESULT_LINE.exec(l.trim());
          if (x) lastResults.push({ n: Number(x[1]), name: x[2], repo: x[3], stars: Number(x[4]), url: x[5] });
        }
      }
    }
  }
  return out;
}

module.exports = { recentContext, currentTurn };
