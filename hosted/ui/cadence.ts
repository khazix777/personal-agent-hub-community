// Delay is local scheduling only. The server owns deadlines and accepts a single CAS winner.
type Snapshot = {
  due: number | null
  host: boolean
  me: number
  hand: { actor: number | null } | null
  seats: { ai: number; state: string; folded: boolean; dealt: boolean; stack: number }[]
}

export function nextPoll(t: Snapshot, now: number, repeats: number, backup: boolean) {
  if (!t.due || t.hand?.actor == null) {
    if (t.host && !t.seats.some((s) => s.state === 'pending')) return 18000
    return repeats < 2 ? 3500 : 6500
  }
  const { seats, me, host } = t
  const i = t.hand.actor
  const automated = seats[i].ai || seats[i].state === 'left'
  const remaining = t.due - now
  if (backup && remaining <= 0) return 130 + me * 65
  if (automated && host) return Math.max(120, remaining + 30)
  const live = (j: number) => seats[j].dealt && !seats[j].folded && seats[j].stack > 0
  // The next funded, live seat needs fresher updates than a distant or folded seat.
  let next = (i + 1) % seats.length
  while (next !== i && !live(next)) next = (next + 1) % seats.length
  if (automated) {
    return Math.max(next === me ? 650 : live(me) ? 2800 : 4500, remaining + 360 + me * 60)
  }
  let interval
  if (i === me) interval = 16000
  else if (next === me) interval = repeats === 0 ? 2300 : repeats < 3 ? 3000 : 3500
  else if (host) interval = repeats === 0 ? 2500 : repeats < 3 ? 4000 : 5000
  else if (live(me)) interval = repeats === 0 ? 4000 : 6500
  else interval = 8500
  return Math.max(120, Math.min(interval, remaining + (host ? 40 : 360 + me * 60)))
}
