import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const PRODUCT = 'dusk-chart';
const AMOUNT = 299;
const CURRENCY = 'usd';
const KEY_FORMAT = /^[a-f0-9]{64}$/;
const SESSION_FORMAT = /^cs_test_[A-Za-z0-9_]{1,240}$/;
const ENDPOINT = '/api/checkout';
const PATHS = new Set([ENDPOINT, ENDPOINT + '/config', ENDPOINT + '/verify', ENDPOINT + '/restore']);

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function configuredOrigin(env) {
  try {
    const url = new URL(env.PUBLIC_ORIGIN || 'http://localhost:' + (env.PORT || '5173'));
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    const safeProtocol = url.protocol === 'https:' || (local && url.protocol === 'http:');
    if (safeProtocol && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/') return url.origin;
  } catch { /* Invalid configuration leaves checkout unavailable. */ }
  return null;
}

function checkoutUrl(value) {
  try {
    const url = new URL(value);
    if (url.origin === 'https://checkout.stripe.com' && !url.username && !url.password) return url.href;
  } catch { /* A session must provide a hosted Stripe URL. */ }
  throw new ApiError(502, 'Stripe did not return a checkout link.');
}

function transactionForm(device, origin) {
  return new URLSearchParams({
    mode: 'payment',
    client_reference_id: device,
    'metadata[product]': PRODUCT,
    'payment_method_types[0]': 'card',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': CURRENCY,
    'line_items[0][price_data][unit_amount]': String(AMOUNT),
    'line_items[0][price_data][product_data][name]': 'Dusk chart',
    'line_items[0][price_data][product_data][metadata][product]': PRODUCT,
    success_url: origin + '/?checkout=success&session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/?checkout=cancel',
  });
}

async function readRequest(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new ApiError(415, 'Send a JSON request.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 2048) throw new ApiError(413, 'The request is too large.');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
  if (!body || typeof body.playerKey !== 'string' || !KEY_FORMAT.test(body.playerKey)) {
    throw new ApiError(400, 'A valid device key is required.');
  }
  return body;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  }).end(JSON.stringify(body));
}

function boundSession(session, device, id) {
  if (!session || !SESSION_FORMAT.test(session.id) || (id && session.id !== id) ||
      session.livemode !== false || session.mode !== 'payment' ||
      session.client_reference_id !== device || session.metadata?.product !== PRODUCT ||
      session.amount_total !== AMOUNT || session.currency !== CURRENCY) {
    throw new ApiError(400, 'This checkout does not match this device and item.');
  }
}

function purchased(session) {
  if (session.status !== 'complete' || session.payment_status !== 'paid') return false;
  const items = session.line_items;
  const line = items?.data?.[0];
  if (!line || items.has_more !== false || items.data.length !== 1 || line.quantity !== 1 ||
      line.price?.unit_amount !== AMOUNT || line.price.currency !== CURRENCY ||
      line.price.product?.metadata?.product !== PRODUCT) {
    throw new ApiError(400, 'The paid item does not match the Dusk chart.');
  }
  return true;
}

