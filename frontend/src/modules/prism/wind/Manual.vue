<script setup lang="ts">
import { computed, ref } from 'vue'
import { labels, type Controls, type Button } from './input'
import { command, keys, levels, symbols } from './play'
import { getMove, roster, type Move } from './moves'
import { NEAR } from './fight'
import Notation from './Notation.vue'

const props=defineProps<{kind:number;controls:Controls}>()
defineEmits<{close:[]}>()
const selected=ref(props.kind)
const fighter=computed(()=>roster[selected.value])
const face=ref(1)
const view=ref(0)
const forward=computed(()=>face.value===1?'→':'←')
const back=computed(()=>face.value===1?'←':'→')
const lowBack=computed(()=>face.value===1?'↙':'↘')
const forwardKey=computed(()=>props.controls.binding(face.value===1?'right':'left'))
const downKey=computed(()=>props.controls.binding('down'))
const buttons:Button[]=['lp','lk','hp','hk','roll','throw']
const sections=computed(()=>{
  const list=fighter.value.moves
  return [
    {title:'必杀与超必杀',moves:list.filter(m=>m.type==='special'||m.type==='super')},
    {title:'地面攻势',moves:list.filter(m=>m.type==='throw'||m.type==='normal'&&!/^[2跳]/.test(m.command))},
    {title:'蹲姿攻击',moves:list.filter(m=>m.type==='normal'&&m.command.startsWith('2'))},
    {title:'空中攻击',moves:list.filter(m=>m.command.startsWith('跳'))},
  ]
})
function stats(m:Move) {
  return [
    ['伤害',m.damage],['起手',m.startup],['持续',m.active],['收招',m.recovery],
    ['受击',m.floor?'倒地':m.hitstun],['防御',m.level==='throw'||m.effect==='counter'?'—':m.blockstun],
  ]
}
</script>

