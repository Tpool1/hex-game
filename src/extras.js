const STORE = 'brinewick.chart.';
const price = '$2.99';
const receiptSession = /^cs_test_[a-zA-Z0-9_]{8,240}$/;

function load(name) {
  try { return localStorage.getItem(STORE + name); } catch { return null; }
}

function store(name, value) {
  try {
    if (value === null) localStorage.removeItem(STORE + name);
    else localStorage.setItem(STORE + name, value);
    return true;
  } catch { return false; }
}

function deviceKey() {
  const saved = load('device');
  if (/^[0-9a-f]{64}$/.test(saved || '')) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  return store('device', key) && load('device') === key ? key : null;
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function button(text, cls, handle) {
  const node = element('button', cls, text);
  node.type = 'button';
  node.addEventListener('click', handle);
  return node;
}

async function api(path, data) {
  const response = await fetch('/api/' + path, {
    method: data === undefined ? 'GET' : 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    ...(data === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    })
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The chart service is unavailable on this host.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The chart service is temporarily unavailable.');
  return result;
}

function preview() {
  const scene = element('div', 'chart-preview');
  scene.setAttribute('role', 'img');
  scene.setAttribute('aria-label', 'Dusk chart preview with a slate-blue sea and warm evening light');
  const island = element('div', 'chart-preview-island');
  for (const terrain of ['pasture', 'mountains', 'hills', 'forest', 'fields', 'pasture', 'mountains']) {
    const image = element('img', '');
    image.alt = '';
    image.src = new URL('../assets/terrain/' + terrain + '.webp', import.meta.url).href;
    island.append(image);
  }
  scene.append(island);
  return scene;
}

export function initExtras({ openModal, notify, isPostgame }) {
  let owned = false;
  document.documentElement.dataset.chart = 'original';

  function selectChart(chart) {
    if (chart === 'dusk' && !owned) return;
    document.documentElement.dataset.chart = chart;
    store('selected', chart);
  }

  function confirmOwnership(result, applyNewPurchase = false) {
    if (result.owned !== true) return false;
    owned = true;
    if (typeof result.proof === 'string' && result.proof) store('proof', result.proof);
    if (applyNewPurchase || load('selected') === 'dusk') selectChart('dusk');
    store('pending', null);
    store('session', null);
    return true;
  }

  async function restore(key, applyNewPurchase = false) {
    if (!key) throw new Error('Enable browser storage to restore purchases on this device.');
    const proof = load('proof');
    const sessionId = load('session');
    if (receiptSession.test(sessionId || '')) {
      try {
        const verified = await api('checkout/verify', { playerKey: key, sessionId });
        if (confirmOwnership(verified, applyNewPurchase)) return true;
      } catch {
        // An expired redirect can still have a server-side record or signed receipt.
      }
    }
    const verified = await api('checkout/restore', { playerKey: key, ...(proof ? { proof } : {}) });
    return confirmOwnership(verified, applyNewPurchase);
  }

  async function returning() {
    const url = new URL(location.href);
    const status = url.searchParams.get('checkout');
    const session = url.searchParams.get('session_id');
    const checkoutReturn = status === 'success' || status === 'cancel';
    if (checkoutReturn) {
      url.searchParams.delete('checkout');
      url.searchParams.delete('session_id');
      history.replaceState(history.state, '', url);
    }
    if (status === 'cancel') {
      store('pending', null);
      notify('Checkout canceled. Your game is saved.');
    }
    if (status === 'success' && receiptSession.test(session || '')) store('session', session);
    if (!load('proof') && !load('pending') && !load('session') && status !== 'success') return;
    const key = load('device');
    if (!key) {
      if (status === 'success') notify('Open the chart shop in the browser where you started checkout to restore your purchase.');
      return;
    }
    try {
      const activate = status === 'success' || Boolean(load('pending'));
      const found = await restore(key, activate);
      if (activate && found) notify('Dusk chart unlocked and applied.');
      else if (status === 'success') notify('Payment is awaiting verification. Use Restore purchase in the chart shop.');
    } catch {
      if (status === 'success') notify('The purchase could not be verified yet. Use Restore purchase in the chart shop.');
    }
  }
  const returnTask = returning();

  function shop() {
    const content = element('section', 'chart-shop');
    const title = element('div', 'chart-shop-title');
    title.append(element('h3', '', 'Dusk chart'), element('strong', '', price));
    const details = element('p', '', 'Sail a slate-blue sea under evening light. This map style stays with this browser.');
    const status = element('p', 'chart-shop-status');
    status.setAttribute('role', 'status');
    const controls = element('div', 'chart-shop-controls');
    const key = deviceKey();
    let available = false;
    let busy = true;
    const buy = button('Checking checkout…', 'button chart-buy', purchase);
    const recover = button('Restore purchase', 'text-button chart-restore', recoverPurchase);
    const applyOriginal = button('Daylight', 'button', () => { selectChart('original'); draw(); });
    const applyDusk = button('Dusk', 'button', () => { selectChart('dusk'); draw(); });
    const label = element('span', 'chart-shop-label', 'Active chart');
    function draw() {
      controls.replaceChildren();
      if (owned) {
        title.lastElementChild.textContent = 'Owned';
        applyDusk.setAttribute('aria-pressed', String(document.documentElement.dataset.chart === 'dusk'));
        applyOriginal.setAttribute('aria-pressed', String(document.documentElement.dataset.chart !== 'dusk'));
        controls.append(label, applyOriginal, applyDusk);
      } else {
        buy.disabled = busy || !available || !key;
        buy.textContent = busy ? 'Please wait…' : 'Test checkout · ' + price;
        recover.disabled = busy || !key;
        controls.append(buy, recover);
      }
    }

    async function recoverPurchase() {
      busy = true;
      draw();
      status.textContent = 'Checking this device for a verified purchase…';
      try {
        status.textContent = await restore(key, Boolean(load('pending')))
          ? 'Your Dusk chart is available on this device.'
          : 'No verified purchase found for this browser.';
      } catch (error) { status.textContent = error.message; }
      busy = false;
      draw();
    }

    async function purchase() {
      if (busy || !available || !key) return;
      busy = true;
      draw();
      status.textContent = 'Opening Stripe test checkout…';
      try {
        const result = await api('checkout', { playerKey: key });
        if (confirmOwnership(result, true)) {
          status.textContent = 'Your Dusk chart is available on this device.';
        } else {
          const checkout = new URL(result.url);
          if (checkout.origin !== 'https://checkout.stripe.com') throw new Error('The checkout link is unavailable.');
          if (content.isConnected && (content.closest('dialog')?.open ?? true)) {
            if (!store('pending', 'yes')) throw new Error('Enable browser storage before starting checkout.');
            location.assign(checkout.href);
            return;
          }
        }
      } catch (error) { status.textContent = error.message; }
      busy = false;
      draw();
    }

    content.append(preview(), title, details, controls, status);
    draw();
    openModal({ title: 'Chart shop', eyebrow: 'Brinewick', body: content });

    async function prepare() {
      try {
        await returnTask;
        if (owned) {
          status.textContent = 'Select a chart to change the island map.';
        } else if (!key) {
          status.textContent = 'Enable browser storage to purchase and keep a chart on this device.';
        } else {
          const config = await api('checkout/config');
          available = config.available === true && config.mode === 'test' && config.product === 'dusk-chart'
            && config.currency === 'usd' && config.amount === 299;
          status.textContent = available ? 'Stripe test mode. No real money is collected.' : 'Test checkout is not configured on this server.';
        }
      } catch (error) { status.textContent = error.message; }
      busy = false;
      draw();
    }
    prepare();
  }

  function postgame() {
    const node = element('section', 'postgame-report-link');
    node.hidden = true;
    if (!isPostgame()) return node;
    const link = element('a', 'button', 'Open match report');
    link.href = new URL('../postgame-ad.html', import.meta.url).href;
    node.append(link, element('p', '', 'Final standings, awards, and the closing turns.'));
    node.hidden = false;
    return node;
  }

  return { shop, postgame };
}
