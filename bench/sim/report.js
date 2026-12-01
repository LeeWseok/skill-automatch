// Summarizes judged simulation outputs into per-situation and per-kind tables (markdown).
const fs = require('fs');
const path = require('path');
const load = (f) => (fs.existsSync(path.join(__dirname, f)) ? JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')) : null);
const sets = { model: load('out-model.judged.json'), off: load('out-off.judged.json'), keyword: load('out-keyword.judged.json') };
const S = JSON.parse(fs.readFileSync(path.join(__dirname, 'situations.json'), 'utf8'));
const hit = (r, k = 'judge') => r.judged.some((it) => it[k] === 1);
const shown = (r) => r.judged.length > 0;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const lines = [];
const names = Object.keys(sets).filter((k) => sets[k]);

lines.push('| 상황 | ' + names.map((n) => `${n} (맞춤/3)`).join(' | ') + ' |');
lines.push('|---|' + names.map(() => '---').join('|') + '|');
for (const s of S.situations) {
  lines.push(`| ${s.name} | ` + names.map((n) => sets[n].filter((r) => r.sit === s.id && hit(r)).length).join(' | ') + ' |');
}
lines.push('');
lines.push('| 지표 | ' + names.join(' | ') + ' |');
lines.push('|---|' + names.map(() => '---').join('|') + '|');
const row = (label, f) => lines.push(`| ${label} | ` + names.map((n) => f(sets[n])).join(' | ') + ' |');
const pos = (x) => x.filter((r) => r.want);
const neg = (x) => x.filter((r) => !r.want);
row('일하는 대화 96개 중 맞는 스킬 제시 (모델 판정)', (x) => `${pos(x).filter((r) => hit(r)).length}`);
row('같은 기준, 규칙 판정', (x) => `${pos(x).filter((r) => hit(r, 'rule')).length}`);
for (const k of ['ko', 'other', 'multi']) row(`  - ${{ ko: '한국어 한 줄', other: '다른 언어', multi: '여러 턴' }[k]} (32개)`, (x) => `${pos(x).filter((r) => r.kind === k && hit(r)).length}`);
row('제시된 스킬 중 맞는 비율 (정밀도)', (x) => { const its = pos(x).flatMap((r) => r.judged); return its.length ? `${Math.round((100 * its.filter((i) => i.judge).length) / its.length)}% (${its.length}개)` : '-'; });
row('잡담 15개 중 스킬을 제시한 수', (x) => `${neg(x).filter((r) => shown(r) || (r.queries && r.queries.length)).length}`);
row('카탈로그 검색 횟수', (x) => (x[0].queries ? `${x.reduce((a, r) => a + r.queries.length, 0)}` : '-'));
row('대화당 평균 비용', (x) => (x[0].cost !== undefined ? `$${(x.reduce((a, r) => a + r.cost, 0) / x.length).toFixed(4)}` : '0'));
row('응답 시간 중앙값', (x) => `${(median(x.map((r) => r.ms)) / 1000).toFixed(1)}초`);

// Cross-validation: agreement of the rule label and the blind judge on every judged pair.
const pairs = names.flatMap((n) => pos(sets[n]).flatMap((r) => r.judged));
const a = pairs.filter((p) => p.rule && p.judge).length, b = pairs.filter((p) => p.rule && !p.judge).length, c = pairs.filter((p) => !p.rule && p.judge).length, d = pairs.filter((p) => !p.rule && !p.judge).length;
const n = pairs.length, po = (a + d) / n, pe = (((a + b) * (a + c)) + ((c + d) * (b + d))) / (n * n);
lines.push('');
lines.push(`규칙 판정과 모델 판정 일치: ${n}쌍 중 ${a + d}쌍 (${Math.round(100 * po)}%), 카파 ${((po - pe) / (1 - pe)).toFixed(2)}. 규칙만 맞다 ${b}, 모델만 맞다 ${c}.`);
console.log(lines.join('\n'));
