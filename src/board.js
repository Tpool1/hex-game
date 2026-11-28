import { edges, ports, tiles, vertices } from './geometry.js'

const goods = {
  lumber: { terrain: 'forest', label: 'Forest', color: '#728557' },
  wool: { terrain: 'pasture', label: 'Pasture', color: '#a9b96f' },
  grain: { terrain: 'fields', label: 'Fields', color: '#dac178' },
  brick: { terrain: 'hills', label: 'Hills', color: '#c18056' },
  ore: { terrain: 'mountains', label: 'Mountains', color: '#9d9c88' },
  desert: { terrain: 'desert', label: 'Desert', color: '#ddc58f' },
}
const terrainUrl = name => new URL(`../assets/terrain/${name}.webp`, import.meta.url).href
const art = Object.fromEntries(Object.values(goods).map(g => [g.terrain, terrainUrl(g.terrain)]))
const colors = ['#b64d35', '#467e9d', '#cf9a39', '#548166']
const point = v => `${v.x},${v.y}`
const outline = tile => tile.vertices.map(id => point(vertices[id])).join(' ')
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const views = new WeakMap()
let nextMapId = 0

function coastPath() {
  const coast = edges.filter(e => e.tiles.length === 1)
  const path = [coast[0].a]
  let edge = coast[0]
  while (true) {
    const next = edge.a === path.at(-1) ? edge.b : edge.a
    if (next === path[0]) break
    path.push(next)
    edge = coast.find(e => e !== edge && (e.a === next || e.b === next))
  }
  return `M${path.map(id => point(vertices[id])).join('L')}Z`
}
const coast = coastPath()

// Small line drawings provide terrain silhouettes while the painted tiles load.
const terrainMotifs = {
  forest: '<path d="M-8 10 0-10 8 10ZM0 10v4M12 12l5-15 7 15Zm5 0v3" fill="#546f49"/>',
  pasture: '<path d="M-14 4Q-3-4 8 2M-9 10q9-6 18-4M4-5l1-3 2 3m6 6 2-4 2 3" fill="none"/>',
  fields: '<path d="m-14 13 21-25m-14 27 21-25M0 16l18-23m-1-8 3-4" fill="none"/>',
  hills: '<path d="m-18 10 6-13 11-6 10 6 11 13Zm5-8 10 2 2-11M-3 4l9 7" fill="#b97e54"/>',
  mountains: '<path d="m-21 12 16-24 7 10 5-5 16 19Zm16-24-2 14 5-3 6 5" fill="#8b8e82"/>',
  desert: '<path d="M-18 8q11 1 22-10 6 8 16 8M-8 12q9 1 15-5" fill="none"/>',
}
const icons = {
  lumber: '<path d="M0-4-3.3 1H-2l-2 2.5h3V5h2V3.5h3L2 1h1.3Z"/>',
  brick: '<path d="m-4 0 4-3 4 1v3l-4 3-4-1Z"/><path d="m-4 0 4 1 4-3M0 1v3" fill="none" stroke="#f6e5be" stroke-width=".55"/>',
  grain: '<path d="M0 4V-3m0 5Q-3 1-3-1q2 0 3 3Zm0-2q0-3 3-4 0 3-3 4Zm0-2q-3-1-2-4 2 1 2 4Z" stroke="currentColor" stroke-width=".65"/>',
  wool: '<path d="M-3 3q-3-1-1-3-1-3 2-3 2-3 4 0 3 0 2 3 1 3-2 3Z"/>',
  ore: '<path d="m-4 2 1-4 3-2 4 3-1 4-5 1Z"/><path d="m-3-2 3 2 4-1M0 0l-2 4" stroke="#f5e8ca" stroke-width=".6" fill="none"/>',
}

