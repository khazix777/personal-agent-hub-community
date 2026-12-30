import { roster } from './battle.ts'

export function lineup(stage: number, kind: number, partner: number, squad: boolean) {
  const team = squad ? [kind, partner] : [kind]
  return [...new Set([...team, ...roster(stage, squad)])]
}

// One request per role, even across rapid changes of loadout. Retain at most
// one relay's worth of decoded sheets. Failed requests remain retryable.
export class Atlas<T> {
  private readonly cache = new Map<number, Promise<T>>()
  private readonly decode: (kind: number) => Promise<T>

  constructor(decode: (kind: number) => Promise<T>) { this.decode = decode }

  async prepare(kinds: number[]) {
    const result: T[] = []
    await Promise.all(kinds.map(async kind => {
      let task = this.cache.get(kind)
      if (task) this.cache.delete(kind)
      else task = this.decode(kind)
      this.cache.set(kind,task)
      if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value!)
      try { result[kind] = await task }
      catch (error) {
        if (this.cache.get(kind) === task) this.cache.delete(kind)
        throw error
      }
    }))
    return result
  }
}
