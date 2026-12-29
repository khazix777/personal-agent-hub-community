import type { AtlasEdge, AtlasNode } from './types'

interface Place { node: AtlasNode, x: number, z: number }

/** Lay out small call graphs from their actual fan-in / fan-out. The most
 * connected function is the pivot, not necessarily the selected function. */
function branch(nodes: AtlasNode[], calls: AtlasEdge[], aspect: number): Place[] | undefined {
  const hub = nodes.find(n => nodes.every(m => m === n || calls.some(c =>
    c.source === n.id && c.target === m.id || c.target === n.id && c.source === m.id)))
  if (!hub) return
  const incoming = new Set(calls.filter(c => c.target === hub.id).map(c => c.source))
  const left = nodes.filter(n => n !== hub && incoming.has(n.id))
  const right = nodes.filter(n => n !== hub && !incoming.has(n.id))
  if (!left.length && right.length > 1) left.push(right.shift()!)
  const axial = aspect < .95
  const span = Math.min(8.3, Math.max(5.3, (axial ? 1 / aspect : aspect) * 4.2))
  const spread = (group: AtlasNode[], sign: number) => group.map((node, i) => {
    const d = i - (group.length - 1) * .5
    const z = group.length === 1 ? -sign * 2.4 : d * (group.length === 2 ? 7.4 : 5.2)
    const x = sign * span * (1 - Math.min(.4, z * .025 + d * d * .06))
    return { node, x, z }
  })
  const places = [{ node: hub, x: (left.length - right.length) * .45, z: -.55 },
    ...spread(left, -1), ...spread(right, 1)]
  return axial ? places.map(({ node, x, z }) => ({ node, x: -z, z: x })) : places
}

/** Keep disjoint chains apart in a small, isolated path. Arrange acyclic
 * dependencies by distance from the callers. Cycles, broad fans and long
 * chains use the ordinary compact layout instead of suggesting an order. */
function chains(nodes: AtlasNode[], edges: AtlasEdge[], aspect: number): Place[] | undefined {
  const deps = edges.filter(e => e.kind !== 'contains' && e.source !== e.target)
  if (!deps.length) return
  const groups: AtlasNode[][] = []
  const remaining = new Set(nodes)
  for (const root of remaining) {
    const group = [root]
    remaining.delete(root)
    for (const node of group) {
      for (const next of remaining) {
        if (!deps.some(e => e.source === node.id && e.target === next.id ||
          e.target === node.id && e.source === next.id)) continue
        remaining.delete(next)
        group.push(next)
      }
    }
    groups.push(group)
  }
  const singles = groups.filter(g => g.length === 1).flat()
  const paths = groups.filter(g => g.length > 1).sort((a,b) => b.length - a.length)
  const positions: Place[] = []
  let offset = 0
  const add = (columns: AtlasNode[][]) => {
    const rows = Math.max(...columns.map(c => c.length))
    columns.forEach((column, i) => column.forEach((node, j) => {
      const x = i - (columns.length - 1) / 2
      const z = offset + j + (rows - column.length) / 2
      positions.push({ node, x, z })
    }))
    offset += rows + .34
  }
  for (const component of paths) {
    const rest = new Set(component.map(n => n.id))
    const columns: AtlasNode[][] = []
    while (rest.size) {
      const ready = component.filter(n => rest.has(n.id) &&
        !deps.some(e => e.target === n.id && rest.has(e.source)))
      if (!ready.length || ready.length > 4 || columns.length >= 5) return
      columns.push(ready)
      ready.forEach(n => rest.delete(n.id))
    }
    add(columns)
  }
  if (singles.length > 5) return
  if (singles.length) add(singles.map(node => [node]))
  if (offset > 5.5) return
  const across = Math.max(...positions.map(p => Math.abs(p.x))) * 2
  const stride = Math.min(10, Math.max(5.6, offset * 4.7 * aspect / (across + 1)))
  for (const p of positions) {
    p.z = (p.z - (offset - 1.34) / 2) * 6.1
    p.x *= stride * (1 - p.z * .012)
  }
  return positions
}

/** Rows curve round the working area. Rear layers get wider spacing to
 * compensate for perspective. Sort by ancestry so crossovers remain sparse. */
