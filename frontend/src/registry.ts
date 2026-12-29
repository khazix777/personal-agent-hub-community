export interface HubApplication {
  id: 'poker' | 'bridge' | 'japanese' | 'spark' | 'aero' | 'dew' | 'news' | 'atlas'
  name: string
  description: string
  status: '可玩' | '可学习' | '可阅读' | '可分析'
  route: string
}
