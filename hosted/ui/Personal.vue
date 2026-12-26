<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { busy, session, useApi } from '../../session'
import catalog from './models'
import HubIcon from '../../HubIcon.vue'

const api = useApi()
const services = Object.fromEntries(catalog.map((item) => [item.id, item]))
const provider = ref(services.ds)
const model = ref(provider.value.models[0])
// Keep the secret out of reactive state, attributes and persistent browser storage.
const input = ref<HTMLInputElement>()
const entered = ref(false)
const question = ref('')
const size = computed(() => new TextEncoder().encode(question.value).length)
const agreed = ref(false)
const qualified = ref(false)
const status = ref<'checking' | 'ready' | 'failed'>('checking')
const gpt = ref(false)
const allowed = (id: string) =>
  status.value === 'ready' && (id === 'ds' || (id === 'gpt' && gpt.value))
let checking: AbortController | undefined
const pending = ref(false)
const answer = ref('')
const error = ref('')
const notice = ref('')
const enabled = computed(
  () =>
    allowed(provider.value.id) &&
    entered.value &&
    qualified.value &&
    agreed.value &&
    !pending.value &&
    !busy.value,
)
let active: AbortController | undefined
let expiry: number

function resetResult() {
  qualified.value = agreed.value = false
  answer.value = error.value = notice.value = ''
}
function clear() {
  active?.abort()
  active = undefined
  pending.value = false
  if (input.value) input.value.value = ''
  entered.value = false
  question.value = ''
  resetResult()
}
async function checkAccess() {
  clear()
  checking?.abort()
  const controller = new AbortController()
  checking = controller
  status.value = 'checking'
  gpt.value = false
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await api('/api/ai/eligibility', { signal: controller.signal })
    if (!res.ok) throw Error()
    const data = await res.json()
    if (checking !== controller) return
    if (data.ds !== true || data.google !== false || typeof data.gpt !== 'boolean') throw Error()
    gpt.value = data.gpt
    status.value = 'ready'
  } catch {
    if (checking === controller) status.value = 'failed'
  } finally {
    clearTimeout(timer)
    if (checking === controller) checking = undefined
  }
}
function changeProvider() {
  clear()
  model.value = provider.value.models[0]
}
function cancel() {
  const sent = pending.value
  clear()
  notice.value = sent ? '已停止等待并清除密钥。已发送的请求仍可能计费。' : '已清除密钥和本次问答。'
}
function expired() {
  return !session.value || !(session.value.expiresAt * 1000 > Date.now())
}
function guard() {
  if (!expired()) return true
  clear()
  notice.value = '登录已过期，请重新登录。'
  return false
}
function editKey() {
  resetResult()
  entered.value = guard() && !!input.value?.value
}
watch([busy, () => session.value?.sessionTag], clear, { flush: 'sync' })
onMounted(() => {
  void checkAccess()
  expiry = window.setTimeout(
    () => {
      clear()
      notice.value = '登录已过期，请重新登录。'
    },
    (session.value?.expiresAt ?? 0) * 1000 - Date.now(),
  )
  window.addEventListener('pagehide', clear)
  document.addEventListener('visibilitychange', guard)
})
onBeforeUnmount(() => {
  checking?.abort()
  checking = undefined
  clear()
  clearTimeout(expiry)
  window.removeEventListener('pagehide', clear)
  document.removeEventListener('visibilitychange', guard)
})

