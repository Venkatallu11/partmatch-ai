import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { landedCost } from '../public/js/shared/landed.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const read = (file) => readFileSync(PUBLIC + file, 'utf8');
const files = readdirSync(PUBLIC, { recursive: true }).map((file) => file.replaceAll('\\', '/'));
const pages = files.filter((file) => file.endsWith('.html'));
const scripts = files.filter((file) => file.endsWith('.js'));

test('the worked example on the home page is what the engine calculates', () => {
  const dollars = (value) => `$${value.toFixed(2)}`;
  const china = landedCost({ goodsUsd: 440, from: 'CN', to: 'US', category: 'hydraulic' });
  const domestic = landedCost({ goodsUsd: 640, from: 'US', to: 'US', category: 'hydraulic' });
  const [table] = read('index.html').match(/<table>[\s\S]*?<\/table>/);
  const rows = [...table.matchAll(/<th scope="row">(.*?)<\/th>(.*?)<\/tr>/g)].map(([, name, cells]) => [
    name,
    ...[...cells.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(([, cell]) => cell),
  ]);
  assert.deepEqual(rows, [
    ['Listed price', dollars(440), dollars(640)],
    ['Shipping', dollars(china.shipping), dollars(domestic.shipping)],
    [`Import duty, ${(china.dutyRate * 100).toFixed(1)}%`, dollars(china.duty), 'None'],
    ['Customs clearance', dollars(china.clearance), 'None'],
    [`Sales tax, ${china.taxRate * 100}%`, dollars(china.tax), dollars(domestic.tax)],
    ['At your door', dollars(china.total), dollars(domestic.total)],
  ]);
});

test('every page knows whether it belongs to the showcase before it is drawn', () => {
  assert.match(read('js/boot.js'), /^const SHOWCASE = (true|false);$/m);
  for (const page of pages) assert.match(read(page), /<script src="\/js\/boot\.js"><\/script>[\s\S]*<body>/, page);
});

test('nothing in the site needs a looser content security policy', () => {
  for (const file of [...pages, ...scripts]) {
    const text = read(file);
    assert.doesNotMatch(text, /<style|\sstyle="|\son[a-z]+="|javascript:/i, file);
    for (const [tag] of text.matchAll(/<script[^>]*>/g)) assert.match(tag, /\ssrc="\//, file);
  }
});

test('the page asks for all start-up scripts at once, not one after the other', () => {
  const needed = (file, seen = new Set()) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const [, address] of read(file).matchAll(/from '(\.[^']+)'/g)) needed(new URL(address, `http://x/${file}`).pathname.slice(1), seen);
    return seen;
  };
  const asked = [...read('index.html').matchAll(/<(?:link rel="modulepreload" href|script type="module" src)="\/([^"]+)"/g)].map(([, file]) => file);
  for (const file of needed('js/showcase/api.js', needed('js/main.js'))) assert.ok(asked.includes(file), `index.html should preload ${file}`);
});

test('every link, file and import exists', () => {
  const appPages = ['/', '/search', '/lists', '/identify', '/saved', '/quotes', '/pricing', '/account', '/admin'];
  for (const page of pages) {
    for (const [, address] of read(page).matchAll(/(?:href|src)="(\/[^"?#]*)/g)) {
      const found = appPages.includes(address) || existsSync(PUBLIC + address) || existsSync(`${PUBLIC}${address}.html`);
      assert.ok(found, `${page} links to ${address}`);
    }
  }
  for (const file of scripts) {
    for (const [, address] of read(file).matchAll(/(?:from |import\()'(\.[^']+)'/g)) {
      assert.ok(existsSync(new URL(address, `file://${PUBLIC}${file}`)), `${file} imports ${address}`);
    }
  }
});
