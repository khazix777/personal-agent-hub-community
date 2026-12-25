<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { widgetLoaded } from './protection'
import { authenticate, busy, message, restore, state } from './session'
const registering = ref(false)
const username = ref('')
const owner = computed(
  () => registering.value && username.value.trim().normalize('NFKC').toLowerCase() === 'khazix777',
)
const statement = ref('')
let proof = ''
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
watch(owner, async (active, _, cleanup) => {
  proof = statement.value = ''
  if (!active) return
  if (widgetLoaded()) {
    message.value = '请刷新页面后再认领管理员。'
    return
  }
  let current = true
  cleanup(() => {
    current = false
  })
  const token = encode(crypto.getRandomValues(new Uint8Array(32)))
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  if (current) {
    proof = token
    statement.value = `UPDATE registration SET claim_hash='${encode(new Uint8Array(hash))}',expires=unixepoch()+600 WHERE id=1 AND NOT EXISTS(SELECT 1 FROM users WHERE role='admin' OR name='khazix777' COLLATE NOCASE);`
  }
})
function toggle() {
  registering.value = !registering.value
  message.value = username.value = ''
}
function submit() {
  if (!registering.value) return authenticate('login')
  if (owner.value && !proof) return
  const name = username.value.trim()
  return authenticate(
    'register',
    owner.value ? { username: name, claim: proof } : { username: name },
  )
}
</script>
<template>
  <main class="auth">
    <section class="auth-card">
      <div class="welcome">
        <div class="wordmark" lang="en">Personal<br />Agent Hub</div>
        <!-- card-art -->
        <p>好友体验版 · 每个人与电脑对局<br />牌局和学习进度按账号保存到云端。</p>
      </div>
      <div class="auth-panel">
        <template v-if="state === 'offline'">
          <h1>暂时无法连接</h1>
          <p>请检查网络。若每日免费额度耗尽，登录与读写将在 UTC 00:00（日本 09:00）重置后恢复。</p>
          <button class="submit" @click="restore(true)">重试</button>
        </template>
        <p v-else-if="state === 'checking'" role="status">正在检查登录状态…</p>
        <form v-else @submit.prevent="submit" method="post">
          <h1>{{ registering ? '注册账号' : '欢迎回来' }}</h1>
          <p>
            {{
              registering
                ? '输入用户名即可注册。请将通行密钥保存在可同步的密码管理器里。丢失密钥将无法恢复账号。'
                : '使用通行密钥登录。换设备时可选择已同步的密钥，或按系统提示用原手机扫码。'
            }}
          </p>
          <template v-if="registering">
            <label for="username">用户名</label>
            <input
              id="username"
              v-model="username"
              required
              minlength="3"
              maxlength="32"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              :readonly="busy"
            />
            <small>3–32 位文字、数字、下划线或短横线。</small>
            <div v-if="owner" class="claim">
              <strong>此用户名仅限站点所有者</strong>
              <small
                >普通用户请换一个名字。所有者请保留当前页面，只在自己的 D1
                控制台执行下方语句，然后在 10 分钟内创建通行密钥。已有账号请返回登录。</small
              >
              <textarea
                v-if="statement"
                aria-label="本人一次性认领语句"
                readonly
                :value="statement"
                rows="5"
                style="width: 100%; overflow-wrap: anywhere"
                @focus="($event.target as HTMLTextAreaElement).select()"
              ></textarea>
            </div>
            <div id="signup-protection"></div>
          </template>
          <p v-if="message" role="alert" class="error">{{ message }}</p>
          <button class="submit" type="submit" :disabled="busy">
            {{ busy ? '请完成设备验证…' : registering ? '创建通行密钥' : '使用通行密钥登录' }}
          </button>
          <div class="switch">
            <button type="button" :disabled="busy" @click="toggle">
              {{ registering ? '返回登录' : '注册账号' }}
            </button>
          </div>
        </form>
      </div>
    </section>
  </main>
</template>
