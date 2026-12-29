import type { AtlasEdge, AtlasNode, AtlasReport, Snapshot } from './types.ts'
import type { Explanation } from './analysis.ts'

export const demoTask = '保存卡片后显示失败，重试出现重复记录。封面元数据查询超时。'

// Synthetic snippets from tools/atlas/example. Render as text only.
const form = `from ..service.save import save_card


def submit_card(card):
    try:
        row = save_card(card)
    except TimeoutError:
        return "保存失败"
    if row["metadata"] is None:
        return "已保存，稍后刷新封面"
    return "已保存"`
const oldSave = `from ..storage.catalog import write_card
from ..storage.metadata import fetch_metadata


def save_card(card):
    card_id = write_card(card)
    metadata = fetch_metadata(card_id)
    return {"id": card_id, "metadata": metadata}`
const save = oldSave.replace('    metadata = fetch_metadata(card_id)', `    try:
        metadata = fetch_metadata(card_id)
    except TimeoutError:
        metadata = None`)
const catalog = `cards = []


def write_card(card):
    if not card:
        raise TimeoutError("写入超时")
    cards.append(card)
    return len(cards)


def list_cards():
    return cards.copy()`
const metadata = `covers = {}


def fetch_metadata(card_id):
    if card_id not in covers:
        raise TimeoutError("封面服务超时")
    return covers[card_id]


def put_cover(card_id, cover):
    covers[card_id] = cover`
const history = `from ..storage.catalog import list_cards


class History:
    def recent(self):
        return list_cards()[-3:]

    def count(self):
        return len(list_cards())`

const nodes: AtlasNode[] = []
const edges: AtlasEdge[] = []

function group(id: string, name: string) {
  nodes.push({ id, kind: 'module', name, path: name, parser: 'group' })
}
function span(code: string, line = 1, end = code.split('\n').length, changed: number[] = []): Snapshot {
  return { line, end, code: code.split('\n').slice(line - 1, end).join('\n'), changed }
}
function add(id: string, parent: string, name: string, kind: AtlasNode['kind'],
             after: Snapshot, before: Snapshot = after) {
  const base = nodes.find(node => node.id === parent)!
  const path = kind === 'file' ? base.path + '/' + name : base.path
  nodes.push({ id, parent, kind, name, path, parser: 'ast', before, after })
  edges.push({ source: parent, target: id, kind: 'contains', confidence: 'certain' })
}
function link(source: string, target: string, line: number, kind: 'call' | 'reference' = 'call') {
  edges.push({ source, target, kind, line, confidence: 'certain' })
}

group('n1', 'portal')
group('n2', 'service')
group('n3', 'storage')
add('n4', 'n1', 'form.py', 'file', span(form))
add('n5', 'n2', 'save.py', 'file', span(save, 1, 11, [7, 8, 9, 10]), span(oldSave, 1, 8, [7]))
add('n6', 'n3', 'catalog.py', 'file', span(catalog))
add('n7', 'n3', 'metadata.py', 'file', span(metadata))
add('n8', 'n1', 'history.py', 'file', span(history))
add('n9', 'n4', 'submit_card', 'function', span(form, 4))
add('n10', 'n5', 'save_card', 'function', span(save, 5, 11, [7, 8, 9, 10]), span(oldSave, 5, 8, [7]))
add('n11', 'n6', 'write_card', 'function', span(catalog, 4, 8))
add('n12', 'n7', 'fetch_metadata', 'function', span(metadata, 4, 7))
add('n13', 'n6', 'list_cards', 'function', span(catalog, 11))
add('n14', 'n7', 'put_cover', 'function', span(metadata, 10))
add('n15', 'n8', 'History', 'class', span(history, 4))
add('n16', 'n15', 'recent', 'function', span(history, 5, 6))
add('n17', 'n15', 'count', 'function', span(history, 8, 9))
link('n9', 'n10', 6)
link('n10', 'n11', 6)
link('n10', 'n12', 8)
link('n16', 'n13', 6)
link('n17', 'n13', 9)
link('n4', 'n5', 1, 'reference')
link('n5', 'n6', 1, 'reference')
link('n5', 'n7', 2, 'reference')
link('n8', 'n6', 1, 'reference')

