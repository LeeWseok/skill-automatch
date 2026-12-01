#!/usr/bin/env node
'use strict';
// Picks the catalog's suggestion threshold (min_score) from labeled prompts and stores it in
// catalog/index.json.gz. Prompts that should suggest nothing set the floor; the report shows what the
// others would get. The labels are judgement calls; review the printed matches by hand.
//
//   node tools/catalog/calibrate.js
const fs = require('fs');
const path = require('path');
const { queryTerms, search, readIndex, writeIndex } = require('../../scripts/lib/bm25');

const DIR = path.join(__dirname, '..', '..', 'catalog');

// [prompt, should something be suggested?]
const LABELED = [
  ['이 주제로 찬반 토론해서 여러 관점으로 검토해줘', true],
  ['Run a debate between several expert personas on whether we should rewrite in Rust', true],
  ['유튜브 영상 요약해줘 https://youtu.be/abc', true],
  ['Make a slide deck for my quarterly business review', true],
  ['다음 주 발표자료 만들어줘, 디자인 AI 티 안 나게', true],
  ['보안 취약점 리뷰해줘', true],
  ['Write unit tests first, then implement the parser (TDD)', true],
  ['Turn this CSV into a chart and a short analysis report', true],
  ['논문 찾아서 출처 달아서 정리해줘', true],
  ['Create a mobile app UI design for a habit tracker', true],
  ['영어 이메일 번역하고 교정해줘', true],
  ['Set up a GitHub Actions workflow to deploy to Kubernetes', true],
  ['회의록 정리해서 액션 아이템 뽑아줘', true],
  ['Scrape product prices from this website every day', true],
  ['Draw an architecture diagram of our microservices', true],
  ['hi', false],
  ['안녕', false],
  ['thanks, that works', false],
  ['오늘 점심 뭐 먹지', false],
  ['what time is it in Seoul', false],
  ['ok continue', false],
  ['좋아 그렇게 해줘', false],
  ['can you explain that again more simply', false],
  ['why did you do that', false],
  ['I am tired today', false],
];

function main() {
  const ix = readIndex(DIR);
  const res = LABELED.map(([p, want]) => {
    const top = search(ix, queryTerms(p), 1)[0];
    return { p, want, score: top && top.hits >= 2 ? top.score : 0, name: top ? `${ix.meta[top.i][0]} (${ix.meta[top.i][1]})` : '-' };
  });
  const floor = Math.max(0, ...res.filter((r) => !r.want).map((r) => r.score));
  const minScore = Math.max(6, Math.ceil((floor + 0.5) * 10) / 10);
  for (const r of res) console.log(`${r.want ? 'want ' : 'none '} ${r.score.toFixed(1).padStart(5)} ${r.score >= minScore ? 'SUGGEST' : '   -   '} ${r.p}  ->  ${r.name}`);
  const pos = res.filter((r) => r.want);
  console.log(`\nmin_score = ${minScore} (highest score among "none" prompts: ${floor.toFixed(1)}); positives suggested: ${pos.filter((r) => r.score >= minScore).length}/${pos.length}`);
  ix.min_score = minScore;
  writeIndex(DIR, ix);
}

if (require.main === module) main();
