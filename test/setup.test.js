import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('.env.example lists every setting the server reads', () => {
  const used = [...read('server/config.js').matchAll(/(?:text|whole|list)\('([A-Z_]+)'/g)].map(([, name]) => name);
  const listed = [...read('.env.example').matchAll(/^([A-Z_]+)=/gm)].map(([, name]) => name);
  // Alternative names that Vercel fills in by itself.
  const automatic = ['POSTGRES_URL', 'VERCEL_PROJECT_PRODUCTION_URL'];
  assert.deepEqual([...new Set(used)].filter((name) => !automatic.includes(name)).sort(), listed.sort());
});

test('every page of the app can be opened by its address on Vercel', () => {
  const { rewrites } = JSON.parse(read('vercel.json'));
  const [pages] = rewrites.flatMap(({ source }) => source.match(/^\/:page\((.*)\)$/)?.slice(1) ?? []);
  const routes = [...read('public/js/router.js').matchAll(/path: \/\^\\\/\(?([a-z|]+)\)?\$\//g)].flatMap(([, names]) => names.split('|'));
  assert.ok(routes.length > 10);
  assert.deepEqual(pages.split('|').sort(), routes.sort());
  assert.ok(rewrites.some(({ source, destination }) => source === '/lists/:id' && destination === '/index.html'));
});
