import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, actor, legal, score, longestRoad, canPlay, tradeRate, discardCount, RESOURCES } from '../src/engine.js';

const game = () => createGame({ seed: 2026 });
const count = hand => Object.values(hand).reduce((a, b) => a + b, 0);
function supply(s, owner, bundle) {
  for (const [r, amount] of Object.entries(bundle)) {
    s.bank[r] -= amount;
    s.players[owner].resources[r] += amount;
  }
}

function confirmConservation(s) {
  for (const r of RESOURCES) {
    assert.equal(s.bank[r] + s.players.reduce((sum, p) => sum + p.resources[r], 0), 19);
  }
}

function pickRoll(s, roll) {
  for (let rng = 0; rng < 1000; rng++) {
    const probe = structuredClone(s);
    probe.rng = rng;
    act(probe, { type: 'roll' });
    if (probe.dice[0] + probe.dice[1] === roll) {
      s.rng = rng;
      act(s, { type: 'roll' });
      return;
    }
  }
  assert.fail('No test seed for roll ' + roll);
}

test('beginner setup gives two legal pairs and exactly the second site’s cards', () => {
  const s = game();
  assert.equal(s.phase, 'roll');
  assert.equal(s.robber, 0);
  assert.equal(s.board.vertices.length, 54);
  assert.equal(s.board.edges.length, 72);
  assert.deepEqual(s.players[0].resources, { lumber: 0, brick: 1, wool: 0, grain: 1, ore: 1 });
  for (const p of s.players) {
    assert.equal(score(s, p.id), 2);
    assert.equal(count(p.resources), 3);
    assert.equal(s.roads.filter(id => id === p.id).length, 2);
    for (const v of s.board.vertices.filter(v => s.buildings[v.id]?.owner === p.id)) {
      assert.ok(v.edges.some(id => s.roads[id] === p.id));
      assert.ok(v.neighbors.every(id => !s.buildings[id]));
    }
  }
  assert.equal(s.deck.length, 25);
  confirmConservation(s);
});

test('variable boards preserve token frequencies, keep red numbers apart, and support snake setup', () => {
  for (let seed = 0; seed < 60; seed++) {
    const s = createGame({ seed, setup: 'manual' });
    const red = t => t.number === 6 || t.number === 8;
    assert.ok(s.board.tiles.every(t => !red(t) || t.neighbors.every(id => !red(s.board.tiles[id]))));
    assert.equal(s.board.tiles.filter(t => !t.resource && t.number === null).length, 1);
    const turns = [], second = [];
    while (s.phase === 'setupSettlement') {
      turns.push(actor(s));
      const id = legal(s, 'settlement')[0];
      const owner = actor(s);
      if (turns.length > 4) second[owner] = s.board.vertices[id].tiles.filter(t => s.board.tiles[t].resource).length;
      act(s, { type: 'settlement', id });
      assert.ok(legal(s, 'road').every(e => s.board.edges[e].vertices.includes(id)));
      act(s, { type: 'road', id: legal(s, 'road')[0] });
    }
    assert.deepEqual(turns, [0, 1, 2, 3, 3, 2, 1, 0]);
    assert.equal(s.phase, 'roll');
    assert.deepEqual(s.players.map(p => count(p.resources)), second);
    confirmConservation(s);
  }
});

test('production respects blocked tiles and bank shortages for one or several recipients', () => {
  const s = game();
  const tile = s.board.tiles[6];
  assert.equal(tile.number, 9);
  s.buildings.fill(null);
  s.buildings[tile.vertices[0]] = { kind: 'city', owner: 0 };
  s.bank.ore = 1;
  const one = structuredClone(s);
  pickRoll(one, 9);
  assert.equal(one.players[0].resources.ore, s.players[0].resources.ore + 1);
  assert.equal(one.bank.ore, 0);
  s.buildings[tile.vertices[3]] = { kind: 'settlement', owner: 1 };
  const several = structuredClone(s);
  pickRoll(several, 9);
  assert.deepEqual(several.players, s.players);
  assert.equal(several.bank.ore, 1);
  s.bank.ore = 10;
  s.robber = tile.id;
  const blocked = structuredClone(s);
  pickRoll(blocked, 9);
  assert.deepEqual(blocked.players, s.players);
});

test('seven enforces exact discards then moves the robber and steals a held card', () => {
  const s = game();
  supply(s, 0, { ore: 6 });
  supply(s, 2, { wool: 5 });
  pickRoll(s, 7);
  assert.equal(actor(s), 0);
  assert.equal(discardCount(s), 4);
  const before = structuredClone(s);
  assert.throws(() => act(s, { type: 'discard', cards: { ore: 3 } }));
  assert.deepEqual(s, before);
  act(s, { type: 'discard', cards: { ore: 4 } });
  assert.equal(actor(s), 2);
  act(s, { type: 'discard', cards: { wool: 4 } });
  assert.equal(s.phase, 'robber');
  assert.throws(() => act(s, { type: 'robber', id: s.robber }));
  act(s, { type: 'robber', id: 8 });
  assert.deepEqual(legal(s, 'steal').sort(), [2, 3]);
  const oldHand = count(s.players[3].resources);
  act(s, { type: 'steal', id: 3 });
  assert.equal(count(s.players[3].resources), oldHand - 1);
  assert.equal(s.phase, 'main');
  confirmConservation(s);
});

