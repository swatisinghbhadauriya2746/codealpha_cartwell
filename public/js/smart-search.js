const RECENT_SEARCHES_KEY = 'cartwell_recent_searches';
const MAX_RECENT_SEARCHES = 5;

const SYNONYMS = {
  hoody: ['hoodie', 'hoodies'],
  hoodies: ['hoodie'],
  sweatshirt: ['hoodie', 'hoodies'],
  kurti: ['kurta', 'anarkali', 'sharara', 'ethnic'],
  kurtis: ['kurta', 'anarkali', 'sharara', 'ethnic'],
  suit: ['kurta', 'sharara', 'anarkali'],
  sari: ['saree'],
  saris: ['saree'],
  tshirt: ['shirt', 'shirts', 'chambray', 'oxford', 'linen'],
  tee: ['shirt', 'shirts'],
  tees: ['shirt', 'shirts'],
  shirts: ['shirt', 'overshirt'],
  kicks: ['sneakers', 'shoes', 'boots', 'loafers'],
  shoe: ['shoes', 'sneakers', 'loafers', 'boots'],
  shoes: ['shoe', 'sneakers', 'loafers', 'boots'],
  footwear: ['shoes', 'sneakers', 'loafers', 'boots'],
  trainers: ['sneakers'],
  specs: ['sunglasses', 'eyewear'],
  shades: ['sunglasses', 'eyewear'],
  glasses: ['sunglasses', 'eyewear'],
  bag: ['bags', 'tote', 'crossbody'],
  bags: ['bag', 'tote', 'crossbody'],
  handbag: ['tote', 'crossbody', 'bags'],
  purse: ['tote', 'crossbody', 'bags'],
  sunscreen: ['spf'],
  sunblock: ['spf'],
  oil: ['elixir', 'rosehip'],
  shampoo: ['hibiscus'],
  conditioner: ['argan', 'keratin', 'hibiscus'],
  coat: ['trench', 'jacket', 'jackets', 'blazer'],
  coats: ['trench', 'jacket', 'jackets', 'blazer'],
  jacket: ['jackets', 'bomber', 'blazer', 'trench', 'puffer'],
  jackets: ['jacket', 'bomber', 'blazer', 'trench', 'puffer'],
  decor: ['vase', 'vases', 'stoneware', 'candle', 'cushion', 'throw'],
  watch: ['watches'],
  watches: ['watch'],
  scarf: ['stole', 'stoles'],
  scarves: ['stole', 'stoles'],
  belt: ['belts', 'cardholder'],
  belts: ['belt'],
  wallet: ['cardholder'],
};

const STOP_WORDS = new Set([
  'for', 'the', 'and', 'with', 'in', 'of', 'to', 'a', 'an', 'on', 'show', 'me', 'find', 'buy', 'best', 'good',
]);

function splitWords(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((w) => w.length >= 2);
}

