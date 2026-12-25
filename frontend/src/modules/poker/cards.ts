export function face(card: string) {
  return card.replace(/^T(?=[♠♥♣♦]$)/, '10')
}

export function logParts(line: string) {
  return line.split(/(\b[2-9TJQKA][♠♥♣♦])/g).filter(Boolean)
}

export function isCard(text: string) {
  return /^[2-9TJQKA][♠♥♣♦]$/.test(text)
}
