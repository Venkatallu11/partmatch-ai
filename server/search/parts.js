// Understands what a buyer typed: is there a manufacturer part number in it,
// whose is it, and does a given offer really match it?

const BRANDS = [
  ['Atlas Copco', /\batlas\s*copco\b/i, 'compressors'],
  ['Epiroc', /\bepiroc\b/i, 'mining_drilling'],
  ['Sandvik', /\bsandvik\b/i, 'mining_drilling'],
  ['JCB', /\bjcb\b/i, 'construction'],
  ['Caterpillar', /\bcat\b|\bcaterpillar\b/i, 'construction'],
  ['Komatsu', /\bkomatsu\b/i, 'construction'],
  ['Volvo', /\bvolvo\b/i, 'construction'],
  ['Hitachi', /\bhitachi\b/i, 'construction'],
  ['Liebherr', /\bliebherr\b/i, 'construction'],
  ['Bobcat', /\bbobcat\b/i, 'construction'],
  ['John Deere', /\b(john\s*)?deere\b/i, 'construction'],
  ['Parker', /\bparker\b/i, 'hydraulic'],
  ['Bosch Rexroth', /\brexroth\b/i, 'hydraulic'],
  ['Bosch', /\bbosch\b/i, 'general'],
  ['Eaton', /\beaton\b/i, 'hydraulic'],
  ['Vickers', /\bvickers\b/i, 'hydraulic'],
  ['Danfoss', /\bdanfoss\b/i, 'hydraulic'],
  ['SKF', /\bskf\b/i, 'bearings'],
  ['FAG', /\bfag\b/i, 'bearings'],
  ['INA', /\bina\b/i, 'bearings'],
  ['Timken', /\btimken\b/i, 'bearings'],
  ['NSK', /\bnsk\b/i, 'bearings'],
  ['NTN', /\bntn\b/i, 'bearings'],
  ['Koyo', /\bkoyo\b/i, 'bearings'],
  ['Donaldson', /\bdonaldson\b/i, 'filters'],
  ['Fleetguard', /\bfleetguard\b/i, 'filters'],
  ['Baldwin', /\bbaldwin\b/i, 'filters'],
  ['MANN-FILTER', /\bmann([\s-]*filter)?\b/i, 'filters'],
  ['LAPP', /\blapp\b/i, 'cables'],
  ['SMC', /\bsmc\b/i, 'pneumatic'],
  ['Festo', /\bfesto\b/i, 'pneumatic'],
  ['Norgren', /\bnorgren\b/i, 'pneumatic'],
  ['Cummins', /\bcummins\b/i, 'engines'],
  ['Perkins', /\bperkins\b/i, 'engines'],
  ['Trelleborg', /\btrelleborg\b/i, 'seals'],
  ['Hallite', /\bhallite\b/i, 'seals'],
  ['Freudenberg', /\bfreudenberg\b/i, 'seals'],
  ['Siemens', /\bsiemens\b/i, 'electrical'],
  ['Schneider Electric', /\bschneider\b/i, 'electrical'],
  ['ABB', /\babb\b/i, 'electrical'],
  ['Omron', /\bomron\b/i, 'electrical'],
  ['Kaeser', /\bkaeser\b/i, 'compressors'],
  ['Ingersoll Rand', /\bingersoll\b/i, 'compressors'],
  ['Gates', /\bgates\b/i, 'general'],
].map(([name, pattern, category]) => ({ name, pattern, category }));

// Number formats distinctive enough to suggest a maker when no brand is typed.
const NUMBER_FORMATS = [
  [/^\d{3}\/[A-Z]?\d{4,5}$/i, 'JCB'],
  [/^P\d{6}$/i, 'Donaldson'],
  [/^(LF|FF|HF|FS|WF)\d{3,5}$/i, 'Fleetguard'],
  [/^\d[A-Z]-\d{4}$/i, 'Caterpillar'],
  [/^R9\d{8}$/i, 'Bosch Rexroth'],
];

const CATEGORY_WORDS = [
  ['bearings', /\bbearings?\b/i],
  ['seals', /\b(seals?|o-?rings?|gaskets?|packing)\b/i],
  ['filters', /\bfilters?\b/i],
  ['fasteners', /\b(bolts?|nuts?|screws?|washers?|studs?|rivets?|fasteners?)\b/i],
  ['pneumatic', /\bpneumatics?\b/i],
  ['hydraulic', /\bhydraulics?\b/i],
  ['cables', /\b(cables?|wires?|cords?)\b/i],
  ['compressors', /\bcompressors?\b/i],
  ['electrical', /\b(motors?|relays?|contactors?|breakers?|sensors?|switch(es)?|plc|electrical)\b/i],
  ['engines', /\b(engines?|pistons?|injectors?|turbos?|turbochargers?)\b/i],
];