test('piece placement pays the bank, requires connections and returns settlements upon upgrading', () => {
  const s = game();
  s.phase = 'main';
  supply(s, 0, { ore: 3, grain: 2, brick: 2, lumber: 2 });
  const ownVertex = legal(s, 'city')[0];
  const before = s.bank.ore;
  act(s, { type: 'city', id: ownVertex });
  assert.equal(s.bank.ore, before + 3);
  assert.equal(s.buildings[ownVertex].kind, 'city');
  assert.equal(score(s, 0), 3);
  const invalid = s.board.edges.find(e => !legal(s, 'road').includes(e.id));
  assert.throws(() => act(s, { type: 'road', id: invalid.id }));
  act(s, { type: 'road', id: legal(s, 'road')[0] });
  confirmConservation(s);
});

test('ports and domestic trades validate terms before transferring resources', () => {
  const s = game();
  s.phase = 'main';
  const [generic, woolPort] = s.board.ports;
  s.buildings[generic.vertices[0]] = { owner: 0, kind: 'settlement' };
  s.buildings[woolPort.vertices[0]] = { owner: 0, kind: 'city' };
  assert.equal(tradeRate(s, 0, 'wool'), 2);
  assert.equal(tradeRate(s, 0, 'brick'), 3);
  supply(s, 0, { wool: 2 });
  act(s, { type: 'bankTrade', give: 'wool', get: 'ore' });
  assert.equal(s.players[0].resources.ore, 2);
  assert.throws(() => act(s, { type: 'offer', to: 1, give: { ore: 1 }, get: { ore: 2 } }));
  act(s, { type: 'offer', to: 1, give: { ore: 2 }, get: { brick: 4 } });
  assert.equal(actor(s), 1);
  const before = structuredClone(s);
  assert.throws(() => act(s, { type: 'respond', accept: true }));
  assert.deepEqual(s, before);
  act(s, { type: 'respond', accept: false });
  act(s, { type: 'offer', to: 1, give: { ore: 2 }, get: { lumber: 1 } });
  act(s, { type: 'respond', accept: true });
  assert.equal(s.players[0].resources.lumber, 1);
  assert.equal(s.players[1].resources.ore, 2);
  confirmConservation(s);
});

test('development timing, stock and card effects hold before and after a roll', () => {
  const s = game();
  s.players[0].dev.push({ type: 'knight', boughtTurn: 0 }, { type: 'monopoly', boughtTurn: 1 });
  s.players[0].knights = 2;
  assert.equal(canPlay(s, 'monopoly'), false);
  act(s, { type: 'playDev', card: 'knight' });
  assert.equal(s.awards.army, 0);
  assert.equal(score(s, 0), 4);
  act(s, { type: 'robber', id: legal(s, 'robber').find(id => s.board.tiles[id].vertices.every(v => !s.buildings[v])) });
  assert.equal(s.phase, 'roll');
  s.turn = 5;
  s.playedDev = false;
  act(s, { type: 'playDev', card: 'monopoly', resources: ['grain'] });
  assert.equal(s.players[0].resources.grain, 4);
  assert.ok(s.players.slice(1).every(p => !p.resources.grain));
  assert.equal(s.phase, 'roll');
  s.phase = 'main';
  s.playedDev = false;
  s.players[0].dev.push({ type: 'roads', boughtTurn: 0 }, { type: 'plenty', boughtTurn: 0 });
  const old = { ...s.players[0].resources };
  act(s, { type: 'playDev', card: 'roads' });
  for (let i = 0; i < 2; i++) act(s, { type: 'road', id: legal(s, 'road')[0] });
  assert.equal(s.phase, 'main');
  assert.deepEqual(s.players[0].resources, old);
  assert.equal(canPlay(s, 'plenty'), false);
  s.playedDev = false;
  act(s, { type: 'playDev', card: 'plenty', resources: ['ore', 'ore'] });
  assert.equal(s.players[0].resources.ore, old.ore + 2);
  confirmConservation(s);
});

test('longest route handles cycles, branches, opponent intersections and tied challengers', () => {
  const s = game();
  s.phase = 'main';
  s.buildings.fill(null);
  s.roads.fill(null);
  // The center hex is a six-road loop. A branch adds one road to its longest trail.
  const center = s.board.tiles[9];
  for (const e of center.edges) s.roads[e] = 0;
  const junction = s.board.vertices[center.vertices[0]];
  const branch = junction.edges.find(e => !center.edges.includes(e));
  s.roads[branch] = 0;
  assert.equal(longestRoad(s, 0), 7);
  s.buildings[junction.id] = { owner: 1, kind: 'settlement' };
  assert.equal(longestRoad(s, 0), 6);
  s.buildings.fill(null);
  s.roads.fill(null);
  const first = s.board.tiles[0], second = s.board.tiles[18];
  for (const e of first.edges.slice(0, 5)) s.roads[e] = 0;
  for (const e of second.edges.slice(0, 4)) s.roads[e] = 1;
  s.awards.road = 0;
  s.current = 1;
  supply(s, 1, { brick: 2, lumber: 2 });
  act(s, { type: 'road', id: second.edges[4] });
  assert.equal(s.awards.road, 0);
  act(s, { type: 'road', id: second.edges[5] });
  assert.equal(s.awards.road, 1);
});

test('newly purchased victory points win immediately, with opponents’ points kept hidden', () => {
  const s = game();
  s.phase = 'main';
  s.awards = { road: 0, army: 0 };
  s.players[0].dev = Array.from({ length: 3 }, () => ({ type: 'vp', boughtTurn: 0 }));
  s.deck.push('vp');
  supply(s, 0, { wool: 1 });
  assert.equal(score(s, 0), 9);
  assert.equal(score(s, 0, false), 6);
  act(s, { type: 'buyDev' });
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
  assert.equal(score(s, 0), 10);
  assert.throws(() => act(s, { type: 'end' }));
});
