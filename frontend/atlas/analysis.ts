import { sections } from './focus.ts'
export { rank } from './focus.ts'
import type { AtlasNode, AtlasReport, Snapshot } from './types.ts'

export const MAX_SCAN_BYTES = 8 * 1024 * 1024
const hash = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/
const id = /^n[1-9]\d{0,4}$/
const unsafe = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('格式无效，请重新生成 atlas/1 扫描文件。')
}

// JSON.parse accepts duplicate keys (last value wins). Check the actual names,
// including escaped spellings, before relying on a source location or report field.
export function uniqueJson(text: string): unknown {
  const stack: Set<string>[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '{' || ch === '[') {
      requireValid(stack.length < 8)
      stack.push(new Set())
    } else if (ch === '}' || ch === ']') {
      requireValid(stack.length)
      stack.pop()
    } else if (ch === '"') {
      const start = i++
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++
        i++
      }
      requireValid(i < text.length)
      const end = i + 1
      while (i + 1 < text.length && /\s/.test(text[i + 1])) i++
      if (text[i + 1] === ':') {
        requireValid(stack.length > 0 && end - start <= 128)
        const key: string = JSON.parse(text.slice(start, end))
        const keys = stack[stack.length - 1]
        requireValid(keys.size < 32 && !keys.has(key))
        keys.add(key)
      }
    }
  }
  requireValid(!stack.length)
  return JSON.parse(text)
}

export function record(value: unknown, fields?: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && (!fields || Object.keys(value).every(key => fields.includes(key)))
}
function label(value: unknown, size: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= size * 2
    && Array.from(value).length <= size && !unsafe.test(value) && !/[\n\t\r]/.test(value)
}
function count(n: unknown, max = Number.MAX_SAFE_INTEGER, min = 0): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
}
function validSnapshot(value: unknown): value is Snapshot {
  if (!record(value, ['line', 'end', 'code', 'changed'])) return false
  const { line, end, code, changed } = value
  return count(line, 4096, 1) && count(end, 4096, line) && end - line < 32
    && typeof code === 'string' && code.length <= 2400 && Array.from(code).length <= 1200
    && !unsafe.test(code) && !code.includes('\r') && code.split('\n').length === end - line + 1
    && Array.isArray(changed) && changed.length <= 32
    && changed.every((n, i) => count(n, end, line) && (!i || n > changed[i - 1]))
}
function validMore(parts: unknown, first: unknown) {
  if (parts === undefined) return true
  if (!validSnapshot(first) || !Array.isArray(parts) || parts.length > 6) return false
  let last = 0
  for (const span of parts) {
    if (!validSnapshot(span) || span.line <= last || (span.line <= first.end && span.end >= first.line)) return false
    last = span.end
  }
  return true
}

function safePath(path: string, kind: unknown, parser: unknown) {
  if (path === '.') return kind === 'module'
  const manifest = parser === 'manifest' || parser === 'unparsed'
  if (path === '.github/workflows') return kind === 'module'
  if (/^\.github\/workflows\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.ya?ml$/.test(path)) return kind === 'file' && manifest
  const parts = path.split('/')
  const name = parts.pop()!
  if (!name || parts.some(part => !part || part.startsWith('.'))) return false
  if (name.startsWith('.') || parser === 'manifest') {
    return kind === 'file' && manifest && ['.nvmrc','.node-version','package.json','package-lock.json','Dockerfile'].includes(name)
  }
  return true
}

function validSignals(node:Record<string,unknown>) {
  if (node.signals===undefined) return true
  if (node.kind==='module' || !validSnapshot(node.after) || !Array.isArray(node.signals) || node.signals.length>32) return false
  const spans=[node.after,...(node.afterMore as Snapshot[]|undefined) ?? []]
  return node.signals.every(signal=>{
    if (!record(signal) || !count(signal.line,4096,1)) return false
    const line=signal.line
    if (!spans.some(span=>span.line<=line && line<=span.end && span.code.split('\n')[line-span.line].trim())) return false
    if (signal.kind==='unknown') return record(signal,['kind','line'])
    if (signal.kind==='env') return record(signal,['kind','line','name']) && typeof signal.name==='string'
      && /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/.test(signal.name)
      && !/passw|pwd|token|key|secret|credential|cookie|auth|session|database_url|private|cert|(?:github[_]pat_|gh[pousr]_|AKIA|AIza)[\w-]{12,}|[A-Za-z0-9]{32}/i.test(signal.name)
    return record(signal,['kind','line','key','binding','method','unresolved'])
      && (signal.unresolved===undefined || (signal.unresolved===true && signal.kind!=='route')) && typeof signal.key==='string'
      && /^a[a-f0-9]{24}$/.test(signal.key) && (signal.binding==='literal'||signal.binding==='variable') && typeof signal.kind==='string' && typeof signal.method==='string'
      && ['request','route','test'].includes(signal.kind)
      && (['GET','POST','PUT','PATCH','DELETE'].includes(signal.method) || (signal.kind!=='route' && signal.method==='UNKNOWN'))
  })
}

