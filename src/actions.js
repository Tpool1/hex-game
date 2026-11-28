import { RESOURCES, COSTS, actor, legal, tradeRate, discardCount, canAfford, canPlay, longestRoad } from './engine.js';

const RESOURCE_NAMES = { lumber: 'Lumber', brick: 'Brick', wool: 'Wool', grain: 'Grain', ore: 'Ore' };
const PIECES = { road: 'Road', settlement: 'Settlement', city: 'City' };
const PIECE_LIMITS = { road: 15, settlement: 5, city: 4 };
const CARD_NAMES = { knight: 'Knight', roads: 'Road Building', plenty: 'Invention', monopoly: 'Monopoly', vp: 'Victory Point' };
const CARD_TEXT = {
  knight: 'Move the robber, then steal from a neighboring player.',
  roads: 'Place up to two roads for free.',
  plenty: 'Choose two resource cards from the bank.',
  monopoly: 'Take all cards of one resource type from the other players.',
  vp: 'Counts as one point toward your victory.'
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function button(className, text, handler) {
  const control = el('button', className, text);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}

function titleBlock(name, description) {
  const block = el('span', 'action-title-block');
  block.append(el('strong', '', name));
  if (description) block.append(el('small', '', description));
  return block;
}

function resourceName(key) {
  const label = el('span', 'action-resource');
  const image = el('img', 'action-resource-icon');
  image.src = new URL('../assets/resources/' + key + '.webp', import.meta.url).href;
  image.alt = '';
  label.append(image, document.createTextNode(RESOURCE_NAMES[key]));
  return label;
}

function bundle(cards) {
  const group = el('span', 'action-bundle');
  for (const key of RESOURCES) {
    if (!cards[key]) continue;
    const item = resourceName(key);
    item.append(document.createTextNode(' ×' + cards[key]));
    group.append(item);
  }
  return group;
}

function total(cards) {
  return Object.values(cards).reduce((sum, count) => sum + count, 0);
}

function actionRow(name, details, hint, handler, disabled = false) {
  const row = button('action-row', '', handler);
  row.append(titleBlock(name, details), el('span', 'action-row-end', hint));
  row.disabled = disabled;
  return row;
}

function availablePieces(s, kind, owner) {
  const used = kind === 'road'
    ? Object.values(s.roads).filter(id => id === owner).length
    : Object.values(s.buildings).filter(b => b?.kind === kind && b.owner === owner).length;
  return PIECE_LIMITS[kind] - used;
}

// A bounded picker preserves the focused control as quantities change.
function quantities({ label, maxFor, maxTotal, detail, changed }) {
  const box = el('fieldset', 'action-quantities');
  box.append(el('legend', '', label));
  const values = Object.fromEntries(RESOURCES.map(key => [key, 0]));
  const controls = {};
  function refresh() {
    for (const key of RESOURCES) {
      const { minus, plus, count } = controls[key];
      const value = values[key];
      count.textContent = value;
      count.setAttribute('aria-label', RESOURCE_NAMES[key] + ': ' + value);
      minus.disabled = value === 0;
      plus.disabled = value >= maxFor(key) || total(values) >= maxTotal;
    }
  }
  for (const key of RESOURCES) {
    const row = el('div', 'action-quantity');
    const name = el('div', 'action-quantity-name');
    name.append(resourceName(key));
    if (detail) name.append(el('small', '', detail(key)));
    const stepper = el('div', 'action-stepper');
    function change(delta) {
      values[key] += delta;
      refresh();
      changed();
    }
    const minus = button('', '−', () => change(-1));
    const plus = button('', '+', () => change(1));
    minus.setAttribute('aria-label', 'Remove one ' + RESOURCE_NAMES[key] + ' from ' + label);
    plus.setAttribute('aria-label', 'Add one ' + RESOURCE_NAMES[key] + ' to ' + label);
    const count = el('output', '', '0');
    controls[key] = { minus, plus, count };
    stepper.append(minus, count, plus);
    row.append(name, stepper);
    box.append(row);
  }
  refresh();
  return { box, values, refresh };
}

export function createActions({ getState, dispatch, selectBoard, openModal, closeModal, notify }) {
  const human = 0;
  const panel = (title, body, options = {}) => openModal({ title, body, ...options });
  const body = () => el('div', 'actions-body');
  const isMyMain = s => s.current === human && s.phase === 'main';

  function submit(action) {
    // Dispatch can open the next mandatory choice synchronously.
    closeModal();
    const success = dispatch(action);
    if (success === false) onPhase();
    return success;
  }

  function place(kind, mandatory = false, override = '') {
    const s = getState();
    const targets = legal(s, kind);
    if (!targets.length) {
      if (s.phase === 'freeRoads') return submit({ type: 'skipRoads' });
      notify('There are no available locations.');
      return;
    }
    const mode = kind === 'road' ? 'edge' : kind === 'robber' ? 'tile' : 'vertex';
    const prompts = {
      road: 'Choose a highlighted edge for your road.',
      city: 'Choose a settlement to upgrade to a city.',
      settlement: 'Choose a highlighted intersection for your settlement.',
      robber: 'Choose a new terrain hex for the robber.'
    };
    closeModal();
    selectBoard({
      mode, targets, mandatory, prompt: override || prompts[kind],
      onSelect: id => submit({ type: kind, id }),
      ...(s.phase === 'freeRoads' ? { alternate: { label: 'Finish road building', onClick: () => submit({ type: 'skipRoads' }) } } : {})
    });
  }

  function build() {
    const s = getState();
    const content = body();
    if (!isMyMain(s)) content.append(el('p', 'action-note', 'Build after rolling the dice on your turn.'));
    for (const [kind, name] of Object.entries(PIECES)) {
      const stock = availablePieces(s, kind, human);
      const targets = isMyMain(s) ? legal(s, kind) : [];
      const canBuy = canAfford(s, human, kind);
      const row = button('action-row action-build', '', () => place(kind));
      const left = titleBlock(name);
      left.append(bundle(COSTS[kind]));
      const hint = !stock ? 'Supply empty' : !canBuy ? 'Need resources' : isMyMain(s) && !targets.length ? 'No location' : stock + ' left';
      row.append(left, el('span', 'action-row-end', targets.length ? stock + ' left  ›' : hint));
      row.disabled = !targets.length;
      content.append(row);
    }
    panel('Build', content, { eyebrow: 'Construction' });
  }

  function trade(initial = 'bank') {
    const s = getState();
    const content = body();
    const tabs = el('div', 'action-tabs');
    const tabContent = el('section', 'action-trade-body');
    const routes = { bank: 'Bank & harbors', players: 'Players' };
    const switches = {};
    function switchTo(key) {
      for (const [name, control] of Object.entries(switches)) control.setAttribute('aria-pressed', String(name === key));
      tabContent.replaceChildren();
      if (key === 'bank') bankTrade(tabContent, s);
      else playerTrade(tabContent, s);
    }
    for (const [key, label] of Object.entries(routes)) {
      switches[key] = button('', label, () => switchTo(key));
      tabs.append(switches[key]);
    }
    content.append(tabs);
    if (!isMyMain(s)) content.append(el('p', 'action-note', 'Trade after rolling the dice on your turn.'));
    content.append(tabContent);
    switchTo(initial);
    panel('Trade resources', content, { eyebrow: 'Market' });
  }

  function bankTrade(content, s) {
    const hand = s.players[human].resources;
    let give = RESOURCES.find(k => hand[k] >= tradeRate(s, human, k)) || RESOURCES[0];
    let get = RESOURCES.find(k => k !== give && s.bank[k] > 0) || RESOURCES.find(k => k !== give);
    const selectors = [];
    const confirmation = button('action-primary', '', () => submit({ type: 'bankTrade', give, get }));
    const rateNote = el('p', 'action-note');
    function refresh() {
      for (const { key, side, control } of selectors) {
        const selected = side === 'give' ? key === give : key === get;
        control.setAttribute('aria-pressed', String(selected));
        control.disabled = side === 'get' && (key === give || s.bank[key] === 0);
      }
      const rate = tradeRate(s, human, give);
      rateNote.textContent = rate === 4 ? 'Standard bank rate · 4 for 1' : 'Your harbor rate · ' + rate + ' for 1';
      confirmation.textContent = 'Trade ' + rate + ' ' + RESOURCE_NAMES[give].toLowerCase() + ' for 1 ' + RESOURCE_NAMES[get].toLowerCase();
      confirmation.disabled = !isMyMain(s) || hand[give] < rate || s.bank[get] < 1;
    }
    const columns = el('div', 'action-trade-columns');
    for (const side of ['give', 'get']) {
      const group = el('fieldset', 'action-resource-list');
      group.append(el('legend', '', side === 'give' ? 'You give' : 'You receive'));
      for (const key of RESOURCES) {
        const row = button('action-resource-choice', '', () => {
          if (side === 'give') {
            give = key;
            if (get === give) get = RESOURCES.find(k => k !== give && s.bank[k] > 0) || RESOURCES.find(k => k !== give);
          } else get = key;
          refresh();
        });
        row.setAttribute('aria-label', (side === 'give' ? 'Give ' : 'Receive ') + RESOURCE_NAMES[key]);
        row.append(resourceName(key), el('small', '', side === 'give' ? hand[key] + ' held' : s.bank[key] + ' left'));
        group.append(row);
        selectors.push({ key, side, control: row });
      }
      columns.append(group);
    }
    content.append(columns, rateNote, confirmation);
    refresh();
  }

  function playerTrade(content, s) {
    const partnerLabel = el('label', 'action-partner');
    const partner = el('select', '');
    partnerLabel.append(document.createTextNode('Trade with'), partner);
    for (const player of s.players.filter(p => p.id !== human)) {
      const option = el('option', '', player.name);
      option.value = player.id;
      partner.append(option);
    }
    const hand = s.players[human].resources;
    const confirmation = button('action-primary', 'Send offer', () => submit({
      type: 'offer', to: Number(partner.value), give: { ...give.values }, get: { ...get.values }
    }));
    function refresh() {
      give.refresh();
      get.refresh();
      confirmation.disabled = !isMyMain(s) || total(give.values) === 0 || total(get.values) === 0;
    }
    let get;
    const give = quantities({
      label: 'You give', maxFor: k => get?.values[k] ? 0 : hand[k], maxTotal: Infinity,
      detail: k => hand[k] + ' held', changed: refresh
    });
    get = quantities({
      label: 'You request', maxFor: k => give.values[k] ? 0 : 19, maxTotal: Infinity, changed: refresh
    });
    const columns = el('div', 'action-trade-columns');
    columns.append(give.box, get.box);
    content.append(partnerLabel, columns, confirmation);
    refresh();
  }

  function develop() {
    const s = getState();
    const content = body();
    const remaining = s.deck.length;
    const canBuy = isMyMain(s) && remaining > 0 && canAfford(s, human, 'dev');
    const buy = button('action-row', '', () => {
      const before = getState().players[human].dev.length;
      if (submit({ type: 'buyDev' }) === false) return;
      const s = getState();
      const cards = s.players[human].dev;
      if (cards.length > before && s.phase !== 'finished') notify('You drew ' + CARD_NAMES[cards[cards.length - 1].type] + '.');
    });
    const left = titleBlock('Draw a card');
    left.append(bundle(COSTS.dev));
    buy.disabled = !canBuy;
    buy.append(left, el('span', 'action-row-end', remaining + ' left'));
    content.append(buy, el('h3', 'action-section-title', 'Your development cards'));
    const hand = s.players[human].dev;
    if (!hand.length) content.append(el('p', 'action-empty', 'You have no development cards.'));
    for (const [key, name] of Object.entries(CARD_NAMES)) {
      const count = hand.filter(c => c.type === key).length;
      if (!count) continue;
      const ready = actor(s) === human && s.current === human && canPlay(s, key) && key !== 'vp';
      const hint = key === 'vp' ? '+' + count + ' VP' : ready ? 'Play  ›' : hand.filter(c => c.type === key).every(c => c.boughtTurn === s.turn) ? 'Next turn' : 'In hand';
      content.append(actionRow(name + (count > 1 ? ' ×' + count : ''), CARD_TEXT[key], hint, () => playCard(key), !ready));
    }
    panel('Development', content, { eyebrow: 'Card deck' });
  }

  function playCard(card) {
    if (card !== 'plenty' && card !== 'monopoly') return submit({ type: 'playDev', card });
    const s = getState();
    const content = body();
    if (card === 'plenty') {
      const amount = Math.min(2, total(s.bank));
      const confirmation = button('action-primary', '', () => {
        const resources = RESOURCES.flatMap(key => Array.from({ length: pick.values[key] }, () => key));
        submit({ type: 'playDev', card, resources });
      });
      function refresh() {
        confirmation.textContent = 'Collect resources (' + total(pick.values) + '/' + amount + ')';
        confirmation.disabled = total(pick.values) !== amount;
      }
      const pick = quantities({ label: 'Choose resources', maxFor: k => s.bank[k], maxTotal: amount, detail: k => s.bank[k] + ' in bank', changed: refresh });
      content.append(pick.box, confirmation);
      refresh();
    } else {
      content.append(el('p', 'action-note', CARD_TEXT.monopoly));
      for (const key of RESOURCES) {
        const choice = button('action-row', '', () => submit({ type: 'playDev', card, resources: [key] }));
        choice.append(resourceName(key), el('span', 'action-row-end', 'Choose  ›'));
        content.append(choice);
      }
    }
    panel(CARD_NAMES[card], content, { eyebrow: 'Play a card' });
  }

  function discard(s) {
    const content = body();
    const amount = discardCount(s);
    const hand = s.players[human].resources;
    const confirmation = button('action-primary', '', () => submit({ type: 'discard', cards: { ...pick.values } }));
    function refresh() {
      confirmation.disabled = total(pick.values) !== amount;
      confirmation.textContent = 'Discard cards (' + total(pick.values) + '/' + amount + ')';
    }
    const pick = quantities({ label: 'Choose ' + amount + ' cards', maxFor: k => hand[k], maxTotal: amount, detail: k => hand[k] + ' held', changed: refresh });
    content.append(el('p', 'action-note', 'A seven was rolled. With ' + total(hand) + ' cards in hand, you must return ' + amount + ' to the bank.'), pick.box, confirmation);
    refresh();
    panel('Discard resources', content, { eyebrow: 'Robber', mandatory: true });
  }

  function tradeResponse(s) {
    const content = body();
    const { from, give, get } = s.offer;
    content.append(el('p', 'action-note', s.players[from].name + ' has offered a trade.'));
    for (const [label, cards] of [['You receive', give], ['You give', get]]) {
      const line = el('div', 'action-offer-line');
      line.append(el('strong', '', label), bundle(cards));
      content.append(line);
    }
    const controls = el('div', 'action-choice-row');
    const accept = button('action-primary', 'Accept trade', () => submit({ type: 'respond', accept: true }));
    accept.disabled = RESOURCES.some(key => (get[key] || 0) > s.players[human].resources[key]);
    controls.append(button('action-secondary', 'Decline', () => submit({ type: 'respond', accept: false })), accept);
    content.append(controls);
    panel('Trade offer', content, { eyebrow: 'Player trade', mandatory: true });
  }

  function special() {
    const s = getState();
    const content = body();
    const entries = [
      ['road', 'Longest Route', 'Connect at least five roads in a continuous route.'],
      ['army', 'Largest Army', 'Play at least three Knight cards.']
    ];
    for (const [kind, name, description] of entries) {
      const article = el('div', 'action-award');
      const owner = s.awards[kind];
      const head = el('div', 'action-award-heading');
      head.append(el('strong', '', name), el('span', '', '2 VP'));
      article.append(head, el('p', '', description), el('small', '', owner == null ? 'Unclaimed' : 'Held by ' + s.players[owner].name));
      const ranks = el('ul', 'action-standing');
      for (const p of s.players) {
        const line = el('li', '');
        line.append(el('span', '', p.name), el('span', '', kind === 'road' ? longestRoad(s, p.id) : p.knights));
        ranks.append(line);
      }
      article.append(ranks);
      content.append(article);
    }
    panel('Special awards', content, { eyebrow: 'Victory points' });
  }

  function onPhase() {
    const s = getState();
    if (s.phase === 'finished' || actor(s) !== human) return;
    switch (s.phase) {
      case 'setupSettlement': return place('settlement', true, 'Choose an intersection for your starting settlement.');
      case 'setupRoad': return place('road', true, 'Place a road beside your new settlement.');
      case 'freeRoads': return place('road', true, 'Road Building · Choose a free road location.');
      case 'discard': return discard(s);
      case 'robber': return place('robber', true);
      case 'steal': {
        const content = body();
        content.append(el('p', 'action-note', 'Choose a neighboring player to take one random resource from.'));
        for (const id of legal(s, 'steal')) {
          const p = s.players[id];
          content.append(actionRow(p.name, '', 'Steal  ›', () => submit({ type: 'steal', id })));
        }
        return panel('Steal a resource', content, { eyebrow: 'Robber', mandatory: true });
      }
      case 'tradeResponse': return tradeResponse(s);
    }
  }

  return { build, trade, develop, special, onPhase };
}
