<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { activeProfile, canUsePlan, capped, profileName, usageUrl, usePlanApi, type Plan } from './plan'

const props = defineProps<{ plan: Plan, disabled: boolean, refresh: () => Promise<void> }>()
const emit = defineEmits<{ managing: [boolean] }>()
const api = usePlanApi()
const current = computed(() => activeProfile(props.plan))
const choice = ref<string | null>(null)
const selected = computed(() => props.plan.profiles.find(p => p.id === choice.value))
const consent = ref(false)
const reauthorize = ref(false)
const limit = ref(1)
const model = ref('')
const busy = ref('')
const error = ref('')
const result = ref('')
const welcome = ref<HTMLDialogElement>()
const attempt = ref('')
let disposed = false

watch([() => props.plan.active, () => props.plan.profiles.length], () => {
  choice.value = props.plan.active ?? props.plan.profiles[0]?.id ?? null
  model.value = ''
}, { immediate: true })
watch([() => props.plan.active, () => props.plan.daily_limit, () => props.plan.paused], () => {
  limit.value = props.plan.daily_limit
}, { immediate: true })
watch(choice, () => { consent.value = reauthorize.value = false })
watch(reauthorize, () => { consent.value = false })
watch(() => props.plan.catalog, list => {
  if (!list.some(m => m.slug === model.value)) model.value = ''
})

async function act(label: string, work: () => Promise<void>) {
  if (busy.value || props.disabled) return
  emit('managing', true)
  busy.value = label
  error.value = result.value = ''
  try {
    await work()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    await props.refresh()
    busy.value = ''
    emit('managing', false)
  }
}

async function cancel() {
  const key = attempt.value
  attempt.value = ''
  if (key) {
    try {
      await api('cancel', { attempt: key })
      result.value = '已取消授权。'
    } catch {
      error.value = '未确认取消，授权窗口将在十分钟内过期。请刷新核对连接状态。'
    }
  }
}
onUnmounted(() => {
  disposed = true
  void cancel()
})

async function catalog(profile: string) {
  busy.value = '正在读取此账号的可用模型…'
  await api('models', { profile }, 60000)
}

async function signIn() {
  if (!consent.value) return
  consent.value = false
  // Open synchronously under the click, then sever the opener before navigation.
  const popup = window.open('about:blank', '_blank')
  if (!popup) throw new Error('请允许本机页面打开登录窗口后重试。')
  popup.opener = null
  let authorized = false
  try {
    const start = await api<{ url: string, attempt: string }>('start', { profile: choice.value, consent: true })
    attempt.value = start.attempt
    if (disposed) return
    if (!start.url.startsWith('https://auth.openai.com/api/accounts/authorize?')) {
      throw new Error('登录地址不符合要求，已停止授权。')
    }
    popup.location.replace(start.url)
    authorized = true
    busy.value = '请在 ChatGPT 登录窗口完成授权，并在十分钟内返回此页。'
    const deadline = Date.now() + 600000
    while (attempt.value && Date.now() < deadline) {
      await new Promise(resolve => window.setTimeout(resolve, 1500))
      if (!attempt.value) return
      const finished = await api<{pending: true} | {pending: false, first_sign_in: boolean, profile: string}>(
        'finish', { attempt: start.attempt }, 60000)
      if (!attempt.value) return
      if (!finished.pending) {
        attempt.value = ''
        reauthorize.value = false
        model.value = ''
        if (finished.first_sign_in) welcome.value?.showModal()
        await catalog(finished.profile)
        return
      }
    }
    if (attempt.value) throw new Error('授权已超时，请重新连接。')
  } finally {
    if (!authorized) popup.close()
    if (attempt.value) await cancel()
  }
}

async function select(profile: string) {
  await api('select', { profile })
  await catalog(profile)
}
async function logout(profile: string) {
  const { revoked } = await api<{revoked: boolean}>('logout', { profile }, 60000)
  if (revoked) result.value = '已断开，保留注册信息供下次连接。'
  else error.value = '本机已断开，未确认远端撤销。请到 ChatGPT 设置中手动断开此应用。'
}
async function usage(paused: boolean) {
  await api('usage', { profile: props.plan.active, paused, daily_limit: paused ? props.plan.daily_limit : limit.value })
  result.value = paused ? '已暂停。' : '已保存用量设置。'
}
async function test() {
  const data = await api<{ input_tokens: number | null, output_tokens: number | null, total_tokens: number | null }>(
    'test', { profile: props.plan.active, model: model.value, consent: true }, 120000)
  result.value = '测试完成 · 输入 ' + (data.input_tokens ?? '未知') + ' · 输出 ' +
    (data.output_tokens ?? '未知') + ' · 合计 ' + (data.total_tokens ?? '未知') + ' Token'
}
</script>

