<script setup lang="ts">
import { ref, computed } from 'vue'
import { useApi } from '../../session'
import ModelPanel from './ModelPanel.vue'
import HubIcon from '../../HubIcon.vue'
import Personal from './Personal.vue'
const personal = ref(false)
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
    else error.value = data.detail || '免费额度或服务暂不可用，请稍后刷新。'
  } catch {
    error.value = '无法确认回答，可能已占用本次额度。不会自动重试。'
  } finally {
    sending.value = false
  }
}
</script>
<template>
  <ModelPanel
    :title="personal ? '个人 API' : '问问 Gemma 4'"
    :caption="personal ? '按供应商用量计费' : 'Cloudflare Workers AI'"
  >
    <div class="switcher" role="group" aria-label="问答方式">
      <button :aria-pressed="!personal" @click="personal = false">内置 Gemma</button>
      <button :aria-pressed="personal" @click="personal = true">个人 API</button>
    </div>
    <Personal v-if="personal" />
    <template v-else>
      <section class="model-card">
        <form @submit.prevent="send">
          <label for="question">你的问题</label>
          <p id="privacy">
            26B A4B · 免费额度。仅发送本次问题，本站不保存问答。请勿输入隐私或凭据，回答可能有误。
          </p>
          <textarea
            id="question"
            v-model="question"
            rows="4"
            :readonly="sending"
            :aria-invalid="size > 900"
            aria-describedby="privacy bytes"
            placeholder="例如，请用三个例句说明「は」和「が」的区别。"
          ></textarea>
          <div class="actions">
            <small id="bytes" :class="{ over: size > 900 }">
              {{ size }} / 900 字节{{ size > 900 ? '，请缩短问题' : '' }}
            </small>
            <button class="primary" :disabled="sending || !question.trim() || size > 900">
              {{ sending ? '正在回答…' : '发送问题' }}<HubIcon name="arrow" />
            </button>
          </div>
        </form>
        <p v-if="error" role="alert">{{ error }}</p>
        <article v-else-if="answer" aria-live="polite" class="answer">{{ answer }}</article>
        <div v-else class="empty" role="status">
          <HubIcon name="ai" />
          {{ sending ? '问题已发送，正在等待回答…' : '发送问题后，回答会显示在这里。' }}
        </div>
      </section>
      <p class="quota">
        每 20 秒一次，每人每天 10 次，全站每天 100 次。UTC
        零点重置，额度用完即停止。游戏不会调用云模型。
      </p>
    </template>
  </ModelPanel>
</template>
<style scoped>
.switcher {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 0.3rem;
  border-radius: 15px;
  background: #d2e4f8;
  border: 1px solid var(--hub-border);
}
.switcher button {
  justify-content: center;
  background: transparent;
  border-color: transparent;
  color: var(--hub-secondary);
}
.switcher button[aria-pressed='true'] {
  background: white;
  box-shadow: 0 3px 10px #395d961a;
  color: var(--hub-accent);
}
label {
  font-size: 1.16rem;
}
#privacy {
  margin: 0.4rem 0 1rem;
  color: var(--hub-muted);
}
.actions,
.empty,
button {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}
.actions {
  justify-content: space-between;
  margin: 1rem 0 0;
}
small,
.quota {
  color: var(--hub-muted);
  font-size: 0.88rem;
}
.actions button {
  flex: none;
  padding-inline: 1.15rem;
}
.over {
  color: #a22542;
  font-weight: 600;
}
form textarea[aria-invalid='true'] {
  border-color: #b02f4e;
}
.model-card form + :is([role], .answer) {
  margin-top: 1rem;
}
.model-card .empty {
  justify-content: center;
  background: #eff4ff;
  color: var(--hub-muted);
  font-size: 0.9rem;
}
.empty .hub-icon {
  color: #6149ba;
}
.answer {
  border: 1px solid #cdd9f4;
}
.quota {
  margin: 0 0.6rem;
  line-height: 1.8;
}
@media (max-width: 480px) {
  .actions button {
    padding-inline: 0.9rem;
  }
  .model-card .empty {
    font-size: 0.85rem;
    padding-inline: 0.6rem;
  }
}
</style>
