import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyMatch, missingSizes, packSize } from '../public/js/shared/matching.js';
import { analysePart } from '../public/js/shared/parts.js';

const numbers = [
  ['Atlas Copco 57788856', '57788856', 'Atlas Copco'],
  ['Donaldson P553000 filter', 'P553000', 'Donaldson'],
  ['P553000', 'P553000', 'Donaldson'],
  ['JCB 332/C4803 seal kit', '332/C4803', 'JCB'],
  ['332/C4803', '332/C4803', 'JCB'],
  ['three-phase motor 1.5 kW 1440 rpm 90L', null, null],
  ['conveyor belt 2360 mm', null, null],
  ['SKF 6205 in stock', '6205', 'SKF'],
  ['Timken 30205 A', '30205', 'Timken'],
  ['1R-0750', '1R-0750', 'Caterpillar'],
  ['SKF 6205-2RS bearing', '6205-2RS', 'SKF'],
  ['6205 deep groove ball bearing NSK', '6205', 'NSK'],
  ['bearing 2205', '2205', null],
  ['Siemens 6ES7214-1AG40-0XB0', '6ES7214-1AG40-0XB0', 'Siemens'],
  ['57788856', '57788856', null], // eight digits alone do not say who made it
  ['Makita HR2630 rotary hammer', 'HR2630', 'Makita'],
  ['Leica total station', null, 'Leica'],
];
for (const [query, partNumber, brand] of numbers) {
  test(`finds the part number in "${query}"`, () => {
    const part = analysePart(query);
    assert.equal(part.partNumber, partNumber);
    assert.equal(part.brand, brand);
  });
}

const descriptions = [
  'hydraulic piston seal 80mm NBR',
  'M8 hex bolt grade 8.8 stainless',
  'M8x1.25 bolt 10.9',
  'DN50 ball valve SS316 flanged PN16',
  'Parker O-ring 50x3 NBR 70',
  'LAPP cable 3G2.5 flexible',
  'timing belt 1500mm length 20mm wide',
  'centrifugal water pump 5.5kw 3 phase',
  'Toyota Camry 2018 brake pads',
  '80mm piston seal NBR JCB 220',
  'hydraulic hose 1/2in 350bar',
  'fuse 10A 250V',
  'TMT bar Fe 500D 12 mm',
  'IS 2062 steel plate 10 mm',
  'DIN 933 M16x60 hex bolt 10.9',
  'S355JR plate 2000x1000',
  'OPC 53 grade cement 50 kg',
  'MS angle 50x50x6',
];
for (const query of descriptions) {
  test(`does not mistake a size or grade for a part number in "${query}"`, () => {
    assert.equal(analysePart(query).partNumber, null);
  });
}

test('picks a duty category from the words, then the brand', () => {
  assert.equal(analysePart('JCB 332/C4803 seal kit').category, 'seals');
  assert.equal(analysePart('SKF 6205').category, 'bearings');
  assert.equal(analysePart('something else').category, 'general');
});

test('knows what civil engineers buy as well', () => {
  const category = (query) => analysePart(query).category;
  for (const [query, expected] of [
    ['concrete rebound hammer', 'instruments'],
    ['Leica total station', 'instruments'],
    ['rotary hammer SDS plus 800W', 'tools'],
    ['hydraulic breaker chisel', 'tools'],
    ['Hilti', 'tools'],
    ['full body harness', 'safety'],
    ['concrete needle vibrator 1.5 HP', 'construction'],
    ['plate compactor', 'construction'],
    ['wedge anchor M12 x 100', 'fasteners'],
    ['TMT bar Fe 500D 12 mm', 'materials'],
    ['OPC 53 grade cement', 'materials'],
    ['ISMB 200 beam', 'materials'],
    ['miniature circuit breaker 16A', 'electrical'],
    ['button bit 45 mm', 'mining_drilling'],
  ]) assert.equal(category(query), expected, query);
});