function definitions(prefix) {
  const tileClips = tiles.map(tile => `<clipPath id="${prefix}-clip-${tile.id}"><polygon points="${outline(tile)}"/></clipPath>`).join('')
  const motifs = Object.entries(terrainMotifs).map(([name, shape]) => `<pattern id="${prefix}-${name}" width="41" height="26" patternUnits="userSpaceOnUse"><g transform="translate(16 12) scale(.68)" opacity=".5" stroke="#514f37" stroke-width="1.1" stroke-linejoin="round">${shape}</g></pattern>`).join('')
  return `<defs>${tileClips}${motifs}
    <pattern id="${prefix}-waves" width="87" height="46" patternUnits="userSpaceOnUse"><g fill="none" stroke="var(--map-wave)" stroke-width=".8" stroke-linecap="round" opacity=".43"><path d="M9 15q2.2.7 4.7-1.2 2.5 2 5.8.5m-8.5 3.2q2 .7 4.6-.2M61 38q3.6 1.3 6.8-.9 2 1.1 4.3.6"/><path d="M36 4h1.8m44 21h2" opacity=".6"/></g></pattern>
    <pattern id="${prefix}-stipple" width="7" height="5" patternUnits="userSpaceOnUse"><circle cx="1" cy="2" r=".43" fill="#3d655a" opacity=".16"/><circle cx="5" cy="4" r=".29" fill="#3d655a" opacity=".14"/></pattern>
    <linearGradient id="${prefix}-token" x2=".25" y2="1"><stop stop-color="#fff9df"/><stop offset=".65" stop-color="#f7eac3"/><stop offset="1" stop-color="#ead7a6"/></linearGradient>
    <radialGradient id="${prefix}-shallows"><stop offset=".35" stop-color="var(--map-water-shallow)"/><stop offset=".85" stop-color="var(--map-water-middle)"/><stop offset="1" stop-color="var(--map-water-deep)"/></radialGradient>
    <g id="${prefix}-boat" stroke="#597264" stroke-linejoin="round" stroke-linecap="round"><path d="M-25 8Q-4 12 24 6l-8 8q-15 4-32 0Z" fill="#ab946a" stroke-width="1.4"/><path d="M-19 11q18 3 36-1m-34 3q15 3 28-1" fill="none" stroke-width=".8"/><path d="M-4 9v-34m0 1 5 6-5-1" fill="#b89066" stroke-width="1.35"/><path d="M-6-21Q-7-4-23 4q9-2 17 1Zm5 2 20 22Q9 0-1 4Z" fill="#f6edcb"/><path d="M-8-14q-2 9-8 14m16-12 11 12" fill="none" stroke-width=".75"/><path d="M-30 18q7 1 12-.6m9 2q16 1 28-2" fill="none" stroke-width="1"/></g>
  </defs>`
}

function compass() {
  return `<svg class="island-map-compass" viewBox="0 0 58 76" aria-hidden="true" fill="none"><g stroke="currentColor" stroke-width=".85"><circle cx="29" cy="43" r="16"/><circle cx="29" cy="43" r="14" stroke-dasharray="1 3"/><path d="m13 27 32 32m-32 0 32-32"/><path d="M29 18 33 39 52 43 33 47 29 68 25 47 6 43 25 39Z" fill="#d8e3ce"/><path d="m29 18 0 25 4-4Zm23 25H29l4 4ZM29 68V43l-4 4ZM6 43h23l-4-4Z" fill="currentColor"/><circle cx="29" cy="43" r="2.1" fill="#e4ebd8"/></g><text x="29" y="12" text-anchor="middle" fill="currentColor" font-family="Georgia, serif" font-size="11">N</text></svg>`
}

