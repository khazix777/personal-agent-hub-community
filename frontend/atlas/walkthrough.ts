// These citations belong only to the synthetic card example, never to imported reports.
interface Step {
  title: string
  message: string
  kind: 'test' | 'source' | 'inference' | 'diff'
  sources: Array<{ id: string, version: 'before' | 'after', line: number }>
  tests?: string[]
}

export const walkthrough: Step[] = [
  {
    title: '现象',
    message: '合成测试里，第一次保存「灯塔」时界面提示「保存失败」，历史里却已有 1 张。再点一次，历史里就有了 2 张。',
    kind: 'test',
    sources: [
      { id: 'n9', version: 'before', line: 8 },
      { id: 'n11', version: 'before', line: 7 }
    ],
    tests: ['test_before_timeout']
  },
  {
    title: '原因与证据',
    message: 'save_card 先写入卡片，再查询封面。查询超时抛出异常，表单收到异常就把整次保存判为失败。',
    kind: 'source',
    sources: [
      { id: 'n10', version: 'before', line: 6 },
      { id: 'n10', version: 'before', line: 7 },
      { id: 'n12', version: 'before', line: 6 },
      { id: 'n9', version: 'before', line: 7 }
    ]
  },
  {
    title: '为什么改这里',
    message: '写入和查询都可能抛出 TimeoutError。表单很难分辨哪一步失败，save_card 在查询前已经拿到卡片 ID，可以单独处理查询超时。',
    kind: 'inference',
    sources: [
      { id: 'n10', version: 'before', line: 6 },
      { id: 'n11', version: 'before', line: 6 },
      { id: 'n12', version: 'before', line: 6 }
    ]
  },
  {
    title: '改修前后',
    message: '原先查询超时会中断返回。改后只捕获封面查询的超时，把封面设为 None，仍把已保存的卡片 ID 交给表单。',
    kind: 'diff',
    sources: [
      { id: 'n10', version: 'before', line: 7 },
      { id: 'n10', version: 'after', line: 9 },
      { id: 'n10', version: 'after', line: 10 },
      { id: 'n10', version: 'after', line: 11 }
    ]
  },
  {
    title: '影响范围',
    message: '表单已有缺少封面时的提示，写入逻辑也没变。这次修复能减少误报引起的重试，主动重复提交仍可能新增记录。',
    kind: 'inference',
    sources: [
      { id: 'n9', version: 'after', line: 9 },
      { id: 'n9', version: 'after', line: 10 },
      { id: 'n11', version: 'after', line: 7 }
    ]
  },
  {
    title: '验证后的现象',
    message: '合成回归测试通过。封面超时提示「已保存，稍后刷新封面」，单次提交写入 1 张。有封面时提示「已保存」。写入超时仍提示「保存失败」，新增 0 张。',
    kind: 'test',
    sources: [
      { id: 'n9', version: 'after', line: 10 },
      { id: 'n9', version: 'after', line: 11 },
      { id: 'n9', version: 'after', line: 8 }
    ],
    tests: ['test_after_timeout', 'test_after_success', 'test_after_write_failure']
  }
]

// Lines of assertions in tools/atlas/example/test_replay.py.
export const testLines: Record<string,string> = {
  test_before_timeout: '22–25', test_after_timeout: '28–29',
  test_after_success: '33–34', test_after_write_failure: '37–38'
}