test('sorts offers by how well they match', () => {
  const query = 'SKF 6205-2RS bearing';
  const part = analysePart(query);
  const match = (title, fromAlternativeSearch) => classifyMatch({ part, query, title, fromAlternativeSearch });
  assert.equal(match('SKF 6205-2RS C3 deep groove'), 'exact');
  assert.equal(match('6205 2RS sealed bearing 25x52x15'), 'alternative'); // the size is right, but it is not said to be an SKF
  assert.equal(match('1PCS New For KOYO 6205-2RS Deep Groove Ball Bearings 25x52x15mm'), 'alternative');
  assert.equal(match('Replacement for SKF 6205-2RS bearing'), 'alternative');
  assert.equal(match('SKF 6205-2RSH'), 'check'); // same base, different suffix
  assert.equal(match('16205-2RS bearing'), 'other'); // must not match inside a longer number
  assert.equal(match('Bearing puller set'), 'other');
});

test('matches a part number however the seller punctuates it', () => {
  const query = 'Donaldson P553000';
  const part = analysePart(query);
  for (const title of ['Donaldson P55-3000 oil filter', 'DONALDSON P553000', 'Filter P55 3000 Donaldson']) {
    assert.equal(classifyMatch({ part, query, title }), 'exact', title);
  }
});

test('matches part numbers made of many pieces', () => {
  const query = 'Festo DSBC-50-100-PPVA-N3';
  const part = analysePart(query);
  const match = (title) => classifyMatch({ part, query, title });
  assert.equal(match('Festo DSBC-50-100-PPVA-N3 pneumatic cylinder'), 'exact');
  assert.equal(match('Festo DSBC 50 100 PPVA N 3 cylinder'), 'exact');
  assert.equal(match('Cylinder compatible with DSBC-50-100-PPVA-N3'), 'alternative');
  assert.equal(match('Festo DSBC-50-100-PPVA-N3T1'), 'check');
  assert.equal(match('Festo DSBC-50-125-PPVA-N3'), 'other'); // another stroke
});

test('describes loose matches honestly when there is no part number', () => {
  const query = 'hydraulic piston seal 80mm NBR';
  const part = analysePart(query);
  assert.equal(classifyMatch({ part, query, title: 'Hydraulic Piston Seals 80 mm NBR 90' }), 'check');
  assert.equal(classifyMatch({ part, query, title: 'Garden hose 20m' }), 'other');
});

// Real titles from live searches, so the rules are held to what sellers write.
// A title can come with its price and the category it was listed in.
const sorted = (query, titles) => {
  const part = analysePart(query);
  return Object.entries(titles).flatMap(([expected, list]) =>
    list.map((entry) => {
      const [title, priceUsd, kind] = [entry].flat();
      return [classifyMatch({ part, query, title, priceUsd, kind }), expected, title];
    }),
  );
};
const checkTitles = (query, titles) => {
  for (const [found, expected, title] of sorted(query, titles)) assert.equal(found, expected, `${query}: ${title}`);
};

