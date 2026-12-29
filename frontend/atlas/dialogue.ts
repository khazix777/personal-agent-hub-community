import {demo,demoPath} from './demo.ts'
import {argumentBindings,changed,isTest,rank,rows,type Ranking,type Source,type Intent} from './focus.ts'
import {argumentFlow,declaration,edgeText,inspect} from './inspection.ts'
import {comparison,rejection} from './evidence.ts'
import {taskKeys} from './intent.ts'
import {topics,understand,within,type Topic,type Constraints} from './question.ts'
import type {AtlasNode,AtlasReport} from './types.ts'

export const kinds={
  location:'原文',change:'版本差异',binding:'静态绑定',candidate:'关系候选',risk:'风险待查',
  test:'测试未执行',conflict:'约束冲突',counter:'反证',unknown:'缺项'
}
export type Kind=keyof typeof kinds
export interface Fact {
  key:string
  kind:Kind
  title:string
  reason:string
  refs:Source[]
}
export interface Turn {
  text:string
  subject:string
  topic:Topic
  rules:Constraints
  target?:number
  keys:string[]
  scope:string
  intent:Intent
  anchor:string
  ids:string[]
  available:number
  facts:Fact[]
  summary:string
  caveat:string
  next:string
  dropped:number
  origin?:string
}
interface Context {
  previous?:Turn
  selected?:string
  path?:string[]
  scope?:string
  intent?:Intent
  forceNew?:boolean
}
const planning:Record<Topic,string>={
  locate:'先核对定义和调用现场，再按具体标识符缩小范围。',
  overview:'沿跨目录依赖核对入口和边界，确认启动配置及框架注册。',
  impact:'用相同输入比对调用者的返回值、异常与副作用。',
  failure:'按相同输入复现失败并记录第一处异常，再用成功输入做反例。',
  migration:'调研先列清声明、冲突与缺项。迁移验收再用同一锁文件对照两版的安装、构建、测试、启动、CI 和容器，记录实际退出状态。',
  api:'核对两端方法、路径、前缀和代理。补测成功、失败和权限不足时的响应。',
  refactor:'按参数和返回契约逐个核对调用者，另查字符串注册及动态分派。改名前后用同一测试集对照。',
  diff:'复核两个版本相邻条件，分别覆盖变更分支、原有成功路径和回滚。',
  tests:'核对断言是否覆盖目标逻辑，补查失败分支和边界输入。需要真实执行记录才能判断通过与否。',
  security:'分别核对匿名、普通和获准身份能看到的内容及拒绝分支。静态线索不足以定性漏洞。',
  debt:'先核对标记是否仍有效，找出依赖较多的边界，评估拆分前的回归成本。',
  pending:'为每个候选补充实际输入、环境、观察现象和测试记录。手工记录不自动改变验证状态。',
  risk:'优先核对冲突条件和缺失证据，在获准环境复现后再确认影响。',
  up:'逐个核对调用入口、传参和异常处理。',down:'核对输入类型、被调用方的返回约定与失败处理。',
  evidence:'可继续问「这处调用改了什么」或「给我对应测试」。',narrow:'检查边界之外的调用者，避免仅凭局部代码判断无影响。',
  expand:'从一跳邻居逐项确认关系，继续扩大可再看一层。'
}

function references(n:AtlasNode,ranking:Ranking) {
  return ranking.details.get(n.id)?.source ?? rows(n,'after')[0] ?? rows(n,'before')[0]
}
function important(node:AtlasNode,topic:Topic) {
  const checks={
    security:/\b(?:401|403|forbidden|unauthorized|permission|capability|credentials|can|role)\b/i,
    debt:/\b(?:TODO|FIXME|HACK|deprecated|legacy)\b|待重构|技术债/i,
    failure:/\b(?:raise|except|catch|throw|timeout|error|reject|fail|failed|ETIMEDOUT)\b/i
  }
  if (topic!=='security' && topic!=='debt' && topic!=='failure') return
  return rows(node,'after').find(r=>checks[topic].test(r.text))
}

