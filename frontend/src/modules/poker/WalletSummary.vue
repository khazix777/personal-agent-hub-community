<script setup lang="ts">
import type { Wallet } from './table'
defineProps<{ wallet: Wallet }>()
</script>
<template>
  <dl class="wallet" aria-label="我的虚拟筹码">
    <div><dt>可用余额</dt><dd>{{ wallet.available }}</dd></div>
    <div><dt>候座筹码</dt><dd>{{ wallet.reserved }}</dd></div>
    <div><dt>在桌筹码</dt><dd>{{ wallet.stack }}</dd></div>
    <div><dt>虚拟总资产</dt><dd>{{ wallet.total }}</dd></div>
  </dl>
</template>
<style scoped>
.wallet { display:flex; flex-wrap:wrap; gap:.5rem 1.5rem; margin:1rem 0; }
.wallet dt { font-size:.8rem; }
.wallet dd { margin:0; font-weight:650; font-variant-numeric:tabular-nums; }
</style>
