export interface Piece {
  id: number
  role: string
  pos: number
  hp: number
  max: number
  done: boolean
  brace: boolean
  mark: boolean
  root: boolean
}

export interface Motion {
  id: number
  path: number[]
  target: number
  value: number
  skill: boolean
}

export interface BoardView {
  chapter: number
  units: Piece[]
  active: number
  cursor: number
  moves: number[]
  range: number[]
  danger: number[]
  path: number[]
  seals: number[]
  aim?: {from:number,to:number,blocked:number}
  options?: number[]
  motion?: Motion
  progress: number
  reduced: boolean
}
