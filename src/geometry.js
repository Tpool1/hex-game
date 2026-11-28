// Pointy-top axial coordinates in reading order. A small vertical foreshortening
// leaves room for the harbour markers while keeping intersections easy to pick.
const RADIUS = 59
const Y_SCALE = 0.77
const round = value => Math.round(value * 1000) / 1000

export const tiles = []
export const vertices = []
export const edges = []
const byPosition = new Map()
const byEnds = new Map()

for (let r = -2; r <= 2; r++) {
  const firstQ = Math.max(-2, -r - 2)
  const lastQ = Math.min(2, -r + 2)
  for (let q = firstQ; q <= lastQ; q++) {
    const x = Math.sqrt(3) * RADIUS * (q + r / 2)
    const y = RADIUS * 1.5 * r * Y_SCALE
    const tile = { id: tiles.length, q, r, x: round(x), y: round(y), vertices: [], edges: [], neighbors: [] }
    tiles.push(tile)
    for (let corner = 0; corner < 6; corner++) {
      const angle = (corner * 60 - 90) * Math.PI / 180
      const vx = round(x + RADIUS * Math.cos(angle))
      const vy = round(y + RADIUS * Math.sin(angle) * Y_SCALE)
      const key = `${vx},${vy}`
      if (!byPosition.has(key)) {
        byPosition.set(key, vertices.length)
        vertices.push({ id: vertices.length, x: vx, y: vy, tiles: [], edges: [], neighbors: [] })
      }
      const vertex = vertices[byPosition.get(key)]
      vertex.tiles.push(tile.id)
      tile.vertices.push(vertex.id)
    }
    tile.vertices.forEach((a, i) => {
      const b = tile.vertices[(i + 1) % 6]
      const key = [Math.min(a, b), Math.max(a, b)].join(',')
      if (!byEnds.has(key)) {
        byEnds.set(key, edges.length)
        edges.push({ id: edges.length, a, b, vertices: [a, b], tiles: [] })
        vertices[a].neighbors.push(b)
        vertices[b].neighbors.push(a)
        vertices[a].edges.push(edges.length - 1)
        vertices[b].edges.push(edges.length - 1)
      }
      const edge = edges[byEnds.get(key)]
      edge.tiles.push(tile.id)
      tile.edges.push(edge.id)
    })
  }
}
for (const { tiles: adjacent } of edges) {
  if (adjacent.length === 2) {
    tiles[adjacent[0]].neighbors.push(adjacent[1])
    tiles[adjacent[1]].neighbors.push(adjacent[0])
  }
}

// Sort coastal paths clockwise from north. Their midpoints have distinct
// bearings, so harbour spacing follows the actual 30-edge coastline.
const bearing = edge => {
  const a = vertices[edge.a], b = vertices[edge.b]
  return (Math.atan2(a.x + b.x, -(a.y + b.y)) + 2 * Math.PI) % (2 * Math.PI)
}
const coast = edges.filter(edge => edge.tiles.length === 1).sort((a, b) => bearing(a) - bearing(b))
const portSlots = [27, 0, 4, 7, 10, 14, 17, 20, 24]
const portGoods = [null, 'wool', null, null, 'brick', 'lumber', null, 'grain', 'ore']
export const ports = portSlots.map((slot, id) => {
  const edge = coast[slot]
  return { id, edge: edge.id, vertices: edge.vertices, resource: portGoods[id] }
})

export default { tiles, vertices, edges, ports }
