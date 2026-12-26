// Deterministic synthetic decks. Never imported by the Worker.
export function rng(seed) {
  let x = seed >>> 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 4294967296
  }
}
export function mixer(random) {
  return (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
}
export const round = (x) => Math.round(x * 10000) / 10000
export function add(s, x) {
  s.n++
  s.sum += x
  s.sq += x * x
}
export const empty = () => ({ n: 0, sum: 0, sq: 0 })
export function stats({ n, sum, sq }, z = 1.96) {
  const mean = sum / n
  const se = Math.sqrt(Math.max(0, sq - sum * mean) / Math.max(1, n - 1) / n)
  return { n, mean: round(mean), lo: round(mean - z * se), hi: round(mean + z * se) }
}
// Discrete action-value regression. Weight is a conservative advantage estimate
// in ten-thousandths, after one SE penalty and 40 zero-gain pseudo examples.
export function fit(samples, min) {
  return Object.fromEntries(
    Object.entries(samples)
      .sort()
      .map(([key, s]) => {
        const { n, mean, lo } = stats(s, 1)
        return [key, { n, mean, weight: n < min ? 0 : Math.round((10000 * lo * n) / (n + 40)) }]
      }),
  )
}
export function report(start) {
  const cpu = process.cpuUsage(start.cpu)
  console.error(
    JSON.stringify({
      node: process.version,
      elapsedMs: Date.now() - start.time,
      cpuMs: Math.round((cpu.user + cpu.system) / 1000),
      peakKiB: process.resourceUsage().maxRSS,
    }),
  )
}