<template>
  <section class="wind-manual" :style="{'--fighter':fighter.color}" aria-label="格斗手册">
    <header>
      <div><h2>格斗手册</h2> <span>{{ fighter.style }}</span></div>
      <button type="button" class="cw-primary" @click="$emit('close')">返回</button>
    </header>
    <div class="wm-roster" role="group" aria-label="查看角色">
      <button v-for="(kit,k) in roster" :key="kit.name" type="button" :style="{'--fighter':kit.color}"
        :aria-pressed="selected===k" @click="selected=k">{{ kit.name }}</button>
    </div>
    <div class="wm-tabs" role="group" aria-label="手册章节">
      <button v-for="(tab,i) in ['出招表','连段课','基本操作']" :key="tab" type="button"
        :aria-pressed="view===i" @click="view=i">{{ tab }}</button>
      <button type="button" title="切换左右朝向" aria-label="切换招式朝向" @click="face=-face">
        朝{{ face===1?'右':'左' }} {{ forward }}
      </button>
    </div>
    <div class="wm-bind">
      <span v-for="b in buttons" :key="b"><strong v-if="b!=='roll'&&b!=='throw'">{{ symbols[b] }}</strong>
        {{ labels[b] }} <kbd>{{ controls.binding(b) }}</kbd>
      </span>
    </div>
    <p>指令中 <b>P</b> 为任一拳（A 或 C），<b>K</b> 为任一脚（B 或 D）。按键对应上表。换边后左右相反。</p>

    <template v-if="view===0">
      <p class="wm-help">{{ controls.strict?'严格搓招 · 须按完整方向':'键盘辅助 · › 表示松开再按，+ 表示一起按。无需斜按' }}。设置中可切换。每秒 60 帧，起手为首次生效帧，飞行道具另计。</p>
      <div v-for="group in sections" :key="group.title">
        <h3>{{ group.title }}</h3>
        <div class="wm-grid">
          <article v-for="m in group.moves" :key="m.id" :data-move="m.id">
            <div class="wm-move">
              <strong>{{ m.name }}</strong>
              <span>{{ m.type==='super'?'一格气':levels[m.level] }}</span>
              <b><Notation :text="command(m,face)" /></b>
            </div>
            <div v-if="!controls.strict && (m.type==='special'||m.type==='super')" class="wm-keys">
              键盘 <kbd>{{ keys(m,face,controls) }}</kbd>
            </div>
            <dl>
              <div v-for="[label,val] in stats(m)" :key="label"><dt>{{ label }}</dt><dd>{{ val }}</dd></div>
            </dl>
            <p>{{ m.tip }}<span v-if="m.safe">前 {{ m.safe }} 帧避打。</span></p>
          </article>
        </div>
      </div>
    </template>

    <template v-else-if="view===1">
      <h3>{{ fighter.name }} · 贴身起手</h3>
      <p>练跳攻先选蹲防，其余用木桩，重置站位。第一击命中停顿时就输入下一招，等动作播完容易断连。</p>
      <article v-for="(combo,index) in fighter.combos" :key="combo.name" class="wm-chain">
        <strong>0{{ index+1 }}　{{ combo.name }}</strong>
        <ol>
          <li v-for="id in combo.ids" :key="id">
            <b><Notation :text="command(getMove(selected,id),face)" /></b>
            <span>{{ getMove(selected,id).name }}</span>
            <kbd v-if="!controls.strict">{{ keys(getMove(selected,id),face,controls) }}</kbd>
          </li>
        </ol>
        <p>{{ combo.tip }}</p>
      </article>
      <h3>取消与衔接</h3>
      <p>击中才可取消收招。对手仍在受击硬直时，普通技命中后有 12 帧，必杀有 15 帧，命中停顿不占用窗口。被挡或打空都要收招。</p>
      <p>键盘辅助可提前 9 帧输入，严格和触屏为 5 帧。下落跳攻命中后，可预存地面普通技至命中后第 11 帧，落地硬直结束才出招。命中停顿中连点同一按键会保留已缓存的搓招。</p>
      <p>轻拳可接轻脚或重击，轻脚可接重击。站姿和蹲姿能交替，不能同级连按。地面普通技可接必杀或超必杀，扫堂腿除外。跳攻要等落地再接。</p>
      <p>能让对方继续站着的必杀，命中后可接超必杀。击倒技和反制技不能取消。每多一击，伤害倍率降低 12 个百分点，最低 36%。第 7 击强制击倒。</p>
      <p>前搓拳接超必杀可共用第一圈。第一圈出拳后立即再搓一圈，等命中时补拳。两圈须在键盘辅助 42 帧、标准 30 帧内完成。</p>
    </template>

    <template v-else>
      <h3>方向与出招</h3>
      <p>用方向键、数字小键盘或摇杆。键盘还可用
        ↑ {{ controls.binding('up') }}　← {{ controls.binding('left') }}　↓ {{ downKey }}　→ {{ controls.binding('right') }}。
        两个方向同时按就是斜向。轻点一次出一招，按住不会连发。</p>
      <article class="wm-example">
        <div class="wm-move"><strong>试一招 · {{ getMove(selected,'wave').name }}</strong>
          <b><Notation :text="command(getMove(selected,'wave'),face)" /></b>
        </div>
        <p>标准搓法先按住 {{ downKey }}，再按 {{ forwardKey }}，松开 {{ downKey }} 的同时按 {{ controls.binding('lp') }}。
          触屏从正下方沿外圈滑到正{{ face===1?'右':'左' }}，另一手按轻拳。</p>
        <p>标准单搓 18 帧，双搓 30 帧。升龙 623 停在斜下，继续滑到正前会变成前搓。</p>
        <p>键盘辅助可依次按 <kbd>{{ keys(getMove(selected,'wave'),face,controls) }}</kbd>。单搓 26 帧，双搓 42 帧。先判双前搓，再判升龙（前 → 8 帧内按下方向 → 前加拳），最后判单搓。只按一个方向加攻击仍是普通技。前搓也可从下滑到斜前下就按拳，后搓则滑到斜后下按脚。</p>
      </article>
      <h3>步法与近身</h3>
      <p><b>{{ forward }}{{ forward }}</b> 连点前并按住奔跑，<b>{{ back }}{{ back }}</b> 连点后撤步。贴近至间距 {{ NEAR }} 内，站姿 C 和 D 自动变为近身重击。</p>
      <p><b>↑</b> 跳起，斜上可带方向。起跳最初 5 帧内松开为短跳。跑动中起跳，或先蹲下再于 8 帧内按住上，为大跳。每次腾空可攻击一次。</p>
      <h3>防守与反制</h3>
      <p><b>{{ back }}</b> 站防挡上段、中段。<b><Notation :text="lowBack" /></b> 蹲防挡下段、中段。跳攻必须站防。连续格挡会消耗防御槽，耗尽时出现 33 帧破绽。</p>
      <p><b>闪避</b> 默认向前翻滚，按后可往后滚。共 25 帧，前 17 帧躲打击，末段容易被追击。投技可抓翻滚。</p>
      <p><b>投技</b> 贴身破防。对手在空中、硬直或起身保护期间投不到。双方投技同帧抓中会拆投。</p>
      <h3>气槽与对决</h3>
      <p>命中、受击或防御可积气，最多三格。超必杀花一格。自己的飞行道具还在场时，不能再发普通飞行道具。</p>
      <p>三人街机按选定次序接力。胜者回复 120 生命，双方保留气槽。平局时双方都换人。</p>
    </template>
  </section>
