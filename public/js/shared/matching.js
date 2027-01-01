// Does an offer match the request? Shops answer a search with neighbours, accessories and
// packs as well, so the title is read before its price is allowed to count.

import { BRANDS, compact } from './parts.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'x',
  'part', 'parts', 'spare', 'spares', 'no', 'number', 'new', 'oem', 'type', 'size', 'grade', 'class',
]);

const wordsOf = (text) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Writes sizes one way: "M12x100mm", "M12 X 100 mm" and "M12*100" all become "M12 100". */
const plainSizes = (text) => text.replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1 ').replace(/(\d)\s*mm\b/gi, '$1');

/** How many words of a title can make up one number: one more than in the request, and at least four. */
const longestRun = (query) => Math.max(4, ...query.split(/\s+/).map((word) => wordsOf(word).length + 1));

/** Every run of neighbouring words, joined: "P55 3000" -> "p553000". */
function joinedRuns(text, longest) {
  const words = wordsOf(text);
  const runs = new Set();
  for (let start = 0; start < words.length; start++) {
    let run = '';
    for (let end = start; end < Math.min(start + longest, words.length); end++) {
      run += words[end];
      runs.add(run);
    }
  }
  return runs;
}

const singular = (word) => (word.length > 3 ? word.replace(/s$/, '') : word);

/** The words of a request that count, each marked as found in the title or not. */
function wordsFound(query, title) {
  const wanted = plainSizes(query);
  const runs = joinedRuns(plainSizes(title), longestRun(wanted));
  const singulars = new Set([...runs].map(singular));
  return wanted
    .split(/\s+/)
    .map((word) => ({ word, key: compact(word) }))
    .filter(({ key }) => key && !STOP_WORDS.has(key))
    .map(({ word, key }) => ({ word, isSize: /\d/.test(key), found: runs.has(key) || singulars.has(singular(key)) }));
}

/** Share of the request (0 to 1) found in a title. Sizes and codes count double. */
export function relevance(query, title) {
  const weight = ({ isSize }) => (isSize ? 2 : 1);
  const words = wordsFound(query, title);
  const total = words.reduce((sum, word) => sum + weight(word), 0);
  return total ? words.filter(({ found }) => found).reduce((sum, word) => sum + weight(word), 0) / total : 0;
}

/** Sizes and codes of a request that the title does not mention. */
export const missingSizes = (query, title) => wordsFound(query, title).filter(({ isSize, found }) => isSize && !found).map(({ word }) => word);

// ── Accessories ─────────────────────────────────────────────────────────────

// Sold to go with a machine: an "angle grinder stand", a "cable for Leica total stations".
const ACCESSORY =
  /^(adapt[eo]rs?|armatures?|attachments?|bags?|batter(y|ies)|bits?|blades?|boards?|brackets?|brush(es)?|cables?|cards?|cases?|chargers?|chucks?|collectors?|collets?|connectors?|converters?|cords?|covers?|dis[ck]s?|displays?|flanges?|guards?|handles?|holders?|knobs?|labels?|lcd|manuals?|mounts?|nozzles?|pads?|plugs?|pouch(es)?|prisms?|protectors?|readers?|screens?|shields?|software|spanners?|stands?|stickers?|straps?|triggers?|tripods?|wheels?|wrench(es)?)$/;
// Words that only turn up on toys, prints and empty boxes.
const NOT_THE_THING = /\b(die-?cast|scale model|toys?|lego|key ?(chain|ring)s?|t-?shirts?|posters?|decals?|brochures?|empty box|box only|for parts)\b/i;
const INCLUDES = /^(with|w|and|incl|includes|including|no|without|free|bonus)$/;
const INTRODUCES_MACHINE = new Set(['for', 'fits', 'fit', 'suits', 'compatible']);

