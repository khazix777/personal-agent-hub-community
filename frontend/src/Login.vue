<script setup lang="ts">
import { ref } from 'vue'
import { authenticate, busy, message, restore, state } from './session'

const registering = ref(false)
const username = ref('')
const password = ref('')
const confirmation = ref('')

function switchMode() {
  registering.value = !registering.value
  message.value = password.value = confirmation.value = ''
}

async function submit() {
  if (busy.value) return
  if (registering.value && password.value !== confirmation.value) {
    message.value = '两次输入的密码不一致。'
    return
  }
  await authenticate(registering.value ? 'register' : 'login', {
    username: username.value, password: password.value
  })
  password.value = confirmation.value = ''
}
</script>

<template>
  <main class="auth">
    <section class="auth-card">
      <div class="welcome">
        <div class="wordmark" lang="en">Personal<br>Agent Hub</div>
        <svg class="card-art" viewBox="0 0 320 218" fill="none" aria-hidden="true">
          <g transform="translate(74 50) rotate(-19 56 78)">
            <rect width="112" height="156" rx="11" fill="#285844" stroke="#bfce9e" />
            <rect x="7" y="7" width="98" height="142" rx="6" stroke="#bfce9e" />
            <path d="M21 13l7 10-7 10-7-10z" fill="#edbe7f" />
          </g>
          <g transform="translate(142 18) rotate(12 56 78)">
            <rect width="112" height="156" rx="11" fill="#faf6e8" />
            <rect x="6" y="6" width="100" height="144" rx="7" stroke="#adb29b" />
            <g fill="#194d3b">
              <text x="12" y="30" font-family="Georgia, serif" font-size="23">A</text>
              <text x="12" y="30" font-family="Georgia, serif" font-size="23" transform="rotate(180 56 78)">A</text>
              <path d="M56 46C47 61 30 68 30 81a14 14 0 0023 11q-1 10-8 16h22q-7-6-8-16a14 14 0 0023-11c0-13-17-20-26-35Z" />
            </g>
          </g>
          <g stroke="#e7c484" stroke-width="1.5">
            <path d="M70 12q0 15 12 15-12 0-12 15 0-15-12-15 12 0 12-15Zm200 130q0 19 14 19-14 0-14 19 0-19-14-19 14 0 14-19Z" />
            <circle cx="42" cy="58" r="3" /><circle cx="285" cy="118" r="3" />
          </g>
        </svg>
        <p>账号和牌局保存在本机。</p>
      </div>
      <div class="auth-panel">
        <template v-if="state === 'offline'">
          <h1 role="status">服务不可用</h1>
          <p>请确认本机后端已启动。</p>
          <button class="submit" @click="restore(true)">重试</button>
        </template>
        <p v-else-if="state === 'checking'" role="status">正在检查登录状态…</p>
        <form v-else method="post" @submit.prevent="submit">
          <h1>{{ registering ? '注册账号' : '欢迎回来' }}</h1>
          <p>{{ registering ? '注册后即可玩德州扑克和合约桥牌。牌局按账号独立保存。' : '使用本机账号登录。' }}</p>
          <label for="username">用户名</label>
          <input id="username" v-model="username" name="username" autocomplete="username" required
            autocapitalize="none" spellcheck="false" :readonly="busy" :aria-describedby="registering ? 'name-hint' : undefined">
          <small v-if="registering" id="name-hint">3–32 位，可用文字、数字、下划线或短横线。</small>
          <label for="password">密码</label>
          <input id="password" v-model="password" name="password" type="password" required :disabled="busy"
            :autocomplete="registering ? 'new-password' : 'current-password'" :aria-describedby="registering ? 'pass-hint' : undefined">
          <template v-if="registering">
            <small id="pass-hint">12–128 位，建议使用独立的长密码。</small>
            <label for="confirmation">确认密码</label>
            <input id="confirmation" name="confirmation" v-model="confirmation" type="password" autocomplete="new-password" required :disabled="busy">
          </template>
          <p v-if="message" class="error" role="alert">{{ message }}</p>
          <button class="submit" type="submit" :disabled="busy">
            {{ busy ? '请稍候…' : registering ? '注册' : '登录' }}
          </button>
          <div class="switch">
            {{ registering ? '已有账号？' : '还没有账号？' }}
            <button type="button" :disabled="busy" @click="switchMode">{{ registering ? '返回登录' : '注册账号' }}</button>
          </div>
        </form>
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth { width:min(900px,100% - 32px); min-height:100dvh; display:grid; align-content:center; padding-block:2rem; }
.auth-card { display:grid; grid-template-columns: .95fr 1.05fr; background:#fffef9; border-radius:22px; overflow:hidden; box-shadow:0 16px 64px #183c3114, 0 0 0 1px #183c3115; }
.welcome { display:flex; flex-direction:column; justify-content:space-between; gap:2rem; background:radial-gradient(ellipse at 45% 60%,#2c604a,#133c31 70%); color:#faf6e8; padding:clamp(2rem,5vw,3.5rem); }
.wordmark { font:bold clamp(2.6rem,5.6vw,4rem)/1 Georgia, serif; letter-spacing:-.045em; }
.card-art { width:100%; max-width:320px; align-self:center; }
.welcome p { margin:0; color:#d2e2cb; font-size:.95rem; }
.auth-panel { min-width:0; align-self:center; padding:clamp(2rem,5.4vw,4rem); }
.auth-panel h1 { margin-bottom:.5rem; font-size:2rem; }
.auth-panel p:not(.error), small, .switch { color:#53695e; }
.auth-panel p:not(.error) { margin-bottom:1.65rem; }
label, small { display:block; font-size:.875rem; }
label { margin:1rem 0 .35rem; font-weight:650; }
small { margin-top:.3rem; font-size:.8rem; }
input, .submit { font:inherit; width:100%; min-height:48px; padding:.5rem .8rem; border:1px solid #a8b6ad; border-radius:8px; color:inherit; }
input:focus { border-color:#195540; }
.error { margin:1rem 0 0; padding:.5rem .75rem; border-radius:6px; font-size:.9rem; }
.submit { background:#174735; border:none; color:white; margin-top:1.6rem; font-weight:650; }
.submit:hover:enabled { background:#236249; }
.switch { margin-top:1rem; font-size:.925rem; text-align:center; }
.switch button { background:transparent; border:0; min-height:44px; padding:0 .15rem; color:#185745; text-decoration:underline; text-underline-offset:.26em; }
button:disabled { opacity:.7; cursor:wait; }
@media (max-width:700px) {
  .auth { padding-block:1rem; max-width:450px; }
  .auth-card { grid-template-columns:minmax(0,1fr); border-radius:16px; }
  .welcome { position:relative; gap:.6rem; padding:1.4rem; }
  .wordmark { font-size:clamp(1.7rem,7.5vw,2.2rem); }
  .welcome p { font-size:.8rem; }
  .card-art { position:absolute; width:38%; top:10%; right:1%; }
  .auth-panel { padding:1.6rem 1.4rem 1.1rem; }
  .auth-panel h1 { font-size:1.6rem; }
  .auth-panel p:not(.error) { margin-bottom:.8rem; }
}
</style>
