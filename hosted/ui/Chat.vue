<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { chats, inbox, unread, friends, useSocial, failure, tableTurn } from './social'

type Item = { id: string; name: string; body: string; mine: number; sent: number; unread: number }
type Page = {
  snapshot?: string
  size?: number
  items: Item[]
  more: boolean
  title: string
  admin: number
  members: { name: string; self: number; owner: number }[]
  pending: { name: string; ticket: string }[]
}
const { send, sync } = useSocial()
const dialog = ref<HTMLDialogElement>(),
  feed = ref<HTMLElement>()
const channel = ref(''),
  page = shallowRef<Page>(),
  before = ref(''),
  draft = ref(''),
  name = ref('')
const busy = ref(false),
  error = ref(''),
  notice = ref(''),
  mode = ref<'list' | 'new' | 'thread' | 'manage'>('list')
const selected = ref(''),
  confirm = ref<{ text: string; fn: () => void }>()
const kinds: Record<string, string> = { d: '私聊', g: '群聊', t: '桌聊' }
const invitees = computed(() =>
  friends.value.filter(
    (f) =>
      !page.value?.members.some((m) => m.name === f.name) &&
      !page.value?.pending.some((m) => m.name === f.name),
  ),
)
const count = (n: number) => (n > 99 ? '99+' : String(n))
const glyph = (s: string) => Array.from(s)[0]
const when = (t: number) => {
  const d = new Date(t * 1000)
  return (
    (d.toDateString() === new Date().toDateString()
      ? ''
      : d.getMonth() + 1 + '/' + d.getDate() + ' ') + d.toTimeString().slice(0, 5)
  )
}
let timer = 0,
  serial = 0,
  idle = 0,
  failures = 0
