<script setup lang="ts">
import { ref } from 'vue'
import AccessPanel from './AccessPanel.vue'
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
  <AccessPanel :registering="registering">
    <template v-if="state === 'offline'">
      <h1 role="status">服务不可用</h1>
      <p>请确认本机后端已启动。</p>
      <button class="submit" @click="restore(true)">重试</button>
    </template>
    <p v-else-if="state === 'checking'" role="status">正在检查登录状态…</p>
    <form v-else method="post" @submit.prevent="submit">
      <h1>{{ registering ? '注册账号' : '欢迎回来' }}</h1>
      <p>{{ registering ? '创建个人账号，应用数据按账号独立保存在本机。' : '使用本机账号进入你的工作空间。' }}</p>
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
  </AccessPanel>
</template>
