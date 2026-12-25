// Only load the official widget after the server explicitly requires it for public signup.
type Widget = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  remove: (id: string) => void
}
declare global {
  interface Window {
    turnstile?: Widget
  }
}
let loaded: Promise<void> | undefined
export function widgetLoaded() {
  return !!loaded
}
export async function challenge(sitekey: string) {
  loaded ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.onload = () => resolve()
    script.onerror = () => reject(Error())
    const timer = setTimeout(() => reject(Error()), 10000)
    script.addEventListener('load', () => clearTimeout(timer))
    document.head.appendChild(script)
  })
  await loaded
  const element = document.getElementById('signup-protection')
  const widget = window.turnstile
  if (!widget || !element) throw Error()
  let id: string | undefined,
    timer = 0
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(Error())
      timer = window.setTimeout(fail, 90000)
      id = widget.render(element, {
        sitekey,
        action: 'signup',
        appearance: 'interaction-only',
        size: 'compact',
        callback: resolve,
        'error-callback': fail,
        'expired-callback': fail,
        'timeout-callback': fail,
      })
    })
  } finally {
    clearTimeout(timer)
    if (id) widget.remove(id)
  }
}
