<script setup lang="ts">
import ArcadeCover from './modules/arcade/Cover.vue'
import DewCover from './modules/dew/Cover.vue'
import CampaignCover from './modules/arcade/CampaignCover.vue'
defineProps<{ app: string }>()
</script>
<template>
  <svg viewBox="0 0 340 165" fill="none" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
    <g stroke="currentColor" stroke-width=".6" opacity=".24">
      <path v-for="line in 8" :key="line" :d="`M0 ${line*22}h340`"/>
      <path v-for="line in 15" :key="line" :d="`M${line*22} 0v165`"/>
    </g>
    <ArcadeCover v-if="app === 'spark' || app === 'aero'" :app="app" />
    <g v-else-if="app==='atlas'" stroke="currentColor" transform="translate(170 83)">
      <ellipse v-for="i in 4" :key="i" :rx="70+i*10" :ry="20+i*4" :transform="'rotate('+(i*32-74)+')'" stroke-dasharray="36 4 1 3" :opacity=".3+i*.13"/>
      <path d="M-90 12 -53 -30 0 0 66 -44 90 18 0 0 -42 40 -90 12 0 0" stroke-width="1.4"/>
      <circle r="26" stroke-dasharray="5 4" stroke-width="3" opacity=".6"/>
      <circle r="14" fill="#80efff" stroke="white" stroke-width="2"/>
      <path d="m-5 -4 -4 4 4 4m10 -8 4 4-4 4m2-9-4 10" stroke="#112457" stroke-width="2"/>
      <circle v-for="([x,y],i) in [[-90,12],[-53,-30],[66,-44],[90,18],[-42,40]]" :key="i" :cx="x" :cy="y" :r="i===1?8:5" :fill="i===1?'#ffc377':'#53cffa'"/>
    </g>
    <g v-else-if="app==='news'" stroke="currentColor" transform="translate(147 83)">
      <circle r="63" fill="#134765" stroke-width="2"/>
      <ellipse v-for="i in 3" :key="i" :rx="16*i" ry="63"/>
      <path d="M-63 0h126m-116 -33q53 12 106 0M-53 33q53-12 106 0"/>
      <g transform="rotate(8)"><rect x="14" y="-36" width="88" height="82" rx="5" fill="#14304d" stroke-width="2"/>
      <path d="M26 -21h48" stroke-width="5"/><path v-for="i in 5" :key="i" :d="'M26 '+(-17+i*10)+'h'+(i===5?36:64)" stroke-width="2"/></g>
    </g>
    <DewCover v-else-if="app === 'dew'" />
    <CampaignCover v-else-if="['frostline', 'ebbwatch', 'prism', 'tidebound'].includes(app)" :app="app" />
    <g v-else-if="app==='poker'" stroke="currentColor">
      <g transform="rotate(-16 170 140)">
        <rect x="109" y="36" width="82" height="113" rx="9" fill="#153b66" stroke-width="1.4"/>
        <rect x="115" y="42" width="70" height="101" rx="6" opacity=".6"/>
        <path v-for="i in 9" :key="i" :d="`M121 ${46+i*8}l25 -10 30 19`" opacity=".32"/>
        <path d="m151 72 15 20-15 20-15-20z" fill="#346eb3" stroke-width="2"/>
      </g>
      <g transform="rotate(13 188 120)">
        <rect x="151" y="23" width="85" height="118" rx="10" fill="#102c55" stroke-width="1.7"/>
        <rect x="157" y="29" width="73" height="106" rx="6" opacity=".45"/>
        <path d="M194 54c-5 10-24 19-24 33 0 12 15 16 21 5l-4 14h14l-4-14c6 11 21 7 21-5 0-14-19-23-24-33Z" fill="currentColor"/>
        <path d="m163 46 4-10 4 10m-6-4h4m55 75-4 10-4-10m6 4h-4" stroke-width="1.6" stroke-linejoin="round"/>
      </g>
      <path d="m75 107-7 5 7 5 7-5ZM261 53l5 7 5-7-5-7Z" opacity=".72"/>
    </g>
    <g v-else-if="app==='bridge'" stroke="currentColor">
      <circle cx="203" cy="78" r="53" fill="currentColor" fill-opacity=".08" opacity=".56"/>
      <path d="M0 120 43 92l15 9 20-14 15 13 44-19 26 18 66-16 41 13 28-19 42 20v30H0Z" fill="#175353" opacity=".6"/>
      <g opacity=".5"><path v-for="i in 9" :key="i" :d="`M0 ${121+i*6}h340`" stroke-dasharray="39 15 48 37" :stroke-dashoffset="i*31"/></g>
      <path d="M0 103H340v5H0" fill="#2f827f" stroke-width="1.4"/>
      <path d="M0 98Q67 88 100 43q70 93 140 0 33 45 100 55" stroke-width="2"/>
      <path v-for="i in 13" :key="i" :d="`M${100+10*i} ${43+186*(i/14)*(1-i/14)}V103`"/>
      <path v-for="i in 8" :key="i" :d="`M${100-8*i} ${43+90*(i/9)-35*(i/9)**2}V103M${240+8*i} ${43+90*(i/9)-35*(i/9)**2}V103`" opacity=".55"/>
      <g v-for="x in [100,240]" :key="x" :transform="`translate(${x} 0)`" stroke-width="2">
        <path d="M-5 125V35H5v90Z" fill="#16474e"/><path d="M-9 126H9M-5 48H5M-5 62H5M-5 76H5M-5 90H5"/>
      </g>
    </g>
    <g v-else-if="app==='japanese'">
      <circle cx="214" cy="64" r="40" fill="#ffb8c7"/>
      <path d="M54 72h77m-52-7h34m125 12h50m-22-6h32" stroke="#ffe3fd" opacity=".6"/>
      <path d="M0 118Q100 114 154 47h32Q232 109 340 124v41H0Z" fill="#444684" stroke="#aeb7ff" stroke-width="1.5"/>
      <path d="m116 83 38-36h32l34 35-24-12 1 11-16-14-9 19-8-13-19 18 3-17-22 16 8-14Z" fill="#ebeafa"/>
      <path d="M0 112q52-16 128 18 97 14 142-11 41-14 70-13v59H0Z" fill="#292e5e"/>
      <g v-for="i in 10" :key="i" :transform="`translate(0 ${i*5.5})`">
        <path d="M0 116q54-19 150 21t190-28" stroke="currentColor" opacity=".45"/>
        <path d="M0 132q49 34 191 3t149-4" stroke="#d4c8ff" opacity=".32"/>
      </g>
    </g>
    <g v-else stroke="currentColor" stroke-width="1.4">
      <path v-for="i in 10" :key="i" :transform="`translate(0 ${i*6})`" d="m170 12 74 32-74 32-74-32Z" fill="#172e50"/>
      <circle cx="170" cy="44" r="11" fill="currentColor"/>
    </g>
  </svg>
</template>
<style scoped>
svg { width:100%; display:block; background:radial-gradient(ellipse at 50% 60%, var(--tint,#1b4474),transparent 85%),linear-gradient(130deg,#224168,#293656); color:var(--ink); }
</style>
