// Keyword-only mode (public_mode "notice"), offline: run the hook on each conversation's latest message
// with nothing installed and record what the user-only notice suggests. No model calls.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const S = JSON.parse(fs.readFileSync(path.join(__dirname, process.env.SET || 'situations.json'), 'utf8'));
const cases = [];
for (const s of S.situations) s.convs.forEach((c, j) => cases.push({ id: `${s.id}.${j}`, sit: s.id, kind: c.ctx.length ? 'multi' : c.lang === 'ko' ? 'ko' : 'other', ...c, want: s.want }));
S.negatives.forEach((c, j) => cases.push({ id: `neg.${j}`, sit: 'negative', kind: c.ctx.length ? 'multi' : c.lang === 'ko' ? 'ko' : 'other', ...c, want: null }));
const out = [];
for (const c of cases) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-kw-'));
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ public_mode: 'notice' }));
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-kwc-'));
  let msg = '';
  const t = Date.now();
  // replay earlier user messages first so the session state matches a real conversation
  for (const m of [...c.ctx, c.p]) {
    const o = execFileSync('node', [path.join(__dirname, '..', '..', 'scripts', 'on-prompt.js')], { input: JSON.stringify({ session_id: 'kw-' + c.id, prompt: m, cwd: '/tmp' }), env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_CONFIG_DIR: cfg } }).toString();
    if (m === c.p && o) try { msg = JSON.parse(o).systemMessage || ''; } catch (_) {}
  }
  const ms = Date.now() - t;
  const items = [];
  let m = /public skill may fit this request: "([^"]+)" from (\S+) \(/.exec(msg);
  if (m) items.push({ name: m[1], repo: m[2] });
  m = /The "([^"]+)" skill \(([^,]+),/.exec(msg);
  if (m) items.push({ name: m[1], repo: m[2] });
  out.push({ ...c, notice: msg.slice(0, 400), items, ms });
}
fs.writeFileSync(path.join(__dirname, 'out-keyword.json'), JSON.stringify(out, null, 1));
console.log('keyword cases', out.length, 'with suggestion', out.filter((x) => x.items.length).length);
