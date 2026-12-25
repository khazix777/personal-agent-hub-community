import { nextTick, onUnmounted, reactive, type Ref } from 'vue'
import type { Hand, TableEvent } from './table'

export type CardPhase = 'waiting' | 'back' | 'turn-front'
type Flight = { kind: 'board' | 'hole' | 'chips', target: string, source: string, delay: number, slot?: string, amount?: number }

export function useTableMotion(arena: Ref<HTMLElement | undefined>) {
  const phases = reactive<Record<string, CardPhase>>({})
  let batch: AbortController | undefined

  function stop() {
    batch?.abort()
    batch = undefined
    for (const key of Object.keys(phases)) delete phases[key]
  }

  async function play(hand: Hand, previous: Hand | null, events: TableEvent[]) {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (preference.matches) return
    const controller = new AbortController()
    batch = controller
    const { signal } = controller
    preference.addEventListener('change', stop, { signal })
    const opening: Flight[] = []
    const flights: Flight[] = []
    const showdown: string[] = []
    const dealt = hand.seats.map(() => 0)
    let delay = 0

    // These masks are set before Vue commits the new snapshot, including all-in
    // runouts where the board and newly public showdown cards arrive together.
    hand.seats.forEach((seat, i) => {
      if (!i || seat.folded || !hand.done) return
      seat.cards.forEach((_, j) => {
        if (previous?.seats[i].cards[j]) return
        const key = `hole-${i}-${j}`
        phases[key] = 'back'
        showdown.push(key)
      })
    })
    for (const event of events) {
      if (event.kind !== 'board' && hand.seats[event.seat].folded) continue
      if (event.kind === 'chips') {
        flights.push({ kind: 'chips', source: '.seat-' + event.seat + ' .wager', target: '.pot', delay, amount: event.amount })
        delay += 120
      } else {
        const slot = event.kind === 'board' ? 'board-' + event.index : `hole-${event.seat}-${dealt[event.seat]++}`
        phases[slot] = 'waiting'
        const sequence = event.kind === 'hole' ? opening : flights
        const start = event.kind === 'hole' ? opening.length * 48 : delay
        sequence.push({ kind: event.kind, source: '.croupier', target: `[data-slot="${slot}"]`, delay: start, slot })
        if (event.kind === 'board') delay += 85
      }
    }

    async function move(el: HTMLElement, frames: Keyframe[], duration: number, wait = 0) {
      signal.throwIfAborted()
      const animation = el.animate(frames, { duration, delay: wait, fill: 'both', easing: 'ease-in-out' })
      const cancel = () => animation.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      try {
        await animation.finished
        signal.throwIfAborted()
      } finally {
        signal.removeEventListener('abort', cancel)
        animation.cancel()
      }
    }

    async function flip(el: HTMLElement, key: string, wait: number) {
      await nextTick()
      await move(el, [{ transform: 'perspective(360px) rotateY(0deg)' },
        { transform: 'perspective(360px) rotateY(90deg)' }], 145, wait)
      phases[key] = 'turn-front'
      await nextTick()
      await move(el, [{ transform: 'perspective(360px) rotateY(-90deg)' },
        { transform: 'perspective(360px) rotateY(0deg)' }], 165)
      delete phases[key]
    }

    async function fly(root: HTMLElement, flight: Flight) {
      const source = root.querySelector<HTMLElement>(flight.source)
      const target = root.querySelector<HTMLElement>(flight.target)
      if (!source || !target) return
      const origin = root.getBoundingClientRect()
      const from = source.getBoundingClientRect()
      const to = target.getBoundingClientRect()
      const dx = from.left + from.width / 2 - to.left - to.width / 2
      const dy = from.top + from.height / 2 - to.top - to.height / 2
      const chip = flight.kind === 'chips'
      const copy = document.createElement('span')
      copy.className = 'table-flight ' + (chip ? 'flying-bet' : 'flying-card')
      copy.dataset.kind = flight.kind
      copy.setAttribute('aria-hidden', 'true')
      copy.style.left = (to.left - origin.left + to.width / 2) + 'px'
      copy.style.top = (to.top - origin.top + to.height / 2) + 'px'
      if (chip) copy.textContent = '+' + flight.amount
      else {
        copy.style.width = to.width + 'px'
        copy.style.height = to.height + 'px'
      }
      root.append(copy)
      const start = `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${chip ? 1 : 0.55})`
      try {
        await move(copy, [{ transform: start, opacity: 0 }, { transform: start, opacity: 1, offset: 0.06 },
          { transform: 'translate(-50%, -50%)', opacity: chip ? 0 : 1 }], chip ? 500 : 300, flight.delay)
      } finally { copy.remove() }
      if (!flight.slot) return
      phases[flight.slot] = 'back'
      if (flight.kind === 'board' || flight.slot.startsWith('hole-0-')) {
        await flip(target, flight.slot, 95)
      }
    }

    try {
      await nextTick()
      if (signal.aborted || !arena.value) return
      const root = arena.value
      await Promise.all(opening.map(flight => fly(root, flight)))
      signal.throwIfAborted()
      await Promise.all(flights.map(flight => fly(root, flight)))
      await Promise.all(showdown.map((key, i) => {
        const target = root.querySelector<HTMLElement>(`[data-slot="${key}"]`)
        if (target) return flip(target, key, 80 + i * 35)
      }))
    } catch (error) {
      if (!signal.aborted) console.warn('牌桌动画已跳过', error)
    } finally {
      if (batch === controller) stop()
    }
  }

  onUnmounted(stop)
  return { phases, play, stop }
}
