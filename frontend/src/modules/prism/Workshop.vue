<script setup lang="ts">
import { computed, ref } from 'vue'
import { elements, perk, roman } from './guide'
import { RECIPES, PRICE, cost, craft, exchange, equip, type Profile } from './progress'
import { hues } from './relics'
import Relic from './Relic.vue'

const props = defineProps<{ p:Profile }>()
const emit = defineEmits<{ close:[], forged:[] }>()
const chosen = ref(props.p.gear === -1 ? [3,1,2][props.p.kind] : props.p.gear)
const rank = computed(()=>props.p.ranks[chosen.value])
const recipe = computed(()=>RECIPES[chosen.value])
const price = computed(()=>cost(props.p,chosen.value))
const allowed = computed(()=>rank.value<3 && props.p.dust>=price.value.dust &&
  price.value.shards.every((n,i)=>props.p.shards[i]>=n))
const note=ref('')
function make() {
  if(!craft(props.p,chosen.value)) return
  note.value='已装备 '+recipe.value.name+' '+roman[rank.value]
  emit('forged')
}
function convert(i:number) {
  if(exchange(props.p,i)) note.value='获得 '+elements[i]+'碎片 × 1'
}
function wear(i:number){
  if(equip(props.p,i)) note.value=i<0?'已卸下星器':'已装备 '+recipe.value.name
}
</script>

<template>
  <div class="smith">
    <div class="pf-row">
      <h2>星器熔炉</h2><button @click="emit('close')">返回备战</button>
    </div>
    <p>每次用两种或两枚同类碎片合成。升阶需要更多碎片，星器可以随时切换。</p>
    <div class="inventory pf-row">
      <b>星尘　{{ p.dust }}</b>
      <span v-for="(name,i) in elements" :key="i" :style="{color:hues[i]}">{{ name }}　{{ p.shards[i] }}</span>
    </div>
    <div class="pf-forge">
      <div class="recipe-grid">
        <button v-for="(r,i) in RECIPES" :key="i" :aria-pressed="chosen===i" @click="chosen=i; note=''">
          <Relic :gear="i"/><strong>{{ r.name }} {{ p.ranks[i]?roman[p.ranks[i]]:'' }}</strong>
          <small>{{ r.pair.map(k=>elements[k]).join(' + ') }} {{ p.gear===i?'· 已装备':'' }}</small>
        </button>
      </div>
      <div class="blueprint">
        <Relic :key="rank+'-'+chosen" :gear="chosen" :style="{color:hues[chosen]}"/>
        <h2>{{ recipe.name }}　{{ roman[rank] }}</h2>
        <p v-if="rank">当前 · {{ perk(chosen,rank) }}</p>
        <p v-if="rank<3">合成后 · {{ perk(chosen,rank+1) }}</p>
        <p>生命与伤害每阶 +7% · 上限三阶</p>
        <div v-if="rank<3" class="cost">
          <span :class="{lacking:p.dust<price.dust}">星尘 {{ price.dust }}</span>
          <template v-for="(n,i) in price.shards" :key="i">
            <span v-if="n" :class="{lacking:p.shards[i]<n}">{{ elements[i] }}碎片 {{ n }}</span>
          </template>
        </div>
        <div class="pf-row">
          <button class="pf-gold" v-if="rank<3" :disabled="!allowed" @click="make">{{ !allowed?'材料不足':rank?'升阶并装备':'合成并装备' }}</button>
          <button v-if="rank" @click="wear(p.gear===chosen?-1:chosen)">{{ p.gear===chosen?'卸下':'装备' }}</button>
        </div>
        <strong role="status">{{ note }}</strong>
      </div>
    </div>
    <div class="transmute pf-row">
      <span>每 {{ PRICE }} 星尘换一枚碎片</span>
      <button v-for="(name,i) in elements" :key="name" :disabled="p.dust<PRICE || p.shards[i]>=999" @click="convert(i)">换{{ name }}</button>
    </div>
    <p>首通获得三色碎片，所选符核额外掉落一枚。重赛获胜也能积累星尘与对应碎片。</p>
  </div>
</template>
