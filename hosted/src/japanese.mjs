import daily from '../../backend/app/modules/japanese/daily.json' with { type: 'json' }
import tech from '../../backend/app/modules/japanese/tech.json' with { type: 'json' }
import { check, fields } from './common.mjs'

const items = [...daily, ...tech]
const words = new Map(items.map((w) => [w.id, w]))
const date = (offset = 0) =>
  new Date(Date.now() + (offset * 24 + 9) * 3600000).toISOString().slice(0, 10)
export const course = ({ progress = {} }, rev) => ({ items, progress, today: date(), rev })
export function study(state, op, arg, rev) {
  const item = words.get(arg.id)
  check(item, 404, '词条不存在')
  state.progress ??= {}
  const record = (state.progress[item.id] ??= {})
  const today = date(),
    result = { record, today, rev }
  if (op === 'favorite') {
    fields(arg, ['id', 'rev', 'favorite'])
    check(typeof arg.favorite === 'boolean')
    record.favorite = arg.favorite
    return result
  }
  let success
  if (op === 'study') {
    fields(arg, ['id', 'rev', 'remembered'])
    check(typeof arg.remembered === 'boolean')
    success = arg.remembered
  } else {
    fields(arg, ['id', 'rev', 'choice', 'mode'])
    const { mode, choice } = arg
    check(['meaning', 'reading'].includes(mode) && words.has(choice))
    check(mode !== 'reading' || item.term !== item.reading)
    success = result.correct = words.get(choice)[mode] === item[mode]
    const mistakes = new Set(record.mistakes)
    if (success) mistakes.delete(mode)
    else mistakes.add(mode)
    record.mistakes = [...mistakes].sort()
    record.attempts = (record.attempts ?? 0) + 1
    record.correct = (record.correct ?? 0) + Number(success)
  }
  let stage = record.stage ?? 0
  if (!success || record.mistakes?.length) stage = 0
  else if (!stage || record.last !== today) stage = Math.min(6, stage + 1)
  Object.assign(record, {
    stage,
    last: today,
    sessions: (record.sessions ?? 0) + 1,
    due: date([0, 1, 3, 7, 14, 30, 60][stage]),
  })
  return result
}
