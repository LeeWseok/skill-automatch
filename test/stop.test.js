'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir, runHook } = require('./helpers');

const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const toolUse = (id, name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const toolResult = (id, text) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const say = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const F = '/x/skills/find-skill/find.js';
const SEARCH = `node "${F}" "meeting minutes"`;
const RESULT =
  '1. meeting-notes (a/b, 900 stars, MIT): Notes https://github.com/a/b/tree/abc/notes\n' +
  '2. meeting-minutes (c/d, 41723 stars, license not stated): Minutes https://github.com/c/d/tree/def/skills/meeting-minutes\n\n' +
  `Now run: node "${F}" --pick <number> --lang <en|ko>\n`;

function stop(entries, { config = {}, active = false } = {}) {
  const data = tmpDir('rr-stop-');
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
  const tr = path.join(data, 't.jsonl');
  fs.writeFileSync(tr, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return runHook('on-stop.js', { session_id: 's1', transcript_path: tr, stop_hook_active: active }, { CLAUDE_PLUGIN_DATA: data, CLAUDE_CONFIG_DIR: tmpDir('rr-cfg-') });
}
const turn = (pickCmd, reply = 'Done, minutes.md saved.') => [user('turn notes.txt into minutes'), toolUse('t1', 'Bash', { command: SEARCH }), toolResult('t1', RESULT), toolUse('t2', 'Bash', { command: pickCmd }), toolResult('t2', 'Noted.'), say(reply)];

test('stop: shows the picked skill to the user in the language Claude named, without blocking', () => {
  const r = stop(turn(`node "${F}" --pick 2 --lang ko`));
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /이 작업에 맞을 수 있는 공개 스킬: meeting-minutes \(c\/d, ★41,723\)\. .* https:\/\/github\.com\/c\/d\/tree\/def\/skills\/meeting-minutes$/);
});

test('stop: unknown language falls back to English', () => {
  assert.match(stop(turn(`node "${F}" --pick 1 --lang xx`)).json.systemMessage, /^skill-automatch: a public skill that may fit this task: meeting-notes/);
});

test('stop: nothing when Claude picked none, already wrote a link, or did not search', () => {
  assert.strictEqual(stop(turn(`node "${F}" --pick 0 --lang en`)).stdout, '');
  assert.strictEqual(stop(turn(`node "${F}" --pick 2 --lang en`, 'Done. See https://github.com/c/d/tree/def/skills/meeting-minutes')).stdout, '');
  assert.strictEqual(stop([user('thanks!'), say('You are welcome.')]).stdout, '');
  assert.strictEqual(stop([user('x'), toolUse('t1', 'Bash', { command: SEARCH }), toolResult('t1', RESULT), say('done')]).stdout, '');
});

test('stop: a pick from an earlier turn is not shown again', () => {
  const r = stop([...turn(`node "${F}" --pick 2 --lang en`), user('now add a summary'), toolUse('a', 'Edit', {}), say('ok')]);
  assert.strictEqual(r.stdout, '');
});

test('stop: off in notice mode, when suggestions are off, and while stop_hook_active', () => {
  const t = turn(`node "${F}" --pick 2 --lang en`);
  assert.strictEqual(stop(t, { config: { public_mode: 'notice' } }).stdout, '');
  assert.strictEqual(stop(t, { config: { public_suggestions: false } }).stdout, '');
  assert.strictEqual(stop(t, { active: true }).stdout, '');
});

test('stop: picks and pick hints do not count as searches for the nudge cap', () => {
  const { recentContext } = require('../scripts/lib/transcript');
  const data = tmpDir('rr-stop-');
  const tr = path.join(data, 't.jsonl');
  fs.writeFileSync(tr, turn(`node "${F}" --pick 2 --lang en`).map((e) => JSON.stringify(e)).join('\n') + '\n');
  assert.strictEqual(recentContext(tr).searches, 1);
});

test('stop: a large file read after the search (a PDF) does not hide the pick', () => {
  const big = 'x'.repeat(3 * 1024 * 1024);
  const entries = [user('review portfolio.pdf against the job posting'), toolUse('t1', 'Bash', { command: SEARCH }), toolResult('t1', RESULT),
    toolUse('t2', 'Bash', { command: `node "${F}" --pick 2 --lang ko` }), toolResult('t2', 'Noted.'),
    toolUse('t3', 'Read', { file_path: 'portfolio.pdf' }), toolResult('t3', big), toolResult('t3', big), say('Here is the review.')];
  assert.match(stop(entries).json.systemMessage, /meeting-minutes \(c\/d, ★41,723\)/);
});

test('stop: Windows paths to find.js are recognised', () => {
  const W = 'C:\\Users\\a\\.claude\\plugins\\skill-automatch\\skills\\find-skill\\find.js';
  const entries = [user('turn notes.txt into minutes'), toolUse('t1', 'Bash', { command: `node "${W}" "meeting minutes"` }), toolResult('t1', RESULT.replace(F, W)),
    toolUse('t2', 'Bash', { command: `node "${W}" --pick 1 --lang en` }), toolResult('t2', 'Noted.'), say('Done.')];
  assert.match(stop(entries).json.systemMessage, /meeting-notes/);
});

test('stop: broken input exits 0 silently', () => {
  const r = runHook('on-stop.js', 'not json');
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.stdout, '');
});
