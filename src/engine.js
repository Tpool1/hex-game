import { tiles, vertices, edges, ports } from './geometry.js';

export const RESOURCES = ['lumber', 'brick', 'wool', 'grain', 'ore'];
export const COSTS = {
  road: { lumber: 1, brick: 1 },
  settlement: { lumber: 1, brick: 1, wool: 1, grain: 1 },
  city: { grain: 2, ore: 3 },
  dev: { wool: 1, grain: 1, ore: 1 },
};
const CARD_NAMES = { knight: 'Knight', roads: 'Road Building', plenty: 'Invention', monopoly: 'Monopoly' };
const STARTER_TILES = [
  [null, null], ['grain', 8], ['wool', 11],
  ['brick', 6], ['wool', 3], ['lumber', 4], ['ore', 9],
  ['lumber', 10], ['grain', 5], ['brick', 12], ['lumber', 11], ['wool', 5],
  ['grain', 2], ['brick', 9], ['ore', 4], ['lumber', 8],
  ['ore', 6], ['grain', 3], ['wool', 10],
];
// Each entry identifies a settlement by its three neighboring tiles, then its road by two tiles.
const STARTER_PIECES = [
  [[[10, 11, 15], [10, 15]], [[13, 14, 17], [13, 17]]],
  [[[12, 13, 16], [12, 16]], [[1, 2, 5], [1, 5]]],
  [[[14, 15, 18], [14, 18]], [[8, 9, 13], [8, 13]]],
  [[[5, 6, 10], [5, 6]], [[3, 4, 8], [3, 8]]],
];
const SETUP_ORDER = [0, 1, 2, 3, 3, 2, 1, 0];

const pile = (count = 0) => Object.fromEntries(RESOURCES.map(resource => [resource, count]));
const total = cards => Object.values(cards).reduce((sum, n) => sum + n, 0);

function requireRule(condition, message) {
  if (!condition) throw new Error(message);
}

function random(s, limit) {
  // Mulberry32 uses one 32-bit word so the next roll survives JSON save/restore.
  s.rng = (s.rng + 0x6D2B79F5) >>> 0;
  let word = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  word ^= word + Math.imul(word ^ (word >>> 7), 61 | word);
  return Math.floor(((word ^ (word >>> 14)) >>> 0) / 4294967296 * limit);
}

