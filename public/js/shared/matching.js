// Does an offer match the request? Shops answer a search with neighbours, accessories and
// packs as well, so the title is read before its price is allowed to count.

import { BRANDS, compact } from './parts.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'x',
  'part', 'parts', 'spare', 'spares', 'no', 'number', 'new', 'oem', 'type', 'size', 'grade', 'class',
]);

const wordsOf = (text) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

const UNITS = 'kw|hp|w|kva|v|vdc|vac|a|amps?|ma|hz|rpm|bar|mpa|kpa|psi|nm|kn|kg|g|tons?|tonnes?|t|l|lit(?:er|re)s?|ml|lpm|cm|m|inch(?:es)?|ft';
const DECIMAL = new RegExp(`(?<![\\w.,/-])(\\d+)[.,](\\d{1,2})(?=\\s*(?:mm|${UNITS})\\b|(?![\\w.,/-]))`, 'gi');
const SPACED_UNIT = new RegExp(`(\\d)\\s+(${UNITS})\\b`, 'gi');

/**
 * Writes sizes one way: "M12x100mm", "M12 X 100 mm" and "M12*100" all become "M12 100",
 * and "2.2 kW" and "2.2KW" become "2d2kw", which "22 kW" does not match.
 */
const plainSizes = (text) =>
  text
    .replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1 ')
    .replace(DECIMAL, '$1d$2')
    .replace(/(\d)\s*mm\b/gi, '$1')
    .replace(SPACED_UNIT, '$1$2')
    .replace(/\b(?:three|3)[\s-]*ph(?:ase)?\b/gi, '3phase')
    .replace(/\b(?:single|one|1)[\s-]*ph(?:ase)?\b/gi, '1phase')
    .replace(/\b(?:ss|stainless(?: steel)?)[\s-]*(304|316)(l?)\b|\b(304|316)(l?)[\s-]*(?:ss|stainless)\b/gi, 'ss$1$2$3$4');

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

/** Undoes plainSizes for people: "2d2kW" is "2.2 kW" again, or "2.2kW" when they typed it that way. */
function asTyped(word, query) {
  const text = word.replace(/^(\d+)d(\d)/, '$1.$2').replace(/^3phase$/, 'three-phase').replace(/^1phase$/, 'single-phase');
  return query.includes(text) ? text : text.replace(/^([\d.]+)([a-z]+)$/i, '$1 $2').replace(/^ss(?=\d)/, 'SS');
}

/** Sizes and codes of a request that the title does not mention. */
export const missingSizes = (query, title) =>
  wordsFound(query, title)
    .filter(({ isSize, found }) => isSize && !found)
    .map(({ word }) => asTyped(word, query));

// ── Accessories ─────────────────────────────────────────────────────────────

// Sold to go with a machine: an "angle grinder stand", a "cable for Leica total stations".
const ACCESSORY =
  /^(adapt[eo]rs?|armatures?|attachments?|bags?|batter(y|ies)|bits?|blades?|boards?|brackets?|brush(es)?|cables?|cards?|cases?|chargers?|chisels?|chucks?|collectors?|collets?|connectors?|converters?|cords?|covers?|diodes?|dis[ck]s?|displays?|flanges?|guards?|handles?|holders?|holsters?|igbts?|knobs?|labels?|lcd|leads?|links?|manuals?|mounts?|nozzles?|orings?|pads?|plugs?|pouch(es)?|probes?|prisms?|protectors?|readers?|rotors?|screens?|shields?|software|spanners?|stands?|stators?|stickers?|straps?|transistors?|triggers?|tripods?|wheels?|wrench(es)?)$/;
