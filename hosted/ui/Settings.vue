<script setup lang="ts">
import { ref, computed } from 'vue'
import { useApi } from '../../session'
const api = useApi()
const question = ref(''),
  answer = ref(''),
  error = ref(''),
  sending = ref(false)
const size = computed(() => new TextEncoder().encode(question.value).length)
async function send() {
  if (sending.value || !question.value.trim() || size.value > 900) return
  sending.value = true
  error.value = answer.value = ''
  try {
    const res = await api('/api/ai/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: question.value }),
      signal: AbortSignal.timeout(60000),
    })
    const data = await res.json()
    if (res.ok) answer.value = data.answer
    else error.value = data.detail
  } catch {
    error.value = '无法确认回答，可能已占用本次额度。不会自动重试。'
  } finally {
    sending.value = false
  }
}
</script>
<template>
  <section class="detail">
    <span class="status">Cloudflare Workers AI · 免费额度</span>
    <h1>问问 Gemma 4</h1>
    <p>26B A4B · 每次只把下方问题发给云模型。本站不保存问答，请勿输入隐私或凭据。回答可能有误。</p>
    <form @submit.prevent="send">
      <label for="question">你的问题</label>
      <textarea
        id="question"
        v-model="question"
        rows="5"
        :readonly="sending"
        placeholder="例如，请用三个例句说明「は」和「が」的区别。"
      ></textarea>
      <div>
        <small>{{ size }} / 900 字节</small>
        <button :disabled="sending || !question.trim() || size > 900">
          {{ sending ? '正在回答…' : '发送问题' }}
        </button>
      </div>
    </form>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <article v-if="answer" aria-live="polite">{{ answer }}</article>
    <p>
      每 20 秒一次，每人每天 10 次，全站每天 100 次。UTC 零点重置，额度用完即停止。游戏不会调用云模型。
    </p>
  </section>
</template>
<style scoped>
section {
  max-width: 42rem;
  margin: auto;
}
h1 {
  font-size: 2rem;
}
textarea {
  width: 100%;
  font: inherit;
  padding: 0.75rem;
  border: 1px solid #8b9c91;
  border-radius: 0.5rem;
  resize: vertical;
}
form div {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
button {
  background: #174735;
  color: white;
}
button:disabled {
  opacity: 0.55;
}
article,
p {
  margin: 1.2rem 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
article,
.error {
  padding: 1rem;
}
p {
  font-size: 0.94rem;
}
</style>