export function createCheckoutHandler({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const origin = configuredOrigin(env);
  const secret = env.STRIPE_SECRET_KEY || '';
  const signingKey = env.CHECKOUT_SIGNING_SECRET || secret;
  const available = Boolean(/^sk_test_[A-Za-z0-9_]+$/.test(secret) && origin &&
    (!env.CHECKOUT_SIGNING_SECRET || env.CHECKOUT_SIGNING_SECRET.length >= 32));
  const directory = resolve(env.CHECKOUT_DATA_DIR || '.data/checkout');
  const locks = new Map();

  function receipt(device) {
    const digest = createHmac('sha256', signingKey).update('brinewick/test/v1/' + PRODUCT + '/' + device).digest('hex');
    return 'v1.' + digest;
  }

  function hasReceipt(device, proof) {
    return typeof proof === 'string' && /^v1\.[a-f0-9]{64}$/.test(proof) &&
      timingSafeEqual(Buffer.from(proof), Buffer.from(receipt(device)));
  }

  async function record(device) {
    try {
      return JSON.parse(await readFile(join(directory, device + '.json'), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return { attempt: 0, sessionId: null, owned: false };
      throw err;
    }
  }

  async function save(device, state) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const target = join(directory, device + '.json');
    const temporary = target + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  // Serialize the read / remote request / atomic write for each device, while
  // allowing other devices to check out independently on the same server.
  async function withDevice(device, work) {
    const previous = locks.get(device) || Promise.resolve();
    const next = previous.catch(() => {}).then(work);
    locks.set(device, next);
    try { return await next; }
    finally { if (locks.get(device) === next) locks.delete(device); }
  }

  async function stripe(path, options = {}) {
    try {
      const response = await fetchImpl('https://api.stripe.com/v1/checkout/sessions' + path, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: 'Bearer ' + secret, ...options.headers },
      });
      if (response.status === 404) throw new ApiError(404, 'Checkout session not found.');
      if (!response.ok) throw new ApiError(502, 'Stripe test checkout is temporarily unavailable.');
      return await response.json();
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(502, 'Stripe test checkout is temporarily unavailable.');
    }
  }

  async function fetchSession(device, id) {
    if (typeof id !== 'string' || !SESSION_FORMAT.test(id)) throw new ApiError(400, 'A valid test session ID is required.');
    const result = await stripe('/' + id + '?expand%5B%5D=line_items.data.price.product');
    boundSession(result, device, id);
    return result;
  }

  async function fulfill(device, state, sessionId) {
    await save(device, { ...state, sessionId, owned: true });
    return { owned: true, proof: receipt(device) };
  }

  async function handleDevice(path, body, device) {
    const state = await record(device);
    if (path === ENDPOINT + '/verify') {
      // A successful browser redirect is only a hint to check Stripe.
      const session = await fetchSession(device, body.sessionId);
      return purchased(session) ? fulfill(device, state, session.id) : { owned: false };
    }
    if (state.owned) return { owned: true, proof: receipt(device) };
    if (path === ENDPOINT + '/restore' && hasReceipt(device, body.proof)) {
      return fulfill(device, state, state.sessionId);
    }
    if (state.sessionId) {
      const session = await fetchSession(device, state.sessionId);
      if (purchased(session)) return fulfill(device, state, session.id);
      if (path === ENDPOINT && session.status === 'open') return { url: checkoutUrl(session.url) };
      if (path === ENDPOINT && session.status !== 'expired') {
        throw new ApiError(409, 'The payment is pending. Check again shortly.');
      }
    }
    if (path === ENDPOINT + '/restore') return { owned: false };

    const attempt = state.attempt + 1;
    const session = await stripe('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': 'dusk-' + device + '-' + attempt },
      body: transactionForm(device, origin),
    });
    boundSession(session, device);
    const url = checkoutUrl(session.url);
    // Save the session before exposing its URL. Restore can then recover a
    // completed payment even if the browser never sees the success redirect.
    await save(device, { attempt, sessionId: session.id, owned: false });
    return { url };
  }

  return async function handleCheckout(req, res) {
    const path = req.url.split('?')[0];
    if (!PATHS.has(path)) return false;
    const config = path === ENDPOINT + '/config';
    const method = config ? 'GET' : 'POST';
    if (req.method !== method) {
      send(res, 405, { error: 'Unsupported request method.' }, { Allow: method });
      return true;
    }
    if (config) {
      send(res, 200, { available, mode: 'test', product: PRODUCT, amount: AMOUNT, currency: CURRENCY });
      return true;
    }
    try {
      if (!available) throw new ApiError(503, 'Stripe test checkout is not configured.');
      const body = await readRequest(req);
      const device = createHash('sha256').update(body.playerKey).digest('hex');
      const result = await withDevice(device, () => handleDevice(path, body, device));
      send(res, 200, result);
    } catch (err) {
      send(res, err instanceof ApiError ? err.status : 500, {
        error: err instanceof ApiError ? err.message : 'Checkout is unavailable. Try again shortly.',
      });
    }
    return true;
  };
}
