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
function recentContext(file, n = 2) {
  const out = { prompts: [], title: '', searches: 0 };
  if (!file) return out;
  let buf;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const len = Math.min(size, TAIL_BYTES);
      buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
    } finally {
      fs.closeSync(fd);
    }
  } catch (_) {
    return out;
  }
  const text = buf.toString('utf8');
  out.searches = (text.match(/find-skill\/find\.js/g) || []).length;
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

module.exports = { recentContext };