export function arrange(nodes: AtlasNode[], edges: AtlasEdge[], width: number, height: number, path: Set<string>) {
  const aspect = width / height
  const calls = edges.filter(e => e.kind === 'call')
  const spacing = 5
  if (nodes.length >= 2 && nodes.length <= 6 && calls.length && nodes.every(n => n.kind === 'function')) {
    const places = branch(nodes, calls, aspect)
    if (places) return { places, spacing }
  }
  if (width >= 600 && aspect > 1 && nodes.length <= 12 && nodes.every(n => path.has(n.id))) {
    const places = chains(nodes, edges, aspect)
    if (places) return { places, spacing }
  }

  const groups = nodes.filter(n => n.kind === 'module')
  const files = nodes.filter(n => n.kind === 'file')
  const symbols = nodes.filter(n => n.kind === 'class' || n.kind === 'function')
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  const parentIndex = (n: AtlasNode) => groups.findIndex(g => n.parent === g.id)
  files.sort((a,b) => parentIndex(a) - parentIndex(b) ||
    (parentIndex(a) < (groups.length - 1) / 2 ? order.get(b.id)! - order.get(a.id)! : 0))
  const position = new Map(files.map((n, i) => [n.path, i]))
  symbols.sort((a,b) => (position.get(a.path) ?? 0) - (position.get(b.path) ?? 0))
  // Narrow screens reserve the centre for the task and its full labels.
  const filePath = nodes.length <= 12 && files.length === nodes.length && files.every(n => path.has(n.id))
  const compact = width < 600 && nodes.length <= 24 && (filePath || symbols.some(n => path.has(n.id)))
  const focus = filePath ? files : symbols.filter(n => path.has(n.id))
  const main = new Set(compact ? focus : files.map(f => symbols.find(s => s.parent === f.id)))
  const bands = [groups, files, symbols.filter(n => main.has(n)), symbols.filter(n => !main.has(n))]
  const rows: AtlasNode[][] = []
  for (const band of bands) {
    if (!band.length) continue
    const columns = compact ? (main.has(band[0]) ? 2 : 5) : Math.max(2, Math.ceil(Math.sqrt(nodes.length * aspect * .86)))
    const size = Math.ceil(band.length / Math.ceil(band.length / columns))
    for (let i = 0; i < band.length; i += size) rows.push(band.slice(i, i + size))
  }

  const span = Math.max(1, ...rows.map(row => row.length - 1))
  const radial = rows.length > 1 && nodes.length < 35 && aspect > 1
  const stride = Math.min(7.5, Math.max(4.7, (rows.length * 3.8 + 1) * aspect / (span + 1)))
  const places = rows.flatMap((row, r) => {
    const depth = r / Math.max(rows.length - 1, 1) - .5
    const middle = (row.length - 1) / 2
    const depthIndex = r - (rows.length - 1) / 2
    const stagger = row.length > 1 ? (r % 2 ? .52 : -.52) : 0
    if (compact) {
      const task = main.has(row[0])
      const step = (task ? 9.5 : row[0].kind === 'module' ? 7.1 : 4.45) * (1 - depth * .32)
      const z = depthIndex * 6.6 - (row[0].kind === 'file' ? .85 : 0)
      return row.map((node, i) => ({ node, x: (i - middle) * step + (task ? .3 : stagger), z }))
    }
    const groupSpread = radial && row.length > 1 && row[0].kind === 'module'
    const step = stride * (1 - depth * .31) * (groupSpread ? Math.min(1.55, span / (row.length - 1)) : 1)
    return row.map((node, i) => {
      const dx = i - middle
      const arc = (dx * 2 / Math.max(row.length - 1, 1)) ** 2
      const x = dx * step + stagger
      // Leave a channel for longer call arcs between the two front rows.
      const channel = r === rows.length - 1 && rows.length > 2 ? 1.18 * (1 - arc) : 0
      const z = depthIndex * spacing + (radial ? (arc - .5) * 1.9 + Math.sin(i * 2.2 + r) * .41 + channel : 0)
      return { node, x, z }
    })
  })
  return { places, spacing: stride }
}
