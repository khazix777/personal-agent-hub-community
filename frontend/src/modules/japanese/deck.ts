import type { RecordBase } from '../learning/useCourse'

export interface Word {
  id: string
  level: string
  scene: string
  topic: string
  term: string
  reading: string
  meaning: string
  pos: string
  usage: string
  example: string
  kana: string
  translation: string
}
export type Quiz = 'reading' | 'meaning'
export type Mode = Quiz | 'word' | 'sentence'
export interface Progress extends RecordBase {
  mistakes?: Quiz[]
  favorite?: boolean
  attempts?: number
  correct?: number
}
export const modes = { word: '词汇卡', sentence: '例句卡', meaning: '释义练习', reading: '读音练习' }
export const topics = [
  { title: '日常口语', label: '话', hint: '邀约 · 出行 · 点餐' },
  { title: 'IT 日语', label: '技', hint: '评审 · 测试 · 部署' },
  { title: '职场敬语', label: '礼', hint: '拜访 · 请求 · 邮件' },
  { title: '通用进阶', label: '文', hint: '词汇 · 搭配 · 句型' }
]
export function shuffle<T>(values: T[]) {
  const result = [...values]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const value = result[i]
    result[i] = result[j]
    result[j] = value
  }
  return result
}

// Prefer distractors with similar length and usage. All are other real entries.
export function choices(items: Word[], word: Word, mode: Quiz) {
  const score = (i: Word) => Math.abs(word[mode].length - i[mode].length)
    + Number(i.topic !== word.topic) * 2 + Number(i.pos !== word.pos)
  const candidates = shuffle(items.filter(i => i[mode] !== word[mode] && i.term !== word.term))
    .sort((a, b) => score(a) - score(b))
  const distinct = [...new Map(candidates.map(i => [i[mode], i])).values()]
  return shuffle([word, ...shuffle(distinct.slice(0, 9)).slice(0, 3)])
}

// Draw a daily mix of topics, progressing from N3 to N1 within each.
export function mix(words: Word[]) {
  const groups = topics.map(t => words.filter(w => w.topic === t.title))
  return Array.from({ length: Math.max(...groups.map(g => g.length)) }, (_, index) =>
    groups.map(group => group[index]).filter(Boolean)).flat()
}
