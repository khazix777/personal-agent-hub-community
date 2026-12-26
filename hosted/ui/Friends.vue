<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Chat from './Chat.vue'
import { openChat } from './social'
import {
  failure,
  friends,
  inbox,
  notifications,
  path,
  useSocial,
  type Contact,
  type Invite,
} from './social'
const { send, sync } = useSocial()
const router = useRouter()
const modal = ref<HTMLDialogElement>(),
  busy = ref(false),
  error = ref(''),
  query = ref(''),
  result = ref<Contact>(),
  notice = ref('')
const by = (s: string) => computed(() => inbox.value?.links.filter((x) => x.status === s) ?? [])
const received = by('received'),
  sent = by('sent'),
  blocked = by('blocked')
const confirm = ref<{ person: Contact; action: string }>()
let timer: number,
  disposed = false,
  updating = false
async function update() {
  window.clearTimeout(timer)
  if (disposed || document.hidden || updating) return
  updating = true
  try {
    await sync()
    error.value = ''
  } catch (e) {
    error.value = failure(e)
  } finally {
    updating = false
  }
  if (!disposed && !document.hidden)
    timer = window.setTimeout(update, error.value ? 90000 : modal.value?.open ? 15000 : 45000)
}
function open() {
  modal.value?.showModal()
  void update()
}
function reset() {
  result.value = undefined
  query.value = ''
  confirm.value = undefined
  notice.value = ''
}
function go() {
  modal.value?.close()
  window.dispatchEvent(new Event('friend-table'))
  void router.push(path)
}
onMounted(() => {
  void update()
  document.addEventListener('visibilitychange', update)
  window.addEventListener('friend-list', open)
})
onUnmounted(() => {
  disposed = true
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', update)
  window.removeEventListener('friend-list', open)
})
async function submit(task: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await task()
  } catch (e) {
    error.value = failure(e)
  } finally {
    busy.value = false
  }
}
function search() {
  result.value = undefined
  void submit(async () => {
    result.value = await send<Contact>('friends/search', { name: query.value.trim() })
  })
}
function change(person: Contact, action: string) {
  if (
    ['remove', 'block'].includes(action) &&
    (confirm.value?.person !== person || confirm.value.action !== action)
  ) {
    confirm.value = { person, action }
    return
  }
  void submit(async () => {
    await send('friends', { action, name: person.name, stamp: person.stamp })
    reset()
    notice.value =
      action === 'request' ? '已发送好友申请' : action === 'accept' ? '已成为好友' : '已更新'
    await sync()
  })
}
function invitation(invite: Invite, action: 'accept' | 'decline') {
  void submit(async () => {
    await send('table', { action, ticket: invite.ticket })
    if (action === 'accept') go()
    await sync()
  })
}
</script>
<template>
  <button
    type="button"
    class="people"
    @click="open"
    :aria-label="'好友与通知' + (notifications ? '，' + notifications + ' 条待处理' : '')"
  >
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="8" r="3.4" />
      <path d="M2 20a7 7 0 0 1 14 0M16 5a3.3 3.3 0 0 1 0 6.4M18 14q4 1.5 4 6" /></svg
    >好友
    <b v-if="notifications" aria-live="polite">{{ notifications }}</b>
  </button>
  <Chat />
  <Teleport to="body">
    <dialog class="contacts" ref="modal" aria-labelledby="contacts-title" @close="reset">
      <div class="line">
        <h2 id="contacts-title">好友与通知</h2>
        <button @click="update" aria-label="刷新通知">刷新</button
        ><button @click="modal?.close()" aria-label="关闭好友">关闭</button>
      </div>
      <form @submit.prevent="search" class="line">
        <input
          v-model="query"
          @input="result = undefined"
          aria-label="完整用户名"
          required
          minlength="3"
          maxlength="64"
          placeholder="输入完整用户名"
          autocomplete="off"
        /><button class="primary" :disabled="busy">查找</button>
      </form>
      <p role="alert" v-if="error">{{ error }}</p>
      <p aria-live="polite" v-if="notice">{{ notice }}</p>
      <div class="row" v-if="result">
        <strong>{{ result.name }}</strong
        ><button
          v-if="result.status === 'none'"
          @click="change(result, 'request')"
          :disabled="busy"
          class="primary"
        >
          发送申请</button
        ><small v-else>已在下方列表</small>
      </div>
      <button class="return" v-if="inbox?.inRoom" @click="go">返回我的好友桌 →</button>
      <fieldset :disabled="busy">
        <h3>待处理 · {{ notifications }}</h3>
        <p v-if="!notifications">暂无好友申请或牌桌邀请</p>
        <div class="row" v-for="v in inbox?.invites" :key="v.ticket">
          <strong
            >{{ v.name }}<small>邀请你入座 · 第 {{ v.seat + 1 }} 席</small></strong
          >
          <button @click="invitation(v, 'accept')" class="primary" :disabled="inbox?.inRoom">
            接受入座</button
          ><button @click="invitation(v, 'decline')">婉拒</button>
        </div>
        <div class="row" v-for="p in received" :key="p.stamp!">
          <strong>{{ p.name }}<small>申请加你为好友</small></strong>
          <button class="primary" @click="change(p, 'accept')">接受</button
          ><button @click="change(p, 'reject')">拒绝</button
          ><button @click="change(p, 'block')">屏蔽</button>
        </div>
        <h3>我的好友 · {{ friends.length }}</h3>
        <p v-if="!friends.length">添加好友后，可以在德扑好友桌邀请对方。</p>
        <div class="row" v-for="p in friends" :key="p.stamp!">
          <strong>{{ p.name }}</strong
          ><button @click="modal?.close(); openChat('d.' + p.stamp)" class="primary">私聊</button>
          <button @click="change(p, 'remove')">删除</button
          ><button @click="change(p, 'block')">屏蔽</button>
        </div>
        <h3 v-if="sent.length">已发申请</h3>
        <div class="row" v-for="p in sent" :key="p.stamp!">
          <strong>{{ p.name }}</strong
          ><button @click="change(p, 'cancel')">取消申请</button>
        </div>
        <h3 v-if="blocked.length">已屏蔽</h3>
        <div class="row" v-for="p in blocked" :key="p.stamp!">
          <strong>{{ p.name }}</strong
          ><button @click="change(p, 'unblock')">解除屏蔽</button>
        </div>
        <div class="confirm" v-if="confirm">
          <p>
            确认{{ confirm.action === 'block' ? '屏蔽' : '删除' }}
            {{ confirm.person.name }}？私聊将关闭，群聊与牌桌邀请将撤回。已加入的群和牌桌仍保留。
          </p>
          <div class="line">
            <button @click="confirm = undefined">返回</button
            ><button @click="change(confirm.person, confirm.action)" class="primary">确认</button>
          </div>
        </div>
      </fieldset>
    </dialog>
  </Teleport>
