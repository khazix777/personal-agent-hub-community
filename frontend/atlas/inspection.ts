import { within } from './question.ts'
import type {AtlasReport,AtlasEdge,AtlasNode,Signal} from './types.ts'
import {type Source,type Ranking,rows,isTest} from './focus.ts'
import type {Step} from './intent.ts'
import {verdict} from './evidence.ts'

export function signalText(signal:Signal) {
  if (signal.kind==='env') return '环境引用 · '+signal.name
  if (signal.kind==='unknown') return '表达式未解析'
  const role={request:'前端请求',test:'测试请求',route:'服务路由'}[signal.kind]
  return role+' · '+(signal.method==='UNKNOWN'?'方法未知':signal.method)+' · '+(signal.binding==='literal'?'字面量':'变量候选')+(signal.unresolved?' · 未解析':'')
}
export function edgeText(edge:AtlasEdge) {
  if (edge.via==='api') return '同方法与路径 · API 候选'
  const relation=edge.kind==='call'?'调用':edge.kind==='reference'?'引用':'包含'
  return (edge.confidence==='inferred'?'推断':'静态绑定 · ')+relation
}
export function basis(node:AtlasNode, ranking:Ranking) {
  const detail=ranking.details.get(node.id)
  if (ranking.signals.has(node.id)) return ranking.signals.get(node.id)!
  if (node.parser==='manifest') return '配置字面量'
  if (detail?.via) return edgeText(detail.via)
  if (node.parser==='unparsed') return '未解析 · 仅文本'
  if (detail?.layer==='change') return '改动摘录 · 未证实关系'
  return detail?.layer==='match'?'仅关键词命中':'上下文 · 未证实关系'
}

// Only an exact numeric interval outside the ENTIRE target major is conclusive.
// Leave partial intersections, arbitrary ranges, workspaces and tags unresolved.
export function declaration(ref:Source,target?:number) {
  const status=verdict(ref,target)
  if (status || !target) return status
  const interval=ref.text.match(/^(?:lock\.[^ ;]+\.)?engines\.node = >=(\d+) <(\d+)$/)
  if (interval && Number(interval[1])<Number(interval[2])) {
    if (target<Number(interval[1]) || target>=Number(interval[2])) return '需变更 · 目标不在已声明区间内'
    return '无需变更该区间 · 已含 '+target+'.x，运行待验证'
  }
}