function validNode(value: unknown, comparison: boolean): value is AtlasNode {
  if (!record(value, ['id', 'kind', 'name', 'path', 'parser', 'parent', 'before', 'after', 'beforeMore', 'afterMore', 'score', 'stable', 'signals'])) return false
  const { path, kind, parser, before, after, parent, score } = value
  if (!label(value.id, 6) || !id.test(value.id) || !label(value.name, 128)
    || !label(path, 240) || /[:\\]/.test(path)
    || !safePath(path,kind,parser)
    || !validMore(value.beforeMore,before) || !validMore(value.afterMore,after)
    || !validSignals(value)
    || (value.stable!==undefined && (typeof value.stable!=='string' || !/^[a-f0-9]{24}$/.test(value.stable)))
    || (score !== undefined && !count(score, 100))) return false
  if (kind === 'module') {
    return parser === 'group' && parent === undefined && before === undefined && after === undefined
  }
  return (kind === 'class' || kind === 'function' || kind === 'file')
    && (parser === 'ast' || parser === 'heuristic' || parser === 'unparsed' || parser === 'manifest')
    && path !== '.' && label(parent, 6) && id.test(parent)
    && (before !== undefined || after !== undefined)
    && (before === undefined || (comparison && validSnapshot(before)))
    && (after === undefined || validSnapshot(after))
}

function readScan(text: string): AtlasReport {
  const root = uniqueJson(text)
  requireValid(record(root, ['version', 'ref', 'base', 'task', 'history', 'stats', 'nodes', 'edges', 'index']))
  const { ref, base, task, history, stats, nodes, edges } = root
  requireValid(root.version === 'atlas/1' && label(ref, 64) && (ref === 'WORKTREE' || hash.test(ref)))
  requireValid(base === undefined || (label(base, 64) && hash.test(base)))
  requireValid(task === undefined || (typeof task === 'string' && task.length <= 1000
    && Array.from(task).length <= 500 && !unsafe.test(task)))
  requireValid(history === undefined || (Array.isArray(history) && history.length <= 5
    && history.every(commit => label(commit, 64) && hash.test(commit))))
  requireValid(record(stats, ['files', 'skipped', 'unresolved', 'truncated', 'omitted'])
    && (stats.omitted === undefined || count(stats.omitted))
    && count(stats.files, 240, 1) && count(stats.skipped) && count(stats.unresolved) && typeof stats.truncated === 'boolean')
  requireValid(Array.isArray(nodes) && nodes.length && nodes.length <= 1800 && Array.isArray(edges) && edges.length <= 6000)

  const index = root.index
  if (index!==undefined) {
    requireValid(record(index,['version','tracked','indexed','read','reused','matched','limited'])
      && index.version==='atlas-index/1' && typeof index.limited==='boolean'
      && ref!=='WORKTREE' && stats.files<=32 && count(index.tracked,32000) && count(index.indexed,index.tracked,stats.files)
      && count(index.matched,index.indexed) && count(index.read,index.tracked)
      && count(index.reused,index.tracked-index.read) && index.indexed<=index.read+index.reused)
  }
  const stable = new Set<string>()
  const byId = new Map<string, AtlasNode>()
  for (const node of nodes) {
    requireValid(validNode(node, !!base) && !byId.has(node.id))
    requireValid((index===undefined)===(node.stable===undefined))
    if (node.stable!==undefined) {
      requireValid(!stable.has(node.stable))
      stable.add(node.stable)
    }
    byId.set(node.id, node)
  }
  requireValid(nodes.filter(node => node.kind === 'file').length === stats.files)
  for (const node of byId.values()) {
    let ancestor = node
    let depth = 1
    while (ancestor.parent) {
      const parent = byId.get(ancestor.parent)
      requireValid(parent && ++depth <= 10)
      requireValid(ancestor.kind === 'file' ? parent.kind === 'module'
        : parent.kind !== 'module' && parent.path === ancestor.path)
      ancestor = parent
    }
  }
  let signalCount=0
  const routes = new Map<string,number>()
  for (const node of byId.values()) for (const signal of node.signals??[]) {
    requireValid(++signalCount<=6000)
    if (signal.kind==='route') routes.set(signal.key,1+(routes.get(signal.key)??0))
  }
  const contained = new Set<string>()
  for (const edge of edges) {
    requireValid(record(edge, ['source', 'target', 'kind', 'confidence', 'line', 'via']))
    const { source, target, kind, confidence, line } = edge
    requireValid(typeof source === 'string' && typeof target === 'string' && byId.has(source) && byId.has(target))
    if (edge.via!==undefined) {
      requireValid(edge.via==='api' && source!==target && kind==='reference' && confidence==='inferred'
        && byId.get(source)?.signals?.some(s=>(s.kind==='request'||s.kind==='test') && !s.unresolved && s.line===line &&
          routes.get(s.key)===1 && byId.get(target)?.signals?.some(t=>t.kind==='route' && t.key===s.key && t.method===s.method)))
    }
    if (kind === 'contains') {
      requireValid((confidence === 'certain' || confidence === 'inferred') && line === undefined
        && byId.get(target)?.parent === source && !contained.has(target))
      contained.add(target)
    } else {
      requireValid((kind === 'call' || kind === 'reference') && count(line, 4096, 1)
        && byId.get(source)?.after && byId.get(target)?.after
        && (confidence === 'certain' || confidence === 'inferred'))
    }
  }
  requireValid(nodes.every(node => !node.parent || contained.has(node.id)))
  return root as unknown as AtlasReport
}

