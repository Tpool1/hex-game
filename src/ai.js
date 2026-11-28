import { RESOURCES, COSTS, act, actor, canAfford, canPlay, discardCount, legal, longestRoad, score, tradeRate } from './engine.js'

const pips = number => number ? 6 - Math.abs(number - 7) : 0
const total = cards => Object.values(cards).reduce((sum, n) => sum + n, 0)
const emptyHand = () => Object.fromEntries(RESOURCES.map(r => [r, 0]))

function best(options, evaluate) {
  let winner = null, highest = -Infinity
  for (const option of options) {
    const value = evaluate(option)
    if (value > highest) { highest = value; winner = option }
  }
  return winner
}

function production(s, player) {
  const result = emptyHand()
  s.buildings.forEach((building, vertex) => {
    if (building?.owner !== player) return
    for (const t of s.board.vertices[vertex].tiles) {
      const { resource, number } = s.board.tiles[t]
      if (resource) result[resource] += pips(number) * (building.kind === 'city' ? 2 : 1)
    }
  })
  return result
}

function siteValue(s, id, yields) {
  let value = 0
  const numbers = new Set()
  for (const t of s.board.vertices[id].tiles) {
    const { resource, number } = s.board.tiles[t]
    if (!resource) continue
    // Favor reliable production and resources that this player seldom collects.
    value += pips(number) * (0.85 + 1.5 / (1 + yields[resource] / 3))
    if (numbers.has(number)) value -= 0.5
    numbers.add(number)
  }
  const port = s.board.ports.find(p => p.vertices.includes(id))
  if (port) value += port.resource ? 1.5 + yields[port.resource] / 3 : 3
  return value
}

// Find the first unbuilt road on a shortest path from the network to each site.
function expansionSites(s, player, yields, starts = null) {
  const { vertices, edges } = s.board
  const queue = starts ?? vertices.filter(v => s.buildings[v.id]?.owner === player ||
    (!s.buildings[v.id] && v.edges.some(id => s.roads[id] === player))).map(v => v.id)
  const routes = new Map(queue.map(id => [id, { distance: 0, first: null }]))
  const sites = []
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i], v = vertices[id], route = routes.get(id)
    if (!s.buildings[id] && v.neighbors.every(n => !s.buildings[n])) {
      sites.push({ id, ...route, value: siteValue(s, id, yields) })
    }
    for (const edgeId of v.edges) {
      const edge = edges[edgeId], next = edge.a === id ? edge.b : edge.a
      if (routes.has(next) || s.roads[edgeId] !== null || s.buildings[next]) continue
      routes.set(next, { distance: route.distance + 1, first: route.first ?? edgeId })
      queue.push(next)
    }
  }
  return sites
}

function roadChoice(s, player, valid, yields) {
  const sites = expansionSites(s, player, yields).filter(site => valid.includes(site.first))
  const target = best(sites, site => site.value / (site.distance + 0.65))
  if (target) return target.first
  return best(valid, id => trialRoadLength(s, player, id))
}

function trialRoadLength(s, player, id) {
  const original = s.roads[id]
  s.roads[id] = player
  try { return longestRoad(s, player) } finally { s.roads[id] = original }
}

function projects(s, player, yields) {
  const options = []
  const own = s.board.vertices.filter(v => s.buildings[v.id]?.owner === player)
  const settlements = own.filter(v => s.buildings[v.id].kind === 'settlement')
  if (own.length - settlements.length < 4 && settlements.length) {
    const vertex = best(settlements, v => siteValue(s, v.id, yields))
    options.push({ type: 'city', id: vertex.id, cost: COSTS.city, value: 12 + siteValue(s, vertex.id, yields) / 8 })
  }
  if (settlements.length < 5) {
    const remaining = 15 - s.roads.filter(id => id === player).length
    const sites = expansionSites(s, player, yields).filter(site => site.distance <= Math.min(remaining, 4))
    // Sites the same number of roads away have the same price. Keep the richest.
    for (const distance of new Set(sites.map(site => site.distance))) {
      const site = best(sites.filter(site => site.distance === distance), site => site.value)
      const cost = { ...COSTS.settlement }
      cost.lumber += distance
      cost.brick += distance
      options.push({ type: distance ? 'road' : 'settlement', id: site.first ?? site.id, cost,
        value: 12 + site.value / 4 - distance * 0.8 })
    }
  }
  if (s.deck.length) {
    const close = score(s, player) >= 8
    options.push({ type: 'buyDev', cost: COSTS.dev, value: close ? 10 : 5 })
  }
  return options
}

