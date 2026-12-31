import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePartsList } from '../public/js/parts-list.js';

const read = (text) => parsePartsList(text).lines.map(({ part, quantity }) => [part, quantity]);

test('reads typed lines with the quantity in any usual place', () => {
  assert.deepEqual(
    read(`SKF 6205-2RS
2 x Donaldson P553000
3x Fleetguard LF9009
10 pcs M8 washer
JCB 332/C4803 x 4
Parker seal kit, 5
Gates 8PK1420 qty 6
Timken 32008 (7 pcs)
SMC KQ2H06 - 8 off
- NTN 6204
1. FAG 6306`),
    [
      ['SKF 6205-2RS', 1],
      ['Donaldson P553000', 2],
      ['Fleetguard LF9009', 3],
      ['M8 washer', 10],
      ['JCB 332/C4803', 4],
      ['Parker seal kit', 5],
      ['Gates 8PK1420', 6],
      ['Timken 32008', 7],
      ['SMC KQ2H06', 8],
      ['NTN 6204', 1],
      ['FAG 6306', 1],
    ],
  );
});

test('does not mistake sizes for quantities', () => {
  for (const line of ['hex bolt M8 x 40', 'shaft seal 25 x 52 x 15', 'O-ring 50x3,5', 'flat bar 80mm x 5', 'hose 1/2" x 10', 'SKF 6205', '57788856']) {
    assert.deepEqual(read(line), [[line, 1]]);
  }
});

test('keeps commas that belong to a description', () => {
  assert.deepEqual(read('Hydraulic seal, 80mm, NBR\nGasket, copper'), [
    ['Hydraulic seal, 80mm, NBR', 1],
    ['Gasket, copper', 1],
  ]);
});

test('reads cells copied from Excel', () => {
  assert.deepEqual(read('SKF\t6205-2RS\t4\nDonaldson\tP553000\t12\n'), [
    ['SKF 6205-2RS', 4],
    ['Donaldson P553000', 12],
  ]);
  assert.deepEqual(read('1\t6205-2RS\tDeep groove bearing\t4\n2\tP553000\tFuel filter\t1,200'), [
    ['6205-2RS Deep groove bearing', 4],
    ['P553000 Fuel filter', 1200],
  ]);
  assert.deepEqual(read('SKF 6205\t\nSKF 6206\t3'), [
    ['SKF 6205', 1],
    ['SKF 6206', 3],
  ]);
});

test('uses the headings when there are any', () => {
  assert.deepEqual(
    read('Item,Description,Manufacturer,Part No.,Qty Required,Unit price\n1,"Filter, fuel",Donaldson,P553000,2,41.50\n2,"Bearing 25x52x15",SKF,6205-2RS,8,9.10\n3,"Hose, 1/2"" x 2m",,,1,\n'),
    [
      ['Donaldson P553000', 2],
      ['SKF 6205-2RS', 8],
      ['Hose, 1/2" x 2m', 1],
    ],
  );
  assert.deepEqual(
    parsePartsList('Part number\tDescription\tQty\n6205-2RS\tSKF bearing\t4\n\tV-belt 8PK1420\t1').lines.map(({ part, description }) => [part, description]),
    [
      ['6205-2RS', 'SKF bearing'],
      ['V-belt 8PK1420', ''],
    ],
  );
  assert.deepEqual(read('Part;Menge\nSKF 6205;3\nHydraulikzylinder 50/28;1'), [
    ['SKF 6205', 3],
    ['Hydraulikzylinder 50/28', 1],
  ]);
});

test('all-number part numbers survive next to a quantity column', () => {
  assert.deepEqual(read('57788856,2\n1622365200,1'), [
    ['57788856', 2],
    ['1622365200', 1],
  ]);
});

test('tells line numbers from quantities', () => {
  assert.deepEqual(read('SKF 6205,1\nSKF 6206,2\nSKF 6207,3'), [
    ['SKF 6205', 1],
    ['SKF 6206', 2],
    ['SKF 6207', 3],
  ]);
  assert.deepEqual(read('Qty\tPart\n1\tSKF 6205\n2\tSKF 6206'), [
    ['SKF 6205', 1],
    ['SKF 6206', 2],
  ]);
  assert.deepEqual(read('1\tSKF 6205\t9\n2\tSKF 6206\t9'), [
    ['SKF 6205', 9],
    ['SKF 6206', 9],
  ]);
});

test('flags quantities it cannot read and counts rows without a part', () => {
  const { lines, skipped } = parsePartsList('Part\tQty\nSKF 6205\ta few\n\t4\nSKF 6206\t2');
  assert.deepEqual(lines, [
    { part: 'SKF 6205', description: '', quantity: 1, unclear: true },
    { part: 'SKF 6206', description: '', quantity: 2, unclear: false },
  ]);
  assert.equal(skipped, 1);
});

test('copes with empty input, Windows line ends and very long lines', () => {
  assert.deepEqual(parsePartsList(' \n\n '), { lines: [], skipped: 0 });
  assert.deepEqual(read('\ufeffSKF 6205, 2\r\nSKF 6206, 3\r\n'), [
    ['SKF 6205', 2],
    ['SKF 6206', 3],
  ]);
  assert.equal(read('x'.repeat(500))[0][0].length, 200);
});