function token(tile, prefix, blocked) {
  const n = tile.number
  if (!n) return ''
  const pips = 6 - Math.abs(7 - n)
  const dotColor = n === 6 || n === 8 ? '#a53f2d' : '#4e4935'
  const dots = Array.from({ length: pips }, (_, i) => `<circle cx="${(i - (pips - 1) / 2) * 2.7}" cy="7" r=".94"/>`).join('')
  return `<g class="island-token" transform="translate(${tile.x},${tile.y + 1})" ${blocked ? 'opacity=".72"' : ''}><ellipse cy="1.65" rx="14.35" ry="14.2" fill="#493e29" opacity=".34"/><circle r="14.15" fill="url(#${prefix}-token)" stroke="#615a3e" stroke-width="1.3"/><circle r="11.9" fill="none" stroke="#aa9664" stroke-width=".65"/><g fill="${dotColor}"><text text-anchor="middle" y="3.4" font-size="18" font-weight="700" font-family="Georgia, 'Times New Roman', serif">${n}</text>${dots}</g></g>`
}

function terrainTile(tile, prefix, robber, producing) {
  const land = goods[tile.resource] || goods.desert
  const poly = outline(tile)
  // Keep the hand-drawn horizon upright, with alternating fields of view.
  const width = 104 + 6 * (tile.id % 3), height = width * 92 / 104
  const left = tile.x - width / 2 + (tile.id % 3 - 1) * (width - 104) / 3
  const mirror = tile.id % 2 ? `translate(${2 * tile.x} 0) scale(-1 1)` : ''
  return `<g class="island-tile ${producing ? 'is-producing' : ''}"><g clip-path="url(#${prefix}-clip-${tile.id})"><polygon points="${poly}" fill="${land.color}"/><polygon points="${poly}" fill="url(#${prefix}-${land.terrain})"/><image class="island-terrain-painting" href="${art[land.terrain]}" x="${left}" y="${tile.y - height / 2}" width="${width}" height="${height}" transform="${mirror}" preserveAspectRatio="xMidYMid slice"/></g><polygon class="island-tile-rim" points="${poly}" fill="none" stroke="#514f38" stroke-width="1.55" stroke-linejoin="round"/>${token(tile, prefix, robber)}</g>`
}

function harbour(port) {
  const edge = edges[port.edge]
  const tile = tiles[edge.tiles[0]]
  const [a, b] = port.vertices.map(i => vertices[i])
  const mid = midpoint(a, b)
  let dx = mid.x - tile.x, dy = mid.y - tile.y
  const length = Math.hypot(dx, dy)
  dx /= length
  dy /= length
  const jetty = v => {
    const angle = Math.atan2(dy, dx) * 180 / Math.PI
    return `<g transform="translate(${v.x},${v.y}) rotate(${angle})" stroke="#67583d"><path d="M2-2.4h10v4.8H2Z" fill="#c8ad79" stroke-width=".85"/><path d="M4-3v6m3-6v6m3-6v6" fill="none" stroke-width=".72"/></g>`
  }
  const px = mid.x + dx * 21, py = mid.y + dy * 22
  const ratio = port.resource ? '2:1' : '3:1'
  const icon = port.resource ? `<g transform="translate(-6 -2) scale(.82)" fill="currentColor">${icons[port.resource]}</g>` : ''
  return `<g class="island-port" aria-label="${port.resource || 'General'} harbour ${ratio}"><title>${port.resource || 'General'} harbour · ${ratio}</title>${jetty(a)}${jetty(b)}<g transform="translate(${px},${py})" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="M-16 6q11 2 31-.7l-6 4q-11 2-19-.3Z" fill="#9d8460" stroke="#5a624d" stroke-width=".95"/><path d="M-7-14V6m0-19 5 1-5 2" stroke="#66674f" fill="#a56e48" stroke-width=".85"/><path d="M-10-10q10-2 17 .5l5 13q-12-3-24 .3Z" fill="#f4e9c7" stroke="#726b50" stroke-width=".9"/><g color="#526449">${icon}</g><text x="${port.resource ? 3.3 : .5}" y="-.2" text-anchor="middle" font-size="8.4" font-family="Georgia,serif" font-weight="bold" fill="#4e513e">${ratio}</text><path d="M-14 12q5 1 8 .1m3 1.3q6 .8 15-1" stroke="#789b8e" stroke-width=".85"/></g></g>`
}

