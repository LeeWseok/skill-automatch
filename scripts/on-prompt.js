#!/usr/bin/env node
'use strict';
// UserPromptSubmit hook. Fail-open: every path exits 0, errors print nothing.
const DEADLINE_MS = 6000; // the hook's own timeout in hooks.json is 8 s
setTimeout(() => process.exit(0), DEADLINE_MS).unref();
(async () => {
  try {
    const { readStdin, emitContext } = require('./lib/io');
    const { onPrompt } = require('./lib/hook');
    const raw = await readStdin(2000);
    const { text, notice } = onPrompt(JSON.parse(raw));
    emitContext('UserPromptSubmit', text, notice);
  } catch (_) {
    /* fail-open */
  }
  process.exitCode = 0;
})();
