// Understands what a buyer typed: is there a manufacturer part number in it, and whose is it?

export const BRANDS = [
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
  ['Havells', /\bhavells\b/i, 'electrical'],
  ['Legrand', /\blegrand\b/i, 'electrical'],
  ['Polycab', /\bpolycab\b/i, 'cables'],
  ['Hilti', /\bhilti\b/i, 'tools'],
  ['Makita', /\bmakita\b/i, 'tools'],
  ['DeWalt', /\bde\s?walt\b/i, 'tools'],
  ['Milwaukee', /\bmilwaukee\b/i, 'tools'],
  ['Metabo', /\bmetabo\b/i, 'tools'],
  ['HiKOKI', /\bhikoki\b/i, 'tools'],
  ['Husqvarna', /\bhusqvarna\b/i, 'tools'],
  ['Stihl', /\bstihl\b/i, 'tools'],
  ['ESAB', /\besab\b/i, 'tools'],
  ['fischer', /\bfischer\b/i, 'fasteners'],
  ['Simpson Strong-Tie', /\bstrong[\s-]?tie\b/i, 'fasteners'],
  ['Leica', /\bleica\b/i, 'instruments'],
  ['Topcon', /\btopcon\b/i, 'instruments'],
  ['Trimble', /\btrimble\b/i, 'instruments'],
  ['Sokkia', /\bsokkia\b/i, 'instruments'],
  ['Stabila', /\bstabila\b/i, 'instruments'],
  ['Proceq', /\bproceq\b/i, 'instruments'],
  ['Mitutoyo', /\bmitutoyo\b/i, 'instruments'],
  ['Fluke', /\bfluke\b/i, 'instruments'],
  ['Wacker Neuson', /\bwacker\b/i, 'construction'],
  ['Sika', /\bsika\b/i, 'materials'],
  ['Fosroc', /\bfosroc\b/i, 'materials'],
  ['Honeywell', /\bhoneywell\b/i, 'general'],
].map(([name, pattern, category]) => ({ name, pattern, category }));

// Number formats distinctive enough to suggest a maker when no brand is typed.
const NUMBER_FORMATS = [
  [/^\d{3}\/[A-Z]?\d{4,5}$/i, 'JCB'],
  [/^P\d{6}$/i, 'Donaldson'],
  [/^(LF|FF|HF|FS|WF)\d{3,5}$/i, 'Fleetguard'],
  [/^\d[A-Z]-\d{4}$/i, 'Caterpillar'],
  [/^R9\d{8}$/i, 'Bosch Rexroth'],
];