test('tells a machine from the accessories that share its words', () => {
  checkTitles('Leica total station', {
    check: [
      'Leica TCR303 Total Station For Surveying w/ Case and Accessories - READ',
      '1PC USED Leica TC702 Total Station (DHL or FedEx) #H543CC YD',
      '1PCS Leica S910 Laser Rangefinder 300m High Precision Handheld Total Station',
    ],
    other: [
      'Small 0B 5 pin Data Cable Bluetooth Adapter for Leica Total Station 100m Range',
      'Onboard surveying software for LEICA TPS1000 Total Station Reference Manual',
      '565854 12V Battery Power Cable Leica TPS110 TPS400 TPS800 TCRP1203 Total Station',
      'For 563625 GEV102 Leica Total Station 9 Pin COM Data Cable',
      'Total Station Leica  PC and Data Collector cable for TS02/06/09 TPS1200/1800',
      'LETER 360° Degree Reflective Prism For LEICA Total Station GRZ4',
      'DNA Digital Level TPS TS30 Total Station USB 5pin Data Cable Computer for Leica',
      'Battery For Leica TS30 Total Station TM30 Total Stations TS60 GEB241 GEB242',
      'Leica Total Station scale model 1:10',
    ],
  });
  checkTitles('angle grinder', {
    check: [
      'Hoteche 4-1/2" Electric Variable Speed Angle Grinder 750W P800421A',
      'Cordless Angle Grinder 4.5" for Milwaukee M18V Battery8500 RPM GRINDING CUTTING',
      'Corded Angle Grinder 4-1/2 In Adjustable Side Handle Variable Speed Metal',
      'Ryobi AG4031G 5/8"-11 4-1/2" 5.5 Amp Corded Angle Grinder 120V, No Guard Handle',
      'Bosch GWS10-450P 4-1/2 In. Ergonomic Angle Grinder with Paddle Switch 10 Amp',
      'Battery angle grinder 20V',
      'Makita 18V angle grinder with battery charger for professionals',
    ],
    other: [
      'Angle Grinder Auxiliary Handle M8/M10 Angle Grinder Side Handles Plastic Black',
      'Hand Angle Grinder Converter To Cutter Machine Refit Bracket',
      '10pcs 3 Inch Mini Cutting Discs Resin 75mm Wheels for Angle Grinder Metal Steel',
      'Universal Adjustable Angle Grinder Stand Grinder Holder Sliding Handle bracket',
      '2 Pack Angle Grinder Adapter with 5/8"-11 to 1/4 1/8 Collet',
      'Dewalt Angle Grinder Dust Collector / Vacuum Attachment',
    ],
  });
});

test('tells a tool from its bits, its spares and its manuals', () => {
  checkTitles('rotary hammer SDS plus', {
    check: [
      'Bosch GBH 2-26 DRE SDS Plus Rotary Hammer 800W 220V',
      'Cordless Rotary Hammer SDS Plus 20V with 3 Drill Bits and Case',
      'VEVOR SDS-Plus Rotary Hammer Drill 1" 1500W + 2 Chisels + 3 Drill Bits',
    ],
    other: [
      '25PCS SDS Plus 3/16" X6" Rotary Hammer Concrete Masonry Drill Bit Carbide Tip',
      '11PCs SDS-Plus Rotary Hammer Carbon steel Drill Bits with Storage Aluminum Case',
      'SDS Plus Rotary Hammer Chisel Set 5 Piece',
    ],
  });
  checkTitles('Makita HR2630', {
    exact: [
      'Makita HR2630 26mm SDS-Plus Rotary Hammer Drill 800W 240V',
      'Makita HR2630 1" SDS+ 3-Mode Rotary Hammer w/ Depth Gauge & Case',
    ],
    other: [
      'MAKITA ARMATURE ROTOR FOR HR2600 HR2610 HR2611F HR2630 HR2631F 515359-7 240V',
      'Carbon Brushes for Makita HR2630 / HR2811FT Rotary Hammer 5x11x15.5 mm CB-325',
      'Makita HR2630 Armature 515359-7 220V',
    ],
  });
  checkTitles('Mitutoyo 500-196-30', {
    exact: ['Mitutoyo Digital Caliper Standard 500-196-30 0-150mm 0-6 Absolute AOS Digimatic'],
    alternative: ['For Mitu-toyo 500-196-30 0-150mm 0-6" Absolute Digital Digimatic Vernier Caliper'],
    other: ['Caliper Wall Mount Holder for Mitutoyo Digimatic 500-196-30 150 mm in Black ABS'],
  });
  checkTitles('digital torque wrench 200 Nm', {
    check: ['Digital Torque Wrench 1/2" Drive 10-200 N.m Adjustable'],
    other: ['DISEN 1/2" Digital Torque Adapter Set (10-200 N.m / 7.4-147.5 ft-lb), Blue', 'Digital Torque Adapter 1/2 Inch Drive 10-200 Nm 7.4-147.5 Ft-Lb Accuracy Buzzer'],
  });
  checkTitles('roller chain 08B-1', {
    exact: ['1.5M 08B-1 Roller Chain Drive Chain 1/2" Bent Ear Width 9.5mm +Chain Lock'],
    other: ['10 PCS 08B-1 Chain Connector 12.7mm Pitch for #40 40H Roller Sprocket Chain'],
  });
});

