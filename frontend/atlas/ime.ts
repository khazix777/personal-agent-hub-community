// The sandbox intentionally forbids form submission. Handle a deliberate
// Enter locally and leave IME candidate confirmation to the input method.
export function imeGuard(onEnter: () => void) {
  let composing = false
  return {
    onCompositionstart() { composing = true },
    onCompositionend() { composing = false },
    onBlur() { composing = false },
    onKeydown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || composing || event.isComposing || event.keyCode === 229) return
      event.preventDefault()
      if (!event.repeat) onEnter()
    },
  }
}
