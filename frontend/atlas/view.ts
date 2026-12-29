import type { AtlasEdge, AtlasNode, AtlasReport } from './types.ts'

export const kinds = { module: '模块', file: '文件', class: '类', function: '函数' }
export const parsers = { group: '目录', manifest: '配置摘录', ast: 'Python AST', heuristic: '启发式', unparsed: '未解析' }
export const relations = { contains: '包含', call: '调用', reference: '引用' }

export function indexReport(report: AtlasReport) {
  const byId = new Map(report.nodes.map(n => [n.id, n]))
  const parents = new Set<string>()
  const ancestors = new Map<string, string[]>()
  const links = new Map<string, AtlasEdge[]>()
  for (const n of report.nodes) {
    if (n.parent) parents.add(n.parent)
    const chain: string[] = []
    let current = n
    while (current.parent) {
      chain.unshift(current.parent)
      current = byId.get(current.parent)!
    }
    ancestors.set(n.id, chain)
    links.set(n.id, [])
  }
  for (const edge of report.edges) {
    links.get(edge.source)!.push(edge)
    if (edge.target !== edge.source) links.get(edge.target)!.push(edge)
  }
  // Preserve sibling order while keeping a file adjacent to its symbols.
  const children = new Map<string | undefined, AtlasNode[]>()
  for (const node of report.nodes) {
    if (!children.has(node.parent)) children.set(node.parent, [])
    children.get(node.parent)!.push(node)
  }
  const tree: AtlasNode[] = []
  function walk(id?: string) {
    for (const n of children.get(id) ?? []) { tree.push(n); walk(n.id) }
  }
  walk()
  return { byId, parents, ancestors, links, tree }
}

export type Region = {modules:true}|{root:string}
export function within(index: ReturnType<typeof indexReport>, id:string, region?:Region) {
  if (!region) return true
  return 'modules' in region ? index.byId.get(id)?.kind==='module' :
    id===region.root || !!index.ancestors.get(id)?.includes(region.root)
}

export function viewport(graph: AtlasReport, index: ReturnType<typeof indexReport>, selected: string,
                         path: string[], isolated: boolean, hidden: Set<string>, folded: Set<string>, region?:Region) {
  const task = new Set(path)
  const eligible = graph.nodes.filter(n => within(index,n.id,region) && (!isolated || task.has(n.id)) && !hidden.has(n.id) &&
    !index.ancestors.get(n.id)!.some(id => hidden.has(id) || folded.has(id)))
  const keep = new Set(eligible.map(n => n.id))
  // A symbol selected from the full index always wins a place in the bounded scene.
  if (eligible.length > 90) {
    const pick = new Set<string>()
    function add(id: string) {
      for (const key of [...(index.ancestors.get(id) ?? []), id]) {
        if (keep.has(key) && pick.size < 90) pick.add(key)
      }
    }
    add(selected)
    path.forEach(add)
    for (const edge of index.links.get(selected) ?? []) { add(edge.source); add(edge.target) }
    for (const node of eligible) {
      if (pick.size >= 90) break
      add(node.id)
    }
    keep.clear()
    pick.forEach(key => keep.add(key))
  }
  const edges = graph.edges.filter(e => keep.has(e.source) && keep.has(e.target))
  if (edges.length > 220) {
    const priority = (e: AtlasEdge) => e.source === selected || e.target === selected ? 3
      : task.has(e.source) && task.has(e.target) ? 2 : e.kind === 'contains' ? 0 : 1
    edges.sort((a, b) => priority(b) - priority(a))
  }
  return {
    nodes: eligible.filter(n => keep.has(n.id)), edges: edges.slice(0, 220),
    limited: eligible.length > 90 || edges.length > 220
  }
}