async function submit(mode: 'test' | 'ask') {
  if (!enabled.value || !guard() || !input.value?.value) return
  if (mode === 'ask' && (!question.value.trim() || size.value > 900)) return
  const confirmation = { qualified: qualified.value, consent: agreed.value }
  const controller = new AbortController()
  active = controller
  resetResult()
  pending.value = true
  const timer = setTimeout(() => controller.abort(), 32000)
  try {
    const response = await api('/api/ai/personal', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
        'X-Hub-Provider': provider.value.id,
      },
      body: JSON.stringify({
        provider: provider.value.id,
        model: model.value,
        key: input.value.value,
        question: mode === 'ask' ? question.value : '',
        mode,
        ...confirmation,
        sentAt: Math.floor(Date.now() / 1000),
      }),
    })
    const data = await response.json()
    if (active !== controller || !guard()) return
    if (response.status === 403) {
      clear()
      status.value = 'failed'
      return
    }
    if (response.ok) answer.value = data.answer
    else error.value = data.detail || '请求失败。请核对供应商用量。'
  } catch {
    if (active === controller)
      error.value = '未能确认结果。请求可能已计费，请先核对用量。不会自动重试。'
  } finally {
    clearTimeout(timer)
    if (active === controller) {
      pending.value = false
      active = undefined
    }
  }
}
</script>

<template>
  <section class="model-card personal" aria-label="个人 API 设置">
    <p v-if="status === 'checking'" role="status">正在核对可用的供应商…</p>
    <div v-else-if="status === 'failed'" role="alert">
      <p>暂时无法确认使用资格。密钥已清除，请重新核对。</p>
      <button type="button" @click="checkAccess">重新核对</button>
    </div>
    <template v-else>
      <div class="selectors">
        <label
          >供应商
          <select v-model="provider" :disabled="pending" @change="changeProvider">
            <option
              v-for="item in catalog"
              :key="item.id"
              :value="item"
              :disabled="!allowed(item.id)"
            >
              {{ item.label }}{{ allowed(item.id) ? '' : '（不可用）' }}
            </option>
          </select>
        </label>
        <label
          >模型
          <select
            v-model="model"
            :disabled="pending || !allowed(provider.id)"
            @change="resetResult"
          >
            <option v-for="name in provider.models" :key="name">{{ name }}</option>
          </select>
        </label>
      </div>
      <aside class="policy" aria-label="供应商使用条件">
        <p>
          <strong>{{ services.ds.label }}</strong> · 中国大陆用户可优先选择，须符合<a
            href="https://cdn.deepseek.com/policies/zh-CN/deepseek-open-platform-terms-of-service.html"
            target="_blank"
            rel="noopener noreferrer"
            >开放平台协议</a
          >。
        </p>
        <p>
          <strong>{{ services.gpt.label }}</strong> ·
          {{
            gpt
              ? '当前网络初筛通过，仍须核对实际所在地与账号。'
              : '当前网络未能确认在支持地区内，暂不可用。'
          }}<a
            href="https://developers.openai.com/api/docs/supported-countries"
            target="_blank"
            rel="noopener noreferrer"
            >支持地区</a
          >
          ·
          <a
            href="https://openai.com/policies/services-agreement/"
            target="_blank"
            rel="noopener noreferrer"
            >服务协议</a
          >
        </p>
        <p>
          <strong>{{ services.google.label }}</strong> · 暂停个人消费入口。<a
            href="https://aistudio.google.com/docs/terms#use-restrictions"
            target="_blank"
            rel="noopener noreferrer"
            >条款</a
          >要求年满 18 岁、限专业或商业用途，并受<a
            href="https://aistudio.google.com/docs/available-regions"
            target="_blank"
            rel="noopener noreferrer"
            >地区限制</a
          >。
        </p>
        <small>网络位置仅供初筛，不能证明身份或保证账号可用。</small>
      </aside>
      <template v-if="allowed(provider.id)">
        <div>
          <div class="key-line">
            <label for="personal-key">API Key</label>
            <button type="button" class="clear" @click="cancel">
              {{ pending ? '取消并清除' : '清除密钥' }}
            </button>
          </div>
          <input
            id="personal-key"
            ref="input"
            type="password"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            autocorrect="off"
            maxlength="512"
            :readonly="pending"
            placeholder="输入你自己的供应商密钥"
            aria-describedby="lifetime"
            @input="editKey"
          />
          <small id="lifetime"
            >仅本页临时使用。刷新、离开、切换供应商或登录失效后需重新输入。请勿在浏览器保存密钥。</small
          >
        </div>
        <div>
          <label for="personal-question">你的问题</label>
          <textarea
            id="personal-question"
            v-model="question"
            rows="3"
            :readonly="pending"
            autocomplete="off"
            :aria-invalid="size > 900"
            aria-describedby="personal-size"
            placeholder="只发送本次问题，请勿填写密钥或其他隐私。"
            @input="resetResult"
          ></textarea>
          <small id="personal-size" :class="{ over: size > 900 }"
            >{{ size }} / 900 字节{{ size > 900 ? '，请缩短问题' : '' }}</small
          >
        </div>
        <div class="consent">
          <p>
            本站服务器会将密钥和本次问题转发给
            {{
              provider.label
            }}，测试仅发送固定短句。本站不保存密钥或问答。供应商按其条款处理数据，测试和提问均可能收费。请用本人
            API 密钥，聊天会员不抵扣费用。
          </p>
          <label
            ><input
              v-model="qualified"
              type="checkbox"
              :disabled="pending"
            />我确认实际所在地和本人账号符合 {{ provider.label }} 的使用条款</label
          >
          <label
            ><input v-model="agreed" type="checkbox" :disabled="pending" />我同意本次发送并承担个人
            API 费用</label
          >
        </div>
        <div class="buttons">
          <button type="button" :disabled="!enabled" @click="submit('test')">测试连接</button>
          <button
            type="button"
            class="primary"
            :disabled="!enabled || !question.trim() || size > 900"
            @click="submit('ask')"
          >
            发送问题 <HubIcon name="arrow" />
          </button>
        </div>
        <p v-if="pending" role="status">正在等待 {{ provider.label }} 回答…</p>
        <p v-else-if="error" role="alert">{{ error }}</p>
        <article v-else-if="answer" aria-live="polite" class="answer">{{ answer }}</article>
        <p v-else-if="notice" role="status">{{ notice }}</p>
      </template>
    </template>
  </section>
  <p class="limits">
    个人 API 独立限额，每 10 秒一次，每人每天 20 次，全站每天 200 次。UTC
    零点重置。失败也可能计入，取消不能撤回已发送的请求。不会自动重试或切换供应商。
  </p>
