<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Icon from './Icon.vue'
const dialog = ref<HTMLDialogElement>()
defineProps<{ title:string, closable?:boolean }>()
defineEmits(['close'])
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog ref="dialog" class="panel" :aria-label="title" @cancel.prevent="$emit('close')">
    <header class="line">
      <h2>{{ title }}</h2>
      <button v-if="closable" class="round" aria-label="关闭" @click="$emit('close')"><Icon name="close"/></button>
    </header>
    <slot/>
  </dialog>
</template>
