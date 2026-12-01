#!/usr/bin/env node
'use strict';
// Turns a bench/results/<stamp>.jsonl file into a Markdown table: median (min-max) per task and arm,
// and the change of each median against the "off" arm of the same task.
const fs = require('fs');

function median(xs) {
  const a = xs.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function range(xs) {
  const a = xs.filter((x) => typeof x === 'number');
  return a.length ? [Math.min(...a), Math.max(...a)] : [null, null];
}

const METRICS = [
  ['total tokens', (r) => r.input_tokens + r.output_tokens + r.cache_creation_input_tokens + r.cache_read_input_tokens],
  ['output tokens', (r) => r.output_tokens],
  ['cost $', (r) => r.cost_usd],
  ['lines changed', (r) => r.lines_added + r.lines_deleted],
  ['seconds', (r) => r.duration_ms / 1000],
];

function fmt(x, cost) {
  if (x === null) return '-';
  return cost ? x.toFixed(4) : Number.isInteger(x) ? String(x) : x.toFixed(1);
}

function pct(v, base) {
  if (v === null || !base) return '';
  const p = ((v - base) / base) * 100;
  return ` (${p >= 0 ? '+' : ''}${p.toFixed(0)}%)`;
}

function summarize(file) {
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  if (!rows.length) return 'no rows\n';
  const tasks = [...new Set(rows.map((r) => r.task))];
  const arms = ['off', 'card', 'original'].filter((a) => rows.some((r) => r.arm === a));
  const model = [...new Set(rows.map((r) => r.model))].join(', ');
  const reps = Math.max(...rows.map((r) => r.rep));
  const out = [];
  out.push(`# Benchmark ${rows[0].stamp}`, '');
  out.push(`Model: ${model}. Repetitions per task and arm: up to ${reps}. Cells: median (min-max); % is the change of the median against "off".`, '');
  out.push(`| task | arm | runs | pass | ${METRICS.map((m) => m[0]).join(' | ')} |`);
  out.push(`|---|---|---|---|${METRICS.map(() => '---').join('|')}|`);
  for (const t of tasks) {
    const base = {};
    for (const arm of arms) {
      const rs = rows.filter((r) => r.task === t && r.arm === arm && r.ok);
      const all = rows.filter((r) => r.task === t && r.arm === arm);
      if (!all.length) continue;
      const cells = METRICS.map(([name, f], i) => {
        const vals = rs.map(f);
        const med = median(vals);
        if (arm === 'off') base[name] = med;
        const [lo, hi] = range(vals);
        const cost = name === 'cost $';
        return `${fmt(med, cost)} (${fmt(lo, cost)}-${fmt(hi, cost)})${arm === 'off' ? '' : pct(med, base[name])}`;
      });
      out.push(`| ${t} | ${arm} | ${rs.length}/${all.length} | ${all.filter((r) => r.pass).length}/${all.length} | ${cells.join(' | ')} |`);
    }
  }
  const labels = [...new Map(rows.map((r) => [r.task, r])).values()];
  const correct = labels.filter((r) => r.category === r.classified_as).length;
  out.push('', `Classifier on these task prompts: ${correct}/${labels.length} correct.`);
  for (const r of labels.filter((x) => x.category !== x.classified_as)) out.push(`- ${r.task}: expected ${r.category}, got ${r.classified_as}`);
  const failed = rows.filter((r) => !r.ok);
  if (failed.length) out.push('', `Runs that errored (excluded from medians): ${failed.length}.`);
  return out.join('\n') + '\n';
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node bench/summarize.js bench/results/<stamp>.jsonl');
    process.exit(1);
  }
  process.stdout.write(summarize(file));
}
module.exports = { summarize, median };
