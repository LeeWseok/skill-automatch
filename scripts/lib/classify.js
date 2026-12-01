'use strict';
// F1: rule-based room classifier. classify(text) -> { category, score, confident, scores }.
// Kept behind this one function so a later version can swap in embeddings or a small model.

const CATEGORIES = ['coding', 'data', 'research', 'writing'];

// [pattern, weight]. ASCII words are matched on word boundaries; Korean terms as substrings
// (Korean attaches particles directly to nouns, so word boundaries do not work).
const KEYWORDS = {
  coding: [
    ['code', 2], ['function', 2], ['bug', 2], ['debug', 2], ['refactor', 2], ['compile', 2],
    ['implement', 2], ['unit test', 2], ['tests', 1], ['stack trace', 2], ['exception', 2],
    ['api', 1], ['endpoint', 1], ['class', 1], ['method', 1], ['variable', 1], ['repo', 1],
    ['commit', 1], ['pull request', 2], ['build', 1], ['deploy', 1], ['script', 1], ['lint', 1],
    ['typescript', 2], ['javascript', 2], ['python', 1], ['rust', 1], ['golang', 2], ['java', 1],
    ['react', 1], ['node', 1], ['npm', 2], ['docker', 1], ['regex', 1], ['cli', 1],
    ['코드', 2], ['함수', 2], ['버그', 2], ['디버그', 2], ['디버깅', 2], ['리팩터', 2], ['리팩토링', 2],
    ['컴파일', 2], ['구현', 2], ['테스트 코드', 2], ['에러', 1], ['오류', 1], ['빌드', 1], ['배포', 1],
    ['클래스', 1], ['메서드', 1], ['메소드', 1], ['변수', 1], ['커밋', 1], ['스크립트', 1], ['저장소', 1],
    ['개발', 1], ['프로그램', 1], ['엔드포인트', 1],
  ],
  data: [
    ['data', 2], ['dataset', 2], ['csv', 2], ['excel', 2], ['spreadsheet', 2], ['pandas', 2],
    ['dataframe', 2], ['sql', 2], ['query', 1], ['statistics', 2], ['regression', 2], ['average', 1],
    ['mean', 1], ['median', 1], ['chart', 1], ['plot', 1], ['visualize', 2], ['correlation', 2],
    ['analyze', 1], ['analysis', 1], ['metrics', 1], ['jupyter', 2], ['notebook', 1],
    ['데이터', 2], ['분석', 1], ['통계', 2], ['엑셀', 2], ['그래프', 1], ['차트', 1], ['시각화', 2],
    ['회귀', 2], ['평균', 1], ['중앙값', 1], ['상관', 2], ['집계', 2], ['매출', 1], ['지표', 1], ['쿼리', 1],
  ],
  research: [
    ['research', 2], ['compare', 1], ['comparison', 1], ['pros and cons', 2], ['trade-off', 1],
    ['tradeoff', 1], ['paper', 1], ['papers', 1], ['sources', 2], ['citation', 2], ['survey', 1],
    ['trend', 1], ['trends', 1], ['what is', 1], ['explain', 1], ['difference between', 2],
    ['alternatives', 1], ['market', 1], ['state of the art', 2], ['literature', 2],
    ['조사', 2], ['리서치', 2], ['비교', 1], ['장단점', 2], ['논문', 2], ['출처', 2], ['동향', 2],
    ['트렌드', 1], ['차이', 1], ['알아봐', 2], ['찾아봐', 1], ['대안', 1], ['시장', 1], ['설명해', 1],
  ],
  writing: [
    ['write', 1], ['draft', 2], ['essay', 2], ['blog', 2], ['article', 2], ['email', 2],
    ['cover letter', 3], ['resume', 1], ['proofread', 2], ['edit my', 1], ['rewrite', 1],
    ['translate', 2], ['story', 2], ['novel', 2], ['speech', 2], ['press release', 2], ['tone', 1],
    ['paragraph', 1], ['newsletter', 2], ['report', 1], ['memo', 1],
    ['글', 1], ['작성', 1], ['써줘', 2], ['써 줘', 2], ['에세이', 2], ['블로그', 2], ['기사', 1],
    ['이메일', 2], ['메일', 1], ['자기소개서', 3], ['자소서', 3], ['이력서', 2], ['교정', 2], ['첨삭', 2],
    ['번역', 2], ['소설', 2], ['연설', 2], ['보도자료', 2], ['문체', 2], ['초안', 2], ['문단', 1],
    ['보고서', 1], ['편지', 2], ['홍보 문구', 2], ['카피', 1],
  ],
};

// Structural signals that are strong evidence on their own.
const SIGNALS = [
  ['coding', 3, /```/],
  ['coding', 3, /Traceback \(most recent call last\)|\bat .+\(.+:\d+:\d+\)|\berror TS\d+|Exception in thread|panicked at/],
  ['coding', 2, /\b[\w./-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|kt|go|rs|c|cc|cpp|h|hpp|cs|rb|php|swift|sh|ps1|vue|svelte)\b/i],
  ['coding', 2, /\b(?:npm|pnpm|yarn|pip|cargo|gradle|mvn|go) (?:install|run|test|build)\b/],
  ['data', 2, /\b[\w./-]+\.(?:csv|tsv|xlsx|xls|parquet|ipynb)\b/i],
  ['data', 2, /\bselect\b[\s\S]{1,200}\bfrom\b/i],
  ['research', 1, /https?:\/\//],
];

const MIN_SCORE = 2; // below this the room is ambiguous
const MIN_MARGIN = 1; // top score must beat the runner-up by this much

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED = {};
for (const cat of CATEGORIES) {
  COMPILED[cat] = KEYWORDS[cat].map(([kw, w]) => {
    const ascii = /^[\x00-\x7f]+$/.test(kw);
    const re = ascii ? new RegExp(`\\b${escapeRe(kw)}(?:s|es)?\\b`, 'i') : new RegExp(escapeRe(kw));
    return [re, w];
  });
}

// Pasted blocks (logs, documents) can drown out what the person actually asked for.
function stripPasted(text) {
  return String(text || '').replace(/<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content>/gi, ' ');
}

function classify(text) {
  const t = stripPasted(text).slice(0, 4000);
  const scores = { coding: 0, data: 0, research: 0, writing: 0 };
  for (const cat of CATEGORIES) {
    for (const [re, w] of COMPILED[cat]) if (re.test(t)) scores[cat] += w;
  }
  for (const [cat, w, re] of SIGNALS) if (re.test(t)) scores[cat] += w;

  const ranked = CATEGORIES.slice().sort((a, b) => scores[b] - scores[a]);
  const [top, second] = ranked;
  const score = scores[top];
  const confident = score >= MIN_SCORE && score - scores[second] >= MIN_MARGIN;
  return { category: confident ? top : 'general', score, confident, scores };
}

module.exports = { classify, CATEGORIES: [...CATEGORIES, 'general'], stripPasted };