function evidence(g:AtlasReport,nodes:AtlasNode[],ranking:Ranking,topic:Topic,allowed:Set<string>,target?:number) {
  const byId=new Map(nodes.map(n=>[n.id,n]))
  const links=g.edges.filter(e=>e.kind!=='contains' && byId.has(e.source) && byId.has(e.target))
  const items:Omit<Fact,'key'>[]=[]
  function add(kind:Kind,title:string,reason:string,refs:Source[]) {
    if (refs.length) items.push({kind,title,reason,refs})
  }
  const used=new Set<string>()
  for (const node of nodes) {
    const data=rows(node,'after')
    const finding=ranking.details.get(node.id)!
    const before=items.length
    const outgoing=links.filter(e=>e.source===node.id)
    const calls=new Map(outgoing.filter(e=>e.kind==='call').map(e=>[e.line!,byId.get(e.target)!.name]))
    if (changed(node) && g.base) {
      const diff=comparison(node,finding,calls)
      add('change',node.name,diff.note,diff.refs)
    }
    for(const a of inspect(node,target).slice(0,4)) {
      add(a.conflict?'conflict':'risk',node.name+' · '+a.title,a.note,a.refs)
    }
    if(node.parser==='manifest' && target) {
      for(const row of data) {
        const state=declaration(row,target)
        if (state?.startsWith('无需变更')) add('counter',node.name,state+'。仅此声明不构成阻碍。',[row])
      }
    }
    if (isTest(node)) {
      const test=data.find(r=>/\b(?:assert(?:\.\w+|\w*)|expect|should)\s*\(|^\s*assert\s+/.test(r.text)) ??
        data.find(r=>/\b(?:test|it)\s*\(|\bdef test_/.test(r.text))
      if (test) add('test',node.name,'找到测试或断言原文，执行结果未知。',[test])
    }
    const clue=important(node,topic)
    if (clue && !items.slice(before).some(it=>it.refs.some(r=>r.line===clue.line && r.side==='after'))) {
      const guard=rejection(node,clue,calls)
      add('risk',node.name,guard?.note ?? (topic==='debt'?'发现待办或兼容代码标记，核对是否仍有维护成本。':
        topic==='security'?'找到权限相关语句，仍需核实入口及绕过路径。':'异常或失败处理是候选线索，尚无复现记录。'),guard?.refs??[clue])
    }
    if (topic==='debt') {
      const deps=new Map<string,Source>()
      for(const e of g.edges) {
        if(e.source!==node.id || e.kind==='contains' || !allowed.has(e.target)) continue
        const ref=data.find(r=>r.line===e.line)
        if(ref) deps.set(e.target,ref)
      }
      if(deps.size>=3) add('risk',node.name+' · 多处依赖',
        '当前范围内关联至少三个节点，评估改动成本。数量本身不能证明设计缺陷。',[...deps.values()].slice(0,3))
    }
    if (before!==items.length) used.add(node.id)
  }
  const bindings=argumentBindings(g).filter(b=>!b.via||allowed.has(b.via.id))
  for(const e of links.slice(0,160)) {
    const from=byId.get(e.source)!,to=byId.get(e.target)!
    const ref=rows(from,'after').find(r=>r.line===e.line)
    if(!ref) continue
    const binding=bindings.filter(b=>b.edge===e)
    const flow=argumentFlow(from,to,e,ref)
    const route=e.via==='api' && from.signals?.find(s=>(s.kind==='request'||s.kind==='test') && !s.unresolved && s.line===e.line &&
      to.signals?.some(t=>t.kind==='route'&&t.key===s.key && s.method===t.method))
    const endpoint=to.signals?.find(t=>t.kind==='route' && route && 'key' in route && t.key===route.key && t.method===route.method)
    const dest=rows(to,'after').find(r=>endpoint ? r.line===endpoint.line : r.text.includes(to.name)) ?? rows(to,'after')[0]
    if(!dest || (e.via==='api' && (!endpoint || endpoint.line!==dest.line))) continue
    const title=from.name+' → '+to.name
    if (binding.length) {
      const b=binding[0]
      add('binding',title,'实参 → 形参　'+binding.map(v=>v.argument+' → '+v.parameter).join('，')+'。值未知。',
        [ref,b.to,...(b.via?[b.via]:[])])
    } else if(flow) add('binding',flow.title,flow.note,flow.refs)
    else {
      const staticEdge=e.confidence==='certain' && from.parser==='ast' && to.parser==='ast'
      add(staticEdge?'binding':'candidate',title,edgeText(e)+(e.via==='api'?'。未验证代理和真实请求。':'。不代表运行轨迹。'),[ref,dest])
    }
    used.add(from.id);used.add(to.id)
  }
  for(const n of nodes) {
    const source=references(n,ranking)
    if (source && !used.has(n.id)) {
      const why=ranking.details.get(n.id)?.reason
      add(n.parser==='unparsed'?'unknown':'location',n.name,why || '仅能核对原行，缺少独立的关系证据。',[source])
    }
  }
  const priority:Partial<Record<Topic,Kind[]>>={
    diff:['change'],tests:['test','candidate','binding'],migration:['conflict','risk','counter','change'],
    security:['risk','test'],failure:['risk','change'],debt:['risk'],api:['candidate','binding'],
    impact:['binding','candidate'],up:['binding','candidate'],down:['binding','candidate'],refactor:['binding','candidate']
  }
  const order=priority[topic]??['conflict','risk','binding','change']
  const weight=(e:{kind:Kind})=>order.includes(e.kind)?order.indexOf(e.kind):order.length
  const sorted=items.sort((a,b)=>weight(a)-weight(b))
  return {facts:sorted.slice(0,36).map((f,i)=>({...f,key:'E'+(i+1)})),dropped:Math.max(0,sorted.length-36)+Math.max(0,links.length-160)}
}

export async function answer(g:AtlasReport,text:string,ctx:Context={}):Promise<Turn> {
  text=text.trim().slice(0,500)
  const query=understand(text)
  const previous=!ctx.forceNew && query.follow ? ctx.previous:undefined
  const reference=query.reference ? previous?.facts.find(f=>f.key==='E'+query.reference):undefined
  const rules=previous ? {
    include:query.rules.include.length?query.rules.include:previous.rules.include,
    exclude:[...new Set([...previous.rules.exclude,...query.rules.exclude])].slice(0,40)
  }:query.rules
  const scope=ctx.scope??previous?.scope??''
  const topic=query.topic
  const subject=previous?.subject??text
  const target=query.target??previous?.target
  const keys=previous?.keys??await taskKeys(subject)
  const intent=topic==='migration'?'runtime':ctx.intent??previous?.intent??'auto'
  const effective=topic==='migration' && target ? 'Node 版本迁移 → '+target+' '+subject:subject
  const ranking=rank(g,effective,{keys,intent,scope})
  const byId=new Map(g.nodes.map(n=>[n.id,n]))
  const allowed=(n:AtlasNode)=>n.kind!=='module' && within(n.path,rules) &&
    (!scope || n.path.toLowerCase().includes(scope.toLowerCase()))
  const filter=(ids:string[])=>[...new Set(ids)].filter(id=>byId.has(id) && allowed(byId.get(id)!))
  const focusRef=reference && topic==='up' && ['candidate','binding'].includes(reference.kind)?reference.refs[1]:undefined
  const anchor=focusRef?.id??(reference?reference.refs[0].id:previous?.ids.length?(ctx.selected??previous.anchor):'')
  const base=filter(previous ? (ctx.path?.filter(id=>previous.ids.includes(id))??previous.ids) : ranking.path)
  const candidates=g.nodes.filter(allowed)
  const specific=!!reference || !!previous && /这(?:个|处|条)|它|选中|当前节点|此处|这个函数|this (?:call|node)/i.test(text)
  const seeds=filter(reference?reference.refs.map(r=>r.id):specific && anchor?[anchor]:base)
  const allowedIds=new Set(candidates.map(n=>n.id))
  const edges=g.edges.filter(e=>e.kind!=='contains' && allowedIds.has(e.source) && allowedIds.has(e.target))
  const neighbors=(ids:string[],direction?:'up'|'down')=>{
    const focus=new Set(ids)
    const output:string[]=[]
    for(const edge of edges) {
      if(direction!=='down' && focus.has(edge.target)) output.push(edge.source)
      if(direction!=='up' && focus.has(edge.source)) output.push(edge.target)
    }
    return filter(output)
  }
  const testsFor=(ids:string[])=>filter([...ids,...neighbors(ids)]).filter(id=>isTest(byId.get(id)!))
  const pending=(f:Fact)=>['test','conflict','risk','unknown','candidate'].includes(f.kind) &&
    (!query.reference || f===reference) && f.refs.every(r=>allowedIds.has(r.id))
  let ids=seeds,missing=''
  if(query.reference && !reference) {
    ids=[]
    missing='上一轮没有这条证据。请核对编号。'
  } else if (previous && !previous.ids.length) {
    ids=[]
    missing='上一轮没有命中，无法沿用画布上的旧范围。请回退或重新输入任务。'
  } else if (reference && !seeds.length) {
    ids=[]
    missing='这条证据不在限定范围内。'
  } else if (topic==='overview') {
    const groups=new Map<string,string>()
    for(const n of candidates) if(n.kind==='file' && n.parent && !groups.has(n.parent)) groups.set(n.parent,n.id)
    const cross=edges.filter(e=>byId.get(e.source)?.path!==byId.get(e.target)?.path)
    ids=filter([...Array.from(groups.values()).slice(0,12),...cross.slice(0,24).flatMap(e=>[e.source,e.target]),...groups.values()])
  } else if (topic==='migration') {
    ids=reference?seeds:filter(ranking.path)
  } else if(topic==='diff') {
    const subset=!previous && /^(PR|diff|changes?|代码审查|变更|改了什么|差异|改修对照)$/i.test(text)?candidates.map(n=>n.id):seeds
    ids=subset.filter(id=>changed(byId.get(id)!))
    if(!g.base) missing='缺少比较基线，只能核对当前代码，不能说明改了什么。'
    else if(!ids.length) missing='当前证据没有保留变更行。不能由此推断调用方或其他版本没有变化。'
    if(!ids.length && previous) ids=seeds
  } else if(topic==='tests') {
    ids=testsFor(seeds)
    if (!ids.length && previous && !specific) ids=testsFor(previous.ids)
    if(!ids.length) missing='当前范围没有能直接关联的测试证据。不能判断没有测试。'
  } else if(topic==='risk' || topic==='pending') {
    if(previous && topic==='pending') {
      ids=filter(previous.facts.filter(pending).flatMap(f=>f.refs.map(r=>r.id)))
      if(!ids.length) missing='此范围没有标为待验证的线索。仍不能判断运行结果。'
    }
    else ids=seeds.filter(id=>inspect(byId.get(id)!,target).length)
  } else if(topic==='up' || topic==='down') {
    const start=previous ? filter([anchor]) : seeds
    const adjacent=neighbors(start,topic)
    ids=adjacent.length?filter([...start,...adjacent]):[]
  } else if(topic==='expand'||topic==='refactor'||topic==='impact') {
    ids=filter([...seeds,...neighbors(seeds),...(topic==='expand'?[...ranking.context.keys()]:[])])
  } else if(topic==='debt'||topic==='security'||topic==='failure') {
    const pool=!previous && /^(技术债|安全审查|security|technical debt|bug|故障线索)$/i.test(text)?candidates:seeds.map(id=>byId.get(id)!)
    const fanout=new Map<string,Set<string>>()
    for(const edge of edges) {
      if(!fanout.has(edge.source)) fanout.set(edge.source,new Set())
      fanout.get(edge.source)!.add(edge.target)
    }
    const qualified=pool.filter(n=>important(n,topic) || (topic==='debt' && (fanout.get(n.id)?.size??0)>=3)).map(n=>n.id)
    ids=filter([...qualified,...seeds])
  }
  if(!ids.length && !missing) missing='所选范围缺少对应证据。请用具体文件名、符号或方法重查。'
  const shown=ids.slice(0,36)
  const nodes=shown.map(id=>byId.get(id)!)
  const result=evidence(g,nodes,ranking,topic,allowedIds,target??ranking.target)
  if (topic==='pending') result.facts=(previous?.facts??result.facts).filter(f=>pending(f) && f.refs.every(r=>shown.includes(r.id)))
  if (reference && topic==='evidence') result.facts=reference.refs.every(r=>shown.includes(r.id))?[reference]:[]
  const count=(kind:Kind)=>result.facts.filter(f=>f.kind===kind).length
  const suffix=shown.length+' 个节点 · '+new Set(nodes.map(n=>n.path)).size+' 个文件'
  const note:Partial<Record<Topic,string>>={
    overview:new Set(candidates.map(n=>n.path)).size+' 个文件 · '+new Set(candidates.filter(n=>n.kind==='file').map(n=>n.parent)).size+' 个目录。展示代表文件及跨文件关联。',
    migration:'目标 Node '+(target??ranking.target??'待指定')+' · '+count('conflict')+' 处声明冲突，'+count('risk')+' 处风险待查。'+count('counter')+' 处声明可作为反证。',
    tests:count('test')+' 条测试线索，尚未执行。不能据此推算覆盖率。',
    pending:'仍需核验 '+result.facts.length+' 条线索。配置声明及代码摘录不等同于验证结果。',
    api:count('candidate')+' 条候选关联，'+count('binding')+' 条静态绑定。方法和路径不能单独证明调用成功。',
    diff:'可核对 '+count('change')+' 处变更摘录。没有执行改前或改后代码。',
    refactor:count('binding')+' 条静态关联，'+count('candidate')+' 条候选。先核对实参和返回值。',
    failure:count('risk')+' 处可能相关的条件或失败路径，未确认根因。',
    security:count('risk')+' 处需核对的访问边界或风险线索，未确认漏洞。',
    debt:count('risk')+' 处待办、兼容或依赖线索，优先核实维护影响。'
  }
  const over=g.index? '切片外 '+(g.index.indexed-g.stats.files)+' 个文件。':''
  const caveat=over+g.stats.unresolved+' 处未解析，跳过 '+g.stats.skipped+' 个文件，省略 '+(g.stats.omitted??0)+' 段。'+
    (g.stats.truncated||g.index?.limited?'已触发上限。':'')+
    (ids.length>shown.length?'另有 '+(ids.length-shown.length)+' 个节点未展示。':'')+
    (result.dropped?'证据或关系摘录超限，请缩小范围。':'')
  return {...result,topic,text,subject,keys,rules,scope,intent,target:target??ranking.target,
    origin:reference?reference.key+' · '+reference.title:undefined,
    ids:shown,available:ids.length,anchor:shown.includes(anchor)?anchor:shown[0]??'',
    summary:missing||note[topic]||topics[topic]+' · '+suffix+'。'+(shown.length?nodes.slice(0,3).map(n=>n.name).join('、'):''),
    caveat,next:planning[topic]}
}

export function checklist(g:AtlasReport,t:Turn) {
  const nodes=new Map(g.nodes.map(n=>[n.id,n]))
  return ['静态调研 · 未执行 · '+topics[t.topic],t.subject===t.text?t.text:t.subject+' → '+t.text,'限定 '+(t.rules.include.join('、')||'当前报告')+' · 路径 '+(t.scope||'不限')+' · 排除 '+(t.rules.exclude.join('、')||'无'),t.summary,t.caveat,'下一步 · '+t.next,
    ...t.facts.map(f=>'□ '+f.key+' '+kinds[f.kind]+' · '+f.title+' · '+f.reason+'\n'+f.refs.map(r=>
      (r.side==='before'?'改前 '+g.base?.slice(0,10):'目标 '+g.ref.slice(0,10))+' '+(g===demo?demoPath(nodes.get(r.id)!,r.side):nodes.get(r.id)?.path)+' L'+r.line).join('，'))].join('\n')
}
