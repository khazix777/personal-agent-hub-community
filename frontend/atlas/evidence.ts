import { rows, type Finding, type Source } from './focus.ts'
import type { AtlasNode } from './types.ts'

function firstInRun(items: Source[], ref: Source) {
  let start = items.indexOf(ref)
  while (start>0 && items[start-1].line===items[start].line-1) start--
  return items[start]
}
function boundary(node:AtlasNode, ref:Source) {
  const line = rows(node,ref.side).find(r=>r.line===ref.line-1)
  return line && !line.changed && line.text.length>=4 ? line.text : undefined
}

// A changed span in a file can include many unrelated functions. Never pair
// two arbitrary “first changes”. Require a single unchanged neighbour shared
// by both runs, or label the two leads independently.
export function comparison(node:AtlasNode, finding:Finding, calls:Map<number,string>) {
  const old = finding.edits?.filter(r=>r.side==='before') ?? []
  const next = finding.edits?.filter(r=>r.side==='after') ?? []
  const call = next.find(r=>calls.has(r.line) && /^(?:if\b|await\b|[\w$.]+\s*\()/.test(r.text))
  const after = call ?? next.find(r=>r.line===finding.source?.line && finding.source.side==='after')
    ?? next.find(r=>!/^([{}]|#|\/\/)/.test(r.text)) ?? next[0]
  const shared = after && old.length ? boundary(node,firstInRun(next,after)) : undefined
  const starts = old.filter((r,i)=>!i || old[i-1].line!==r.line-1)
  const pairs = shared ? starts.filter(r=>boundary(node,r)===shared) : []
  const paired = pairs.length===1 && rows(node,'after').filter(r=>!r.changed && r.text===shared).length===1
  const before = paired ? pairs[0] :
    old.find(r=>r.line===finding.source?.line && finding.source.side==='before') ?? old[0]
  const refs = [before,after].filter((r): r is Source=>!!r)
  const target = after && calls.get(after.line)
  const operation = before?.text.match(/^(?:await\s+)?([\w$.]+)\(/)?.[1]
  const part = target ? '改后可能调用 '+target+'。' : ''
  const tuple = (text?:string)=>text?.match(/^if\s+\w+\s+in\s+\((["'][\w.-]+["'](?:,\s*["'][\w.-]+["'])*)\):$/)?.[1].match(/[\w.-]+/g)
  const [left,right]=[tuple(before?.text),tuple(after?.text)]
  const additions=left && right && left.every(key=>right.includes(key)) ? right.filter(key=>!left.includes(key)) : []
  const difference = additions.length ? '条件列表增加 '+additions.join('、')+'，核对新增分支的返回条件。' :
    operation ? '改前代码调用 '+operation+'。' : '核对两侧语句和相邻分支。'
  const note = paired ? '同一上下文。'+difference+part :
    before && after ? '两个版本各自命中的改动，未确认逐行对应。'+part :
    before ? '仅旧侧有改动行，核对删除后的替代路径。' :
    (node.before ? '此处有新增行。':'未找到旧侧符号。')+part
  return {refs, note, paired}
}

// Only cite neighbouring emitted AST source lines. A receiver reached
// through attributes has no known runtime type in this model.
export function rejection(node:AtlasNode, hit:Source, calls:Map<number,string>) {
  if (node.parser!=='ast' || hit.side!=='after' || !/^raise\s+/.test(hit.text)) return
  const condition=rows(node,'after').find(r=>r.line===hit.line-1 && /^if\s+.+:$/.test(r.text))
  if (!condition) return
  const unbound=!calls.has(condition.line) && /\w+\.\w+\.\w+\(/.test(condition.text)
  return {refs:[condition,hit],note:'静态推断 · 上一行条件成立时抛出异常。'+
    (unbound?'链式调用未绑定到路径内的具体实现。':'')+'请逐一核对各条件。'}
}

// Only describe a continuous, simple JS block with an observed early return.
// No branch probability, ordering across functions or actual run is inferred.
export function guard(node:AtlasNode, calls:Map<number,string>) {
  if (node.kind!=='function' || node.parser!=='heuristic') return
  const code=rows(node,'after')
  for (const [i,row] of code.entries()) {
    const condition=row.text.match(/^if\s*\(\s*([\w$]+)\([^(){}]*\)\s*\)\s*\{$/)
    if (!condition || calls.get(row.line)!==condition[1]) continue
    const back=code[i+1]?.text.startsWith('console.log(')?i+2:i+1
    const ret=code[back], end=code[back+1]
    if (end?.text!=='}' || end.line!==row.line+(back+1-i) || !/^return;?$/.test(ret.text)) continue
    const later=code.slice(back+2).find(r=>calls.has(r.line) && /^[\w$]+\(/.test(r.text))
    if (!later) continue
    const name=later.text.split('(')[0]
    if (name!==calls.get(later.line)) continue
    return {title:node.name+' · 提前返回', refs:[row,ret,later],
      note:'静态推断 · '+condition[1]+' 条件成立时提前返回，跳过后面的 '+name+'。条件不成立时，仍需核对中间的失败分支。'}
  }
}

// Only reason about simple, explicit numeric constraints. A positive result
// applies to a declaration and a target major, never to runtime compatibility.
export function verdict(ref:Source, target?: number) {
  if (!target) return
  if (ref.text.includes(' ; ')) return
  const pin = ref.text.match(/^(?:(?:node-version|node|volta\.node) = v?|FROM = node:)(\d+)(?:\.(?:\d+|x)){0,2}(?:-[a-z-]+)?$/)
  if (pin) return Number(pin[1])===target
    ? '无需变更主版本 · 当前固定值已是 '+target
    : '需变更 · 固定主版本 '+pin[1]+' 与目标 '+target+' 不同'
  const declaration = ref.text.match(/(?:^| ; )(?:lock\.[^ ;]+\.)?engines\.node = ([^;]+)/)?.[1]
  if (!declaration) return
  const terms = declaration.split('||').map(s=>s.trim())
  const allows = terms.some(s=>{
    const min = s.match(/^>=(\d+)(?:\.(\d+))?(?:\.(\d+))?$/)
    return min && (Number(min[1])<target || (Number(min[1])===target && !Number(min[2]) && !Number(min[3])))
  })
  if (allows) return '无需变更该下限 · 声明范围已含 '+target+'.x，运行待验证'
  if (terms.every(s=>/^(?:\^|~)?\d+(?:\.(?:\d+|x)){0,2}$/.test(s) && Number(s.match(/\d+/)?.[0])!==target))
    return '需变更 · 声明未包含目标主版本 '+target
}
