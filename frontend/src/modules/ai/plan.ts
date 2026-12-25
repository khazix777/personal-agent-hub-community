import { useApi } from '../../session'

export interface Profile {
  id: string
  email: string | null
  client_id: string
  connected: boolean
  can_revoke?: boolean
}
export interface Plan {
  active: string | null
  profiles: Profile[]
  catalog: {slug: string, display_name: string}[]
  paused: boolean
  available: boolean
  status: string
  today: number
  daily_limit: number
}

export const capped = (model?: { daily_limit: number | null, today: number }) => !!model && model.daily_limit != null && model.today >= model.daily_limit
export const activeProfile = (plan: Plan) => plan.profiles.find(p => p.id === plan.active && p.connected)
export const profileName = (profile: Profile) => !profile.client_id ? '未完成授权 · ' + profile.id.slice(0, 8)
  : [profile.email, profile.client_id].filter(Boolean).join(' · ')
export const canUsePlan = (plan: Plan) => !!activeProfile(plan) && !plan.paused && plan.available && plan.catalog.length > 0
export const usageUrl = 'https://chatgpt.com/settings/usage'

export function usePlanApi() {
  const api = useApi()
  return async function request<T>(path: string, body?: object, timeout = 10000): Promise<T> {
    const response = await api('/api/ai/' + path, {
      signal: AbortSignal.timeout(timeout), redirect: 'error',
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    }).catch(() => { throw new Error('无法确认操作结果，请刷新核对账号和用量。') })
    const result = await response.json().catch(() => undefined)
    if (!response.ok || !result) {
      throw new Error(typeof result?.detail === 'string' ? result.detail : '操作未完成，请刷新核对。')
    }
    return result
  }
}
