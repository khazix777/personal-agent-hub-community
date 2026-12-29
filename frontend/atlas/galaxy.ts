import type { AtlasEdge, AtlasNode } from './types.ts'

interface Point { x: number, y: number, z: number }
interface Place extends Point { node: AtlasNode }
const spacing = 5.8
const gap = 4.5
const turn = Math.PI * (3 - Math.sqrt(5))

// A small, isolated, acyclic task has a real direction. Use longest-path
// levels on the supplied edges only. Preserve distinct depths within a fan.
// Never imply a linear order for a cycle or for disconnected evidence.
function flow(nodes: AtlasNode[], edges: AtlasEdge[], portrait: boolean): Place[] | undefined {
  if (nodes.length < 2 || nodes.length > 12) return
  const rest = new Set(nodes.map(n => n.id))
  const links = edges.filter(e => e.kind !== 'contains' && rest.has(e.source) && rest.has(e.target))
  if (!links.length) return
  const connected = new Set([links[0].source])
  for (const id of connected) for (const edge of links) {
    if (id === edge.source) connected.add(edge.target)
    if (id === edge.target) connected.add(edge.source)
  }
  if (connected.size !== rest.size) return
  const layers: AtlasNode[][] = []
  while (rest.size) {
    const next = nodes.filter(node => rest.has(node.id) &&
      !links.some(e => e.target === node.id && rest.has(e.source)))
    if (!next.length || next.length > 5 || layers.length >= 6) return
    layers.push(next)
    next.forEach(node => rest.delete(node.id))
  }
  const stride = layers.length < 4 ? 8.2 : 6.6
  return layers.flatMap((layer, i) => layer.map((node, j) => {
    const along = (i - (layers.length - 1) / 2) * stride
    const across = (j - (layer.length - 1) / 2) * 6.3 + 1.55 * Math.cos(i * turn + .4)
    const z = 3.65 * Math.sin((i + j * .84) * turn + 2.85)
    return portrait ? {node, x:across, y:-along, z} : {node, x:along, y:across, z}
  }))
}

// Even samples on a sphere. Each successive layer can orbit in all axes,
// without a simulation settling differently after a redraw or a camera move.
const shell = Array.from({length:96}, (_, i) => {
  const z = (i + .5) / 48 - 1
  const r = Math.sqrt(1 - z*z)
  return {x:r * Math.cos(i * turn), y:r * Math.sin(i * turn), z}
})

interface Occupied extends Place { u:number, v:number }

function clusters(nodes: AtlasNode[], aspect: number) {
  const radius = Math.max(7, Math.sqrt(nodes.length) * 2.68)
  const extentX = radius * Math.sqrt(aspect)
  const extentY = radius / Math.sqrt(aspect)
  const distance = Math.max(16, extentY * 2.65)
  const byId = new Map(nodes.map(node => [node.id, node]))
  const roots = nodes.filter(node => !node.parent || !byId.has(node.parent))
  const placed = new Map<string, Occupied>()
  const fan = new Map<string,number>()
  for (const n of nodes) if (n.parent) fan.set(n.parent, (fan.get(n.parent)??0)+1)
  const square = (v:number) => v*v

  // A directory is an anchor. Files and symbols seek the first free
  // spherical shell around their actual owner. Besides a hard XYZ distance
  // constraint, score clearance on the initial perspective projection. This
  // keeps a nearer object from hiding a more distant sibling at entry.
  function place(node: AtlasNode, origin: Point, anchor: boolean) {
    let best:Occupied|undefined
    let score = Infinity
    const threshold = nodes.length < 24 ? 6 : 2
    const spread = anchor ? 0 : Math.max(1, Math.sqrt((fan.get(node.parent!) ?? 1)/8))
    for (let band=0; !best || (score>threshold && band<3); band++) {
      const step = spacing * (spread + band * .81)
      for (const dir of shell) {
        const x = origin.x + step * dir.x * (spread>1 ? Math.sqrt(aspect) : 1)
        const y = origin.y + step * dir.y / (spread>1 ? Math.sqrt(aspect) : 1)
        const z = origin.z + step * dir.z
        const magnification = distance / Math.max(distance * .35, distance - z)
        const u = x * magnification, v = y * magnification
        const border = Math.max(0, Math.abs(u)/extentX - .94, Math.abs(v)/extentY - .94, Math.abs(z)/radius - .72)
        let cost = .42 * band + 64 * square(border) + .36 * square(Math.abs(dir.z) - .54)
        if (cost >= score) {
          if (!step) break
          continue
        }
        for (const p of placed.values()) {
          if (square(x-p.x)+square(y-p.y)+square(z-p.z) < gap*gap) {
            cost = Infinity
            break
          }
          const du=u-p.u, dv=v-p.v
          if (Math.abs(du)>8 || Math.abs(dv)>6) continue
          const screen = square(du/6.8) + square(dv/5.25)
          if (screen < 1.3) cost += 3 * square(1.3-screen)
          if (screen < .34) cost += 80 * square(.34-screen)
          if (cost >= score) break
        }
        if (cost < score) {
          best = {node,x,y,z,u,v}
          score = cost
        }
        if (!step) break
      }
    }
    placed.set(node.id,best)
  }

  // A small row of directories follows a broad tilted arc. For a large
  // collection distribute anchors over a triaxial ellipsoid instead.
  roots.forEach((node, i) => {
    const t = roots.length > 1 ? 2*i/(roots.length-1)-1 : 0
    const phi = i * turn
    const r = Math.sqrt(1 - t*t*.87)
    const point = roots.length <= 4
      ? {x:extentX*t*.72, y:extentY*Math.sin(phi+.8)*.34, z:radius*Math.sin(phi-1.2)*.44}
      : {x:extentX*t*.88, y:extentY*r*Math.cos(phi)*.86, z:radius*r*Math.sin(phi)*.64}
    place(node,roots.length === 1 ? {x:0,y:0,z:0} : point,true)
  })
  // Parents always precede children, even for imports in arbitrary order.
  function add(node: AtlasNode) {
    if (placed.has(node.id)) return
    const parent = byId.get(node.parent!)!
    add(parent)
    place(node,placed.get(parent.id)!,false)
  }
  for(const node of nodes) add(node)
  return placed
}

export function galaxy(nodes: AtlasNode[], edges: AtlasEdge[], allNodes: AtlasNode[],
                       path: Set<string>, width:number, height:number): {places:Place[],spacing:number} {
  if (!nodes.length) return {places:[],spacing}
  // Small resizes (e.g. opening a help panel) should not reshuffle orbits.
  const ratio = width / Math.max(1,height)
  const aspect = ratio < .95 ? .78 : ratio < 1.25 ? 1.1 : ratio < 1.65 ? 1.48 : 1.9
  const isolated = nodes.every(node => path.has(node.id))
  const compact = isolated && flow(nodes,edges,aspect<1)
  if (compact) return {places:compact,spacing}
  // Keep hidden and folded siblings' slots in small overviews. On a large
  // report only the bounded viewport participates, never the other 1,710.
  const visible = new Set(nodes.map(node=>node.id))
  const members = allNodes.length <= 90 && !isolated ? allNodes : allNodes.filter(n=>visible.has(n.id))
  const positions = clusters(members,aspect)
  const places = nodes.map(node => {
    const {x,y,z} = positions.get(node.id)!
    return {node,x,y,z}
  })
  return {places,spacing}
}