// Nobody lists these as an extra of a machine, so they count wherever they stand in the phrase.
const ALWAYS_SEPARATE = /^(bits?|chisels?|armatures?|stators?|igbts?|diodes?|transistors?|manuals?)$/;
// On the list above, but also tools that people look for by themselves.
const ALSO_A_TOOL = /^(wrench(es)?|spanners?|tripods?)$/;
// Words that only turn up on toys, prints, books and empty boxes.
const NOT_THE_THING =
  /\b(die-?cast|scale model|toys?|lego|key ?(chain|ring)s?|t-?shirts?|posters?|decals?|brochures?|empty box|box only|for parts|(catalogu?e?|manual) (book|pdf)|(parts?|service|owner'?s?|operators?|operat(ing|ions?)|maintenance|repair|workshop|shop|instructions?|user|technical|sales)\W+(\w+\W+){0,2}(manuals?|catalogu?e?s?|handbooks?|guides?|books?))\b/i;
const INCLUDES = /^(with|w|and|incl|includes|including|no|without|free|bonus)$/;
const INTRODUCES_MACHINE = new Set(['for', 'fits', 'fit', 'suits', 'compatible']);

/**
 * True when the title offers something that goes with the wanted thing, not the thing itself.
 * A title with the wanted part number in it, `numbered`, needs to name an accessory.
 */
function isAccessory(query, title, { numbered = false } = {}) {
  const wanted = new Set(wordsOf(query).filter((word) => !STOP_WORDS.has(word)).map(singular));
  if (NOT_THE_THING.test(title) && !NOT_THE_THING.test(query)) return true;
  if (wordsOf(query).some((word) => (ACCESSORY.test(word) && !ALSO_A_TOOL.test(word)) || INTRODUCES_MACHINE.has(word))) return false; // it is what they want

  // "|" marks where one phrase ends, so "Angle Grinder, Paddle Switch" is not a switch.
  const phrases = title.toLowerCase().replace(/\bo[\s-]rings?\b/g, 'oring').replace(/\s[+&]\s*/g, ' and ').replace(/[,;|()[\]–—]|\s[-/]\s/g, ' | ');
  const words = phrases.match(/[a-z0-9]+|\|/g) ?? [];
  const isWanted = words.map((word) => wanted.has(singular(word)));
  const isIncluded = (index) => words.slice(Math.max(0, index - 3), index).some((before) => INCLUDES.test(before)); // "with case"
  const isExtra = words.map((word, index) => ACCESSORY.test(word) && !isWanted[index] && !isIncluded(index));

  const machine = words.findIndex((word) => INTRODUCES_MACHINE.has(word));
  if (machine >= 0) {
    const offered = words.slice(0, machine);
    const isNamed = !numbered || offered.some((word) => ACCESSORY.test(word));
    if (isNamed && !isWanted.slice(0, machine).includes(true) && isWanted.includes(true)) return true; // "Battery for Leica total station"
    // "total station data cable for TS02", but not "angle grinder with charger for 18 V"
    const comesWith = (index) => words.slice(Math.max(0, index - 2), index).some((before) => /^(with|w|incl|includes|including)$/.test(before));
    if ([machine - 1, machine - 2].some((index) => ACCESSORY.test(words[index] ?? '') && !comesWith(index))) return true;
  }
  const first = isWanted.indexOf(true);
  return words.some((word, index) => {
    if (!isExtra[index]) return false;
    if (index < first) return !(/^batter/.test(word) && index === first - 1); // but a "battery angle grinder" is one
    if (ALWAYS_SEPARATE.test(word)) return isWanted.slice(words.lastIndexOf('|', index) + 1, index).includes(true); // "rotary hammer masonry drill bit"
    const phrase = words.slice(Math.max(0, index - 2), index);
    const nearest = [index - 1, index - 2].find((place) => isWanted[place]);
    return nearest !== undefined && !phrase.slice(phrase.length - (index - nearest)).includes('|'); // "angle grinder auxiliary handle"
  });
}

// ── Machines ────────────────────────────────────────────────────────────────

// The least a machine costs, in US dollars. For less than that a shop sells a part of one, or a toy.
const MACHINES = [
  ['plate compactors?|((tamping|vibratory|trench) )?rammers?|power trowels?', 150],
  ['((concrete|cement|mortar) )mixers?', 50],
  ['(concrete|poker|needle) vibrators?', 40],
  ['(concrete|wall|floor|masonry) (saws?|cutters?)', 50],
  ['(rebar|bar) (benders?|cutters?|bending machines?|cutting machines?)', 40],
  ['core (drill|drilling|cutting) machines?', 60],
  ['(demolition|jack|breaker) ?hammers?|(concrete|demolition) breakers?', 60],
  ['rotary hammers?', 25],
  ['(hammer|impact) drills?', 15],
  ['angle grinders?', 15],
  ['total stations?', 250],
  ['theodolites?', 60],
  ['(auto(matic)?|dumpy|optical) levels?', 45],
  ['(rebound|schmidt|concrete test) hammers?', 45],
  ['rebar (locators?|scanners?|detectors?)|cover ?meters?', 50],
  ['ultrasonic thickness (gauges?|meters?)', 40],
  ['welding machines?|(arc|mig|tig|inverter) welders?|welders?', 35],
  ['(diesel|petrol|gasoline|inverter|portable|silent) generators?|gensets?', 90],
  ['((mini|wheeled|crawler) )?excavators?|backhoe loaders?|wheel loaders?|bulldozers?|forklifts?', 1500],
  ['lathes?|milling machines?', 50],
  ['(bench|pillar|magnetic) drills?|drill press(es)?|drilling machines?', 25],
  ['(three|3)[ -]phase motors?|induction motors?', 35],
  ['vfds?|(variable )?frequency (drives?|inverters?|converters?)', 30],
  ['hydraulic (power (packs?|units?)|press(es)?)', 60],
  ['(hydraulic )?hose crimp(ers?|ing machines?)', 60],
  ['chain (hoists?|blocks?|pulley blocks?)', 25],
].map(([name, usd]) => ({ pattern: new RegExp(`^(.*?)\\b(?:${name})\\b(.*)$`, 'i'), usd }));

// Words that can follow a machine's name without turning it into something else.
const DESCRIBES_MACHINE =
  /^(and|with|machine|tool|set|cordless|corded|electric|battery|brushless|petrol|diesel|gasoline|manual|hydraulic|pneumatic|digital|automatic|semi|inverter|portable|mini|small|heavy|duty|industrial|professional|pro|sds|plus|max|hex|speed|variable|single|three|phase|reversible|vibratory|new|used|arc|mma|mig|tig|mm|cm|inch|kw|w|hp|v|kg|ton|tons|l|litre|litres|liter|liters|nm|rpm|amp|amps|a|surveying|survey|instrument)$/;
const PART_WORD =
  /^(bearings?|belts?|buckets?|bush(es|ings?)?|carburett?ors?|clutch(es)?|drums?|engines?|filters?|gaskets?|gears?|hoses?|kits?|motors?|parts?|pins?|pistons?|pulleys?|pumps?|seals?|spares?|springs?|switch(es)?|teeth|tooth|tracks?|tyres?|tires?|valves?)$/;

/** The least that the machine in a request costs, or 0 when the request is for something else. */
function leastPrice(query) {
  for (const { pattern, usd } of MACHINES) {
    const found = query.match(pattern);
    if (!found) continue;
    const [before, after] = [wordsOf(found[1]), wordsOf(found.at(-1))];
    const isPart = before.some((word) => PART_WORD.test(word) || ACCESSORY.test(word) || INTRODUCES_MACHINE.has(word));
    return isPart || !after.every((word) => /\d/.test(word) || DESCRIBES_MACHINE.test(word)) ? 0 : usd;
  }
  return 0;
}

// What a shop files an offer under says more than its title. No machine is filed under these.
const KIND_OF_PART = /\b(parts|accessories|attachments|bits|blades|dis[ck]s|batteries|chargers|transistors?|diodes?|semiconductors?|igbt)\b/i;
const KIND_OF_PRINT = /\b(manuals?|books?|magazines?|catalogs?|literature|brochures?|toys?|diecast|collectibles?|memorabilia|clothing|decals?|stickers?|posters?)\b/i;

/** True when the price or the shop's own filing shows that an offer is not the machine asked for. */
function isPartOfMachine(query, kind, priceUsd) {
  const least = leastPrice(query);
  return least > 0 && ((priceUsd > 0 && priceUsd < least) || KIND_OF_PART.test(kind));
}

// ── Genuine parts and replacements ──────────────────────────────────────────

const ALTERNATIVE_WORDS =
  /\b(aftermarket|after-market|replacements?|replaces?|replacing|compatible|equivalents?|alternatives?|interchange(able|s)?|cross[\s-]?ref(erence)?|substitutes?|fits|fit for|suitable for|non[\s-]?(oem|genuine)|ersatz(teil)?|passend|kompatibel|generic)\b|互換|替代|兼容|适用/i;

/** A number however a shop writes it: "P553000" is also "P55-3000" and "P 55 3000". */
const loosely = (number) => [...compact(number)].join('[^a-z0-9]*');

/** "Seal kit for JCB 332/Y8994", or "Baldwin BT339, Donaldson P553000": made by someone else. */
function byAnotherMaker({ brand: brandName, brandTyped, partNumber }, title) {
  const brand = BRANDS.find(({ name }) => name === brandName);
  const named = brand ? title.search(brand.pattern) : -1;
  const genuine = named >= 0 && /\b(genuine|original|authentic)\b/i.test(title);
  const madeFor = new RegExp(`\\b(for|fits?|suits?)\\s+(\\S+\\s+){0,3}${loosely(partNumber)}(?![a-z0-9])`, 'i');
  if (!genuine && madeFor.test(title)) return true;
  if (!brand) return false;

  const firstRival = Math.min(
    ...BRANDS.filter(({ name, category }) => name !== brandName && category === brand.category)
      .map(({ pattern }) => title.search(pattern))
      .filter((place) => place >= 0),
  );
  if (named >= 0) return firstRival < named || /\b(for|fits?|suits?)\s+(the\s+)?$/i.test(title.slice(0, named));
  // Every maker of bearings uses the same numbers, so a title without the maker is another make.
  return brandTyped && (firstRival < Infinity || brand.category === 'bearings');
}

/** "Carbon brushes for Makita HR2630" are not the drill itself. */
function goesWithNumber({ partNumber, category }, query, title) {
  const named = query.replace(new RegExp(loosely(partNumber), 'i'), ' ');
  const isMachine = ['tools', 'instruments', 'construction'].includes(category) && /[a-z]/i.test(partNumber) && !/\//.test(partNumber);
  const saysWhat = wordsOf(named).some((word) => !STOP_WORDS.has(word) && !BRANDS.some(({ pattern }) => pattern.test(word)));
  const offered = title.toLowerCase().replace(/^\W*((\d+ ?pcs?|new)\W+)*for\b/, ''); // "For Mitutoyo 500-196-30" is a copy
  if (isMachine || saysWhat) return isAccessory(query, offered, { numbered: true });
  const [before, machine] = offered.split(/\b(?:for|fits?|suits?|compatible)\b/);
  return machine !== undefined && wordsOf(before).slice(-2).some((word) => ACCESSORY.test(word));
}

/**
 * How an offer relates to the request. `kind` is what the shop files it under.
 *   exact       - lists the same part number
 *   alternative - offered as a replacement for that part number
 *   check       - close, but the buyer must confirm the fit
 *   other       - probably something else
 */
export function classifyMatch({ part, query, title, kind = '', priceUsd = 0, fromAlternativeSearch = false }) {
  if (KIND_OF_PRINT.test(kind) && !KIND_OF_PRINT.test(query)) return 'other';
  const score = relevance(query, `${title} | ${kind}`);
  if (!part.partNumber) {
    return score >= 0.6 && !isAccessory(query, title) && !isPartOfMachine(query, kind, priceUsd) ? 'check' : 'other';
  }

  const wanted = compact(part.partNumber);
  const runs = joinedRuns(title, longestRun(part.partNumber));
  const soldAsAlternative = ALTERNATIVE_WORDS.test(title);
  if (runs.has(wanted)) {
    if (NOT_THE_THING.test(title) || goesWithNumber(part, query, title)) return 'other';
    return soldAsAlternative || byAnotherMaker(part, title) ? 'alternative' : 'exact';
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