function road(edgeId, owner) {
  const edge = edges[edgeId]
  const a = vertices[edge.a], b = vertices[edge.b]
  const pt = (t, offset = 0) => `${a.x + (b.x - a.x) * t},${a.y + (b.y - a.y) * t + offset}`
  const path = `M${pt(.13)}L${pt(.87)}`
  return `<g stroke-linecap="round" class="island-map-piece"><path d="M${pt(.13, 1.7)}L${pt(.87, 1.7)}" stroke="#3d3827" opacity=".52" stroke-width="6.8"/><path d="${path}" stroke="#f3ddae" stroke-width="7" opacity=".8"/><path d="${path}" stroke="#493f30" stroke-width="5.9"/><path d="${path}" stroke="${colors[owner]}" stroke-width="4.65"/><path d="M${pt(.16, -.9)}L${pt(.84, -.9)}" stroke="#ffffff" stroke-opacity=".35" stroke-width="1"/></g>`
}

function building(id, piece) {
  const { x, y } = vertices[id]
  const city = piece.kind === 'city'
  const house = '<path d="M-7-1-3-8l7-2 5 6v9l-8.5 3L-7 4Z"/><path d="m-7-1 6.5 3 4.7-7 4.8.4M-.5 2v6" fill="none"/><path d="m-3-8 7-2 5 6-8.5 2Z" fill="#fff" fill-opacity=".18" stroke="none"/><path d="M-7 0-.5 2v5.5L-7 4Z" fill="#2c261b" fill-opacity=".18" stroke="none"/>'
  return `<g class="island-map-piece" transform="translate(${x},${y - 3}) scale(1.1)" fill="${colors[piece.owner]}" stroke="#483c2b" stroke-linejoin="round" stroke-width="1.05"><ellipse cx="1" cy="6" rx="${city ? 14 : 10}" ry="4.1" fill="#473c29" opacity=".32" stroke="none"/>${city ? `<g transform="translate(-5 -1.5) scale(1.13)">${house}</g><g transform="translate(5 1.5) scale(.88)">${house}</g>` : house}</g>`
}

function robber(tile) {
  if (!tile) return ''
  const x = tile.x + (tile.number ? 20 : 0)
  return `<g class="island-map-piece" transform="translate(${x},${tile.y - 1})" stroke="#36382c" stroke-linejoin="round"><title>Robber</title><ellipse cx="2" cy="10" rx="10.5" ry="3.5" fill="#3e402b" opacity=".3" stroke="none"/><path d="M-5 0q1-5 4-6 5-1 6 5l1 5 2 3q0 4-8 4t-8-4l2-4Z" fill="#55574a"/><ellipse cy="7.5" rx="7.6" ry="2.4" fill="#494b40"/><path d="M-5.6 4q.9-4 2-6" fill="none" stroke="#8b8d75" stroke-width="1.4"/><circle cy="-8.7" r="4.45" fill="#57594c"/><path d="M-2.2-10.3q.4-1 1.6-1.1" fill="none" stroke="#9b9e85" stroke-linecap="round"/></g>`
}