export function parseScan(text: string): AtlasReport {
  if (text.length > MAX_SCAN_BYTES || new TextEncoder().encode(text).length > MAX_SCAN_BYTES) {
    throw new Error('扫描文件超过 8 MiB，请缩小目录。')
  }
  try {
    return readScan(text)
  } catch {
    // Never echo the malformed source, including JSON.parse diagnostics.
    throw new Error('扫描文件无效或超出限制，请重新生成 atlas/1 文件。')
  }
}

export interface Explanation {
  why: string
  before: string
  after: string
  symptom: string
  evidence: string
}

// Local lexical hints only. A source match cannot establish runtime behavior.
const patterns: [RegExp, string, string][] = [
  [/^(?:}\s*)?(?:except|catch)\b/, '捕获异常', '分别复现被捕获的异常与其他错误，检查是否遗漏真实失败。'],
  [/^(?:raise|throw)\b/, '抛出异常', '复现异常输入，核对调用方收到的错误。'],
  [/\bawait\b/, '等待异步结果', '对照延迟返回、并发请求与超时场景，核对完成顺序。'],
  [/\.get\s*\(/, '使用 .get 读取', '分别核对目标存在和缺失时的返回值。'],
  [/^(?:if|elif|else|case|switch)\b/, '条件分支', '用满足和不满足条件的输入分别验证分支。'],
  [/^return\b/, '返回结果', '核对调用方如何处理返回值和空值。']
]

function cue(s: Snapshot | undefined) {
  if (!s) return
  const rows = s.code.split('\n')
  for (const [pattern, label, test] of patterns) {
    const i = rows.findIndex((row, offset) =>
      (!s.changed.length || s.changed.includes(offset + s.line)) && pattern.test(row.trim()))
    if (i >= 0) return { clue: 'L' + (i + s.line) + ' ' + label, test }
  }
}

export function explainStatic(report: AtlasReport, node: AtlasNode): Explanation {
  const links = report.edges.filter(e => e.kind !== 'contains' && (e.source === node.id || e.target === node.id))
  const calls = links.filter(e => e.kind === 'call')
  const outbound = calls.filter(e => e.source === node.id)
  const after = sections(node,'after'), before = sections(node,'before')
  const target = outbound.find(edge => after.some(s=>s.changed.includes(edge.line!))) ?? outbound[0]
  const snippet = (spans: Snapshot[]) => {
    const s=spans.find(part=>part.changed.length) ?? spans[0]
    if (!s) return '此版本没有对应片段。'
    const edited=spans.flatMap(part=>part.changed)
    const changed = edited.length ? '改动行 ' + edited.slice(0, 8).join('、') + (edited.length > 8 ? ' 等' : '') : '未标出改动'
    const hint = cue(s)
    return (spans.length>1 ? spans.length+' 段摘录' : 'L' + s.line + '–' + s.end) + ' · ' + changed + (hint ? '。文本线索为 ' + hint.clue + '。' : '')
  }
  const count = report.nodes.filter(n => n.parent === node.id).length
  const role = node.kind === 'module' ? '此模块直接包含 ' + count + ' 个文件。'
    : node.parser === 'unparsed' ? '文件无法解析，只能检查片段。'
    : '调用 ' + outbound.length + ' 处，被调用 ' + (calls.length - outbound.length) + ' 处，引用关联 ' + (links.length - calls.length) + ' 处。'
  const clue = target
    ? '可从 L' + target.line + (target.confidence === 'inferred' ? ' 推断的' : ' 的') + '调用检查 ' + report.nodes.find(n => n.id === target.target)?.name + ' 的返回值与异常。'
    : '请结合任务路径核对输入与返回值。'
  return {
    why: role + clue,
    before: report.base ? snippet(before) : '未指定比较基线。',
    after: snippet(after),
    symptom: '未运行项目。' + ((after.length ? after : before).map(cue).find(Boolean)?.test ?? '代码变化是否影响现象仍需复现和回归测试。'),
    evidence: node.path + ' · ' + (report.base ? report.base.slice(0, 10) + ' → ' : '') + report.ref.slice(0, 10)
  }
}
