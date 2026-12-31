import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analysePart, classifyMatch } from '../public/js/shared/parts.js';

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

test('sorts offers by how well they match', () => {
  const query = 'SKF 6205-2RS bearing';
  const part = analysePart(query);
  const match = (title, fromAlternativeSearch) => classifyMatch({ part, query, title, fromAlternativeSearch });
  assert.equal(match('SKF 6205-2RS C3 deep groove'), 'exact');
  assert.equal(match('6205 2RS sealed bearing 25x52x15'), 'exact');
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
