import type { AtlasNode, AtlasEdge, AtlasReport, Snapshot } from './types.ts'
import { constraints, within } from './question.ts'

export type Side = 'before' | 'after'
export const sides: Side[] = ['before','after']
export function sections(node: AtlasNode, side: Side): Snapshot[] {
  const first = node[side]
  return first ? [first,...node[side==='before'?'beforeMore':'afterMore'] ?? []].sort((a,b)=>a.line-b.line) : []
}
export function rows(node: AtlasNode, side: Side) {
  return sections(node,side).flatMap(span=>span.code.split('\n').map((text,i)=>({
    id:node.id, side, line:span.line+i, text:text.trim(), changed:span.changed.includes(span.line+i)
  }))).filter(r=>r.text)
}
export type Source = ReturnType<typeof rows>[number]
export type ArgumentBinding = {edge:AtlasEdge,from:Source,to:Source,argument:string,parameter:string,via?:Source}
// Single-line direct calls between Python functions. Only plain names are
// retained. Skip unpacking, defaults, expressions, wrappers and dynamic calls.
// A cross-file call must also have a visible import to the target file.
export function argumentBindings(graph:AtlasReport):ArgumentBinding[] {
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]))
  const excerpts=new Map<string,Map<number,Source>>()
  const lines = (n:AtlasNode) => {
    if (!excerpts.has(n.id)) excerpts.set(n.id,new Map(rows(n,'after').map(r=>[r.line,r])))
    return excerpts.get(n.id)!
  }
  const aliases=new Map<string,Source>()
  for(const e of graph.edges) {
    if (e.kind!=='reference' || e.confidence!=='certain' || !e.line) continue
    const owner=nodes.get(e.source)!, target=nodes.get(e.target)!
    if (owner.parser!=='ast' || owner.kind!=='file' || target.kind!=='file' || target.parser!=='ast') continue
    const ref=lines(owner).get(e.line)
    const m=ref?.text.match(/^from (\.*)([\w.]+) import ([a-zA-Z_]\w*)(?: as ([a-zA-Z_]\w*))?$/)
    if (!ref || !m || (m[1] && m[1].length>=owner.path.split('/').length)) continue
    const prefix=m[1] ? owner.path.split('/').slice(0,-m[1].length) : []
    const module=[...prefix,m[2]].join('.')
    if (module!==target.path.replace(/(?:\/__init__)?\.pyi?$/,'').replaceAll('/','.')) continue
    aliases.set([owner.id,e.target,m[3],m[4] || m[3]].join(':'),ref)
  }
  const result:ArgumentBinding[]=[]
  for(const edge of graph.edges) {
    if (edge.kind!=='call' || edge.confidence!=='certain' || !edge.line) continue
    const caller=nodes.get(edge.source)!, fn=nodes.get(edge.target)!
    if (caller.parser!=='ast' || fn.parser!=='ast' || fn.kind!=='function') continue
    const from=lines(caller).get(edge.line)
    const to=lines(fn).values().next().value
    if (!from || !to) continue
    const call=from.text.match(/^(?:return\s+|[a-zA-Z_]\w*\s*=\s*)?(?:await\s+)?([a-zA-Z_]\w*)\(([^()]+)\)$/)
    const def=to.text.match(/^(?:async\s+)?def ([a-zA-Z_]\w*)\(([^()]+)\)(?:\s*->\s*[\w.]+)?:$/)
    if (!call || !def || def[1]!==fn.name) continue
    let owner=caller
    while(owner.parent && owner.kind!=='file') owner=nodes.get(owner.parent)!
    const via=aliases.get([owner.id,fn.parent,fn.name,call[1]].join(':'))
    if (!via && (caller.path!==fn.path || call[1]!==fn.name)) continue
    const names=def[2].split(',').map(s=>s.trim().match(/^([a-zA-Z_]\w*)(?:\s*:\s*[\w.]+)?$/)?.[1])
    const args=call[2].split(',').map(s=>s.trim().match(/^(?:([a-zA-Z_]\w*)\s*=\s*)?([a-zA-Z_]\w*)$/))
    if (args.length>12 || args.length!==names.length || names.includes(undefined)) continue
    const assigned=new Set<string>()
    const parts:ArgumentBinding[]=[]
    let named=false
    for(const [i,arg] of args.entries()) {
      if (!arg || (!arg[1] && named) || /^(?:True|False|None)$/.test(arg[2])) break
      const parameter=arg[1] || names[i]!
      if (!names.includes(parameter) || assigned.has(parameter)) break
      assigned.add(parameter)
      named ||= !!arg[1]
      parts.push({edge,from,to,argument:arg[2],parameter,via})
    }
    if (parts.length===args.length) result.push(...parts)
  }
  return result
}
export function changed(node: AtlasNode) {
  return sides.some(side=>sections(node,side).some(s=>s.changed.length))
}
export const intents = { auto:'自动判断', change:'只看改动', impact:'扩展影响面', runtime:'版本迁移' }
export type Intent = keyof typeof intents
export const layers = { change:'直接改动', match:'任务命中', dependency:'直接依赖', impact:'影响候选', unknown:'未解析', other:'其他上下文' }
export type Layer = keyof typeof layers
export interface Finding {
  layer: Layer
  reason: string
  exclusion?: string
  source?: Source
  via?: AtlasEdge
  edits?: Source[]
}
export interface Filters { intent?: Intent, scope?: string, keys?: string[] }
export function isTest(n: AtlasNode) {
  return /(?:^|[/.\-_])(?:tests?|spec|e2e|__tests__)(?:[/.\-_]|$)/i.test(n.path) || /^test[_A-Z]/.test(n.name)
}
const aliases: Record<string,string> = {
  保存:'save',卡片:'card',元数据:'metadata',失败:'fail',超时:'timeout',写入:'write',缓存:'cache',
  读取:'read',异步:'async',登录:'login',查询:'fetch',更新:'update',删除:'delete',历史:'history',记录:'record',
  入口:'entry',版本:'version',环境:'env',启动:'start',依赖:'dependencies deps',前端:'frontend',后端:'backend',
  安装:'install',升级:'upgrade',下载:'download',跳过:'skip',校验:'verify check',构建:'build',锁文件:'lock',
  权限:'permission access',用户:'user',路由:'route router',注册:'register',测试:'test',回归:'test',
  错误:'error',异常:'error exception',请求:'request',响应:'response',返回:'return',导入:'import',导出:'export',
  支付:'pay payment',重试:'retry',订单:'order',上传:'upload',解析:'parse',验证:'validate verify',搜索:'search',
  页面:'page',配置:'config',服务:'service',接口:'api',加载:'load',打开:'open',关闭:'close',网络:'network',
  检查:'check',目录:'directory folder',参数:'argument parameter',调用:'call',断言:'assert expect',
  发送:'send',接收:'receive',刷新:'refresh',重命名:'rename',格式化:'format',转换:'convert',
  路径:'path',序列化:'serialize',处理:'handle',创建:'create',授权:'authorize',拒绝:'deny forbidden'
}
function tokens(task: string) {
  const lower = task.trim().slice(0,1000).toLowerCase()
  const query = new Set(lower.match(/[a-z0-9_$]{2,}|[\p{Script=Han}]{2,}|[\p{Script=Hiragana}\p{Script=Katakana}]{2,}/gu))
  for (const [word,terms] of Object.entries(aliases)) {
    if (lower.includes(word)) {
      query.add(word)
      for (const term of terms.split(' ')) query.add(term)
    }
  }
  return {lower, query:[...query].filter(t=>!['the','and','for','to','is','in','of','how','why','js','ts','py'].includes(t)).slice(0,40)}
}
export const runtimeCheck = /(?:\bprocess\.versions?\.node\b|\bengines\.node\b|\bnode-version\b|\bsetup-node\b|\bnode\s*[:=]\s*["']?v?\d|\bnode\s+--version\b|\bnodeVersion\b)/i
const runtimeQuery = /\bnode(?:\.js)?(?=\b|\d|v\d).{0,36}(?:\d+|升级|迁移|upgrade|migrat)|(?:升级|迁移|upgrade|migrat).{0,36}\bnode(?:\.js)?\b/i
const testQuery = /测试|回归|用例|断言|\b(?:tests?|spec|regression|assertions?)\b/i
const matchToken = (term:string, text:string) => {
  if (!text.includes(term)) return false
  if (/[^a-z0-9]/.test(term)) return true
  let i = -1
  while ((i=text.indexOf(term,i+1))!==-1) {
    if (!/[a-z0-9]/.test(text[i-1]||'') && (!/[a-z0-9]/.test(text[i+term.length]||'') || term.length>=4 && text[i+term.length]==='s')) return true
  }
  return false
}
function words(s:string) { return s.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase() }

// Assign overlapping source lines to the innermost symbol. A file still owns
// its entry point and imports. A function body is not a second hit on its file.
function ownership(graph: AtlasReport) {
  const covered = new Map<string,Set<number>>()
  for (const node of graph.nodes) {
    if (node.kind==='file' || !node.parent) continue
    for (const side of sides) {
      const key = node.parent+side
      if (!covered.has(key)) covered.set(key,new Set())
      const taken = covered.get(key)!
      for (const s of sections(node,side)) for(let line=s.line;line<=s.end;line++) taken.add(line)
    }
  }
  return covered
}

// Qualifiers are literal suffixes of the ownership chain. A file may be
// referred to by its relative path, basename or Python-style dotted name.
// Never build a regular expression from source or user input.
function symbolMentions(task:string, nodes:Map<string,AtlasNode>) {
  const explicit=new Set<string>()
  const symbols=new Set(task.match(/[\w$]+/g))
  const literals=new Set(task.match(/[\w$/.-]+(?:[#:][\w$.]+)?/g))
  const qualified=new Set([...literals].flatMap(s=>{
    const tail=s.match(/[\w$][.#:]([a-z_$][\w$]*)$/)?.[1]
    return tail && !/^(?:pyi?|[cm]?[jt]sx?|json|ya?ml)$/.test(tail) ? [tail] : []
  }))
  let scoped=false
  for (const node of nodes.values()) {
    if (node.kind!=='function' && node.kind!=='class') continue
    const name=node.name.toLowerCase()
    if (!symbols.has(name)) continue
    if (qualified.has(name)) scoped=true
    let owner=node, chain=name
    while (owner.parent) {
      owner=nodes.get(owner.parent)!
      if (owner.kind==='file') {
        const path=owner.path.toLowerCase()
        const base=path.split('/').pop()!
        if ([path,base].some(p=>literals.has(p+'#'+chain) || literals.has(p+':'+chain) ||
           literals.has(p.replace(/\.[^./]+$/,'').replaceAll('/','.')+'.'+chain))) explicit.add(node.id)
        break
      }
      chain=owner.name.toLowerCase()+'.'+chain
      if (literals.has(chain)) explicit.add(node.id)
    }
  }
  return {explicit,literals,scoped}
}

export function rank(report: AtlasReport, task: string, filters: Filters = {}) {
  const {lower,query} = tokens(task)
  const rules=constraints(task)
  const scope = filters.scope?.trim().toLowerCase() ?? ''
  const runtime = filters.intent==='runtime' || ((!filters.intent || filters.intent==='auto') && runtimeQuery.test(lower))
  const intent = runtime ? 'runtime' : filters.intent ?? 'auto'
  const includeTests = testQuery.test(lower) || rules.include.includes('@tests')
  const omitSamples = /(?:不看|不含|排除|忽略|跳过)(?:所有)?(?:示例|样例|例子|演示)|(?:exclude|ignore|skip) (?:examples?|samples?|demos?)/i.test(lower)
  const keys = new Set(filters.keys)
  const api = !!keys.size && intent!=='runtime'
  const signals = new Map<string,string>()
  const sample = /(^|\/)(examples?|demos?|samples?)(\/|$)/i
  const details = new Map<string, Finding>()
  const links = new Map<string,AtlasEdge[]>()
  const byId = new Map(report.nodes.map(n=>[n.id,n]))
  const mentions = symbolMentions(lower,byId)
  const covered = ownership(report)
  const exact = new Set<string>()
  const scored = report.nodes.map(node=>{
    const name = node.name.toLowerCase(), path = node.path.toLowerCase()
    const ignored = omitSamples && sample.test(path)
    const allowed = node.kind!=='module' && (!scope || path.includes(scope)) && !ignored && within(path,rules)
    const symbol = node.kind==='function'||node.kind==='class'
    const plain = symbol && !report.base && intent==='auto' && !api && name.length>=3 &&
      !['test','tests','get','post','set','run','assert','error','return'].includes(name)
    const explicit = allowed && (mentions.scoped || mentions.explicit.size ? mentions.explicit.has(node.id) :
      lower===name || (node.kind==='file' && (mentions.literals.has(path) || mentions.literals.has(name)))
      || (name.length>2 && mentions.literals.has(name) && (plain || /[_$]|[a-z][A-Z]/.test(node.name))))
    if (explicit) exact.add(node.id)
    const material = (['after','before'] as const).flatMap(side=>rows(node,side).filter(r=>!covered.get(node.id+side)?.has(r.line)))
    const touched = material.some(r=>r.changed)
    const found = new Set<string>()
    const symbols = words(node.name)
    let score = 0, best = 0, source: Source | undefined
    for (const term of query) {
      if (name===term || matchToken(term,symbols)) {
        score += name===term ? 13 : 4
        found.add(term)
      } else if (node.kind==='file' && matchToken(term,path)) {
        found.add(term)
        score += 1
      }
    }
    let version = false
    for (const row of material) {
      if (/^(?:#|\/\/|\*)/.test(row.text)) continue
      let value = 0
      const text = words(row.text.replaceAll('[route]',''))
      const constraint = runtime && runtimeCheck.test(row.text)
      if (constraint) { version = true; value+=24 }
      for (const term of query) {
        if (!matchToken(term,text)) continue
        if (!found.has(term)) { found.add(term); score+=2 }
        value += /\d/.test(term) || (term.length>4 && task.includes(term.toUpperCase())) ? 12 : term.length>5 ? 4 : 2
      }
      if (row.changed && value) value+=3
      if (row.side==='after' && value) value++
      if (value && /^(?:import |from |const .* = require|def |function )/.test(row.text)) value*=.5
      if (value>best) { source=row; best=value }
    }
    const signal=node.signals?.find(s=>s.kind==='env' ? query.includes(s.name.toLowerCase()) && !api
      : s.kind!=='unknown' && keys.has(s.method+' '+s.key))
    const strong = signal && signal.kind!=='unknown'
    if (strong) {
      const literal = signal.kind==='env' ? '环境变量名 '+signal.name :
        signal.method+' '+({request:'请求',test:'测试请求',route:'路由'})[signal.kind] +
          (signal.binding==='literal'?' · 字面量':' · 变量候选')
      signals.set(node.id,literal)
      source=material.find(r=>r.side==='after' && r.line===signal.line) ?? source
      if (allowed) exact.add(node.id)
    }
    const test = isTest(node)
    const evidence = found.size || explicit || version
    const projected = node.parser==='manifest'
    // Common structural words in test scaffolding are weak clues. A request
    // containing a specific identifier still needs some non-generic match.
    const generic = ['test','tests','spec','code','status','error','return','assert','expect']
    const scaffolding=test && query.some(t=>!generic.includes(t)) && [...found].every(t=>generic.includes(t))
    // A module import or a declaration alone is context, not an independent
    // change to the task. Top-level executable edits still need a file node.
    const declarative = node.kind==='file' && covered.has(node.id+'after') && !material.some(r=>
      r.changed && !/^(?:#|\/\/|\*|import |from |(?:const|let|var) |module\.exports|export |[a-z_.]+\s*=|@)/i.test(r.text)
      && /^(?:if |try|await |throw |[a-z_$][\w$.]*\s*\()/i.test(r.text))
    if (touched && (evidence || !lower)) score+=10
    if (!source) source = material.find(r=>r.changed) ?? material[0]
    if (intent==='runtime') {
      if (version || projected) score+=18
      else score=0
    }
    if (test && (!includeTests || scaffolding) && !explicit && intent==='auto') score=0
    if (intent==='auto' && !explicit && declarative) score=0
    if (explicit) score+=50
    if (strong) score+=80
    if (intent==='auto' && mentions.scoped && !explicit && !strong) score=0
    if (api && intent!=='impact' && !strong) score=0
    if (!allowed || (intent==='change' && !touched)) score=0
    const reason = [signals.get(node.id),explicit?'精确名称':'', version?'运行时版本检查':'', projected?'配置摘录':'',
      found.size?'命中 '+[...found].slice(0,4).join('、'):'', touched?'片段有改动':''].filter(Boolean).join(' · ')
    const exclusion = node.kind==='module'?'目录仅作层级上下文':ignored?'按任务排除示例目录':!allowed?'不在路径筛选范围':
      mentions.scoped && !mentions.explicit.size && intent==='auto'?'限定名与符号所属范围不符':
      intent==='change' && !touched?'无独立改动行':test && (!includeTests || scaffolding) && !explicit && intent==='auto'?'缺少具体测试关联':
      intent==='auto' && !explicit && declarative?'文件上下文已归入内部符号':
      intent==='runtime' && !score?'未找到直接版本约束或配置':undefined
    details.set(node.id,{source, edits:material.filter(r=>r.changed), layer:node.parser==='unparsed'?'unknown':touched?'change':evidence||strong?'match':'other', reason, exclusion:strong && score?undefined:exclusion})
    return { node, score, touched, explicit:explicit||strong, found:found.size, test, allowed, version, projected }
  })
  for (const e of report.edges) {
    if (e.kind==='contains' || e.source===e.target) continue
    for (const id of [e.source,e.target]) {
      if (!links.has(id)) links.set(id,[])
      links.get(id)!.push(e)
    }
  }
  scored.sort((a,b)=>b.score-a.score)
  const lookup = new Map(scored.map(s=>[s.node.id,s]))
  const cap = intent==='impact' ? 36 : 12
  const path: string[] = []
  const add = (id:string) => {
    if (path.length<cap && !path.includes(id)) path.push(id)
  }
  const hasChange = scored.some(x=>x.touched && x.score)
  for (const item of scored) {
    if (!item.score) continue
    if (signals.size && !api && intent==='auto' && !item.explicit && exact.size) continue
    if (item.explicit || !path.length || intent==='change' || intent==='runtime'
      || (!exact.size && (hasChange ? item.touched && (item.found>=2 || !lower) : item.found>=2))
      || (intent==='impact' && item.found>=2)) add(item.node.id)
  }
  // A direct edge is evidence. A matching fragment elsewhere is a separate
  // lead and must never acquire an invented path between disconnected roots.
  const seeds = path.slice()
  const adjacent = (id:string) => (links.get(id) ?? []).map(edge=>{
    const other = edge.source===id ? edge.target : edge.source
    return {edge, other, item:lookup.get(other)!}
  }).sort((a,b)=>b.item.score-a.item.score)
  if (intent==='runtime') {
    for (const id of seeds) {
      const manifest=byId.get(id)!
      if (manifest.parser!=='manifest') continue
      const scripts=rows(manifest,'after')
      for (const {edge,other,item} of adjacent(id)) {
        if (!item.allowed || edge.kind!=='reference' || edge.source!==id || edge.via || path.includes(other) || path.length>=cap) continue
        const line=scripts.find(r=>r.line===edge.line && /(?:^| ; )scripts[.]/.test(r.text))
        if (!line) continue
        const hit=details.get(other)!
        hit.layer='dependency'
        hit.via=edge
        hit.reason=manifest.path+' L'+edge.line+' · 脚本引用候选'
        hit.exclusion=undefined
        add(other)
      }
    }
  }
  if (intent==='auto' || intent==='impact') {
    for (const id of seeds) {
      for (const {edge,other,item} of adjacent(id)) {
        const finding = details.get(other)!
        const linkedTest=includeTests && item.test && (edge.kind==='call'||edge.via==='api') && edge.source===other
        if (!item.allowed || path.includes(other) || path.length>=cap || (finding.exclusion && !linkedTest)) continue
        if (intent==='auto' && item.node.kind==='class' && !item.found) continue
        if (isTest(byId.get(id)!) && !item.found && !exact.has(id) && intent==='auto') continue
        if (api && intent!=='impact' && (!signals.has(id) || edge.source!==id || edge.confidence!=='certain')) continue
        if (intent!=='impact' && (edge.kind!=='call' || (!exact.has(id) && (
          (hasChange && seeds.length>1 && (!item.touched || !item.found)) ||
          (edge.confidence==='inferred' && !item.found))))) continue
        if (linkedTest) finding.exclusion=undefined
        const from = byId.get(edge.source)!, to = byId.get(edge.target)!
        finding.via = edge
        finding.layer = edge.source===id?'dependency':'impact'
        finding.reason = [from.name+' L'+edge.line+' → '+to.name,
          (edge.confidence==='inferred'?'推断':'静态')+(edge.kind==='call'?'调用':'引用'),finding.reason].filter(Boolean).join(' · ')
        add(other)
      }
    }
  }
  // Close one intermediate hop when the task also names an upstream entry
  // point. Don't include unrelated callers of the newly selected helper.
  if (intent==='auto' && exact.size && !api && !signals.size) {
    const parents=path.filter(id=>!exact.has(id) && details.get(id)?.layer==='impact')
    for (const id of parents) {
      for (const {edge,other,item} of adjacent(id)) {
        const finding=details.get(other)!
        if (!item.allowed || finding.exclusion || path.includes(other) || path.length>=cap ||
            edge.target!==id || edge.kind!=='call' || edge.confidence!=='certain' ||
            !query.includes(item.node.name.toLowerCase())) continue
        finding.via=edge
        finding.layer='impact'
        finding.reason=item.node.name+' L'+edge.line+' → '+byId.get(id)!.name+' · 静态调用 · 上游入口'
        add(other)
      }
    }
  }
  // Unchanged build inputs belong to a separate context layer. A basename
  // in code is only a candidate. Never draw an edge for string similarity.
  const context = new Map<string, string>()
  if (intent!=='change') {
    const active = path.map(id=>byId.get(id)!)
    const config = scored.filter(s=>s.projected && s.allowed && !path.includes(s.node.id))
    const refs = active.flatMap(n=>rows(n,'after'))
    for (const {node} of config) {
      const edge = (links.get(node.id)??[]).find(e=>path.includes(e.source)||path.includes(e.target))
      const mention = refs.find(r=>r.text.includes(node.name))
      const reason = edge ? byId.get(edge.source)!.name+' L'+edge.line+' · 静态引用候选'
        : mention ? byId.get(mention.id)!.name+' L'+mention.line+' · 同名配置候选，路径待核对' : ''
      if (reason) {
        context.set(node.id,reason)
        const item = details.get(node.id)!
        item.layer='impact'
        item.reason=reason
        item.exclusion='配置上下文 · 可单独展开'
        if (edge?.source===node.id) item.source=rows(node,'after').find(r=>r.line===edge.line) ?? item.source
      }
    }
  }
  // Describe the relationship behind each result separately from its text
  // match. A nearby line or shared name alone is never a verified edge.
  for (const id of path) {
    const detail = details.get(id)!
    detail.via ??= (links.get(id)??[]).filter(e=>path.includes(e.source) && path.includes(e.target))
      .sort((a,b)=>Number(!!b.via)-Number(!!a.via)||Number(b.confidence==='certain')-Number(a.confidence==='certain'))[0]
  }
  const reasons = new Map<string,string>()
  for (const [id, detail] of details) {
    if (!path.includes(id)) detail.exclusion ??= detail.reason ? '相关度较低或超出显示上限' : '未命中关键词或直接关系'
    if (detail.reason) reasons.set(id,detail.reason)
  }
  const ids = [...path, ...scored.map(s=>s.node.id).filter(id=>!path.includes(id))]
  const upgrade = lower.match(/\bnode(?:\.js)?\s*v?\d{1,3}(?:\.[\dx]+){0,2}\s*(?:升级到|升至|升级至|迁移到|->|→|to)\s*(?:node(?:\.js)?\s*)?v?(\d{1,3})\b(?!\.\d)/)
  return { ids, path, details, reasons, intent, scope, context, signals, api, omitSamples, constraints:rules, target:upgrade ? Number(upgrade[1]) : undefined }
}
export type Ranking = ReturnType<typeof rank>