</template>
<style scoped>
.people {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  border: 0;
  min-height: 44px;
  color: var(--hub-muted);
  background: none;
  white-space: nowrap;
  font-size: 0.925rem;
  border-radius: 10px;
}
.people:hover {
  background: #d5eaff;
}
.people b {
  position: absolute;
  right: -4px;
  top: -2px;
  min-width: 18px;
  padding: 0 4px;
  border-radius: 20px;
  color: white;
  background: #b33151;
  font-size: 12px;
}
.contacts {
  border: 1px solid #d1e0ed;
  border-radius: 24px;
  padding: clamp(16px, 4vw, 28px);
  background: linear-gradient(140deg, #e4f2ff, #f9fcff 40%, #eef4ff);
  color: var(--hub-text);
  width: min(490px, 94vw);
  max-height: 86dvh;
  box-shadow: 0 28px 90px #11345642;
  overscroll-behavior: contain;
}
.contacts::backdrop {
  background: #10294773;
  backdrop-filter: blur(5px);
}
h2,
h3,
p {
  margin: 0;
}
h2 {
  flex: 1;
  font-size: 1.18rem;
}
h3 {
  margin: 1.15rem 0 0.45rem;
  font-size: 0.95rem;
}
form {
  margin: 1rem 0;
}
fieldset {
  border: 0;
  min-width: 0;
  margin: 0;
  padding: 0;
}
p,
small {
  font-size: 0.85rem;
  color: var(--hub-muted);
  display: block;
  font-weight: 400;
}
p[role='alert'] {
  color: #982a3b;
}
.line,
.row {
  display: flex;
  gap: 0.4rem;
  align-items: center;
}
.row {
  padding: 0.55rem 0;
  border-bottom: 1px solid #d2e1ef;
}
.row strong {
  min-width: 0;
  flex: 1;
  overflow-wrap: anywhere;
}
input,
.contacts button {
  font: inherit;
  color: inherit;
  min-height: 42px;
  background: #fff;
  border: 1px solid #bdd3e7;
  border-radius: 12px;
  padding: 0.38rem 0.62rem;
}
.contacts button {
  font-size: 0.87rem;
}
input {
  flex: 1;
  min-width: 0;
}
.contacts .primary {
  background: var(--hub-fill);
  color: #fff;
  border: 0;
  padding-inline: 0.85rem;
}
.contacts .return {
  width: 100%;
  margin-top: 0.65rem;
  color: #135397;
  font-weight: 650;
  background: #e5f4ff;
}
.confirm {
  position: sticky;
  bottom: 0;
  background: #fff4e8;
  border-radius: 14px;
  box-shadow: 0 4px 20px #2b486a22;
  padding: 1rem;
  overflow-wrap: anywhere;
}
.confirm .line {
  justify-content: end;
  margin-top: 0.6rem;
}
@media (max-width: 780px) {
  .people {
    font-size: 0.875rem;
    padding: 0.3rem 0.35rem;
  }
}
@media (max-width: 430px) {
  .people svg {
    display: none;
  }
  .people {
    padding: 0.2rem;
  }
  .contacts button {
    padding: 0.28rem 0.45rem;
  }
}
</style>