function mapTargets(mode, ids, state) {
  const coords = mode === 'edge' ? edges : mode === 'vertex' ? vertices : tiles
  return ids.filter(id => Number.isInteger(id) && coords[id]).map(id => {
    const loc = coords[id]
    let label, shape
    if (mode === 'vertex') {
      label = `Intersection ${id + 1}, beside ${loc.tiles.map(t => state.board.tiles[t].number || 'desert').join(', ')}`
      shape = `<circle cx="${loc.x}" cy="${loc.y}" r="15" fill="transparent"/><circle class="island-target-halo" cx="${loc.x}" cy="${loc.y}" r="6.5"/><circle cx="${loc.x}" cy="${loc.y}" r="1.9" fill="#fff9de"/>`
    } else if (mode === 'edge') {
      const a = vertices[loc.a], b = vertices[loc.b]
      const path = `M${point(a)}L${point(b)}`
      const segment = `M${a.x * .79 + b.x * .21},${a.y * .79 + b.y * .21}L${a.x * .21 + b.x * .79},${a.y * .21 + b.y * .79}`
      label = `Road location ${id + 1}, beside ${loc.tiles.map(t => state.board.tiles[t].number || 'desert').join(', ')}`
      shape = `<circle cx="${(a.x + b.x) / 2}" cy="${(a.y + b.y) / 2}" r="13" fill="transparent"/><path d="${path}" stroke="transparent" stroke-width="22"/><path d="${segment}" class="island-target-road"/><path d="${segment}" class="island-target-road-line"/>`
    } else {
      const tile = state.board.tiles[id], terrain = goods[tile.resource] || goods.desert
      label = `${terrain.label}${tile.number ? ', number ' + tile.number : ''}${state.robber === id ? ', robber' : ''}`
      shape = `<polygon class="island-tile-hit" points="${outline(loc)}"/>`
    }
    return `<g role="button" tabindex="0" class="island-map-target" data-board-id="${id}" data-board-type="${mode === 'inspect' ? 'tile' : mode}" aria-label="${label}"><title>${label}</title>${shape}</g>`
  }).join('')
}

function viewport(container, svg, mapView) {
  const narrow = container.clientWidth < 530
  const width = (narrow ? 607 : 708) / mapView.zoom, height = 435 / mapView.zoom
  const maxX = Math.max(0, (607 - width) / 2), maxY = Math.max(0, (435 - height) / 2)
  mapView.x = Math.max(-maxX, Math.min(maxX, mapView.x))
  mapView.y = Math.max(-maxY, Math.min(maxY, mapView.y))
  svg.setAttribute('viewBox', `${mapView.x - width / 2} ${mapView.y - height / 2} ${width} ${height}`)
  svg.classList.toggle('is-zoomed', mapView.zoom > 1)
}

function mapEvents(container, svg, mapView, onSelect) {
  let drag = null, dragged = false
  svg.addEventListener('pointerdown', event => {
    dragged = false
    if (mapView.zoom <= 1 || event.button !== 0) return
    drag = { clientX: event.clientX, clientY: event.clientY, x: mapView.x, y: mapView.y }
  })
  svg.addEventListener('pointermove', event => {
    if (!drag) return
    const dx = event.clientX - drag.clientX, dy = event.clientY - drag.clientY
    if (!dragged && Math.hypot(dx, dy) < 5) return
    dragged = true
    svg.setPointerCapture(event.pointerId)
    const scale = svg.getScreenCTM()?.a || 1
    mapView.x = drag.x - dx / scale
    mapView.y = drag.y - dy / scale
    viewport(container, svg, mapView)
  })
  const release = () => { drag = null }
  svg.addEventListener('pointerup', release)
  svg.addEventListener('pointercancel', release)
  svg.addEventListener('pointerleave', () => { if (!dragged) release() })
  const activate = target => {
    const selection = target.closest('[data-board-id]')
    if (selection) onSelect?.(Number(selection.dataset.boardId), selection.dataset.boardType)
  }
  svg.addEventListener('click', event => { if (!dragged) activate(event.target) })
  svg.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate(event.target)
    }
  })
}

