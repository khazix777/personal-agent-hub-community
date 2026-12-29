// Only literal relative paths. Never interpret a user query as a glob, URL,
// regular expression, Git revision, or command.
export interface Constraints { include:string[], exclude:string[] }
const scopeWords=/(?:只(?:看|查|要|保留|分析|显示)|仅(?:看|查|限|分析|显示)|范围(?:改为)?|限定(?:在)?|排除|不(?:看|含|包括|要|查)|忽略|去掉|去除|(?:^|\s)(?:only(?: in)?|in|path|exclude|except|without|ignore|skip))\s*[:：]?\s*[\x60"']?([-a-z0-9_./]+|测试(?:文件|目录|代码)?|示例(?:目录)?|前端|后端)/gi
export function constraints(task:string):Constraints {
  const rules:Constraints={include:[],exclude:[]}
  for (const [clause,word] of task.slice(0,500).matchAll(scopeWords)) {
    let path=word.toLowerCase().replace(/^\.\//,'').replace(/\.$/,'')
    if (!path || path.startsWith('/') || path.includes('..') || path.includes('//')) continue
    const deny=/排除|不|忽略|去掉|去除|^\s*(?:exclude|except|without|ignore|skip)\b/i.test(clause)
    const dest=deny?rules.exclude:rules.include
    if (/^(测试|tests?$)/.test(path)) dest.push('@tests')
    else if (/^(示例|examples?$|samples?$)/.test(path)) dest.push('@samples')
    else if (path==='ci') dest.push('.github/workflows/')
    else if (path==='前端') dest.push('frontend/','ui/','client/','web/')
    else if (path==='后端') dest.push('backend/','server/','service/','api/')
    else if (/[./]/.test(path) || /^(?:src|lib|app|ui|server|service|backend|frontend|client|web|api|scripts|tools)$/.test(path)
        || /(?:path|范围|仅限|限定)\s*[:：]/i.test(clause)) dest.push(path)
  }
  return {include:[...new Set(rules.include)],exclude:[...new Set(rules.exclude)]}
}

export function within(path:string,rules:Constraints) {
  const name=path.toLowerCase()
  const matches=(p:string)=>{
    if (p==='@tests') return /(?:^|[./_-])(?:tests?|spec|e2e|__tests__)(?:[./_-]|$)/.test(name)
    if (p==='@samples') return /(?:^|\/)(?:examples?|samples?|demos?)(?:\/|$)/.test(name)
    if (p.startsWith('.') && !p.includes('/')) return name.endsWith(p)
    return ('/'+name+'/').includes('/'+p.replace(/\/$/,'')+'/')
  }
  return !rules.exclude.some(matches) && (!rules.include.length || rules.include.some(matches))
}

export const topics={
  locate:'代码定位',overview:'架构入口',impact:'功能影响',failure:'故障线索',migration:'版本调研',
  api:'接口链',refactor:'重构范围',diff:'变更审查',tests:'测试缺口',security:'安全审查',
  debt:'维护风险',pending:'待验证',risk:'风险筛选',up:'上游调用',down:'下游依赖',
  evidence:'证据追溯',narrow:'缩小范围',expand:'扩大范围'
}
export type Topic=keyof typeof topics
export function understand(text:string) {
  const q=text.trim().slice(0,500)
  const reference=q.match(/(?:(?<![\w])[Ee]\s*|第\s*)([1-9]\d?)(?![\w/.])(?:\s*(?:条|处|项|个|号))?/)
  const version=q.match(/(?:改(?:成|为)|换成|升(?:到|至|级到|级至)|迁移到|→|->|\bto\s+)\s*(?:node(?:\.js)?)?\s*v?(\d{1,3})(?![.\d])/i)
  const rules=constraints(q)
  const scoped=!!(rules.include.length||rules.exclude.length)
  const instruction=q.replace(scopeWords,'').replace(/[，。！？?：、 ,]+$/g,'').trim()
  const topic:Topic=
    /尚未验证|还没验证|待验证|未核验|未验证|unverified|pending/i.test(instruction)?'pending':
    /架构|总体结构|整体结构|总览|概览|模块分布|overview|architecture/i.test(instruction)?'overview':
    /谁调用|哪里调用|调用方|上游|callers?/i.test(instruction)?'up':
    /调用了谁|调用哪些|依赖谁|下游|callees?/i.test(instruction)?'down':
    /改了什么|修改了什么|改前|改后|改修|变更|差异|代码审查|review|\b(?:pr|diff|changes?)\b/i.test(instruction)?'diff':
    version || /\bnode(?:\.js)?\s*v?\d|升级|版本兼容|迁移|upgrade|migration/i.test(instruction)?'migration':
    /\b(?:get|post|patch|put|delete)\s+[/@]/i.test(instruction)?'api':
    /(?:给我|哪些|对应|关联|回归|相关|缺少|缺了|补充|怎么|如何|配套|现有|缺什么|哪些要补|只看|查看)(?:的)?(?:测试|用例)|测试(?:缺口|覆盖|用例|建议)|\b(?:coverage|tests?)\b/i.test(instruction)?'tests':
    /技术债|债务|维护成本|复杂度|tech(?:nical)? debt/i.test(instruction)?'debt':
    /重构|重命名|改名|抽取函数|refactor|rename/i.test(instruction)?'refactor':
    /鉴权|越权|权限|安全|漏洞|security|authorization|403|401/i.test(instruction)?'security':
    /风险|会失败|risks?/i.test(instruction)?'risk':
    /影响|会波及|新功能|impact/i.test(instruction)?'impact':
    /报错|异常|原因|失败|超时|bug|failure|error/i.test(instruction)?'failure':
    /接口|路由|\b(?:get|post|patch|put|delete)\s+[/@]|api\b/i.test(instruction)?'api':
    /扩大|多看一层|expand/i.test(instruction)?'expand':
    reference?'evidence':scoped && !instruction?'narrow':'locate'
  const follow=!!reference || topic==='pending'||topic==='narrow'||topic==='expand'||
    /^(?:那|再|这|它|上[一轮条]|当前|刚才|选中|如果|换成|改成|请?给我|还有|只看|对应|谁调用|哪些|show |what if|what about)/i.test(instruction) ||
    /^(?:上游调用|上游|下游依赖|下游|影响面|关联测试|测试缺口|技术债|安全审查|改了什么|改前改后|回归测试|风险|tests?|risks?|callers?|callees?)[？?]?$/i.test(instruction)
  return {topic,follow,rules,scoped,reference:reference?Number(reference[1]):undefined,target:version?Number(version[1]):undefined}
}