function finance(s, player, cost, hand, yields) {
  const held = { ...hand }, bank = { ...s.bank }
  let firstTrade = null
  const rates = Object.fromEntries(RESOURCES.map(r => [r, tradeRate(s, player, r)]))
  // Model successive transactions so a port can finance an entire purchase.
  while (true) {
    const give = best(RESOURCES.filter(r => held[r] - (cost[r] || 0) >= rates[r]),
      r => (held[r] - (cost[r] || 0)) / rates[r])
    const get = best(RESOURCES.filter(r => held[r] < (cost[r] || 0) && bank[r] > 0),
      r => ((cost[r] || 0) - held[r]) / (2 + yields[r]))
    if (!give || !get) break
    firstTrade ??= { type: 'bankTrade', give, get }
    held[give] -= rates[give]; bank[give] += rates[give]
    held[get]++; bank[get]--
  }
  const wait = RESOURCES.reduce((sum, r) => sum + Math.max(0, (cost[r] || 0) - held[r]) * (0.6 + 4 / (2 + yields[r])), 0)
  return { wait, firstTrade }
}

function chooseProject(s, player, yields, hand = s.players[player].resources) {
  const plans = projects(s, player, yields).map(project => ({ ...project, ...finance(s, player, project.cost, hand, yields) }))
  return best(plans, plan => plan.value / (1 + plan.wait * 0.6))
}

// give and get are written from the point of view of the proposing player.
export function acceptsTrade(s, recipient, give, get) {
  const hand = s.players[recipient].resources
  const yields = production(s, recipient)
  const next = { ...hand }
  for (const r of RESOURCES) {
    if ((get[r] || 0) > hand[r]) return false
    next[r] += (give[r] || 0) - (get[r] || 0)
  }
  const goal = chooseProject(s, recipient, yields)?.cost ?? COSTS.city
  const utility = cards => RESOURCES.reduce((sum, r) => {
    const inBudget = Math.min(cards[r], goal[r] || 0)
    return sum + inBudget * 1.6 + Math.log1p(cards[r]) * (1.3 + 3 / (1 + yields[r]))
  }, 0)
  return utility(next) > utility(hand) + 0.03
}

function domesticOffer(s, player, cost, yields) {
  if (s.tradesThisTurn || !cost) return null
  const hand = s.players[player].resources
  const want = best(RESOURCES.filter(r => hand[r] < (cost[r] || 0) && s.bank[r] + hand[r] < 19), r => 1 / (1 + yields[r]))
  const surplus = RESOURCES.filter(r => hand[r] > (cost[r] || 0)).sort((a, b) => hand[b] - hand[a])
  if (!want || !surplus.length) return null
  const offers = []
  for (let offset = 1; offset < s.players.length; offset++) {
    const to = (player + offset) % s.players.length
    // Approach likely partners using public production and hand size.
    if (total(s.players[to].resources) < 2) continue
    if (to === 0 && s.round % 4 !== player - 1) continue
    const partnerYield = production(s, to)
    for (const r of surplus) {
      const desirability = partnerYield[want] - partnerYield[r] + Math.min(3, hand[r] - (cost[r] || 0))
      if (partnerYield[want] > 0 && desirability > 2) offers.push({ to, resource: r, desirability })
    }
  }
  const offer = best(offers, choice => choice.desirability)
  return offer ? { type: 'offer', to: offer.to, give: { [offer.resource]: 1 }, get: { [want]: 1 } } : null
}

function cardPlay(s, player, plan, yields) {
  const hand = s.players[player].resources
  if (canPlay(s, 'monopoly')) {
    // All 19 cards of each resource are either in the visible bank or in hands.
    const r = best(RESOURCES, r => 19 - s.bank[r] - hand[r])
    if (19 - s.bank[r] - hand[r] >= 3) return { type: 'playDev', card: 'monopoly', resources: [r] }
  }
  if (canPlay(s, 'plenty')) {
    const picked = [], bank = { ...s.bank }, held = { ...hand }, cost = plan?.cost ?? COSTS.city
    for (let i = 0; i < 2; i++) {
      const r = best(RESOURCES.filter(r => bank[r] > 0), r => ((cost[r] || 0) - held[r]) * 2 + 1 / (1 + yields[r]))
      if (!r) break
      bank[r]--; held[r]++; picked.push(r)
    }
    if (picked.length) return { type: 'playDev', card: 'plenty', resources: picked }
  }
  if (canPlay(s, 'roads') && s.roads.filter(x => x === player).length < 15) return { type: 'playDev', card: 'roads' }
  if (canPlay(s, 'knight')) return { type: 'playDev', card: 'knight' }
  return null
}

