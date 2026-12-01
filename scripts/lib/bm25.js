'use strict';
// Keyword matching for skill recommendation: tokenizer, Korean->English expansion, and BM25 scoring
// over a compact inverted index. Standard library only.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const STOP = new Set(
  ('a an the and or but if then else for to of in on at by with from as is are was were be been being it its this that these those ' +
    'you your we our they their i me my he she his her them us use used using uses when whenever while what which who how why where ' +
    'can could should would will may might must do does did done make makes made get gets any all some more most other such into about ' +
    'over under also just only not no yes than so very too each per via etc e g ie need needs want wants like skill skills claude agent ' +
    'agents user users help helps task tasks work works workflow workflows trigger triggers file files new tool tools mode run runs please')
    .split(' ')
);

function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 3 && w.endsWith('es') && /(ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

// English-ish terms from text (ASCII words, 2+ chars, stopwords removed, light stemming).
function terms(text) {
  const out = [];
  for (const raw of String(text || '').toLowerCase().split(/[^a-z0-9+#]+/)) {
    if (raw.length < 2 || raw.length > 30 || STOP.has(raw) || /^\d+$/.test(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

let KO = null;
function koMap() {
  if (!KO) {
    try {
      KO = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'ko-en.json'), 'utf8'));
    } catch (_) {
      KO = {};
    }
  }
  return KO;
}

// Query terms: English words in the prompt plus English expansions of Korean words it contains.
function queryTerms(text) {
  const t = String(text || '');
  const q = new Set(terms(t));
  if (/[가-힣]/.test(t)) {
    for (const [ko, en] of Object.entries(koMap())) if (t.includes(ko)) for (const w of en) q.add(stem(w));
  }
  return [...q];
}

// Build an index from docs: [{ fields: [[text, weight], ...] }]. Returns { n, avgdl, dl, df, post }.
function buildIndex(docs) {
  const post = new Map();
  const dl = [];
  docs.forEach((d, i) => {
    const tf = new Map();
    let len = 0;
    for (const [text, w] of d.fields) {
      for (const t of terms(text)) {
        tf.set(t, (tf.get(t) || 0) + w);
        len += w;
      }
    }
    dl.push(len);
    for (const [t, f] of tf) {
      if (!post.has(t)) post.set(t, []);
      post.get(t).push(i, Math.round(f * 10) / 10);
    }
  });
  const avgdl = dl.reduce((a, b) => a + b, 0) / Math.max(1, dl.length);
  return { n: docs.length, avgdl, dl, post: Object.fromEntries(post) };
}

// Returns [{ i, score, hits }] best first. hits = number of distinct query terms found in the doc.
function search(index, qterms, k = 5, k1 = 1.2, b = 0.75) {
  const scores = new Map();
  const hits = new Map();
  for (const t of qterms) {
    const p = index.post[t];
    if (!p) continue;
    const df = p.length / 2;
    const idf = Math.log(1 + (index.n - df + 0.5) / (df + 0.5));
    for (let j = 0; j < p.length; j += 2) {
      const i = p[j];
      const f = p[j + 1];
      const s = idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * index.dl[i]) / index.avgdl)));
      scores.set(i, (scores.get(i) || 0) + s);
      hits.set(i, (hits.get(i) || 0) + 1);
    }
  }
  return [...scores.entries()]
    .map(([i, score]) => ({ i, score, hits: hits.get(i) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k);
}

// The shipped catalog index is gzipped (catalog/index.json.gz); a plain index.json is the fallback.
function readIndex(dir) {
  const gz = path.join(dir, 'index.json.gz');
  if (fs.existsSync(gz)) return JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)).toString('utf8'));
  return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
}

function writeIndex(dir, ix) {
  fs.writeFileSync(path.join(dir, 'index.json.gz'), zlib.gzipSync(JSON.stringify(ix), { level: 9 }));
}

module.exports = { terms, queryTerms, buildIndex, search, stem, readIndex, writeIndex };
