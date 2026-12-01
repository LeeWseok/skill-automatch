'use strict';
// v2: per-prompt capability intents. detectIntents(text) -> ["slides", ...]. Rules only, no stored text.
const { stripPasted } = require('./classify');

const RULES = {
  'video-summary': [
    /\b(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be\/)/i,
    /(?:youtube|유튜브)[\s\S]{0,60}(?:summar|transcript|caption|subtitle|요약|정리|자막|내용)|(?:summar|transcript|요약|정리|자막)[\s\S]{0,60}(?:youtube|유튜브)/i,
  ],
  slides: [/\b(?:pptx?|powerpoint|slide ?deck|slides|keynote deck)\b/i, /발표\s?자료|슬라이드|피피티|파워포인트|\bPPT/i],
  documents: [/\b(?:docx|word document|ms word|pdf)\b/i, /워드\s?(?:문서|파일)|\bPDF/i],
  spreadsheet: [/\b(?:xlsx|excel|spreadsheet)\b/i, /엑셀|스프레드\s?시트/],
  'web-design': [
    /\b(?:landing page|web ?site|web page|home ?page|web app ui|ui design|portfolio site)\b/i,
    /랜딩\s?페이지|웹\s?사이트|홈페이지|웹\s?페이지|웹\s?디자인|UI\s?디자인/i,
  ],
};

function detectIntents(text) {
  const t = stripPasted(text).slice(0, 4000);
  return Object.keys(RULES).filter((id) => RULES[id].some((re) => re.test(t)));
}

module.exports = { detectIntents, INTENTS: Object.keys(RULES) };
