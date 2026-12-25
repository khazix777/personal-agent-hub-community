<script setup lang="ts">
import { ref } from 'vue'
import { authenticate, busy, message, restore, state } from './session'
const registering = ref(false),
  username = ref(''),
  invite = ref('')
function toggle() {
  registering.value = !registering.value
  message.value = invite.value = ''
}
function submit() {
  return registering.value
    ? authenticate('register', { username: username.value.trim(), invite: invite.value.trim() })
    : authenticate('login')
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
                ? '用个人或共享邀请码加入。请将通行密钥保存在可同步的密码管理器里。丢失密钥将无法恢复账号。'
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
              :readonly="busy"
            />
            <small>3–32 位文字、数字、下划线或短横线。</small>
            <label for="invite">邀请码</label>
            <input
              id="invite"
              v-model="invite"
              type="password"
              autocomplete="off"
              required
              :readonly="busy"
            />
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