/** True when the title offers something that goes with the wanted thing, not the thing itself. */
function isAccessory(query, title) {
  const wanted = new Set(wordsOf(query).filter((word) => !STOP_WORDS.has(word)).map(singular));
  if (wordsOf(query).some((word) => ACCESSORY.test(word) || INTRODUCES_MACHINE.has(word))) return false; // it is what they want
  if (NOT_THE_THING.test(title) && !NOT_THE_THING.test(query)) return true;

  // "|" marks where one phrase ends, so "Angle Grinder, Paddle Switch" is not a switch.
  const words = title.toLowerCase().replace(/[,;|()[\]–—]|\s[-/]\s/g, ' | ').match(/[a-z0-9]+|\|/g) ?? [];
  const isWanted = words.map((word) => wanted.has(singular(word)));
  const isIncluded = (index) => words.slice(Math.max(0, index - 3), index).some((before) => INCLUDES.test(before)); // "with case"
  const isExtra = words.map((word, index) => ACCESSORY.test(word) && !isIncluded(index));

  const machine = words.findIndex((word) => INTRODUCES_MACHINE.has(word));
  if (machine >= 0) {
    if (!isWanted.slice(0, machine).includes(true) && isWanted.includes(true)) return true; // "Battery for Leica total station"
    // "total station data cable for TS02", but not "angle grinder with charger for 18 V"
    const comesWith = (index) => words.slice(Math.max(0, index - 2), index).some((before) => /^(with|w|incl|includes|including)$/.test(before));
    if ([machine - 1, machine - 2].some((index) => ACCESSORY.test(words[index] ?? '') && !comesWith(index))) return true;
  }
  const first = isWanted.indexOf(true);
  return words.some((word, index) => {
    if (!isExtra[index]) return false;
    if (index < first) return !(/^batter/.test(word) && index === first - 1); // but a "battery angle grinder" is one
    const phrase = words.slice(Math.max(0, index - 2), index);
    const nearest = [index - 1, index - 2].find((place) => isWanted[place]);
    return nearest !== undefined && !phrase.slice(phrase.length - (index - nearest)).includes('|'); // "angle grinder auxiliary handle"
  });
}

// ── Genuine parts and replacements ──────────────────────────────────────────

const ALTERNATIVE_WORDS =
  /\b(aftermarket|after-market|replacements?|replaces?|replacing|compatible|equivalents?|alternatives?|interchange(able|s)?|cross[\s-]?ref(erence)?|substitutes?|fits|fit for|suitable for|non[\s-]?(oem|genuine)|ersatz(teil)?|passend|kompatibel|generic)\b|互換|替代|兼容|适用/i;

/** "Seal kit for JCB 332/Y8994", or "Baldwin BT339, Donaldson P553000": made by someone else. */
function byAnotherMaker(brandName, title) {
  const brand = BRANDS.find(({ name }) => name === brandName);
  if (!brand) return false;
  const named = title.search(brand.pattern);
  if (named < 0) return false;
  if (/\b(for|fits?|suits?)\s+(the\s+)?$/i.test(title.slice(0, named))) return true;
  return BRANDS.some(({ name, category, pattern }) => {
    const place = name !== brandName && category === brand.category ? title.search(pattern) : -1;
    return place >= 0 && place < named;
  });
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
  if (!part.partNumber) return score >= 0.6 && !isAccessory(query, title) ? 'check' : 'other';

  const wanted = compact(part.partNumber);
  const runs = joinedRuns(title, longestRun(part.partNumber));
  const soldAsAlternative = ALTERNATIVE_WORDS.test(title);
  if (runs.has(wanted)) {
    if (NOT_THE_THING.test(title)) return 'other';
    return soldAsAlternative || byAnotherMaker(part.brand, title) ? 'alternative' : 'exact';
  }

  // Same base number with a different suffix, such as 6205 and 6205ZZ.
  const variant = [...runs].some((run) => run.length > wanted.length && run.startsWith(wanted));
  if (variant) return 'check';
  return soldAsAlternative && fromAlternativeSearch && score >= 0.5 ? 'check' : 'other';
}

// ── Packs ───────────────────────────────────────────────────────────────────

const PIECES = 'pcs?|pieces?|pk|packs?|count|ct|st(ü|ue)ck|stk';
const PACK_SIZES = [
  new RegExp(`\\b(?:packs?|sets?|lots?|box(?:es)?|bags?|cartons?|qty|quantity)\\s*(?:of\\b)?\\s*[.:(]?\\s*(\\d{1,4})\\b(?!\\s*(?:mm|cm|m|in|kg|g|v|w|a|x|")\\b)`, 'i'),
  new RegExp(`(?:^|[\\s(,/-])(\\d{1,4})\\s*-?\\s*(?:${PIECES})\\b`, 'i'),
  /^(\d{1,3})\s?[x*]\s+(?=[a-z])/i,
];

/** How many pieces one listing holds, read from its title: "(Pack of 25)", "10PCS", "Qty. 3", "2X New". */
export function packSize(title) {
  for (const pattern of PACK_SIZES) {
    const pieces = Number(title.match(pattern)?.[1]);
    if (pieces >= 1 && pieces <= 1000) return pieces;
  }
  return /\bpair of\b|\b1 pair\b/i.test(title) ? 2 : 1;
}
