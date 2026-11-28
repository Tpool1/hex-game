import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCheckoutHandler } from '../server/checkout.js';

const keyA = 'ab'.repeat(32);
const keyB = 'bc'.repeat(32);

function stripeFixture() {
  const sessions = new Map();
  const calls = [];
  async function fetchImpl(url, options) {
    calls.push({ url, options });
    assert.equal(options.headers.Authorization, 'Bearer sk_test_example');
    if (options.method === 'POST') {
      const form = options.body;
      const id = 'cs_test_' + (sessions.size + 1);
      const session = {
        id, url: 'https://checkout.stripe.com/c/pay/' + id, client_reference_id: form.get('client_reference_id'),
        mode: 'payment', livemode: false, currency: 'usd', amount_total: 299,
        metadata: { product: form.get('metadata[product]') }, status: 'open', payment_status: 'unpaid',
        line_items: { has_more: false, data: [{ quantity: 1, price: { unit_amount: 299, currency: 'usd',
          product: { metadata: { product: form.get('line_items[0][price_data][product_data][metadata][product]') } } } }] },
      };
      sessions.set(id, session);
      return Response.json(session);
    }
    const target = new URL(url);
    assert.equal(target.searchParams.get('expand[]'), 'line_items.data.price.product');
    const session = sessions.get(target.pathname.split('/').pop());
    return session ? Response.json(session) : Response.json({}, { status: 404 });
  }
  return { sessions, calls, fetchImpl };
}