<template>
  <section class="ac-plan" aria-label="ChatGPT 套餐" :aria-busy="!!busy">
    <div class="ac-row">
      <h2>ChatGPT 套餐 <span class="ac-pill">{{ current ? '已连接' : '未连接' }}</span></h2>
      <a :href="usageUrl" target="_blank" rel="noopener noreferrer">管理 ChatGPT 用量 ↗</a>
    </div>
    <p v-if="current">当前账号与工作区注册 ID　<b>{{ profileName(current) }}</b></p>
    <p>切换仅影响 AI 账号，不改变本机登录。符合条件的账号可直接使用 ChatGPT 套餐，可能消耗已有 credits。无需 API key，不领取 API 赠送额度，不自动切换到付费 API。</p>
    <p v-if="current || plan.status !== '未连接'" :class="{ 'ac-amber': current && !plan.available }">{{ plan.status }}</p>

    <div v-if="busy" class="ac-row" role="status">
      {{ busy }}
      <button v-if="attempt" @click="cancel">取消授权</button>
    </div>
    <p v-if="error" role="alert" class="ac-warn">{{ error }} <a :href="usageUrl" target="_blank" rel="noopener noreferrer">管理用量 ↗</a></p>
    <p v-else-if="result" role="status">{{ result }}</p>

    <fieldset :disabled="disabled || !!busy">
      <div v-if="plan.profiles.length" class="ac-plan-controls">
        <label>账号与工作区
          <select v-model="choice">
            <option v-for="p in plan.profiles" :key="p.id" :value="p.id">
              {{ p.id === current?.id ? '当前' : p.connected ? '已连接' : '已断开' }} · {{ profileName(p) }}
            </option>
            <option :value="null">添加其他账号或工作区</option>
          </select>
        </label>
        <button v-if="selected?.connected && selected !== current" @click="act('正在切换账号…', () => select(choice!))">切换到此账号</button>
        <button v-if="current && selected === current" :aria-expanded="reauthorize" @click="reauthorize = !reauthorize">
          {{ reauthorize ? '返回用量设置' : '重新授权' }}
        </button>
        <button v-if="selected?.connected || selected?.can_revoke" @click="act('正在断开…', () => logout(choice!))">断开所选账号</button>
      </div>
      <p v-if="current && current !== selected" class="ac-amber">成功切换后将暂停套餐用量。未完成授权时保留当前连接。</p>
      <template v-if="!selected?.connected || reauthorize">
        <p v-if="reauthorize">重新授权会复用当前工作区注册。成功后需重新启用套餐用量。</p>
        <p>请使用自己的个人账号。公司付费账号需先确认公司允许。仅在 ChatGPT 官方页面登录，连接后读取模型列表，不会自动生成内容。</p>
        <div class="ac-row">
          <label class="ac-check"><input type="checkbox" v-model="consent" />我确认有权连接此账号并了解套餐用量</label>
          <button data-oai-siwc-button lang="en" :disabled="!consent" @click="act('正在准备授权…', signIn)">Continue with ChatGPT</button>
        </div>
      </template>
      <template v-if="current && selected === current && !reauthorize">
        <p v-if="!plan.catalog.length">请先刷新模型列表。仅显示当前账号可用的模型。</p>
        <div class="ac-plan-controls">
          <label>套餐每日上限（次）
            <select v-model="limit">
              <option v-for="n in 6" :key="n" :value="n">{{ n }}</option>
            </select>
          </label>
          <button class="ac-primary" :disabled="!plan.catalog.length || (!plan.paused && (!plan.available || limit === plan.daily_limit))" @click="act('正在保存…', () => usage(false))">
            {{ plan.paused ? '启用套餐用量' : '保存上限' }}
          </button>
          <button v-if="!plan.paused" @click="act('正在暂停…', () => usage(true))">暂停套餐用量</button>
        </div>
        <p>今日已使用 {{ plan.today }} 次{{ plan.paused ? '' : '，本机上限 ' + plan.daily_limit + ' 次' }}，按日本时间重置。请求失败也可能计入。实际套餐消耗以 ChatGPT 设置为准。</p>
        <p>暂停、换号、断开、重启服务或本机会话过期后，需重新允许使用套餐。</p>
        <div class="ac-plan-controls">
          <label>测试模型
            <select v-model="model" :disabled="!plan.catalog.length">
              <option disabled value="">{{ plan.catalog.length ? '选择模型，仅用于本次测试' : '尚无可用模型，请刷新' }}</option>
              <option v-for="m in plan.catalog" :key="m.slug" :value="m.slug">{{ m.display_name }} · {{ m.slug }}</option>
            </select>
          </label>
          <button @click="act('正在读取…', () => catalog(choice!))">刷新模型列表</button>
          <button :disabled="!model || !canUsePlan(plan) || capped(plan)" @click="act('正在测试，请勿重复提交…', test)">测试一次（消耗套餐）</button>
        </div>
      </template>
    </fieldset>
    <dialog ref="welcome" aria-labelledby="plan-welcome">
      <h2 id="plan-welcome">已连接 ChatGPT 套餐</h2>
      <p>启用后，获准的请求会使用此账号的套餐或已有 credits。可随时在 <a :href="usageUrl" target="_blank" rel="noopener noreferrer">ChatGPT 设置</a> 中管理用量。</p>
      <button class="ac-primary" @click="welcome?.close()">我知道了</button>
    </dialog>
  </section>
