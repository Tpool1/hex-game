import { longestRoad, score } from './engine.js';

const saveKey = 'brinewick.game.v1';
const report = document.querySelector('#report');
let renderedSave;
let sdkStarted = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function readSave() {
  try { return localStorage.getItem(saveKey); } catch { return null; }
}

function finishedMatch(raw) {
  try {
    const game = JSON.parse(raw);
    if (game?.version !== 1 || game.phase !== 'finished' || !Number.isInteger(game.winner)
      || game.players.length !== 4 || !game.players[game.winner] || score(game, game.winner) < 10
      || !Array.isArray(game.log) || !game.players.every(p => Number.isInteger(p.id) && typeof p.name === 'string')) return null;
    return game;
  } catch { return null; }
}

function standings(s) {
  const panel = element('section', 'report-panel');
  const table = element('table', 'report-standings');
  const title = element('caption', '', 'Final standings');
  const header = table.createTHead().insertRow();
  for (const label of ['Settler', 'Victory points', 'Longest route', 'Knights']) {
    const heading = element('th', '', label);
    heading.scope = 'col';
    header.append(heading);
  }
  const ranks = s.players.map(p => ({ player: p, points: score(s, p.id) }))
    .sort((a, b) => b.points - a.points || Number(b.player.id === s.winner) - Number(a.player.id === s.winner) || a.player.id - b.player.id);
  const body = table.createTBody();
  for (const { player, points } of ranks) {
    const row = body.insertRow();
    const label = element('th', '', player.name);
    label.scope = 'row';
    row.append(label, element('td', '', points), element('td', '', longestRoad(s, player.id)), element('td', '', player.knights));
  }
  table.prepend(title);
  panel.append(table);
  return panel;
}

function awards(s) {
  const panel = element('section', 'report-panel');
  panel.append(element('h2', '', 'Awards'));
  const list = element('dl', 'report-awards');
  for (const [label, id] of [['Longest Route', s.awards.road], ['Largest Army', s.awards.army]]) {
    list.append(element('dt', '', label), element('dd', '', id == null ? 'Unclaimed' : s.players[id].name));
  }
  panel.append(list);
  return panel;
}

function recentTurns(s) {
  const panel = element('section', 'report-panel');
  const events = element('ol', 'report-events');
  panel.append(element('h2', '', 'Final moves'));
  for (const entry of s.log.slice(-8).reverse()) {
    const item = element('li', '');
    item.append(element('span', 'report-turn', 'Turn ' + entry.turn), element('span', '', entry.text));
    events.append(item);
  }
  panel.append(events);
  return panel;
}

async function sponsorArea(raw, area) {
  let conf;
  try {
    const res = await fetch('./api/ads/config', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
    conf = await res.json();
  } catch { return; }
  if (!conf.available || !/^ca-pub-\d{16}$/.test(conf.client) || !/^\d{10}$/.test(conf.slot)) return;
  if (!area.isConnected || readSave() !== raw) return;

  const note = element('p', '', 'Showing this optional ad connects to Google AdSense.');
  const consent = element('button', 'button', 'Show advertisement');
  consent.type = 'button';
  consent.addEventListener('click', () => {
    if (sdkStarted || !area.isConnected || readSave() !== raw) { syncReport(); return; }
    sdkStarted = true;
    consent.remove();
    note.remove();
    const unit = element('ins', 'adsbygoogle report-ad-unit');
    unit.dataset.adClient = conf.client;
    unit.dataset.adSlot = conf.slot;
    unit.dataset.adFormat = 'auto';
    unit.dataset.fullWidthResponsive = 'true';
    const status = element('p', 'report-ad-status', 'Loading advertisement…');
    status.setAttribute('role', 'status');
    area.append(status, unit);
    function unavailable() {
      status.textContent = 'No advertisement available.';
      unit.hidden = true;
    }
    const observer = new MutationObserver(() => {
      if (unit.dataset.adStatus === 'filled') { status.hidden = true; observer.disconnect(); }
      if (unit.dataset.adStatus === 'unfilled') { unavailable(); observer.disconnect(); }
    });
    observer.observe(unit, { attributes: true, attributeFilter: ['data-ad-status'] });
    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(conf.client);
    script.addEventListener('load', () => {
      if (readSave() !== raw) { syncReport(); return; }
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); }
      catch { unavailable(); }
    }, { once: true });
    script.addEventListener('error', unavailable, { once: true });
    document.head.append(script);
  }, { once: true });
  area.append(element('h2', '', 'Advertisement'), note, consent);
  area.hidden = false;
}

function syncReport() {
  const raw = readSave();
  if (raw === renderedSave) return;
  // A new match in another tab must retire any running third-party ad context.
  if (sdkStarted) { location.replace('./'); return; }
  renderedSave = raw;
  const s = finishedMatch(raw);
  if (!s) {
    report.replaceChildren(element('h1', '', 'Match report'), element('p', 'report-intro', 'Finish a match on this device to see its results.'));
    return;
  }
  const winner = s.players[s.winner];
  const title = winner.id === 0 ? 'You won the island' : winner.name + ' won the island';
  const intro = 'The match ended in round ' + s.round + ', on turn ' + s.turn + ', with ' + score(s, winner.id) + ' victory points.';
  const grid = element('div', 'report-grid');
  grid.append(standings(s), awards(s));
  const ad = element('section', 'postgame-sponsor');
  ad.hidden = true;
  report.replaceChildren(element('div', 'kicker', 'Match report'), element('h1', '', title), element('p', 'report-intro', intro), grid, recentTurns(s), ad);
  sponsorArea(raw, ad);
}

if (window.top === window.self) {
  syncReport();
  window.addEventListener('storage', event => { if (event.key === saveKey || event.key === null) syncReport(); });
  window.addEventListener('pageshow', syncReport);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncReport(); });
}