// The first match counts, so the more telling words come first.
const CATEGORY_WORDS = [
  ['bearings', /\bbearings?\b/i],
  ['seals', /\b(seals?|o-?rings?|gaskets?|packing)\b/i],
  ['filters', /\bfilters?\b/i],
  ['instruments', /\b(total stations?|theodolites?|(auto(matic)?|laser|spirit|digital|dumpy) levels?|distance (meters?|measurers?)|(rebound|schmidt|test) hammers?|calipers?|micrometers?|(dial|pressure|feeler|height|thread) (gauges?|indicators?)|multimeters?|rebar (locators?|detectors?|scanners?)|cover ?meters?|moisture meters?|slump cones?|cube mou?lds?)\b/i],
  ['mining_drilling', /\b(button bits?|drill (rods?|steels?|strings?)|dth|down[\s-]the[\s-]hole|rock drills?|shank adapters?|tricone)\b/i],
  ['tools', /\b(drills?|drill bits?|rotary hammers?|(demolition|jack|impact|chipping) (hammers?|drills?|drivers?|wrench(es)?)|(concrete|rock|demolition|hydraulic|pavement) breakers?|grinders?|sanders?|(jig|circular|cut-?off|chop|band|mitre|miter|core|concrete|wall|floor) ?(saws?|cutters?)|(cutting|grinding|flap|diamond) (discs?|disks?|wheels?|blades?)|nail guns?|torque wrench(es)?|heat guns?|welders?|welding)\b/i],
  ['safety', /\b((safety|hard|bump) ?(helmets?|hats?|harness(es)?|shoes|boots|gloves|glasses|goggles|vests?|nets?)|full[\s-]body harness(es)?|lanyards?|respirators?|ear ?(muffs?|plugs?)|fall arrest(ers?)?)\b/i],
  ['construction', /\b((concrete|poker|needle|mortar) (vibrators?|mixers?|pumps?)|plate compactors?|(power )?trowels?|rammers?|excavators?|backhoes?|(wheel )?loaders?|bulldozers?|cranes?|scaffold(ing)?|acrow props?)\b/i],
  ['fasteners', /\b(bolts?|nuts?|screws?|washers?|studs?|rivets?|anchors?|threaded rods?|fasteners?)\b/i],
  ['pneumatic', /\bpneumatics?\b/i],
  ['hydraulic', /\bhydraulics?\b/i],
  ['cables', /\b(cables?|wires?|cords?)\b/i],
  ['compressors', /\bcompressors?\b/i],
  ['electrical', /\b(motors?|relays?|contactors?|breakers?|sensors?|switch(es)?|plc|mcbs?|mccbs?|electrical)\b/i],
  ['engines', /\b(engines?|pistons?|injectors?|turbos?|turbochargers?)\b/i],
  ['materials', /\b(cement|concrete|rebars?|(tmt|reinforcing|reinforcement|deformed) (bars?|steel)|sand|aggregates?|bricks?|blocks?|plywood|formwork|shuttering|grout|mortar|admixtures?|waterproofing|geotextiles?|bitumen|(steel|ms|gi) (beams?|plates?|angles?|channels?|pipes?|sheets?|flats?)|[ih][\s-]?beams?|ismb|ismc)\b/i],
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
  /^(fe|s|e)\d{3}[a-z]{0,2}$/i, // steel grade such as Fe500D, S355JR or E250
];

// The same, with a space before the unit: "1440 rpm", "2360 mm". Single letters are
// left out, because they are also suffixes of part numbers, as in "30205 A".
const UNIT =
  /^(mm|cm|inch(es)?|ft|bar|mpa|kpa|psi|kw|hp|watts?|kva|vdc|vac|volts?|amps?|ma|hz|rpm|r\/min|kg|lbs?|oz|lit(er|re)s?|ml|cc|lpm|l\/min|gpm|nm|tons?|tonnes?|pcs|pieces|teeth|poles?|micron|µm)\b/i;

// The same, with a space after the standard or grade: "IS 2062", "DIN 933", "Fe 500D".
const STANDARD = /^(is|din|iso|en|bs|jis|astm|asme|ansi|aisi|sae|uni|gb|fe|grade|gr|class|sch|schedule|opc|ppc)\.?$/i;

const isBareYear = (token) => /^(19[5-9]\d|20[0-4]\d)$/.test(token);

export const compact = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

function findPartNumber(query, { bearingContext }) {
  let best = null;
  const words = query.split(/[\s,;()[\]]+/);
  for (const [index, raw] of words.entries()) {
    const token = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9"”]+$/g, '');
    const digits = token.replace(/\D/g, '').length;
    if (digits < 3 || compact(token).length < 4 || token.length > 30) continue;
    if (!/^[A-Za-z0-9][A-Za-z0-9./_-]*$/.test(token)) continue;
    if (SPECIFICATION.some((pattern) => pattern.test(token))) continue;
    if (isBareYear(token) && !bearingContext) continue;
    if (/^[\d.]+$/.test(token) && UNIT.test(words[index + 1] ?? '')) continue;
    if (STANDARD.test(words[index - 1] ?? '')) continue;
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

/**
 * What to search for on a line of a parts list. A part number alone is often ambiguous, so the
 * maker is added when the description names one. "for" introduces the machine a
 * part goes into, which is not its maker.
 */
export function lineSearch({ part, description }) {
  if (!description || analysePart(part).brandTyped) return part;
  const { brand, brandTyped } = analysePart(description.replace(/\bfor\b.*/i, ''));
  return brandTyped ? `${brand} ${part}` : part;
}
