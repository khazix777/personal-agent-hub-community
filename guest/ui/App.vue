<script setup lang="ts">
import { useRoute } from 'vue-router'
import ArcadeCover from './modules/arcade/Cover.vue'
import CampaignCover from './modules/arcade/CampaignCover.vue'
import DewCover from './modules/dew/Cover.vue'

const route = useRoute()
const games = [
  { id: 'spark', title: '霆芽荒野', kind: '生存割草', levels: '8 章', pitch: '穿过怪潮，让闪电在敌群间跳跃。' },
  { id: 'aero', title: '星隼航线', kind: '弹幕飞行', levels: '7 条航线', pitch: '驾驶星隼，穿越弹幕迎战旗舰。' },
  { id: 'dew', title: '露庭守望', kind: '花园塔防', levels: '25 关', pitch: '种下奇花，守住最后一道花篱。' },
  { id: 'frostline', title: '霜线疾降', kind: '滑雪竞速', levels: '3 条雪道', pitch: '掠过旗门，腾空翻转冲向终点。' },
  { id: 'ebbwatch', title: '潮碑守夜', kind: '海岛战棋', levels: '6 章', pitch: '三位守灯人，携手解开潮碑之谜。' },
  { id: 'prism', title: '星炉对决', kind: '街机格斗', levels: '6 位选手', pitch: '单挑、三人接力与连招训练，也可切换合成竞技。' },
  { id: 'tidebound', title: '潮痕', kind: '遗迹跑酷', levels: '3 种风景', pitch: '跨过浪槛，穿越云桥逃离追逐。' },
] as const
</script>

<template>
  <main v-if="route.name === 'home'" class="hall">
    <header class="mast">
      <svg viewBox="0 0 120 106" class="pad" aria-hidden="true" fill="none"
           stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
        <path d="M50 40Q48 24 67 24T84 7"/>
        <g transform="rotate(-12 60 60)">
          <path d="M14 80Q14 34 34 34H86Q106 34 106 80Q105 99 88 92L73 79H47L32 92Q15 99 14 80Z" fill="#17928e"/>
          <path d="M14 74Q14 28 34 28H86Q105 28 106 74Q105 90 91 85L73 71H47L29 85Q15 90 14 74Z" fill="#81e3c2"/>
          <path d="M26 44Q29 35 37 35H54" stroke="white" stroke-width="3"/>
          <path d="M32 47H24V55H32V63H40V55H48V47H40V39H32Z" fill="#fff8de" stroke-width="3"/>
          <circle cx="77" cy="55" r="6" fill="#ff764e" stroke-width="3"/>
          <circle cx="90" cy="44" r="6" fill="#ffcd43" stroke-width="3"/>
          <path d="M55 61H62"/>
        </g>
        <path d="M13 15V30M6 23H20M106 8V19M101 14H111" stroke="#de582c"/>
      </svg>
      <div>
        <div class="imprint" lang="en">SUNNY ARCADE</div>
        <h1>晴日游艺厅</h1>
      </div>
      <span class="guest-mode">游客模式</span>
    </header>
    <nav aria-label="选择游戏" class="shelf">
      <RouterLink v-for="game in games" :key="game.id" :data-app="game.id" :to="'/' + game.id" class="ticket">
        <svg class="guest-art" viewBox="0 0 340 165" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <DewCover v-if="game.id === 'dew'" />
          <ArcadeCover v-else-if="game.id === 'spark' || game.id === 'aero'" :app="game.id" />
          <CampaignCover v-else :app="game.id" />
        </svg>
        <div class="details">
          <div class="genre">{{ game.kind }}<span>{{ game.levels }}</span></div>
          <h2>{{ game.title }}</h2>
          <p>{{ game.pitch }}</p>
        </div>
        <div class="guest-play">开始游戏
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
            <path d="M6 4Q6 1 9 3L21 11Q22 12 21 13L9 21Q6 23 6 20Z"/>
          </svg>
        </div>
      </RouterLink>
    </nav>
    <footer>
      <svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true">
        <path d="M5 3H16L21 8V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 5 3ZM8 3V9H15V3M7 21V14H17V21"/>
      </svg>
      <p>进度仅保存在当前浏览器，清除网站数据会丢失存档。<span>HTTP 连接未加密，请勿输入敏感信息。</span></p>
    </footer>
  </main>
  <template v-else>
    <nav v-if="route.name !== 'spark'" class="guest-nav">
      <RouterLink to="/"><span aria-hidden="true">←</span> 返回主页</RouterLink>
    </nav>
    <main><RouterView /></main>
  </template>
</template>