// Tokens with digits that describe a size, rating, grade or standard rather
// than identify a part: 80mm, 50x3, M8x1.25, DN50, SS316, DIN933, 24V, 1/2".
const SPECIFICATION = [
  /^[\d.,/-]+(mm|cm|m|in|inch|ft|"|”|''|bar|mpa|kpa|psi|kw|hp|w|kva|v|vdc|vac|a|ma|hz|rpm|kg|g|mg|lb|lbs|oz|l|ml|cc|lpm|gpm|nm|t|ton|tons|c|f|°c|°f|deg|pcs|pc|pack|pk|bags?|ph|phase|pole|poles|teeth|awg|mesh|micron|um|µm|k|x)$/i,
  /^\d+(\.\d+)?([x×*]\d+(\.\d+)?)+(mm|cm|m|in|")?$/i,
  /^(m|unc|unf|g|r|npt|bsp|bspp|bspt)\d{1,3}([x×-]\d+(\.\d+)?)*$/i,
  /^(dn|pn|nb|nps|sch|class|cl|gr|grade|ip|cat|ss|aisi|astm|sae|en|din|iso|iec|ansi|asme|bs|jis|is|ul|a2|a4)-?\d+[a-z]?(-\d+)?$/i,
  /^\d+g\d+(\.\d+)?$/i, // cable cross-section such as 3G2.5
  /^\d+[.,/]\d+$/,
];

const isBareYear = (token) => /^(19[5-9]\d|20[0-4]\d)$/.test(token);

const compact = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

function findPartNumber(query, { bearingContext }) {
  let best = null;
  for (const raw of query.split(/[\s,;()[\]]+/)) {
    const token = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9"”]+$/g, '');
    const digits = token.replace(/\D/g, '').length;
    if (digits < 3 || compact(token).length < 4 || token.length > 30) continue;
    if (!/^[A-Za-z0-9][A-Za-z0-9./_-]*$/.test(token)) continue;
    if (SPECIFICATION.some((pattern) => pattern.test(token))) continue;
    if (isBareYear(token) && !bearingContext) continue;
    // Longer tokens that mix letters or separators in are the likelier part number.
    const score = digits + (/[A-Za-z]/.test(token) ? 2 : 0) + (/[-/.]/.test(token) ? 1 : 0);
    if (!best || score > best.score) best = { token, score };
  }
  return best?.token ?? null;
}

/** Works out the part number, maker and duty category from free text. */
export function analysePart(query) {
  const words = CATEGORY_WORDS.find(([, pattern]) => pattern.test(query))?.[0];
  let brand = BRANDS.find(({ pattern }) => pattern.test(query)) ?? null;
  const bearingContext = words === 'bearings' || brand?.category === 'bearings';
  const partNumber = findPartNumber(query, { bearingContext });
  const brandTyped = Boolean(brand);

  if (!brand && partNumber) {
    const name = NUMBER_FORMATS.find(([pattern]) => pattern.test(partNumber))?.[1];
    brand = BRANDS.find((entry) => entry.name === name) ?? null;
  }
  return {
    partNumber,
    brand: brand?.name ?? null,
    brandTyped,
    category: words ?? brand?.category ?? 'general',
  };
}

// ── Matching offers against the request ─────────────────────────────────────

const ALTERNATIVE_WORDS =
  /\b(aftermarket|after-market|replacements?|replaces?|replacing|compatible|equivalents?|alternatives?|interchange(able|s)?|cross[\s-]?ref(erence)?|substitutes?|fits|fit for|suitable for|non[\s-]?(oem|genuine)|ersatz(teil)?|passend|kompatibel|generic)\b|互換|替代|兼容|适用/i;

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with',
  'part', 'parts', 'spare', 'spares', 'no', 'number', 'new', 'oem', 'type', 'size',
]);

/** Every run of up to four neighbouring words, joined: "P55 3000" -> "p553000". */
function joinedRuns(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const runs = new Set();
  for (let start = 0; start < words.length; start++) {
    let run = '';
    for (let end = start; end < Math.min(start + 4, words.length); end++) {
      run += words[end];
      runs.add(run);
    }
  }
  return runs;
}

const singular = (word) => (word.length > 3 ? word.replace(/s$/, '') : word);

/** Share of the request (0 to 1) found in a title. Sizes and codes count double. */
export function relevance(query, title) {
  const runs = joinedRuns(title);
  const singulars = new Set([...runs].map(singular));
  let total = 0;
  let found = 0;
  for (const word of query.split(/\s+/)) {
    const key = compact(word);
    if (!key || STOP_WORDS.has(key)) continue;
    const weight = /\d/.test(key) ? 2 : 1;
    total += weight;
    if (runs.has(key) || singulars.has(singular(key))) found += weight;
  }
  return total ? found / total : 0;
}

/**
 * How an offer relates to the request:
 *   exact       - lists the same part number
 *   alternative - offered as a replacement for that part number
 *   check       - close, but the buyer must confirm the fit
 *   other       - probably something else
 */
export function classifyMatch({ part, query, title, fromAlternativeSearch = false }) {
  const score = relevance(query, title);
  if (!part.partNumber) return score >= 0.6 ? 'check' : 'other';

  const wanted = compact(part.partNumber);
  const runs = joinedRuns(title);
  const listed = runs.has(wanted);
  const soldAsAlternative = ALTERNATIVE_WORDS.test(title);
  if (listed) return soldAsAlternative ? 'alternative' : 'exact';

  // Same base number with a different suffix, such as 6205 and 6205ZZ.
  const variant = [...runs].some((run) => run.length > wanted.length && run.startsWith(wanted));
  if (variant) return 'check';
  return soldAsAlternative && fromAlternativeSearch && score >= 0.5 ? 'check' : 'other';
}