export const demo: AtlasReport = {
  version: 'atlas/1', task: demoTask, nodes, edges,
  base: '合成 · 修复前', ref: '合成 · 修复后',
  stats: { files: 5, skipped: 0, unresolved: 0, truncated: false }
}

export function demoPath(node: AtlasNode, version: 'before' | 'after') {
  return version === 'before' && node.path === 'service/save.py' ? 'service/save_before.py' : node.path
}

const cases: Record<string, Explanation> = {
  save: {
    why: '卡片已经写入，随后读取封面超时。只有这里同时知道写入结果和封面状态，能区分两次操作。',
    before: 'save.py 第 6 行写入卡片。第 7 行读取封面时抛错，跳过返回语句，界面把整次保存判为失败。',
    after: '只在读取封面时捕获 TimeoutError，保留卡片 ID 并返回空封面。真正的写入超时仍会传给界面。',
    symptom: '封面超时时显示「已保存，稍后刷新封面」。避免误导重试，未增加重复提交保护。',
    evidence: 'test_before_timeout 首次报错却已存 1 条，重试后有 2 条。test_after_timeout 显示已保存，记录为 1 条。'
  },
  form: {
    why: '界面只能看到 save_card 抛出的异常，无法据此判断哪一步超时。',
    before: '封面查询超时也触发 form.py 第 8 行的「保存失败」。',
    after: '表单保持原样。收到空封面后，第 10 行提示稍后刷新。真正写入失败仍走第 8 行。',
    symptom: '写入成功和封面缺失可以同时显示。',
    evidence: 'test_after_timeout 返回「已保存，稍后刷新封面」。test_after_write_failure 返回「保存失败」。'
  },
  catalog: {
    why: 'catalog.py 第 7 行追加记录后就已生效，后续查询失败不会回滚这里的列表。',
    before: '保存返回新卡片 ID。用户看到失败再点一次，会新增第二条记录。',
    after: '保留写入和异常语义，改由调用方单独处理封面查询超时。',
    symptom: '空卡片仍然提示保存失败，列表保持为空。',
    evidence: 'test_before_timeout 重试后出现两张「灯塔」。test_after_write_failure 的记录数为 0。'
  },
  metadata: {
    why: '合成服务用缺少封面模拟查询超时。异常发生在卡片写入之后。',
    before: '找不到卡片对应的封面时，第 6 行抛出 TimeoutError。',
    after: '查询仍能抛出超时，保存流程负责决定是否允许缺少封面。',
    symptom: '有封面时正常显示「已保存」。查询超时时可稍后刷新。',
    evidence: 'test_after_success 预放封面「蓝海」后保存成功。test_after_timeout 未预放封面。'
  },
  fixture: {
    why: '此函数只负责放入测试用封面，不在提交路径中。',
    before: '按卡片 ID 写入封面，使 fetch_metadata 能直接返回结果。',
    after: '函数未改。对照有封面和缺少封面两种输入，检查修复是否影响原有成功流程。',
    symptom: '预放封面后仍然正常保存。',
    evidence: 'test_after_success 调用 put_cover(1, "蓝海")，检查提示为「已保存」且只写入 1 条。'
  },
  history: {
    why: '历史列表只读卡片，可以核对到底写入了几条。',
    before: '连续两次提交同一卡片后，最近记录包含两条相同内容。',
    after: '历史读取逻辑未改。修复后的单次提交可以看到一条卡片记录。',
    symptom: '即使封面缺失，已写入的卡片仍出现在历史中。',
    evidence: 'test_before_timeout 读到两张「灯塔」。test_after_timeout 读到一张。'
  }
}

// Explanations are deliberately separate from the import format.
export function explainDemo(id: string): Explanation {
  const node = nodes.find(node => node.id === id)
  if (!node) throw new Error('合成样例中没有这个节点')
  if (node.path.includes('history') || node.name === 'list_cards') return cases.history
  if (node.name === 'put_cover') return cases.fixture
  if (node.path.includes('metadata')) return cases.metadata
  if (node.path.startsWith('storage')) return cases.catalog
  if (node.path.startsWith('portal')) return cases.form
  return cases.save
}
