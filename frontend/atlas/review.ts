import type { AtlasNode, AtlasReport } from './types.ts'
import { comparison, guard, rejection } from './evidence.ts'
import { argumentFlow, basis, declaration as verdict, edgeText, inspect, signalText } from './inspection.ts'
import { changed, isTest, layers, rows, runtimeCheck, type Ranking, type Side, type Source } from './focus.ts'

interface Item {
  title: string
  note: string
  refs: Source[]
  state?: string
}
export interface Stage {
  title: string
  description: string
  items: Item[]
}
export function version(graph: AtlasReport, side: Side) {
  if (side==='before') return '改前 · '+(graph.base?.slice(0,8) ?? '未指定')
  return (graph.base ? '改后' : '当前')+' · '+graph.ref.slice(0,8)
}

// Patterns classify a line of supplied text. No assumption about the language
// runtime, branch taken, repository state, or a successful test follows.
const rules: [RegExp,string,string][] = [
  [/\b(?:ETIMEDOUT|TimeoutError|timeout|timeoutMs)\b|超时/i, '超时处理', '分别模拟慢响应与断网，核对等待上限、提示和既有数据是否保留。'],
  [/--prefer-offline|--offline|\bcache\b/i, '缓存或离线策略', '用可用缓存、空缓存和损坏缓存各试一次，观察是否发起下载，失败能否恢复。'],
  [/\b(?:401|403|forbidden|permission|unauthorized|role|capability)\b/i, '访问限制', '用未登录、普通权限和获准身份分别访问，核对状态码及响应中是否含受限数据。'],
  [/\b(?:renameSync|replace|unlink|rmSync|delete)\s*\(/, '替换或删除', '模拟替换中断，检查旧内容是否仍可用，临时资源能否清理。'],
  [/\b(?:process\.versions?\.node|node-version|engines\.node|setup-node|node\s*=)\b/i, '版本约束', '在原版本、目标版本和最低允许版本下分别核对安装、构建与启动结果。'],
  [/\b(?:include_router|register|add_route)\s*\(/, '注册入口', '核对路由能否到达，旧入口和未授权请求是否仍按预期处理。'],
  [/\b(?:except|catch|raise|throw)\b/, '异常路径', '对照成功、预期异常和其他异常，确认没有吞掉真实错误。'],
  [/\b(?:verify|check|validate|if|elif|switch|case)\b/, '条件与校验', '覆盖条件成立和不成立的输入，核对两条分支的返回值与副作用。'],
  [/\b(?:await|async|Promise)\b/, '异步路径', '分别让请求先后、并发和延迟完成，核对结果有没有被旧响应覆盖。'],
  [/\b(?:return|yield)\b/, '返回值', '检查调用者对正常值、空值与失败结果的处理。']
]
export function clue(source: Source) {
  return rules.find(([pattern])=>pattern.test(source.text))
}
function suggest(source: Source) {
  return clue(source)?.[2] ?? '在两个版本中用同一输入对照返回值和副作用，记录差异。'
}
const unique = (xs:Source[])=>xs.filter((x,i)=>xs.findIndex(y=>y.id===x.id&&y.line===x.line&&y.side===x.side)===i)

function upgrade(nodes: AtlasNode[], target?:number) {
  const fields = nodes.flatMap(n=>rows(n,'after'))
  const categories: [string,RegExp,string][] = [
    ['运行时门槛',runtimeCheck,'逐条对照目标版本。符合声明范围也需实测。'],
    ['依赖与锁文件',/^(?:lock\.|(?:dev|optional|peer)?dependencies\.|packageManager\s*=)/i,'核对直接依赖、类型包和原生包。类型版本不等于运行时。'],
    ['安装与构建',/(?:scripts\.(?:install|build|typecheck)|(?:run|RUN) = (?:npm|yarn|pnpm|vite))\b/,'在隔离环境核对可重复安装、构建与类型检查。'],
    ['CI 流水线',/^(?:uses = actions\/setup-node|node-version|matrix\.node|run = )/,'核对流水线矩阵、专用动作和测试任务。'],
    ['容器',/^(?:FROM = node:|RUN = )/,'核对基础镜像版本、构建阶段和实际运行版本。'],
    ['测试入口',/^(?:scripts\.test|(?:run|RUN) = .*(?:test|vitest))\b/,'在两种版本运行同一组用例，保留退出状态及失败日志。']
  ]
  return categories.map(([title,pattern,note])=>{
    const refs = fields.filter(r=>r.text.split(' ; ').some(field=>pattern.test(field)))
    if (pattern===runtimeCheck) {
      for (const r of [...refs]) {
        const next=fields.find(t=>t.id===r.id && t.line===r.line+1 && /(?:major|minor|version)\b/i.test(t.text))
        if (next && !refs.includes(next)) refs.push(next)
      }
      function priority(r:Source) {
        const status=verdict(r,target)
        return status?.startsWith('需变更') ? 3 : /^(?:node-version|node =|FROM =|engines.node|volta.node)/.test(r.text) ? 2 : status ? 0 : 1
      }
      refs.sort((a,b)=>priority(b)-priority(a) || nodes.findIndex(n=>n.id===a.id)-nodes.findIndex(n=>n.id===b.id) || a.line-b.line)
    }
    return {title,refs,state:refs.length?'待验证':'未覆盖',note:refs.length ? note : '所选路径没有可用摘录，请核对扫描范围与未解析项。'}
  })
}

export function buildReview(graph:AtlasReport, ranking:Ranking, visibleIds:string[]) {
  const byId = new Map(graph.nodes.map(n=>[n.id,n]))
  const visible = new Set(visibleIds)
  const nodes = visibleIds.map(id=>byId.get(id)!)
  const risk:Item[] = []
  const flows:Item[]=[]
  const focus:Item[] = [], edits:Item[] = [], impact:Item[] = [], guards:Item[] = []
  const checks = new Map<string, Item>()
  const paths = new Set(nodes.map(n=>n.path))
  const files = new Set(nodes.map(n=>n.path.split('/').pop()!.split('.')[0]).filter(s=>s.length>=3))
  const testNodes = new Set<string>()
  const calls = new Map<string,Map<number,string>>()
  for (const edge of graph.edges) {
    if (edge.kind==='call' && visible.has(edge.target) && visible.has(edge.source)) {
      if (!calls.has(edge.source)) calls.set(edge.source,new Map())
      calls.get(edge.source)!.set(edge.line!,byId.get(edge.target)!.name)
    }
  }
  let missing = 0
  for (const node of nodes) {
    const finding = ranking.details.get(node.id)!
    const hit = finding.source
    for(const alert of inspect(node,ranking.target)) {
      risk.push({title:alert.title,note:alert.note,refs:alert.refs,state:alert.conflict?'声明冲突':'待核对'})
    }
    if (hit) {
      const cause=rejection(node,hit,calls.get(node.id) ?? new Map())
      focus.push({title:node.name+' · '+layers[finding.layer],
        note:cause ? cause.note : [basis(node,ranking), finding.reason].filter((v,i,a)=>v && (i===1 || !a[1].includes(v))).join(' · '), refs:cause?.refs ?? [hit]})
    }
    for (const signal of node.signals??[]) {
      const ref=rows(node,'after').find(r=>r.line===signal.line)
      if (ref && (signal.kind==='request'||signal.kind==='test') && signal.unresolved) {
        impact.push({title:node.name+' · '+signalText(signal),note:'未绑定唯一服务路由。检查切片范围、请求方法和路径是否仍一致。',refs:[ref]})
      }
      if (ref && (signal.kind==='env'||signal.kind==='unknown')) impact.push({title:node.name+' · '+signalText(signal),note:
        signal.kind==='env'?'仅见变量名称引用。请在授权环境核对缺省与覆盖行为。':'动态输入或绑定不明确，未据此连线。',refs:[ref]})
    }
    if (changed(node)) {
      const targets=calls.get(node.id) ?? new Map()
      const block=guard(node,targets)
      if (block) guards.push(block)
      const {refs,note}=comparison(node,finding,targets)
      if (refs.length && !block) {
        const item = {title:node.name,note,refs}
        edits.push(item)
      }
    }
    if (isTest(node)) testNodes.add(node.id)
    if (!isTest(node) && hit) {
      const match = clue(hit) ? hit : rows(node,'after').find(r=>clue(r) && r.changed) ?? hit
      const title = clue(match)?.[1] ?? '改动回归'
      if (!checks.has(title)) checks.set(title,{title, note:suggest(match),refs:[match]})
    }
  }
  const edges = graph.edges.filter(e=>e.kind!=='contains' && (visible.has(e.source)||visible.has(e.target)))
  // Show actual edges in the selection first. Each citation belongs to
  // the source of an edge, even when inspecting its callee.
  const internal = (e: typeof edges[number])=>visible.has(e.source)&&visible.has(e.target)
  edges.sort((a,b)=>Number(internal(b))-Number(internal(a)))
  const references = new Map<string, Map<number,Source>>()
  for (const edge of edges) {
    const caller = byId.get(edge.source)!, target = byId.get(edge.target)!
    if (isTest(caller)) testNodes.add(caller.id)
    if (!references.has(caller.id)) references.set(caller.id,new Map(rows(caller,'after').map(r=>[r.line,r])))
    const ref = references.get(caller.id)!.get(edge.line!)
    if (!ref) { missing++; continue }
    const note = (internal(edge)?'路径内':'路径外 · 影响候选')+' · '+edgeText(edge)
    const flow=argumentFlow(caller,target,edge,ref)
    if (flow) {
      flows.push(flow)
      continue
    }
    const refs=[ref]
    if(edge.via==='api') {
      const signal=caller.signals?.find(s=>(s.kind==='request'||s.kind==='test') && s.line===edge.line)
      const route=target.signals?.find(s=>s.kind==='route' && signal && 'key' in signal && s.key===signal.key)
      const endpoint=route && rows(target,'after').find(r=>r.line===route.line)
      if (endpoint) refs.push(endpoint)
    }
    impact.push({title:caller.name+' → '+target.name,note,refs})
  }
  const tests:Item[] = []
  for (const n of graph.nodes) {
    if (!isTest(n) || n.kind==='module' || !n.after) continue
    const stem = n.path.split('/').pop()!.replace(/^test[_-]/,'').split('.')[0].replace(/[_-]test$/,'')
    if (ranking.api && !testNodes.has(n.id)) continue
    if (!testNodes.has(n.id) && !paths.has(n.path) && (!files.has(stem) || tests.some(t=>byId.get(t.refs[0].id)?.path===n.path))) continue
    const evidence = rows(n,'after')
    const item = evidence.find(r=>r.changed && /assert|expect\(|\btest\(/.test(r.text)) ?? evidence.find(r=>/\bassert|expect\(|\btest\(/.test(r.text))
    if (item && !tests.some(t=>byId.get(t.refs[0].id)?.path===n.path && t.refs[0].line===item.line)) {
      tests.push({title:'已有测试 · 未执行', note:testNodes.has(n.id)?'任务或引用关联，需核对断言覆盖。':'仅文件名关联，待核对适用性。',refs:[item]})
    }
  }
  const migration = ranking.intent==='runtime'
  const plan = migration?upgrade(nodes,ranking.target):[]
  const declared = (plan[0]?.refs ?? []).filter(r=>byId.get(r.id)?.parser==='manifest').map(r=>verdict(r,ranking.target))
  const change = declared.filter(s=>s?.startsWith('需变更')).length
  const keep = declared.filter(s=>s?.startsWith('无需变更')).length
  const pending=risk.filter(item=>item.state==='待核对').length
  const summary = migration && ranking.target ? '目标 Node '+ranking.target+'.x · 需变更 '+change+' 处，'+
    '无需变更 '+keep+' 处。仅统计可判定的声明。'+(pending?'另有 '+pending+' 处代码风险待查。':'') : ''
  const context = [...ranking.context.keys()].flatMap(id=>{
    const item=ranking.details.get(id)!
    if (!item.source || visible.has(id)) return []
    return [{title:byId.get(id)!.path+' · 配置上下文',note:item.reason,refs:[item.source]}]
  })
  const slice = graph.index?'已导入 '+graph.stats.files+' / '+graph.index.indexed+' 个可检索文件，切片外未分析。':''
  const missed = slice+graph.stats.unresolved+' 处未解析，'+graph.stats.skipped+' 个文件跳过，'+(graph.stats.omitted??0)+' 个补充片段省略。'
  // Keep evidence pairs in retrieval order and put comparable hunks first.
  edits.sort((a,b)=>Number(b.refs.length>1)-Number(a.refs.length>1) || visibleIds.indexOf(a.refs[0].id)-visibleIds.indexOf(b.refs[0].id))
  const separate = edits.findIndex(item=>item.refs.length===1)
  edits.splice(separate===-1 ? edits.length : separate,0,...guards)
  const stages:Stage[] = [
    { title:'定位依据',description:'按任务与静态线索入选。独立命中之间可能没有调用关系。',items:focus },
    { title:migration?'版本检查':'改修对照',description:migration?summary+'兼容性待实测。':graph.base?'扫描文件标记的变化，核对两侧具体语句。':'未提供基线，仅有当前片段。', items:migration?[...plan,...edits]:edits },
    { title:'影响范围',description:'箭头从调用或引用处出发。路径外的节点可打开核对。'+(missing?'另有 '+missing+' 处没有对应行摘录。':''),items:[...flows,...context,...impact.filter(item=>!flows.some(f=>f.refs[0].id===item.refs[0].id && f.refs[0].line===item.refs[0].line && item.title.includes('环境引用')))] },
    { title:'回归与审查',description:'未运行项目。用例、建议与手动记录均需核验。'+missed,items:[...risk,...checks.values(),...tests] }
  ]
  const list = [
    '静态审查 · 未执行 · '+(graph.base?graph.base.slice(0,10)+' → ':'')+graph.ref.slice(0,10),
    ...(migration ? [summary,'通过标准 · 在旧版和目标版用相同锁文件完成安装、构建、测试及启动，对照结果并留存记录。'] : []),
    '当前任务路径 '+nodes.length+' / '+graph.nodes.length+' 个节点，另有 '+(graph.nodes.length-nodes.length)+' 个未纳入当前路径。'+missed,
    ...(graph.stats.truncated?['已触发扫描上限，请缩小范围重扫。']:[]),
    ...stages.flatMap(s=>['',s.title,...s.items.slice(0,30).map(item=>{
      const locations = unique(item.refs).slice(0,12).map(r=>version(graph,r.side)+' '+byId.get(r.id)!.path+' L'+r.line+(migration && byId.get(r.id)?.parser==='manifest' && verdict(r,ranking.target)?' '+verdict(r,ranking.target):''))
      return '□ '+(item.state?item.state+' · ':'')+item.title+' · '+item.note+(locations.length?'（'+locations.join('，')+'）':'')+(item.refs.length>12?'，其余 '+(item.refs.length-12)+' 处请在页面核对':'')
    }),...(s.items.length>30?['其余 '+(s.items.length-30)+' 项请在页面查阅。']:[])])
  ].join('\n')
  return {stages, list, tests:tests.length, risk}
}
