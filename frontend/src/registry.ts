export interface HubApplication {
  id: 'poker' | 'bridge' | 'japanese' | 'spark' | 'aero' | 'dew'
  name: string
  description: string
  status: '可玩' | '可学习'
  route: string
}
