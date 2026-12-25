export interface Seat {
  name: string
  stack: number
  paid: number
  street: number
  dealt: boolean
  folded: boolean
  cards: string[]
}
export interface Wallet { available:number; reserved:number; stack:number; total:number }
export interface Room { key:string; title:string; capacity:number; players:number; vacant:number; member:"away"|"waiting"|"active"|"leaving"; wallet:Wallet; number:number; street:string; incoming:number|null }
export interface Hand {
  gift?: { winner: number; rate: number; total: number; payments: { seat: number; amount: number }[] }
  practiceWinner?: number
  events?: TableEvent[]
  arrivals?: string[]
  number: number
  street: string
  actor: number | null
  board: string[]
  seats: Seat[]
  pot: number
  price: number
  button: number
  small: number
  big: number
  done: boolean
  ended: boolean
  actions: { check?: boolean, fold?: boolean, call?: number, raise?: { min: number, max: number } }
  pots: { kind: string, amount: number, awards: Record<number, number>, reason?: string }[]
  log: string[]
}
export interface Table { version: number, hand: Hand | null, turns?: Hand[], room?: Room }

export type TableEvent =
  | { kind: 'hole', seat: number }
  | { kind: 'board', index: number }
  | { kind: 'chips', seat: number, amount: number, total: number, street: number, action: string }