/** Render a board or show the legal targets of a placement action. */
export function renderBoard(container, state, { mode = 'inspect', targets = [], onSelect, zoom = 1 } = {}) {
  let view = views.get(container)
  if (!view) {
    view = { prefix: 'island-map-' + (++nextMapId), x: 0, y: 0, zoom: 1 }
    views.set(container, view)
    if (typeof ResizeObserver !== 'undefined') {
      view.observer = new ResizeObserver(() => { if (view.svg) viewport(container, view.svg, view) })
      view.observer.observe(container)
    }
  }
  const focusId = container.contains(document.activeElement) ? document.activeElement.dataset.boardId : null
  const prefix = view.prefix, boardTiles = state.board.tiles
  const dice = state.dice ? state.dice[0] + state.dice[1] : 0
  const ids = mode === 'inspect' ? tiles.map(t => t.id) : targets
  const land = boardTiles.map(t => terrainTile(t, prefix, t.id === state.robber, t.id !== state.robber && dice === t.number)).join('')
  const roads = state.roads.map((owner, id) => owner == null ? '' : road(id, owner)).join('')
  const pieces = state.buildings.map((piece, id) => piece ? building(id, piece) : '').join('')
  view.zoom = Math.max(.72, Math.min(2.5, Number(zoom) || 1))
  container.innerHTML = `<div class="island-map"><svg class="island-map-scene" role="group" aria-label="Brinewick island game board" data-mode="${mode}">${definitions(prefix)}
    <rect x="-1900" y="-700" width="3800" height="1400" fill="var(--map-water-deep)"/><ellipse rx="394" ry="251" fill="url(#${prefix}-shallows)"/><rect x="-1900" y="-700" width="3800" height="1400" fill="url(#${prefix}-waves)"/><rect x="-1900" y="-700" width="3800" height="1400" fill="url(#${prefix}-stipple)"/>
    <g class="island-dusk-marks" fill="#ebd9ae" aria-hidden="true"><path d="M-259-129q-8 1.8-10-6.2-2.8 7 2.4 9.3 4.3 2 7.6-3.1Z"/><path d="m-250-138 .6 2.2 2.1.6-2.1.6-.6 2.1-.6-2.1-2.2-.6 2.2-.6Zm509 52 .6 2.1 2.2.6-2.2.6-.6 2.2-.6-2.2-2.2-.6 2.2-.6Z"/><circle cx="-245" cy="-130" r=".8"/><circle cx="250" cy="-82" r=".8"/></g>
    <g class="island-ocean-detail" fill="none" stroke="var(--map-current)" opacity=".46" stroke-width="1"><path d="M-248-202q20-8 42 0m-32 4q13-4 25-1m419 125q10-6 24-6m-19 10q8-3 17-3M-232 116q-15 8-31 4m8 5q9 1 15-2"/><g stroke="#658376" stroke-linecap="round" stroke-width="1.35"><path d="M-292-41q4-2 8 2 1-3 6-3m-2 9q3-1 6 2 2-2 5-2M251-92q4-2 8 2 2-3 6-3"/></g></g>
    <g class="island-ocean-detail"><use href="#${prefix}-boat" transform="translate(274 119) rotate(-8) scale(.82)"/><use href="#${prefix}-boat" transform="translate(-285 46) rotate(5) scale(-.51 .51)" opacity=".85"/></g>
    <g fill="none" stroke-linejoin="round"><path d="${coast}" stroke="var(--map-coast-outer)" stroke-width="13" opacity=".6"/><path d="${coast}" stroke="var(--map-coast-foam)" stroke-width="10"/><path d="${coast}" stroke="var(--map-coast-rock)" stroke-width="6.8"/><path d="${coast}" stroke="var(--map-coast-sand)" stroke-width="5.4"/></g>
    ${land}${ports.map(harbour).join('')}${roads}${pieces}${robber(boardTiles[state.robber])}<g class="island-targets">${mapTargets(mode, ids, state)}</g>
    </svg>${compass()}</div>`
  const svg = container.querySelector('.island-map-scene')
  view.svg = svg
  viewport(container, svg, view)
  mapEvents(container, svg, view, onSelect)
  if (focusId != null) svg.querySelector(`[data-board-id="${Number(focusId)}"]`)?.focus({ preventScroll: true })
}
