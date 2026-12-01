// Summary of judged set-D runs: per version, mean and range over repetitions.
//   node report2.js d-v033 d-v04 d-off
const fs = require('fs');
const path = require('path');
const J = (process.env.JUDGES || 'sonnet,opus').split(',');
const NEW = new Set((process.env.NEW || "translate,apidocs,a11y,mobile,cleaning,game").split(","));

function load(prefix) {
  return fs.readdirSync(__dirname).filter((f) => f.startsWith(`out-${prefix}-r`) && f.endsWith('.judged.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')));
}
const yes = (it, mode) => (mode === 'both' ? J.every((m) => it.j[m]) : mode === 'any' ? J.some((m) => it.j[m]) : it.j[mode]);
const ok = (r, mode) => r.judged.some((it) => yes(it, mode));
const stat = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return { m, lo: Math.min(...xs), hi: Math.max(...xs) }; };
const fmt = (s, d = 1) => (s.lo === s.hi ? s.m.toFixed(d) : `${s.m.toFixed(d)} (${s.lo.toFixed(d)}–${s.hi.toFixed(d)})`);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

const rows = [];
const per = {};
for (const v of process.argv.slice(2)) {
  const reps = load(v);
  if (!reps.length) continue;
  const pos = (rows_) => rows_.filter((r) => r.want);
  const line = { v, n: reps.length };
  for (const mode of ['both', ...J]) line[`ok_${mode}`] = stat(reps.map((rs) => pos(rs).filter((r) => ok(r, mode)).length));
  line.total = pos(reps[0]).length;
  line.okNew = stat(reps.map((rs) => pos(rs).filter((r) => NEW.has(r.sit) && ok(r, 'both')).length));
  line.okFiles = stat(reps.map((rs) => pos(rs).filter((r) => r.files.length && ok(r, 'both')).length));
  line.nFiles = pos(reps[0]).filter((r) => r.files.length).length;
  for (const k of ['ko', 'other', 'multi']) { line[`ok_${k}`] = stat(reps.map((rs) => pos(rs).filter((r) => r.kind === k && ok(r, 'both')).length)); line[`n_${k}`] = pos(reps[0]).filter((r) => r.kind === k).length; }
  const items = reps.flatMap((rs) => pos(rs).flatMap((r) => r.judged));
  line.items = items.length;
  line.precBoth = items.filter((it) => yes(it, 'both')).length;
  line.precAny = items.filter((it) => yes(it, 'any')).length;
  line.catalogItems = items.filter((it) => it.kind === 'catalog').length;
  line.installedItems = items.filter((it) => it.kind === 'installed').length;
  line.fp = reps.flatMap((rs) => rs.filter((r) => !r.want)).filter((r) => r.judged.length).length;
  line.nNeg = reps.flatMap((rs) => rs.filter((r) => !r.want)).length;
  line.searches = stat(reps.map((rs) => rs.reduce((a, r) => a + r.queries.length, 0)));
  line.searchedNeg = reps.flatMap((rs) => rs.filter((r) => !r.want && r.queries.length)).length;
  line.cost = stat(reps.map((rs) => rs.reduce((a, r) => a + r.cost, 0) / rs.length));
  line.costNeg = stat(reps.map((rs) => { const n = rs.filter((r) => !r.want); return n.reduce((a, r) => a + r.cost, 0) / n.length; }));
  line.lat = median(reps.flatMap((rs) => rs.map((r) => r.ms / 1000)));
  const sug = reps.flatMap((rs) => rs.filter((r) => r.urls.length && r.firstSuggestAt >= 0));
  line.early = sug.filter((r) => r.firstSuggestAt < r.steps).length;
  line.sugN = sug.length;
  rows.push(line);
  per[v] = reps;
}

let out = '';
out += `| version | runs | correct, both judges (of ${rows[0] ? rows[0].total : '?'}) | sonnet judge | opus judge | Korean | other languages | multi-turn | with files | 6 new situations | precision (both / either) | small talk with a suggestion | avg cost | small talk avg cost | median time |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
for (const l of rows) {
  out += `| ${l.v} | ${l.n} | ${fmt(l.ok_both)} | ${fmt(l[`ok_${J[0]}`])} | ${fmt(l[`ok_${J[1]}`])} | ${fmt(l.ok_ko)} / ${l.n_ko} | ${fmt(l.ok_other)} / ${l.n_other} | ${fmt(l.ok_multi)} / ${l.n_multi} | ${fmt(l.okFiles)} / ${l.nFiles} | ${fmt(l.okNew)} / 6 | ${l.precBoth}/${l.items} / ${l.precAny}/${l.items} | ${l.fp}/${l.nNeg} | $${fmt(l.cost, 4)} | $${fmt(l.costNeg, 4)} | ${l.lat.toFixed(1)} s |\n`;
}
out += '\n';
for (const l of rows) out += `- ${l.v}: searches per run ${fmt(l.searches)}, small talk searched ${l.searchedNeg}/${l.nNeg}; items ${l.catalogItems} catalog + ${l.installedItems} installed; suggestion shown before the last step in ${l.early}/${l.sugN}\n`;

// Judge agreement over all distinct judged pairs.
const pairs = new Map();
for (const reps of Object.values(per)) for (const rs of reps) for (const r of rs) for (const it of r.judged) pairs.set(`${r.p}|${it.repo}|${it.name}`, { it, want: !!r.want });
const P = [...pairs.values()].filter((x) => x.want);
const kappa = (a, b) => { const n = a.length; const po = a.filter((x, i) => x === b[i]).length / n; const pa = a.filter(Boolean).length / n, pb = b.filter(Boolean).length / n; const pe = pa * pb + (1 - pa) * (1 - pb); return { po, k: pe === 1 ? 1 : (po - pe) / (1 - pe) }; };
const a = P.map((x) => x.it.j[J[0]]), b = P.map((x) => x.it.j[J[1]]), rule = P.map((x) => x.it.rule);
const k1 = kappa(a, b), k2 = kappa(rule, a), k3 = kappa(rule, b);
out += `\nJudge agreement on ${P.length} distinct pairs: ${J[0]} vs ${J[1]} ${(k1.po * 100).toFixed(0)}% (kappa ${k1.k.toFixed(2)}); rule vs ${J[0]} ${(k2.po * 100).toFixed(0)}% (kappa ${k2.k.toFixed(2)}); rule vs ${J[1]} ${(k3.po * 100).toFixed(0)}% (kappa ${k3.k.toFixed(2)})\n`;

// Per situation: how many runs got a correct match (both judges), per version.
const vs = Object.keys(per);
const sits = per[vs[0]][0].filter((r) => r.want).map((r) => r.sit);
out += `\n| situation | ${vs.join(' | ')} |\n|---|${vs.map(() => '---').join('|')}|\n`;
for (const s of sits) out += `| ${s}${NEW.has(s) ? ' (new)' : ''} | ${vs.map((v) => `${per[v].filter((rs) => rs.some((r) => r.sit === s && ok(r, 'both'))).length}/${per[v].length}`).join(' | ')} |\n`;
process.stdout.write(out);
