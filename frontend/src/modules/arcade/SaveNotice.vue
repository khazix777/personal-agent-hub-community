<script setup lang="ts">
import type { SaveNoticeState } from './runtime'
defineProps<{ status: SaveNoticeState }>()
defineEmits<{ check: [] }>()
</script>

<template>
  <div class="save-notice" role="status" aria-live="polite">
    <strong>{{ status.kind === 'loading' ? '正在读取存档…' :
      status.kind === 'unreadable' ? '无法读取存档' : '未确认保存' }}</strong>
    <div v-if="status.message">{{ status.message }}</div>
    <button v-if="status.kind !== 'loading'" type="button"
      :disabled="status.kind === 'checking'" @click="$emit('check')">
      {{ status.kind === 'unreadable' ? '重新读取' : status.kind === 'checking' ? '正在核对…' : '核对存档' }}
    </button>
  </div>
</template>

<style scoped>
.save-notice {
  position:relative; display:grid; justify-items:center; gap:6px; margin:12px auto; max-width:26rem;
  box-sizing:border-box; padding:12px 16px; background:#fff4d6; border:2px solid #de9c44; border-radius:14px;
  color:#492d1f; font:600 14px/1.5 var(--hub-type); text-align:center; overflow-wrap:anywhere;
}
.save-notice strong { color:#873c12; font-size:18px }
.save-notice button {
  cursor:pointer; padding:8px 18px; color:white; border:none; border-radius:10px; background:#17594b;
  min-height:42px; font:700 15px/1.35 var(--hub-type); touch-action:manipulation;
}
.save-notice button:disabled { opacity:.7; cursor:wait }
</style>
