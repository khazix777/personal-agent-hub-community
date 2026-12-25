<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { usePlanApi } from './plan'

interface Local {
  status: string
  detail: string
  memory: number
  disk: number | null
  gpu: number | null
  recommend: string | null
  models: string[]
}
const props = defineProps<{ paused: boolean, disabled: boolean }>()
const api = usePlanApi()
const local = shallowRef<Local>()
const model = ref('')
const prompt = ref('')
const reply = ref('')
const error = ref('')
const busy = ref('')

async function probe() {
  busy.value = '正在检测本机运行器…'
  error.value = reply.value = ''
  try {
    const data = await api<Local>('local', undefined, 35000)
    local.value = data
    if (!data.models.includes(model.value)) model.value = data.models[0] ?? ''
  } catch {
    local.value = undefined
    error.value = '服务不可用，请重新检测或检查本机登录。'
  } finally {
    busy.value = ''
  }
}

async function send() {
  if (!props.paused || busy.value || !model.value || !prompt.value.trim()) return
  busy.value = '正在本机加载并生成，首次运行可能需要几分钟…'
  error.value = reply.value = ''
  try {
    const result = await api<{answer:string}>('local/test', {
      consent: true, model: model.value, prompt: prompt.value.trim()
    }, 220000)
    reply.value = result.answer
  } catch (e) {
    error.value = (e as Error).message + ' 未切换到其他服务。'
  } finally {
    busy.value = ''
  }
}
onMounted(probe)
</script>

<template>
  <section class="local" aria-label="免费本地 AI" :aria-busy="!!busy">
    <div class="line">
      <h2>免费本地 AI <span v-if="local" :class="{ready:local.models.length}">{{ local.status }}</span></h2>
      <button :disabled="!!busy || disabled" @click="probe">重新检测</button>
    </div>
    <p>无需厂商账号或 API key。Ollama 在本机推理，免模型服务费。下载会占用流量和磁盘，运行耗电，速度取决于电脑配置。</p>
    <p v-if="busy" role="status">{{ busy }}</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <template v-if="local">
      <p>{{ local.detail }}</p>
      <p class="hardware">可用内存 {{ local.memory }} GiB · 预计磁盘可用 {{ local.disk == null ? '未知' : local.disk + ' GiB' }} ·
        {{ local.gpu ? '已加载模型占用显存 ' + local.gpu + ' MiB' : '未检测到模型使用显存' }}</p>
      <form v-if="local.models.length" @submit.prevent="send">
        <label>本机模型
          <select v-model="model" :disabled="!!busy" @change="reply = error = ''">
            <option v-for="m in local.models" :key="m" :value="m">{{ m }}</option>
          </select>
        </label>
        <label>问一个问题
          <textarea v-model="prompt" rows="2" maxlength="400" :disabled="!!busy"
            placeholder="例如，用一句话解释为什么天空是蓝色的" @input="reply = ''" />
        </label>
        <div class="line">
          <small>{{ prompt.length }} / 400　仅本次发送</small>
          <button class="primary" :disabled="disabled || !!busy || !paused || !prompt.trim()">发送到本机</button>
        </div>
        <p v-if="!paused">请先在下方暂停套餐用量，再使用本机模型。</p>
        <p v-if="reply" class="answer" role="status">{{ reply }}</p>
      </form>
      <details :open="!local.models.length">
        <summary>一次性安装与下载</summary>
        <ol>
          <li><a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">安装 Ollama ↗</a>。如已安装，请先完全退出。下载模型前先选择有足够空间的本机目录，可用 <code>OLLAMA_MODELS</code> 指定。Windows 默认可能占用 C 盘。</li>
          <li>按照<a href="https://docs.ollama.com/faq" target="_blank" rel="noopener noreferrer">官方离线设置 ↗</a>，在用户主目录的 <code>.ollama/server.json</code> 设置 <code>"disable_ollama_cloud": true</code>，保留已有设置。用当前系统用户重启 Ollama，保持默认本机端口。</li>
          <li v-if="local.recommend">根据当前资源，建议在终端运行 <code>ollama pull {{ local.recommend }}</code>。如需更快响应，可选较小的 <a href="https://ollama.com/library/qwen3.5" target="_blank" rel="noopener noreferrer">Qwen3.5 ↗</a>。先核对大小及目标磁盘，再自行下载。完成后点「重新检测」。</li>
          <li v-else>资源不足或无法估算磁盘空间。请检查可用内存、下载目录和磁盘空间，再重新检测。</li>
        </ol>
      </details>
    </template>
  </section>
</template>

<style scoped>
.local, form, label { display:grid; gap:.65rem; grid-template-columns:minmax(0, 1fr); }
.local { background:white; border:1px solid #dce4de; border-radius:16px; padding:clamp(1rem,3vw,1.6rem); margin-bottom:1rem; font-size:.93rem; overflow-wrap:anywhere; }
h2, p, ol { margin:0; }
h2 { font-size:1.25rem; }
.line { display:flex; align-items:center; gap:.5rem; justify-content:space-between; flex-wrap:wrap; }
span { display:inline-block; font-size:.8rem; border-radius:20px; padding:.2rem .6rem; background:#fcf0da; color:#834519; vertical-align:middle; }
.ready { background:#e0f0e5; color:#16553f; }
.hardware, small { color:#475f56; font-size:.86rem; }
button, select, textarea { font:inherit; background:white; color:inherit; border:1px solid #bdcdc3; padding:.45rem .8rem; border-radius:9px; min-height:40px; }
textarea { resize:vertical; }
button, summary { cursor:pointer; font-weight:600; }
.primary:enabled { background:#175a44; color:white; }
button:disabled { cursor:default; color:#65736b; background:#eff2ef; }
.answer { background:#eff8f2; padding:1rem; border-radius:10px; white-space:pre-wrap; }
details { border-top:1px solid #dce4de; padding-top:.75rem; }
ol { padding-left:1.2rem; }
li { margin-top:.5rem; }
code { background:#f0f3f1; }
</style>
