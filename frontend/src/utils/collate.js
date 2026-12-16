const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have',
  'has', 'had', 'do', 'does', 'did', 'will', 'would', 'should', 'could', 'may',
  'might', 'can', 'this', 'that', 'these', 'those', 'it', 'its', 'you', 'your',
  'we', 'they', 'their', 'if', 'then', 'than', 'when', 'where', 'why', 'how',
  'not', 'no', 'so', 'such', 'into', 'about', 'using', 'use', 'used',
]);

export function stripMarkdown(md) {
  if (!md) return '';
  return String(md)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSentences(text) {
  const clean = stripMarkdown(text);
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9`"'(\[])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 14);
}

export function tokenize(text) {
  return stripMarkdown(text)
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

export function tokenOverlap(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let shared = 0;
  setA.forEach((t) => {
    if (setB.has(t)) shared += 1;
  });
  const minSize = Math.min(setA.size, setB.size);
  return minSize > 0 ? shared / minSize : 0;
}

/**
 * Computes an honest client-side sentence-level comparison between Baseline (A)
 * and Community Intelligence (B) using content-token overlap.
 */
export function buildCollation(answerA, answerB, claims = []) {
  const sentA = splitSentences(answerA);
  const sentB = splitSentences(answerB);

  const toksA = sentA.map(tokenize);
  const toksB = sentB.map(tokenize);
  const claimTokens = claims.map((c) => tokenize(c.text || ''));

  const matchedAIndices = new Set();
  const rowsB = sentB.map((text, idxB) => {
    let bestOverlap = 0;
    let bestA = -1;
    toksA.forEach((ta, idxA) => {
      const score = tokenOverlap(ta, toksB[idxB]);
      if (score > bestOverlap) {
        bestOverlap = score;
        bestA = idxA;
      }
    });

    const inBoth = bestOverlap >= 0.42 && bestA !== -1;
    if (inBoth) {
      matchedAIndices.add(bestA);
    }

    const citedClaims = [];
    claimTokens.forEach((ct, cIdx) => {
      if (tokenOverlap(ct, toksB[idxB]) >= 0.34) {
        citedClaims.push(cIdx + 1);
      }
    });

    return {
      text,
      kind: inBoth ? 'both' : 'b',
      citedClaims: citedClaims.slice(0, 3),
    };
  });

  const onlyA = sentA
    .filter((_, idxA) => !matchedAIndices.has(idxA))
    .slice(0, 5);

  const bothCount = rowsB.filter((r) => r.kind === 'both').length;
  const onlyBCount = rowsB.filter((r) => r.kind === 'b').length;

  return {
    rowsB,
    onlyA,
    bothCount,
    onlyBCount,
    onlyACount: sentA.length - matchedAIndices.size,
  };
}
