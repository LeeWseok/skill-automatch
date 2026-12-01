'use strict';
// Rough token estimate without a tokenizer: ~4 ASCII chars per token,
// and 1 token per non-ASCII char (conservative for Korean/CJK).
function estimateTokens(text) {
  let ascii = 0;
  let other = 0;
  for (const ch of String(text || '')) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4) + other;
}

// Trim text so that estimateTokens(result) <= budget. Cuts at a line or sentence end when possible.
function truncateToBudget(text, budget) {
  if (estimateTokens(text) <= budget) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTokens(text.slice(0, mid)) <= budget) lo = mid;
    else hi = mid - 1;
  }
  const cut = text.slice(0, lo);
  const end = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. '));
  return end > lo * 0.5 ? cut.slice(0, end + 1) : cut;
}

module.exports = { estimateTokens, truncateToBudget };
