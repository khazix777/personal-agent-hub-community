// An endpoint identifier is a lookup key, not a secret or a proof of reachability.
// Match the UTF-8 literal exactly, including case. Never resolve or fetch it.
export async function taskKeys(task:string) {
  const requests=task.matchAll(/(?<![\w.])(GET|POST|PUT|PATCH|DELETE)\s+(?:@(a[0-9a-f]{24})|(\/(?:api|v\d{1,3})\/(?:[\w-]+\/)*[\w-]+\/?))(?=$|[\s,，。；？])/gi)
  const keys:string[]=[]
  for (const [,method,key,path] of requests) {
    const prefix=method.toUpperCase()+' '
    if (key) keys.push(prefix+key.toLowerCase())
    else {
      if (path.length>240 || !globalThis.crypto?.subtle) continue
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(prefix+path))
      keys.push(prefix+'a'+[...new Uint8Array(hash,0,12)].map(n=>n.toString(16).padStart(2,'0')).join(''))
    }
    if (keys.length===4) break
  }
  return keys
}

export const steps={tests:'关联测试',risk:'风险点',up:'谁调用它',down:'它依赖谁',expand:'扩大范围',back:'退回上次',reset:'恢复全图'}
export type Step = keyof typeof steps
// Only standalone follow-ups change the view. A source or imported task
// containing the same words cannot dispatch an action.
export function followup(input:string):Step|undefined {
  const text=input.trim().toLowerCase().replace(/[？?。!！]$/,'').replace(/^(只看|再看|看看|仅看|显示|再查|查看|还有哪些|有哪些|show )/,'')
  if (/^(?:相关|关联|回归)?(?:测试|用例|tests?)$/.test(text)) return 'tests'
  if (/^(风险|风险点|风险项|risks?)$/.test(text)) return 'risk'
  if (/^(上游|调用方|谁调用它|谁调用了它|callers?)$/.test(text)) return 'up'
  if (/^(下游|依赖|它依赖谁|callees?)$/.test(text)) return 'down'
  if (/^(扩大范围|扩展影响面|影响范围|expand)$/.test(text)) return 'expand'
  if (/^(上一步|退回上次|返回上次|回退|back)$/.test(text)) return 'back'
  if (/^(恢复全图|还原全图|全图|reset)$/.test(text)) return 'reset'
}
