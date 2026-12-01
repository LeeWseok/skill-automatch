// Negative control for the judges: pair each suggestion with the conversation of a different situation.
// A judge that discriminates should answer NO to nearly all of these.
const fs = require('fs');
const src = ['out-d-v033-r1.json', 'out-d-v04-r1.json'].flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8'))).filter((r) => r.want && r.urls.length);
const convs = JSON.parse(fs.readFileSync('out-d-v04-r1.json', 'utf8')).filter((r) => r.want);
const out = [];
src.forEach((r, i) => {
  const other = convs[(convs.findIndex((c) => c.sit === r.sit) + 13) % convs.length];
  out.push({ ...other, urls: r.urls.slice(0, 1), skillsUsed: [], want: other.want, ctrlFrom: r.sit });
});
fs.writeFileSync('out-ctrl-r1.json', JSON.stringify(out, null, 1));
console.log(out.length, 'control pairs');