test('knows what a machine costs at the very least, and where shops file its parts', () => {
  checkTitles('plate compactor', {
    check: [['VEVOR Plate Compactor 6.5HP 196cc Gas Engine 4200lbs', 559, 'Walk-Behind Compactors']],
    other: [
      ['Multiquip Mikasa Plate Compactor Part # 050101150 - O-Ring G-115 MVH-702', 20, 'Walk-Behind Compactors'],
      ['Clutch Assembly for Wacker Neuson 86968 5000086968 Walk Behind Plate Compactor', 135.25, 'Walk-Behind Compactors'],
      ['WACKER VPG 155 160KB 160B PLATE COMPACTOR PARTS OPERATION & MAINTENANCE MANUAL', 15, 'Heavy Equipment Manuals & Books'],
      ['WACKER BPU 3050A PLATE COMPACTOR PARTS CATALOG BOOK MANUAL BOOK', 180],
      ['WACKER VPG165A VPG170A Compactor VIBRATORY Plate Owner Operator Manual Book', 180],
    ],
  });
  checkTitles('welding machine inverter', {
    check: [['MMA 200A Inverter Welding Machine ARC Stick Welder 220V', 79, 'Stick Welders']],
    other: [
      ['1PCS New welding machine inverter commonly used 40A 1200V FGL40N120AND', 9],
      ['20 pieces YGW40N120F2 welding machine inverter 40A1200V', 60, 'IGBT Transistors'],
    ],
  });
  checkTitles('concrete vibrator', {
    check: [['Concrete Vibratory Screed, Vibration Tool, Vibration Leveling Machine, Portable', 124.37, 'Concrete Vibrators']],
    other: [['100W Vibration Motor with Plug+Switch Concrete Vibration Motor Single-phase 110V', 34.54, 'Vibration Motors']],
  });
  // The same words in a request for a part of a machine set no least price.
  checkTitles('plate compactor belt', { check: [['V belt for Wacker plate compactor', 12]] });
  checkTitles('concrete mixer drum gear', { check: [['Concrete mixer drum gear ring 12 teeth', 18]] });
  checkTitles('angle grinder carbon brush', { check: [['Carbon brush for Bosch angle grinder 5x8x15', 4]] });
});

test('reads a size with or without a space before the unit', () => {
  const missing = (query, title) => missingSizes(query, title);
  assert.deepEqual(missing('VFD 2.2 kW', 'VEVOR 2.2KW 3HP VFD Inverter 220V Single to 3 Phase Variable Frequency Drive'), []);
  assert.deepEqual(missing('VFD 2.2kW', 'New Delta 2.2 kW Inverter VFD022M43B'), []);
  assert.deepEqual(missing('VFD 2.2 kW', 'Delta VFD 22 kW inverter'), ['2.2 kW']);
  assert.deepEqual(missing('motor 1.5 kW', 'Dayton 1.5 HP 3-Phase Motor 1750 RPM'), ['1.5 kW']);
  assert.deepEqual(missing('torque wrench 200 Nm', 'Torque Wrench 10-200 N.m'), []);
  assert.deepEqual(missing('three-phase motor', 'Motor 3 Ph 1 HP'), []);
  assert.deepEqual(missing('ball valve DN50 SS316', 'DN50 ball valve 316 stainless'), []);
  assert.deepEqual(missing('ball valve DN50 SS316', 'DN50 Ball Valve Stainless Steel 304'), ['SS316']);
});