</template>

<style scoped>
.ac-plan { display:grid; grid-template-columns:minmax(0,1fr); gap:.55rem; border-bottom:1px solid #dce4de; padding-bottom:1rem; font-size:.93rem; overflow-wrap:anywhere; }
.ac-plan :is(h2,p) { margin:0; }
.ac-plan h2 { font-size:1.25rem; }
.ac-plan .ac-row { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.6rem; }
.ac-plan .ac-pill { font-size:.82rem; font-weight:600; border-radius:20px; padding:.22rem .65rem; vertical-align:middle; background:#e0f0e5; color:#16553f; }
.ac-plan .ac-amber { color:#90421d; }
.ac-plan .ac-warn { color:#802a1d; background:#ffeadf; padding:.65rem .85rem; border-radius:8px; }
.ac-plan fieldset { border:none; padding:0; margin:0; min-width:0; display:grid; grid-template-columns:minmax(0,1fr); gap:.55rem; }
.ac-plan button,.ac-plan select { color:inherit; border:1px solid #bdcdc3; background:white; border-radius:9px; min-height:40px; padding:.42rem .8rem; font:inherit; font-size:.92rem; }
.ac-plan select { display:block; width:100%; margin-top:.25rem; }
.ac-plan button { font-weight:600; }
.ac-plan button:disabled,.ac-plan select:disabled { cursor:default; color:#65736b; background:#eff2ef; border-color:transparent; }
.ac-plan button:enabled:hover { border-color:#175a44; background:#e0f0e5; }
.ac-plan button.ac-primary:enabled { color:white; background:#175a44; border-color:transparent; }
.ac-plan .ac-check { display:flex; align-items:center; gap:.5rem; }
.ac-plan input[type=checkbox] { margin:0; width:18px; height:18px; flex:none; accent-color:#175a44; }
.ac-plan-controls { display:flex; flex-wrap:wrap; align-items:end; gap:.6rem; margin-top:.35rem; }
.ac-plan-controls label { min-width:0; flex:1 1 14rem; font-weight:600; }
.ac-plan-controls select { font-weight:400; }
.ac-plan dialog { width:min(460px,96%); max-height:90dvh; border:0; background:white; color:inherit; padding:1.5rem; border-radius:16px; }
.ac-plan dialog::backdrop { background:#102d26a6; }
.ac-plan dialog p { margin-block:1rem; }
.ac-plan button[data-oai-siwc-button]:enabled { background:#111; color:white; border-radius:24px; padding-inline:1.2rem; }
@media (max-width:540px) {
  .ac-plan-controls label { flex-basis:100%; }
}
</style>
