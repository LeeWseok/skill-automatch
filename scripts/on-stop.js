#!/usr/bin/env node
'use strict';
// Stop hook (model mode). Fail-open: every path exits 0. Never blocks; it may show the user one line.
setTimeout(() => process.exit(0), 2500).unref();
(async () => {
  try {
    const { readStdin } = require('./lib/io');
    const { onStop } = require('./lib/hook');
    const raw = await readStdin(1500);
    const notice = onStop(JSON.parse(raw));
    if (notice) process.stdout.write(JSON.stringify({ systemMessage: notice }));
  } catch (_) {
    /* fail-open */
  }
  process.exitCode = 0;
})();