function wordMatchesVariant(words, v) {
  let exact = false;
  let pluralOrCompound = false;
  for (const w of words) {
    if (w === v) {
      exact = true;
      break;
    }
    if (
      w === `${v}s` ||
      w === `${v}es` ||
      v === `${w}s` ||
      v === `${w}es` ||
      (v.length >= 4 && v.endsWith('y') && w === `${v.slice(0, -1)}ies`) ||
      (w.length >= 4 && w.endsWith('y') && v === `${w.slice(0, -1)}ies`) ||
      (v.length >= 5 && w.endsWith(v))
    ) {
      pluralOrCompound = true;
    }
  }
  return exact ? 2 : pluralOrCompound ? 1 : 0;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return 99;
  const dp = Array.from({ length: lb + 1 }, (_, i) => i);
  for (let i = 1; i <= la; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[lb];
}

export function parseSmartQuery(rawQuery) {
  const original = String(rawQuery || '').trim();
  let text = original.toLowerCase().replace(/[₹,]/g, '');

  let minPrice = null;
  let maxPrice = null;
  let offersOnly = false;
  let sortHint = null;

  const betweenMatch = text.match(/\b(?:between|from)?\s*(\d{2,6})\s*(?:-|to|and)\s*(\d{2,6})\b/i);
  if (betweenMatch) {
    const a = Number(betweenMatch[1]);
    const b = Number(betweenMatch[2]);
    minPrice = Math.min(a, b);
    maxPrice = Math.max(a, b);
    text = text.replace(betweenMatch[0], ' ');
  }

  const underMatch = text.match(/\b(?:under|below|less\s+than|within|max|upto|up\s+to|<)\s*(\d{2,6})\b/i);
  if (underMatch) {
    maxPrice = Number(underMatch[1]);
    text = text.replace(underMatch[0], ' ');
  }

  const overMatch = text.match(/\b(?:above|over|more\s+than|min|starting|from|>)\s*(\d{2,6})\b/i);
  if (overMatch) {
    minPrice = Number(overMatch[1]);
    text = text.replace(overMatch[0], ' ');
  }

  if (/\b(offers?|deals?|discounts?|sale|discounted)\b/i.test(text)) {
    offersOnly = true;
    text = text.replace(/\b(offers?|deals?|discounts?|sale|discounted)\b/gi, ' ');
  }

  if (/\b(cheap|cheapest|budget|affordable|lowest)\b/i.test(text)) {
    sortHint = 'price_asc';
    text = text.replace(/\b(cheap|cheapest|budget|affordable|lowest)\b/gi, ' ');
  } else if (/\b(top\s+rated|highest\s+rated|popular|trending|bestseller)\b/i.test(text)) {
    sortHint = 'rating';
    text = text.replace(/\b(top\s+rated|highest\s+rated|popular|trending|bestseller)\b/gi, ' ');
  }

  const rawTokens = text
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));

  const tokenGroups = rawTokens.map((tok) => {
    const group = new Set([tok]);
    if (tok.endsWith('s') && tok.length > 3) group.add(tok.slice(0, -1));
    const syns = SYNONYMS[tok];
    if (syns) syns.forEach((s) => group.add(s));
    return [...group];
  });

  const cleanText = rawTokens.join(' ');
  const intentBadges = [];
  if (maxPrice !== null && minPrice !== null) {
    intentBadges.push(`₹${minPrice.toLocaleString('en-IN')} – ₹${maxPrice.toLocaleString('en-IN')}`);
  } else if (maxPrice !== null) {
    intentBadges.push(`Under ₹${maxPrice.toLocaleString('en-IN')}`);
  } else if (minPrice !== null) {
    intentBadges.push(`Over ₹${minPrice.toLocaleString('en-IN')}`);
  }
  if (offersOnly) intentBadges.push('On Offer');
  if (sortHint === 'price_asc') intentBadges.push('Budget First');
  if (sortHint === 'rating') intentBadges.push('Top Rated');

  return {
    original,
    cleanText,
    rawTokens,
    tokenGroups,
    minPrice,
    maxPrice,
    offersOnly,
    sortHint,
    intentBadges,
  };
}

