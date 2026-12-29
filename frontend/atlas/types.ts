/** atlas/1. Positions are one-based, inclusive. IDs are opaque. */
export interface Snapshot {
  line: number
  end: number
  code: string
  // Absolute source line numbers touched on this side, inside the snippet.
  changed: number[]
}
export type HttpMethod='GET'|'POST'|'PUT'|'PATCH'|'DELETE'|'UNKNOWN'
export type Signal =
  | { kind:'env', name:string, line:number }
  | { kind:'request'|'test'|'route', method:HttpMethod, binding:'literal'|'variable', key:string, line:number, unresolved?:true }
  | { kind:'unknown', line:number }
export interface Slice {
  version: 'atlas-index/1'
  tracked:number
  indexed:number
  reused:number
  read:number
  matched:number
  limited:boolean
}
export interface AtlasNode {
  signals?: Signal[]
  stable?: string
  id: string
  parent?: string
  kind: 'module' | 'file' | 'class' | 'function'
  name: string
  path: string
  parser: 'ast' | 'heuristic' | 'unparsed' | 'group' | 'manifest'
  before?: Snapshot
  after?: Snapshot
  beforeMore?: Snapshot[]
  afterMore?: Snapshot[]
  score?: number
}
export interface AtlasEdge {
  via?: 'api'
  source: string
  target: string
  kind: 'call' | 'reference' | 'contains'
  confidence: 'certain' | 'inferred'
  line?: number
}
export interface AtlasReport {
  index?: Slice
  version: 'atlas/1'
  nodes: AtlasNode[]
  edges: AtlasEdge[]
  task?: string
  base?: string
  ref: string
  history?: string[]
  stats: { files: number, skipped: number, unresolved: number, truncated: boolean, omitted?: number }
}
export interface SceneProps {
  nodes: AtlasNode[]
  allNodes: AtlasNode[]
  alerts?: Set<string>
  edges: AtlasEdge[]
  selected: string
  path: string[]
  flat: boolean
  universe: boolean
  motion: boolean
  lite: boolean
  guided: boolean
  step: number
  revision: number
}
export interface Viewpoint {
  center:[number,number,number]
  yaw:number
  pitch:number
  distance:number
  shiftX:number
  shiftY:number
  flying:boolean
  mode:'space'|'map'|'2d'
}
export interface SceneControls {
  snapshot(): Viewpoint
  recall(view?: Viewpoint): void
  advance(id: string): void
  focus(id: string): void
  fit(): void
  reset(): void
  zoom(factor: number): void // >1 gets closer
}