const active = () => dialog.value?.open && !document.hidden
function clear() {
  clearTimeout(timer)
  serial++
  idle = 0
  failures = 0
  draft.value = ''
  name.value = ''
  selected.value = ''
  confirm.value = undefined
  notice.value = ''
  error.value = ''
  page.value = undefined
  channel.value = ''
  before.value = ''
  mode.value = 'list'
}
function close() {
  dialog.value?.close()
  clear()
}
function plan() {
  clearTimeout(timer)
  if (!active() || !channel.value || mode.value === 'new') return
  const delay = failures
    ? Math.min(60000, 8000 * 2 ** Math.min(failures - 1, 3))
    : before.value || mode.value === 'manage'
      ? 15000
      : idle < 3
        ? 3500
        : idle < 7
          ? 7500
          : 15000
  timer = window.setTimeout(() => void load(), delay)
}
async function refreshIndex() {
  try {
    await sync()
  } catch (e) {
    if (active()) error.value = failure(e)
  }
}
async function load(jump = false) {
  clearTimeout(timer)
  if (!active() || !channel.value) return
  const n = ++serial,
    c = channel.value
  const wasBottom =
    !feed.value || feed.value.scrollHeight - feed.value.scrollTop - feed.value.clientHeight < 45
  try {
    const managing = mode.value === 'manage'
    const previous = page.value
    const response = await send<(Partial<Page> & Pick<Page, 'title' | 'admin'>) | { same: true }>(
      'chat',
      undefined,
      undefined,
      {
        channel: c,
        manage: managing,
        before: managing ? undefined : before.value,
        snapshot: !jump && !managing ? previous?.snapshot : undefined,
      },
    )
    if (n !== serial || !active()) return
    if (managing) {
      if ('same' in response) throw Error()
      if (!response.members || !response.pending) throw Error()
      page.value = {
        ...response,
        items: [],
        more: false,
        members: response.members,
        pending: response.pending,
      }
      failures = 0
      error.value = ''
      return
    }
    const result =
      'same' in response
        ? previous
        : {
            ...response,
            items: response.items ?? [],
            more: !!response.more,
            members: [],
            pending: [],
          }
    if (!result || (!('same' in response) && !response.items)) throw Error()
    const changed = result.items.at(-1)?.id !== previous?.items.at(-1)?.id
    if (selected.value && !result.items.some((x) => x.id === selected.value)) {
      selected.value = ''
      confirm.value = undefined
    }
    idle = changed || jump ? 0 : idle + 1
    page.value = result
    error.value = ''
    failures = 0
    await nextTick()
    if (n !== serial || !active() || mode.value !== 'thread') return
    if (feed.value && (jump || wasBottom)) feed.value.scrollTop = feed.value.scrollHeight
    const last = result.items
      .slice()
      .reverse()
      .find((m) => !!m.unread)
    if (!before.value && last && (wasBottom || jump)) {
      await send('chat', { action: 'read', channel: c, message: last.id })
      if (n === serial) {
        page.value = { ...result, items: result.items.map((x) => ({ ...x, unread: 0 })) }
      }
      if (n === serial && inbox.value) {
        const entry = chats.value.find((x) => x.channel === c)
        if (entry && (entry.recent ?? 0) <= last.sent)
          inbox.value = {
            ...inbox.value,
            channels: chats.value.map((x) =>
              x === entry ? { ...x, unread: 0, recent: last.sent } : x,
            ),
          }
      }
    }
  } catch (e) {
    if (n !== serial) return
    if (e instanceof Error && 'status' in e && e.status === 403) {
      clear()
      error.value = failure(e)
      void refreshIndex()
      return
    }
    error.value = failure(e)
    failures++
    page.value = undefined
    selected.value = ''
    confirm.value = undefined
  } finally {
    if (n === serial) plan()
  }
}
function choose(c: string) {
  if (busy.value) return
  clear()
  channel.value = c
  mode.value = 'thread'
  void load(true)
}
function refresh() {
  void refreshIndex()
  void load()
}
function createGroup() {
  clear()
  mode.value = 'new'
}
function backToMessages() {
  page.value = undefined
  mode.value = 'thread'
  void load(true)
}
function listing() {
  clear()
  void refreshIndex()
}
function open(e?: Event) {
  if (!dialog.value) return
  clear()
  dialog.value.showModal()
  void refreshIndex()
  if (e instanceof CustomEvent && typeof e.detail === 'string') choose(e.detail)
}
function wake() {
  if (!dialog.value?.open) return
  clearTimeout(timer)
  if (document.hidden) {
    page.value = undefined
    selected.value = ''
    confirm.value = undefined
  }
  if (busy.value) return
  serial++
  if (!document.hidden) void load(true)
}
onMounted(() => {
  window.addEventListener('chat-open', open)
  document.addEventListener('visibilitychange', wake)
})
onUnmounted(() => {
  clear()
  window.removeEventListener('chat-open', open)
  document.removeEventListener('visibilitychange', wake)
})
function paginate(cursor = '') {
  before.value = cursor
  selected.value = ''
  confirm.value = undefined
  void load(true)
}
function manage() {
  name.value = page.value?.title ?? ''
  mode.value = 'manage'
  page.value = undefined
  notice.value = ''
  confirm.value = undefined
  selected.value = ''
  void load(true)
}
function ask(text: string, fn: () => void) {
  confirm.value = { text, fn }
}
async function act(action: string, extra: object = {}) {
  if (busy.value || !active()) return
  clearTimeout(timer)
  const n = ++serial
  busy.value = true
  error.value = ''
  notice.value = ''
  confirm.value = undefined
  try {
    const c = channel.value
    const target = ['invite', 'rename', 'kick', 'leave', 'close', 'send', 'report'].includes(action)
      ? { channel: c }
      : {}
    const data = await send<{ channel?: string }>(action === 'block' ? 'friends' : 'chat', {
      action,
      ...target,
      ...extra,
    })
    if (n !== serial) return
    selected.value = ''
    if (action === 'block') page.value = undefined
    if (action === 'send') {
      draft.value = ''
      before.value = ''
      await load(true)
      return
    }
    await refreshIndex()
    if (n !== serial) return
    if (action === 'create' && data.channel) {
      channel.value = data.channel
      mode.value = 'manage'
      await load(true)
    } else if (
      action === 'leave' ||
      action === 'close' ||
      action === 'create' ||
      (action === 'block' && c.startsWith('d.'))
    )
      clear()
    else if (action === 'accept' || action === 'decline')
      notice.value = action === 'accept' ? '已加入群聊' : '已婉拒'
    else {
      notice.value =
        action === 'report'
          ? '已提交举报，待维护者核查。'
          : action === 'block'
            ? '已屏蔽，双方的消息已隐藏。'
            : action === 'invite'
              ? '已发送邀请，等待对方接受。'
              : '已更新'
      await load()
    }
  } catch (e) {
    if (n === serial) {
      page.value = undefined
      selected.value = ''
      confirm.value = undefined
      error.value = failure(e)
      failures++
    }
  } finally {
    busy.value = false
    plan()
  }
}
function block(item: Item) {
  ask('屏蔽 ' + item.name + '？私聊会关闭，群和牌桌中也会互相隐藏消息。', () =>
    act('block', {
      name: item.name,
      stamp: inbox.value?.links.find((x) => x.name === item.name)?.stamp ?? null,
    }),
  )
}
async function copy(item: Item) {
  try {
    await navigator.clipboard.writeText(item.body)
    notice.value = '仅复制了这条。可到「AI 模型设置」自行粘贴并确认发送，可能产生供应商费用。'
  } catch {
    notice.value = '请长按或选中消息文字，手动复制。'
  }
  selected.value = ''
}
</script>
<template>
  <button
    class="trigger"
    @click="open"
    :aria-label="'聊天中心' + (unread ? '，' + count(unread) + ' 条未读或邀请' : '')"
  >
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
      <path
        d="M5 17C3 15 2 13 2 10.7 2 6 6 3 12 3s10 3 10 7.7-4 8-10 8c-1.4 0-2.4-.1-3.6-.5L4 21z"
        stroke="currentColor"
        fill="none"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
      <path
        d="M7 11h.1m4.9 0h.1m4.9 0h.1"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="2.5"
      />
    </svg>
    聊天<b v-if="unread">{{ count(unread) }}</b>
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="messenger"
      :class="{ focused: mode !== 'list' }"
      aria-labelledby="chat-label"
      @cancel="clear"
    >
      <div class="head">
        <button
          class="back"
          v-if="mode !== 'list'"
          :disabled="busy"
          @click="listing"
          aria-label="返回聊天列表"
        >
          ‹
        </button>
        <h2 id="chat-label">聊天中心</h2>
        <button class="turn" v-if="tableTurn" @click="close">轮到你行动</button>
        <button
          class="icon"
          aria-label="刷新聊天"
          :disabled="busy"
          @click="refresh"
        >
          ↻
        </button>
        <button class="icon" aria-label="关闭聊天" @click="close">×</button>
      </div>
      <p v-if="error" role="alert" class="failure">{{ error }}</p>
      <p role="status" class="info" v-if="notice">{{ notice }}</p>
      <div class="panes">
        <aside>
          <div class="tools">
            <h3>会话</h3>
            <button
              class="new"
              :disabled="busy"
              @click="createGroup"
            >
              ＋ 新建群
            </button>
          </div>
          <div v-for="v in inbox?.groups" :key="v.ticket" class="request">
            <strong>{{ v.title }}</strong><small>{{ v.name }} 邀请你加入群聊</small>
            <button class="accent" @click="act('accept', { ticket: v.ticket })" :disabled="busy">
              接受入群
            </button>
            <button @click="act('decline', { ticket: v.ticket })" :disabled="busy">婉拒</button>
          </div>
          <button
            class="conversation"
            v-for="v in chats"
            :key="v.channel"
            :aria-current="v.channel === channel"
            :disabled="busy"
            @click="choose(v.channel)"
          >
            <span class="token" :class="v.channel[0]">{{
              v.channel.startsWith('g.')
                ? '群'
                : v.channel.startsWith('t.')
                  ? '桌'
                  : glyph(v.title)
            }}</span>
            <span class="summary"
              ><strong>{{ v.title }}</strong
              ><small
                >{{ kinds[v.channel[0]] }}
                {{ v.recent ? ' · ' + when(v.recent) : ' · 发起对话' }}</small
              ></span
            >
            <b v-if="v.unread">{{ count(v.unread) }}</b>
          </button>
          <p class="tip" v-if="!chats.length">在「好友」添加朋友，或创建一个小群。</p>
          <p class="tip">消息保留 7 天，服务器可处理内容，未做端到端加密。请勿发送敏感信息。</p>
        </aside>
        <section v-if="mode === 'list'" class="blank">
          <svg width="140" height="104" viewBox="0 0 140 104" aria-hidden="true">
            <path d="M39 31h71q18 0 18 18v13q0 18-18 18l-1 15-24-15H39z" fill="#b1e7e8" />
            <path
              d="M31 10h48q18 0 18 18v13q0 18-18 18H56L31 76V59q-18 0-18-18V28q0-18 18-18Z"
              fill="#5076c7"
            />
            <path
              d="M37 35h.1M55 35h.1M73 35h.1"
              stroke="white"
              stroke-width="7"
              stroke-linecap="round"
            />
          </svg>
          <h3>和朋友聊聊</h3>
          <p>选择好友、群聊或当前牌桌。</p>
        </section>
        <form
          class="settings"
          v-else-if="mode === 'new'"
          @submit.prevent="act('create', { title: name })"
        >
          <h3>新建群聊</h3>
          <p>先取个名字，再邀请好友。最多 12 人，接受后才能看到新消息。</p>
          <label
            >群名称<input
              v-model="name"
              placeholder="例如，周五牌友局"
              maxlength="24"
              required
              autocomplete="off"
          /></label>
          <button class="accent" :disabled="busy || !name.trim()">创建群聊</button>
        </form>
        <section v-else-if="!page" class="blank">
          <p>{{ error ? '请刷新或返回会话列表。' : '正在同步…' }}</p>
        </section>
        <section v-else-if="mode === 'manage'" class="settings">
          <div class="tools">
            <h3>{{ page.admin ? '管理群聊' : '群成员' }}</h3>
            <button
              @click="backToMessages"
              :disabled="busy"
            >
              返回对话
            </button>
          </div>
          <p>只有群主可以邀请好友。加入前的消息不可见，离开后不能再访问。</p>
          <form class="row" v-if="page.admin" @submit.prevent="act('rename', { title: name })">
            <input
              aria-label="修改群名称"
              v-model="name"
              maxlength="24"
              required
              autocomplete="off"
            />
            <button :disabled="busy || name === page.title">改名</button>
          </form>
          <h4>成员 · {{ page.members.length }} / 12</h4>
          <div class="row" v-for="m in page.members" :key="m.name">
            <strong>{{ m.name }}{{ m.self ? '（我）' : '' }}</strong>
            <small v-if="m.owner">群主</small>
            <button
              v-else-if="page.admin"
              :disabled="busy"
              @click="ask('移除 ' + m.name + '？', () => act('kick', { name: m.name }))"
            >
              移除
            </button>
          </div>
          <template v-if="page.admin">
            <h4>邀请好友</h4>
            <div class="row" v-for="v in page.pending" :key="v.ticket">
              <strong>{{ v.name }}</strong
              ><button @click="act('cancel', { ticket: v.ticket })" :disabled="busy">
                撤回邀请
              </button>
            </div>
            <div class="row" v-for="p in invitees" :key="p.stamp!">
              <strong>{{ p.name }}</strong
              ><button
                :disabled="busy"
                :aria-label="'邀请 ' + p.name"
                @click="act('invite', { stamp: p.stamp })"
              >
                邀请
              </button>
            </div>
            <p v-if="!invitees.length">暂无更多可邀请的好友。</p>
          </template>
          <button
            class="danger"
            v-if="page.admin"
            @click="ask('解散群聊后所有人都将无法访问记录。', () => act('close'))"
          >
            解散群聊
          </button>
          <button
            class="danger"
            v-else
            @click="ask('退出后将无法访问已有记录。', () => act('leave'))"
          >
            退出群聊
          </button>
        </section>
        <section v-else class="thread">
          <div class="topic">
            <div>
              <h3>{{ page.title }}</h3>
              <small
                >{{ kinds[channel[0]]
                }}{{ page.size ? ' · ' + page.size + ' 人' : '' }} · 保留 7
                天</small
              >
            </div>
            <button v-if="channel.startsWith('g.')" @click="manage" :disabled="busy">
              {{ page.admin ? '管理群' : '群成员' }}
            </button>
          </div>
          <div class="feed" ref="feed" aria-label="消息记录" tabindex="0">
            <div class="page">
              <button v-if="page.more" :disabled="busy" @click="paginate(page.items[0].id)">
                更早消息
              </button>
              <button v-if="before" :disabled="busy" @click="paginate()">回到最新</button>
            </div>
            <p v-if="!page.items.length" class="empty">还没有消息，发一句问候吧。</p>
            <article v-for="m in page.items" :key="m.id" :class="{ mine: m.mine }">
              <span class="token" v-if="!m.mine">{{ glyph(m.name) }}</span>
              <div class="bubble">
                <div class="meta">
                  <strong>{{ m.mine ? '我' : m.name }}</strong
                  ><time>{{ when(m.sent) }}</time
                  ><button
                    aria-label="消息操作"
                    @click="selected = selected === m.id ? '' : m.id"
                  >
                    •••
                  </button>
                </div>
                <p dir="auto">{{ m.body }}</p>
                <div class="ops" v-if="selected === m.id">
                  <button @click="copy(m)">复制单条供 AI 使用</button>
                  <button
                    v-if="!m.mine"
                    @click="
                      ask('提交这条消息的编号供维护者核查？', () =>
                        act('report', { message: m.id }),
                      )
                    "
                  >
                    举报
                  </button>
                  <button v-if="!m.mine" @click="block(m)">屏蔽</button>
                </div>
              </div>
            </article>
          </div>
          <form class="compose" @submit.prevent="act('send', { text: draft.trim() })">
            <small>{{
              channel.startsWith('t.')
                ? '仅同桌真人 · 离席后无法访问 · 未端到端加密'
                : '服务器可处理内容，未做端到端加密。'
            }}</small>
            <div class="entry">
              <textarea
                v-model="draft"
                aria-label="输入消息"
                placeholder="输入消息…"
                rows="2"
                maxlength="400"
                :disabled="busy"
                @keydown.ctrl.enter.prevent="draft.trim() && act('send', { text: draft.trim() })"
              ></textarea>
              <button class="accent" :disabled="busy || !draft.trim()">发送</button>
            </div>
          </form>
        </section>
      </div>
      <div class="confirm" v-if="confirm" role="alert">
        <span>{{ confirm.text }}</span
        ><button @click="confirm = undefined">取消</button
        ><button class="accent" @click="confirm.fn()">确认</button>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.trigger {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 44px;
  border: 0;
  border-radius: 10px;
  color: var(--hub-muted);
  background: none;
  font-size: 0.925rem;
  white-space: nowrap;
}
.trigger:hover {
  background: #d5eaff;
}
b {
  display: inline-grid;
  place-items: center;
  min-width: 19px;
  border-radius: 15px;
  background: #b52952;
  color: white;
  font-size: 12px;
  padding: 2px 5px;
}
.trigger b {
  position: absolute;
  right: -5px;
  top: -3px;
}
.messenger {
  width: min(918px, 94vw);
  height: min(692px, 88dvh);
  max-width: none;
  max-height: none;
  overflow: hidden;
  border: 1px solid #c5d6e9;
  box-shadow: 0 24px 90px #0f274d52;
  padding: 0;
  border-radius: 26px;
  color: var(--hub-text);
  background: linear-gradient(125deg, #e5f2ff, #f6fbff 58%, #e5eafd);
}
.messenger[open] {
  display: flex;
  flex-direction: column;
}
.messenger::backdrop {
  background: #10294769;
  backdrop-filter: blur(5px);
}
h2,
h3,
h4,
p {
  margin: 0;
}
h2 {
  font-size: 1.17rem;
  margin-right: auto;
  letter-spacing: 0.02em;
}
h3 {
  font-size: 1.04rem;
}
h4 {
  margin: 1.25rem 0 0.4rem;
}
.messenger button,
input,
textarea {
  font: inherit;
  color: inherit;
  min-height: 40px;
  background: #fcfdff;
  border: 1px solid #b6cde4;
  border-radius: 12px;
  padding: 6px 12px;
  max-width: 100%;
}
.messenger button {
  font-size: 0.88rem;
  cursor: pointer;
  flex-shrink: 0;
  font-weight: 600;
}
.messenger button:disabled {
  opacity: 0.58;
  cursor: default;
}
.messenger button:enabled:hover {
  border-color: #4181cc;
  box-shadow: 0 2px 7px #3159931f;
}
.messenger :focus-visible,
.trigger:focus-visible {
  outline: 3px solid #be680a;
  outline-offset: -2px;
}
.messenger .accent {
  background: linear-gradient(110deg, #0969b3, #454ebe);
  color: white;
  border: 0;
}
.messenger .turn,
.confirm {
  color: #71350a;
  background: #fff3da;
}
.head,
.tools,
.row,
.topic,
.confirm,
.entry {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.head {
  padding: 12px 18px;
  border-bottom: 1px solid #ccdded;
  background: #f8fcffb5;
}
.head button.icon,
.head button.back {
  font-size: 1.4rem;
  line-height: 1;
  width: 40px;
  padding: 0;
}
.back {
  display: none;
}
.panes {
  display: grid;
  grid-template-columns: 292px 1fr;
  min-height: 0;
  flex: 1;
}
aside,
.settings,
.feed {
  padding: 18px;
  overflow: auto;
  overscroll-behavior: contain;
  min-height: 0;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
}
aside {
  border-right: 1px solid #cbddeb;
  background: #f5faffb5;
}
aside .tools {
  margin-bottom: 12px;
}
.messenger .new {
  color: #155790;
  background: #eff7ff;
}
.messenger .conversation {
  width: 100%;
  display: flex;
  align-items: center;
  text-align: left;
  gap: 11px;
  background: none;
  border: 1px solid transparent;
  padding: 12px 10px;
  border-radius: 16px;
  min-height: 70px;
}
.messenger .conversation[aria-current='true'] {
  background: #d9eaff;
  border-color: #adcff1;
}
.token {
  display: grid;
  place-items: center;
  height: 42px;
  width: 42px;
  flex: none;
  border-radius: 15px;
  background: linear-gradient(130deg, #266aa9, #3852a5);
  color: white;
  font-weight: 650;
  font-size: 1.02rem;
  box-shadow: inset 0 0 0 1px #ffffff40;
}
.token.g {
  background: linear-gradient(130deg, #7866c8, #564690);
}
.token.t {
  background: linear-gradient(130deg, #168276, #116059);
}
.summary {
  flex: 1;
  min-width: 0;
}
.summary strong,
.topic h3 {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
small,
.tip,
.settings p,
.empty,
.blank p,
time {
  display: block;
  font-size: 0.8rem;
  color: #486183;
  line-height: 1.55;
  font-weight: 400;
}
.tip {
  margin-top: 16px;
  padding: 12px;
  border-radius: 12px;
  background: #e2effbec;
}
.request,
.info,
.failure,
.confirm {
  padding: 12px 16px;
  overflow-wrap: anywhere;
  font-size: 0.88rem;
}
.request,
.info {
  background: #e0f4f5;
  color: #105658;
}
.request {
  border-radius: 16px;
  margin-bottom: 8px;
}
.request small,
.tools + p {
  margin: 6px 0 12px;
}
.request button + button {
  margin-left: 8px;
}
.failure {
  background: #fff2ed;
  color: #8e2630;
}
.blank {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.7rem;
}
.settings {
  padding: 24px 28px;
}
.settings input,
.settings strong,
.topic > div {
  min-width: 0;
  flex: 1;
}
.settings label {
  display: grid;
  gap: 8px;
  margin: 1rem 0;
}
.settings form {
  margin-top: 16px;
}
.settings .danger {
  margin-top: 22px;
  color: #a23044;
}
.row {
  min-height: 54px;
  border-bottom: 1px solid #cee0f0;
}
.thread {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: radial-gradient(ellipse at 92% 34%, #d5fbff84, transparent 62%), #e4effb9c;
}
.topic,
.compose {
  padding: 14px 22px;
  background: #f6faffbc;
}
.topic {
  border-bottom: 1px solid #cddfee;
}
.feed {
  flex: 1;
  padding: 10px 24px 18px;
}
.page,
.empty {
  text-align: center;
}
.page button {
  margin: 0 3px;
  font-size: 0.8rem;
  min-height: 36px;
}
.empty {
  margin: 2.5rem 0;
}
article {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 5px 0;
  background: none;
  border: 0;
  box-shadow: none;
}
article .token {
  margin-top: 6px;
  width: 35px;
  height: 35px;
  border-radius: 13px;
  font-size: 0.92rem;
}
article.mine,
.mine .meta {
  justify-content: flex-end;
}
.bubble {
  max-width: 82%;
  min-width: 0;
}
.bubble p {
  padding: 11px 15px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 0.955rem;
  line-height: 1.63;
  color: #182f4c;
  background: #fff;
  border: 1px solid #d4e2f1;
  border-radius: 5px 18px 18px 18px;
  width: fit-content;
  box-shadow: 0 3px 10px #426a9710;
  user-select: text;
}
.mine p {
  margin-left: auto;
  color: white;
  background: linear-gradient(110deg, #1468b2, #4556bf);
  border-color: #3869b6;
  border-radius: 18px 5px 18px 18px;
}
.meta,
.ops {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.meta strong {
  font-size: 0.81rem;
}
.meta button {
  background: none;
  color: #486183;
  letter-spacing: 0.12em;
  border: 0;
  min-height: 32px;
  padding: 2px 8px;
}
time {
  font-size: 0.74rem;
}
.ops {
  margin: 6px 0;
}
.ops button {
  font-size: 0.8rem;
  padding: 5px 8px;
}
.compose {
  padding: 10px 18px 16px;
  border-top: 1px solid #cbddec;
}
.compose small {
  margin-bottom: 6px;
  font-size: 0.77rem;
}
.entry {
  background: white;
  border-radius: 16px;
  padding: 6px 8px;
  border: 1px solid #b5cce6;
}
.entry textarea {
  min-width: 0;
  flex: 1;
  border: 0;
  resize: none;
  line-height: 1.45;
  background: transparent;
  padding: 5px 8px;
}
.entry button {
  padding: 8px 18px;
}
.confirm span {
  min-width: 0;
  flex: 1;
}
@media (max-width: 960px) {
  .trigger {
    font-size: 0.875rem;
    padding: 0.3rem;
  }
}
@media (max-width: 700px) {
  .messenger {
    width: 100vw;
    height: 100dvh;
    border: 0;
    border-radius: 0;
    padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
  }
  .panes {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .messenger:not(.focused) .blank,
  .focused aside {
    display: none;
  }
  .head {
    padding: 9px 12px;
    gap: 6px;
  }
  .head h2 {
    font-size: 1rem;
  }
  .back {
    display: block;
  }
  aside,
  .settings {
    padding: 16px;
  }
  .topic {
    padding: 10px 16px;
  }
  .feed {
    padding: 8px 13px 14px;
  }
  .compose {
    padding: 10px;
  }
  .confirm {
    padding: 8px 10px;
  }
  .entry textarea {
    font-size: 16px;
  }
}
@media (max-width: 435px) {
  .trigger svg {
    display: none;
  }
  .trigger {
    padding: 0.2rem;
  }
}
</style>
