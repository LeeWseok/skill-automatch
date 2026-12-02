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
  const all = (text.match(/find-skill(?:\/|\\+)find\.js/g) || []).length;
  const picks = (text.match(/find-skill(?:\/|\\+)find\.js(?:\\")?\s+--pick/g) || []).length;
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

// Lines written since the user's latest real message, oldest first, read backwards in chunks so that
// a long turn (a PDF or an image read after the search can add megabytes) never hides the search.
// Only lines that can matter are kept: find.js calls and results, and text with a GitHub link.
const CHUNK = 1024 * 1024;
const MAX_TURN_BYTES = 64 * 1024 * 1024;
const USER = Buffer.from('"type":"user"');
const TOOL_RESULT = Buffer.from('"tool_result"');
const FIND = Buffer.from('find.js');
const LINK = Buffer.from('github.com/');

function isRealUser(e) {
  if (!e || e.type !== 'user' || e.isMeta || !e.message) return false;
  const t = textOf(e.message.content).trim();
  return !!t && !t.startsWith('<');
}

function turnLines(file) {
  const kept = [];
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    let pos = fs.fstatSync(fd).size;
    const stopAt = Math.max(0, pos - MAX_TURN_BYTES);
    let carry = Buffer.alloc(0);
    while (pos > stopAt) {
      const len = Math.min(CHUNK, pos - stopAt);
      pos -= len;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, pos);
      const data = carry.length ? Buffer.concat([buf, carry]) : buf;
      let end = data.length;
      for (;;) {
        const nl = end > 0 ? data.lastIndexOf(10, end - 1) : -1;
        if (nl < 0 && pos > stopAt) {
          carry = data.subarray(0, end); // first line of this chunk may continue in the previous one
          break;
        }
        const line = data.subarray(nl + 1, end);
        if (line.length && line[0] === 123) {
          if (line.includes(USER) && !line.includes(TOOL_RESULT)) {
            let e = null;
            try {
              e = JSON.parse(line.toString('utf8'));
            } catch (_) {
              /* ignore */
            }
            if (isRealUser(e)) return kept.reverse();
          }
          if (line.includes(FIND) || line.includes(LINK)) kept.push(line.toString('utf8'));
        }
        if (nl < 0) break;
        end = nl;
      }
    }
  } catch (_) {
    /* fail-open */
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) { /* ignore */ }
  }
  return kept.reverse();
}

function currentTurn(file) {
  const out = { picked: null, lang: 'en', mentioned: false };
  if (!file) return out;
  const entries = [];
  for (const l of turnLines(file)) {
    try {
      entries.push(JSON.parse(l));
    } catch (_) {
      /* skip */
    }
  }
  const start = 0;
  const searchIds = new Set();
  let lastResults = [];
  for (const e of entries.slice(start)) {
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const b of content) {
      if (!b) continue;
      if (e.type === 'assistant' && b.type === 'tool_use') {
        const cmd = b.input && typeof b.input.command === 'string' ? b.input.command : '';
        if (!/find-skill[\\/]+find\.js/.test(cmd)) continue;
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