function shuffle(s, list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = random(s, i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function variableTiles(s) {
  const terrain = shuffle(s, STARTER_TILES.map(([resource]) => [resource, null]));
  const numbers = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
  const corner = random(s, 6);
  const rotate = (ring, n) => [...ring.slice(n), ...ring.slice(0, n)];
  const spiral = [
    ...rotate([0, 3, 7, 12, 16, 17, 18, 15, 11, 6, 2, 1], corner * 2),
    ...rotate([4, 8, 13, 14, 10, 5], corner),
    9,
  ];
  let token = 0;
  for (const id of spiral) {
    if (terrain[id][0]) terrain[id][1] = numbers[token++];
  }
  return terrain;
}

function log(s, text, kind = 'turn', player = s.current) {
  s.log.push({ turn: s.turn, player, kind, text });
}

function transfer(from, to, cards) {
  for (const [resource, count] of Object.entries(cards)) {
    from[resource] -= count;
    to[resource] += count;
  }
}

function startingCards(s, owner, vertex) {
  for (const id of vertex.tiles) {
    const resource = s.board.tiles[id].resource;
    if (resource) transfer(s.bank, s.players[owner].resources, { [resource]: 1 });
  }
}

export function createGame({ setup = 'quick', seed = Math.floor(Math.random() * 4294967296), names = ['You', 'Marin', 'Sable', 'Rowan'] } = {}) {
  const s = {
    version: 1, rng: Number(seed) >>> 0, setup, current: 0, turn: 1, round: 1,
    phase: setup === 'manual' ? 'setupSettlement' : 'roll',
    setupIndex: 0, setupVertex: null, dice: null, robber: null,
    bank: pile(19), deck: [], players: names.slice(0, 4).map((name, id) => ({
      id, name, resources: pile(), dev: [], knights: 0,
    })),
    buildings: Array(vertices.length).fill(null), roads: Array(edges.length).fill(null),
    awards: { road: null, army: null }, winner: null, playedDev: false, freeRoads: 0,
    discardQueue: [], resumePhase: 'main', offer: null, tradesThisTurn: 0, log: [],
  };
  requireRule(s.players.length === 4, 'This table requires four players.');
  const layout = setup === 'manual' ? variableTiles(s) : STARTER_TILES;
  s.board = { tiles: tiles.map(t => ({ ...t, resource: layout[t.id][0], number: layout[t.id][1] })), vertices, edges, ports };
  s.robber = s.board.tiles.find(t => !t.resource).id;
  s.deck = shuffle(s, [
    ...Array(14).fill('knight'), ...Array(5).fill('vp'), 'roads', 'roads', 'plenty', 'plenty', 'monopoly', 'monopoly',
  ]);
  if (setup !== 'manual') {
    STARTER_PIECES.forEach((pair, owner) => {
      pair.forEach(([intersection, path], i) => {
        const vertex = vertices.find(v => intersection.every(id => v.tiles.includes(id)));
        const edge = edges.find(e => path.every(id => e.tiles.includes(id)));
        s.buildings[vertex.id] = { owner, kind: 'settlement' };
        s.roads[edge.id] = owner;
        if (i === 1) startingCards(s, owner, vertex);
      });
    });
    log(s, 'Starting settlements and roads are in place.', 'setup', null);
  } else {
    log(s, 'Choose a starting settlement and an adjoining road.', 'setup', null);
  }
  return s;
}

export function actor(s) {
  if (s.phase === 'discard') return s.discardQueue[0];
  if (s.phase === 'tradeResponse') return s.offer.to;
  return s.current;
}

export function discardCount(s) {
  return s.phase === 'discard' ? Math.floor(total(s.players[actor(s)].resources) / 2) : 0;
}

function hasCards(hand, price) {
  return Object.entries(price).every(([resource, count]) => hand[resource] >= count);
}

export function canAfford(s, id, kind) {
  const cost = COSTS[kind];
  return Boolean(cost && hasCards(s.players[id].resources, cost));
}

export function tradeRate(s, id, resource) {
  let best = 4;
  for (const port of s.board.ports) {
    if (!port.vertices.some(v => s.buildings[v]?.owner === id)) continue;
    if (port.resource === resource) return 2;
    if (port.resource === null) best = 3;
  }
  return best;
}

export function canPlay(s, type) {
  return Object.hasOwn(CARD_NAMES, type) && !s.playedDev && ['main', 'roll'].includes(s.phase) &&
    s.players[s.current].dev.some(card => card.type === type && card.boughtTurn < s.turn);
}

function buildingCount(s, owner, kind) {
  return s.buildings.filter(b => b?.owner === owner && b.kind === kind).length;
}

function roadAnchor(s, vertex) {
  const building = s.buildings[vertex];
  if (building) return building.owner === s.current;
  return vertices[vertex].edges.some(id => s.roads[id] === s.current);
}

export function legal(s, kind) {
  const { current, phase } = s;
  if (kind === 'robber' && phase === 'robber') return tiles.filter(t => t.id !== s.robber).map(t => t.id);
  if (kind === 'steal' && phase === 'steal') {
    const neighbors = tiles[s.robber].vertices.map(v => s.buildings[v]?.owner);
    return s.players.filter(p => p.id !== current && neighbors.includes(p.id) && total(p.resources) > 0).map(p => p.id);
  }
  if (phase === 'main' && !canAfford(s, current, kind)) return [];
  if (kind === 'settlement' && ['setupSettlement', 'main'].includes(phase)) {
    if (buildingCount(s, current, kind) >= 5) return [];
    return vertices.filter(v => !s.buildings[v.id] && v.neighbors.every(n => !s.buildings[n]) &&
      (phase === 'setupSettlement' || v.edges.some(id => s.roads[id] === current))).map(v => v.id);
  }
  if (kind === 'city' && phase === 'main' && buildingCount(s, current, kind) < 4) {
    return vertices.filter(v => s.buildings[v.id]?.owner === current && s.buildings[v.id].kind === 'settlement').map(v => v.id);
  }
  if (kind === 'road' && ['setupRoad', 'freeRoads', 'main'].includes(phase)) {
    if (s.roads.filter(owner => owner === current).length >= 15) return [];
    return edges.filter(e => s.roads[e.id] === null && (phase === 'setupRoad'
      ? e.vertices.includes(s.setupVertex) : e.vertices.some(v => roadAnchor(s, v)))).map(e => e.id);
  }
  return [];
}

export function longestRoad(s, owner) {
  // Start from each possible endpoint. A trail may revisit a vertex, but each road
  // can be counted once, and entering an opponent's building ends the trail.
  const used = new Set();
  function walk(vertex) {
    if (used.size && s.buildings[vertex] && s.buildings[vertex].owner !== owner) return 0;
    let best = 0;
    for (const id of vertices[vertex].edges) {
      if (s.roads[id] !== owner || used.has(id)) continue;
      const e = edges[id];
      used.add(id);
      best = Math.max(best, 1 + walk(e.a === vertex ? e.b : e.a));
      used.delete(id);
    }
    return best;
  }
  return vertices.reduce((best, v) => Math.max(best, walk(v.id)), 0);
}

function award(s, name, values, threshold) {
  const best = Math.max(...values);
  const leaders = s.players.filter(p => values[p.id] === best).map(p => p.id);
  const old = s.awards[name];
  let next = null;
  if (best >= threshold) {
    if (leaders.includes(old)) next = old;
    else if (leaders.length === 1) next = leaders[0];
  }
  if (old === next) return;
  s.awards[name] = next;
  const title = name === 'road' ? 'Longest Route' : 'Largest Army';
  if (next !== null) log(s, s.players[next].name + ' claimed ' + title + '.', 'award', next);
  else log(s, title + ' returned to the supply.', 'award', null);
}

export function score(s, owner, includeHidden = true) {
  const hidden = includeHidden ? s.players[owner].dev.filter(card => card.type === 'vp').length : 0;
  return buildingCount(s, owner, 'settlement') + 2 * buildingCount(s, owner, 'city') + hidden +
    (s.awards.road === owner ? 2 : 0) + (s.awards.army === owner ? 2 : 0);
}

function nextSetup(s) {
  s.setupIndex++;
  s.setupVertex = null;
  if (s.setupIndex === SETUP_ORDER.length) {
    s.current = 0;
    s.phase = 'roll';
    log(s, 'All starting pieces are in place.', 'setup', null);
  } else {
    s.current = SETUP_ORDER[s.setupIndex];
    s.phase = 'setupSettlement';
  }
}

function build(s, kind, id) {
  requireRule(legal(s, kind).includes(id), 'Choose an available ' + kind + ' location.');
  const { phase, current } = s;
  const player = s.players[current];
  if (phase === 'main') transfer(player.resources, s.bank, COSTS[kind]);
  if (kind === 'road') s.roads[id] = current;
  else s.buildings[id] = { owner: current, kind };
  log(s, player.name + ' built a ' + kind + '.', 'build');
  if (phase === 'setupSettlement') {
    if (s.setupIndex >= s.players.length) startingCards(s, current, vertices[id]);
    s.setupVertex = id;
    s.phase = 'setupRoad';
  } else if (phase === 'setupRoad') {
    nextSetup(s);
  } else {
    if (kind !== 'city') award(s, 'road', s.players.map(p => longestRoad(s, p.id)), 5);
    if (phase === 'freeRoads') {
      s.freeRoads--;
      if (!s.freeRoads || !legal(s, 'road').length) finishFreeRoads(s);
    }
  }
}

function produce(s, roll) {
  const demand = s.players.map(() => pile());
  for (const tile of s.board.tiles) {
    if (tile.number !== roll || tile.id === s.robber) continue;
    for (const v of tile.vertices) {
      const building = s.buildings[v];
      if (building) demand[building.owner][tile.resource] += building.kind === 'city' ? 2 : 1;
    }
  }
  const received = s.players.map(() => []);
  for (const r of RESOURCES) {
    const recipients = s.players.filter(p => demand[p.id][r] > 0);
    const required = recipients.reduce((sum, p) => sum + demand[p.id][r], 0);
    if (recipients.length > 1 && required > s.bank[r]) continue;
    for (const p of recipients) {
      const quantity = Math.min(demand[p.id][r], s.bank[r]);
      if (quantity) {
        transfer(s.bank, p.resources, { [r]: quantity });
        received[p.id].push(quantity + ' ' + r);
      }
    }
  }
  for (const p of s.players) {
    if (received[p.id].length) log(s, p.name + ' collected ' + received[p.id].join(', ') + '.', 'production', p.id);
  }
}

function rollDice(s) {
  requireRule(s.phase === 'roll', 'The dice have already been rolled.');
  s.dice = [random(s, 6) + 1, random(s, 6) + 1];
  const result = s.dice[0] + s.dice[1];
  log(s, s.players[s.current].name + ' rolled ' + result + '.', 'roll');
  if (result === 7) {
    s.resumePhase = 'main';
    s.discardQueue = s.players.filter(p => total(p.resources) > 7).map(p => p.id);
    s.phase = s.discardQueue.length ? 'discard' : 'robber';
  } else {
    produce(s, result);
    s.phase = 'main';
  }
}

function validBundle(bundle) {
  return bundle && typeof bundle === 'object' && !Array.isArray(bundle) &&
    Object.entries(bundle).every(([r, n]) => RESOURCES.includes(r) && Number.isSafeInteger(n) && n >= 0);
}

function discard(s, cards) {
  requireRule(s.phase === 'discard', 'No discard is due.');
  const player = s.players[actor(s)];
  const count = discardCount(s);
  requireRule(validBundle(cards) && total(cards) === count && hasCards(player.resources, cards), 'Choose exactly ' + count + ' cards from your hand.');
  transfer(player.resources, s.bank, cards);
  log(s, player.name + ' discarded ' + count + ' cards.', 'discard', player.id);
  s.discardQueue.shift();
  if (!s.discardQueue.length) s.phase = 'robber';
}

function moveRobber(s, id) {
  requireRule(legal(s, 'robber').includes(id), 'Move the robber to another tile.');
  s.robber = id;
  s.phase = 'steal';
  log(s, s.players[s.current].name + ' moved the robber.', 'robber');
  if (!legal(s, 'steal').length) s.phase = s.resumePhase;
}

function steal(s, id) {
  requireRule(legal(s, 'steal').includes(id), 'Choose a neighboring opponent with a resource card.');
  const victim = s.players[id];
  let card = random(s, total(victim.resources));
  for (const r of RESOURCES) {
    if (card < victim.resources[r]) {
      transfer(victim.resources, s.players[s.current].resources, { [r]: 1 });
      break;
    }
    card -= victim.resources[r];
  }
  log(s, s.players[s.current].name + ' took a card from ' + victim.name + '.', 'robber');
  s.phase = s.resumePhase;
}

function bankTrade(s, give, get) {
  requireRule(s.phase === 'main', 'Roll the dice before trading.');
  requireRule(RESOURCES.includes(give) && RESOURCES.includes(get) && give !== get, 'Choose two different resources.');
  const price = { [give]: tradeRate(s, s.current, give) };
  const player = s.players[s.current];
  requireRule(hasCards(player.resources, price), 'You need more ' + give + ' for this trade.');
  requireRule(s.bank[get] > 0, 'The supply is out of ' + get + '.');
  transfer(player.resources, s.bank, price);
  transfer(s.bank, player.resources, { [get]: 1 });
  s.tradesThisTurn++;
  log(s, player.name + ' traded ' + price[give] + ' ' + give + ' for 1 ' + get + '.', 'trade');
}

function makeOffer(s, { to, give, get }) {
  requireRule(s.phase === 'main', 'Trade during the action phase.');
  requireRule(Number.isInteger(to) && s.players[to] && to !== s.current, 'Choose another player.');
  requireRule(validBundle(give) && validBundle(get) && total(give) > 0 && total(get) > 0, 'Choose resources for both sides of the trade.');
  requireRule(RESOURCES.every(r => !give[r] || !get[r]), 'Each resource can appear on only one side of a trade.');
  requireRule(hasCards(s.players[s.current].resources, give), 'You do not have those resources to offer.');
  s.offer = { from: s.current, to, give: { ...give }, get: { ...get } };
  s.phase = 'tradeResponse';
  s.tradesThisTurn++;
}

function respond(s, accept) {
  requireRule(s.phase === 'tradeResponse' && typeof accept === 'boolean', 'Choose whether to accept the offer.');
  const { from, to, give, get } = s.offer;
  if (accept) {
    requireRule(hasCards(s.players[to].resources, get), 'The requested cards are unavailable.');
    transfer(s.players[from].resources, s.players[to].resources, give);
    transfer(s.players[to].resources, s.players[from].resources, get);
    log(s, s.players[from].name + ' and ' + s.players[to].name + ' traded resources.', 'trade', from);
  } else {
    log(s, s.players[to].name + ' declined a trade.', 'trade', to);
  }
  s.offer = null;
  s.phase = 'main';
}

function buyDev(s) {
  requireRule(s.phase === 'main' && canAfford(s, s.current, 'dev'), 'A development card costs one wool, one grain and one ore.');
  requireRule(s.deck.length > 0, 'The development deck is empty.');
  const player = s.players[s.current];
  transfer(player.resources, s.bank, COSTS.dev);
  player.dev.push({ type: s.deck.pop(), boughtTurn: s.turn });
  log(s, player.name + ' drew a development card.', 'dev');
}

function finishFreeRoads(s) {
  s.freeRoads = 0;
  s.phase = s.resumePhase;
}

function playDev(s, card, resources = []) {
  requireRule(canPlay(s, card), 'Play one previously purchased development card per turn.');
  if (card === 'monopoly') {
    requireRule(Array.isArray(resources) && resources.length === 1 && RESOURCES.includes(resources[0]), 'Choose one resource for Monopoly.');
  }
  const demand = {};
  if (card === 'plenty') {
    requireRule(Array.isArray(resources) && resources.length === Math.min(2, total(s.bank)) && resources.every(r => RESOURCES.includes(r)), 'Choose available resources from the supply.');
    for (const r of resources) demand[r] = (demand[r] || 0) + 1;
    requireRule(hasCards(s.bank, demand), 'The supply does not have the chosen resources.');
  }
  const player = s.players[s.current];
  player.dev.splice(player.dev.findIndex(c => c.type === card && c.boughtTurn < s.turn), 1);
  s.playedDev = true;
  s.resumePhase = s.phase;
  log(s, player.name + ' played ' + CARD_NAMES[card] + '.', 'dev');
  switch (card) {
    case 'knight':
      player.knights++;
      award(s, 'army', s.players.map(p => p.knights), 3);
      s.phase = 'robber';
      break;
    case 'roads':
      s.freeRoads = 2;
      s.phase = 'freeRoads';
      if (!legal(s, 'road').length) finishFreeRoads(s);
      break;
    case 'plenty':
      transfer(s.bank, player.resources, demand);
      break;
    case 'monopoly': {
      const r = resources[0];
      for (const p of s.players) {
        if (p !== player) transfer(p.resources, player.resources, { [r]: p.resources[r] });
      }
      break;
    }
  }
}

function endTurn(s) {
  requireRule(s.phase === 'main', 'Complete the current turn action first.');
  s.current = (s.current + 1) % s.players.length;
  s.turn++;
  if (s.current === 0) s.round++;
  s.phase = 'roll';
  s.playedDev = false;
  s.tradesThisTurn = 0;
  s.dice = null;
}

export function act(s, action) {
  requireRule(s.phase !== 'finished', 'This match is complete.');
  const { type, id } = action;
  switch (type) {
    case 'roll': rollDice(s); break;
    case 'road': case 'settlement': case 'city': build(s, type, id); break;
    case 'discard': discard(s, action.cards); break;
    case 'robber': moveRobber(s, id); break;
    case 'steal': steal(s, id); break;
    case 'bankTrade': bankTrade(s, action.give, action.get); break;
    case 'offer': makeOffer(s, action); break;
    case 'respond': respond(s, action.accept); break;
    case 'buyDev': buyDev(s); break;
    case 'playDev': playDev(s, action.card, action.resources); break;
    case 'skipRoads':
      requireRule(s.phase === 'freeRoads', 'There are no free roads to skip.');
      finishFreeRoads(s);
      break;
    case 'end': endTurn(s); break;
    default: throw new Error('Unknown action.');
  }
  if (!s.phase.startsWith('setup') && score(s, s.current) >= 10) {
    s.winner = s.current;
    s.phase = 'finished';
    log(s, s.players[s.current].name + ' won with ' + score(s, s.current) + ' victory points.', 'win');
  }
  return s;
}