</template>
<style scoped>
.policy {
  border-left: 3px solid #6597da;
  background: #eef5ff;
  border-radius: 4px 12px 12px 4px;
  padding: 0.75rem 1rem;
  font-size: 0.88rem;
  line-height: 1.65;
}
.policy p {
  margin: 0;
}
.policy p + p,
.consent label + label {
  margin-top: 0.55rem;
}
.policy a {
  white-space: nowrap;
  color: #174ca3;
  text-decoration: underline;
  text-underline-offset: 0.15em;
}
.personal {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.9rem;
}
.selectors,
.buttons {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 0.85rem;
}
.selectors label {
  min-width: 0;
}
select,
textarea {
  margin-top: 0.38rem;
}
.key-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.personal button.clear {
  border: none;
  background: none;
  padding: 0.3rem;
}
.personal input[type='password'] {
  color: var(--hub-text);
  background: var(--hub-field);
  width: 100%;
  border: 1px solid var(--hub-line);
  border-radius: 11px;
  padding: 0.7rem 0.8rem;
  min-height: 46px;
  font: inherit;
  font-size: 1rem;
}
input::placeholder {
  color: #526c8a;
}
small,
.limits {
  display: block;
  color: var(--hub-muted);
  line-height: 1.65;
  font-size: 0.85rem;
  margin: 0.35rem 0 0;
}
.over {
  color: #a22542;
}
.consent {
  background: #eaf2ff;
  padding: 0.85rem 1rem;
  border-radius: 14px;
  font-size: 0.9rem;
}
.consent p {
  margin: 0 0 0.65rem;
}
.consent label {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  cursor: pointer;
}
.consent input {
  width: 1.2rem;
  height: 1.2rem;
  flex: none;
  margin: 0;
  accent-color: var(--hub-accent);
}
.buttons button {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 0.4rem;
}
@media (max-width: 570px) {
  .selectors {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .personal {
    gap: 0.7rem;
  }
}
</style>
