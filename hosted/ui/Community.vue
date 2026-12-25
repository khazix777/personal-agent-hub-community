<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { session, useApi } from './session'
interface Member {
  id: string
  name: string
  role: 'user' | 'admin'
  revision: number
  disabled: number
}
interface Overview {
  total: number
  paused: number
  revision: number
  accounts: Member[]
}
const api = useApi()
const overview = ref<Overview>()
const busy = ref(false)
const error = ref('')
const page = ref(0)
async function request(path: string, data: object) {
  const res = await api('/api/community/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  const result = await res.json()
  if (!res.ok) throw Error(result.detail || '请刷新重试。')
  return result
}
async function load(index: number, operation?: { path: string; data: object }) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (operation) await request(operation.path, operation.data)
    overview.value = await request('accounts', { page: index })
    page.value = index
  } catch (e) {
    overview.value = undefined
    error.value = '无法确认最新状态。' + (e instanceof Error ? e.message : '请刷新重试。')
  } finally {
    busy.value = false
  }
}
function toggle(account: Member) {
  const warning = account.disabled ? '恢复后需重新登录。' : '所有设备将被退出，存档保留。'
  if (confirm((account.disabled ? '恢复' : '停用') + '「' + account.name + '」？' + warning))
    void load(page.value, {
      path: 'status',
      data: {
        id: account.id,
        revision: account.revision,
        disabled: !account.disabled,
      },
    })
}
function registration() {
  const item = overview.value
  if (item && confirm(item.paused ? '恢复新用户注册？' : '暂停新用户注册？已有账号仍可登录。'))
    void load(0, { path: 'registration', data: { paused: !item.paused, revision: item.revision } })
}
onMounted(() => load(0))
</script>
<template>
  <section class="detail members" aria-labelledby="members-title">
    <h1 id="members-title">社区管理</h1>
    <p>
      当前账号 <strong>{{ session?.username }}</strong> · 社区管理员
    </p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <div class="controls">
      <button :disabled="busy" @click="load(page)">{{ busy ? '正在核对…' : '刷新' }}</button>
      <button v-if="overview" :disabled="busy" @click="registration">
        {{ overview.paused ? '恢复注册' : '暂停注册' }}
      </button>
    </div>
    <template v-if="overview">
      <h2>共 {{ overview.total }} 个账号</h2>
      <p>
        新用户注册{{
          overview.paused ? '已暂停' : '已开放'
        }}。停用账号会撤销全部会话，保留云端存档。
      </p>
      <ul>
        <li v-for="person in overview.accounts" :key="person.id">
          <span
            ><strong>{{ person.name }}</strong
            ><br />
            {{ person.role === 'admin' ? '社区管理员' : '普通用户' }} ·
            {{ person.disabled ? '已停用' : '正常' }}</span
          >
          <button v-if="person.role === 'user'" :disabled="busy" @click="toggle(person)">
            {{ person.disabled ? '恢复账号' : '停用账号' }}
          </button>
        </li>
      </ul>
      <div v-if="overview.total > 20" class="controls">
        <button :disabled="busy || !page" @click="load(page - 1)">上一页</button>
        <span>第 {{ page + 1 }} 页</span>
        <button :disabled="busy || (page + 1) * 20 >= overview.total" @click="load(page + 1)">
          下一页
        </button>
      </div>
    </template>
  </section>
</template>
<style scoped>
.members h1 {
  margin-top: 0;
  font-size: 2rem;
}
.members h2 {
  margin-top: 1.5rem;
}
ul {
  padding: 0;
}
li,
.controls {
  display: flex;
  gap: 1rem;
  align-items: center;
}
li {
  border-top: 1px solid #ced7cd;
  padding: 1rem 0;
  justify-content: space-between;
  overflow-wrap: anywhere;
}
button {
  min-height: 44px;
  flex: none;
}
button:disabled {
  opacity: 0.6;
  cursor: wait;
}
</style>