async function table(t, overrides = {}, stripe = stripeFixture()) {
  const directory = await mkdtemp(join(tmpdir(), 'brinewick-checkout-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = { STRIPE_SECRET_KEY: 'sk_test_example', CHECKOUT_DATA_DIR: directory, ...overrides };
  let handler = createCheckoutHandler({ env, fetchImpl: stripe.fetchImpl });
  const server = createServer(async (req, res) => {
    if (!(await handler(req, res))) res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function call(suffix, body, options = {}) {
    const response = await fetch(origin + '/api/checkout' + suffix, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...options,
    } : options);
    return { status: response.status, data: await response.json() };
  }
  return { call, stripe, directory, restart() { handler = createCheckoutHandler({ env, fetchImpl: stripe.fetchImpl }); } };
}

function paid(session) {
  session.status = 'complete';
  session.payment_status = 'paid';
}

test('configuration rejects live credentials and untrusted return origins', async t => {
  for (const overrides of [
    { STRIPE_SECRET_KEY: '' }, { STRIPE_SECRET_KEY: 'sk_live_example' },
    { PUBLIC_ORIGIN: 'http://example.invalid' },
    { PUBLIC_ORIGIN: 'https://user:password@example.invalid' }, { PUBLIC_ORIGIN: 'https://example.invalid/path' },
  ]) {
    const app = await table(t, overrides);
    assert.equal((await app.call('/config')).data.available, false);
    assert.equal((await app.call('', { playerKey: keyA })).status, 503);
    assert.equal(app.stripe.calls.length, 0);
  }
});

test('price, callback, product and test mode come from server configuration', async t => {
  const app = await table(t);
  assert.deepEqual((await app.call('/config')).data, {
    available: true, mode: 'test', amount: 299, currency: 'usd', product: 'dusk-chart',
  });
  const result = await app.call('', { playerKey: keyA, amount: 1, currency: 'btc', success_url: 'https://example.invalid' });
  assert.equal(result.status, 200);
  assert.equal(result.data.url, 'https://checkout.stripe.com/c/pay/cs_test_1');
  const form = app.stripe.calls[0].options.body;
  assert.equal(form.get('success_url'), 'http://localhost:5173/?checkout=success&session_id={CHECKOUT_SESSION_ID}');
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '299');
  assert.equal(form.get('line_items[0][price_data][currency]'), 'usd');
  assert.equal(form.get('mode'), 'payment');
  assert.notEqual(form.get('client_reference_id'), keyA);
  assert.ok(!form.toString().includes(keyA));
  const [file] = await readdir(app.directory);
  assert.ok(!file.includes(keyA));
  assert.ok(!(await readFile(join(app.directory, file), 'utf8')).includes(keyA));
});

test('lost redirects and concurrent requests fulfill once and survive server restarts', async t => {
  const app = await table(t);
  const links = await Promise.all([app.call('', { playerKey: keyA }), app.call('', { playerKey: keyA })]);
  assert.deepEqual(links[0].data, links[1].data);
  assert.equal(app.stripe.sessions.size, 1);
  const token = 'cs_test_1';
  const unpaid = await app.call('/verify', { playerKey: keyA, sessionId: token });
  assert.deepEqual(unpaid.data, { owned: false });
  paid(app.stripe.sessions.get(token));
  app.restart();
  const results = await Promise.all([
    app.call('/restore', { playerKey: keyA }),
    app.call('/verify', { playerKey: keyA, sessionId: token }),
    app.call('', { playerKey: keyA }),
  ]);
  assert.equal(app.stripe.sessions.size, 1);
  const [first] = results;
  assert.equal(first.data.owned, true);
  assert.match(first.data.proof, /^v1\.[a-f0-9]{64}$/);
  assert.ok(results.every(r => r.data.proof === first.data.proof));
  app.restart();
  const priorCalls = app.stripe.calls.length;
  assert.deepEqual((await app.call('/restore', { playerKey: keyA })).data, first.data);
  assert.equal(priorCalls, app.stripe.calls.length);

  // A valid proof can restore the original device on a freshly initialized server.
  const replacement = await table(t);
  assert.deepEqual((await replacement.call('/restore', { playerKey: keyA, proof: first.data.proof })).data, first.data);
  assert.deepEqual((await replacement.call('/restore', { playerKey: keyB, proof: first.data.proof })).data, { owned: false });
  assert.equal((await app.call('/verify', { playerKey: keyB, sessionId: token })).status, 400);
  assert.deepEqual((await app.call('/restore', { playerKey: keyB })).data, { owned: false });
});

test('fulfillment validates Stripe session ownership, price, currency, line item and payment', async t => {
  const app = await table(t);
  await app.call('', { playerKey: keyA });
  const original = app.stripe.sessions.get('cs_test_1');
  paid(original);
  const mutations = [
    s => { s.livemode = true; }, s => { s.currency = 'eur'; }, s => { s.amount_total = 300; },
    s => { s.mode = 'subscription'; }, s => { s.metadata.product = 'other'; },
    s => { s.line_items.data[0].price.product.metadata.product = 'other'; },
    s => { s.line_items.data[0].quantity = 2; }, s => { s.line_items.data[0].price.unit_amount = 0; },
    s => { s.line_items.has_more = true; }, s => { s.client_reference_id = keyB; },
  ];
  for (const mutate of mutations) {
    const other = structuredClone(original);
    mutate(other);
    app.stripe.sessions.set(other.id, other);
    assert.equal((await app.call('/verify', { playerKey: keyA, sessionId: other.id })).status, 400);
  }
  app.stripe.sessions.set(original.id, { ...original, payment_status: 'unpaid' });
  assert.deepEqual((await app.call('/verify', { playerKey: keyA, sessionId: original.id })).data, { owned: false });
  assert.equal((await app.call('', { playerKey: keyA })).status, 409);
  assert.equal(app.stripe.sessions.size, 1);
});

test('an expired link gets a new idempotent attempt and a refreshed checkout link', async t => {
  const app = await table(t, { PUBLIC_ORIGIN: 'https://brinewick.example/' });
  await app.call('', { playerKey: keyA });
  app.stripe.sessions.get('cs_test_1').status = 'expired';
  assert.equal((await app.call('', { playerKey: keyA })).data.url, 'https://checkout.stripe.com/c/pay/cs_test_2');
  const creates = app.stripe.calls.filter(c => c.options.method === 'POST');
  assert.notEqual(creates[0].options.headers['Idempotency-Key'], creates[1].options.headers['Idempotency-Key']);
  assert.equal(creates[0].options.body.get('cancel_url'), 'https://brinewick.example/?checkout=cancel');
});

test('malformed requests and provider errors do not expose credentials or unlock the chart', async t => {
  const app = await table(t, {}, {
    calls: [], fetchImpl() { throw new Error('invalid credentials: sk_test_example'); },
  });
  assert.equal((await app.call('', { playerKey: 'short' })).status, 400);
  assert.equal((await app.call('', { playerKey: keyA }, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await app.call('')).status, 405);
  assert.equal((await app.call('/verify', { playerKey: keyA, sessionId: 'cs_live_example' })).status, 400);
  const error = await app.call('', { playerKey: keyA });
  assert.equal(error.status, 502);
  assert.ok(!error.data.error.includes('sk_test_'));
  assert.deepEqual((await app.call('/restore', { playerKey: keyA, proof: 'forged' })).data, { owned: false });
});
