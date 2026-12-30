export interface HubApplication {
  id: 'poker' | 'bridge' | 'japanese' | 'spark' | 'aero' | 'dew' | 'frostline' | 'ebbwatch' | 'prism' | 'tidebound' | 'news' | 'atlas'
  name: string
  description: string
  status: '可玩' | '可学习' | '可查看' | '可分析'
  route: string
}
