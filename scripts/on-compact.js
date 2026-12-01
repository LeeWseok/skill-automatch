#!/usr/bin/env node
'use strict';
// SessionStart (matcher: compact) hook. Fail-open: every path exits 0.
setTimeout(() => process.exit(0), 2500).unref();
(async () => {
  try {
    const { readStdin, emitContext } = require('./lib/io');
    const { onCompact } = require('./lib/hook');
    const raw = await readStdin(1500);
    emitContext('SessionStart', onCompact(JSON.parse(raw)));
  } catch (_) {
    /* fail-open */
  }
  process.exitCode = 0;
})();