function chooseMain(s, player, yields) {
  const plan = chooseProject(s, player, yields)
  const card = cardPlay(s, player, plan, yields)
  if (card) return card
  // Taking the longest road is worth two points immediately.
  let roadCandidate = null
  const roads = legal(s, 'road')
  if (roads.length && s.awards.road !== player) {
    const target = s.awards.road == null ? 5 : longestRoad(s, s.awards.road) + 1
    const current = longestRoad(s, player)
    if (current >= target - 2) {
      const id = best(roads, id => trialRoadLength(s, player, id))
      const length = trialRoadLength(s, player, id)
      if (length >= target) return { type: 'road', id }
      if (length > current) roadCandidate = { type: 'road', id }
    }
  }
  if (!plan) return roadCandidate ?? { type: 'end' }
  if (plan.type === 'buyDev' && canAfford(s, player, 'dev')) return { type: 'buyDev' }
  if (plan.type !== 'buyDev' && legal(s, plan.type).includes(plan.id)) return { type: plan.type, id: plan.id }
  const offer = domesticOffer(s, player, plan.cost, yields)
  if (offer) return offer
  if (plan.firstTrade) return plan.firstTrade
  return roadCandidate ?? { type: 'end' }
}

function discard(s, player, yields) {
  const held = { ...s.players[player].resources }, cards = emptyHand()
  const cost = chooseProject(s, player, yields)?.cost ?? COSTS.city
  const n = discardCount(s)
  for (let i = 0; i < n; i++) {
    const r = best(RESOURCES.filter(r => held[r] > 0), r => held[r] - (cost[r] || 0) + yields[r] / 12)
    held[r]--; cards[r]++
  }
  return { type: 'discard', cards }
}

function robberValue(s, player, id) {
  const tile = s.board.tiles[id]
  let value = 0, steal = false
  for (const vertex of tile.vertices) {
    const building = s.buildings[vertex]
    if (!building) continue
    const owner = building.owner
    const weight = owner === player ? -2.6 : 0.8 + score(s, owner, false) / 12
    value += pips(tile.number) * weight * (building.kind === 'city' ? 2 : 1)
    if (owner !== player && total(s.players[owner].resources) > 0) steal = true
  }
  return value + (steal ? 4 : 0)
}

function chooseAction(s) {
  const player = actor(s), yields = production(s, player)
  switch (s.phase) {
    case 'setupSettlement': return { type: 'settlement', id: best(legal(s, 'settlement'), v => siteValue(s, v, yields)) }
    case 'setupRoad': {
      const valid = legal(s, 'road')
      return { type: 'road', id: best(valid, id => {
        const edge = s.board.edges[id], next = s.buildings[edge.a] ? edge.b : edge.a
        const sites = expansionSites(s, player, yields, [next])
        return Math.max(0, ...sites.map(site => site.value / (1 + site.distance)))
      }) }
    }
    case 'roll': {
      const blocked = s.board.tiles[s.robber]
      if (blocked.number && blocked.vertices.some(id => s.buildings[id]?.owner === player) && canPlay(s, 'knight')) {
        return { type: 'playDev', card: 'knight' }
      }
      return { type: 'roll' }
    }
    case 'main': return chooseMain(s, player, yields)
    case 'discard': return discard(s, player, yields)
    case 'robber': return { type: 'robber', id: best(legal(s, 'robber'), id => robberValue(s, player, id)) }
    case 'steal': return { type: 'steal', id: best(legal(s, 'steal'), id => score(s, id, false) + Math.min(8, total(s.players[id].resources)) / 6) }
    case 'freeRoads': {
      const valid = legal(s, 'road')
      return valid.length ? { type: 'road', id: roadChoice(s, player, valid, yields) } : { type: 'skipRoads' }
    }
    case 'tradeResponse': return { type: 'respond', accept: acceptsTrade(s, player, s.offer.give, s.offer.get) }
    default: throw new Error(`Unknown phase: ${s.phase}`)
  }
}

/** Apply one decision. The UI can pause between calls to show opponents' moves. */
export function stepBot(s) {
  if (s.phase === 'finished') return null
  const action = chooseAction(s)
  act(s, action)
  return action
}
