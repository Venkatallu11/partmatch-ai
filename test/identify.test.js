import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { clearData, mockNetwork, signedIn, visitor, withEnv } from './helpers.js';

beforeEach(async () => {
  await clearData();
  withEnv({ ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_MODEL: 'test-model', DAILY_API_CALL_LIMIT: '1000' });
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]).toString('base64');
const ANSWER = {
  is_part: true,
  part_type: 'deep groove ball bearing',
  brand: 'SKF',
  part_number: '6205-2RS1',
  specifications: [{ name: 'Bore', value: '25 mm' }],
  search_query: 'SKF 6205-2RS1',
  confidence: 'high',
  advice: null,
};
const reply = (answer, changes = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'test-model',
  content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: JSON.stringify(answer) }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 1, output_tokens: 1 },
  ...changes,
});
const model = (respond) => mockNetwork([['https://api.anthropic.com/v1/messages', respond]]);
const photosUsed = async (browser) => (await browser.get('/me')).body.user.photos.used;

test('identifies a part from a photo and a description', async () => {
  const calls = model(() => reply(ANSWER));
  const browser = await signedIn();
  const { status, body } = await browser.post('/identify', { image: JPEG, description: 'From a gearbox' });
  assert.equal(status, 200);
  assert.deepEqual(body, {
    isPart: true,
    partType: 'deep groove ball bearing',
    brand: 'SKF',
    partNumber: '6205-2RS1',
    specifications: [{ name: 'Bore', value: '25 mm' }],
    searchQuery: 'SKF 6205-2RS1',
    confidence: 'high',
    advice: null,
  });
  assert.equal(await photosUsed(browser), 1);

  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.model, 'test-model');
  assert.equal(sent.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.match(sent.messages[0].content[1].text, /From a gearbox/);
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.equal(calls[0].headers.get('authorization'), 'Bearer test-key');
});

test('does not offer a search for something that is not a part', async () => {
  model(() => reply({ ...ANSWER, is_part: false }));
  const { body } = await (await signedIn()).post('/identify', { image: JPEG });
  assert.equal(body.isPart, false);
  assert.equal(body.searchQuery, null);
});

test('refunds the photo when the service fails or declines', async () => {
  const browser = await signedIn();
  model(() => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }, { status: 400 }));
  assert.equal((await browser.post('/identify', { image: JPEG })).status, 502);
  model(() => reply(ANSWER, { stop_reason: 'refusal', content: [] }));
  assert.equal((await browser.post('/identify', { image: JPEG })).status, 422);
  model(() => reply(ANSWER, { content: [{ type: 'text', text: '{"is_part": tr' }] }));
  assert.equal((await browser.post('/identify', { image: JPEG })).status, 502);
  assert.equal(await photosUsed(browser), 0);
});

test('stops at the plan limit', async () => {
  const calls = model(() => reply(ANSWER));
  const browser = await signedIn();
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await browser.post('/identify', { image: JPEG })).status);
  assert.deepEqual(statuses, [200, 200, 200, 402]);
  assert.equal(calls.length, 3);
});

test('accepts only real photos', async () => {
  const calls = model(() => reply(ANSWER));
  const browser = await signedIn();
  const script = Buffer.from('<svg onload=alert(1)>              ').toString('base64');
  assert.equal((await browser.post('/identify', { image: script })).status, 400);
  assert.equal((await browser.post('/identify', { image: { a: 1 } })).status, 400);
  assert.equal((await browser.post('/identify', {})).status, 400);
  const large = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3_100_000)]).toString('base64');
  assert.equal((await browser.post('/identify', { image: large })).status, 413);
  assert.equal(calls.length, 0);
  assert.equal(await photosUsed(browser), 0);
});

test('needs an account, and a confirmed address when email is set up', async () => {
  model(() => reply(ANSWER));
  assert.equal((await visitor().post('/identify', { image: JPEG })).status, 401);
  const browser = await signedIn();
  withEnv({ RESEND_API_KEY: 'k', EMAIL_FROM: 'hello@partmatch.test' });
  assert.equal((await browser.post('/identify', { image: JPEG })).body.error.code, 'verify_email');
});

test('is switched off without an API key and a chosen model', async () => {
  delete process.env.ANTHROPIC_MODEL;
  const { status, body } = await (await signedIn()).post('/identify', { image: JPEG });
  assert.equal(status, 503);
  assert.equal(body.error.code, 'identify_not_configured');
  assert.equal((await visitor().get('/config')).body.features.identify, false);
});