</template>

<style scoped>
.wind-manual {
  --ice:#97e5ef;
  color:#f2f7ff;
  font:14px/1.55 system-ui,sans-serif;
}
.wind-manual header,.wm-tabs,.wm-move,.wm-chain ol,.wm-bind span {
  display:flex;align-items:center;gap:8px
}
.wind-manual header {justify-content:space-between;margin-bottom:12px}
.wind-manual h2,.wind-manual h3,.wind-manual dl,.wind-manual dd {margin:0}
.wind-manual h2 {display:inline-block;font-size:21px;margin-right:8px}
.wind-manual header span {color:var(--fighter);white-space:nowrap}
.wind-manual button {min-height:40px;cursor:pointer}
.wind-manual button:not(.cw-primary) {
  font:600 14px/1.25 system-ui,sans-serif;border:1px solid #385675;border-radius:6px;
  background:#0f2239;color:#c0d2e5;padding:5px 8px
}
.wind-manual button:focus-visible {outline:2px solid #97e5ef;outline-offset:2px}
.wm-roster,.wm-bind {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.wm-roster button[aria-pressed=true] {
  color:white;border-color:var(--fighter);
  background:color-mix(in srgb,var(--fighter) 18%,#0b1829)
}
.wm-tabs {margin:10px 0;gap:5px}
.wm-tabs button {flex:1}
.wm-tabs button[aria-pressed=true] {border-color:var(--gold,#ffd78e);color:var(--gold,#ffd78e);background:#352f29}
.wm-tabs button:last-child {color:var(--ice)}
.wm-bind span {font-size:13px;gap:4px;justify-content:center}
.wind-manual kbd {
  background:#08162a;border:1px solid #4a6684;color:var(--ice);
  padding:2px 5px;border-radius:4px;font:600 13px/1.25 ui-monospace,monospace
}
.wind-manual p {margin:7px 0 0;color:#c3d3e7}
.wind-manual b {color:var(--gold,#ffdc95)}
.wind-manual h3 {color:var(--fighter);font-size:16px;margin:15px 0 6px}
.wm-keys {margin-top:6px;color:var(--ice)}
.wm-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.wind-manual article {
  border:1px solid #2c4b65;border-radius:8px;
  background:linear-gradient(125deg,#142d47,#0e2037 60%);padding:10px 12px
}
.wm-move span {font-size:12px;color:#b5cde3}
.wm-move strong,.wm-chain strong {font-size:16px}
.wm-move b,.wm-chain b {font-size:18px;letter-spacing:.04em;white-space:nowrap}
.wm-move b {margin-left:auto}
.wind-manual dl {
  display:grid;grid-template-columns:repeat(6,1fr);margin:7px 0 0;padding:4px 0;
  text-align:center;background:#06132880;border-radius:5px
}
.wind-manual dt {color:#a6bdd6;font-size:12px}
.wind-manual dd {font-weight:600;font-variant-numeric:tabular-nums}
.wm-chain,.wm-example {margin-top:10px}
.wm-chain ol {padding:0;margin:5px 0;gap:0;list-style:none}
.wm-chain li {position:relative;flex:1;display:grid;text-align:center;justify-items:center}
.wm-chain li+li::before {content:'›';position:absolute;top:7px;left:0;color:#74b1d2;font-size:20px}
.wm-chain li span,.wm-example p {color:#c6d9ee}
@media(max-width:760px){
  .wm-roster,.wm-bind {grid-template-columns:repeat(3,minmax(0,1fr))}
  .wm-grid {grid-template-columns:minmax(0,1fr)}
  .wind-manual button:not(.cw-primary) {padding:5px 2px}
}
@media(max-width:460px){
  .wind-manual header span {display:block;font-size:13px}
  .wind-manual article {padding:8px}
  .wm-tabs button:last-child {flex:0 0 54px}
  .wm-chain ol {flex-wrap:wrap}
  .wm-chain li {flex:auto;padding:0 3px}
  .wm-chain b {font-size:15px;letter-spacing:0}
  .wm-move b {font-size:16px;letter-spacing:0}
  .wm-bind span,.wind-manual p {font-size:13px}
}
</style>