test('does not hide an accessory from someone who wants one', () => {
  checkTitles('battery for Leica total station', { check: ['Battery For Leica TS30 Total Station TM30 TS60 GEB241 GEB242'] });
  checkTitles('angle grinder stand', { check: ['Universal Adjustable Angle Grinder Stand Grinder Holder Sliding Handle bracket'] });
});

test('tells the original from a copy by how the makers are named', () => {
  checkTitles('Donaldson P553000', {
    exact: [
      'Donaldson Lube Filter P553000/ Wix 51748, 51748MP, 51748XD, 57500.',
      'P553000 Donaldson Lube Filter SK-34231113JE',
      'DONALDSON P553000 LUBE FILTER, SPIN-ON FULL FLOW GENUINE',
    ],
    alternative: [
      'Fleetguard LF9009 Wix 51748XD Donaldson P553000 Filter',
      'MINNPAR LUBE FILTER REPLACES DONALDSON P553000, FLEETGUARD LF3000, FITS FIAT, ',
      'FOR DONALDSON FILTER - OIL P553000',
    ],
    other: ['Donaldson P551005 Engine Oil Filter Element 10.35 in., Cartridge Style'],
  });
  checkTitles('JCB 332/Y8994', {
    exact: ['332/Y8994 GENUINE JCB SEAL KIT'],
    alternative: ['332/Y8994 Seal Kit  for JCB'],
    other: ['332/Y6195 Bucket Boom Cylinder Seal Kit For JCB 3CX 3D Backhoe Loader Hydraulic'],
  });
  checkTitles('Siemens 3RT2026-1BB40', {
    exact: ['SIEMENS 3RT2026-1BB40 24VDC NSNP', '3RT2026 1BB40 1PCS NEW Siemens 3RT2026-1BB40 Contactor Fast Delivery New'],
    alternative: ['Coil for Siemens 3RT2026-1BB40'],
    other: ['3RT1023-1BB40 New original SIEMENS Contactor 3RT1023-1BB40 Fast delivery', 'Siemens 3RT2026-1BB40 empty box only'],
  });
});

test('reads how many pieces a listing holds', () => {
  for (const [title, pieces] of [
    ['SKF 6205-2RS (Pack of 25)', 25],
    ['Hilti 2004154 HSA Wedge Anchor M12x85 5/-/- BOX OF 25', 25],
    ['Donaldson Lube Filter P553000 Qty 3', 3],
    ['Anchor bolt (Qty.10)', 10],
    ['ForgeFix - Through Bolt ZYP M12 x 100mm Bag 5', 5],
    ['Lot of 5 contactors', 5],
    ['Concrete Wedge Anchor M12x100mm zinc 20pcs', 20],
    ['10PACK 6205', 10],
    ['3-Pack Filter P553000', 3],
    ['4 Stück SKF 6205', 4],
    ['2X New SKF 6205-2RS', 2],
    ['6205 2RS Pair of bearings', 2],
    ['1PC Siemens 3RT2026-1BB40', 1],
    ['SKF 6205-2RS 25x52x15 mm', 1],
    ['20 x 47 x 14 bearing', 1],
    ['Relay box 12 V', 1],
    ['Siemens 3RT2026-1BB40', 1],
  ]) assert.equal(packSize(title), pieces, title);
});

test('notices a size that the title leaves out', () => {
  assert.deepEqual(missingSizes('wedge anchor M12 x 100', 'Hilti HSA Wedge Anchor M12x85 BOX OF 25'), ['100']);
  assert.deepEqual(missingSizes('wedge anchor M12 x 100', 'Wedge Anchor M12x100mm zinc 20pcs'), []);
  assert.deepEqual(missingSizes('hex bolt M16x60', 'Hex Bolt M16 X 60 mm 10.9'), []);
  assert.deepEqual(missingSizes('angle grinder', 'Angle grinder 750W'), []);
});
