<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { failure, inbox, path, useSocial } from './social'
const router = useRouter(),
  dialog = ref<HTMLDialogElement>(),
  capacity = ref(6),
  busy = ref(false),
  error = ref('')
const { send, sync } = useSocial()
function enter() {
  dialog.value?.close()
  window.dispatchEvent(new Event('friend-table'))
  void router.push(path)
}
function open() {
  if (inbox.value?.inRoom) enter()
  else {
    error.value = ''
    dialog.value?.showModal()
  }
}
async function create() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await send('table', { action: 'create', capacity: capacity.value })
    if (inbox.value) inbox.value.inRoom = true
    enter()
  } catch (e) {
    error.value = failure(e)
    await sync().catch(() => {})
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="launch">
    <div>
      <small>FRIENDS</small>
      <h2>好友牌桌</h2>
      <p>邀请好友入座，搭配不同牌风的 AI。</p>
    </div>
    <button @click="open">
      {{ inbox?.inRoom ? '返回好友桌' : '创建房间' }} <span aria-hidden="true">→</span>
    </button>
  </div>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="create-title" @cancel="busy && $event.preventDefault()">
      <header>
        <h2 id="create-title">创建好友房间</h2>
        <button @click="dialog?.close()" :disabled="busy" aria-label="关闭设置">×</button>
      </header>
      <div class="mini" aria-hidden="true">
        <div
          v-for="n in capacity"
          :key="n"
          :class="{ me: n === 1 }"
          :style="{
            left: 50 - 46 * Math.sin(((n - 1) * 2 * Math.PI) / capacity) + '%',
            top: 50 + 44 * Math.cos(((n - 1) * 2 * Math.PI) / capacity) + '%',
          }"
        >
          {{ n === 1 ? '你' : '+' }}
        </div>
        <strong>{{ capacity }} 席</strong>
      </div>
      <fieldset :disabled="busy">
        <legend>房间容量（含你自己）</legend>
        <div class="sizes">
          <label v-for="n in [4, 5, 6, 7, 8]" :key="n" :class="{ chosen: capacity === n }"
            ><input
              type="radio"
              name="capacity"
              v-model="capacity"
              :value="n"
              :aria-label="n + ' 席'"
            />{{ n }}</label
          >
        </div>
      </fieldset>
      <p>你将坐在第 1 席。开局时撤回未答复的邀请，不足 4 人只补到 4 人。</p>
      <p>每席 500 枚虚拟筹码，余额留在原席。与单机钱包独立，无充值和提现。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="create" :disabled="busy" @click="inbox?.inRoom ? enter() : create()">
        {{ inbox?.inRoom ? '返回好友桌' : '创建并入座' }}
      </button>
    </dialog>
  </Teleport>
</template>
<style scoped>
.launch {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: flex;
  gap: 0.8rem;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1.7rem;
  padding: clamp(1rem, 3vw, 1.65rem);
  border-radius: 22px;
  color: white;
  background:
    radial-gradient(ellipse at 83% 0%, #248983, transparent 64%),
    linear-gradient(110deg, #163968, #15575d);
  box-shadow: var(--hub-shadow);
}
.launch::before {
  content: '';
  position: absolute;
  inset: -130% 2% -130% 50%;
  border: 2px solid #c9f9df33;
  border-radius: 50%;
  transform: rotate(20deg);
  box-shadow:
    0 0 0 18px #a6fff90c,
    0 0 0 55px #a6fff912;
  z-index: -1;
}
.launch small {
  font-size: 0.69rem;
  color: #a7f4e3;
  letter-spacing: 0.19em;
  font-weight: bold;
}
h2 {
  font-size: 1.42rem;
  margin: 0.1rem 0;
}
p {
  font-size: 0.9rem;
  line-height: 1.6;
  color: var(--hub-muted);
  margin: 0.65rem 0;
}
.launch p {
  color: #e0f5ff;
  margin: 0;
}
button {
  border: 0;
  border-radius: 13px;
  min-height: 44px;
  white-space: nowrap;
  font-weight: 650;
}
.launch button {
  padding: 0.65rem 1rem;
  background: #d8ffef;
  color: #134b50;
}
dialog {
  width: min(92vw, 425px);
  max-height: 92dvh;
  background: linear-gradient(145deg, #fafdff, #e8f3ff);
  border: 1px solid #fff;
  border-radius: 24px;
  padding: clamp(1rem, 4vw, 1.65rem);
  color: var(--hub-text);
  box-shadow: 0 32px 100px #152c5266;
}
dialog::backdrop {
  background: #0d254e73;
  backdrop-filter: blur(5px);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
header button {
  font-size: 1.3rem;
  background: #e3edf7;
  line-height: 1;
  width: 44px;
}
.mini {
  width: 78%;
  max-width: 268px;
  height: 132px;
  display: grid;
  place-items: center;
  position: relative;
  margin: 28px auto;
  background: radial-gradient(#287b6b, #124b49);
  border: 5px solid #274758;
  border-radius: 100px;
  box-shadow:
    0 10px 22px #0f304739,
    inset 0 0 0 2px #7cb9a6;
  color: #fff7d9;
}
.mini div {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 31px;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  background: #f5ffff;
  color: #225d58;
  border-radius: 50%;
  box-shadow: 0 2px 10px #062c4240;
  font-size: 1.1rem;
}
.mini .me {
  background: #ffe0a0;
  font-size: 0.83rem;
  font-weight: bold;
}
fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  font-weight: 600;
}
.sizes {
  display: flex;
  gap: 0.45rem;
  margin: 0.45rem 0 1rem;
}
.sizes label {
  position: relative;
  display: grid;
  flex: 1;
  place-items: center;
  background: #fff;
  border-radius: 12px;
  min-height: 44px;
  border: 1px solid var(--hub-border);
}
.sizes input {
  position: absolute;
  inset: 0;
  opacity: 0;
  margin: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.sizes label:focus-within {
  outline: 3px solid #df8c13;
}
.sizes .chosen,
.create {
  color: white;
  background: var(--hub-fill);
  border-color: transparent;
}
.create {
  width: 100%;
  margin-top: 0.4rem;
}
[role='alert'] {
  color: #99323d;
}
@media (max-width: 480px) {
  .launch p {
    font-size: 0.8rem;
  }
  .launch button {
    padding: 0.5rem 0.72rem;
    font-size: 0.9rem;
  }
  .launch h2 {
    font-size: 1.2rem;
  }
}
</style>