export function scoreProductSmart(product, parsed, { allowFuzzy = false } = {}) {
  const price = Number(product.effective_price ?? product.discount_price ?? product.price ?? 0);
  if (parsed.minPrice !== null && price < parsed.minPrice) return { matched: false, score: 0 };
  if (parsed.maxPrice !== null && price > parsed.maxPrice) return { matched: false, score: 0 };
  if (parsed.offersOnly && !(product.discount_price !== null && product.discount_price < product.price)) {
    return { matched: false, score: 0 };
  }

  if (parsed.tokenGroups.length === 0) {
    const base = parsed.minPrice !== null || parsed.maxPrice !== null || parsed.offersOnly || parsed.sortHint ? 10 : 0;
    return { matched: base > 0, score: base + Number(product.rating || 0) };
  }

  const nameL = String(product.name || '').toLowerCase();
  const catL = String(product.category_name || '').toLowerCase();
  const nameWords = splitWords(nameL);
  const catWords = splitWords(catL);
  const brandWords = splitWords(product.brand);
  const colorWords = splitWords(product.color_variant);
  const shortWords = splitWords(product.short_description);
  const primaryWords = [...nameWords, ...catWords, ...brandWords];

  let totalScore = 0;
  let fuzzyCorrection = null;

  if (parsed.cleanText && (catL === parsed.cleanText || nameL.startsWith(parsed.cleanText))) {
    totalScore += 140;
  } else if (parsed.cleanText && nameWords.join(' ').includes(parsed.cleanText)) {
    totalScore += 95;
  }

  for (const variants of parsed.tokenGroups) {
    let tokenBest = 0;
    for (const v of variants) {
      const nameHit = wordMatchesVariant(nameWords, v);
      if (nameHit > 0) {
        tokenBest = Math.max(tokenBest, nameHit === 2 ? 90 : 75);
        continue;
      }
      const catHit = wordMatchesVariant(catWords, v);
      if (catHit > 0) {
        tokenBest = Math.max(tokenBest, catHit === 2 ? 85 : 70);
        continue;
      }
      const brandHit = wordMatchesVariant(brandWords, v);
      if (brandHit > 0) {
        tokenBest = Math.max(tokenBest, 55);
        continue;
      }
      const colorHit = wordMatchesVariant(colorWords, v);
      if (colorHit > 0) {
        tokenBest = Math.max(tokenBest, 42);
        continue;
      }
      const shortHit = wordMatchesVariant(shortWords, v);
      if (shortHit === 2) {
        tokenBest = Math.max(tokenBest, 34);
      }
    }

    if (tokenBest === 0 && allowFuzzy && variants[0].length >= 5) {
      const primary = variants[0];
      const maxDist = primary.length >= 8 ? 2 : 1;
      let bestWord = null;
      let bestDist = 99;
      for (const w of primaryWords) {
        if (Math.abs(w.length - primary.length) > maxDist) continue;
        const dist = levenshtein(primary, w);
        if (dist <= maxDist && dist < bestDist) {
          bestDist = dist;
          bestWord = w;
        }
      }
      if (bestWord) {
        tokenBest = bestDist === 1 ? 30 : 20;
        if (!fuzzyCorrection) fuzzyCorrection = bestWord;
      }
    }

    if (tokenBest < (allowFuzzy ? 20 : 30)) {
      return { matched: false, score: 0 };
    }
    totalScore += tokenBest;
  }

  if (product.featured) totalScore += 6;
  if (product.stock_quantity > 0) totalScore += 4;
  totalScore += Number(product.rating || 0);

  return { matched: true, score: totalScore, fuzzyCorrection };
}

export function rankSmartSuggestions({ query, products = [], categories = [], brands = [] }) {
  const parsed = parseSmartQuery(query);
  const scored = [];
  const corrections = new Set();

  for (const p of products) {
    if (p.is_active === false) continue;
    const res = scoreProductSmart(p, parsed, { allowFuzzy: false });
    if (res.matched) {
      scored.push({ product: p, score: res.score });
    }
  }

  if (scored.length === 0 && parsed.tokenGroups.length > 0) {
    for (const p of products) {
      if (p.is_active === false) continue;
      const res = scoreProductSmart(p, parsed, { allowFuzzy: true });
      if (res.matched) {
        scored.push({ product: p, score: res.score });
        if (res.fuzzyCorrection) corrections.add(res.fuzzyCorrection);
      }
    }
  }

  if (parsed.sortHint === 'price_asc') {
    scored.sort((a, b) => a.product.effective_price - b.product.effective_price || b.score - a.score);
  } else if (parsed.sortHint === 'rating') {
    scored.sort((a, b) => b.product.rating - a.product.rating || b.score - a.score);
  } else {
    scored.sort((a, b) => b.score - a.score);
  }

  const qLower = parsed.cleanText;
  const matchingCategories = qLower
    ? categories
        .filter((c) => {
          const catWords = splitWords(c.name);
          return (
            c.name.toLowerCase() === qLower ||
            parsed.tokenGroups.some((variants) => variants.some((v) => wordMatchesVariant(catWords, v) > 0))
          );
        })
        .slice(0, 3)
    : [];

  const matchingBrands = qLower
    ? brands
        .filter((b) => {
          const brandWords = splitWords(b.name);
          return (
            b.name.toLowerCase() === qLower ||
            parsed.rawTokens.some((t) => wordMatchesVariant(brandWords, t) > 0)
          );
        })
        .slice(0, 3)
    : [];

  return {
    parsed,
    totalMatches: scored.length,
    products: scored.slice(0, 6).map((s) => s.product),
    matchingCategories,
    matchingBrands,
    didYouMean: corrections.size > 0 && scored.length > 0 ? [...corrections][0] : null,
  };
}

export function getRecentSearches() {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()).slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

export function pushRecentSearch(term) {
  const clean = String(term || '').trim();
  if (!clean || clean.length < 2) return;
  try {
    const existing = getRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase());
    existing.unshift(clean);
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(existing.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // ignore storage errors
  }
}

export function clearRecentSearches() {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // ignore
  }
}