export interface Attention { title:string, note:string, refs:Source[], conflict:boolean }
export function inspect(node:AtlasNode,target?:number): Attention[] {
  const current=rows(node,'after')
  const attention:Attention[]=[]
  for (const signal of node.signals??[]) {
    if ((signal.kind!=='request' && signal.kind!=='test') || !signal.unresolved) continue
    const row=current.find(r=>r.line===signal.line)
    if (row) attention.push({title:'接口未解析 · '+(signal.method==='UNKNOWN'?'方法未知':signal.method),
      note:'当前范围无法绑定唯一服务路由。核对方法、路径、前缀及切片范围，不能据此判定服务已失效。',refs:[row],conflict:false})
  }
  for (const [i,row] of current.entries()) {
    if (node.parser==='manifest') {
      const state=declaration(row,target)
      if (state?.startsWith('需变更')) {
        const note = row.text.startsWith('lock.') ? '核对直接依赖的新版本与兼容性。通过包管理器更新，复查锁文件差异。'
          : node.path.startsWith('.github/') ? '核对 CI 版本矩阵，保留仍需支持的旧版任务。'
          : '确认目标版本后调整此声明，并复测安装、构建和启动。'
        attention.push({title:state,note,refs:[row],conflict:true})
      }
      continue
    }
    if (/^(?:#|\/\/|\*)/.test(row.text)) continue
    const before=current[i-1]
    const condition=row.text.match(/^if\s*\(\s*(\w+)\s*!==\s*(\d+)\s*\)\s*(?:throw\b|return false\b)/)
    if (target && condition && +condition[2]!==target && before?.line===row.line-1 &&
        before.text.match(/^const (\w+) = Number\(process\.versions\.node\.split\(['"]\.['"]\)\[0\]\);?$/)?.[1]===condition[1]) {
      attention.push({title:'脚本可能拒绝目标版本',note:'静态条件仅接受主版本 '+condition[2]+'。复查调用入口和失败分支。',refs:[before,row],conflict:false})
    }
  }
  if (node.kind!=='module' && node.parser!=='manifest' && !isTest(node)) {
    const check=current.find(r=>/^(?:raise|throw)\b.*\b(401|403|Forbidden|Unauthorized)\b/.test(r.text))
    if (check) attention.push({title:'访问边界',note:'核对匿名、普通及获准身份的返回值与响应内容。这里只能看到拒绝语句。',refs:[check],conflict:false})
    const op=current.find(r=>/^(?:return |await )?[\w$.]*\b(?:renameSync|unlink|rmSync|rmtree)\(/.test(r.text))
    if (op) attention.push({title:'文件替换或删除',note:'核对失败回滚、原文件完整性与临时目录清理。',refs:[op],conflict:false})
  }
  return attention
}

export function related(graph:AtlasReport,ranking:Ranking,ids:string[],selected:string,
                        step:Exclude<Step,'reset'|'back'>,alerts:Set<string>) {
  const focus=new Set(ids)
  const byId=new Map(graph.nodes.map(n=>[n.id,n]))
  const candidates=new Set<string>()
  const add=(id:string)=>{
    const n=byId.get(id)
    if (n && n.kind!=='module' && within(n.path,ranking.constraints) && (!ranking.scope || n.path.toLowerCase().includes(ranking.scope)) &&
      ranking.details.get(id)?.exclusion!=='按任务排除示例目录') candidates.add(id)
  }
  if (step==='risk') ids.filter(id=>alerts.has(id)).forEach(add)
  if (step==='tests') ids.filter(id=>isTest(byId.get(id)!)).forEach(add)
  if (step==='expand') ids.forEach(add)
  for (const e of graph.edges) {
    if (e.kind==='contains') continue
    if (step==='up' && e.target===selected) add(e.source)
    if (step==='down' && e.source===selected) add(e.target)
    if (step==='expand' || step==='tests') for (const id of [e.target,e.source]) {
      const other=e.source===id?e.target:e.source
      if (focus.has(other) && (step==='expand' || isTest(byId.get(id)!))) add(id)
    }
  }
  if (step==='expand') ranking.context.forEach((_,id)=>add(id))
  if ((step==='up'||step==='down') && candidates.size) return [selected,...[...candidates].filter(id=>id!==selected)]
  return [...candidates]
}

// Restrict this explanation to a direct, single-argument Python call inside
// a retained line. A positional argument is visible, its runtime value isn't.
export function argumentFlow(from:AtlasNode,to:AtlasNode,edge:AtlasEdge,ref:Source) {
  if (from.parser!=='ast' || to.parser!=='ast' || edge.kind!=='call' || edge.confidence!=='certain'
      || ref.id!==edge.source || ref.side!=='after' || ref.line!==edge.line || to.id!==edge.target) return
  const match=ref.text.match(/^(?:return )?([a-zA-Z_]\w*)\(os\.getenv\((['"])(\w+)\2\)\)$/)
  if (!match || to.name!==match[1] || !from.signals?.some(s=>s.kind==='env' && s.line===ref.line && s.name===match[3])) return
  for (const param of rows(to,'after')) {
    const signature=param.text.match(/^def ([a-zA-Z_]\w*)\(([a-zA-Z_]\w*)\):$/)
    if (!signature || signature[1]!==to.name) continue
    return {title:match[3]+' → '+to.name+'('+signature[2]+')',refs:[ref,param],
      note:'静态绑定 · 调用处把环境读取结果传给第一个形参。值和运行分支未知。'}
  }
}
